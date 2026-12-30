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

    it('copies a package that has nothing to flatten', async () => {
        const { files, stats } = await flatten({ 'mine/b.png': 'mine' }, { 'content.xml': 'mine/b.png' });

        expect(files).toEqual({ 'content.xml': 'mine/b.png', 'content/resources/mine/b.png': 'mine' });
        expect(stats.resourceFiles).toBe(0);
    });

    it('rejects a file that is not a project', async () => {
        await expect(flatten({}, { 'index.html': '' })).rejects.toThrow('Not a valid .elpx');
    });
});
