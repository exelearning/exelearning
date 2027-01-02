import { describe, expect, it } from 'bun:test';
import { getReadings, readLongest } from './escapedText';

const textsOf = (text: string) => getReadings(text).map(reading => reading.text);

describe('getReadings', () => {
    it('gives the text as it is, and with its escapes undone once, twice... until there are none left', () => {
        expect(textsOf('guide 1.pdf')).toEqual(['guide 1.pdf']);
        expect(textsOf('Tom &amp; Jerry.png')).toEqual(['Tom &amp; Jerry.png', 'Tom & Jerry.png']);
        expect(textsOf('l&amp;amp;#39;ete')).toEqual(['l&amp;amp;#39;ete', 'l&amp;#39;ete', 'l&#39;ete', "l'ete"]);
    });

    it('undoes the entities of HTML and the escapes of JSON', () => {
        expect(textsOf('&#x27;&apos;&#39;&quot;&lt;&eacute;&#128512;').pop()).toBe("'''\"<é😀");
        expect(textsOf('a\\"b\\\\c\\u00e1\\n').pop()).toBe('a"b\\cá\n');
        expect(textsOf('{\\&quot;a\\&quot;}')).toEqual(['{\\&quot;a\\&quot;}', '{\\"a\\"}', '{"a"}']);
    });

    it('reads the entities of an attribute, where "&copy=" is a parameter of a URL', () => {
        expect(textsOf('?a=1&copy=2&foo;&copy;&copy').pop()).toBe('?a=1&copy=2&foo;©©');
    });

    it('tells where each character starts in the text as it is written', () => {
        const [written, read] = getReadings('a&amp;b&foo;c');
        expect(written.starts).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
        expect(read.text).toBe('a&b&foo;c');
        expect(read.starts).toEqual([0, 1, 6, 7, 8, 9, 10, 11, 12, 13]);
    });
});

describe('readLongest', () => {
    const find = (text: string, ...names: string[]) =>
        readLongest(getReadings(text), reading => {
            const name = names.filter(name => reading.startsWith(name)).sort((a, b) => b.length - a.length)[0];
            return name === undefined ? null : { name, length: name.length };
        });

    it('gives the longest name, with the characters that it takes in the text', () => {
        expect(find('Tom &amp; Jerry.png"', 'Tom', 'Tom & Jerry.png')).toEqual({ name: 'Tom & Jerry.png', length: 19 });
        expect(find('Tom &amp; Ann.png"', 'Tom', 'Tom & Jerry.png')).toEqual({ name: 'Tom', length: 3 });
        expect(find('other.png', 'Tom')).toBeNull();
    });

    it('prefers the text as it is when another reading takes the same characters', () => {
        expect(find('photo&copy;.png', 'photo©.png', 'photo&copy;.png')?.name).toBe('photo&copy;.png');
    });
});
