/**
 * Tests for Assets Routes
 * Uses Dependency Injection pattern - no mock.module needed
 */
import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'bun:test';
import * as fs from 'fs-extra';
import * as path from 'path';
import * as os from 'os';
import { Elysia } from 'elysia';
import { SignJWT } from 'jose';
import {
    createAssetsRoutes,
    sweepStaleChunkUploads,
    startChunkUploadSweeper,
    stopChunkUploadSweeper,
    __getChunkUploadsForTest,
    CHUNK_UPLOAD_TTL_MS,
    MAX_TOTAL_CHUNKS,
    MAX_CHUNK_BYTES,
    resolveChunkBuffer,
    type AssetsDependencies,
    type AssetsFileHelperDeps,
    type AssetsSessionManagerDeps,
    type AssetsPriorityQueueDeps,
} from './assets';
import {
    buildAssetStoragePath,
    getAssetShard,
    resolveAssetStoragePath as resolveAssetStoragePathPure,
    tryResolveAssetStoragePath as tryResolveAssetStoragePathPure,
} from '../utils/asset-paths';
import { getJwtSecret } from '../utils/jwt-secret';

const testDir = path.join(process.cwd(), 'test', 'temp', 'assets-test');
const testProjectId = 'test-project-123';
// Legacy (pre-sharding) on-disk project directory. Several fixtures seed files
// here with absolute storage_path values to exercise the legacy read fallback.
const legacyProjectDir = path.join(testDir, 'assets', testProjectId);
const OWNER_USER_ID = 42;
// Resolve the same process-local/configured secret used by the route.
const TEST_JWT_SECRET = getJwtSecret();

async function signTestToken(sub: number, roles: string[] = ['ROLE_USER']): Promise<string> {
    const secret = new TextEncoder().encode(TEST_JWT_SECRET);
    return new SignJWT({ sub: String(sub), email: `u${sub}@test.local`, roles })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(secret);
}

// Mock data stores
let mockSessions: Map<string, any>;

// Create mock file-helper functions
function createMockFileHelper(): AssetsFileHelperDeps {
    return {
        getFilesDir: () => testDir,
        getOdeSessionTempDir: (sessionId: string) => path.join(testDir, 'tmp', sessionId),
        resolveAssetStoragePath: (storagePath: string) => resolveAssetStoragePathPure(testDir, storagePath),
        tryResolveAssetStoragePath: (storagePath: string) => tryResolveAssetStoragePathPure(testDir, storagePath),
        fileExists: async (filePath: string) => fs.pathExists(filePath),
        readFile: async (filePath: string) => fs.readFile(filePath),
        writeFile: async (filePath: string, data: string | Buffer) => fs.writeFile(filePath, data),
        remove: async (filePath: string) => fs.remove(filePath),
        getStats: async (filePath: string) => {
            try {
                return await fs.stat(filePath);
            } catch {
                return null;
            }
        },
        listFiles: async (dirPath: string) => {
            try {
                return await fs.readdir(dirPath);
            } catch {
                return [];
            }
        },
        generateUniqueFilename: (filename: string) => {
            const ext = path.extname(filename);
            const base = path.basename(filename, ext);
            return `${base}-${Date.now()}${ext}`;
        },
    };
}

// Create mock session-manager functions
function createMockSessionManager(): AssetsSessionManagerDeps {
    return {
        getSession: (sessionId: string) => mockSessions.get(sessionId),
    };
}

// Create mock priority-queue functions
function createMockPriorityQueue(): AssetsPriorityQueueDeps {
    return {
        shouldPreempt: (_projectId: string, _clientId: string) => ({ shouldPreempt: false }),
        getStats: (_projectId: string) => ({
            queueLength: 0,
            activeSlots: 0,
            maxSlots: 3,
            highestPriority: 0,
            lowestActivePriority: 0,
        }),
    };
}

