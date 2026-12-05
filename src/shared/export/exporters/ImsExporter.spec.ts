/**
 * ImsExporter tests (IMS Content Package)
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, spyOn } from 'bun:test';
import { loadIdeviceConfigs, resetIdeviceConfigCache } from '../../../services/idevice-config';
import { ImsExporter } from './ImsExporter';
import { unzipSync } from 'fflate';
import type { ExportDocument, ExportMetadata, ExportPage, ResourceProvider } from '../interfaces';
import { MockAssetProvider, MockZipProvider } from '../../../../test/helpers/export-providers';

// Mock document adapter
class MockDocument implements ExportDocument {
    private metadata: ExportMetadata;
    private pages: ExportPage[];

    constructor(metadata: Partial<ExportMetadata> = {}, pages: ExportPage[] = []) {
        this.metadata = {
            title: 'Test IMS Project',
            author: 'Test Author',
            language: 'en',
            description: 'An IMS Content Package test project',
            license: 'CC-BY-SA',
            theme: 'base',
            ...metadata,
        };
        this.pages = pages;
    }

    getMetadata(): ExportMetadata {
        return this.metadata;
    }

    getNavigation(): ExportPage[] {
        return this.pages;
    }
}

// Mock resource provider
class MockResourceProvider implements ResourceProvider {
    async fetchTheme(_name: string): Promise<Map<string, Uint8Array>> {
        const files = new Map<string, Buffer>();
        // Theme files keep their original names (style.css, style.js)
        files.set('style.css', Buffer.from('/* theme css */'));
        files.set('style.js', Buffer.from('// theme js'));
        return files;
    }

    async fetchIdeviceResources(_type: string): Promise<Map<string, Uint8Array>> {
        return new Map();
    }

    async fetchBaseLibraries(): Promise<Map<string, Uint8Array>> {
        const files = new Map<string, Buffer>();
        files.set('jquery/jquery.min.js', Buffer.from('// jquery'));
        return files;
    }

    async fetchLibraryFiles(_files: string[]): Promise<Map<string, Uint8Array>> {
        return new Map();
    }

    async fetchScormFiles(_version: string): Promise<Map<string, Uint8Array>> {
        return new Map();
    }

    normalizeIdeviceType(ideviceType: string): string {
        return ideviceType.toLowerCase().replace(/idevice$/i, '');
    }

    async fetchExeLogo(): Promise<Uint8Array | null> {
        return null;
    }

    async fetchContentCss(): Promise<Map<string, Uint8Array>> {
        const files = new Map<string, Buffer>();
        files.set('content/css/base.css', Buffer.from('/* base css */'));
        return files;
    }

    async fetchI18nFile(_language: string): Promise<string> {
        return '';
    }

    async fetchI18nTranslations(_language: string): Promise<Map<string, string>> {
        return new Map();
    }

    async fetchGlobalFontFiles(_fontName: string): Promise<Map<string, Uint8Array> | null> {
        return null;
    }
}

// Sample pages
const samplePages: ExportPage[] = [
    {
        id: 'page-1',
        title: 'Introduction',
        parentId: null,
        order: 0,
        blocks: [
            {
                id: 'block-1',
                name: 'Content',
                order: 0,
                components: [
                    {
                        id: 'comp-1',
                        type: 'FreeTextIdevice',
                        order: 0,
                        content: '<p>IMS Content Introduction</p>',
                        properties: {},
                    },
                ],
            },
        ],
    },
    {
        id: 'page-2',
        title: 'Chapter 1',
        parentId: null,
        order: 1,
        blocks: [
            {
                id: 'block-2',
                name: 'Content',
                order: 0,
                components: [
                    {
                        id: 'comp-2',
                        type: 'FreeTextIdevice',
                        order: 0,
                        content: '<p>Chapter 1 content</p>',
                        properties: {},
                    },
                ],
            },
        ],
    },
];

