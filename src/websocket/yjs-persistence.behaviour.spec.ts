/**
 * Behavioural tests for the Yjs persistence service against a real in-memory SQLite database.
 *
 * The colocated yjs-persistence.spec.ts drives the service through hand-written query fakes. This file
 * injects a real Kysely database through configure() (keeping the real query implementations) so the
 * round-trip from Yjs updates -> yjs_updates / yjs_documents rows -> reconstructed Y.Doc is exercised
 * end to end. No mock.module(): only dependency injection and spyOn.
 *
 * Date.now() is replaced by a strictly increasing fake clock in every test, because update and snapshot
 * versions are millisecond timestamps and the real clock would make ordering-sensitive assertions flaky.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import type { Kysely } from 'kysely';
import * as Y from 'yjs';
import { cleanTestDb, createTestDb, destroyTestDb, seedTestProject, seedTestUser } from '../../test/helpers/test-db';
import * as queries from '../db/queries';
import type { Database } from '../db/types';
import {
    compactToSnapshot,
    configure,
    deleteAllUpdates,
    documentExists,
    getLatestVersion,
    loadAllUpdates,
    loadDocument,
    loadDocumentByUuid,
    loadDocumentEfficient,
    loadDocumentEfficientByUuid,
    loadUpdatesSince,
    pruneUpdatesBefore,
    reconstructDocument,
    resetDependencies,
    saveFullState,
    saveFullStateByUuid,
    saveIncrementalUpdate,
    saveIncrementalUpdateByUuid,
} from './yjs-persistence';

const PROJECT_UUID = '0123456789abcdef0123456789abcdef';
const CLOCK_START = 1_700_000_000_000;

describe('Yjs persistence with a real SQLite database', () => {
    let db: Kysely<Database>;
    let projectId: number;
    let clock: number;
    let dateNowSpy: ReturnType<typeof spyOn>;
    let consoleErrorSpy: ReturnType<typeof spyOn>;
    const docs: Y.Doc[] = [];

    /** Create a Y.Doc that is destroyed automatically after the test. */
    function trackedDoc(): Y.Doc {
        const doc = new Y.Doc();
        docs.push(doc);
        return doc;
    }

    /** Decode a persisted state into a fresh Y.Doc and return its "content" text. */
    function textOf(state: Uint8Array | null): string {
        expect(state).not.toBeNull();
        const doc = trackedDoc();
        Y.applyUpdate(doc, state as Uint8Array);
        return doc.getText('content').toString();
    }

    /** Record every incremental update a client document emits. */
    function recordUpdates(doc: Y.Doc): Uint8Array[] {
        const updates: Uint8Array[] = [];
        doc.on('update', (update: Uint8Array) => updates.push(update));
        return updates;
    }

    async function countRows(table: 'yjs_updates' | 'yjs_documents'): Promise<number> {
        const rows = await db.selectFrom(table).select('project_id').where('project_id', '=', projectId).execute();
        return rows.length;
    }

    beforeAll(async () => {
        db = await createTestDb();
    });

    afterAll(async () => {
        await destroyTestDb(db);
    });

    beforeEach(async () => {
        clock = CLOCK_START;
        dateNowSpy = spyOn(Date, 'now').mockImplementation(() => ++clock);
        consoleErrorSpy = spyOn(console, 'error').mockImplementation(() => {});
        await cleanTestDb(db);
        const userId = await seedTestUser(db);
        projectId = await seedTestProject(db, userId, { uuid: PROJECT_UUID, saved_once: 0 });
        configure({ db });
    });

    afterEach(() => {
        resetDependencies();
        dateNowSpy.mockRestore();
        consoleErrorSpy.mockRestore();
        for (const doc of docs.splice(0)) doc.destroy();
    });

    describe('full state round-trip', () => {
        it('persists a full state by UUID and reloads the same document content', async () => {
            const client = trackedDoc();
            client.getText('content').insert(0, 'Hello world');
            client.getMap('meta').set('title', 'Course');

            const saved = await saveFullStateByUuid(PROJECT_UUID, Y.encodeStateAsUpdate(client), 'client-a');

            expect(saved).toBe(true);
            const row = await db
                .selectFrom('yjs_updates')
                .select(['client_id'])
                .where('project_id', '=', projectId)
                .executeTakeFirstOrThrow();
            expect(row.client_id).toBe('client-a');

            const reloaded = trackedDoc();
            Y.applyUpdate(reloaded, (await loadDocumentByUuid(PROJECT_UUID)) as Uint8Array);
            expect(reloaded.getText('content').toString()).toBe('Hello world');
            expect(reloaded.getMap('meta').get('title')).toBe('Course');
        });

        it('does not mark the project as saved when auto-persisting', async () => {
            const client = trackedDoc();
            client.getText('content').insert(0, 'draft');

            await saveFullStateByUuid(PROJECT_UUID, Y.encodeStateAsUpdate(client));

            const project = await db
                .selectFrom('projects')
                .select('saved_once')
                .where('id', '=', projectId)
                .executeTakeFirstOrThrow();
            expect(project.saved_once).toBe(0);
        });

        it('replaces the previous state instead of accumulating rows on repeated saves', async () => {
            const first = trackedDoc();
            first.getText('content').insert(0, 'first version');
            await saveFullState(projectId, Y.encodeStateAsUpdate(first));

            const second = trackedDoc();
            second.getText('content').insert(0, 'second version');
            await saveFullState(projectId, Y.encodeStateAsUpdate(second));

            expect(await countRows('yjs_updates')).toBe(1);
            expect(textOf(await loadDocument(projectId))).toBe('second version');
        });

        it('returns false and writes nothing when the UUID is unknown', async () => {
            const client = trackedDoc();
            client.getText('content').insert(0, 'orphan');

            const saved = await saveFullStateByUuid('ffffffffffffffffffffffffffffffff', Y.encodeStateAsUpdate(client));

            expect(saved).toBe(false);
            expect(await db.selectFrom('yjs_updates').selectAll().execute()).toHaveLength(0);
            expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Project not found'));
        });
    });

    describe('incremental updates', () => {
        it('stores each client delta and reconstructs the document from them', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            const text = client.getText('content');
            text.insert(0, 'abc');
            text.insert(3, 'def');
            text.delete(0, 1);

            const results = [];
            for (const update of updates) {
                results.push(await saveIncrementalUpdate(projectId, update, 'client-a'));
            }

            expect(results.map(r => r.compacted)).toEqual([false, false, false]);
            expect(results.map(r => r.bytesStored)).toEqual(updates.map(u => u.length));
            expect(await countRows('yjs_updates')).toBe(3);
            expect(await countRows('yjs_documents')).toBe(0);
            expect(textOf(await loadDocumentEfficient(projectId))).toBe('bcdef');

            const rebuilt = await reconstructDocument(projectId);
            docs.push(rebuilt);
            expect(rebuilt.getText('content').toString()).toBe('bcdef');
        });

        it('returns updates in version order and filters by the requested version', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'one');
            client.getText('content').insert(3, 'two');

            for (const update of updates) await saveIncrementalUpdate(projectId, update);

            const all = await loadAllUpdates(projectId);
            expect(all.map(u => Array.from(u))).toEqual(updates.map(u => Array.from(u)));

            const latest = await getLatestVersion(projectId);
            const firstVersion = (
                await db
                    .selectFrom('yjs_updates')
                    .select('version')
                    .where('project_id', '=', projectId)
                    .orderBy('id')
                    .executeTakeFirstOrThrow()
            ).version;
            const since = await loadUpdatesSince(projectId, firstVersion);
            expect(since.map(u => Array.from(u))).toEqual([Array.from(updates[1])]);
            expect(await loadUpdatesSince(projectId, latest)).toEqual([]);
        });

        it('merges concurrent edits from two clients saved at the same time', async () => {
            const alice = trackedDoc();
            const bob = trackedDoc();
            const aliceUpdates = recordUpdates(alice);
            const bobUpdates = recordUpdates(bob);
            alice.getMap('pages').set('alice', 'Page by Alice');
            bob.getMap('pages').set('bob', 'Page by Bob');

            const results = await Promise.all([
                saveIncrementalUpdate(projectId, aliceUpdates[0], 'alice'),
                saveIncrementalUpdate(projectId, bobUpdates[0], 'bob'),
            ]);

            expect(results.every(r => r.success)).toBe(true);
            const merged = trackedDoc();
            Y.applyUpdate(merged, (await loadDocumentEfficient(projectId)) as Uint8Array);
            expect(merged.getMap('pages').toJSON()).toEqual({ alice: 'Page by Alice', bob: 'Page by Bob' });
        });

        it('is idempotent when the same update is persisted twice', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'once');

            await saveIncrementalUpdate(projectId, updates[0]);
            await saveIncrementalUpdate(projectId, updates[0]);

            expect(await countRows('yjs_updates')).toBe(2);
            expect(textOf(await loadDocumentEfficient(projectId))).toBe('once');
        });

        it('returns null by UUID for an unknown project without touching the database', async () => {
            const result = await saveIncrementalUpdateByUuid(
                'ffffffffffffffffffffffffffffffff',
                new Uint8Array([0, 0]),
            );

            expect(result).toBeNull();
            expect(await db.selectFrom('yjs_updates').selectAll().execute()).toHaveLength(0);
        });
    });

    describe('compaction', () => {
        it('compacts automatically once the update-count threshold is reached', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            const text = client.getText('content');
            // Server config compacts at 50 updates.
            for (let i = 0; i < 50; i++) text.insert(text.length, String(i % 10));
            expect(updates).toHaveLength(50);

            const results = [];
            for (const update of updates) {
                results.push(await saveIncrementalUpdateByUuid(PROJECT_UUID, update));
            }

            expect(results.slice(0, 49).every(r => r?.compacted === false)).toBe(true);
            expect(results[49]?.compacted).toBe(true);
            expect(await countRows('yjs_updates')).toBe(0);
            expect(await countRows('yjs_documents')).toBe(1);
            expect(textOf(await loadDocumentEfficientByUuid(PROJECT_UUID))).toBe(text.toString());
        });

        it('compacts automatically once the byte threshold is reached', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            // Server config compacts at 512 KiB of stored updates.
            client.getText('content').insert(0, 'x'.repeat(600 * 1024));

            const result = await saveIncrementalUpdate(projectId, updates[0]);

            expect(result.compacted).toBe(true);
            expect(await countRows('yjs_updates')).toBe(0);
            expect(textOf(await loadDocument(projectId))).toHaveLength(600 * 1024);
        });

        it('folds an existing snapshot and newer updates into a single snapshot', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'base');
            await saveIncrementalUpdate(projectId, updates[0]);
            await compactToSnapshot(projectId);

            client.getText('content').insert(4, '+more');
            await saveIncrementalUpdate(projectId, updates[1]);
            await compactToSnapshot(projectId);

            expect(await countRows('yjs_updates')).toBe(0);
            expect(await countRows('yjs_documents')).toBe(1);
            expect(textOf(await loadDocumentEfficient(projectId))).toBe('base+more');
        });

        it('leaves the database untouched when there is nothing to compact', async () => {
            await compactToSnapshot(projectId);

            expect(await countRows('yjs_documents')).toBe(0);
            expect(await loadDocument(projectId)).toBeNull();
            expect(await loadDocumentEfficient(projectId)).toBeNull();
        });

        it('loads a snapshot plus later updates through both loaders', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'snap');
            await saveIncrementalUpdate(projectId, updates[0]);
            await compactToSnapshot(projectId);
            client.getText('content').insert(4, 'shot');
            await saveIncrementalUpdate(projectId, updates[1]);

            expect(await countRows('yjs_documents')).toBe(1);
            expect(await countRows('yjs_updates')).toBe(1);
            expect(textOf(await loadDocument(projectId))).toBe('snapshot');
            expect(textOf(await loadDocumentEfficient(projectId))).toBe('snapshot');
            expect(textOf(await loadDocumentByUuid(PROJECT_UUID))).toBe('snapshot');
        });

        it('ignores stored updates whose version is not newer than the snapshot', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'kept');
            await saveIncrementalUpdate(projectId, updates[0]);
            await compactToSnapshot(projectId);
            const snapshot = await db
                .selectFrom('yjs_documents')
                .select('snapshot_version')
                .where('project_id', '=', projectId)
                .executeTakeFirstOrThrow();

            const stale = trackedDoc();
            const staleUpdates = recordUpdates(stale);
            stale.getText('content').insert(0, 'stale');
            await db
                .insertInto('yjs_updates')
                .values({
                    project_id: projectId,
                    update_data: staleUpdates[0],
                    version: String(Number(snapshot.snapshot_version) - 1),
                    client_id: null,
                    created_at: CLOCK_START,
                })
                .execute();

            expect(textOf(await loadDocument(projectId))).toBe('kept');
            expect(textOf(await loadDocumentEfficient(projectId))).toBe('kept');
        });

        it('keeps an update saved in the same millisecond as the compaction snapshot', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'A');
            await saveIncrementalUpdate(projectId, updates[0]);

            dateNowSpy.mockImplementation(() => clock);
            await compactToSnapshot(projectId);
            client.getText('content').insert(1, 'B');
            await saveIncrementalUpdate(projectId, updates[1]);

            expect(textOf(await loadDocumentEfficient(projectId))).toBe('AB');
        });

        it('neither skips nor prunes an update stored while a compaction is running', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'A');
            await saveIncrementalUpdate(projectId, updates[0]);
            // A collaborator's update lands after compaction has read the rows, in the same millisecond
            // as the newest compacted update, so it is neither in the snapshot nor newer than it.
            dateNowSpy.mockImplementation(() => clock);
            client.getText('content').insert(1, 'B');
            await saveIncrementalUpdate(projectId, updates[1]);
            client.getText('content').insert(2, 'C');
            configure({
                db,
                queries: {
                    ...queries,
                    loadDocumentWithUpdates: async (database, id) => {
                        const stored = await queries.loadDocumentWithUpdates(database, id);
                        await queries.saveIncrementalUpdate(database, id, updates[2]);
                        return stored;
                    },
                },
            });
            await compactToSnapshot(projectId);
            configure({ db });

            expect(await countRows('yjs_updates')).toBe(1);
            expect(textOf(await loadDocument(projectId))).toBe('ABC');
            expect(textOf(await loadDocumentEfficient(projectId))).toBe('ABC');

            await compactToSnapshot(projectId);
            expect(await countRows('yjs_updates')).toBe(0);
            expect(textOf(await loadDocumentEfficient(projectId))).toBe('ABC');
        });
    });

    describe('corrupt data and database failures', () => {
        it('returns null instead of a partial document when a stored update is corrupt', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'valid');
            await saveIncrementalUpdate(projectId, updates[0]);
            await saveIncrementalUpdate(projectId, new Uint8Array([255, 255, 255, 255]));

            expect(await loadDocument(projectId)).toBeNull();
            expect(await loadDocumentEfficient(projectId)).toBeNull();
            expect(consoleErrorSpy).toHaveBeenCalledWith(
                expect.stringContaining(`Failed to load project ${projectId}`),
                expect.any(String),
            );

            const rebuilt = await reconstructDocument(projectId);
            docs.push(rebuilt);
            expect(rebuilt.getText('content').toString()).toBe('');
        });

        it('keeps the stored updates when compaction hits a corrupt update', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'valid');
            await saveIncrementalUpdate(projectId, updates[0]);
            await saveIncrementalUpdate(projectId, new Uint8Array([1, 2, 3]));

            await expect(compactToSnapshot(projectId)).rejects.toThrow();

            expect(await countRows('yjs_updates')).toBe(2);
            expect(await countRows('yjs_documents')).toBe(0);
        });

        it('stores the update but rejects when the triggered compaction fails', async () => {
            await saveIncrementalUpdate(projectId, new Uint8Array([1, 2, 3]));
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'y'.repeat(600 * 1024));

            await expect(saveIncrementalUpdate(projectId, updates[0])).rejects.toThrow();

            expect(await countRows('yjs_updates')).toBe(2);
            expect(consoleErrorSpy).toHaveBeenCalledWith(
                expect.stringContaining(`Failed to save incremental update for project ${projectId}`),
                expect.any(String),
            );
        });

        describe('with a closed database', () => {
            let closedDb: Kysely<Database>;

            beforeEach(async () => {
                closedDb = await createTestDb();
                await closedDb.destroy();
                configure({ db: closedDb });
            });

            it('propagates write failures and reports them', async () => {
                await expect(saveFullState(projectId, new Uint8Array([0, 0]))).rejects.toThrow();
                await expect(saveIncrementalUpdate(projectId, new Uint8Array([0, 0]))).rejects.toThrow();
                await expect(deleteAllUpdates(projectId)).rejects.toThrow();
                await expect(pruneUpdatesBefore(projectId, '1')).rejects.toThrow();
                await expect(compactToSnapshot(projectId)).rejects.toThrow();
                expect(consoleErrorSpy).toHaveBeenCalledWith(
                    expect.stringContaining(`Failed to save for project ${projectId}`),
                    expect.any(String),
                );
            });

            it('rejects update listing but degrades loads to null', async () => {
                await expect(loadUpdatesSince(projectId)).rejects.toThrow();
                expect(await loadDocument(projectId)).toBeNull();
                expect(await loadDocumentEfficient(projectId)).toBeNull();
            });
        });
    });

    describe('cleanup', () => {
        it('deletes every stored update for the project only', async () => {
            const otherProject = await seedTestProject(db, await seedTestUser(db, { email: 'other@example.com' }), {
                uuid: 'abcdefabcdefabcdefabcdefabcdefab',
            });
            await saveIncrementalUpdate(projectId, new Uint8Array([0, 0]));
            await saveIncrementalUpdate(otherProject, new Uint8Array([0, 0]));
            expect(await documentExists(projectId)).toBe(true);

            expect(await deleteAllUpdates(projectId)).toBe(1);

            expect(await documentExists(projectId)).toBe(false);
            expect(await documentExists(otherProject)).toBe(true);
        });

        it('prunes only the updates older than the given version', async () => {
            const client = trackedDoc();
            const updates = recordUpdates(client);
            client.getText('content').insert(0, 'old');
            client.getText('content').insert(3, 'new');
            for (const update of updates) await saveIncrementalUpdate(projectId, update);
            const latest = await getLatestVersion(projectId);

            expect(await pruneUpdatesBefore(projectId, latest)).toBe(1);

            const remaining = await loadAllUpdates(projectId);
            expect(remaining.map(u => Array.from(u))).toEqual([Array.from(updates[1])]);
        });
    });
});
