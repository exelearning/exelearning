/**
 * Tests for the browser import adapter's runtime-policy handling (#2193).
 *
 * The adapter is the boundary between the environment-agnostic core importer
 * and the frontend, which knows the runtime. It must:
 *  - inspect the archive before inflating anything,
 *  - reject archives over the resolved hard limit with a structured error,
 *  - ask for confirmation only for entries in the controlled large range,
 *  - never mutate project state (or run the beforeImport hook) on rejection or
 *    cancellation,
 *  - apply the injected limits fresh on every call (no stale cached policy).
 */
import { describe, it, expect, afterEach, jest, spyOn } from 'bun:test';
import * as Y from 'yjs';

import { BrowserElpxImporter, createBrowserImporter } from './index';
import {
    CONSERVATIVE_ZIP_LIMITS,
    DESKTOP_CONFIRM_ENTRY_BYTES,
    DESKTOP_ZIP_LIMITS,
    ZipLimitError,
    ImportCancelledError,
    formatBytes,
    getZipLimitsForRuntime,
} from '../importPolicy';
import { LEGACY_TYPE_MAP, LegacyHandlerRegistry, getLegacyTypeName } from '../legacy-handlers/HandlerRegistry';
import { NotaHandler } from '../legacy-handlers/NotaHandler';

const MiB = 1024 * 1024;
const minimalContentXml = '<?xml version="1.0" encoding="UTF-8"?><odeProperties></odeProperties>';

async function buildElpx(payloadBytes: number, entryName = 'content/resources/video.mp4'): Promise<Uint8Array> {
    const fflate = await import('fflate');
    return fflate.zipSync(
        {
            'content.xml': new TextEncoder().encode(minimalContentXml),
            [entryName]: new Uint8Array(payloadBytes),
        },
        { level: 6 },
    );
}

function makeFile(bytes: Uint8Array): File {
    return new File([new Uint8Array(bytes)], 'project.elpx');
}

function makeManager(): { manager: Parameters<typeof createBrowserImporter>[0]; ydoc: Y.Doc } {
    const ydoc = new Y.Doc();
    const manager = {
        getDoc: () => ydoc,
        getNavigation: () => ydoc.getArray('navigation'),
        getMetadata: () => ydoc.getMap('metadata'),
        projectId: 'test',
    };
    return { manager, ydoc };
}

