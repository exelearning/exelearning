/**
 * ElpxImporter Unit Tests
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import { DOMParser } from '@xmldom/xmldom';
import * as Y from 'yjs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { existsSync, mkdirSync, rmSync } from 'fs';

import { ElpxImporter, ZipLimitError, DEFAULT_ZIP_LIMITS, inspectZipArchive } from './ElpxImporter';
import { FileSystemAssetHandler } from './FileSystemAssetHandler';
import type { ElpxImportOptions, Logger } from './interfaces';
import { YjsDocumentAdapter } from '../export/adapters/YjsDocumentAdapter';
import { generateOdeXml } from '../export/generators/OdeXmlGenerator';

// Silent logger for tests
const silentLogger: Logger = {
    log: () => {},
    warn: () => {},
    error: () => {},
};

describe('ElpxImporter', () => {
    let testDir: string;

    beforeEach(() => {
        testDir = path.join('/tmp', `elp-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
        if (!existsSync(testDir)) {
            mkdirSync(testDir, { recursive: true });
        }
    });

    afterEach(() => {
        if (existsSync(testDir)) {
            rmSync(testDir, { recursive: true, force: true });
        }
    });

    /** Minimal content.xml holding one page, one block and one activity. */
    const buildSingleComponentPackage = (ideviceType: string, htmlView: string, jsonProperties: string) =>
        new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<userPreferences></userPreferences>
<odeResources></odeResources>
<odeProperties>
  <odeProperty><key>pp_title</key><value>Stale template</value></odeProperty>
</odeProperties>
<odeNavStructures>
  <odeNavStructure>
    <odePageId>page-1</odePageId><odeParentPageId></odeParentPageId>
    <pageName>Page</pageName><odeNavStructureOrder>0</odeNavStructureOrder>
    <odeNavStructureProperties></odeNavStructureProperties>
    <odePagStructures>
      <odePagStructure>
        <odePageId>page-1</odePageId><odeBlockId>block-1</odeBlockId>
        <blockName>Block</blockName><iconName></iconName>
        <odePagStructureOrder>0</odePagStructureOrder>
        <odePagStructureProperties></odePagStructureProperties>
        <odeComponents>
          <odeComponent>
            <odePageId>page-1</odePageId><odeBlockId>block-1</odeBlockId>
            <odeIdeviceId>component-1</odeIdeviceId>
            <odeIdeviceTypeName>${ideviceType}</odeIdeviceTypeName>
            <htmlView><![CDATA[${htmlView}]]></htmlView>
            <jsonProperties><![CDATA[${jsonProperties}]]></jsonProperties>
            <odeComponentsOrder>0</odeComponentsOrder>
            <odeComponentsProperties></odeComponentsProperties>
          </odeComponent>
        </odeComponents>
      </odePagStructure>
    </odePagStructures>
  </odeNavStructure>
