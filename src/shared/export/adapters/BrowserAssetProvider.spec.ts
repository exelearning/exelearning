/**
 * BrowserAssetProvider tests
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import { BrowserAssetProvider } from './BrowserAssetProvider';

// Create mock Blob
function createMockBlob(content: string | Uint8Array): Blob {
    if (typeof content === 'string') {
        return new Blob([content], { type: 'text/plain' });
    }
    return new Blob([new Uint8Array(content)], { type: 'application/octet-stream' });
}

// Mock AssetManager interface
interface MockAssetManagerInterface {
    getProjectAssets(options?: { includeBlobs?: boolean }): Promise<
        Array<{
            id: string;
            blob: Blob;
            mime: string;
            filename?: string;
            originalPath?: string;
            folderPath?: string;
        }>
    >;
    getAllAssetsMetadata?(): Array<{
        id: string;
        filename?: string;
        folderPath?: string;
        mime?: string;
    }>;
    getAssetMetadata?(assetId: string): {
        id: string;
        filename?: string;
        folderPath?: string;
        mime?: string;
    } | null;
    getBlob?(assetId: string, options?: { restoreToMemory?: boolean }): Promise<Blob | null>;
    getAsset?(assetId: string): Promise<{ id: string; blob: Blob; mime: string } | null>;
    resolveAssetURL?(assetUrl: string): Promise<string | null>;
}

// Mock AssetManager
class MockAssetManager implements MockAssetManagerInterface {
    private assets: Map<
        string,
        { id: string; blob: Blob; mime: string; filename?: string; originalPath?: string; folderPath?: string }
    > = new Map();
    private urlMap: Map<string, string> = new Map();
    public getProjectAssetsCalls = 0;
    public getBlobCalls: Array<{ id: string; restoreToMemory?: boolean }> = [];

    addAsset(
        id: string,
        content: string | Uint8Array,
        options: {
            filename?: string;
            originalPath?: string;
            folderPath?: string;
            mime?: string;
            skipOriginalPath?: boolean;
        } = {},
    ): void {
        const blob = createMockBlob(content);
        this.assets.set(id, {
            id,
            blob,
            mime: options.mime || 'application/octet-stream',
            filename: options.filename,
            folderPath: options.folderPath,
            // Only set originalPath if explicitly provided or skipOriginalPath is not true
            originalPath: options.skipOriginalPath
                ? undefined
                : (options.originalPath ?? `${id}/${options.filename || 'file.bin'}`),
        });
    }

    setAssetUrl(assetId: string, url: string): void {
        this.urlMap.set(assetId, url);
    }

    async getProjectAssets(options?: { includeBlobs?: boolean }): Promise<
        Array<{
            id: string;
            blob: Blob;
            mime: string;
            filename?: string;
            originalPath?: string;
            folderPath?: string;
        }>
    > {
        this.getProjectAssetsCalls++;
        if (options?.includeBlobs === false) {
            return Array.from(this.assets.values()).map(asset => ({ ...asset, blob: null as any }));
        }
        return Array.from(this.assets.values());
    }

    getAllAssetsMetadata(): Array<{
        id: string;
        filename?: string;
        folderPath?: string;
        mime?: string;
    }> {
        return Array.from(this.assets.values()).map(asset => ({
            id: asset.id,
            filename: asset.filename,
            folderPath: asset.folderPath || asset.originalPath?.split('/').slice(0, -1).join('/'),
            mime: asset.mime,
        }));
    }

    getAssetMetadata(assetId: string): {
        id: string;
        filename?: string;
        folderPath?: string;
        mime?: string;
    } | null {
        const asset = this.assets.get(assetId);
        return asset
            ? {
                  id: asset.id,
                  filename: asset.filename,
                  folderPath: asset.folderPath || asset.originalPath?.split('/').slice(0, -1).join('/'),
                  mime: asset.mime,
              }
            : null;
    }

    async getBlob(assetId: string, options?: { restoreToMemory?: boolean }): Promise<Blob | null> {
        this.getBlobCalls.push({ id: assetId, restoreToMemory: options?.restoreToMemory });
        return this.assets.get(assetId)?.blob || null;
    }

    async getAsset(assetId: string): Promise<{ id: string; blob: Blob; mime: string } | null> {
        return this.assets.get(assetId) || null;
    }

    async resolveAssetURL(assetUrl: string): Promise<string | null> {
        // Extract ID from asset://uuid or asset://uuid/filename
        const id = assetUrl.replace('asset://', '').split('/')[0];
        return this.urlMap.get(id) || null;
    }
}

describe('BrowserAssetProvider', () => {
    let mockManager: MockAssetManager;
    let provider: BrowserAssetProvider;

    beforeEach(() => {
        mockManager = new MockAssetManager();
        provider = new BrowserAssetProvider(mockManager);
    });

    describe('Constructor', () => {
        it('should create provider with asset manager (single arg)', () => {
            const providerWithManager = new BrowserAssetProvider(mockManager);
            expect(providerWithManager).toBeDefined();
        });

        it('should create provider with null asset manager', () => {
            const providerWithNullManager = new BrowserAssetProvider(null);
            expect(providerWithNullManager).toBeDefined();
        });

        it('should use second arg (assetManager) when both args are provided', async () => {
            // Simulates the call pattern in browser/index.ts:
            // new BrowserAssetProvider(cache, manager)
            const content = 'test content';
            mockManager.addAsset('two-arg-test', content, { filename: 'file.txt', mime: 'text/plain' });

            const provider2 = new BrowserAssetProvider(null, mockManager);
            const result = await provider2.getAllAssets();

            expect(result.length).toBe(1);
            expect(result[0].id).toBe('two-arg-test');
        });

        it('should ignore first arg when second arg is the real manager', async () => {
            // cache (first arg) has no getProjectAssets; manager (second arg) has the data
            const content = 'test';
            mockManager.addAsset('ignore-cache', content, { filename: 'f.txt' });

            const fakeCache = {} as any; // incompatible legacy object
            const provider2 = new BrowserAssetProvider(fakeCache, mockManager);
            const result = await provider2.getAllAssets();

            expect(result.length).toBe(1);
        });
    });

    describe('getAsset', () => {
        it('should return ExportAsset for existing asset', async () => {
            const content = 'Test asset content';
            mockManager.addAsset('abc123', content, { filename: 'image.png', mime: 'image/png' });

            const result = await provider.getAsset('abc123');

            expect(result).toBeDefined();
            expect(result!.id).toBe('abc123');
            expect(result!.filename).toBe('image.png');
            expect(result!.mime).toBe('image/png');
            expect(result!.data).toBeInstanceOf(Uint8Array);
            expect(new TextDecoder().decode(result!.data as Uint8Array)).toBe(content);
        });

        it('should return null for missing asset', async () => {
            const result = await provider.getAsset('nonexistent');

            expect(result).toBeNull();
        });

        it('should handle binary content', async () => {
            const binaryData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]); // PNG header
            mockManager.addAsset('binary-asset', binaryData, { filename: 'image.png' });

            const result = await provider.getAsset('binary-asset');
            const data = result!.data as Uint8Array;

            expect(data[0]).toBe(0x89);
            expect(data[1]).toBe(0x50);
            expect(data[2]).toBe(0x4e);
            expect(data[3]).toBe(0x47);
        });
    });

    describe('hasAsset', () => {
        it('should return true for existing asset', async () => {
            mockManager.addAsset('exists', 'content', { filename: 'file.txt' });

            const result = await provider.hasAsset('exists');

            expect(result).toBe(true);
        });

        it('should return false for missing asset', async () => {
            const result = await provider.hasAsset('missing');

            expect(result).toBe(false);
        });
    });

    describe('listAssets', () => {
        it('should return empty array for no assets', async () => {
            const emptyProvider = new BrowserAssetProvider(new MockAssetManager());
            const result = await emptyProvider.listAssets();

            expect(result).toEqual([]);
        });

        it('should return list of asset paths', async () => {
            mockManager.addAsset('asset1', 'content1', { filename: 'file1.png', originalPath: 'path1/file1.png' });
            mockManager.addAsset('asset2', 'content2', { filename: 'file2.jpg', originalPath: 'path2/file2.jpg' });
            mockManager.addAsset('asset3', 'content3', { filename: 'file3.gif', originalPath: 'path3/file3.gif' });

            const result = await provider.listAssets();

            expect(result).toContain('path1/file1.png');
            expect(result).toContain('path2/file2.jpg');
            expect(result).toContain('path3/file3.gif');
            expect(result).toHaveLength(3);
        });

        it('should handle assets without originalPath by using id/filename', async () => {
            mockManager.addAsset('asset1', 'content', { filename: 'file.png', skipOriginalPath: true });

            const result = await provider.listAssets();

            // Should use id/filename as fallback when originalPath is missing
            expect(result.length).toBe(1);
            expect(result[0]).toBe('asset1/file.png');
        });
    });

    describe('getAllAssets', () => {
        it('should return empty array for no assets', async () => {
            const emptyProvider = new BrowserAssetProvider(new MockAssetManager());
            const result = await emptyProvider.getAllAssets();

            expect(Array.isArray(result)).toBe(true);
            expect(result.length).toBe(0);
        });

        it('should return all assets as ExportAsset array', async () => {
            mockManager.addAsset('asset1', 'content1', { filename: 'file1.png', mime: 'image/png' });
            mockManager.addAsset('asset2', 'content2', { filename: 'file2.jpg', mime: 'image/jpeg' });

            const result = await provider.getAllAssets();

            expect(result.length).toBe(2);
            expect(result.map(a => a.id)).toContain('asset1');
            expect(result.map(a => a.id)).toContain('asset2');
            expect(mockManager.getProjectAssetsCalls).toBe(0);
            expect(mockManager.getBlobCalls).toEqual([
                { id: 'asset1', restoreToMemory: false },
                { id: 'asset2', restoreToMemory: false },
            ]);
        });

        it('should convert blobs to Uint8Array', async () => {
            const content = 'Test content';
            mockManager.addAsset('test-asset', content, { filename: 'test.txt', mime: 'text/plain' });

            const result = await provider.getAllAssets();

            expect(result.length).toBe(1);
            expect(result[0].data).toBeInstanceOf(Uint8Array);
            expect(new TextDecoder().decode(result[0].data as Uint8Array)).toBe(content);
        });

        it('should use folderPath for originalPath when set', async () => {
            mockManager.addAsset('folder-asset', 'content', {
                filename: 'image.png',
                folderPath: 'images/subfolder',
                mime: 'image/png',
            });

            const result = await provider.getAllAssets();

            expect(result.length).toBe(1);
            expect(result[0].originalPath).toBe('images/subfolder/image.png');
        });

        it('should use uuid/filename when no folderPath', async () => {
            mockManager.addAsset('uuid-asset', 'content', {
                filename: 'image.png',
                skipOriginalPath: true,
                mime: 'image/png',
            });

            const result = await provider.getAllAssets();

            expect(result.length).toBe(1);
            expect(result[0].originalPath).toBe('uuid-asset/image.png');
        });
    });

    describe('getProjectAssets', () => {
        it('should be an alias for getAllAssets', async () => {
            mockManager.addAsset('test', 'content', { filename: 'test.txt' });

            const getAllResult = await provider.getAllAssets();
            const getProjectResult = await provider.getProjectAssets();

            expect(getProjectResult).toEqual(getAllResult);
        });
    });

    describe('resolveAssetUrl', () => {
        it('should resolve asset URL using assetManager', async () => {
            mockManager.addAsset('resolve-test', 'content', { filename: 'test.png' });
            mockManager.setAssetUrl('resolve-test', 'blob:http://localhost/resolved');

            const result = await provider.resolveAssetUrl('asset://resolve-test/test.png');

            expect(result).toBe('blob:http://localhost/resolved');
        });

        it('should return null for unresolved URL', async () => {
            const result = await provider.resolveAssetUrl('asset://nonexistent/file.png');

            expect(result).toBeNull();
        });
    });

    describe('Error handling', () => {
        it('should handle getAsset errors gracefully', async () => {
            const failingManager = {
                getAsset: async () => {
                    throw new Error('Get failed');
                },
                getProjectAssets: async () => [],
            };

            const errorProvider = new BrowserAssetProvider(failingManager as MockAssetManagerInterface);
            const result = await errorProvider.getAsset('test');

            expect(result).toBeNull();
        });

        it('should handle hasAsset errors gracefully', async () => {
            const failingManager = {
                getAsset: async () => {
                    throw new Error('Get failed');
                },
                getProjectAssets: async () => [],
            };

            const errorProvider = new BrowserAssetProvider(failingManager as MockAssetManagerInterface);
            const result = await errorProvider.hasAsset('test');

            expect(result).toBe(false);
        });

        it('should handle listAssets errors gracefully', async () => {
            const failingManager = {
                getProjectAssets: async () => {
                    throw new Error('List failed');
                },
            };

            const errorProvider = new BrowserAssetProvider(failingManager as MockAssetManagerInterface);
            const result = await errorProvider.listAssets();

            expect(result).toEqual([]);
        });

        it('should handle getAllAssets errors gracefully', async () => {
            const failingManager = {
                getProjectAssets: async () => {
                    throw new Error('Get all failed');
                },
            };

            const errorProvider = new BrowserAssetProvider(failingManager as MockAssetManagerInterface);
            const result = await errorProvider.getAllAssets();

            expect(result).toEqual([]);
        });

        it('should handle resolveAssetUrl errors gracefully', async () => {
            const failingManager = {
                getProjectAssets: async () => [],
                resolveAssetURL: async () => {
                    throw new Error('Resolve failed');
                },
            };

            const errorProvider = new BrowserAssetProvider(failingManager as MockAssetManagerInterface);
            const result = await errorProvider.resolveAssetUrl('asset://test');

            expect(result).toBeNull();
        });
    });

    describe('forEachAsset', () => {
        it('should process each asset sequentially', async () => {
            mockManager.addAsset('asset1', 'content1', { filename: 'file1.png', mime: 'image/png' });
            mockManager.addAsset('asset2', 'content2', { filename: 'file2.jpg', mime: 'image/jpeg' });

            const processed: string[] = [];
            const count = await provider.forEachAsset(async asset => {
                processed.push(asset.id);
            });

            expect(count).toBe(2);
            expect(processed).toContain('asset1');
            expect(processed).toContain('asset2');
            expect(mockManager.getProjectAssetsCalls).toBe(0);
        });

        it('should process each asset via callback', async () => {
            mockManager.addAsset('asset1', 'content1', { filename: 'file1.png', mime: 'image/png' });
            mockManager.addAsset('asset2', 'content2', { filename: 'file2.jpg', mime: 'image/jpeg' });

            const collected: Array<{ id: string; filename: string }> = [];
            const count = await provider.forEachAsset(async asset => {
                collected.push({ id: asset.id, filename: asset.filename });
            });

            expect(count).toBe(2);
            expect(collected.length).toBe(2);
            expect(collected.map(a => a.id)).toContain('asset1');
            expect(collected.map(a => a.id)).toContain('asset2');
        });

        it('should return 0 for empty asset manager', async () => {
            const emptyProvider = new BrowserAssetProvider(new MockAssetManager());
            const count = await emptyProvider.forEachAsset(async () => {});

            expect(count).toBe(0);
        });

        it('should return 0 for null asset manager', async () => {
            const nullProvider = new BrowserAssetProvider(null);
            const count = await nullProvider.forEachAsset(async () => {});

            expect(count).toBe(0);
        });

        it('should convert blobs to Uint8Array', async () => {
            const content = 'Test content';
            mockManager.addAsset('test-asset', content, { filename: 'test.txt', mime: 'text/plain' });

            let receivedData: Uint8Array | null = null;
            await provider.forEachAsset(async asset => {
                receivedData = asset.data as Uint8Array;
            });

            expect(receivedData).toBeInstanceOf(Uint8Array);
            expect(new TextDecoder().decode(receivedData!)).toBe(content);
        });

        it('should use folderPath for originalPath when set', async () => {
            mockManager.addAsset('folder-asset', 'content', {
                filename: 'image.png',
                folderPath: 'images/subfolder',
                mime: 'image/png',
            });

            let receivedPath = '';
            await provider.forEachAsset(async asset => {
                receivedPath = asset.originalPath;
            });

            expect(receivedPath).toBe('images/subfolder/image.png');
        });

        it('should support async callbacks', async () => {
            mockManager.addAsset('async-asset', 'content', { filename: 'file.txt' });

            const collected: string[] = [];
            const count = await provider.forEachAsset(async asset => {
                await new Promise(resolve => setTimeout(resolve, 1));
                collected.push(asset.id);
            });

            expect(count).toBe(1);
            expect(collected).toEqual(['async-asset']);
        });

        it('should handle errors gracefully', async () => {
            const failingManager = {
                getProjectAssets: async () => {
                    throw new Error('Failed');
                },
            };

            const errorProvider = new BrowserAssetProvider(failingManager as MockAssetManagerInterface);
            const count = await errorProvider.forEachAsset(async () => {});

            expect(count).toBe(0);
        });
    });

    describe('listAssetMetadata', () => {
        it('should return metadata without binary data', async () => {
            mockManager.addAsset('asset1', 'content1', {
                filename: 'file1.png',
                mime: 'image/png',
                folderPath: 'images',
            });
            mockManager.addAsset('asset2', 'content2', { filename: 'file2.jpg', mime: 'image/jpeg' });

            const metadata = await provider.listAssetMetadata();

            expect(metadata.length).toBe(2);
            expect(metadata[0].id).toBe('asset1');
            expect(metadata[0].filename).toBe('file1.png');
            expect(metadata[0].folderPath).toBe('images');
            expect(metadata[0].mime).toBe('image/png');
            expect((metadata[0] as any).data).toBeUndefined();
        });

        it('should prefer getAllAssetsMetadata over getProjectAssets when available', async () => {
            let getProjectAssetsCalled = false;
            const managerWithMetadata = {
                getProjectAssets: async () => {
                    getProjectAssetsCalled = true;
                    return [] as any[];
                },
                getAllAssetsMetadata: () => [
                    { id: 'meta1', filename: 'file1.png', mime: 'image/png', folderPath: 'images', size: 100 },
                    { id: 'meta2', filename: 'file2.jpg', mime: 'image/jpeg', folderPath: '', size: 200 },
                ],
            };

            const metaProvider = new BrowserAssetProvider(managerWithMetadata as any);
            const metadata = await metaProvider.listAssetMetadata();

            expect(metadata.length).toBe(2);
            expect(metadata[0].id).toBe('meta1');
            expect(metadata[0].filename).toBe('file1.png');
            expect(metadata[1].id).toBe('meta2');
            expect(getProjectAssetsCalled).toBe(false);
        });

        it('should fall back to getProjectAssets when getAllAssetsMetadata returns empty', async () => {
            const managerWithEmptyMetadata = {
                getProjectAssets: async () => [
                    { id: 'fb1', blob: createMockBlob('data'), mime: 'image/png', filename: 'fallback.png' },
                ],
                getAllAssetsMetadata: () => [],
            };

            const fbProvider = new BrowserAssetProvider(managerWithEmptyMetadata as any);
            const metadata = await fbProvider.listAssetMetadata();

            expect(metadata.length).toBe(1);
            expect(metadata[0].id).toBe('fb1');
        });

        it('should return empty array for null asset manager', async () => {
            const nullProvider = new BrowserAssetProvider(null);
            const metadata = await nullProvider.listAssetMetadata();

            expect(metadata).toEqual([]);
        });

        it('should return empty array for empty asset manager', async () => {
            const emptyProvider = new BrowserAssetProvider(new MockAssetManager());
            const metadata = await emptyProvider.listAssetMetadata();

            expect(metadata).toEqual([]);
        });

        it('should handle errors gracefully', async () => {
            const failingManager = {
                getProjectAssets: async () => {
                    throw new Error('Failed');
                },
            };

            const errorProvider = new BrowserAssetProvider(failingManager as MockAssetManagerInterface);
            const metadata = await errorProvider.listAssetMetadata();

            expect(metadata).toEqual([]);
        });
    });

    describe('listAssetMetadata and forEachAsset consistency', () => {
        it('should return the same asset IDs from both methods', async () => {
            mockManager.addAsset('asset1', 'content1', { filename: 'file1.png', mime: 'image/png' });
            mockManager.addAsset('asset2', 'content2', { filename: 'file2.jpg', mime: 'image/jpeg' });

            const meta = await provider.listAssetMetadata();
            const idsFromMeta = new Set(meta.map(a => a.id));

            const iterated: string[] = [];
            await provider.forEachAsset(async asset => {
                iterated.push(asset.id);
            });

            expect(new Set(iterated)).toEqual(idsFromMeta);
        });

        it('should return the same asset IDs when using getAllAssetsRaw fallback', async () => {
            const projectId = 'test-project-id';
            const fallbackManager = {
                projectId,
                getProjectAssets: async () =>
                    [] as Array<{
                        id: string;
                        blob: Blob;
                        mime: string;
                        filename?: string;
                        originalPath?: string;
                        folderPath?: string;
                        projectId?: string;
                    }>,
                getAllAssetsRaw: async () => [
                    {
                        id: 'fallback-1',
                        blob: createMockBlob('data1'),
                        mime: 'image/png',
                        filename: 'img1.png',
                        projectId,
                    },
                    {
                        id: 'fallback-2',
                        blob: createMockBlob('data2'),
                        mime: 'image/jpeg',
                        filename: 'img2.jpg',
                        projectId,
                    },
                    {
                        id: 'other-project',
                        blob: createMockBlob('data3'),
                        mime: 'image/gif',
                        filename: 'img3.gif',
                        projectId: 'other-id',
                    },
                ],
            };

            const fallbackProvider = new BrowserAssetProvider(fallbackManager as any);

            const meta = await fallbackProvider.listAssetMetadata();
            const idsFromMeta = new Set(meta.map(a => a.id));

            const iterated: string[] = [];
            await fallbackProvider.forEachAsset(async asset => {
                iterated.push(asset.id);
            });

            expect(new Set(iterated)).toEqual(idsFromMeta);
            expect(idsFromMeta.size).toBe(2);
            expect(idsFromMeta.has('fallback-1')).toBe(true);
            expect(idsFromMeta.has('fallback-2')).toBe(true);
            expect(idsFromMeta.has('other-project')).toBe(false);
        });
    });

    describe('Missing blob handling (#1685)', () => {
        it('should skip assets with missing blobs and warn', async () => {
            // Simulate Cache API eviction: metadata exists but getBlob returns null
            const managerWithEvictedBlobs = {
                getProjectAssets: async () => [],
                getAllAssetsMetadata: () => [
                    { id: 'present-1', filename: 'img1.png', mime: 'image/png', folderPath: '' },
                    { id: 'evicted-2', filename: 'img2.png', mime: 'image/png', folderPath: '' },
                    { id: 'present-3', filename: 'img3.png', mime: 'image/png', folderPath: '' },
                ],
                getAssetMetadata: (id: string) => {
                    const map: Record<string, { id: string; filename: string; mime: string; folderPath: string }> = {
                        'present-1': { id: 'present-1', filename: 'img1.png', mime: 'image/png', folderPath: '' },
                        'evicted-2': { id: 'evicted-2', filename: 'img2.png', mime: 'image/png', folderPath: '' },
                        'present-3': { id: 'present-3', filename: 'img3.png', mime: 'image/png', folderPath: '' },
                    };
                    return map[id] || null;
                },
                getBlobForExport: async (id: string) => {
                    // Simulate: present-1 and present-3 have blobs, evicted-2 does not
                    if (id === 'evicted-2') return null;
                    return createMockBlob('data');
                },
            };

            const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
            const evictedProvider = new BrowserAssetProvider(managerWithEvictedBlobs as any);

            const collected: string[] = [];
            const count = await evictedProvider.forEachAsset(async asset => {
                collected.push(asset.id);
            });

            expect(count).toBe(2);
            expect(collected).toContain('present-1');
            expect(collected).toContain('present-3');
            expect(collected).not.toContain('evicted-2');

            // Should warn about the missing asset
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('missing 1/3 assets'));
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('evicted-2'));

            warnSpy.mockRestore();
        });

        it('should return all assets when none are missing', async () => {
            mockManager.addAsset('a1', 'data1', { filename: 'f1.png', mime: 'image/png' });
            mockManager.addAsset('a2', 'data2', { filename: 'f2.png', mime: 'image/png' });

            const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});

            const count = await provider.forEachAsset(async () => {});

            expect(count).toBe(2);
            // Should NOT warn when all assets are present
            const missingWarns = warnSpy.mock.calls.filter(c => typeof c[0] === 'string' && c[0].includes('missing'));
            expect(missingWarns.length).toBe(0);

            warnSpy.mockRestore();
        });
    });

    describe('Null asset manager', () => {
        it('should return null from getAsset with no manager', async () => {
            const nullProvider = new BrowserAssetProvider(null);
            const result = await nullProvider.getAsset('test');

            expect(result).toBeNull();
        });

        it('should return false from hasAsset with no manager', async () => {
            const nullProvider = new BrowserAssetProvider(null);
            const result = await nullProvider.hasAsset('test');

            expect(result).toBe(false);
        });

        it('should return empty array from listAssets with no manager', async () => {
            const nullProvider = new BrowserAssetProvider(null);
            const result = await nullProvider.listAssets();

            expect(result).toEqual([]);
        });

        it('should return empty array from getAllAssets with no manager', async () => {
            const nullProvider = new BrowserAssetProvider(null);
            const result = await nullProvider.getAllAssets();

            expect(result).toEqual([]);
        });

        it('should return null from resolveAssetUrl with no manager', async () => {
            const nullProvider = new BrowserAssetProvider(null);
            const result = await nullProvider.resolveAssetUrl('asset://test');

            expect(result).toBeNull();
        });
    });
});

type ManagerArg = ConstructorParameters<typeof BrowserAssetProvider>[0];

interface RawAsset {
    id: string;
    blob: Blob;
    mime: string;
    filename?: string;
    originalPath?: string;
    folderPath?: string;
    projectId?: string;
}

/** Build a minimal hand-written AssetManager fake with only the methods a test needs. */
function fakeManager(parts: Record<string, unknown>): ManagerArg {
    return { getProjectAssets: async () => [], ...parts } as unknown as ManagerArg;
}

function bytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
}

describe('BrowserAssetProvider fallbacks and edge cases', () => {
    let warnSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
        warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        warnSpy.mockRestore();
    });

    describe('getAsset via assetManager.getAsset fallback', () => {
        it('uses the asset filename when metadata is not available', async () => {
            const getAssetCalls: string[] = [];
            const manager = fakeManager({
                getAssetMetadata: () => null,
                getAsset: async (id: string) => {
                    getAssetCalls.push(id);
                    return {
                        id: 'uuid-1',
                        blob: new Blob(['hello']),
                        mime: 'image/png',
                        filename: 'photo.png',
                    };
                },
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('uuid-1/whatever.png');

            expect(getAssetCalls).toEqual(['uuid-1/whatever.png']);
            expect(result).toEqual({
                id: 'uuid-1',
                filename: 'photo.png',
                originalPath: 'uuid-1/whatever.png',
                mime: 'image/png',
                data: bytes('hello'),
            });
        });

        it('takes the filename from the requested path when the asset filename is unknown', async () => {
            const manager = fakeManager({
                getAssetMetadata: () => null,
                getAsset: async () => ({
                    id: 'uuid-2',
                    blob: new Blob(['x']),
                    mime: 'image/jpeg',
                    filename: 'unknown',
                }),
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('uuid-2/picture.jpg');

            expect(result?.filename).toBe('picture.jpg');
            expect(result?.originalPath).toBe('uuid-2/picture.jpg');
        });

        it('derives the filename from the MIME type when the path has no last segment', async () => {
            const manager = fakeManager({
                getAsset: async () => ({ id: 'abcdef1234567890', blob: new Blob(['x']), mime: 'image/png' }),
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('abcdef1234567890/');

            expect(result?.filename).toBe('asset-abcdef12.png');
        });

        it('defaults the MIME type to application/octet-stream when the asset has none', async () => {
            const manager = fakeManager({
                getAsset: async () => ({ id: 'uuid-3', blob: new Blob(['x']), mime: '', filename: 'data.bin' }),
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('uuid-3');

            expect(result?.mime).toBe('application/octet-stream');
            expect(result?.filename).toBe('data.bin');
        });

        it('falls back to getAsset when metadata exists but no blob can be read', async () => {
            const manager = fakeManager({
                getAssetMetadata: (id: string) => ({ id, filename: 'meta.png', mime: 'image/png' }),
                getBlobForExport: async () => null,
                getAsset: async () => ({ id: 'uuid-4', blob: new Blob(['from-get-asset']), mime: 'image/png' }),
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('uuid-4');

            expect(result?.data).toEqual(bytes('from-get-asset'));
            expect(result?.filename).toBe('uuid-4');
        });

        it('falls back to getAsset when the manager exposes neither getBlobForExport nor getBlob', async () => {
            const manager = fakeManager({
                getAssetMetadata: (id: string) => ({ id, filename: 'meta.png', mime: 'image/png' }),
                getAsset: async () => ({ id: 'uuid-5', blob: new Blob(['legacy']), mime: 'image/png' }),
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('uuid-5');

            expect(result?.data).toEqual(bytes('legacy'));
        });

        it('returns null when getAsset returns an entry without a blob', async () => {
            const manager = fakeManager({
                getAsset: async () => ({ id: 'uuid-6', blob: null, mime: 'image/png' }),
            });
            const provider = new BrowserAssetProvider(manager);

            expect(await provider.getAsset('uuid-6')).toBeNull();
            expect(warnSpy).not.toHaveBeenCalled();
        });

        it('returns null when neither metadata nor getAsset are available', async () => {
            const provider = new BrowserAssetProvider(fakeManager({}));

            expect(await provider.getAsset('uuid-7')).toBeNull();
        });
    });

    describe('getAsset via metadata', () => {
        it('prefers getBlobForExport over getBlob and does not promote the blob into memory', async () => {
            const getBlobCalls: string[] = [];
            const manager = fakeManager({
                getAssetMetadata: (id: string) => ({ id, filename: 'a.png', folderPath: 'images', mime: '' }),
                getBlobForExport: async () => new Blob(['export'], { type: 'image/gif' }),
                getBlob: async (id: string) => {
                    getBlobCalls.push(id);
                    return new Blob(['memory']);
                },
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('meta-1');

            expect(getBlobCalls).toEqual([]);
            expect(result).toEqual({
                id: 'meta-1',
                filename: 'a.png',
                originalPath: 'images/a.png',
                folderPath: 'images',
                mime: 'image/gif',
                data: bytes('export'),
            });
        });

        it('reads the blob with restoreToMemory: false when only getBlob exists', async () => {
            const getBlobOptions: Array<{ restoreToMemory?: boolean } | undefined> = [];
            const manager = fakeManager({
                getAllAssetsMetadata: () => [{ id: 'meta-2', filename: 'b.txt', mime: 'text/plain' }],
                getBlob: async (_id: string, options?: { restoreToMemory?: boolean }) => {
                    getBlobOptions.push(options);
                    return new Blob(['b']);
                },
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('meta-2');

            expect(getBlobOptions).toEqual([{ restoreToMemory: false }]);
            expect(result?.originalPath).toBe('meta-2/b.txt');
        });

        it('uses application/octet-stream when neither metadata nor blob have a type', async () => {
            const manager = fakeManager({
                getAssetMetadata: (id: string) => ({ id, filename: 'c.dat' }),
                getBlobForExport: async () => new Blob(['c']),
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('meta-3');

            expect(result?.mime).toBe('application/octet-stream');
        });

        it('derives the filename from the MIME type when metadata filename is unknown', async () => {
            const manager = fakeManager({
                getAssetMetadata: (id: string) => ({ id, filename: 'unknown', mime: 'image/png' }),
                getBlobForExport: async () => new Blob(['d']),
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAsset('0123456789abcdef');

            expect(result?.filename).toBe('asset-01234567.png');
            expect(result?.originalPath).toBe('0123456789abcdef/asset-01234567.png');
        });
    });

    describe('hasAsset', () => {
        it('returns false when getAsset returns an entry without a blob', async () => {
            const provider = new BrowserAssetProvider(
                fakeManager({ getAsset: async () => ({ id: 'x', blob: null, mime: 'image/png' }) }),
            );

            expect(await provider.hasAsset('x')).toBe(false);
        });

        it('returns false when the manager has no getAsset method', async () => {
            const provider = new BrowserAssetProvider(fakeManager({}));

            expect(await provider.hasAsset('x')).toBe(false);
        });
    });

    describe('listAssets', () => {
        it('skips metadata entries without filename and uses id/filename when folderPath is empty', async () => {
            const manager = fakeManager({
                getProjectAssets: async () => {
                    throw new Error('should not be called');
                },
                getAllAssetsMetadata: () => [
                    { id: 'a', filename: 'one.png', folderPath: 'images' },
                    { id: 'b', filename: 'two.png' },
                    { id: 'c', mime: 'image/png' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            expect(await provider.listAssets()).toEqual(['images/one.png', 'b/two.png']);
        });

        it('falls back to getProjectAssets when metadata is empty, skipping assets without path or filename', async () => {
            const manager = fakeManager({
                getAllAssetsMetadata: () => [],
                getProjectAssets: async () => [
                    { id: 'p1', blob: new Blob(['1']), mime: 'image/png', originalPath: 'custom/p1.png' },
                    { id: 'p2', blob: new Blob(['2']), mime: 'image/png', filename: 'p2.png' },
                    { id: 'p3', blob: new Blob(['3']), mime: 'image/png' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            expect(await provider.listAssets()).toEqual(['custom/p1.png', 'p2/p2.png']);
        });
    });

    describe('getAllAssets fallbacks', () => {
        it('converts getProjectAssets results when metadata is unavailable, skipping entries without blob', async () => {
            const manager = fakeManager({
                getProjectAssets: async () => [
                    { id: 'g1', blob: new Blob(['g1']), mime: 'image/png', filename: 'g1.png' },
                    { id: 'g2', blob: null, mime: 'image/png', filename: 'g2.png' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAllAssets();

            expect(result).toEqual([
                {
                    id: 'g1',
                    filename: 'g1.png',
                    originalPath: 'g1/g1.png',
                    folderPath: '',
                    mime: 'image/png',
                    data: bytes('g1'),
                },
            ]);
        });

        it('falls back to getAllAssetsRaw filtered by the manager projectId', async () => {
            const raw: RawAsset[] = [
                { id: 'r1', blob: new Blob(['r1']), mime: 'image/png', filename: 'r1.png', projectId: 'proj-1' },
                { id: 'r2', blob: new Blob(['r2']), mime: 'image/png', filename: 'r2.png', projectId: 'proj-2' },
                { id: 'r3', blob: null as unknown as Blob, mime: 'image/png', filename: 'r3.png', projectId: 'proj-1' },
            ];
            const manager = fakeManager({ projectId: 'proj-1', getAllAssetsRaw: async () => raw });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAllAssets();

            expect(result.map(a => a.id)).toEqual(['r1']);
            expect(result[0].data).toEqual(bytes('r1'));
        });

        it('returns an empty array when getAllAssetsRaw has no assets for the project', async () => {
            const manager = fakeManager({
                projectId: 'proj-1',
                getAllAssetsRaw: async () => [
                    { id: 'r1', blob: new Blob(['r1']), mime: 'image/png', projectId: 'other' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            expect(await provider.getAllAssets()).toEqual([]);
        });

        it('keeps originalPath when it contains the asset id and no folderPath is set', async () => {
            const manager = fakeManager({
                getProjectAssets: async () => [
                    {
                        id: 'o1',
                        blob: new Blob(['o']),
                        mime: 'image/png',
                        filename: 'o.png',
                        originalPath: 'x/o1/o.png',
                    },
                    {
                        id: 'o2',
                        blob: new Blob(['o']),
                        mime: 'image/png',
                        filename: 'o.png',
                        originalPath: 'x/other.png',
                    },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAllAssets();

            expect(result.map(a => a.originalPath)).toEqual(['x/o1/o.png', 'o2/o.png']);
        });

        it('derives the filename from the MIME type and defaults the MIME for unnamed assets', async () => {
            const manager = fakeManager({
                getProjectAssets: async () => [
                    { id: 'fedcba9876543210', blob: new Blob(['z']), mime: '' },
                    { id: 'aaaabbbbcccc', blob: new Blob(['y']), mime: 'image/png', filename: 'unknown' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            const result = await provider.getAllAssets();

            expect(result[0]).toMatchObject({
                filename: 'asset-fedcba98.bin',
                originalPath: 'fedcba9876543210/asset-fedcba98.bin',
                mime: 'application/octet-stream',
            });
            expect(result[1].filename).toBe('asset-aaaabbbb.png');
        });

        it('stringifies numeric ids from the manager', async () => {
            const manager = fakeManager({
                getProjectAssets: async () => [
                    { id: 42, blob: new Blob(['n']), mime: 'text/plain', filename: 'n.txt' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            const [asset] = await provider.getAllAssets();

            expect(asset.id).toBe('42');
            expect(asset.originalPath).toBe('42/n.txt');
        });
    });

    describe('forEachAsset fallbacks and batching', () => {
        it('processes getProjectAssets results in input order when metadata is unavailable', async () => {
            const assets = Array.from({ length: 25 }, (_, i) => ({
                id: `fa-${i}`,
                blob: new Blob([`d${i}`]),
                mime: 'text/plain',
                filename: `f${i}.txt`,
            }));
            const provider = new BrowserAssetProvider(fakeManager({ getProjectAssets: async () => assets }));

            const seen: string[] = [];
            const count = await provider.forEachAsset(async asset => {
                seen.push(asset.id);
            });

            expect(count).toBe(25);
            expect(seen).toEqual(assets.map(a => a.id));
        });

        it('falls back to getAllAssetsRaw filtered by projectId', async () => {
            const manager = fakeManager({
                projectId: 'proj-9',
                getAllAssetsRaw: async () => [
                    { id: 'k1', blob: new Blob(['k1']), mime: 'image/png', filename: 'k1.png', projectId: 'proj-9' },
                    { id: 'k2', blob: new Blob(['k2']), mime: 'image/png', filename: 'k2.png', projectId: 'other' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            const seen: string[] = [];
            const count = await provider.forEachAsset(async asset => {
                seen.push(asset.originalPath);
            });

            expect(count).toBe(1);
            expect(seen).toEqual(['k1/k1.png']);
        });

        it('returns 0 when getAllAssetsRaw has nothing for the project', async () => {
            const manager = fakeManager({ projectId: 'proj-9', getAllAssetsRaw: async () => [] });
            const provider = new BrowserAssetProvider(manager);

            expect(await provider.forEachAsset(async () => {})).toBe(0);
        });

        it('processes more than one batch of metadata-backed assets in order, ignoring entries without id', async () => {
            const metadata = Array.from({ length: 23 }, (_, i) => ({ id: `m-${i}`, filename: `m${i}.txt` }));
            const manager = fakeManager({
                getAllAssetsMetadata: () => [...metadata, { id: '', filename: 'no-id.txt' }],
                getBlobForExport: async (id: string) => new Blob([id]),
            });
            const provider = new BrowserAssetProvider(manager);

            const seen: string[] = [];
            const count = await provider.forEachAsset(async asset => {
                seen.push(asset.id);
            });

            expect(count).toBe(23);
            expect(seen).toEqual(metadata.map(m => m.id));
        });

        it('returns 0 and warns when the callback throws', async () => {
            const manager = fakeManager({
                getAllAssetsMetadata: () => [{ id: 'cb-1', filename: 'cb.txt' }],
                getBlobForExport: async () => new Blob(['cb']),
            });
            const provider = new BrowserAssetProvider(manager);

            const count = await provider.forEachAsset(async () => {
                throw new Error('callback failed');
            });

            expect(count).toBe(0);
            expect(warnSpy).toHaveBeenCalledWith('[BrowserAssetProvider] Failed in forEachAsset:', expect.any(Error));
        });
    });

    describe('listAssetMetadata', () => {
        it('derives the filename from the MIME type for unnamed metadata entries', async () => {
            const manager = fakeManager({
                getAllAssetsMetadata: () => [
                    { id: '1234567890abcdef', mime: 'image/png' },
                    { id: 'noinfo' },
                    { id: 'named', filename: 'named.txt' },
                ],
            });
            const provider = new BrowserAssetProvider(manager);

            expect(await provider.listAssetMetadata()).toEqual([
                { id: '1234567890abcdef', filename: 'asset-12345678.png', folderPath: '', mime: 'image/png' },
                { id: 'named', filename: 'named.txt', folderPath: '', mime: 'application/octet-stream' },
            ]);
        });

        it('returns an empty array when no source has assets and getAllAssetsRaw is missing', async () => {
            const provider = new BrowserAssetProvider(fakeManager({ getAllAssetsMetadata: () => [] }));

            expect(await provider.listAssetMetadata()).toEqual([]);
        });
    });

    describe('resolveAssetUrl', () => {
        it('returns the blob URL produced by the manager', async () => {
            const provider = new BrowserAssetProvider(
                fakeManager({ resolveAssetURL: async (url: string) => `blob:${url}` }),
            );

            expect(await provider.resolveAssetUrl('asset://abc/img.png')).toBe('blob:asset://abc/img.png');
        });

        it('returns null when the manager cannot resolve URLs', async () => {
            const provider = new BrowserAssetProvider(fakeManager({}));

            expect(await provider.resolveAssetUrl('asset://abc')).toBeNull();
        });
    });

    describe('constructor', () => {
        it('uses null from the second argument instead of the first manager', async () => {
            const first = fakeManager({ getAsset: async () => ({ id: 'a', blob: new Blob(['a']), mime: 'x' }) });
            const provider = new BrowserAssetProvider(first, null);

            expect(await provider.getAsset('a')).toBeNull();
            expect(await provider.forEachAsset(async () => {})).toBe(0);
            expect(await provider.listAssetMetadata()).toEqual([]);
        });
    });
});
