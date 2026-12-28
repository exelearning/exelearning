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
 * How many out of how many, in a text the author may have changed. Without placeholders, it is followed by the
 * numbers; a literal `%`, as in "100%", is not a placeholder.
 */
export const formatCount = (template: string, count: number, total: number): string =>
    /%(\d|s)/.test(template) ? format(template, count, total) : format(`${template}: %1 / %2`, count, total);
