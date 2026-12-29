import { describe, expect, it } from 'bun:test';
import { paragraphs, richHtml } from './html';

describe('paragraphs', () => {
    it('separates paragraphs and lines, and escapes the text', () => {
        expect(paragraphs('One & <two>\n\nThree')).toBe('<p>One &amp; &lt;two&gt;</p><p>Three</p>');
        expect(paragraphs(' \n\n ')).toBe('');
    });

    it('closes the line breaks, or the XHTML pages of an ePub would reject the markup', () => {
        expect(paragraphs('One\nTwo')).toBe('<p>One<br />Two</p>');
    });
});

describe('richHtml', () => {
    it('escapes plain text and leaves HTML as the author wrote it', () => {
        expect(richHtml('<b>')).toBe('<p>&lt;b&gt;</p>');
        expect(richHtml({ format: 'html', value: '<p><b>One</b></p>' })).toBe('<p><b>One</b></p>');
    });
});
