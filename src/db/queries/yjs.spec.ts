/**
 * Tests for Yjs Storage Queries
 * Uses real in-memory SQLite database with dependency injection (no mocks)
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'bun:test';
import { createTestDb, cleanTestDb, destroyTestDb, seedTestUser, seedTestProject } from '../../../test/helpers/test-db';
import type { Kysely } from 'kysely';
import type { Database } from '../types';
import { resetDialectCache } from '../helpers';
import {
    // Snapshots
    findSnapshotByProjectId,
    createSnapshot,
    updateSnapshot,
    upsertSnapshot,
    deleteSnapshot,
    snapshotExists,
    // Updates
    findUpdatesByProjectId,
    findUpdatesSince,
    createUpdate,
    deleteAllUpdates,
    deleteUpdatesBefore,
    getLatestVersion,
    getDocumentVersion,
    countUpdates,
    documentExists,
    // Full state operations
    saveFullState,
    loadDocumentState,
    getAllUpdateBuffers,
    // Incremental operations
    getUpdateStats,
    saveIncrementalUpdate,
    deleteUpdatesUpToVersion,
    loadDocumentWithUpdates,
    // Version history
    createVersionSnapshot,
    listVersionHistory,
    getVersionById,
    countVersions,
    pruneOldVersions,
    deleteAllVersionHistory,
    getLatestVersionHistory,
    replaceSnapshotIfVersion,
} from './yjs';

describe('Yjs Queries', () => {
    let db: Kysely<Database>;
    let testUserId: number;
    let testProjectId: number;

    beforeAll(async () => {
        db = await createTestDb();
    });

    afterAll(async () => {
        await destroyTestDb(db);
    });

    beforeEach(async () => {
        await cleanTestDb(db);
        testUserId = await seedTestUser(db);
        testProjectId = await seedTestProject(db, testUserId);
    });

    // ============================================================================
    // SNAPSHOT QUERIES (YJS DOCUMENTS)
    // ============================================================================

    describe('Snapshot Operations', () => {
        describe('createSnapshot', () => {
            it('should create a snapshot', async () => {
                const snapshotData = new Uint8Array([1, 2, 3, 4, 5]);
                const snapshot = await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: snapshotData,
                    snapshot_version: '1',
                });

                expect(snapshot.id).toBeDefined();
                expect(snapshot.project_id).toBe(testProjectId);
                expect(snapshot.snapshot_version).toBe('1');
                expect(snapshot.snapshot_data).toEqual(snapshotData);
            });

            it('should set timestamps', async () => {
                const before = Date.now();
                const snapshot = await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1]),
                    snapshot_version: '1',
                });
                const after = Date.now();

                expect(snapshot.created_at).toBeDefined();
                expect(snapshot.updated_at).toBeDefined();
                expect(snapshot.created_at!).toBeGreaterThanOrEqual(before);
                expect(snapshot.created_at!).toBeLessThanOrEqual(after);
            });
        });

        describe('findSnapshotByProjectId', () => {
            it('should find existing snapshot', async () => {
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([10, 20, 30]),
                    snapshot_version: '100',
                });

                const found = await findSnapshotByProjectId(db, testProjectId);

                expect(found).toBeDefined();
                expect(found?.project_id).toBe(testProjectId);
                expect(found?.snapshot_version).toBe('100');
            });

            it('should return undefined for non-existent project', async () => {
                const found = await findSnapshotByProjectId(db, 99999);
                expect(found).toBeUndefined();
            });
        });

        describe('updateSnapshot', () => {
            it('should update snapshot data and version', async () => {
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1, 2]),
                    snapshot_version: '1',
                });

                const newData = new Uint8Array([3, 4, 5, 6]);
                const updated = await updateSnapshot(db, testProjectId, newData, '2');

                expect(updated).toBeDefined();
                expect(updated?.snapshot_data).toEqual(newData);
                expect(updated?.snapshot_version).toBe('2');
            });

            it('should return undefined for non-existent project', async () => {
                const updated = await updateSnapshot(db, 99999, new Uint8Array([1]), '1');
                expect(updated).toBeUndefined();
            });
        });

        describe('upsertSnapshot', () => {
            it('should insert new snapshot if not exists', async () => {
                const data = new Uint8Array([1, 2, 3]);
                const snapshot = await upsertSnapshot(db, testProjectId, data, '1');

                expect(snapshot.project_id).toBe(testProjectId);
                expect(snapshot.snapshot_data).toEqual(data);
                expect(snapshot.snapshot_version).toBe('1');
            });

            it('should update existing snapshot', async () => {
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1]),
                    snapshot_version: '1',
                });

                const newData = new Uint8Array([4, 5, 6]);
                const updated = await upsertSnapshot(db, testProjectId, newData, '2');

                expect(updated.snapshot_data).toEqual(newData);
                expect(updated.snapshot_version).toBe('2');

                // Verify only one snapshot exists
                const found = await findSnapshotByProjectId(db, testProjectId);
                expect(found?.snapshot_version).toBe('2');
            });
        });

        describe('replaceSnapshotIfVersion (#2615)', () => {
            it('replaces the snapshot when the stored version matches', async () => {
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1]),
                    snapshot_version: '100',
                });

                const replaced = await replaceSnapshotIfVersion(
                    db,
                    testProjectId,
                    new Uint8Array([7, 8]),
                    '200',
                    '100',
                );

                expect(replaced).toBe(true);
                const found = await findSnapshotByProjectId(db, testProjectId);
                expect(found?.snapshot_version).toBe('200');
                expect(found?.snapshot_data).toEqual(new Uint8Array([7, 8]));
            });

            it('leaves the snapshot untouched and reports false when the stored version moved on', async () => {
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1]),
                    snapshot_version: '150',
                });

                const replaced = await replaceSnapshotIfVersion(
                    db,
                    testProjectId,
                    new Uint8Array([7, 8]),
                    '200',
                    '100',
                );

                expect(replaced).toBe(false);
                const found = await findSnapshotByProjectId(db, testProjectId);
                expect(found?.snapshot_version).toBe('150');
                expect(found?.snapshot_data).toEqual(new Uint8Array([1]));
            });

            it('reports false when the project has no snapshot row', async () => {
                const replaced = await replaceSnapshotIfVersion(db, testProjectId, new Uint8Array([7]), '200', '100');
                expect(replaced).toBe(false);
            });
        });

        describe('deleteSnapshot', () => {
            it('should delete snapshot', async () => {
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1]),
                    snapshot_version: '1',
                });

                await deleteSnapshot(db, testProjectId);

                const found = await findSnapshotByProjectId(db, testProjectId);
                expect(found).toBeUndefined();
            });

            it('should not throw for non-existent snapshot', async () => {
                await deleteSnapshot(db, 99999);
            });
        });

        describe('snapshotExists', () => {
            it('should return true when snapshot exists', async () => {
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1]),
                    snapshot_version: '1',
                });

                const exists = await snapshotExists(db, testProjectId);
                expect(exists).toBe(true);
            });

            it('should return false when snapshot does not exist', async () => {
                const exists = await snapshotExists(db, 99999);
                expect(exists).toBe(false);
            });
        });
    });

    // ============================================================================
    // UPDATE QUERIES (YJS UPDATES)
    // ============================================================================

    describe('Update Operations', () => {
        describe('createUpdate', () => {
            it('should create an update', async () => {
                const updateData = new Uint8Array([10, 20, 30]);
                const update = await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: updateData,
                    version: '100',
                    client_id: 'client-123',
                });

                expect(update.id).toBeDefined();
                expect(update.project_id).toBe(testProjectId);
                expect(update.version).toBe('100');
                expect(update.client_id).toBe('client-123');
                expect(update.update_data).toEqual(updateData);
            });

            it('should create update without client_id', async () => {
                const update = await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });

                expect(update.client_id).toBeNull();
            });

            it('should set created_at timestamp', async () => {
                const before = Date.now();
                const update = await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });
                const after = Date.now();

                expect(update.created_at).toBeDefined();
                expect(update.created_at!).toBeGreaterThanOrEqual(before);
                expect(update.created_at!).toBeLessThanOrEqual(after);
            });
        });

        describe('findUpdatesByProjectId', () => {
            it('should return all updates ordered by version', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '300',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '100',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([3]),
                    version: '200',
                    client_id: null,
                });

                const updates = await findUpdatesByProjectId(db, testProjectId);

                expect(updates.length).toBe(3);
                expect(updates[0].version).toBe('100');
                expect(updates[1].version).toBe('200');
                expect(updates[2].version).toBe('300');
            });

            it('should return empty array for project with no updates', async () => {
                const updates = await findUpdatesByProjectId(db, testProjectId);
                expect(updates).toEqual([]);
            });
        });

        describe('findUpdatesSince', () => {
            it('should return updates after specified version', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '100',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '200',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([3]),
                    version: '300',
                    client_id: null,
                });

                const updates = await findUpdatesSince(db, testProjectId, '150');

                expect(updates.length).toBe(2);
                expect(updates[0].version).toBe('200');
                expect(updates[1].version).toBe('300');
            });

            it('should return empty when no updates after version', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '100',
                    client_id: null,
                });

                const updates = await findUpdatesSince(db, testProjectId, '200');
                expect(updates).toEqual([]);
            });
        });

        describe('deleteAllUpdates', () => {
            it('should delete all updates for project', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '2',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([3]),
                    version: '3',
                    client_id: null,
                });

                const count = await deleteAllUpdates(db, testProjectId);

                expect(count).toBe(3);

                const remaining = await findUpdatesByProjectId(db, testProjectId);
                expect(remaining.length).toBe(0);
            });

            it('should not delete other projects updates', async () => {
                const otherProjectId = await seedTestProject(db, testUserId, { uuid: `other-${Date.now()}` });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: otherProjectId,
                    update_data: new Uint8Array([2]),
                    version: '2',
                    client_id: null,
                });

                await deleteAllUpdates(db, testProjectId);

                const otherUpdates = await findUpdatesByProjectId(db, otherProjectId);
                expect(otherUpdates.length).toBe(1);
            });

            it('should return 0 for project with no updates', async () => {
                const count = await deleteAllUpdates(db, testProjectId);
                expect(count).toBe(0);
            });
        });

        describe('deleteUpdatesBefore', () => {
            it('should delete updates before specified version', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '100',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '200',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([3]),
                    version: '300',
                    client_id: null,
                });

                const count = await deleteUpdatesBefore(db, testProjectId, '200');

                expect(count).toBe(1);

                const remaining = await findUpdatesByProjectId(db, testProjectId);
                expect(remaining.length).toBe(2);
                expect(remaining[0].version).toBe('200');
            });

            it('should use numeric (not lexicographic) comparison for multi-digit versions', async () => {
                // Insert versions that would fail under string comparison:
                // Lexicographically: '10' < '2' (wrong), '100' < '2' (wrong)
                for (const v of ['2', '10', '30', '100', '200']) {
                    await createUpdate(db, {
                        project_id: testProjectId,
                        update_data: new Uint8Array([parseInt(v, 10)]),
                        version: v,
                        client_id: null,
                    });
                }

                // Delete before '10' — should only delete version '2'
                // Under string comparison '10' < '2', so '2' would NOT be deleted (bug)
                const count = await deleteUpdatesBefore(db, testProjectId, '10');
                expect(count).toBe(1); // only version '2'

                const remaining = await findUpdatesByProjectId(db, testProjectId);
                expect(remaining.length).toBe(4);
                expect(remaining.map(u => u.version)).toEqual(['10', '30', '100', '200']);
            });
        });

        describe('deleteUpdatesUpToVersion', () => {
            it('should use numeric comparison for multi-digit versions', async () => {
                for (const v of ['2', '10', '30', '100', '200']) {
                    await createUpdate(db, {
                        project_id: testProjectId,
                        update_data: new Uint8Array([parseInt(v, 10)]),
                        version: v,
                        client_id: null,
                    });
                }

                // Delete up to '30' — should delete '2', '10', '30'
                const count = await deleteUpdatesUpToVersion(db, testProjectId, '30');
                expect(count).toBe(3);

                const remaining = await findUpdatesByProjectId(db, testProjectId);
                expect(remaining.length).toBe(2);
                expect(remaining.map(u => u.version)).toEqual(['100', '200']);
            });
        });

        describe('numeric version ordering', () => {
            it('findUpdatesByProjectId returns updates in numeric order', async () => {
                // Insert out of order with versions that differ lexicographically vs numerically
                for (const v of ['200', '2', '30', '10', '100']) {
                    await createUpdate(db, {
                        project_id: testProjectId,
                        update_data: new Uint8Array([parseInt(v, 10)]),
                        version: v,
                        client_id: null,
                    });
                }

                const updates = await findUpdatesByProjectId(db, testProjectId);
                expect(updates.map(u => u.version)).toEqual(['2', '10', '30', '100', '200']);
            });

            it('findUpdatesSince uses numeric comparison', async () => {
                for (const v of ['2', '10', '30', '100', '200']) {
                    await createUpdate(db, {
                        project_id: testProjectId,
                        update_data: new Uint8Array([parseInt(v, 10)]),
                        version: v,
                        client_id: null,
                    });
                }

                // Since '10' — should return 30, 100, 200
                // Under string comparison, '2' > '10' would wrongly include it
                const updates = await findUpdatesSince(db, testProjectId, '10');
                expect(updates.map(u => u.version)).toEqual(['30', '100', '200']);
            });

            it('getLatestVersion returns numerically largest version', async () => {
                for (const v of ['2', '10', '30', '100', '200']) {
                    await createUpdate(db, {
                        project_id: testProjectId,
                        update_data: new Uint8Array([parseInt(v, 10)]),
                        version: v,
                        client_id: null,
                    });
                }

                const latest = await getLatestVersion(db, testProjectId);
                // Under string comparison MAX would return '30' (wrong)
                expect(latest).toBe('200');
            });

            it('getUpdateStats returns numerically correct oldest/newest versions', async () => {
                for (const v of ['2', '10', '30', '100', '200']) {
                    await createUpdate(db, {
                        project_id: testProjectId,
                        update_data: new Uint8Array([parseInt(v, 10)]),
                        version: v,
                        client_id: null,
                    });
                }

                const stats = await getUpdateStats(db, testProjectId);
                expect(stats.count).toBe(5);
                expect(stats.oldestVersion).toBe('2');
                expect(stats.newestVersion).toBe('200');
            });
        });

        describe('getLatestVersion', () => {
            it('should return latest version', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '100',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '500',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([3]),
                    version: '300',
                    client_id: null,
                });

                const version = await getLatestVersion(db, testProjectId);

                expect(version).toBe('500');
            });

            it('should return 0 for project with no updates', async () => {
                const version = await getLatestVersion(db, testProjectId);
                expect(version).toBe('0');
            });
        });

        describe('getDocumentVersion', () => {
            it('returns 0 when there is no snapshot and no updates', async () => {
                const version = await getDocumentVersion(db, testProjectId);
                expect(version).toBe('0');
            });

            it('returns the latest update version when newer than the snapshot', async () => {
                await upsertSnapshot(db, testProjectId, new Uint8Array([1]), '100');
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '500',
                    client_id: null,
                });

                const version = await getDocumentVersion(db, testProjectId);
                expect(version).toBe('500');
            });

            it('returns the snapshot version when newer than all updates (post-compaction)', async () => {
                // After compaction, older updates are folded into the snapshot and
                // removed, so the snapshot version may exceed any remaining update.
                await upsertSnapshot(db, testProjectId, new Uint8Array([1]), '900');
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '300',
                    client_id: null,
                });

                const version = await getDocumentVersion(db, testProjectId);
                expect(version).toBe('900');
            });

            it('advances when a new full state is persisted (drives public-view cache invalidation)', async () => {
                const before = await getDocumentVersion(db, testProjectId);
                await saveFullState(db, testProjectId, new Uint8Array([1, 2, 3]));
                const after = await getDocumentVersion(db, testProjectId);

                expect(parseInt(after, 10)).toBeGreaterThan(parseInt(before, 10));
            });

            it('uses the snapshot version when only a snapshot exists', async () => {
                await upsertSnapshot(db, testProjectId, new Uint8Array([1]), '777');
                const version = await getDocumentVersion(db, testProjectId);
                expect(version).toBe('777');
            });
        });

        describe('countUpdates', () => {
            it('should count updates', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '2',
                    client_id: null,
                });

                const count = await countUpdates(db, testProjectId);

                expect(count).toBe(2);
            });

            it('should return 0 for project with no updates', async () => {
                const count = await countUpdates(db, testProjectId);
                expect(count).toBe(0);
            });
        });

        describe('documentExists', () => {
            it('should return true when updates exist', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });

                const exists = await documentExists(db, testProjectId);
                expect(exists).toBe(true);
            });

            it('should return false when no updates', async () => {
                const exists = await documentExists(db, testProjectId);
                expect(exists).toBe(false);
            });
        });
    });

    // ============================================================================
    // FULL STATE OPERATIONS
    // ============================================================================

    describe('Full State Operations', () => {
        describe('saveFullState', () => {
            it('should replace all existing updates with new state', async () => {
                // Create some existing updates
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '2',
                    client_id: null,
                });

                const newState = new Uint8Array([10, 20, 30]);
                const update = await saveFullState(db, testProjectId, newState, 'client-1');

                // Version is a monotonic millisecond timestamp, not the old
                // hardcoded '1' (which got filtered out below newer snapshots).
                expect(/^\d{10,}$/.test(update.version)).toBe(true);
                expect(update.update_data).toEqual(newState);
                expect(update.client_id).toBe('client-1');

                const updates = await findUpdatesByProjectId(db, testProjectId);
                expect(updates.length).toBe(1);
            });

            it('should work without client_id', async () => {
                const state = new Uint8Array([1, 2, 3]);
                const update = await saveFullState(db, testProjectId, state);

                expect(update.client_id).toBeNull();
            });

            it('writes a version newer than an existing snapshot so the update is not filtered out (C6)', async () => {
                // Simulate a browser save: a snapshot stamped with an earlier timestamp.
                const snapshotVersion = (Date.now() - 1000).toString();
                await upsertSnapshot(db, testProjectId, new Uint8Array([9]), snapshotVersion);

                // A REST-API-style full-state save must land AFTER the snapshot.
                await saveFullState(db, testProjectId, new Uint8Array([10, 20, 30]), 'client-1');

                const { snapshot, updates } = await loadDocumentWithUpdates(db, testProjectId);
                expect(snapshot?.snapshot_version).toBe(snapshotVersion);
                // The full-state update must survive the snapshot-version filter.
                expect(updates.length).toBe(1);
                expect(parseInt(updates[0].version, 10)).toBeGreaterThan(parseInt(snapshotVersion, 10));
            });
        });

        describe('loadDocumentState', () => {
            it('should load document state', async () => {
                const state = new Uint8Array([10, 20, 30]);
                await saveFullState(db, testProjectId, state);

                const loaded = await loadDocumentState(db, testProjectId);

                expect(loaded).not.toBeNull();
                expect(loaded).toEqual(state);
            });

            it('should return null for non-existent document', async () => {
                const loaded = await loadDocumentState(db, 99999);
                expect(loaded).toBeNull();
            });

            it('should return first update when multiple exist', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '1',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '2',
                    client_id: null,
                });

                const loaded = await loadDocumentState(db, testProjectId);

                expect(loaded).toEqual(new Uint8Array([1]));
            });
        });

        describe('getAllUpdateBuffers', () => {
            it('should return all update buffers', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1, 2]),
                    version: '1',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([3, 4]),
                    version: '2',
                    client_id: null,
                });

                const buffers = await getAllUpdateBuffers(db, testProjectId);

                expect(buffers.length).toBe(2);
                expect(buffers[0]).toEqual(new Uint8Array([1, 2]));
                expect(buffers[1]).toEqual(new Uint8Array([3, 4]));
            });

            it('should return empty array for project with no updates', async () => {
                const buffers = await getAllUpdateBuffers(db, testProjectId);
                expect(buffers).toEqual([]);
            });
        });
    });

    // ============================================================================
    // INCREMENTAL UPDATE OPERATIONS
    // ============================================================================

    describe('Incremental Update Operations', () => {
        describe('getUpdateStats', () => {
            it('should return stats for updates', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1, 2, 3]),
                    version: '100',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([4, 5]),
                    version: '200',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([6]),
                    version: '300',
                    client_id: null,
                });

                const stats = await getUpdateStats(db, testProjectId);

                expect(stats.count).toBe(3);
                expect(stats.totalBytes).toBe(6); // 3 + 2 + 1
                expect(stats.oldestVersion).toBe('100');
                expect(stats.newestVersion).toBe('300');
            });

            it('should return zero stats for project with no updates', async () => {
                const stats = await getUpdateStats(db, testProjectId);

                expect(stats.count).toBe(0);
                expect(stats.totalBytes).toBe(0);
                expect(stats.oldestVersion).toBe('0');
                expect(stats.newestVersion).toBe('0');
            });
        });

        describe('saveIncrementalUpdate', () => {
            it('should save incremental update', async () => {
                const data = new Uint8Array([1, 2, 3]);
                const result = await saveIncrementalUpdate(db, testProjectId, data, 'client-1');

                expect(result.update.project_id).toBe(testProjectId);
                expect(result.update.update_data).toEqual(data);
                expect(result.update.client_id).toBe('client-1');
                expect(result.stats.count).toBe(1);
            });

            it('should indicate compaction needed when threshold exceeded', async () => {
                // Create updates up to threshold
                for (let i = 0; i < 10; i++) {
                    await createUpdate(db, {
                        project_id: testProjectId,
                        update_data: new Uint8Array([i]),
                        version: String(i),
                        client_id: null,
                    });
                }

                const result = await saveIncrementalUpdate(db, testProjectId, new Uint8Array([99]), undefined, 10);

                expect(result.compacted).toBe(true);
            });

            it('should not indicate compaction when below threshold', async () => {
                const result = await saveIncrementalUpdate(db, testProjectId, new Uint8Array([1]), undefined, 100);

                expect(result.compacted).toBe(false);
            });
        });

        describe('deleteUpdatesUpToVersion', () => {
            it('should delete updates up to and including version', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '100',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '200',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([3]),
                    version: '300',
                    client_id: null,
                });

                const count = await deleteUpdatesUpToVersion(db, testProjectId, '200');

                expect(count).toBe(2);

                const remaining = await findUpdatesByProjectId(db, testProjectId);
                expect(remaining.length).toBe(1);
                expect(remaining[0].version).toBe('300');
            });
        });

        describe('loadDocumentWithUpdates', () => {
            it('should return snapshot and relevant updates', async () => {
                // Create snapshot at version 100
                await createSnapshot(db, {
                    project_id: testProjectId,
                    snapshot_data: new Uint8Array([1, 2, 3]),
                    snapshot_version: '100',
                });

                // Create updates before and after snapshot
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([10]),
                    version: '50',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([20]),
                    version: '150',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([30]),
                    version: '200',
                    client_id: null,
                });

                const result = await loadDocumentWithUpdates(db, testProjectId);

                expect(result.snapshot).toBeDefined();
                expect(result.snapshot?.snapshot_version).toBe('100');
                // Only updates after snapshot version (150 and 200)
                expect(result.updates.length).toBe(2);
                expect(result.updates[0].version).toBe('150');
                expect(result.updates[1].version).toBe('200');
            });

            it('should return all updates when no snapshot exists', async () => {
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([1]),
                    version: '100',
                    client_id: null,
                });
                await createUpdate(db, {
                    project_id: testProjectId,
                    update_data: new Uint8Array([2]),
                    version: '200',
                    client_id: null,
                });

                const result = await loadDocumentWithUpdates(db, testProjectId);

                expect(result.snapshot).toBeUndefined();
                expect(result.updates.length).toBe(2);
            });

            it('should return empty when no data exists', async () => {
                const result = await loadDocumentWithUpdates(db, testProjectId);

                expect(result.snapshot).toBeUndefined();
                expect(result.updates).toEqual([]);
            });
        });
    });

    // ============================================================================
    // VERSION HISTORY OPERATIONS
    // ============================================================================

    describe('Version History Operations', () => {
        describe('createVersionSnapshot', () => {
            it('should create a version snapshot', async () => {
                const snapshotData = new Uint8Array([1, 2, 3, 4, 5]);
                const version = await createVersionSnapshot(
                    db,
                    testProjectId,
                    snapshotData,
                    'Initial version',
                    testUserId,
                );

                expect(version.id).toBeDefined();
                expect(version.project_id).toBe(testProjectId);
                expect(version.snapshot_data).toEqual(snapshotData);
                expect(version.description).toBe('Initial version');
                expect(version.created_by).toBe(testUserId);
                expect(version.version).toBeDefined();
                expect(version.created_at).toBeDefined();
            });

            it('should create version snapshot without description', async () => {
                const snapshotData = new Uint8Array([1, 2, 3]);
                const version = await createVersionSnapshot(db, testProjectId, snapshotData);

                expect(version.description).toBeNull();
                expect(version.created_by).toBeNull();
            });

            it('should create multiple version snapshots', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'Version 1');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([2]), 'Version 2');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([3]), 'Version 3');

                const count = await countVersions(db, testProjectId);
                expect(count).toBe(3);
            });
        });

        describe('listVersionHistory', () => {
            it('should list version history ordered by newest first', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'V1');
                // Small delay to ensure different timestamps
                await new Promise(resolve => setTimeout(resolve, 10));
                await createVersionSnapshot(db, testProjectId, new Uint8Array([2]), 'V2');
                await new Promise(resolve => setTimeout(resolve, 10));
                await createVersionSnapshot(db, testProjectId, new Uint8Array([3]), 'V3');

                const versions = await listVersionHistory(db, testProjectId);

                expect(versions.length).toBe(3);
                expect(versions[0].description).toBe('V3'); // Newest first
                expect(versions[2].description).toBe('V1'); // Oldest last
            });

            it('should respect limit parameter', async () => {
                for (let i = 0; i < 5; i++) {
                    await createVersionSnapshot(db, testProjectId, new Uint8Array([i]), `V${i}`);
                }

                const versions = await listVersionHistory(db, testProjectId, 3);

                expect(versions.length).toBe(3);
            });

            it('should respect offset parameter', async () => {
                for (let i = 0; i < 5; i++) {
                    await createVersionSnapshot(db, testProjectId, new Uint8Array([i]), `V${i}`);
                    await new Promise(resolve => setTimeout(resolve, 5));
                }

                const versions = await listVersionHistory(db, testProjectId, 10, 2);

                expect(versions.length).toBe(3); // 5 total - 2 offset
            });

            it('should return empty array for project with no versions', async () => {
                const versions = await listVersionHistory(db, testProjectId);
                expect(versions).toEqual([]);
            });
        });

        describe('getVersionById', () => {
            it('should get version by ID', async () => {
                const created = await createVersionSnapshot(
                    db,
                    testProjectId,
                    new Uint8Array([1, 2, 3]),
                    'Test version',
                );

                const found = await getVersionById(db, created.id, testProjectId);

                expect(found).toBeDefined();
                expect(found?.id).toBe(created.id);
                expect(found?.description).toBe('Test version');
            });

            it('should return undefined for non-existent ID', async () => {
                const found = await getVersionById(db, 99999, testProjectId);
                expect(found).toBeUndefined();
            });

            it('should return undefined for wrong project ID', async () => {
                const created = await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'Test');
                const otherProjectId = await seedTestProject(db, testUserId, { uuid: `other-${Date.now()}` });

                const found = await getVersionById(db, created.id, otherProjectId);
                expect(found).toBeUndefined();
            });
        });

        describe('countVersions', () => {
            it('should count versions', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'V1');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([2]), 'V2');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([3]), 'V3');

                const count = await countVersions(db, testProjectId);

                expect(count).toBe(3);
            });

            it('should return 0 for project with no versions', async () => {
                const count = await countVersions(db, testProjectId);
                expect(count).toBe(0);
            });
        });

        describe('pruneOldVersions', () => {
            it('should keep most recent N versions', async () => {
                for (let i = 0; i < 5; i++) {
                    await createVersionSnapshot(db, testProjectId, new Uint8Array([i]), `V${i}`);
                    await new Promise(resolve => setTimeout(resolve, 5));
                }

                const deleted = await pruneOldVersions(db, testProjectId, 3);

                expect(deleted).toBe(2); // 5 - 3 = 2 deleted

                const remaining = await listVersionHistory(db, testProjectId);
                expect(remaining.length).toBe(3);
            });

            it('should delete nothing when keepCount >= total versions', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'V1');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([2]), 'V2');

                const deleted = await pruneOldVersions(db, testProjectId, 5);

                expect(deleted).toBe(0);
                const count = await countVersions(db, testProjectId);
                expect(count).toBe(2);
            });

            it('should delete all versions when keepCount is 0', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'V1');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([2]), 'V2');

                const deleted = await pruneOldVersions(db, testProjectId, 0);

                expect(deleted).toBe(2);
                const count = await countVersions(db, testProjectId);
                expect(count).toBe(0);
            });

            it('should not affect other projects', async () => {
                const otherProjectId = await seedTestProject(db, testUserId, { uuid: `other-${Date.now()}` });
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'V1');
                await createVersionSnapshot(db, otherProjectId, new Uint8Array([2]), 'V2');

                await pruneOldVersions(db, testProjectId, 0);

                const otherCount = await countVersions(db, otherProjectId);
                expect(otherCount).toBe(1);
            });
        });

        describe('deleteAllVersionHistory', () => {
            it('should delete all versions for project', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'V1');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([2]), 'V2');
                await createVersionSnapshot(db, testProjectId, new Uint8Array([3]), 'V3');

                const deleted = await deleteAllVersionHistory(db, testProjectId);

                expect(deleted).toBe(3);
                const count = await countVersions(db, testProjectId);
                expect(count).toBe(0);
            });

            it('should return 0 for project with no versions', async () => {
                const deleted = await deleteAllVersionHistory(db, testProjectId);
                expect(deleted).toBe(0);
            });

            it('should not delete other projects versions', async () => {
                const otherProjectId = await seedTestProject(db, testUserId, { uuid: `other-${Date.now()}` });
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'V1');
                await createVersionSnapshot(db, otherProjectId, new Uint8Array([2]), 'V2');

                await deleteAllVersionHistory(db, testProjectId);

                const otherCount = await countVersions(db, otherProjectId);
                expect(otherCount).toBe(1);
            });
        });

        describe('getLatestVersionHistory', () => {
            it('should get the most recent version', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'First');
                await new Promise(resolve => setTimeout(resolve, 10));
                await createVersionSnapshot(db, testProjectId, new Uint8Array([2]), 'Second');
                await new Promise(resolve => setTimeout(resolve, 10));
                await createVersionSnapshot(db, testProjectId, new Uint8Array([3]), 'Third');

                const latest = await getLatestVersionHistory(db, testProjectId);

                expect(latest).toBeDefined();
                expect(latest?.description).toBe('Third');
            });

            it('should return undefined for project with no versions', async () => {
                const latest = await getLatestVersionHistory(db, testProjectId);
                expect(latest).toBeUndefined();
            });

            it('should return single version when only one exists', async () => {
                await createVersionSnapshot(db, testProjectId, new Uint8Array([1]), 'Only version');

                const latest = await getLatestVersionHistory(db, testProjectId);

                expect(latest).toBeDefined();
                expect(latest?.description).toBe('Only version');
            });
        });
    });
});

// ============================================================================
// DIALECT-SPECIFIC PATHS (MySQL has no RETURNING; versions are cast per dialect)
// ============================================================================

type CompiledQuery = { sql: string; parameters: readonly unknown[] };

/**
 * A Kysely that compiles with the given dialect's compiler and records every
 * query instead of talking to a server. `respond` answers each query in order.
 */