describe('BrowserElpxImporter runtime policy', () => {
    it('rejects an entry over the resolved hard limit with a structured error and no mutation', async () => {
        const zip = await buildElpx(2 * MiB);
        const { manager, ydoc } = makeManager();
        const importer = createBrowserImporter(manager, null);

        let beforeImportRan = false;
        let caught: ZipLimitError | null = null;
        try {
            await importer.importFromFile(makeFile(zip), {
                zipLimits: { maxEntryBytes: 1 * MiB },
                beforeImport: () => {
                    beforeImportRan = true;
                },
            });
        } catch (err) {
            caught = err as ZipLimitError;
        }

        expect(caught).toBeInstanceOf(ZipLimitError);
        expect(caught?.details.kind).toBe('entry-size');
        expect(caught?.details.entryName).toBe('content/resources/video.mp4');
        expect(beforeImportRan).toBe(false);
        expect(ydoc.getArray('navigation').length).toBe(0);
        ydoc.destroy();
    });

    it('asks for confirmation for an entry in the controlled range, then imports on accept', async () => {
        const zip = await buildElpx(2 * MiB);
        const { manager, ydoc } = makeManager();
        const importer = createBrowserImporter(manager, null);

        let confirmInfo = null as { entryName: string; entryBytes: number } | null; // set in the callback
        let beforeImportRan = false;
        const result = await importer.importFromFile(makeFile(zip), {
            zipLimits: { maxEntryBytes: 4 * MiB, maxTotalBytes: 8 * MiB },
            confirmEntryThreshold: 1 * MiB,
            onConfirmLargeEntry: info => {
                confirmInfo = info;
                return true;
            },
            beforeImport: () => {
                beforeImportRan = true;
            },
        });

        expect(confirmInfo).not.toBeNull();
        expect(confirmInfo?.entryName).toBe('content/resources/video.mp4');
        expect(confirmInfo?.entryBytes).toBe(2 * MiB);
        expect(beforeImportRan).toBe(true);
        expect(result).toBeDefined();
        ydoc.destroy();
    });

    it('cancelling the confirmation aborts without importing or running beforeImport', async () => {
        const zip = await buildElpx(2 * MiB);
        const { manager, ydoc } = makeManager();
        const importer = createBrowserImporter(manager, null);

        let beforeImportRan = false;
        let caught: unknown = null;
        try {
            await importer.importFromFile(makeFile(zip), {
                zipLimits: { maxEntryBytes: 4 * MiB, maxTotalBytes: 8 * MiB },
                confirmEntryThreshold: 1 * MiB,
                onConfirmLargeEntry: () => false,
                beforeImport: () => {
                    beforeImportRan = true;
                },
            });
        } catch (err) {
            caught = err;
        }

        expect(caught).toBeInstanceOf(ImportCancelledError);
        expect(beforeImportRan).toBe(false);
        expect(ydoc.getArray('navigation').length).toBe(0);
        ydoc.destroy();
    });

    it('does not ask for confirmation when no entry exceeds the threshold', async () => {
        const zip = await buildElpx(1024);
        const { manager, ydoc } = makeManager();
        const importer = createBrowserImporter(manager, null);

        let confirmCalls = 0;
        await importer.importFromFile(makeFile(zip), {
            zipLimits: { maxEntryBytes: 4 * MiB, maxTotalBytes: 8 * MiB },
            confirmEntryThreshold: 1 * MiB,
            onConfirmLargeEntry: () => {
                confirmCalls += 1;
                return true;
            },
        });

        expect(confirmCalls).toBe(0);
        ydoc.destroy();
    });

    it('clears IndexedDB (debug option) only after the gate passes', async () => {
        const zip = await buildElpx(1024);
        const { manager, ydoc } = makeManager();
        // A minimal AssetManager-like so buildImporter can construct a handler.
        const assetManager = {
            init: async () => {},
            extractAssetsFromZip: async () => new Map<string, string>(),
            convertContextPathToAssetRefs: (html: string) => html,
            preloadAllAssets: async () => 0,
        };
        const importer = createBrowserImporter(manager, assetManager);

        let deletedDb = '';
        const originalIndexedDB = (globalThis as { indexedDB?: unknown }).indexedDB;
        (globalThis as { indexedDB?: unknown }).indexedDB = {
            deleteDatabase: (name: string) => {
                deletedDb = name;
                const req: { onsuccess?: () => void; onerror?: () => void; onblocked?: () => void } = {};
                queueMicrotask(() => req.onsuccess?.());
                return req;
            },
        };

        try {
            await importer.importFromFile(makeFile(zip), {
                clearIndexedDB: true,
                zipLimits: { maxEntryBytes: 4 * MiB, maxTotalBytes: 8 * MiB },
            });
        } finally {
            (globalThis as { indexedDB?: unknown }).indexedDB = originalIndexedDB;
        }

        expect(deletedDb).toBe('exelearning-project-test');
        ydoc.destroy();
    });

    it('applies the injected policy fresh on every call (no stale cached limits)', async () => {
        const zip = await buildElpx(2 * MiB);
        const { manager, ydoc } = makeManager();
        const importer = createBrowserImporter(manager, null);

        // First call: desktop-style policy accepts the 2 MiB entry (no confirm).
        await importer.importFromFile(makeFile(zip), {
            zipLimits: { maxEntryBytes: 4 * MiB, maxTotalBytes: 8 * MiB },
        });

        // Second call on the SAME adapter: conservative policy must reject it,
        // proving the first (larger) policy was not retained.
        await expect(
            importer.importFromFile(makeFile(zip), {
                zipLimits: { maxEntryBytes: 1 * MiB },
            }),
        ).rejects.toBeInstanceOf(ZipLimitError);
        ydoc.destroy();
    });
});

// Narrow view of the browser globals the adapter reads, so the fakes need not implement the DOM types.
const browserGlobal = globalThis as unknown as { window?: Record<string, unknown>; indexedDB?: unknown };

function makeAssetManager() {
    return {
        init: async () => {},
        extractAssetsFromZip: async () => new Map<string, string>(),
        convertContextPathToAssetRefs: (html: string) => html,
        preloadAllAssets: async () => 0,
    };
}

type FakeRequest = { error?: unknown; onsuccess?: () => void; onerror?: () => void; onblocked?: () => void };

/** Installs a fake indexedDB whose deleteDatabase request settles via `settle` on the next microtask. */
function installIndexedDB(settle: (req: FakeRequest) => void): { deleted: string[]; restore: () => void } {
    const original = browserGlobal.indexedDB;
    const deleted: string[] = [];
    browserGlobal.indexedDB = {
        deleteDatabase: (name: string) => {
            deleted.push(name);
            const req: FakeRequest = {};
            queueMicrotask(() => settle(req));
            return req;
        },
    };
    return { deleted, restore: () => (browserGlobal.indexedDB = original) };
}

const desktopLimits = { maxEntryBytes: 4 * MiB, maxTotalBytes: 8 * MiB };

