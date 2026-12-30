import { describe, it, expect } from 'bun:test';
import {
    AssetPathReader,
    decodeUrlPath,
    encodeEveryByte,
    encodeUrlPath,
    endsPath,
    REMOTE_URL,
    replaceReferences,
    writeAssetPath,
} from './urlPath';

/** Names that mean something else in a URL, in XML, in JSON or in CSS, and names that look alike. */
const SPECIAL_NAMES = [
    'photo.png',
    'photo#1.png',
    'photo%231.png',
    'what?.png',
    'Live Well.png',
    'Live%20Well.png',
    'Live%2520Well.png',
    '100%.png',
    '100% guide.pdf',
    'photo&copy;.png',
    'Tom & Jerry.png',
    'a"b.png',
    "l'ete.png",
    'a<b>.png',
    'a\\b.png',
    'a\tb.png',
    "it's (1)!*.png",
    'guide',
    'guide#1.pdf',
    'guide.pdf',
    'guide.pdf.zip',
    'lista, final;.png',
    'dir#1/sub%20dir/file?.png',
    'dir/photo.png',
    '中文文件.jpg',
    '🎉.png',
];

const readerOf = (names: string[]) => new AssetPathReader(names.map(name => [name, name] as const));

describe('encodeUrlPath', () => {
    it('leaves plain names and the folder separators unchanged', () => {
        expect(encodeUrlPath('')).toBe('');
        expect(encodeUrlPath('content/resources/file_name-1.2.pdf')).toBe('content/resources/file_name-1.2.pdf');
    });

    it('encodes what would end the URL, the attribute, the CSS url() or an HTML entity', () => {
        expect(encodeUrlPath('dir#1/photo#1.png')).toBe('dir%231/photo%231.png');
        expect(encodeUrlPath('what?.png')).toBe('what%3F.png');
        expect(encodeUrlPath('Live%20Well.png')).toBe('Live%2520Well.png');
        expect(encodeUrlPath('100%.png')).toBe('100%25.png');
        expect(encodeUrlPath('photo&copy;.png')).toBe('photo%26copy%3B.png');
        expect(encodeUrlPath('a"b.png')).toBe('a%22b.png');
        expect(encodeUrlPath("it's (1)!*.png")).toBe('it%27s%20%281%29%21%2A.png');
        expect(encodeUrlPath('español.jpg')).toBe('espa%C3%B1ol.jpg');
    });

    it('writes a lone surrogate as the ZIP does, instead of failing', () => {
        expect(encodeUrlPath('a\uD800b.png')).toBe('a%EF%BF%BDb.png');
    });
});

describe('encodeEveryByte', () => {
    it('encodes letters too and keeps the folder separators', () => {
        expect(encodeEveryByte('a"b.png')).toBe('%61%22%62%2E%70%6E%67');
        expect(encodeEveryByte('ñ/1')).toBe('%C3%B1/%31');
    });
});

describe('decodeUrlPath', () => {
    it('gives back the original of every encoded name', () => {
        for (const name of SPECIAL_NAMES) {
            expect(decodeUrlPath(encodeUrlPath(name))).toBe(name);
            expect(decodeUrlPath(encodeEveryByte(name))).toBe(name);
        }
    });

    it('decodes once and takes what is not valid encoding as a literal name', () => {
        expect(decodeUrlPath('Live%2520Well.png')).toBe('Live%20Well.png');
        expect(decodeUrlPath('100%.png')).toBe('100%.png');
        expect(decodeUrlPath('bad%ZZ.png')).toBe('bad%ZZ.png');
    });
});

