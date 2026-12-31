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
 * with `_2`, `_3` suffixes (on a folder when a file blocks that
 * folder or embedded files need to stay together), and rewrites every
 * reference inside the textual files of the package (`content.xml`,
 * `index.html`, `html/*.html` and the download manifest). If the only
 * directory keeping an embedded page and its dependencies together is
 * the ODE folder itself, a conflicting name leaves that folder intact.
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
import { parseFragment } from 'parse5';
import { escapeXml } from '../src/shared/export/generators/OdeXmlGenerator';
import {
    AssetPathReader,
    encodeEveryByte,
    encodeUrlPath,
    REMOTE_URL,
    replaceReferences,
    writeAssetPath,
    type AssetPathMatch,
} from '../src/shared/export/utils/urlPath';

const RESOURCES = 'content/resources/';
const MANIFEST = 'libs/elpx-manifest.js';

/** A file of an ODE folder. It moves to `target`, unless something else has that name. */
interface Source {
    path: string;
    folder: string;
    target: string;
    key: string;
    hash: string;
}

/** Where a file moves to. */
interface Move {
    name: string;
    /** Adds the suffix of the new name, if it has one, to a path that can be written in another way. */
    rename: (path: string) => string;
    /** Whether a reference to the file can also be read as the name of another file of its ODE folder. */
    hasTwin: boolean;
}

