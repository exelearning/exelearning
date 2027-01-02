import { describe, it, expect } from 'bun:test';
import { AssetReferenceReader } from './AssetReferenceReader';

const UUID = '11111111-1111-1111-1111-111111111111';
const OTHER_UUID = '22222222-2222-2222-2222-222222222222';

/** The id that a text names and what the reader leaves of the text. */
function read(assets: Record<string, string>, text: string): [id: string, rest: string] | null {
    const found = new AssetReferenceReader(new Map(Object.entries(assets))).read(text);
    return found && [found.id, text.slice(found.length)];
}

describe('AssetReferenceReader', () => {
    describe('ids of the editor', () => {
        it('reads the id, with or without the extension', () => {
            expect(read({ [UUID]: 'photo#1.png' }, `${UUID}.png" alt="">`)).toEqual([UUID, '" alt="">']);
            expect(read({ [UUID]: 'photo#1.png' }, `${UUID}">`)).toEqual([UUID, '">']);
            expect(read({ [UUID]: 'photo#1.png' }, UUID)).toEqual([UUID, '']);
        });

        it('leaves the query, the fragment and the punctuation that follow', () => {
            const assets = { [UUID]: 'guide#1.pdf', [OTHER_UUID]: 'photo.png' };
            expect(read(assets, `${UUID}.pdf#page=2">`)).toEqual([UUID, '#page=2">']);
            expect(read(assets, `${UUID}.pdf?v=1">`)).toEqual([UUID, '?v=1">']);
            expect(read(assets, `${OTHER_UUID}.png, asset://`)).toEqual([OTHER_UUID, ', asset://']);
            expect(read(assets, `${OTHER_UUID}.png&quot;`)).toEqual([OTHER_UUID, '&quot;']);
        });

        it('reads the ids of older projects, which are not UUIDs', () => {
            const id = '20251009090601SQPBIF';
            expect(read({ [id]: 'photo.png' }, `${id}.png"`)).toEqual([id, '"']);
            expect(read({ [id]: 'photo.png' }, `${id}/photo.png"`)).toEqual([id, '"']);
        });

        it('does not look for another file when the UUID is unknown', () => {
            expect(read({ 'photo.png': 'photo.png' }, `${UUID}/photo.png"`)).toBeNull();
            expect(read({}, `${UUID}.png"`)).toBeNull();
        });
    });

    describe('id followed by the filename, as the interactive video writes it', () => {
        it.each([
            ['photo.png', `/photo.png`],
            ['Live Well.png', `/Live Well.png`],
            ['Live Well.png', `/Live%20Well.png`],
            ['photo#1.png', `/photo#1.png`],
            ['photo#1.png', `/photo%231.png`],
            ['Tom & Jerry.png', `/Tom &amp; Jerry.png`],
            ["l'ete.png", `/l'ete.png`],
            ['a"b.png', `/a\\"b.png`],
            ['a"b.png', `/a&quot;b.png`],
            ['no extension', `/no extension`],
        ])('takes %s written as %s', (filename, written) => {
            for (const after of ['"', "'", '#page=2"', '?v=1"']) {
                expect(read({ [UUID]: filename }, `${UUID}${written}${after}`)).toEqual([UUID, after]);
            }
        });

        it('takes the former name of a renamed file, up to its extension', () => {
            const assets = { [UUID]: 'new name.png' };
            expect(read(assets, `${UUID}/old name.png" alt="x.png">`)).toEqual([UUID, '" alt="x.png">']);
            expect(read(assets, `${UUID}/v1.2 old, name.png 2x`)).toEqual([UUID, ' 2x']);
            // The extension changed too.
            expect(read(assets, `${UUID}/old name.jpeg"`)).toEqual([UUID, '"']);
            expect(read(assets, `${UUID}/old name"`)).toEqual([UUID, ' name"']);
        });

        it('takes only the id when what follows is not a filename', () => {
            expect(read({ [UUID]: 'photo.png' }, `${UUID}.png/"`)).toEqual([UUID, '"']);
        });
    });

    describe('paths of the command line', () => {
        it('takes the longest path, literal or percent-encoded', () => {
            const assets = { guide: 'guide', 'guide#1.pdf': 'guide#1.pdf', 'Unit 2/a.png': 'a.png', 'a.png': 'a.png' };
            expect(read(assets, 'guide#1.pdf#page=2"')).toEqual(['guide#1.pdf', '#page=2"']);
            expect(read(assets, 'guide#page=2"')).toEqual(['guide', '#page=2"']);
            expect(read(assets, 'Unit 2/a.png"')).toEqual(['Unit 2/a.png', '"']);
            expect(read(assets, 'Unit%202/a.png)')).toEqual(['Unit 2/a.png', ')']);
            expect(read(assets, 'a.png"')).toEqual(['a.png', '"']);
        });

        it('finds the files of resources/ without that folder', () => {
            expect(read({ 'resources/photo.png': 'photo.png' }, 'photo.png"')).toEqual(['resources/photo.png', '"']);
            expect(read({ 'resources/photo.png': 'a', 'photo.png': 'b' }, 'photo.png"')).toEqual(['photo.png', '"']);
        });

        it('finds a file after a folder that it is not in', () => {
            expect(read({ '%20photo.png': '%20photo.png' }, './%20photo.png"')).toEqual(['%20photo.png', '"']);
            expect(read({ 'photo.png': 'photo.png' }, 'old/folder/photo.png"')).toEqual(['photo.png', '"']);
            expect(read({ 'photo.png': 'photo.png' }, 'old/folder/other.png"')).toBeNull();
        });

        it('returns null for an unknown file', () => {
            expect(read({ '%61%22%62': '%61%22%62' }, './%61%22%62"')).toBeNull();
            expect(read({ 'photo.png': 'photo.png' }, 'other.png"')).toBeNull();
            expect(read({ 'photo.png': 'photo.png' }, '"')).toBeNull();
            expect(read({}, '')).toBeNull();
        });
    });
});