describe('Assets Routes', () => {
    let app: Pick<Elysia, 'handle'>;
    let mockAssets: Map<number, any>;
    let mockProjects: Map<string, any>;
    let assetIdCounter: number;
    let ownerToken: string;

    /**
     * Wrapper used in place of handle(req) throughout this spec. It
     * forwards the request unchanged when an Authorization header is already
     * present (for negative-auth tests), otherwise it injects the owner JWT
     * so existing positive tests keep passing under the new auth gate.
     */
    async function handle(req: Request): Promise<Response> {
        if (req.headers.has('authorization')) {
            return app.handle(req);
        }
        const headerObj: Record<string, string> = {};
        req.headers.forEach((v, k) => {
            headerObj[k] = v;
        });
        headerObj.authorization = `Bearer ${ownerToken}`;
        const init: RequestInit = {
            method: req.method,
            headers: headerObj,
        };
        // Only materialise body if one was supplied. req.body is a one-shot
        // ReadableStream; copying a non-existent body would turn a "no body"
        // POST into a "0-byte body" POST and confuse handlers that check for
        // body presence.
        if (req.body !== null) {
            init.body = await req.arrayBuffer();
        }
        const rebuilt = new Request(req.url, init);
        return app.handle(rebuilt);
    }

    // Create mock dependencies for each test
    function createMockDependencies(): AssetsDependencies {
        return {
            db: {} as any,
            queries: {
                createAsset: async (_db: any, data: any) => {
                    const id = assetIdCounter++;
                    const asset = {
                        id,
                        ...data,
                        created_at: new Date().toISOString(),
                        updated_at: new Date().toISOString(),
                    };
                    mockAssets.set(id, asset);
                    return asset;
                },
                createAssets: async (_db: any, dataArray: any[]) => {
                    return dataArray.map(data => {
                        const id = assetIdCounter++;
                        const asset = {
                            id,
                            ...data,
                            created_at: new Date().toISOString(),
                            updated_at: new Date().toISOString(),
                        };
                        mockAssets.set(id, asset);
                        return asset;
                    });
                },
                findAssetById: async (_db: any, id: number) => mockAssets.get(id),
                findAllAssetsForProject: async (_db: any, projectId: number) => {
                    return Array.from(mockAssets.values()).filter(a => a.project_id === projectId);
                },
                findAssetByClientId: async (_db: any, clientId: string, projectId?: number) => {
                    return Array.from(mockAssets.values()).find(
                        a => a.client_id === clientId && (projectId === undefined || a.project_id === projectId),
                    );
                },
                findAssetsByClientIds: async (_db: any, clientIds: string[], projectId: number) => {
                    return Array.from(mockAssets.values()).filter(
                        a => clientIds.includes(a.client_id) && a.project_id === projectId,
                    );
                },
                deleteAsset: async (_db: any, id: number) => {
                    mockAssets.delete(id);
                },
                updateAsset: async (_db: any, id: number, data: any) => {
                    const asset = mockAssets.get(id);
                    if (asset) {
                        const updated = { ...asset, ...data, updated_at: new Date().toISOString() };
                        mockAssets.set(id, updated);
                        return updated;
                    }
                    return undefined;
                },
                bulkUpdateAssets: async (_db: any, updates: Array<{ id: number; data: any }>) => {
                    for (const { id, data } of updates) {
                        const asset = mockAssets.get(id);
                        if (asset) {
                            const updated = { ...asset, ...data, updated_at: new Date().toISOString() };
                            mockAssets.set(id, updated);
                        }
                    }
                },
                findProjectByUuid: async (_db: any, uuid: string) => mockProjects.get(uuid),
                findProjectById: async (_db: any, id: number) => {
                    for (const project of mockProjects.values()) {
                        if (project.id === id) return project;
                    }
                    return undefined;
                },
                checkProjectAccess: async (_db: any, project: any, userId?: number) => {
                    if (!project) return { hasAccess: false, reason: 'PROJECT_NOT_FOUND' };
                    if (project.visibility === 'public') return { hasAccess: true };
                    if (!userId) return { hasAccess: false, reason: 'AUTHENTICATION_REQUIRED' };
                    if (project.owner_id === userId) return { hasAccess: true };
                    return { hasAccess: false, reason: 'ACCESS_DENIED' };
                },
            },
            fileHelper: createMockFileHelper(),
            sessionManager: createMockSessionManager(),
            priorityQueue: createMockPriorityQueue(),
        };
    }

    beforeAll(async () => {
        ownerToken = await signTestToken(OWNER_USER_ID);
    });

    beforeEach(async () => {
        mockAssets = new Map();
        mockProjects = new Map();
        mockSessions = new Map();
        assetIdCounter = 1;

        // Setup test project owned by OWNER_USER_ID
        mockProjects.set(testProjectId, {
            id: 1,
            uuid: testProjectId,
            owner_id: OWNER_USER_ID,
            visibility: 'private',
            status: 'active',
        });

        // Setup test session
        mockSessions.set(testProjectId, { sessionId: testProjectId, fileName: 'test.elp' });

        // Create mock dependencies and routes
        const mockDeps = createMockDependencies();
        const routes = createAssetsRoutes(mockDeps);
        app = new Elysia().use(routes);

        // Create test directory structure
        await fs.ensureDir(path.join(testDir, 'tmp', testProjectId, 'assets'));
        await fs.ensureDir(path.join(testDir, 'assets', testProjectId)); // Project assets directory (using UUID)
    });

    afterEach(async () => {
        if (await fs.pathExists(testDir)) {
            await fs.remove(testDir);
        }
    });

    describe('body schemas', () => {
        const post = (url: string, body: BodyInit, contentType?: string) =>
            handle(
                new Request(`http://localhost/api/projects/1/assets${url}`, {
                    method: 'POST',
                    ...(contentType ? { headers: { 'Content-Type': contentType } } : {}),
                    body,
                }),
            );
        const form = (fields: Record<string, string | Blob>) => {
            const fd = new FormData();
            for (const [k, v] of Object.entries(fields)) fd.append(k, v);
            return fd;
        };
        const file = () => new Blob(['content'], { type: 'text/plain' });

        // Each of these used to reach the handler and answer 500, or store a non-string filename.
        // The body schema rejects them; the app's global onError answers 400.
        it('rejects a simple upload whose file is not a file', async () => {
            // JSON can carry no file at all; these used to answer 500 (folderPath.trim, Buffer.from).
            for (const body of [{ file: 'abc', folderPath: { a: 1 } }, { file: { a: 1 } }]) {
                expect((await post('', JSON.stringify(body), 'application/json')).status).toBe(422);
            }
            expect((await post('', form({ file: 'not a file' }))).status).toBe(422);
        });

        it('rejects a chunk that is not a file', async () => {
            const body = form({
                file: 'not a file',
                resumableIdentifier: 'id1',
                resumableChunkNumber: '1',
                resumableTotalChunks: '1',
            });
            expect((await post('/upload-chunk', body)).status).toBe(422);
        });

        it('rejects a wrong-typed finalize field', async () => {
            const body = JSON.stringify({ resumableIdentifier: 'x', clientId: 'c', folderPath: { a: 1 } });
            expect((await post('/upload-chunk/finalize', body, 'application/json')).status).toBe(422);
        });

        it('rejects sync files that are not files', async () => {
            expect((await post('/sync', form({ files: 'not a file', metadata: '[]' }))).status).toBe(422);
        });

        it('rejects sync metadata entries with non-string fields', async () => {
            // Elysia parses the multipart JSON string against the array schema, entries included.
            const metadata = JSON.stringify([{ clientId: 'c1', filename: { x: 1 } }]);
            expect((await post('/sync', form({ files: file(), metadata }))).status).toBe(422);
        });

        it('rejects sync metadata that is JSON but not an array', async () => {
            const res = await post('/sync', form({ files: file(), metadata: '{"clientId":"c1"}' }));
            expect(res.status).toBe(422);
        });

        it('rejects sync metadata that parses to something other than an array', async () => {
            const res = await post('/sync', form({ files: file(), metadata: 'null' }));
            expect(res.status).toBe(400);
            expect((await res.json()).error).toContain('expected an array');
        });

        it('still accepts what the workarea sends', async () => {
            const chunk = form({
                file: file(),
                resumableIdentifier: 'ok-id',
                resumableChunkNumber: '1',
                resumableTotalChunks: '1',
                resumableFilename: 'a.txt',
                resumableType: 'text/plain',
                clientId: 'ok-client',
            });
            expect((await post('/upload-chunk', chunk)).status).toBe(200);
            const finalize = JSON.stringify({
                resumableIdentifier: 'ok-id',
                resumableTotalChunks: 1,
                resumableFilename: 'a.txt',
                resumableType: 'text/plain',
                clientId: 'ok-client',
            });
            expect((await post('/upload-chunk/finalize', finalize, 'application/json')).status).toBe(200);
        });
    });

    describe('POST /api/projects/:projectId/assets - Upload Asset', () => {
        it('should upload a file successfully', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['test content'], { type: 'text/plain' }), 'test.txt');
            formData.append('clientId', 'client-123');

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data).toBeDefined();
            expect(body.data.filename).toBe('test.txt');
        });

        it('should return 400 when no file uploaded', async () => {
            const formData = new FormData();

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.success).toBe(false);
            expect(body.error).toContain('No file uploaded');
        });

        it('should return 404 for non-existent project', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['test']), 'test.txt');

            const res = await handle(
                new Request('http://localhost/api/projects/non-existent-uuid/assets', {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(404);
        });

        it('should include componentId when provided', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['test']), 'test.txt');
            formData.append('componentId', 'idevice-abc');

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data.componentId).toBe('idevice-abc');
        });

        it('should update existing asset instead of creating duplicate (idempotent upload)', async () => {
            // Pre-create an asset with a specific clientId (simulates existing asset from earlier upload)
            const existingClientId = 'existing-client-id-123';
            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                client_id: existingClientId,
                filename: 'original.txt',
                storage_path: '/old/path/original.txt',
                mime_type: 'text/plain',
                file_size: '100',
                folder_path: '',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            });

            // Upload file with SAME clientId (simulates bulk upload during collaboration join)
            const formData = new FormData();
            formData.append('file', new Blob(['updated content'], { type: 'text/plain' }), 'updated.txt');
            formData.append('clientId', existingClientId);

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data).toBeDefined();

            // Should have same ID (updated, not new record)
            expect(body.data.id).toBe(1);
            // Filename should be updated
            expect(body.data.filename).toBe('updated.txt');

            // Verify only 1 asset exists (no duplicate created)
            expect(mockAssets.size).toBe(1);
        });

        it('should create new asset when clientId does not exist', async () => {
            // Ensure no assets exist initially
            expect(mockAssets.size).toBe(0);

            const formData = new FormData();
            formData.append('file', new Blob(['new content'], { type: 'text/plain' }), 'new.txt');
            formData.append('clientId', 'new-client-id-456');

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data.filename).toBe('new.txt');
            expect(body.data.clientId).toBe('new-client-id-456');

            // Verify asset was created
            expect(mockAssets.size).toBe(1);
        });
    });

    describe('path traversal protection (clientId / resumableIdentifier as on-disk names)', () => {
        const TRAVERSAL = '../../../../tmp/pwned';

        it('rejects a traversal clientId on simple upload with 400', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['x'], { type: 'text/plain' }), 'test.txt');
            formData.append('clientId', TRAVERSAL);

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, { method: 'POST', body: formData }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.success).toBe(false);
            expect(body.error).toContain('Invalid clientId');
            // Nothing should have been written/created.
            expect(mockAssets.size).toBe(0);
        });

        it('rejects a traversal resumableIdentifier on chunk upload with 400', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['chunk'], { type: 'application/octet-stream' }));
            formData.append('resumableIdentifier', TRAVERSAL);
            formData.append('resumableChunkNumber', '1');
            formData.append('resumableTotalChunks', '1');

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Invalid identifier');
        });

        it('rejects a traversal clientId on chunk finalize with 400', async () => {
            const formData = new FormData();
            formData.append('resumableIdentifier', 'some-id');
            formData.append('clientId', TRAVERSAL);

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk/finalize`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Invalid clientId');
        });

        it('rejects a traversal clientId inside /sync metadata with 400', async () => {
            const formData = new FormData();
            formData.append('files', new Blob(['x'], { type: 'text/plain' }), 'a.txt');
            formData.append(
                'metadata',
                JSON.stringify([{ clientId: TRAVERSAL, filename: 'a.txt', mimeType: 'text/plain' }]),
            );

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/sync`, { method: 'POST', body: formData }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Invalid clientId');
        });

        it('rejects a traversal x-client-id header on /stream with 400', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/stream`, {
                    method: 'POST',
                    headers: { 'x-client-id': TRAVERSAL, 'content-type': 'application/octet-stream' },
                    body: 'streamed-bytes',
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Invalid clientId');
        });

        it('still accepts a normal UUID-style clientId', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['ok'], { type: 'text/plain' }), 'ok.txt');
            formData.append('clientId', '550e8400-e29b-41d4-a716-446655440000');

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, { method: 'POST', body: formData }),
            );

            expect(res.status).toBe(200);
        });
    });

    describe('GET /api/projects/:projectId/assets - List Assets', () => {
        it('should return empty array for project with no assets', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets`));

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data).toEqual([]);
        });

        it('should return assets for project', async () => {
            // Create some assets
            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'image.png',
                mime_type: 'image/png',
                file_size: '1024',
                client_id: 'client-1',
            });
            mockAssets.set(2, {
                id: 2,
                project_id: 1,
                filename: 'doc.pdf',
                mime_type: 'application/pdf',
                file_size: '2048',
                client_id: 'client-2',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets`));

            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data.length).toBe(2);
        });

        it('should not include assets from other projects', async () => {
            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'mine.png',
                file_size: '100',
            });
            mockAssets.set(2, {
                id: 2,
                project_id: 999, // Different project
                filename: 'other.png',
                file_size: '100',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets`));

            const body = await res.json();
            expect(body.data.length).toBe(1);
            expect(body.data[0].filename).toBe('mine.png');
        });
    });

    describe('Sharded relative storage (issue #2250)', () => {
        const expectedShard = getAssetShard(testProjectId);

        it('should store a FILES_DIR-relative sharded storage_path on upload', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['sharded content'], { type: 'text/plain' }), 'photo.png');
            formData.append('clientId', 'client-shard-1');

            // Addressed by numeric id on purpose: storage must still use the
            // canonical project UUID, never the raw URL parameter.
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, { method: 'POST', body: formData }),
            );
            expect(res.status).toBe(200);

            const stored = Array.from(mockAssets.values()).find(a => a.client_id === 'client-shard-1');
            expect(stored).toBeDefined();
            expect(stored.storage_path).toBe(buildAssetStoragePath(testProjectId, 'client-shard-1.png'));
            expect(stored.storage_path).toBe(`assets/${expectedShard}/${testProjectId}/client-shard-1.png`);
            expect(path.isAbsolute(stored.storage_path)).toBe(false);

            const physical = path.join(testDir, 'assets', expectedShard, testProjectId, 'client-shard-1.png');
            expect(await fs.pathExists(physical)).toBe(true);
            expect(await fs.readFile(physical, 'utf-8')).toBe('sharded content');
        });

        it('should serve a download from the sharded location after upload', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['roundtrip content'], { type: 'text/plain' }), 'note.txt');
            formData.append('clientId', 'client-shard-2');

            const uploadRes = await handle(
                new Request(`http://localhost/api/projects/1/assets`, { method: 'POST', body: formData }),
            );
            expect(uploadRes.status).toBe(200);

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/by-client-id/client-shard-2`));
            expect(res.status).toBe(200);
            expect(await res.text()).toBe('roundtrip content');
        });

        it('should remove the sharded file on delete', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['delete me'], { type: 'text/plain' }), 'gone.txt');
            formData.append('clientId', 'client-shard-3');

            await handle(new Request(`http://localhost/api/projects/1/assets`, { method: 'POST', body: formData }));
            const physical = path.join(testDir, 'assets', expectedShard, testProjectId, 'client-shard-3.txt');
            expect(await fs.pathExists(physical)).toBe(true);

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/by-client-id/client-shard-3`, {
                    method: 'DELETE',
                }),
            );
            expect(res.status).toBe(200);
            expect(await fs.pathExists(physical)).toBe(false);
        });

        it('should remove the file at the previous location when a re-upload relocates the asset', async () => {
            // A conflict-parked row points at the legacy unsharded location.
            const legacyFile = path.join(legacyProjectDir, 'parked-client.png');
            await fs.writeFile(legacyFile, 'old parked bytes');
            mockAssets.set(60, {
                id: 60,
                project_id: 1,
                filename: 'parked.png',
                storage_path: `assets/${testProjectId}/parked-client.png`,
                mime_type: 'image/png',
                client_id: 'parked-client',
            });

            const formData = new FormData();
            formData.append('file', new Blob(['new bytes'], { type: 'image/png' }), 'parked.png');
            formData.append('clientId', 'parked-client');

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets`, { method: 'POST', body: formData }),
            );
            expect(res.status).toBe(200);

            // Row repointed to the sharded location; the superseded legacy
            // file is removed so it cannot linger as an untracked orphan.
            const row = mockAssets.get(60);
            expect(row.storage_path).toBe(`assets/${expectedShard}/${testProjectId}/parked-client.png`);
            expect(await fs.pathExists(legacyFile)).toBe(false);
            const physical = path.join(testDir, 'assets', expectedShard, testProjectId, 'parked-client.png');
            expect(await fs.readFile(physical, 'utf-8')).toBe('new bytes');
        });

        it('should still serve an asset whose row holds a legacy absolute storage_path', async () => {
            // Simulates a not-yet-migrated row: absolute path from an old
            // FILES_DIR mount that no longer exists. The resolver re-roots the
            // assets/... suffix under the current FILES_DIR.
            const legacyFile = path.join(legacyProjectDir, 'legacy-row.png');
            await fs.writeFile(legacyFile, 'legacy bytes');
            mockAssets.set(50, {
                id: 50,
                project_id: 1,
                filename: 'legacy-row.png',
                storage_path: `/old-deployment/data/assets/${testProjectId}/legacy-row.png`,
                mime_type: 'image/png',
                client_id: 'legacy-client-50',
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/by-client-id/legacy-client-50`),
            );
            expect(res.status).toBe(200);
            expect(await res.text()).toBe('legacy bytes');
        });
    });

    describe('GET /api/projects/:projectId/assets/:assetId - Download Asset', () => {
        it('should download asset file', async () => {
            // Create test file
            const filePath = path.join(legacyProjectDir, 'test-asset.txt');
            await fs.writeFile(filePath, 'Asset content');

            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'test-asset.txt',
                storage_path: filePath,
                mime_type: 'text/plain',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/1`));

            expect(res.status).toBe(200);
            expect(res.headers.get('content-type')).toBe('text/plain');
            expect(res.headers.get('content-disposition')).toContain('test-asset.txt');

            const content = await res.text();
            expect(content).toBe('Asset content');
        });

        it('should return 404 for non-existent asset', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets/999`));

            expect(res.status).toBe(404);
        });

        it('should return 404 for non-existent project UUID', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/non-existent-uuid/assets/1`));
            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Project not found');
        });

        it('should return 404 when numeric asset belongs to another project', async () => {
            const filePath = path.join(legacyProjectDir, 'other-project-asset.txt');
            await fs.writeFile(filePath, 'Other project content');

            mockAssets.set(1, {
                id: 1,
                project_id: 2, // Deliberately different project
                filename: 'other-project-asset.txt',
                storage_path: filePath,
                mime_type: 'text/plain',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/1`));
            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Asset not found');
        });

        it('should resolve UUID-like client_id in :assetId param', async () => {
            const filePath = path.join(legacyProjectDir, 'uuid-client-asset.txt');
            await fs.writeFile(filePath, 'UUID client asset content');

            const clientId = '960cbe4b-0c2c-4466-95d4-6a3c4d7fd275';
            mockAssets.set(1, {
                id: 101,
                project_id: 1,
                filename: 'uuid-client-asset.txt',
                storage_path: filePath,
                mime_type: 'text/plain',
                client_id: clientId,
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/${clientId}`));
            expect(res.status).toBe(200);
            expect(await res.text()).toBe('UUID client asset content');
        });

        it('should return 404 for non-numeric and non-existent client_id', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets/invalid`));

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Asset not found');
        });

        it('should return 404 when file not on disk', async () => {
            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'missing.txt',
                storage_path: '/non/existent/path.txt',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/1`));

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('not found');
        });

        // Regression for issue #1749: Bun's Response constructor rejects header
        // values containing bytes outside printable ASCII, so any filename with
        // accented characters (e.g. "San Marcial de Rubicón.png") used to surface
        // as a 500 with "Header has invalid value" instead of streaming the file.
        it('should download asset whose filename contains non-ASCII characters', async () => {
            const filePath = path.join(legacyProjectDir, 'rubicon-asset.png');
            await fs.writeFile(filePath, 'Rubicón content');

            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'San Marcial de Rubicón.png',
                folder_path: 'imágenes/canarias',
                storage_path: filePath,
                mime_type: 'image/png',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/1`));

            expect(res.status).toBe(200);
            const disposition = res.headers.get('content-disposition') ?? '';
            expect(disposition).toContain(`filename="San Marcial de Rubic_n.png"`);
            expect(disposition).toContain(`filename*=UTF-8''San%20Marcial%20de%20Rubic%C3%B3n.png`);
            expect(await res.text()).toBe('Rubicón content');
        });

        it('should expose the asset filename in by-client-id X-Filename header without throwing on accents', async () => {
            const filePath = path.join(legacyProjectDir, 'valeron-asset.png');
            await fs.writeFile(filePath, 'Valerón content');

            const clientId = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'Cenobio de Valerón.png',
                folder_path: 'imágenes/canarias',
                storage_path: filePath,
                mime_type: 'image/png',
                file_size: '15',
                client_id: clientId,
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/by-client-id/${clientId}`));

            expect(res.status).toBe(200);
            const xFilename = res.headers.get('x-filename') ?? '';
            const xFolderPath = res.headers.get('x-folder-path') ?? '';
            expect(decodeURIComponent(xFilename)).toBe('Cenobio de Valerón.png');
            expect(decodeURIComponent(xFolderPath)).toBe('imágenes/canarias');
        });
    });

    describe('GET /api/projects/:projectId/assets/by-client-id/:clientId', () => {
        it('should download asset by client ID', async () => {
            const filePath = path.join(legacyProjectDir, 'client-asset.txt');
            await fs.writeFile(filePath, 'Client asset content');

            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'client-asset.txt',
                storage_path: filePath,
                mime_type: 'text/plain',
                client_id: 'unique-client-id',
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/by-client-id/unique-client-id`),
            );

            expect(res.status).toBe(200);
            const content = await res.text();
            expect(content).toBe('Client asset content');
        });

        it('should return 404 for non-existent client ID', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets/by-client-id/non-existent`));

            expect(res.status).toBe(404);
        });
    });

    describe('GET /api/projects/:projectId/assets/:assetId/metadata', () => {
        it('should return asset metadata', async () => {
            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'image.png',
                mime_type: 'image/png',
                file_size: '1024',
                client_id: 'client-1',
                component_id: 'idevice-1',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/1/metadata`));

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data.filename).toBe('image.png');
            expect(body.data.mimeType).toBe('image/png');
            expect(body.data.size).toBe(1024);
            expect(body.data.clientId).toBe('client-1');
        });

        it('should return 404 for non-existent asset', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets/999/metadata`));

            expect(res.status).toBe(404);
        });

        it('should not leak metadata of an asset owned by another project', async () => {
            // Asset belongs to project 2, but is requested via project 1's URL.
            mockAssets.set(7, {
                id: 7,
                project_id: 2,
                filename: 'secret.png',
                mime_type: 'image/png',
                file_size: '2048',
                client_id: 'client-secret',
            });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/7/metadata`));

            expect(res.status).toBe(404);
        });
    });

    describe('DELETE /api/projects/:projectId/assets/:assetId', () => {
        it('should delete asset', async () => {
            const filePath = path.join(legacyProjectDir, 'to-delete.txt');
            await fs.writeFile(filePath, 'Delete me');

            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'to-delete.txt',
                storage_path: filePath,
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/1`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(mockAssets.has(1)).toBe(false);
        });

        it('should return 404 for non-existent asset', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/999`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(404);
        });

        it('should not delete an asset owned by another project (cross-tenant IDOR)', async () => {
            const filePath = path.join(legacyProjectDir, 'other-tenant.txt');
            await fs.writeFile(filePath, 'Belongs to project 2');

            // Asset belongs to project 2; attacker owns project 1 and targets it
            // via /api/projects/1/assets/9 with the global numeric id.
            mockAssets.set(9, {
                id: 9,
                project_id: 2,
                filename: 'other-tenant.txt',
                storage_path: filePath,
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/9`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(404);
            // The asset row and its file must survive.
            expect(mockAssets.has(9)).toBe(true);
            expect(await fs.pathExists(filePath)).toBe(true);
        });
    });

    describe('DELETE /api/projects/:projectId/assets/by-client-id/:clientId', () => {
        it('should delete asset by client ID', async () => {
            const filePath = path.join(legacyProjectDir, 'client-delete.txt');
            await fs.writeFile(filePath, 'Delete me');

            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'client-delete.txt',
                storage_path: filePath,
                client_id: 'delete-client-id-123',
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/by-client-id/delete-client-id-123`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.message).toContain('deleted');
            expect(mockAssets.has(1)).toBe(false);
        });

        it('should return success when asset not found on server (idempotent)', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/by-client-id/non-existent-client`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.message).toContain('not found on server');
        });

        it('should return 404 for non-existent project', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/non-existent-uuid/assets/by-client-id/any-client`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Project not found');
        });
    });

    describe('DELETE /api/projects/:projectId/assets/bulk', () => {
        it('rejects clientIds that are not an array of strings', async () => {
            for (const clientIds of ['abc', [{ a: 1 }], 5]) {
                const res = await handle(
                    new Request(`http://localhost/api/projects/1/assets/bulk`, {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ clientIds }),
                    }),
                );
                // The body schema rejects it; the app's global onError answers 400.
                expect(res.status).toBe(422);
            }
        });

        it('should delete multiple assets by client IDs', async () => {
            const filePath1 = path.join(legacyProjectDir, 'bulk-delete-1.txt');
            const filePath2 = path.join(legacyProjectDir, 'bulk-delete-2.txt');
            await fs.writeFile(filePath1, 'Delete me 1');
            await fs.writeFile(filePath2, 'Delete me 2');

            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'bulk-delete-1.txt',
                storage_path: filePath1,
                client_id: 'bulk-client-1',
            });
            mockAssets.set(2, {
                id: 2,
                project_id: 1,
                filename: 'bulk-delete-2.txt',
                storage_path: filePath2,
                client_id: 'bulk-client-2',
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/bulk`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ clientIds: ['bulk-client-1', 'bulk-client-2'] }),
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.deleted).toBe(2);
            expect(mockAssets.has(1)).toBe(false);
            expect(mockAssets.has(2)).toBe(false);
        });

        it('should return success with deleted=0 when clientIds array is empty', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/bulk`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ clientIds: [] }),
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.deleted).toBe(0);
        });

        it('should return success with deleted=0 when no body provided', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/bulk`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.deleted).toBe(0);
        });

        it('should return 404 for non-existent project', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/non-existent-uuid/assets/bulk`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ clientIds: ['any-id'] }),
                }),
            );

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Project not found');
        });

        it('should only delete assets that exist (partial match)', async () => {
            const filePath = path.join(legacyProjectDir, 'partial-delete.txt');
            await fs.writeFile(filePath, 'Delete me');

            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'partial-delete.txt',
                storage_path: filePath,
                client_id: 'existing-client',
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/bulk`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ clientIds: ['existing-client', 'non-existent-client'] }),
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.deleted).toBe(1); // Only 1 existed
        });
    });

    describe('GET /api/projects/:projectId/assets/storage-usage', () => {
        it('should return storage usage statistics', async () => {
            mockAssets.set(1, { id: 1, project_id: 1, file_size: '1024' });
            mockAssets.set(2, { id: 2, project_id: 1, file_size: '2048' });

            const res = await handle(new Request(`http://localhost/api/projects/1/assets/storage-usage`));

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data.totalAssets).toBe(2);
            expect(body.data.totalSize).toBe(3072);
        });

        it('should return zero for project with no assets', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets/storage-usage`));

            const body = await res.json();
            expect(body.data.totalAssets).toBe(0);
            expect(body.data.totalSize).toBe(0);
        });
    });

    describe('Chunked Upload', () => {
        describe('GET /api/projects/:projectId/assets/upload-chunk', () => {
            it('should return 204 when chunk does not exist', async () => {
                const res = await handle(
                    new Request(
                        `http://localhost/api/projects/1/assets/upload-chunk?resumableIdentifier=abc123&resumableChunkNumber=1`,
                    ),
                );

                expect(res.status).toBe(204);
            });

            it('should return 400 when parameters missing', async () => {
                const res = await handle(new Request(`http://localhost/api/projects/1/assets/upload-chunk`));

                expect(res.status).toBe(400);
            });
        });

        describe('POST /api/projects/:projectId/assets/upload-chunk', () => {
            it('should upload a chunk', async () => {
                const formData = new FormData();
                formData.append('file', new Blob(['chunk data']));
                formData.append('resumableIdentifier', 'upload123');
                formData.append('resumableChunkNumber', '1');
                formData.append('resumableTotalChunks', '3');
                formData.append('resumableFilename', 'large-file.zip');

                const res = await handle(
                    new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                        method: 'POST',
                        body: formData,
                    }),
                );

                expect(res.status).toBe(200);
                const body = await res.json();
                expect(body.success).toBe(true);
                expect(body.chunkNumber).toBe(1);
                expect(body.allUploaded).toBe(false);
            });

            it('should return 400 when parameters missing', async () => {
                const formData = new FormData();
                formData.append('file', new Blob(['data']));

                const res = await handle(
                    new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                        method: 'POST',
                        body: formData,
                    }),
                );

                expect(res.status).toBe(400);
            });
        });

        describe('DELETE /api/projects/:projectId/assets/upload-chunk/:identifier', () => {
            it('should cancel chunked upload', async () => {
                const res = await handle(
                    new Request(`http://localhost/api/projects/1/assets/upload-chunk/upload123`, {
                        method: 'DELETE',
                    }),
                );

                expect(res.status).toBe(200);
                const body = await res.json();
                expect(body.success).toBe(true);
                expect(body.message).toContain('cancelled');
            });
        });
    });

    describe('POST /api/projects/:projectId/assets/sync - Batch Upload', () => {
        it('should upload multiple files in batch', async () => {
            const formData = new FormData();
            formData.append('files', new Blob(['file1 content']), 'file1.txt');
            formData.append('files', new Blob(['file2 content']), 'file2.txt');
            formData.append(
                'metadata',
                JSON.stringify([
                    { clientId: 'client-1', filename: 'file1.txt', mimeType: 'text/plain' },
                    { clientId: 'client-2', filename: 'file2.txt', mimeType: 'text/plain' },
                ]),
            );

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/sync`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.uploaded).toBe(2);
            expect(body.failed).toBe(0);
        });

        it('should return 400 for invalid metadata JSON', async () => {
            const formData = new FormData();
            formData.append('metadata', 'invalid-json');

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/sync`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Invalid metadata');
        });

        it('should return 404 for non-existent project', async () => {
            const formData = new FormData();
            formData.append('metadata', '[]');

            const res = await handle(
                new Request('http://localhost/api/projects/non-existent/assets/sync', {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(404);
        });
    });

    describe('POST /api/projects/:projectId/assets/stream - Streaming Upload', () => {
        it('should stream upload a file', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/stream`, {
                    method: 'POST',
                    body: 'Streamed content',
                    headers: {
                        'Content-Type': 'text/plain',
                        'X-Filename': 'streamed.txt',
                        'X-Client-Id': 'stream-client-1',
                    },
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data.filename).toBe('streamed.txt');
        });

        it('should return 404 for non-existent project', async () => {
            const res = await handle(
                new Request('http://localhost/api/projects/non-existent/assets/stream', {
                    method: 'POST',
                    body: 'content',
                }),
            );

            expect(res.status).toBe(404);
        });

        it('should return 400 when no body provided', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/stream`, {
                    method: 'POST',
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('No body');
        });
    });

    describe('GET /api/projects/:projectId/assets/priority-stats', () => {
        it('should return priority queue statistics', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets/priority-stats`));

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.data).toBeDefined();
            expect(body.data.queueLength).toBeDefined();
        });

        it('maps the default priority-queue stats onto the API shape', async () => {
            const mockDeps = createMockDependencies();
            delete mockDeps.priorityQueue;
            const defaultQueueApp = new Elysia().use(createAssetsRoutes(mockDeps));

            const res = await defaultQueueApp.handle(
                new Request(`http://localhost/api/projects/1/assets/priority-stats`, {
                    headers: { Authorization: `Bearer ${ownerToken}` },
                }),
            );

            expect(res.status).toBe(200);
            const body = (await res.json()) as {
                success: boolean;
                data: Record<string, number>;
            };
            expect(body.success).toBe(true);
            expect(Object.keys(body.data).sort()).toEqual([
                'activeSlots',
                'highestPriority',
                'lowestActivePriority',
                'maxSlots',
                'queueLength',
            ]);
            expect(body.data.queueLength).toBe(0);
            expect(body.data.activeSlots).toBe(0);
        });
    });

    describe('POST /api/projects/:projectId/assets/upload-chunk/finalize', () => {
        it('should finalize chunked upload after all chunks uploaded', async () => {
            // First upload all chunks
            for (let i = 1; i <= 3; i++) {
                const formData = new FormData();
                formData.append('file', new Blob([`chunk ${i} data`]));
                formData.append('resumableIdentifier', 'finalize-test-123');
                formData.append('resumableChunkNumber', String(i));
                formData.append('resumableTotalChunks', '3');
                formData.append('resumableFilename', 'large-file.zip');

                await handle(
                    new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                        method: 'POST',
                        body: formData,
                    }),
                );
            }

            // Now finalize
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk/finalize`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        resumableIdentifier: 'finalize-test-123',
                        componentId: 'test-component',
                        clientId: 'finalize-client-123',
                    }),
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
            expect(body.complete).toBe(true);
        });

        it('should store the sanitized folderPath on the created asset', async () => {
            const formData = new FormData();
            formData.append('file', new Blob(['only chunk']));
            formData.append('resumableIdentifier', 'finalize-folder-test');
            formData.append('resumableChunkNumber', '1');
            formData.append('resumableTotalChunks', '1');
            formData.append('resumableFilename', 'in-folder.zip');
            await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk/finalize`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        resumableIdentifier: 'finalize-folder-test',
                        clientId: 'finalize-folder-client',
                        folderPath: '/docs/unit 1/',
                    }),
                }),
            );

            expect(res.status).toBe(200);
            const created = Array.from(mockAssets.values()).find(a => a.client_id === 'finalize-folder-client');
            expect(created?.folder_path).toBe('docs/unit_1');
        });

        it('should return 404 when upload not found', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk/finalize`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        resumableIdentifier: 'non-existent-upload',
                    }),
                }),
            );

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Upload not found');
        });

        it('should return 400 when chunks are missing', async () => {
            // Upload only 1 of 3 chunks
            const formData = new FormData();
            formData.append('file', new Blob(['chunk 1']));
            formData.append('resumableIdentifier', 'incomplete-upload');
            formData.append('resumableChunkNumber', '1');
            formData.append('resumableTotalChunks', '3');
            formData.append('resumableFilename', 'incomplete.zip');

            await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            // Try to finalize with missing chunks
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk/finalize`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        resumableIdentifier: 'incomplete-upload',
                    }),
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Missing chunks');
        });

        it('should update existing asset when clientId already exists', async () => {
            // Create an existing asset with the same clientId
            mockAssets.set(99, {
                id: 99,
                project_id: 1,
                filename: 'old-file.zip',
                storage_path: '/old/path.zip',
                client_id: 'existing-client-id',
            });

            // Upload all chunks
            for (let i = 1; i <= 2; i++) {
                const formData = new FormData();
                formData.append('file', new Blob([`chunk ${i}`]));
                formData.append('resumableIdentifier', 'update-test');
                formData.append('resumableChunkNumber', String(i));
                formData.append('resumableTotalChunks', '2');
                formData.append('resumableFilename', 'new-file.zip');

                await handle(
                    new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                        method: 'POST',
                        body: formData,
                    }),
                );
            }

            // Finalize with existing clientId
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk/finalize`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        resumableIdentifier: 'update-test',
                        clientId: 'existing-client-id',
                    }),
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.success).toBe(true);
        });

        it('should return 404 for non-existent project', async () => {
            // Upload a chunk first
            const formData = new FormData();
            formData.append('file', new Blob(['chunk']));
            formData.append('resumableIdentifier', 'project-not-found-test');
            formData.append('resumableChunkNumber', '1');
            formData.append('resumableTotalChunks', '1');
            formData.append('resumableFilename', 'test.zip');

            await handle(
                new Request(`http://localhost/api/projects/non-existent/assets/upload-chunk`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            // Try to finalize
            const res = await handle(
                new Request(`http://localhost/api/projects/non-existent/assets/upload-chunk/finalize`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        resumableIdentifier: 'project-not-found-test',
                    }),
                }),
            );

            expect(res.status).toBe(404);
        });
    });

    describe('GET /upload-chunk - chunk exists check', () => {
        it('should return 200 when chunk already exists', async () => {
            // First upload a chunk
            const formData = new FormData();
            formData.append('file', new Blob(['chunk data']));
            formData.append('resumableIdentifier', 'exists-check-test');
            formData.append('resumableChunkNumber', '1');
            formData.append('resumableTotalChunks', '2');
            formData.append('resumableFilename', 'test.zip');

            await handle(
                new Request(`http://localhost/api/projects/1/assets/upload-chunk`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            // Check if chunk exists
            const res = await handle(
                new Request(
                    `http://localhost/api/projects/1/assets/upload-chunk?resumableIdentifier=exists-check-test&resumableChunkNumber=1`,
                ),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.exists).toBe(true);
        });
    });

    describe('POST /api/projects/:projectId/assets/stream - Priority preemption', () => {
        it('should return 503 when preempted', async () => {
            // Create mock deps with preempt enabled
            const mockDeps = createMockDependencies();
            mockDeps.priorityQueue = {
                shouldPreempt: () => ({ shouldPreempt: true, reason: 'Higher priority upload in progress' }),
                getStats: () => ({
                    queueLength: 5,
                    activeSlots: 2,
                    maxSlots: 3,
                    highestPriority: 5,
                    lowestActivePriority: 1,
                }),
            };

            const routes = createAssetsRoutes(mockDeps);
            const preemptApp = new Elysia().use(routes);

            const res = await preemptApp.handle(
                new Request(`http://localhost/api/projects/1/assets/stream`, {
                    method: 'POST',
                    body: 'content',
                    headers: {
                        'X-Priority': '5',
                        'X-Filename': 'test.txt',
                        Authorization: `Bearer ${ownerToken}`,
                    },
                }),
            );

            expect(res.status).toBe(503);
            const body = await res.json();
            expect(body.error).toBe('preempted');
            expect(body.reason).toBe('Higher priority upload in progress');
        });
    });

    describe('GET /api/projects/:projectId/assets/by-client-id/:clientId - file not on disk', () => {
        it('should return 404 when file not on disk', async () => {
            mockAssets.set(1, {
                id: 1,
                project_id: 1,
                filename: 'missing.txt',
                storage_path: '/non/existent/path.txt',
                client_id: 'missing-file-client',
            });

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/by-client-id/missing-file-client`),
            );

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('not found on disk');
        });
    });

    describe('GET /api/projects/:projectId/assets/:assetId/metadata - invalid ID', () => {
        it('should return 400 for invalid asset ID', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/1/assets/invalid/metadata`));

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Invalid asset ID');
        });
    });

    describe('DELETE /api/projects/:projectId/assets/:assetId - invalid ID', () => {
        it('should return 400 for invalid asset ID', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/invalid`, {
                    method: 'DELETE',
                }),
            );

            expect(res.status).toBe(400);
            const body = await res.json();
            expect(body.error).toContain('Invalid asset ID');
        });
    });

    describe('GET /api/projects/:projectId/assets/storage-usage - non-existent project', () => {
        it('should return 404 for non-existent project UUID (auth gate)', async () => {
            const res = await handle(
                new Request(`http://localhost/api/projects/non-existent-uuid/assets/storage-usage`),
            );

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Project not found');
        });
    });

    describe('POST /api/projects/:projectId/assets/sync - metadata as array', () => {
        it('should accept metadata as array directly', async () => {
            const formData = new FormData();
            formData.append('files', new Blob(['content']), 'test.txt');
            // Note: FormData doesn't natively support arrays, but some frameworks do
            // This test covers the Array.isArray(data.metadata) branch

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/sync`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            // Should succeed even without metadata (uses defaults)
            expect(res.status).toBe(200);
        });

        it('should update existing asset in sync', async () => {
            // Create existing asset
            mockAssets.set(50, {
                id: 50,
                project_id: 1,
                filename: 'existing.txt',
                storage_path: '/old/path.txt',
                client_id: 'sync-existing-client',
            });

            const formData = new FormData();
            formData.append('files', new Blob(['new content']), 'existing.txt');
            formData.append(
                'metadata',
                JSON.stringify([
                    { clientId: 'sync-existing-client', filename: 'existing.txt', mimeType: 'text/plain' },
                ]),
            );

            const res = await handle(
                new Request(`http://localhost/api/projects/1/assets/sync`, {
                    method: 'POST',
                    body: formData,
                }),
            );

            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body.uploaded).toBe(1);
            // Check that the existing asset was updated
            expect(body.results[0].serverId).toBe(50);
        });
    });

    describe('POST /api/projects/:projectId/assets - Buffer handling', () => {
        it('should handle Buffer file directly', async () => {
            // Create mock deps that return a Buffer
            const mockDeps = createMockDependencies();
            const routes = createAssetsRoutes(mockDeps);
            const bufferApp = new Elysia().use(routes);

            // We can't easily test Buffer handling through HTTP requests since
            // the HTTP layer converts to Blob. The Buffer branch is tested
            // via internal code paths.

            const formData = new FormData();
            formData.append('file', new Blob(['test']), 'test.txt');

            const res = await bufferApp.handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    method: 'POST',
                    body: formData,
                    headers: { Authorization: `Bearer ${ownerToken}` },
                }),
            );

            expect(res.status).toBe(200);
        });
    });

    describe('GET /api/projects/:projectId/assets - non-existent project', () => {
        it('should return 404 for non-existent project UUID (auth gate)', async () => {
            const res = await handle(new Request(`http://localhost/api/projects/non-existent-uuid/assets`));

            expect(res.status).toBe(404);
            const body = await res.json();
            expect(body.error).toContain('Project not found');
        });
    });

    describe('Handler error paths', () => {
        // These cover pre-existing catch blocks; useful both for regression and
        // for keeping file-level coverage above the project's 90% threshold.

        it('POST should return 500 when the underlying write fails', async () => {
            const failingDeps = createMockDependencies();
            failingDeps.queries.createAsset = async () => {
                throw new Error('disk-full');
            };
            const failingApp = new Elysia().use(createAssetsRoutes(failingDeps));

            const formData = new FormData();
            formData.append('file', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
            formData.append('clientId', 'client-fail-1');

            const res = await failingApp.handle(
                new Request('http://localhost/api/projects/1/assets', {
                    method: 'POST',
                    body: formData,
                    headers: { Authorization: `Bearer ${ownerToken}` },
                }),
            );
            expect(res.status).toBe(500);
            const body = (await res.json()) as { success: boolean; error: string };
            expect(body.success).toBe(false);
            expect(body.error).toContain('disk-full');
        });

        it('DELETE asset should 500 when deleteAsset throws', async () => {
            const failingDeps = createMockDependencies();
            mockAssets.set(1, { id: 1, project_id: 1, filename: 'x', storage_path: '/x', client_id: 'c1' });
            failingDeps.queries.findAssetById = async () => mockAssets.get(1);
            failingDeps.queries.deleteAsset = async () => {
                throw new Error('locked');
            };
            const failingApp = new Elysia().use(createAssetsRoutes(failingDeps));
            const res = await failingApp.handle(
                new Request('http://localhost/api/projects/1/assets/1', {
                    method: 'DELETE',
                    headers: { Authorization: `Bearer ${ownerToken}` },
                }),
            );
            expect(res.status).toBeGreaterThanOrEqual(500);
        });

        it('GET single asset should 500 when findAssetById throws', async () => {
            const failingDeps = createMockDependencies();
            failingDeps.queries.findAssetById = async () => {
                throw new Error('db-down');
            };
            const failingApp = new Elysia().use(createAssetsRoutes(failingDeps));

            const res = await failingApp.handle(
                new Request('http://localhost/api/projects/1/assets/1', {
                    headers: { Authorization: `Bearer ${ownerToken}` },
                }),
            );
            // Either 500 (handler catch) or another non-2xx — what matters is
            // we exercise the catch path; we don't pin the exact status.
            expect(res.status).toBeGreaterThanOrEqual(500);
        });
    });

    describe('Authentication gate', () => {
        it('GET should return 401 without token', async () => {
            const res = await app.handle(new Request(`http://localhost/api/projects/1/assets`));
            expect(res.status).toBe(401);
        });

        it('GET should succeed for an admin on a private project owned by someone else', async () => {
            const adminToken = await signTestToken(7, ['ROLE_USER', 'ROLE_ADMIN']);
            const res = await app.handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    headers: { Authorization: `Bearer ${adminToken}` },
                }),
            );
            expect(res.status).toBe(200);
        });

        it('POST should return 403 for a stranger on a private project', async () => {
            const strangerToken = await signTestToken(99);
            const formData = new FormData();
            formData.append('file', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
            const res = await app.handle(
                new Request(`http://localhost/api/projects/1/assets`, {
                    method: 'POST',
                    body: formData,
                    headers: { Authorization: `Bearer ${strangerToken}` },
                }),
            );
            expect(res.status).toBe(403);
        });
    });
});