/** What a program can read in a text, and where each of its characters starts in that text. */
interface Reading {
    text: string;
    starts: number[];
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

/** An entity, with the rules of an attribute ("?a=1&copy=2" has none), or an escape of JSON. */
const ESCAPE =
    /(&(?:#\d+;?|#[xX][\dA-Fa-f]+;?|[A-Za-z][A-Za-z\d]*(?:;|(?![A-Za-z\d=])))|\\(?:["\\/bfnrt]|u[\dA-Fa-f]{4}))/;
const entities = new Map<string, string>();

/** What an escape stands for. An entity that does not exist, such as "&foo;", is plain text. */
function undoEscape(escaped: string): string {
    if (escaped.startsWith('\\')) return JSON.parse(`"${escaped}"`);
    let text = entities.get(escaped);
    if (text === undefined) {
        const [element] = parseFragment(`<p title="${escaped}">`).childNodes;
        text = 'attrs' in element ? element.attrs[0].value : escaped;
        entities.set(escaped, text);
    }
    return text;
}

/**
 * Everything that a program can read in a text: the text as it is, and with its escapes undone once,
 * twice... until there are none left. HTML in the JSON of an attribute, for example, is escaped twice.
 */
function getReadings(text: string): Reading[] {
    let last: Reading = { text, starts: Array.from({ length: text.length + 1 }, (_, index) => index) };
    const readings = [last];
    for (;;) {
        const next: Reading = { text: '', starts: [] };
        let position = 0;
        // The odd parts are the escapes
        for (const [index, part] of last.text.split(ESCAPE).entries()) {
            const value = index % 2 ? undoEscape(part) : part;
            for (let i = 0; i < value.length; i++) {
                next.starts.push(last.starts[value === part ? position + i : position]);
            }
            next.text += value;
            position += part.length;
        }
        if (next.text === last.text) return readings;
        next.starts.push(last.starts[position]);
        readings.push(next);
        last = next;
    }
}

/** A name with nothing left to undo and in lower case: two names that a program can mix up have the same key. */
function getKey(name: string): string {
    return getReadings(name).pop()!.text.toLowerCase();
}

/** Add a suffix before the extension of a path, or to the folder with that index, however the path is written. */
function addSuffix(name: string, suffix: string, folder: number): string {
    const { text, starts } = getReadings(name).pop()!;
    const end =
        folder < 0 ? text.length - path.posix.extname(text).length : text.split('/', folder + 1).join('/').length;
    return name.slice(0, starts[end]) + suffix + name.slice(starts[end]);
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
    moves: Map<string, Move>;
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

    const sources: Source[] = [];
    const filesToUpdate = new Set<string>();
    // What the new package has in content/resources/. The keys ignore the letter case, as the
    // exporter does for packages extracted on Windows.
    const files = new Map<string, { name: string; hash: string }[]>();
    const folders = new Set<string>();
    const parents = (key: string) => {
        const result: string[] = [];
        for (let end = key.indexOf('/'); end >= 0; end = key.indexOf('/', end + 1)) result.push(key.slice(0, end));
        return result;
    };
    const addFolders = (key: string) => {
        for (const parent of parents(key)) folders.add(parent);
    };
    const addFile = (name: string, hash: string) => {
        const key = getKey(name);
        files.set(key, [...(files.get(key) ?? []), { name, hash }]);
        addFolders(key);
    };

    for (const [p, data] of Object.entries(unzipped)) {
        if (p.endsWith('/')) continue;

        if (p === 'content.xml' || p === 'index.html' || (p.startsWith('html/') && p.endsWith('.html'))) {
            filesToUpdate.add(p);
            continue;
        }

        if (!p.startsWith(RESOURCES)) continue;
        const hash = sha256(data);
        const m = p.match(firstLevelSubfolder);
        if (m && ODE_ID_FOLDER.test(m[1])) {
            sources.push({ path: p, folder: m[1], target: m[2], key: getKey(m[2]), hash });
        } else {
            // Root files and user folders keep their names regardless of ZIP order.
            addFile(p.slice(RESOURCES.length), hash);
        }
    }

    // The text of a reference does not always tell "a&b.png" from "a&amp;b.png": it depends on how many times
    // it is escaped. When both are in the same ODE folder they get the same suffix. The references only have to
    // lose the folder, and every program goes on reading the name that it read.
    const paths = new Set(sources.map(source => source.path));
    const groups = new Map<string, Source[]>();
    for (const source of sources) {
        const readings = getReadings(source.target).map(({ text }) => `${RESOURCES}${source.folder}/${text}`);
        const last = readings.filter(reading => paths.has(reading)).pop()!;
        groups.set(last, [...(groups.get(last) ?? []), source]);
    }

    // Do not change HTML, CSS or other embedded files to patch their relative links. When a
    // dependency collides, keep the files of the same ODE together under their common parent.
    const packages = new Map<string, string[]>();
    for (const { folder, key } of sources) {
        if (/\.(?:x?html?|css|svg|m?js)$/.test(key)) packages.set(folder, []);
    }
    for (const { folder, target } of sources) packages.get(folder)?.push(target);
    const linked = new Map<string, string>();
    const atRoot = new Map<string, Source[][]>();
    for (const [folder, names] of packages) {
        if (names.length < 2) continue;
        // The names as they are: "a&b" and "a&amp;b" are two folders, although they have the same key
        const common = parents(names[0])
            .reverse()
            .find(parent => names.every(name => name.startsWith(parent + '/')));
        if (common) linked.set(folder, getKey(common));
        else atRoot.set(folder, []);
    }

    // Reserve original targets before assigning suffixes. A bundle with no common subdirectory
    // may need to stay inside its ODE folder. Never move a different file into that folder.
    const reserved = new Set([...atRoot.keys()].map(folder => folder.toLowerCase()));
    const targets = new Set(sources.map(source => source.key));
    for (const folder of reserved) folders.add(folder);
    const blocksDirectory = (key: string) => files.has(key) || reserved.has(key);
    const hasFileParent = (key: string) => parents(key).some(blocksDirectory);
    const collides = ({ key, target, hash }: Source) =>
        folders.has(key) ||
        hasFileParent(key) ||
        files.get(key)?.some(file => file.name !== target || file.hash !== hash);
    for (const source of sources) {
        if (!atRoot.has(source.folder)) addFolders(source.key);
    }

    // Plan the moves before writing any file. A file can also block an entire folder even
    // when it contains no embedded document. In either case all siblings need the same move.
    const blocked = new Set<string>();
    const claimed = new Map<string, Source>();
    for (const source of sources) {
        const { key, folder } = source;
        if (atRoot.has(folder)) continue;
        const previous = claimed.get(key);
        if (!previous) claimed.set(key, source);
        const taken =
            previous &&
            previous.folder !== folder &&
            (previous.hash !== source.hash || previous.target !== source.target);
        if (!taken && !collides(source)) continue;
        const parent = parents(key).find(name => blocksDirectory(name) || linked.get(folder) === name);
        if (parent !== undefined) blocked.add(folder + '/' + parent);
    }

    const directories = new Map<string, string>();
    const directoryRename = (source: Source): Move['rename'] => {
        const parent = parents(source.key).find(name => blocked.has(source.folder + '/' + name));
        if (parent === undefined) return name => name;

        const id = source.folder + '/' + parent;
        let suffix = directories.get(id);
        if (!suffix) {
            let number = 2;
            do {
                suffix = '_' + number++;
            } while (files.has(parent + suffix) || folders.has(parent + suffix) || targets.has(parent + suffix));
            directories.set(id, suffix);
            folders.add(parent + suffix);
        }
        const index = parent.split('/').length - 1;
        return name => addSuffix(name, suffix, index);
    };

    // Reserve all relocated paths before assigning any file suffixes, regardless of ZIP order.
    const relocate = new Map<Source, Move['rename']>();
    for (const source of sources) {
        if (atRoot.has(source.folder)) continue;
        const rename = directoryRename(source);
        relocate.set(source, rename);
        const key = getKey(rename(source.target));
        targets.add(key);
        addFolders(key);
    }

    const moves = new Map<string, Move>();
    const renamed = new Set<string>();
    let duplicates = 0;
    for (const group of groups.values()) {
        const pending = atRoot.get(group[0].folder);
        if (pending) {
            pending.push(group);
            continue;
        }
        const hasTwin = group.length > 1;
        const inFolder = relocate.get(group[0])!;
        const original = getKey(inFolder(group[0].target));
        let rename = inFolder;
        /** The same file, if it is already there. Another copy would only take up space. */
        const findCopy = ({ target, hash }: Source) => {
            const name = rename(target);
            // A reference that escapes the name keeps the letter case of the name
            const isExact = hasTwin || /[&<>"'\\]|\P{ASCII}/u.test(name);
            const isSameName = (other: string) =>
                isExact ? other === name : other.toLowerCase() === name.toLowerCase();
            return files.get(getKey(name))?.find(file => file.hash === hash && isSameName(file.name));
        };
        const isFree = () => {
            const names = group.map(source => rename(source.target));
            const key = getKey(names[0]);
            const existing = files.get(key);
            if (!existing) return !folders.has(key) && !hasFileParent(key) && (key === original || !targets.has(key));
            const spellings = names.map(name => name.toLowerCase());
            return group.every(findCopy) && existing.every(file => spellings.includes(file.name.toLowerCase()));
        };
        for (let suffix = 2; !isFree(); suffix++) rename = name => addSuffix(inFolder(name), `_${suffix}`, -1);

        for (const source of group) {
            const copy = findCopy(source);
            const name = copy?.name ?? rename(source.target);
            if (copy) duplicates++;
            else addFile(name, source.hash);
            if (rename(source.target) !== source.target) renamed.add(source.target);
            moves.set(source.path, { name, rename, hasTwin });
        }
    }

    // A page directly under the ODE has no directory we can suffix. Flatten it only if
    // all its files can keep their exact names after the other moves, regardless of ZIP order.
    for (const bundle of atRoot.values()) {
        if (bundle.some(group => group.some(collides))) continue;
        for (const group of bundle) {
            for (const { path, target, key, hash } of group) {
                if (files.get(key)?.some(file => file.name === target && file.hash === hash)) duplicates++;
                else addFile(target, hash);
                moves.set(path, { name: target, rename: name => name, hasTwin: group.length > 1 });
            }
        }
    }

    return {
        moves,
        filesToUpdate,
        stats: { resourceFiles: sources.length, duplicates, conflicts: renamed.size, referencesUpdated: 0 },
    };
}

/** Rewrite paths once against the original text. A new name must never be treated as another source. */
function makeReferenceUpdater(moves: Map<string, Move>, entries: string[]) {
    // A moved file can make an existing reference ambiguous. Read against the old
    // names and check each XML reference against the complete destination package.
    const files = entries
        .filter(key => key.startsWith(RESOURCES) && !key.endsWith('/'))
        .map((key): [string, Move | undefined] => [key.slice(RESOURCES.length), moves.get(key)]);
    const paths = new AssetPathReader(files);
    const targets = new AssetPathReader(files.map(([path, move]) => [move?.name ?? path, true] as const));

    /** The file that a text starts with, however many times the text is escaped. */
    const find = (text: string, isPage: boolean, isEscaped: boolean, isParameter: boolean) => {
        // Each level of escaping makes the name longer
        const readings = getReadings(text.slice(0, paths.reach * 4));
        // No program reads an escaped text as it is. It comes last, for a name that nobody escaped.
        if (isEscaped) readings.push(readings.shift()!);
        let best: (AssetPathMatch<Move | undefined> & { nestedUrl?: boolean }) | null = null;
        for (const { text, starts } of readings) {
            const match = isParameter ? paths.readParameter(text) : isPage ? paths.readUrl(text) : paths.read(text);
            const length = match ? starts[match.length] : 0;
            if (match && length > (best?.length ?? 0)) best = { ...match, length };
        }
        return best;
    };

    /** Whether the importer, which only undoes the escapes of XML, reads this file or none, but not another one. */
    const isClear = (text: string, name: string, isEscaped: boolean) => {
        const [literal, unescaped = literal] = getReadings(text);
        const read = targets.read((isEscaped ? unescaped : literal).text);
        return !read || read.path === name;
    };

    // A path starts anywhere except inside a longer one: another website, or a folder of the author.
    // The "n" of a line break in JSON ("\n") is not part of a path.
    const slash = '(?:/|%2F)';
    const start = String.raw`(?:(?<![\w./-])|(?<=\\[nrt]))(?:\.\.?${slash})*`;
    const root = String.raw`(?<=^|[\s"'(,=:;>|[{]|\\[nrt])${slash}`;
    // It can omit the resources/ prefix or be a percent-encoded query parameter. Bare ODE paths
    // start with a timestamp, or %3 followed by a digit when fully encoded.
    const marker = new RegExp(
        String.raw`${REMOTE_URL}|\{\{context_path\}\}/(?:(?:content/)?resources/)?|` +
            String.raw`(?:${root}|${start})(?:(?:content${slash})?resources${slash}|(?=\d{14}|%3\d))`,
        'gi',
    );

    return (content: string, isPage: boolean) => {
        let replacements = 0;
        const rewrite = (part: string, isEscaped: boolean) =>
            replaceReferences(part, marker, (text, [prefix]) => {
                const isParameter = /%2F$/i.test(prefix);
                const isUrl = isPage || isParameter;
                const found = find(text, isPage, isEscaped, isParameter);
                if (!found) return null;

                const { path, value: move, length } = found;
                const name = move?.name ?? path;
                const original = text.slice(0, length);
                const isEscapedName = /[&\\]/.test(original);
                const withoutFolder = () => move!.rename(original.replace(/^.*?(?:\/|%2F)/i, ''));

                let written = original;
                if (move?.hasTwin && isEscapedName) {
                    written = withoutFolder();
                } else if (isUrl) {
                    const pathUrl = encodeUrlPath(name);
                    const url = found.nestedUrl ? encodeUrlPath(pathUrl) : pathUrl;
                    if (move) written = isParameter ? url.replaceAll('/', '%2F') : url;
                } else {
                    // It has every byte encoded if the text could not hold the name
                    const plain = writeAssetPath(name);
                    if (plain !== name) written = plain;
                    else if (move) written = isEscapedName ? withoutFolder() : isEscaped ? escapeXml(name) : name;
                }
                if (!isUrl) {
                    const following = text.slice(length, length + targets.reach);
                    if (!isClear(written + following, name, isEscaped)) written = encodeEveryByte(name);
                    if (!isClear(written + following, name, isEscaped)) written = './' + written;
                }
                if (written !== original) replacements++;
                // Go on after the whole path, also when it stays the same: a folder can look like the
                // start of another reference.
                return { value: prefix + written, length };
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
function updateManifest(source: string, moves: Map<string, Move>) {
    const match = /window\.__ELPX_MANIFEST__\s*=\s*(\{[\s\S]*\})(\s*;?\s*)$/.exec(source);
    if (!match) throw new Error('Unrecognized ' + MANIFEST);
    const manifest = JSON.parse(match[1]);
    if (!Array.isArray(manifest.files) || !manifest.files.every((file: unknown) => typeof file === 'string')) {
        throw new Error('Invalid file list in ' + MANIFEST);
    }

    let replacements = 0;
    const files = new Set<string>();
    for (const file of manifest.files) {
        const name = moves.get(file)?.name;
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

    const { moves, filesToUpdate, stats } = analyze(unzipped);

    if (moves.size === 0) {
        // Nothing to flatten
        if (inputPath !== outputPath) {
            await fs.copyFile(inputPath, outputPath);
        }
        return stats;
    }

    const updateReferences = makeReferenceUpdater(moves, Object.keys(unzipped));
    const newZip: Record<string, Uint8Array> = {};
    const addedResources = new Set<string>();
    const decoder = new TextDecoder('utf-8');
    const encoder = new TextEncoder();
    let referencesUpdated = 0;

    for (const [p, data] of Object.entries(unzipped)) {
        if (p.endsWith('/')) continue;

        const newName = moves.get(p)?.name;
        if (newName !== undefined) {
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
                p === MANIFEST ? updateManifest(text, moves) : updateReferences(text, p !== 'content.xml');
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