describe('endsPath', () => {
    it('accepts the end of the text, quotes, punctuation, and the query or fragment of a URL', () => {
        for (const after of ['', '"', "'", ' alt', '<', '>', '\\"', '#page=2', '?v=1', ')', ']', '}', '|', ',', ';']) {
            expect(endsPath(`photo.png${after}`, 9)).toBe(true);
        }
        for (const after of ['&quot;', '&apos;', '&lt;', '&gt;', '&nbsp;', '&#34;', '&#x22;', '.', '. Then', '.</p>']) {
            expect(endsPath(`photo.png${after}`, 9)).toBe(true);
        }
        for (const after of ['!', '...', '…', '»', '” y', '’', '。', '（1）', ' – x']) {
            expect(endsPath(`photo.png${after}`, 9)).toBe(true);
        }
    });

    it('accepts the next parameter of a URL that holds the path', () => {
        for (const after of ['&page=2', '&amp;page=2', '&amp;auto-play=']) {
            expect(endsPath(`viewer.html?file=guide.pdf${after}`, 26)).toBe(true);
        }
    });

    it('accepts the entities of HTML that is inside the data of an attribute', () => {
        for (const after of ['&amp;quot;', '&amp;#39;', '&amp;lt;', '&amp;amp;quot;', '.&lt;/p', '.&amp;lt;/p']) {
            expect(endsPath(`photo.png${after}`, 9)).toBe(true);
        }
        expect(endsPath('viewer.html?file=guide.pdf&amp;amp;page=2', 26)).toBe(true);
    });

    it('rejects the start of a longer name', () => {
        for (const after of [
            'x',
            'ñ',
            '中',
            '\u0301',
            '.bak',
            '..b',
            '&copy;.png',
            '&amp;b.png',
            '&amp;amp;b.png',
            '&amp;copy;.png',
            '.&b.png',
            '%20b',
            '/b.png',
            '-2.png',
        ]) {
            expect(endsPath(`photo.png${after}`, 9)).toBe(false);
        }
    });
});

describe('AssetPathReader', () => {
    it('gives the value of the path and the characters that name it', () => {
        const reader = new AssetPathReader([['Unit 2/photo.png', 'id-2']]);
        expect(reader.read('Unit 2/photo.png" alt="">')).toEqual({
            path: 'Unit 2/photo.png',
            value: 'id-2',
            length: 16,
        });
        expect(reader.read('Unit%202/photo.png)')).toEqual({ path: 'Unit 2/photo.png', value: 'id-2', length: 18 });
    });

    it('takes the longest path, so that a name can hold what ends a URL', () => {
        const reader = readerOf(['guide', 'guide#1.pdf', "l'ete.png", 'l', 'a, b.png', 'a']);
        expect(reader.read('guide#1.pdf#page=2')?.path).toBe('guide#1.pdf');
        expect(reader.read('guide#page=2')?.path).toBe('guide');
        expect(reader.read("l'ete.png'")?.path).toBe("l'ete.png");
        expect(reader.read('a, b.png 1x')?.path).toBe('a, b.png');
    });

    it('does not take a name that only starts like a known one', () => {
        const reader = readerOf(['photo.png']);
        expect(reader.read('photo.png.jpg')).toBeNull();
        expect(reader.read('photo.png%20b')).toBeNull();
        expect(reader.read('other.png')).toBeNull();
        expect(reader.read('')).toBeNull();
    });

    it('reads the same text as a name outside a URL and as an encoded name inside one', () => {
        const reader = readerOf(['Live Well.png', 'Live%20Well.png', 'photo#1.png']);
        expect(reader.read('Live%20Well.png"')?.path).toBe('Live%20Well.png');
        expect(reader.readUrl('Live%20Well.png"')?.path).toBe('Live Well.png');
        expect(reader.readUrl('Live%2520Well.png"')?.path).toBe('Live%20Well.png');
        // Nobody wrote these as URLs, but older versions did leave them in the pages.
        expect(reader.readUrl('photo#1.png"')?.path).toBe('photo#1.png');
        expect(reader.readUrl('unknown.png"')).toBeNull();
    });

    it('prefers a percent-encoded path when it takes more of the text', () => {
        expect(readerOf(['Unit', 'Unit 2/a.png']).read('Unit%202/a.png')?.path).toBe('Unit 2/a.png');
        expect(readerOf(['photo.png']).read('%70hoto.png')?.path).toBe('photo.png');
    });

    it('ignores empty paths and keeps the first of two entries for the same path', () => {
        const reader = new AssetPathReader([
            ['', 'nothing'],
            ['photo.png', 'first'],
            ['photo.png', 'second'],
        ]);
        expect(reader.read('photo.png')?.value).toBe('first');
        expect(reader.read('"')).toBeNull();
        expect(new AssetPathReader([]).read('photo.png')).toBeNull();
    });
});