async function recordingDb(dialect: 'mysql' | 'postgres', respond: (query: CompiledQuery) => unknown[] = () => []) {
    const kysely = await import('kysely');
    const executed: CompiledQuery[] = [];
    const recorded = new kysely.Kysely<Database>({
        dialect: {
            createAdapter: () => (dialect === 'mysql' ? new kysely.MysqlAdapter() : new kysely.PostgresAdapter()),
            createDriver: () => ({
                init: async () => {},
                acquireConnection: async () => ({
                    executeQuery: async <R>(cq: CompiledQuery) => {
                        executed.push({ sql: cq.sql, parameters: cq.parameters });
                        const rows = respond(cq) as R[];
                        return cq.sql.startsWith('insert') ? { rows, insertId: 1n, numAffectedRows: 1n } : { rows };
                    },
                    streamQuery: () => {
                        throw new Error('not used');
                    },
                }),
                beginTransaction: async () => {
                    executed.push({ sql: 'BEGIN', parameters: [] });
                },
                commitTransaction: async () => {
                    executed.push({ sql: 'COMMIT', parameters: [] });
                },
                rollbackTransaction: async () => {
                    executed.push({ sql: 'ROLLBACK', parameters: [] });
                },
                releaseConnection: async () => {},
                destroy: async () => {},
            }),
            createIntrospector: d =>
                dialect === 'mysql' ? new kysely.MysqlIntrospector(d) : new kysely.PostgresIntrospector(d),
            createQueryCompiler: () =>
                dialect === 'mysql' ? new kysely.MysqlQueryCompiler() : new kysely.PostgresQueryCompiler(),
        },
    });
    return { recorded, executed };
}