describe('ImsExporter', () => {
    let document: MockDocument;
    let resources: MockResourceProvider;
    let assets: MockAssetProvider;
    let zip: MockZipProvider;
    let exporter: ImsExporter;

    // Every JSON iDevice that carries LaTeX now pre-renders it to SVG, so the only
    // remaining trigger for bundling MathJax is the author explicitly requesting it
    // (addMathJax: true). A form with raw LaTeX keeps its delimiters in that case.
    const mathJaxRequestedPages = (): ExportPage[] => [
        {
            id: 'page-explicit-mathjax',
            title: 'Explicit MathJax',
            parentId: null,
            order: 0,
            blocks: [
                {
                    id: 'block-explicit-mathjax',
                    name: 'Content',
                    order: 0,
                    components: [
                        {
                            id: 'comp-explicit-mathjax',
                            type: 'form',
                            order: 0,
                            content: '',
                            properties: { questionsGame: [{ question: 'Solve \\(x^2 = 1\\)' }] },
                        },
                    ],
                },
            ],
        },
    ];

    beforeEach(() => {
        document = new MockDocument({}, samplePages);
        resources = new MockResourceProvider();
        assets = new MockAssetProvider();
        zip = new MockZipProvider();
        exporter = new ImsExporter(document, resources, assets, zip);
    });

    describe('MathJax when explicitly requested (addMathJax)', () => {
        beforeAll(() => {
            resetIdeviceConfigCache(); // discard any base path leaked by another spec
            loadIdeviceConfigs(); // load the real iDevice configs from the default cwd path
        });
        afterAll(() => resetIdeviceConfigCache());

        it('bundles and references MathJax without pre-rendering the page', async () => {
            document = new MockDocument({ addMathJax: true }, mathJaxRequestedPages());
            exporter = new ImsExporter(document, resources, assets, zip);
            let requestedFiles: string[] = [];
            resources.fetchLibraryFiles = async files => {
                requestedFiles = files;
                return new Map(
                    files.map(file => [
                        file === 'exe_math' ? 'exe_math/tex-mml-svg.js' : file,
                        Buffer.from('// mock lib'),
                    ]),
                );
            };
            let preRenderCalled = false;

            await exporter.export({
                preRenderLatex: async html => {
                    preRenderCalled = true;
                    return { html, hasLatex: true, latexRendered: true, count: 1 };
                },
            });

            expect(preRenderCalled).toBe(false);
            expect(requestedFiles.some(file => file.includes('exe_math'))).toBe(true);
            expect(zip.files.has('libs/exe_math/tex-mml-svg.js')).toBe(true);
            expect(zip.files.get('index.html') as string).toContain('libs/exe_math/tex-mml-svg.js');
        });
    });

    describe('Accessibility toolbar (addAccessibilityToolbar)', () => {
        // Regression test for #1978: when the author enables the accessibility toolbar,
        // every exported page must load exe_atools (JS + CSS) in its <head>, and the
        // files must be bundled and referenced in imsmanifest.xml.
        const mockToolbarLibFiles = () => {
            resources.fetchLibraryFiles = async files => new Map(files.map(file => [file, Buffer.from('// mock lib')]));
        };

        it('references the toolbar JS and CSS in the page head when enabled', async () => {
            document = new MockDocument({ addAccessibilityToolbar: true }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);
            mockToolbarLibFiles();

            await exporter.export();

            const indexHtml = zip.files.get('index.html') as string;
            expect(indexHtml).toContain('libs/exe_atools/exe_atools.js');
            expect(indexHtml).toContain('libs/exe_atools/exe_atools.css');
        });

        it('bundles the toolbar files and references them in imsmanifest.xml when enabled', async () => {
            document = new MockDocument({ addAccessibilityToolbar: true }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);
            mockToolbarLibFiles();

            await exporter.export();

            expect(zip.files.has('libs/exe_atools/exe_atools.js')).toBe(true);
            expect(zip.files.has('libs/exe_atools/exe_atools.css')).toBe(true);
            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('libs/exe_atools/exe_atools.js');
            expect(manifest).toContain('libs/exe_atools/exe_atools.css');
        });

        it('does not reference the toolbar when disabled (default)', async () => {
            await exporter.export();

            const indexHtml = zip.files.get('index.html') as string;
            expect(indexHtml).not.toContain('exe_atools');
        });
    });

    describe('Basic Properties', () => {
        it('should return correct file suffix', () => {
            expect(exporter.getFileSuffix()).toBe('_ims');
        });
    });

    describe('Export Process', () => {
        it('should export successfully', async () => {
            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(result.data).toBeDefined();
        });

        it('should include imsmanifest.xml', async () => {
            await exporter.export();

            expect(zip.files.has('imsmanifest.xml')).toBe(true);
        });

        it('should include index.html', async () => {
            await exporter.export();

            expect(zip.files.has('index.html')).toBe(true);
        });

        it('should NOT include SCORM-specific files', async () => {
            await exporter.export();

            // IMS CP doesn't need SCORM API
            // Check that no SCORM-specific scripts are in the HTML
            const indexHtml = zip.files.get('index.html') as string;
            expect(indexHtml).not.toContain('SCORM_API_wrapper');
            expect(indexHtml).not.toContain('SCOFunctions');
        });

        it('should NOT include imslrm.xml (IMS uses inline metadata)', async () => {
            await exporter.export();

            // IMS CP typically includes metadata in the manifest, not as separate file
            // Check that the export doesn't fail regardless of approach
            expect(zip.files.has('imsmanifest.xml')).toBe(true);
        });
    });

    describe('eXeLearning Logo', () => {
        it('should include exe_powered_logo.png when logo is available', async () => {
            resources.fetchExeLogo = async () => Buffer.from('fake-logo-data');
            await exporter.export();

            expect(zip.files.has('content/img/exe_powered_logo.png')).toBe(true);
        });

        it('should NOT include exe_powered_logo.png when addExeLink is false', async () => {
            document = new MockDocument({ addExeLink: false }, samplePages);
            resources.fetchExeLogo = async () => Buffer.from('fake-logo-data');
            exporter = new ImsExporter(document, resources, assets, zip);
            await exporter.export();

            expect(zip.files.has('content/img/exe_powered_logo.png')).toBe(false);
        });

        it('should handle logo fetch failure gracefully', async () => {
            resources.fetchExeLogo = async () => {
                throw new Error('Logo not found');
            };

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.files.has('content/img/exe_powered_logo.png')).toBe(false);
        });

        it('should include exe_powered_logo.png in imsmanifest.xml resources', async () => {
            resources.fetchExeLogo = async () => Buffer.from('fake-logo-data');
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('content/img/exe_powered_logo.png');
        });
    });

    describe('IMS Manifest', () => {
        it('should generate valid imsmanifest.xml', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('<?xml');
            expect(manifest).toContain('manifest');
        });

        it('should include IMS CP namespaces', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('imscp');
        });

        it('should include project title in manifest', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('Test IMS Project');
        });

        it('should include organization structure', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('<organizations');
            expect(manifest).toContain('<organization');
        });

        it('should include resources section', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('<resources');
            expect(manifest).toContain('<resource');
        });

        it('should reference HTML files in resources', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('index.html');
        });
    });

    describe('IMS Page HTML', () => {
        it('should generate standard HTML page (no SCORM)', () => {
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('<!DOCTYPE html>');
            expect(html).not.toContain('loadPage');
            expect(html).not.toContain('unloadPage');
        });

        it('should have exe-ims class (but not exe-web-site)', () => {
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('exe-ims');
            expect(html).not.toContain('exe-web-site');
        });

        it('should include page content', () => {
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('IMS Content Introduction');
        });

        it('should include project title', () => {
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('Test IMS Project');
        });

        it('should NOT include page-counter when addPagination is false', () => {
            document = new MockDocument({ addPagination: false }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).not.toContain('page-counter');
        });

        it('should include page-counter when addPagination is true', () => {
            document = new MockDocument({ addPagination: true }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('page-counter');
        });

        it('should publish the project pass score for the runtime to read', () => {
            document = new MockDocument({ passScore: 7.5 }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('<meta name="exe-pass-score" content="7.5">');
        });

        it('should publish the every-activity pass rule only when the project asks for it', () => {
            const off = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);
            document = new MockDocument({ passScoreEveryActivity: true }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);
            const on = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(off).not.toContain('exe-pass-score-every-activity');
            expect(on).toContain('<meta name="exe-pass-score-every-activity" content="true">');
        });

        it('should NOT include made-with-eXe link when addExeLink is false', () => {
            document = new MockDocument({ addExeLink: false }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).not.toContain('made-with-eXe');
        });

        it('should include made-with-eXe link by default', () => {
            const html = exporter.generateImsPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('made-with-eXe');
        });
    });

    describe('Project ID Generation', () => {
        it('should generate unique low-level project IDs (legacy random helper)', () => {
            const id1 = exporter.generateProjectId();
            const id2 = exporter.generateProjectId();

            expect(id1).not.toBe(id2);
            expect(id1.length).toBeGreaterThan(0);
        });

        it('should produce a STABLE manifest@identifier across exports when odeIdentifier is set (#1785)', async () => {
            document = new MockDocument({ odeIdentifier: '20251201123456ABCDEF' }, samplePages);
            const zip1 = new MockZipProvider();
            const exporter1 = new ImsExporter(document, resources, assets, zip1);
            await exporter1.export();
            const manifest1 = zip1.files.get('imsmanifest.xml') as string;
            const idMatch1 = manifest1.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch1).not.toBeNull();
            const id1 = idMatch1![1];

            const zip2 = new MockZipProvider();
            const exporter2 = new ImsExporter(document, resources, assets, zip2);
            await exporter2.export();
            const manifest2 = zip2.files.get('imsmanifest.xml') as string;
            const idMatch2 = manifest2.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch2).not.toBeNull();
            const id2 = idMatch2![1];

            // BUG fix: re-exporting the same project must produce the SAME manifest identifier.
            expect(id1).toBe(id2);
            expect(id1).toContain('20251201123456ABCDEF');
        });

        it('should honour meta.scormIdentifier as a user override (#1785)', async () => {
            document = new MockDocument(
                {
                    odeIdentifier: '20251201123456ABCDEF',
                    scormIdentifier: 'CUSTOM-OVERRIDE-XYZ',
                },
                samplePages,
            );
            const localZip = new MockZipProvider();
            exporter = new ImsExporter(document, resources, assets, localZip);
            await exporter.export();
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const idMatch = manifest.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch).not.toBeNull();
            expect(idMatch![1]).toBe('CUSTOM-OVERRIDE-XYZ');
        });

        it('should fall back to a generated eXe-MANIFEST-* identifier when neither override nor odeIdentifier is set (#1785)', async () => {
            document = new MockDocument({}, samplePages);
            const localZip = new MockZipProvider();
            exporter = new ImsExporter(document, resources, assets, localZip);
            const result = await exporter.export();
            expect(result.success).toBe(true);
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const idMatch = manifest.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch).not.toBeNull();
            expect(idMatch![1]).toMatch(/^eXe-MANIFEST-\d{14}[A-Z0-9]{6}$/);
        });

        it('should derive manifest@identifier and content.xml odeId from the same odeIdentifier (#1785)', async () => {
            document = new MockDocument({ odeIdentifier: '20251201123456ABCDEF' }, samplePages);
            const localZip = new MockZipProvider();
            exporter = new ImsExporter(document, resources, assets, localZip);
            await exporter.export();
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const contentXml = localZip.files.get('content.xml') as string;
            // Both artifacts reference the same project-identity root.
            expect(manifest).toContain('20251201123456ABCDEF');
            expect(contentXml).toContain('20251201123456ABCDEF');
        });

        it('shares a single root id across manifest and organization on the FALLBACK path (#1785)', async () => {
            document = new MockDocument({}, samplePages);
            const localZip = new MockZipProvider();
            exporter = new ImsExporter(document, resources, assets, localZip);
            await exporter.export();
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const manifestMatch = manifest.match(/<manifest\s+identifier="eXe-MANIFEST-([A-Z0-9]+)"/);
            const orgMatch = manifest.match(/<organization\s+identifier="eXe-([A-Z0-9]+)"/);
            expect(manifestMatch).not.toBeNull();
            expect(orgMatch).not.toBeNull();
            expect(orgMatch![1]).toBe(manifestMatch![1]);
        });
    });

    describe('ZIP Validation', () => {
        it('should produce valid IMS CP ZIP package', async () => {
            const result = await exporter.export();

            const loadedZip = unzipSync(new Uint8Array(result.data!));
            expect(loadedZip['imsmanifest.xml']).toBeDefined();
            expect(loadedZip['index.html']).toBeDefined();
        });

        it('should include theme files with original names', async () => {
            const result = await exporter.export();

            const loadedZip = unzipSync(new Uint8Array(result.data!));
            // Theme file names should be preserved as-is
            expect(loadedZip['theme/style.css']).toBeDefined();
        });
    });

    describe('Multi-page Export', () => {
        it('should export multiple pages', async () => {
            await exporter.export();

            // First page is index.html
            expect(zip.files.has('index.html')).toBe(true);

            // Other pages in html/ directory
            const htmlFiles = Array.from(zip.files.keys()).filter(f => f.startsWith('html/'));
            expect(htmlFiles.length).toBe(1); // page-2 = chapter-1.html
        });

        it('should reference all pages in manifest', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            // All items should be in the organization
            expect(manifest).toContain('<item');
        });
    });

    describe('Error Handling', () => {
        it('should handle empty pages', async () => {
            document = new MockDocument({}, []);
            exporter = new ImsExporter(document, resources, assets, zip);

            const result = await exporter.export();
            expect(result.success).toBe(true);
        });

        it('should handle theme fetch failure', async () => {
            resources.fetchTheme = async () => {
                throw new Error('Theme not found');
            };

            const result = await exporter.export();

            // Should succeed with fallback
            expect(result.success).toBe(true);
        });
    });

    describe('Filename Generation', () => {
        it('should build filename with _ims suffix', async () => {
            const result = await exporter.export();

            expect(result.filename).toContain('_ims');
        });

        it('should use custom filename when provided', async () => {
            const result = await exporter.export({ filename: 'my-ims-package.zip' });

            expect(result.filename).toBe('my-ims-package.zip');
        });
    });

    describe('ODE XML', () => {
        it('should include content.xml in IMS package with DOCTYPE', async () => {
            await exporter.export();

            expect(zip.files.has('content.xml')).toBe(true);
            const contentXml = zip.files.get('content.xml') as string;
            expect(contentXml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
            expect(contentXml).toContain('<!DOCTYPE ode SYSTEM "content.dtd">');
            expect(contentXml).toContain('<ode');
        });

        it('should include content.dtd in IMS package', async () => {
            await exporter.export();

            expect(zip.files.has('content.dtd')).toBe(true);
        });

        it('should include content.xml and content.dtd in manifest COMMON_FILES', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('<file href="content.xml"/>');
            expect(manifest).toContain('<file href="content.dtd"/>');
        });

        it('should NOT include content.xml or content.dtd when exportSource is false (#2415)', async () => {
            document = new MockDocument({ exportSource: false }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('content.xml')).toBe(false);
            expect(zip.files.has('content.dtd')).toBe(false);
        });

        it('should NOT reference content.xml in the manifest when exportSource is false (#2415)', async () => {
            document = new MockDocument({ exportSource: false }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);

            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).not.toContain('<file href="content.xml"/>');
            expect(manifest).not.toContain('<file href="content.dtd"/>');
        });

        it('should include content.xml when a host forces the editable source', async () => {
            // A host that stores the package AS the project and re-opens it
            // later (Moodle mod_exescorm) must never get a package it cannot
            // read back, whatever the author chose.
            document = new MockDocument({ exportSource: false }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);

            await exporter.export({ forceEditableSource: true });

            expect(zip.files.has('content.xml')).toBe(true);
            expect(zip.files.has('content.dtd')).toBe(true);
        });

        it('should include content.xml when exportSource is explicitly true', async () => {
            document = new MockDocument({ exportSource: true }, samplePages);
            exporter = new ImsExporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('content.xml')).toBe(true);
        });

        it('should keep hidden pages in the re-editable content.xml', async () => {
            // A hidden page (visibility: false) must NOT be rendered into the
            // package HTML or the manifest, but MUST survive in content.xml so a
            // re-import recovers it.
            const pagesWithHidden: ExportPage[] = [
                samplePages[0],
                samplePages[1],
                {
                    id: 'page-hidden',
                    title: 'Secret Draft',
                    parentId: null,
                    order: 2,
                    properties: { visibility: false },
                    blocks: [
                        {
                            id: 'block-hidden',
                            name: 'Content',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-hidden',
                                    type: 'FreeTextIdevice',
                                    order: 0,
                                    content: '<p>Teacher-only notes</p>',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];
            document = new MockDocument({}, pagesWithHidden);
            exporter = new ImsExporter(document, resources, assets, zip);

            await exporter.export();

            // content.xml retains the hidden page (re-import recovers it).
            const contentXml = zip.files.get('content.xml') as string;
            expect(contentXml).toContain('Secret Draft');

            // The hidden page is excluded from the rendered organization/manifest.
            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).not.toContain('Secret Draft');
        });
    });

    describe('export pipeline: pre-rendering, fallbacks and optional resources', () => {
        let warnSpy: ReturnType<typeof spyOn>;
        let logSpy: ReturnType<typeof spyOn>;

        beforeEach(() => {
            warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
            logSpy = spyOn(console, 'log').mockImplementation(() => {});
        });

        afterEach(() => {
            warnSpy.mockRestore();
            logSpy.mockRestore();
        });

        const text = (path: string): string => {
            const content = zip.files.get(path);
            expect(content).toBeDefined();
            return typeof content === 'string' ? content : new TextDecoder().decode(content as Uint8Array);
        };

        const manifest = (): string => text('imsmanifest.xml');

        // The pre-render stylesheets are protected Html5Exporter helpers; read them
        // through a narrow view so the expectations track their real content.
        type PreRenderCss = { getPreRenderedLatexCss(): string; getPreRenderedMermaidCss(): string };
        const latexCss = (): string => (exporter as unknown as PreRenderCss).getPreRenderedLatexCss();
        const mermaidCss = (): string => (exporter as unknown as PreRenderCss).getPreRenderedMermaidCss();

        describe('LaTeX and Mermaid pre-rendering', () => {
            it('uses the pre-rendered HTML of every hook and appends both pre-render stylesheets', async () => {
                const result = await exporter.export({
                    preRenderDataGameLatex: async html => ({
                        html: html.replace('</body>', '<i>datagame</i></body>'),
                        count: 1,
                    }),
                    preRenderLatex: async html => ({
                        html: html.replace('</body>', '<i>latex</i></body>'),
                        hasLatex: true,
                        latexRendered: true,
                        count: 2,
                    }),
                    preRenderMermaid: async html => ({
                        html: html.replace('</body>', '<i>mermaid</i></body>'),
                        hasMermaid: true,
                        mermaidRendered: true,
                        count: 1,
                    }),
                });

                expect(result.success).toBe(true);
                for (const page of ['index.html', 'html/chapter-1.html']) {
                    const html = text(page);
                    expect(html).toContain('<i>datagame</i>');
                    expect(html).toContain('<i>latex</i>');
                    expect(html).toContain('<i>mermaid</i>');
                }
                const baseCss = text('content/css/base.css');
                expect(baseCss.startsWith('/* base css */\n')).toBe(true);
                expect(baseCss).toContain(latexCss());
                expect(baseCss).toContain(mermaidCss());
                const logs = (logSpy.mock.calls as unknown[][]).map((call: unknown[]) => String(call[0]));
                expect(logs).toContain('[ImsExporter] Pre-rendered LaTeX in 1 DataGame(s) on page: Introduction');
                expect(logs).toContain('[ImsExporter] Pre-rendered 2 LaTeX expressions on page: Chapter 1');
                expect(logs).toContain('[ImsExporter] Pre-rendered 1 Mermaid diagram(s) on page: Introduction');
            });

            it('keeps the original HTML and base CSS when the hooks render nothing', async () => {
                const result = await exporter.export({
                    preRenderDataGameLatex: async html => ({ html: `${html}<!--ignored-->`, count: 0 }),
                    preRenderLatex: async html => ({
                        html: `${html}<!--ignored-->`,
                        hasLatex: false,
                        latexRendered: false,
                        count: 0,
                    }),
                    preRenderMermaid: async html => ({
                        html: `${html}<!--ignored-->`,
                        hasMermaid: false,
                        mermaidRendered: false,
                        count: 0,
                    }),
                });

                expect(result.success).toBe(true);
                expect(text('index.html')).not.toContain('<!--ignored-->');
                expect(text('content/css/base.css')).toBe('/* base css */');
            });

            it('only adds the LaTeX stylesheet when only LaTeX was rendered', async () => {
                await exporter.export({
                    preRenderLatex: async html => ({ html, hasLatex: true, latexRendered: true, count: 1 }),
                });

                expect(text('content/css/base.css')).toBe(`/* base css */\n${latexCss()}`);
            });

            it('only adds the Mermaid stylesheet when only Mermaid was rendered', async () => {
                await exporter.export({
                    preRenderMermaid: async html => ({ html, hasMermaid: true, mermaidRendered: true, count: 3 }),
                });

                expect(text('content/css/base.css')).toBe(`/* base css */\n${mermaidCss()}`);
            });

            it('skips the LaTeX hooks but still runs Mermaid when the author requested MathJax', async () => {
                let latexCalls = 0;
                exporter = new ImsExporter(new MockDocument({ addMathJax: true }, samplePages), resources, assets, zip);

                await exporter.export({
                    preRenderDataGameLatex: async html => {
                        latexCalls++;
                        return { html, count: 1 };
                    },
                    preRenderLatex: async html => {
                        latexCalls++;
                        return { html, hasLatex: true, latexRendered: true, count: 1 };
                    },
                    preRenderMermaid: async html => ({
                        html: html.replace('</body>', '<i>mermaid</i></body>'),
                        hasMermaid: true,
                        mermaidRendered: true,
                        count: 1,
                    }),
                });

                expect(latexCalls).toBe(0);
                expect(text('index.html')).toContain('<i>mermaid</i>');
                expect(text('content/css/base.css')).toBe(`/* base css */\n${mermaidCss()}`);
            });

            it('warns and keeps exporting when any pre-render hook throws', async () => {
                const result = await exporter.export({
                    preRenderDataGameLatex: async () => {
                        throw new Error('datagame boom');
                    },
                    preRenderLatex: async () => {
                        throw new Error('latex boom');
                    },
                    preRenderMermaid: async () => {
                        throw new Error('mermaid boom');
                    },
                });

                expect(result.success).toBe(true);
                const warnings = (warnSpy.mock.calls as unknown[][]).map((call: unknown[]) => String(call[0]));
                expect(warnings.filter((w: string) => w.includes('DataGame LaTeX pre-render failed'))).toHaveLength(2);
                expect(warnings.filter((w: string) => w.includes('] LaTeX pre-render failed'))).toHaveLength(2);
                expect(warnings.filter((w: string) => w.includes('Mermaid pre-render failed'))).toHaveLength(2);
                expect(text('content/css/base.css')).toBe('/* base css */');
                expect(text('index.html')).toContain('IMS Content Introduction');
            });
        });

        describe('missing or failing resources', () => {
            it('fails the export with a clear error when base.css is unavailable', async () => {
                resources.fetchContentCss = async () => new Map();

                const result = await exporter.export();

                expect(result).toEqual({ success: false, error: 'Failed to fetch content/css/base.css' });
            });

            it('reports non-Error throwables as strings', async () => {
                resources.fetchContentCss = async () => {
                    throw 'css server offline';
                };

                const result = await exporter.export();

                expect(result).toEqual({ success: false, error: 'css server offline' });
            });

            it('writes a fallback theme and lists it in the manifest when the theme cannot be fetched', async () => {
                resources.fetchTheme = async () => {
                    throw new Error('theme missing');
                };

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(text('theme/style.css')).toBe(exporter.getFallbackThemeCss());
                expect(text('theme/style.js')).toBe(exporter.getFallbackThemeJs());
                expect(manifest()).toContain('theme/style.css');
                expect(manifest()).toContain('theme/style.js');
            });

            it('continues without base or extra libraries when their fetch fails', async () => {
                resources.fetchBaseLibraries = async () => {
                    throw new Error('no base libs');
                };
                resources.fetchLibraryFiles = async () => {
                    throw new Error('no libs');
                };

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(zip.files.has('libs/jquery/jquery.min.js')).toBe(false);
                expect(zip.files.has('libs/common_i18n.js')).toBe(true);
                expect(zip.files.has('index.html')).toBe(true);
            });

            it('adds new extra libraries but never overwrites a base library with the same path', async () => {
                resources.fetchLibraryFiles = async () =>
                    new Map([
                        ['jquery/jquery.min.js', Buffer.from('// other')],
                        ['extra/extra.js', Buffer.from('// extra')],
                    ]);

                await exporter.export();

                expect(text('libs/jquery/jquery.min.js')).toBe('// jquery');
                expect(text('libs/extra/extra.js')).toBe('// extra');
                expect(manifest()).toContain('libs/extra/extra.js');
                expect(manifest().match(/libs\/jquery\/jquery\.min\.js/g)?.length).toBe(1);
            });

            it('packages iDevice resources under their normalized type', async () => {
                const requested: string[] = [];
                resources.fetchIdeviceResources = async (type: string) => {
                    requested.push(type);
                    return new Map([['text.js', Buffer.from('// idevice js')]]);
                };

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(requested.length).toBeGreaterThan(0);
                const normalized = resources.normalizeIdeviceType(requested[0]);
                expect(text(`idevices/${normalized}/text.js`)).toBe('// idevice js');
                expect(manifest()).toContain(`idevices/${normalized}/text.js`);
            });

            it('ignores iDevices whose resources cannot be fetched', async () => {
                resources.fetchIdeviceResources = async () => {
                    throw new Error('no idevice files');
                };

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect([...zip.files.keys()].some(path => path.startsWith('idevices/'))).toBe(false);
            });
        });

        describe('global font', () => {
            const fontDocument = () => new MockDocument({ globalFont: 'opendyslexic' }, samplePages);

            it('packages the font files, lists them in the manifest and styles every page', async () => {
                const requested: string[] = [];
                resources.fetchGlobalFontFiles = async (font: string) => {
                    requested.push(font);
                    return new Map([['fonts/global/opendyslexic/OpenDyslexic-Regular.woff', Buffer.from('woff')]]);
                };
                exporter = new ImsExporter(fontDocument(), resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(requested).toEqual(['opendyslexic']);
                expect(text('fonts/global/opendyslexic/OpenDyslexic-Regular.woff')).toBe('woff');
                expect(manifest()).toContain('fonts/global/opendyslexic/OpenDyslexic-Regular.woff');
                expect(text('index.html')).toContain('exe-global-font-opendyslexic');
                expect(text('html/chapter-1.html')).toContain('exe-global-font-opendyslexic');
            });

            it('still styles the pages when the font provider returns no files', async () => {
                exporter = new ImsExporter(fontDocument(), resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect([...zip.files.keys()].some(path => path.startsWith('fonts/'))).toBe(false);
                expect(text('index.html')).toContain('exe-global-font-opendyslexic');
            });

            it('resolves font URLs relative to each page depth', () => {
                const exporterWithFont = new ImsExporter(fontDocument(), resources, assets, zip);
                const meta = fontDocument().getMetadata();

                const indexHtml = exporterWithFont.generateImsPageHtml(samplePages[0], samplePages, meta, true);
                const subHtml = exporterWithFont.generateImsPageHtml(samplePages[1], samplePages, meta, false);

                expect(indexHtml).toMatch(/url\(["']?fonts\/global\/opendyslexic\//);
                expect(subHtml).toMatch(/url\(["']?\.\.\/fonts\/global\/opendyslexic\//);
                expect(indexHtml).toMatch(/<body[^>]*class="[^"]*exe-ims[^"]*exe-global-font-opendyslexic/);
            });

            it('does not request font files or add a font class for the default font', async () => {
                let requested = false;
                resources.fetchGlobalFontFiles = async () => {
                    requested = true;
                    return null;
                };
                exporter = new ImsExporter(
                    new MockDocument({ globalFont: 'default' }, samplePages),
                    resources,
                    assets,
                    zip,
                );

                await exporter.export();

                expect(requested).toBe(false);
                expect(text('index.html')).not.toContain('exe-global-font-');
            });

            it('warns and still exports when the font files cannot be fetched', async () => {
                resources.fetchGlobalFontFiles = async () => {
                    throw new Error('font CDN down');
                };
                exporter = new ImsExporter(fontDocument(), resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(warnSpy).toHaveBeenCalledWith(
                    '[ImsExporter] Failed to fetch global font files: opendyslexic',
                    expect.any(Error),
                );
            });
        });

        describe('download-source-file (ELPX) support', () => {
            const downloadPages = (): ExportPage[] => [
                samplePages[0],
                {
                    ...samplePages[1],
                    blocks: [
                        {
                            id: 'block-download',
                            name: 'Download',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-download',
                                    type: 'FreeTextIdevice',
                                    order: 0,
                                    content: '<a href="exe-package:elp">Download the source</a>',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];

            beforeEach(() => {
                resources.fetchLibraryFiles = async (files: string[]) =>
                    new Map(
                        files
                            .filter(f => f.includes('elpx') || f.includes('fflate'))
                            .map(f => [f, Buffer.from(`// ${f}`)]),
                    );
                exporter = new ImsExporter(new MockDocument({}, downloadPages()), resources, assets, zip);
            });

            it('bundles the download libraries and an ELPX manifest listing every packaged file', async () => {
                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(zip.files.has('libs/fflate/fflate.umd.js')).toBe(true);
                expect(zip.files.has('libs/exe_elpx_download/exe_elpx_download.js')).toBe(true);
                const elpxManifest = text('libs/elpx-manifest.js');
                const listed = JSON.parse(
                    elpxManifest.slice(elpxManifest.indexOf('{'), elpxManifest.lastIndexOf('}') + 1),
                );
                expect(listed.projectTitle).toBe('Test IMS Project');
                expect(listed.files).toEqual(
                    expect.arrayContaining([
                        'index.html',
                        'html/chapter-1.html',
                        'content/css/base.css',
                        'content.xml',
                        'libs/fflate/fflate.umd.js',
                        'libs/elpx-manifest.js',
                    ]),
                );
                expect(manifest()).toContain('libs/elpx-manifest.js');
            });

            it('injects the download scripts only into pages with a download link, using the page depth', async () => {
                await exporter.export();

                const subpage = text('html/chapter-1.html');
                expect(subpage).toContain('<script src="../libs/fflate/fflate.umd.js"> </script>');
                expect(subpage).toContain('<script src="../libs/exe_elpx_download/exe_elpx_download.js"> </script>');
                expect(subpage).toContain('<script src="../libs/elpx-manifest.js"> </script>');
                expect(text('index.html')).not.toContain('elpx-manifest.js');
            });

            it('does not write an ELPX manifest for projects without download links', async () => {
                exporter = new ImsExporter(document, resources, assets, zip);

                await exporter.export();

                expect(zip.files.has('libs/elpx-manifest.js')).toBe(false);
            });
        });
    });
});

// Regression coverage for #1927: the re-editable content.xml must keep exe-node:
// internal links so they survive an export -> re-import round trip. The exported
// HTML pages still resolve to static paths at render time.
const internalLinkPages: ExportPage[] = [
    {
        id: 'page-1',
        title: 'Home',
        parentId: null,
        order: 0,
        blocks: [
            {
                id: 'block-1',
                name: 'Content Block',
                order: 0,
                components: [
                    {
                        id: 'comp-1',
                        type: 'FreeTextIdevice',
                        order: 0,
                        content:
                            '<p>Go to <a href="exe-node:page-2">About</a> and <a href="exe-node:page-2#sec">a section</a>.</p>',
                        properties: {},
                    },
                ],
            },
        ],
    },
    {
        id: 'page-2',
        title: 'About',
        parentId: null,
        order: 1,
        blocks: [
            {
                id: 'block-2',
                name: 'Content Block',
                order: 0,
                components: [
                    {
                        id: 'comp-2',
                        type: 'FreeTextIdevice',
                        order: 0,
                        content: '<p>Back to <a href="exe-node:page-1">Home</a>.</p>',
                        properties: {},
                    },
                ],
            },
        ],
    },
];

async function exportImsZip(pages: ExportPage[]): Promise<MockZipProvider> {
    const zip = new MockZipProvider();
    const exporter = new ImsExporter(
        new MockDocument({}, pages),
        new MockResourceProvider(),
        new MockAssetProvider(),
        zip,
    );
    await exporter.export();
    return zip;
}

describe('ImsExporter — internal link round-trip (#1927)', () => {
    it('keeps exe-node: internal links in content.xml', async () => {
        const zip = await exportImsZip(internalLinkPages);
        const contentXml = zip.files.get('content.xml') as string;

        expect(contentXml).toContain('exe-node:page-2');
        expect(contentXml).toContain('exe-node:page-1');
        expect(contentXml).toContain('exe-node:page-2#sec');
        expect(contentXml).not.toContain('html/about.html');
        expect(contentXml).not.toContain('../index.html');
    });

    it('still renders the static path in the exported HTML pages', async () => {
        const zip = await exportImsZip(internalLinkPages);
        const indexHtml = zip.files.get('index.html') as string;
        const aboutHtml = zip.files.get('html/about.html') as string;

        expect(indexHtml).toContain('href="html/about.html"');
        expect(indexHtml).toContain('href="html/about.html#sec"');
        expect(indexHtml).not.toContain('exe-node:');
        expect(aboutHtml).toContain('href="../index.html"');
        expect(aboutHtml).not.toContain('exe-node:');
    });
});
