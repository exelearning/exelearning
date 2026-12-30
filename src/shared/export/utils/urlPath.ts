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

/** Quotes, as they are or as entities, whatever the times that the text is escaped. */
const SINGLE_QUOTE = `(?:'|&(?:amp;)*(?:apos|#0*39|#x0*27);)`;
const DOUBLE_QUOTE = `(?:"|&(?:amp;)*(?:quot|#0*34|#x0*22);)`;
const QUOTE = `(?:${SINGLE_QUOTE}|${DOUBLE_QUOTE})`;

const REMOTE_START = String.raw`(?!asset:)(?:(?:[a-z][\w+.-]*:)?//|mailto:)`;

/** What ends a URL besides its quote: markup, a line break, an escape of JSON or a reference to a file of the project. */
const URL_END = String.raw`[<>\\\r\n]|&(?:amp;)*[lg]t;|asset://|\{\{context_path\}\}`;

/** The rest of a URL after a quote that is part of it: "?q='a'&b=1". */
const URL_REST = String.raw`(?:[\w.%/]|&(?:amp;)*[\w.-]+=)`;
const BARE_URL_END = String.raw`["\s]|${QUOTE}(?!${URL_REST})|${URL_END}`;

/**
 * The longest URL to expect. The data of an audio can look like one ("base64,//uQx..."), and the engine of Safari and
 * Bun finds nothing else in a text when a match goes on for that long.
 */
const URL_LENGTH = '{0,5000}';

/**
 * The whole URL of another website, or of an e-mail. A path inside it is not a file of the project, although there can
 * be one with the same path: "https://example.com/viewer.html?file=content/resources/guide.pdf". As the first option of
 * a marker, `replaceReferences` leaves these URLs alone. A lookbehind in the marker would do the same, but Safari 16.3
 * and earlier could not load any exporter then.
 */
export const REMOTE_URL = `(?<remote>${[
    // In double quotes it goes on to the same quote, with spaces and all. A quote with more backslashes before it is
    // part of the URL: the text is JSON.
    String.raw`(?<escape>\\{0,15})(?<quote>${DOUBLE_QUOTE})${REMOTE_START}` +
        String.raw`(?:\k<escape>\\+${QUOTE}|(?!\k<quote>|"|${URL_END})[\s\S])${URL_LENGTH}`,
    // The same in single quotes. But it can be an apostrophe that nothing closes ("l'https://example.com"), so a double
    // quote also ends the URL, unless the rest of a URL follows it.
    String.raw`\\{0,15}(?<apostrophe>${SINGLE_QUOTE})${REMOTE_START}` +
        String.raw`(?:(?:\\+${QUOTE}|${DOUBLE_QUOTE})(?=,?${URL_REST})|(?!\k<apostrophe>|'|${DOUBLE_QUOTE}|${URL_END})[\s\S])${URL_LENGTH}`,
    // As a parameter of a URL of the project it goes on to the next parameter
    String.raw`[?&;#"'][\w.-]+=${REMOTE_START}(?:(?!${BARE_URL_END})[^&])${URL_LENGTH}`,
    // Anywhere else, such as the list of a srcset, it goes on to a space or to the parenthesis that closes url()
    String.raw`(?:(?:\w:|^|[\s=,(>;]|\\[nrt])//|mailto:|srcset(?:\\{0,15}${QUOTE})?\s*[=:]\s*\\{0,15}${QUOTE}${REMOTE_START})` +
        String.raw`(?:\((?:(?!${BARE_URL_END})[^()]){0,200}\)|(?!${BARE_URL_END})[^)])${URL_LENGTH}`,
].join('|')})`;

/**
 * Replace every reference that starts with `marker`, except in a `REMOTE_URL`. `resolve` gets the text after the
 * marker and says what to write and how much of that text it replaces, or null to leave the reference alone.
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
        const isOurs = match.index >= position && !match.groups?.remote;
        const found = isOurs ? resolve(text.slice(start), match) : null;
        if (!found) continue;
        result += text.slice(position, match.index) + found.value;
        position = start + found.length;
    }
    return result + text.slice(position);
}
