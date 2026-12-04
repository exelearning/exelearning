/**
 * File Manager Routes Tests
 * Tests for folder operations and file organization endpoints
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'bun:test';
import { createTestDb, cleanTestDb, destroyTestDb, seedTestUser, seedTestProject } from '../../test/helpers/test-db';
import type { Kysely } from 'kysely';
import type { Database } from '../db/types';
import * as assetQueries from '../db/queries/assets';
import {
    findProjectByUuid,
    findAssetByClientId,
    updateAsset,
    checkProjectAccess,
    addCollaborator,
} from '../db/queries';
import { createFileManagerRoutes } from './filemanager';
import { createFolderManagerService } from '../services/folder-manager';
import {
    resolveAssetStoragePath as resolveAssetStoragePathPure,
    tryResolveAssetStoragePath as tryResolveAssetStoragePathPure,
} from '../utils/asset-paths';
import * as fs from 'fs-extra';
import * as path from 'path';
import * as os from 'os';
import * as fflate from 'fflate';
import { SignJWT } from 'jose';
import { getJwtSecret } from '../utils/jwt-secret';

const TEST_JWT_SECRET = getJwtSecret();

async function signTestToken(sub: number, roles: string[] = ['ROLE_USER']): Promise<string> {
    const secret = new TextEncoder().encode(TEST_JWT_SECRET);
    return new SignJWT({ sub: String(sub), email: `u${sub}@test.local`, roles })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(secret);
}

describe('File Manager Routes', () => {
    let db: Kysely<Database>;
    let testUserId: number;
    let testProjectId: number;
    let testProjectUuid: string;
    let tempDir: string;
    let app: ReturnType<typeof createFileManagerRoutes>;
    let ownerToken: string;

    /** Inject the owner JWT into every request unless one is already supplied. */
    async function handle(req: Request): Promise<Response> {
        if (req.headers.has('authorization')) {
            return app.handle(req);
        }
        const headerObj: Record<string, string> = {};
        req.headers.forEach((v, k) => {
            headerObj[k] = v;
        });
        headerObj.authorization = `Bearer ${ownerToken}`;
        const init: RequestInit = { method: req.method, headers: headerObj };
        if (req.body !== null) {
            init.body = await req.arrayBuffer();
        }
        return app.handle(new Request(req.url, init));
    }

    beforeAll(async () => {
        db = await createTestDb();
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'filemanager-routes-test-'));
    });

    afterAll(async () => {
        await destroyTestDb(db);
        await fs.remove(tempDir);
    });

    describe('Authentication gate', () => {
        it('GET should return 401 without token', async () => {
            const response = await app.handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager`),
            );
            expect(response.status).toBe(401);
        });

        it('GET should return 403 for a stranger on a private project', async () => {
            const strangerToken = await signTestToken(999999);
            const response = await app.handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager`, {
                    headers: { Authorization: `Bearer ${strangerToken}` },
                }),
            );
            expect(response.status).toBe(403);
        });

        it('GET should allow an admin on a private project owned by someone else', async () => {
            const adminToken = await signTestToken(999998, ['ROLE_USER', 'ROLE_ADMIN']);
            const response = await app.handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager`, {
                    headers: { Authorization: `Bearer ${adminToken}` },
                }),
            );
            expect(response.status).toBe(200);
        });
    });

    beforeEach(async () => {
        await cleanTestDb(db);
        testUserId = await seedTestUser(db);
        testProjectUuid = `test-proj-${Date.now()}`;
        testProjectId = await seedTestProject(db, testUserId, {
            uuid: testProjectUuid,
            title: 'Test Project',
        });

        // Create folder manager with injected dependencies. The storage
        // resolvers are bound to tempDir so stored FILES_DIR-relative paths
        // (and legacy absolute fixtures under tempDir) resolve there.
        const folderManager = createFolderManagerService({
            db,
            queries: assetQueries,
            fs,
            path,
            fflate,
            resolveAssetStoragePath: (storagePath: string) => resolveAssetStoragePathPure(tempDir, storagePath),
            tryResolveAssetStoragePath: (storagePath: string) => tryResolveAssetStoragePathPure(tempDir, storagePath),
        });

        // Create routes with injected dependencies
        app = createFileManagerRoutes({
            db,
            folderManager,
            findProjectByUuid: (database, uuid) => findProjectByUuid(database as any, uuid) as any,
            findAssetByClientId: (database, clientId, projectId) =>
                findAssetByClientId(database as any, clientId, projectId) as any,
            updateAsset: (database, id, data) => updateAsset(database as any, id, data) as any,
            checkProjectAccess: (database, project, userId) =>
                checkProjectAccess(database as any, project as any, userId) as any,
        });

        // Issue a JWT for the seeded test user so the new auth gate lets us through.
        ownerToken = await signTestToken(testUserId);

        // Clean temp project directory
        await fs.remove(path.join(tempDir, 'assets', testProjectUuid));
        await fs.ensureDir(path.join(tempDir, 'assets', testProjectUuid));
    });

    // ============================================================================
    // LIST FOLDER CONTENTS TESTS
    // ============================================================================

    describe('GET /api/projects/:projectId/filemanager', () => {
        it('should return folder contents at root', async () => {
            // Create some assets
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'root.png',
                storage_path: '/root.png',
                folder_path: '',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'nested.png',
                storage_path: '/nested.png',
                folder_path: 'images',
            });

            const response = await handle(new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager`));

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.data.currentPath).toBe('');
            expect(data.data.breadcrumbs).toEqual([]);
            expect(data.data.folders).toContain('images');
            expect(data.data.files.length).toBe(1);
            expect(data.data.files[0].filename).toBe('root.png');
        });

        it('should return folder contents with path query', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'icon.svg',
                storage_path: '/icon.svg',
                folder_path: 'images/icons',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager?path=images`),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.data.currentPath).toBe('images');
            expect(data.data.breadcrumbs).toEqual(['images']);
            expect(data.data.folders).toContain('icons');
        });

        it('should return 404 for non-existent project', async () => {
            const response = await handle(new Request('http://localhost/api/projects/non-existent-uuid/filemanager'));

            expect(response.status).toBe(404);
            const data = await response.json();
            expect(data.success).toBe(false);
        });

        it('should return 400 for invalid path', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager?path=invalid:path`),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
            expect(data.error).toContain('Invalid');
        });
    });

    // ============================================================================
    // FOLDER OPERATIONS TESTS
    // ============================================================================

    describe('POST /api/projects/:projectId/filemanager/folder', () => {
        it('should create a folder', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/folder`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: 'new-folder' }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.path).toBe('new-folder');
        });

        it('should fail for invalid folder name', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/folder`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: 'invalid:folder' }),
                }),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
        });
    });

    describe('DELETE /api/projects/:projectId/filemanager/folder', () => {
        it('should delete a folder and its contents', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: 'delete-me',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/folder`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: 'delete-me' }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.deletedCount).toBe(1);
        });

        it('should fail when trying to delete root (empty path)', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/folder`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: '' }),
                }),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
            // Empty path is treated as "no path provided"
            expect(data.error).toBe('Folder path is required');
        });
    });

    describe('PATCH /api/projects/:projectId/filemanager/folder', () => {
        it('should rename a folder', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: 'old-name',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/folder`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ oldPath: 'old-name', newPath: 'new-name' }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.updatedCount).toBe(1);
        });

        it('should fail if source folder does not exist', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/folder`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ oldPath: 'nonexistent', newPath: 'new' }),
                }),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
        });
    });

    // ============================================================================
    // MOVE OPERATIONS TESTS
    // ============================================================================

    describe('POST /api/projects/:projectId/filemanager/move', () => {
        it('should move files to destination', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'moveme.txt',
                storage_path: '/moveme.txt',
                folder_path: 'source',
                client_id: 'move-client-id',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/move`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        items: [{ type: 'file', clientId: 'move-client-id' }],
                        destination: 'dest',
                    }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.movedCount).toBe(1);
        });

        it('should move folders to destination', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: 'source-folder',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/move`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        items: [{ type: 'folder', path: 'source-folder' }],
                        destination: 'parent',
                    }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
        });

        it('should fail for empty items array', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/move`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        items: [],
                        destination: 'dest',
                    }),
                }),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
        });
    });

    // ============================================================================
    // FILE OPERATIONS TESTS
    // ============================================================================

    describe('POST /api/projects/:projectId/filemanager/duplicate', () => {
        it('should duplicate an asset', async () => {
            // Create source file on disk
            const sourceDir = path.join(tempDir, 'assets', testProjectUuid, 'original');
            await fs.ensureDir(sourceDir);
            await fs.writeFile(path.join(sourceDir, 'test.txt'), 'test content');

            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'test.txt',
                storage_path: path.join(sourceDir, 'test.txt'),
                folder_path: '',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/duplicate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ assetId: asset.id }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.newAsset).toBeDefined();
            expect(data.newAsset.filename).toContain('(copy)');
        });

        it('should fail for non-existent asset', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/duplicate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ assetId: 99999 }),
                }),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
        });
    });

    describe('PATCH /api/projects/:projectId/filemanager/rename', () => {
        it('should rename a file', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'old-name.txt',
                storage_path: '/old-name.txt',
                folder_path: '',
                client_id: 'rename-client-id',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/rename`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        clientId: 'rename-client-id',
                        newFilename: 'new-name.txt',
                    }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.asset.filename).toBe('new-name.txt');
        });

        it('should fail for invalid filename', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: '',
                client_id: 'invalid-rename-id',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/rename`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        clientId: 'invalid-rename-id',
                        newFilename: 'invalid:name.txt',
                    }),
                }),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
            expect(data.error).toContain('Invalid');
        });

        it('should fail for non-existent asset', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/rename`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        clientId: 'nonexistent-id',
                        newFilename: 'new-name.txt',
                    }),
                }),
            );

            expect(response.status).toBe(404);
            const data = await response.json();
            expect(data.success).toBe(false);
        });
    });

    // ============================================================================
    // ZIP EXTRACTION TESTS
    // ============================================================================

    describe('POST /api/projects/:projectId/filemanager/extract-zip', () => {
        it('should extract ZIP contents', async () => {
            // Create a ZIP file
            const zipContent: Record<string, Uint8Array> = {
                'index.html': new TextEncoder().encode('<html></html>'),
                'css/style.css': new TextEncoder().encode('body {}'),
            };
            const zipped = fflate.zipSync(zipContent);

            // Save ZIP to disk
            const zipPath = path.join(tempDir, 'assets', testProjectUuid, 'website.zip');
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, Buffer.from(zipped));

            // Create ZIP asset record
            const zipAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'website.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/extract-zip`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        assetId: zipAsset.id,
                        targetFolder: 'extracted',
                    }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.extractedCount).toBe(2);
            expect(data.folders).toContain('extracted/css');
        });

        it('should fail for non-ZIP asset', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'image.png',
                storage_path: '/image.png',
                folder_path: '',
                mime_type: 'image/png',
            });

            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/extract-zip`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        assetId: asset.id,
                        targetFolder: 'extracted',
                    }),
                }),
            );

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
            expect(data.error).toContain('ZIP');
        });
    });

    // ============================================================================
    // VALIDATION HELPERS TESTS
    // ============================================================================

    describe('POST /api/projects/:projectId/filemanager/validate-name', () => {
        it('should validate a valid name', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/validate-name`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: 'valid-name' }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.isValid).toBe(true);
            expect(data.sanitized).toBe('valid-name');
        });

        it('should sanitize an invalid name', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/validate-name`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: 'invalid:name' }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.isValid).toBe(false);
            expect(data.sanitized).toBe('invalid_name');
        });
    });

    describe('POST /api/projects/:projectId/filemanager/validate-path', () => {
        it('should validate a valid path', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/validate-path`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: 'valid/path/here' }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.isValid).toBe(true);
        });

        it('should reject an invalid path', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager/validate-path`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: 'invalid/path:here' }),
                }),
            );

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.isValid).toBe(false);
        });
    });

    // ============================================================================
    // ADDITIONAL COVERAGE: input validation, path traversal, failures, authz
    // ============================================================================

    /** Send a JSON request (owner token injected by `handle`). */
    function jsonRequest(method: string, subPath: string, body: unknown): Request {
        return new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager${subPath}`, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    }

    async function countProjectAssets(): Promise<number> {
        const rows = await db.selectFrom('assets').select('id').where('project_id', '=', testProjectId).execute();
        return rows.length;
    }

    describe('input validation and path traversal', () => {
        it('POST /folder rejects an empty path with 400', async () => {
            const response = await handle(jsonRequest('POST', '/folder', { path: '' }));
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ success: false, error: 'Folder path is required' });
        });

        it('POST /folder rejects a parent-directory traversal path', async () => {
            const response = await handle(jsonRequest('POST', '/folder', { path: '../outside' }));
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ success: false, error: 'Invalid folder path' });
        });

        it('GET rejects a traversal path in the query string', async () => {
            const response = await handle(
                new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager?path=images/../..`),
            );
            expect(response.status).toBe(400);
            expect((await response.json()).error).toBe('Invalid folder path');
        });

        it('DELETE /folder rejects a traversal path and deletes nothing', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'keep.txt',
                storage_path: '/keep.txt',
                folder_path: 'keep',
            });

            const response = await handle(jsonRequest('DELETE', '/folder', { path: '../keep' }));

            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ success: false, error: 'Invalid folder path' });
            expect(await countProjectAssets()).toBe(1);
        });

        it('PATCH /folder requires both oldPath and newPath', async () => {
            const missingOld = await handle(jsonRequest('PATCH', '/folder', { oldPath: '', newPath: 'b' }));
            expect(missingOld.status).toBe(400);
            expect(await missingOld.json()).toEqual({
                success: false,
                error: 'Both oldPath and newPath are required',
            });

            const missingNew = await handle(jsonRequest('PATCH', '/folder', { oldPath: 'a', newPath: '' }));
            expect(missingNew.status).toBe(400);
            expect((await missingNew.json()).error).toBe('Both oldPath and newPath are required');
        });

        it('PATCH /folder rejects a traversal target and leaves assets in place', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.txt',
                storage_path: '/a.txt',
                folder_path: 'src',
            });

            const response = await handle(jsonRequest('PATCH', '/folder', { oldPath: 'src', newPath: '../dst' }));

            expect(response.status).toBe(400);
            expect((await response.json()).error).toBe('Invalid folder path');
            const rows = await db.selectFrom('assets').select('folder_path').execute();
            expect(rows.map(r => r.folder_path)).toEqual(['src']);
        });

        it('POST /move rejects a traversal destination and leaves the file in place', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'm.txt',
                storage_path: '/m.txt',
                folder_path: 'here',
                client_id: 'move-traversal-id',
            });

            const response = await handle(
                jsonRequest('POST', '/move', {
                    items: [{ type: 'file', clientId: 'move-traversal-id' }],
                    destination: '../../etc',
                }),
            );

            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ success: false, error: 'Invalid destination path' });
            const asset = await findAssetByClientId(db, 'move-traversal-id', testProjectId);
            expect(asset?.folder_path).toBe('here');
        });

        it('POST /move rejects a body without items through schema validation', async () => {
            const response = await handle(jsonRequest('POST', '/move', { destination: 'x' }));
            expect(response.status).toBe(422);
        });

        it('POST /duplicate rejects assetId 0 with 400', async () => {
            const response = await handle(jsonRequest('POST', '/duplicate', { assetId: 0 }));
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ success: false, error: 'Asset ID is required' });
        });

        it('PATCH /rename requires clientId and newFilename', async () => {
            const response = await handle(jsonRequest('PATCH', '/rename', { clientId: '', newFilename: 'x.txt' }));
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({
                success: false,
                error: 'Client ID and new filename are required',
            });
        });

        it('PATCH /rename rejects a filename containing a path separator', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'orig.txt',
                storage_path: '/orig.txt',
                folder_path: '',
                client_id: 'rename-sep-id',
            });

            const response = await handle(
                jsonRequest('PATCH', '/rename', { clientId: 'rename-sep-id', newFilename: '../evil.txt' }),
            );

            expect(response.status).toBe(400);
            expect((await response.json()).error).toBe('Invalid filename');
            expect((await assetQueries.findAssetById(db, asset.id))?.filename).toBe('orig.txt');
        });

        it('POST /extract-zip rejects assetId 0 with 400', async () => {
            const response = await handle(jsonRequest('POST', '/extract-zip', { assetId: 0, targetFolder: 'x' }));
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ success: false, error: 'Asset ID is required' });
        });

        it('POST /validate-name sanitizes a traversal name instead of accepting it', async () => {
            const response = await handle(jsonRequest('POST', '/validate-name', { name: '..' }));
            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.isValid).toBe(false);
            expect(data.sanitized).not.toContain('..');
        });
    });

    describe('PATCH /rename storage failure', () => {
        it('returns 500 when the asset update yields no row', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'stay.txt',
                storage_path: '/stay.txt',
                folder_path: '',
                client_id: 'rename-fail-id',
            });
            const updateCalls: Array<{ id: number; data: unknown }> = [];
            app = createFileManagerRoutes({
                db,
                findProjectByUuid: (database, uuid) => findProjectByUuid(database as any, uuid) as any,
                findAssetByClientId: (database, clientId, projectId) =>
                    findAssetByClientId(database as any, clientId, projectId) as any,
                updateAsset: async (_database, id, data) => {
                    updateCalls.push({ id, data });
                    return undefined;
                },
                checkProjectAccess: (database, project, userId) =>
                    checkProjectAccess(database as any, project as any, userId) as any,
            });

            const response = await handle(
                jsonRequest('PATCH', '/rename', { clientId: 'rename-fail-id', newFilename: 'renamed.txt' }),
            );

            expect(response.status).toBe(500);
            expect(await response.json()).toEqual({ success: false, error: 'Failed to update asset' });
            expect(updateCalls).toHaveLength(1);
            expect(updateCalls[0].data).toEqual({ filename: 'renamed.txt' });
        });
    });

    describe('project removed between the access gate and the handler', () => {
        /**
         * The access gate and the handler each resolve the project. A project
         * deleted between both lookups must yield 404 from the handler, not a crash.
         */
        function useVanishingProjectApp(): { calls: () => number } {
            let calls = 0;
            app = createFileManagerRoutes({
                db,
                findProjectByUuid: async (database, uuid) => {
                    calls += 1;
                    return calls === 1 ? ((await findProjectByUuid(database as any, uuid)) as any) : undefined;
                },
                findAssetByClientId: (database, clientId, projectId) =>
                    findAssetByClientId(database as any, clientId, projectId) as any,
                updateAsset: (database, id, data) => updateAsset(database as any, id, data) as any,
                checkProjectAccess: (database, project, userId) =>
                    checkProjectAccess(database as any, project as any, userId) as any,
            });
            return { calls: () => calls };
        }

        const cases: Array<[string, string, unknown]> = [
            ['POST', '/folder', { path: 'a' }],
            ['DELETE', '/folder', { path: 'a' }],
            ['PATCH', '/folder', { oldPath: 'a', newPath: 'b' }],
            ['POST', '/move', { items: [{ type: 'folder', path: 'a' }], destination: 'b' }],
            ['POST', '/duplicate', { assetId: 1 }],
            ['PATCH', '/rename', { clientId: 'c', newFilename: 'n.txt' }],
            ['POST', '/extract-zip', { assetId: 1 }],
        ];

        for (const [method, subPath, body] of cases) {
            it(`${method} ${subPath} returns 404 when the project disappears`, async () => {
                const tracker = useVanishingProjectApp();
                const response = await handle(jsonRequest(method, subPath, body));
                expect(response.status).toBe(404);
                expect(await response.json()).toEqual({ success: false, error: 'Project not found' });
                expect(tracker.calls()).toBe(2);
            });
        }

        it('GET / returns 404 when the project disappears', async () => {
            const tracker = useVanishingProjectApp();
            const response = await handle(new Request(`http://localhost/api/projects/${testProjectUuid}/filemanager`));
            expect(response.status).toBe(404);
            expect(await response.json()).toEqual({ success: false, error: 'Project not found' });
            expect(tracker.calls()).toBe(2);
        });
    });

    describe('authorization boundaries', () => {
        it('rejects a numeric project id with 404 before reaching the handler', async () => {
            const response = await handle(new Request(`http://localhost/api/projects/${testProjectId}/filemanager`));
            expect(response.status).toBe(404);
            expect(await response.json()).toEqual({ success: false, error: 'Project not found' });
        });

        it('returns 401 for a mutation without a token and leaves assets untouched', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'f.txt',
                storage_path: '/f.txt',
                folder_path: 'guarded',
            });
            const response = await app.handle(jsonRequest('DELETE', '/folder', { path: 'guarded' }));
            expect(response.status).toBe(401);
            expect(await countProjectAssets()).toBe(1);
        });

        it('returns 403 when a stranger deletes a folder in a private project and keeps the assets', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'f.txt',
                storage_path: '/f.txt',
                folder_path: 'guarded',
            });
            const strangerId = await seedTestUser(db, { email: 'stranger@test.local', user_id: 'stranger' });
            const req = jsonRequest('DELETE', '/folder', { path: 'guarded' });
            req.headers.set('authorization', `Bearer ${await signTestToken(strangerId)}`);

            const response = await handle(req);

            expect(response.status).toBe(403);
            expect(await response.json()).toEqual({ success: false, error: 'Access denied' });
            expect(await countProjectAssets()).toBe(1);
        });

        it('returns 403 when a stranger renames a file in a private project', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'orig.txt',
                storage_path: '/orig.txt',
                folder_path: '',
                client_id: 'stranger-rename-id',
            });
            const strangerId = await seedTestUser(db, { email: 'stranger2@test.local', user_id: 'stranger2' });
            const req = jsonRequest('PATCH', '/rename', { clientId: 'stranger-rename-id', newFilename: 'x.txt' });
            req.headers.set('authorization', `Bearer ${await signTestToken(strangerId)}`);

            const response = await handle(req);

            expect(response.status).toBe(403);
            expect((await assetQueries.findAssetById(db, asset.id))?.filename).toBe('orig.txt');
        });

        it('allows a collaborator to rename a folder', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'f.txt',
                storage_path: '/f.txt',
                folder_path: 'shared',
            });
            const collaboratorId = await seedTestUser(db, { email: 'collab@test.local', user_id: 'collab' });
            await addCollaborator(db, testProjectId, collaboratorId);
            const req = jsonRequest('PATCH', '/folder', { oldPath: 'shared', newPath: 'renamed' });
            req.headers.set('authorization', `Bearer ${await signTestToken(collaboratorId)}`);

            const response = await handle(req);

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ success: true, updatedCount: 1 });
            const rows = await db.selectFrom('assets').select('folder_path').execute();
            expect(rows.map(r => r.folder_path)).toEqual(['renamed']);
        });

        it('returns 403 for the validation helpers when the caller has no project access', async () => {
            const strangerId = await seedTestUser(db, { email: 'stranger3@test.local', user_id: 'stranger3' });
            const req = jsonRequest('POST', '/validate-name', { name: 'ok' });
            req.headers.set('authorization', `Bearer ${await signTestToken(strangerId)}`);

            const response = await handle(req);

            expect(response.status).toBe(403);
        });
    });
});
