/**
 * Tests for PageRenderer
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { PageRenderer } from './PageRenderer';
import type { ExportBlock, ExportComponent, ExportPage, PageRenderOptions } from '../interfaces';

describe('PageRenderer', () => {
    let renderer: PageRenderer;

    beforeEach(() => {
        renderer = new PageRenderer();
    });

    // Helper to create test pages
    function createTestPage(overrides: Partial<ExportPage> = {}): ExportPage {
        return {
            id: 'page-1',
            title: 'Test Page',
            parentId: null,
            order: 0,
            blocks: [],
            ...overrides,
        };
    }

    function createDefaultOptions(overrides: Partial<PageRenderOptions> = {}): PageRenderOptions {
        return {
            projectTitle: 'Test Project',
            language: 'en',
            theme: 'base',
            allPages: [],
            basePath: '',
            isIndex: false,
            usedIdevices: [],
            author: 'Test Author',
            license: 'CC-BY-SA',
            ...overrides,
        };
    }

    describe('render', () => {
        it('should render a complete HTML page', () => {
            const page = createTestPage();
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('<!DOCTYPE html>');
            expect(html).toContain('<html lang="en"');
            expect(html).toContain('<title>Test Page | Test Project</title>');
            expect(html).toContain('class="page"'); // main element with page class
            expect(html).toContain('id="siteNav"'); // navigation present
        });

        describe('pass score META', () => {
            it('should publish the project value so iDevices can read it at runtime', () => {
                const page = createTestPage();
                const options = createDefaultOptions({ allPages: [page], passScore: 7.5 });

                const html = renderer.render(page, options);

                expect(html).toContain('<meta name="exe-pass-score" content="7.5">');
            });

            it('should publish the default when the project never set a value', () => {
                const page = createTestPage();
                const options = createDefaultOptions({ allPages: [page] });

                const html = renderer.render(page, options);

                expect(html).toContain('<meta name="exe-pass-score" content="5">');
            });

            it('should publish zero rather than treating it as unset', () => {
                const page = createTestPage();
                const options = createDefaultOptions({ allPages: [page], passScore: 0 });

                const html = renderer.render(page, options);

                expect(html).toContain('<meta name="exe-pass-score" content="0">');
            });

            it('should clamp a value outside the 0-10 domain', () => {
                const page = createTestPage();
                const options = createDefaultOptions({ allPages: [page], passScore: 42 });

                const html = renderer.render(page, options);

                expect(html).toContain('<meta name="exe-pass-score" content="10">');
            });

            it('should publish it on single-page exports too', () => {
                const html = renderer.renderSinglePage([createTestPage()], { passScore: 7.5 });

                expect(html).toContain('<meta name="exe-pass-score" content="7.5">');
            });
        });

        describe('every-activity pass rule META', () => {
            const META = '<meta name="exe-pass-score-every-activity" content="true">';

            it('should publish it when the author requires every activity to reach its own mark', () => {
                const page = createTestPage();
                const options = createDefaultOptions({ allPages: [page], passScoreEveryActivity: true });

                const html = renderer.render(page, options);

                expect(html).toContain(`<meta name="exe-pass-score" content="5">\n${META}\n`);
            });

            it.each([
                ['off', false],
                ['never set', undefined],
            ])('should leave it out when the option is %s, so the page keeps the weighted mean', (_label, value) => {
                const page = createTestPage();
                const options = createDefaultOptions({ allPages: [page], passScoreEveryActivity: value });

                const html = renderer.render(page, options);

                expect(html).not.toContain('exe-pass-score-every-activity');
            });

            it('should publish it on single-page exports too', () => {
                const on = renderer.renderSinglePage([createTestPage()], { passScoreEveryActivity: true });
                const off = renderer.renderSinglePage([createTestPage()], {});

                expect(on).toContain(META);
                expect(off).not.toContain('exe-pass-score-every-activity');
            });
        });

        it('should render index page <title> as project title only', () => {
            const page = createTestPage({ title: 'Home' });
            const options = createDefaultOptions({ allPages: [page], isIndex: true });

            const html = renderer.render(page, options);

            expect(html).toContain('<title>Test Project</title>');
            expect(html).not.toContain('<title>Home | Test Project</title>');
        });

        it('should render non-index page <title> as "Page title | Project title"', () => {
            const page = createTestPage({ title: 'Chapter 1' });
            const options = createDefaultOptions({ allPages: [page], isIndex: false });

            const html = renderer.render(page, options);

            expect(html).toContain('<title>Chapter 1 | Test Project</title>');
        });

        it('should fall back to project title when page title is empty', () => {
            const page = createTestPage({ title: '' });
            const options = createDefaultOptions({ allPages: [page], isIndex: false });

            const html = renderer.render(page, options);

            expect(html).toContain('<title>Test Project</title>');
        });

        it('should avoid duplicating title when page and project match', () => {
            const page = createTestPage({ title: 'Test Project' });
            const options = createDefaultOptions({ allPages: [page], isIndex: false });

            const html = renderer.render(page, options);

            expect(html).toContain('<title>Test Project</title>');
            expect(html).not.toContain('Test Project | Test Project');
        });

        it('should set correct html id for index page', () => {
            const page = createTestPage();
            const options = createDefaultOptions({ allPages: [page], isIndex: true });

            const html = renderer.render(page, options);

            expect(html).toContain('id="exe-index"');
        });

        it('should set correct html id for non-index page', () => {
            const page = createTestPage({ id: 'my-page-id' });
            const options = createDefaultOptions({ allPages: [page], isIndex: false });

            const html = renderer.render(page, options);

            expect(html).toContain('id="exe-my-page-id"');
        });

        it('should include CSS links in head', () => {
            const page = createTestPage();
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('bootstrap/bootstrap.min.css');
            expect(html).toContain('content/css/base.css');
            expect(html).toContain('theme/content.css');
        });

        it('should include custom styles when provided', () => {
            const page = createTestPage();
            const options = createDefaultOptions({
                allPages: [page],
                customStyles: '.custom { color: red; }',
            });

            const html = renderer.render(page, options);

            expect(html).toContain('<style>');
            expect(html).toContain('.custom { color: red; }');
        });

        it('should include footer with license', () => {
            const page = createTestPage();
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('id="siteFooter"');
            expect(html).toContain('id="siteFooterContent"');
            expect(html).toContain('id="packageLicense"');
        });

        it('should include page header with page counter when addPagination is true', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];
            const options = createDefaultOptions({ allPages: pages, isIndex: false, addPagination: true });

            const html = renderer.render(pages[1], options);

            expect(html).toContain('class="page-header"');
            expect(html).toContain('class="page-counter"');
            expect(html).toContain('class="page-counter-current-page">2</strong>');
            expect(html).toContain('class="page-counter-total">2</strong>');
            expect(html).toContain('class="package-title"');
            expect(html).toContain('class="page-title"');
        });

        it('should NOT include page counter when addPagination is false (default)', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];
            const options = createDefaultOptions({ allPages: pages, isIndex: false });

            const html = renderer.render(pages[1], options);

            expect(html).toContain('class="page-header"');
            expect(html).not.toContain('class="page-counter"');
        });

        it('should include page content wrapper', () => {
            const page = createTestPage();
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('class="page-content"');
            expect(html).toContain('id="page-content-page-1"');
        });

        it('should include made-with-eXe credit', () => {
            const page = createTestPage();
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('id="made-with-eXe"');
            expect(html).toContain('exelearning.net');
        });

        it('should include JavaScript scripts', () => {
            const page = createTestPage();
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('jquery/jquery.min.js');
            expect(html).toContain('exe_export.js');
            expect(html).toContain('common.js');
        });

        it('should apply basePath to resource URLs', () => {
            const page = createTestPage();
            const options = createDefaultOptions({
                allPages: [page],
                basePath: '../',
            });

            const html = renderer.render(page, options);

            expect(html).toContain('href="../libs/bootstrap/bootstrap.min.css"');
            expect(html).toContain('src="../libs/jquery/jquery.min.js"');
        });

        it('should add SCORM-specific attributes', () => {
            const page = createTestPage();
            const options = createDefaultOptions({
                allPages: [page],
                isScorm: true,
                onLoadScript: 'initScorm()',
                onUnloadScript: 'terminateScorm()',
            });

            const html = renderer.render(page, options);

            expect(html).toContain('onload="initScorm()"');
            expect(html).toContain('onunload="terminateScorm()"');
        });

        it('should hide navigation when hideNavigation is true', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];
            const options = createDefaultOptions({
                allPages: pages,
                hideNavigation: true,
            });

            const html = renderer.render(pages[0], options);

            // Navigation should NOT be present
            expect(html).not.toContain('<nav id="siteNav">');
            expect(html).not.toContain('</nav>');
        });

        it('should show navigation when hideNavigation is false (default)', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];
            const options = createDefaultOptions({
                allPages: pages,
                hideNavigation: false,
            });

            const html = renderer.render(pages[0], options);

            // Navigation should be present
            expect(html).toContain('<nav id="siteNav">');
        });

        it('should hide nav buttons when hideNavButtons is true', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];
            const options = createDefaultOptions({
                allPages: pages,
                hideNavButtons: true,
            });

            const html = renderer.render(pages[0], options);

            // Nav buttons should NOT be present
            expect(html).not.toContain('<div class="nav-buttons">');
            expect(html).not.toContain('nav-button-left');
            expect(html).not.toContain('nav-button-right');
        });

        it('should show nav buttons when hideNavButtons is false (default)', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];
            const options = createDefaultOptions({
                allPages: pages,
                hideNavButtons: false,
            });

            const html = renderer.render(pages[0], options);

            // Nav buttons should be present
            expect(html).toContain('<div class="nav-buttons">');
        });

        it('should hide both navigation and nav buttons for SCORM-like exports', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];
            const options = createDefaultOptions({
                allPages: pages,
                isScorm: true,
                hideNavigation: true,
                hideNavButtons: true,
                addPagination: true,
                bodyClass: 'exe-export exe-scorm exe-scorm12',
            });

            const html = renderer.render(pages[0], options);

            // Navigation and nav buttons should NOT be present
            expect(html).not.toContain('<nav id="siteNav">');
            expect(html).not.toContain('<div class="nav-buttons">');

            // Page counter should be present
            expect(html).toContain('page-counter');

            // Body class should include exe-export
            expect(html).toContain('exe-export exe-scorm exe-scorm12');
        });
    });

    describe('renderNavigation', () => {
        it('should render navigation with root pages', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const html = renderer.renderNavigation(pages, 'page-1', '');

            expect(html).toContain('<nav id="siteNav">');
            expect(html).toContain('First');
            expect(html).toContain('Second');
        });

        it('should mark current page as active with id and class', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const html = renderer.renderNavigation(pages, 'page-2', '');

            // No id="active", only class="active" (matches legacy PHP)
            expect(html).not.toContain('id="active"');
            expect(html).toContain('class="active"');
        });

        it('should render nested navigation for child pages', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'parent', title: 'Parent' }),
                createTestPage({ id: 'child', title: 'Child', parentId: 'parent' }),
            ];

            const html = renderer.renderNavigation(pages, 'child', '');

            expect(html).toContain('class="other-section"');
            expect(html).toContain('Child');
        });

        it('should add daddy class for pages with children', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'parent', title: 'Parent' }),
                createTestPage({ id: 'child', title: 'Child', parentId: 'parent' }),
            ];

            const html = renderer.renderNavigation(pages, 'parent', '');

            // First page gets main-node class too
            expect(html).toContain('class="active main-node daddy"');
        });

        it('should mark ancestors of the current page with current-page-parent', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'root', title: 'Root' }),
                createTestPage({ id: 'section', title: 'Section', parentId: 'root', order: 1 }),
                createTestPage({ id: 'leaf', title: 'Leaf', parentId: 'section', order: 2 }),
            ];

            const html = renderer.renderNavigation(pages, 'leaf', '');

            // The middle ancestor is highlighted; the deep current page is active.
            expect(html).toContain('class="current-page-parent"');
            expect(html).toContain('class="active"');
            expect(html).toContain('Leaf');
        });

        it('should exclude a hidden subtree and its descendants from navigation', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'root', title: 'Root' }),
                createTestPage({
                    id: 'hidden-parent',
                    title: 'HiddenParent',
                    parentId: 'root',
                    order: 1,
                    properties: { visibility: false },
                }),
                createTestPage({ id: 'hidden-child', title: 'HiddenChild', parentId: 'hidden-parent', order: 2 }),
                createTestPage({ id: 'visible', title: 'VisiblePage', parentId: 'root', order: 3 }),
            ];

            const html = renderer.renderNavigation(pages, 'root', '');

            expect(html).toContain('VisiblePage');
            // Both the hidden page and its (otherwise visible) child are dropped.
            expect(html).not.toContain('HiddenParent');
            expect(html).not.toContain('HiddenChild');
        });

        it('should produce identical output across repeated renders (memoization is stateless per call)', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'root', title: 'Root' }),
                createTestPage({ id: 'a', title: 'A', parentId: 'root', order: 1 }),
                createTestPage({ id: 'b', title: 'B', parentId: 'a', order: 2 }),
                createTestPage({ id: 'c', title: 'C', parentId: 'root', order: 3 }),
            ];

            const first = renderer.renderNavigation(pages, 'b', '');
            const second = renderer.renderNavigation(pages, 'b', '');

            expect(first).toBe(second);
        });
    });

    describe('renderNavItem (public entry point)', () => {
        it('should render a single item with its visible children', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'root', title: 'Root' }),
                createTestPage({ id: 'parent', title: 'Parent', parentId: 'root', order: 1 }),
                createTestPage({ id: 'child', title: 'Child', parentId: 'parent', order: 2 }),
            ];

            const html = renderer.renderNavItem(pages[1], pages, 'child', '');

            expect(html).toContain('Parent');
            expect(html).toContain('Child');
            expect(html).toContain('class="other-section"');
        });

        it('should return empty string for a hidden page', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'root', title: 'Root' }),
                createTestPage({
                    id: 'hidden',
                    title: 'Hidden',
                    parentId: 'root',
                    order: 1,
                    properties: { visibility: false },
                }),
            ];

            expect(renderer.renderNavItem(pages[1], pages, 'root', '')).toBe('');
        });
    });

    describe('renderNavButtons', () => {
        it('should render prev/next nav buttons with English fallback labels', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
                createTestPage({ id: 'page-3', title: 'Third' }),
            ];

            const html = renderer.renderNavButtons(pages[1], pages, '');

            expect(html).toContain('class="nav-buttons"');
            expect(html).toContain('nav-button-left');
            expect(html).toContain('nav-button-right');
            expect(html).toContain('Previous');
            expect(html).toContain('Next');
            expect(html).not.toContain('data-i18n');
        });

        it('should use translated labels when navLabels is provided', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
                createTestPage({ id: 'page-3', title: 'Third' }),
            ];
            const navLabels = { previous: 'Anterior', next: 'Siguiente' };

            const html = renderer.renderNavButtons(pages[1], pages, '', navLabels);

            expect(html).toContain('Anterior');
            expect(html).toContain('Siguiente');
            expect(html).not.toContain('Previous');
            expect(html).not.toContain('Next');
        });

        it('should render disabled prev button for first page', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const html = renderer.renderNavButtons(pages[0], pages, '');

            // First page: disabled prev (span with aria-hidden), enabled next (anchor)
            expect(html).toContain('nav-button-left');
            expect(html).toContain('nav-button-right');
            expect(html).toContain('<span class="nav-button nav-button-left" aria-hidden="true">');
            expect(html).toContain('<a href=');
            expect(html).not.toContain('data-i18n');
        });

        it('should render disabled next button for last page', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const html = renderer.renderNavButtons(pages[1], pages, '');

            // Last page: enabled prev (anchor), disabled next (span with aria-hidden)
            expect(html).toContain('nav-button-left');
            expect(html).toContain('nav-button-right');
            expect(html).toContain('<span class="nav-button nav-button-right" aria-hidden="true">');
            expect(html).toContain('<a href=');
            expect(html).not.toContain('data-i18n');
        });

        it('should render both buttons disabled for single page', () => {
            const pages: ExportPage[] = [createTestPage({ id: 'page-1', title: 'Only' })];

            const html = renderer.renderNavButtons(pages[0], pages, '');

            // Single page: both buttons disabled (spans with aria-hidden)
            expect(html).toContain('nav-buttons');
            expect(html).toContain('<span class="nav-button nav-button-left" aria-hidden="true">');
            expect(html).toContain('<span class="nav-button nav-button-right" aria-hidden="true">');
            expect(html).not.toContain('<a href=');
        });

        it('should use translated labels for disabled buttons too', () => {
            const pages: ExportPage[] = [createTestPage({ id: 'page-1', title: 'Only' })];
            const navLabels = { previous: 'Anterior', next: 'Siguiente' };

            const html = renderer.renderNavButtons(pages[0], pages, '', navLabels);

            expect(html).toContain('<span>Anterior</span>');
            expect(html).toContain('<span>Siguiente</span>');
            expect(html).not.toContain('Previous');
            expect(html).not.toContain('Next');
        });
    });

    describe('renderPagination (deprecated)', () => {
        it('should delegate to renderNavButtons', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const paginationHtml = renderer.renderPagination(pages[0], pages, '');
            const navButtonsHtml = renderer.renderNavButtons(pages[0], pages, '');

            expect(paginationHtml).toBe(navButtonsHtml);
        });
    });

    describe('renderPageHeader', () => {
        it('should render page header with counter and titles when addPagination is true', () => {
            const page = createTestPage({ id: 'test-page', title: 'My Page' });

            const html = renderer.renderPageHeader(page, {
                projectTitle: 'My Project',
                currentPageIndex: 2,
                totalPages: 10,
                addPagination: true,
            });

            // Headers wrapped in main-header so theme JS can find and move title
            expect(html).toContain('<header class="main-header">');
            expect(html).toContain('<div class="package-header');
            expect(html).toContain('<div class="page-header"');
            expect(html).toContain('class="page-counter"');
            expect(html).toContain('class="page-counter-current-page">3</strong>'); // 2 + 1
            expect(html).toContain('class="page-counter-total">10</strong>');
            expect(html).toContain('class="package-title">My Project</p>');
            expect(html).toContain('class="page-title">My Page</h1>');
        });

        it('should NOT render page counter when addPagination is false (default)', () => {
            const page = createTestPage({ id: 'test-page', title: 'My Page' });

            const html = renderer.renderPageHeader(page, {
                projectTitle: 'My Project',
                currentPageIndex: 2,
                totalPages: 10,
            });

            expect(html).toContain('class="page-header"');
            expect(html).not.toContain('class="page-counter"');
        });

        it('should NOT render print button when addPrintButton is false (default)', () => {
            const page = createTestPage();
            const html = renderer.renderPageHeader(page, {
                projectTitle: 'Test',
                currentPageIndex: 0,
                totalPages: 1,
            });
            expect(html).not.toContain('id="exe-print-btn"');
            expect(html).not.toContain('exe-print-action');
        });

        it('should render print button when addPrintButton is true', () => {
            const page = createTestPage();
            const html = renderer.renderPageHeader(page, {
                projectTitle: 'Test',
                currentPageIndex: 0,
                totalPages: 1,
                addPrintButton: true,
                printLabel: 'Imprimir',
            });
            expect(html).toContain('class="exe-print-action"');
            expect(html).toContain('id="exe-print-btn"');
            expect(html).toContain('title="Imprimir"');
            expect(html).toContain('aria-label="Imprimir"');
            expect(html).toContain('<span class="sr-av">Imprimir</span>');
            expect(html).toContain('href="libs/exe_print/button.css"');
            expect(html).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"');
            expect(html).toContain('aria-hidden="true" focusable="false"');
        });

        it('should use "Page" as default label when no pageLabel is provided', () => {
            const page = createTestPage();

            const html = renderer.renderPageHeader(page, {
                projectTitle: 'Test',
                currentPageIndex: 0,
                totalPages: 1,
                addPagination: true,
            });

            expect(html).toContain('class="page-counter-label">Page ');
        });

        it('should use the provided pageLabel in the page counter', () => {
            const page = createTestPage();

            const html = renderer.renderPageHeader(page, {
                projectTitle: 'Test',
                currentPageIndex: 0,
                totalPages: 1,
                addPagination: true,
                pageLabel: 'Página',
            });

            expect(html).toContain('class="page-counter-label">Página ');
        });

        it('should render package-subtitle when projectSubtitle is provided', () => {
            const page = createTestPage();

            const html = renderer.renderPageHeader(page, {
                projectTitle: 'My Project',
                projectSubtitle: 'My Subtitle',
                currentPageIndex: 0,
                totalPages: 1,
            });

            expect(html).toContain('class="package-subtitle"');
            expect(html).toContain('My Subtitle');
        });

        it('should NOT render package-subtitle when projectSubtitle is empty', () => {
            const page = createTestPage();

            const html = renderer.renderPageHeader(page, {
                projectTitle: 'My Project',
                projectSubtitle: '',
                currentPageIndex: 0,
                totalPages: 1,
            });

            expect(html).not.toContain('class="package-subtitle"');
        });

        it('should NOT render package-subtitle when projectSubtitle is not provided', () => {
            const page = createTestPage();

            const html = renderer.renderPageHeader(page, {
                projectTitle: 'My Project',
                currentPageIndex: 0,
                totalPages: 1,
            });

            expect(html).not.toContain('class="package-subtitle"');
        });
    });

    describe('renderFooterSection', () => {
        it('should render footer with license using English label by default', () => {
            const html = renderer.renderFooterSection({
                license: 'creative commons: attribution - share alike 4.0',
                licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
            });

            expect(html).toContain('<footer id="siteFooter">');
            expect(html).toContain('<div id="siteFooterContent">');
            expect(html).toContain('id="packageLicense"');
            expect(html).toContain('class="license-label">License: </span>');
            // formatLicenseText returns the lowercase key for CC licenses (used as translation key)
            expect(html).toContain('class="license">creative commons: attribution - share alike 4.0</a>');
            expect(html).toContain('href="https://creativecommons.org/licenses/by-sa/4.0/"');
        });

        it('should use navLabels.licenseLabel when provided', () => {
            const html = renderer.renderFooterSection({
                license: 'creative commons: attribution - share alike 4.0',
                licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
                navLabels: { licenseLabel: 'Licencia' },
            });

            expect(html).toContain('class="license-label">Licencia: </span>');
        });

        it('should render correct license class for different licenses', () => {
            // getLicenseClass looks up cssClass from LICENSE_REGISTRY by license name
            const licenses = [
                { name: 'creative commons: attribution 4.0', class: 'cc' },
                { name: 'creative commons: attribution - share alike 4.0', class: 'cc cc-by-sa' },
                { name: 'creative commons: attribution - non derived work 4.0', class: 'cc cc-by-nd' },
                { name: 'creative commons: attribution - non commercial 4.0', class: 'cc cc-by-nc' },
                { name: 'creative commons: attribution - non commercial - share alike 4.0', class: 'cc cc-by-nc-sa' },
                {
                    name: 'creative commons: attribution - non derived work - non commercial 4.0',
                    class: 'cc cc-by-nc-nd',
                },
                { name: 'creative commons: cc0 1.0', class: 'cc cc-0' },
                { name: 'public domain', class: '' },
            ];

            for (const lic of licenses) {
                const html = renderer.renderFooterSection({
                    license: lic.name,
                    licenseUrl: 'https://example.com',
                });
                expect(html).toContain(`class="${lic.class}"`);
            }
        });

        it('should skip license section for propietary license (no footer)', () => {
            const html = renderer.renderFooterSection({
                license: 'propietary license',
                licenseUrl: 'https://example.com',
            });

            expect(html).toContain('id="siteFooter"');
            expect(html).not.toContain('id="packageLicense"');
            expect(html).not.toContain('class="license"');
        });

        it('should skip license section for not appropriate (no footer)', () => {
            const html = renderer.renderFooterSection({
                license: 'not appropriate',
                licenseUrl: 'https://example.com',
            });

            expect(html).toContain('id="siteFooter"');
            expect(html).not.toContain('id="packageLicense"');
            expect(html).not.toContain('class="license"');
        });

        it('should include user footer content when provided', () => {
            const html = renderer.renderFooterSection({
                license: 'CC',
                userFooterContent: '<p>Custom footer</p>',
            });

            expect(html).toContain('id="siteUserFooter"');
            expect(html).toContain('<p>Custom footer</p>');
        });

        it('should not include siteUserFooter when no custom content', () => {
            const html = renderer.renderFooterSection({
                license: 'CC',
            });

            expect(html).not.toContain('id="siteUserFooter"');
        });

        it('should skip license section when license is empty (legacy content)', () => {
            const html = renderer.renderFooterSection({
                license: '',
            });

            // Footer should still render but without license content
            expect(html).toContain('id="siteFooter"');
            expect(html).toContain('id="siteFooterContent"');
            // License section should not be rendered
            expect(html).not.toContain('id="packageLicense"');
            expect(html).not.toContain('class="license"');
            expect(html).not.toContain('license-label');
        });

        it('should render user footer content even when license is empty', () => {
            const html = renderer.renderFooterSection({
                license: '',
                userFooterContent: '<p>My custom footer</p>',
            });

            // Footer should render with user content
            expect(html).toContain('id="siteFooter"');
            expect(html).toContain('id="siteUserFooter"');
            expect(html).toContain('My custom footer');
            // But no license section
            expect(html).not.toContain('id="packageLicense"');
        });

        describe('siteFooter-empty class', () => {
            it('should tag the footer as empty when there is no license and no user content', () => {
                const html = renderer.renderFooterSection({ license: '' });

                expect(html).toBe(
                    '<footer id="siteFooter" class="siteFooter-empty"><div id="siteFooterContent"></div></footer>',
                );
            });

            it('should tag the footer as empty for licenses hidden from the footer', () => {
                for (const license of ['propietary license', 'not appropriate']) {
                    const html = renderer.renderFooterSection({ license, licenseUrl: 'https://example.com' });

                    expect(html).toContain('class="siteFooter-empty"');
                }
            });

            it('should tag the footer as empty when user content is only whitespace', () => {
                const html = renderer.renderFooterSection({ license: '', userFooterContent: '  \n  ' });

                expect(html).toContain('class="siteFooter-empty"');
                expect(html).not.toContain('id="siteUserFooter"');
            });

            it('should not tag the footer when user content is present without a license', () => {
                const html = renderer.renderFooterSection({
                    license: 'not appropriate',
                    userFooterContent: '<p>Custom footer</p>',
                });

                expect(html).not.toContain('siteFooter-empty');
                expect(html).toContain('id="siteUserFooter"');
            });

            it('should not tag the footer when a license is displayed', () => {
                const html = renderer.renderFooterSection({
                    license: 'creative commons: attribution 4.0',
                    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
                });

                expect(html).not.toContain('siteFooter-empty');
            });

            it('should tag the empty footer in a full page render', () => {
                const page = createTestPage();
                const options = createDefaultOptions({ allPages: [page], license: '' });

                const html = renderer.render(page, options);

                expect(html).toContain('<footer id="siteFooter" class="siteFooter-empty">');
            });
        });
    });

    describe('renderMadeWithEXe', () => {
        it('should render made-with-eXe credit with English defaults', () => {
            const html = renderer.renderMadeWithEXe();

            expect(html).toContain('id="made-with-eXe"');
            expect(html).toContain('href="https://exelearning.net/"');
            expect(html).toContain('Made with eXeLearning');
            expect(html).toContain('(New window)');
            expect(html).toContain('target="_blank"');
            expect(html).toContain('rel="noopener"');
        });

        it('should use navLabels translations when provided', () => {
            const html = renderer.renderMadeWithEXe('es', {
                madeWith: 'Creado con eXeLearning',
                newWindow: 'Ventana nueva',
            });

            expect(html).toContain('Creado con eXeLearning');
            expect(html).toContain('(Ventana nueva)');
            expect(html).not.toContain('Made with eXeLearning');
        });

        it('should use trans() fallback when navLabels are not provided', () => {
            const html = renderer.renderMadeWithEXe('en');

            expect(html).toContain('Made with eXeLearning');
            expect(html).toContain('(New window)');
        });
    });

    describe('renderSinglePage', () => {
        it('should render all pages in a single document', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const html = renderer.renderSinglePage(pages, { projectTitle: 'Test' });

            expect(html).toContain('<!DOCTYPE html>');
            expect(html).toContain('exe-single-page');
            // Sections are anchored for single-page navigation
            expect(html).toContain('<section id="section-page-1">');
            expect(html).toContain('<section id="section-page-2">');
            expect(html).toContain('First');
            expect(html).toContain('Second');
        });

        it("links the style's own root files, scripts first, as an older style names them", () => {
            const html = renderer.renderSinglePage([createTestPage({ id: 'page-1', title: 'First' })], {
                themeFiles: ['content.css', 'default.js'],
            });

            expect(html).toContain('<script src="theme/default.js"> </script>');
            expect(html).toContain('<link rel="stylesheet" href="theme/content.css">');
            expect(html).not.toContain('theme/style.css');
            expect(html).not.toContain('theme/style.js');
            expect(html.indexOf('theme/default.js')).toBeLessThan(html.indexOf('theme/content.css'));
        });

        it('links style.js and style.css when it is not told which files the style has', () => {
            const html = renderer.renderSinglePage([createTestPage({ id: 'page-1', title: 'First' })], {});

            expect(html).toContain('<script src="theme/style.js"> </script>');
            expect(html).toContain('<link rel="stylesheet" href="theme/style.css">');
        });

        it("escapes a style's file name", () => {
            const html = renderer.renderSinglePage([createTestPage({ id: 'page-1', title: 'First' })], {
                themeFiles: ['a"><script>b.css'],
            });

            expect(html).not.toContain('"><script>b.css');
        });

        it('should NOT include navigation tree (single page has siteNav-hidden)', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const html = renderer.renderSinglePage(pages, {});

            // Single page export should NOT have nav tree, only sections
            expect(html).toContain('siteNav-hidden');
            expect(html).not.toContain('<nav id="siteNav"');
        });

        it('should render all pages as sections (no nested nav)', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'parent', title: 'Parent' }),
                createTestPage({ id: 'child', title: 'Child', parentId: 'parent' }),
            ];

            const html = renderer.renderSinglePage(pages, {});

            // No nav tree with nested structure
            expect(html).not.toContain('class="other-section"');
            // Sections are anchored for single-page navigation
            expect(html).toContain('<section id="section-parent">');
            expect(html).toContain('<section id="section-child">');
            expect(html).toContain('class="page-title">Child</h1>');
        });

        it('should add id="section-{pageId}" to each section for anchor navigation', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'abc-123', title: 'First' }),
                createTestPage({ id: 'def-456', title: 'Second' }),
            ];

            const html = renderer.renderSinglePage(pages, {});

            expect(html).toContain('<section id="section-abc-123">');
            expect(html).toContain('<section id="section-def-456">');
        });

        it('should include favicon reference', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages, {
                faviconPath: 'theme/img/favicon.png',
                faviconType: 'image/png',
            });
            expect(html).toContain('<link rel="icon" type="image/png" href="theme/img/favicon.png">');
        });

        it('should use default favicon when none provided', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages);
            expect(html).toContain('<link rel="icon" type="image/x-icon" href="libs/favicon.ico">');
        });

        it('should NOT render print button in renderSinglePage when addPrintButton is false (default)', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages);
            expect(html).not.toContain('id="exe-print-btn"');
            expect(html).not.toContain('exe-print-action');
        });

        it('should render print button in renderSinglePage when addPrintButton is true', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages, {
                addPrintButton: true,
                navLabels: { print: 'Imprimir' },
            });
            expect(html).toContain('class="exe-print-action"');
            expect(html).toContain('id="exe-print-btn"');
            expect(html).toContain('title="Imprimir"');
        });

        it('should use provided detectedLibraries without rescanning all page content', () => {
            const pages: ExportPage[] = [
                createTestPage({
                    id: 'page-1',
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block',
                            order: 0,
                            components: [
                                {
                                    id: 'component-1',
                                    type: 'text',
                                    order: 0,
                                    content: '<div class="exe-fx">Effects</div>',
                                    properties: {},
                                },
                            ],
                        },
                    ],
                }),
            ];

            const html = renderer.renderSinglePage(pages, {
                detectedLibraries: ['exe_highlighter'],
            });

            expect(html).toContain('libs/exe_highlighter/exe_highlighter.js');
            expect(html).not.toContain('libs/exe_effects/exe_effects.js');
        });

        it('should render license as a link when licenseUrl is provided', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages, {
                license: 'creative commons: attribution 4.0',
                licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
            });

            expect(html).toContain('id="packageLicense"');
            expect(html).toContain('href="https://creativecommons.org/licenses/by/4.0/"');
            expect(html).toContain('class="license"');
            expect(html).not.toContain('<span class="license">');
        });

        it('should render license as a span when licenseUrl is not provided', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages, {
                license: 'creative commons: attribution 4.0',
            });

            expect(html).toContain('id="packageLicense"');
            expect(html).toContain('<span class="license">');
            expect(html).not.toContain('href="https://creativecommons.org/licenses/by/4.0/"');
        });

        it('should load the theme stylesheet last, after libraries and base.css (#2282)', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages, {
                detectedLibraries: ['exe_effects', 'exe_highlighter'],
                addAccessibilityToolbar: true,
            });

            const themeIndex = html.indexOf('<link rel="stylesheet" href="theme/style.css">');
            expect(themeIndex).toBeGreaterThan(-1);
            for (const earlier of [
                'href="libs/bootstrap/bootstrap.min.css"',
                'href="libs/exe_effects/exe_effects.css"',
                'href="libs/exe_highlighter/exe_highlighter.css"',
                'href="libs/exe_atools/exe_atools.css"',
                'href="content/css/base.css"',
            ]) {
                const index = html.indexOf(earlier);
                expect(index).toBeGreaterThan(-1);
                expect(index).toBeLessThan(themeIndex);
            }
        });

        it('should keep custom styles after the theme stylesheet', () => {
            const pages = [createTestPage()];
            const html = renderer.renderSinglePage(pages, { customStyles: '.custom { color: red; }' });

            expect(html.indexOf('.custom { color: red; }')).toBeGreaterThan(
                html.indexOf('<link rel="stylesheet" href="theme/style.css">'),
            );
        });

        it('should match the multi-page stylesheet order for theme, libraries and base.css', () => {
            const pages = [createTestPage()];
            const options = { detectedLibraries: ['exe_effects'], addAccessibilityToolbar: true };
            const singlePageHtml = renderer.renderSinglePage(pages, options);
            const multiPageHtml = renderer.render(pages[0], {
                projectTitle: 'Test',
                basePath: '',
                allPages: pages,
                themeFiles: ['style.css', 'style.js'],
                ...options,
            } as PageRenderOptions);

            const sheetOrder = (html: string): string[] =>
                Array.from(html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g))
                    .map(match => match[1])
                    .filter(href => !href.startsWith('idevices/'));

            expect(sheetOrder(singlePageHtml)).toEqual(sheetOrder(multiPageHtml));
        });
    });

    describe('renderFavicon', () => {
        it('should render favicon link tag', () => {
            const html = renderer.renderFavicon('', 'libs/favicon.ico', 'image/x-icon');
            expect(html).toBe('<link rel="icon" type="image/x-icon" href="libs/favicon.ico">');
        });

        it('should apply basePath', () => {
            const html = renderer.renderFavicon('../', 'libs/favicon.ico', 'image/x-icon');
            expect(html).toBe('<link rel="icon" type="image/x-icon" href="../libs/favicon.ico">');
        });

        it('should use custom type', () => {
            const html = renderer.renderFavicon('', 'theme/img/favicon.png', 'image/png');
            expect(html).toBe('<link rel="icon" type="image/png" href="theme/img/favicon.png">');
        });
    });

    describe('sanitizeFilename', () => {
        it('should convert to lowercase', () => {
            expect(renderer.sanitizeFilename('Hello World')).toBe('hello-world');
        });

        it('should replace spaces with dashes', () => {
            expect(renderer.sanitizeFilename('hello world')).toBe('hello-world');
        });

        it('should remove special characters', () => {
            expect(renderer.sanitizeFilename('hello@world!')).toBe('helloworld');
        });

        it('should remove accents', () => {
            expect(renderer.sanitizeFilename('café résumé')).toBe('cafe-resume');
        });

        it('should truncate to 50 characters', () => {
            const longTitle = 'a'.repeat(100);
            expect(renderer.sanitizeFilename(longTitle).length).toBe(50);
        });

        it('should return page for empty string', () => {
            expect(renderer.sanitizeFilename('')).toBe('page');
        });
    });

    describe('getPageLink', () => {
        it('should return index.html for first page', () => {
            const pages = [
                createTestPage({ id: 'first', title: 'First' }),
                createTestPage({ id: 'second', title: 'Second' }),
            ];

            const link = renderer.getPageLink(pages[0], pages, '');

            expect(link).toBe('index.html');
        });

        it('should return html/filename.html for non-first pages', () => {
            const pages = [
                createTestPage({ id: 'first', title: 'First' }),
                createTestPage({ id: 'second', title: 'Second Page' }),
            ];

            const link = renderer.getPageLink(pages[1], pages, '');

            expect(link).toBe('html/second-page.html');
        });

        it('should apply basePath', () => {
            const pages = [createTestPage({ id: 'first', title: 'First' })];

            const link = renderer.getPageLink(pages[0], pages, '../');

            expect(link).toBe('../index.html');
        });
    });

    describe('isAncestorOf', () => {
        it('should return true for direct parent', () => {
            const pages = [
                createTestPage({ id: 'parent', title: 'Parent' }),
                createTestPage({ id: 'child', title: 'Child', parentId: 'parent' }),
            ];

            expect(renderer.isAncestorOf('parent', 'child', pages)).toBe(true);
        });

        it('should return true for grandparent', () => {
            const pages = [
                createTestPage({ id: 'grandparent', title: 'Grandparent' }),
                createTestPage({ id: 'parent', title: 'Parent', parentId: 'grandparent' }),
                createTestPage({ id: 'child', title: 'Child', parentId: 'parent' }),
            ];

            expect(renderer.isAncestorOf('grandparent', 'child', pages)).toBe(true);
        });

        it('should return false for non-ancestors', () => {
            const pages = [
                createTestPage({ id: 'page-1', title: 'Page 1' }),
                createTestPage({ id: 'page-2', title: 'Page 2' }),
            ];

            expect(renderer.isAncestorOf('page-1', 'page-2', pages)).toBe(false);
        });

        it('should return false for same page', () => {
            const pages = [createTestPage({ id: 'page-1', title: 'Page 1' })];

            expect(renderer.isAncestorOf('page-1', 'page-1', pages)).toBe(false);
        });
    });

    describe('escapeHtml', () => {
        it('should escape HTML special characters', () => {
            expect(renderer.escapeHtml('<script>')).toBe('&lt;script&gt;');
            expect(renderer.escapeHtml('a & b')).toBe('a &amp; b');
        });

        it('should handle empty string', () => {
            expect(renderer.escapeHtml('')).toBe('');
        });
    });

    describe('escapeAttr', () => {
        it('should escape attribute special characters', () => {
            expect(renderer.escapeAttr('<script>')).toBe('&lt;script&gt;');
            expect(renderer.escapeAttr('a & b')).toBe('a &amp; b');
            expect(renderer.escapeAttr('say "hello"')).toBe('say &quot;hello&quot;');
        });

        it('should handle empty string', () => {
            expect(renderer.escapeAttr('')).toBe('');
        });

        it('should handle null/undefined gracefully', () => {
            expect(renderer.escapeAttr(null as unknown as string)).toBe('');
            expect(renderer.escapeAttr(undefined as unknown as string)).toBe('');
        });
    });

    describe('renderFooter (deprecated)', () => {
        it('should delegate to renderLicense', () => {
            const html = renderer.renderFooter({
                author: 'Test Author',
                license: 'CC-BY-SA',
            });

            expect(html).toContain('id="packageLicense"');
            expect(html).toContain('CC-BY-SA');
            expect(html).toContain('creativecommons.org/licenses/by-sa/4.0/');
        });

        it('should return empty string when license is empty (legacy content)', () => {
            const html = renderer.renderFooter({
                author: 'Test Author',
                license: '',
            });

            // Empty license should return empty string
            expect(html).toBe('');
        });
    });

    describe('renderLicense (deprecated)', () => {
        it('should render license div when license is provided', () => {
            const html = renderer.renderLicense({
                author: 'Test Author',
                license: 'CC-BY',
                licenseUrl: 'https://example.com/license',
            });

            expect(html).toContain('id="packageLicense"');
            expect(html).toContain('CC-BY');
            expect(html).toContain('href="https://example.com/license"');
        });

        it('should return empty string when license is empty (legacy content)', () => {
            const html = renderer.renderLicense({
                author: 'Test Author',
                license: '',
            });

            expect(html).toBe('');
        });

        it('should render span instead of link when licenseUrl not provided', () => {
            const html = renderer.renderLicense({
                author: 'Test Author',
                license: 'CC-BY-SA',
            });

            // No URL - should render span instead of anchor
            expect(html).not.toContain('href=');
            expect(html).toContain('<span>CC-BY-SA</span>');
        });
    });

    describe('generateSearchData', () => {
        it('should generate search data JSON for pages', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First Page' }),
                createTestPage({ id: 'page-2', title: 'Second Page' }),
            ];

            const json = renderer.generateSearchData(pages, '');
            const data = JSON.parse(json);

            expect(data['page-1']).toBeDefined();
            expect(data['page-1'].name).toBe('First Page');
            expect(data['page-1'].isIndex).toBe(true);
            expect(data['page-1'].fileName).toBe('index.html');
            expect(data['page-1'].fileUrl).toBe('index.html');
            expect(data['page-1'].prePageId).toBeNull();
            expect(data['page-1'].nextPageId).toBe('page-2');

            expect(data['page-2']).toBeDefined();
            expect(data['page-2'].name).toBe('Second Page');
            expect(data['page-2'].isIndex).toBe(false);
            expect(data['page-2'].fileName).toBe('second-page.html');
            expect(data['page-2'].fileUrl).toBe('html/second-page.html');
            expect(data['page-2'].prePageId).toBe('page-1');
            expect(data['page-2'].nextPageId).toBeNull();
        });

        it('should include block data with idevices', () => {
            const pages: ExportPage[] = [
                createTestPage({
                    id: 'page-1',
                    title: 'Test Page',
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Block One',
                            order: 1,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    content: '<p>Hello World</p>',
                                    properties: { foo: 'bar' },
                                },
                            ],
                        },
                    ],
                }),
            ];

            const json = renderer.generateSearchData(pages, '');
            const data = JSON.parse(json);

            expect(data['page-1'].blocks['block-1']).toBeDefined();
            expect(data['page-1'].blocks['block-1'].name).toBe('Block One');
            expect(data['page-1'].blocks['block-1'].order).toBe(1);
            expect(data['page-1'].blocks['block-1'].idevices['comp-1']).toBeDefined();
            expect(data['page-1'].blocks['block-1'].idevices['comp-1'].order).toBe(1);
            expect(data['page-1'].blocks['block-1'].idevices['comp-1'].htmlView).toBe('<p>Hello World</p>');
            expect(data['page-1'].blocks['block-1'].idevices['comp-1'].jsonProperties).toBe('{"foo":"bar"}');
        });

        it('should handle pages without blocks', () => {
            const pages: ExportPage[] = [createTestPage({ id: 'page-1', title: 'Empty Page', blocks: [] })];

            const json = renderer.generateSearchData(pages, '');
            const data = JSON.parse(json);

            expect(data['page-1'].blocks).toEqual({});
        });

        it('should handle blocks without components', () => {
            const pages: ExportPage[] = [
                createTestPage({
                    id: 'page-1',
                    title: 'Test',
                    blocks: [
                        {
                            id: 'block-1',
                            name: 'Empty Block',
                            order: 1,
                            components: [],
                        },
                    ],
                }),
            ];

            const json = renderer.generateSearchData(pages, '');
            const data = JSON.parse(json);

            expect(data['page-1'].blocks['block-1'].idevices).toEqual({});
        });

        it('should handle component with missing content and properties', () => {
            const pages: ExportPage[] = [
                createTestPage({
                    id: 'page-1',
                    title: 'Test',
                    blocks: [
                        {
                            id: 'block-1',
                            name: '',
                            order: 0,
                            components: [
                                {
                                    id: 'comp-1',
                                    type: 'text',
                                    order: 0,
                                    content: undefined as unknown as string,
                                    properties: undefined as unknown as Record<string, unknown>,
                                },
                            ],
                        },
                    ],
                }),
            ];

            const json = renderer.generateSearchData(pages, '');
            const data = JSON.parse(json);

            expect(data['page-1'].blocks['block-1'].name).toBe('');
            expect(data['page-1'].blocks['block-1'].order).toBe(1); // defaults to 1 when 0
            expect(data['page-1'].blocks['block-1'].idevices['comp-1'].htmlView).toBe('');
            expect(data['page-1'].blocks['block-1'].idevices['comp-1'].jsonProperties).toBe('{}');
        });
    });

    describe('generateSearchIndexFile', () => {
        it('should generate JavaScript file content with window.exeSearchData', () => {
            const pages: ExportPage[] = [createTestPage({ id: 'page-1', title: 'Test Page' })];

            const content = renderer.generateSearchIndexFile(pages, '');

            expect(content).toStartWith('window.exeSearchData = ');
            expect(content).toContain('"page-1"');
            expect(content).toContain('"Test Page"');
        });

        it('should produce valid JavaScript', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            const content = renderer.generateSearchIndexFile(pages, '');

            // Extract JSON part and parse it to verify it's valid
            const jsonPart = content.replace('window.exeSearchData = ', '').replace(/;$/, '');
            const parsed = JSON.parse(jsonPart);

            expect(parsed['page-1']).toBeDefined();
            expect(parsed['page-2']).toBeDefined();
        });
    });

    describe('renderPageContent', () => {
        it('should sync project properties when content contains exe-prop- classes', () => {
            const page = createTestPage({
                blocks: [
                    {
                        id: 'block1',
                        components: [
                            {
                                id: 'comp1',
                                // Note: we have an mceNonEditable td that should have its classes stripped in output
                                content: `
                                    <td class="mceNonEditable exe-prop-locked"><span class="exe-prop-title"></span></td>
                                    <span class="exe-prop-author"></span>
                                    <span class="exe-prop-description"></span>
                                    <span class="exe-prop-license"></span>
                                `,
                            } as ExportComponent,
                        ],
                    } as ExportBlock,
                ],
            });

            const html = renderer.renderPageContent(page, '', 'My Testing Project', undefined, {
                author: 'Pablo',
                description: 'Test Desc',
                license: 'creative commons: attribution - share alike 4.0',
            });

            expect(html).toContain('<td><span class="exe-prop-title">My Testing Project</span></td>');
            expect(html).toContain('<span class="exe-prop-author">Pablo</span>');
            expect(html).toContain('<span class="exe-prop-description">Test Desc</span>');

            expect(html).toContain(
                '<span class="exe-prop-license"><a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license" class="cc cc-by-sa"><span></span>Creative Commons BY-SA 4.0</a></span>',
            );
        });

        it('should output a link when license is CC0', () => {
            const page = createTestPage({
                blocks: [
                    {
                        id: 'block1',
                        components: [
                            {
                                id: 'comp1',
                                content: `<span class="exe-prop-license"></span>`,
                            } as ExportComponent,
                        ],
                    } as ExportBlock,
                ],
            });

            const html = renderer.renderPageContent(page, '', 'Title', undefined, {
                license: 'creative commons: cc0 1.0',
            });

            expect(html).toContain(
                '<span class="exe-prop-license"><a href="https://creativecommons.org/publicdomain/zero/1.0/" rel="license" class="cc cc-0"><span></span>Creative Commons CC0 1.0</a></span>',
            );
        });

        it('should output safe simple text when license is not configured without crashing', () => {
            const page = createTestPage({
                blocks: [
                    {
                        id: 'block1',
                        components: [
                            {
                                id: 'comp1',
                                content: `<span class="exe-prop-license"></span>`,
                            } as ExportComponent,
                        ],
                    } as ExportBlock,
                ],
            });

            const html = renderer.renderPageContent(
                page,
                '',
                'Title',
                undefined,
                {}, // missing metadata including license
            );

            // Just a span with escaped '-'
            expect(html).toContain('<span class="exe-prop-license">-</span>');
        });

        it('should render blocks with components', () => {
            const page = createTestPage({
                blocks: [
                    {
                        id: 'block-1',
                        name: 'Test Block',
                        order: 0,
                        components: [
                            {
                                id: 'comp-1',
                                type: 'text',
                                order: 0,
                                content: '<p>Hello</p>',
                                properties: {},
                            },
                        ],
                    },
                ],
            });

            const html = renderer.renderPageContent(page, '');

            expect(html).toContain('id="block-1"');
            expect(html).toContain('Test Block');
            expect(html).toContain('<p>Hello</p>');
        });

        it('should handle empty blocks array', () => {
            const page = createTestPage({ blocks: [] });

            const html = renderer.renderPageContent(page, '');

            expect(html).toBe('');
        });
    });

    describe('page visibility', () => {
        it('should always show first page regardless of visibility setting', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First', properties: { visibility: false } }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            expect(renderer.isPageVisible(pages[0], pages)).toBe(true);
        });

        it('should hide page when visibility is false', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second', properties: { visibility: false } }),
            ];

            expect(renderer.isPageVisible(pages[1], pages)).toBe(false);
        });

        it('should hide page when visibility is string "false"', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second', properties: { visibility: 'false' } }),
            ];

            expect(renderer.isPageVisible(pages[1], pages)).toBe(false);
        });

        it('should show page when visibility is not set', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Second' }),
            ];

            expect(renderer.isPageVisible(pages[1], pages)).toBe(true);
        });

        it('should hide child page when parent is hidden', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Parent', properties: { visibility: false } }),
                createTestPage({ id: 'page-3', title: 'Child', parentId: 'page-2' }),
            ];

            expect(renderer.isPageVisible(pages[2], pages)).toBe(false);
        });

        it('should not show hidden pages in navigation', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Hidden', properties: { visibility: false } }),
                createTestPage({ id: 'page-3', title: 'Third' }),
            ];

            const html = renderer.renderNavigation(pages, 'page-1', '');

            expect(html).toContain('First');
            expect(html).not.toContain('Hidden');
            expect(html).toContain('Third');
        });

        it('should filter visible pages correctly', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Hidden', properties: { visibility: false } }),
                createTestPage({ id: 'page-3', title: 'Third' }),
            ];

            const visible = renderer.getVisiblePages(pages);

            expect(visible.length).toBe(2);
            expect(visible.map(p => p.id)).toEqual(['page-1', 'page-3']);
        });
    });

    describe('hidePageTitle property', () => {
        it('should add sr-av class to .page-title when hidePageTitle is true', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
                properties: { hidePageTitle: true },
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            // page-title should have sr-av class (CSS handles hiding)
            expect(html).toContain('class="page-title sr-av"');
            // Should NOT use inline styles
            expect(html).not.toContain('style="display:none"');
        });

        it('should NOT add sr-av class when hidePageTitle is false', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
                properties: { hidePageTitle: false },
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            // Should have normal page-title class without sr-av
            expect(html).toContain('class="page-title"');
            expect(html).not.toContain('sr-av');
        });

        it('should NOT add sr-av class when hidePageTitle is not set', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            // Should have normal page-title class without sr-av
            expect(html).toContain('class="page-title"');
            expect(html).not.toContain('sr-av');
        });

        it('should handle string "true" for hidePageTitle', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
                properties: { hidePageTitle: 'true' },
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            // Should have sr-av class for string "true" value
            expect(html).toContain('class="page-title sr-av"');
        });

        it('should add sr-av class to .page-title in renderSinglePage when hidePageTitle is true', () => {
            const pages: ExportPage[] = [
                createTestPage({
                    id: 'page-1',
                    title: 'Hidden Title Page',
                    properties: { hidePageTitle: true },
                }),
                createTestPage({
                    id: 'page-2',
                    title: 'Visible Title Page',
                }),
            ];

            const html = renderer.renderSinglePage(pages, { projectTitle: 'Test' });

            // First page should have hidden title with sr-av class
            expect(html).toContain('class="page-title sr-av">Hidden Title Page');
            // Second page should NOT have sr-av class
            expect(html).toContain('<h1 class="page-title">Visible Title Page</h1>');
        });

        it('should NOT add sr-av class when hidePageTitle is string "false"', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
                properties: { hidePageTitle: 'false' },
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('class="page-title"');
            expect(html).not.toContain('sr-av');
        });

        it('should NOT add sr-av class when hidePageTitle is null', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
                properties: { hidePageTitle: null },
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('class="page-title"');
            expect(html).not.toContain('sr-av');
        });

        it('should NOT add sr-av class when hidePageTitle is number 1', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
                properties: { hidePageTitle: 1 },
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            // isTruthyProperty only accepts boolean true or string "true"
            expect(html).toContain('class="page-title"');
            expect(html).not.toContain('sr-av');
        });

        it('should NOT add sr-av class when hidePageTitle is number 0', () => {
            const page = createTestPage({
                id: 'test-page',
                title: 'Test Page',
                properties: { hidePageTitle: 0 },
            });
            const options = createDefaultOptions({ allPages: [page] });

            const html = renderer.render(page, options);

            expect(html).toContain('class="page-title"');
            expect(html).not.toContain('sr-av');
        });
    });

    describe('page highlight', () => {
        it('should detect highlighted page with boolean true', () => {
            const page = createTestPage({ properties: { highlight: true } });
            expect(renderer.isPageHighlighted(page)).toBe(true);
        });

        it('should detect highlighted page with string "true"', () => {
            const page = createTestPage({ properties: { highlight: 'true' } });
            expect(renderer.isPageHighlighted(page)).toBe(true);
        });

        it('should not detect highlight when false', () => {
            const page = createTestPage({ properties: { highlight: false } });
            expect(renderer.isPageHighlighted(page)).toBe(false);
        });

        it('should not detect highlight when not set', () => {
            const page = createTestPage();
            expect(renderer.isPageHighlighted(page)).toBe(false);
        });

        it('should add highlighted-link class in navigation for highlighted page', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Important', properties: { highlight: true } }),
            ];

            const html = renderer.renderNavigation(pages, 'page-1', '');

            expect(html).toContain('highlighted-link');
            // The highlighted class should be in the anchor for page-2
            expect(html).toMatch(/Important.*highlighted-link|highlighted-link.*Important/s);
        });

        it('should not add highlighted-link class for non-highlighted page', () => {
            const pages: ExportPage[] = [
                createTestPage({ id: 'page-1', title: 'First' }),
                createTestPage({ id: 'page-2', title: 'Normal' }),
            ];

            const html = renderer.renderNavigation(pages, 'page-1', '');

            expect(html).not.toContain('highlighted-link');
        });
    });

    describe('detectContentLibraries', () => {
        it('should detect exe_highlighter by class pattern', () => {
            const html = '<pre class="highlighted-code language-python">print("hello")</pre>';
            const libs = renderer.detectContentLibraries(html);
            expect(libs).toContain('exe_highlighter');
        });

        it('should detect exe_effects by class pattern', () => {
            const html = '<div class="exe-fx-flip">Content</div>';
            const libs = renderer.detectContentLibraries(html);
            expect(libs).toContain('exe_effects');
        });

        it('should not detect a lightbox library for the image-gallery iDevice markup', () => {
            const html =
                '<div class="imageGallery-IDevice"><a class="imageLink" href="a.jpg"><img src="t.jpg"></a></div>';
            const libs = renderer.detectContentLibraries(html);
            expect(libs).not.toContain('exe_lightbox');
            expect(libs).not.toContain('exe_lightbox_gallery');
        });

        it('should detect the legacy eXe 2 gallery class', () => {
            const libs = renderer.detectContentLibraries('<ul class="exeImageGallery"><li>x</li></ul>');
            expect(libs).toContain('exe_lightbox_gallery');
        });

        it('should detect exe_lightbox by rel attribute', () => {
            const html = '<a rel="lightbox" href="img.jpg"><img src="thumb.jpg"></a>';
            const libs = renderer.detectContentLibraries(html);
            expect(libs).toContain('exe_lightbox');
        });

        it('should detect exe_lightbox by rel="lightbox[X]" attribute', () => {
            const html = '<a rel="lightbox[gallery1]" href="img.jpg"><img src="thumb.jpg"></a>';
            const libs = renderer.detectContentLibraries(html);
            expect(libs).toContain('exe_lightbox');
        });

        it('should detect multiple libraries in same content', () => {
            const html = `
                <pre class="highlighted-code">code</pre>
                <div class="exe-fx-flip">flip</div>
            `;
            const libs = renderer.detectContentLibraries(html);
            expect(libs).toContain('exe_highlighter');
            expect(libs).toContain('exe_effects');
        });

        it('should return empty array when no libraries detected', () => {
            const html = '<p>Simple text content</p>';
            const libs = renderer.detectContentLibraries(html);
            expect(libs).toEqual([]);
        });

        it('should detect class pattern with multiple classes', () => {
            const html = '<div class="other-class highlighted-code another-class">Code</div>';
            const libs = renderer.detectContentLibraries(html);
            expect(libs).toContain('exe_highlighter');
        });
    });

    describe('renderHead with detected libraries', () => {
        it('should include exe_highlighter scripts when detected', () => {
            const head = renderer.renderHead({
                pageTitle: 'Test',
                basePath: '',
                usedIdevices: [],
                detectedLibraries: ['exe_highlighter'],
            });

            expect(head).toContain('libs/exe_highlighter/exe_highlighter.js');
            expect(head).toContain('libs/exe_highlighter/exe_highlighter.css');
        });

        it('should include exe_lightbox only when detected', () => {
            // When exe_lightbox is detected, it should be included
            const headWithLightbox = renderer.renderHead({
                pageTitle: 'Test',
                basePath: '',
                usedIdevices: [],
                detectedLibraries: ['exe_lightbox'],
            });

            expect(headWithLightbox).toContain('libs/exe_lightbox/exe_lightbox.js');
            expect(headWithLightbox).toContain('libs/exe_lightbox/exe_lightbox.css');

            // When exe_lightbox is NOT detected, it should NOT be included
            const headWithoutLightbox = renderer.renderHead({
                pageTitle: 'Test',
                basePath: '',
                usedIdevices: [],
                detectedLibraries: [],
            });

            expect(headWithoutLightbox).not.toContain('exe_lightbox');
        });

        it('should include multiple detected libraries', () => {
            const head = renderer.renderHead({
                pageTitle: 'Test',
                basePath: '',
                usedIdevices: [],
                detectedLibraries: ['exe_highlighter', 'exe_effects'],
            });

            expect(head).toContain('libs/exe_highlighter/exe_highlighter.js');
            expect(head).toContain('libs/exe_effects/exe_effects.js');
        });

        it('should use correct basePath for detected libraries', () => {
            const head = renderer.renderHead({
                pageTitle: 'Test',
                basePath: '../',
                usedIdevices: [],
                detectedLibraries: ['exe_highlighter'],
            });

            expect(head).toContain('../libs/exe_highlighter/exe_highlighter.js');
        });
    });

    describe('icon resolution via IdeviceRenderer.setThemeIconFiles', () => {
        it('should resolve icon names when IdeviceRenderer is configured with theme files', () => {
            // Create and configure IdeviceRenderer with theme files
            const { IdeviceRenderer } = require('./IdeviceRenderer');
            const ideviceRenderer = new IdeviceRenderer();
            const themeFilesMap = new Map<string, unknown>();
            themeFilesMap.set('icons/activity.svg', new Uint8Array(0));
            ideviceRenderer.setThemeIconFiles(themeFilesMap);

            // Create PageRenderer with configured IdeviceRenderer
            const configuredRenderer = new PageRenderer(ideviceRenderer);

            const page = createTestPage({
                blocks: [
                    {
                        id: 'block-1',
                        name: 'Block with Icon',
                        order: 0,
                        components: [],
                        iconName: 'activity', // baseName without extension
                    },
                ],
            });

            const options = createDefaultOptions({
                allPages: [page],
            });

            const html = configuredRenderer.render(page, options);

            // Should resolve icon name to filename with extension
            expect(html).toContain('theme/icons/activity.svg');
        });

        it('should render icon without extension when IdeviceRenderer has no theme files configured', () => {
            const page = createTestPage({
                blocks: [
                    {
                        id: 'block-1',
                        name: 'Block with Icon',
                        order: 0,
                        components: [],
                        iconName: 'share', // baseName without extension
                    },
                ],
            });

            const options = createDefaultOptions({
                allPages: [page],
            });

            const html = renderer.render(page, options);

            // Should use iconName as-is since no theme files configured
            expect(html).toContain('theme/icons/share');
        });

        it('should resolve icons in renderPageContent', () => {
            // Create and configure IdeviceRenderer with theme files
            const { IdeviceRenderer } = require('./IdeviceRenderer');
            const ideviceRenderer = new IdeviceRenderer();
            const themeFilesMap = new Map<string, unknown>();
            themeFilesMap.set('icons/check.png', new Uint8Array(0));
            ideviceRenderer.setThemeIconFiles(themeFilesMap);

            // Create PageRenderer with configured IdeviceRenderer
            const configuredRenderer = new PageRenderer(ideviceRenderer);

            const page = createTestPage({
                blocks: [
                    {
                        id: 'block-1',
                        name: 'Test Block',
                        order: 0,
                        components: [],
                        iconName: 'check',
                    },
                ],
            });

            // Use renderPageContent directly
            const content = configuredRenderer.renderPageContent(page, '');

            // Should resolve icon name
            expect(content).toContain('theme/icons/check.png');
        });

        it('should resolve multiple icons in the same page', () => {
            // Create and configure IdeviceRenderer with theme files
            const { IdeviceRenderer } = require('./IdeviceRenderer');
            const ideviceRenderer = new IdeviceRenderer();
            const themeFilesMap = new Map<string, unknown>();
            themeFilesMap.set('icons/info.svg', new Uint8Array(0));
            themeFilesMap.set('icons/warning.png', new Uint8Array(0));
            ideviceRenderer.setThemeIconFiles(themeFilesMap);

            // Create PageRenderer with configured IdeviceRenderer
            const configuredRenderer = new PageRenderer(ideviceRenderer);

            const page = createTestPage({
                blocks: [
                    {
                        id: 'block-1',
                        name: 'Block 1',
                        order: 0,
                        components: [],
                        iconName: 'info',
                    },
                    {
                        id: 'block-2',
                        name: 'Block 2',
                        order: 1,
                        components: [],
                        iconName: 'warning',
                    },
                ],
            });

            const options = createDefaultOptions({
                allPages: [page],
            });

            const html = configuredRenderer.render(page, options);

            // Both icons should be resolved
            expect(html).toContain('theme/icons/info.svg');
            expect(html).toContain('theme/icons/warning.png');
        });
    });

    // Render-time internal-link rewrites for #1927. These run on the rendered HTML so the
    // source feeding content.xml keeps the original exe-node: references.
    describe('replaceInternalLinks (multi-page)', () => {
        const allPages: ExportPage[] = [
            { id: 'page-1', title: 'Home', parentId: null, order: 0, blocks: [] },
            { id: 'page-2', title: 'About', parentId: null, order: 1, blocks: [] },
        ];

        it('resolves exe-node to html/<file> from the index', () => {
            const out = renderer.replaceInternalLinks('<a href="exe-node:page-2">About</a>', allPages, '');
            expect(out).toBe('<a href="html/about.html">About</a>');
        });

        it('resolves exe-node to the index from a subpage (basePath ../)', () => {
            const out = renderer.replaceInternalLinks('<a href="exe-node:page-1">Home</a>', allPages, '../');
            expect(out).toBe('<a href="../index.html">Home</a>');
        });

        it('preserves the #anchor fragment', () => {
            const out = renderer.replaceInternalLinks('<a href="exe-node:page-2#sec">Sec</a>', allPages, '');
            expect(out).toBe('<a href="html/about.html#sec">Sec</a>');
        });

        it('uses the collision-safe filename from pageFilenameMap', () => {
            const map = new Map([['page-2', 'about-2.html']]);
            const out = renderer.replaceInternalLinks('<a href="exe-node:page-2">About</a>', allPages, '', map);
            expect(out).toBe('<a href="html/about-2.html">About</a>');
        });

        it('leaves an unknown target unchanged', () => {
            const out = renderer.replaceInternalLinks('<a href="exe-node:page-999">X</a>', allPages, '');
            expect(out).toBe('<a href="exe-node:page-999">X</a>');
        });

        it('returns content without exe-node links unchanged', () => {
            const content = '<a href="https://example.com">Ext</a>';
            expect(renderer.replaceInternalLinks(content, allPages, '')).toBe(content);
        });

        it('handles empty content', () => {
            expect(renderer.replaceInternalLinks('', allPages, '')).toBe('');
        });

        it('replaces multiple links in a single pass', () => {
            const out = renderer.replaceInternalLinks(
                '<a href="exe-node:page-2">A</a> <a href="exe-node:page-1">H</a>',
                allPages,
                '',
            );
            expect(out).toBe('<a href="html/about.html">A</a> <a href="index.html">H</a>');
        });
    });

    describe('namespaceSinglePageAnchors', () => {
        it('prefixes id on named anchors (a without href)', () => {
            expect(renderer.namespaceSinglePageAnchors('<p><a id="intro">I</a></p>', 'page-2')).toBe(
                '<p><a id="page-2--intro">I</a></p>',
            );
        });

        it('prefixes name on named anchors', () => {
            expect(renderer.namespaceSinglePageAnchors('<p><a name="s1">S</a></p>', 'page-2')).toBe(
                '<p><a name="page-2--s1">S</a></p>',
            );
        });

        it('does not touch anchors that have href (regular links)', () => {
            const c = '<a href="https://example.com" id="link1">E</a>';
            expect(renderer.namespaceSinglePageAnchors(c, 'page-2')).toBe(c);
        });

        it('does not touch non-anchor elements with id', () => {
            const c = '<div id="mydiv">C</div>';
            expect(renderer.namespaceSinglePageAnchors(c, 'page-2')).toBe(c);
        });

        it('handles empty and null content', () => {
            expect(renderer.namespaceSinglePageAnchors('', 'page-1')).toBe('');
            expect((renderer as any).namespaceSinglePageAnchors(null, 'page-1')).toBe(null);
        });

        it('handles content without anchors', () => {
            expect(renderer.namespaceSinglePageAnchors('<p>Just text</p>', 'page-1')).toBe('<p>Just text</p>');
        });
    });

    describe('replaceSinglePageInternalLinks', () => {
        const allPages: ExportPage[] = [
            { id: 'page-1', title: 'Home', parentId: null, order: 0, blocks: [] },
            { id: 'page-2', title: 'About', parentId: null, order: 1, blocks: [] },
        ];

        it('resolves a plain exe-node link to the page section', () => {
            expect(renderer.replaceSinglePageInternalLinks('<a href="exe-node:page-2">A</a>', allPages)).toBe(
                '<a href="#section-page-2">A</a>',
            );
        });

        it('resolves an anchored exe-node link to the namespaced anchor', () => {
            expect(renderer.replaceSinglePageInternalLinks('<a href="exe-node:page-2#intro">A</a>', allPages)).toBe(
                '<a href="#page-2--intro">A</a>',
            );
        });

        it('leaves an unknown target unchanged', () => {
            const c = '<a href="exe-node:nope">X</a>';
            expect(renderer.replaceSinglePageInternalLinks(c, allPages)).toBe(c);
        });

        it('returns content without exe-node links unchanged', () => {
            const c = '<a href="https://example.com">E</a>';
            expect(renderer.replaceSinglePageInternalLinks(c, allPages)).toBe(c);
        });

        it('handles empty content', () => {
            expect(renderer.replaceSinglePageInternalLinks('', allPages)).toBe('');
        });
    });
});
