/**
 * ExportAssetResolver
 *
 * Resolves asset URLs for ZIP exports.
 * Transforms asset:// protocol URLs to relative paths for use in exported packages.
 *
 * Examples:
 * - asset://uuid/filename.jpg → content/resources/uuid/filename.jpg
 * - asset://uuid/filename.jpg → ../content/resources/uuid/filename.jpg (with basePath="../")
 */

import type { AssetResolver, AssetResolverOptions } from '../interfaces';

/**
 * Rewrite server temp paths to package resource paths.
 *
 * - files/tmp/<temp dirs>/<uuid>/<file> → <resourcePrefix><uuid>/<file>. No segment may cross a quote
 *   or whitespace, so the match never runs into later markup. A root-relative "/files/tmp/..." that
 *   starts a URL value becomes a relative package path too; a "/" inside a longer URL
 *   (e.g. "http://host/files/tmp/...") is kept.
 * - A quoted "/files/tmp/<temp with whitespace>/<file>" → "<resourcePrefix><file>".
 *
 * blob: and data: URLs are left untouched. Shared by ExportAssetResolver and IdeviceRenderer.
 *
 * @param html - Content to process
 * @param resourcePrefix - Prefix for the rewritten path, e.g. "../content/resources/"
 */
export function rewriteFilesTmpPaths(html: string, resourcePrefix: string): string {
    const result = html.replace(
        /(\/?)files\/tmp\/[^"'\s]+\/([^"'\s/]+\/[^"'\s]+)/g,
        (_match, leadingSlash: string, relativePath: string, offset: number, source: string) => {
            if (relativePath.startsWith('blob:') || relativePath.startsWith('data:')) {
                return _match;
            }
            const startsUrlValue = offset === 0 || /["'(=,\s]/.test(source[offset - 1]);
            const prefix = leadingSlash && !startsUrlValue ? leadingSlash : '';
            return `${prefix}${resourcePrefix}${relativePath}`;
        },
    );

    // Quoted root-relative paths whose temp segment contains whitespace
    return result.replace(/["']\/files\/tmp\/[^"']+\/([^"']+)["']/g, (_match, path: string) => {
        if (path.startsWith('blob:') || path.startsWith('data:')) {
            return _match;
        }
        return `"${resourcePrefix}${path}"`;
    });
}

export class ExportAssetResolver implements AssetResolver {
    private basePath: string;
    private resourceDir: string;

    constructor(options: AssetResolverOptions = {}) {
        this.basePath = options.basePath ?? '';
        this.resourceDir = options.resourceDir ?? 'content/resources';
    }

    /**
     * Resolve a single asset URL
     */
    resolve(assetUrl: string): string {
        return this.resolveSync(assetUrl);
    }

    /**
     * Synchronous resolution
     */
    resolveSync(assetUrl: string): string {
        // Skip blob: and data: URLs
        if (assetUrl.startsWith('blob:') || assetUrl.startsWith('data:')) {
            return assetUrl;
        }

        // Handle asset:// protocol
        if (assetUrl.startsWith('asset://')) {
            const assetPath = assetUrl.slice('asset://'.length);
            return `${this.basePath}${this.resourceDir}/${assetPath}`;
        }

        // Handle {{context_path}} placeholders (from ODE XML)
        if (assetUrl.includes('{{context_path}}')) {
            return assetUrl.replace('{{context_path}}/', `${this.basePath}${this.resourceDir}/`);
        }

        // Return unchanged for other URLs
        return assetUrl;
    }

    /**
     * Process HTML content, resolving all asset URLs
     */
    processHtml(html: string): string {
        return this.processHtmlSync(html);
    }

    /**
     * Synchronous HTML processing
     */
    processHtmlSync(html: string): string {
        if (!html) return '';

        let result = html;

        // Fix {{context_path}} placeholders (from ODE XML format)
        result = result.replace(/\{\{context_path\}\}\/([^"'\s]+)/g, (_match, assetPath) => {
            if (assetPath.startsWith('blob:') || assetPath.startsWith('data:')) {
                return _match;
            }
            return `${this.basePath}${this.resourceDir}/${assetPath}`;
        });

        // Fix asset:// protocol URLs (filename can contain spaces)
        result = result.replace(/asset:\/\/([^"']+)/g, (_match, assetPath) => {
            if (assetPath.startsWith('blob:') || assetPath.startsWith('data:')) {
                return _match;
            }
            return `${this.basePath}${this.resourceDir}/${assetPath}`;
        });

        // Fix server temp paths (files/tmp/... and quoted /files/tmp/...)
        result = rewriteFilesTmpPaths(result, `${this.basePath}${this.resourceDir}/`);

        return result;
    }

    /**
     * Create a new resolver with a different base path
     */
    withBasePath(basePath: string): ExportAssetResolver {
        return new ExportAssetResolver({
            basePath,
            resourceDir: this.resourceDir,
        });
    }
}
