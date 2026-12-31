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
        return this.readEncoded(text, 0, true) ?? this.read(text);
    }

    /** A viewer parameter can hold either a filename or a URL that has its own escapes and fragment. */
    readParameter(text: string): (AssetPathMatch<T> & { nestedUrl?: boolean }) | null {
        const direct = this.readUrl(text);
        // Keep the PDF query or fragment in the caller's text, exactly as written.
        const [path] = text.slice(0, this.reach * 2).split(/%23|%3f|[\s"'<>\\?#&]/i, 1);
        const nestedUrl = /^%(?:23|3f)/i.test(text.slice(path.length)) || /%25[\da-f]{2}/i.test(path);
        if (direct && (!nestedUrl || direct.length > path.length)) return direct;

        // A space can also be "+" in a parameter
        const url = decodeUrlPath(path.replaceAll('+', ' '));
        const match = this.match(decodeUrlPath(url), path.length);
        return match ? { ...match, nestedUrl } : direct;
    }

    /** The longest path that starts `text` as part of a URL, if it takes more than `shortest`. */
    private readEncoded(text: string, shortest: number, inUrl = false): AssetPathMatch<T> | null {
        // Old HTML can contain literal spaces, even when a shorter attachment ends at the first one.
        // Query and fragment delimiters still end the URL path.
        const token = inUrl ? /^[^"<>\\?#\r\n\t]*/ : /^[^\s"<>\\?#]*/;
        const [encoded] = token.exec(text.slice(0, this.reach))!;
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

const SLASH = `(?:/|&(?:amp;)*(?:sol|#0*47|#x0*2f);)`;
const COLON = `(?::|&(?:amp;)*(?:colon|#0*58|#x0*3a);)`;
/** An e-mail, a message or a call. In "{tel:'...'}" it is only the name of a property. */
const CONTACT = String.raw`(?:mailto|sms|tel)${COLON}(?!\s|${QUOTE})`;
const REMOTE_START = String.raw`(?!asset:)(?:(?:[a-z][\w+.-]*${COLON})?${SLASH}${SLASH}|${CONTACT})`;

/**
 * The start of the URL of another website, or of a message. A path inside that URL is not a file of the project,
 * although there can be one with the same path: "https://example.com/viewer.html?file=content/resources/guide.pdf".
 * It has to be the first option of a marker, and `referenceMatches` skips the rest of the URL. A lookbehind in the
 * marker would do the same, but Safari 16.3 and earlier could not load any exporter then.
 */
export const REMOTE_URL = `(?<remote>${[
    // In the list of a srcset a space ends each URL, although the whole list is in quotes
    String.raw`srcset(?:\\{0,15}${QUOTE})?\s*[=:]\s*\\{0,15}${QUOTE}\s*${REMOTE_START}`,
    // After a letter it is an apostrophe: "l'https://example.com"
    String.raw`\w${SINGLE_QUOTE}${REMOTE_START}`,
    // What comes before a quote tells whether it opens a value: href="https://...", {"url": "https://..."}
    String.raw`(?:(?<before>[=:,([]\s*)|\\[nrt])?(?<backslashes>\\{0,15})(?<quote>${QUOTE})(?<space>\s*)${REMOTE_START}`,
    String.raw`(?<parenthesis>\(\s*)${REMOTE_START}`,
    String.raw`(?<parameter>[?&;#"'][\w.%+\[\]-]+=)${REMOTE_START}`,
    String.raw`(?:\w${COLON}|^|[\s=,>;]|\\[nrt])${SLASH}${SLASH}|(?:\b|\\[nrt])${CONTACT}`,
].join('|')})`;

const LESS_THAN = String.raw`(?:<|&(?:amp;)*(?:lt|#0*60|#x0*3c);|\\+u003c)`;
const GREATER_THAN = String.raw`(?:>|&(?:amp;)*gt;|\\+u003e)`;

/** The last tag of a text and what follows it, unless the tag opens a script or a style sheet: that is code. */
const LAST_TAG = new RegExp(
    // The values of its attributes can hold any character, even other tags
    String.raw`${LESS_THAN}(?!script|style)/?[a-z](?:(\\{0,15}${QUOTE})(?:(?!\1)[\s\S])*\1|` +
        String.raw`(?!\\{0,15}${QUOTE}|${GREATER_THAN})[\s\S])*${GREATER_THAN}` +
        String.raw`(?<words>(?:(?!${LESS_THAN}[a-z/])[\s\S])*)$`,
    'i',
);

/**
 * What follows a tag and is not words: the rest of a URL that has the tag inside, "?title=<b>x</b>&file=", or a quote
 * that opens a value and that nothing closes, {"url": "viewer.html?file=
 */
const NOT_WORDS = new RegExp(
    String.raw`^&(?:amp;)*[\w-]+=|[\s=(,:[{+](\\{0,15}(?:${QUOTE}|\x60))(?:(?!\1)(?:\\+[^\\]|[^\\]))*$`,
    'i',
);

/**
 * Whether a text ends among the words that a page shows: after a complete tag and out of any quotes. The data of an
 * activity can also be the content of an element, but its values are in quotes. Give it a few thousand characters at
 * most: Safari stops matching a group that is repeated more than that, without an error.
 */
export function endsInWords(text: string): boolean {
    const words = LAST_TAG.exec(text)?.groups?.words;
    return words !== undefined && !NOT_WORDS.test(words);
}

/**
 * What can end a URL in quotes: a quote, with the backslashes before it. And if nothing closes the URL, the next tag
 * with attributes, the next line or the end of a comment. A URL can hold a "<" that starts no tag ("?filter=score<3").
 * The other backslashes are here to go over a long series of them only once.
 */
const QUOTED_END = new RegExp(
    String.raw`(\\*)(${QUOTE})|(${LESS_THAN}[a-z][\w:-]*(?:\s|\\+[nrt])[^<>=&]*=)|([\r\n]|\*/)|\\+`,
    'gi',
);

/** What can end a URL without quotes. As the parameter of another URL, it also ends where the next one starts. */
const BARE_END = new RegExp(String.raw`[\s"\\()]|${LESS_THAN}(?=[a-z/!])|(${QUOTE}|\x60)`, 'gi');
const PARAMETER_END = new RegExp(`&|${BARE_END.source}`, 'gi');

const IS_SINGLE = new RegExp(SINGLE_QUOTE, 'i');
/** The rest of a URL after a quote that is part of it: "?q='a'&b=1". */
const URL_REST = /[\w.%]|&(?:amp;)*[\w.-]+=/iy;
/** What follows the quote that ends a value: the rest of a tag, of a script or of JSON, or the quote around it. */
const afterValue = (outer: string) =>
    new RegExp(
        String.raw`\s*(?:$|[,;:?+|)\]}<>]|/>|&(?:amp;)*[lg]t;|\\+u003[ce])|(?:\s+[\w:-]+){1,9}\s*(?:=|/?>)|\\*${outer}`,
        'iy',
    );
const AFTER_SINGLE = afterValue(DOUBLE_QUOTE);
const AFTER_DOUBLE = afterValue(SINGLE_QUOTE);

function continuesWith(pattern: RegExp, text: string, index: number): boolean {
    pattern.lastIndex = index;
    return pattern.test(text);
}

/** How many times a quote is escaped as an entity: 0 for ", 1 for &quot; and 2 for &amp;quot;. */
function countEscapes(quote: string): number {
    return quote.startsWith('&') ? quote.split('amp;').length : 0;
}

/** The length of the rest of a URL in quotes. `before` is what tells that they hold a value, unlike those of a text. */
function quotedLength(text: string, quote: string, backslashes: string, before?: string): number {
    const isSingle = IS_SINGLE.test(quote);
    // In a text it can be an apostrophe, which nothing closes: "<p>'https://example.com</p>"
    const isApostrophe = isSingle && !before;
    // What looks like the end, unless the quote that closes the URL comes later
    let end: number | undefined;
    for (const { 0: token, 1: slashes, 2: mark, 3: tag, 4: limit, index } of text.matchAll(QUOTED_END)) {
        if (tag || (limit && isApostrophe)) return end ?? index;
        if (limit) end ??= index;
        if (!mark) continue;

        const next = index + token.length;
        const isMarkSingle = IS_SINGLE.test(mark);
        const endsValue = continuesWith(isMarkSingle ? AFTER_SINGLE : AFTER_DOUBLE, text, next);
        if (isMarkSingle === isSingle) {
            const escapes = countEscapes(mark) - countEscapes(quote) || slashes.length - backslashes.length;
            // A quote that is escaped more times is part of the URL
            if (escapes > 0) continue;
            // It can also open the next value: title='a="https://example.com' alt="..."
            return end === undefined || (escapes === 0 && endsValue) ? index : end;
        }
        if (isApostrophe && !continuesWith(URL_REST, text, next)) return index;
        if (endsValue) end ??= index;
    }
    return end ?? text.length;
}

/** The length of the rest of a URL without quotes around it. */
function bareLength(text: string, isInParentheses: boolean, isParameter: boolean): number {
    let depth = 0;
    // The first quote of a text in the URL: "?list='a','b'"
    let opened = '';
    for (const { 0: token, 1: mark, index } of text.matchAll(isParameter ? PARAMETER_END : BARE_END)) {
        if (token === '(') depth++;
        else if (token === ')' && (depth || !isInParentheses)) depth--;
        else if (mark && mark === opened) opened = '';
        else if (!mark || !continuesWith(URL_REST, text, index + token.length)) return index;
        else opened = mark;
    }
    return text.length;
}

/** The matches of a marker, without those in the URL of another website. */
export function* referenceMatches(text: string, marker: RegExp): Generator<RegExpExecArray> {
    const context = '{{context_path}}/';
    let end = 0;
    for (const match of text.matchAll(marker)) {
        const { 0: found, index, groups } = match;
        const start = index + found.length;
        if (index < end && start <= end) {
            // A viewer of another website can show a file of the project, when the text says that it is one
            if (groups?.scheme || found.startsWith(context) || text.endsWith(context, index)) yield match;
        } else if (groups?.remote) {
            const { before, backslashes = '', quote, space, parenthesis, parameter } = groups;
            const following = text.slice(start);
            // In running text, a quote with a space after it closes something else: "5' https://example.com"
            const length =
                quote && (before || !space)
                    ? quotedLength(following, quote, backslashes, before)
                    : bareLength(following, !!parenthesis, !!parameter);
            end = start + length;
        } else {
            yield match;
        }
    }
}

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
    for (const match of referenceMatches(text, marker)) {
        if (match.index < position) continue;
        const start = match.index + match[0].length;
        const found = resolve(text.slice(start), match);
        if (!found) continue;
        result += text.slice(position, match.index) + found.value;
        position = start + found.length;
    }
    return result + text.slice(position);
}
