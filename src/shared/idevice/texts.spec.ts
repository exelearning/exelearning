import { describe, expect, it } from 'bun:test';
import { parseTextValues, textOf } from './texts';

describe('learner texts', () => {
    it('keeps one string for each key', () => {
        expect(parseTextValues(['check', 'retry'], { check: 'Go', retry: 3, other: 'x' })).toEqual({
            check: 'Go',
            retry: '',
        });
        expect(parseTextValues(['check'], null)).toEqual({ check: '' });
    });

    it('uses the text of the author, then the default one, then the key', () => {
        const data = { texts: { a: ' Mine ', b: ' ', c: '' }, defaultTexts: { a: 'A', b: 'B', c: '' } };
        expect(textOf(data, 'a')).toBe('Mine');
        expect(textOf(data, 'b')).toBe('B');
        expect(textOf(data, 'c')).toBe('c');
    });
});
