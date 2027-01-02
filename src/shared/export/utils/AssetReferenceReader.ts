/**
 * AssetReferenceReader
 *
 * Finds the asset that an `asset://` reference names. Whoever writes a reference, whoever packs
 * its file and whoever loads it for printing share this reader, so they all pick the same asset.
 */

import { AssetPathReader, endsPath } from './urlPath';

export class AssetReferenceReader {
    private readonly filenames: Map<string, string>;
    private readonly byId: AssetPathReader<string>;

    /**
     * @param filenames - Original filename of each asset id. The ids of the command line are paths.
     */
    constructor(filenames: Map<string, string>) {
        const ids = [...filenames.keys()];
        this.filenames = filenames;
        this.byId = new AssetPathReader([
            ...ids.map(id => [id, id] as const),
            // Legacy packages name the files of resources/ without that folder.
            ...ids.filter(id => id.startsWith('resources/')).map(id => [id.slice(10), id] as const),
        ]);
    }

    /**
     * Read the text that follows `asset://`.
     *
     * Supported formats:
     * - uuid, uuid.ext (the editor)
     * - uuid/filename (the interactive video, and older projects)
     * - path/filename (command line)
     *
     * @returns The id of the asset and how many characters of the text name it, or null
     */
    read(text: string): { id: string; length: number } | null {
        const exact = this.byId.read(text);
        if (exact) return { id: exact.value, length: exact.length };

        const [match, uuid, id = uuid ?? ''] = /^(?:([a-f0-9-]{36})|([\w-]+))(?:\.[a-z0-9]+)?/i.exec(text) ?? [''];
        const filename = this.filenames.get(id);
        if (filename !== undefined) {
            return { id, length: match.length + filenameLength(text.slice(match.length), filename) };
        }
        if (uuid) return null;

        // Only a fully encoded path is explicit. Legacy paths such as "./%20photo.png"
        // still need the filename lookup below.
        const explicit = /^\.\/(?:%[\dA-F]{2}\/?)+/.exec(text);
        if (explicit && endsPath(text, explicit[0].length)) return null;

        // Some legacy content names a folder that the file is not in.
        const folder = /^[^\s"'<>\\?#)]*\//.exec(text)?.[0].length ?? 0;
        const file = folder > 0 ? this.byId.read(text.slice(folder)) : null;
        return file && { id: file.value, length: folder + file.length };
    }
}

/** Length of the "/filename" that can follow the id of an asset. */
function filenameLength(text: string, filename: string): number {
    if (!text.startsWith('/')) return 0;
    const names = [filename, JSON.stringify(filename).slice(1, -1)];
    const current = new AssetPathReader(names.map(name => [name, name] as const)).read(text.slice(1));
    if (current) return current.length + 1;

    // The file was renamed since. Its old name goes on to the extension, the same one if possible.
    const [name] = /^(?:[^"'<>\\]|'(?![\s>),;]|$))*/.exec(text)!;
    const extension = /\.[a-z0-9]+$/i.exec(filename)?.[0].toLowerCase();
    const ends = [...name.matchAll(/\.[a-z0-9]{1,8}/gi)].filter(end => endsPath(text, end.index + end[0].length));
    const end = ends.find(([found]) => found.toLowerCase() === extension) ?? ends[0];
    return end ? end.index + end[0].length : /^\S*/.exec(name)![0].length;
}
