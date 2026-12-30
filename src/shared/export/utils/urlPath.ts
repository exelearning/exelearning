/**
 * How the path of a file is written, and how it is found again (ADR-2966-01).
 *
 * ZIP entries, the preview file map and content.xml hold the path as it is. HTML and package
 * manifests hold a URL, where characters such as `#`, `?` or `%` mean something else, so there
 * the path is percent-encoded.
 */

/** Percent-encode a path for a URL, leaving nothing that quotes, CSS or HTML entities could end. */
export function encodeUrlPath(path: string): string {
    return (
        path
            // encodeURIComponent rejects a lone surrogate. The ZIP stores it as U+FFFD too.
            .replace(/\p{Cs}/gu, '\uFFFD')
            .split('/')
            .map(encodeURIComponent)
            .join('/')
            .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    );
}

/** Percent-encode every byte, letters included, so that nobody takes the result for another name. */
export function encodeEveryByte(path: string): string {
    return Array.from(new TextEncoder().encode(path), byte =>
        byte === 0x2f ? '/' : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`,
    ).join('');
}

/** Decode a percent-encoded path once. Text that is not valid encoding is a literal name. */
export function decodeUrlPath(path: string): string {
    try {
        return decodeURIComponent(path);
    } catch {
        return path;
    }
}

/**
 * What can follow a path: the end, a space, punctuation, or the start of the rest of a URL, such as
 * the next parameter in "viewer.html?file=guide.pdf&amp;page=2". HTML inside the data of an attribute
 * has its entities escaped again: the quote that ends a path can be "&amp;quot;".
 */
const AFTER_PATH =
    /$|[\s"'`<>\\#?!)\]}|,;:]|[^\p{ASCII}\p{L}\p{M}\p{N}]|\.+(?=$|[\s"'<\\])|\.*&(?:amp;)*(?:quot|apos|lt|gt|nbsp|#\w+);|&(?:amp;)*[\w-]+=/iuy;

/** Whether a path that ends at `index` is complete, instead of the start of a longer name. */
export function endsPath(text: string, index: number): boolean {
    AFTER_PATH.lastIndex = index;
    return AFTER_PATH.test(text);
}

/** A file found at the start of a text, and how many characters of the text name it. */
export interface AssetPathMatch<T> {
    path: string;
    value: T;
    length: number;
}

/**
 * Finds a known path at the start of a text.
 *
 * A name can hold the very characters that end a URL ("guide#1.pdf#page=2", "l'ete.png"), so its
 * end cannot be told from the text alone. The longest known path wins, first as it is and then
 * percent-encoded. The importer of the browser has a twin in public/app/yjs/AssetManager.js:
 * keep both in sync.
 */
export class AssetPathReader<T> {
    /** Up to nine characters per code unit, plus an optional current-directory segment. */
    readonly reach: number;
    private readonly byPath = new Map<string, T>();
    private readonly lengths: number[];

    /** The first entry wins when two of them share a path. */
    constructor(entries: Iterable<readonly [path: string, value: T]>) {
        for (const [path, value] of entries) {
            if (path && !this.byPath.has(path)) this.byPath.set(path, value);
        }
        this.lengths = [...new Set(Array.from(this.byPath.keys(), path => path.length))].sort((a, b) => b - a);
        this.reach = (this.lengths[0] ?? 0) * 9 + 2;
    }

    /** The file whose path starts `text`, and how many characters of the text name it. */
    read(text: string): AssetPathMatch<T> | null {
        const length =
            this.lengths.find(
                end => end <= text.length && endsPath(text, end) && this.byPath.has(text.slice(0, end)),
            ) ?? 0;
        return this.readEncoded(text, length) ?? this.match(text.slice(0, length), length);
    }

    /** The same in a page, where the path is part of a URL: `#` ends it and `%20` is a space. */
    readUrl(text: string): AssetPathMatch<T> | null {
        return this.readEncoded(text, 0) ?? this.read(text);
    }

    /** The longest path that starts `text` as part of a URL, if it takes more than `shortest`. */
    private readEncoded(text: string, shortest: number): AssetPathMatch<T> | null {
        const [encoded] = /^[^\s"<>\\?#]*/.exec(text.slice(0, this.reach))!;
        for (let end = encoded.length; end > shortest; end--) {
            if (!endsPath(text, end)) continue;
            // Only remove the disambiguating segment on the encoded lookup. The literal
            // spelling still takes precedence for files in packages from earlier versions.
            const path = text
                .slice(0, end)
                .replace(/^(content\/resources\/|resources\/)?\.\/(?=(?:%[\dA-F]{2}\/?)+$)/, '$1');
            const found = this.match(decodeUrlPath(path), end);
            if (found) return found;
        }
        return null;
    }

    private match(path: string, length: number): AssetPathMatch<T> | null {
        return this.byPath.has(path) ? { path, value: this.byPath.get(path) as T, length } : null;
    }
}

/** What an attribute, JSON or XML cannot hold as it is. Our XML parser turns U+2028 and U+2029 into line breaks. */
const NOT_LITERAL = /["<>\\\u2028\u2029\p{Cc}\p{Cs}]/u;

/**
 * Write a path outside a URL, in content.xml or in an `asset://` reference of the command line.
 *
 * It stays as it is, which is what released versions look for, except when the text around it
 * could not hold it, or when `reader` would take it and the text that follows for another file.
 */
export function writeAssetPath(path: string, following = '', reader?: AssetPathReader<unknown>): string {
    const tail = following.slice(0, reader?.reach ?? 0);
    const read = reader?.read(path + tail);
    if (!NOT_LITERAL.test(path) && (!read || read.path === path)) return path;

    // Even an all-byte spelling can be the literal name of a different attachment.
    // A current-directory segment keeps the same target without renaming either ZIP entry.
    const encoded = encodeEveryByte(path);
    const other = reader?.read(encoded + tail);
    return other && other.path !== path ? './' + encoded : encoded;
}

/**
 * Replace every reference that starts with `marker`. `resolve` gets the text after the marker and
 * says what to write and how much of that text it replaces, or null to leave the reference alone.
 */
export function replaceReferences(
    text: string,
    marker: RegExp,
    resolve: (following: string, match: RegExpMatchArray) => { value: string; length: number } | null,
): string {
    let result = '';
    let position = 0;
    for (const match of text.matchAll(marker)) {
        const start = match.index + match[0].length;
        const found = match.index < position ? null : resolve(text.slice(start), match);
        if (!found) continue;
        result += text.slice(position, match.index) + found.value;
        position = start + found.length;
    }
    return result + text.slice(position);
}
