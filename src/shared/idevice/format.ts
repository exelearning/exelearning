/**
 * Put values into a translated sentence, so that each language decides the order of the words and the punctuation.
 *
 * `%1`, `%2`… take the value in that position; each `%s` takes the next one, as in the classic iDevices. Never build
 * a sentence by joining translated pieces, such as the word for "Question" and a number: translate "Question %s".
 */
export function format(template: string, ...values: (string | number)[]): string {
    let next = 0;
    return template.replace(/%(\d|s)/g, (match, which: string) => {
        const position = which === 's' ? next++ : Number(which) - 1;
        return position >= 0 && position < values.length ? String(values[position]) : match;
    });
}

/**
 * How many out of how many, in a text the author may have changed: what goes before the figures, the figures and what
 * goes after. Without placeholders, the text is followed by the figures; a literal `%`, as in "100%", is not one.
 */
export function countParts(template: string, count: number, total: number): [string, string, string] {
    const text = /%(\d|s)/.test(template) ? template : `${template.replace(/\s*:?\s*$/, '')}: %1 / %2`;
    const start = text.search(/%(\d|s)/);
    const end = start + text.slice(start).replace(/^(.*%(?:\d|s)).*$/s, '$1').length;
    return [text.slice(0, start), format(text.slice(start, end), count, total), text.slice(end)];
}

export const formatCount = (template: string, count: number, total: number): string =>
    countParts(template, count, total).join('');
