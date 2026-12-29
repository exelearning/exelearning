import { describe, expect, it } from 'bun:test';
import { choiceExample, choiceIdentity, readChoice } from './generated';

describe('questions with options written by an AI assistant', () => {
    it('reads what the example shows', () => {
        const { question, right } = readChoice('single-choice', choiceExample('single-choice', [false, true]));
        expect(question).toMatchObject({ type: 'single-choice', text: '...', feedbackRight: '...', hint: '...' });
        expect(question.options.map(option => option.text)).toEqual(['...', '...']);
        expect(right).toEqual([question.options[1].id]);
        expect(new Set([question.id, ...question.options.map(option => option.id)]).size).toBe(3);
    });

    it('leaves empty what is missing or is not a text', () => {
        const { question, right } = readChoice('x', { text: { format: 'html', value: '<img>' }, options: ['A'] });
        expect([question.text, question.options.map(option => option.text), right]).toEqual(['', ['A', ''], []]);
        expect(readChoice('x', {}).question.options).toHaveLength(2);
        const spoken = readChoice('x', { options: [{ text: 4, correct: 'true' }, { correct: 'no' }] });
        expect(spoken.question.options.map(option => option.text)).toEqual(['4', '']);
        expect(spoken.right).toEqual([spoken.question.options[0].id]);
        const logic = readChoice('x', { options: [true, { text: false, correct: true }] }).question;
        expect(logic.options.map(option => option.text)).toEqual(['true', 'false']);
    });

    it('tells whether two questions are the same one', () => {
        const identity = (text: string, options: string[], more = {}, type = 'x') =>
            choiceIdentity(readChoice(type, { text, options, ...more }).question);
        const one = identity('Unit of pressure?', ['Pa', 'J']);
        expect(identity(' Unit of  pressure? ', ['J', 'Pa'], { hint: 'Think' })).toBe(one);
        expect(identity('Unit of pressure?', ['PA', 'J'])).not.toBe(one);
        expect(identity('Unit of energy?', ['Pa', 'J'])).not.toBe(one);
        expect(identity('Unit of pressure?', ['Pa', 'J'], {}, 'y')).not.toBe(one);
        expect(identity('', ['Pa', 'J'])).toBe('');
    });
});
