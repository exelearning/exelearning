import { describe, expect, it } from 'bun:test';
import { MIN_OPTIONS } from '../choice/data';
import { createSingleChoice, parseSingleChoice } from './data';

describe('single-choice data', () => {
    it('creates an empty question with the minimum of options', () => {
        const question = createSingleChoice();
        expect(question.options).toHaveLength(MIN_OPTIONS);
        expect(question.id).not.toBe('');
        expect(question.correctOptionId).toBe('');
    });

    it('reads a stored question as it is', () => {
        const stored = {
            id: 'q7',
            type: 'single-choice' as const,
            text: 'One?',
            options: [
                { id: 'x', text: 'Yes' },
                { id: 'y', text: 'No' },
            ],
            correctOptionId: 'y',
            feedbackRight: 'Good',
            feedbackWrong: 'Bad',
            hint: 'Think',
        };
        expect(parseSingleChoice(stored)).toEqual(stored);
    });

    it('gives the same ids to options without them every time it reads them', () => {
        const raw = { text: 'One?', options: [{ text: 'Yes' }, { text: 'No' }, { id: 'o1', text: 'Maybe' }] };
        const read = parseSingleChoice(raw);
        expect(read.options.map(option => option.id)).toEqual(['o1-2', 'o2', 'o1']);
        expect(parseSingleChoice(raw)).toEqual(read);
        // The id of the question is completed by its list.
        expect(read.id).toBe('');
    });

    it('fills in the missing options and forgets an answer that points nowhere', () => {
        const read = parseSingleChoice({ options: [{ id: 'a', text: 'Only' }], correctOptionId: 'z' });
        expect(read.options.map(option => option.id)).toEqual(['a', 'o2']);
        expect(read.correctOptionId).toBe('');
        expect(parseSingleChoice(null)).toEqual(parseSingleChoice(null));
    });

    it('reads numeric ids, as converters often write them', () => {
        const read = parseSingleChoice({
            id: 3,
            options: [
                { id: 1, text: 'Yes' },
                { id: 2, text: 'No' },
            ],
            correctOptionId: 2,
        });
        expect([read.id, read.options.map(option => option.id), read.correctOptionId]).toEqual(['3', ['1', '2'], '2']);
    });

    it('never points the answer to an option whose id was given while reading', () => {
        // The answer of the stored data meant something else: the ids given here depend on the position.
        expect(parseSingleChoice({ options: [{ text: 'A' }], correctOptionId: 'o2' }).correctOptionId).toBe('');
        const read = parseSingleChoice({ options: [{ text: 'A' }, { id: 'o1', text: 'B' }], correctOptionId: 'o1' });
        expect(read.correctOptionId).toBe('o1');
        expect(read.options.find(option => option.id === 'o1')?.text).toBe('B');
    });

    it('keeps the answer on the first of two options with the same id', () => {
        const read = parseSingleChoice({
            options: [
                { id: 'a', text: 'First' },
                { id: 'a', text: 'Copy' },
            ],
            correctOptionId: 'a',
        });
        expect(read.options.map(option => option.id)).toEqual(['a', 'o2']);
        expect(read.correctOptionId).toBe('a');
    });
});