</odeNavStructures>
</ode>`);

    /** Archive whose first entry holds 4096 stored bytes and declares 0 in the central directory. */
    const buildZipWithFalseSize = async () => {
        const fflate = await import('fflate');
        const zip = fflate.zipSync(
            { 'stored.bin': new Uint8Array(4096), 'content.xml': new TextEncoder().encode('<ode></ode>') },
            { level: 0 },
        );
        const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
        view.setUint32(view.getUint32(zip.length - 22 + 16, true) + 24, 0, true);
        return zip;
    };

    const importSingleComponent = async (ideviceType: string, htmlView: string, jsonProperties: string) => {
        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);
        const result = await importer.importFromZipContents({
            'content.xml': buildSingleComponentPackage(ideviceType, htmlView, jsonProperties),
        });
        const page = ydoc.getArray('navigation').get(0) as Y.Map<unknown>;
        const block = (page.get('blocks') as Y.Array<unknown>).get(0) as Y.Map<unknown>;
        const component = (block.get('components') as Y.Array<unknown>).get(0) as Y.Map<unknown>;
        return { result, jsonProperties: component.get('jsonProperties') as string | undefined, ydoc };
    };

    describe('importFromBuffer', () => {
        it('should import a basic ELP file', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            expect(result.pages).toBeGreaterThan(0);
            expect(result.blocks).toBeGreaterThan(0);
            expect(result.components).toBeGreaterThan(0);

            // Verify Y.Doc structure
            const navigation = ydoc.getArray('navigation');
            expect(navigation.length).toBe(result.pages);

            // Verify metadata was set
            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('title')).toBeTruthy();

            // Cleanup
            ydoc.destroy();
        });

        it('should set correct metadata from ELP file', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromBuffer(new Uint8Array(elpBuffer));

            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('title')).toBe('Main title');
            expect(metadata.get('theme')).toBe('base');

            ydoc.destroy();
        });

        it('should import pages with correct hierarchy', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            const navigation = ydoc.getArray('navigation');
            expect(navigation.length).toBe(result.pages);

            // Get first page
            const firstPage = navigation.get(0) as Y.Map<unknown>;
            expect(firstPage.get('pageName')).toBeTruthy();
            expect(firstPage.get('parentId')).toBeNull();

            // Check second page has parentId referencing first page
            if (navigation.length > 1) {
                const secondPage = navigation.get(1) as Y.Map<unknown>;
                const secondParentId = secondPage.get('parentId');
                // Second page should either be a root page or child of first
                expect(secondParentId === null || typeof secondParentId === 'string').toBe(true);
            }

            ydoc.destroy();
        });

        it('should import blocks with components', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromBuffer(new Uint8Array(elpBuffer));

            const navigation = ydoc.getArray('navigation');
            const firstPage = navigation.get(0) as Y.Map<unknown>;
            const blocks = firstPage.get('blocks') as Y.Array<unknown>;

            expect(blocks.length).toBeGreaterThan(0);

            const firstBlock = blocks.get(0) as Y.Map<unknown>;
            expect(firstBlock.get('blockName')).toBeDefined();

            const components = firstBlock.get('components') as Y.Array<unknown>;
            expect(components.length).toBeGreaterThan(0);

            const firstComponent = components.get(0) as Y.Map<unknown>;
            expect(firstComponent.get('type')).toBeTruthy();

            ydoc.destroy();
        });

        it('should handle ELP files with assets', async () => {
            // Use a file with assets
            const elpPath = path.join(process.cwd(), 'test/fixtures/todos-los-idevices.elp');
            if (!existsSync(elpPath)) {
                // Skip if file doesn't exist
                return;
            }

            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            expect(result.pages).toBeGreaterThan(0);
            // Assets may or may not be present depending on the file
            expect(result.assets).toBeGreaterThanOrEqual(0);

            ydoc.destroy();
        });

        it('should respect clearExisting option', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();

            // First import
            const importer1 = new ElpxImporter(ydoc, null, silentLogger);
            const result1 = await importer1.importFromBuffer(new Uint8Array(elpBuffer));

            // Second import without clearing
            const importer2 = new ElpxImporter(ydoc, null, silentLogger);
            const result2 = await importer2.importFromBuffer(new Uint8Array(elpBuffer), { clearExisting: false });

            const navigation = ydoc.getArray('navigation');
            // Should have pages from both imports
            expect(navigation.length).toBe(result1.pages + result2.pages);

            ydoc.destroy();
        });

        it('should make incremental imports undoable when UndoManager tracks clientID origin', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const navigation = ydoc.getArray('navigation');
            const metadata = ydoc.getMap('metadata');

            // Seed one base page so clearExisting=false appends imported pages.
            ydoc.transact(() => {
                const basePage = new Y.Map();
                basePage.set('id', 'base-page');
                basePage.set('pageId', 'base-page');
                basePage.set('pageName', 'Base');
                basePage.set('title', 'Base');
                basePage.set('parentId', null);
                basePage.set('order', 0);
                basePage.set('blocks', new Y.Array());
                navigation.push([basePage]);
            }, ydoc.clientID);

            const undoManager = new Y.UndoManager([navigation, metadata], {
                trackedOrigins: new Set([ydoc.clientID]),
                captureTimeout: 0,
            });
            undoManager.clear();

            const importer = new ElpxImporter(ydoc, null, silentLogger);
            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer), { clearExisting: false });

            expect(result.pages).toBeGreaterThan(0);
            expect(navigation.length).toBe(1 + result.pages);
            expect(undoManager.undoStack.length).toBeGreaterThan(0);

            undoManager.undo();
            expect(navigation.length).toBe(1);

            undoManager.destroy();
            ydoc.destroy();
        });

        it('should make full project replacement import undoable when UndoManager tracks clientID origin', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const navigation = ydoc.getArray('navigation');
            const metadata = ydoc.getMap('metadata');

            // Seed previous project state to verify clearExisting import can be reverted.
            ydoc.transact(() => {
                const basePage = new Y.Map();
                basePage.set('id', 'base-page');
                basePage.set('pageId', 'base-page');
                basePage.set('pageName', 'Base');
                basePage.set('title', 'Base');
                basePage.set('parentId', null);
                basePage.set('order', 0);
                basePage.set('blocks', new Y.Array());
                navigation.push([basePage]);
                metadata.set('title', 'Base Project');
            }, ydoc.clientID);

            const undoManager = new Y.UndoManager([navigation, metadata], {
                trackedOrigins: new Set([ydoc.clientID]),
                captureTimeout: 0,
            });
            undoManager.clear();

            const importer = new ElpxImporter(ydoc, null, silentLogger);
            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer), { clearExisting: true });

            expect(result.pages).toBeGreaterThan(0);
            expect(navigation.length).toBe(result.pages);
            expect(metadata.get('title')).not.toBe('Base Project');
            expect(undoManager.undoStack.length).toBeGreaterThan(0);

            undoManager.undo();
            expect(navigation.length).toBe(1);
            expect(metadata.get('title')).toBe('Base Project');

            undoManager.destroy();
            ydoc.destroy();
        });

        it('should report progress during import', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const progressEvents: string[] = [];

            await importer.importFromBuffer(new Uint8Array(elpBuffer), {
                onProgress: progress => {
                    progressEvents.push(progress.phase);
                },
            });

            // Should have all phases
            expect(progressEvents).toContain('decompress');
            expect(progressEvents).toContain('assets');
            expect(progressEvents).toContain('structure');
            expect(progressEvents).toContain('precache');

            ydoc.destroy();
        });

        it('should report incremental progress during asset extraction', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const progressMessages: { phase: string; percent: number; message: string }[] = [];

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer), {
                onProgress: progress => {
                    progressMessages.push({
                        phase: progress.phase,
                        percent: progress.percent,
                        message: progress.message,
                    });
                },
            });

            // If there were assets, we should see incremental progress updates
            if (result.assets > 0) {
                const extractingMessages = progressMessages.filter(
                    p => p.phase === 'assets' && p.message === 'Extracting assets...',
                );
                expect(extractingMessages.length).toBeGreaterThan(0);

                // All extracting messages should have percent between 10 and 50
                for (const msg of extractingMessages) {
                    expect(msg.percent).toBeGreaterThanOrEqual(10);
                    expect(msg.percent).toBeLessThanOrEqual(50);
                }
            }

            ydoc.destroy();
        });

        it('should return zipContents in result for theme import optimization', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // zipContents should be returned for theme import optimization
            expect(result.zipContents).toBeDefined();
            expect(typeof result.zipContents).toBe('object');
            // Should contain content.xml (the main content file)
            expect(result.zipContents!['content.xml']).toBeDefined();

            ydoc.destroy();
        });

        /**
         * #2223. `missing-asset-refs.elpx` is a Classify activity whose package
         * carries no `content/resources/` at all, so its eight references have
         * nothing to resolve against and reach the editor as raw placeholders.
         * One of them has spaces in its name: #2681 reported that such a name
         * reached the notice cut at the first space.
         */
        it('should report the activities whose asset references the package cannot satisfy', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/missing-asset-refs.elpx');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            expect(result.assets).toBe(0);
            expect(result.missingAssets).toHaveLength(1);
            expect(result.missingAssets![0].ideviceType).toBe('classify');
            expect(result.missingAssets![0].paths.sort()).toEqual([
                'Programaci_n sensor movimiento.png',
                'ardilla.svg',
                'chipmunk_name.mp3',
                'leon.svg',
                'lion_name.mp3',
                'rabbit_name.mp3',
                'tiger_name.mp3',
                'tigre.svg',
            ]);

            ydoc.destroy();
        });

        /**
         * #2376. eXe 3 stamped the text iDevice's form fields on every activity
         * it converted from a 2.x package, HTML copy included. On an html-type
         * activity nothing reads that payload and saving never rewrites it, so
         * it is a frozen older generation of the activity. Its references must
         * not be reported, and it must not travel into the next export.
         */
        const STALE_TEXT_TEMPLATE = JSON.stringify({
            ideviceId: 'component-1',
            textInfoDurationInput: '',
            textInfoParticipantsInput: '',
            textInfoDurationTextInput: 'Duration:',
            textInfoParticipantsTextInput: 'Grouping:',
            textTextarea:
                '<div class="mapa-IDevice"><audio src="{{context_path}}/20250605150704XBOPVK/do.mp3"></audio></div>',
            textFeedbackInput: 'Show Feedback',
            textFeedbackTextarea: '',
        });

        it('drops the eXe 3 text template stranded on an html-type activity and does not report its references', async () => {
            const { result, jsonProperties, ydoc } = await importSingleComponent(
                'map',
                '<div class="mapa-IDevice"><p>Piano with no audio any more</p></div>',
                STALE_TEXT_TEMPLATE,
            );

            expect(result.missingAssets).toEqual([]);
            expect(jsonProperties).toBe('{}');

            ydoc.destroy();
        });

        it('still reports references that survive in the html-type activity itself', async () => {
            const { result, ydoc } = await importSingleComponent(
                'map',
                '<div class="mapa-IDevice"><img src="{{context_path}}/20250605150704XBOPVK/piano.png"></div>',
                STALE_TEXT_TEMPLATE,
            );

            expect(result.missingAssets).toEqual([
                { componentId: 'component-1', ideviceType: 'map', paths: ['20250605150704XBOPVK/piano.png'] },
            ]);

            ydoc.destroy();
        });

        it('keeps the template on a text activity, whose editor reads textTextarea', async () => {
            const { result, jsonProperties, ydoc } = await importSingleComponent(
                'FreeTextIdevice',
                '<div class="exe-text"><audio src="{{context_path}}/20250605150704XBOPVK/do.mp3"></audio></div>',
                STALE_TEXT_TEMPLATE,
            );

            expect(JSON.parse(jsonProperties as string).textTextarea).toContain('do.mp3');
            expect(result.missingAssets).toEqual([
                { componentId: 'component-1', ideviceType: 'FreeTextIdevice', paths: ['20250605150704XBOPVK/do.mp3'] },
            ]);

            ydoc.destroy();
        });

        it('keeps the template when the activity has no htmlView to fall back on', async () => {
            const { jsonProperties, ydoc } = await importSingleComponent('map', '', STALE_TEXT_TEMPLATE);

            expect(JSON.parse(jsonProperties as string).textTextarea).toContain('do.mp3');

            ydoc.destroy();
        });

        it('should leave the report empty when every asset reference resolves', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            expect(result.missingAssets).toEqual([]);

            ydoc.destroy();
        });

        it('should preserve escaped script-like text in text iDevice JSON properties', async () => {
            const textTextarea =
                'Text with the word &lt;script&gt; as plain text. Content after the marker must remain visible.';
            const jsonProperties = JSON.stringify({ textTextarea });
            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<userPreferences>
  <userPreference>
    <key>theme</key>
    <value>base</value>
  </userPreference>
</userPreferences>
<odeResources></odeResources>
<odeProperties>
  <odeProperty>
    <key>pp_title</key>
    <value>Script Literal Test</value>
  </odeProperty>
</odeProperties>
<odeNavStructures>
  <odeNavStructure>
    <odePageId>page-1</odePageId>
    <odeParentPageId></odeParentPageId>
    <pageName>Page</pageName>
    <odeNavStructureOrder>0</odeNavStructureOrder>
    <odeNavStructureProperties></odeNavStructureProperties>
    <odePagStructures>
      <odePagStructure>
        <odePageId>page-1</odePageId>
        <odeBlockId>block-1</odeBlockId>
        <blockName>Text</blockName>
        <iconName></iconName>
        <odePagStructureOrder>0</odePagStructureOrder>
        <odePagStructureProperties></odePagStructureProperties>
        <odeComponents>
          <odeComponent>
            <odePageId>page-1</odePageId>
            <odeBlockId>block-1</odeBlockId>
            <odeIdeviceId>component-1</odeIdeviceId>
            <odeIdeviceTypeName>FreeTextIdevice</odeIdeviceTypeName>
            <htmlView><![CDATA[${textTextarea}]]></htmlView>
            <jsonProperties><![CDATA[${jsonProperties}]]></jsonProperties>
            <odeComponentsOrder>0</odeComponentsOrder>
            <odeComponentsProperties>
              <odeComponentsProperty>
                <key>visibility</key>
                <value>true</value>
              </odeComponentsProperty>
            </odeComponentsProperties>
          </odeComponent>
        </odeComponents>
      </odePagStructure>
    </odePagStructures>
  </odeNavStructure>
</odeNavStructures>
</ode>`;

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromZipContents({
                'content.xml': new TextEncoder().encode(contentXml),
            });

            const navigation = ydoc.getArray('navigation');
            const page = navigation.get(0) as Y.Map<unknown>;
            const blocks = page.get('blocks') as Y.Array<unknown>;
            const block = blocks.get(0) as Y.Map<unknown>;
            const components = block.get('components') as Y.Array<unknown>;
            const component = components.get(0) as Y.Map<unknown>;
            const importedProps = JSON.parse(component.get('jsonProperties') as string) as { textTextarea: string };

            expect(importedProps.textTextarea).toBe(textTextarea);
            expect(importedProps.textTextarea).toContain('&lt;script&gt;');
            expect(importedProps.textTextarea).toContain('Content after the marker must remain visible.');
            expect(importedProps.textTextarea).not.toContain('<script>');

            ydoc.destroy();
        });
    });

    describe('damaged jsonProperties preservation (#2190)', () => {
        // The verbatim payload persisted inside test/fixtures/damaged-trueorfalse-json.elpx:
        // the #2177 corruption shape, where lost escape backslashes leave raw quotes
        // inside a JSON string, also cut short before its closing brace so that not
        // even the #2611 repair can read it. It must never parse.
        const DAMAGED_RAW =
            '{"ideviceId":"idevice-damaged-malformed","typeGame":"TrueOrFalse","questionsData":[{"baseText":"<audio controls="controls" src=""><a href="">audio.webm</a></audio>","answer":"True"}]';

        const getComponentById = (ydoc: Y.Doc, componentId: string): Y.Map<unknown> | null => {
            const navigation = ydoc.getArray('navigation');
            for (let p = 0; p < navigation.length; p++) {
                const page = navigation.get(p) as Y.Map<unknown>;
                const blocks = page.get('blocks') as Y.Array<unknown>;
                for (let b = 0; b < blocks.length; b++) {
                    const block = blocks.get(b) as Y.Map<unknown>;
                    const components = block.get('components') as Y.Array<unknown>;
                    for (let c = 0; c < components.length; c++) {
                        const comp = components.get(c) as Y.Map<unknown>;
                        if (comp.get('id') === componentId) return comp;
                    }
                }
            }
            return null;
        };

        it('preserves the raw payload of a damaged activity and reports it', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/damaged-trueorfalse-json.elpx');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // The rest of the project imports normally.
            expect(result.pages).toBe(1);
            expect(result.blocks).toBe(3);
            expect(result.components).toBe(3);

            // The damaged payload survives byte for byte instead of becoming {} —
            // and it is genuinely unparseable, which is what lets the workarea
            // detect it and block editing (#2178).
            const damaged = getComponentById(ydoc, 'idevice-damaged-malformed');
            expect(damaged?.get('jsonProperties')).toBe(DAMAGED_RAW);
            expect(() => JSON.parse(DAMAGED_RAW)).toThrow();

            // The import result names the affected activity for the notice.
            expect(result.malformedProperties).toEqual([
                { componentId: 'idevice-damaged-malformed', ideviceType: 'trueorfalse' },
            ]);

            // Valid siblings are unaffected: empty stays empty, the text block parses.
            expect(getComponentById(ydoc, 'idevice-damaged-empty')?.get('jsonProperties')).toBe('{}');
            const textProps = JSON.parse(
                getComponentById(ydoc, 'idevice-after-damaged')?.get('jsonProperties') as string,
            ) as { textTextarea: string };
            expect(textProps.textTextarea).toContain('after the damaged activities');

            ydoc.destroy();
        });

        it('leaves the report empty when every payload parses', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            expect(result.malformedProperties).toEqual([]);

            ydoc.destroy();
        });

        it('keeps the damaged payload through an export round-trip instead of normalizing it to {}', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/damaged-trueorfalse-json.elpx');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // Export the imported document the way a save does: through the
            // shared adapter + content.xml generator.
            const manager = {
                getMetadata: () => ydoc.getMap('metadata'),
                getNavigation: () => ydoc.getArray('navigation'),
                projectId: 'roundtrip-test',
            };
            const adapter = new YjsDocumentAdapter(manager as never);
            const contentXml = generateOdeXml(adapter.getMetadata(), adapter.getNavigation());
            expect(contentXml).toContain(DAMAGED_RAW);

            // Re-importing the exported XML must still carry the original data.
            const ydoc2 = new Y.Doc();
            const importer2 = new ElpxImporter(ydoc2, null, silentLogger);
            await importer2.importFromZipContents({
                'content.xml': new TextEncoder().encode(contentXml),
            });
            expect(getComponentById(ydoc2, 'idevice-damaged-malformed')?.get('jsonProperties')).toBe(DAMAGED_RAW);

            ydoc.destroy();
            ydoc2.destroy();
        });
    });

    describe('damaged jsonProperties repair (#2611)', () => {
        // A text activity whose content.xml was edited by an AI generator: one
        // image was spliced into the JSON string without escaping its quotes.
        const IMAGE =
            '<img src="{{context_path}}/content/resources/volcan.jpg" style="max-width: 100%; height: auto;" />';
        const SPLICED_RAW = `{"ideviceId":"component-1","textTextarea":"<p style=\\"text-align: center;\\">${IMAGE}</p>","textFeedbackInput":"Show Feedback"}`;

        it('repairs unescaped quotes so the activity stays editable, and reports the repair', async () => {
            const { result, jsonProperties, ydoc } = await importSingleComponent(
                'text',
                `<div class="exe-text"><p style="text-align: center;">${IMAGE}</p></div>`,
                SPLICED_RAW,
            );

            const props = JSON.parse(jsonProperties as string) as Record<string, string>;
            expect(props.textTextarea).toBe(`<p style="text-align: center;">${IMAGE}</p>`);
            expect(props.textFeedbackInput).toBe('Show Feedback');
            expect(result.malformedProperties).toEqual([]);
            expect(result.repairedProperties).toEqual([{ componentId: 'component-1', ideviceType: 'text' }]);
            // The repaired references still go through the missing-file report.
            expect(result.missingAssets).toEqual([
                { componentId: 'component-1', ideviceType: 'text', paths: ['content/resources/volcan.jpg'] },
            ]);

            ydoc.destroy();
        });

        it('keeps a payload it cannot repair verbatim and reports it as damaged', async () => {
            const truncated = SPLICED_RAW.slice(0, -1);
            const { result, jsonProperties, ydoc } = await importSingleComponent(
                'text',
                '<p>Last content</p>',
                truncated,
            );

            expect(jsonProperties).toBe(truncated);
            expect(result.malformedProperties).toEqual([{ componentId: 'component-1', ideviceType: 'text' }]);
            expect(result.repairedProperties).toEqual([]);

            ydoc.destroy();
        });

        it('does not report valid payloads as repaired', async () => {
            const { result, ydoc } = await importSingleComponent(
                'text',
                '<p>Fine</p>',
                '{"textTextarea":"<p>Fine</p>"}',
            );

            expect(result.repairedProperties).toEqual([]);

            ydoc.destroy();
        });
    });

    describe('top-level directory wrapper', () => {
        it('should import an ELP whose contents are nested under a single top-level directory', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            // Re-pack the fixture so every entry lives under "repo-main/" — this mirrors
            // the shape of a GitHub repository archive served by github-proxy.exelearning.dev.
            const fflate = await import('fflate');
            const originalEntries = fflate.unzipSync(new Uint8Array(elpBuffer));
            const wrapped: Record<string, Uint8Array> = {};
            for (const [path, data] of Object.entries(originalEntries)) {
                wrapped[`repo-main/${path}`] = data;
            }
            const wrappedBuffer = fflate.zipSync(wrapped);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const result = await importer.importFromBuffer(wrappedBuffer);

            expect(result.pages).toBeGreaterThan(0);
            expect(ydoc.getArray('navigation').length).toBe(result.pages);

            ydoc.destroy();
        });

        it('should not strip the prefix when files also live at the root', async () => {
            const fflate = await import('fflate');
            const zip = fflate.zipSync({
                'repo-main/unrelated.txt': new Uint8Array([1]),
                'README.md': new Uint8Array([2]),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            // No content.xml anywhere, and the root isn't a single-directory wrapper,
            // so the importer must still reject the archive.
            await expect(importer.importFromBuffer(zip)).rejects.toThrow(
                'Unable to open this file: content.xml is missing',
            );

            ydoc.destroy();
        });

        it('should not strip when there are multiple top-level directories', async () => {
            const fflate = await import('fflate');
            const zip = fflate.zipSync({
                'a/content.xml': new Uint8Array([1]),
                'b/other.txt': new Uint8Array([2]),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await expect(importer.importFromBuffer(zip)).rejects.toThrow(
                'Unable to open this file: content.xml is missing',
            );

            ydoc.destroy();
        });
    });

    describe('error handling', () => {
        it('should throw error for invalid ZIP file', async () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const invalidBuffer = new Uint8Array([0, 1, 2, 3, 4, 5]);

            await expect(importer.importFromBuffer(invalidBuffer)).rejects.toThrow();

            ydoc.destroy();
        });

        it('should throw error for ZIP without content.xml', async () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            // Create a minimal ZIP without content.xml
            const fflate = await import('fflate');
            const emptyZip = fflate.zipSync({
                'empty.txt': new Uint8Array([]),
            });

            await expect(importer.importFromBuffer(emptyZip)).rejects.toThrow(
                'Unable to open this file: content.xml is missing',
            );

            ydoc.destroy();
        });
    });

    describe('ZIP-bomb decompression limits', () => {
        // Build a valid eXeLearning archive (content.xml + a controllable payload entry)
        // so we exercise the real importer decode path, not a generic failure.
        const minimalContentXml = '<?xml version="1.0" encoding="UTF-8"?><odeProperties></odeProperties>';

        it('exposes generous, overridable defaults above realistic .elp sizes', () => {
            // Largest shipped fixtures decompress to ~42 MB / ~1440 entries / ~3.4 MB max entry.
            // Defaults must comfortably exceed those so legitimate imports never trip the guard.
            expect(DEFAULT_ZIP_LIMITS.maxTotalBytes).toBeGreaterThanOrEqual(100 * 1024 * 1024);
            expect(DEFAULT_ZIP_LIMITS.maxEntryBytes).toBeGreaterThanOrEqual(50 * 1024 * 1024);
            expect(DEFAULT_ZIP_LIMITS.maxEntries).toBeGreaterThanOrEqual(2000);
        });

        it('rejects a per-entry decompression bomb without inflating it', async () => {
            const fflate = await import('fflate');

            // A 2 MB run of zeros compresses to a few KB (a strong bomb ratio). With a
            // 1 MB per-entry cap the importer must refuse it BEFORE inflation. fflate
            // reads originalSize from the central directory in the filter callback, so
            // the payload is never materialised — the absolute size is irrelevant to the
            // guard, only originalSize > cap matters, so a small payload exercises the
            // same code path while keeping zipSync at milliseconds.
            const bombPayload = new Uint8Array(2 * 1024 * 1024);
            const zip = fflate.zipSync(
                {
                    'content.xml': new TextEncoder().encode(minimalContentXml),
                    'bomb.bin': bombPayload,
                },
                { level: 6 },
            );
            // Sanity: the crafted archive really is tiny on disk (the DoS vector).
            expect(zip.length).toBeLessThan(64 * 1024);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger, {
                maxEntryBytes: 1 * 1024 * 1024,
            });

            await expect(importer.importFromBuffer(zip)).rejects.toThrow(ZipLimitError);
            await expect(importer.importFromBuffer(zip)).rejects.toThrow(/too large when decompressed/);

            ydoc.destroy();
        });

        it('rejects when the cumulative decompressed size exceeds the cap', async () => {
            const fflate = await import('fflate');

            // Several individually-acceptable entries that together blow the total cap.
            // Each entry's originalSize is read from the central directory, so small
            // zeroed chunks keep zipSync at milliseconds while still tripping the guard.
            const chunk = new Uint8Array(1 * 1024 * 1024); // 1 MB each (compresses small)
            const entries: Record<string, Uint8Array> = {
                'content.xml': new TextEncoder().encode(minimalContentXml),
            };
            for (let i = 0; i < 5; i++) {
                entries[`pad-${i}.bin`] = chunk;
            }
            const zip = fflate.zipSync(entries, { level: 6 });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger, {
                maxEntryBytes: 2 * 1024 * 1024, // each 1 MB entry passes
                maxTotalBytes: 4 * 1024 * 1024, // but the 5 MB sum does not
            });

            await expect(importer.importFromBuffer(zip)).rejects.toThrow(ZipLimitError);
            await expect(importer.importFromBuffer(zip)).rejects.toThrow(/maximum total decompressed size/);

            ydoc.destroy();
        });

        it('rejects when the archive exceeds the maximum entry count', async () => {
            const fflate = await import('fflate');

            const entries: Record<string, Uint8Array> = {
                'content.xml': new TextEncoder().encode(minimalContentXml),
            };
            for (let i = 0; i < 20; i++) {
                entries[`tiny-${i}.txt`] = new Uint8Array([0]);
            }
            const zip = fflate.zipSync(entries, { level: 6 });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger, {
                maxEntries: 5,
            });

            await expect(importer.importFromBuffer(zip)).rejects.toThrow(ZipLimitError);
            await expect(importer.importFromBuffer(zip)).rejects.toThrow(/maximum allowed number of entries/);

            ydoc.destroy();
        });

        it('applies the same guard to the nested-ELP decompression path', async () => {
            const fflate = await import('fflate');

            // Inner ELP carries the bomb; the outer ZIP wraps it as a single .elp entry,
            // exercising the nested-ELP branch in importFromBuffer. A 2 MB zeroed payload
            // over a 1 MB cap trips the same guard as a huge one (originalSize is read
            // from the central directory, never inflated) while staying fast.
            const innerBomb = fflate.zipSync(
                {
                    'content.xml': new TextEncoder().encode(minimalContentXml),
                    'bomb.bin': new Uint8Array(2 * 1024 * 1024),
                },
                { level: 6 },
            );
            const outerZip = fflate.zipSync({ 'project.elp': innerBomb }, { level: 6 });
            expect(outerZip.length).toBeLessThan(64 * 1024);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger, {
                maxEntryBytes: 1 * 1024 * 1024,
            });

            await expect(importer.importFromBuffer(outerZip)).rejects.toThrow(ZipLimitError);
            await expect(importer.importFromBuffer(outerZip)).rejects.toThrow(/nested ELP file/);

            ydoc.destroy();
        });

        it('gives the files of a project inside a ZIP to the asset handler', async () => {
            const { zipSync } = await import('fflate');
            const inner = zipSync({
                'content.xml': new TextEncoder().encode(minimalContentXml),
                'content/resources/a.png': new Uint8Array([1]),
            });
            const ydoc = new Y.Doc();
            let files: string[] = [];
            const assets = {
                extractAssetsFromZip: async (zip: Record<string, Uint8Array>) => {
                    files = Object.keys(zip);
                    return new Map();
                },
            } as unknown as ConstructorParameters<typeof ElpxImporter>[1];

            await new ElpxImporter(ydoc, assets, silentLogger).importFromBuffer(zipSync({ 'project.elp': inner }));

            expect(files).toEqual(['content.xml', 'content/resources/a.png']);
            ydoc.destroy();
        });

        it('rejects oversized pre-extracted contents in importFromZipContents', async () => {
            const zipContents: Record<string, Uint8Array> = {
                'content.xml': new TextEncoder().encode(minimalContentXml),
                'huge.bin': new Uint8Array(8 * 1024 * 1024),
            };

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger, {
                maxEntryBytes: 4 * 1024 * 1024,
            });

            await expect(importer.importFromZipContents(zipContents)).rejects.toThrow(ZipLimitError);

            ydoc.destroy();
        });

        it('still imports a normal small ELP under default limits', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            // Default limits (no override) — the legitimate fixture must import cleanly.
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));
            expect(result.pages).toBeGreaterThan(0);
            expect(result.components).toBeGreaterThan(0);

            ydoc.destroy();
        });

        it('lets a generous custom cap admit a legitimately large fixture', async () => {
            // todos-los-idevices.elp decompresses to ~42 MB / ~1437 entries. With caps
            // set just above those real figures it must still import, proving the guard
            // does not penalise large-but-legitimate packages.
            const elpPath = path.join(process.cwd(), 'test/fixtures/todos-los-idevices.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger, {
                maxTotalBytes: 100 * 1024 * 1024,
                maxEntryBytes: 20 * 1024 * 1024,
                maxEntries: 5000,
            });

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));
            expect(result.pages).toBeGreaterThan(0);

            ydoc.destroy();
        });
    });

    describe('document node limit', () => {
        const encode = (text: string) => new TextEncoder().encode(text);

        const importBuffer = async (
            importer: ElpxImporter,
            files: Record<string, Uint8Array>,
            options: ElpxImportOptions,
        ) => importer.importFromBuffer((await import('fflate')).zipSync(files), options);
        const importContents = async (
            importer: ElpxImporter,
            files: Record<string, Uint8Array>,
            options: ElpxImportOptions,
        ) => importer.importFromZipContents(files, options);

        /** An importer over an open project, and what its metadata holds each time that beforeImport runs. */
        const openProject = (maxNodes = 1000) => {
            const ydoc = new Y.Doc();
            const metadata = ydoc.getMap('metadata');
            metadata.set('title', 'Open project');
            const seen: unknown[] = [];
            const beforeImport = async () => {
                await new Promise(resolve => setTimeout(resolve));
                seen.push(metadata.toJSON());
            };
            const importer = new ElpxImporter(ydoc, null, silentLogger, { maxNodes });
            return { importer, metadata, seen, options: { beforeImport } };
        };

        const importXml = async (xml: string | Uint8Array, maxNodes?: number) => {
            const { importer, seen, options } = openProject(maxNodes);
            const run = importBuffer(
                importer,
                { 'content.xml': typeof xml === 'string' ? new TextEncoder().encode(xml) : xml },
                options,
            );
            return { importer, result: await run.catch((error: unknown) => error), cleared: seen.length > 0 };
        };

        it('counts the values in the settings of the activities', async () => {
            const project = (count: number) =>
                buildSingleComponentPackage('text', '', JSON.stringify({ list: Array(count).fill(0) }));

            expect((await importXml(project(990))).result).toMatchObject({ components: 1 });
            expect(await importXml(project(1010))).toMatchObject({
                result: { details: { kind: 'node-count' } },
                cleared: false,
            });
        });

        it('does not read the order of a page, block or activity again in each comparison', async () => {
            const item = (name: string, inner: string) =>
                [3, 1, 2, 4].map(order => `<${name}><${name}Order>${order}</${name}Order>${inner}</${name}>`).join('');
            const { importer, options } = openProject(1_000_000);
            const read = spyOn(importer as any, 'getOrderValue');
            const xml = `<ode><odeNavStructures>${item('odeNavStructure', `<odePagStructures>${item('odePagStructure', `<odeComponents>${item('odeComponent', '')}</odeComponents>`)}</odePagStructures>`)}</odeNavStructures></ode>`;

            await importBuffer(importer, { 'content.xml': new TextEncoder().encode(xml) }, options);

            // To sort them and to keep it
            expect(read.mock.calls.length).toBeLessThanOrEqual(2 * (4 + 16 + 64));
        });

        it('takes for a page only an element', async () => {
            const xml = '<ode><odeNavStructures><?odeNavStructure x?><odeNavStructure/></odeNavStructures></ode>';

            expect((await importXml(xml)).result).toMatchObject({ pages: 1 });
        });

        it('stops reading lists once all that the project has parsed is over the limit', async () => {
            const html = `<div class="exe-sortableList"><ul><li>One</li></ul>${'<br/>'.repeat(300)}</div>`;
            const { importer } = await importXml('<ode/>');
            const parsed = () =>
                Array.from({ length: 5 }, () => (importer as any).extractScrambledListProperties(html)).filter(Boolean);

            expect(parsed()).toHaveLength(3);
            await importBuffer(importer, { 'content.xml': new TextEncoder().encode('<ode/>') }, {});
            expect(parsed()).toHaveLength(3);
        });

        const current = buildSingleComponentPackage('text', '', '');
        const legacy = '<dictionary><string role="key" value="_title"/>\\x3cnone/></dictionary>';

        it.each([
            ['importFromBuffer', 'a document', importBuffer, 'content.xml', '<ode><a b="c"/></ode>', 4],
            ['importFromBuffer', 'what decoding adds to an old one', importBuffer, 'contentv3.xml', legacy, 6],
        ])('%s counts %s and leaves the project as it was', async (_name, _what, run, file, xml, nodes) => {
            const { importer, metadata, seen, options } = openProject(nodes - 1);

            await expect(run(importer, { [file]: encode(xml) }, options)).rejects.toMatchObject({
                name: 'ZipLimitError',
                message: `Project content exceeds the maximum allowed number of tags and attributes (${nodes - 1}).`,
                details: { kind: 'node-count', limitValue: nodes - 1 },
            });
            expect(seen).toEqual([]);
            expect(metadata.toJSON()).toEqual({ title: 'Open project' });

            await run(openProject(nodes).importer, { [file]: encode(xml) }, {});
        });

        it.each([
            ['importFromBuffer', 'content.xml', importBuffer, current],
            ['importFromBuffer', 'contentv3.xml', importBuffer, encode(legacy)],
            ['importFromZipContents', 'content.xml', importContents, current],
            ['importFromZipContents', 'contentv3.xml', importContents, encode(legacy)],
        ])('%s runs beforeImport after reading %s and before changing the project', async (_name, file, run, xml) => {
            const { importer, metadata, seen, options } = openProject();

            await run(importer, { [file]: xml }, options);

            expect(seen).toEqual([{ title: 'Open project' }]);
            expect(metadata.get('title')).not.toBe('Open project');
        });

        /** What a document can have before its first tag, with a comment that has the first tag of the other format. */
        const prolog = (other: string) =>
            `\ufeff<?xml version="1.0"?>\n<!DOCTYPE project>\n<!-- before: > <${other} version="1"> -->\n`;
        const oldTitle =
            '<instance class="exe.engine.package.Package"><dictionary><string role="key" value="_title"/><unicode value="Old"/></dictionary></instance>';
        const newTitle =
            '<ode><odeProperties><odeProperty><key>pp_title</key><value>New</value></odeProperty></odeProperties></ode>';

        it.each([
            ['importFromBuffer', 'an old project', importBuffer, prolog('ode') + oldTitle, 'Old'],
            ['importFromBuffer', 'a project', importBuffer, prolog('instance') + newTitle, 'New'],
        ])('%s builds the tree of %s once', async (_name, _what, run, xml, title) => {
            const { importer, metadata } = openProject();
            const parse = spyOn(DOMParser.prototype, 'parseFromString');

            try {
                await run(importer, { 'content.xml': encode(xml) }, {});

                expect(metadata.get('title')).toBe(title);
                expect(parse.mock.calls.filter(([, type]) => type === 'text/xml')).toHaveLength(1);
            } finally {
                parse.mockRestore();
            }
        });

        const nested = '<a xmlns:n="u">'.repeat(300) + '</a>'.repeat(300);
        const legacyNested = `<dictionary>${nested.replace(/</g, '\\x3c')}</dictionary>`;

        it.each([
            ['importFromBuffer', 'content.xml', importBuffer, nested],
            ['importFromBuffer', 'contentv3.xml', importBuffer, legacyNested],
        ])('%s limits the parser of %s', async (_name, file, run, xml) => {
            const { importer, seen, options } = openProject(2000);

            await expect(run(importer, { [file]: encode(xml) }, options)).rejects.toThrow('Too many nested namespaces');
            expect(seen).toEqual([]);
        });

        it('does not read the items of a scrambled list that the parser refuses', () => {
            const { importer } = openProject(2000);
            const html = `<div class="exe-sortableList"><ul><li>One</li></ul>${nested}</div>`;

            expect((importer as any).extractScrambledListProperties(html)).toBeNull();
        });

        it('does not read the items of a scrambled list over the limit', () => {
            const html = '<div class="exe-sortableList"><ul><li>One</li></ul></div>';
            const properties = (maxNodes: number) =>
                (openProject(maxNodes).importer as any).extractScrambledListProperties(html);

            expect(properties(7)).toMatchObject({ options: ['One'] });
            expect(properties(6)).toBeNull();
        });
    });

    describe('structure that a project repeats', () => {
        const page = (name: string, ids: string, inner = '') =>
            `<odeNavStructure>${ids}<pageName>${name}</pageName>${inner}</odeNavStructure>`;
        const ids = (id: string, parent: string) =>
            `<odePageId>${id}</odePageId><odeParentPageId>${parent}</odeParentPageId>`;

        /** Import some pages and list what the project holds: page > block > activity. */
        const importPages = async (pages: string) => {
            const ydoc = new Y.Doc();
            await new ElpxImporter(ydoc, null, silentLogger).importFromZipContents({
                'content.xml': new TextEncoder().encode(`<ode><odeNavStructures>${pages}</odeNavStructures></ode>`),
            });
            return ydoc
                .getArray<Y.Map<any>>('navigation')
                .map(nav => [
                    nav.get('pageName'),
                    ...nav
                        .get('blocks')
                        .map((block: Y.Map<any>) => [
                            block.get('blockName'),
                            ...block.get('components').map((component: Y.Map<any>) => component.get('ideviceId')),
                        ]),
                ]);
        };

        it('adds each page once when several have the same id', async () => {
            const pages = [
                page('A', ids('a', '')),
                page('B1', ids('b', 'a')),
                page('B2', ids('b', 'a')),
                page('C1', ids('c', 'b')),
                page('C2', ids('c', 'b')),
            ];

            expect(await importPages(pages.join(''))).toEqual([['A'], ['B1'], ['C1'], ['C2'], ['B2']]);
        });

        it('adds the first pages once when another one is called like their parent', async () => {
            expect(await importPages(page('A', ids('null', 'null')) + page('B', ids('b', 'null')))).toEqual([
                ['A'],
                ['B'],
            ]);
        });

        it('keeps the pages under their parents, in order, when the project already has their ids', async () => {
            const order = (value: number) => `<odeNavStructureOrder>${value}</odeNavStructureOrder>`;
            const pages = [
                page('C2', ids('c2', 'b'), order(2)),
                page('C1', ids('c1', 'b'), order(1)),
                page('B', ids('b', 'a')),
                page('A', ids('a', '')),
            ];
            const content = new TextEncoder().encode(
                `<ode><odeNavStructures>${pages.join('')}</odeNavStructures></ode>`,
            );
            const ydoc = new Y.Doc();
            for (const clearExisting of [true, false]) {
                const importer = new ElpxImporter(ydoc, null, silentLogger);
                await importer.importFromZipContents({ 'content.xml': content }, { clearExisting });
            }

            const found = ydoc.getArray<Y.Map<any>>('navigation').toJSON();
            const parent = (item: any) => found.findIndex((other: any) => other.id === item.parentId);
            expect(found.map((item: any) => [item.pageName, parent(item)])).toEqual([
                ['A', -1],
                ['B', 0],
                ['C1', 1],
                ['C2', 1],
                ['A', -1],
                ['B', 4],
                ['C1', 5],
                ['C2', 5],
            ]);
        });

        it('reads a property once, and not the ones inside it', async () => {
            const property = (key: string, inner = '') =>
                `<odeProperty><key>${key}</key><value>${key}</value>${inner}</odeProperty>`;
            const properties = property('pp_title', property('pp_author')) + property('pp_description');
            const ydoc = new Y.Doc();
            await new ElpxImporter(ydoc, null, silentLogger).importFromZipContents({
                'content.xml': new TextEncoder().encode(`<ode><odeProperties>${properties}</odeProperties></ode>`),
            });

            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('title')).toBe('pp_title');
            expect(metadata.get('description')).toBe('pp_description');
            expect(metadata.get('author')).toBe('');
        });

        it('adds a page without an id', async () => {
            expect(await importPages(page('A', '') + page('B', ids('b', '')))).toEqual([['A'], ['B']]);
        });

        it.each([
            ['odePagStructures', 'odeComponents'],
            ['other', 'other'],
        ])('reads what is inside another page, block or activity once, in %s and %s', async (blocks, components) => {
            const activity = (id: string, inner = '') =>
                `<odeComponent><odeIdeviceId>${id}</odeIdeviceId>${inner}</odeComponent>`;
            const block = (name: string, inner: string) =>
                `<odePagStructure><blockName>${name}</blockName><${components}>${inner}</${components}></odePagStructure>`;
            const inner = page('Inner', ids('inner', ''), block('Inner', activity('inner')));
            const first = block(
                '1',
                activity('1', activity('inside') + block('Inside', activity('inside'))) + activity('2'),
            );
            const outer = page(
                'Outer',
                ids('outer', ''),
                `<${blocks}>${first}${block('2', activity('3') + inner)}</${blocks}>`,
            );

            expect(await importPages(outer + page('Next', ids('next', '')))).toEqual([
                ['Outer', ['1', '1', '2'], ['2', '3', 'inner']],
                ['Next'],
            ]);
        });
    });

    describe('preflight inspection and runtime policy', () => {
        const minimalContentXml = '<?xml version="1.0" encoding="UTF-8"?><odeProperties></odeProperties>';

        it('inspectZipArchive reports entry metadata without enforcing limits or inflating', async () => {
            const fflate = await import('fflate');
            // A 3 MB run of zeros compresses tiny; inspection reads the declared
            // originalSize from the central directory, so it never inflates.
            const zip = fflate.zipSync(
                {
                    'content.xml': new TextEncoder().encode(minimalContentXml),
                    'big.bin': new Uint8Array(3 * 1024 * 1024),
                },
                { level: 6 },
            );
            expect(zip.length).toBeLessThan(64 * 1024);

            const inspection = inspectZipArchive(zip, 'archive');

            expect(inspection.entryCount).toBe(2);
            expect(inspection.totalBytes).toBe(3 * 1024 * 1024 + minimalContentXml.length);
            expect(inspection.largestEntry?.name).toBe('big.bin');
            expect(inspection.largestEntry?.size).toBe(3 * 1024 * 1024);
        });

        it('inspectZipArchive reports the bytes a stored entry holds, whatever its declared size says', async () => {
            const inspection = inspectZipArchive(await buildZipWithFalseSize());

            expect(inspection.largestEntry).toEqual({ name: 'stored.bin', size: 4096 });
            expect(inspection.totalBytes).toBe(4096 + '<ode></ode>'.length);
            // One byte takes three once deflated
            expect(inspectZipArchive((await import('fflate')).zipSync({ a: new Uint8Array(1) })).totalBytes).toBe(1);
        });

        it('rejects an invalid limits override at construction time', () => {
            const ydoc = new Y.Doc();
            expect(() => new ElpxImporter(ydoc, null, silentLogger, { maxEntryBytes: -1 })).toThrow();
            expect(() => new ElpxImporter(ydoc, null, silentLogger, { maxEntryBytes: Number.NaN })).toThrow();
            expect(() => new ElpxImporter(ydoc, null, silentLogger, { maxEntries: 2.5 })).toThrow();
            ydoc.destroy();
        });

        it('throws a structured ZipLimitError identifying the offending entry', async () => {
            const fflate = await import('fflate');
            const zip = fflate.zipSync(
                {
                    'content.xml': new TextEncoder().encode(minimalContentXml),
                    'video.mp4': new Uint8Array(2 * 1024 * 1024),
                },
                { level: 6 },
            );

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger, { maxEntryBytes: 1 * 1024 * 1024 });

            let caught: ZipLimitError | null = null;
            try {
                await importer.importFromBuffer(zip);
            } catch (err) {
                caught = err as ZipLimitError;
            }
            expect(caught).toBeInstanceOf(ZipLimitError);
            expect(caught?.details.kind).toBe('entry-size');
            expect(caught?.details.entryName).toBe('video.mp4');
            expect(caught?.details.actualValue).toBe(2 * 1024 * 1024);
            expect(caught?.details.limitValue).toBe(1 * 1024 * 1024);
            ydoc.destroy();
        });

        it('accepts, under a larger runtime override, an entry the conservative cap rejects', async () => {
            const fflate = await import('fflate');
            // 2 MB entry: rejected by a 1 MB conservative cap, accepted by a 4 MB
            // desktop-style cap. This is the core of the #2193 fix: the same
            // archive succeeds only because an explicit larger policy is injected.
            const zip = fflate.zipSync(
                {
                    'content.xml': new TextEncoder().encode(minimalContentXml),
                    'video.mp4': new Uint8Array(2 * 1024 * 1024),
                },
                { level: 6 },
            );

            const rejectDoc = new Y.Doc();
            const conservative = new ElpxImporter(rejectDoc, null, silentLogger, { maxEntryBytes: 1 * 1024 * 1024 });
            await expect(conservative.importFromBuffer(zip)).rejects.toThrow(ZipLimitError);
            rejectDoc.destroy();

            const acceptDoc = new Y.Doc();
            const desktop = new ElpxImporter(acceptDoc, null, silentLogger, {
                maxEntryBytes: 4 * 1024 * 1024,
                maxTotalBytes: 8 * 1024 * 1024,
            });
            const result = await desktop.importFromBuffer(zip);
            expect(result.assets).toBeGreaterThanOrEqual(0);
            acceptDoc.destroy();
        });
    });

    describe('legacy ID remapping', () => {
        it('should remap legacy page IDs and preserve hierarchy mapping', () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const legacyPages = [
                {
                    id: 'page-4',
                    title: 'Root',
                    parent_id: null,
                    position: 0,
                    blocks: [],
                },
                {
                    id: 'page-5',
                    title: 'Child',
                    parent_id: 'page-4',
                    position: 0,
                    blocks: [],
                },
            ] as any;

            const pageStructures = (importer as any).convertLegacyPagesToPageData(legacyPages, 'host-parent', 3);

            expect(pageStructures).toHaveLength(2);
            expect(pageStructures[0].id).not.toBe('page-4');
            expect(pageStructures[1].id).not.toBe('page-5');
            expect(pageStructures[0].parentId).toBe('host-parent');
            expect(pageStructures[0].order).toBe(3);
            expect(pageStructures[1].parentId).toBe(pageStructures[0].id);

            ydoc.destroy();
        });

        it('should remap block and component IDs for legacy imports', () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const legacyPages = [
                {
                    id: 'page-4',
                    title: 'Root',
                    parent_id: null,
                    position: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Main',
                            iconName: 'text',
                            position: 0,
                            blockProperties: {},
                            idevices: [
                                {
                                    id: 'idevice-2',
                                    type: 'text',
                                    title: 'Text',
                                    icon: 'text',
                                    position: 0,
                                    htmlView: '<p>Hello</p>',
                                    feedbackHtml: '',
                                    feedbackButton: '',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ] as any;

            const pageStructures = (importer as any).convertLegacyPagesToPageData(legacyPages, null, 0);
            const block = pageStructures[0].blocks[0];
            const component = block.components[0];

            expect(block.id).not.toBe('block-1');
            expect(block.blockId).toBe(block.id);
            expect(component.id).not.toBe('idevice-2');
            expect(component.ideviceId).toBe(component.id);

            ydoc.destroy();
        });

        it('should extract scrambled-list properties from legacy htmlView', () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const legacyPages = [
                {
                    id: 'page-4',
                    title: 'Root',
                    parent_id: null,
                    position: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Main',
                            iconName: 'scrambled-list',
                            position: 0,
                            blockProperties: {},
                            idevices: [
                                {
                                    id: 'idevice-2',
                                    type: 'scrambled-list',
                                    title: 'Scrambled',
                                    icon: 'scrambled-list',
                                    position: 0,
                                    htmlView:
                                        '<div class="exe-sortableList">' +
                                        '<div class="exe-sortableList-instructions"><p>Order items</p></div>' +
                                        '<ul class="exe-sortableList-list">' +
                                        '<li>One</li><li><strong>Two</strong></li><li>Three</li>' +
                                        '</ul>' +
                                        '<p class="exe-sortableList-buttonText">Check legacy</p>' +
                                        '<p class="exe-sortableList-rightText"><em>Right</em></p>' +
                                        '<p class="exe-sortableList-wrongText">Wrong</p>' +
                                        '</div>',
                                    feedbackHtml: '',
                                    feedbackButton: '',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ] as any;

            const pageStructures = (importer as any).convertLegacyPagesToPageData(legacyPages, null, 0);
            const component = pageStructures[0].blocks[0].components[0];

            expect(component.properties.options).toEqual(['One', '<strong>Two</strong>', 'Three']);
            expect(component.properties.instructions).toBe('<p>Order items</p>');
            expect(component.properties.buttonText).toBe('Check legacy');
            expect(component.properties.rightText).toBe('Right');
            expect(component.properties.showSolutions).toBe(true);
            expect(component.properties.attemptsNumber).toBe(1);

            ydoc.destroy();
        });

        it('should remap exe-node: internal links in legacy import htmlView', () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const legacyPages = [
                {
                    id: 'page-1',
                    title: 'Home',
                    parent_id: null,
                    position: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Main',
                            iconName: 'text',
                            position: 0,
                            blockProperties: {},
                            idevices: [
                                {
                                    id: 'idevice-1',
                                    type: 'text',
                                    title: 'Text',
                                    icon: 'text',
                                    position: 0,
                                    htmlView: '<p><a href="exe-node:page-2#section1">Link to page 2</a></p>',
                                    feedbackHtml: '',
                                    feedbackButton: '',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
                {
                    id: 'page-2',
                    title: 'Second',
                    parent_id: null,
                    position: 1,
                    blocks: [],
                },
            ] as any;

            const pageStructures = (importer as any).convertLegacyPagesToPageData(legacyPages, null, 0);

            // The new page-2 ID should not be 'page-2'
            const newPage2Id = pageStructures[1].id;
            expect(newPage2Id).not.toBe('page-2');

            // The link in page-1's component should reference the new ID
            const htmlView = pageStructures[0].blocks[0].components[0].htmlView;
            expect(htmlView).toContain(`exe-node:${newPage2Id}#section1`);
            expect(htmlView).not.toContain('exe-node:page-2');

            ydoc.destroy();
        });

        it('should remap exe-node: links without anchor fragment in legacy import', () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const legacyPages = [
                {
                    id: 'page-10',
                    title: 'Home',
                    parent_id: null,
                    position: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Main',
                            iconName: 'text',
                            position: 0,
                            blockProperties: {},
                            idevices: [
                                {
                                    id: 'idevice-1',
                                    type: 'text',
                                    title: 'Text',
                                    icon: 'text',
                                    position: 0,
                                    htmlView: '<p><a href="exe-node:page-20">Link to page 20</a></p>',
                                    feedbackHtml: '',
                                    feedbackButton: '',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
                {
                    id: 'page-20',
                    title: 'Target',
                    parent_id: null,
                    position: 1,
                    blocks: [],
                },
            ] as any;

            const pageStructures = (importer as any).convertLegacyPagesToPageData(legacyPages, null, 0);

            const newPage20Id = pageStructures[1].id;
            expect(newPage20Id).not.toBe('page-20');

            const htmlView = pageStructures[0].blocks[0].components[0].htmlView;
            expect(htmlView).toContain(`exe-node:${newPage20Id}`);
            expect(htmlView).not.toContain('exe-node:page-20');

            ydoc.destroy();
        });

        it('should remap exe-node: internal links in properties.textTextarea for text idevices', () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const legacyPages = [
                {
                    id: 'page-7',
                    title: 'Home',
                    parent_id: null,
                    position: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Main',
                            iconName: 'text',
                            position: 0,
                            blockProperties: {},
                            idevices: [
                                {
                                    id: 'idevice-1',
                                    type: 'text',
                                    title: 'Text',
                                    icon: 'text',
                                    position: 0,
                                    htmlView: '<p><a href="exe-node:page-9">Go to page 9</a></p>',
                                    feedbackHtml: '',
                                    feedbackButton: '',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
                {
                    id: 'page-9',
                    title: 'Target Page',
                    parent_id: null,
                    position: 1,
                    blocks: [],
                },
            ] as any;

            const pageStructures = (importer as any).convertLegacyPagesToPageData(legacyPages, null, 0);

            const newPage9Id = pageStructures[1].id;
            expect(newPage9Id).not.toBe('page-9');

            // htmlView should be remapped (already works)
            const htmlView = pageStructures[0].blocks[0].components[0].htmlView;
            expect(htmlView).toContain(`exe-node:${newPage9Id}`);
            expect(htmlView).not.toContain('exe-node:page-9');

            // properties.textTextarea must ALSO be remapped — this is what the workarea renders
            const props = pageStructures[0].blocks[0].components[0].properties;
            expect(props.textTextarea).toBeDefined();
            expect(props.textTextarea).toContain(`exe-node:${newPage9Id}`);
            expect(props.textTextarea).not.toContain('exe-node:page-9');

            ydoc.destroy();
        });

        it('should remap exe-node: links in nested properties objects', () => {
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const legacyPages = [
                {
                    id: 'page-3',
                    title: 'Source',
                    parent_id: null,
                    position: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Main',
                            iconName: 'custom',
                            position: 0,
                            blockProperties: {},
                            idevices: [
                                {
                                    id: 'idevice-1',
                                    type: 'custom-idevice',
                                    title: 'Custom',
                                    icon: 'custom',
                                    position: 0,
                                    htmlView: '',
                                    feedbackHtml: '',
                                    feedbackButton: '',
                                    properties: {
                                        someField: '<a href="exe-node:page-5#intro">link</a>',
                                    },
                                },
                            ],
                        },
                    ],
                },
                {
                    id: 'page-5',
                    title: 'Target',
                    parent_id: null,
                    position: 1,
                    blocks: [],
                },
            ] as any;

            const pageStructures = (importer as any).convertLegacyPagesToPageData(legacyPages, null, 0);

            const newPage5Id = pageStructures[1].id;
            expect(newPage5Id).not.toBe('page-5');

            const props = pageStructures[0].blocks[0].components[0].properties;
            expect(props.someField).toContain(`exe-node:${newPage5Id}#intro`);
            expect(props.someField).not.toContain('exe-node:page-5');

            ydoc.destroy();
        });
    });
});

describe('ElpxImporter - Legacy Format', () => {
    let testDir: string;

    beforeEach(() => {
        testDir = path.join('/tmp', `elp-legacy-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
        if (!existsSync(testDir)) {
            mkdirSync(testDir, { recursive: true });
        }
    });

    afterEach(() => {
        if (existsSync(testDir)) {
            rmSync(testDir, { recursive: true, force: true });
        }
    });

    describe('importFromBuffer with legacy format', () => {
        it('should import a legacy ELP file (contentv3.xml)', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // Should import at least one page
            expect(result.pages).toBeGreaterThan(0);

            // Verify Y.Doc structure
            const navigation = ydoc.getArray('navigation');
            expect(navigation.length).toBe(result.pages);

            // Verify metadata was set
            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('title')).toBeTruthy();

            // Cleanup
            ydoc.destroy();
        });

        it('should set correct metadata from legacy ELP file', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromBuffer(new Uint8Array(elpBuffer));

            const metadata = ydoc.getMap('metadata');
            // Legacy files should have default addMathJax, globalFont and pass score options
            expect(metadata.get('addMathJax')).toBe(false);
            expect(metadata.get('globalFont')).toBe('default');
            expect(metadata.get('passScore')).toBe(5);
            expect(metadata.get('passScoreEveryActivity')).toBe(false);
            // Should have language
            expect(metadata.get('language')).toBeTruthy();

            ydoc.destroy();
        });

        it('should import pages with iDevices from legacy format', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromBuffer(new Uint8Array(elpBuffer));

            const navigation = ydoc.getArray('navigation');
            expect(navigation.length).toBeGreaterThan(0);

            // Get first page
            const firstPage = navigation.get(0) as Y.Map<unknown>;
            expect(firstPage.get('pageName')).toBeTruthy();

            // Check blocks exist
            const blocks = firstPage.get('blocks') as Y.Array<unknown>;
            expect(blocks).toBeDefined();

            ydoc.destroy();
        });

        it('should report progress during legacy import', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const progressEvents: string[] = [];

            await importer.importFromBuffer(new Uint8Array(elpBuffer), {
                onProgress: progress => {
                    progressEvents.push(progress.phase);
                },
            });

            // Should have all phases
            expect(progressEvents).toContain('decompress');
            expect(progressEvents).toContain('assets');
            expect(progressEvents).toContain('structure');
            expect(progressEvents).toContain('precache');

            ydoc.destroy();
        });

        it('should return zipContents in result for legacy format', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // zipContents should be returned for theme import optimization
            expect(result.zipContents).toBeDefined();
            expect(typeof result.zipContents).toBe('object');
            // Legacy files use contentv3.xml
            expect(result.zipContents!['contentv3.xml']).toBeDefined();

            ydoc.destroy();
        });

        it('should handle larger legacy ELP file', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_el_cid.elp');
            if (!existsSync(elpPath)) {
                return; // Skip if file doesn't exist
            }

            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // Should import multiple pages
            expect(result.pages).toBeGreaterThan(0);

            // Verify metadata
            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('title')).toBeTruthy();

            ydoc.destroy();
        });

        it('should generate new format asset URLs (asset://uuid.ext) for legacy files with assets', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_el_cid.elp');
            if (!existsSync(elpPath)) {
                return; // Skip if file doesn't exist
            }

            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // This file should have assets
            expect(result.assets).toBeGreaterThan(0);

            // Helper to find all asset:// URLs in content
            const findAssetUrls = (obj: unknown): string[] => {
                const urls: string[] = [];
                const assetRegex = /asset:\/\/[a-f0-9-]+(?:\.[a-z0-9]+)?/gi;

                if (typeof obj === 'string') {
                    const matches = obj.match(assetRegex);
                    if (matches) urls.push(...matches);
                } else if (obj instanceof Y.Text) {
                    const text = obj.toString();
                    const matches = text.match(assetRegex);
                    if (matches) urls.push(...matches);
                } else if (obj instanceof Y.Map) {
                    obj.forEach(value => {
                        urls.push(...findAssetUrls(value));
                    });
                } else if (obj instanceof Y.Array) {
                    obj.forEach(item => {
                        urls.push(...findAssetUrls(item));
                    });
                } else if (typeof obj === 'object' && obj !== null) {
                    Object.values(obj).forEach(value => {
                        urls.push(...findAssetUrls(value));
                    });
                }
                return urls;
            };

            const navigation = ydoc.getArray('navigation');
            const assetUrls = findAssetUrls(navigation);

            // If there are asset URLs, verify they're in new format (uuid.ext or just uuid, not uuid/path)
            if (assetUrls.length > 0) {
                for (const url of assetUrls) {
                    // New format: asset://uuid.ext or asset://uuid (NO slash after uuid)
                    expect(url).not.toMatch(/asset:\/\/[a-f0-9-]+\//i);
                }
            }

            ydoc.destroy();
        });

        it('should respect clearExisting option with legacy format', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();

            // First import
            const importer1 = new ElpxImporter(ydoc, null, silentLogger);
            const result1 = await importer1.importFromBuffer(new Uint8Array(elpBuffer));

            // Second import without clearing
            const importer2 = new ElpxImporter(ydoc, null, silentLogger);
            const result2 = await importer2.importFromBuffer(new Uint8Array(elpBuffer), { clearExisting: false });

            const navigation = ydoc.getArray('navigation');
            // Should have pages from both imports
            expect(navigation.length).toBe(result1.pages + result2.pages);

            ydoc.destroy();
        });

        it('should make legacy incremental imports undoable when UndoManager tracks clientID origin', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const navigation = ydoc.getArray('navigation');
            const metadata = ydoc.getMap('metadata');

            ydoc.transact(() => {
                const basePage = new Y.Map();
                basePage.set('id', 'base-page');
                basePage.set('pageId', 'base-page');
                basePage.set('pageName', 'Base');
                basePage.set('title', 'Base');
                basePage.set('parentId', null);
                basePage.set('order', 0);
                basePage.set('blocks', new Y.Array());
                navigation.push([basePage]);
            }, ydoc.clientID);

            const undoManager = new Y.UndoManager([navigation, metadata], {
                trackedOrigins: new Set([ydoc.clientID]),
                captureTimeout: 0,
            });
            undoManager.clear();

            const importer = new ElpxImporter(ydoc, null, silentLogger);
            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer), { clearExisting: false });

            expect(result.pages).toBeGreaterThan(0);
            expect(navigation.length).toBe(1 + result.pages);
            expect(undoManager.undoStack.length).toBeGreaterThan(0);

            undoManager.undo();
            expect(navigation.length).toBe(1);

            undoManager.destroy();
            ydoc.destroy();
        });
    });

    describe('importFromZipContents with legacy format', () => {
        it('should import from pre-extracted legacy ZIP contents', async () => {
            const fflate = await import('fflate');
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            // Decompress the ZIP to get contents
            const zipContents = fflate.unzipSync(new Uint8Array(elpBuffer));

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const result = await importer.importFromZipContents(zipContents);

            expect(result.pages).toBeGreaterThan(0);

            const navigation = ydoc.getArray('navigation');
            expect(navigation.length).toBe(result.pages);

            ydoc.destroy();
        });

        it('should detect legacy format from contentv3.xml', async () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test Project"/>
    <string role="key" value="_author"/>
    <unicode value="Test Author"/>
    <string role="key" value="_description"/>
    <unicode value="Test Description"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Home Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Text"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Hello World&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
            };

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            const result = await importer.importFromZipContents(zipContents);

            // Should import the page
            expect(result.pages).toBeGreaterThan(0);

            // Verify metadata
            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('title')).toBe('Test Project');
            expect(metadata.get('author')).toBe('Test Author');
            expect(metadata.get('language')).toBe('en');

            // Verify page structure
            const navigation = ydoc.getArray('navigation');
            const page = navigation.get(0) as Y.Map<unknown>;
            expect(page.get('pageName')).toBe('Home Page');

            ydoc.destroy();
        });

        it('should throw error when no content.xml or contentv3.xml', async () => {
            const zipContents: Record<string, Uint8Array> = {
                'other-file.txt': new TextEncoder().encode('hello'),
            };

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await expect(importer.importFromZipContents(zipContents)).rejects.toThrow('content.xml is missing');

            ydoc.destroy();
        });

        it('should handle legacy XML with export options', async () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_addPagination"/>
    <bool value="1"/>
    <string role="key" value="_addSearchBox"/>
    <bool value="1"/>
    <string role="key" value="_addExeLink"/>
    <bool value="0"/>
    <string role="key" value="_addAccessibilityToolbar"/>
    <bool value="1"/>
    <string role="key" value="exportSource"/>
    <bool value="1"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
            };

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromZipContents(zipContents);

            // Verify export options are set
            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('addPagination')).toBe(true);
            expect(metadata.get('addSearchBox')).toBe(true);
            expect(metadata.get('addExeLink')).toBe(false);
            expect(metadata.get('addAccessibilityToolbar')).toBe(true);
            expect(metadata.get('exportSource')).toBe(true);
            // Legacy files use defaults for new fields
            expect(metadata.get('addMathJax')).toBe(false);
            expect(metadata.get('globalFont')).toBe('default');
            expect(metadata.get('passScore')).toBe(5);

            ydoc.destroy();
        });

        it('should handle legacy XML with footer and extra head content', async () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="footer"/>
    <unicode value="Custom Footer"/>
    <string role="key" value="_extraHeadContent"/>
    <unicode value="&lt;meta name=&quot;test&quot;&gt;"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
            };

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromZipContents(zipContents);

            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('footer')).toBe('Custom Footer');
            expect(metadata.get('extraHeadContent')).toContain('meta');

            ydoc.destroy();
        });

        it('should handle iDevice with feedback', async () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_lang"/>
    <unicode value="es"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.reflectionidevice.ReflectionIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Reflection"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Question&lt;/p&gt;"/>
                  </dictionary>
                </instance>
                <instance class="exe.engine.field.FeedbackField" reference="5">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Answer&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
            };

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);

            await importer.importFromZipContents(zipContents);

            const navigation = ydoc.getArray('navigation');
            const page = navigation.get(0) as Y.Map<unknown>;
            const blocks = page.get('blocks') as Y.Array<unknown>;
            expect(blocks.length).toBeGreaterThan(0);

            const block = blocks.get(0) as Y.Map<unknown>;
            const components = block.get('components') as Y.Array<unknown>;
            expect(components.length).toBeGreaterThan(0);

            const component = components.get(0) as Y.Map<unknown>;
            const htmlView = component.get('htmlView') as string;
            expect(htmlView).toContain('Question');
            expect(htmlView).toContain('feedback');

            ydoc.destroy();
        });
    });
});

describe('ElpxImporter - findAssetUrlForPath coverage', () => {
    let testDir: string;

    beforeEach(() => {
        testDir = path.join('/tmp', `elp-asset-url-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
        if (!existsSync(testDir)) {
            mkdirSync(testDir, { recursive: true });
        }
    });

    afterEach(() => {
        if (existsSync(testDir)) {
            rmSync(testDir, { recursive: true, force: true });
        }
    });

    describe('findAssetUrlForPath via convertAssetPathsInObject', () => {
        it('should convert resources/ path with exact match in assetMap', async () => {
            // Create a legacy XML with a gallery iDevice that has image paths in properties
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test Gallery"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.galleryidevice.GalleryIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Gallery"/>
              <string role="key" value="images"/>
              <list>
                <instance class="exe.engine.galleryidevice.GalleryImage" reference="4">
                  <dictionary>
                    <string role="key" value="_imageResource"/>
                    <instance class="exe.engine.resource.Resource" reference="5">
                      <dictionary>
                        <string role="key" value="_storageName"/>
                        <unicode value="image1.jpg"/>
                      </dictionary>
                    </instance>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            // Create ZIP contents with the asset
            const imageData = new Uint8Array([255, 216, 255, 224]); // JPEG header
            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
                'resources/image1.jpg': imageData,
            };

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromZipContents(zipContents);

            // Asset extraction creates multiple mappings for lookup flexibility
            expect(result.assets).toBeGreaterThanOrEqual(1);
            expect(result.pages).toBe(1);

            ydoc.destroy();
        });

        it('should convert resources/ path by stripping prefix when asset stored at root', async () => {
            // Legacy ELP files store assets at root level but reference them as resources/filename
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Text"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;img src=&quot;resources/photo.png&quot; /&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            // Asset stored at root level (legacy format)
            const imageData = new Uint8Array([137, 80, 78, 71]); // PNG header
            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
                'photo.png': imageData, // Root level asset
            };

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromZipContents(zipContents);

            // Asset extraction creates multiple mappings for lookup flexibility
            expect(result.assets).toBeGreaterThanOrEqual(1);

            // Verify the HTML content was converted to use asset:// URL
            const navigation = ydoc.getArray('navigation');
            const page = navigation.get(0) as Y.Map<unknown>;
            const blocks = page.get('blocks') as Y.Array<unknown>;
            const block = blocks.get(0) as Y.Map<unknown>;
            const components = block.get('components') as Y.Array<unknown>;
            const component = components.get(0) as Y.Map<unknown>;
            const htmlView = component.get('htmlView') as string;

            // Should contain asset:// URL, not resources/ path
            expect(htmlView).toContain('asset://');
            expect(htmlView).not.toContain('resources/photo.png');

            ydoc.destroy();
        });

        it('should convert resources/ path by filename-only match', async () => {
            // Test case where assetMap has 'subfolder/image.png' but we search for 'resources/image.png'
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Text"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;img src=&quot;resources/document.pdf&quot; /&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            // Asset stored in subdirectory - filename-only match should find it
            const pdfData = new Uint8Array([37, 80, 68, 70]); // PDF header
            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
                'resources/files/document.pdf': pdfData, // Nested in subdirectory
            };

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromZipContents(zipContents);

            // Asset extraction creates multiple mappings for lookup flexibility
            expect(result.assets).toBeGreaterThanOrEqual(1);

            // Verify the HTML content was converted to use asset:// URL
            const navigation = ydoc.getArray('navigation');
            const page = navigation.get(0) as Y.Map<unknown>;
            const blocks = page.get('blocks') as Y.Array<unknown>;
            const block = blocks.get(0) as Y.Map<unknown>;
            const components = block.get('components') as Y.Array<unknown>;
            const component = components.get(0) as Y.Map<unknown>;
            const htmlView = component.get('htmlView') as string;

            // Should contain asset:// URL
            expect(htmlView).toContain('asset://');

            ydoc.destroy();
        });

        it('should convert images embedded in a legacy dropdown (ListaIdevice) form to asset:// URLs', async () => {
            // Regression for legacy "Actividad desplegable" (ListaIdevice → form):
            // the image lives inside the question HTML stored in an iDevice
            // PROPERTY (questionsData[].baseText), not in htmlView. It must still
            // be rewritten to an asset:// URL, otherwise the picture renders
            // broken and only its alt text is shown.
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.listaidevice.ListaIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Dropdown"/>
              <string role="key" value="_content"/>
              <instance class="exe.engine.listaidevice.ListaField" reference="4">
                <dictionary>
                  <string role="key" value="_encodedContent"/>
                  <unicode value="&lt;p&gt;&lt;img src=&quot;dropimg.png&quot;/&gt;&lt;/p&gt;&lt;p&gt;Pick the &lt;u&gt;right&lt;/u&gt; one&lt;/p&gt;"/>
                  <string role="key" value="content_w_resourcePaths"/>
                  <unicode value="&lt;p&gt;&lt;img src=&quot;resources/dropimg.png&quot;/&gt;&lt;/p&gt;&lt;p&gt;Pick the &lt;u&gt;right&lt;/u&gt; one&lt;/p&gt;"/>
                  <string role="key" value="otras"/>
                  <unicode value="wrong1|wrong2"/>
                </dictionary>
              </instance>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            // Image stored at root level (legacy format)
            const imageData = new Uint8Array([137, 80, 78, 71]); // PNG header
            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
                'dropimg.png': imageData,
            };

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromZipContents(zipContents);
            expect(result.assets).toBeGreaterThanOrEqual(1);

            // Collect every string stored under the imported navigation tree
            // (iDevice properties are serialised into the jsonProperties string).
            const collectStrings = (obj: unknown): string[] => {
                if (typeof obj === 'string') return [obj];
                if (obj instanceof Y.Text) return [obj.toString()];
                if (obj instanceof Y.Map) {
                    const out: string[] = [];
                    obj.forEach(v => out.push(...collectStrings(v)));
                    return out;
                }
                if (obj instanceof Y.Array) {
                    const out: string[] = [];
                    obj.forEach(v => out.push(...collectStrings(v)));
                    return out;
                }
                if (obj && typeof obj === 'object') {
                    return Object.values(obj).flatMap(collectStrings);
                }
                return [];
            };

            const navigation = ydoc.getArray('navigation');
            const questionProps = collectStrings(navigation).filter(s => s.includes('questionsData'));

            // The dropdown must have been imported as a form with questionsData
            expect(questionProps.length).toBeGreaterThan(0);
            const parsed = JSON.parse(questionProps[0]) as { questionsData: { baseText: string }[] };
            const baseText = parsed.questionsData[0].baseText;

            // Gap markers must survive, and the embedded image must be rewritten
            // to an asset:// URL rather than left as a bare or resources/ path.
            expect(baseText).toContain('<u>right</u>');
            expect(baseText).toContain('asset://');
            expect(baseText).not.toContain('src="dropimg.png"');
            expect(baseText).not.toContain('src="resources/dropimg.png"');

            ydoc.destroy();
        });

        it('should handle files without extension in resources directory', async () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Text"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;a href=&quot;resources/LICENSE&quot;&gt;License&lt;/a&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            // Asset without extension in resources/ directory
            const textData = new TextEncoder().encode('MIT License...');
            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
                'resources/LICENSE': textData,
            };

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromZipContents(zipContents);

            // Files in resources/ directory are extracted as assets regardless of extension
            // The MEDIA_EXTENSIONS check only applies to root-level files
            expect(result.assets).toBeGreaterThanOrEqual(1);

            // Verify the file without extension generates an asset:// URL without extension
            const navigation = ydoc.getArray('navigation');
            const page = navigation.get(0) as Y.Map<unknown>;
            const blocks = page.get('blocks') as Y.Array<unknown>;
            const block = blocks.get(0) as Y.Map<unknown>;
            const components = block.get('components') as Y.Array<unknown>;
            const component = components.get(0) as Y.Map<unknown>;
            const htmlView = component.get('htmlView') as string;

            // Should contain asset:// URL for the file without extension
            expect(htmlView).toContain('asset://');

            ydoc.destroy();
        });

        it('should generate new format URLs (asset://uuid.ext) for all asset path lookups', async () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Text"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;img src=&quot;resources/test.gif&quot; /&gt;&lt;img src=&quot;resources/other.webp&quot; /&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const gifData = new Uint8Array([71, 73, 70, 56]); // GIF header
            const webpData = new Uint8Array([82, 73, 70, 70]); // WEBP header
            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
                'resources/test.gif': gifData,
                'resources/other.webp': webpData,
            };

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(testDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            await importer.importFromZipContents(zipContents);

            // Get the HTML content and verify asset URLs are in new format
            const navigation = ydoc.getArray('navigation');
            const page = navigation.get(0) as Y.Map<unknown>;
            const blocks = page.get('blocks') as Y.Array<unknown>;
            const block = blocks.get(0) as Y.Map<unknown>;
            const components = block.get('components') as Y.Array<unknown>;
            const component = components.get(0) as Y.Map<unknown>;
            const htmlView = component.get('htmlView') as string;

            // Verify URLs are in new format: asset://uuid.ext (no slash after uuid)
            const assetUrlRegex = /asset:\/\/[a-z0-9./]+/gi;
            const assetUrls = htmlView.match(assetUrlRegex) || [];
            expect(assetUrls.length).toBeGreaterThan(0);

            for (const url of assetUrls) {
                // New format should NOT have slash after uuid: asset://uuid/something
                // Instead it should be asset://uuid.ext or asset://path.ext
                expect(url).not.toMatch(/asset:\/\/[a-f0-9-]{36}\//i);
            }

            ydoc.destroy();
        });
    });
});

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

        it('should invoke progress callback for each asset during extraction', async () => {
            const handler = new FileSystemAssetHandler(testDir);

            const zip = {
                'resources/image1.png': new Uint8Array([137, 80, 78, 71]),
                'resources/image2.jpg': new Uint8Array([255, 216, 255, 224]),
                'resources/doc.pdf': new Uint8Array([37, 80, 68, 70]),
                'content.xml': new Uint8Array([60, 63, 120, 109, 108]),
            };

            const progressCalls: { current: number; total: number; filename: string }[] = [];

            await handler.extractAssetsFromZip(zip, (current, total, filename) => {
                progressCalls.push({ current, total, filename });
            });

            // Should have exactly 3 progress calls (one per asset)
            expect(progressCalls.length).toBe(3);

            // Total should be consistent across all calls
            expect(progressCalls[0].total).toBe(3);
            expect(progressCalls[1].total).toBe(3);
            expect(progressCalls[2].total).toBe(3);

            // Current should increment from 1 to 3
            expect(progressCalls[0].current).toBe(1);
            expect(progressCalls[1].current).toBe(2);
            expect(progressCalls[2].current).toBe(3);

            // Filenames should be the base names of the assets
            const filenames = progressCalls.map(p => p.filename);
            expect(filenames).toContain('image1.png');
            expect(filenames).toContain('image2.jpg');
            expect(filenames).toContain('doc.pdf');
        });
    });

    describe('metadata clearing on re-import (clearExisting: true)', () => {
        it('should clear stale subtitle/footer/extraHeadContent/theme when importing a project without them', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/basic-example.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const metadata = ydoc.getMap('metadata');

            // Simulate stale values from a previous project
            metadata.set('subtitle', 'Old Subtitle');
            metadata.set('footer', 'Old Footer');
            metadata.set('extraHeadContent', '<meta name="old">');
            metadata.set('theme', 'fancy-theme');

            // Import a project that does NOT have these fields set (basic-example.elp)
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(new Uint8Array(elpBuffer));

            // Stale values should be cleared (set to empty/undefined/default), not persist
            expect(metadata.get('subtitle')).toBeFalsy();
            expect(metadata.get('footer')).toBeFalsy();
            expect(metadata.get('extraHeadContent')).toBeFalsy();
            // Theme should fall back to 'base' when not set in the imported file
            expect(metadata.get('theme')).toBe('base');
            // Title should be set from the imported file
            expect(metadata.get('title')).toBe('Main title');

            ydoc.destroy();
        });

        it('should clear stale subtitle/footer/extraHeadContent when importing legacy format', async () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Legacy Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const zipContents: Record<string, Uint8Array> = {
                'contentv3.xml': new TextEncoder().encode(legacyXml),
            };

            const ydoc = new Y.Doc();
            const metadata = ydoc.getMap('metadata');

            // Simulate stale values from a previous project
            metadata.set('subtitle', 'Old Subtitle');
            metadata.set('footer', 'Old Footer');
            metadata.set('extraHeadContent', '<meta name="old">');
            metadata.set('theme', 'fancy-theme');

            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromZipContents(zipContents);

            // Legacy format should clear stale values
            expect(metadata.get('subtitle')).toBe('');
            expect(metadata.get('footer')).toBeFalsy();
            expect(metadata.get('extraHeadContent')).toBeFalsy();
            expect(metadata.get('theme')).toBe('base');
            expect(metadata.get('title')).toBe('Legacy Project');

            ydoc.destroy();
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
    });
});

