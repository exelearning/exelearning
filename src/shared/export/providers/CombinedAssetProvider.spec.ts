import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { CombinedAssetProvider } from './CombinedAssetProvider';
import type { AssetProvider, ExportAsset } from '../interfaces';

describe('CombinedAssetProvider', () => {
    // Mock asset for testing
    const mockAsset1: ExportAsset = {
        id: 'asset-1',
        filename: 'image1.png',
        originalPath: 'asset-1/image1.png',
        mime: 'image/png',
        data: Buffer.from('mock image data 1'),
    };

    const mockAsset2: ExportAsset = {
        id: 'asset-2',
        filename: 'image2.jpg',
        originalPath: 'asset-2/image2.jpg',
        mime: 'image/jpeg',
        data: Buffer.from('mock image data 2'),
    };

    const _mockAsset3: ExportAsset = {
        id: 'asset-3',
        filename: 'document.pdf',
        originalPath: 'asset-3/document.pdf',
        mime: 'application/pdf',
        data: Buffer.from('mock pdf data'),
    };

    // Create mock providers
    function createMockProvider(assets: ExportAsset[]): AssetProvider {
        return {
            getAsset: async (path: string) => {
                return assets.find(a => a.originalPath === path || a.id === path.split('/')[0]) || null;
            },
            getAllAssets: async () => assets,
            getProjectAssets: async () => assets,
            exists: async (path: string) => {
                return assets.some(a => a.originalPath === path || a.id === path.split('/')[0]);
            },
            getMimeType: (path: string) => {
                const asset = assets.find(a => a.originalPath === path);
                return asset?.mime || 'application/octet-stream';
            },
            clearCache: () => {},
        };
    }

    describe('constructor', () => {
        it('should create provider with empty array', () => {
            const provider = new CombinedAssetProvider([]);
            expect(provider).toBeDefined();
        });

        it('should create provider with multiple providers', () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);
            expect(combined).toBeDefined();
        });
    });

    describe('getAsset', () => {
        it('should return null when no providers have the asset', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider1]);

            const result = await combined.getAsset('nonexistent/file.png');
            expect(result).toBeNull();
        });

        it('should return asset from first provider that has it', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const result = await combined.getAsset('asset-1/image1.png');
            expect(result).toEqual(mockAsset1);
        });

        it('should search second provider if first does not have asset', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const result = await combined.getAsset('asset-2/image2.jpg');
            expect(result).toEqual(mockAsset2);
        });

        it('should return asset from first provider when both have it (priority)', async () => {
            const modifiedAsset: ExportAsset = { ...mockAsset1, data: Buffer.from('modified') };
            const provider1 = createMockProvider([modifiedAsset]);
            const provider2 = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const result = await combined.getAsset('asset-1/image1.png');
            expect(result?.data).toEqual(Buffer.from('modified'));
        });

        it('should handle provider errors gracefully', async () => {
            const errorProvider: AssetProvider = {
                getAsset: async () => {
                    throw new Error('Provider error');
                },
                getAllAssets: async () => [],
                getProjectAssets: async () => [],
            };
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([errorProvider, provider2]);

            const result = await combined.getAsset('asset-2/image2.jpg');
            expect(result).toEqual(mockAsset2);
        });
    });

    describe('getAllAssets', () => {
        it('should return empty array when no providers', async () => {
            const combined = new CombinedAssetProvider([]);
            const result = await combined.getAllAssets();
            expect(result).toEqual([]);
        });

        it('should return all assets from single provider', async () => {
            const provider = createMockProvider([mockAsset1, mockAsset2]);
            const combined = new CombinedAssetProvider([provider]);

            const result = await combined.getAllAssets();
            expect(result).toHaveLength(2);
            expect(result).toContainEqual(mockAsset1);
            expect(result).toContainEqual(mockAsset2);
        });

        it('should combine assets from multiple providers', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const result = await combined.getAllAssets();
            expect(result).toHaveLength(2);
        });

        it('should deduplicate assets by id', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset1, mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const result = await combined.getAllAssets();
            expect(result).toHaveLength(2);
            const ids = result.map(a => a.id);
            expect(ids.filter(id => id === 'asset-1')).toHaveLength(1);
        });

        it('should handle provider errors gracefully', async () => {
            const errorProvider: AssetProvider = {
                getAsset: async () => null,
                getAllAssets: async () => {
                    throw new Error('Provider error');
                },
                getProjectAssets: async () => [],
            };
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([errorProvider, provider2]);

            const result = await combined.getAllAssets();
            expect(result).toHaveLength(1);
            expect(result[0]).toEqual(mockAsset2);
        });
    });

    describe('getProjectAssets', () => {
        it('should delegate to getAllAssets', async () => {
            const provider = createMockProvider([mockAsset1, mockAsset2]);
            const combined = new CombinedAssetProvider([provider]);

            const result = await combined.getProjectAssets();
            expect(result).toHaveLength(2);
        });
    });

    describe('exists', () => {
        it('should return true when asset exists in any provider', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const result = await combined.exists('asset-2/image2.jpg');
            expect(result).toBe(true);
        });

        it('should return false when asset does not exist', async () => {
            const provider = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider]);

            const result = await combined.exists('nonexistent/file.png');
            expect(result).toBe(false);
        });
    });

    describe('getContent', () => {
        it('should return buffer content', async () => {
            const provider = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider]);

            const result = await combined.getContent('asset-1/image1.png');
            expect(result).toEqual(Buffer.from('mock image data 1'));
        });

        it('should return null when asset not found', async () => {
            const provider = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider]);

            const result = await combined.getContent('nonexistent/file.png');
            expect(result).toBeNull();
        });
    });

    describe('getMimeType', () => {
        it('should return mime type from first provider with method', () => {
            const provider = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider]);

            const result = combined.getMimeType('asset-1/image1.png');
            expect(result).toBe('image/png');
        });

        it('should return default mime type when no provider has method', () => {
            const providerWithoutMime: AssetProvider = {
                getAsset: async () => null,
                getAllAssets: async () => [],
                getProjectAssets: async () => [],
            };
            const combined = new CombinedAssetProvider([providerWithoutMime]);

            const result = combined.getMimeType('any/file.xyz');
            expect(result).toBe('application/octet-stream');
        });
    });

    describe('clearCache', () => {
        it('should call clearCache on all providers that have it', () => {
            let clearedCount = 0;
            const provider1 = createMockProvider([mockAsset1]);
            provider1.clearCache = () => {
                clearedCount++;
            };
            const provider2 = createMockProvider([mockAsset2]);
            provider2.clearCache = () => {
                clearedCount++;
            };

            const combined = new CombinedAssetProvider([provider1, provider2]);
            combined.clearCache();

            expect(clearedCount).toBe(2);
        });

        it('should handle providers without clearCache method', () => {
            const providerWithoutClear: AssetProvider = {
                getAsset: async () => null,
                getAllAssets: async () => [],
                getProjectAssets: async () => [],
            };
            const combined = new CombinedAssetProvider([providerWithoutClear]);

            expect(() => combined.clearCache()).not.toThrow();
        });
    });

    describe('forEachAsset', () => {
        it('should iterate over all assets across providers', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const processed: string[] = [];
            const count = await combined.forEachAsset(async asset => {
                processed.push(asset.id);
            });

            expect(count).toBe(2);
            expect(processed).toContain('asset-1');
            expect(processed).toContain('asset-2');
        });

        it('should deduplicate by id', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset1, mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const processed: string[] = [];
            await combined.forEachAsset(async asset => {
                processed.push(asset.id);
            });

            expect(processed.filter(id => id === 'asset-1')).toHaveLength(1);
        });

        it('should fall back to getAllAssets for providers without forEachAsset', async () => {
            // createMockProvider doesn't have forEachAsset
            const provider1 = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider1]);

            const processed: string[] = [];
            const count = await combined.forEachAsset(async asset => {
                processed.push(asset.id);
            });

            expect(count).toBe(1);
            expect(processed).toContain('asset-1');
        });
    });

    describe('listAssetMetadata', () => {
        it('should return metadata from all providers', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const metadata = await combined.listAssetMetadata();

            expect(metadata).toHaveLength(2);
            expect(metadata.map(m => m.id)).toContain('asset-1');
            expect(metadata.map(m => m.id)).toContain('asset-2');
        });

        it('should deduplicate by id', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset1, mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const metadata = await combined.listAssetMetadata();

            expect(metadata.filter(m => m.id === 'asset-1')).toHaveLength(1);
        });
    });

    describe('listAssetMetadata and forEachAsset consistency', () => {
        it('should return the same asset IDs from both methods', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const meta = await combined.listAssetMetadata();
            const idsFromMeta = new Set(meta.map(a => a.id));

            const iterated: string[] = [];
            await combined.forEachAsset(async asset => {
                iterated.push(asset.id);
            });

            expect(new Set(iterated)).toEqual(idsFromMeta);
        });

        it('should return the same deduplicated asset IDs from both methods', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset1, mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const meta = await combined.listAssetMetadata();
            const idsFromMeta = new Set(meta.map(a => a.id));

            const iterated: string[] = [];
            await combined.forEachAsset(async asset => {
                iterated.push(asset.id);
            });

            expect(new Set(iterated)).toEqual(idsFromMeta);
            expect(idsFromMeta.size).toBe(2);
        });
    });

    describe('getProviders', () => {
        it('should return copy of providers array', () => {
            const provider1 = createMockProvider([mockAsset1]);
            const provider2 = createMockProvider([mockAsset2]);
            const combined = new CombinedAssetProvider([provider1, provider2]);

            const providers = combined.getProviders();
            expect(providers).toHaveLength(2);
            expect(providers[0]).toBe(provider1);
            expect(providers[1]).toBe(provider2);

            // Verify it's a copy, not the original
            providers.push(createMockProvider([]));
            expect(combined.getProviders()).toHaveLength(2);
        });
    });

    describe('addProvider', () => {
        it('should add provider to end of list', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider1]);

            const provider2 = createMockProvider([mockAsset2]);
            combined.addProvider(provider2);

            const providers = combined.getProviders();
            expect(providers).toHaveLength(2);
            expect(providers[1]).toBe(provider2);
        });
    });

    describe('prependProvider', () => {
        it('should add provider to beginning of list', async () => {
            const provider1 = createMockProvider([mockAsset1]);
            const combined = new CombinedAssetProvider([provider1]);

            const provider2 = createMockProvider([mockAsset2]);
            combined.prependProvider(provider2);

            const providers = combined.getProviders();
            expect(providers).toHaveLength(2);
            expect(providers[0]).toBe(provider2);
        });

        it('should give prepended provider priority', async () => {
            const originalData = Buffer.from('original');
            const newData = Buffer.from('new data');

            const asset1: ExportAsset = { ...mockAsset1, data: originalData };
            const asset2: ExportAsset = { ...mockAsset1, data: newData };

            const provider1 = createMockProvider([asset1]);
            const combined = new CombinedAssetProvider([provider1]);

            const provider2 = createMockProvider([asset2]);
            combined.prependProvider(provider2);

            const result = await combined.getAsset('asset-1/image1.png');
            expect(result?.data).toEqual(newData);
        });
    });
});

