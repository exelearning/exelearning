/**
 * Tests for Scorm2004ManifestGenerator
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { Scorm2004ManifestGenerator } from './Scorm2004Manifest';
import type { ExportPage, ScormManifestOptions } from '../interfaces';

describe('Scorm2004ManifestGenerator', () => {
    let generator: Scorm2004ManifestGenerator;

    const createTestPages = (): ExportPage[] => [
        { id: 'page-1', title: 'Introduction', parentId: null, order: 0, blocks: [] },
        { id: 'page-2', title: 'Chapter 1', parentId: null, order: 1, blocks: [] },
        { id: 'page-3', title: 'Section 1.1', parentId: 'page-2', order: 0, blocks: [] },
    ];

    beforeEach(() => {
        generator = new Scorm2004ManifestGenerator('test-project-123', createTestPages(), {
            title: 'Test Course',
            author: 'Test Author',
            language: 'en',
        } as ScormManifestOptions);
    });

    describe('generate', () => {
        it('should generate valid XML declaration', () => {
            const xml = generator.generate();

            expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
        });

        it('should include SCORM 2004 namespaces', () => {
            const xml = generator.generate();

            expect(xml).toContain('xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"');
            expect(xml).toContain('xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"');
            expect(xml).toContain('xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"');
            expect(xml).toContain('xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"');
            expect(xml).toContain('xmlns:imsss="http://www.imsglobal.org/xsd/imsss"');
        });

        it('should include manifest identifier with project ID', () => {
            const xml = generator.generate();

            expect(xml).toContain('identifier="eXe-MANIFEST-test-project-123"');
        });

        it('should include metadata section with SCORM 2004 schema', () => {
            const xml = generator.generate();

            expect(xml).toContain('<schema>ADL SCORM</schema>');
            expect(xml).toContain('<schemaversion>2004 4th Edition</schemaversion>');
            expect(xml).toContain('<adlcp:location>imslrm.xml</adlcp:location>');
        });
    });

    describe('sequencing', () => {
        it('should include organization-level sequencing', () => {
            const xml = generator.generate();

            expect(xml).toContain('<imsss:sequencing>');
            expect(xml).toContain('choice="true"');
            expect(xml).toContain('choiceExit="true"');
            expect(xml).toContain('flow="true"');
            expect(xml).toContain('forwardOnly="false"');
        });

        it('should include sequencing for items with children', () => {
            const xml = generator.generate();

            // Three clusters carry sequencing: the organization, the root item
            // wrapping every page, and Chapter 1 (which has Section 1.1).
            const sequencingMatches = xml.match(/<imsss:sequencing>/g);
            expect(sequencingMatches?.length).toBe(3);
        });
    });

    describe('generateResources', () => {
        it('should emit a single resource for a duplicated page id', () => {
            // `identifier` is an xsd:ID, so two <resource> elements sharing one
            // would make the package schema-invalid.
            const pages = createTestPages();
            pages.push({ id: 'page-2', title: 'Chapter 1 again', parentId: null, order: 3, blocks: [] });
            const duplicated = new Scorm2004ManifestGenerator('test-project-123', pages, {
                title: 'Test Course',
            } as ScormManifestOptions);

            const originalWarn = console.warn;
            console.warn = () => {};
            let xml: string;
            try {
                xml = duplicated.generate();
            } finally {
                console.warn = originalWarn;
            }

            expect(xml.match(/identifier="RES-page-2"/g)?.length).toBe(1);
            expect(xml.match(/identifier="ITEM-page-2"/g)?.length).toBe(1);
        });

        it('should use adlcp:scormType (capital T) for SCORM 2004', () => {
            const xml = generator.generate();

            expect(xml).toContain('adlcp:scormType="sco"');
            expect(xml).toContain('adlcp:scormType="asset"');
            expect(xml).not.toContain('adlcp:scormtype'); // lowercase should not exist
        });

        it('should use index.html for first page', () => {
            const xml = generator.generate();

            expect(xml).toContain('identifier="RES-page-1" type="webcontent" adlcp:scormType="sco" href="index.html"');
        });

        it('should include COMMON_FILES resource', () => {
            const xml = generator.generate();

            expect(xml).toContain('identifier="COMMON_FILES"');
        });
    });

    describe('generateItems', () => {
        it('should generate items for all pages', () => {
            const xml = generator.generate();

            expect(xml).toContain('identifier="ITEM-page-1"');
            expect(xml).toContain('identifier="ITEM-page-2"');
            expect(xml).toContain('identifier="ITEM-page-3"');
        });

        it('should nest child items under parent', () => {
            const xml = generator.generate();

            // Section 1.1 should be nested under Chapter 1
            const chapter1Index = xml.indexOf('identifier="ITEM-page-2"');
            const section11Index = xml.indexOf('identifier="ITEM-page-3"');

            expect(section11Index).toBeGreaterThan(chapter1Index);
        });

        it('should wrap every page in a non-launchable root item (#2222)', () => {
            const xml = generator.generate();

            const rootTag = /<item identifier="ITEM-ROOT-test-project-123"[^>]*>/.exec(xml)?.[0];
            expect(rootTag).toBeDefined();
            expect(rootTag).not.toContain('identifierref');
            expect(xml.indexOf('identifier="ITEM-page-1"')).toBeGreaterThan(xml.indexOf('ITEM-ROOT-test-project-123'));
        });
    });

    describe('escapeXml', () => {
        it('should escape XML special characters', () => {
            const generatorWithSpecialChars = new Scorm2004ManifestGenerator('test', [], {
                title: 'Test & Course <1>',
            } as ScormManifestOptions);
            const xml = generatorWithSpecialChars.generate();

            expect(xml).toContain('Test &amp; Course &lt;1&gt;');
        });
    });

    describe('sanitizeFilename', () => {
        it('should convert to lowercase and remove special characters', () => {
            expect(generator.sanitizeFilename('Hello World!')).toBe('hello-world');
        });

        it('should remove accents', () => {
            expect(generator.sanitizeFilename('Résumé')).toBe('resume');
        });
    });

    describe('empty project', () => {
        it('should handle empty pages array', () => {
            const emptyGenerator = new Scorm2004ManifestGenerator('empty', [], {
                title: 'Empty',
            } as ScormManifestOptions);
            const xml = emptyGenerator.generate();

            expect(xml).toContain('<organizations');
            expect(xml).toContain('</organizations>');
        });
    });

    describe('special characters in resource hrefs (#2966)', () => {
        it('writes the hrefs so that each one leads to its file', () => {
            const xml = generator.generate({
                allZipFiles: [
                    'index.html',
                    'content/resources/photo#1.png',
                    'content/resources/what?.png',
                    'content/resources/Live%20Well.png',
                    'content/resources/100%.png',
                    'content/resources/photo&copy;.png',
                    'content/resources/a"b.png',
                    'imsmanifest.xml',
                ],
                pageFiles: {
                    'page-1': { fileUrl: 'index.html' },
                },
            });

            expect(xml).toContain('<file href="content/resources/photo%231.png"/>');
            expect(xml).toContain('<file href="content/resources/what%3F.png"/>');
            expect(xml).toContain('<file href="content/resources/Live%2520Well.png"/>');
            expect(xml).toContain('<file href="content/resources/100%25.png"/>');
            expect(xml).toContain('<file href="content/resources/photo&amp;copy;.png"/>');
            expect(xml).toContain('<file href="content/resources/a&quot;b.png"/>');
        });
    });
});
