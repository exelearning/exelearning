import { describe, expect, it } from 'bun:test';
import { paragraphs } from './html';

describe('paragraphs', () => {
    it('separates paragraphs and lines, and escapes the text', () => {
        expect(paragraphs('One & <two>\n\nThree')).toBe('<p>One &amp; &lt;two&gt;</p><p>Three</p>');
        expect(paragraphs(' \n\n ')).toBe('');
    });

    it('closes the line breaks, or the XHTML pages of an ePub would reject the markup', () => {
        expect(paragraphs('One\nTwo')).toBe('<p>One<br />Two</p>');
    });
});