/** Build a hand-written provider fake from only the methods a test needs. */
function fakeProvider(parts: Partial<AssetProvider>): AssetProvider {
    return {
        getAsset: async () => null,
        getAllAssets: async () => [],
        getProjectAssets: async () => [],
        ...parts,
    };
}

function exportAsset(id: string, extra: Partial<ExportAsset> = {}): ExportAsset {
    return {
        id,
        filename: `${id}.png`,
        originalPath: `${id}/${id}.png`,
        folderPath: '',
        mime: 'image/png',
        data: new Uint8Array([1, 2, 3]),
        ...extra,
    };
}

describe('CombinedAssetProvider fallback order and edge cases', () => {
    let warnSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
        warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        warnSpy.mockRestore();
    });

    describe('getAsset', () => {
        it('queries providers in order and stops at the first hit', async () => {
            const calls: string[] = [];
            const first = fakeProvider({
                getAsset: async path => {
                    calls.push(`first:${path}`);
                    return null;
                },
            });
            const second = fakeProvider({
                getAsset: async path => {
                    calls.push(`second:${path}`);
                    return exportAsset('hit');
                },
            });
            const third = fakeProvider({
                getAsset: async path => {
                    calls.push(`third:${path}`);
                    return exportAsset('late');
                },
            });
            const combined = new CombinedAssetProvider([first, second, third]);

            const result = await combined.getAsset('hit/hit.png');

            expect(result?.id).toBe('hit');
            expect(calls).toEqual(['first:hit/hit.png', 'second:hit/hit.png']);
        });

        it('returns null and warns once per provider when every provider fails', async () => {
            const failing = fakeProvider({
                getAsset: async () => {
                    throw new Error('boom');
                },
            });
            const combined = new CombinedAssetProvider([failing, failing]);

            expect(await combined.getAsset('x/y.png')).toBeNull();
            expect(warnSpy).toHaveBeenCalledTimes(2);
            expect(warnSpy).toHaveBeenCalledWith(
                '[CombinedAssetProvider] Provider error for x/y.png:',
                expect.any(Error),
            );
        });

        it('returns null when there are no providers', async () => {
            expect(await new CombinedAssetProvider([]).getAsset('x')).toBeNull();
        });
    });

    describe('getAllAssets', () => {
        it('deduplicates assets without id by originalPath, keeping the first provider copy', async () => {
            const first = fakeProvider({
                getAllAssets: async () => [exportAsset('', { originalPath: 'shared/a.png', filename: 'first.png' })],
            });
            const second = fakeProvider({
                getAllAssets: async () => [
                    exportAsset('', { originalPath: 'shared/a.png', filename: 'second.png' }),
                    exportAsset('', { originalPath: 'shared/b.png' }),
                ],
            });
            const combined = new CombinedAssetProvider([first, second]);

            const result = await combined.getAllAssets();

            expect(result.map(a => [a.originalPath, a.filename])).toEqual([
                ['shared/a.png', 'first.png'],
                ['shared/b.png', '.png'],
            ]);
        });
    });

    describe('forEachAsset', () => {
        it('uses provider forEachAsset, deduplicating across providers in priority order', async () => {
            const first = fakeProvider({
                forEachAsset: async callback => {
                    await callback(exportAsset('a', { filename: 'from-first.png' }));
                    await callback(exportAsset('b'));
                    return 2;
                },
                getAllAssets: async () => {
                    throw new Error('getAllAssets must not be used when forEachAsset exists');
                },
            });
            const second = fakeProvider({
                forEachAsset: async callback => {
                    await callback(exportAsset('a', { filename: 'from-second.png' }));
                    await callback(exportAsset('c'));
                    return 2;
                },
            });
            const combined = new CombinedAssetProvider([first, second]);

            const seen: string[] = [];
            const count = await combined.forEachAsset(async asset => {
                seen.push(`${asset.id}:${asset.filename}`);
            });

            expect(count).toBe(3);
            expect(seen).toEqual(['a:from-first.png', 'b:b.png', 'c:c.png']);
        });

        it('deduplicates id-less assets by originalPath across forEachAsset and getAllAssets providers', async () => {
            const streaming = fakeProvider({
                forEachAsset: async callback => {
                    await callback(exportAsset('', { originalPath: 'p/one.png' }));
                    await callback(exportAsset('', { originalPath: 'p/one.png' }));
                    return 2;
                },
            });
            const legacy = fakeProvider({
                getAllAssets: async () => [
                    exportAsset('', { originalPath: 'p/one.png' }),
                    exportAsset('', { originalPath: 'p/two.png' }),
                ],
            });
            const combined = new CombinedAssetProvider([streaming, legacy]);

            const seen: string[] = [];
            const count = await combined.forEachAsset(async asset => {
                seen.push(asset.originalPath);
            });

            expect(count).toBe(2);
            expect(seen).toEqual(['p/one.png', 'p/two.png']);
        });

        it('propagates a provider error instead of skipping that provider', async () => {
            const failing = fakeProvider({
                forEachAsset: async () => {
                    throw new Error('stream failed');
                },
            });
            const combined = new CombinedAssetProvider([failing]);

            await expect(combined.forEachAsset(async () => {})).rejects.toThrow('stream failed');
        });

        it('returns 0 when there are no providers', async () => {
            expect(await new CombinedAssetProvider([]).forEachAsset(async () => {})).toBe(0);
        });
    });

    describe('listAssetMetadata', () => {
        it('uses provider listAssetMetadata in priority order, deduplicating by id', async () => {
            let getAllAssetsCalled = false;
            const first = fakeProvider({
                listAssetMetadata: async () => [
                    { id: 'a', filename: 'first-a.png', folderPath: 'f', mime: 'image/png' },
                    { id: 'b', filename: 'b.png', mime: 'image/png' },
                ],
                getAllAssets: async () => {
                    getAllAssetsCalled = true;
                    return [];
                },
            });
            const second = fakeProvider({
                listAssetMetadata: async () => [
                    { id: 'a', filename: 'second-a.png', mime: 'image/png' },
                    { id: 'c', filename: 'c.png', mime: 'image/png' },
                ],
            });
            const combined = new CombinedAssetProvider([first, second]);

            const result = await combined.listAssetMetadata();

            expect(getAllAssetsCalled).toBe(false);
            expect(result).toEqual([
                { id: 'a', filename: 'first-a.png', folderPath: 'f', mime: 'image/png' },
                { id: 'b', filename: 'b.png', mime: 'image/png' },
                { id: 'c', filename: 'c.png', mime: 'image/png' },
            ]);
        });

        it('mixes listAssetMetadata and getAllAssets providers, without exposing binary data', async () => {
            const metaProvider = fakeProvider({
                listAssetMetadata: async () => [{ id: 'm', filename: 'm.png', mime: 'image/png' }],
            });
            const legacy = fakeProvider({
                getAllAssets: async () => [
                    exportAsset('m'),
                    exportAsset('l', { folderPath: 'dir', mime: 'image/gif' }),
                ],
            });
            const combined = new CombinedAssetProvider([metaProvider, legacy]);

            const result = await combined.listAssetMetadata();

            expect(result).toEqual([
                { id: 'm', filename: 'm.png', mime: 'image/png' },
                { id: 'l', filename: 'l.png', folderPath: 'dir', mime: 'image/gif' },
            ]);
            expect(result.some(item => 'data' in item)).toBe(false);
        });
    });

    describe('exists', () => {
        it('returns true from the first provider whose exists() answers true without fetching data', async () => {
            let getAssetCalled = false;
            const first = fakeProvider({ exists: async () => false });
            const second = fakeProvider({
                exists: async () => true,
                getAsset: async () => {
                    getAssetCalled = true;
                    return null;
                },
            });
            const combined = new CombinedAssetProvider([first, second]);

            expect(await combined.exists('a/b.png')).toBe(true);
            expect(getAssetCalled).toBe(false);
        });

        it('falls back to getAsset for providers without exists()', async () => {
            const noExists = fakeProvider({ getAsset: async path => (path === 'x/y.png' ? exportAsset('x') : null) });
            const combined = new CombinedAssetProvider([noExists]);

            expect(await combined.exists('x/y.png')).toBe(true);
            expect(await combined.exists('missing.png')).toBe(false);
        });
    });

    describe('getContent', () => {
        it('converts Uint8Array data to a Buffer with the same bytes', async () => {
            const provider = fakeProvider({
                getAsset: async () => exportAsset('u', { data: new Uint8Array([7, 8, 9]) }),
            });
            const combined = new CombinedAssetProvider([provider]);

            const content = await combined.getContent('u/u.png');

            expect(Buffer.isBuffer(content)).toBe(true);
            expect(Array.from(content as Buffer)).toEqual([7, 8, 9]);
        });

        it('returns the same Buffer instance when the asset data is already a Buffer', async () => {
            const data = Buffer.from('buf');
            const provider = fakeProvider({ getAsset: async () => exportAsset('b', { data }) });
            const combined = new CombinedAssetProvider([provider]);

            expect(await combined.getContent('b/b.png')).toBe(data);
        });
    });

    describe('getMimeType', () => {
        it('skips providers without getMimeType and uses the first one that has it', () => {
            const calls: string[] = [];
            const without = fakeProvider({});
            const first = fakeProvider({
                getMimeType: path => {
                    calls.push(`first:${path}`);
                    return 'image/webp';
                },
            });
            const second = fakeProvider({
                getMimeType: path => {
                    calls.push(`second:${path}`);
                    return 'image/png';
                },
            });
            const combined = new CombinedAssetProvider([without, first, second]);

            expect(combined.getMimeType('a.webp')).toBe('image/webp');
            expect(calls).toEqual(['first:a.webp']);
        });
    });

    describe('addProvider', () => {
        it('searches an appended provider only after the existing ones', async () => {
            const original = fakeProvider({ getAsset: async () => exportAsset('a', { filename: 'original.png' }) });
            const appended = fakeProvider({ getAsset: async () => exportAsset('a', { filename: 'appended.png' }) });
            const combined = new CombinedAssetProvider([original]);
            combined.addProvider(appended);

            expect((await combined.getAsset('a'))?.filename).toBe('original.png');
        });
    });
});