describe('writeAssetPath', () => {
    it('keeps the name as it is, which is what released versions look for', () => {
        for (const name of [
            'photo#1.png',
            'what?.png',
            'Live%20Well.png',
            '100%.png',
            'photo&copy;.png',
            "l'ete.png",
        ]) {
            expect(writeAssetPath(name)).toBe(name);
            expect(writeAssetPath(name, '"', readerOf(SPECIAL_NAMES))).toBe(name);
        }
    });

    it('encodes a name that the text around it could not hold', () => {
        for (const name of ['a"b.png', 'a<b.png', 'a>b.png', 'a\\b.png', 'a\nb.png', 'a\u2028b.png', 'a\u2029b.png']) {
            expect(writeAssetPath(name)).toBe(encodeEveryByte(name));
        }
        expect(writeAssetPath('a\uD800b.png')).toBe(encodeEveryByte('a\uFFFDb.png'));
    });

    it('encodes a name that would be read as another one', () => {
        // "guide" followed by "#1.pdf" is also the name of a file.
        expect(writeAssetPath('guide', '#1.pdf"', readerOf(['guide', 'guide#1.pdf']))).toBe(encodeEveryByte('guide'));
        expect(writeAssetPath('guide', '#page=2"', readerOf(['guide', 'guide#1.pdf']))).toBe('guide');
    });

    it('keeps a literal all-byte name distinct from the file it spells, even before a fragment', () => {
        for (const [name, after] of [
            ['a"b.png', '"'],
            ['"', ''],
            ['Unit 1/a"b.pdf', '#page=2'],
        ]) {
            const literal = encodeEveryByte(name);
            const names = [name, literal];
            const reader = readerOf(names);
            for (const prefix of ['', 'content/resources/']) {
                const packaged = readerOf(names.map(path => prefix + path));
                for (const path of names) {
                    const written = prefix + writeAssetPath(path, after, reader);
                    expect(packaged.read(written + after)).toEqual({
                        path: prefix + path,
                        value: prefix + path,
                        length: written.length,
                    });
                }
            }
            expect(writeAssetPath(literal, after, reader)).toBe(literal);
        }
    });

    it('writes every name so that it is read back, whatever follows it', () => {
        const reader = readerOf(SPECIAL_NAMES);
        const followings = ['', '"', "'", '\\"', '&quot;', ')', ' 2x, ', '#page=2"', '#1.pdf"', '?v=1"', '.</p>'];
        for (const name of SPECIAL_NAMES) {
            for (const following of followings) {
                const written = writeAssetPath(name, following, reader);
                expect({ following, ...reader.read(written + following) }).toEqual({
                    following,
                    path: name,
                    value: name,
                    length: written.length,
                });
            }
        }
    });
});

describe('replaceReferences', () => {
    const resolve = (text: string) => {
        const [name] = /^\w+/.exec(text) ?? [''];
        return name.startsWith('known') ? { value: `<${name}>`, length: name.length } : null;
    };

    it('replaces what resolves and leaves everything else as it was', () => {
        expect(replaceReferences('a @known1 b @other c @known2', /@/g, resolve)).toBe('a <known1> b @other c <known2>');
        expect(replaceReferences('nothing here', /@/g, resolve)).toBe('nothing here');
    });

    it('passes the marker that was found and skips the ones inside a replaced text', () => {
        const markers: string[] = [];
        const result = replaceReferences('src="a src="b', /(src|href)="/g, (text, [, attribute]) => {
            markers.push(attribute);
            return { value: `[${attribute}]`, length: text.length };
        });
        expect(result).toBe('[src]');
        expect(markers).toEqual(['src']);
    });
});

