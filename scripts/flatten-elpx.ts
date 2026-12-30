#!/usr/bin/env bun
/**
 * flatten-elpx.ts — collapse legacy v3 UUID subfolders inside `.elpx`
 * `content/resources/`.
 *
 * eXeLearning supports two folder shapes inside `content/resources/`:
 *
 *   1. Legacy v3 UUID subfolders, named after an ODE identifier
 *      `YYYYMMDDHHmmss` + 6 uppercase alphanumeric chars (regex
 *      `^[0-9]{14}[A-Z0-9]{6}$`). These were an artefact of the v3
 *      exporter and offer no information beyond the random ID. Modern
 *      v4 exports do not produce them; round-tripped files often still
 *      carry them.
 *   2. User-organised folders such as `photos/`, `vacation/`, or
 *      `lesson-1/handouts/`. The file-manager UI lets authors create
 *      these and the asset record stores them as `folderPath` so the
 *      same structure can be re-applied on every export
 *      (`BaseExporter.addAssetsToZipWithResourcePath` →
 *      `content/resources/<folderPath>/<filename>`).
 *
 * This script flattens **only** the legacy UUID subfolders. User folders
 * are preserved verbatim. It also merges each of those files with the
 * byte-identical ones that have the same name, resolves name conflicts
 * with `_2`, `_3` suffixes, and rewrites every reference inside the
 * textual files of the package (`content.xml`, `index.html`,
 * `html/*.html` and the download manifest).
 *
 * Usage:
 *   bun run scripts/flatten-elpx.ts <input.elpx> [output.elpx]
 *
 * If `output` is omitted, the script writes to `<input>` (in-place).
 *
 * Mirrors the logic of the standalone elpx-flattener web tool
 * (https://github.com/erseco/elpx-flattener), with the additional
 * safeguard that user-created folders survive untouched.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { unzipSync, zipSync, type Unzipped } from 'fflate';
import { escapeXml } from '../src/shared/export/generators/OdeXmlGenerator';
import { AssetPathReader, encodeUrlPath, replaceReferences, writeAssetPath } from '../src/shared/export/utils/urlPath';

const RESOURCES = 'content/resources/';
const MANIFEST = 'libs/elpx-manifest.js';

/** A file of the package: the name that it will have, and how the text that names it escapes the name. */
interface ResourceFile {
    name: string;
    moved: boolean;
    escape?: (text: string) => string;
}

interface FlattenStats {
    resourceFiles: number;
    duplicates: number;
    conflicts: number;
    referencesUpdated: number;
}

function sha256(data: Uint8Array): string {
    return createHash('sha256').update(data).digest('hex');
}

/**
 * The ODE identifier pattern used by legacy v3 exports as a per-asset
 * subfolder name. Matches exactly 14 digits followed by exactly 6
 * uppercase alphanumeric characters (e.g. `20251009090601DKVACR`).
 *
 * We only collapse subfolders whose immediate name matches this pattern.
 * User-organised folders (`photos`, `lesson-1`, …) never match it and
 * are therefore preserved.
 */
const ODE_ID_FOLDER = /^[0-9]{14}[A-Z0-9]{6}$/;

function analyze(unzipped: Unzipped): {
    renameMap: Map<string, string>;
    filesToUpdate: Set<string>;
    stats: FlattenStats;
} {
    // Match `content/resources/<segment>/<rest>` where `<segment>` is the
    // first directory level. We only flatten this entry when `<segment>`
    // matches the ODE-ID pattern. The captured `<rest>` (everything after
    // the UUID folder) is preserved verbatim, so a hypothetical
    // `content/resources/<UUID>/photos/sub.jpg` correctly normalises to
    // `content/resources/photos/sub.jpg`.
    const firstLevelSubfolder = /^content\/resources\/([^/]+)\/(.+)$/s;

    // Use the post-UUID path (the "rest") as the deduplication key so two
    // copies of `<UUID-A>/photos/x.jpg` and `<UUID-B>/photos/x.jpg` collide
    // on the same target `photos/x.jpg`.
    const filesByTarget = new Map<string, { path: string; hash: string }[]>();
    const filesToUpdate = new Set<string>();
    // The file that has each name. Match case-insensitively as the exporter does for packages
    // extracted on Windows.
    const occupied = new Map<string, { name: string; hash: string }>();
    const renameMap = new Map<string, string>();

    let resourceFiles = 0;
    let duplicates = 0;
    let conflicts = 0;

    for (const [p, data] of Object.entries(unzipped)) {
        if (p.endsWith('/')) continue;

        if (p === 'content.xml' || p === 'index.html' || (p.startsWith('html/') && p.endsWith('.html'))) {
            filesToUpdate.add(p);
            continue;
        }

        if (!p.startsWith(RESOURCES)) continue;
        const hash = sha256(data);
        const m = p.match(firstLevelSubfolder);
        if (!m || !ODE_ID_FOLDER.test(m[1])) {
            // Root files and user folders keep their names regardless of ZIP order.
            const name = p.slice(RESOURCES.length);
            occupied.set(name.toLowerCase(), { name, hash });
            continue;
        }

        const rest = m[2]; // everything after the UUID folder
        resourceFiles++;
        if (!filesByTarget.has(rest)) filesByTarget.set(rest, []);
        filesByTarget.get(rest)!.push({ path: p, hash });
    }

    // A generated suffix must never take another group's original target.
    const reserved = new Set([...filesByTarget.keys()].map(name => name.toLowerCase()));
    for (const [target, files] of filesByTarget) {
        // Group by hash to spot duplicates vs conflicts
        const byHash = new Map<string, string[]>();
        for (const f of files) {
            if (!byHash.has(f.hash)) byHash.set(f.hash, []);
            byHash.get(f.hash)!.push(f.path);
        }

        duplicates += files.length - byHash.size;
        const ext = path.posix.extname(target);
        const stem = target.slice(0, target.length - ext.length);
        let suffix = 2;
        for (const [hash, paths] of byHash) {
            let name = target;
            let existing = occupied.get(name.toLowerCase());
            while (existing ? existing.hash !== hash : name !== target && reserved.has(name.toLowerCase())) {
                name = `${stem}_${suffix++}${ext}`;
                existing = occupied.get(name.toLowerCase());
            }
            if (existing) {
                // The same file is already there: another copy would only take up space.
                name = existing.name;
                duplicates++;
            } else {
                occupied.set(name.toLowerCase(), { name, hash });
            }
            for (const p of paths) renameMap.set(p, name);
        }
        if (suffix > 2) conflicts++;
    }

    return {
        renameMap,
        filesToUpdate,
        stats: { resourceFiles, duplicates, conflicts, referencesUpdated: 0 },
    };
}

