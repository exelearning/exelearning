/**
 * Tests for Folder Manager Service
 * Uses real in-memory SQLite database with dependency injection
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'bun:test';
import { createTestDb, cleanTestDb, destroyTestDb, seedTestUser, seedTestProject } from '../../test/helpers/test-db';
import type { Kysely } from 'kysely';
import type { Database } from '../db/types';
import * as assetQueries from '../db/queries/assets';
import { createFolderManagerService, type FolderManagerService } from './folder-manager';
import {
    getAssetShard,
    resolveAssetStoragePath as resolveAssetStoragePathPure,
    tryResolveAssetStoragePath as tryResolveAssetStoragePathPure,
} from '../utils/asset-paths';
import * as fs from 'fs-extra';
import * as path from 'path';
import * as fflate from 'fflate';
import * as os from 'os';
import { randomBytes } from 'crypto';

describe('Folder Manager Service', () => {
    let db: Kysely<Database>;
    let service: FolderManagerService;
    let testUserId: number;
    let testProjectId: number;
    let testProjectUuid: string;
    let tempDir: string;

    beforeAll(async () => {
        db = await createTestDb();
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folder-manager-test-'));
    });

    afterAll(async () => {
        await destroyTestDb(db);
        await fs.remove(tempDir);
    });

    beforeEach(async () => {
        await cleanTestDb(db);
        testUserId = await seedTestUser(db);
        testProjectUuid = `test-proj-${Date.now()}`;
        testProjectId = await seedTestProject(db, testUserId, {
            uuid: testProjectUuid,
            title: 'Test Project',
        });

        // Create service with injected dependencies. The storage resolvers are
        // bound to tempDir so stored FILES_DIR-relative paths resolve there.
        service = createFolderManagerService({
            db,
            queries: assetQueries,
            fs,
            path,
            fflate,
            resolveAssetStoragePath: (storagePath: string) => resolveAssetStoragePathPure(tempDir, storagePath),
            tryResolveAssetStoragePath: (storagePath: string) => tryResolveAssetStoragePathPure(tempDir, storagePath),
        });

        // Clean temp project directory
        await fs.remove(path.join(tempDir, 'assets', testProjectUuid));
        await fs.ensureDir(path.join(tempDir, 'assets', testProjectUuid));
    });

    // ============================================================================
    // VALIDATION TESTS
    // ============================================================================

    describe('isValidFolderName', () => {
        it('should accept valid folder names', () => {
            expect(service.isValidFolderName('images')).toBe(true);
            expect(service.isValidFolderName('My Folder')).toBe(true);
            expect(service.isValidFolderName('folder-name')).toBe(true);
            expect(service.isValidFolderName('folder_name')).toBe(true);
            expect(service.isValidFolderName('123')).toBe(true);
            expect(service.isValidFolderName('folder.with.dots')).toBe(true);
        });

        it('should reject empty names', () => {
            expect(service.isValidFolderName('')).toBe(false);
            expect(service.isValidFolderName('   ')).toBe(false);
        });

        it('should reject names with invalid characters', () => {
            expect(service.isValidFolderName('folder/name')).toBe(false);
            expect(service.isValidFolderName('folder\\name')).toBe(false);
            expect(service.isValidFolderName('folder:name')).toBe(false);
            expect(service.isValidFolderName('folder*name')).toBe(false);
            expect(service.isValidFolderName('folder?name')).toBe(false);
            expect(service.isValidFolderName('folder<name')).toBe(false);
            expect(service.isValidFolderName('folder>name')).toBe(false);
            expect(service.isValidFolderName('folder|name')).toBe(false);
            expect(service.isValidFolderName('folder"name')).toBe(false);
        });

        it('should reject names starting with dot or space', () => {
            expect(service.isValidFolderName('.hidden')).toBe(false);
            expect(service.isValidFolderName(' folder')).toBe(false);
        });

        it('should reject names ending with dot or space', () => {
            expect(service.isValidFolderName('folder.')).toBe(false);
            expect(service.isValidFolderName('folder ')).toBe(false);
        });

        it('should reject reserved Windows names', () => {
            expect(service.isValidFolderName('CON')).toBe(false);
            expect(service.isValidFolderName('PRN')).toBe(false);
            expect(service.isValidFolderName('AUX')).toBe(false);
            expect(service.isValidFolderName('NUL')).toBe(false);
            expect(service.isValidFolderName('COM1')).toBe(false);
            expect(service.isValidFolderName('LPT1')).toBe(false);
        });

        it('should reject . and ..', () => {
            expect(service.isValidFolderName('.')).toBe(false);
            expect(service.isValidFolderName('..')).toBe(false);
        });

        it('should reject names longer than 255 characters', () => {
            const longName = 'a'.repeat(256);
            expect(service.isValidFolderName(longName)).toBe(false);
        });
    });

    describe('isValidFolderPath', () => {
        it('should accept empty path (root)', () => {
            expect(service.isValidFolderPath('')).toBe(true);
        });

        it('should accept valid paths', () => {
            expect(service.isValidFolderPath('images')).toBe(true);
            expect(service.isValidFolderPath('images/icons')).toBe(true);
            expect(service.isValidFolderPath('website/assets/css')).toBe(true);
        });

        it('should reject paths with invalid segments', () => {
            expect(service.isValidFolderPath('images/.hidden')).toBe(false);
            expect(service.isValidFolderPath('images/CON')).toBe(false);
            expect(service.isValidFolderPath('images/folder:name')).toBe(false);
        });
    });

    describe('sanitizeFolderName', () => {
        it('should remove invalid characters', () => {
            expect(service.sanitizeFolderName('folder/name')).toBe('folder_name');
            expect(service.sanitizeFolderName('folder:name')).toBe('folder_name');
            expect(service.sanitizeFolderName('folder*name')).toBe('folder_name');
        });

        it('should remove leading dots and spaces', () => {
            expect(service.sanitizeFolderName('.hidden')).toBe('hidden');
            expect(service.sanitizeFolderName('  folder')).toBe('folder');
        });

        it('should remove trailing dots and spaces', () => {
            expect(service.sanitizeFolderName('folder.')).toBe('folder');
            expect(service.sanitizeFolderName('folder  ')).toBe('folder');
        });

        it('should prefix reserved names', () => {
            expect(service.sanitizeFolderName('CON')).toBe('_CON');
            expect(service.sanitizeFolderName('PRN')).toBe('_PRN');
        });

        it('should return "folder" for empty result', () => {
            expect(service.sanitizeFolderName('...')).toBe('folder');
            expect(service.sanitizeFolderName('   ')).toBe('folder');
        });
    });

    // ============================================================================
    // UNICODE SUPPORT TESTS
    // ============================================================================

    describe('unicode folder names', () => {
        it('should accept Japanese folder names', () => {
            expect(service.isValidFolderName('画像')).toBe(true);
            expect(service.isValidFolderName('アイコン')).toBe(true);
            expect(service.isValidFolderName('文書フォルダ')).toBe(true);
        });

        it('should accept Chinese folder names', () => {
            expect(service.isValidFolderName('图片')).toBe(true);
            expect(service.isValidFolderName('文档文件夹')).toBe(true);
        });

        it('should accept Korean folder names', () => {
            expect(service.isValidFolderName('이미지')).toBe(true);
            expect(service.isValidFolderName('문서폴더')).toBe(true);
        });

        it('should accept Arabic folder names', () => {
            expect(service.isValidFolderName('صور')).toBe(true);
            expect(service.isValidFolderName('ملفات')).toBe(true);
        });

        it('should accept Cyrillic folder names', () => {
            expect(service.isValidFolderName('изображения')).toBe(true);
            expect(service.isValidFolderName('документы')).toBe(true);
        });

        it('should accept Greek folder names', () => {
            expect(service.isValidFolderName('εικόνες')).toBe(true);
            expect(service.isValidFolderName('αρχεία')).toBe(true);
        });

        it('should accept accented Latin characters', () => {
            expect(service.isValidFolderName('imágenes')).toBe(true);
            expect(service.isValidFolderName('bibliothèque')).toBe(true);
            expect(service.isValidFolderName('Ärzte')).toBe(true);
            expect(service.isValidFolderName('naïve')).toBe(true);
        });

        it('should accept mixed scripts', () => {
            expect(service.isValidFolderName('My文档')).toBe(true);
            expect(service.isValidFolderName('图片images')).toBe(true);
        });

        it('should validate paths with unicode segments', () => {
            expect(service.isValidFolderPath('画像/アイコン')).toBe(true);
            expect(service.isValidFolderPath('documentos/imágenes')).toBe(true);
            expect(service.isValidFolderPath('ملفات/صور')).toBe(true);
        });

        it('should sanitize unicode names correctly', () => {
            // Unicode names should pass through unchanged (no invalid chars)
            expect(service.sanitizeFolderName('画像')).toBe('画像');
            expect(service.sanitizeFolderName('imágenes')).toBe('imágenes');
            // But should still sanitize invalid chars within unicode names
            expect(service.sanitizeFolderName('画像:test')).toBe('画像_test');
        });
    });

    describe('unicode folder operations', () => {
        it('should create assets in unicode folders', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'photo.jpg',
                storage_path: '/photo.jpg',
                folder_path: '画像/アイコン',
            });

            const contents = await service.getFolderContents(testProjectId, '画像/アイコン');
            expect(contents.files.length).toBe(1);
            expect(contents.files[0].filename).toBe('photo.jpg');
        });

        it('should rename unicode folders', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: '旧フォルダ',
            });

            const result = await service.renameFolder(testProjectId, '旧フォルダ', '新フォルダ');
            expect(result.success).toBe(true);

            const newExists = await service.folderExists(testProjectId, '新フォルダ');
            expect(newExists).toBe(true);
        });

        it('should move assets to unicode folders', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'doc.pdf',
                storage_path: '/doc.pdf',
                folder_path: 'source',
                client_id: 'unicode-move-test',
            });

            const result = await service.moveAssets(
                testProjectId,
                [{ type: 'file', clientId: 'unicode-move-test' }],
                '文档',
            );

            expect(result.success).toBe(true);
            const assets = await assetQueries.findAssetsInFolder(db, testProjectId, '文档');
            expect(assets.length).toBe(1);
        });
    });

    // ============================================================================
    // READING TESTS
    // ============================================================================

    describe('getFolderContents', () => {
        it('should return folder contents', async () => {
            // Create some assets in different folders
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'root.png',
                storage_path: '/root.png',
                folder_path: '',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'image.png',
                storage_path: '/image.png',
                folder_path: 'images',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'style.css',
                storage_path: '/style.css',
                folder_path: 'css',
            });

            const contents = await service.getFolderContents(testProjectId, '');

            expect(contents.currentPath).toBe('');
            expect(contents.breadcrumbs).toEqual([]);
            expect(contents.folders.sort()).toEqual(['css', 'images']);
            expect(contents.files.length).toBe(1);
            expect(contents.files[0].filename).toBe('root.png');
        });

        it('should return breadcrumbs for nested folder', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'icon.svg',
                storage_path: '/icon.svg',
                folder_path: 'website/images/icons',
            });

            const contents = await service.getFolderContents(testProjectId, 'website/images');

            expect(contents.currentPath).toBe('website/images');
            expect(contents.breadcrumbs).toEqual(['website', 'images']);
            expect(contents.folders).toEqual(['icons']);
        });

        it('should return empty for non-existent folder', async () => {
            const contents = await service.getFolderContents(testProjectId, 'nonexistent');

            expect(contents.folders).toEqual([]);
            expect(contents.files).toEqual([]);
        });
    });

    describe('folderExists', () => {
        it('should return true for folder with assets', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: 'docs',
            });

            const exists = await service.folderExists(testProjectId, 'docs');
            expect(exists).toBe(true);
        });

        it('should return true for folder with nested assets', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: 'docs/nested',
            });

            const exists = await service.folderExists(testProjectId, 'docs');
            expect(exists).toBe(true);
        });

        it('should return false for empty folder', async () => {
            const exists = await service.folderExists(testProjectId, 'empty');
            expect(exists).toBe(false);
        });
    });

    // ============================================================================
    // FOLDER OPERATIONS TESTS
    // ============================================================================

    describe('createFolder', () => {
        it('should succeed for valid path', async () => {
            const result = await service.createFolder(testProjectId, 'new-folder');
            expect(result.success).toBe(true);
        });

        it('should fail for invalid path', async () => {
            const result = await service.createFolder(testProjectId, 'invalid/path:name');
            expect(result.success).toBe(false);
            expect(result.error).toBe('Invalid folder path');
        });
    });

    describe('renameFolder', () => {
        it('should rename folder and all its contents', async () => {
            // Create assets in a folder structure
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.png',
                storage_path: '/a.png',
                folder_path: 'old-name',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'b.css',
                storage_path: '/b.css',
                folder_path: 'old-name/css',
            });

            const result = await service.renameFolder(testProjectId, 'old-name', 'new-name');

            expect(result.success).toBe(true);
            expect(result.affectedCount).toBe(2);

            // Verify old folder is empty
            const oldExists = await service.folderExists(testProjectId, 'old-name');
            expect(oldExists).toBe(false);

            // Verify new folder has content
            const newExists = await service.folderExists(testProjectId, 'new-name');
            expect(newExists).toBe(true);
        });

        it('should fail if source folder does not exist', async () => {
            const result = await service.renameFolder(testProjectId, 'nonexistent', 'new');
            expect(result.success).toBe(false);
            expect(result.error).toContain('does not exist');
        });

        it('should fail if destination already exists', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.txt',
                storage_path: '/a.txt',
                folder_path: 'source',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'b.txt',
                storage_path: '/b.txt',
                folder_path: 'dest',
            });

            const result = await service.renameFolder(testProjectId, 'source', 'dest');
            expect(result.success).toBe(false);
            expect(result.error).toContain('already exists');
        });

        it('should return success with 0 count for same path', async () => {
            const result = await service.renameFolder(testProjectId, 'same', 'same');
            expect(result.success).toBe(true);
            expect(result.affectedCount).toBe(0);
        });
    });

    describe('moveFolder', () => {
        it('should move folder to new parent', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'icon.svg',
                storage_path: '/icon.svg',
                folder_path: 'icons',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'parent.txt',
                storage_path: '/parent.txt',
                folder_path: 'images',
            });

            const result = await service.moveFolder(testProjectId, 'icons', 'images');

            expect(result.success).toBe(true);

            // Verify old folder is gone
            const oldExists = await service.folderExists(testProjectId, 'icons');
            expect(oldExists).toBe(false);

            // Verify new location
            const assets = await assetQueries.findAssetsInFolder(db, testProjectId, 'images/icons');
            expect(assets.length).toBe(1);
            expect(assets[0].filename).toBe('icon.svg');
        });

        it('should fail when moving folder into itself', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.txt',
                storage_path: '/a.txt',
                folder_path: 'parent',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'b.txt',
                storage_path: '/b.txt',
                folder_path: 'parent/child',
            });

            const result = await service.moveFolder(testProjectId, 'parent', 'parent/child');
            expect(result.success).toBe(false);
            expect(result.error).toContain('into itself');
        });
    });

    describe('deleteFolder', () => {
        it('should delete folder and all contents', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.png',
                storage_path: '/a.png',
                folder_path: 'delete-me',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'b.css',
                storage_path: '/b.css',
                folder_path: 'delete-me/nested',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'keep.txt',
                storage_path: '/keep.txt',
                folder_path: 'keep-me',
            });

            const result = await service.deleteFolder(testProjectId, 'delete-me');

            expect(result.success).toBe(true);
            expect(result.affectedCount).toBe(2);

            // Verify deleted
            const deleted = await service.folderExists(testProjectId, 'delete-me');
            expect(deleted).toBe(false);

            // Verify other folder untouched
            const kept = await service.folderExists(testProjectId, 'keep-me');
            expect(kept).toBe(true);
        });

        it('should not allow deleting root', async () => {
            const result = await service.deleteFolder(testProjectId, '');
            expect(result.success).toBe(false);
            expect(result.error).toContain('root');
        });
    });

    // ============================================================================
    // FILE OPERATIONS TESTS
    // ============================================================================

    describe('moveAssets', () => {
        it('should move files to destination folder', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'file.txt',
                storage_path: '/file.txt',
                folder_path: 'source',
                client_id: 'client-123',
            });

            const result = await service.moveAssets(
                testProjectId,
                [{ type: 'file', clientId: 'client-123' }],
                'destination',
            );

            expect(result.success).toBe(true);
            expect(result.affectedCount).toBe(1);

            // Verify moved
            const updated = await assetQueries.findAssetById(db, asset.id);
            expect(updated?.folder_path).toBe('destination');
        });

        it('should fail if destination has file with same name', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'conflict.txt',
                storage_path: '/source/conflict.txt',
                folder_path: 'source',
                client_id: 'source-file',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'conflict.txt',
                storage_path: '/dest/conflict.txt',
                folder_path: 'destination',
                client_id: 'dest-file',
            });

            const result = await service.moveAssets(
                testProjectId,
                [{ type: 'file', clientId: 'source-file' }],
                'destination',
            );

            expect(result.success).toBe(false);
            expect(result.error).toContain('already exists');
        });

        it('should move folders', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'icon.svg',
                storage_path: '/icon.svg',
                folder_path: 'icons',
            });

            const result = await service.moveAssets(testProjectId, [{ type: 'folder', path: 'icons' }], 'images');

            expect(result.success).toBe(true);

            // Verify moved
            const assets = await assetQueries.findAssetsInFolder(db, testProjectId, 'images/icons');
            expect(assets.length).toBe(1);
        });
    });

    describe('duplicateAsset', () => {
        it('should create a copy of the asset', async () => {
            // Create source file on disk
            const sourceDir = path.join(tempDir, 'assets', testProjectUuid, 'original');
            await fs.ensureDir(sourceDir);
            await fs.writeFile(path.join(sourceDir, 'test.txt'), 'test content');

            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'test.txt',
                storage_path: path.join(sourceDir, 'test.txt'),
                folder_path: 'docs',
                client_id: 'original-id',
                content_hash: 'abc123',
            });

            const result = await service.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result.success).toBe(true);
            expect(result.newAsset).toBeDefined();
            expect(result.newAsset!.filename).toBe('test (copy).txt');
            expect(result.newAsset!.folder_path).toBe('docs');
            expect(result.newAsset!.client_id).not.toBe('original-id');

            // The stored path is FILES_DIR-relative and sharded, and the copy
            // physically exists at the resolved location.
            const storedPath = result.newAsset!.storage_path;
            expect(path.isAbsolute(storedPath)).toBe(false);
            expect(storedPath.startsWith(`assets/${getAssetShard(testProjectUuid)}/${testProjectUuid}/`)).toBe(true);
            expect(storedPath.endsWith('/test (copy).txt')).toBe(true);
            const resolved = resolveAssetStoragePathPure(tempDir, storedPath);
            expect(await fs.pathExists(resolved)).toBe(true);
            expect(await fs.readFile(resolved, 'utf-8')).toBe('test content');
        });

        it('should increment copy number if copy exists', async () => {
            // Create source files
            const sourceDir = path.join(tempDir, 'assets', testProjectUuid, 'original2');
            await fs.ensureDir(sourceDir);
            await fs.writeFile(path.join(sourceDir, 'doc.txt'), 'content');

            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'doc.txt',
                storage_path: path.join(sourceDir, 'doc.txt'),
                folder_path: 'docs',
                client_id: 'orig-id',
            });

            // Create existing copy
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'doc (copy).txt',
                storage_path: '/copy.txt',
                folder_path: 'docs',
            });

            const result = await service.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result.success).toBe(true);
            expect(result.newAsset!.filename).toBe('doc (copy 2).txt');
        });

        it('should fail for non-existent asset', async () => {
            const result = await service.duplicateAsset(testProjectId, testProjectUuid, 99999);
            expect(result.success).toBe(false);
            expect(result.error).toContain('not found');
        });

        it('should distinguish a database failure from a copy failure and not leave an orphaned copy', async () => {
            const sourceDir = path.join(tempDir, 'assets', testProjectUuid, 'db-fail');
            await fs.ensureDir(sourceDir);
            await fs.writeFile(path.join(sourceDir, 'doc.txt'), 'content');

            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'doc.txt',
                storage_path: path.join(sourceDir, 'doc.txt'),
                folder_path: 'docs',
                client_id: 'db-fail-orig',
            });

            const failingService = createFolderManagerService({
                db,
                queries: {
                    ...assetQueries,
                    createAsset: async () => {
                        throw new Error('SQLITE_BUSY: database is locked');
                    },
                },
                fs,
                path,
                fflate,
                resolveAssetStoragePath: (storagePath: string) => resolveAssetStoragePathPure(tempDir, storagePath),
                tryResolveAssetStoragePath: (storagePath: string) =>
                    tryResolveAssetStoragePathPure(tempDir, storagePath),
            });

            const result = await failingService.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result.success).toBe(false);
            expect(result.error).toContain('asset record');
            expect(result.error).not.toContain('Failed to copy file');

            // The physical copy must not linger as an untracked orphan.
            const projectShardDir = path.join(tempDir, 'assets', getAssetShard(testProjectUuid), testProjectUuid);
            const leftovers = (await fs.pathExists(projectShardDir)) ? await fs.readdir(projectShardDir) : [];
            expect(leftovers.length).toBe(0);
        });
    });

    // ============================================================================
    // ZIP EXTRACTION TESTS
    // ============================================================================

    describe('extractZipAsset', () => {
        it('should extract ZIP contents to target folder', async () => {
            // Create a ZIP file
            const zipContent: Record<string, Uint8Array> = {
                'index.html': new TextEncoder().encode('<html></html>'),
                'css/style.css': new TextEncoder().encode('body {}'),
                'js/app.js': new TextEncoder().encode('console.log("hello")'),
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
                client_id: 'zip-asset-id',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, zipAsset.id, 'mywebsite');

            expect(result.success).toBe(true);
            expect(result.extractedCount).toBe(3);
            expect(result.folders.sort()).toEqual(['mywebsite/css', 'mywebsite/js']);

            // Verify assets were created with correct paths
            const indexAsset = await assetQueries.findAssetByPath(db, testProjectId, 'mywebsite', 'index.html');
            expect(indexAsset).toBeDefined();
            expect(indexAsset!.mime_type).toBe('text/html');

            // Extracted assets are stored with FILES_DIR-relative sharded paths
            // in the nested <clientId>/<filename> layout.
            expect(path.isAbsolute(indexAsset!.storage_path)).toBe(false);
            expect(
                indexAsset!.storage_path.startsWith(`assets/${getAssetShard(testProjectUuid)}/${testProjectUuid}/`),
            ).toBe(true);
            expect(indexAsset!.storage_path.endsWith('/index.html')).toBe(true);
            const resolvedIndex = resolveAssetStoragePathPure(tempDir, indexAsset!.storage_path);
            expect(await fs.readFile(resolvedIndex, 'utf-8')).toBe('<html></html>');

            const cssAsset = await assetQueries.findAssetByPath(db, testProjectId, 'mywebsite/css', 'style.css');
            expect(cssAsset).toBeDefined();
            expect(cssAsset!.mime_type).toBe('text/css');
        });

        it('should assign correct mime types to molecular format files', async () => {
            const zipContent: Record<string, Uint8Array> = {
                'protein.pdb': new TextEncoder().encode('ATOM      1  N   ALA A   1'),
                'ligand.sdf': new TextEncoder().encode('\n\n\n  0  0  0  0  0  0  0  0  0  0999 V2000'),
                'density.cif': new TextEncoder().encode('data_structure'),
                'binary.mmtf': new Uint8Array([0x83, 0xa8]),
            };
            const zipped = fflate.zipSync(zipContent);

            const zipPath = path.join(tempDir, 'assets', testProjectUuid, 'molecules.zip');
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, Buffer.from(zipped));

            const zipAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'molecules.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
                client_id: 'mol-zip-id',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, zipAsset.id, 'mols');

            expect(result.success).toBe(true);
            expect(result.extractedCount).toBe(4);

            const pdbAsset = await assetQueries.findAssetByPath(db, testProjectId, 'mols', 'protein.pdb');
            expect(pdbAsset?.mime_type).toBe('chemical/x-pdb');

            const sdfAsset = await assetQueries.findAssetByPath(db, testProjectId, 'mols', 'ligand.sdf');
            expect(sdfAsset?.mime_type).toBe('chemical/x-mdl-sdfile');

            const cifAsset = await assetQueries.findAssetByPath(db, testProjectId, 'mols', 'density.cif');
            expect(cifAsset?.mime_type).toBe('chemical/x-cif');

            const mmtfAsset = await assetQueries.findAssetByPath(db, testProjectId, 'mols', 'binary.mmtf');
            expect(mmtfAsset?.mime_type).toBe('application/vnd.mmtf');
        });

        it('should skip __MACOSX and hidden files', async () => {
            const zipContent: Record<string, Uint8Array> = {
                'index.html': new TextEncoder().encode('<html></html>'),
                '__MACOSX/._index.html': new TextEncoder().encode('meta'),
                '.DS_Store': new TextEncoder().encode('ds'),
            };
            const zipped = fflate.zipSync(zipContent);

            const zipPath = path.join(tempDir, 'assets', testProjectUuid, 'mac.zip');
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, Buffer.from(zipped));

            const zipAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'mac.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
                client_id: 'mac-zip',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, zipAsset.id, 'extracted');

            expect(result.success).toBe(true);
            expect(result.extractedCount).toBe(1); // Only index.html
        });

        it('should reject a ZIP that exceeds the decompression limits without extracting anything', async () => {
            // Random bytes do not get smaller, so 256 KiB of them can declare 256 MiB, above the 200 MiB
            // entry cap: fflate takes up to 1032 times the compressed size. Nothing large is allocated.
            const zipped = fflate.zipSync({
                'a.bin': randomBytes(256 * 1024),
                'index.html': new TextEncoder().encode('<html></html>'),
            });
            const view = new DataView(zipped.buffer, zipped.byteOffset, zipped.byteLength);
            for (let i = 0; i + 4 <= zipped.length; i++) {
                if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 256 * 1024 * 1024, true);
            }

            const zipPath = path.join(tempDir, 'assets', testProjectUuid, 'bomb.zip');
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, Buffer.from(zipped));
            const zipAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'bomb.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
                client_id: 'bomb-zip',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, zipAsset.id, 'extracted');

            expect(result.success).toBe(false);
            expect(result.error).toContain('too large when decompressed');
            expect(result.extractedCount).toBe(0);
            expect(await assetQueries.findAssetByPath(db, testProjectId, 'extracted', 'index.html')).toBeUndefined();
        });

        it('should report a corrupted ZIP as invalid', async () => {
            const zipPath = path.join(tempDir, 'assets', testProjectUuid, 'corrupted.zip');
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, 'not a zip archive');
            const zipAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'corrupted.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
                client_id: 'corrupted-zip',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, zipAsset.id, 'extracted');

            expect(result.success).toBe(false);
            expect(result.error).toContain('invalid or corrupted archive');
        });

        it('should fail for non-ZIP asset', async () => {
            const pngAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'image.png',
                storage_path: '/image.png',
                folder_path: '',
                mime_type: 'image/png',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, pngAsset.id, 'extracted');

            expect(result.success).toBe(false);
            expect(result.error).toContain('not a ZIP file');
        });

        it('should fail for invalid target folder', async () => {
            const result = await service.extractZipAsset(testProjectId, testProjectUuid, 1, 'invalid:path');

            expect(result.success).toBe(false);
            expect(result.error).toContain('Invalid target folder');
        });

        it('should fail for non-existent asset', async () => {
            const result = await service.extractZipAsset(testProjectId, testProjectUuid, 99999, 'extracted');

            expect(result.success).toBe(false);
            expect(result.error).toContain('not found');
        });

        it('should reject zip slip (path traversal) in zip contents', async () => {
            const evilZipContent: Record<string, Uint8Array> = {
                '../../evil.html': new TextEncoder().encode('<html>evil</html>'),
                '../other_evil.css': new TextEncoder().encode('body { background: red; }'),
            };
            const zipped = fflate.zipSync(evilZipContent);

            const zipPath = path.join(tempDir, 'assets', testProjectUuid, 'evil.zip');
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, Buffer.from(zipped));

            const zipAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'evil.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
                client_id: 'evil-zip',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, zipAsset.id, 'extracted');

            expect(result.success).toBe(false);
            expect(result.error).toContain('Security error: invalid file paths detected');
        });

        it('rejects a decompression-bomb ZIP asset before inflating it (zip-bomb DoS guard)', async () => {
            // 4 MB of zeros compresses to a few KB — a ~1000:1 bomb shape. With a
            // 1 MB per-entry cap the service must refuse it BEFORE inflation, so the
            // declared 4 MB is never materialised in memory or written to disk.
            const bombService = createFolderManagerService({
                db,
                queries: assetQueries,
                fs,
                path,
                fflate,
                resolveAssetStoragePath: (storagePath: string) => resolveAssetStoragePathPure(tempDir, storagePath),
                tryResolveAssetStoragePath: (storagePath: string) =>
                    tryResolveAssetStoragePathPure(tempDir, storagePath),
                zipLimits: { maxEntryBytes: 1 * 1024 * 1024 },
            });

            const zipped = fflate.zipSync({ 'bomb.bin': new Uint8Array(4 * 1024 * 1024) }, { level: 6 });
            // Sanity: the crafted archive is tiny on disk (the DoS vector).
            expect(zipped.length).toBeLessThan(64 * 1024);

            const zipPath = path.join(tempDir, 'assets', testProjectUuid, 'bomb.zip');
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, Buffer.from(zipped));

            const zipAsset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'bomb.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
                client_id: 'bomb-zip',
            });

            const result = await bombService.extractZipAsset(testProjectId, testProjectUuid, zipAsset.id, 'extracted');

            expect(result.success).toBe(false);
            expect(result.error).toMatch(/too large when decompressed/);
            expect(result.extractedCount).toBe(0);

            // The bomb must NOT have been written as an extracted asset.
            const extracted = await assetQueries.findAssetByPath(db, testProjectId, 'extracted', 'bomb.bin');
            expect(extracted).toBeFalsy();
        });
    });

    // ============================================================================
    // ERROR PATHS, UNSAFE INPUT AND PARTIAL FAILURES
    // ============================================================================

    describe('error paths and edge cases', () => {
        function serviceWith(overrides: Partial<Parameters<typeof createFolderManagerService>[0]> = {}) {
            return createFolderManagerService({
                db,
                queries: assetQueries,
                fs,
                path,
                fflate,
                resolveAssetStoragePath: (storagePath: string) => resolveAssetStoragePathPure(tempDir, storagePath),
                tryResolveAssetStoragePath: (storagePath: string) =>
                    tryResolveAssetStoragePathPure(tempDir, storagePath),
                ...overrides,
            });
        }

        async function seedOtherProject(): Promise<number> {
            return seedTestProject(db, testUserId, { uuid: `other-proj-${Date.now()}`, title: 'Other' });
        }

        let zipCounter = 0;
        async function seedZipAsset(
            entries: Record<string, Uint8Array>,
            overrides: Record<string, unknown> = {},
        ): Promise<{ id: number; zipPath: string }> {
            zipCounter++;
            const zipPath = path.join(tempDir, 'assets', testProjectUuid, `edge-${zipCounter}.zip`);
            await fs.ensureDir(path.dirname(zipPath));
            await fs.writeFile(zipPath, Buffer.from(fflate.zipSync(entries)));
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'archive.zip',
                storage_path: zipPath,
                folder_path: '',
                mime_type: 'application/zip',
                ...overrides,
            });
            return { id: asset.id, zipPath };
        }

        const text = (value: string) => new TextEncoder().encode(value);

        it('sanitizeFolderName truncates names longer than 255 characters', () => {
            const sanitized = service.sanitizeFolderName('b'.repeat(300));
            expect(sanitized).toBe('b'.repeat(255));
            expect(service.isValidFolderName(sanitized)).toBe(true);
        });

        it('sanitizeFolderName strips control characters that isValidFolderName rejects', () => {
            expect(service.isValidFolderName('a\u0001b')).toBe(false);
            expect(service.sanitizeFolderName('a\u0001b\u001fc')).toBe('abc');
        });

        it('renameFolder rejects invalid source or destination paths without touching rows', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.txt',
                storage_path: '/a.txt',
                folder_path: 'src',
            });

            expect(await service.renameFolder(testProjectId, 'src', '../escape')).toEqual({
                success: false,
                error: 'Invalid folder path',
            });
            expect(await service.renameFolder(testProjectId, 'bad|name', 'dest')).toEqual({
                success: false,
                error: 'Invalid folder path',
            });
            expect((await assetQueries.findAssetById(db, asset.id))!.folder_path).toBe('src');
        });

        it('moveFolder rejects invalid paths', async () => {
            const result = await service.moveFolder(testProjectId, 'ok', 'a/../b');
            expect(result).toEqual({ success: false, error: 'Invalid folder path' });
        });

        it('moveFolder fails when the source folder is empty or missing', async () => {
            const result = await service.moveFolder(testProjectId, 'ghost', 'images');
            expect(result.success).toBe(false);
            expect(result.error).toContain('does not exist');
        });

        it('moveFolder to the root moves a nested folder up one level', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'deep.txt',
                storage_path: '/deep.txt',
                folder_path: 'a/b',
            });

            const result = await service.moveFolder(testProjectId, 'a/b', '');

            expect(result).toEqual({ success: true, affectedCount: 1 });
            const moved = await assetQueries.findAssetsInFolder(db, testProjectId, 'b');
            expect(moved.map(a => a.filename)).toEqual(['deep.txt']);
        });

        it('moveFolder refuses to merge into an existing folder of the same name at the destination', async () => {
            const moving = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'one.txt',
                storage_path: '/one.txt',
                folder_path: 'icons',
            });
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'two.txt',
                storage_path: '/two.txt',
                folder_path: 'images/icons',
            });

            const result = await service.moveFolder(testProjectId, 'icons', 'images');

            expect(result.success).toBe(false);
            expect(result.error).toContain('already exists at destination');
            expect((await assetQueries.findAssetById(db, moving.id))!.folder_path).toBe('icons');
        });

        it('deleteFolder rejects invalid paths and deletes nothing', async () => {
            await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.txt',
                storage_path: '/a.txt',
                folder_path: 'keep',
            });

            const result = await service.deleteFolder(testProjectId, 'keep/..');

            expect(result).toEqual({ success: false, error: 'Invalid folder path' });
            expect(await service.folderExists(testProjectId, 'keep')).toBe(true);
        });

        it('moveAssets rejects an invalid destination before moving anything', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'a.txt',
                storage_path: '/a.txt',
                folder_path: 'src',
                client_id: 'mv-invalid',
            });

            const result = await service.moveAssets(testProjectId, [{ type: 'file', clientId: 'mv-invalid' }], 'x/CON');

            expect(result).toEqual({ success: false, error: 'Invalid destination path' });
            expect((await assetQueries.findAssetById(db, asset.id))!.folder_path).toBe('src');
        });

        it('moveAssets ignores unknown client ids and malformed items', async () => {
            const result = await service.moveAssets(
                testProjectId,
                [{ type: 'file', clientId: 'does-not-exist' }, { type: 'file' }, { type: 'folder' }],
                'dest',
            );
            expect(result).toEqual({ success: true, affectedCount: 0 });
        });

        it('moveAssets does not treat an asset as conflicting with itself', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'same.txt',
                storage_path: '/same.txt',
                folder_path: 'here',
                client_id: 'self-move',
            });

            const result = await service.moveAssets(testProjectId, [{ type: 'file', clientId: 'self-move' }], 'here');

            expect(result).toEqual({ success: true, affectedCount: 1 });
            expect((await assetQueries.findAssetById(db, asset.id))!.folder_path).toBe('here');
        });

        it('moveAssets returns the folder error and keeps items moved before it (non-atomic batch)', async () => {
            const file = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'first.txt',
                storage_path: '/first.txt',
                folder_path: 'src',
                client_id: 'batch-first',
            });

            const result = await service.moveAssets(
                testProjectId,
                [
                    { type: 'file', clientId: 'batch-first' },
                    { type: 'folder', path: 'missing-folder' },
                ],
                'dest',
            );

            expect(result.success).toBe(false);
            expect(result.error).toContain('does not exist');
            // Earlier items in the batch are not rolled back.
            expect((await assetQueries.findAssetById(db, file.id))!.folder_path).toBe('dest');
        });

        it('duplicateAsset refuses an asset from another project', async () => {
            const otherProjectId = await seedOtherProject();
            const foreign = await assetQueries.createAsset(db, {
                project_id: otherProjectId,
                filename: 'secret.txt',
                storage_path: '/secret.txt',
                folder_path: '',
            });

            const result = await service.duplicateAsset(testProjectId, testProjectUuid, foreign.id);

            expect(result).toEqual({ success: false, error: 'Asset does not belong to this project' });
            expect(await assetQueries.findAssetByPath(db, testProjectId, '', 'secret (copy).txt')).toBeUndefined();
        });

        it('duplicateAsset reports a copy failure when the stored path cannot be resolved', async () => {
            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'outside.txt',
                storage_path: '/etc/outside.txt',
                folder_path: '',
            });

            const result = await service.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result).toEqual({
                success: false,
                error: 'Failed to copy file: source storage path is not resolvable',
            });
            expect(await assetQueries.findAssetByPath(db, testProjectId, '', 'outside (copy).txt')).toBeUndefined();
        });

        it('duplicateAsset reports a copy failure when the source file is missing and creates no row', async () => {
            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'gone.txt',
                storage_path: `assets/${getAssetShard(testProjectUuid)}/${testProjectUuid}/gone-client/gone.txt`,
                folder_path: '',
            });

            const result = await service.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result.success).toBe(false);
            expect(result.error).toStartWith('Failed to copy file:');
            expect(await assetQueries.findAssetByPath(db, testProjectId, '', 'gone (copy).txt')).toBeUndefined();
        });

        it('duplicateAsset rejects an unsafe project uuid without writing outside the assets root', async () => {
            const sourceDir = path.join(tempDir, 'assets', testProjectUuid, 'unsafe-src');
            await fs.ensureDir(sourceDir);
            await fs.writeFile(path.join(sourceDir, 'x.txt'), 'x');
            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'x.txt',
                storage_path: path.join(sourceDir, 'x.txt'),
                folder_path: '',
            });

            const result = await service.duplicateAsset(testProjectId, '../escape', original.id);

            expect(result.success).toBe(false);
            expect(result.error).toContain('Failed to copy file');
            expect(await fs.pathExists(path.join(tempDir, 'escape'))).toBe(false);
            expect(await assetQueries.findAssetByPath(db, testProjectId, '', 'x (copy).txt')).toBeUndefined();
        });

        it('duplicateAsset still reports the database failure when cleaning up the copy also fails', async () => {
            const sourceDir = path.join(tempDir, 'assets', testProjectUuid, 'double-fail');
            await fs.ensureDir(sourceDir);
            await fs.writeFile(path.join(sourceDir, 'doc.txt'), 'content');
            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'doc.txt',
                storage_path: path.join(sourceDir, 'doc.txt'),
                folder_path: '',
            });
            const removed: string[] = [];
            const failingService = serviceWith({
                queries: {
                    ...assetQueries,
                    createAsset: async () => {
                        throw new Error('UNIQUE constraint failed');
                    },
                },
                fs: {
                    ...fs,
                    remove: async (target: string) => {
                        removed.push(target);
                        throw new Error('EBUSY: resource busy');
                    },
                } as typeof fs,
            });

            const result = await failingService.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result).toEqual({
                success: false,
                error: 'Failed to create asset record: UNIQUE constraint failed',
            });
            expect(removed).toHaveLength(1);
            expect(path.basename(path.dirname(removed[0]))).toBe(testProjectUuid);
            await fs.remove(path.join(tempDir, 'assets', getAssetShard(testProjectUuid)));
        });

        it('duplicateAsset leaves no empty directory behind when the copy fails', async () => {
            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'gone.txt',
                storage_path: `assets/${getAssetShard(testProjectUuid)}/${testProjectUuid}/gone-client/gone.txt`,
                folder_path: '',
            });
            const projectShardDir = path.join(tempDir, 'assets', getAssetShard(testProjectUuid), testProjectUuid);
            await fs.remove(projectShardDir);

            const result = await service.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result.success).toBe(false);
            const leftovers = (await fs.pathExists(projectShardDir)) ? await fs.readdir(projectShardDir) : [];
            expect(leftovers).toEqual([]);
        });

        it('duplicateAsset still reports the copy failure when removing the new directory also fails', async () => {
            const original = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'gone.txt',
                storage_path: `assets/${getAssetShard(testProjectUuid)}/${testProjectUuid}/gone-client/gone.txt`,
                folder_path: '',
            });
            const removed: string[] = [];
            const failingService = serviceWith({
                fs: {
                    ...fs,
                    remove: async (target: string) => {
                        removed.push(target);
                        throw new Error('EBUSY: resource busy');
                    },
                } as typeof fs,
            });

            const result = await failingService.duplicateAsset(testProjectId, testProjectUuid, original.id);

            expect(result.success).toBe(false);
            expect(result.error).toStartWith('Failed to copy file:');
            expect(removed).toHaveLength(1);
            expect(path.basename(path.dirname(removed[0]))).toBe(testProjectUuid);
            await fs.remove(removed[0]);
        });

        it('extractZipAsset refuses an asset from another project', async () => {
            const otherProjectId = await seedOtherProject();
            const { id } = await seedZipAsset({ 'a.txt': text('a') }, { project_id: otherProjectId });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result).toEqual({
                success: false,
                error: 'Asset does not belong to this project',
                extractedCount: 0,
                folders: [],
                assets: [],
            });
            expect(await service.folderExists(testProjectId, 'out')).toBe(false);
        });

        it('extractZipAsset accepts a .zip filename even without a mime type', async () => {
            const { id } = await seedZipAsset({ 'a.txt': text('a') }, { mime_type: null });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, '');

            expect(result.success).toBe(true);
            expect(result.extractedCount).toBe(1);
            expect(result.assets[0].folder_path).toBe('');
            expect(result.assets[0].mime_type).toBe('text/plain');
        });

        it('extractZipAsset fails cleanly when the stored ZIP path cannot be resolved', async () => {
            const asset = await assetQueries.createAsset(db, {
                project_id: testProjectId,
                filename: 'remote.zip',
                storage_path: '/somewhere/else/remote.zip',
                folder_path: '',
                mime_type: 'application/zip',
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, asset.id, 'out');

            expect(result.success).toBe(false);
            expect(result.error).toBe('Failed to read ZIP file');
        });

        it('extractZipAsset fails cleanly when the ZIP file is missing on disk', async () => {
            const { id, zipPath } = await seedZipAsset({ 'a.txt': text('a') });
            await fs.remove(zipPath);

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result.success).toBe(false);
            expect(result.error).toBe('Failed to read ZIP file');
            expect(await service.folderExists(testProjectId, 'out')).toBe(false);
        });

        it('extractZipAsset skips directory entries, top-level hidden files and nested AppleDouble files', async () => {
            const { id } = await seedZipAsset({
                'docs/': new Uint8Array(0),
                '.hidden': text('h'),
                'docs/._readme.txt': text('apple double'),
                'docs/readme.txt': text('readme'),
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result.success).toBe(true);
            expect(result.extractedCount).toBe(1);
            expect(result.assets[0].filename).toBe('readme.txt');
            expect(result.assets[0].folder_path).toBe('out/docs');
            expect(result.folders).toEqual(['out/docs']);
        });

        it('extractZipAsset is idempotent: re-extracting skips entries that already exist', async () => {
            const { id } = await seedZipAsset({ 'a.txt': text('a'), 'sub/b.css': text('b') });

            const first = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');
            const second = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(first.extractedCount).toBe(2);
            expect(second.success).toBe(true);
            expect(second.extractedCount).toBe(0);
            expect(second.folders).toEqual(['out/sub']);
            expect((await assetQueries.findAssetsInFolder(db, testProjectId, 'out')).length).toBe(1);
            expect((await assetQueries.findAssetsInFolder(db, testProjectId, 'out/sub')).length).toBe(1);
        });

        it('extractZipAsset rejects entries with backslashes or absolute paths as a security error', async () => {
            for (const evil of ['dir\\file.txt', '/abs/file.txt']) {
                const { id } = await seedZipAsset({ 'fine.txt': text('ok'), [evil]: text('x') });

                const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, `out-${evil.length}`);

                expect(result.success).toBe(false);
                expect(result.error).toBe('Security error: invalid file paths detected');
            }
        });

        it('extractZipAsset skips entries whose filename cannot form a safe storage path', async () => {
            const { id } = await seedZipAsset({ 'ok.txt': text('ok'), 'bad\u0001name.txt': text('bad') });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result.success).toBe(true);
            expect(result.extractedCount).toBe(1);
            expect(result.assets.map(a => a.filename)).toEqual(['ok.txt']);
        });

        it('extractZipAsset skips entries whose file write fails and keeps extracting the rest', async () => {
            const failingFs = {
                ...fs,
                writeFile: async (target: string, data: Buffer) => {
                    if (target.endsWith('fail.txt')) {
                        throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
                    }
                    return fs.writeFile(target, data);
                },
            } as typeof fs;
            const { id } = await seedZipAsset({ 'ok.txt': text('ok'), 'fail.txt': text('nope') });

            const result = await serviceWith({ fs: failingFs }).extractZipAsset(
                testProjectId,
                testProjectUuid,
                id,
                'out',
            );

            expect(result.success).toBe(true);
            expect(result.assets.map(a => a.filename)).toEqual(['ok.txt']);
            expect(await assetQueries.findAssetByPath(db, testProjectId, 'out', 'fail.txt')).toBeUndefined();
            const okPath = resolveAssetStoragePathPure(tempDir, result.assets[0].storage_path);
            expect(await fs.readFile(okPath, 'utf-8')).toBe('ok');
        });

        it('extractZipAsset falls back to application/octet-stream for unknown extensions', async () => {
            const { id } = await seedZipAsset({ 'data.unknownext': text('?'), noext: text('?') });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result.assets.map(a => a.mime_type)).toEqual([
                'application/octet-stream',
                'application/octet-stream',
            ]);
        });

        it('extractZipAsset stores only valid folder paths for entries with dot segments', async () => {
            const { id } = await seedZipAsset({ 'foo/../bar.txt': text('bar') });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result.success).toBe(true);
            for (const asset of result.assets) {
                expect(service.isValidFolderPath(asset.folder_path)).toBe(true);
            }
            for (const folder of result.folders) {
                expect(service.isValidFolderPath(folder)).toBe(true);
            }
        });

        it('extractZipAsset resolves dot segments and repeated slashes into canonical, manageable folders', async () => {
            const { id } = await seedZipAsset({
                'foo/../bar.txt': text('bar'),
                'a/./b//c.txt': text('c'),
                'x/y/../z.txt': text('z'),
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result.success).toBe(true);
            const byName = Object.fromEntries(result.assets.map(a => [a.filename, a.folder_path]));
            expect(byName).toEqual({ 'bar.txt': 'out', 'c.txt': 'out/a/b', 'z.txt': 'out/x' });
            expect(result.folders).toEqual(['out/a', 'out/a/b', 'out/x']);
            expect(await service.renameFolder(testProjectId, 'out/a', 'out/renamed')).toEqual({
                success: true,
                affectedCount: 1,
            });
            expect(await assetQueries.findAssetByPath(db, testProjectId, 'out/renamed/b', 'c.txt')).toBeDefined();
        });

        it('extractZipAsset resolves dot segments at the project root when no target folder is given', async () => {
            const { id } = await seedZipAsset({ 'foo/../bar.txt': text('bar'), 'p/q/../r.txt': text('r') });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, '');

            expect(result.success).toBe(true);
            const byName = Object.fromEntries(result.assets.map(a => [a.filename, a.folder_path]));
            expect(byName).toEqual({ 'bar.txt': '', 'r.txt': 'p' });
            expect(result.folders).toEqual(['p']);
        });

        it('extractZipAsset skips entries in folders the folder operations reject and keeps the rest', async () => {
            const { id } = await seedZipAsset({
                '.git/config': text('hidden folder'),
                'CON/x.txt': text('reserved name'),
                'trailing./y.txt': text('trailing dot'),
                'ok/fine.txt': text('ok'),
            });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result.success).toBe(true);
            expect(result.assets.map(a => `${a.folder_path}/${a.filename}`)).toEqual(['out/ok/fine.txt']);
            expect(result.folders).toEqual(['out/ok']);
            expect(await service.folderExists(testProjectId, 'out/.git')).toBe(false);
        });

        it('extractZipAsset still rejects entries whose dot segments escape the extraction root', async () => {
            const { id } = await seedZipAsset({ 'ok.txt': text('ok'), 'foo/../../escape.txt': text('x') });

            const result = await service.extractZipAsset(testProjectId, testProjectUuid, id, 'out');

            expect(result).toEqual({
                success: false,
                error: 'Security error: invalid file paths detected',
                extractedCount: 0,
                folders: [],
                assets: [],
            });
        });
    });
});
