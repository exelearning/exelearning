/**
 * FileSystemAssetHandler Unit Tests
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import * as fs from 'fs/promises';
import * as path from 'path';
import { existsSync, mkdirSync, rmSync } from 'fs';

import { FileSystemAssetHandler } from './FileSystemAssetHandler';
import { FileSystemAssetProvider } from '../export/providers/FileSystemAssetProvider';

describe('FileSystemAssetHandler', () => {
    let testDir: string;

    beforeEach(() => {
        testDir = path.join('/tmp', `asset-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
        if (!existsSync(testDir)) {
            mkdirSync(testDir, { recursive: true });
        }
    });

    afterEach(() => {
        if (existsSync(testDir)) {
            rmSync(testDir, { recursive: true, force: true });
        }
    });

    describe('constructor', () => {
        it('should create instance with extract path', () => {
            const handler = new FileSystemAssetHandler(testDir);
            expect(handler.getExtractPath()).toBe(testDir);
        });
    });

    describe('storeAsset', () => {
        it('should store asset to filesystem', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const assetId = 'test-asset-123';
            const assetData = new Uint8Array([1, 2, 3, 4, 5]);
            const metadata = {
                filename: 'test.bin',
                mimeType: 'application/octet-stream',
            };

            const result = await handler.storeAsset(assetId, assetData, metadata);
            expect(result).toBe(assetId);

            // Verify file was created
            const filePath = path.join(testDir, 'resources', 'test.bin');
            expect(existsSync(filePath)).toBe(true);

            const storedData = await fs.readFile(filePath);
            expect(storedData.length).toBe(5);
        });

        it('should create resources directory if it does not exist', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const resourcesDir = path.join(testDir, 'resources');
            expect(existsSync(resourcesDir)).toBe(false);

            await handler.storeAsset('id', new Uint8Array([1]), {
                filename: 'test.txt',
                mimeType: 'text/plain',
            });

            expect(existsSync(resourcesDir)).toBe(true);
        });

        it('should reject folderPath that escapes the extract directory', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            await expect(
                handler.storeAsset('id', new Uint8Array([1]), {
                    filename: 'evil.txt',
                    mimeType: 'text/plain',
                    folderPath: '../escape',
                }),
            ).rejects.toThrow();

            const escapedPath = path.join(path.dirname(testDir), 'escape', 'evil.txt');
            expect(existsSync(escapedPath)).toBe(false);
        });

        it('should reject filenames that escape the asset directory', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            await expect(
                handler.storeAsset('id', new Uint8Array([1]), {
                    filename: '../escape.txt',
                    mimeType: 'text/plain',
                }),
            ).rejects.toThrow();

            const escapedPath = path.join(testDir, 'escape.txt');
            expect(existsSync(escapedPath)).toBe(false);
        });

        it('should handle duplicate filenames', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const metadata = {
                filename: 'duplicate.txt',
                mimeType: 'text/plain',
            };

            await handler.storeAsset('id1', new Uint8Array([1]), metadata);
            await handler.storeAsset('id2', new Uint8Array([2]), metadata);

            // Both files should exist
            expect(existsSync(path.join(testDir, 'resources', 'duplicate.txt'))).toBe(true);
            expect(existsSync(path.join(testDir, 'resources', 'duplicate_1.txt'))).toBe(true);
        });

        it('should store multiple assets with different names', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            await handler.storeAsset('id1', new Uint8Array([1]), {
                filename: 'file1.txt',
                mimeType: 'text/plain',
            });
            await handler.storeAsset('id2', new Uint8Array([2]), {
                filename: 'file2.txt',
                mimeType: 'text/plain',
            });

            expect(existsSync(path.join(testDir, 'resources', 'file1.txt'))).toBe(true);
            expect(existsSync(path.join(testDir, 'resources', 'file2.txt'))).toBe(true);
        });
    });

    describe('extractAssetsFromZip', () => {
        it('should extract assets from ZIP object', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'resources/image.png': new Uint8Array([137, 80, 78, 71]), // PNG header
                'resources/doc.pdf': new Uint8Array([37, 80, 68, 70]), // PDF header
                'content.xml': new Uint8Array([60, 63, 120, 109, 108]), // XML
            };

            const assetMap = await handler.extractAssetsFromZip(zip);

            // Should extract resources but not content.xml
            expect(assetMap.size).toBeGreaterThan(0);
            expect(assetMap.has('resources/image.png')).toBe(true);
            expect(assetMap.has('resources/doc.pdf')).toBe(true);
        });

        it('should give content/resources assets the IDs FileSystemAssetProvider lists', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const assetMap = await handler.extractAssetsFromZip({
                'content/resources/20260121165359522NHK/card.png': new Uint8Array([137, 80]),
                'content/resources/flat.png': new Uint8Array([137, 80]),
            });

            expect(assetMap.get('content/resources/20260121165359522NHK/card.png')).toBe(
                '20260121165359522NHK/card.png',
            );
            expect(assetMap.get('content/resources/flat.png')).toBe('flat.png');

            const listed = await new FileSystemAssetProvider(testDir).listAssetMetadata();
            expect(listed.map(asset => asset.id).sort()).toEqual(['20260121165359522NHK/card.png', 'flat.png']);
        });

        it('should keep POSIX asset IDs when the platform path.join uses backslashes (Windows)', async () => {
            const joinSpy = spyOn(path, 'join').mockImplementation(path.win32.join);
            try {
                const handler = new FileSystemAssetHandler(testDir);
                const assetMap = await handler.extractAssetsFromZip({
                    'content/resources/20260121165359522NHK/card.png': new Uint8Array([137, 80]),
                });

                expect(assetMap.get('content/resources/20260121165359522NHK/card.png')).toBe(
                    '20260121165359522NHK/card.png',
                );
            } finally {
                joinSpy.mockRestore();
            }
        });

        it('should skip root-level files', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'content.xml': new Uint8Array([60, 63]),
                'metadata.json': new Uint8Array([123, 125]),
            };

            const assetMap = await handler.extractAssetsFromZip(zip);

            expect(assetMap.size).toBe(0);
        });

        it('should skip non-asset directories', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'some-other-dir/file.txt': new Uint8Array([1, 2, 3]),
                'content.xml': new Uint8Array([60, 63]),
            };

            const assetMap = await handler.extractAssetsFromZip(zip);

            // Should not extract from non-asset directories
            expect(assetMap.has('some-other-dir/file.txt')).toBe(false);
        });

        it('should skip directories (paths ending with /)', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'resources/': new Uint8Array([]),
                'resources/file.txt': new Uint8Array([1, 2, 3]),
            };

            const assetMap = await handler.extractAssetsFromZip(zip);

            expect(assetMap.has('resources/')).toBe(false);
            expect(assetMap.has('resources/file.txt')).toBe(true);
        });

        it('should extract from multiple asset directories', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'resources/file1.txt': new Uint8Array([1]),
                'images/file2.png': new Uint8Array([2]),
                'media/file3.mp4': new Uint8Array([3]),
                'files/file4.pdf': new Uint8Array([4]),
                'attachments/file5.doc': new Uint8Array([5]),
            };

            const assetMap = await handler.extractAssetsFromZip(zip);

            expect(assetMap.has('resources/file1.txt')).toBe(true);
            expect(assetMap.has('images/file2.png')).toBe(true);
            expect(assetMap.has('media/file3.mp4')).toBe(true);
            expect(assetMap.has('files/file4.pdf')).toBe(true);
            expect(assetMap.has('attachments/file5.doc')).toBe(true);
        });

        it('should also map filename without path', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'resources/image.png': new Uint8Array([137, 80]),
            };

            const assetMap = await handler.extractAssetsFromZip(zip);

            // Should have both full path and filename-only mapping
            expect(assetMap.has('resources/image.png')).toBe(true);
            expect(assetMap.has('image.png')).toBe(true);
        });

        it('should call progress callback for each asset', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'resources/file1.txt': new Uint8Array([1]),
                'resources/file2.txt': new Uint8Array([2]),
                'resources/file3.txt': new Uint8Array([3]),
            };

            const progressCalls: { current: number; total: number; filename: string }[] = [];

            await handler.extractAssetsFromZip(zip, (current, total, filename) => {
                progressCalls.push({ current, total, filename });
            });

            expect(progressCalls.length).toBe(3);
            expect(progressCalls[0]).toEqual({ current: 1, total: 3, filename: 'file1.txt' });
            expect(progressCalls[1]).toEqual({ current: 2, total: 3, filename: 'file2.txt' });
            expect(progressCalls[2]).toEqual({ current: 3, total: 3, filename: 'file3.txt' });
        });

        it('should not fail when progress callback is null', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'resources/image.png': new Uint8Array([137, 80]),
            };

            // Should not throw when callback is not provided
            const assetMap = await handler.extractAssetsFromZip(zip);
            expect(assetMap.has('resources/image.png')).toBe(true);
        });
    });

    describe('convertContextPathToAssetRefs', () => {
        it('should convert context_path references to asset URLs', () => {
            const handler = new FileSystemAssetHandler(testDir);

            const assetMap = new Map<string, string>();
            assetMap.set('resources/image.png', 'uuid-123');
            assetMap.set('image.png', 'uuid-123');

            const html = '<img src="{{context_path}}/resources/image.png" />';
            const result = handler.convertContextPathToAssetRefs(html, assetMap);

            // The asset URL format is just asset://assetId (no filename suffix)
            // The export system resolves the full path using buildAssetExportPathMap
            expect(result).toContain('asset://uuid-123');
            expect(result).not.toContain('{{context_path}}');
        });

        it('should return unchanged html if no assets', () => {
            const handler = new FileSystemAssetHandler(testDir);

            const html = '<p>No assets here</p>';
            const result = handler.convertContextPathToAssetRefs(html, new Map());

            expect(result).toBe(html);
        });

        it('should handle null/undefined input', () => {
            const handler = new FileSystemAssetHandler(testDir);

            expect(handler.convertContextPathToAssetRefs(null as unknown as string, new Map()) as unknown).toBe(null);
            expect(handler.convertContextPathToAssetRefs(undefined as unknown as string, new Map()) as unknown).toBe(
                undefined,
            );
        });

        it('should handle empty string', () => {
            const handler = new FileSystemAssetHandler(testDir);

            expect(handler.convertContextPathToAssetRefs('', new Map())).toBe('');
        });

        it('should convert multiple references in same html', () => {
            const handler = new FileSystemAssetHandler(testDir);

            const assetMap = new Map<string, string>();
            assetMap.set('resources/img1.png', 'uuid-1');
            assetMap.set('resources/img2.png', 'uuid-2');
            assetMap.set('img1.png', 'uuid-1');
            assetMap.set('img2.png', 'uuid-2');

            const html = `
                <img src="{{context_path}}/resources/img1.png" />
                <img src="{{context_path}}/resources/img2.png" />
            `;
            const result = handler.convertContextPathToAssetRefs(html, assetMap);

            // The asset URL format is just asset://assetId (no filename suffix)
            expect(result).toContain('asset://uuid-1');
            expect(result).toContain('asset://uuid-2');
        });

        /** The ids are the paths of the files inside content/resources/, as extractAssetsFromZip sets them. */
        const mapOf = (...paths: string[]) => new Map(paths.map(path => [`content/resources/${path}`, path]));

        it('finds the file by its name in the ZIP, whatever characters it has (#2966)', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const names = [
                'photo#1.png',
                'what?.png',
                'Live%20Well.png',
                '100%.png',
                'photo&copy;.png',
                'Tom & Jerry.png',
                "l'ete (1), final;.png",
            ];
            const map = mapOf(...names);

            for (const name of names) {
                const ref = `{{context_path}}/content/resources/${name}`;
                expect(handler.convertContextPathToAssetRefs(`<img src="${ref}" alt="x">`, map)).toBe(
                    `<img src="asset://${name}" alt="x">`,
                );
                expect(handler.convertContextPathToAssetRefs(ref, map)).toBe(`asset://${name}`);
            }
        });

        it('keeps the page of a PDF whose name also has a #', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const map = mapOf('guide', 'guide#1.pdf');
            const convert = (ref: string) =>
                handler.convertContextPathToAssetRefs(`<a href="{{context_path}}/content/resources/${ref}">`, map);

            expect(convert('guide#1.pdf#page=2')).toBe('<a href="asset://guide#1.pdf#page=2">');
            expect(convert('guide#page=2')).toBe('<a href="asset://guide#page=2">');
        });

        it('finds a file named in HTML that is inside the data of an attribute', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const html = '&lt;p style=\\&quot;background:url(&amp;quot;URL&amp;quot;)\\&quot;&gt;URL.&lt;/p&gt;';
            const write = (url: string) =>
                `<div data-json="{&quot;a&quot;:&quot;${html.replaceAll('URL', url)}&quot;}">`;
            const text = write('{{context_path}}/content/resources/my photo.png');

            expect(handler.convertContextPathToAssetRefs(text, mapOf('my photo.png'))).toBe(
                write('asset://my photo.png'),
            );
        });

        it('reads the encoded form of the names that content.xml cannot hold', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const ref = '{{context_path}}/content/resources/%61%22%62%2E%70%6E%67';

            expect(handler.convertContextPathToAssetRefs(`<img src="${ref}">`, mapOf('a"b.png'))).toBe(
                '<img src="asset://%61%22%62%2E%70%6E%67">',
            );
        });

        it('takes a percent sequence literally when a file is called so, and decodes it otherwise', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const ref = '{{context_path}}/content/resources/Unit%202/photo.png';

            const both = mapOf('Unit 2/photo.png', 'Unit%202/photo.png');
            expect(handler.convertContextPathToAssetRefs(ref, both)).toBe('asset://Unit%202/photo.png');
            expect(handler.convertContextPathToAssetRefs(ref, mapOf('Unit 2/photo.png'))).toBe(
                'asset://Unit 2/photo.png',
            );
        });

        it('distinguishes files with the same name in different folders', async () => {
            const handler = new FileSystemAssetHandler(testDir);
            const map = await handler.extractAssetsFromZip({
                'content/resources/Unit 1/cover.png': new Uint8Array([1]),
                'content/resources/Unit 2/cover.png': new Uint8Array([2]),
            });

            for (const id of ['Unit 1/cover.png', 'Unit 2/cover.png']) {
                const ref = `{{context_path}}/content/resources/${id}`;
                expect(handler.convertContextPathToAssetRefs(`url(${ref})`, map)).toBe(`url(asset://${id})`);
            }
        });

        it('does not take a file for another whose name only starts the same', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const map = mapOf('photo.png');

            const ref = '{{context_path}}/content/resources/photo.png.jpg';
            expect(handler.convertContextPathToAssetRefs(ref, map)).toBe(ref);
            // The map can grow after the first conversion.
            map.set('content/resources/photo.png.jpg', 'photo.png.jpg');
            expect(handler.convertContextPathToAssetRefs(ref, map)).toBe('asset://photo.png.jpg');
        });

        it('leaves alone a missing file whose name starts with the whole name of another one', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const map = mapOf('photo.png', 'guide');
            for (const name of ['photo.png (1).png', 'photo.png #2.png', 'photo.png, bis.png', 'guide (1)']) {
                const ref = `{{context_path}}/content/resources/${name}`;
                for (const html of [`<img src="${ref}">`, `<a href='${ref}'>`, `<a href=\\"${ref}\\">`]) {
                    expect(handler.convertContextPathToAssetRefs(html, map)).toBe(html);
                }
            }
            // A space or any quote can follow the path in an attribute, and anything where there is no attribute.
            const photo = '{{context_path}}/content/resources/photo.png';
            const html = `<img src="${photo} " data-list="${photo}, bis.png"><img src="${photo}' alt='x'>`;
            expect(handler.convertContextPathToAssetRefs(html, map)).toBe(
                `<img src="asset://photo.png " data-list="asset://photo.png, bis.png"><img src="asset://photo.png' alt='x'>`,
            );
        });

        it('finds the files that released versions wrote without the folder that their name repeats', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const map = mapOf('Unit 2/Unit 1 map.png', 'Unit 1/Unit 1 map.png', 'guide/guide', 'Unit 1/Unit 10.png');
            const convert = (path: string) =>
                handler.convertContextPathToAssetRefs(`<a href="{{context_path}}/content/resources/${path}">`, map);

            expect(convert('Unit 1 map.png')).toBe('<a href="asset://Unit 1/Unit 1 map.png">');
            expect(convert('guide')).toBe('<a href="asset://guide/guide">');
            expect(convert('Unit 10.png')).toBe('<a href="{{context_path}}/content/resources/Unit 10.png">');
            // A file that does have that path goes first.
            map.set('content/resources/Unit 1 map.png', 'Unit 1 map.png');
            expect(convert('Unit 1 map.png')).toBe('<a href="asset://Unit 1 map.png">');
        });

        it('converts a path that is a parameter of another URL', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const map = mapOf('guide#1.pdf');
            const url = (path: string) => `<iframe src="viewer.html?file=${path}&amp;page=2"></iframe>`;
            expect(
                handler.convertContextPathToAssetRefs(url('{{context_path}}/content/resources/guide#1.pdf'), map),
            ).toBe(url('asset://guide#1.pdf'));
        });

        it('converts the quoted resources/ paths of older projects', () => {
            const handler = new FileSystemAssetHandler(testDir);
            const map = new Map([
                ['photo#1.png', 'photo#1.png'],
                ['resources/photo#1.png', 'photo#1.png'],
                ['resources/guide.pdf', 'guide.pdf'],
            ]);

            expect(handler.convertContextPathToAssetRefs('<img src="resources/photo#1.png">', map)).toBe(
                '<img src="asset://photo#1.png">',
            );
            expect(handler.convertContextPathToAssetRefs("<a href='resources/guide.pdf#page=2'>", map)).toBe(
                "<a href='asset://guide.pdf#page=2'>",
            );
            // The folder is not always the one in the package.
            expect(handler.convertContextPathToAssetRefs('<a href="resources/old/guide.pdf">', map)).toBe(
                '<a href="asset://guide.pdf">',
            );
            for (const text of [
                '"resources/guide.pdf and more"',
                '"resources/unknown.pdf"',
                'in resources/guide.pdf',
            ]) {
                expect(handler.convertContextPathToAssetRefs(text, map)).toBe(text);
            }
        });
    });

    describe('getExtractPath', () => {
        it('should return the extract path', () => {
            const handler = new FileSystemAssetHandler(testDir);
            expect(handler.getExtractPath()).toBe(testDir);
        });
    });

    describe('preloadAllAssets', () => {
        it('should complete without error (no-op for filesystem)', async () => {
            const handler = new FileSystemAssetHandler(testDir);
            await expect(handler.preloadAllAssets()).resolves.toBeUndefined();
        });
    });

    describe('clear', () => {
        it('should remove resources directory', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            // Create some assets first
            await handler.storeAsset('id', new Uint8Array([1]), {
                filename: 'test.txt',
                mimeType: 'text/plain',
            });

            const resourcesDir = path.join(testDir, 'resources');
            expect(existsSync(resourcesDir)).toBe(true);

            await handler.clear();

            expect(existsSync(resourcesDir)).toBe(false);
        });

        it('should handle clearing when no resources directory exists', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            // Don't create any assets
            await expect(handler.clear()).resolves.toBeUndefined();
        });
    });

    describe('extractThemeFromZip', () => {
        it('should reject theme entries that escape the theme directory', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const malicious: Record<string, Uint8Array> = {
                'theme/../escape.txt': new Uint8Array([1, 2, 3]),
            };

            await expect(handler.extractThemeFromZip(malicious)).rejects.toThrow();

            const escapedPath = path.join(testDir, 'escape.txt');
            expect(existsSync(escapedPath)).toBe(false);
        });
    });
});
