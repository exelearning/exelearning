/**
 * Read what an AI assistant answers: a list of items in JSON, pasted by hand. No translations and no page here, so that
 * anything else that receives generated items can use it too.
 *
 * Each object is read on its own. Whatever surrounds them does not matter (text, code fences, several blocks, a wrapper
 * around the list), and an answer cut short or with a mistake only loses the items affected.
 */
import { isRecord } from './data';

export interface UnreadItem {
    text: string;
    /** `broken`: it is not JSON, often because the answer was cut. `unknown`: its type is not one of those asked. */
    reason: 'broken' | 'unknown';
    type?: string;
}

export interface GeneratedItems {
    items: Record<string, unknown>[];
    unread: UnreadItem[];
}

/** Commands of LaTeX that begin like an escape of JSON (`\t`, `\r`), as they are found outside a formula. */
const COMMAND =
    /^\\(?:t(?:imes|ext(?:bf|it|rm|sf|tt)?|heta|au|anh?|riangle|frac|binom|ilde)|r(?:ight(?:arrow)?|ho|angle|floor|ceil))(?![a-z])/i;
/** The same with `\n`, which also breaks lines: only looked for inside a formula. */
const N_COMMAND =
    /^\\n(?:eq?|eg|u|i|ot|otin|abla|mid|leq|geq|less|gtr|sim|cong|exists|parallel|atural|earrow|warrow|(?:left|right)arrow|(?:Left|Right)arrow|su[bp]seteq|onumber|olimits|ewline)(?![a-zA-Z])/;
