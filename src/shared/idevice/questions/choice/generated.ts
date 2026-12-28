import { asArray, isRecord, newId } from '../../data';
import { generatedText } from '../../generated';
import { plainTextOf } from '../../richText';
import { type ChoiceQuestion, createChoice, createOption, MIN_OPTIONS } from './data';

/** What an assistant is shown: the names of the fields, and that the right answer is marked in the option itself. */
export const choiceExample = (type: string, right: boolean[]): Record<string, unknown> => ({
    type,
    text: '...',
    options: right.map(correct => ({ text: '...', correct })),
    feedbackRight: '...',
    feedbackWrong: '...',
    hint: '...',
});

/**
 * A question from a generated item. What is missing stays empty, for the author to see it in the form as in any other
 * question. Texts are plain, whatever comes in them.
 */
export function readChoice<T extends string>(type: T, raw: Record<string, unknown>) {
    const right: string[] = [];
    const options = asArray(raw.options).map(option => {
        const source = isRecord(option) ? option : { text: option };
        // Options such as true and false may come without quotes.
        const text = typeof source.text === 'boolean' ? String(source.text) : source.text;
        const created = { id: newId(), text: generatedText(text) };
        if (source.correct === true || source.correct === 'true') right.push(created.id);
        return created;
    });
    while (options.length < MIN_OPTIONS) options.push(createOption());
    const question = {
        ...createChoice(type),
        text: generatedText(raw.text),
        options,
        feedbackRight: generatedText(raw.feedbackRight),
        feedbackWrong: generatedText(raw.feedbackWrong),
        hint: generatedText(raw.hint),
    };
    return { question, right };
}

/**
 * Two questions with the same type, statement and options are the same one, whatever the order of the options, the
 * feedback and the hint. Capital letters count: Pa and PA are different answers.
 */
export function choiceIdentity(question: ChoiceQuestion): string {
    const clean = (text: ChoiceQuestion['text']) => plainTextOf(text).replace(/\s+/g, ' ').trim();
    const statement = clean(question.text);
    if (!statement) return '';
    return JSON.stringify([question.type, statement, question.options.map(option => clean(option.text)).sort()]);
}
