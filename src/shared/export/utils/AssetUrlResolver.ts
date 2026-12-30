/**
 * AssetUrlResolver
 *
 * Turns the `asset://UUID` and `content/resources/NAME` references stored in a project into URLs
 * a browser can actually load, by handing each asset's bytes to `URL.createObjectURL`.
 *
 * Shared by every in-browser preview path (print preview, worksheets) so they resolve assets the
 * same way — previously this logic lived inside PrintPreviewExporter and had no second home.
 */

import { blobFromBytes } from '../../utils/blob';
import type { AssetProvider, ExportAsset } from '../interfaces';
import { AssetReferenceReader } from './AssetReferenceReader';
import { AssetPathReader, replaceReferences } from './urlPath';

/** The start of both reference styles: the scheme, or the folder with the relative prefix it can have. */
const ASSET_REFERENCE = /(asset:\/\/)|(?:(?:\.\.?\/)+|\/|\{\{context_path\}\}\/)?content\/resources\//gi;

/**
 * What can come before a path of the project: the start of a value, the comma of a srcset or a
 * parameter such as "viewer.html?file=". It is not a lookbehind in the marker because Safari 16.3
 * and earlier could not load any exporter then.
 */
const BEFORE_PATH = /(?:^|[\s"'(,])(?:(?:(?!\/\/)[^\s"'(,:])*=)?$|&(?:amp;)*(?:quot|apos|#\w+);$/i;

/** The most characters before a path to look at. Embedded images can make a text very long. */
const BEFORE_LENGTH = 300;

/**
 * Whether the path at `index` is one of the project. Other sites can also have a content/resources/
 * directory: never replace part of a remote URL with a blob.
 */
function isProjectPath(text: string, index: number): boolean {
    // The colon keeps the point where the text is cut from passing for its start.
    const before = index > BEFORE_LENGTH ? ':' + text.slice(index - BEFORE_LENGTH, index) : text.slice(0, index);
    return BEFORE_PATH.test(before);
}

/** Everything needed to find the asset a reference names. */
interface AssetIndex {
    references: AssetReferenceReader;
    /** Asset ids by path, and by bare filename */
    paths: AssetPathReader<string>;
}

export class AssetUrlResolver {
    private assets: AssetProvider | null;
    private index: AssetIndex | null = null;
    /** Blob URL of each asset mapped so far, by id */
    private blobUrls: Map<string, string> | null = null;
    /** Whether every asset is mapped already, so that no content can need another. */
    private complete = false;
    private ownedUrls = new Set<string>();

    /**
     * @param assets - Asset provider, or null when the caller has no assets to resolve
     */
    constructor(assets: AssetProvider | null = null) {
        this.assets = assets;
    }

    /**
     * Map assets to blob URLs: the ones the content references, or every one without content.
     *
     * Calls add up. A later call maps what its content references and the earlier ones did not,
     * so a reference that only appears later (in an exercise drawn from a decrypted payload) can
     * still be resolved, and an asset already mapped is not copied again.
     *
     * @param content - Any string that may embed asset references (HTML, or serialised JSON)
     */
    async build(content?: string): Promise<void> {
        if (this.complete || !this.assets) return;

        const blobUrls = (this.blobUrls ??= new Map<string, string>());
        if (content !== undefined && content.search(ASSET_REFERENCE) < 0) return;

        try {
            this.index ??= await this.indexAssets(this.assets);
            const missing = content === undefined ? null : this.referencedIds(content, this.index);
            if (missing?.size === 0) return;
            if (!missing) this.complete = true;

            const add = async (asset: ExportAsset) => {
                if (blobUrls.has(asset.id) || (missing && !missing.has(asset.id))) return;
                const blobUrl = this.createBlobUrl(asset);
                if (blobUrl) blobUrls.set(asset.id, blobUrl);
            };
            if (missing && this.assets.listAssetMetadata) {
                for (const id of missing) {
                    const asset = await this.assets.getAsset(id);
                    if (asset) await add(asset);
                }
            } else {
                await this.iterateAssets(add);
            }
        } catch (error) {
            console.warn('[AssetUrlResolver] Failed to build asset map:', error);
        }
    }

    /** Idempotent cleanup; only URLs created by this resolver belong to it. */
    dispose(): void {
        for (const url of this.ownedUrls) URL.revokeObjectURL(url);
        this.ownedUrls.clear();
        this.index = null;
        this.blobUrls = null;
        this.complete = false;
    }

    /**
     * Rewrite every asset reference in a string.
     *
     * Unknown `asset://` references fall back to the export-relative path rather than being left
     * as an unusable custom scheme.
     *
     * @param content - Any string that may embed asset references (HTML, or serialised JSON)
     * @returns The string with references rewritten
     */
    resolve(content: string): string {
        if (!content || !this.blobUrls) return content;

        return replaceReferences(content, ASSET_REFERENCE, (text, match) => {
            const asset = this.index && this.readReference(match, text, this.index);
            const blobUrl = asset && this.blobUrls?.get(asset.id);
            if (blobUrl) return { value: blobUrl, length: asset.length };
            if (!match[1]) return null;

            const [reference] = /^[^"'\s\\]*/.exec(text)!;
            return { value: `content/resources/${reference}`, length: reference.length };
        });
    }

    /** The assets that some content references and that are not mapped yet. */
    private referencedIds(content: string, index: AssetIndex): Set<string> {
        const ids = new Set<string>();
        for (const match of content.matchAll(ASSET_REFERENCE)) {
            const id = this.readReference(match, content.slice(match.index + match[0].length), index)?.id;
            if (id !== undefined && !this.blobUrls?.has(id)) ids.add(id);
        }
        return ids;
    }

    /** The asset that a reference names, and how much of the text after its start does so. */
    private readReference(
        { 1: scheme, index: position = 0, input = '' }: RegExpMatchArray,
        text: string,
        index: AssetIndex,
    ): { id: string; length: number } | null {
        if (!scheme && !isProjectPath(input, position)) return null;
        const byId = () => index.references.read(text);
        const byPath = () => {
            const asset = index.paths.readUrl(text);
            return asset && { id: asset.value, length: asset.length };
        };
        return scheme ? (byId() ?? byPath()) : (byPath() ?? byId());
    }

    private async indexAssets(assets: AssetProvider): Promise<AssetIndex> {
        const list = (await assets.listAssetMetadata?.()) ?? (await assets.getAllAssets());
        return {
            references: new AssetReferenceReader(new Map(list.map(asset => [asset.id, asset.filename || '']))),
            paths: new AssetPathReader([
                ...list.map(
                    ({ id, filename, folderPath }) =>
                        [folderPath ? `${folderPath}/${filename}` : filename || '', id] as const,
                ),
                ...list.map(({ id, filename }) => [filename || '', id] as const),
            ]),
        };
    }

    /**
     * Wrap an asset's bytes in a blob URL.
     *
     * @returns The blob URL, or '' when the asset carries no data
     */
    private createBlobUrl(asset: ExportAsset): string {
        if (!asset.data) {
            console.warn('[AssetUrlResolver] Asset has no data:', asset.id);
            return '';
        }

        try {
            const blob = blobFromBytes(asset.data, asset.mime);
            const url = URL.createObjectURL(blob);
            this.ownedUrls.add(url);
            return url;
        } catch (error) {
            console.error('[AssetUrlResolver] Failed to create blob URL for asset:', asset.id, error);
            return '';
        }
    }

    /**
     * Walk the assets, streaming when the provider supports it.
     */
    private async iterateAssets(callback: (asset: ExportAsset) => Promise<void>): Promise<void> {
        if (!this.assets) return;

        if (this.assets.forEachAsset) {
            await this.assets.forEachAsset(callback);
            return;
        }

        for (const asset of await this.assets.getAllAssets()) {
            await callback(asset);
        }
    }
}