/** In a formula, two backslashes and this are a command written with its backslash doubled, and not the end of a row. */
const DOUBLED_COMMAND = /^\\\\(?:[a-zA-Z]{2}|[{},;:!%#_|])/;

/** How a formula was opened: `\(` as in LaTeX, `\\(` as JSON needs, or `$$`, which says nothing about backslashes. */
type Formula = 'plain' | 'doubled' | 'dollars';

/** What a backslash inside a text turns into, and how many characters it takes. */
function backslash(rest: string, formula: Formula | null): [string, number] {
    const doubled = rest[1] === '\\';
    if (/^\\u[\da-f]{4}/i.test(rest) || rest[1] === '"') return [rest.slice(0, 2), 2];
    if (formula === 'plain') {
        if (rest.startsWith('\\\\\\\\')) return ['\\\\\\\\', 4];
        if (doubled) return [DOUBLED_COMMAND.test(rest) ? '\\\\' : '\\\\\\\\', 2];
        if (rest.startsWith('\\r\\n')) return ['', 2];
        return rest[1] === 'n' && !N_COMMAND.test(rest) ? ['\\n', 2] : ['\\\\', 1];
    }
    const isCommand =
        COMMAND.test(rest) ||
        (formula !== null && /^\\[tr][a-z]/i.test(rest)) ||
        (formula === 'dollars' && N_COMMAND.test(rest));
    return (doubled || /["/nrt]/.test(rest[1] ?? '')) && !isCommand ? [rest.slice(0, 2), 2] : ['\\\\', 1];
}

/**
 * Make valid JSON of what assistants write almost right: backslashes of formulas that are not doubled, line breaks
 * inside a text and a comma after the last item. `\frac` is valid JSON with another meaning, so it would be spoiled
 * without a warning. In a formula opened as in LaTeX, backslashes are those of LaTeX; in the others, those of JSON.
 */
function repair(source: string): string {
    let result = '';
    let inText = false;
    let formula: Formula | null = null;
    for (let i = 0; i < source.length; i++) {
        const char = source[i];
        if (char === '"') {
            inText = !inText;
            formula = null;
            result += char;
        } else if (!inText) {
            if (char === '\u00a0') result += ' ';
            else if (char !== ',' || !/^,\s*[\]}]/.test(source.slice(i))) result += char;
        } else if (char === '$' && source[i + 1] === '$' && (formula === null || formula === 'dollars')) {
            formula = formula ? null : 'dollars';
            result += '$$';
            i++;
        } else if (char !== '\\') {
            result += char === '\n' ? '\\n' : char === '\r' ? '' : char === '\t' ? '\\t' : char;
        } else {
            const rest = source.slice(i, i + 24);
            const [, slashes, delimiter] = /^(\\\\?)([()[\]])/.exec(rest) ?? [];
            const opens = formula === null && (delimiter === '(' || delimiter === '[');
            const closes: boolean =
                (formula === 'plain' || formula === 'doubled') && (delimiter === ')' || delimiter === ']');
            if (opens || closes) {
                formula = closes ? null : slashes.length === 2 ? 'doubled' : 'plain';
                result += `\\\\${delimiter}`;
                i += slashes.length;
            } else {
                const [text, taken] = backslash(rest, formula);
                result += text;
                i += taken - 1;
            }
        }
    }
    return result;
}

function parse(source: string): unknown {
    // The second one, for an answer that went through a word processor.
    for (const candidate of [source, source.replace(/[“”„]/g, '"')]) {
        try {
            return JSON.parse(repair(candidate));
        } catch {}
    }
    return undefined;
}

/** Position after the brace that closes the one at `start`, or -1. Braces inside a text do not count. */
function endOf(source: string, start: number): number {
    let depth = 0;
    let inText = false;
    for (let i = start; i < source.length; i++) {
        const char = source[i];
        if (inText && char === '\\') i++;
        else if (char === '"') inText = !inText;
        else if (!inText && char === '{') depth++;
        else if (!inText && char === '}' && --depth === 0) return i + 1;
    }
    return -1;
}

/** A field in something that is not JSON: with its quotes, with others or without them. */
const hasField = (text: string, name: string): boolean => new RegExp(`["'“”]?\\b${name}["'“”]?\\s*:`, 'i').test(text);

/** Deeper than any answer. */
const MAX_DEPTH = 30;

type Found = { start: number } & ({ item: Record<string, unknown> } | { unread: UnreadItem });

/** The items of the given types in an answer, in order, and what looks like one but cannot be read. */
export function readGenerated(
    answer: string,
    types: readonly string[],
    fields: readonly string[] = [],
): GeneratedItems {
    /** Without a type, an item is known by its fields. One is not enough: an option has a text too. */
    const isLikeItem = (has: (name: string) => boolean): boolean =>
        fields.length > 0 && fields.filter(has).length >= Math.min(2, fields.length);

    const scan = (source: string, from: number, depth: number): Found[] => {
        const found: Found[] = [];
        if (depth > MAX_DEPTH) return found;
        for (let start = source.indexOf('{', from); start !== -1; ) {
            const closed = endOf(source, start);
            const end = closed === -1 ? source.length : closed;
            const value = closed === -1 ? undefined : parse(source.slice(start, end));
            if (isRecord(value) && types.includes(value.type as string)) {
                found.push({ start, item: value });
            } else {
                // A wrapper around the list, or an item with a mistake that may have taken the next ones with it.
                const inside = scan(source.slice(0, end), start + 1, depth + 1);
                const text = source.slice(start, inside[0]?.start ?? end).trim();
                if (value === undefined) {
                    if (hasField(text, 'type') || isLikeItem(name => hasField(text, name))) {
                        found.push({ start, unread: { text: text.replace(/[\s,]+$/, ''), reason: 'broken' } });
                    }
                } else if (isRecord(value) && !inside.length) {
                    if (typeof value.type === 'string') {
                        found.push({ start, unread: { text, reason: 'unknown', type: value.type } });
                    } else if (isLikeItem(name => name in value)) {
                        found.push({ start, unread: { text, reason: 'broken' } });
                    }
                }
                found.push(...inside);
            }
            start = source.indexOf('{', end);
        }
        return found;
    };

    const found = scan(answer, 0, 0);
    return {
        items: found.flatMap(part => ('item' in part ? [part.item] : [])),
        unread: found.flatMap(part => ('unread' in part ? [part.unread] : [])),
    };
}

/** A text of a generated item. Anything else, such as an object with HTML, is not one. */
export const generatedText = (value: unknown): string =>
    typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