describe('BrowserElpxImporter logging and IndexedDB reset', () => {
    afterEach(() => {
        delete browserGlobal.window;
        jest.useRealTimers();
    });

    it('logs through window.Logger when the page provides one', async () => {
        const messages: unknown[][] = [];
        const consoleLog = spyOn(console, 'log');
        browserGlobal.window = {
            Logger: { log: (...args: unknown[]) => messages.push(args), warn: () => {}, error: () => {} },
        };
        const { manager, ydoc } = makeManager();

        try {
            await createBrowserImporter(manager, null).importFromFile(makeFile(await buildElpx(1024)), {
                zipLimits: desktopLimits,
            });
            expect(messages[0]).toEqual(['[BrowserElpxImporter] Importing project.elpx...']);
            expect(consoleLog.mock.calls.some(call => String(call[0]).includes('[BrowserElpxImporter]'))).toBe(false);
        } finally {
            consoleLog.mockRestore();
            ydoc.destroy();
        }
    });

    it('falls back to console when window has no Logger', async () => {
        const consoleLog = spyOn(console, 'log').mockImplementation(() => {});
        browserGlobal.window = {};
        const { manager, ydoc } = makeManager();

        try {
            await createBrowserImporter(manager, null).importFromFile(makeFile(await buildElpx(1024)), {
                zipLimits: desktopLimits,
            });
            expect(consoleLog).toHaveBeenCalledWith('[BrowserElpxImporter] Importing project.elpx...');
        } finally {
            consoleLog.mockRestore();
            ydoc.destroy();
        }
    });

    it('warns and still imports when clearing IndexedDB fails', async () => {
        const failure = new Error('blocked by browser');
        const idb = installIndexedDB(req => {
            req.error = failure;
            req.onerror?.();
        });
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        const order: string[] = [];
        const { manager, ydoc } = makeManager();

        try {
            const result = await createBrowserImporter(manager, makeAssetManager()).importFromFile(
                makeFile(await buildElpx(1024)),
                { clearIndexedDB: true, zipLimits: desktopLimits, beforeImport: () => void order.push('beforeImport') },
            );
            expect(idb.deleted).toEqual(['exelearning-project-test']);
            expect(warn).toHaveBeenCalledWith('[BrowserElpxImporter] Failed to clear IndexedDB:', failure);
            expect(order).toEqual(['beforeImport']);
            expect(result).toBeDefined();
        } finally {
            idb.restore();
            warn.mockRestore();
            ydoc.destroy();
        }
    });

    it('waits one second when the IndexedDB deletion is blocked, then continues', async () => {
        let markBlocked: () => void = () => {};
        const blocked = new Promise<void>(resolve => (markBlocked = resolve));
        const idb = installIndexedDB(req => {
            req.onblocked?.();
            markBlocked();
        });
        let beforeImportRan = false;
        const { manager, ydoc } = makeManager();
        const zip = await buildElpx(1024);
        jest.useFakeTimers();

        try {
            const pending = createBrowserImporter(manager, makeAssetManager()).importFromFile(makeFile(zip), {
                clearIndexedDB: true,
                zipLimits: desktopLimits,
                beforeImport: () => {
                    beforeImportRan = true;
                },
            });
            await blocked;
            await Promise.resolve();

            jest.advanceTimersByTime(999);
            await Promise.resolve();
            expect(beforeImportRan).toBe(false);

            jest.advanceTimersByTime(1);
            jest.useRealTimers();
            await pending;
            expect(beforeImportRan).toBe(true);
            expect(idb.deleted).toEqual(['exelearning-project-test']);
        } finally {
            idb.restore();
            ydoc.destroy();
        }
    });

    it('does not touch IndexedDB without an asset manager', async () => {
        const idb = installIndexedDB(req => req.onsuccess?.());
        const { manager, ydoc } = makeManager();

        try {
            await createBrowserImporter(manager, null).importFromFile(makeFile(await buildElpx(1024)), {
                clearIndexedDB: true,
                zipLimits: desktopLimits,
            });
            expect(idb.deleted).toEqual([]);
        } finally {
            idb.restore();
            ydoc.destroy();
        }
    });
});

