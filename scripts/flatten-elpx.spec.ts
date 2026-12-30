/**
 * The flattening script must leave every reference of the package leading to its file, however
 * content.xml and the pages write the name.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { unzipSync, zipSync } from 'fflate';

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
        expect(files['content.xml']).toContain(
            '<value>{{context_path}}/content/resources/photo&amp;copy;_2.png</value>',
        );
        expect(files['content.xml']).toContain(
            '<value>{{context_path}}/content/resources/photo&amp;amp;copy;.png</value>',
        );
        expect(files['content.xml']).toContain('<img src="{{context_path}}/content/resources/photo&amp;copy;.png">');
        expect(files['content/resources/photo&copy;_2.png']).toBe('icon');
        expect(files['content/resources/photo&amp;copy;.png']).toBe('image');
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

    it('copies a package that has nothing to flatten', async () => {
        const { files, stats } = await flatten({ 'mine/b.png': 'mine' }, { 'content.xml': 'mine/b.png' });

        expect(files).toEqual({ 'content.xml': 'mine/b.png', 'content/resources/mine/b.png': 'mine' });
        expect(stats.resourceFiles).toBe(0);
    });

    it('rejects a file that is not a project', async () => {
        await expect(flatten({}, { 'index.html': '' })).rejects.toThrow('Not a valid .elpx');
    });
});