describe('ElpxImporter - exe-node link remapping on import', () => {
    let testDir: string;

    beforeEach(() => {
        testDir = path.join('/tmp', `elp-anchor-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
        if (!existsSync(testDir)) {
            mkdirSync(testDir, { recursive: true });
        }
    });

    afterEach(() => {
        if (existsSync(testDir)) {
            rmSync(testDir, { recursive: true, force: true });
        }
    });

    it('should keep exe-node: cross-page anchor links pointing at the imported pages when importing anchors.zip', async () => {
        const elpPath = path.join(process.cwd(), 'test/fixtures/anchors.zip');
        const elpBuffer = await fs.readFile(elpPath);

        const ydoc = new Y.Doc();
        const assetHandler = new FileSystemAssetHandler(testDir);
        const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

        await importer.importFromBuffer(new Uint8Array(elpBuffer));

        const navigation = ydoc.getArray('navigation');
        expect(navigation.length).toBe(3); // aaa, bbb, ccc

        // Collect imported page IDs and the HTML content of components
        const importedPageIds: string[] = [];
        const allHtmlContent: string[] = [];

        for (let i = 0; i < navigation.length; i++) {
            const page = navigation.get(i) as Y.Map<unknown>;
            importedPageIds.push((page.get('id') as string) || (page.get('pageId') as string));

            const blocks = page.get('blocks') as Y.Array<unknown>;
            for (let j = 0; j < (blocks?.length ?? 0); j++) {
                const block = blocks.get(j) as Y.Map<unknown>;
                const components = block.get('components') as Y.Array<unknown>;
                for (let k = 0; k < (components?.length ?? 0); k++) {
                    const comp = components.get(k) as Y.Map<unknown>;
                    const html = comp.get('htmlView') as string;
                    if (html) allHtmlContent.push(html);
                }
            }
        }

        const combinedHtml = allHtmlContent.join('\n');

        // After the v4 ID preservation fix, internal exe-node: links should
        // continue to point at the (preserved) imported page IDs. At least one
        // of the imported page IDs must appear as the target of an exe-node link.
        const hasResolvedLink = importedPageIds.some(id => combinedHtml.includes(`exe-node:${id}`));
        expect(hasResolvedLink).toBe(true);

        // No dangling exe-node: link should reference an ID that is not in
        // the imported navigation (collision-only remap still applies in
        // merge-mode imports, but this fixture is a fresh import).
        // Match every char the importer's boundary considers part of an id
        // (mirrors the (?![A-Za-z0-9_-]) lookahead in remapInternalPageLinks).
        const linkPattern = /exe-node:([a-zA-Z0-9_-]+)/g;
        const referencedIds = new Set<string>();
        let m: RegExpExecArray | null;
        while ((m = linkPattern.exec(combinedHtml)) !== null) {
            referencedIds.add(m[1]);
        }
        for (const refId of referencedIds) {
            expect(importedPageIds).toContain(refId);
        }

        ydoc.destroy();
    });

    it('should preserve anchor fragments when remapping exe-node: links', async () => {
        const fflate = await import('fflate');
        const encoder = new TextEncoder();

        // Build a minimal ELP with two pages where page 1 links to page 2 with an anchor
        const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>Anchor Test</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
  <odeProperty><key>pp_theme</key><value>base</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>original-page-aaa</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
  <odePagStructures>
    <odePagStructure>
      <odeBlockId>block-aaa-1</odeBlockId>
      <blockName>Text</blockName>
      <odeBlockOrder>0</odeBlockOrder>
      <odeComponents>
        <odeComponent>
          <odeIdeviceId>comp-aaa-1</odeIdeviceId>
          <odeIdeviceTypeName>text</odeIdeviceTypeName>
          <odeComponentOrder>0</odeComponentOrder>
          <htmlView><![CDATA[<p><a href="exe-node:original-page-bbb#my-anchor">Link with anchor</a></p>]]></htmlView>
        </odeComponent>
      </odeComponents>
    </odePagStructure>
  </odePagStructures>
</odeNavStructure>
<odeNavStructure>
  <odePageId>original-page-bbb</odePageId>
  <odeParentPageId>original-page-aaa</odeParentPageId>
  <pageName>Page B</pageName>
  <odeNavStructureOrder>1</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

        const zipData = fflate.zipSync({
            'content.xml': encoder.encode(contentXml),
        });

        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);
        await importer.importFromBuffer(zipData);

        const navigation = ydoc.getArray('navigation');
        expect(navigation.length).toBe(2);

        const pageB = navigation.get(1) as Y.Map<unknown>;
        const newPageBId = (pageB.get('id') ?? pageB.get('pageId')) as string;
        // After the v4 ID preservation fix, a fresh import keeps the original
        // <odePageId> verbatim, so the imported Page B id equals the XML id.
        expect(newPageBId).toBe('original-page-bbb');

        // Get the component HTML from page A
        const pageA = navigation.get(0) as Y.Map<unknown>;
        const blocks = pageA.get('blocks') as Y.Array<unknown>;
        const block = blocks.get(0) as Y.Map<unknown>;
        const components = block.get('components') as Y.Array<unknown>;
        const comp = components.get(0) as Y.Map<unknown>;
        const html = comp.get('htmlView') as string;

        // Link must reference the imported page id and preserve the fragment.
        expect(html).toContain(`exe-node:${newPageBId}#my-anchor`);

        ydoc.destroy();
    });

    it('should remove legacy exe-text wrapper from JsIdevice htmlView and jsonProperties textTextarea', async () => {
        const fflate = await import('fflate');
        const encoder = new TextEncoder();

        const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>JsIdevice Wrapper Test</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
  <odeProperty><key>pp_theme</key><value>base</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
  <odePagStructures>
    <odePagStructure>
      <odeBlockId>block-a-1</odeBlockId>
      <blockName>Text</blockName>
      <odeBlockOrder>0</odeBlockOrder>
      <odeComponents>
        <odeComponent>
          <odeIdeviceId>comp-a-1</odeIdeviceId>
          <odeIdeviceTypeName>JsIdevice</odeIdeviceTypeName>
          <odeComponentOrder>0</odeComponentOrder>
          <htmlView><![CDATA[<div class="exe-text"><p>HTML content</p></div>]]></htmlView>
          <jsonProperties><![CDATA[{"textTextarea":"&lt;div class=&quot;exe-text&quot;&gt;&lt;p&gt;JSON content&lt;/p&gt;&lt;/div&gt;","htmlView":"&lt;div class=&quot;exe-text&quot;&gt;&lt;p&gt;JSON htmlView&lt;/p&gt;&lt;/div&gt;"}]]></jsonProperties>
        </odeComponent>
      </odeComponents>
    </odePagStructure>
  </odePagStructures>
</odeNavStructure>
</odeNavStructures>
</ode>`;

        const zipData = fflate.zipSync({
            'content.xml': encoder.encode(contentXml),
        });

        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);
        await importer.importFromBuffer(zipData);

        const navigation = ydoc.getArray('navigation');
        const page = navigation.get(0) as Y.Map<unknown>;
        const blocks = page.get('blocks') as Y.Array<unknown>;
        const block = blocks.get(0) as Y.Map<unknown>;
        const components = block.get('components') as Y.Array<unknown>;
        const comp = components.get(0) as Y.Map<unknown>;

        const html = comp.get('htmlView') as string;
        expect(html).toBe('<p>HTML content</p>');
        expect(html).not.toContain('class="exe-text"');

        const rawJson = comp.get('jsonProperties') as string;
        const props = JSON.parse(rawJson) as { textTextarea?: string };
        expect(props.textTextarea).toBe('<p>JSON content</p>');
        expect(props.textTextarea).not.toContain('class="exe-text"');
        expect((props as Record<string, string>).htmlView).toBe('<p>JSON htmlView</p>');
        expect((props as Record<string, string>).htmlView).not.toContain('class="exe-text"');

        ydoc.destroy();
    });

    it('should unwrap exe-text and preserve trailing feedback siblings in text htmlView', async () => {
        const fflate = await import('fflate');
        const encoder = new TextEncoder();

        const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>Text Wrapper Test</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
  <odeProperty><key>pp_theme</key><value>base</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
  <odePagStructures>
    <odePagStructure>
      <odeBlockId>block-a-1</odeBlockId>
      <blockName>Text</blockName>
      <odeBlockOrder>0</odeBlockOrder>
      <odeComponents>
        <odeComponent>
          <odeIdeviceId>comp-a-1</odeIdeviceId>
          <odeIdeviceTypeName>text</odeIdeviceTypeName>
          <odeComponentOrder>0</odeComponentOrder>
          <htmlView><![CDATA[<div class="exe-text"><p>Main</p></div><div class="iDevice_buttons feedback-button js-required"><input type="button" class="feedbackbutton" value="Info" /></div><div class="feedback js-feedback js-hidden">Info content</div>]]></htmlView>
        </odeComponent>
      </odeComponents>
    </odePagStructure>
  </odePagStructures>
</odeNavStructure>
</odeNavStructures>
</ode>`;

        const zipData = fflate.zipSync({ 'content.xml': encoder.encode(contentXml) });

        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);
        await importer.importFromBuffer(zipData);

        const navigation = ydoc.getArray('navigation');
        const page = navigation.get(0) as Y.Map<unknown>;
        const blocks = page.get('blocks') as Y.Array<unknown>;
        const block = blocks.get(0) as Y.Map<unknown>;
        const components = block.get('components') as Y.Array<unknown>;
        const comp = components.get(0) as Y.Map<unknown>;

        const html = comp.get('htmlView') as string;
        expect(html).toContain('<p>Main</p>');
        expect(html).toContain('iDevice_buttons feedback-button');
        expect(html).toContain('Info content');
        expect(html).not.toContain('<div class="exe-text">');

        ydoc.destroy();
    });

    // =========================================================================
    // Screenshot import tests
    // =========================================================================
    describe('screenshot import', () => {
        // Minimal valid 1x1 PNG (binary)
        const MINIMAL_PNG_BYTES = new Uint8Array([
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00,
            0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
            0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01, 0xe2,
            0x21, 0xbc, 0x33, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
        ]);

        const MINIMAL_CONTENT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>Screenshot Test</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-1</odePageId>
  <pageName>Home</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
  <odePagStructures/>
</odeNavStructure>
</odeNavStructures>
</ode>`;

        it('should import screenshot.png from archive root into metadata', async () => {
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(MINIMAL_CONTENT_XML),
                'screenshot.png': MINIMAL_PNG_BYTES,
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            const screenshot = metadata.get('screenshot') as string;
            expect(screenshot).toBeDefined();
            expect(screenshot).toContain('data:image/png;base64,');

            ydoc.destroy();
        });

        it('should work without screenshot.png (backward compatibility)', async () => {
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(MINIMAL_CONTENT_XML),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            const screenshot = metadata.get('screenshot');
            expect(screenshot).toBeUndefined();

            // Other metadata should still be set
            expect(metadata.get('title')).toBe('Screenshot Test');

            ydoc.destroy();
        });

        it('should store screenshot as valid base64 data URL that round-trips', async () => {
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(MINIMAL_CONTENT_XML),
                'screenshot.png': MINIMAL_PNG_BYTES,
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            const screenshot = metadata.get('screenshot') as string;

            // Verify the base64 can be decoded back to original bytes
            const base64Part = screenshot.split(',')[1];
            const decoded = atob(base64Part);
            const roundTripped = new Uint8Array(decoded.length);
            for (let i = 0; i < decoded.length; i++) {
                roundTripped[i] = decoded.charCodeAt(i);
            }
            // Check PNG signature is preserved
            expect(roundTripped[0]).toBe(0x89);
            expect(roundTripped[1]).toBe(0x50);
            expect(roundTripped[2]).toBe(0x4e);
            expect(roundTripped[3]).toBe(0x47);

            ydoc.destroy();
        });
    });

    describe('odeResources preservation', () => {
        it('should populate metadata.odeIdentifier and metadata.odeVersionId from <odeResources> on v4 import', async () => {
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeResources>
  <odeResource><key>odeId</key><value>20251201123456ABCDEF</value></odeResource>
  <odeResource><key>odeVersionId</key><value>20251201123456FEDCBA</value></odeResource>
  <odeResource><key>exe_version</key><value>4.0.0</value></odeResource>
</odeResources>
<odeProperties>
  <odeProperty><key>pp_title</key><value>OdeResources Preservation</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(contentXml),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('odeIdentifier')).toBe('20251201123456ABCDEF');
            expect(metadata.get('odeVersionId')).toBe('20251201123456FEDCBA');

            ydoc.destroy();
        });

        it('should tolerate missing <odeResources> block on v4 import', async () => {
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            // v4-style content.xml WITHOUT odeResources
            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>No OdeResources</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(contentXml),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            const odeId = metadata.get('odeIdentifier');
            const odeVersionId = metadata.get('odeVersionId');
            // Either undefined or empty string — export-side fallback will fill them in.
            expect(odeId === undefined || odeId === '').toBe(true);
            expect(odeVersionId === undefined || odeVersionId === '').toBe(true);

            ydoc.destroy();
        });

        it('should still populate metadata.odeIdentifier when <odeProperties> is absent (DTD edge case)', async () => {
            // The DTD makes <odeProperties> optional. A valid v4 content.xml
            // may carry <odeResources> alone. Stable identifiers must reach the
            // Y.Doc metadata regardless of whether <odeProperties> exists.
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeResources>
  <odeResource><key>odeId</key><value>20251201123456ABCDEF</value></odeResource>
  <odeResource><key>odeVersionId</key><value>20251201123456FEDCBA</value></odeResource>
  <odeResource><key>exe_version</key><value>4.0.0</value></odeResource>
</odeResources>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(contentXml),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('odeIdentifier')).toBe('20251201123456ABCDEF');
            expect(metadata.get('odeVersionId')).toBe('20251201123456FEDCBA');

            ydoc.destroy();
        });

        it('should round-trip scormIdentifier through <odeResources> (#1786)', async () => {
            // The user-set SCORM override survives ELPX download-and-reopen so
            // re-exports keep using the same manifest@identifier the LMS expects.
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeResources>
  <odeResource><key>odeId</key><value>20251201123456ABCDEF</value></odeResource>
  <odeResource><key>odeVersionId</key><value>20251201123456FEDCBA</value></odeResource>
  <odeResource><key>scormIdentifier</key><value>LMS-COURSE-XYZ</value></odeResource>
  <odeResource><key>exe_version</key><value>4.0.0</value></odeResource>
</odeResources>
<odeProperties>
  <odeProperty><key>pp_title</key><value>SCORM ID round-trip</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

            const zipData = fflate.zipSync({ 'content.xml': encoder.encode(contentXml) });
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('scormIdentifier')).toBe('LMS-COURSE-XYZ');

            ydoc.destroy();
        });

        it('should populate odeIdentifier even when odeVersionId is missing (partial odeResources)', async () => {
            // Partial resources -- importer keeps odeId, leaves odeVersionId
            // unset so the exporter's fallback generates a fresh value.
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeResources>
  <odeResource><key>odeId</key><value>20251201123456ABCDEF</value></odeResource>
</odeResources>
<odeProperties>
  <odeProperty><key>pp_title</key><value>Partial</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

            const zipData = fflate.zipSync({ 'content.xml': encoder.encode(contentXml) });
            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            expect(metadata.get('odeIdentifier')).toBe('20251201123456ABCDEF');
            const versionId = metadata.get('odeVersionId');
            expect(versionId === undefined || versionId === '').toBe(true);

            ydoc.destroy();
        });

        it('should tolerate empty <odeResources> block on v4 import', async () => {
            const fflate = await import('fflate');
            const encoder = new TextEncoder();

            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeResources></odeResources>
<odeProperties>
  <odeProperty><key>pp_title</key><value>Empty OdeResources</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(contentXml),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            const odeId = metadata.get('odeIdentifier');
            const odeVersionId = metadata.get('odeVersionId');
            expect(odeId === undefined || odeId === '').toBe(true);
            expect(odeVersionId === undefined || odeVersionId === '').toBe(true);

            ydoc.destroy();
        });

        it('should generate odeIdentifier and odeVersionId once on legacy v3 import', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_tema-10-ejemplo.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(new Uint8Array(elpBuffer));

            const metadata = ydoc.getMap('metadata');
            const odeId = metadata.get('odeIdentifier') as string;
            const odeVersionId = metadata.get('odeVersionId') as string;
            expect(typeof odeId).toBe('string');
            expect(typeof odeVersionId).toBe('string');
            expect(odeId).toMatch(/^\d{14}[A-Z0-9]{6}$/);
            expect(odeVersionId).toMatch(/^\d{14}[A-Z0-9]{6}$/);

            ydoc.destroy();
        });

        it('should round-trip odeId and odeVersionId through import -> generateOdeXml -> re-parse', async () => {
            const fflate = await import('fflate');
            const encoder = new TextEncoder();
            const { generateOdeXml } = await import('../export/generators/OdeXmlGenerator');

            const inputOdeId = '20251201123456ABCDEF';
            const inputOdeVersionId = '20251201123456FEDCBA';

            const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeResources>
  <odeResource><key>odeId</key><value>${inputOdeId}</value></odeResource>
  <odeResource><key>odeVersionId</key><value>${inputOdeVersionId}</value></odeResource>
  <odeResource><key>exe_version</key><value>4.0.0</value></odeResource>
</odeResources>
<odeProperties>
  <odeProperty><key>pp_title</key><value>Round Trip</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-a</odePageId>
  <pageName>Page A</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

            const zipData = fflate.zipSync({
                'content.xml': encoder.encode(contentXml),
            });

            const ydoc = new Y.Doc();
            const importer = new ElpxImporter(ydoc, null, silentLogger);
            await importer.importFromBuffer(zipData);

            const metadata = ydoc.getMap('metadata');
            const exportedXml = generateOdeXml(
                {
                    title: 'Round Trip',
                    author: '',
                    language: 'en',
                    theme: 'base',
                    odeIdentifier: metadata.get('odeIdentifier') as string,
                    odeVersionId: metadata.get('odeVersionId') as string,
                },
                [],
            );

            const odeIdMatch = exportedXml.match(/<key>odeId<\/key>\s*<value>([^<]+)<\/value>/);
            const odeVersionIdMatch = exportedXml.match(/<key>odeVersionId<\/key>\s*<value>([^<]+)<\/value>/);
            expect(odeIdMatch).not.toBeNull();
            expect(odeVersionIdMatch).not.toBeNull();
            expect(odeIdMatch![1]).toBe(inputOdeId);
            expect(odeVersionIdMatch![1]).toBe(inputOdeVersionId);

            ydoc.destroy();
        });
    });
});

describe('ElpxImporter - id preservation across v4 import', () => {
    // Minimal v4 content.xml with two sibling root pages, each with one block + one iDevice.
    // IDs use the canonical "Format A" shape produced by the workarea.
    const PAGE_A = 'page-mp0fppwf-71v64kl4r';
    const PAGE_B = 'page-mp0fppwf-71v64kl4s';
    const BLOCK_A = 'block-mp0fppwf-blkaaaaaa';
    const BLOCK_B = 'block-mp0fppwf-blkbbbbbb';
    const IDEVICE_A = 'idevice-mp0fppwf-idvaaaaaa';
    const IDEVICE_B = 'idevice-mp0fppwf-idvbbbbbb';

    const buildV4ContentXml = (pageAId = PAGE_A, pageBId = PAGE_B): string => `<?xml version="1.0" encoding="UTF-8"?>
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>ID Preservation Test</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
  <odeNavStructure>
    <odePageId>${pageAId}</odePageId>
    <odeParentPageId></odeParentPageId>
    <pageName>Page A</pageName>
    <odeNavStructureOrder>0</odeNavStructureOrder>
    <odePagStructures>
      <odePagStructure>
        <odePageId>${pageAId}</odePageId>
        <odeBlockId>${BLOCK_A}</odeBlockId>
        <blockName>BlockA</blockName>
        <iconName></iconName>
        <odePagStructureOrder>0</odePagStructureOrder>
        <odeComponents>
          <odeComponent>
            <odePageId>${pageAId}</odePageId>
            <odeBlockId>${BLOCK_A}</odeBlockId>
            <odeIdeviceId>${IDEVICE_A}</odeIdeviceId>
            <odeIdeviceTypeName>text</odeIdeviceTypeName>
            <htmlView><![CDATA[<p>Hello A with <a href="exe-node:${pageBId}">link</a></p>]]></htmlView>
            <jsonProperties><![CDATA[{"ideviceId":"${IDEVICE_A}","textTextarea":"<p>Hello A</p>"}]]></jsonProperties>
            <odeComponentsOrder>0</odeComponentsOrder>
          </odeComponent>
        </odeComponents>
      </odePagStructure>
    </odePagStructures>
  </odeNavStructure>
  <odeNavStructure>
    <odePageId>${pageBId}</odePageId>
    <odeParentPageId></odeParentPageId>
    <pageName>Page B</pageName>
    <odeNavStructureOrder>1</odeNavStructureOrder>
    <odePagStructures>
      <odePagStructure>
        <odePageId>${pageBId}</odePageId>
        <odeBlockId>${BLOCK_B}</odeBlockId>
        <blockName>BlockB</blockName>
        <iconName></iconName>
        <odePagStructureOrder>0</odePagStructureOrder>
        <odeComponents>
          <odeComponent>
            <odePageId>${pageBId}</odePageId>
            <odeBlockId>${BLOCK_B}</odeBlockId>
            <odeIdeviceId>${IDEVICE_B}</odeIdeviceId>
            <odeIdeviceTypeName>text</odeIdeviceTypeName>
            <htmlView><![CDATA[<p>Hello B</p>]]></htmlView>
            <jsonProperties><![CDATA[{"ideviceId":"${IDEVICE_B}","textTextarea":"<p>Hello B</p>"}]]></jsonProperties>
            <odeComponentsOrder>0</odeComponentsOrder>
          </odeComponent>
        </odeComponents>
      </odePagStructure>
    </odePagStructures>
  </odeNavStructure>
</odeNavStructures>
</ode>`;

    it('fresh-import preserves <odePageId> values verbatim', async () => {
        const zipContents: Record<string, Uint8Array> = {
            'content.xml': new TextEncoder().encode(buildV4ContentXml()),
        };

        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);

        await importer.importFromZipContents(zipContents, { clearExisting: true });

        const navigation = ydoc.getArray('navigation');
        expect(navigation.length).toBe(2);

        const importedIds = new Set<string>();
        for (let i = 0; i < navigation.length; i++) {
            const page = navigation.get(i) as Y.Map<unknown>;
            importedIds.add(page.get('id') as string);
            // pageId mirror field must also match
            expect(page.get('pageId')).toBe(page.get('id'));
        }
        expect(importedIds.has(PAGE_A)).toBe(true);
        expect(importedIds.has(PAGE_B)).toBe(true);

        ydoc.destroy();
    });

    it('fresh-import preserves <odeBlockId> and <odeIdeviceId> values verbatim', async () => {
        const zipContents: Record<string, Uint8Array> = {
            'content.xml': new TextEncoder().encode(buildV4ContentXml()),
        };

        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);

        await importer.importFromZipContents(zipContents, { clearExisting: true });

        const navigation = ydoc.getArray('navigation');
        // Locate Page A by its preserved id
        let pageA: Y.Map<unknown> | null = null;
        for (let i = 0; i < navigation.length; i++) {
            const page = navigation.get(i) as Y.Map<unknown>;
            if (page.get('id') === PAGE_A) {
                pageA = page;
                break;
            }
        }
        expect(pageA).not.toBeNull();

        const blocks = pageA!.get('blocks') as Y.Array<unknown>;
        expect(blocks.length).toBe(1);
        const block = blocks.get(0) as Y.Map<unknown>;
        expect(block.get('id')).toBe(BLOCK_A);
        expect(block.get('blockId')).toBe(BLOCK_A);

        const components = block.get('components') as Y.Array<unknown>;
        expect(components.length).toBe(1);
        const component = components.get(0) as Y.Map<unknown>;
        expect(component.get('id')).toBe(IDEVICE_A);
        expect(component.get('ideviceId')).toBe(IDEVICE_A);

        ydoc.destroy();
    });

    it('merge-mode collision remaps the page id and updates exe-node: links', async () => {
        const ydoc = new Y.Doc();
        const navigation = ydoc.getArray('navigation');

        // Pre-populate the navigation with a page that collides with PAGE_B
        ydoc.transact(() => {
            const existing = new Y.Map();
            existing.set('id', PAGE_B);
            existing.set('pageId', PAGE_B);
            existing.set('pageName', 'Pre-existing');
            existing.set('title', 'Pre-existing');
            existing.set('parentId', null);
            existing.set('order', 0);
            existing.set('blocks', new Y.Array());
            navigation.push([existing]);
        });

        const zipContents: Record<string, Uint8Array> = {
            'content.xml': new TextEncoder().encode(buildV4ContentXml()),
        };

        const importer = new ElpxImporter(ydoc, null, silentLogger);
        await importer.importFromZipContents(zipContents, { clearExisting: false });

        // navigation now has: pre-existing page + 2 imported pages
        expect(navigation.length).toBe(3);

        // Find the imported pages (skip the pre-existing one at index 0)
        const importedAId = (navigation.get(1) as Y.Map<unknown>).get('id') as string;
        const importedBId = (navigation.get(2) as Y.Map<unknown>).get('id') as string;

        // Page A had no collision -> preserved verbatim
        expect(importedAId).toBe(PAGE_A);

        // Page B collided -> must have been regenerated
        expect(importedBId).not.toBe(PAGE_B);
        expect(importedBId.startsWith('page-')).toBe(true);

        // The internal link inside Page A's iDevice that pointed at PAGE_B must
        // have been rewritten to the new imported B id (not the pre-existing one).
        const importedA = navigation.get(1) as Y.Map<unknown>;
        const blocks = importedA.get('blocks') as Y.Array<unknown>;
        const block = blocks.get(0) as Y.Map<unknown>;
        const components = block.get('components') as Y.Array<unknown>;
        const component = components.get(0) as Y.Map<unknown>;
        const htmlView = component.get('htmlView') as string;

        expect(htmlView).toContain(`exe-node:${importedBId}`);
        expect(htmlView).not.toContain(`exe-node:${PAGE_B}"`);

        ydoc.destroy();
    });

    it('legacy v3 contentv3.xml path still regenerates page IDs', async () => {
        // Legacy IDs are short non-namespaced strings; they collide trivially across
        // documents, so the v3 path must keep regenerating. This pins the v3/v4 boundary.
        const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Legacy"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

        const zipContents: Record<string, Uint8Array> = {
            'contentv3.xml': new TextEncoder().encode(legacyXml),
        };

        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);
        await importer.importFromZipContents(zipContents, { clearExisting: true });

        const navigation = ydoc.getArray('navigation');
        expect(navigation.length).toBeGreaterThan(0);
        const page = navigation.get(0) as Y.Map<unknown>;
        const id = page.get('id') as string;

        // The legacy parser uses ids like "page-1" / "node-..." internally;
        // the importer must replace them with freshly generated namespaced ids.
        expect(id.startsWith('page-')).toBe(true);
        // Generated ids include the timestamp segment, so the id is longer than "page-1".
        expect(id.length).toBeGreaterThan('page-1'.length + 4);

        ydoc.destroy();
    });
});