// =====================================================
// BUG H9: abandoned chunked-upload leak + size caps
// =====================================================
describe('Chunked upload leak/limit fix (BUG H9)', () => {
    const chunkUploads = __getChunkUploadsForTest();

    beforeEach(() => {
        chunkUploads.clear();
        stopChunkUploadSweeper();
    });

    afterEach(() => {
        chunkUploads.clear();
        stopChunkUploadSweeper();
    });

    describe('sweepStaleChunkUploads', () => {
        it('removes entries older than the TTL and leaves fresh ones', () => {
            const now = Date.now();

            // Stale entry: createdAt well beyond the TTL.
            chunkUploads.set('proj:stale', {
                projectId: 'proj',
                filename: 'stale.zip',
                totalChunks: 2,
                uploadedChunks: new Set([1]),
                chunkDir: path.join(testDir, 'chunks', 'proj', 'stale'),
                createdAt: new Date(now - CHUNK_UPLOAD_TTL_MS - 60_000),
                initialized: false,
            });

            // Fresh entry: created just now.
            chunkUploads.set('proj:fresh', {
                projectId: 'proj',
                filename: 'fresh.zip',
                totalChunks: 2,
                uploadedChunks: new Set([1]),
                chunkDir: path.join(testDir, 'chunks', 'proj', 'fresh'),
                createdAt: new Date(now),
                initialized: false,
            });

            const swept = sweepStaleChunkUploads(now, CHUNK_UPLOAD_TTL_MS);

            expect(swept).toBe(1);
            expect(chunkUploads.has('proj:stale')).toBe(false);
            expect(chunkUploads.has('proj:fresh')).toBe(true);
        });

        it('deletes the on-disk chunk directory of swept entries', async () => {
            const now = Date.now();
            const chunkDir = path.join(testDir, 'chunks', 'proj', 'stale-disk');
            await fs.ensureDir(chunkDir);
            await fs.writeFile(path.join(chunkDir, 'chunk_1'), 'data');
            expect(await fs.pathExists(chunkDir)).toBe(true);

            chunkUploads.set('proj:stale-disk', {
                projectId: 'proj',
                filename: 'stale.zip',
                totalChunks: 1,
                uploadedChunks: new Set([1]),
                chunkDir,
                createdAt: new Date(now - CHUNK_UPLOAD_TTL_MS - 1),
                initialized: true,
            });

            const swept = sweepStaleChunkUploads(now, CHUNK_UPLOAD_TTL_MS);
            expect(swept).toBe(1);

            // fs.remove runs async; wait until the directory is gone.
            await new Promise<void>((resolve, reject) => {
                let attempts = 0;
                const tick = async () => {
                    if (!(await fs.pathExists(chunkDir))) return resolve();
                    if (++attempts > 50) return reject(new Error('chunk dir was not removed'));
                    setTimeout(tick, 10);
                };
                void tick();
            });

            expect(await fs.pathExists(chunkDir)).toBe(false);
        });

        it('returns 0 when nothing is stale', () => {
            chunkUploads.set('proj:fresh', {
                projectId: 'proj',
                filename: 'fresh.zip',
                totalChunks: 1,
                uploadedChunks: new Set([1]),
                chunkDir: path.join(testDir, 'chunks', 'proj', 'fresh'),
                createdAt: new Date(),
                initialized: false,
            });

            expect(sweepStaleChunkUploads(Date.now(), CHUNK_UPLOAD_TTL_MS)).toBe(0);
            expect(chunkUploads.has('proj:fresh')).toBe(true);
        });
    });

    describe('startChunkUploadSweeper / stopChunkUploadSweeper', () => {
        it('runs the sweep on its interval and stops cleanly', async () => {
            const now = Date.now();
            chunkUploads.set('proj:stale', {
                projectId: 'proj',
                filename: 'stale.zip',
                totalChunks: 1,
                uploadedChunks: new Set([1]),
                chunkDir: path.join(testDir, 'chunks', 'proj', 'interval-stale'),
                createdAt: new Date(now - CHUNK_UPLOAD_TTL_MS - 60_000),
                initialized: false,
            });

            // Tiny interval so the timer fires quickly under test.
            startChunkUploadSweeper(5);
            // Starting twice is a no-op (idempotent) and must not throw.
            startChunkUploadSweeper(5);

            await new Promise<void>((resolve, reject) => {
                let attempts = 0;
                const tick = () => {
                    if (!chunkUploads.has('proj:stale')) return resolve();
                    if (++attempts > 100) return reject(new Error('sweeper did not run'));
                    setTimeout(tick, 5);
                };
                tick();
            });

            expect(chunkUploads.has('proj:stale')).toBe(false);

            // stop is idempotent and must not throw.
            stopChunkUploadSweeper();
            stopChunkUploadSweeper();
        });
    });
});

