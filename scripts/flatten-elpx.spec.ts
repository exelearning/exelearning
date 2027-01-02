/**
 * The flattening script must leave every reference of the package leading to its file, however
 * content.xml and the pages write the name.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { parseFragment } from 'parse5';

import { AssetPathReader, encodeEveryByte, encodeUrlPath } from '../src/shared/export/utils/urlPath';
import { flattenFile } from './flatten-elpx';

const FOLDER_A = '20251009090601DKVACR';
const FOLDER_B = '20251009090602SQPBIF';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flatten-elpx-spec-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const encode = (value: string) => new TextEncoder().encode(value);
const decode = (value: Uint8Array | undefined) => value && new TextDecoder().decode(value);

/** Flatten a package with these files and return its entries as text. */
async function flatten(resources: Record<string, string>, documents: Record<string, string>) {
    const input = path.join(dir, 'input.elpx');
    const output = path.join(dir, 'output.elpx');
    const entries = Object.entries(resources).map(([name, data]) => [`content/resources/${name}`, encode(data)]);
    const texts = Object.entries(documents).map(([name, data]) => [name, encode(data)]);
    fs.writeFileSync(input, zipSync(Object.fromEntries([...texts, ...entries])));
    const stats = await flattenFile(input, output);
    const files = Object.entries(unzipSync(new Uint8Array(fs.readFileSync(output))));
    return { stats, files: Object.fromEntries(files.map(([name, data]) => [name, decode(data)])) };
}

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** The first element of some HTML, as a browser reads it. */
function parseElement(html: string) {
    const [element] = parseFragment(html).childNodes;
    if (!('attrs' in element)) throw new Error('No element in ' + html);
    const [child] = element.childNodes;
    return {
        text: child && 'value' in child ? child.value : '',
        attributes: Object.fromEntries(element.attrs.map(({ name, value }) => [name, value])),
    };
}

/** What can hold a URL, or another of these. Each one escapes what it holds, and reads it as a program does. */
const holders = {
    image: {
        write: (url: string) => `<img src="${escapeHtml(url)}">`,
        read: (html: string) => parseElement(html).attributes.src,
    },
    data: {
        write: (value: string) => `<div data-json="${escapeHtml(JSON.stringify({ value }))}"></div>`,
        read: (html: string): string => JSON.parse(parseElement(html).attributes['data-json']).value,
    },
    script: {
        write: (value: string) => `<script type="application/json">${JSON.stringify({ value })}</script>`,
        read: (html: string): string => JSON.parse(parseElement(html).text).value,
    },
};

