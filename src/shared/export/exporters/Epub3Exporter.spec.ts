/**
 * Epub3Exporter tests
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import { DOMParser as XmldomDOMParser } from '@xmldom/xmldom';
import { Epub3Exporter } from './Epub3Exporter';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import type {
    ExportDocument,
    ExportMetadata,
    ExportPage,
    ResourceProvider,
    AssetProvider,
    ZipProvider,
    ExportAsset,
    ZipArchive,
} from '../interfaces';

// Mock document adapter
class MockDocument implements ExportDocument {
    private metadata: ExportMetadata;
    private pages: ExportPage[];
    private contentXml: string | null;

    constructor(metadata: Partial<ExportMetadata> = {}, pages: ExportPage[] = [], contentXml: string | null = null) {
        this.metadata = {
            title: 'Test EPUB Project',
            author: 'Test Author',
            language: 'en',
            description: 'A test EPUB project',
            license: 'CC-BY-SA',
            theme: 'base',
            ...metadata,
        };
        this.pages = pages;
        this.contentXml = contentXml;
    }

    getMetadata(): ExportMetadata {
        return this.metadata;
    }

    getNavigation(): ExportPage[] {
        return this.pages;
    }

    async getContentXml(): Promise<string | null> {
        return this.contentXml;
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
        files.set('common.js', Buffer.from('// common'));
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

    async fetchGlobalFontFiles(_fontName: string): Promise<Map<string, Uint8Array> | null> {
        return null;
    }

    async fetchI18nFile(_language: string): Promise<string> {
        return '';
    }

    async fetchI18nTranslations(_language: string): Promise<Map<string, string>> {
        return new Map();
    }
}

// Mock asset provider
class MockAssetProvider implements AssetProvider {
    async getAsset(_path: string): Promise<ExportAsset | null> {
        return null;
    }

    async getProjectAssets(): Promise<ExportAsset[]> {
        return [];
    }

    async getAllAssets(): Promise<ExportAsset[]> {
        return [];
    }
}

// Mock zip provider that tracks files added
class MockZipProvider implements ZipProvider {
    createZip(): ZipArchive {
        throw new Error('createZip is not used by the exporters under test');
    }

    files = new Map<string, string | Uint8Array>();

    addFile(path: string, content: string | Buffer): void {
        this.files.set(path, content);
    }

    hasFile(path: string): boolean {
        return this.files.has(path);
    }

    getFilePaths(): string[] {
        return Array.from(this.files.keys());
    }

    async generateAsync(): Promise<Buffer> {
        // Create actual ZIP for realistic testing using fflate
        const zipData: Record<string, Uint8Array | [Uint8Array, { level: 0 | 1 }]> = {};
        for (const [path, content] of this.files) {
            const data = typeof content === 'string' ? strToU8(content) : new Uint8Array(content);
            // EPUB requires mimetype to be first and uncompressed (level 0)
            if (path === 'mimetype') {
                zipData[path] = [data, { level: 0 as 0 }];
            } else {
                zipData[path] = data;
            }
        }
        const zipped = zipSync(zipData);
        return Buffer.from(zipped);
    }
}

// Sample pages for testing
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
                        content: '<p>Welcome to the course.</p>',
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
                        content: '<p>This is chapter 1.</p>',
                        properties: {},
                    },
                ],
            },
        ],
    },
];

// Hierarchical pages with children
const hierarchicalPages: ExportPage[] = [
    {
        id: 'page-1',
        title: 'Part 1',
        parentId: null,
        order: 0,
        blocks: [],
    },
    {
        id: 'page-2',
        title: 'Chapter 1.1',
        parentId: 'page-1',
        order: 0,
        blocks: [],
    },
    {
        id: 'page-3',
        title: 'Chapter 1.2',
        parentId: 'page-1',
        order: 1,
        blocks: [],
    },
    {
        id: 'page-4',
        title: 'Part 2',
        parentId: null,
        order: 1,
        blocks: [],
    },
];

describe('Epub3Exporter', () => {
    let document: MockDocument;
    let resources: MockResourceProvider;
    let assets: MockAssetProvider;
    let zip: MockZipProvider;
    let exporter: Epub3Exporter;

    beforeEach(() => {
        document = new MockDocument({}, samplePages);
        resources = new MockResourceProvider();
        assets = new MockAssetProvider();
        zip = new MockZipProvider();
        exporter = new Epub3Exporter(document, resources, assets, zip);
    });

    describe('subtitle .srt -> WebVTT conversion (issue #2034)', () => {
        it('ships a converted .vtt subtitle (never raw .srt bytes) with a text/vtt manifest entry', async () => {
            const SRT_UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
            const srtProvider = {
                getAsset: async () => null,
                getProjectAssets: async () => [],
                getAllAssets: async () => [
                    {
                        id: SRT_UUID,
                        filename: 'subs.srt',
                        originalPath: '',
                        mime: 'application/x-subrip',
                        data: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHola\n', 'utf-8'),
                    },
                ],
            } as unknown as AssetProvider;
            const srtExporter = new Epub3Exporter(document, resources, srtProvider, zip);

            await srtExporter.export();

            const vttPath = zip.getFilePaths().find(p => p.endsWith('.vtt'));
            expect(vttPath, 'EPUB export must ship a converted .vtt subtitle').toBeTruthy();
            const written = zip.files.get(vttPath as string);
            const text = Buffer.isBuffer(written) ? written.toString('utf-8') : String(written ?? '');
            expect(text.startsWith('WEBVTT')).toBe(true);
            expect(text).toContain('Hola');
            expect(zip.getFilePaths().some(p => p.endsWith('.srt'))).toBe(false);

            // The OPF manifest must declare the WebVTT media-type, not the raw SubRip MIME.
            const opfEntry = zip.getFilePaths().find(p => p.endsWith('.opf'));
            const opf = opfEntry
                ? (() => {
                      const c = zip.files.get(opfEntry);
                      return Buffer.isBuffer(c) ? c.toString('utf-8') : String(c ?? '');
                  })()
                : '';
            expect(opf).toContain('text/vtt');
            expect(opf).not.toContain('application/x-subrip');
        });
    });

    describe('Accessibility toolbar (addAccessibilityToolbar)', () => {
        // Regression test for #1978: when the author enables the accessibility toolbar,
        // every exported page must load exe_atools (JS + CSS) in its <head>, and the
        // files must be bundled and declared in the EPUB package.opf manifest.
        const mockToolbarLibFiles = () => {
            resources.fetchLibraryFiles = async files => new Map(files.map(file => [file, Buffer.from('// mock lib')]));
        };

        it('references the toolbar JS and CSS in the page head when enabled', async () => {
            document = new MockDocument({ addAccessibilityToolbar: true }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);
            mockToolbarLibFiles();

            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('libs/exe_atools/exe_atools.js');
            expect(indexXhtml).toContain('libs/exe_atools/exe_atools.css');
        });

        it('bundles the toolbar files and declares them in package.opf when enabled', async () => {
            document = new MockDocument({ addAccessibilityToolbar: true }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);
            mockToolbarLibFiles();

            await exporter.export();

            expect(zip.files.has('EPUB/libs/exe_atools/exe_atools.js')).toBe(true);
            expect(zip.files.has('EPUB/libs/exe_atools/exe_atools.css')).toBe(true);
            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('libs/exe_atools/exe_atools.js');
            expect(packageOpf).toContain('libs/exe_atools/exe_atools.css');
        });

        it('does not reference the toolbar when disabled (default)', async () => {
            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).not.toContain('exe_atools');
        });
    });

    describe('Pass score', () => {
        it('publishes the project value in the page head', async () => {
            document = new MockDocument({ passScore: 7.5 }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            // EPUB output is XHTML, so the tag is self-closed on the way out.
            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('name="exe-pass-score"');
            expect(indexXhtml).toContain('content="7.5"');
        });

        it('publishes the every-activity rule only when the project asks for it', async () => {
            document = new MockDocument({ passScoreEveryActivity: true }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.get('EPUB/index.xhtml') as string).toContain('name="exe-pass-score-every-activity"');
        });
    });

    describe('Basic Properties', () => {
        it('should return correct file extension', () => {
            expect(exporter.getFileExtension()).toBe('.epub');
        });

        it('should return correct file suffix', () => {
            expect(exporter.getFileSuffix()).toBe('');
        });

        it('should share the pre-rendered LaTeX CSS without forcing vertical-align (issue #1919)', () => {
            const css = (exporter as unknown as { getPreRenderedLatexCss(): string }).getPreRenderedLatexCss();

            expect(css).toContain('.exe-math-rendered');
            expect(css).toContain('display: inline-block');
            // Baseline alignment relies on the SVG's own inline vertical-align, never `middle`.
            expect(css).not.toContain('vertical-align: middle');
        });
    });

    describe('Export Process', () => {
        it('should export successfully', async () => {
            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(result.data).toBeDefined();
            expect(result.data).toBeInstanceOf(Uint8Array);
        });

        it('should generate mimetype file', async () => {
            await exporter.export();

            expect(zip.files.has('mimetype')).toBe(true);
            const mimetype = zip.files.get('mimetype') as string;
            expect(mimetype).toBe('application/epub+zip');
        });

        it('should generate container.xml', async () => {
            await exporter.export();

            expect(zip.files.has('META-INF/container.xml')).toBe(true);
            const containerXml = zip.files.get('META-INF/container.xml') as string;
            expect(containerXml).toContain('<?xml');
            expect(containerXml).toContain('container');
            expect(containerXml).toContain('EPUB/package.opf');
        });

        it('should generate package.opf manifest', async () => {
            await exporter.export();

            expect(zip.files.has('EPUB/package.opf')).toBe(true);
            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('<?xml');
            expect(packageOpf).toContain('<package');
            expect(packageOpf).toContain('<metadata');
            expect(packageOpf).toContain('<manifest');
            expect(packageOpf).toContain('<spine');
        });

        it('should generate nav.xhtml navigation document', async () => {
            await exporter.export();

            expect(zip.files.has('EPUB/nav.xhtml')).toBe(true);
            const navXhtml = zip.files.get('EPUB/nav.xhtml') as string;
            expect(navXhtml).toContain('<!DOCTYPE html>');
            expect(navXhtml).toContain('<nav');
            expect(navXhtml).toContain('epub:type="toc"');
        });

        it('should generate XHTML files for pages', async () => {
            await exporter.export();

            // First page is index.xhtml
            expect(zip.files.has('EPUB/index.xhtml')).toBe(true);
            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('<!DOCTYPE html>');
            expect(indexXhtml).toContain('xmlns="http://www.w3.org/1999/xhtml"');
            expect(indexXhtml).toContain('Introduction');
        });

        it('should use custom filename when provided', async () => {
            const result = await exporter.export({ filename: 'my-book.epub' });

            expect(result.success).toBe(true);
            expect(result.filename).toBe('my-book.epub');
        });

        it('should build filename from metadata', async () => {
            const result = await exporter.export();

            expect(result.filename).toContain('test-epub-project');
            expect(result.filename).toContain('.epub');
        });

        it('should inline material icon SVGs in EPUB XHTML output', async () => {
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

            document = new MockDocument({}, pagesWithBootstrapIcon);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            const result = await exporter.export();

            expect(result.success).toBe(true);
            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('data:image/svg+xml;utf8,');
            expect(indexXhtml).not.toContain('libs/material-icons/icons/lightbulb.svg');
        });
    });

    describe('EPUB Structure Validation', () => {
        it('should produce valid ZIP file', async () => {
            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(result.data).toBeDefined();

            // Verify it's a valid ZIP by loading with fflate
            const loadedZip = unzipSync(new Uint8Array(result.data!));
            expect(Object.keys(loadedZip).length).toBeGreaterThan(0);
        });

        it('should include mimetype file in ZIP', async () => {
            const result = await exporter.export();
            const loadedZip = unzipSync(new Uint8Array(result.data!));

            expect(loadedZip['mimetype']).toBeDefined();
            const mimetypeContent = new TextDecoder().decode(loadedZip['mimetype']);
            expect(mimetypeContent).toBe('application/epub+zip');
        });

        it('should include META-INF directory', async () => {
            const result = await exporter.export();
            const loadedZip = unzipSync(new Uint8Array(result.data!));

            expect(loadedZip['META-INF/container.xml']).toBeDefined();
        });

        it('should include EPUB directory with content', async () => {
            const result = await exporter.export();
            const loadedZip = unzipSync(new Uint8Array(result.data!));

            expect(loadedZip['EPUB/package.opf']).toBeDefined();
            expect(loadedZip['EPUB/nav.xhtml']).toBeDefined();
            expect(loadedZip['EPUB/index.xhtml']).toBeDefined();
        });
    });

    describe('Package OPF Generation', () => {
        it('should include metadata in package.opf', async () => {
            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('<dc:title>Test EPUB Project</dc:title>');
            expect(packageOpf).toContain('<dc:creator>Test Author</dc:creator>');
            expect(packageOpf).toContain('<dc:language>en</dc:language>');
        });

        it('should include manifest items for all pages', async () => {
            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('id="nav"');
            expect(packageOpf).toContain('id="page-0"');
            expect(packageOpf).toContain('id="page-1"');
        });

        it('should include spine references for all pages', async () => {
            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('<spine');
            expect(packageOpf).toContain('idref="page-0"');
            expect(packageOpf).toContain('idref="page-1"');
        });
    });

    describe('Navigation Document Generation', () => {
        it('should generate nav.xhtml with table of contents', async () => {
            await exporter.export();

            const navXhtml = zip.files.get('EPUB/nav.xhtml') as string;
            expect(navXhtml).toContain('Introduction');
            expect(navXhtml).toContain('Chapter 1');
        });

        it('should handle hierarchical navigation', async () => {
            document = new MockDocument({}, hierarchicalPages);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            const navXhtml = zip.files.get('EPUB/nav.xhtml') as string;
            expect(navXhtml).toContain('Part 1');
            expect(navXhtml).toContain('Chapter 1.1');
            expect(navXhtml).toContain('Chapter 1.2');
            expect(navXhtml).toContain('Part 2');
        });

        it('should include correct links in navigation', async () => {
            await exporter.export();

            const navXhtml = zip.files.get('EPUB/nav.xhtml') as string;
            expect(navXhtml).toContain('href="index.xhtml"');
            expect(navXhtml).toMatch(/href="html\/[^"]+\.xhtml"/);
        });

        it('should exclude hidden pages from navigation but keep them in export', async () => {
            const hiddenPages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Visible Page',
                    parentId: null,
                    order: 0,
                    blocks: [],
                },
                {
                    id: 'page-2',
                    title: 'Hidden Page',
                    parentId: null,
                    order: 1,
                    blocks: [],
                    properties: {
                        visibility: 'false', // String "false" as per interface inspection or common pattern
                    },
                },
                {
                    id: 'page-3',
                    title: 'Hidden Page Boolean',
                    parentId: null,
                    order: 2,
                    blocks: [],
                    properties: {
                        visibility: false,
                    },
                },
            ];
            document = new MockDocument({}, hiddenPages);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            const navXhtml = zip.files.get('EPUB/nav.xhtml') as string;

            // Should contain visible page
            expect(navXhtml).toContain('Visible Page');

            // Should NOT contain hidden pages in TOC
            expect(navXhtml).not.toContain('Hidden Page');
            expect(navXhtml).not.toContain('Hidden Page Boolean');

            // Should be in spine/manifest even if hidden in usage
            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            // Check that files are in the manifest
            expect(packageOpf).toContain('href="html/hidden-page.xhtml"');
            expect(packageOpf).toContain('href="html/hidden-page-boolean.xhtml"');

            // Check spine has all 3 pages
            const spineMatches = packageOpf.match(/<itemref/g);
            expect(spineMatches?.length).toBe(3);

            // And file should exist
            expect(zip.files.has('EPUB/html/hidden-page.xhtml')).toBe(true);
        });
    });

    describe('XHTML Page Generation', () => {
        it('should generate valid XHTML pages', async () => {
            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            // Check XHTML requirements
            expect(indexXhtml).toContain('xmlns="http://www.w3.org/1999/xhtml"');
            expect(indexXhtml).toContain('<!DOCTYPE html>');
        });

        it('should use self-closing void elements in XHTML', async () => {
            // Create document with void elements
            const pagesWithVoid: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Test',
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
                                    content: '<p>Line 1<br>Line 2</p><hr><img src="test.png">',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];
            document = new MockDocument({}, pagesWithVoid);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            const xhtml = zip.files.get('EPUB/index.xhtml') as string;
            // Void elements should be self-closing in XHTML
            expect(xhtml).toMatch(/<br\s*\/>/);
            expect(xhtml).toMatch(/<hr\s*\/>/);
            expect(xhtml).toMatch(/<img[^>]+\/>/);
        });

        it('should include page content', async () => {
            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('Welcome to the course');
        });

        it('should include made-with-eXe link by default', async () => {
            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('made-with-eXe');
        });

        it('should NOT include made-with-eXe link when addExeLink is false', async () => {
            document = new MockDocument({ addExeLink: false }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);
            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).not.toContain('made-with-eXe');
        });

        it('should include exe_powered_logo.png when addExeLink is true (default)', async () => {
            resources.fetchExeLogo = async () => Buffer.from('fake-logo-data');
            await exporter.export();

            expect(zip.files.has('EPUB/content/img/exe_powered_logo.png')).toBe(true);
        });

        it('should NOT include exe_powered_logo.png when addExeLink is false', async () => {
            document = new MockDocument({ addExeLink: false }, samplePages);
            resources.fetchExeLogo = async () => Buffer.from('fake-logo-data');
            exporter = new Epub3Exporter(document, resources, assets, zip);
            await exporter.export();

            expect(zip.files.has('EPUB/content/img/exe_powered_logo.png')).toBe(false);
        });
    });

    describe('Error Handling', () => {
        it('should handle empty pages array', async () => {
            document = new MockDocument({}, []);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            const result = await exporter.export();
            expect(result.success).toBe(true);
        });

        it('should handle export with no title', async () => {
            document = new MockDocument({ title: '' }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            const result = await exporter.export();
            expect(result.success).toBe(true);
        });

        it('should catch and return errors', async () => {
            // Create a failing zip provider
            const failingZip: ZipProvider = {
                addFile: () => {},
                hasFile: () => false,
                getFilePaths: () => [],
                generateAsync: async () => {
                    throw new Error('ZIP generation failed');
                },
                createZip: () => ({
                    addFile: () => {},
                    addFiles: () => {},
                    hasFile: () => false,
                    getFilePaths: () => [],
                    generate: async () => new Uint8Array(),
                }),
            };
            exporter = new Epub3Exporter(document, resources, assets, failingZip);

            const result = await exporter.export();
            expect(result.success).toBe(false);
            expect(result.error).toContain('ZIP generation failed');
        });
    });

    describe('Theme and Library Integration', () => {
        it('should handle theme fetch failure gracefully', async () => {
            // Override fetchTheme to throw
            resources.fetchTheme = async () => {
                throw new Error('Theme not found');
            };

            const result = await exporter.export();

            // Should still succeed
            expect(result.success).toBe(true);
        });

        it('should handle library fetch failure gracefully', async () => {
            // Override fetchBaseLibraries to throw
            resources.fetchBaseLibraries = async () => {
                throw new Error('Libraries not found');
            };

            const result = await exporter.export();

            // Should still succeed
            expect(result.success).toBe(true);
        });

        it('should include CSS files when available', async () => {
            await exporter.export();

            // Check for base CSS
            expect(zip.files.has('EPUB/content/css/base.css')).toBe(true);
        });
    });

    describe('Metadata Handling', () => {
        it('should handle metadata with special characters', async () => {
            document = new MockDocument(
                {
                    title: 'Test & Project <Special>',
                    author: 'Author "Quote"',
                },
                samplePages,
            );
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('Test &amp; Project');
            expect(packageOpf).toContain('Author');
        });

        it('should generate unique book identifier', async () => {
            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('<dc:identifier');
            expect(packageOpf).toContain('urn:uuid:');
        });

        it('should include modification date', async () => {
            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('dcterms:modified');
        });
    });

    describe('Favicon Handling', () => {
        it('should detect theme favicon.ico and use it in pages', async () => {
            // Override fetchTheme to include a favicon
            resources.fetchTheme = async (_name: string) => {
                const files = new Map<string, Buffer>();
                files.set('style.css', Buffer.from('/* theme css */'));
                files.set('style.js', Buffer.from('// theme js'));
                files.set('img/favicon.ico', Buffer.from('fake-ico-data'));
                return files;
            };

            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('<link rel="icon" type="image/x-icon" href="theme/img/favicon.ico"');
        });

        it('should detect theme favicon.png and use it in pages', async () => {
            // Override fetchTheme to include a PNG favicon
            resources.fetchTheme = async (_name: string) => {
                const files = new Map<string, Buffer>();
                files.set('style.css', Buffer.from('/* theme css */'));
                files.set('style.js', Buffer.from('// theme js'));
                files.set('img/favicon.png', Buffer.from('fake-png-data'));
                return files;
            };

            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('<link rel="icon" type="image/png" href="theme/img/favicon.png"');
        });

        it('should use default libs/favicon.ico when theme has no favicon', async () => {
            await exporter.export();

            const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
            expect(indexXhtml).toContain('<link rel="icon" type="image/x-icon" href="libs/favicon.ico"');
        });

        it('should always include libs/favicon.ico in export regardless of theme favicon', async () => {
            // Override fetchBaseLibraries to include favicon
            resources.fetchBaseLibraries = async () => {
                const files = new Map<string, Buffer>();
                files.set('jquery/jquery.min.js', Buffer.from('// jquery'));
                files.set('common.js', Buffer.from('// common'));
                files.set('favicon.ico', Buffer.from('default-favicon-data'));
                return files;
            };

            await exporter.export();

            // libs/favicon.ico should be in the ZIP
            expect(zip.files.has('EPUB/libs/favicon.ico')).toBe(true);
        });

        it('should include favicon.ico in EPUB manifest', async () => {
            // Override fetchBaseLibraries to include favicon
            resources.fetchBaseLibraries = async () => {
                const files = new Map<string, Buffer>();
                files.set('jquery/jquery.min.js', Buffer.from('// jquery'));
                files.set('common.js', Buffer.from('// common'));
                files.set('favicon.ico', Buffer.from('default-favicon-data'));
                return files;
            };

            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('libs/favicon.ico');
        });

        it('should use correct relative path for favicon in sub-pages', async () => {
            // Override fetchTheme to include a favicon
            resources.fetchTheme = async (_name: string) => {
                const files = new Map<string, Buffer>();
                files.set('style.css', Buffer.from('/* theme css */'));
                files.set('style.js', Buffer.from('// theme js'));
                files.set('img/favicon.ico', Buffer.from('fake-ico-data'));
                return files;
            };

            await exporter.export();

            // Check sub-page (chapter-1.xhtml) has correct relative path
            const chapter1Xhtml = zip.files.get('EPUB/html/chapter-1.xhtml') as string;
            expect(chapter1Xhtml).toContain('<link rel="icon" type="image/x-icon" href="../theme/img/favicon.ico"');
        });
    });

    describe('Content XML and DTD Handling', () => {
        it('should include content.xml in EPUB when document provides it', async () => {
            const sampleContentXml = '<?xml version="1.0"?><content><test>data</test></content>';
            document = new MockDocument({}, samplePages, sampleContentXml);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('EPUB/content.xml')).toBe(true);
            const contentXml = zip.files.get('EPUB/content.xml') as string;
            expect(contentXml).toContain('<test>data</test>');
        });

        it('should include content.dtd alongside content.xml', async () => {
            const sampleContentXml = '<?xml version="1.0"?><content><test>data</test></content>';
            document = new MockDocument({}, samplePages, sampleContentXml);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('EPUB/content.dtd')).toBe(true);
        });

        it('should include content.xml in EPUB manifest', async () => {
            const sampleContentXml = '<?xml version="1.0"?><content><test>data</test></content>';
            document = new MockDocument({}, samplePages, sampleContentXml);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            const packageOpf = zip.files.get('EPUB/package.opf') as string;
            expect(packageOpf).toContain('id="content-xml"');
            expect(packageOpf).toContain('href="content.xml"');
        });

        it('should NOT include content.xml when exportSource is false', async () => {
            const sampleContentXml = '<?xml version="1.0"?><content><test>data</test></content>';
            document = new MockDocument({ exportSource: false }, samplePages, sampleContentXml);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('EPUB/content.xml')).toBe(false);
            expect(zip.files.has('EPUB/content.dtd')).toBe(false);
        });

        it('should include content.xml when exportSource is true', async () => {
            const sampleContentXml = '<?xml version="1.0"?><content><test>data</test></content>';
            document = new MockDocument({ exportSource: true }, samplePages, sampleContentXml);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            await exporter.export();

            expect(zip.files.has('EPUB/content.xml')).toBe(true);
            expect(zip.files.has('EPUB/content.dtd')).toBe(true);
        });

        it('should not fail when getContentXml returns null', async () => {
            // Default MockDocument with null contentXml
            const result = await exporter.export();

            expect(result.success).toBe(true);
            // content.xml should not be in the archive when not provided
            expect(zip.files.has('EPUB/content.xml')).toBe(false);
        });
    });
});

