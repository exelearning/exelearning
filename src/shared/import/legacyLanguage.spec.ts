import { expect, it } from 'bun:test';
import { legacyLanguage } from './legacyLanguage';

it.each([
    ['ES-es', 'es'],
    ['pt_BR.UTF-8', 'pt'],
    ['ca_ES@valencia', 'va'],
    ['ca-valencia', 'va'],
    [' ca ', 'ca'],
    [null, ''],
    ['', ''],
])('normalizes the legacy package language %s', (code, expected) => {
    expect(legacyLanguage(code)).toBe(expected);
});