/** Rewrite paths once against the original text. A new name must never be treated as another source. */
function makeReferenceUpdater(renameMap: Map<string, string>, entries: string[]) {
    // A moved file can make an existing reference ambiguous. Read against the old
    // names and check each XML reference against the complete destination package.
    const sources = entries
        .filter(key => key.startsWith(RESOURCES) && !key.endsWith('/'))
        .map((key): [string, ResourceFile] => {
            const path = key.slice(RESOURCES.length);
            const target = renameMap.get(key);
            return [path, { name: target ?? path, moved: target !== undefined }];
        });
    const paths = new AssetPathReader(sources);
    // XML and HTML hold & as &amp;, and HTML inside escaped data holds it as &amp;amp;. Only our XML
    // escapes the apostrophes too. If two names are written alike, the one escaped once goes first.
    const escapeHtml = (text: string) => escapeXml(text).replaceAll('&apos;', "'");
    const escapes = [escapeXml, escapeHtml, (text: string) => escapeHtml(escapeHtml(text))];
    const escaped = new AssetPathReader(
        escapes.flatMap(escape =>
            sources.map(([key, file]): [string, ResourceFile] => [escape(key), { ...file, escape }]),
        ),
    );
    const targets = new AssetPathReader(sources.map(([, file]) => [file.name, true] as const));

    // A path starts anywhere except inside a longer one: another website, or a folder of the author.
    // The "n" of a line break in JSON ("\n") is not part of a path.
    const slash = '(?:/|%2F)';
    const start = String.raw`(?:(?<![\w./-])|(?<=\\[nrt]))(?:\.\.?${slash})*`;
    const root = String.raw`(?<=^|[\s"'(,=:;>|[{]|\\[nrt])${slash}`;
    // It can omit the resources/ prefix or be a percent-encoded query parameter. Bare ODE paths
    // start with a timestamp, or %3 followed by a digit when fully encoded.
    const marker = new RegExp(
        String.raw`\{\{context_path\}\}/(?:(?:content/)?resources/)?|` +
            String.raw`(?:${root}|${start})(?:(?:content${slash})?resources${slash}|(?=\d{14}|%3\d))`,
        'g',
    );

    return (content: string, isPage: boolean) => {
        let replacements = 0;
        const rewrite = (part: string, isEscaped: boolean) =>
            replaceReferences(part, marker, (text, [prefix]) => {
                const isParameter = prefix.endsWith('%2F');
                const literal = isPage || isParameter ? paths.readUrl(text) : paths.read(text);
                const entity = escaped.read(text);
                // The same spelling can be a name with an entity and the literal name of another file.
                const isEntity =
                    entity?.path.includes('&') &&
                    text.startsWith(entity.path) &&
                    entity.length + (isEscaped ? 1 : 0) > (literal?.length ?? 0);
                const file = isEntity ? entity : literal;
                if (!file) return null;

                const { name, moved, escape = isEscaped ? escapeXml : String } = file.value;
                const found = text.slice(0, file.length);
                let written = found;
                if (isPage || isParameter) {
                    if (moved) written = isParameter ? encodeURIComponent(name) : encodeUrlPath(name);
                } else {
                    const target = writeAssetPath(name, text.slice(file.length), targets);
                    if (moved || target !== name) written = escape(target);
                }
                if (written !== found) replacements++;
                // Go on after the whole path, also when it stays the same: a folder can look like the
                // start of another reference.
                return { value: prefix + written, length: file.length };
            });

        // An icon in an XML value is escaped, and so is the data of an activity in a page. HTML and
        // JSON inside CDATA contain literal names: the same spelling can identify another file there.
        const updated = isPage
            ? rewrite(content, true)
            : content
                  .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/g)
                  .map((part, index) => rewrite(part, index % 2 === 0))
                  .join('');
        return { content: updated, replacements };
    };
}

