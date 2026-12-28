import { describe, expect, it } from 'bun:test';
import { countParts, format, formatCount } from './format';

describe('format', () => {
    it('puts each %s in turn', () => {
        expect(format('Option %s is empty.', 'B')).toBe('Option B is empty.');
        expect(format('%s of %s', 2, 5)).toBe('2 of 5');
    });

    it('lets a language change the order with numbers', () => {
        expect(format('%2 : %1', 'score', 7)).toBe('7 : score');
    });

    it('leaves what has no value', () => {
        expect(format('Score: %1 / %2', 3)).toBe('Score: 3 / %2');
        expect(format('100%', 1)).toBe('100%');
        expect(format('%0', 1)).toBe('%0');
    });

    it('adds the numbers of a count to a text without placeholders', () => {
        expect(formatCount('Question %1 of %2', 2, 5)).toBe('Question 2 of 5');
        expect(formatCount('Score (100%)', 2, 5)).toBe('Score (100%): 2 / 5');
        expect(formatCount('Score:', 2, 5)).toBe('Score: 2 / 5');
    });

    it('tells the figures of a count from the words around them', () => {
        expect(countParts('Score: %1 / %2', 2, 5)).toEqual(['Score: ', '2 / 5', '']);
        expect(countParts('You have %s of %s points', 2, 5)).toEqual(['You have ', '2 of 5', ' points']);
        expect(countParts('%2 questions', 2, 5)).toEqual(['', '5', ' questions']);
        expect(countParts('Score', 2, 5)).toEqual(['Score: ', '2 / 5', '']);
    });
});