describe('Library Transformations', () => {
    let document: MockDocument;
    let resources: MockResourceProvider;
    let assets: MockAssetProvider;
    let zip: MockZipProvider;
    let exporter: Epub3Exporter;

    beforeEach(() => {
        document = new MockDocument({}, samplePages);
        resources = new MockResourceProvider();
        assets = new MockAssetProvider();
        zip = new MockZipProvider();
        exporter = new Epub3Exporter(document, resources, assets, zip);
    });

    it('should patch exe_effects.js for EPUB export', async () => {
        const originalJs = `
function test() {
var k = "exe";
$("." + k + "-accordion").each(function (i) {
    // HTML generation
    h2.eq(y).wrap('<a class="fx-accordion-title" href="#' + id + '" id="' + id + '-trigger"></a>');

    // Click handler
    var currentAttrValue = $(this).attr('href');

    // IE7 retrieves link#hash instead of #hash
    currentAttrValue = currentAttrValue.split("#");
    currentAttrValue = "#" + currentAttrValue[1];
    // / IE7
    
    // more code
});
}`;
        // Setup page with accordion to trigger library detection
        const pageWithAccordion: ExportPage[] = [
            {
                id: 'p1',
                title: 'T',
                parentId: null,
                order: 0,
                blocks: [
                    {
                        id: 'b1',
                        name: 'd',
                        order: 0,
                        components: [
                            {
                                id: 'c1',
                                type: 'text',
                                order: 0,
                                content: '<div class="exe-accordion">test</div>',
                                properties: {},
                            },
                        ],
                    },
                ],
            },
        ];

        document = new MockDocument({}, pageWithAccordion);
        exporter = new Epub3Exporter(document, resources, assets, zip);

        // Mock library fetch to return our sample JS
        resources.fetchLibraryFiles = async files => {
            const result = new Map<string, Buffer>();
            // The exporter might request full paths, but we just need to ensuring we provide the file
            // when requested. The key in the map should match what the exporter expects.
            result.set('exe_effects/exe_effects.js', Buffer.from(originalJs));
            return result;
        };

        // Also override fetchBaseLibraries just in case
        resources.fetchBaseLibraries = async () => {
            return new Map();
        };

        await exporter.export();

        // Check if file exists in ZIP
        const zipPath = 'EPUB/libs/exe_effects/exe_effects.js';
        expect(zip.files.has(zipPath)).toBe(true);

        const content = zip.files.get(zipPath);
        const contentStr = typeof content === 'string' ? content : new TextDecoder().decode(content as Buffer);

        // Verify transformations
        // 1. Click handler patch
        expect(contentStr).not.toContain("$(this).attr('href')");
        expect(contentStr).toContain('var targetId = this.id.replace("-trigger", "").replace(/_/g, "-");');

        // 2. Link generation patch (javascript:void(0))
        expect(contentStr).not.toContain('href="#\' + id + \'"');
        expect(contentStr).toContain('href="javascript:void(0)"');
    });
});