/** The download script fetches these literal ZIP paths. Parse the data without executing package scripts. */
function updateManifest(source: string, renameMap: Map<string, string>) {
    const match = /window\.__ELPX_MANIFEST__\s*=\s*(\{[\s\S]*\})(\s*;?\s*)$/.exec(source);
    if (!match) throw new Error('Unrecognized ' + MANIFEST);
    const manifest = JSON.parse(match[1]);
    if (!Array.isArray(manifest.files) || !manifest.files.every((file: unknown) => typeof file === 'string')) {
        throw new Error('Invalid file list in ' + MANIFEST);
    }

    let replacements = 0;
    const files = new Set<string>();
    for (const file of manifest.files) {
        const name = renameMap.get(file);
        if (name) replacements++;
        files.add(name ? RESOURCES + name : file);
    }
    if (!replacements) return { content: source, replacements };
    manifest.files = [...files];
    const start = source.length - match[1].length - match[2].length;
    return { content: source.slice(0, start) + JSON.stringify(manifest, null, 2) + match[2], replacements };
}

export async function flattenFile(inputPath: string, outputPath: string): Promise<FlattenStats> {
    const inputBuf = await fs.readFile(inputPath);
    const unzipped = unzipSync(new Uint8Array(inputBuf));

    if (!unzipped['content.xml']) {
        throw new Error(`Not a valid .elpx (no content.xml): ${inputPath}`);
    }

    const { renameMap, filesToUpdate, stats } = analyze(unzipped);

    if (renameMap.size === 0) {
        // Nothing to flatten
        if (inputPath !== outputPath) {
            await fs.copyFile(inputPath, outputPath);
        }
        return stats;
    }

    const updateReferences = makeReferenceUpdater(renameMap, Object.keys(unzipped));
    const newZip: Record<string, Uint8Array> = {};
    const addedResources = new Set<string>();
    const decoder = new TextDecoder('utf-8');
    const encoder = new TextEncoder();
    let referencesUpdated = 0;

    for (const [p, data] of Object.entries(unzipped)) {
        if (p.endsWith('/')) continue;

        if (renameMap.has(p)) {
            const newName = renameMap.get(p)!;
            const newPath = `content/resources/${newName}`;
            if (!addedResources.has(newName)) {
                newZip[newPath] = data;
                addedResources.add(newName);
            }
            continue;
        }

        if (p === MANIFEST || filesToUpdate.has(p)) {
            const text = decoder.decode(data);
            const { content: updated, replacements } =
                p === MANIFEST ? updateManifest(text, renameMap) : updateReferences(text, p !== 'content.xml');
            referencesUpdated += replacements;
            newZip[p] = encoder.encode(updated);
            continue;
        }

        // Drop empty UUID subfolder entries left over from the v3 layout —
        // their files have all been hoisted to `content/resources/` above.
        if (/^content\/resources\/[^/]+\/$/.test(p)) continue;

        newZip[p] = data;
    }

    const out = zipSync(newZip, { level: 6 });
    await fs.writeFile(outputPath, out);

    stats.referencesUpdated = referencesUpdated;
    return stats;
}

async function main(): Promise<void> {
    const argv = process.argv.slice(2);
    if (argv.length < 1) {
        console.error('Usage: bun run scripts/flatten-elpx.ts <input.elpx> [output.elpx]');
        process.exit(1);
    }

    const input = argv[0];
    const output = argv[1] ?? argv[0]; // default in-place

    const inputAbs = path.resolve(input);
    const outputAbs = path.resolve(output);

    if (!(await fs.stat(inputAbs).catch(() => null))) {
        console.error(`Input file not found: ${inputAbs}`);
        process.exit(1);
    }

    // For in-place writes, stage to a sibling temp file then rename
    const useTemp = inputAbs === outputAbs;
    const stageOut = useTemp ? `${outputAbs}.flatten.tmp` : outputAbs;

    const stats = await flattenFile(inputAbs, stageOut);

    if (useTemp) {
        await fs.rename(stageOut, outputAbs);
    }

    const fileLabel = path.basename(inputAbs);
    console.log(
        `${fileLabel}: ${stats.resourceFiles} subfolder files, ${stats.duplicates} duplicates merged, ` +
            `${stats.conflicts} conflicts resolved, ${stats.referencesUpdated} reference patterns updated`,
    );
}

if (import.meta.main) {
    main().catch(err => {
        console.error(`flatten-elpx failed: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
    });
}
