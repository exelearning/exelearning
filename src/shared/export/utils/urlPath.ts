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
    /** Whether a parameter holds the URL of the file, with its own escapes, instead of its path. */
    nestedUrl?: boolean;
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
    readParameter(text: string): AssetPathMatch<T> | null {
        const direct = this.readUrl(text);
        // Keep the PDF query or fragment in the caller's text, exactly as written.
        const [parameter] = text.slice(0, this.reach * 2).split(/%23|%3f|[\s"<>\\?#&]/i, 1);
        const hasOwnEnd = /^%(?:23|3f)/i.test(text.slice(parameter.length, parameter.length + 3));
        // An apostrophe can be part of the name or end the parameter
        for (let end = parameter.length; end > 0; end = parameter.lastIndexOf("'", end - 1)) {
            const path = parameter.slice(0, end);
            const nestedUrl = (hasOwnEnd && path === parameter) || /%25[\da-f]{2}/i.test(path);
            if (direct && (!nestedUrl || direct.length > end)) return direct;

            // A space can also be "+" in a parameter
            const match = this.match(decodeUrlPath(decodeUrlPath(path.replaceAll('+', ' '))), end);
            if (match) return { ...match, nestedUrl };
        }
        return direct;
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
    String.raw`(?:(?<opening>[=:,([]\s*)|\\[nrt])?(?<backslashes>\\{0,15})(?<quote>${QUOTE})(?<space>\s*)${REMOTE_START}`,
    String.raw`(?<parenthesis>\(\s*)${REMOTE_START}`,
    String.raw`(?<parameter>[?&;#"'][\w.%+\[\]-]+=)${REMOTE_START}`,
    String.raw`(?:\w${COLON}|^|[\s=,>;]|\\[nrt])${SLASH}${SLASH}|(?:\b|\\[nrt])${CONTACT}`,
].join('|')})`;

/** A space, or a line break or a tab that JSON writes as \n, \r or \t. And any number of them, even none. */
const SPACE = String.raw`(?:\s|\\+[nrt])`;
const SPACES = String.raw`\s*(?:\\+[nrt]\s*)*`;
const LESS_THAN = String.raw`(?:<|&(?:amp;)*(?:lt|#0*60|#x0*3c);|\\+u003c)`;
const GREATER_THAN = String.raw`(?:>|&(?:amp;)*gt;|\\+u003e)`;

/**
 * A tag without its end, unless it opens a script or a style sheet: that is code. The values of its attributes can hold
 * any character, even other tags.
 */
const TAG =
    String.raw`(?<start>${LESS_THAN})(?!script|style)/?[a-z](?:(?<mark>\\{0,15}${QUOTE})(?:(?!\k<mark>)[\s\S])*\k<mark>|` +
    String.raw`(?!\\{0,15}${QUOTE}|${GREATER_THAN})[\s\S])*`;
/** The last tag of a text and what follows it. */
const LAST_TAG = new RegExp(String.raw`${TAG}${GREATER_THAN}(?<words>(?:(?!${LESS_THAN}[a-z/])[\s\S])*)$`, 'i');
/** A text that ends inside a tag: in a value with quotes, which `open` holds, or out of them. */
const IN_TAG = new RegExp(String.raw`${TAG}(?:(?<open>\\{0,15}${QUOTE})(?:(?!\k<open>)[\s\S])*)?$`, 'i');

/** After a tag, the rest of a URL that has the tag inside: "?title=<b>x</b>&file=". */
const QUERY_REST = /^&(?:amp;)*[\w-]+=/i;
/** A quote, as it is or in JSON, or the sign of the templates of a script. */
const MARK = String.raw`\\{0,15}(?:${QUOTE}|\x60)`;
/**
 * A quote that opens a value and that nothing closes: {"url": "viewer.html?file=
 * After the signs of "a?" and "b&amp;" it can also close a text, but then no URL follows it.
 */
const OPEN_VALUE = new RegExp(
    String.raw`(?:[\s=(,:[{+]|[?!&|>;](?=${MARK}(?:$|[\w./{]))|\b(?:return|case))(${MARK})` +
        String.raw`(?<content>(?:(?!\1)(?:\\+[^\\]|[^\\]))*)$`,
    'i',
);
const ANY_MARK = new RegExp(MARK, 'i');
/** In CSS, the path can be out of any quotes. */
const CSS_URL = /\burl\(\s*$/i;
const IN_CSS_URL = /\burl\([^()]*$/i;
/** A letter, with the apostrophe that it can have before another one: "l'ete". */
const LETTER = String.raw`\p{L}(?:${SINGLE_QUOTE}(?=\p{L})|(?!${SINGLE_QUOTE}\p{L}))`;
/** What follows the end of a string in code: "a")return"b", "a".length. */
const AFTER_STRING = String.raw`[\s),;:\]}+=?!|&<>*-]|\.\p{L}`;
/** Words without a sign of code, and with complete quotations: Open "guide.pdf" and */
const plainWords = (sign: string) =>
    new RegExp(
        String.raw`^(?:${LETTER}|(?!${MARK}|${sign})[^\p{L}]|` +
            String.raw`(${MARK})(?!${AFTER_STRING})(?:${LETTER}|(?!${MARK})[^\p{L}])*\1)*$`,
        'iu',
    );
/**
 * The words before a quotation, and before the url() of some CSS that the page shows. In code there is something else
 * between a tag and the next value, the end of what has the tag: a quote without its pair, the sign of a template or
 * its "{", the "/" of a comment or the end of its line. And the data in an element starts with "{" or "[".
 */
const BEFORE_QUOTATION = plainWords(String.raw`[\r\n\\/{[]`);
const BEFORE_CSS_URL = plainWords(String.raw`\*/`);
/** A URL in quotes, from its query to a tag that is part of it: href="viewer.html?title=a */
const URL_QUERY = new RegExp(String.raw`(\\{0,15}${QUOTE})[\w./%+~:@-]*\?[\w.%+\[\]-]+=(?:(?!\1)[\s\S])*$`, 'i');
/** What starts a tag. In the URL of another website it is not a tag of the page. */
const TAG_START = new RegExp(LESS_THAN, 'gi');

/** The most characters to look at before a position, to know where it is. */
const BEFORE_LENGTH = 2000;
/** How many of them can belong to the same URL of another website. */
const URL_LENGTH = 100;

/** Whether what follows a tag ends in a value. A quotation is not one: Open "guide.pdf" and "viewer.html?file= */
function opensValue(words: string): boolean {
    if (CSS_URL.test(words)) return !BEFORE_CSS_URL.test(words);
    const value = OPEN_VALUE.exec(words);
    if (!value) return false;
    return ANY_MARK.test(value.groups!.content) || !BEFORE_QUOTATION.test(words.slice(0, value.index + 1));
}

/**
 * How many times the last tag of a text is escaped, 0 for "<p>" and 1 for "&lt;p&gt;", or -1 if the text does not end
 * among the words that a page shows: after a complete tag and out of any value. The data of an activity can also be
 * the content of an element, but its values are in quotes. Give it `BEFORE_LENGTH` characters at most: Safari stops
 * matching a group that is repeated many more times than that, without an error.
 */
function wordsLevel(text: string): number {
    const tag = LAST_TAG.exec(text);
    if (!tag) return -1;
    const { start, words } = tag.groups!;
    const isPartOfUrl = QUERY_REST.test(words) || URL_QUERY.test(text.slice(0, tag.index));
    return isPartOfUrl || opensValue(words) ? -1 : countEscapes(start);
}

/** Whether a text ends among the words that a page shows, with the same limit for its length. */
export function endsInWords(text: string): boolean {
    return wordsLevel(text) >= 0;
}

/** Whether the tag that starts a text is complete and the text ends after it, out of any value. */
function isAfterTag(text: string): boolean {
    const part = text.slice(-BEFORE_LENGTH);
    const words = LAST_TAG.exec(part)?.groups?.words;
    // A tag can hold others in its attributes: <img alt="<b>
    return words !== undefined && !IN_TAG.test(part) && !opensValue(words);
}

/**
 * How many times the "<" that ends a URL without quotes can be escaped, or -1 if the tags in the URL are part of it: in
 * the value of an attribute, such as a srcset, and in the url() of some CSS. Among the words of a page, an address can
 * have them as "&lt;b&gt;". `text` ends where the URL starts.
 */
function endLevel(text: string): number {
    const level = wordsLevel(text);
    if (level >= 0) return level;
    const { start, open } = IN_TAG.exec(text)?.groups ?? {};
    if (open || IN_CSS_URL.test(text)) return -1;
    return start ? countEscapes(start) : Infinity;
}

/**
 * What can end a URL in quotes: a quote, with the backslashes before it. And if nothing closes the URL, the next tag
 * that can have a path (one with attributes, a script or a style sheet), the next line (as it is or in JSON) or the
 * end of a comment. A URL can hold a "<" that starts no tag ("?filter=score<3") and, in the Internet Archive, an
 * asterisk between two slashes. The other backslashes are here to go over a long series of them only once.
 */
const LIMIT = String.raw`[\r\n]|\\+[nr]|\*/`;
const QUOTED_END = new RegExp(
    String.raw`(\\*)(${QUOTE})|(${LESS_THAN}(?:script|style|[a-z][\w:-]*${SPACE}[^<>=&]*=))|(${LIMIT})|/\*/\w|\\+`,
    'gi',
);

/** What can end a URL without quotes. As the parameter of another URL, it also ends where the next one starts. */
const BARE_END = new RegExp(String.raw`(${LESS_THAN})(?=[a-z/!])|(\\+u[\da-f]{4})|[\s"\\()]|(${QUOTE}|\x60)`, 'gi');
const PARAMETER_END = new RegExp(`&|${BARE_END.source}`, 'gi');

const IS_SINGLE = new RegExp(SINGLE_QUOTE, 'i');
/** The rest of a URL after a quote that is part of it: "?q='a'&b=1". */
const URL_REST = /[\w.%]|&(?:amp;)*[\w.-]+=/iy;
/** What follows the quote that ends a value: the rest of a tag, of a script or of JSON, or the quote around it. */
const afterValue = (outer: string) =>
    new RegExp(
        String.raw`${SPACES}(?:$|[,;:?+|)\]}<>]|/>|&(?:amp;)*[lg]t;|\\+u003[ce])|` +
            String.raw`(?:${SPACE}${SPACES}[\w:-]+){1,9}${SPACES}(?:=|/?>)|\\*${outer}`,
        'iy',
    );
const AFTER_SINGLE = afterValue(DOUBLE_QUOTE);
const AFTER_DOUBLE = afterValue(SINGLE_QUOTE);
/** The start of a text that can have a URL in quotes: a value, as in title="Photo: , or a comment. */
const TEXT_START = new RegExp(
    String.raw`(?:[=:,([{]\s*(${MARK})|(?:^|[>;{}]|${SPACE})/[/*])` +
        String.raw`(?:(?!${MARK}|${LESS_THAN}[a-z/]|${LIMIT})[\s\S])*$`,
    'i',
);
const COMMENT_END = new RegExp(LIMIT, 'y');

function continuesWith(pattern: RegExp, text: string, index: number): boolean {
    pattern.lastIndex = index;
    return pattern.test(text);
}

/** How many times a character is escaped as an entity: 0 for ", 1 for &quot; and 2 for &amp;quot;. */
function countEscapes(character: string): number {
    return character.startsWith('&') ? character.split('amp;').length : 0;
}

/** Whether the text that starts in `before` ends at a position of what follows. */
function endsText(before: string, following: string, position: number): boolean {
    const start = TEXT_START.exec(before);
    if (!start) return false;
    return start[1] ? following.startsWith(start[1], position) : continuesWith(COMMENT_END, following, position);
}

/**
 * The length of the rest of a URL. If it has a tag as those of `QUOTED_END`, `tag` is where the tag starts, and `first`
 * is the length when the tag is not part of the URL.
 */
interface UrlEnd {
    length: number;
    tag?: number;
    first?: number;
}

/** The end of a URL in quotes, where `groups` are those of its start and `before` is the text that precedes it. */
function quotedEnd(text: string, before: string, groups: Record<string, string | undefined>): UrlEnd {
    const { opening, backslashes = '', quote = '' } = groups;
    const isSingle = IS_SINGLE.test(quote);
    // In a text it can be an apostrophe, which nothing closes: "<p>'https://example.com</p>"
    const isApostrophe = isSingle && !opening;
    // What looks like the end, unless the quote that closes the URL comes later
    let end: number | undefined;
    let tag: number | undefined;
    for (const { 0: token, 1: slashes, 2: mark, 3: isTag, 4: limit, index } of text.matchAll(QUOTED_END)) {
        if (isApostrophe && (isTag || limit)) return { length: index };
        if (isTag) tag ??= index;
        // After a tag, only the quote that closes the URL tells where it ends
        const isPossibleEnd = tag === undefined;
        if (limit && isPossibleEnd) end ??= index;
        if (!mark) continue;

        const next = index + token.length;
        const isMarkSingle = IS_SINGLE.test(mark);
        const endsValue = continuesWith(isMarkSingle ? AFTER_SINGLE : AFTER_DOUBLE, text, next);
        if (isMarkSingle === isSingle) {
            const escapes = countEscapes(mark) - countEscapes(quote) || slashes.length - backslashes.length;
            // A quote that is escaped more times is part of the URL
            if (escapes > 0) continue;
            // It can also open the next value: title='a="https://example.com' alt="...". Or close another one, if the
            // text that has the URL ends before: title="a='https://example.com" alt="b'"
            if (end !== undefined && (escapes < 0 || !endsValue || endsText(before, text, end))) return { length: end };
            return tag === undefined ? { length: index } : { length: index, tag, first: end ?? tag };
        }
        if (isApostrophe && !continuesWith(URL_REST, text, next)) return { length: index };
        if (endsValue && isPossibleEnd) end ??= index;
    }
    return { length: end ?? tag ?? text.length };
}

/** The length of the rest of a URL without quotes around it. `before` ends with the start of the URL. */
function bareLength(text: string, before: string, isInParentheses: boolean, isParameter: boolean): number {
    let depth = 0;
    // The first quote of a text in the URL: "?list='a','b'"
    let opened = '';
    let level: number | undefined;
    const ends = text.matchAll(isParameter ? PARAMETER_END : BARE_END);
    for (const { 0: token, 1: lessThan, 2: character, 3: mark, index } of ends) {
        // JSON can write any character of the URL with its code
        if (character) continue;
        if (lessThan) {
            level ??= endLevel(before);
            if (countEscapes(lessThan) <= level) return index;
        } else if (token === '(') depth++;
        else if (token === ')' && (depth || !isInParentheses)) depth--;
        else if (mark && mark === opened) opened = '';
        else if (!mark || !continuesWith(URL_REST, text, index + token.length)) return index;
        else opened = mark;
    }
    return text.length;
}

/**
 * The matches of a marker, without those in the URL of another website, and the text before each one: `BEFORE_LENGTH`
 * characters at most, with only the end of those URLs and without the tags in them.
 */
export function* referenceMatches(
    text: string,
    marker: RegExp,
): Generator<{ match: RegExpExecArray; before: string; following: string }> {
    const context = '{{context_path}}/';
    // The end of the last URL of another website, as in `UrlEnd`
    let end = 0;
    let tag = 0;
    let first = 0;
    let before = '';
    let position = 0;
    const moveTo = (index: number) => {
        const urlEnd = Math.min(Math.max(position, end), index);
        before += text.slice(Math.max(position, urlEnd - URL_LENGTH), urlEnd).replace(TAG_START, '_');
        before += text.slice(Math.max(urlEnd, index - BEFORE_LENGTH), index);
        before = before.slice(-BEFORE_LENGTH);
        position = index;
    };
    for (const match of text.matchAll(marker)) {
        const { 0: found, index, groups } = match;
        const start = index + found.length;
        // After what looks like its end, only a tag that is complete tells that the URL goes on:
        // "?q=<b class='a'>b</b>&file=". If not, what starts with it is a text with tags: "https://example.com <img src="
        // The marker can include the quote that opens a value: {"url":"https://
        if (index < end && index >= first && !isAfterTag(text.slice(tag, start))) end = first;
        const isInUrl = index < end && start <= end;
        // A viewer of another website can show a file of the project, when the text says that it is one
        if (isInUrl && !(groups?.scheme || found.startsWith(context) || text.endsWith(context, index))) continue;

        moveTo(index);
        const following = text.slice(start);
        if (isInUrl || !groups?.remote) {
            yield { match, before, following };
            continue;
        }

        const { quote, opening, space, parenthesis, parameter } = groups;
        // In running text, a quote with a space after it closes something else: "5' https://example.com"
        const url: UrlEnd =
            quote && (opening || !space)
                ? quotedEnd(following, before, groups)
                : { length: bareLength(following, before + found, !!parenthesis, !!parameter) };
        moveTo(start);
        end = start + url.length;
        tag = start + (url.tag ?? url.length);
        first = start + (url.first ?? url.length);
    }
}

/**
 * Replace every reference that starts with `marker`, except in a `REMOTE_URL`. `resolve` gets the text after the
 * marker and says what to write and how much of that text it replaces, or null to leave the reference alone.
 */
export function replaceReferences(
    text: string,
    marker: RegExp,
    resolve: (following: string, match: RegExpMatchArray, before: string) => { value: string; length: number } | null,
): string {
    let result = '';
    let position = 0;
    for (const { match, before, following } of referenceMatches(text, marker)) {
        if (match.index < position) continue;
        const found = resolve(following, match, before);
        if (!found) continue;
        result += text.slice(position, match.index) + found.value;
        position = match.index + match[0].length + found.length;
    }
    return result + text.slice(position);
}