describe('ElpxImporter - remapInternalPageLinks prefix-collision safety', () => {
    it('does not partially remap when one page id is a prefix of another (page-1 vs page-10)', async () => {
        const fflate = await import('fflate');
        const encoder = new TextEncoder();

        // Two pages with prefix-colliding short ids; page-1 carries a link to page-10.
        // After a merge-mode collision both ids get remapped via idRemap. The link
        // must remap to the new <page-10> id verbatim -- not to the new <page-1> id
        // plus a trailing "0", which is what a naive alternation regex produces.
        const buildContent = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>Prefix collision</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-1</odePageId>
  <pageName>Page 1</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
  <odePagStructures>
    <odePagStructure>
      <odeBlockId>block-1</odeBlockId>
      <blockName>Text</blockName>
      <odeBlockOrder>0</odeBlockOrder>
      <odeComponents>
        <odeComponent>
          <odeIdeviceId>idevice-1</odeIdeviceId>
          <odeIdeviceTypeName>text</odeIdeviceTypeName>
          <htmlView>&lt;p&gt;&lt;a href="exe-node:page-10"&gt;Go to page 10&lt;/a&gt;&lt;/p&gt;</htmlView>
          <odeComponentOrder>0</odeComponentOrder>
        </odeComponent>
      </odeComponents>
    </odePagStructure>
  </odePagStructures>
</odeNavStructure>
<odeNavStructure>
  <odePageId>page-10</odePageId>
  <pageName>Page 10</pageName>
  <odeNavStructureOrder>1</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

        const zipData = fflate.zipSync({ 'content.xml': encoder.encode(buildContent()) });
        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);

        // First import preserves page-1 and page-10 verbatim (fresh doc, no collision).
        await importer.importFromBuffer(zipData, { clearExisting: true });
        // Second import collides on both ids -> both get remapped, link must follow.
        await importer.importFromBuffer(zipData, { clearExisting: false });

        const navigation = ydoc.getArray('navigation');
        const idsByName = new Map<string, string>();
        for (let i = 0; i < navigation.length; i++) {
            const page = navigation.get(i) as Y.Map<unknown>;
            idsByName.set((page.get('pageName') ?? page.get('title')) as string, page.get('id') as string);
        }
        // Sanity: first import kept the originals, second created two new ids -> 4 pages.
        expect(navigation.length).toBe(4);

        // Find the htmlView that originated from the SECOND import (its links must
        // have been remapped). It's on the remapped "Page 1" -- not on the original.
        let remappedLink: string | null = null;
        for (let i = 0; i < navigation.length; i++) {
            const page = navigation.get(i) as Y.Map<unknown>;
            const pageId = page.get('id') as string;
            if (pageId === 'page-1') continue; // skip the originals from first import
            const blocks = page.get('blocks') as Y.Array<unknown>;
            for (let j = 0; j < (blocks?.length ?? 0); j++) {
                const block = blocks.get(j) as Y.Map<unknown>;
                const components = block.get('components') as Y.Array<unknown>;
                for (let k = 0; k < (components?.length ?? 0); k++) {
                    const comp = components.get(k) as Y.Map<unknown>;
                    const html = comp.get('htmlView') as string | undefined;
                    if (html?.includes('exe-node:')) {
                        remappedLink = html;
                    }
                }
            }
        }
        expect(remappedLink).not.toBeNull();

        // Find the second-import id for page-10 (not equal to the original "page-10").
        const newPage10Ids: string[] = [];
        for (let i = 0; i < navigation.length; i++) {
            const page = navigation.get(i) as Y.Map<unknown>;
            const id = page.get('id') as string;
            const name = page.get('pageName') as string;
            if (name === 'Page 10' && id !== 'page-10') newPage10Ids.push(id);
        }
        expect(newPage10Ids.length).toBe(1);
        const newPage10 = newPage10Ids[0];

        // Bug pinned: the link must point at the new page-10 id, exactly.
        expect(remappedLink).toContain(`exe-node:${newPage10}`);
        // ...and must NOT contain a partial remap leaving a stray "0" tail.
        // A naive alternation regex would produce e.g. exe-node:<new-page-1>0.
        const stray = /exe-node:[a-z0-9-]+0(?![a-z0-9-])/i;
        const matches = remappedLink!.match(stray);
        if (matches) {
            const m = matches[0];
            // Acceptable only if it equals the legitimate newPage10 link itself.
            expect(m).toBe(`exe-node:${newPage10}`);
        }

        ydoc.destroy();
    });

    it('rewrites embedded ideviceId in jsonProperties when the component is regenerated on collision', async () => {
        // Many iDevices serialise their own id inside jsonProperties (text/quiz
        // self-reference). When merge-mode forces the component to regenerate
        // its id, the JSON payload must follow -- otherwise the workarea would
        // try to resolve the old id and silently fail.
        const fflate = await import('fflate');
        const encoder = new TextEncoder();

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>JSON remap</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-jp-1</odePageId>
  <pageName>Page</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
  <odePagStructures>
    <odePagStructure>
      <odeBlockId>block-jp-1</odeBlockId>
      <blockName>Block</blockName>
      <odeBlockOrder>0</odeBlockOrder>
      <odeComponents>
        <odeComponent>
          <odeIdeviceId>idevice-jp-1</odeIdeviceId>
          <odeIdeviceTypeName>text</odeIdeviceTypeName>
          <htmlView>&lt;p&gt;hi&lt;/p&gt;</htmlView>
          <jsonProperties>{"ideviceId":"idevice-jp-1","textTextarea":"&lt;p&gt;hi&lt;/p&gt;"}</jsonProperties>
          <odeComponentOrder>0</odeComponentOrder>
        </odeComponent>
      </odeComponents>
    </odePagStructure>
  </odePagStructures>
</odeNavStructure>
</odeNavStructures>
</ode>`;

        const zip = fflate.zipSync({ 'content.xml': encoder.encode(xml) });
        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);

        // First import keeps idevice-jp-1 verbatim (fresh doc, no collision).
        await importer.importFromBuffer(zip, { clearExisting: true });
        // Second import collides on idevice-jp-1 -> regenerate.
        await importer.importFromBuffer(zip, { clearExisting: false });

        const nav = ydoc.getArray('navigation');
        // Locate the second-import copy of the component (its outer id is NOT
        // 'idevice-jp-1' because it was regenerated).
        let newCompId: string | null = null;
        let jsonProps: string | null = null;
        for (let i = 0; i < nav.length; i++) {
            const page = nav.get(i) as Y.Map<unknown>;
            if (page.get('id') === 'page-jp-1') continue; // skip first-import originals
            const blocks = page.get('blocks') as Y.Array<unknown>;
            if (!blocks?.length) continue;
            const block = blocks.get(0) as Y.Map<unknown>;
            const comps = block.get('components') as Y.Array<unknown>;
            const comp = comps.get(0) as Y.Map<unknown>;
            const compId = comp.get('id') as string;
            if (compId !== 'idevice-jp-1') {
                newCompId = compId;
                jsonProps = comp.get('jsonProperties') as string;
            }
        }
        expect(newCompId).not.toBeNull();
        expect(jsonProps).not.toBeNull();
        const parsed = JSON.parse(jsonProps as string);
        // Embedded ideviceId now points at the FRESH id, not the stale XML one.
        expect(parsed.ideviceId).toBe(newCompId);
        expect(parsed.ideviceId).not.toBe('idevice-jp-1');

        ydoc.destroy();
    });

    it('handles multi-level prefix nesting (page-1, page-10, page-100) without stray remaps', async () => {
        // Three ids where each is a prefix of the next. Belt-and-suspenders:
        // descending-length sort puts page-100 before page-10 before page-1 in
        // the alternation; the (?![A-Za-z0-9_-]) lookahead would still reject a
        // shorter match inside a longer id even if the sort regressed.
        const fflate = await import('fflate');
        const encoder = new TextEncoder();

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>Triple prefix</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
</odeProperties>
<odeNavStructures>
<odeNavStructure>
  <odePageId>page-1</odePageId>
  <pageName>Page 1</pageName>
  <odeNavStructureOrder>0</odeNavStructureOrder>
  <odePagStructures>
    <odePagStructure>
      <odeBlockId>block-multi-1</odeBlockId>
      <blockName>Text</blockName>
      <odeBlockOrder>0</odeBlockOrder>
      <odeComponents>
        <odeComponent>
          <odeIdeviceId>idevice-multi-1</odeIdeviceId>
          <odeIdeviceTypeName>text</odeIdeviceTypeName>
          <htmlView>&lt;p&gt;&lt;a href="exe-node:page-100"&gt;to 100&lt;/a&gt; &lt;a href="exe-node:page-10"&gt;to 10&lt;/a&gt;&lt;/p&gt;</htmlView>
          <odeComponentOrder>0</odeComponentOrder>
        </odeComponent>
      </odeComponents>
    </odePagStructure>
  </odePagStructures>
</odeNavStructure>
<odeNavStructure>
  <odePageId>page-10</odePageId>
  <pageName>Page 10</pageName>
  <odeNavStructureOrder>1</odeNavStructureOrder>
</odeNavStructure>
<odeNavStructure>
  <odePageId>page-100</odePageId>
  <pageName>Page 100</pageName>
  <odeNavStructureOrder>2</odeNavStructureOrder>
</odeNavStructure>
</odeNavStructures>
</ode>`;

        const zip = fflate.zipSync({ 'content.xml': encoder.encode(xml) });
        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);
        await importer.importFromBuffer(zip, { clearExisting: true });
        // Second import forces full remap of all three ids.
        await importer.importFromBuffer(zip, { clearExisting: false });

        const nav = ydoc.getArray('navigation');
        // Map "Page N" -> the FRESH id (the one that's not equal to the original).
        const fresh = new Map<string, string>();
        for (let i = 0; i < nav.length; i++) {
            const page = nav.get(i) as Y.Map<unknown>;
            const id = page.get('id') as string;
            const name = page.get('pageName') as string;
            if (id !== `page-${name.replace('Page ', '')}`) fresh.set(name, id);
        }
        expect(fresh.size).toBe(3);

        // Find the remapped htmlView on the second-import copy of page-1.
        let remapped: string | null = null;
        for (let i = 0; i < nav.length; i++) {
            const page = nav.get(i) as Y.Map<unknown>;
            if (page.get('pageName') !== 'Page 1') continue;
            if (page.get('id') === 'page-1') continue; // skip the original (first import)
            const blocks = page.get('blocks') as Y.Array<unknown>;
            const block = blocks.get(0) as Y.Map<unknown>;
            const comps = block.get('components') as Y.Array<unknown>;
            const html = (comps.get(0) as Y.Map<unknown>).get('htmlView') as string;
            remapped = html;
        }
        expect(remapped).not.toBeNull();

        // Each link must point at the EXACT fresh id of its target page --
        // no stray "0" or "00" tail from a shorter-prefix partial match.
        expect(remapped).toContain(`exe-node:${fresh.get('Page 100')}`);
        expect(remapped).toContain(`exe-node:${fresh.get('Page 10')}`);
        expect(remapped).not.toContain(`exe-node:${fresh.get('Page 1')}0`);
        expect(remapped).not.toContain(`exe-node:${fresh.get('Page 10')}0`);

        ydoc.destroy();
    });

    describe('legacy UDL iDevice with reference-based fields (issue #2159)', () => {
        let udlTestDir: string;

        beforeEach(() => {
            udlTestDir = path.join('/tmp', `elp-udl-${Date.now()}-${Math.random().toString(36).substring(7)}`);
            if (!existsSync(udlTestDir)) {
                mkdirSync(udlTestDir, { recursive: true });
            }
        });

        afterEach(() => {
            if (existsSync(udlTestDir)) {
                rmSync(udlTestDir, { recursive: true, force: true });
            }
        });

        // Collect every imported component together with its owning page title.
        function collectComponents(ydoc: Y.Doc): { pageTitle: string; type: string; htmlView: string }[] {
            const out: { pageTitle: string; type: string; htmlView: string }[] = [];
            const nav = ydoc.getArray('navigation');
            for (let i = 0; i < nav.length; i++) {
                const page = nav.get(i) as Y.Map<unknown>;
                const pageTitle = (page.get('title') as string) || '';
                const blocks = page.get('blocks') as Y.Array<unknown> | undefined;
                if (!blocks) continue;
                for (let b = 0; b < blocks.length; b++) {
                    const block = blocks.get(b) as Y.Map<unknown>;
                    const comps = block.get('components') as Y.Array<unknown> | undefined;
                    if (!comps) continue;
                    for (let c = 0; c < comps.length; c++) {
                        const comp = comps.get(c) as Y.Map<unknown>;
                        out.push({
                            pageTitle,
                            type: (comp.get('type') as string) || '',
                            htmlView: (comp.get('htmlView') as string) || '',
                        });
                    }
                }
            }
            return out;
        }

        it('imports the Diario node with its own content, not another node duplicated', async () => {
            const elpPath = path.join(process.cwd(), 'test/fixtures/old_epvelp_udl.elp');
            const elpBuffer = await fs.readFile(elpPath);

            const ydoc = new Y.Doc();
            const assetHandler = new FileSystemAssetHandler(udlTestDir);
            const importer = new ElpxImporter(ydoc, assetHandler, silentLogger);

            const result = await importer.importFromBuffer(new Uint8Array(elpBuffer));
            expect(result.pages).toBeGreaterThan(0);
            expect(result.components).toBeGreaterThan(0);

            const components = collectComponents(ydoc);
            const allHtml = components.map(c => c.htmlView).join('\n');

            // Field 33 content. Before the fix, DefaultHandler overwrote it with the
            // content of an unrelated field (36), so this text was never imported.
            expect(allHtml).toContain('Ides cubrir os apartados da Fase 2');

            // The component holding field 33 content must not also carry field 36 content
            // (the duplication reported in the issue).
            const withField33 = components.filter(c => c.htmlView.includes('Ides cubrir os apartados da Fase 2'));
            expect(withField33.length).toBeGreaterThan(0);
            for (const comp of withField33) {
                expect(comp.htmlView).not.toContain('Agora que xa sabedes cal é o reto');
                expect(comp.type).toBe('udl-content');
            }

            ydoc.destroy();
        });
    });
});