describe('Icon Resolution via setThemeIconFiles', () => {
    let document: MockDocument;
    let resources: MockResourceProvider;
    let assets: MockAssetProvider;
    let zip: MockZipProvider;
    let exporter: Epub3Exporter;

    beforeEach(() => {
        resources = new MockResourceProvider();
        assets = new MockAssetProvider();
        zip = new MockZipProvider();
    });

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

        document = new MockDocument({}, pagesWithIcon);

        resources.fetchTheme = async (_name: string) => {
            const files = new Map<string, Buffer>();
            files.set('style.css', Buffer.from('/* theme css */'));
            files.set('icons/activity.svg', Buffer.from('<svg></svg>'));
            return files;
        };

        exporter = new Epub3Exporter(document, resources, assets, zip);
        await exporter.export();

        const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
        expect(indexXhtml).toContain('theme/icons/activity.svg');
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
        exporter = new Epub3Exporter(document, resources, assets, zip);
        await exporter.export();

        const indexXhtml = zip.files.get('EPUB/index.xhtml') as string;
        expect(indexXhtml).toContain('theme/icons/activity.png');
    });
});

describe('htmlToXhtml conversion (H11 corruption fixes)', () => {
    let resources: MockResourceProvider;
    let assets: MockAssetProvider;
    let zip: MockZipProvider;

    // Build a single-page project whose first-page content is fully controlled by the test.
    function buildExporter(content: string): Epub3Exporter {
        const pages: ExportPage[] = [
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
                                content,
                                properties: {},
                            },
                        ],
                    },
                ],
            },
            // Second page so that "chapter-1.html" is a real internal target the exporter generated.
            {
                id: 'page-2',
                title: 'Chapter 1',
                parentId: null,
                order: 1,
                blocks: [],
            },
        ];
        const document = new MockDocument({}, pages);
        return new Epub3Exporter(document, resources, assets, zip);
    }

    beforeEach(() => {
        resources = new MockResourceProvider();
        assets = new MockAssetProvider();
        zip = new MockZipProvider();
    });

    it('(a) leaves external .html links unchanged', async () => {
        const exporter = buildExporter('<p>See <a href="https://example.com/page.html">the page</a>.</p>');
        await exporter.export();

        const xhtml = zip.files.get('EPUB/index.xhtml') as string;
        expect(xhtml).toContain('href="https://example.com/page.html"');
        expect(xhtml).not.toContain('https://example.com/page.xhtml');
    });

    it('(a2) leaves external http and protocol-relative .html links unchanged', async () => {
        const exporter = buildExporter(
            '<p><a href="http://other.org/doc.html">a</a> <a href="//cdn.example/lib.html">b</a></p>',
        );
        await exporter.export();

        const xhtml = zip.files.get('EPUB/index.xhtml') as string;
        expect(xhtml).toContain('href="http://other.org/doc.html"');
        // Protocol-relative URLs have no path scheme but their basename is not an internal page.
        expect(xhtml).toContain('href="//cdn.example/lib.html"');
    });

    it('(b) does not mangle the literal text ".html" in prose', async () => {
        const exporter = buildExporter(
            '<p>To save your work, export it as an .html file or open page.html in a browser.</p>',
        );
        await exporter.export();

        const xhtml = zip.files.get('EPUB/index.xhtml') as string;
        expect(xhtml).toContain('export it as an .html file or open page.html in a browser');
        expect(xhtml).not.toContain('.xhtml file');
        expect(xhtml).not.toContain('page.xhtml in a browser');
    });

    it('(c) rewrites internal page links from .html to .xhtml', async () => {
        const exporter = buildExporter(
            '<p><a href="html/chapter-1.html">Chapter 1</a> and <a href="html/chapter-1.html#section">deep</a></p>',
        );
        await exporter.export();

        const xhtml = zip.files.get('EPUB/index.xhtml') as string;
        expect(xhtml).toContain('href="html/chapter-1.xhtml"');
        expect(xhtml).toContain('href="html/chapter-1.xhtml#section"');
        expect(xhtml).not.toContain('chapter-1.html');
    });

    it('(d) self-closes void elements without corrupting attributes containing ">"', async () => {
        const exporter = buildExporter(
            '<p>Line 1<br>Line 2</p>' +
                '<hr>' +
                '<img src="test.png" alt="An arrow -> pointer" title="a > b">' +
                '<input type="text" value="x > y">',
        );
        await exporter.export();

        const xhtml = zip.files.get('EPUB/index.xhtml') as string;

        // Void elements are self-closed.
        expect(xhtml).toMatch(/<br\s*\/>/);
        expect(xhtml).toMatch(/<hr\s*\/>/);
        expect(xhtml).toMatch(/<img[^>]*\/>/);
        expect(xhtml).toMatch(/<input[^>]*\/>/);

        // The ">" inside attribute values is escaped, not treated as the tag end.
        expect(xhtml).toContain('alt="An arrow -&gt; pointer"');
        expect(xhtml).toContain('title="a &gt; b"');
        expect(xhtml).toContain('value="x &gt; y"');

        // No mangled fragments leaked into the document body.
        expect(xhtml).not.toContain('pointer"&gt;');
    });

    it('(d2) preserves script and style contents without escaping comparison operators', async () => {
        const exporter = buildExporter(
            '<div class="x">content</div>' +
                '<script>if (a < b && c > d) { run(); }</script>' +
                '<style>.foo > .bar { color: red; }</style>',
        );
        await exporter.export();

        const xhtml = zip.files.get('EPUB/index.xhtml') as string;
        expect(xhtml).toContain('if (a < b && c > d) { run(); }');
        expect(xhtml).toContain('.foo > .bar { color: red; }');
    });

    it('produces well-formed XHTML parseable as XML', async () => {
        const exporter = buildExporter(
            '<p>Mixed <br>content<img src="x.png" alt="y > z"></p>' +
                '<a href="https://example.com/page.html">ext</a>' +
                '<a href="html/chapter-1.html">int</a>',
        );
        await exporter.export();

        const xhtml = zip.files.get('EPUB/index.xhtml') as string;

        // Re-parse the generated document strictly as XML; a fatalError would throw.
        let parseError: string | null = null;
        const doc = new XmldomDOMParser({
            onError: (level: string, message: string) => {
                if (level === 'fatalError') {
                    parseError = message;
                }
            },
        }).parseFromString(xhtml, 'text/xml');

        expect(parseError).toBeNull();
        expect(doc.getElementsByTagName('html').length).toBe(1);
    });
});

