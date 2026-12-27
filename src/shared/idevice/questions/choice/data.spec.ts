import { describe, expect, it } from 'bun:test';
import { choiceFrom, copyChoice, createChoice, createOption, MIN_OPTIONS, parseChoice } from './data';

describe('data of the questions with options', () => {
    it('creates one with the fewest options, each with its id', () => {
        const question = createChoice('any');
        expect(question).toMatchObject({ type: 'any', text: '', feedbackRight: '', feedbackWrong: '', hint: '' });
        expect(question.options).toHaveLength(MIN_OPTIONS);
        expect(new Set(question.options.map(option => option.id)).size).toBe(MIN_OPTIONS);
        expect(createOption().text).toBe('');
    });

    it('completes what is missing, and tells the stored ids from the ones it gives', () => {
        const { question, isStored } = parseChoice('any', {
            id: 3,
            options: [{ id: 'a', text: 'A' }, null, { text: 'B' }],
        });
        expect(question.id).toBe('3');
        expect(question.options).toEqual([
            { id: 'a', text: 'A' },
            { id: 'o2', text: 'B' },
        ]);
        expect(isStored('a')).toBe(true);
        expect(isStored('o2')).toBe(false);
        expect(isStored('')).toBe(false);
        expect(parseChoice('any', {}).question.options).toHaveLength(MIN_OPTIONS);
    });

    it('copies with new ids, and says which one each option has now', () => {
        const original = createChoice('any');
        const { copy, idOf } = copyChoice(original);
        expect(copy.id).not.toBe(original.id);
        expect(idOf(original.options[1].id)).toBe(copy.options[1].id);
        expect(copy.options[1].id).not.toBe(original.options[1].id);
        expect(idOf('gone')).toBe('');
    });

    it('takes from another type everything they share', () => {
        const options = [createOption(), createOption(), createOption()];
        const other = { ...createChoice('other'), text: 'One?', options, hint: 'Think' };
        expect(choiceFrom('any', other)).toEqual({ ...other, type: 'any' });
        expect(choiceFrom('any', { id: 'q', type: 'essay', text: 'Why?' })).toMatchObject({
            id: 'q',
            text: 'Why?',
            hint: '',
        });
    });
});
