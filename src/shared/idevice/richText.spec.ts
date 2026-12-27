import { describe, expect, it } from 'bun:test';
import { asRichText, isBlank, isPlainHtml, plainTextOf, type RichText, richTextFrom } from './richText';

const html = (value: string): RichText => ({ format: 'html', value });

describe('texts with format', () => {
    it('reads what is stored without guessing: a string with tags is plain text', () => {
        expect(asRichText('<b>One</b>')).toBe('<b>One</b>');
        expect(asRichText({ format: 'html', value: '<b>One</b>', other: 1 })).toEqual(html('<b>One</b>'));
        expect(asRichText({ format: 'html' })).toEqual(html(''));
        for (const other of [{ format: 'markdown', value: 'One' }, null, 3]) expect(asRichText(other)).toBe('');
    });

    it('takes the text out of HTML, keeping paragraphs, line breaks and entities', () => {
        const source =
            '<p>One &amp; <b>two</b>\n three</p>\n<p>3 &lt; 5<br />&aacute;&#225;&#xE1;&nbsp;!</p><ul><li>a</li><li>b</li></ul>';
        expect(plainTextOf(html(source))).toBe('One & two three\n\n3 < 5\n&aacute;áá\u00a0!\n\na\nb');
        expect(plainTextOf(html('<p>Is a < 5?</p><p>b > <i>c</i></p>'))).toBe('Is a < 5?\n\nb > c');
        expect(plainTextOf(html('&#99999999;'))).toBe('&#99999999;');
        expect(plainTextOf('<b> as it is </b>')).toBe('<b> as it is </b>');
    });

    it('tells an empty text from one that shows something without words', () => {
        expect(isBlank(' \n')).toBe(true);
        expect(isBlank(html('<p>&nbsp;</p><p><br /></p>'))).toBe(true);
        expect(isBlank(html('<p><img src="a.png" /></p>'))).toBe(false);
        expect(isBlank('<img>')).toBe(false);
    });

    it('turns older HTML into plain text only when nothing is lost', () => {
        expect(isPlainHtml('<p>1 < 2</p><P>b<BR/></P>')).toBe(true);
        for (const lost of ['<p class="x">a</p>', '<pre>a</pre>', '<b>a</b>', '<!-- a -->', '<p>&aacute;</p>']) {
            expect(isPlainHtml(lost)).toBe(false);
        }
        expect(richTextFrom('<p>One</p><p>Two<br>lines</p>')).toBe('One\n\nTwo\nlines');
        expect(richTextFrom('<p>An <em>old</em> one</p>')).toEqual(html('<p>An <em>old</em> one</p>'));
        expect(richTextFrom('<p><strong> </strong></p>')).toBe('');
    });
});