describe('Epub3Exporter export pipeline: pre-rendering, fallbacks and optional resources', () => {
    let document: MockDocument;
    let resources: MockResourceProvider;
    let assets: MockAssetProvider;
    let zip: MockZipProvider;
    let exporter: Epub3Exporter;
    let warnSpy: ReturnType<typeof spyOn>;
    let logSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
        document = new MockDocument({}, samplePages);
        resources = new MockResourceProvider();
        assets = new MockAssetProvider();
        zip = new MockZipProvider();
        exporter = new Epub3Exporter(document, resources, assets, zip);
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

    const opf = (): string => text('EPUB/package.opf');

    const manifestItem = (href: string): string | undefined =>
        opf()
            .split('\n')
            .find(line => line.includes(`href="${href}"`));

    const warnings = (): string[] => (warnSpy.mock.calls as unknown[][]).map(call => String(call[0]));

    type CssAccess = { getPreRenderedLatexCss(): string; getPreRenderedMermaidCss(): string };
    const latexCss = (): string => (exporter as unknown as CssAccess).getPreRenderedLatexCss();
    const mermaidCss = (): string => (exporter as unknown as CssAccess).getPreRenderedMermaidCss();

    describe('LaTeX and Mermaid pre-rendering', () => {
        it('uses the pre-rendered XHTML of every hook and appends both pre-render stylesheets', async () => {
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
            for (const page of ['EPUB/index.xhtml', 'EPUB/html/chapter-1.xhtml']) {
                const xhtml = text(page);
                expect(xhtml).toContain('<i>datagame</i>');
                expect(xhtml).toContain('<i>latex</i>');
                expect(xhtml).toContain('<i>mermaid</i>');
            }
            const baseCss = text('EPUB/content/css/base.css');
            expect(baseCss.startsWith('/* base css */\n')).toBe(true);
            expect(baseCss).toContain('/* EPUB3 Specific Styles */');
            expect(baseCss).toContain(latexCss());
            expect(baseCss.endsWith(mermaidCss())).toBe(true);
            expect(baseCss).toContain('.exe-mermaid-rendered svg { max-width: 100%; height: auto; }');
        });

        it('keeps the original XHTML and stylesheet when the hooks render nothing', async () => {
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
            expect(text('EPUB/index.xhtml')).not.toContain('<!--ignored-->');
            const baseCss = text('EPUB/content/css/base.css');
            expect(baseCss).not.toContain('.exe-mermaid-rendered');
            expect(baseCss).not.toContain(latexCss());
        });

        it('marks LaTeX as rendered when only the DataGame hook renders something', async () => {
            await exporter.export({
                preRenderDataGameLatex: async html => ({ html, count: 3 }),
            });

            const baseCss = text('EPUB/content/css/base.css');
            expect(baseCss).toContain(latexCss());
            expect(baseCss).not.toContain('.exe-mermaid-rendered');
        });

        it('skips the LaTeX hooks entirely when MathJax is bundled, but still runs Mermaid', async () => {
            document = new MockDocument({ addMathJax: true }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);
            const latexCalls: string[] = [];
            let mermaidCalls = 0;

            const result = await exporter.export({
                preRenderDataGameLatex: async html => {
                    latexCalls.push('datagame');
                    return { html, count: 1 };
                },
                preRenderLatex: async html => {
                    latexCalls.push('latex');
                    return { html, hasLatex: true, latexRendered: true, count: 1 };
                },
                preRenderMermaid: async html => {
                    mermaidCalls++;
                    return { html, hasMermaid: false, mermaidRendered: false, count: 0 };
                },
            });

            expect(result.success).toBe(true);
            expect(latexCalls).toEqual([]);
            expect(mermaidCalls).toBe(samplePages.length);
            expect(text('EPUB/content/css/base.css')).not.toContain(latexCss());
        });

        it('silently keeps exporting when any pre-render hook throws', async () => {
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
            expect(text('EPUB/index.xhtml')).toContain('Welcome to the course.');
            const baseCss = text('EPUB/content/css/base.css');
            expect(baseCss).not.toContain('.exe-mermaid-rendered');
            expect(baseCss).not.toContain(latexCss());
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

        it('accepts base.css delivered as a string', async () => {
            resources.fetchContentCss = async () =>
                new Map([['content/css/base.css', '/* string base */' as unknown as Uint8Array]]);

            await exporter.export();

            expect(text('EPUB/content/css/base.css').startsWith('/* string base */\n')).toBe(true);
        });

        it('writes a fallback theme stylesheet and manifest entry when the theme cannot be fetched', async () => {
            resources.fetchTheme = async () => {
                throw new Error('theme missing');
            };

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(text('EPUB/theme/style.css').length).toBeGreaterThan(0);
            expect(manifestItem('theme/style.css')).toContain('id="theme-css"');
            expect(manifestItem('theme/style.css')).toContain('media-type="text/css"');
            // Pages still link the default theme files.
            expect(text('EPUB/index.xhtml')).toContain('theme/style.css');
            expect(warnings()).toContain('[Epub3Exporter] Failed to fetch theme: base');
        });

        it('adds the eXe logo to the package and manifest when available', async () => {
            resources.fetchExeLogo = async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

            await exporter.export();

            expect(zip.files.get('EPUB/content/img/exe_powered_logo.png')).toEqual(
                new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
            );
            expect(manifestItem('content/img/exe_powered_logo.png')).toContain('media-type="image/png"');
        });

        it('exports without the logo when fetching it throws', async () => {
            resources.fetchExeLogo = async () => {
                throw new Error('logo offline');
            };

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.files.has('EPUB/content/img/exe_powered_logo.png')).toBe(false);
            expect(manifestItem('content/img/exe_powered_logo.png')).toBeUndefined();
        });

        it('falls back to the base libraries (and transforms them) when the library fetch fails', async () => {
            resources.fetchLibraryFiles = async () => {
                throw new Error('library fetch failed');
            };
            resources.fetchBaseLibraries = async () =>
                new Map<string, Uint8Array>([
                    ['jquery/jquery.min.js', Buffer.from('// jquery')],
                    ['abcjs/exe_abc_music.js', Buffer.from('var CursorControl = 1;')],
                    ['libs.dat', Buffer.from('data')],
                ]);

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(text('EPUB/libs/jquery/jquery.min.js')).toBe('// jquery');
            expect(text('EPUB/libs/abcjs/exe_abc_music.js')).toContain('window.__exeABCmusicLoaded = true;');
            expect(manifestItem('libs/jquery/jquery.min.js')).toContain('media-type="application/javascript"');
            expect(manifestItem('libs/libs.dat')).toContain('media-type="application/octet-stream"');
            // The guaranteed base-library pass must not register the same files twice.
            expect(opf().match(/href="libs\/jquery\/jquery\.min\.js"/g)).toHaveLength(1);
        });

        it('continues without any libraries when both library fetches fail', async () => {
            resources.fetchLibraryFiles = async () => {
                throw new Error('library fetch failed');
            };
            resources.fetchBaseLibraries = async () => {
                throw new Error('no base libs');
            };

            const result = await exporter.export();

            expect(result.success).toBe(true);
            const libs = zip.getFilePaths().filter(p => p.startsWith('EPUB/libs/'));
            expect(libs.sort()).toEqual(['EPUB/libs/common_i18n.js', 'EPUB/libs/exe_epub_guards.js']);
            expect(text('EPUB/libs/exe_epub_guards.js')).toContain('window.__exeEpubGuardsLoaded = true;');
        });

        it('bundles iDevice resources except HTML templates and test files', async () => {
            const requested: string[] = [];
            resources.fetchIdeviceResources = async type => {
                requested.push(type);
                return new Map<string, Uint8Array>([
                    ['text.js', Buffer.from('// runtime')],
                    ['text.css', Buffer.from('/* css */')],
                    ['template.html', Buffer.from('<div>{scorm}</div>')],
                    ['text.test.js', Buffer.from('// test')],
                    ['text.spec.js', Buffer.from('// spec')],
                ]);
            };

            await exporter.export();

            expect(requested.length).toBeGreaterThan(0);
            const type = requested[0];
            expect(text(`EPUB/idevices/${type}/text.js`)).toBe('// runtime');
            expect(manifestItem(`idevices/${type}/text.css`)).toContain('media-type="text/css"');
            const ideviceFiles = zip.getFilePaths().filter(p => p.startsWith('EPUB/idevices/'));
            expect(ideviceFiles.some(p => p.endsWith('.html'))).toBe(false);
            expect(ideviceFiles.some(p => p.endsWith('.test.js') || p.endsWith('.spec.js'))).toBe(false);
        });

        it('keeps exporting when an iDevice has no extra resources', async () => {
            resources.fetchIdeviceResources = async () => {
                throw new Error('no resources');
            };

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.getFilePaths().some(p => p.startsWith('EPUB/idevices/'))).toBe(false);
        });

        it('keeps exporting without content.xml when reading it throws', async () => {
            const failingDocument = new MockDocument({}, samplePages);
            failingDocument.getContentXml = async () => {
                throw new Error('content.xml broken');
            };
            exporter = new Epub3Exporter(failingDocument, resources, assets, zip);

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.files.has('EPUB/content.xml')).toBe(false);
            expect(manifestItem('content.xml')).toBeUndefined();
        });

        it('omits content.xml when the document cannot provide one', async () => {
            const plainDocument: ExportDocument = {
                getMetadata: () => ({ title: 'Plain', author: 'A', language: 'en', theme: 'base' }) as ExportMetadata,
                getNavigation: () => samplePages,
            };
            exporter = new Epub3Exporter(plainDocument, resources, assets, zip);

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.files.has('EPUB/content.xml')).toBe(false);
            expect(opf()).toContain('<dc:title>Plain</dc:title>');
        });
    });

    describe('global fonts', () => {
        it('bundles the font files, injects the font CSS and adds the font body class', async () => {
            document = new MockDocument({ globalFont: 'opendyslexic' }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);
            const requested: string[] = [];
            resources.fetchGlobalFontFiles = async name => {
                requested.push(name);
                return new Map<string, Uint8Array>([
                    ['fonts/global/opendyslexic/OpenDyslexic-Regular.woff', Buffer.from('woff')],
                    ['fonts/global/opendyslexic/LICENSE.txt', Buffer.from('OFL')],
                ]);
            };

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(requested).toEqual(['opendyslexic']);
            expect(text('EPUB/fonts/global/opendyslexic/OpenDyslexic-Regular.woff')).toBe('woff');
            expect(manifestItem('fonts/global/opendyslexic/OpenDyslexic-Regular.woff')).toContain(
                'media-type="font/woff"',
            );
            expect(manifestItem('fonts/global/opendyslexic/LICENSE.txt')).toContain(
                'media-type="application/octet-stream"',
            );

            const index = text('EPUB/index.xhtml');
            const subPage = text('EPUB/html/chapter-1.xhtml');
            expect(index).toContain('exe-global-font-opendyslexic');
            expect(index).toContain('fonts/global/opendyslexic/');
            expect(index).not.toContain('../fonts/global/opendyslexic/');
            expect(subPage).toContain('../fonts/global/opendyslexic/');
        });

        it('still applies the body class when the font is unknown and has no files', async () => {
            document = new MockDocument({ globalFont: 'no-such-font' }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(text('EPUB/index.xhtml')).toContain('exe-global-font-no-such-font');
            expect(zip.getFilePaths().some(p => p.startsWith('EPUB/fonts/'))).toBe(false);
        });

        it('ignores font fetch failures', async () => {
            document = new MockDocument({ globalFont: 'andika' }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);
            resources.fetchGlobalFontFiles = async () => {
                throw new Error('font server down');
            };

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.getFilePaths().some(p => p.startsWith('EPUB/fonts/'))).toBe(false);
            expect(text('EPUB/index.xhtml')).toContain('exe-global-font-andika');
        });

        it('does not request font files for the default font', async () => {
            document = new MockDocument({ globalFont: 'default' }, samplePages);
            exporter = new Epub3Exporter(document, resources, assets, zip);
            let calls = 0;
            resources.fetchGlobalFontFiles = async () => {
                calls++;
                return null;
            };

            await exporter.export();

            expect(calls).toBe(0);
            expect(text('EPUB/index.xhtml')).not.toContain('exe-global-font-');
        });
    });

    describe('project assets', () => {
        const asset = (id: string, filename: string, mime: string): ExportAsset => ({
            id,
            filename,
            originalPath: filename,
            mime,
            data: new Uint8Array([1, 2, 3]),
        });

        it('stores assets under content/resources with a manifest entry and MIME fallback', async () => {
            const provider = {
                getAsset: async () => null,
                getProjectAssets: async () => [],
                getAllAssets: async () => [
                    asset('a1', 'photo.png', 'image/png'),
                    asset('a2', 'notes.xyz', 'application/x-custom'),
                ],
            } as unknown as AssetProvider;
            exporter = new Epub3Exporter(document, resources, provider, zip);

            await exporter.export();

            expect(zip.files.get('EPUB/content/resources/photo.png')).toEqual(new Uint8Array([1, 2, 3]));
            expect(manifestItem('content/resources/photo.png')).toContain('media-type="image/png"');
            expect(manifestItem('content/resources/notes.xyz')).toContain('media-type="application/x-custom"');
        });

        it('skips streamed assets that have no export path', async () => {
            const provider = {
                getAsset: async () => null,
                getProjectAssets: async () => [],
                getAllAssets: async () => [],
                listAssetMetadata: async () => [{ id: 'known', filename: 'known.png', mime: 'image/png' }],
                forEachAsset: async (cb: (a: ExportAsset) => Promise<void>) => {
                    await cb(asset('known', 'known.png', 'image/png'));
                    await cb(asset('orphan', 'orphan.png', 'image/png'));
                    return 2;
                },
            } as unknown as AssetProvider;
            exporter = new Epub3Exporter(document, resources, provider, zip);

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.files.has('EPUB/content/resources/known.png')).toBe(true);
            expect(zip.getFilePaths().some(p => p.includes('orphan'))).toBe(false);
            expect(opf()).not.toContain('orphan');
        });

        it('logs and continues when iterating the assets fails', async () => {
            const provider = {
                getAsset: async () => null,
                getProjectAssets: async () => [],
                getAllAssets: async () => [],
                forEachAsset: async () => {
                    throw new Error('asset store offline');
                },
            } as unknown as AssetProvider;
            exporter = new Epub3Exporter(document, resources, provider, zip);

            const result = await exporter.export();

            expect(result.success).toBe(true);
            expect(zip.files.has('EPUB/package.opf')).toBe(true);
            expect(warnings()).toContain('[Epub3Exporter] Failed to add assets:');
        });
    });

    describe('manifest identifiers', () => {
        it('disambiguates theme files whose sanitized ids collide', async () => {
            resources.fetchTheme = async () =>
                new Map<string, Uint8Array>([
                    ['a.css', Buffer.from('/* 1 */')],
                    ['a+css', Buffer.from('/* 2 */')],
                    ['a-css', Buffer.from('/* 3 */')],
                ]);

            await exporter.export();

            expect(manifestItem('theme/a.css')).toContain('id="theme-a-css"');
            expect(manifestItem('theme/a+css')).toContain('id="theme-a-css-1"');
            expect(manifestItem('theme/a-css')).toContain('id="theme-a-css-2"');
            const ids = [...opf().matchAll(/<item id="([^"]+)"/g)].map(m => m[1]);
            expect(new Set(ids).size).toBe(ids.length);
        });
    });

    describe('navigation and XHTML conversion internals', () => {
        type Internals = {
            generateNavXhtml(pages: ExportPage[], meta: ExportMetadata, map?: Map<string, string>): string;
            htmlToXhtml(html: string, lang: string, targets?: Set<string>): string;
            pageRenderer: { render: (...args: unknown[]) => string };
        };
        const internals = (): Internals => exporter as unknown as Internals;

        it('derives nav filenames from page titles when no filename map is given', () => {
            const nav = internals().generateNavXhtml(samplePages, { title: 'Book', language: 'es' } as ExportMetadata);

            expect(nav).toContain('<a href="index.xhtml">Introduction</a>');
            expect(nav).toContain('<a href="html/chapter-1.xhtml">Chapter 1</a>');
            expect(nav).toContain('xml:lang="es"');
            expect(nav).toContain('<h1>Book</h1>');
        });

        it('adds the XML declaration, DOCTYPE and XHTML namespace when the rendered page lacks them', () => {
            const xhtml = internals().htmlToXhtml(
                '<html lang="fr" xml:lang="fr"><head><title>T</title></head><body><p>x<br>y</p></body></html>',
                'de',
            );

            expect(xhtml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
            expect(xhtml).toContain('<!DOCTYPE html>');
            expect(xhtml).toContain('xmlns="http://www.w3.org/1999/xhtml"');
            expect(xhtml).toContain('lang="de"');
            expect(xhtml).not.toContain('lang="fr"');
            expect(xhtml).toContain('<br/>');
        });

        it('falls back to regex conversion for unrecoverable markup, scoping link rewrites to internal pages', async () => {
            const renderer = internals().pageRenderer;
            const original = renderer.render.bind(renderer);
            const renderSpy = spyOn(renderer, 'render').mockImplementation((...args: unknown[]) =>
                original(...args).replace(
                    '</body>',
                    '<p class="a" class="b">dup</p>' +
                        '<img src="pic.png" alt="a > b">' +
                        '<br/>' +
                        '<a href="html/chapter-1.html?x=1#top">internal</a>' +
                        "<a href='https://example.com/chapter-1.html'>external</a>" +
                        '<a href="notes.html">not a page</a>' +
                        '<span style="">empty</span>' +
                        '</body>',
                ),
            );

            try {
                const result = await exporter.export();

                expect(result.success).toBe(true);
                const xhtml = text('EPUB/index.xhtml');
                // Fallback path: the duplicate attribute survives (DOM parsing would have failed on it).
                expect(xhtml).toContain('<p class="a" class="b">dup</p>');
                expect(xhtml).toContain('<img src="pic.png" alt="a > b" />');
                expect(xhtml).toContain('<br />');
                expect(xhtml).toContain('href="html/chapter-1.xhtml?x=1#top"');
                expect(xhtml).toContain("href='https://example.com/chapter-1.html'");
                expect(xhtml).toContain('href="notes.html"');
                expect(xhtml).toContain('<span>empty</span>');
            } finally {
                renderSpy.mockRestore();
            }
        });
    });

    describe('library transformations for EPUB readers', () => {
        const UMD =
            '!function(e,t){"object"==typeof exports&&"object"==typeof module?module.exports=t():"function"==typeof define&&define.amd?define([],t):"object"==typeof exports?exports.abcjs=t():e.ABCJS=t()}';

        const exportWithLibs = async (libs: Array<[string, string | Uint8Array]>): Promise<void> => {
            resources.fetchLibraryFiles = async () => new Map(libs as Array<[string, Uint8Array]>);
            resources.fetchBaseLibraries = async () => new Map();
            const result = await exporter.export();
            expect(result.success).toBe(true);
        };

        it('forces the window.ABCJS binding in abcjs (binary and string input)', async () => {
            await exportWithLibs([
                ['abcjs/abcjs-basic-min.js', Buffer.from(`${UMD}(this,(function(){return 1}));`)],
                ['other\\abcjs-basic-min.js', `${UMD}(this,(function(){return 2}));`],
            ]);

            const binary = zip.files.get('EPUB/libs/abcjs/abcjs-basic-min.js');
            expect(binary).toBeInstanceOf(Uint8Array);
            expect(new TextDecoder().decode(binary as Uint8Array)).toBe(
                '// EPUB-safe version - forced window.ABCJS binding\n!function(e,t){window.ABCJS=t()}(this,(function(){return 1}));',
            );
            const str = zip.files.get('EPUB/libs/other\\abcjs-basic-min.js');
            expect(typeof str).toBe('string');
            expect(str).toContain('!function(e,t){window.ABCJS=t()}(this,(function(){return 2}));');
        });

        it('appends a safety binding to abcjs builds with an unexpected wrapper', async () => {
            await exportWithLibs([['abcjs/abcjs-basic-min.js', 'var ABCJS = {};']]);

            const code = zip.files.get('EPUB/libs/abcjs/abcjs-basic-min.js') as string;
            expect(code.startsWith('// EPUB-safe version - fallback binding\nvar ABCJS = {};\n')).toBe(true);
            expect(code).toContain('window.ABCJS=ABCJS;');
        });

        it('wraps exe_abc_music.js in a re-execution guard and enriches its error log', async () => {
            await exportWithLibs([
                ['abcjs/exe_abc_music.js', Buffer.from('class CursorControl {}\nconsole.warn("Error loading abcjs");')],
                ['legacy/exe_abc_music.js', 'class CursorControl {}'],
            ]);

            const binary = zip.files.get('EPUB/libs/abcjs/exe_abc_music.js');
            expect(binary).toBeInstanceOf(Uint8Array);
            const code = new TextDecoder().decode(binary as Uint8Array);
            expect(code).toContain("if (typeof window.__exeABCmusicLoaded !== 'undefined') {");
            expect(code).toContain('class CursorControl {}');
            expect(code).toContain('console.warn("Error loading abcjs", error);');
            const str = zip.files.get('EPUB/libs/legacy/exe_abc_music.js');
            expect(typeof str).toBe('string');
            expect(str).toContain('window.__exeABCmusicLoaded = true;');
        });

        it('patches the exact exe_effects.js accordion handler and link generation', async () => {
            const original = `h.wrap('<a href="#' + id + '" id="x">');
        var currentAttrValue = $(this).attr('href');

        // IE7 retrieves link#hash instead of #hash
        currentAttrValue = currentAttrValue.split("#");
        currentAttrValue = "#" + currentAttrValue[1];
        // / IE7
        rest();`;
            await exportWithLibs([['exe_effects/exe_effects.js', original]]);

            const code = zip.files.get('EPUB/libs/exe_effects/exe_effects.js') as string;
            expect(typeof code).toBe('string');
            expect(code).toContain('// EPUB PATCH: Deduce target from ID because href might be void');
            expect(code).not.toContain('IE7 retrieves');
            expect(code).toContain('href="javascript:void(0)"');
            expect(code).toContain('rest();');
            expect(warnings().filter(w => w.includes('exe_effects.js'))).toEqual([]);
        });

        it('replaces only the initialisation line when the IE7 block is missing', async () => {
            await exportWithLibs([
                ['exe_effects/exe_effects.js', Buffer.from("var currentAttrValue = $(this).attr('href');\nnext();")],
            ]);

            const code = new TextDecoder().decode(zip.files.get('EPUB/libs/exe_effects/exe_effects.js') as Uint8Array);
            expect(code).toContain(
                'var currentAttrValue = "#" + this.id.replace("-trigger", "").replace(/_/g, "-"); /* EPUB PATCH */',
            );
            expect(code).toContain("/* Original: var currentAttrValue = $(this).attr('href'); */");
            expect(code).toContain('next();');
            expect(warnings()).toContain('[Epub3Exporter] Could not find exe_effects.js link generation to patch');
        });

        it('leaves an unrecognised exe_effects.js untouched and warns about both patches', async () => {
            await exportWithLibs([
                ['exe_effects/exe_effects.js', 'function unrelated() {}'],
                ['other/plain.js', 'function plain() {}'],
            ]);

            expect(zip.files.get('EPUB/libs/exe_effects/exe_effects.js')).toBe('function unrelated() {}');
            expect(zip.files.get('EPUB/libs/other/plain.js')).toBe('function plain() {}');
            expect(warnings()).toContain('[Epub3Exporter] Could not find exe_effects.js click handler to patch');
            expect(warnings()).toContain('[Epub3Exporter] Could not find exe_effects.js link generation to patch');
        });
    });
});
