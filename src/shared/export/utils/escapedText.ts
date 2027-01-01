/**
 * The names of files in a text that has some characters escaped.
 *
 * HTML writes "Tom & Jerry.png" as "Tom &amp; Jerry.png" and JSON writes a quote as \". HTML in the data of an
 * activity is escaped twice, and nothing in the text tells how many times. So a name is looked for in all the ways of
 * reading the text.
 */
import { parseFragment } from 'parse5';

/** What a program can read in a text, and where each of its characters starts in that text. */
export interface Reading {
    text: string;
    starts: number[];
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
 * twice... until there are none left.
 */
export function getReadings(text: string): Reading[] {
    let last: Reading = { text, starts: Array.from({ length: text.length + 1 }, (_, index) => index) };
    const readings = [last];
    for (;;) {
        const next: Reading = { text: '', starts: [] };
        let position = 0;
        // The odd parts are the escapes
        for (const [index, part] of last.text.split(ESCAPE).entries()) {
            const value = index % 2 ? undoEscape(part) : part;
            for (let i = 0; i < value.length; i++) {
                next.starts.push(last.starts[position + i]);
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

/**
 * The longest thing that `read` finds at the start of a text, among its readings, and its length in the text as it is
 * written. The first reading wins when two of them find the same length.
 */
export function readLongest<T extends { length: number }>(
    readings: Reading[],
    read: (text: string) => T | null,
): T | null {
    let best: T | null = null;
    for (const { text, starts } of readings) {
        const found = read(text);
        const length = found ? starts[found.length] : 0;
        if (found && length > (best?.length ?? 0)) best = { ...found, length };
    }
    return best;
}