describe('flatten-elpx', () => {
    it.each([[true], [false]])('reserves existing names and suffixes (root first: %s)', async rootFirst => {
        const fixed = { 'photo#1.png': 'root', 'mine/pic_2.png': 'user folder' };
        const moved = {
            [`${FOLDER_A}/photo#1.png`]: 'different',
            [`${FOLDER_A}/mine/pic.png`]: 'first',
            [`${FOLDER_B}/mine/pic.png`]: 'second',
            [`${FOLDER_B}/mine/pic_3.png`]: 'reserved',
        };
        const resources = rootFirst ? { ...fixed, ...moved } : { ...moved, ...fixed };
        const names = Object.keys(resources);
        const xml = names.map(name => `{{context_path}}/content/resources/${name}`).join('\n');
        const html = names.map(name => `<img src="content/resources/${encodeUrlPath(name)}">`).join('\n');
        const { files, stats } = await flatten(resources, { 'content.xml': xml, 'index.html': html });
        expect(stats.conflicts).toBe(2);
        expect(files['content/resources/photo#1.png']).toBe('root');
        expect(files['content/resources/mine/pic_2.png']).toBe('user folder');
        expect(files['content/resources/mine/pic_3.png']).toBe('reserved');
        const paths = files['content.xml']!.split('\n').map(ref => ref.slice('{{context_path}}/'.length));
        expect(paths.map(name => files[name])).toEqual(Object.values(resources));
        const urls = [...files['index.html']!.matchAll(/src="([^"]+)"/g)];
        expect(urls.map(([, url]) => files[decodeURIComponent(url)])).toEqual(Object.values(resources));
    });

    it('does not let a moved file shadow the encoded reference of an existing root file', async () => {
        const literal = '%61%22%62%2E%70%6E%67';
        const { files } = await flatten(
            { 'a"b.png': 'image', [`${FOLDER_A}/${literal}`]: 'attachment' },
            {
                'content.xml':
                    `<htmlView><![CDATA[<img src="{{context_path}}/content/resources/${literal}">` +
                    `<a href="{{context_path}}/content/resources/${FOLDER_A}/${literal}">file</a>]]></htmlView>`,
            },
        );
        const reader = new AssetPathReader(Object.entries(files));
        const references = files['content.xml']!.split('{{context_path}}/').slice(1);
        expect(references.map(ref => reader.read(ref)?.value)).toEqual(['image', 'attachment']);
    });

    it('keeps links into user folders and other websites untouched, and preserves PDF fragments', async () => {
        const source = `${FOLDER_A}/guide#1.pdf`;
        const url = encodeUrlPath(source);
        const sites = [
            'other.example',
            'other.example/unit(1)',
            'other.example/m%C3%B3dulo%C3%B1',
            'other.example/a/..',
        ];
        const unrelated =
            sites.map(site => `<a href="https://${site}/content/resources/${url}"></a>`).join('') +
            `<a href="content/resources/mine/${url}"></a>`;
        const { files } = await flatten(
            { [source]: 'document', ['mine/' + source]: 'another document' },
            {
                'content.xml': `<value>{{context_path}}/content/resources/${source}#page=2</value>`,
                'index.html': unrelated + `<a href="content/resources/${url}#page=2"></a>`,
            },
        );
        expect(files['content.xml']).toBe('<value>{{context_path}}/content/resources/guide#1.pdf#page=2</value>');
        expect(files['index.html']).toBe(unrelated + '<a href="content/resources/guide%231.pdf#page=2"></a>');
        expect(files['content/resources/mine/' + source]).toBe('another document');
    });

    it.each([
        ['srcset', 'srcset="URL 1x,URL 2x"'],
        ['a srcset in several lines, inside JSON', '"<img srcset=\\"URL 1x,\\n\\t\\tURL 2x\\">"'],
        ['CSS', "url(URL) url('URL') url(&quot;URL&quot;) url(&#39;URL&#39;)"],
        [
            'HTML in the data of an attribute',
            '&lt;p style=\\&quot;background:url(&amp;quot;URL&amp;quot;)\\&quot;&gt;URL.&lt;/p&gt;',
        ],
        ['text', '<p>See: (URL), [URL] and URL.</p>'],
        [
            'the parameter of another URL',
            'src="viewer.html?a=1&amp;file=URL&amp;page=2" src=\'viewer.html?file=URL#page=2\'',
        ],
    ])('rewrites a reference wherever it starts: %s', async (_, context) => {
        const write = (paths: string[]) => paths.map(url => context.replaceAll('URL', url)).join('\n');
        const inXml = ['{{context_path}}/content/resources/', '{{context_path}}/'];
        const inPages = ['content/resources/', '../content/resources/', '/content/resources/', '../resources/'];
        const documents = (name: string) => ({
            'content.xml': `<htmlView><![CDATA[${write(inXml.map(start => start + name))}]]></htmlView>`,
            'html/page.html': write(inPages.map(start => start + name)),
        });
        const { files } = await flatten({ [`${FOLDER_A}/guide.pdf`]: 'guide' }, documents(`${FOLDER_A}/guide.pdf`));

        expect(files).toEqual({ ...documents('guide.pdf'), 'content/resources/guide.pdf': 'guide' });
    });

    it('finds a name whose & is escaped once or twice, and writes it back in the same way', async () => {
        // Version 3 did not use CDATA, so the HTML of content.xml is escaped again.
        const write = (folder: string) =>
            [
                `<value>{{context_path}}/${folder}Tom &amp; Jerry&apos;s #1.png</value>`,
                `<htmlView><![CDATA[<img src="{{context_path}}/${folder}Tom &amp; Jerry's #1.png">]]></htmlView>`,
                `<htmlView>&lt;img src="{{context_path}}/${folder}Tom &amp;amp; Jerry's #1.png"&gt;</htmlView>`,
            ].join('\n');
        const data = (once: string, twice: string) =>
            `<div data-json="{&quot;url&quot;:&quot;resources/${once}&quot;,` +
            `&quot;html&quot;:&quot;&lt;img src=\\&quot;resources/${twice}\\&quot;&gt;&quot;}">`;
        const { files } = await flatten(
            { [`${FOLDER_A}/Tom & Jerry's #1.png`]: 'picture' },
            {
                'content.xml': write(`${FOLDER_A}/`),
                'index.html': data(`${FOLDER_A}/Tom &amp; Jerry's #1.png`, `${FOLDER_A}/Tom &amp;amp; Jerry's #1.png`),
            },
        );

        expect(files['content.xml']).toBe(write(''));
        expect(files['index.html']).toBe(data('Tom%20%26%20Jerry%27s%20%231.png', 'Tom%20%26%20Jerry%27s%20%231.png'));
    });

    it('does not read a reference again from one of its folders', async () => {
        const names = [`my resources/${FOLDER_A}/photo.png`, `mine/${FOLDER_A}/a"b.png`];
        const moved = Object.fromEntries(['photo.png', 'a"b.png'].map(name => [`${FOLDER_A}/${name}`, 'moved']));
        const documents = {
            'content.xml':
                `<img src="{{context_path}}/content/resources/${names[0]}">` +
                `<img src="{{context_path}}/content/resources/${encodeEveryByte(names[1])}">`,
            'index.html': names.map(name => `<img src="content/resources/${encodeUrlPath(name)}">`).join(''),
        };
        const { files } = await flatten({ ...moved, [names[0]]: 'mine', [names[1]]: 'mine' }, documents);

        expect(files).toMatchObject(documents);
        expect(files['content/resources/photo.png']).toBe('moved');
    });

    it('uses the XML spelling for an icon and the literal spelling inside CDATA', async () => {
        const link = `{{context_path}}/content/resources/${FOLDER_B}/photo&amp;copy;.png`;
        const { files } = await flatten(
            {
                [`${FOLDER_A}/photo&copy;.png`]: 'first',
                [`${FOLDER_B}/photo&copy;.png`]: 'icon',
                [`${FOLDER_B}/photo&amp;copy;.png`]: 'image',
            },
            {
                'content.xml':
                    `<value>${link}</value><value>${link.replace('&', '&amp;')}</value>` +
                    `<htmlView><![CDATA[<img src="${link}">]]></htmlView>`,
            },
        );
        // Both names of the folder get the suffix that one of them needs, because they can be mixed up.
        expect(files['content.xml']).toContain(
            '<value>{{context_path}}/content/resources/photo&amp;copy;_2.png</value>',
        );
        expect(files['content.xml']).toContain(
            '<value>{{context_path}}/content/resources/photo&amp;amp;copy;_2.png</value>',
        );
        expect(files['content.xml']).toContain('<img src="{{context_path}}/content/resources/photo&amp;copy;_2.png">');
        expect(files['content/resources/photo&copy;_2.png']).toBe('icon');
        expect(files['content/resources/photo&amp;copy;_2.png']).toBe('image');
    });

    it.each([
        [['image']],
        [['data']],
        [['image', 'data']],
        [['image', 'data', 'data']],
        [['script']],
        [['image', 'script']],
        [['image', 'data', 'script']],
    ] as (keyof typeof holders)[][][])('tells look-alike names apart in %j', async inside => {
        const write = (url: string) => inside.reduce((held, holder) => holders[holder].write(held), url);
        const read = (held: string) => inside.reduceRight((text, holder) => holders[holder].read(text), held);
        const pairs = [
            ['photo&copy;.png', 'photo&amp;copy;.png'],
            ['Tom & Jerry.png', 'Tom &amp; Jerry.png'],
            ['photo©.png', 'photo&copy;.png'],
            ['a&b/photo.png', 'a&amp;b/photo.png'],
        ];
        for (const names of pairs) {
            // The root can have one of the names already, or a file called like the folder of one of them.
            for (const existing of [[], [names[0]], [names[1]], [names[0].split('/')[0]]]) {
                const { files } = await flatten(
                    Object.fromEntries([
                        ...existing.map(name => [name, 'another file']),
                        ...names.map(name => [`${FOLDER_A}/${name}`, name]),
                    ]),
                    {
                        'content.xml': '',
                        // Released versions did not percent-encode the names
                        'index.html': names.map(name => write(`content/resources/${FOLDER_A}/${name}`)).join('\n'),
                    },
                );
                const urls = files['index.html']!.split('\n').map(read);
                expect(urls.map(url => files[decodeURIComponent(url)])).toEqual(names);
            }
        }
    });

    it.each([
        // The files of the package, and the names that they get
        [
            'a folder of the author',
            ['notes', `${FOLDER_A}/notes`, 'notes_2/a.png'],
            ['notes', 'notes_3', 'notes_2/a.png'],
        ],
        [
            'a file of the author',
            ['notes', `${FOLDER_A}/notes/a.png`, `${FOLDER_A}/notes/unit/b.png`],
            ['notes', 'notes_2/a.png', 'notes_2/unit/b.png'],
        ],
        ['another file that moves', [`${FOLDER_A}/notes`, `${FOLDER_B}/notes/a.png`], ['notes_2', 'notes/a.png']],
        ['a name in another case', ['Notes/a.png', `${FOLDER_A}/notes`], ['Notes/a.png', 'notes_2']],
        [
            'a file with the first suffix',
            ['unit/notes', 'unit/notes_2', `${FOLDER_A}/unit/notes/a.png`],
            ['unit/notes', 'unit/notes_2', 'unit/notes_3/a.png'],
        ],
    ])('never gives a file the name of a folder: %s', async (_, sources, names) => {
        const { files } = await flatten(Object.fromEntries(sources.map(name => [name, `bytes of ${name}`])), {
            'content.xml': sources.map(name => `{{context_path}}/content/resources/${name}`).join('\n'),
            'index.html': sources.map(name => `content/resources/${encodeUrlPath(name)}`).join('\n'),
        });

        const paths = names.map(name => `content/resources/${name}`);
        expect(files).toEqual({
            'content.xml': paths.map(path => `{{context_path}}/${path}`).join('\n'),
            'index.html': paths.map(encodeUrlPath).join('\n'),
            ...Object.fromEntries(paths.map((path, index) => [path, `bytes of ${sources[index]}`])),
        });
    });

    it.each([
        ['https://other.example/viewer.html?file=PATH', false],
        ['HTTPS://Other.example/files?list=intro.pdf,PATH', false],
        ["//other.example/files?list='PATH'", false],
        ['https://other.example/files?list=intro.pdf, PATH', false],
        ['https://other.example/unit(1)/my files/PATH#page=2', false],
        ['https://other.example/search?q="unit 1",PATH', false],
        ['https://other.example/viewer.html?file=ENCODED&page=2', false],
        ['mailto:someone@other.example?body=PATH', false],
        ['viewer.html?file=PATH', true],
        ['viewer.html?base=https://other.example/&file=PATH', true],
        ['viewer.html?base%5B0%5D=https://other.example/&file=PATH', true],
        ['viewer.html?base[0]=https://other.example/&file=PATH', true],
        ['https://other.example/viewer?filter=score<3&file=PATH', false],
        ['sms:+1234?body=PATH', false],
        ['viewer.html?file=ENCODED&page=2', true],
        ['https://other.example/viewer?title="x" y&file=PATH', false],
    ])('only changes the links of the project: %s', async (url, isLocal) => {
        const path = `content/resources/${FOLDER_A}/guide.pdf`;
        const link = url.replace('PATH', path).replace('ENCODED', encodeURIComponent(path));
        const image = holders.image.write(link);
        const page = [image, ...[link, image].map(holders.data.write), holders.script.write(link)].join('\n');
        const documents = { 'content.xml': `<htmlView><![CDATA[${page}]]></htmlView>`, 'index.html': page };
        const { files } = await flatten({ [`${FOLDER_A}/guide.pdf`]: 'guide' }, documents);

        const flat = (text: string) => (isLocal ? text.replace(new RegExp(`${FOLDER_A}(?:/|%2F)`, 'g'), '') : text);
        expect(files['index.html']).toBe(flat(documents['index.html']));
        expect(files['content.xml']).toBe(flat(documents['content.xml']));
    });

    it('changes a file of the project after a text with the URL of another website', async () => {
        const page = (path: string) => `<img title="Visita l'https://other.example/" src="content/resources/${path}">`;
        const { files } = await flatten(
            { [`${FOLDER_A}/photo.png`]: 'picture' },
            { 'content.xml': '', 'index.html': page(`${FOLDER_A}/photo.png`) },
        );

        expect(files['index.html']).toBe(page('photo.png'));
    });

    it('changes a file of the project that another website shows', async () => {
        const viewer = 'https://docs.example/viewer?url={{context_path}}/content/resources/';
        const { files } = await flatten(
            { [`${FOLDER_A}/guide.pdf`]: 'guide' },
            { 'content.xml': `<iframe src="${viewer}${FOLDER_A}/guide.pdf&embedded=true">` },
        );

        expect(files['content.xml']).toBe(`<iframe src="${viewer}guide.pdf&embedded=true">`);
    });

    it.each([
        "<p>The parents' https://other.example/info</p>",
        "<p>See 'https://other.example/info</p>",
        "<script>var title = 'x' // a comment\n;</script>",
    ])('updates the image after a text with quotes: %s', async text => {
        const page = (folder: string) => `${text}<img src="content/resources/${folder}cover.png">`;
        const { files } = await flatten(
            { [`${FOLDER_A}/cover.png`]: 'picture' },
            { 'content.xml': `<x><![CDATA[${page(FOLDER_A + '/')}]]></x>`, 'index.html': page(FOLDER_A + '/') },
        );
        expect(files['index.html']).toBe(page(''));
        expect(files['content.xml']).toBe(`<x><![CDATA[${page('')}]]></x>`);
    });

    it('keeps the single parameter encoding of a literal percent sequence', async () => {
        const name = 'Live%20Well.pdf';
        const url = (folder: string) => 'viewer.html?file=' + encodeURIComponent('content/resources/' + folder + name);
        const { files } = await flatten(
            { [`${FOLDER_A}/${name}`]: 'document' },
            { 'content.xml': '', 'index.html': holders.image.write(url(FOLDER_A + '/')) },
        );
        expect(holders.image.read(files['index.html']!)).toBe(url(''));
    });

    it('encodes in a parameter what would end the attribute', async () => {
        const { files } = await flatten(
            { [`${FOLDER_A}/l'ete (1).png`]: 'picture' },
            {
                'content.xml': '',
                'index.html': `<a href='viewer.html?file=content%2fresources%2f${FOLDER_A}%2fl&#39;ete%20(1).png'>`,
            },
        );

        expect(files['index.html']).toBe(`<a href='viewer.html?file=content%2fresources%2fl%27ete%20%281%29.png'>`);
    });

    it('reads the escapes of JSON', async () => {
        const json = (name: string) => `{"url":"{{context_path}}/content/resources/${name}#page=2"}`;
        const { files } = await flatten(
            { "Tom's café.pdf": 'another', [`${FOLDER_A}/Tom's café.pdf`]: 'guide' },
            { 'content.xml': `<![CDATA[${json(`${FOLDER_A}/Tom\\u0027s caf\\u00e9.pdf`)}]]>` },
        );

        expect(files['content.xml']).toBe(`<![CDATA[${json('Tom\\u0027s caf\\u00e9_2.pdf')}]]>`);
        expect(files["content/resources/Tom's café_2.pdf"]).toBe('guide');
    });

    it('does not leave a name that starts like the one of another file', async () => {
        // The importer reads the HTML of version 3 without undoing its entities.
        const write = (name: string) => `<![CDATA[<img src="{{context_path}}/content/resources/${name}">]]>`;
        const { files } = await flatten(
            { [`${FOLDER_A}/Tom`]: 'attachment', [`${FOLDER_A}/Tom & Jerry.png`]: 'picture' },
            { 'content.xml': write(`${FOLDER_A}/Tom &amp; Jerry.png`) },
        );

        expect(files['content.xml']).toBe(write(encodeEveryByte('Tom & Jerry.png')));
    });

    it.each(['Tom', 'Tom & Jerry.png'])('reads the whole legacy image name when the root has %s', async root => {
        const name = 'Tom & Jerry.png';
        const folder = `${FOLDER_A}/`;
        const url = `content/resources/${folder}Tom &amp; Jerry.png`;
        const { files } = await flatten(
            { [root]: 'unrelated', [folder + 'Tom']: 'attachment', [folder + name]: 'image' },
            {
                'content.xml': '',
                'index.html': `<img src="${url}">`,
                'html/other.html': holders.data.write(holders.image.write('../content/resources/' + folder + name)),
            },
        );
        const nested = holders.data.read(files['html/other.html']!);
        for (const html of [files['index.html']!, nested]) {
            const path = decodeURIComponent(holders.image.read(html)).replace(/^\.\.\//, '');
            expect(files[path]).toBe('image');
        }
    });

    it.each([[true], [false]])('moves embedded files together (page first: %s)', async first => {
        const items = [
            [`${FOLDER_A}/unit/notes/index.html`, '<img src="images/cover.png">'],
            [`${FOLDER_A}/unit/notes/images/cover.png`, 'inside'],
        ];
        const resources = {
            'unit/notes': 'attachment',
            'unit/notes_2/images/cover.png': 'outside',
            [`${FOLDER_B}/unit/notes_3/other.png`]: 'reserved',
            ...Object.fromEntries(first ? items : items.reverse()),
        };
        const { files } = await flatten(resources, {
            'content.xml': '',
            'index.html': `<iframe src="content/resources/${FOLDER_A}/unit/notes/index.html"></iframe>`,
        });
        const page = parseElement(files['index.html']!).attributes.src;
        expect(page).toBe('content/resources/unit/notes_4/index.html');
        const cover = new URL(holders.image.read(files[page]!), 'https://course.example/' + page);
        expect(files[cover.pathname.slice(1)]).toBe('inside');
        expect(files['content/resources/unit/notes_2/images/cover.png']).toBe('outside');
    });

    it.each(['notes/cover.png', 'notes/images', 'notes/index.html'])(
        'keeps embedded content intact when only a child collides with %s',
        async existing => {
            const image = existing === 'notes/images' ? 'images/cover.png' : 'cover.png';
            const { files } = await flatten(
                {
                    [existing]: 'author',
                    [`${FOLDER_A}/notes/${image}`]: 'embedded',
                    [`${FOLDER_A}/notes/index.html`]: holders.image.write(image),
                },
                {
                    'content.xml': '',
                    'index.html': holders.image.write(`content/resources/${FOLDER_A}/notes/index.html`),
                },
            );
            const page = holders.image.read(files['index.html']!);
            const cover = new URL(holders.image.read(files[page]!), 'https://course.example/' + page);
            expect(files[cover.pathname.slice(1)]).toBe('embedded');
            expect(files['content/resources/' + existing]).toBe('author');
        },
    );

    it.each([
        ['index.html', 'cover.png', 'cover.png'],
        ['index.html', 'notes/cover.png', 'notes/style.css'],
        ['notes/sub/index.html', '../cover.png', 'notes/cover.png'],
    ])('preserves links from %s to %s on a conflict with %s', async (document, link, conflict) => {
        const image = new URL(link, 'https://course.example/' + document).pathname.slice(1);
        const html = holders.image.write(link);
        const { files } = await flatten(
            {
                [conflict]: 'author',
                [`${FOLDER_B}/other.png`]: 'unrelated',
                [`${FOLDER_A}/${document}`]: html,
                ...(conflict === image ? {} : { [`${FOLDER_A}/${conflict}`]: 'embedded' }),
                [`${FOLDER_A}/${image}`]: 'picture',
            },
            {
                'content.xml': '',
                'index.html': holders.image.write(`content/resources/${FOLDER_A}/${document}`),
            },
        );
        const page = holders.image.read(files['index.html']!);
        expect(files[page]).toBe(html);
        const cover = new URL(link, 'https://course.example/' + page);
        expect(files[cover.pathname.slice(1)]).toBe('picture');
        expect(files['content/resources/' + conflict]).toBe('author');
        if (document === 'index.html') expect(page).toBe(`content/resources/${FOLDER_A}/index.html`);
        else expect(page).toBe('content/resources/notes_2/sub/index.html');
        expect(files['content/resources/other.png']).toBe('unrelated');
    });

    it.each([[true], [false]])('retains only the conflicting ODE bundle (bundle first: %s)', async first => {
        const bundle = {
            [`${FOLDER_A}/index.html`]: '<img src="photo%231.png">',
            [`${FOLDER_A}/photo#1.png`]: 'inside',
        };
        const other = { [`${FOLDER_B}/photo#1.png`]: 'outside' };
        const resources = first ? { ...bundle, ...other } : { ...other, ...bundle };
        const entries = Object.keys(resources).map(name => 'content/resources/' + name);
        const manifest = 'window.__ELPX_MANIFEST__=';
        const { files } = await flatten(resources, {
            'content.xml': entries.map(name => `{{context_path}}/${name}`).join('\n'),
            'index.html': entries.map(name => holders.image.write(encodeUrlPath(name))).join('\n'),
            'libs/elpx-manifest.js': manifest + JSON.stringify({ files: entries }),
        });
        const expected = entries.map(name => name.replace(FOLDER_B + '/', ''));
        expect(files['content.xml']).toBe(expected.map(name => `{{context_path}}/${name}`).join('\n'));
        expect(files['index.html']).toBe(expected.map(name => holders.image.write(encodeUrlPath(name))).join('\n'));
        const listed = JSON.parse(files['libs/elpx-manifest.js']!.slice(manifest.length).replace(/;\s*$/, ''));
        expect(listed.files).toEqual(expected);
        expect(expected.map(name => files[name])).toEqual(Object.values(resources));

        const pathOut = path.join(dir, 'output.elpx');
        const bytes = fs.readFileSync(pathOut);
        await flattenFile(pathOut, pathOut);
        expect(fs.readFileSync(pathOut)).toEqual(bytes);
    });

    // "A", "B" and "C" are ODE folders, and "a" is the name of the first one in lower case
    const odeFolders: Record<string, string> = {
        A: FOLDER_A,
        B: FOLDER_B,
        C: '20251009090603ABCDEF',
        a: FOLDER_A.toLowerCase(),
    };
    const inFolders = (name: string) => name.replace(/(?<=^|\/)[ABCa](?=_|\/|$)/g, letter => odeFolders[letter]);

    it.each([
        // The documents that can hold relative links stay with their files
        ...['css', 'svg', 'js', 'mjs', 'htm', 'xhtml'].map(extension => [
            { 'cover.png': 'author', [`A/page.${extension}`]: 'document', 'A/cover.png': 'image' },
            ['cover.png', `A/page.${extension}`, 'A/cover.png'],
        ]),
        [{ 'index.html': 'author', 'A/index.html': 'alone' }, ['index.html', 'index_2.html']],
        // A file cannot have the name of a folder
        [
            { 'notes/cover.png': 'author', 'A/notes': 'file', 'A/index.html': 'page' },
            ['notes/cover.png', 'A/notes', 'A/index.html'],
        ],
        [
            { 'A/notes/images': 'file', 'B/notes/images/cover.png': 'image', 'A/notes/index.html': 'page' },
            ['notes_2/images', 'notes/images/cover.png', 'notes_2/index.html'],
        ],
        [{ notes: 'author', 'A/notes_2': 'file', 'B/notes/a.png': 'image' }, ['notes', 'notes_2', 'notes_3/a.png']],
        [
            { 'Notes/cover.png': 'author', 'A/Notes/index.html': 'page', 'A/Notes/cover.png': 'image' },
            ['Notes/cover.png', 'Notes_2/index.html', 'Notes_2/cover.png'],
        ],
        [
            {
                'A/notes/index.html': 'one',
                ...{ 'B/notes/index.html': 'two', 'B/notes/cover.png': 'image' },
                ...{ 'C/notes/index.html': 'two', 'C/notes/photo.png': 'other image' },
            },
            ['notes/index.html', 'notes_2/index.html', 'notes_2/cover.png', 'notes_3/index.html', 'notes_3/photo.png'],
        ],
        // The same image with another letter case is another name for the page
        [
            { 'Cover.png': 'same', 'A/cover.png': 'same', 'A/index.html': 'page' },
            ['Cover.png', 'A/cover.png', 'A/index.html'],
        ],
        [
            { 'A/notes/Cover.png': 'same', 'B/notes/cover.png': 'same', 'B/notes/index.html': 'page' },
            ['notes/Cover.png', 'notes_2/cover.png', 'notes_2/index.html'],
        ],
        // Two folders that only differ in how many times the name is escaped
        [{ 'A/a&b/x.js': 'one', 'A/a&amp;b/x.js': 'two' }, ['a&b/x.js', 'a&amp;b/x.js']],
        [{ 'A/x/a&b.js': 'one', 'A/x/a&amp;b.js': 'two' }, ['x/a&b.js', 'x/a&amp;b.js']],
        [
            { 'a&amp;b/x.css': 'author', 'A/a&amp;b/x.css': 'style', 'A/a&b/index.html': 'page' },
            ['a&amp;b/x.css', 'A/a&amp;b/x.css', 'A/a&b/index.html'],
        ],
        // Nothing else enters an ODE folder that stays, and what stays takes no name from the others
        ...['A/photo.png', 'a/photo.png', 'A'].map(name => [
            { 'x.png': 'author', 'A/x.png': 'image', 'A/index.html': 'page', [`B/${name}`]: 'photo' },
            ['x.png', 'A/x.png', 'A/index.html', name.replace(/^./, '$&_2')],
        ]),
        ...[['notes'], ['notes/index.html', 'notes/cover.png']].map(names => [
            {
                ...{ 'x.png': 'author', 'A/x.png': 'image', 'A/notes/index.html': 'page' },
                ...Object.fromEntries(names.map(name => ['B/' + name, 'other ' + name])),
            },
            ['x.png', 'A/x.png', 'A/notes/index.html', ...names],
        ]),
    ] as [Record<string, string>, string[]][])('decides where the files of %j go', async (resources, expected) => {
        const { files } = await flatten(
            Object.fromEntries(Object.entries(resources).map(([name, data]) => [inFolders(name), data])),
            {
                'content.xml': '',
                'index.html': Object.keys(resources)
                    .map(name => holders.image.write(encodeUrlPath('content/resources/' + inFolders(name))))
                    .join('\n'),
            },
        );
        const paths = files['index.html']!.split('\n').map(html => decodeURIComponent(holders.image.read(html)));
        expect(paths).toEqual(expected.map(name => 'content/resources/' + inFolders(name)));
        expect(paths.map(name => files[name])).toEqual(Object.values(resources));
    });

    it('tells apart two names that are the same with their escapes undone, next to an embedded page', async () => {
        const names = ['a&b.png', 'a&amp;b.png'];
        const { files } = await flatten(
            Object.fromEntries([...names, 'index.html'].map(name => [`${FOLDER_A}/${name}`, name])),
            {
                'content.xml': '',
                'index.html': names
                    .map(name => holders.data.write(holders.image.write(`content/resources/${FOLDER_A}/${name}`)))
                    .join('\n'),
            },
        );
        const paths = files['index.html']!.split('\n').map(html => holders.image.read(holders.data.read(html)));
        expect(paths.map(name => files[name])).toEqual(names);
    });

    it('still flattens an embedded page without a conflict and reuses an identical image', async () => {
        const { files, stats } = await flatten(
            {
                'cover.png': 'same',
                [`${FOLDER_A}/cover.png`]: 'same',
                [`${FOLDER_A}/index.html`]: '<img src="cover.png">',
            },
            { 'content.xml': '' },
        );
        expect(files['content/resources/index.html']).toBe('<img src="cover.png">');
        expect(files['content/resources/cover.png']).toBe('same');
        expect(stats.duplicates).toBe(1);
    });

    it('keeps the relative links of two embedded pages with the same names', async () => {
        const { files } = await flatten(
            {
                [`${FOLDER_A}/notes/index.html`]: '<img src="cover.png">',
                [`${FOLDER_B}/notes/index.html`]: '<img src="cover.png">',
                [`${FOLDER_A}/notes/cover.png`]: 'first',
                [`${FOLDER_B}/notes/cover.png`]: 'second',
            },
            {
                'content.xml': '',
                'index.html': [FOLDER_A, FOLDER_B]
                    .map(folder => holders.image.write(`content/resources/${folder}/notes/index.html`))
                    .join('\n'),
            },
        );
        const pages = files['index.html']!.split('\n').map(holders.image.read);
        const images = pages.map(page => new URL(holders.image.read(files[page]!), 'https://course.example/' + page));
        expect(images.map(url => files[url.pathname.slice(1)])).toEqual(['first', 'second']);
    });

    it.each([
        ['guide#1.pdf', '#page=2'],
        ['guide.pdf', '#page=2'],
        ['100% guide.pdf', '?v=1&mode=read#page=3'],
        ['Unit 1/Live%20Well.pdf', ''],
        ['what?.pdf', '#page=4'],
    ])('keeps the URL of %s inside a viewer parameter', async (name, suffix) => {
        const source = `content/resources/${FOLDER_A}/${encodeUrlPath(name)}${suffix}`;
        const link = `viewer.html?file=${encodeURIComponent(source)}&mode=full`;
        const { files } = await flatten(
            { [name]: 'other', [`${FOLDER_A}/${name}`]: 'document' },
            { 'content.xml': '', 'index.html': holders.image.write(link) },
        );
        const viewer = new URL(holders.image.read(files['index.html']!), 'https://course.example/');
        expect(viewer.searchParams.get('mode')).toBe('full');
        const pdf = new URL(viewer.searchParams.get('file')!, viewer);
        expect(pdf.search + pdf.hash).toBe(suffix);
        expect(files[decodeURIComponent(pdf.pathname.slice(1))]).toBe('document');
    });

    it('updates only the files of the download manifest with the final ZIP paths, once per file', async () => {
        const resources = {
            [`${FOLDER_A}/photo#1.png`]: 'picture',
            [`${FOLDER_B}/photo#1.png`]: 'picture',
            [`${FOLDER_A}/a"b.png`]: 'first',
            [`${FOLDER_B}/a"b.png`]: 'second',
        };
        const manifest = {
            files: ['content.xml', ...Object.keys(resources).map(path => 'content/resources/' + path)],
            projectTitle: `${FOLDER_A}/photo#1.png`,
            version: 1,
        };
        const prefix = '/* generated */\nwindow.__ELPX_MANIFEST__=';
        const { files } = await flatten(resources, {
            'content.xml': '',
            'libs/elpx-manifest.js': prefix + JSON.stringify(manifest) + ';\n',
        });
        const js = files['libs/elpx-manifest.js']!;
        expect(js.startsWith(prefix)).toBe(true);
        const result = JSON.parse(js.slice(prefix.length, -2));
        expect(result).toEqual({
            ...manifest,
            files: [
                'content.xml',
                'content/resources/photo#1.png',
                'content/resources/a"b.png',
                'content/resources/a"b_2.png',
            ],
        });
        expect(result.files.map((name: string) => files[name])).toEqual(['', 'picture', 'first', 'second']);
    });

    it('leaves the input intact when a download manifest cannot be updated safely', async () => {
        const input = path.join(dir, 'unrecognized.elpx');
        const bytes = zipSync({
            'content.xml': encode('project'),
            [`content/resources/${FOLDER_A}/a.png`]: encode('image'),
            'libs/elpx-manifest.js': encode('window.__ELPX_MANIFEST__=makeManifest();'),
        });
        fs.writeFileSync(input, bytes);
        await expect(flattenFile(input, input)).rejects.toThrow('elpx-manifest.js');
        expect(new Uint8Array(fs.readFileSync(input))).toEqual(bytes);
    });

    it('preserves a manifest with no moved files and rejects an invalid file list', async () => {
        const resources = { [`${FOLDER_A}/a.png`]: 'image' };
        const manifest = 'window.__ELPX_MANIFEST__ = {"files":["index.html"]};';
        const result = await flatten(resources, { 'content.xml': '', 'libs/elpx-manifest.js': manifest });
        expect(result.files['libs/elpx-manifest.js']).toBe(manifest);
        await expect(
            flatten(resources, {
                'content.xml': '',
                'libs/elpx-manifest.js': 'window.__ELPX_MANIFEST__={"files":[3]};',
            }),
        ).rejects.toThrow('Invalid file list');
    });

    it('keeps every reference leading to its file, in content.xml and in the pages (#2966)', async () => {
        const names = ['my photo.png', 'photo#1.png', 'photo%231.png', 'Tom & Jerry.png', '100%.png'];
        names.push('a"b.png', 'a\nb.png');
        const resources = Object.fromEntries(names.map(name => [`${FOLDER_A}/${name}`, `A ${name}`]));
        // The same names with another content: the script renames one of the two files.
        for (const name of names) resources[`${FOLDER_B}/${name}`] = `B ${name}`;
        const paths = Object.keys(resources);

        const inXml = (name: string) => (/["\n]/.test(name) ? encodeEveryByte(name) : name);
        const references = paths.map(name => `<img src="{{context_path}}/content/resources/${inXml(name)}">`);
        const { files } = await flatten(resources, {
            'content.xml': `<htmlView><![CDATA[${references.join('\n')}]]></htmlView>`,
            'index.html': paths.map(name => `<img src="content/resources/${encodeUrlPath(name)}">`).join('\n'),
            'html/page.html': paths.map(name => `<a href="../content/resources/${encodeUrlPath(name)}#p">`).join('\n'),
        });

        const expected = paths.map(name => resources[name]);
        const reader = new AssetPathReader(Object.entries(files).map(([name, data]) => [name, data]));
        const inContentXml = files['content.xml']!.split('{{context_path}}/').slice(1);
        expect(inContentXml.map(text => reader.read(text)?.value)).toEqual(expected);
        for (const page of ['index.html', 'html/page.html']) {
            const urls = [...files[page]!.matchAll(/(?:src|href)="([^"#]*)/g)].map(([, url]) => url);
            expect(urls.map(url => files[decodeURIComponent(url).replace('../', '')])).toEqual(expected);
        }
        expect(JSON.stringify(files)).not.toContain(FOLDER_A);
    });

    it('rewrites the file of a custom icon, which content.xml escapes', async () => {
        const { files } = await flatten(
            { [`${FOLDER_A}/Tom & Jerry.png`]: 'icon' },
            { 'content.xml': `<value>{{context_path}}/content/resources/${FOLDER_A}/Tom &amp; Jerry.png</value>` },
        );

        expect(files['content.xml']).toBe('<value>{{context_path}}/content/resources/Tom &amp; Jerry.png</value>');
        expect(files['content/resources/Tom & Jerry.png']).toBe('icon');
    });

    it('merges the copies of a file and rewrites the references without content/resources/', async () => {
        const { files, stats } = await flatten(
            { [`${FOLDER_A}/photos/a.png`]: 'same', [`${FOLDER_B}/photos/a.png`]: 'same', 'mine/b.png': 'mine' },
            {
                'content.xml': `{{context_path}}/${FOLDER_A}/photos/a.png {{context_path}}/${FOLDER_B}/photos/a.png mine/b.png`,
                'index.html': `<a href="?file=${encodeURIComponent(`resources/${FOLDER_A}/photos/a.png`)}">`,
            },
        );

        expect(files).toEqual({
            'content.xml': '{{context_path}}/photos/a.png {{context_path}}/photos/a.png mine/b.png',
            'index.html': '<a href="?file=resources%2Fphotos%2Fa.png">',
            'content/resources/photos/a.png': 'same',
            'content/resources/mine/b.png': 'mine',
        });
        expect(stats).toEqual({ resourceFiles: 2, duplicates: 1, conflicts: 0, referencesUpdated: 3 });
    });

    it('does not copy a file that is already outside the ODE folders', async () => {
        const names = [`${FOLDER_A}/photo.png`, `${FOLDER_B}/photo.png`, `${FOLDER_B}/PHOTO.png`];
        const existing = { 'photo.png': 'same', 'photo_2.png': 'other' };
        const { files, stats } = await flatten(
            { ...existing, [names[0]]: 'same', [names[1]]: 'other', [names[2]]: 'same' },
            { 'content.xml': names.map(name => `{{context_path}}/${name}`).join(' ') },
        );

        expect(files).toEqual({
            'content.xml': '{{context_path}}/photo.png {{context_path}}/photo_2.png {{context_path}}/photo.png',
            'content/resources/photo.png': 'same',
            'content/resources/photo_2.png': 'other',
        });
        expect(stats).toEqual({ resourceFiles: 3, duplicates: 3, conflicts: 1, referencesUpdated: 3 });
    });

    it('only merges the copies that every reference can lead to', async () => {
        const image = (name: string) => `<img src="{{context_path}}/${name}">`;
        const { files, stats } = await flatten(
            {
                // They only differ in the letter case, so both names are taken on Windows
                'a.png': 'one',
                'A.png': 'two',
                [`${FOLDER_A}/a.png`]: 'one',
                // The reference to the second name keeps its case, because the name is escaped
                'Tom & Jerry.png': 'three',
                [`${FOLDER_A}/TOM & JERRY.png`]: 'three',
            },
            { 'content.xml': image(`${FOLDER_A}/a.png`) + image(`${FOLDER_A}/TOM &amp; JERRY.png`) },
        );

        expect(files).toEqual({
            'content.xml': image('a.png') + image('TOM &amp; JERRY_2.png'),
            'content/resources/a.png': 'one',
            'content/resources/A.png': 'two',
            'content/resources/Tom & Jerry.png': 'three',
            'content/resources/TOM & JERRY_2.png': 'three',
        });
        expect(stats).toEqual({ resourceFiles: 2, duplicates: 1, conflicts: 1, referencesUpdated: 2 });
    });

    it('copies a package that has nothing to flatten', async () => {
        const { files, stats } = await flatten({ 'mine/b.png': 'mine' }, { 'content.xml': 'mine/b.png' });

        expect(files).toEqual({ 'content.xml': 'mine/b.png', 'content/resources/mine/b.png': 'mine' });
        expect(stats.resourceFiles).toBe(0);
    });

    it('rejects a file that is not a project', async () => {
        await expect(flatten({}, { 'index.html': '' })).rejects.toThrow('Not a valid .elpx');
    });
});
