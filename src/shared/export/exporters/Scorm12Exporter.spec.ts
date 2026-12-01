/**
 * Scorm12Exporter tests
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, spyOn } from 'bun:test';
import { loadIdeviceConfigs, resetIdeviceConfigCache } from '../../../services/idevice-config';
import { Scorm12Exporter } from './Scorm12Exporter';
import { SCORM12_RUNTIME_SOURCE_PATHS } from '../utils/Scorm12Runtime';
import { unzipSync } from 'fflate';
import type { ExportDocument, ExportMetadata, ExportPage, ResourceProvider } from '../interfaces';
import { MockAssetProvider, MockZipProvider } from '../../../../test/helpers/export-providers';

// Mock document adapter
class MockDocument implements ExportDocument {
    private metadata: ExportMetadata;
    private pages: ExportPage[];

    constructor(metadata: Partial<ExportMetadata> = {}, pages: ExportPage[] = []) {
        this.metadata = {
            title: 'Test SCORM Project',
            author: 'Test Author',
            language: 'en',
            description: 'A SCORM 1.2 test project',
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

// Document that exposes an editable ODE source, like YjsDocumentAdapter does.
// Kept separate from MockDocument so existing expectations stay unchanged.
class MockDocumentWithSource extends MockDocument {
    async getContentXml(): Promise<string> {
        return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE ode SYSTEM "content.dtd">\n<ode/>';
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
        const files = new Map<string, Buffer>();
        if (_files.includes('material-icons/material-icons.svg')) {
            files.set(
                'material-icons/material-icons.svg',
                Buffer.from(
                    [
                        '<svg xmlns="http://www.w3.org/2000/svg" style="display:none">',
                        '<symbol id="lightbulb" viewBox="0 -960 960 960"><path d="M0Z"/></symbol>',
                        '<symbol id="alarm" viewBox="0 -960 960 960"><path d="M1Z"/></symbol>',
                        '<symbol id="filter_5" viewBox="0 -960 960 960"><path d="M2Z"/></symbol>',
                        '<symbol id="help" viewBox="0 -960 960 960"><path d="M3Z"/></symbol>',
                        '</svg>',
                    ].join('\n'),
                ),
            );
        }
        return files;
    }

    async fetchScormFiles(version: string): Promise<Map<string, Uint8Array>> {
        const files = new Map<string, Buffer>();
        if (version === '1.2') {
            for (const sourcePath of SCORM12_RUNTIME_SOURCE_PATHS) {
                files.set(sourcePath, Buffer.from(`// ${sourcePath}`));
            }
        } else {
            files.set('SCORM_API_wrapper.js', Buffer.from('// SCORM API'));
            files.set('SCOFunctions.js', Buffer.from('// SCO Functions'));
        }
        return files;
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
                        content: '<p>SCORM Introduction</p>',
                        properties: {},
                    },
                ],
            },
        ],
    },
    {
        id: 'page-2',
        title: 'Module 1',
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
                        type: 'MultipleChoiceIdevice',
                        order: 0,
                        content: '<div>Quiz content</div>',
                        properties: {},
                    },
                ],
            },
        ],
    },
];

describe('Scorm12Exporter', () => {
    let document: MockDocument;
    let resources: MockResourceProvider;
    let assets: MockAssetProvider;
    let zip: MockZipProvider;
    let exporter: Scorm12Exporter;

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
        exporter = new Scorm12Exporter(document, resources, assets, zip);
    });

    describe('MathJax when explicitly requested (addMathJax)', () => {
        beforeAll(() => {
            resetIdeviceConfigCache(); // discard any base path leaked by another spec
            loadIdeviceConfigs(); // load the real iDevice configs from the default cwd path
        });
        afterAll(() => resetIdeviceConfigCache());

        it('bundles and references MathJax without pre-rendering the page', async () => {
            document = new MockDocument({ addMathJax: true }, mathJaxRequestedPages());
            exporter = new Scorm12Exporter(document, resources, assets, zip);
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
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            mockToolbarLibFiles();

            await exporter.export();

            const indexHtml = zip.files.get('index.html') as string;
            expect(indexHtml).toContain('libs/exe_atools/exe_atools.js');
            expect(indexHtml).toContain('libs/exe_atools/exe_atools.css');
        });

        it('bundles the toolbar files and references them in imsmanifest.xml when enabled', async () => {
            document = new MockDocument({ addAccessibilityToolbar: true }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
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
            expect(exporter.getFileSuffix()).toBe('_scorm');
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

        it('should include imslrm.xml (LOM metadata)', async () => {
            await exporter.export();

            expect(zip.files.has('imslrm.xml')).toBe(true);
        });

        it('should include index.html', async () => {
            await exporter.export();

            expect(zip.files.has('index.html')).toBe(true);
        });

        it('should include SCORM API files', async () => {
            await exporter.export();

            // Check for SCORM libraries in libs/
            expect(zip.files.has('libs/SCORM_API_wrapper.js')).toBe(true);
            expect(zip.files.has('libs/SCOFunctions.js')).toBe(true);
        });

        it('should include exe_powered_logo.png when logo is available', async () => {
            resources.fetchExeLogo = async () => Buffer.from('fake-logo-data');
            await exporter.export();

            expect(zip.files.has('content/img/exe_powered_logo.png')).toBe(true);
        });

        it('should NOT include exe_powered_logo.png when addExeLink is false', async () => {
            document = new MockDocument({ addExeLink: false }, samplePages);
            resources.fetchExeLogo = async () => Buffer.from('fake-logo-data');
            exporter = new Scorm12Exporter(document, resources, assets, zip);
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
    });

    describe('SCORM Manifest', () => {
        it('should generate valid imsmanifest.xml', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('<?xml');
            expect(manifest).toContain('manifest');
        });

        it('should include SCORM 1.2 namespaces', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('ADL SCORM');
            expect(manifest).toContain('1.2');
        });

        it('should include project title in manifest', async () => {
            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).toContain('Test SCORM Project');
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
    });

    describe('LOM Metadata', () => {
        it('should generate imslrm.xml with metadata', async () => {
            await exporter.export();

            const lom = zip.files.get('imslrm.xml') as string;
            expect(lom).toContain('<?xml');
            expect(lom).toContain('lom');
        });

        it('should include title in LOM', async () => {
            await exporter.export();

            const lom = zip.files.get('imslrm.xml') as string;
            expect(lom).toContain('Test SCORM Project');
        });
    });

    describe('SCORM Page HTML', () => {
        it('should generate SCORM-enabled HTML', () => {
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('SCORM_API_wrapper');
            expect(html).toContain('SCOFunctions');
        });

        it('should include onload handler', () => {
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('loadPage');
        });

        it('should NOT emit unload/beforeunload attributes (runtime owns end-of-session)', () => {
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).not.toContain('onunload');
            expect(html).not.toContain('onbeforeunload');
            expect(html).not.toContain('unloadPage');
        });

        it('should have exe-scorm class', () => {
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('exe-scorm');
            expect(html).toContain('exe-scorm12');
        });

        it('should NOT include page-counter when addPagination is false', () => {
            document = new MockDocument({ addPagination: false }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).not.toContain('page-counter');
        });

        it('should include page-counter when addPagination is true', () => {
            document = new MockDocument({ addPagination: true }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('page-counter');
        });

        it('should publish the project pass score for the runtime to read', () => {
            document = new MockDocument({ passScore: 7.5 }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('<meta name="exe-pass-score" content="7.5">');
        });

        it('should publish the every-activity pass rule only when the project asks for it', () => {
            const off = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);
            document = new MockDocument({ passScoreEveryActivity: true }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            const on = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(off).not.toContain('exe-pass-score-every-activity');
            expect(on).toContain('<meta name="exe-pass-score-every-activity" content="true">');
        });

        it('should NOT include made-with-eXe link when addExeLink is false', () => {
            document = new MockDocument({ addExeLink: false }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).not.toContain('made-with-eXe');
        });

        it('should include made-with-eXe link by default', () => {
            const html = exporter.generateScormPageHtml(samplePages[0], samplePages, document.getMetadata(), true);

            expect(html).toContain('made-with-eXe');
        });

        it('should inline material icon SVGs as data URIs in SCORM 1.2 HTML', () => {
            const pagesWithBootstrapIcon: ExportPage[] = [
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
                            iconName: 'mi-lightbulb',
                            icon: { source: 'material', value: 'lightbulb' },
                            components: [],
                        },
                    ],
                },
            ];

            const html = exporter.generateScormPageHtml(
                pagesWithBootstrapIcon[0],
                pagesWithBootstrapIcon,
                document.getMetadata(),
                true,
                [],
                0,
                null,
                undefined,
                undefined,
                new Map([['lightbulb', 'data:image/svg+xml;utf8,%3Csvg%3E%3C%2Fsvg%3E']]),
            );

            expect(html).toContain('data:image/svg+xml;utf8,');
            expect(html).not.toContain('libs/material-icons/icons/lightbulb.svg');
        });
    });

    describe('SCORM Scripts', () => {
        it('should return correct head scripts for index page', () => {
            const scripts = exporter.getScormHeadScripts('');

            expect(scripts).toContain('SCORM_API_wrapper.js');
            expect(scripts).toContain('SCOFunctions.js');
        });

        it('should return correct head scripts for subpages', () => {
            const scripts = exporter.getScormHeadScripts('../');

            expect(scripts).toContain('../libs/SCORM_API_wrapper.js');
            expect(scripts).toContain('../libs/SCOFunctions.js');
        });
    });

    describe('Assembled SCORM 1.2 runtime', () => {
        it('should ship the vendored wrapper verbatim', async () => {
            await exporter.export();

            const wrapper = zip.files.get('libs/SCORM_API_wrapper.js') as Buffer;
            expect(Buffer.from(wrapper).toString()).toBe('// scorm12/vendor/pipwerks/SCORM_API_wrapper.js');
        });

        it('should assemble SCOFunctions.js from the runtime layers in load order', async () => {
            await exporter.export();

            const scoFunctions = zip.files.get('libs/SCOFunctions.js') as string;
            expect(scoFunctions).toContain('SPDX-License-Identifier: AGPL-3.0-or-later');
            const clientIndex = scoFunctions.indexOf('exe-scorm12-client.js');
            const activitiesIndex = scoFunctions.indexOf('exe-scorm12-activities.js');
            const policyIndex = scoFunctions.indexOf('exe-scorm12-policy.js');
            const lifecycleIndex = scoFunctions.indexOf('exe-scorm12-lifecycle.js');
            const adapterIndex = scoFunctions.indexOf('exe-scorm12-adapter.js');
            expect(clientIndex).toBeGreaterThan(-1);
            expect(activitiesIndex).toBeGreaterThan(clientIndex);
            expect(policyIndex).toBeGreaterThan(activitiesIndex);
            expect(lifecycleIndex).toBeGreaterThan(policyIndex);
            expect(adapterIndex).toBeGreaterThan(lifecycleIndex);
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
            const exporter1 = new Scorm12Exporter(document, resources, assets, zip1);
            await exporter1.export();
            const manifest1 = zip1.files.get('imsmanifest.xml') as string;
            const idMatch1 = manifest1.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch1).not.toBeNull();
            const id1 = idMatch1![1];

            const zip2 = new MockZipProvider();
            const exporter2 = new Scorm12Exporter(document, resources, assets, zip2);
            await exporter2.export();
            const manifest2 = zip2.files.get('imsmanifest.xml') as string;
            const idMatch2 = manifest2.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch2).not.toBeNull();
            const id2 = idMatch2![1];

            // BUG fix: re-exporting the same project must produce the SAME manifest identifier
            // so the LMS treats updated re-uploads as the same course.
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
            exporter = new Scorm12Exporter(document, resources, assets, localZip);
            await exporter.export();
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const idMatch = manifest.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch).not.toBeNull();
            // User override wins -- the manifest identifier is exactly the override string.
            expect(idMatch![1]).toBe('CUSTOM-OVERRIDE-XYZ');
        });

        it('should fall back to a generated eXe-MANIFEST-* identifier when neither override nor odeIdentifier is set (#1785)', async () => {
            // No odeIdentifier, no scormIdentifier
            document = new MockDocument({}, samplePages);
            const localZip = new MockZipProvider();
            exporter = new Scorm12Exporter(document, resources, assets, localZip);
            const result = await exporter.export();
            expect(result.success).toBe(true);
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const idMatch = manifest.match(/<manifest\s+identifier="([^"]+)"/);
            expect(idMatch).not.toBeNull();
            expect(idMatch![1]).toMatch(/^eXe-MANIFEST-\d{14}[A-Z0-9]{6}$/);
        });

        it('should derive manifest@identifier and LOM catalog/entry from the same odeIdentifier (#1785)', async () => {
            document = new MockDocument({ odeIdentifier: '20251201123456ABCDEF' }, samplePages);
            const localZip = new MockZipProvider();
            exporter = new Scorm12Exporter(document, resources, assets, localZip);
            await exporter.export();
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const lom = localZip.files.get('imslrm.xml') as string;
            // Both artifacts must reference the same project-identity root.
            expect(manifest).toContain('20251201123456ABCDEF');
            expect(lom).toContain('20251201123456ABCDEF');
        });

        it('strips the eXe-MANIFEST- prefix when scormIdentifier override already carries it', async () => {
            // Defensive: if the user types a full eXe-MANIFEST-<X> into the override
            // field, the organization id and LOM catalog/entry must derive from <X>,
            // not from the literal "MANIFEST-<X>" tail.
            document = new MockDocument({ scormIdentifier: 'eXe-MANIFEST-CUSTOM-ROOT' }, samplePages);
            const localZip = new MockZipProvider();
            exporter = new Scorm12Exporter(document, resources, assets, localZip);
            await exporter.export();
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const lom = localZip.files.get('imslrm.xml') as string;
            expect(manifest).toContain('identifier="eXe-MANIFEST-CUSTOM-ROOT"');
            expect(manifest).toContain('identifier="eXe-CUSTOM-ROOT"'); // organization
            expect(lom).toContain('ODE-CUSTOM-ROOT'); // catalog/entry
            expect(manifest).not.toContain('eXe-MANIFEST-MANIFEST-');
        });

        it('returns the same manifest root across all references on the FALLBACK path (memoization invariant)', async () => {
            // With no override and no odeIdentifier, getManifestIdentifier()
            // falls back to generateOdeId() ONCE per exporter instance.
            // Manifest, organization id and LOM catalog/entry must all
            // observe that same random root.
            document = new MockDocument({}, samplePages);
            const localZip = new MockZipProvider();
            exporter = new Scorm12Exporter(document, resources, assets, localZip);
            await exporter.export();
            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const lom = localZip.files.get('imslrm.xml') as string;
            const manifestMatch = manifest.match(/<manifest\s+identifier="eXe-MANIFEST-([A-Z0-9]+)"/);
            const orgMatch = manifest.match(/<organization\s+identifier="eXe-([A-Z0-9]+)"/);
            const lomEntryMatch = lom.match(/<entry[^>]*>\s*ODE-([A-Z0-9]+)/);
            expect(manifestMatch).not.toBeNull();
            expect(orgMatch).not.toBeNull();
            expect(lomEntryMatch).not.toBeNull();
            const root = manifestMatch![1];
            expect(orgMatch![1]).toBe(root);
            expect(lomEntryMatch![1]).toBe(root);
        });

        it('shares a single root id across manifest, organization and LOM entry on the FALLBACK path (#1785)', async () => {
            // No odeIdentifier, no scormIdentifier -> getManifestIdentifier() falls back
            // to generateOdeId(). The bug: getBareProjectIdentifier() invokes
            // getManifestIdentifier() a SECOND time, generating a different random id,
            // so the manifest, organization and LOM end up referencing unrelated roots.
            document = new MockDocument({}, samplePages);
            const localZip = new MockZipProvider();
            exporter = new Scorm12Exporter(document, resources, assets, localZip);
            await exporter.export();

            const manifest = localZip.files.get('imsmanifest.xml') as string;
            const lom = localZip.files.get('imslrm.xml') as string;

            const manifestMatch = manifest.match(/<manifest\s+identifier="eXe-MANIFEST-([A-Z0-9]+)"/);
            const orgMatch = manifest.match(/<organization\s+identifier="eXe-([A-Z0-9]+)"/);
            const lomEntryMatch = lom.match(/<entry[^>]*>\s*ODE-([A-Z0-9]+)/);

            expect(manifestMatch).not.toBeNull();
            expect(orgMatch).not.toBeNull();
            expect(lomEntryMatch).not.toBeNull();

            const root = manifestMatch![1];
            expect(orgMatch![1]).toBe(root);
            expect(lomEntryMatch![1]).toBe(root);
        });
    });

    describe('ZIP Validation', () => {
        it('should produce valid SCORM ZIP package', async () => {
            const result = await exporter.export();

            const loadedZip = unzipSync(new Uint8Array(result.data!));
            expect(loadedZip['imsmanifest.xml']).toBeDefined();
            expect(loadedZip['index.html']).toBeDefined();
        });
    });

    describe('Visibility Handling', () => {
        it('should exclude hidden pages and their children', async () => {
            const mixedPages: ExportPage[] = [
                {
                    id: 'p1',
                    title: 'Visible Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [],
                    properties: { visibility: true },
                },
                {
                    id: 'p2',
                    title: 'Hidden Page',
                    parentId: null,
                    order: 1,
                    blocks: [],
                    properties: { visibility: false },
                },
                {
                    id: 'p3',
                    title: 'Hidden Child',
                    parentId: 'p2',
                    order: 0,
                    blocks: [],
                    properties: { visibility: true }, // Should be hidden because parent is hidden
                },
                {
                    id: 'p4',
                    title: 'Visible Page 2',
                    parentId: null,
                    order: 2,
                    blocks: [],
                },
            ];

            const doc = new MockDocument({}, mixedPages);
            const exp = new Scorm12Exporter(doc, resources, assets, zip);
            await exp.export();

            // P1 should be index.html
            expect(zip.files.has('index.html')).toBe(true);
            const indexHtml = zip.files.get('index.html') as string;
            // P1 content or title checking if mocked properly (MockDocument doesn't render much, but export does)

            // P4 should be present
            // Filename generation depends on title. "Visible Page 2" -> visible-page-2.html
            expect(zip.files.has('html/visible-page-2.html')).toBe(true);

            // P2 (Hidden Page) should NOT be present.
            // "Hidden Page" -> hidden-page.html
            expect(zip.files.has('html/hidden-page.html')).toBe(false);

            // P3 (Hidden Child) should NOT be present
            // "Hidden Child" -> hidden-child.html
            expect(zip.files.has('html/hidden-child.html')).toBe(false);
        });
    });

    describe('Error Handling', () => {
        it('should use theme-specific favicon when available', async () => {
            // Mock theme having a favicon
            resources.fetchTheme = async (name: string) => {
                const files = new Map<string, Buffer>();
                files.set('style.css', Buffer.from('css'));
                files.set('img/favicon.ico', Buffer.from('fake-ico'));
                return files;
            };

            const result = await exporter.export();
            expect(result.success).toBe(true);

            const indexHtml = zip.files.get('index.html') as string;
            expect(indexHtml).toContain('<link rel="icon" type="image/x-icon" href="theme/img/favicon.ico">');
        });

        it('should fail the export when SCORM runtime files cannot be fetched', async () => {
            resources.fetchScormFiles = async () => {
                throw new Error('SCORM files not found');
            };

            const result = await exporter.export();

            // No silent fallback: an incomplete runtime breaks LMS tracking.
            expect(result.success).toBe(false);
            expect(result.error).toContain('SCORM files not found');
        });

        it('should fail the export naming the missing SCORM runtime files', async () => {
            resources.fetchScormFiles = async () => new Map<string, Buffer>();

            const result = await exporter.export();

            expect(result.success).toBe(false);
            expect(result.error).toContain('SCORM 1.2 runtime files are missing');
            expect(result.error).toContain('scorm12/vendor/pipwerks/SCORM_API_wrapper.js');
        });
    });

    describe('Icon Resolution via setThemeIconFiles', () => {
        it('should resolve SVG icons when theme has SVG icon files', async () => {
            const pagesWithIcon: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Test Page',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block with Icon',
                            order: 0,
                            components: [],
                            iconName: 'activity',
                        },
                    ],
                },
            ];

            resources.fetchTheme = async (_name: string) => {
                const files = new Map<string, Buffer>();
                files.set('style.css', Buffer.from('/* theme css */'));
                files.set('icons/activity.svg', Buffer.from('<svg></svg>'));
                return files;
            };

            document = new MockDocument({}, pagesWithIcon);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            await exporter.export();

            const indexHtml = zip.files.get('index.html') as string;
            expect(indexHtml).toContain('theme/icons/activity.svg');
        });

        it('should fall back to .png when theme has no icon files', async () => {
            const pagesWithIcon: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Test Page',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block with Icon',
                            order: 0,
                            components: [],
                            iconName: 'activity',
                        },
                    ],
                },
            ];

            document = new MockDocument({}, pagesWithIcon);
            exporter = new Scorm12Exporter(document, resources, assets, zip);
            await exporter.export();

            const indexHtml = zip.files.get('index.html') as string;
            expect(indexHtml).toContain('theme/icons/activity.png');
        });
    });

    describe('editable source (exportSource, #2415)', () => {
        it('includes content.xml and content.dtd by default', async () => {
            document = new MockDocumentWithSource({}, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('content.xml')).toBe(true);
            expect(zip.files.has('content.dtd')).toBe(true);
        });

        it('does NOT include content.xml or content.dtd when exportSource is false', async () => {
            document = new MockDocumentWithSource({ exportSource: false }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('content.xml')).toBe(false);
            expect(zip.files.has('content.dtd')).toBe(false);
        });

        it('includes content.xml when a host forces the editable source', async () => {
            // A host that stores the package AS the project and re-opens it
            // later (Moodle mod_exescorm) must never get a package it cannot
            // read back, whatever the author chose.
            document = new MockDocumentWithSource({ exportSource: false }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);

            await exporter.export({ forceEditableSource: true });

            expect(zip.files.has('content.xml')).toBe(true);
            expect(zip.files.has('content.dtd')).toBe(true);
        });

        it('does NOT reference content.xml in the manifest when exportSource is false', async () => {
            document = new MockDocumentWithSource({ exportSource: false }, samplePages);
            exporter = new Scorm12Exporter(document, resources, assets, zip);

            await exporter.export();

            const manifest = zip.files.get('imsmanifest.xml') as string;
            expect(manifest).not.toContain('<file href="content.xml"/>');
            expect(manifest).not.toContain('<file href="content.dtd"/>');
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

        // The pre-render stylesheets are protected helpers inherited from Html5Exporter.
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
                for (const page of ['index.html', 'html/module-1.html']) {
                    const html = text(page);
                    expect(html).toContain('<i>datagame</i>');
                    expect(html).toContain('<i>latex</i>');
                    expect(html).toContain('<i>mermaid</i>');
                }
                const baseCss = text('content/css/base.css');
                expect(baseCss.startsWith('/* base css */\n')).toBe(true);
                expect(baseCss).toContain(latexCss());
                expect(baseCss).toContain(mermaidCss());
                expect(logSpy).toHaveBeenCalledWith(
                    '[Scorm12Exporter] Pre-rendered LaTeX in 1 DataGame(s) on page: Introduction',
                );
                expect(logSpy).toHaveBeenCalledWith(
                    '[Scorm12Exporter] Pre-rendered 2 LaTeX expressions on page: Module 1',
                );
                expect(logSpy).toHaveBeenCalledWith(
                    '[Scorm12Exporter] Pre-rendered 1 Mermaid diagram(s) on page: Introduction',
                );
            });

            it('skips MathJax when LaTeX was pre-rendered and only adds the LaTeX stylesheet', async () => {
                const requested: string[][] = [];
                const original = resources.fetchLibraryFiles.bind(resources);
                resources.fetchLibraryFiles = async (files: string[]) => {
                    requested.push(files);
                    return original(files);
                };

                await exporter.export({
                    preRenderLatex: async html => ({ html, hasLatex: true, latexRendered: true, count: 1 }),
                });

                const baseCss = text('content/css/base.css');
                expect(baseCss).toBe(`/* base css */\n${latexCss()}`);
                expect(requested.flat().some(f => f.includes('mathjax'))).toBe(false);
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

            it('only adds the Mermaid stylesheet when only Mermaid was rendered', async () => {
                await exporter.export({
                    preRenderMermaid: async html => ({ html, hasMermaid: true, mermaidRendered: true, count: 3 }),
                });

                expect(text('content/css/base.css')).toBe(`/* base css */\n${mermaidCss()}`);
            });

            it('does not call the LaTeX hooks when the author requested MathJax', async () => {
                let latexCalls = 0;
                exporter = new Scorm12Exporter(
                    new MockDocument({ addMathJax: true }, samplePages),
                    resources,
                    assets,
                    zip,
                );

                const result = await exporter.export({
                    preRenderDataGameLatex: async html => {
                        latexCalls++;
                        return { html, count: 1 };
                    },
                    preRenderLatex: async html => {
                        latexCalls++;
                        return { html, hasLatex: true, latexRendered: true, count: 1 };
                    },
                });

                expect(result.success).toBe(true);
                expect(latexCalls).toBe(0);
                expect(text('content/css/base.css')).toBe('/* base css */');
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
                expect(warnSpy).toHaveBeenCalledWith(
                    '[Scorm12Exporter] Mermaid pre-render failed for page:',
                    'Module 1',
                    expect.any(Error),
                );
                expect(text('content/css/base.css')).toBe('/* base css */');
                expect(text('index.html')).toContain('SCORM Introduction');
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
                expect(text('theme/style.css').length).toBeGreaterThan(0);
                expect(zip.files.has('theme/style.js')).toBe(true);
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
                expect(zip.files.has('libs/SCORM_API_wrapper.js')).toBe(true);
            });

            it('packages iDevice resources under their normalized type and lists them in the manifest', async () => {
                const requested: string[] = [];
                resources.fetchIdeviceResources = async (type: string) => {
                    requested.push(type);
                    return new Map([['export/script.js', Buffer.from(`// ${type}`)]]);
                };

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(requested.length).toBeGreaterThan(0);
                for (const type of requested) {
                    const path = `idevices/${resources.normalizeIdeviceType(type)}/export/script.js`;
                    expect(text(path)).toBe(`// ${type}`);
                    expect(manifest()).toContain(path);
                }
            });

            it('continues without iDevice assets when their fetch fails', async () => {
                const requested: string[] = [];
                resources.fetchIdeviceResources = async (type: string) => {
                    requested.push(type);
                    throw new Error('no idevice files');
                };

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(requested.length).toBeGreaterThan(0);
                expect(zip.getFilePaths().some(p => p.startsWith('idevices/'))).toBe(false);
            });

            it('omits content.xml and its DTD when reading the editable source fails', async () => {
                const failingSource = new MockDocument({}, samplePages) as MockDocument & {
                    getContentXml: () => Promise<string>;
                };
                failingSource.getContentXml = async () => {
                    throw new Error('cannot serialise');
                };
                exporter = new Scorm12Exporter(failingSource, resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(zip.files.has('content.xml')).toBe(false);
                expect(zip.files.has('content.dtd')).toBe(false);
                expect(manifest()).not.toContain('content.xml');
            });
        });

        describe('material icons', () => {
            it('packages the used icon SVGs under libs/, lists them in the manifest and inlines them', async () => {
                const iconPages: ExportPage[] = [
                    {
                        ...samplePages[0],
                        blocks: [{ ...samplePages[0].blocks[0], icon: { source: 'material', value: 'lightbulb' } }],
                    },
                ];
                exporter = new Scorm12Exporter(new MockDocument({}, iconPages), resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(text('libs/material-icons/icons/lightbulb.svg')).toContain('<svg');
                expect(manifest()).toContain('libs/material-icons/icons/lightbulb.svg');
                expect(text('index.html')).toContain('data:image/svg+xml;utf8,');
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
                exporter = new Scorm12Exporter(fontDocument(), resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(requested).toEqual(['opendyslexic']);
                expect(text('fonts/global/opendyslexic/OpenDyslexic-Regular.woff')).toBe('woff');
                expect(manifest()).toContain('fonts/global/opendyslexic/OpenDyslexic-Regular.woff');
                expect(text('index.html')).toContain('exe-global-font-opendyslexic');
                expect(text('html/module-1.html')).toContain('exe-global-font-opendyslexic');
            });

            it('exports without font files when the provider has none', async () => {
                resources.fetchGlobalFontFiles = async () => null;
                exporter = new Scorm12Exporter(fontDocument(), resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(zip.getFilePaths().some(p => p.startsWith('fonts/'))).toBe(false);
            });

            it('resolves font URLs relative to each page depth', () => {
                const exporterWithFont = new Scorm12Exporter(fontDocument(), resources, assets, zip);
                const meta = fontDocument().getMetadata();

                const indexHtml = exporterWithFont.generateScormPageHtml(samplePages[0], samplePages, meta, true);
                const subHtml = exporterWithFont.generateScormPageHtml(samplePages[1], samplePages, meta, false);

                expect(indexHtml).toMatch(/url\(["']?fonts\/global\/opendyslexic\//);
                expect(subHtml).toMatch(/url\(["']?\.\.\/fonts\/global\/opendyslexic\//);
                expect(indexHtml).toMatch(/<body[^>]*class="[^"]*exe-scorm12[^"]*exe-global-font-opendyslexic/);
            });

            it('keeps the font body class but adds no @font-face CSS for an unknown font', () => {
                const meta = { ...document.getMetadata(), globalFont: 'no-such-font' };

                const html = exporter.generateScormPageHtml(samplePages[0], samplePages, meta, true);

                expect(html).toMatch(/<body[^>]*class="[^"]*exe-scorm12 exe-global-font-no-such-font/);
                expect(html).not.toContain('fonts/global/');
                expect(warnSpy).toHaveBeenCalledWith('[GlobalFontGenerator] Unknown font: no-such-font');
            });

            it('does not request font files for the default font', async () => {
                let requested = false;
                resources.fetchGlobalFontFiles = async () => {
                    requested = true;
                    return null;
                };
                exporter = new Scorm12Exporter(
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
                exporter = new Scorm12Exporter(fontDocument(), resources, assets, zip);

                const result = await exporter.export();

                expect(result.success).toBe(true);
                expect(warnSpy).toHaveBeenCalledWith(
                    '[Scorm12Exporter] Failed to fetch global font files: opendyslexic',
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
                exporter = new Scorm12Exporter(new MockDocument({}, downloadPages()), resources, assets, zip);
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
                expect(listed.projectTitle).toBe('Test SCORM Project');
                expect(listed.files).toEqual(
                    expect.arrayContaining([
                        'index.html',
                        'html/module-1.html',
                        'content/css/base.css',
                        'libs/fflate/fflate.umd.js',
                        'libs/elpx-manifest.js',
                    ]),
                );
                expect(manifest()).toContain('libs/elpx-manifest.js');
            });

            it('injects the download scripts only into pages with a download link, using the page depth', async () => {
                await exporter.export();

                const subpage = text('html/module-1.html');
                expect(subpage).toContain('<script src="../libs/fflate/fflate.umd.js"> </script>');
                expect(subpage).toContain('<script src="../libs/exe_elpx_download/exe_elpx_download.js"> </script>');
                expect(subpage).toContain('<script src="../libs/elpx-manifest.js"> </script>');
                expect(text('index.html')).not.toContain('elpx-manifest.js');
            });

            it('does not write an ELPX manifest for projects without download links', async () => {
                exporter = new Scorm12Exporter(document, resources, assets, zip);

                await exporter.export();

                expect(zip.files.has('libs/elpx-manifest.js')).toBe(false);
            });
        });
    });
});