describe('Yjs Queries - dialect-specific paths', () => {
    const originalDriver = process.env.DB_DRIVER;

    function useDriver(driver: 'mysql' | 'postgres') {
        process.env.DB_DRIVER = driver;
        resetDialectCache();
    }

    afterEach(() => {
        if (originalDriver === undefined) delete process.env.DB_DRIVER;
        else process.env.DB_DRIVER = originalDriver;
        resetDialectCache();
    });

    describe('version casts', () => {
        it('casts the varchar version to SIGNED on MySQL', async () => {
            useDriver('mysql');
            const { recorded, executed } = await recordingDb('mysql', () => [{ maxVersion: 1700000000123 }]);

            await findUpdatesByProjectId(recorded, 7);
            await findUpdatesSince(recorded, 7, '1700000000000');
            const latest = await getLatestVersion(recorded, 7);

            expect(latest).toBe('1700000000123');
            expect(executed.map(q => q.sql)).toEqual([
                'select * from `yjs_updates` where `project_id` = ? order by CAST(version AS SIGNED) asc',
                'select * from `yjs_updates` where `project_id` = ? and CAST(version AS SIGNED) > ? order by CAST(version AS SIGNED) asc',
                'select MAX(CAST(version AS SIGNED)) as `maxVersion` from `yjs_updates` where `project_id` = ?',
            ]);
            expect(executed[1].parameters).toEqual([7, 1700000000000]);
        });

        it('casts the varchar version to BIGINT on PostgreSQL so millisecond versions do not overflow', async () => {
            useDriver('postgres');
            const { recorded, executed } = await recordingDb('postgres', q =>
                q.sql.startsWith('select count') ? [{ count: 0 }] : [{ numDeletedRows: 0 }],
            );

            await deleteUpdatesBefore(recorded, 3, '1700000000000');
            await deleteUpdatesUpToVersion(recorded, 3, '1700000000500');
            const stats = await getUpdateStats(recorded, 3);

            expect(executed[0]).toEqual({
                sql: 'delete from "yjs_updates" where "project_id" = $1 and CAST(version AS BIGINT) < $2',
                parameters: [3, 1700000000000],
            });
            expect(executed[1].sql).toBe(
                'delete from "yjs_updates" where "project_id" = $1 and CAST(version AS BIGINT) <= $2',
            );
            expect(executed[2].sql).toContain('MIN(CAST(version AS BIGINT)) as "oldestVersion"');
            expect(executed[2].sql).toContain('MAX(CAST(version AS BIGINT)) as "newestVersion"');
            expect(stats).toEqual({ count: 0, totalBytes: 0, oldestVersion: '0', newestVersion: '0' });
        });

        it('inserts with RETURNING on PostgreSQL in a single statement', async () => {
            useDriver('postgres');
            const row = { id: 1, project_id: 3, version: '5' };
            const { recorded, executed } = await recordingDb('postgres', () => [row]);

            const created = await createUpdate(recorded, {
                project_id: 3,
                update_data: new Uint8Array([1]),
                version: '5',
                client_id: null,
            });

            expect(created).toEqual(row as any);
            expect(executed).toHaveLength(1);
            expect(executed[0].sql).toMatch(/^insert into "yjs_updates" .* returning \*$/);
        });
    });

    describe('MySQL insert-then-select fallbacks (recorded SQL)', () => {
        it('createSnapshot inserts a Buffer and reads the row back by project', async () => {
            useDriver('mysql');
            const stored = { id: 9, project_id: 5, snapshot_version: '1' };
            const { recorded, executed } = await recordingDb('mysql', q =>
                q.sql.startsWith('select') ? [stored] : [],
            );

            const result = await createSnapshot(recorded, {
                project_id: 5,
                snapshot_data: new Uint8Array([1, 2, 3]),
                snapshot_version: '1',
            });

            expect(result).toEqual(stored as any);
            expect(executed.map(q => q.sql)).toEqual([
                'insert into `yjs_documents` (`project_id`, `snapshot_data`, `snapshot_version`, `created_at`, `updated_at`) values (?, ?, ?, ?, ?)',
                'select * from `yjs_documents` where `project_id` = ?',
            ]);
            expect(Buffer.isBuffer(executed[0].parameters[1])).toBe(true);
            expect(executed[1].parameters).toEqual([5]);
        });

        it('upsertSnapshot inserts then reads back when no snapshot exists', async () => {
            useDriver('mysql');
            let selects = 0;
            const stored = { id: 2, project_id: 6, snapshot_version: '77' };
            const { recorded, executed } = await recordingDb('mysql', q => {
                if (!q.sql.startsWith('select')) return [];
                selects++;
                return selects === 1 ? [] : [stored];
            });

            const result = await upsertSnapshot(recorded, 6, new Uint8Array([4]), '77');

            expect(result).toEqual(stored as any);
            expect(executed.map(q => q.sql.split(' ')[0])).toEqual(['select', 'insert', 'select']);
            expect(executed[1].parameters.slice(0, 3)).toEqual([6, Buffer.from([4]), '77']);
        });

        it('createUpdate reads back the newest row carrying the inserted version', async () => {
            useDriver('mysql');
            const stored = { id: 11, project_id: 8, version: '123' };
            const { recorded, executed } = await recordingDb('mysql', q =>
                q.sql.startsWith('select') ? [stored] : [],
            );

            const result = await createUpdate(recorded, {
                project_id: 8,
                update_data: new Uint8Array([9]),
                version: '123',
                client_id: 'c1',
            });

            expect(result).toEqual(stored as any);
            expect(executed[1]).toEqual({
                sql: 'select * from `yjs_updates` where `project_id` = ? and `version` = ? order by `id` desc limit ?',
                parameters: [8, '123', 1],
            });
        });

        it('saveFullState deletes and re-inserts inside one transaction', async () => {
            useDriver('mysql');
            const { recorded, executed } = await recordingDb('mysql', q => {
                if (q.sql.startsWith('select count')) return [{ count: 2 }];
                if (q.sql.startsWith('select')) return [{ id: 1, project_id: 4 }];
                return [];
            });

            await saveFullState(recorded, 4, new Uint8Array([1]), 'client-x');

            expect(executed.map(q => q.sql.split(' ').slice(0, 2).join(' '))).toEqual([
                'BEGIN',
                'select count(`id`)',
                'delete from',
                'insert into',
                'select *',
                'COMMIT',
            ]);
        });

        it('createVersionSnapshot stores nulls for missing metadata and reads the row back', async () => {
            useDriver('mysql');
            const stored = { id: 3, project_id: 2, description: null, created_by: null };
            const { recorded, executed } = await recordingDb('mysql', q =>
                q.sql.startsWith('select') ? [stored] : [],
            );

            const result = await createVersionSnapshot(recorded, 2, new Uint8Array([5]));

            expect(result).toEqual(stored as any);
            expect(executed[0].sql).toBe(
                'insert into `yjs_version_history` (`project_id`, `snapshot_data`, `version`, `description`, `created_by`, `created_at`) values (?, ?, ?, ?, ?, ?)',
            );
            expect(executed[0].parameters[3]).toBeNull();
            expect(executed[0].parameters[4]).toBeNull();
            expect(executed[1].sql).toBe(
                'select * from `yjs_version_history` where `project_id` = ? and `version` = ? order by `id` desc limit ?',
            );
            expect(executed[1].parameters[1]).toBe(executed[0].parameters[2]);
        });
    });

    describe('MySQL insert-then-select fallbacks (real SQLite round-trip)', () => {
        let sqlite: Kysely<Database>;
        let projectId: number;

        beforeAll(async () => {
            sqlite = await createTestDb();
        });

        afterAll(async () => {
            await destroyTestDb(sqlite);
        });

        beforeEach(async () => {
            await cleanTestDb(sqlite);
            projectId = await seedTestProject(sqlite, await seedTestUser(sqlite));
            // Forces supportsReturning() to false while the queries still run on SQLite.
            useDriver('mysql');
        });

        it('createSnapshot and upsertSnapshot return the stored rows', async () => {
            const created = await createSnapshot(sqlite, {
                project_id: projectId,
                snapshot_data: new Uint8Array([1, 2]),
                snapshot_version: '100',
            });
            expect(created.project_id).toBe(projectId);
            expect(created.snapshot_version).toBe('100');
            expect(Array.from(created.snapshot_data)).toEqual([1, 2]);

            await deleteSnapshot(sqlite, projectId);
            const inserted = await upsertSnapshot(sqlite, projectId, new Uint8Array([3]), '200');
            expect(inserted.snapshot_version).toBe('200');
            expect(Array.from(inserted.snapshot_data)).toEqual([3]);

            const updated = await upsertSnapshot(sqlite, projectId, new Uint8Array([4]), '300');
            expect(updated.id).toBe(inserted.id);
            expect(updated.snapshot_version).toBe('300');
        });

        it('createUpdate returns the newest of two rows sharing a version', async () => {
            const first = await createUpdate(sqlite, {
                project_id: projectId,
                update_data: new Uint8Array([1]),
                version: '500',
                client_id: 'a',
            });
            const second = await createUpdate(sqlite, {
                project_id: projectId,
                update_data: new Uint8Array([2]),
                version: '500',
                client_id: 'b',
            });

            expect(second.id).toBeGreaterThan(first.id);
            expect(second.client_id).toBe('b');
            expect(Array.from(second.update_data)).toEqual([2]);
            expect(await countUpdates(sqlite, projectId)).toBe(2);
        });

        it('createVersionSnapshot returns the stored history entry', async () => {
            const entry = await createVersionSnapshot(sqlite, projectId, new Uint8Array([7]), 'Manual save');

            expect(entry.project_id).toBe(projectId);
            expect(entry.description).toBe('Manual save');
            expect(entry.created_by).toBeNull();
            expect(await getVersionById(sqlite, entry.id, projectId)).toEqual(entry);
        });
    });
});
