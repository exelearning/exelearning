import { describe, expect, it } from 'bun:test';
import { format } from './format';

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
});