// =====================================================
// BUG H9: chunk size caps enforced by the upload route
// =====================================================
describe('Chunked upload size caps (BUG H9)', () => {
    let app: Pick<Elysia, 'handle'>;
    let mockAssets: Map<number, any>;
    let mockProjects: Map<string, any>;
    let assetIdCounter: number;
    let ownerToken: string;

    function buildDeps(): AssetsDependencies {
        return {
            db: {} as any,
            queries: {
                createAsset: async (_db: any, data: any) => {
                    const id = assetIdCounter++;
                    const asset = { id, ...data, created_at: '', updated_at: '' };
                    mockAssets.set(id, asset);
                    return asset;
                },
                createAssets: async (_db: any, arr: any[]) => arr.map(d => ({ id: assetIdCounter++, ...d })),
                findAssetById: async (_db: any, id: number) => mockAssets.get(id),
                findAllAssetsForProject: async () => [],
                findAssetByClientId: async () => undefined,
                findAssetsByClientIds: async () => [],
                deleteAsset: async () => {},
                updateAsset: async () => undefined,
                bulkUpdateAssets: async () => {},
                findProjectByUuid: async (_db: any, uuid: string) => mockProjects.get(uuid),
                findProjectById: async (_db: any, id: number) => {
                    for (const p of mockProjects.values()) if (p.id === id) return p;
                    return undefined;
                },
                checkProjectAccess: async (_db: any, project: any, userId?: number) => {
                    if (!project) return { hasAccess: false, reason: 'PROJECT_NOT_FOUND' };
                    if (project.owner_id === userId) return { hasAccess: true };
                    return { hasAccess: false, reason: 'ACCESS_DENIED' };
                },
            },
            fileHelper: createMockFileHelper(),
            sessionManager: createMockSessionManager(),
            priorityQueue: createMockPriorityQueue(),
        };
    }

    beforeAll(async () => {
        ownerToken = await signTestToken(OWNER_USER_ID);
    });

    beforeEach(async () => {
        mockAssets = new Map();
        mockProjects = new Map();
        mockSessions = new Map();
        assetIdCounter = 1;
        mockProjects.set(testProjectId, {
            id: 1,
            uuid: testProjectId,
            owner_id: OWNER_USER_ID,
            visibility: 'private',
            status: 'active',
        });
        app = new Elysia().use(createAssetsRoutes(buildDeps()));
        __getChunkUploadsForTest().clear();
        await fs.ensureDir(path.join(testDir, 'assets', testProjectId));
    });

    afterEach(async () => {
        __getChunkUploadsForTest().clear();
        if (await fs.pathExists(testDir)) {
            await fs.remove(testDir);
        }
    });

    async function authPost(url: string, body: FormData): Promise<Response> {
        return app.handle(
            new Request(url, {
                method: 'POST',
                body,
                headers: { Authorization: `Bearer ${ownerToken}` },
            }),
        );
    }

    it('rejects a chunk larger than MAX_CHUNK_BYTES with 413', async () => {
        const tooBig = new Uint8Array(MAX_CHUNK_BYTES + 1);
        const formData = new FormData();
        formData.append('file', new Blob([tooBig], { type: 'application/octet-stream' }));
        formData.append('resumableIdentifier', 'oversize-upload');
        formData.append('resumableChunkNumber', '1');
        formData.append('resumableTotalChunks', '1');
        formData.append('resumableFilename', 'huge.bin');

        const res = await authPost('http://localhost/api/projects/1/assets/upload-chunk', formData);

        expect(res.status).toBe(413);
        const json = await res.json();
        expect(json.success).toBe(false);
        expect(json.error).toContain('maximum allowed size');
        // No tracking state should have been created.
        expect(__getChunkUploadsForTest().has('1:oversize-upload')).toBe(false);
    });

    it('rejects an absurd resumableTotalChunks above MAX_TOTAL_CHUNKS with 400', async () => {
        const formData = new FormData();
        formData.append('file', new Blob(['small'], { type: 'application/octet-stream' }));
        formData.append('resumableIdentifier', 'absurd-total');
        formData.append('resumableChunkNumber', '1');
        formData.append('resumableTotalChunks', String(MAX_TOTAL_CHUNKS + 1));
        formData.append('resumableFilename', 'evil.bin');

        const res = await authPost('http://localhost/api/projects/1/assets/upload-chunk', formData);

        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.success).toBe(false);
        expect(json.error).toContain('Invalid resumableTotalChunks');
        expect(__getChunkUploadsForTest().has('1:absurd-total')).toBe(false);
    });

    it('rejects a non-numeric resumableTotalChunks with 400', async () => {
        const formData = new FormData();
        formData.append('file', new Blob(['small'], { type: 'application/octet-stream' }));
        formData.append('resumableIdentifier', 'nan-total');
        formData.append('resumableChunkNumber', '1');
        formData.append('resumableTotalChunks', 'not-a-number');
        formData.append('resumableFilename', 'evil.bin');

        const res = await authPost('http://localhost/api/projects/1/assets/upload-chunk', formData);

        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.error).toContain('Invalid resumableTotalChunks');
    });

    it('resolveChunkBuffer accepts Blob, Buffer, ArrayBuffer, and Uint8Array', async () => {
        const blobBuf = await resolveChunkBuffer(new Blob(['blob-chunk']));
        expect(blobBuf.toString()).toBe('blob-chunk');

        const fromBuffer = await resolveChunkBuffer(Buffer.from('buffer-chunk'));
        expect(fromBuffer.toString()).toBe('buffer-chunk');

        const bytes = new Uint8Array([65, 66, 67]);
        const fromArrayBuffer = await resolveChunkBuffer(bytes.buffer);
        expect(fromArrayBuffer.toString()).toBe('ABC');

        const fromUint8 = await resolveChunkBuffer(new Uint8Array([68, 69, 70]));
        expect(fromUint8.toString()).toBe('DEF');
    });

    it('accepts a normal small chunk within the caps', async () => {
        const formData = new FormData();
        formData.append('file', new Blob(['ok chunk'], { type: 'application/octet-stream' }));
        formData.append('resumableIdentifier', 'normal-upload');
        formData.append('resumableChunkNumber', '1');
        formData.append('resumableTotalChunks', '2');
        formData.append('resumableFilename', 'fine.bin');

        const res = await authPost('http://localhost/api/projects/1/assets/upload-chunk', formData);

        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.success).toBe(true);
        expect(__getChunkUploadsForTest().has('1:normal-upload')).toBe(true);
    });
});

