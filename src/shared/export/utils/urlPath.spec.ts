import { describe, it, expect } from 'bun:test';
import {
    AssetPathReader,
    decodeUrlPath,
    encodeEveryByte,
    encodeUrlPath,
    endsInWords,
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

    it('allows legacy spaces in a URL without consuming a query or a PDF fragment', () => {
        const reader = readerOf(['Tom', 'Tom & Jerry.png', 'Tom & Jerry.png#part', 'Tom & Jerry.png?v=2']);
        for (const suffix of ['#part', '?v=2', '"', ' 2x']) {
            expect(reader.readUrl('Tom & Jerry.png' + suffix)?.path).toBe('Tom & Jerry.png');
            expect(reader.readUrl('Tom %26 Jerry.png' + suffix)?.path).toBe('Tom & Jerry.png');
        }
        expect(reader.readUrl('Tom 1x,other.png 2x')?.path).toBe('Tom');
    });

    it('reads a viewer parameter that holds a name, or a URL with its own escapes and fragment', () => {
        const reader = readerOf(['Unit 1.pdf', 'guide#1.pdf', 'C++.pdf', '50 a', '50%20a b.pdf', "l'ete (1).pdf"]);
        for (const [text, path, length, nestedUrl] of [
            ['Unit%201.pdf&amp;page=2', 'Unit 1.pdf', 12, undefined],
            ['Unit%25201.pdf%23page%3D2', 'Unit 1.pdf', 14, true],
            ['guide%25231.pdf%3Fv%3D1"', 'guide#1.pdf', 15, true],
            // A space can also be "+", unless there is a file with that name
            ['Unit+1.pdf"', 'Unit 1.pdf', 10, false],
            ['Unit+1.pdf%23page%3D2', 'Unit 1.pdf', 10, true],
            ['C++.pdf"', 'C++.pdf', 7, undefined],
            // The longest name wins here too
            ['50%2520a b.pdf"', '50%20a b.pdf', 14, undefined],
            // An apostrophe can be part of the name, or end the parameter
            ["l'ete+(1).pdf'", "l'ete (1).pdf", 13, false],
            ["l'ete%2520(1).pdf%23page%3D2'", "l'ete (1).pdf", 17, true],
            ["guide%25231.pdf','Unit+1.pdf'", 'guide#1.pdf', 15, true],
            ["Unit+1.pdf'%23page", 'Unit 1.pdf', 10, false],
        ] as const) {
            const { nestedUrl: isNested, ...found } = reader.readParameter(text)!;
            expect({ ...found, isNested }).toEqual({ path, value: path, length, isNested: nestedUrl });
        }
        expect(reader.readParameter('Unit+2.pdf%23page%3D2')).toBeNull();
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

describe('endsInWords', () => {
    const PATH = 'content/resources/guide.pdf';
    const inAttribute = (data: object) => {
        const value = JSON.stringify(data).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
        return `<div data-json="${value.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}">`;
    };
    /** What comes before the path in a page, and in the data of an activity that holds that page in several ways. */
    const beforePath = (html: string) =>
        [
            html,
            JSON.stringify({ html }),
            JSON.stringify({ html }).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e'),
            inAttribute({ html }),
            inAttribute({ html: inAttribute({ html }) }),
        ].map(text => text.slice(0, text.indexOf(PATH)));

    it.each([
        `<p>See ${PATH}.</p>`,
        `<p>See</p>\n(${PATH})`,
        `<p class="a" title='b "c" > d'>Open viewer.html?file=${PATH}</p>`,
        `<p><b>File</b> &gt; Open, if 2 < 3<!-- or not -->: ${PATH}</p>`,
        `<p>"Unit 1", 'Unit 2', l'ete, 5" and the parents' folder: ${PATH}</p>`,
        `<p>"Which one?", ${PATH}</p>`,
        `<style>p{color:red}</style>Path: ${PATH}`,
        `<p title="${'x'.repeat(200)}">${'word '.repeat(300)}: ${PATH}</p>`,
        // A quotation, and some CSS that the page shows
        `<p><b>File</b>: "${PATH}"</p>`,
        `<p>Obre l'arxiu (1) o 'viewer.html?file=${PATH}'</p>`,
        `<p>Open "a/b.pdf", 'c.pdf' and "${PATH}".</p>`,
        `<pre><b>p</b>{font-family:"Arial";background:url(${PATH})}</pre>`,
    ])('takes what follows a tag for words: %s', html => {
        for (const text of beforePath(html)) expect([text, endsInWords(text)]).toEqual([text, true]);
    });

    it.each([' ', '=', '(', ',', ':', '[', '{', '+'])('knows a quote that opens a value after "%s"', opening => {
        for (const text of beforePath(`a = "<b>Unit</b>"${opening}"viewer.html?file=${PATH}`)) {
            expect([text, endsInWords(text)]).toEqual([text, false]);
        }
    });

    it.each([
        `Path: ${PATH}`,
        `<p>Text</p><img src="${PATH}">`,
        `<img alt="a > b" srcset="a.png 1x, ${PATH} 2x">`,
        `<img srcset="viewer.html?filter=score>3 1x, ${PATH} 2x">`,
        `<iframe src="viewer.html?title=<b>Unit</b>&file=${PATH}">`,
        `<iframe src="viewer.html?title=<b>Unit</b> 1&file=${PATH}">`,
        `<iframe src='viewer.html?title=a<br>b&file=${PATH}'>`,
        `<p style="background:url(viewer.html?title=<b>Unit</b>&file=${PATH})">`,
        `<div>{"text":"a > b","url":"viewer.html?file=${PATH}"}</div>`,
        `<div>{"html":"<p>Text</p>","css":"font:\\"Arial\\";background:url(${PATH})"}</div>`,
        `<div>{"text":"${'\\n'.repeat(700)}${PATH}"}</div>`,
        `<p>Text</p><style>ul > li{background:url(${PATH})}</style>`,
        `<script>a = "<b>Unit</b>"; b = \`viewer.html?file=${PATH}\`</script>`,
        `<script>if (a > b) load(${PATH})</script>`,
        `<div>{"text":"<b>Unit</b> 5\\" x","url":"viewer.html?title=5\\" x&file=${PATH}"}</div>`,
        // What holds the tag ends before the value
        `<script>a = "<b>Unit</b> 1 " + b + '${PATH}'</script>`,
        `<script>a = \`<b>Unit</b>\`, b = "${PATH}"</script>`,
        `<script>a = \`<b>Unit</b> \${b("${PATH}")}\`</script>`,
        `<script>a = b.replace(/<br>/g, "${PATH}")</script>`,
        `<script>/* A <br> */ a = "${PATH}"</script>`,
        `<script>// A <br>\nreturn "${PATH}"</script>`,
        `<script>a("<b>Unit</b>"),b=c?'${PATH}':""</script>`,
        `<script>if(a=='<br>')return'b'}c=d||"viewer.html?file=${PATH}"</script>`,
        `<script>switch(a){case"<br>":b();case'${PATH}':c()}</script>`,
        `<style>/* A <br> */ p{background:url(${PATH})}</style>`,
        `<style>p::before{content:"<br> ";background:url(${PATH})}</style>`,
        `<div>["${PATH}"]</div>`,
    ])('does not take a value for words: %s', html => {
        for (const text of beforePath(html)) expect([text, endsInWords(text)]).toEqual([text, false]);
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
        `https://other.example/files?list=first.pdf,\n${PATH}`,
        `https://other.example/search?q="unit 1",${PATH}`,
        `https://other.example/viewer.html?title="Unit"&file=${PATH}`,
        `https://other.example/unit(1)/files(${PATH})`,
        `https://other.example/my files/viewer.html?file=${PATH}`,
        `https://other.example/files;list=a|${PATH};v=2`,
        `https://other.example/search?q=<b>unit</b>&score=>3&file=${PATH}`,
        `https://other.example/search?q="unit 1" 'b', ${PATH}`,
        // What follows these quotes looks like the rest of a tag
        `https://other.example/search?q='a' b='c'&file=${PATH}`,
        `https://other.example/search?q="a" b="c"&file=${PATH}`,
        `https://other.example/search?q='a'>3&file=${PATH}`,
        // A tag with attributes that is part of the URL
        `https://other.example/search?q=<a href="b">c</a>&file=${PATH}`,
        `https://other.example/search?q=a<b class='c'>d</b>&r=<i id=e>f</i>&file=${PATH}`,
        `https://other.example/search?file=${PATH}&q=<b class="c">d</b>&file=${PATH}`,
        `https://other.example/search?q=<script>a('b')</script>&file=${PATH}`,
        `https://web.archive.example/web/*/other.example/${PATH}`,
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
        '<a href=https://other.example/>b</a>\n<script>c = "PATH"</script>',
        "<script src=https://other.example/b.js></script><script>c('PATH')</script>",
        "<script>// https://other.example/</script><script>c('PATH')</script>",
        '<img srcset="https://other.example/a.png 1x, PATH 2x">',
        '<img srcset="https://other.example/a.png, PATH 2x">',
        '<p style="background:url(https://other.example/a(b(c)).png),url(PATH)">',
        '<p style="background:url(//other.example/a(1).png),url(PATH)">',
        '&quot;https://other.example/a.png&quot;,&quot;PATH&quot;',
        '&lt;b&gt;https://other.example/&lt;/b&gt;PATH',
        '<td>https://other.example/a.png</td><td>PATH',
        '<p>Link: \'https://other.example/</p><img src="PATH">',
        '{"html":"\\u003cb\\u003ehttps://other.example/\\u003c/b\\u003ePATH"}',
        '<a href="viewer.html?from=https://other.example/&amp;file=PATH">',
        "open('https://other.example/','PATH')",
        '[a](https://other.example/)![b](PATH)',
        '<div data-html="https://other.example/ &lt;img src=&quot;PATH&quot;&gt;">',
        // The value is a text that starts with an address and goes on with tags
        '{"html":"https://other.example/?a=1<br class=\\"b\\"><img alt=\\"c\\" src=\\"PATH\\">"}',
        '{"html":"https://other.example/ <b id=\\"c\\">d</b><style>b{background:url(PATH)}</style>"}',
        '{"html":"https://other.example/ <b id=\\"c\\">d</b><a href=\\"viewer.html?a=1&amp;file=PATH\\">"}',
        '{"html":"https://other.example/ <b id=\\"c\\">d</b><div>{\\"url\\":\\"PATH\\"}</div>"}',
        '{"html":"<p>\'https://other.example/</p><img\\tsrc=\\"PATH\\">"}',
        '{"srcset":"https://other.example/a.png 1x, PATH 2x"}',
        // An apostrophe, or a quote that nobody closes, is not the start of a URL that goes on to the next one
        '<img title="Visita l\'https://other.example/ ara" src="PATH">',
        '<img title="Visita l&#39;https://other.example/" src="PATH">',
        '<p>Visita l\'https://other.example/</p><img src="PATH">',
        '&lt;p&gt;Visita l&#39;https://other.example/&lt;/p&gt;&lt;img src=&quot;PATH&quot;&gt;',
        '{"text":"Visita l\'https://other.example/","file":"PATH"}',
        '{"text":"See \\"https://other.example/","file":"PATH"}',
        '{"html":"See \\"https://other.example/\\n<script>show(\'PATH\')</script>"}',
        '{"text":"See \\"https://other.example/\\n![b](PATH)","file":"PATH"}',
        "&quot;l'https://other.example/&quot;,&quot;file&quot;:&quot;PATH&quot;",
        "/* l'https://other.example/ */\nurl(PATH)",
        '/* "https://other.example/ */ url(PATH)',
        '<p>\'https://other.example/</p><img src="PATH">',
        "<p>'https://other.example/\nThe next line, url(PATH)</p>",
        "<img title='See \"https://other.example/' src='PATH'>",
        '{"html":"<img alt=\\"\'https://other.example/\\" src=\\"PATH\\">"}',
        '{"html":"<img alt=\\"&quot;https://other.example/\\" src=\\"PATH\\">"}',
        '{"text":"\'https://other.example/a.png\\n\'https://other.example/b","file":"PATH"}',
        '{"html":"<p>\'https://other.example/</p><img\\n src=\\"PATH\\">"}',
        '{"html":"\\u003cp\\u003eSee \'https://other.example/\\u003c/p\\u003e\\u003cimg src=\\"PATH\\"\\u003e"}',
        '{title:"See \'https://other.example/",width:100,src:"PATH"}',
        "{title:'See \"https://other.example/',width:100,src:'PATH'}",
        "Visita l'https://other.example/ ![b](PATH)",
        '<img title="\'https://other.example/" src="PATH" alt="the parents\'">',
        // The first tag after the address has others in its attributes
        '<p>Link: \'https://other.example/</p><img src="viewer.html?a=&lt;b&gt;b&lt;/b&gt;&amp;file=PATH" alt="it\'s">',
        '<p>Link: \'https://other.example/</p><img src="viewer.html?a=<b>b</b>&amp;file=PATH" alt="it\'s">',
        // A script and a style sheet do not need attributes to have a path
        "<p>Link: 'https://other.example/</p><style>p{background:url(PATH)}</style><p>it's</p>",
        '<p>Link \'https://other.example/</p><script>a="PATH"</script><p>it\'s</p>',
        '<p>Link: \'https://other.example/</p>\n<script>a="PATH"</script>\n<p>The parents\'</p>',
        // What looks like the quote that closes the address is in another text
        '<img title="L\'arxiu: \'https://other.example/" src="PATH"><p class="b">The parents\'</p>',
        '<img title="L\'arxiu: \'https://other.example/" src="PATH" alt=\'b\'>',
        '<img title="L\'arxiu \'https://other.example/" src="PATH" alt="The parents\'">',
        '{"text":"Link: \'https://other.example/","file":"PATH","more":"The parents\'"}',
        '{"html":"<img alt=\\"a=\'https://other.example/\\" src=\\"PATH\\">","more":"The parents\'"}',
        "<img title='Link: \"https://other.example/' src='PATH'> 5\", 6\"",
        "<style>/* Link: 'https://other.example/ */ .a{background:url(PATH)} /* The parents', */",
        'a() // Link: \'https://other.example/\nb = "PATH" // The parents\', c',
        '{"html":"<script>\\n// Link: \'https://other.example/\\nb = \\"PATH\\" // The parents\', c"}',
        "a='Link: \"https://other.example/web/*/b',c='PATH',d=\"'e'\"",
        "&quot;See https://other.example/l'ete&quot;,&quot;file&quot;:&quot;PATH&quot;",
        // The next quote of the same kind opens another value
        "<img title='a=\"https://other.example/' src='PATH' alt=\"\">",
        "<img title='a=\"https://other.example/' src='PATH'><p class=\"b\">",
        '<img title="Link: \'https://other.example/" src="PATH" alt=\'b\'>',
        '{"html":"<img title=\'a=\\"https://other.example/\' src=\'PATH\'>"}',
        '// a="https://other.example/\nb = \'PATH\'; c = "d"',
        '/* See: "https://other.example/ */ .a{content:"";background:url("PATH")}',
        "/* 'https://other.example/ */ .a{background:url(PATH)} /* The parents', */",
        // The same line break, as it is and in JSON
        "// See 'https://other.example/\nshow('PATH')",
        '{"html":"<script>// See \'https://other.example/\\nshow(\\"PATH\\")</script>"}',
        // A quote with a space after it closes something else
        "The parents' https://other.example/ ![b](PATH)",
        'var a = "https://other.example/?q=" // https://other.example/\n, b = "PATH"',
        '<p>The parents\' https://other.example/</p><img src="PATH">',
        "<img title='5\" https://other.example/' src='PATH'>",
        "<img title='&quot;a&quot; https://other.example/' src='PATH'>",
        "var a = 'x' // comment\n, b = 'PATH'",
        "a='See https://other.example/',b='PATH'",
        '[`https://other.example/`,`PATH`]',
        // The name of a property, or the end of another word
        "{tel:'PATH'}",
        "{hotel:'PATH'}",
        'hotel:PATH',
        '"See https://other.example/\\nPATH"',
        '<iframe src="https://docs.example/viewer?url={{context_path}}/PATH">',
    ])('ends before a file of the project: %s', text => {
        expect(replace(text.replace('PATH', PATH))).toBe(text.replace('PATH', 'FOUND/guide.pdf'));
    });

    it.each([
        `https://other.example/viewer.html?title=&quot;x&quot;&amp;file=${PATH}`,
        `https://other.example/viewer.html?filter=score&lt;3&amp;file=${PATH}`,
        `https://other.example/viewer.html?title=&lt;b&gt;x&lt;/b&gt;&amp;file=${PATH}`,
        `https://other.example/viewer.html?title=<b>x</b>&file=${PATH}`,
        `https://other.example/files?list='a','${PATH}'`,
        `https://other.example/a\`b/viewer.html?file=${PATH}`,
        `sms:+1234?body=${PATH}`,
    ])('separates the URLs of a srcset: %s', url => {
        expect(replace(`<img srcset="${PATH} 1x, ${url} 2x,\n${PATH} 3x">`)).toBe(
            `<img srcset="FOUND/guide.pdf 1x, ${url} 2x,\nFOUND/guide.pdf 3x">`,
        );
        expect(replace(`<img srcset="${url} 1x, ${PATH} 2x">`)).toBe(`<img srcset="${url} 1x, FOUND/guide.pdf 2x">`);
    });

    it.each([
        // The spaces before an address, a character escaped in JSON, and an e-mail after a tab
        `{"url":"  https://other.example/files?list=a, ${PATH}"}`,
        `{"url":"https://other.example/\\u00e1rea/viewer.html?file=${PATH}"}`,
        `{"css":"a{background:url(https://other.example/\\u00e1rea?q=\\u003cb\\u003ec\\u003c/b\\u003e&file=${PATH})}"}`,
        `{"srcset":"a.png 1x,\\n\\tmailto:me@other.example?body=${PATH} 2x"}`,
        // Quotes at the start of a line
        `{"text":"See\\n'https://other.example/my files/?file=${PATH}'"}`,
        `{"text":"'https://other.example/a\\n'mailto:me@other.example?body=${PATH}'"}`,
        `{"text":"See 'https://other.example/?q=\\"a\\"&file=${PATH}' now"}`,
        // Two addresses in the same text, the second one in a tag
        `{"html":"https://other.example/ <a class=\\"b\\" href=\\"https://other.example/?file=${PATH}\\">c</a>"}`,
        `<p>Link: 'https://other.example/<img src="b"></p><div>{"url":"https://other.example/?q='c'&file=${PATH}"}</div>`,
        // The quote that closes the address comes before a line break
        `{"html":"<script>a = {\\n  url: \\"https://other.example/?q='a'>3&file=${PATH}\\"\\n}</script>"}`,
        `{"html":"<img src=\\"https://other.example/?list='a','b'\\n,${PATH}\\"\\n\\talt=\\"c\\">"}`,
    ])('leaves the URL of another website in JSON: %s', text => {
        expect(replace(text)).toBe(text);
    });

    it.each([
        '{"text":"Link: \'https://other.example/","file":"URL"}',
        'show(\'a\', "URL")',
        '// Link: \'https://other.example/\nb = "URL"',
        '{"html":"<script>// Link: \'https://other.example/\\nb = \\"URL\\";"}',
        '/* Link: \'https://other.example/ */ .a{background:url("URL")}',
        '<p>Years: \'80s and <a href="URL">\'90s</a></p>',
    ])('does not take the quotes in a URL for those of a text before it: %s', text => {
        const link = text.replace('URL', `https://other.example/?q='a' b='c'&file=${PATH}`);
        expect(replace(link)).toBe(link);
    });

    it.each([
        ['a script', [',', ';', ' : ', ' ? ', ' + ', ' || ', ')', ']', '}', '']],
        ['a tag', ['<', '>', ' />', '&gt;', '\\u003e', ' alt=', ' download>', ' controls loop/>']],
    ])('finds the quote that closes a URL with other quotes in it, before the rest of %s', (_, following) => {
        const link = `x="https://other.example/?q='a' b='c'&file=${PATH}"`;
        for (const start of [link, link.replace(/['"]/g, quote => (quote === '"' ? "'" : '"'))]) {
            for (const after of following) {
                const end = after && `${after} url(${PATH})`;
                expect(replace(start + end)).toBe(start + end.replace(PATH, 'FOUND/guide.pdf'));
            }
        }
    });

    it.each(['a = ', 'a: ', 'a(', '[', '1, '])('knows that a quote opens a value after %s', before => {
        const link = `${before}'https://other.example/?q="a" b&file=${PATH}'`;
        expect(replace(link)).toBe(link);
    });

    it('finds the quote that closes a URL inside another value', () => {
        for (const link of [
            `<a onclick="x='https://other.example/?q=&quot;a&quot;, ${PATH}'" href=`,
            `<a onclick='x="https://other.example/?q=&#39;a&#39;, ${PATH}"' href=`,
        ]) {
            expect(replace(`${link}"${PATH}">`)).toBe(`${link}"FOUND/guide.pdf">`);
        }
    });

    it.each([`l'ete?file=${PATH}`, `Foo_(bar)?file=${PATH}`])(
        'keeps apostrophes and parentheses inside unquoted CSS URLs and recognizes the next URL: %s',
        path => {
            const remote = `url(https://other.example/${path})`;
            expect(replace(remote + ',url(' + PATH + ')')).toBe(remote + ',url(FOUND/guide.pdf)');
        },
    );

    it.each([
        `<p style="background:url(https://other.example/?q=&lt;b&gt;x&lt;/b&gt;&amp;file=${PATH})">`,
        `<style>p{background:url(https://other.example/?q=<b>x</b>&file=${PATH})}</style>`,
        `<meta http-equiv="refresh" content="0; url=https://other.example/?q=<b>x</b>&amp;file=${PATH}">`,
        `<a href=https://other.example/?q=&lt;b&gt;x&lt;/b&gt;&amp;file=${PATH}>`,
        // The page shows this address. A tag of the page would end it, but these are written as text
        `<p>https://other.example/?q=&lt;b&gt;x&lt;/b&gt;&amp;file=${PATH}</p>`,
        `&lt;p&gt;https://other.example/?q=&amp;lt;b&amp;gt;x&amp;lt;/b&amp;gt;&amp;amp;file=${PATH}&lt;/p&gt;`,
    ])('keeps the tags in a URL without quotes as a part of it: %s', text => {
        expect(replace(text)).toBe(text);
        expect(replace(inData(text))).toBe(inData(text, 'FOUND/guide.pdf'));
    });

    it('skips an entire long link but reads the next local URL', () => {
        const long = `https://other.example/?text=${'x'.repeat(25000)}`;
        const link = inAttribute(`${long}&file=${PATH}`);
        expect(replace(link + inAttribute(PATH))).toBe(link + inAttribute('FOUND/guide.pdf'));

        const list = `<img srcset="${long} 1x, https://other.example/?q=<b>c</b>&amp;file=${PATH} 2x, `;
        expect(replace(`${list}${PATH} 3x">`)).toBe(`${list}FOUND/guide.pdf 3x">`);
    });

    it.each(['https:&#47;&#47;', 'https:&sol;&sol;', '&#x2f;&#x2f;', 'HTTPS&colon;//', 'mailto&#58;'])(
        'recognizes an external address starting with %s',
        start => {
            const link = `<a href="${start}other.example/?file=${PATH}">`;
            expect(replace(link + inAttribute(PATH))).toBe(link + inAttribute('FOUND/guide.pdf'));
        },
    );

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