describe('ElpxImporter - pass score', () => {
    const buildContentXml = (passScoreProperty: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">
<odeProperties>
  <odeProperty><key>pp_title</key><value>Pass Score Test</value></odeProperty>
  <odeProperty><key>pp_lang</key><value>en</value></odeProperty>
${passScoreProperty}
</odeProperties>
<odeNavStructures>
  <odeNavStructure>
    <odePageId>page-1</odePageId>
    <odeParentPageId></odeParentPageId>
    <pageName>Page</pageName>
    <odeNavStructureOrder>0</odeNavStructureOrder>
    <odePagStructures></odePagStructures>
  </odeNavStructure>
</odeNavStructures>
</ode>`;

    const importMetadata = async (property: string, key: string): Promise<unknown> => {
        const ydoc = new Y.Doc();
        const importer = new ElpxImporter(ydoc, null, silentLogger);

        await importer.importFromZipContents(
            { 'content.xml': new TextEncoder().encode(buildContentXml(property)) },
            { clearExisting: true },
        );

        const value = ydoc.getMap('metadata').get(key);
        ydoc.destroy();
        return value;
    };
    const importPassScore = (property: string) => importMetadata(property, 'passScore');
    const importEveryActivity = (property: string) => importMetadata(property, 'passScoreEveryActivity');

    it('reads pp_passScore as a number', async () => {
        expect(await importPassScore('  <odeProperty><key>pp_passScore</key><value>7.5</value></odeProperty>')).toBe(
            7.5,
        );
    });

    it('keeps a stored zero rather than treating it as unset', async () => {
        expect(await importPassScore('  <odeProperty><key>pp_passScore</key><value>0</value></odeProperty>')).toBe(0);
    });

    it('clamps a value outside the 0-10 domain', async () => {
        expect(await importPassScore('  <odeProperty><key>pp_passScore</key><value>42</value></odeProperty>')).toBe(10);
    });

    it('falls back to the default when the file predates the property', async () => {
        expect(await importPassScore('')).toBe(5);
    });

    it('falls back to the default when the stored value is not a number', async () => {
        expect(await importPassScore('  <odeProperty><key>pp_passScore</key><value>abc</value></odeProperty>')).toBe(5);
    });

    it.each([
        ['true', true],
        ['false', false],
    ])('reads pp_passScoreEveryActivity "%s"', async (stored, expected) => {
        expect(
            await importEveryActivity(
                `  <odeProperty><key>pp_passScoreEveryActivity</key><value>${stored}</value></odeProperty>`,
            ),
        ).toBe(expected);
    });

    it('leaves the every-activity rule off when the file predates it', async () => {
        expect(await importEveryActivity('')).toBe(false);
    });
});