describe('browser bundle window exposure', () => {
    afterEach(() => {
        delete browserGlobal.window;
    });

    /** Evaluates a fresh copy of the entry point with a `window` global, as the browser bundle does. */
    async function loadInBrowser() {
        const consoleLog = spyOn(console, 'log').mockImplementation(() => {});
        browserGlobal.window = {};
        try {
            const mod = await import(`./index?window-exposure-${Math.random()}`);
            return { mod, win: browserGlobal.window, logged: consoleLog.mock.calls.map(call => [...call]) };
        } finally {
            consoleLog.mockRestore();
        }
    }

    it('does not touch the global scope when imported outside a browser', () => {
        expect(browserGlobal.window).toBeUndefined();
        expect(BrowserElpxImporter).toBeDefined();
    });

    it('publishes the registry, importers and factory on window', async () => {
        const { mod, win, logged } = await loadInBrowser();

        expect(win.LegacyHandlerRegistry).toBe(LegacyHandlerRegistry);
        expect(win.LEGACY_TYPE_MAP).toBe(LEGACY_TYPE_MAP);
        expect(win.getLegacyTypeName).toBe(getLegacyTypeName);
        expect(win.ElpxImporter).toBe(mod.BrowserElpxImporter);
        expect(win.ElpxImporterCore).toBe(mod.ElpxImporter);
        expect(win.BrowserAssetHandler).toBe(mod.BrowserAssetHandler);
        expect(win.createBrowserImporter).toBe(mod.createBrowserImporter);
        expect(logged).toContainEqual(['[SharedImporters] Browser import system loaded (with unified ElpxImporter)']);
    });

    it('exposes the shared import policy as window.ExeImportPolicy', async () => {
        const { win } = await loadInBrowser();
        const policy = win.ExeImportPolicy as Record<string, unknown>;

        expect(policy.CONSERVATIVE_ZIP_LIMITS).toBe(CONSERVATIVE_ZIP_LIMITS);
        expect(policy.DESKTOP_ZIP_LIMITS).toBe(DESKTOP_ZIP_LIMITS);
        expect(policy.DESKTOP_CONFIRM_ENTRY_BYTES).toBe(DESKTOP_CONFIRM_ENTRY_BYTES);
        expect(policy.getZipLimitsForRuntime).toBe(getZipLimitsForRuntime);
        expect(policy.formatBytes).toBe(formatBytes);
        expect(policy.ZipLimitError).toBe(ZipLimitError);
        expect(policy.ImportCancelledError).toBe(ImportCancelledError);
        expect(typeof policy.inspectZipArchive).toBe('function');
        expect(typeof policy.validateZipLimits).toBe('function');
        expect(typeof policy.assertInspectionWithinLimits).toBe('function');
        expect(typeof policy.getDesktopExportCompatibility).toBe('function');
    });

    it('groups every export under window.SharedImporters, sharing the policy object', async () => {
        const { mod, win } = await loadInBrowser();
        const shared = win.SharedImporters as Record<string, unknown>;

        expect(shared.importPolicy).toBe(win.ExeImportPolicy);
        expect(shared.ElpxImporter).toBe(mod.BrowserElpxImporter);
        expect(shared.createBrowserAssetHandler).toBe(mod.createBrowserAssetHandler);
        expect(shared.BaseLegacyHandler).toBe(mod.BaseLegacyHandler);
        expect(shared.NotaHandler).toBe(NotaHandler);
        const handlerNames = Object.keys(shared).filter(
            key => /^[A-Z]\w*Handler$/.test(key) && !['BrowserAssetHandler', 'BaseLegacyHandler'].includes(key),
        );
        expect(handlerNames.sort()).toEqual([
            'CaseStudyHandler',
            'DefaultHandler',
            'DropdownHandler',
            'ExternalUrlHandler',
            'FileAttachHandler',
            'FillHandler',
            'FpdSolvedExerciseHandler',
            'FreeTextHandler',
            'GalleryHandler',
            'GameHandler',
            'GeogebraHandler',
            'ImageMagnifierHandler',
            'InteractiveVideoHandler',
            'MultichoiceHandler',
            'NotaHandler',
            'RssHandler',
            'ScormTestHandler',
            'TrueFalseHandler',
            'WikipediaHandler',
        ]);
        for (const name of handlerNames) {
            expect(shared[name]).toBe(mod[name]);
        }
    });

    it('the window factory builds a working importer over a Yjs document', async () => {
        const { win } = await loadInBrowser();
        const consoleLog = spyOn(console, 'log').mockImplementation(() => {});
        const { manager, ydoc } = makeManager();
        const factory = win.createBrowserImporter as typeof createBrowserImporter;

        try {
            const importer = factory(manager, null);
            expect(importer).toBeInstanceOf(win.ElpxImporter as typeof BrowserElpxImporter);
            await expect(
                importer.importFromFile(makeFile(await buildElpx(2 * MiB)), { zipLimits: { maxEntryBytes: MiB } }),
            ).rejects.toBeInstanceOf(ZipLimitError);
            expect(ydoc.getArray('navigation').length).toBe(0);
        } finally {
            consoleLog.mockRestore();
            ydoc.destroy();
        }
    });
});