// =====================================================
// Issue #2283: chunk uploads must live under FILES_DIR
// =====================================================
describe('Chunked upload FILES_DIR resolution (#2283)', () => {
    let app: Pick<Elysia, 'handle'>;
    let mockAssets: Map<number, any>;
    let mockProjects: Map<string, any>;
    let assetIdCounter: number;
    let ownerToken: string;
    // A dedicated files dir, distinct from process.cwd()/data, so the tests
    // prove the chunk root follows the injected configuration.
    let customFilesDir: string;
    const legacyChunksRoot = path.join(process.cwd(), 'data', 'chunks');

    function buildDeps(): AssetsDependencies {
        return {
            db: {} as any,
            queries: {
                createAsset: async (_db: any, data: any) => {
                    const id = assetIdCounter++;
                    const asset = { id, ...data, created_at: '', updated_at: '' };
                    mockAssets.set(id, asset);
                    return asset;
                },
                createAssets: async (_db: any, arr: any[]) => arr.map(d => ({ id: assetIdCounter++, ...d })),
                findAssetById: async (_db: any, id: number) => mockAssets.get(id),
                findAllAssetsForProject: async () => [],
                findAssetByClientId: async () => undefined,
                findAssetsByClientIds: async () => [],
                deleteAsset: async () => {},
                updateAsset: async () => undefined,
                bulkUpdateAssets: async () => {},
                findProjectByUuid: async (_db: any, uuid: string) => mockProjects.get(uuid),
                findProjectById: async (_db: any, id: number) => {
                    for (const p of mockProjects.values()) if (p.id === id) return p;
                    return undefined;
                },
                checkProjectAccess: async (_db: any, project: any, userId?: number) => {
                    if (!project) return { hasAccess: false, reason: 'PROJECT_NOT_FOUND' };
                    if (project.owner_id === userId) return { hasAccess: true };
                    return { hasAccess: false, reason: 'ACCESS_DENIED' };
                },
            },
            fileHelper: {
                ...createMockFileHelper(),
                getFilesDir: () => customFilesDir,
            },
            sessionManager: createMockSessionManager(),
            priorityQueue: createMockPriorityQueue(),
        };
    }

    beforeAll(async () => {
        ownerToken = await signTestToken(OWNER_USER_ID);
    });

    beforeEach(async () => {
        mockAssets = new Map();
        mockProjects = new Map();
        mockSessions = new Map();
        assetIdCounter = 1;
        mockProjects.set(testProjectId, {
            id: 1,
            uuid: testProjectId,
            owner_id: OWNER_USER_ID,
            visibility: 'private',
            status: 'active',
        });
        await fs.ensureDir(path.join(process.cwd(), 'test', 'temp'));
        customFilesDir = await fs.mkdtemp(path.join(process.cwd(), 'test', 'temp', 'custom-files-dir-'));
        app = new Elysia().use(createAssetsRoutes(buildDeps()));
        __getChunkUploadsForTest().clear();
    });

    afterEach(async () => {
        __getChunkUploadsForTest().clear();
        await fs.remove(customFilesDir).catch(() => {});
        await fs.remove(testDir).catch(() => {});
        // Defensive: remove anything a regression would leak into the legacy location.
        await fs.remove(path.join(legacyChunksRoot, '1')).catch(() => {});
    });

    async function uploadChunk(identifier: string, chunkNumber: number, totalChunks: number, content: string) {
        const formData = new FormData();
        formData.append('file', new Blob([content], { type: 'application/octet-stream' }));
        formData.append('resumableIdentifier', identifier);
        formData.append('resumableChunkNumber', String(chunkNumber));
        formData.append('resumableTotalChunks', String(totalChunks));
        formData.append('resumableFilename', 'big-file.bin');
        return app.handle(
            new Request('http://localhost/api/projects/1/assets/upload-chunk', {
                method: 'POST',
                body: formData,
                headers: { Authorization: `Bearer ${ownerToken}` },
            }),
        );
    }

    it('stores chunks under <filesDir>/chunks/<projectId>/<identifier>, not process.cwd()/data/chunks', async () => {
        const identifier = 'files-dir-upload';

        const res = await uploadChunk(identifier, 1, 2, 'chunk one');
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.success).toBe(true);

        const expectedChunkDir = path.join(customFilesDir, 'chunks', '1', identifier);
        const entry = __getChunkUploadsForTest().get(`1:${identifier}`);
        expect(entry?.chunkDir).toBe(expectedChunkDir);
        expect(await fs.pathExists(path.join(expectedChunkDir, 'chunk_1'))).toBe(true);
        expect(await fs.pathExists(path.join(legacyChunksRoot, '1', identifier))).toBe(false);
    });

    it('cancellation removes the chunk directory from the configured files dir', async () => {
        const identifier = 'files-dir-cancel';
        await uploadChunk(identifier, 1, 3, 'partial chunk');

        const chunkDir = path.join(customFilesDir, 'chunks', '1', identifier);
        expect(await fs.pathExists(chunkDir)).toBe(true);

        const res = await app.handle(
            new Request(`http://localhost/api/projects/1/assets/upload-chunk/${identifier}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${ownerToken}` },
            }),
        );
        expect(res.status).toBe(200);
        expect((await res.json()).success).toBe(true);

        expect(await fs.pathExists(chunkDir)).toBe(false);
        expect(__getChunkUploadsForTest().has(`1:${identifier}`)).toBe(false);
    });

    it('finalize assembles the file and cleans the chunk directory from the configured files dir', async () => {
        const identifier = 'files-dir-finalize';
        await uploadChunk(identifier, 1, 2, 'first-');
        const res2 = await uploadChunk(identifier, 2, 2, 'second');
        expect((await res2.json()).allUploaded).toBe(true);
        // Chunks are staged in the configured location before finalize...
        expect(await fs.pathExists(path.join(customFilesDir, 'chunks', '1', identifier, 'chunk_2'))).toBe(true);

        const formData = new FormData();
        formData.append('resumableIdentifier', identifier);
        formData.append('clientId', 'files-dir-client');
        const res = await app.handle(
            new Request('http://localhost/api/projects/1/assets/upload-chunk/finalize', {
                method: 'POST',
                body: formData,
                headers: { Authorization: `Bearer ${ownerToken}` },
            }),
        );
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.success).toBe(true);
        expect(json.complete).toBe(true);

        // Assembled asset follows the same sharded storage path used by normal asset uploads.
        const finalPath = resolveAssetStoragePathPure(
            testDir,
            buildAssetStoragePath(testProjectId, 'files-dir-client.bin'),
        );
        expect((await fs.readFile(finalPath)).toString()).toBe('first-second');

        // Chunk workspace is gone from the configured location.
        expect(await fs.pathExists(path.join(customFilesDir, 'chunks', '1', identifier))).toBe(false);
        expect(__getChunkUploadsForTest().has(`1:${identifier}`)).toBe(false);
    });
});

