import { asString, isRecord } from './data';

/**
 * A text of the author that may have format. A string is plain text and an object is HTML: it is stored, never guessed,
 * because in a question about HTML `<b>` may be the content itself.
 */
export type RichText = string | { format: 'html'; value: string };

export const asRichText = (raw: unknown): RichText =>
    isRecord(raw) && raw.format === 'html' ? { format: 'html', value: asString(raw.value) } : asString(raw);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

/** Text of a piece of HTML without tags. An entity it does not know stays as it is. */
const decode = (text: string): string =>
    text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (entity, decimal, hex, name) => {
        if (name) return ENTITIES[name] ?? entity;
        const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    });

/** HTML as plain text, without its format: paragraphs and line breaks are kept. */
export const plainTextOf = (text: RichText): string =>
    typeof text === 'string'
        ? text
        : decode(
              text.value
                  // Not `\s`, which would take the non-breaking spaces too.
                  .replace(/[ \t\r\n]+/g, ' ')
                  .replace(/ ?<(?:br\b[^>]*|\/li|\/tr)> ?/gi, '\n')
                  .replace(/ ?<\/(?:p|div|h[1-6]|blockquote|pre|ul|ol|table)> ?/gi, '\n\n')
                  // Only tags: in "a < 5" the sign is text.
                  .replace(/<\/?[a-z!][^>]*>/gi, ''),
          )
              .replace(/\n{3,}/g, '\n\n')
              .trim();

/** Tags that show something without any text inside. */
const SHOWN = /<(?:img|audio|video|iframe|object|embed|svg|math|canvas|hr|table)\b/i;

export const isBlank = (text: RichText): boolean =>
    !plainTextOf(text).trim() && (typeof text === 'string' || !SHOWN.test(text.value));

/**
 * Whether HTML has nothing but paragraphs and line breaks, so that plain text says the same. An entity that `decode`
 * does not know would be seen as it is written.
 */
export const isPlainHtml = (html: string): boolean =>
    !/<(?!\/?p>|br\s*\/?>)[a-z/!]/i.test(html) && !/&\w+;/.test(decode(html));

/** Older HTML: plain text when nothing is lost, and HTML when it has any format. */
export const richTextFrom = (html: string): RichText => {
    const text: RichText = { format: 'html', value: html };
    return isPlainHtml(html) ? plainTextOf(text) : isBlank(text) ? '' : text;
};