describe('REMOTE_URL', () => {
    const PATH = 'content/resources/guide.pdf';
    const marker = new RegExp(`${REMOTE_URL}|content/resources/`, 'gi');
    const replace = (text: string) => replaceReferences(text, marker, () => ({ value: 'FOUND/', length: 0 }));
    const escapeHtml = (text: string) =>
        text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    const inAttribute = (url: string) => `<a href="${escapeHtml(url)}">`;
    const inData = (value: string, file = PATH) => `<div data-json="${escapeHtml(JSON.stringify({ value, file }))}">`;

    it.each([
        `https://other.example/course/${PATH}#page=2`,
        `HTTPS://user@Other.example:8080/viewer.html?a=1&file=${PATH}&page=2`,
        `//other.example/files?list=intro.pdf,${PATH},${PATH}`,
        `https://other.example/files?list='intro.pdf','${PATH}'`,
        `https://other.example/photo 2x, ${PATH}, ${PATH}`,
        `https://other.example/search?q="unit 1",${PATH}`,
        `https://other.example/viewer.html?title="Unit"&file=${PATH}`,
        `https://other.example/unit(1)/files(${PATH})`,
        `https://other.example/my files/viewer.html?file=${PATH}`,
        `https://other.example/files;list=a|${PATH};v=2`,
        `mailto:someone@other.example?subject=Guide&body=Look at ${PATH}`,
    ])('holds the paths of another website: %s', url => {
        const attributes = `${inAttribute(url)}<a href='${url.replaceAll('&', '&amp;').replaceAll("'", '&#39;')}'>`;
        expect(replace(attributes)).toBe(attributes);
        // The next value of the data is a file of the project
        for (const value of [url, inAttribute(url), inData(inAttribute(url), url)]) {
            const data = inData(value);
            const end = data.lastIndexOf(PATH);
            expect(replace(data)).toBe(data.slice(0, end) + 'FOUND/guide.pdf' + data.slice(end + PATH.length));
        }
    });

    it.each([
        '<a href="https://other.example/">Other</a> <a href="PATH">',
        "<a href=https://other.example/><img src='PATH'>",
        '<img srcset="https://other.example/a.png 1x, PATH 2x">',
        '<img srcset="https://other.example/a.png, PATH 2x">',
        '<p style="background:url(//other.example/a(1).png),url(PATH)">',
        '&quot;https://other.example/a.png&quot;,&quot;PATH&quot;',
        '&lt;b&gt;https://other.example/&lt;/b&gt;PATH',
        '<a href="viewer.html?from=https://other.example/&amp;file=PATH">',
        "open('https://other.example/','PATH')",
        '{"srcset":"https://other.example/a.png 1x, PATH 2x"}',
        // An apostrophe, or a quote that nobody closes, is not the start of a URL that goes on to the next one
        '<img title="Visita l\'https://other.example/ ara" src="PATH">',
        '<img title="Visita l&#39;https://other.example/" src="PATH">',
        '{"text":"Visita l\'https://other.example/","file":"PATH"}',
        '{"text":"See \\"https://other.example/","file":"PATH"}',
        "&quot;l'https://other.example/&quot;,&quot;file&quot;:&quot;PATH&quot;",
        "/* l'https://other.example/ */\nurl(PATH)",
        '"See https://other.example/\\nPATH"',
        '<iframe src="https://docs.example/viewer?url={{context_path}}/PATH">',
    ])('ends before a file of the project: %s', text => {
        expect(replace(text.replace('PATH', PATH))).toBe(text.replace('PATH', 'FOUND/guide.pdf'));
    });

    it('gets through a long text that looks like a URL', () => {
        const start = performance.now();
        for (const opening of ['"https:', "'https:", ' https:', '?a=https:', '<audio src="data:audio/mpeg;base64,']) {
            for (const part of ['a', '"', "'a", '\\', '&amp;', '(a', 'https://', '?a.b=x&', ' 11111', 'srcset ']) {
                const text = `${opening}//${part.repeat(100_000)}\n<img src="`;
                expect(replace(text + PATH).slice(text.length)).toBe('FOUND/guide.pdf');
            }
        }
        expect(performance.now() - start).toBeLessThan(10_000);
    });
});
