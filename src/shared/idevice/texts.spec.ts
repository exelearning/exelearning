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

    it('never shows the name of a key: a text that was not stored is read from it', () => {
        const empty = (key: string) => textOf({ texts: { [key]: '' }, defaultTexts: { [key]: '' } }, key);
        expect(['timeLeft', 'check', 'msgYouScore'].map(empty)).toEqual(['Time left', 'Check', 'You score']);
    });

    it('uses the text of the author, then the default one', () => {
        const data = { texts: { a: ' Mine ', b: ' ' }, defaultTexts: { a: 'A', b: 'B' } };
        expect(textOf(data, 'a')).toBe('Mine');
        expect(textOf(data, 'b')).toBe('B');
    });
});
