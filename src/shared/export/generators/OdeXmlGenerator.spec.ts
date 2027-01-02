/**
 * OdeXmlGenerator tests
 */

import { describe, it, expect } from 'bun:test';
import {
    generateOdeXml,
    generateOdeId,
    escapeXml,
    escapeCdata,
    transformAssetUrlsForXml,
    normalizeExeVersion,
} from './OdeXmlGenerator';
import type { ExportMetadata, ExportPage } from '../interfaces';

/**
 * Metadata with only the fields a test sets: the generator fills the rest with its defaults,
 * which is what many of these tests check.
 */
function partialMeta(meta: Partial<ExportMetadata>): ExportMetadata {
    return meta as ExportMetadata;
}

describe('OdeXmlGenerator', () => {
    describe('generateOdeXml', () => {
        it('should generate valid ODE XML with DOCTYPE declaration', () => {
            const meta: ExportMetadata = {
                title: 'Test Project',
                author: 'Test Author',
                language: 'en',
                theme: 'base',
            };
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
            expect(xml).toContain('<!DOCTYPE ode SYSTEM "content.dtd">');
            expect(xml).toContain('<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">');
            expect(xml).toContain('</ode>');
        });

        it('should include userPreferences section with theme', () => {
            const meta = partialMeta({
                title: 'Test',
                theme: 'blue',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<userPreferences>');
            expect(xml).toContain('<key>theme</key>');
            expect(xml).toContain('<value>blue</value>');
            expect(xml).toContain('</userPreferences>');
        });

        it('should include odeResources section with IDs and version', () => {
            const meta = partialMeta({
                title: 'Test',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odeResources>');
            expect(xml).toContain('<key>odeId</key>');
            expect(xml).toContain('<key>odeVersionId</key>');
            expect(xml).toContain('<key>exe_version</key>');
            expect(xml).toContain('</odeResources>');
        });

        it('should write exe_version from meta.exelearningVersion', () => {
            const meta = partialMeta({
                title: 'Test',
                exelearningVersion: '4.0.0',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toMatch(/<key>exe_version<\/key>\s*<value>4\.0\.0<\/value>/);
            expect(xml).not.toContain('<value>3.0</value>');
        });

        it('should strip the leading v prefix from exelearningVersion', () => {
            const meta = partialMeta({
                title: 'Test',
                exelearningVersion: 'v4.0.0-rc3',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toMatch(/<key>exe_version<\/key>\s*<value>4\.0\.0-rc3<\/value>/);
        });

        it('should write empty exe_version when exelearningVersion is missing', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toMatch(/<key>exe_version<\/key>\s*<value><\/value>/);
            expect(xml).not.toContain('<value>3.0</value>');
        });

        it('should include odeProperties section with metadata', () => {
            const meta = partialMeta({
                title: 'My Title',
                subtitle: 'My Subtitle',
                author: 'John Doe',
                language: 'es',
                description: 'A description',
                license: 'CC-BY-SA',
                keywords: 'test, project',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odeProperties>');
            expect(xml).toContain('<key>pp_title</key>');
            expect(xml).toContain('<value>My Title</value>');
            expect(xml).toContain('<key>pp_subtitle</key>');
            expect(xml).toContain('<value>My Subtitle</value>');
            expect(xml).toContain('<key>pp_author</key>');
            expect(xml).toContain('<value>John Doe</value>');
            expect(xml).toContain('<key>pp_lang</key>');
            expect(xml).toContain('<value>es</value>');
            expect(xml).toContain('</odeProperties>');
        });

        it('does not duplicate the screenshot data URL in content.xml', () => {
            const xml = generateOdeXml(
                partialMeta({ title: 'T', screenshot: 'data:image/png;base64,iVBORw0KGgo=' }),
                [],
            );
            expect(xml).not.toContain('pp_screenshot');
            expect(xml).not.toContain('data:image/png');
        });

        it('should save the every-activity pass rule so it survives a reopen', () => {
            const xml = generateOdeXml(partialMeta({ title: 'T', passScoreEveryActivity: true }), []);

            expect(xml).toContain(`<odeProperty>
    <key>pp_passScoreEveryActivity</key>
    <value>true</value>
  </odeProperty>`);
        });

        it('should include empty odeNavStructures for no pages', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odeNavStructures>');
            expect(xml).toContain('</odeNavStructures>');
            // Should not contain any odeNavStructure elements
            expect(xml).not.toContain('<odeNavStructure>');
        });

        it('should generate odeNavStructure for each page', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [],
                },
                {
                    id: 'page-2',
                    title: 'Page 2',
                    parentId: null,
                    order: 1,
                    blocks: [],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odeNavStructures>');
            expect(xml).toContain('<odeNavStructure>');
            expect(xml).toContain('<odePageId>page-1</odePageId>');
            expect(xml).toContain('<pageName>Page 1</pageName>');
            expect(xml).toContain('<odePageId>page-2</odePageId>');
            expect(xml).toContain('<pageName>Page 2</pageName>');
        });

        it('should include page-level properties in odeNavStructureProperties', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [],
                    properties: {
                        visibility: true,
                        highlight: false,
                        customProp: 'custom-value',
                    },
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odeNavStructureProperties>');
            expect(xml).toContain('<key>titlePage</key>');
            expect(xml).toContain('<key>visibility</key>');
            expect(xml).toContain('<value>true</value>');
            expect(xml).toContain('<key>highlight</key>');
            expect(xml).toContain('<value>false</value>');
            expect(xml).toContain('<key>customProp</key>');
            expect(xml).toContain('<value>custom-value</value>');
        });

        it('should include parentId for child pages', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'parent',
                    title: 'Parent',
                    parentId: null,
                    order: 0,
                    blocks: [],
                },
                {
                    id: 'child',
                    title: 'Child',
                    parentId: 'parent',
                    order: 0,
                    blocks: [],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odePageId>child</odePageId>');
            expect(xml).toContain('<odeParentPageId>parent</odeParentPageId>');
        });

        it('should generate odePagStructure for blocks', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block 1',
                            order: 0,
                            components: [],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odePagStructures>');
            expect(xml).toContain('<odePagStructure>');
            expect(xml).toContain('<odeBlockId>block-1</odeBlockId>');
            expect(xml).toContain('<blockName>Block 1</blockName>');
        });

        it('should generate odeComponent for components', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block 1',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'FreeTextIdevice',
                                    order: 0,
                                    content: '<p>Hello World</p>',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odeComponents>');
            expect(xml).toContain('<odeComponent>');
            expect(xml).toContain('<odeIdeviceId>comp-1</odeIdeviceId>');
            expect(xml).toContain('<odeIdeviceTypeName>FreeTextIdevice</odeIdeviceTypeName>');
            expect(xml).toContain('<htmlView><![CDATA[<p>Hello World</p>]]></htmlView>');
        });

        it('should include jsonProperties for component properties', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    content: '<p>Test</p>',
                                    properties: {
                                        textFeedbackInput: 'Show Feedback',
                                        textFeedbackTextarea: '<p>Feedback</p>',
                                    },
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<jsonProperties><![CDATA[');
            expect(xml).toContain('textFeedbackInput');
            expect(xml).toContain('Show Feedback');
        });

        it('should write a malformed payload verbatim instead of an empty element (#2190)', () => {
            const malformed = '{"questionsData":[{"baseText":"<audio src="broken.webm"></audio>"}]}';
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'trueorfalse',
                                    order: 0,
                                    content: '<p>Damaged</p>',
                                    properties: {},
                                    malformedProperties: malformed,
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            // The damaged payload is the only copy of the activity's data: it
            // must survive export instead of collapsing to <jsonProperties/>.
            expect(xml).toContain(`<jsonProperties><![CDATA[${malformed}]]></jsonProperties>`);
            expect(xml).not.toContain('<jsonProperties></jsonProperties>');
        });

        it('should use custom odeId and versionId when provided', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages, {
                odeId: 'CUSTOM-ODE-ID',
                versionId: 'CUSTOM-VERSION-ID',
            });

            expect(xml).toContain('<value>CUSTOM-ODE-ID</value>');
            expect(xml).toContain('<value>CUSTOM-VERSION-ID</value>');
        });

        it('should use meta.odeVersionId when options.versionId is not set', () => {
            const meta = partialMeta({
                title: 'Test',
                odeVersionId: '20251201123456FEDCBA',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toMatch(/<key>odeVersionId<\/key>\s*<value>20251201123456FEDCBA<\/value>/);
        });

        it('should generate a fresh versionId when neither options.versionId nor meta.odeVersionId is set', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            // Extract the odeVersionId value
            const match = xml.match(/<key>odeVersionId<\/key>\s*<value>([^<]+)<\/value>/);
            expect(match).not.toBeNull();
            expect(match![1]).toMatch(/^\d{14}[A-Z0-9]{6}$/);
        });

        it('should prefer options.versionId over meta.odeVersionId', () => {
            const meta = partialMeta({
                title: 'Test',
                odeVersionId: '20251201123456FEDCBA',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages, {
                versionId: '20251231235959AAAAAA',
            });

            expect(xml).toMatch(/<key>odeVersionId<\/key>\s*<value>20251231235959AAAAAA<\/value>/);
            expect(xml).not.toContain('20251201123456FEDCBA');
        });

        it('should include DOCTYPE by default', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<!DOCTYPE ode SYSTEM "content.dtd">');
        });

        it('should exclude DOCTYPE when includeDoctype is false', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages, { includeDoctype: false });

            expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
            expect(xml).not.toContain('<!DOCTYPE');
            expect(xml).not.toContain('content.dtd');
            expect(xml).toContain('<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">');
        });

        it('should include DOCTYPE when includeDoctype is true', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages, { includeDoctype: true });

            expect(xml).toContain('<!DOCTYPE ode SYSTEM "content.dtd">');
        });

        it('should escape XML special characters in content', () => {
            const meta = partialMeta({
                title: 'Test & Demo <Project>',
                author: '"Author"',
            });
            const pages: ExportPage[] = [];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('Test &amp; Demo &lt;Project&gt;');
            expect(xml).toContain('&quot;Author&quot;');
        });

        it('should include block properties', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block 1',
                            order: 0,
                            components: [],
                            properties: {
                                visibility: 'true',
                                teacherOnly: 'false',
                                allowToggle: 'true',
                                minimized: 'false',
                                cssClass: 'custom-class',
                            },
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odePagStructureProperties>');
            expect(xml).toContain('<key>visibility</key>');
            expect(xml).toContain('<value>true</value>');
            expect(xml).toContain('<key>teacherOnly</key>');
            expect(xml).toContain('<key>allowToggle</key>');
        });

        it('keeps the file of a custom icon next to its id (#2966)', () => {
            const xml = generateOdeXml(partialMeta({ title: 'Test' }), [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block 1',
                            order: 0,
                            components: [],
                            iconName: 'asset://uuid.png',
                            properties: { iconAsset: '{{context_path}}/content/resources/Tom & Jerry.png' },
                        },
                    ],
                },
            ]);

            expect(xml).toContain('<iconName>asset://uuid.png</iconName>');
            expect(xml).toContain('<key>iconAsset</key>');
            expect(xml).toContain('<value>{{context_path}}/content/resources/Tom &amp; Jerry.png</value>');
        });

        it('should include component structure properties', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    content: '',
                                    properties: {},
                                    structureProperties: {
                                        visibility: 'true',
                                        teacherOnly: 'false',
                                        cssClass: 'custom',
                                    },
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('<odeComponentsProperties>');
            expect(xml).toContain('<key>visibility</key>');
        });
    });

    describe('generateOdeId', () => {
        it('should generate ID with timestamp and random suffix', () => {
            const id = generateOdeId();

            // Should be 14 digits (timestamp) + 6 random chars = 20 chars
            expect(id.length).toBe(20);
            // First 14 chars should be digits (timestamp)
            expect(/^\d{14}/.test(id)).toBe(true);
            // Last 6 chars should be alphanumeric
            expect(/[A-Z0-9]{6}$/.test(id)).toBe(true);
        });

        it('should generate unique IDs', () => {
            const id1 = generateOdeId();
            const id2 = generateOdeId();

            expect(id1).not.toBe(id2);
        });
    });

    describe('normalizeExeVersion', () => {
        it('should strip a leading v prefix', () => {
            expect(normalizeExeVersion('v4.0.0')).toBe('4.0.0');
        });

        it('should leave bare versions unchanged', () => {
            expect(normalizeExeVersion('4.0.0')).toBe('4.0.0');
        });

        it('should preserve pre-release suffixes', () => {
            expect(normalizeExeVersion('v4.0.0-rc3')).toBe('4.0.0-rc3');
        });

        it('should trim surrounding whitespace', () => {
            expect(normalizeExeVersion('  v3.1.0  ')).toBe('3.1.0');
        });

        it('should return empty string for null, undefined, or empty input', () => {
            expect(normalizeExeVersion(null)).toBe('');
            expect(normalizeExeVersion(undefined)).toBe('');
            expect(normalizeExeVersion('')).toBe('');
        });
    });

    describe('escapeXml', () => {
        it('should escape ampersand', () => {
            expect(escapeXml('a & b')).toBe('a &amp; b');
        });

        it('should escape less than', () => {
            expect(escapeXml('a < b')).toBe('a &lt; b');
        });

        it('should escape greater than', () => {
            expect(escapeXml('a > b')).toBe('a &gt; b');
        });

        it('should escape double quote', () => {
            expect(escapeXml('"text"')).toBe('&quot;text&quot;');
        });

        it('should escape single quote', () => {
            expect(escapeXml("'text'")).toBe('&apos;text&apos;');
        });

        it('should handle null and undefined', () => {
            expect(escapeXml(null)).toBe('');
            expect(escapeXml(undefined)).toBe('');
        });

        it('should escape multiple special characters', () => {
            expect(escapeXml('<a href="test">Link & Text</a>')).toBe(
                '&lt;a href=&quot;test&quot;&gt;Link &amp; Text&lt;/a&gt;',
            );
        });
    });

    describe('escapeCdata', () => {
        it('should handle normal text', () => {
            expect(escapeCdata('Hello World')).toBe('Hello World');
        });

        it('should escape CDATA closing sequence', () => {
            expect(escapeCdata('Text with ]]> inside')).toBe('Text with ]]]]><![CDATA[> inside');
        });

        it('should handle multiple CDATA closing sequences', () => {
            expect(escapeCdata('First ]]> and second ]]> here')).toBe(
                'First ]]]]><![CDATA[> and second ]]]]><![CDATA[> here',
            );
        });

        it('should handle null and undefined', () => {
            expect(escapeCdata(null)).toBe('');
            expect(escapeCdata(undefined)).toBe('');
        });
    });

    describe('transformAssetUrlsForXml', () => {
        it('should return content unchanged (all URLs already converted by BaseExporter)', () => {
            const content = '<img src="{{context_path}}/content/resources/images/photo.jpg">';
            const result = transformAssetUrlsForXml(content);

            expect(result).toBe(content);
        });

        it('should handle empty string', () => {
            expect(transformAssetUrlsForXml('')).toBe('');
        });

        it('should handle null as empty string', () => {
            expect(transformAssetUrlsForXml(null as any)).toBe('');
        });

        it('should preserve content with other URL protocols', () => {
            const content = '<a href="https://example.com">Link</a><img src="data:image/gif;base64,R0lGOD">';
            const result = transformAssetUrlsForXml(content);

            expect(result).toBe(content);
        });

        it('should preserve content without asset URLs', () => {
            const content = '<p>Normal content without assets</p>';
            expect(transformAssetUrlsForXml(content)).toBe(content);
        });
    });

    describe('asset URL handling in content.xml (URLs pre-converted by BaseExporter)', () => {
        it('should preserve {{context_path}}/content/resources/ URLs in htmlView', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    // URLs are pre-converted by BaseExporter.preprocessPagesForExport()
                                    content: '<img src="{{context_path}}/content/resources/images/photo.jpg">',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('{{context_path}}/content/resources/images/photo.jpg');
        });

        it('should preserve {{context_path}} URLs in jsonProperties', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'image-gallery',
                                    order: 0,
                                    content: '',
                                    // URLs are pre-converted by BaseExporter.preprocessPagesForExport()
                                    properties: {
                                        images: [
                                            { img: '{{context_path}}/content/resources/gallery/img1.jpg' },
                                            { img: '{{context_path}}/content/resources/gallery/img2.png' },
                                        ],
                                    },
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('{{context_path}}/content/resources/gallery/img1.jpg');
            expect(xml).toContain('{{context_path}}/content/resources/gallery/img2.png');
        });

        it('should handle multiple {{context_path}} URLs in single component', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    // URLs are pre-converted by BaseExporter.preprocessPagesForExport()
                                    content:
                                        '<img src="{{context_path}}/content/resources/a.jpg"><a href="{{context_path}}/content/resources/doc.pdf">PDF</a>',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('{{context_path}}/content/resources/a.jpg');
            expect(xml).toContain('{{context_path}}/content/resources/doc.pdf');
        });

        it('should preserve other URL protocols in content.xml', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    content: '<a href="https://example.com">Link</a>',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('https://example.com');
        });

        it('should handle nested folder paths in {{context_path}} URLs', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    // URLs are pre-converted by BaseExporter.preprocessPagesForExport()
                                    content:
                                        '<img src="{{context_path}}/content/resources/docs/reports/2024/chart.png">',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            expect(xml).toContain('{{context_path}}/content/resources/docs/reports/2024/chart.png');
        });

        it('should preserve unresolved asset UUIDs in {{context_path}} format', () => {
            const meta = partialMeta({ title: 'Test' });
            const pages: ExportPage[] = [
                {
                    id: 'page-1',
                    title: 'Page 1',
                    parentId: null,
                    order: 0,
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    // Unresolved assets are converted to {{context_path}}/content/resources/UUID.ext
                                    content:
                                        '<img src="{{context_path}}/content/resources/12345678-1234-1234-1234-123456789012.jpg">',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                },
            ];

            const xml = generateOdeXml(meta, pages);

            // Unresolved assets use UUID as filename
            expect(xml).toContain('{{context_path}}/content/resources/12345678-1234-1234-1234-123456789012.jpg');
        });
    });

    describe('scormIdentifier round-trip via <odeResources> (#1786)', () => {
        it('emits scormIdentifier as an odeResource when present in metadata', () => {
            const meta = {
                title: 'Stable SCORM ID',
                author: '',
                language: 'en',
                theme: 'base',
                odeIdentifier: '20251201123456ABCDEF',
                scormIdentifier: 'LMS-COURSE-XYZ',
            };
            const xml = generateOdeXml(meta, []);
            expect(xml).toContain('<key>scormIdentifier</key>');
            expect(xml).toContain('<value>LMS-COURSE-XYZ</value>');
        });

        it('does NOT emit scormIdentifier when the metadata field is absent', () => {
            const meta = {
                title: 'No SCORM override',
                author: '',
                language: 'en',
                theme: 'base',
                odeIdentifier: '20251201123456ABCDEF',
            };
            const xml = generateOdeXml(meta, []);
            expect(xml).not.toContain('<key>scormIdentifier</key>');
        });

        it('does NOT emit scormIdentifier when the metadata field is empty', () => {
            const meta = {
                title: 'Empty SCORM override',
                author: '',
                language: 'en',
                theme: 'base',
                odeIdentifier: '20251201123456ABCDEF',
                scormIdentifier: '',
            };
            const xml = generateOdeXml(meta, []);
            expect(xml).not.toContain('<key>scormIdentifier</key>');
        });
    });
});