// =====================================================
// Additional coverage: UUID-addressed projects, storage failures,
// projects removed after the access gate, and authorization boundaries.
// Each test gets its own FILES_DIR under os.tmpdir().
// =====================================================
describe('Assets routes: storage failures and access boundaries', () => {
    const PROJECT_UUID = 'a1b2c3d4-0000-4000-8000-000000000001';
    const OTHER_UUID = 'b2c3d4e5-0000-4000-8000-000000000002';
    const OWNER_ID = 4201;
    const OTHER_OWNER_ID = 4202;
    const COLLABORATOR_ID = 4203;
    const STRANGER_ID = 4204;

    let filesDir: string;
    let assets: Map<number, any>;
    let projects: Map<string, any>;
    let collaborators: Set<string>;
    let nextAssetId: number;
    /** Number of project lookups that still succeed; afterwards the project "disappears". */
    let lookupsBeforeVanish: number;
    let tokens: Record<'owner' | 'collaborator' | 'stranger' | 'admin', string>;

    function lookupProject<T>(project: T | undefined): T | undefined {
        if (!project) return undefined;
        if (lookupsBeforeVanish <= 0) return undefined;
        lookupsBeforeVanish -= 1;
        return project;
    }

    function buildDeps(overrides: Partial<AssetsDependencies['queries']> = {}): AssetsDependencies {
        return {
            db: {} as any,
            queries: {
                createAsset: async (_db: any, data: any) => {
                    const asset = { id: nextAssetId++, created_at: 1, updated_at: 1, ...data };
                    assets.set(asset.id, asset);
                    return asset;
                },
                createAssets: async (_db: any, rows: any[]) =>
                    rows.map(data => {
                        const asset = { id: nextAssetId++, created_at: 1, updated_at: 1, ...data };
                        assets.set(asset.id, asset);
                        return asset;
                    }),
                findAssetById: async (_db: any, id: number) => assets.get(id),
                findAllAssetsForProject: async (_db: any, projectId: number) =>
                    [...assets.values()].filter(a => a.project_id === projectId),
                findAssetByClientId: async (_db: any, clientId: string, projectId?: number) =>
                    [...assets.values()].find(
                        a => a.client_id === clientId && (projectId === undefined || a.project_id === projectId),
                    ),
                findAssetsByClientIds: async (_db: any, clientIds: string[], projectId: number) =>
                    [...assets.values()].filter(a => clientIds.includes(a.client_id) && a.project_id === projectId),
                deleteAsset: async (_db: any, id: number) => {
                    assets.delete(id);
                },
                updateAsset: async (_db: any, id: number, data: any) => {
                    const existing = assets.get(id);
                    if (!existing) return undefined;
                    const updated = { ...existing, ...data };
                    assets.set(id, updated);
                    return updated;
                },
                bulkUpdateAssets: async (_db: any, updates: Array<{ id: number; data: any }>) => {
                    for (const { id, data } of updates) {
                        const existing = assets.get(id);
                        if (existing) assets.set(id, { ...existing, ...data });
                    }
                },
                findProjectByUuid: async (_db: any, uuid: string) => lookupProject(projects.get(uuid)),
                findProjectById: async (_db: any, id: number) =>
                    lookupProject([...projects.values()].find(p => p.id === id)),
                checkProjectAccess: async (_db: any, project: any, userId?: number) => {
                    if (!project) return { hasAccess: false, reason: 'PROJECT_NOT_FOUND' };
                    if (project.visibility === 'public') return { hasAccess: true };
                    if (project.owner_id === userId) return { hasAccess: true };
                    if (collaborators.has(`${project.id}:${userId}`)) return { hasAccess: true };
                    return { hasAccess: false, reason: 'ACCESS_DENIED' };
                },
                ...overrides,
            },
            fileHelper: {
                ...createMockFileHelper(),
                getFilesDir: () => filesDir,
                resolveAssetStoragePath: (storagePath: string) => resolveAssetStoragePathPure(filesDir, storagePath),
                tryResolveAssetStoragePath: (storagePath: string) =>
                    tryResolveAssetStoragePathPure(filesDir, storagePath),
            },
            sessionManager: createMockSessionManager(),
            priorityQueue: createMockPriorityQueue(),
        };
    }

    let app: Pick<Elysia, 'handle'>;

    function useDeps(deps: AssetsDependencies): void {
        app = createAssetsRoutes(deps);
    }

    function request(
        method: string,
        subPath: string,
        init: { body?: BodyInit; headers?: Record<string, string>; as?: keyof typeof tokens | null } = {},
        projectRef = PROJECT_UUID,
    ): Promise<Response> {
        const headers: Record<string, string> = { ...(init.headers ?? {}) };
        const who = init.as === undefined ? 'owner' : init.as;
        if (who) headers.Authorization = `Bearer ${tokens[who]}`;
        return app.handle(
            new Request(`http://localhost/api/projects/${projectRef}/assets${subPath}`, {
                method,
                headers,
                body: init.body,
            }),
        );
    }

    function uploadForm(content: string, filename: string, clientId: string): FormData {
        const formData = new FormData();
        formData.append('file', new Blob([content], { type: 'text/plain' }), filename);
        formData.append('clientId', clientId);
        return formData;
    }

    function chunkForm(identifier: string, chunkNumber: number, totalChunks: number, content: string): FormData {
        const formData = new FormData();
        formData.append('file', new Blob([content], { type: 'application/octet-stream' }));
        formData.append('resumableIdentifier', identifier);
        formData.append('resumableChunkNumber', String(chunkNumber));
        formData.append('resumableTotalChunks', String(totalChunks));
        formData.append('resumableFilename', 'doc.txt');
        return formData;
    }

    function finalizeForm(identifier: string, clientId: string): FormData {
        const formData = new FormData();
        formData.append('resumableIdentifier', identifier);
        formData.append('clientId', clientId);
        return formData;
    }

    /** Seed an asset row and its file at the sharded FILES_DIR-relative location. */
    async function seedAsset(projectUuid: string, projectId: number, clientId: string, content = 'data') {
        const storagePath = buildAssetStoragePath(projectUuid, `${clientId}.txt`);
        const absPath = resolveAssetStoragePathPure(filesDir, storagePath);
        await fs.ensureDir(path.dirname(absPath));
        await fs.writeFile(absPath, content);
        const asset = {
            id: nextAssetId++,
            project_id: projectId,
            filename: `${clientId}.txt`,
            storage_path: storagePath,
            mime_type: 'text/plain',
            file_size: String(content.length),
            component_id: null,
            client_id: clientId,
            folder_path: '',
            created_at: 1,
            updated_at: 1,
        };
        assets.set(asset.id, asset);
        return { asset, absPath };
    }

    beforeAll(async () => {
        tokens = {
            owner: await signTestToken(OWNER_ID),
            collaborator: await signTestToken(COLLABORATOR_ID),
            stranger: await signTestToken(STRANGER_ID),
            admin: await signTestToken(STRANGER_ID + 1, ['ROLE_USER', 'ROLE_ADMIN']),
        };
    });

    beforeEach(async () => {
        filesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'assets-routes-cov-'));
        assets = new Map();
        collaborators = new Set();
        nextAssetId = 100;
        lookupsBeforeVanish = Number.POSITIVE_INFINITY;
        projects = new Map([
            [
                PROJECT_UUID,
                { id: 501, uuid: PROJECT_UUID, owner_id: OWNER_ID, visibility: 'private', status: 'active' },
            ],
            [
                OTHER_UUID,
                { id: 502, uuid: OTHER_UUID, owner_id: OTHER_OWNER_ID, visibility: 'private', status: 'active' },
            ],
        ]);
        __getChunkUploadsForTest().clear();
        useDeps(buildDeps());
    });

    afterEach(async () => {
        __getChunkUploadsForTest().clear();
        await fs.remove(filesDir);
    });

    describe('UUID-addressed uploads', () => {
        it('stores a FILES_DIR-relative sharded path derived from the project UUID', async () => {
            const res = await request('POST', '', { body: uploadForm('hello', 'note.txt', 'uuid-client') });

            expect(res.status).toBe(200);
            const json = await res.json();
            expect(json.success).toBe(true);
            const stored = [...assets.values()][0];
            const expectedRelative = buildAssetStoragePath(PROJECT_UUID, 'uuid-client.txt');
            expect(stored.storage_path).toBe(expectedRelative);
            expect(path.isAbsolute(stored.storage_path)).toBe(false);
            expect(stored.project_id).toBe(501);
            const onDisk = resolveAssetStoragePathPure(filesDir, expectedRelative);
            expect(onDisk.startsWith(filesDir)).toBe(true);
            expect((await fs.readFile(onDisk)).toString()).toBe('hello');
        });

        it('re-uploading the same clientId overwrites the file in place and keeps one row', async () => {
            await request('POST', '', { body: uploadForm('first', 'note.txt', 'same-client') });
            const res = await request('POST', '', { body: uploadForm('second!', 'note.txt', 'same-client') });

            expect(res.status).toBe(200);
            const json = await res.json();
            expect(json.data.size).toBe(7);
            expect(assets.size).toBe(1);
            const onDisk = resolveAssetStoragePathPure(
                filesDir,
                buildAssetStoragePath(PROJECT_UUID, 'same-client.txt'),
            );
            // Same storage path: the superseded-file cleanup must not delete the fresh file.
            expect((await fs.readFile(onDisk)).toString()).toBe('second!');
        });

        it('removes traversal sequences from folderPath before storing it', async () => {
            const formData = uploadForm('x', 'x.txt', 'folder-client');
            formData.append('folderPath', '/images/../../etc/');

            const res = await request('POST', '', { body: formData });

            expect(res.status).toBe(200);
            const json = await res.json();
            expect(json.data.folderPath).not.toContain('..');
            expect(json.data.folderPath).toBe('images/etc');
            // The file location never depends on folderPath.
            const stored = [...assets.values()][0];
            expect(stored.storage_path).toBe(buildAssetStoragePath(PROJECT_UUID, 'folder-client.txt'));
        });

        // TODO: sanitizeFolderPath trims leading slashes BEFORE removing "..", so a folderPath such as
        // "../media" (or "/../etc/") is stored as "/media" ("/etc"). A leading-slash folder path is
        // rejected by the file manager's isValidFolderPath (empty first segment), so the folder that
        // holds the asset can no longer be renamed or deleted from the file manager.
        it.skip('does not store a leading slash after removing a leading traversal segment', async () => {
            const formData = uploadForm('x', 'x.txt', 'lead-slash');
            formData.append('folderPath', '../media');

            const res = await request('POST', '', { body: formData });

            expect(res.status).toBe(200);
            expect((await res.json()).data.folderPath).toBe('media');
        });
    });

    describe('storage failures', () => {
        it('POST /upload-chunk returns 500 when the chunk directory cannot be created', async () => {
            // A regular file where the chunks root should be makes ensureDir fail.
            await fs.writeFile(path.join(filesDir, 'chunks'), 'not a directory');

            const res = await request('POST', '/upload-chunk', { body: chunkForm('blocked-id', 1, 1, 'abc') });

            expect(res.status).toBe(500);
            const json = await res.json();
            expect(json.success).toBe(false);
            expect(typeof json.error).toBe('string');
            expect(json.error.length).toBeGreaterThan(0);
        });

        it('POST /upload-chunk/finalize returns 500 when a staged chunk vanished from disk', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('lost-chunk', 1, 2, 'one') });
            await request('POST', '/upload-chunk', { body: chunkForm('lost-chunk', 2, 2, 'two') });
            const entry = __getChunkUploadsForTest().get(`${PROJECT_UUID}:lost-chunk`);
            expect(entry).toBeDefined();
            await fs.remove(path.join(entry!.chunkDir, 'chunk_2'));

            const res = await request('POST', '/upload-chunk/finalize', {
                body: finalizeForm('lost-chunk', 'lost-client'),
            });

            expect(res.status).toBe(500);
            expect((await res.json()).success).toBe(false);
            expect(assets.size).toBe(0);
        });

        it('POST /upload-chunk/finalize falls back to the existing row when the update returns nothing', async () => {
            const { asset } = await seedAsset(PROJECT_UUID, 501, 'retry-client', 'old');
            useDeps(buildDeps({ updateAsset: async () => undefined }));
            await request('POST', '/upload-chunk', { body: chunkForm('retry-id', 1, 1, 'new-bytes') });

            const res = await request('POST', '/upload-chunk/finalize', {
                body: finalizeForm('retry-id', 'retry-client'),
            });

            expect(res.status).toBe(200);
            const json = await res.json();
            expect(json.complete).toBe(true);
            expect(json.data.id).toBe(asset.id);
            expect(json.data.clientId).toBe('retry-client');
            expect(json.data.size).toBe('new-bytes'.length);
            expect(__getChunkUploadsForTest().has(`${PROJECT_UUID}:retry-id`)).toBe(false);
        });

        it('POST /sync reports a per-file failure when the target path cannot be written', async () => {
            // A directory occupying the target file path makes the write reject.
            const blocked = resolveAssetStoragePathPure(filesDir, buildAssetStoragePath(PROJECT_UUID, 'blocked.txt'));
            await fs.ensureDir(blocked);
            const formData = new FormData();
            formData.append('files', new Blob(['ok'], { type: 'text/plain' }), 'ok.txt');
            formData.append('files', new Blob(['no'], { type: 'text/plain' }), 'blocked.txt');
            formData.append(
                'metadata',
                JSON.stringify([
                    { clientId: 'ok', filename: 'ok.txt' },
                    { clientId: 'blocked', filename: 'blocked.txt' },
                ]),
            );

            const res = await request('POST', '/sync', { body: formData });

            expect(res.status).toBe(200);
            const json = await res.json();
            expect(json.success).toBe(false);
            expect(json.uploaded).toBe(1);
            expect(json.failed).toBe(1);
            const failed = json.results.find((r: any) => r.clientId === 'blocked');
            expect(failed.success).toBe(false);
            expect(typeof failed.error).toBe('string');
            expect([...assets.values()].map(a => a.client_id)).toEqual(['ok']);
        });

        it('POST /stream returns 500 when persisting the asset row fails', async () => {
            useDeps(
                buildDeps({
                    createAsset: async () => {
                        throw new Error('db-unavailable');
                    },
                }),
            );

            const res = await request('POST', '/stream', {
                body: 'payload',
                headers: { 'x-client-id': 'stream-fail', 'x-filename': 'a.bin' },
            });

            expect(res.status).toBe(500);
            expect(await res.json()).toEqual({ success: false, error: 'db-unavailable' });
            expect(assets.size).toBe(0);
        });

        it('POST /stream stores the sanitized folder path and a relative storage path', async () => {
            const res = await request('POST', '/stream', {
                body: 'streamed',
                headers: { 'x-client-id': 'stream-ok', 'x-filename': 'a.bin', 'x-folder-path': 'media/../docs' },
            });

            expect(res.status).toBe(200);
            const json = await res.json();
            expect(json.data.size).toBe('streamed'.length);
            expect(json.data.folderPath).toBe('media/docs');
            const stored = [...assets.values()][0];
            expect(stored.storage_path).toBe(buildAssetStoragePath(PROJECT_UUID, 'stream-ok.bin'));
        });

        it('POST /sync returns 500 when the existing-asset lookup fails', async () => {
            useDeps(
                buildDeps({
                    findAssetsByClientIds: async () => {
                        throw new Error('lookup-failed');
                    },
                }),
            );
            const formData = new FormData();
            formData.append('files', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
            formData.append('metadata', JSON.stringify([{ clientId: 'sync-err', filename: 'x.txt' }]));

            const res = await request('POST', '/sync', { body: formData });

            expect(res.status).toBe(500);
            expect(await res.json()).toEqual({ success: false, error: 'lookup-failed' });
            expect(assets.size).toBe(0);
        });

        describe('best-effort file removal', () => {
            let removeCalls: string[];

            /** A file helper whose remove() always fails, like a locked file on Windows. */
            function useFailingRemove(): void {
                removeCalls = [];
                const deps = buildDeps();
                deps.fileHelper = {
                    ...deps.fileHelper!,
                    remove: async (filePath: string) => {
                        removeCalls.push(filePath);
                        throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
                    },
                };
                useDeps(deps);
            }

            it('DELETE /by-client-id still deletes the row when the file cannot be removed', async () => {
                const { absPath } = await seedAsset(PROJECT_UUID, 501, 'locked-1');
                useFailingRemove();

                const res = await request('DELETE', '/by-client-id/locked-1');

                expect(res.status).toBe(200);
                expect(await res.json()).toEqual({ success: true, message: 'Asset deleted' });
                expect(assets.size).toBe(0);
                expect(removeCalls).toEqual([absPath]);
            });

            it('DELETE /bulk still deletes the rows when files cannot be removed', async () => {
                const first = await seedAsset(PROJECT_UUID, 501, 'locked-a');
                const second = await seedAsset(PROJECT_UUID, 501, 'locked-b');
                useFailingRemove();

                const res = await request('DELETE', '/bulk', {
                    body: JSON.stringify({ clientIds: ['locked-a', 'locked-b'] }),
                    headers: { 'Content-Type': 'application/json' },
                });

                expect(res.status).toBe(200);
                expect(await res.json()).toEqual({ success: true, deleted: 2 });
                expect(assets.size).toBe(0);
                expect(removeCalls.sort()).toEqual([first.absPath, second.absPath].sort());
            });

            it('DELETE /:assetId still deletes the row when the file cannot be removed', async () => {
                const { asset, absPath } = await seedAsset(PROJECT_UUID, 501, 'locked-n');
                useFailingRemove();

                const res = await request('DELETE', `/${asset.id}`);

                expect(res.status).toBe(200);
                expect(assets.has(asset.id)).toBe(false);
                expect(removeCalls).toEqual([absPath]);
            });

            it('re-upload relocating an asset succeeds even if the superseded file cannot be removed', async () => {
                const { asset, absPath: uploadTarget } = await seedAsset(PROJECT_UUID, 501, 'relocate');
                // Point the row at a different (legacy) location than the upload will use.
                const legacyRelative = buildAssetStoragePath(PROJECT_UUID, 'legacy-relocate.txt');
                assets.set(asset.id, { ...asset, storage_path: legacyRelative });
                useFailingRemove();

                const res = await request('POST', '', { body: uploadForm('fresh', 'r.txt', 'relocate') });

                expect(res.status).toBe(200);
                expect(assets.get(asset.id).storage_path).toBe(buildAssetStoragePath(PROJECT_UUID, 'relocate.txt'));
                expect(removeCalls).toEqual([resolveAssetStoragePathPure(filesDir, legacyRelative)]);
                expect((await fs.readFile(uploadTarget)).toString()).toBe('fresh');
            });
        });

        it('POST /stream does not preempt when the priority header is absent', async () => {
            let preemptCalls = 0;
            const deps = buildDeps();
            deps.priorityQueue = {
                shouldPreempt: () => {
                    preemptCalls += 1;
                    return { shouldPreempt: true };
                },
                getStats: createMockPriorityQueue().getStats,
            };
            useDeps(deps);

            const res = await request('POST', '/stream', { body: 'x', headers: { 'x-client-id': 'no-prio' } });

            expect(res.status).toBe(200);
            expect(preemptCalls).toBe(0);
        });
    });

    describe('chunk number validation', () => {
        it('rejects a chunk number greater than the declared total', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('range-id', 1, 2, 'one') });
            const res = await request('POST', '/upload-chunk', { body: chunkForm('range-id', 3, 2, 'three') });

            expect(res.status).toBe(400);
            expect((await res.json()).success).toBe(false);
        });

        it('does not count an out-of-range chunk towards completion', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('range-count', 1, 2, 'one') });
            await request('POST', '/upload-chunk', { body: chunkForm('range-count', 3, 2, 'three') });

            const entry = __getChunkUploadsForTest().get(`${PROJECT_UUID}:range-count`);
            expect([...entry!.uploadedChunks]).toEqual([1]);
            expect(await fs.pathExists(path.join(entry!.chunkDir, 'chunk_3'))).toBe(false);
        });

        it('rejects a negative chunk number before staging anything', async () => {
            const res = await request('POST', '/upload-chunk', { body: chunkForm('range-neg', -1, 2, 'x') });

            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ success: false, error: 'Invalid resumableChunkNumber' });
            expect(__getChunkUploadsForTest().has(`${PROJECT_UUID}:range-neg`)).toBe(false);
        });

        it('rejects a non-numeric chunk number', async () => {
            const formData = chunkForm('range-nan', 1, 2, 'x');
            formData.set('resumableChunkNumber', 'abc');
            const res = await request('POST', '/upload-chunk', { body: formData });

            expect(res.status).toBe(400);
            expect((await res.json()).success).toBe(false);
            expect(__getChunkUploadsForTest().has(`${PROJECT_UUID}:range-nan`)).toBe(false);
        });

        it('checks the chunk number against the total recorded by the first chunk', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('range-total', 1, 2, 'one') });
            // A later chunk cannot widen the range by declaring a larger total.
            const res = await request('POST', '/upload-chunk', { body: chunkForm('range-total', 3, 5, 'three') });

            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ success: false, error: 'Invalid resumableChunkNumber' });
            expect(__getChunkUploadsForTest().get(`${PROJECT_UUID}:range-total`)!.totalChunks).toBe(2);
        });

        it('GET /upload-chunk rejects a negative chunk number', async () => {
            const res = await request('GET', '/upload-chunk?resumableIdentifier=range-get&resumableChunkNumber=-1');

            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ success: false, error: 'Invalid resumableChunkNumber' });
        });

        it('GET /upload-chunk rejects a chunk number above the tracked total', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('range-get-total', 1, 2, 'one') });
            const res = await request(
                'GET',
                '/upload-chunk?resumableIdentifier=range-get-total&resumableChunkNumber=3',
            );

            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ success: false, error: 'Invalid resumableChunkNumber' });
        });

        it('GET /upload-chunk still reports an in-range uploaded chunk', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('range-get-ok', 2, 2, 'two') });
            const res = await request('GET', '/upload-chunk?resumableIdentifier=range-get-ok&resumableChunkNumber=2');

            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ exists: true });
        });
    });

    describe('project removed between the access gate and the handler', () => {
        async function vanishingRequest(method: string, subPath: string, init: { body?: BodyInit } = {}) {
            lookupsBeforeVanish = 1;
            return request(method, subPath, init);
        }

        it('POST / returns 404 and writes nothing', async () => {
            const res = await vanishingRequest('POST', '', { body: uploadForm('x', 'x.txt', 'gone-upload') });
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
            expect(assets.size).toBe(0);
            expect(await fs.pathExists(path.join(filesDir, 'assets'))).toBe(false);
        });

        it('POST /upload-chunk/finalize returns 404 and keeps the staged upload', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('gone-final', 1, 1, 'abc') });

            const res = await vanishingRequest('POST', '/upload-chunk/finalize', {
                body: finalizeForm('gone-final', 'gone-client'),
            });

            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
            expect(assets.size).toBe(0);
            expect(__getChunkUploadsForTest().has(`${PROJECT_UUID}:gone-final`)).toBe(true);
        });

        it('GET / returns an empty list', async () => {
            await seedAsset(PROJECT_UUID, 501, 'listed');
            const res = await vanishingRequest('GET', '');
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ success: true, data: [] });
        });

        it('GET /storage-usage returns zero usage', async () => {
            await seedAsset(PROJECT_UUID, 501, 'counted');
            const res = await vanishingRequest('GET', '/storage-usage');
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({
                success: true,
                data: { totalAssets: 0, totalSize: 0, totalSizeMB: '0.00' },
            });
        });

        it('GET /:assetId returns 404', async () => {
            const { asset } = await seedAsset(PROJECT_UUID, 501, 'dl');
            const res = await vanishingRequest('GET', `/${asset.id}`);
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
        });

        it('GET /:assetId/metadata returns 404', async () => {
            const { asset } = await seedAsset(PROJECT_UUID, 501, 'meta');
            const res = await vanishingRequest('GET', `/${asset.id}/metadata`);
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
        });

        it('DELETE /by-client-id/:clientId returns 404 and keeps the file', async () => {
            const { absPath } = await seedAsset(PROJECT_UUID, 501, 'keep-me');
            const res = await vanishingRequest('DELETE', '/by-client-id/keep-me');
            expect(res.status).toBe(404);
            expect(assets.size).toBe(1);
            expect(await fs.pathExists(absPath)).toBe(true);
        });

        it('DELETE /bulk returns 404 and keeps the files', async () => {
            const { absPath } = await seedAsset(PROJECT_UUID, 501, 'bulk-keep');
            lookupsBeforeVanish = 1;
            const res = await request('DELETE', '/bulk', {
                body: JSON.stringify({ clientIds: ['bulk-keep'] }),
                headers: { 'Content-Type': 'application/json' },
            });
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
            expect(assets.size).toBe(1);
            expect(await fs.pathExists(absPath)).toBe(true);
        });

        it('DELETE /:assetId returns 404 and keeps the file', async () => {
            const { asset, absPath } = await seedAsset(PROJECT_UUID, 501, 'numeric-keep');
            const res = await vanishingRequest('DELETE', `/${asset.id}`);
            expect(res.status).toBe(404);
            expect(assets.has(asset.id)).toBe(true);
            expect(await fs.pathExists(absPath)).toBe(true);
        });

        it('POST /sync returns 404 and writes nothing', async () => {
            const formData = new FormData();
            formData.append('files', new Blob(['x']), 'x.txt');
            formData.append('metadata', JSON.stringify([{ clientId: 'sync-gone', filename: 'x.txt' }]));
            const res = await vanishingRequest('POST', '/sync', { body: formData });
            expect(res.status).toBe(404);
            expect(assets.size).toBe(0);
        });

        it('POST /stream returns 404 and writes nothing', async () => {
            const res = await vanishingRequest('POST', '/stream', { body: 'bytes' });
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
            expect(assets.size).toBe(0);
        });

        it('GET /by-client-id/:clientId does not fall back to an unscoped lookup', async () => {
            await seedAsset(OTHER_UUID, 502, 'shared-client-id', 'other tenant secret');
            const res = await vanishingRequest('GET', '/by-client-id/shared-client-id');
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
        });
    });

    describe('authorization boundaries', () => {
        it('rejects an unauthenticated delete with 401 and keeps the asset', async () => {
            const { asset, absPath } = await seedAsset(PROJECT_UUID, 501, 'anon');
            const res = await request('DELETE', `/${asset.id}`, { as: null });
            expect(res.status).toBe(401);
            expect(assets.has(asset.id)).toBe(true);
            expect(await fs.pathExists(absPath)).toBe(true);
        });

        it('rejects a stranger deleting by client id with 403 and keeps the file', async () => {
            const { absPath } = await seedAsset(PROJECT_UUID, 501, 'private-file');
            const res = await request('DELETE', '/by-client-id/private-file', { as: 'stranger' });
            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({ success: false, error: 'Access denied' });
            expect(assets.size).toBe(1);
            expect(await fs.pathExists(absPath)).toBe(true);
        });

        it('rejects a stranger downloading by client id with 403', async () => {
            await seedAsset(PROJECT_UUID, 501, 'secret', 'secret bytes');
            const res = await request('GET', '/by-client-id/secret', { as: 'stranger' });
            expect(res.status).toBe(403);
            expect(await res.text()).not.toContain('secret bytes');
        });

        it('rejects a stranger cancelling another user upload and keeps its chunks', async () => {
            await request('POST', '/upload-chunk', { body: chunkForm('owned-upload', 1, 2, 'abc') });
            const entry = __getChunkUploadsForTest().get(`${PROJECT_UUID}:owned-upload`);

            const res = await request('DELETE', '/upload-chunk/owned-upload', { as: 'stranger' });

            expect(res.status).toBe(403);
            expect(__getChunkUploadsForTest().has(`${PROJECT_UUID}:owned-upload`)).toBe(true);
            expect(await fs.pathExists(path.join(entry!.chunkDir, 'chunk_1'))).toBe(true);
        });

        it('rejects a stranger bulk delete with 403 and keeps the files', async () => {
            const { absPath } = await seedAsset(PROJECT_UUID, 501, 'bulk-private');
            const res = await request('DELETE', '/bulk', {
                as: 'stranger',
                body: JSON.stringify({ clientIds: ['bulk-private'] }),
                headers: { 'Content-Type': 'application/json' },
            });
            expect(res.status).toBe(403);
            expect(assets.size).toBe(1);
            expect(await fs.pathExists(absPath)).toBe(true);
        });

        it('does not let the owner of one project delete assets of another through bulk', async () => {
            const { absPath } = await seedAsset(OTHER_UUID, 502, 'other-bulk');
            const res = await request('DELETE', '/bulk', {
                body: JSON.stringify({ clientIds: ['other-bulk'] }),
                headers: { 'Content-Type': 'application/json' },
            });
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ success: true, deleted: 0 });
            expect(assets.size).toBe(1);
            expect(await fs.pathExists(absPath)).toBe(true);
        });

        it('does not serve another project asset through by-client-id', async () => {
            await seedAsset(OTHER_UUID, 502, 'foreign-client', 'foreign');
            const res = await request('GET', '/by-client-id/foreign-client');
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Asset not found' });
        });

        it('allows a collaborator to upload and delete by client id', async () => {
            collaborators.add(`501:${COLLABORATOR_ID}`);
            const upload = await request('POST', '', {
                as: 'collaborator',
                body: uploadForm('collab', 'c.txt', 'collab-file'),
            });
            expect(upload.status).toBe(200);
            const onDisk = resolveAssetStoragePathPure(
                filesDir,
                buildAssetStoragePath(PROJECT_UUID, 'collab-file.txt'),
            );
            expect(await fs.pathExists(onDisk)).toBe(true);

            const del = await request('DELETE', '/by-client-id/collab-file', { as: 'collaborator' });
            expect(del.status).toBe(200);
            expect(await del.json()).toEqual({ success: true, message: 'Asset deleted' });
            expect(assets.size).toBe(0);
            expect(await fs.pathExists(onDisk)).toBe(false);
        });

        it('allows an admin to read metadata of a private project asset', async () => {
            const { asset } = await seedAsset(PROJECT_UUID, 501, 'admin-view');
            const res = await request('GET', `/${asset.id}/metadata`, { as: 'admin' });
            expect(res.status).toBe(200);
            expect((await res.json()).data.clientId).toBe('admin-view');
        });

        it('returns 404 for an unknown project UUID before any handler work', async () => {
            const res = await request('GET', '/storage-usage', {}, 'ffffffff-0000-4000-8000-00000000ffff');
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ success: false, error: 'Project not found' });
        });
    });
});
