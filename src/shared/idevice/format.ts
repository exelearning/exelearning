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
