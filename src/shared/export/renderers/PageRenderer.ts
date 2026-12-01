/**
 * PageRenderer
 *
 * Renders complete HTML pages for export.
 * Generates full HTML5 pages matching legacy Symfony exports:
 * - Proper DOCTYPE and meta tags
 * - Scripts BEFORE CSS (legacy order requirement)
 * - CSS/JS includes for theme and iDevices
 * - Navigation menu structure with main-node class
 * - exe-client-search div with JSON data
 * - Page content with blocks and iDevices
 * - Pagination and license footer inside main
 *
 * This is a TypeScript port of public/app/yjs/exporters/renderers/PageHtmlRenderer.js
 */

import type { ExportPage, PageRenderOptions } from '../interfaces';
import { renderPrintContextScript, type PrintContext } from '../printContext';
import { IdeviceRenderer } from './IdeviceRenderer';
import {
    LIBRARY_PATTERNS,
    ELPX_DOWNLOAD_ONCLICK,
    getLicenseClass,
    formatLicenseText,
    shouldShowLicenseFooter,
    hasSiteFooterContent,
    hasUserFooterContent,
    getLicenseUrl,
    formatShortLicenseText,
} from '../constants';
import { trans } from '../../../services/translation';
import { PASS_SCORE_EVERY_ACTIVITY_META_NAME, PASS_SCORE_META_NAME, normalizePassScore } from '../metadata-properties';
import { JSON_PROPERTY_LIBRARY_EXCLUSIONS, iterateJsonPropertyStrings } from '../utils/jsonPropertyContent';

/**
 * Precomputed lookups shared across a single navigation render so each nav node
 * costs O(1) instead of re-scanning the whole page array. See
 * PageRenderer.buildNavRenderContext.
 */
interface NavRenderContext {
    /** id → page. */
    idIndex: Map<string, ExportPage>;
    /** parentId (or null for roots) → children, in original page order. */
    childrenByParent: Map<string | null, ExportPage[]>;
    /** Memoized visibility check (same semantics as isPageVisible). */
    isVisible: (page: ExportPage) => boolean;
    /** Strict ancestors of the current page. */
    ancestorsOfCurrent: Set<string>;
}

// Matches an opening <a> tag that is a *named anchor* (has id or name) and is NOT a link
// (no href). Used by single-page export to namespace anchor ids so they don't collide when
// every page is merged into one document.
const NAMED_ANCHOR_RE = /<a\s+(?=[^>]*(?:\bid\b|\bname\b)=)(?![^>]*\bhref\b=)[^>]*>/gi;
const ID_NAME_ATTR_RE = /\b(id|name)="([^"]+)"/gi;

/**
 * PageRenderer class
 * Renders complete HTML pages for export
 */
export class PageRenderer {
    private ideviceRenderer: IdeviceRenderer;

    /**
     * @param ideviceRenderer - Renderer for iDevice content
     */
    constructor(ideviceRenderer: IdeviceRenderer | null = null) {
        this.ideviceRenderer = ideviceRenderer || new IdeviceRenderer();
    }

    /**
     * Build the HTML <title> value for a page.
     * Index page uses the project title alone. Inner pages use
     * "Page title | Project title" (falling back to the project title
     * when the page title is empty or duplicates it).
     */
    private buildDocumentTitle(page: ExportPage, projectTitle: string, isIndex: boolean): string {
        if (isIndex) return projectTitle;
        const pageTitle = (page.title || '').trim();
        if (!pageTitle) return projectTitle;
        if (!projectTitle || pageTitle === projectTitle) return pageTitle;
        return `${pageTitle} | ${projectTitle}`;
    }

    /**
     * Check if a property value is truthy (handles both boolean and string "true")
     */
    private isTruthyProperty(value: unknown): boolean {
        return value === true || value === 'true';
    }

    /**
     * Check if a property value is falsy (handles both boolean and string "false")
     */
    private isFalsyProperty(value: unknown): boolean {
        return value === false || value === 'false';
    }

    /**
     * Render a complete HTML page
     * @param page - Page data
     * @param options - Rendering options
     * @returns Complete HTML document
     */
    render(page: ExportPage, options: PageRenderOptions): string {
        const {
            projectTitle = 'eXeLearning',
            language = 'en',
            customStyles = '',
            allPages = [],
            basePath = '',
            isIndex = false,
            usedIdevices = [],
            license = '',
            description = '',
            licenseUrl = '',
            // Page counter options
            totalPages,
            currentPageIndex,
            userFooterContent = '',
            // Export options (with defaults)
            addExeLink = true,
            addPagination = false,
            addPrintButton = false,
            addSearchBox = false,
            addAccessibilityToolbar = false,
            addMathJax = false,
            passScore,
            passScoreEveryActivity = false,
            // Custom head content
            extraHeadContent = '',
            // SCORM-specific options
            isScorm = false,
            scormVersion = '',
            bodyClass = '',
            extraHeadScripts = '',
            onLoadScript = '',
            onUnloadScript = '',
            detectedLibraries: providedDetectedLibraries,
            // Theme files (CSS/JS from theme root directory)
            themeFiles = [],
            // Navigation visibility options (for SCORM/IMS where LMS handles navigation)
            hideNavigation = false,
            hideNavButtons = false,
            // Asset URL transformation map
            assetExportPathMap,
            materialIconDataUris,
            // Application version for generator meta tag
            version,
        } = options;

        const pageTitle = this.buildDocumentTitle(page, projectTitle, isIndex);

        // Detect libraries from original component content and nested JSON rich text.
        // This happens before rendering because protocols and data are transformed later.
        const detectedLibraries = providedDetectedLibraries ?? this.detectLibrariesForPage(page);

        // Render page content (includes exe-package:elp → onclick transformation and,
        // because allPages is provided, the render-time exe-node: → static path rewrite)
        const pageContent = this.renderPageContent(
            page,
            basePath,
            projectTitle,
            assetExportPathMap,
            {
                author: options.author,
                description: options.description,
                license: options.license,
                language: options.language,
                translatedLicense: options.navLabels?.license,
            },
            materialIconDataUris,
            allPages,
            options.pageFilenameMap,
        );

        // Calculate page counter values
        const total = totalPages ?? allPages.length;
        const currentIdx = currentPageIndex ?? allPages.findIndex(p => p.id === page.id);

        // Build body class
        const bodyClassStr = `${bodyClass || 'exe-export exe-web-site'}${addPrintButton ? ' has-print-button' : ''}`;
        const onLoadAttr = onLoadScript ? ` onload="${onLoadScript}"` : '';
        const onUnloadAttr = onUnloadScript ? ` onunload="${onUnloadScript}" onbeforeunload="${onUnloadScript}"` : '';

        // Build page header (with optional page counter and print button)
        const pageHeaderHtml = this.renderPageHeader(page, {
            projectTitle,
            projectSubtitle: options.projectSubtitle,
            currentPageIndex: currentIdx,
            totalPages: total,
            addPagination,
            addPrintButton,
            pageLabel: options.navLabels?.page,
            printLabel: options.navLabels?.print,
            printBasePath: basePath,
            language,
        });

        // Build search box div (only if enabled)
        // Note: Search data is now in a separate search_index.js file, not embedded in the HTML
        const searchBoxHtml = addSearchBox
            ? `<div id="exe-client-search" data-block-order-string="Caja %e" data-no-results-string="Sin resultados.">
</div>`
            : '';

        // Build "Made with eXeLearning" link (only if enabled)
        const madeWithExeHtml = addExeLink ? this.renderMadeWithEXe(language, options.navLabels) : '';

        // Extract page filename map for navigation links (handles title collisions)
        const pageFilenameMap = options.pageFilenameMap;

        // Build navigation HTML (hidden for SCORM/IMS - LMS handles navigation)
        const navHtml = hideNavigation ? '' : this.renderNavigation(allPages, page.id, basePath, pageFilenameMap);

        // Build nav buttons HTML (hidden for SCORM/IMS - LMS handles navigation)
        const navButtonsHtml = hideNavButtons
            ? ''
            : this.renderNavButtons(page, allPages, basePath, options.navLabels, pageFilenameMap);

        return `<!DOCTYPE html>
<html lang="${language}" id="exe-${isIndex ? 'index' : page.id}">
<head>
${this.renderHead({ pageTitle, basePath, usedIdevices, customStyles, extraHeadScripts, isScorm, scormVersion, description, licenseUrl, addAccessibilityToolbar, addMathJax, passScore, passScoreEveryActivity, extraHeadContent, addSearchBox, detectedLibraries, themeFiles, faviconPath: options.faviconPath, faviconType: options.faviconType, version })}
</head>
<body class="${bodyClassStr}"${onLoadAttr}${onUnloadAttr}>
<script>document.body.className+=" js"</script>
<div class="exe-content exe-export pre-js siteNav-hidden">${bodyClassStr.includes('exe-web-site') ? `<a href="#${page.id}" id="skipNav">${trans('Skip to content', {}, language)}</a> ` : ''}${navHtml}<main id="${page.id}" class="page"> ${searchBoxHtml}
${pageHeaderHtml}<div id="page-content-${page.id}" class="page-content">
${pageContent}
</div></main>${navButtonsHtml}
${this.renderFooterSection({ license, licenseUrl, userFooterContent, language, navLabels: options.navLabels })}
</div>
${madeWithExeHtml}
</body>
</html>`;
    }

    /**
     * Render HTML head section
     * Legacy order: SCRIPTS first, then CSS (required for proper initialization)
     * @param options - Head render options
     * @returns HTML head content
     */
    renderHead(options: {
        pageTitle: string;
        basePath: string;
        usedIdevices: string[];
        customStyles?: string;
        extraHeadScripts?: string;
        isScorm?: boolean;
        scormVersion?: string;
        description?: string;
        licenseUrl?: string;
        addAccessibilityToolbar?: boolean;
        addMathJax?: boolean;
        extraHeadContent?: string;
        addSearchBox?: boolean;
        detectedLibraries?: string[];
        themeFiles?: string[];
        faviconPath?: string;
        faviconType?: string;
        version?: string;
        isEpub?: boolean;
        passScore?: number;
        passScoreEveryActivity?: boolean;
    }): string {
        const {
            pageTitle,
            basePath,
            usedIdevices,
            customStyles,
            extraHeadScripts = '',
            isScorm: _isScorm = false,
            description = '',
            licenseUrl = '',
            addAccessibilityToolbar = false,
            addMathJax = false,
            extraHeadContent = '',
            addSearchBox = false,
            detectedLibraries = [],
            themeFiles = [],
            faviconPath = 'libs/favicon.ico',
            faviconType = 'image/x-icon',
            version,
            isEpub = false,
            passScore,
            passScoreEveryActivity = false,
        } = options;

        // Meta tags
        //
        // The pass score travels as a META rather than an inline script because
        // it has to survive EPUB, whose Content Security Policy forbids inline
        // SCRIPT tags, and because the parser sees it before libs/common.js runs.
        let head = `<meta charset="utf-8">
<meta name="generator" content="eXeLearning${version ? ` ${version}` : ''}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="${PASS_SCORE_META_NAME}" content="${normalizePassScore(passScore)}">
${this.renderPassScoreEveryActivityMeta(passScoreEveryActivity)}${licenseUrl ? `<link rel="license" type="text/html" href="${licenseUrl}">\n` : ''}<title>${this.escapeHtml(pageTitle)}</title>`;

        // Favicon
        head += `\n${this.renderFavicon(basePath, faviconPath, faviconType)}`;

        // Description meta if provided
        if (description) {
            head += `\n<meta name="description" content="${this.escapeAttr(description)}">`;
        }

        // SCRIPTS FIRST (legacy order requirement)
        head += `
<script>document.querySelector("html").classList.add("js");</script>`;

        // EPUB guard script (must load before any libraries to prevent duplicate execution errors)
        if (isEpub) {
            head += `<script src="${basePath}libs/exe_epub_guards.js"> </script>`;
        }

        // Core library scripts
        head += `<script src="${basePath}libs/jquery/jquery.min.js"> </script>`;
        head += `<script src="${basePath}libs/common_i18n.js"> </script>`;
        head += `<script src="${basePath}libs/common.js"> </script>`;
        head += `<script src="${basePath}libs/exe_export.js"> </script>`;

        // Search index script (loads before exe_export.js initializes)
        if (addSearchBox) {
            head += `<script src="${basePath}search_index.js"> </script>`;
        }

        head += `<script src="${basePath}libs/bootstrap/bootstrap.bundle.min.js"> </script>`;

        // CSS AFTER scripts (legacy order)
        head += `<link rel="stylesheet" href="${basePath}libs/bootstrap/bootstrap.min.css">`;

        // iDevice-specific scripts and CSS (script before CSS for each)
        const jsScripts = this.ideviceRenderer.getJsScripts(usedIdevices, basePath);
        const cssLinks = this.ideviceRenderer.getCssLinks(usedIdevices, basePath);
        for (let i = 0; i < jsScripts.length; i++) {
            head += `\n${jsScripts[i]}`;
            if (cssLinks[i]) {
                head += cssLinks[i];
            }
        }

        // Content-detected libraries (e.g., exe_lightbox, exe_highlighter, etc.)
        for (const libName of detectedLibraries) {
            const libPattern = LIBRARY_PATTERNS.find(p => p.name === libName);
            if (!libPattern) continue;

            // Add JS files first, then CSS files (legacy order)
            const jsFiles = libPattern.files.filter(f => f.endsWith('.js'));
            const cssFiles = libPattern.files.filter(f => f.endsWith('.css'));

            for (const jsFile of jsFiles) {
                head += `\n<script src="${basePath}libs/${jsFile}"> </script>`;
            }
            for (const cssFile of cssFiles) {
                head += `\n<link rel="stylesheet" href="${basePath}libs/${cssFile}">`;
            }
        }
        // Accessibility toolbar (JS first, then CSS)
        if (addAccessibilityToolbar) {
            head += `\n<script src="${basePath}libs/exe_atools/exe_atools.js"> </script>`;
            head += `<link rel="stylesheet" href="${basePath}libs/exe_atools/exe_atools.css">`;
        }
        // Base CSS and theme
        head += `\n<link rel="stylesheet" href="${basePath}content/css/base.css">`;

        // Theme files: include all JS first, then all CSS, in alphabetical order
        // If themeFiles is empty, fall back to legacy names for backwards compatibility
        if (themeFiles.length > 0) {
            // Sort files alphabetically and separate JS from CSS
            const sortedFiles = [...themeFiles].sort();
            const jsFiles = sortedFiles.filter(f => f.endsWith('.js'));
            const cssFiles = sortedFiles.filter(f => f.endsWith('.css'));

            // JS first (legacy order: scripts before CSS)
            for (const jsFile of jsFiles) {
                head += `<script src="${basePath}theme/${jsFile}"> </script>`;
            }
            // Then CSS
            for (const cssFile of cssFiles) {
                head += `<link rel="stylesheet" href="${basePath}theme/${cssFile}">`;
            }
        } else {
            // Legacy fallback for backwards compatibility
            head += `<script src="${basePath}theme/default.js"> </script>`;
            head += `<link rel="stylesheet" href="${basePath}theme/content.css">`;
        }

        // Custom styles
        if (customStyles) {
            head += `\n<style>\n${customStyles}\n</style>`;
        }

        // MathJax library (for math formulas with accessibility features)
        if (addMathJax) {
            head += `\n<script src="${basePath}libs/exe_math/tex-mml-svg.js"> </script>`;
        }

        // Custom head content (from project properties)
        if (extraHeadContent) {
            head += `\n${extraHeadContent}`;
        }

        // SCORM-specific scripts in head
        if (extraHeadScripts) {
            head += `\n${extraHeadScripts}`;
        }

        return head;
    }

    /**
     * Render navigation menu
     * @param allPages - All pages in the project
     * @param currentPageId - ID of the current page
     * @param basePath - Base path for links
     * @returns Navigation HTML
     */
    renderNavigation(
        allPages: ExportPage[],
        currentPageId: string,
        basePath: string,
        pageFilenameMap?: Map<string, string>,
    ): string {
        // Precompute indices ONCE per navigation render. The previous
        // implementation re-scanned the full page array for every nav node
        // (children filter + recursive visibility/ancestry walks, each doing an
        // O(n) find per level), making rendering O(n²·depth) per page and the
        // whole HTML5 export/preview O(n³·depth). For courses with hundreds of
        // pages that dominated export time on the browser main thread. The
        // precomputed structures below make navigation O(n) per page with
        // identical output.
        const ctx = this.buildNavRenderContext(allPages, currentPageId);
        const rootPages = ctx.childrenByParent.get(null) ?? [];

        let html = '<nav id="siteNav">\n<ul>\n';
        for (const page of rootPages) {
            html += this.renderNavItemFast(page, allPages, currentPageId, basePath, pageFilenameMap, ctx);
        }
        html += '</ul>\n</nav>';

        return html;
    }

    /**
     * Build the per-render navigation index: an id→page map, a parentId→children
     * map (preserving page array order; root pages keyed under `null`), a
     * memoized visibility cache, and the set of the current page's ancestors.
     * This collapses the repeated O(n) scans in renderNavItem/isPageVisible/
     * isAncestorOf into a single O(n) pass with O(1) lookups thereafter.
     */
    private buildNavRenderContext(allPages: ExportPage[], currentPageId: string): NavRenderContext {
        const idIndex = new Map<string, ExportPage>();
        const childrenByParent = new Map<string | null, ExportPage[]>();
        const rootId = allPages[0]?.id;

        for (const page of allPages) {
            idIndex.set(page.id, page);
            const key = page.parentId ?? null;
            const bucket = childrenByParent.get(key);
            if (bucket) {
                bucket.push(page);
            } else {
                childrenByParent.set(key, [page]);
            }
        }

        const visibleCache = new Map<string, boolean>();
        const isVisible = (page: ExportPage): boolean => {
            const cached = visibleCache.get(page.id);
            if (cached !== undefined) return cached;
            let result: boolean;
            if (page.id === rootId) {
                result = true;
            } else if (this.isFalsyProperty(page.properties?.visibility)) {
                result = false;
            } else if (page.parentId) {
                const parent = idIndex.get(page.parentId);
                result = parent ? isVisible(parent) : true;
            } else {
                result = true;
            }
            visibleCache.set(page.id, result);
            return result;
        };

        // Ancestor chain of the current page (strict ancestors only), with a
        // cycle guard so malformed parent links cannot loop forever.
        const ancestorsOfCurrent = new Set<string>();
        let cursor = idIndex.get(currentPageId);
        while (cursor?.parentId && !ancestorsOfCurrent.has(cursor.parentId)) {
            ancestorsOfCurrent.add(cursor.parentId);
            cursor = idIndex.get(cursor.parentId);
        }

        return { idIndex, childrenByParent, isVisible, ancestorsOfCurrent };
    }

    /**
     * Optimized counterpart to renderNavItem that uses the precomputed
     * NavRenderContext. Output is byte-for-byte identical to renderNavItem;
     * only the lookups differ (O(1) map access instead of O(n) array scans).
     */
    private renderNavItemFast(
        page: ExportPage,
        allPages: ExportPage[],
        currentPageId: string,
        basePath: string,
        pageFilenameMap: Map<string, string> | undefined,
        ctx: NavRenderContext,
    ): string {
        if (!ctx.isVisible(page)) {
            return '';
        }

        const children = (ctx.childrenByParent.get(page.id) ?? []).filter(child => ctx.isVisible(child));
        const isCurrent = page.id === currentPageId;
        const hasChildren = children.length > 0;
        const isAncestor = ctx.ancestorsOfCurrent.has(page.id);
        const isFirstPage = page.id === allPages[0]?.id;

        const liClass = isCurrent ? ' class="active"' : isAncestor ? ' class="current-page-parent"' : '';
        const link = this.getPageLink(page, allPages, basePath, pageFilenameMap);

        const linkClasses: string[] = [];
        if (isCurrent) linkClasses.push('active');
        if (isFirstPage) linkClasses.push('main-node');
        linkClasses.push(hasChildren ? 'daddy' : 'no-ch');

        if (this.isPageHighlighted(page)) {
            linkClasses.push('highlighted-link');
        }

        let html = `<li${liClass}>`;
        html += ` <a href="${link}" class="${linkClasses.join(' ')}">${this.escapeHtml(page.title)}</a>\n`;

        if (hasChildren) {
            html += '<ul class="other-section">\n';
            for (const child of children) {
                html += this.renderNavItemFast(child, allPages, currentPageId, basePath, pageFilenameMap, ctx);
            }
            html += '</ul>\n';
        }

        html += '</li>\n';
        return html;
    }

    /**
     * Render a single navigation item (recursive for children).
     *
     * Public entry point kept for backward compatibility; it builds a
     * NavRenderContext on demand and delegates to the optimized renderer so
     * there is a single source of truth for the markup. Callers rendering a
     * whole tree should prefer renderNavigation, which builds the context once
     * and reuses it across every node.
     *
     * @param page - Page to render
     * @param allPages - All pages
     * @param currentPageId - Current page ID
     * @param basePath - Base path
     * @param pageFilenameMap - Map of page IDs to unique filenames (optional)
     * @returns Navigation item HTML
     */
    renderNavItem(
        page: ExportPage,
        allPages: ExportPage[],
        currentPageId: string,
        basePath: string,
        pageFilenameMap?: Map<string, string>,
    ): string {
        const ctx = this.buildNavRenderContext(allPages, currentPageId);
        return this.renderNavItemFast(page, allPages, currentPageId, basePath, pageFilenameMap, ctx);
    }

    /**
     * Check if a page is an ancestor of another
     * @param ancestorId - Potential ancestor ID
     * @param childId - Child ID
     * @param allPages - All pages
     * @returns True if ancestorId is an ancestor of childId
     */
    isAncestorOf(ancestorId: string, childId: string, allPages: ExportPage[]): boolean {
        const child = allPages.find(p => p.id === childId);
        if (!child?.parentId) return false;
        if (child.parentId === ancestorId) return true;
        return this.isAncestorOf(ancestorId, child.parentId, allPages);
    }

    /**
     * Check if a page is visible in export
     * First page is always visible regardless of visibility setting.
     * If a parent is hidden, all its children are also hidden.
     * @param page - Page to check
     * @param allPages - All pages
     * @returns True if page should be visible
     */
    isPageVisible(page: ExportPage, allPages: ExportPage[]): boolean {
        // First page is always visible
        if (page.id === allPages[0]?.id) {
            return true;
        }

        // Check this page's visibility property
        if (this.isFalsyProperty(page.properties?.visibility)) {
            return false;
        }

        // Check if any ancestor is hidden (recursive)
        if (page.parentId) {
            const parent = allPages.find(p => p.id === page.parentId);
            if (parent && !this.isPageVisible(parent, allPages)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Filter pages to only include visible ones
     * @param pages - All pages
     * @returns Pages that should be visible in navigation and exports
     */
    getVisiblePages(pages: ExportPage[]): ExportPage[] {
        return pages.filter(page => this.isPageVisible(page, pages));
    }

    /**
     * Check if a page has highlight property enabled
     * @param page - Page to check
     * @returns True if page should be highlighted in navigation
     */
    isPageHighlighted(page: ExportPage): boolean {
        return this.isTruthyProperty(page.properties?.highlight);
    }

    /**
     * Check if a page's title should be hidden
     * @param page - Page to check
     * @returns True if page title should be hidden
     */
    shouldHidePageTitle(page: ExportPage): boolean {
        return this.isTruthyProperty(page.properties?.hidePageTitle);
    }

    /**
     * Get effective page title (respects editableInPage + titlePage properties)
     * If editableInPage is true and titlePage is set, use titlePage
     * Otherwise use the default page title
     * @param page - Page to get title for
     * @returns Effective title string
     */
    getEffectivePageTitle(page: ExportPage): string {
        if (this.isTruthyProperty(page.properties?.editableInPage)) {
            const titlePage = page.properties?.titlePage as string;
            if (titlePage) return titlePage;
        }
        return page.title;
    }

    /**
     * Get page link URL
     * @param page - Page
     * @param allPages - All pages
     * @param basePath - Base path
     * @param pageFilenameMap - Map of page IDs to unique filenames (optional, handles title collisions)
     * @returns Link URL
     */
    getPageLink(
        page: ExportPage,
        allPages: ExportPage[],
        basePath: string,
        pageFilenameMap?: Map<string, string>,
    ): string {
        const isFirstPage = page.id === allPages[0]?.id;
        if (isFirstPage) {
            return basePath ? `${basePath}index.html` : 'index.html';
        }
        // Use unique filename from map if available (already includes .html),
        // otherwise generate from title (need to add .html)
        const mapFilename = pageFilenameMap?.get(page.id);
        const filename = mapFilename || `${this.sanitizeFilename(page.title)}.html`;
        return `${basePath}html/${filename}`;
    }

    /**
     * Sanitize title for use as filename
     * @param title - Title to sanitize
     * @returns Sanitized filename
     */
    sanitizeFilename(title: string): string {
        if (!title) return 'page';
        return title
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') // Remove accents
            .replace(/[^a-z0-9\s-]/g, '')
            .replace(/\s+/g, '-')
            .substring(0, 50);
    }

    /** A font-independent, accessible print action shared by all web export layouts. */
    private renderPrintButton(label: string, basePath: string): string {
        const title = this.escapeHtml(label);
        const root = this.escapeHtml(basePath);
        // Match archive keys so both blob preview and thumbnail CSS inliners find it.
        const cssRoot = root === './' ? '' : root;
        return `<link rel="stylesheet" href="${cssRoot}libs/exe_print/button.css"><div class="exe-print-action"><button type="button" class="btn-print" id="exe-print-btn" data-print-root="${root}" title="${title}" aria-label="${title}"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z"/></svg><span class="sr-av">${title}</span></button></div>\n`;
    }

    /** Render the page counter, package title, subtitle and page title. */
    renderPageHeader(
        page: ExportPage,
        options: {
            projectTitle: string;
            projectSubtitle?: string;
            currentPageIndex: number;
            totalPages: number;
            addPagination?: boolean;
            addPrintButton?: boolean;
            pageLabel?: string;
            printLabel?: string;
            printBasePath?: string;
            language?: string;
        },
    ): string {
        const {
            projectTitle,
            projectSubtitle,
            currentPageIndex,
            totalPages,
            addPagination,
            addPrintButton,
            pageLabel,
            language = 'en',
        } = options;

        // Page counter is only shown if addPagination is true
        const pageCounterHtml = addPagination
            ? ` <p class="page-counter"> <span class="page-counter-label">${pageLabel || 'Page'} </span><span class="page-counter-content"> <strong class="page-counter-current-page">${currentPageIndex + 1}</strong><span class="page-counter-sep">/</span><strong class="page-counter-total">${totalPages}</strong></span></p>\n`
            : '';

        const effectivePrintLabel = options.printLabel || trans('Print', {}, language);
        const printButtonHtml = addPrintButton
            ? this.renderPrintButton(effectivePrintLabel, options.printBasePath || './')
            : '';

        // Check if page title should be hidden and get effective title
        const hideTitle = this.shouldHidePageTitle(page);
        const effectiveTitle = this.getEffectivePageTitle(page);
        // Use sr-av class on .page-title for hiding (matches legacy Symfony approach)
        // This ensures title stays hidden even when theme JS (flux, neo, nova, zen)
        // moves the .page-title element out of .page-header via movePageTitle()
        const pageTitleClass = hideTitle ? 'page-title sr-av' : 'page-title';

        // Render subtitle if present
        const subtitleHtml = projectSubtitle
            ? `\n<p class="package-subtitle">${this.escapeHtml(projectSubtitle)}</p>`
            : '';

        // Wrap headers in main-header so theme JS (e.g., flux movePageTitle) can find them
        // Theme JS looks for '.main-header .page-header' to move title into .page-content
        // Note: page-counter is inside main-header for CSS compatibility with legacy themes
        return `<header class="main-header">${pageCounterHtml}${printButtonHtml}
<div class="package-header"><p class="package-title">${this.escapeHtml(projectTitle)}</p>${subtitleHtml}</div>
<div class="page-header"><h1 class="${pageTitleClass}">${this.escapeHtml(effectiveTitle)}</h1></div>
</header>`;
    }

    /**
     * Render page content (blocks with iDevices)
     * @param page - Page
     * @param basePath - Base path
     * @param projectTitle - Project title (for exe-package:elp transformation)
     * @param assetExportPathMap - Map of asset UUID to export path for URL transformation
     * @returns Content HTML
     */
    renderPageContent(
        page: ExportPage,
        basePath: string,
        projectTitle?: string,
        assetExportPathMap?: Map<string, string>,
        metadata?: {
            author?: string;
            description?: string;
            license?: string;
            language?: string;
            translatedLicense?: string;
        },
        materialIconDataUris?: Map<string, string>,
        allPages?: ExportPage[],
        pageFilenameMap?: Map<string, string>,
    ): string {
        let html = '';

        for (const block of page.blocks || []) {
            html += this.ideviceRenderer.renderBlock(block, {
                basePath,
                includeDataAttributes: true,
                assetExportPathMap,
                materialIconDataUris,
            });
        }

        // Transform exe-package:elp protocol to onclick handler (for download-source-file)
        // This is done here at render time, not during preprocessing, so the XML keeps the original protocol
        if (projectTitle) {
            html = this.replaceElpxProtocol(html, projectTitle);
        }

        // Rewrite exe-node: internal links to their static export paths. Like the
        // exe-package:elp transform above, this happens at render time (not during
        // preprocessing) so the re-editable content.xml keeps the original exe-node:
        // references and survives an export → re-import round trip (#1927).
        // Only applies for multi-page exports, which pass allPages; the single-page
        // export handles its own anchor-based rewrite in renderSinglePage().
        if (allPages && allPages.length > 0) {
            html = this.replaceInternalLinks(html, allPages, basePath, pageFilenameMap);
        }

        // Sync project properties for download-source-file and similar iDevices
        if (html.includes('exe-prop-')) {
            const safeTitle = this.escapeHtml(projectTitle || '-');
            const safeAuthor = this.escapeHtml(metadata?.author || '-');
            const safeDesc = this.escapeHtml(metadata?.description || '-');
            const safeLicense = this.escapeHtml(metadata?.license ? formatShortLicenseText(metadata.license) : '-');

            let safeLicenseHtml = safeLicense;
            if (metadata?.license) {
                const shortText = formatShortLicenseText(metadata.license);
                const isStandardCC = shortText.startsWith('Creative Commons');

                if (isStandardCC) {
                    const licenseUrl = getLicenseUrl(metadata.license);
                    if (licenseUrl) {
                        const cssClass = getLicenseClass(metadata.license);
                        const classAttr = cssClass ? ` class="${cssClass}"` : '';
                        safeLicenseHtml = `<a href="${licenseUrl}" rel="license"${classAttr}><span></span>${safeLicense}</a>`;
                    }
                } else if (
                    ['propietary license', 'not appropriate', 'public domain'].includes(
                        metadata.license.toLowerCase().trim(),
                    )
                ) {
                    let displayName = metadata.license;
                    if (metadata.license.toLowerCase().trim() === 'propietary license')
                        displayName = 'Proprietary license';
                    if (metadata.license.toLowerCase().trim() === 'not appropriate') displayName = 'Not appropriate';
                    if (metadata.license.toLowerCase().trim() === 'public domain') displayName = 'Public domain';
                    safeLicenseHtml = this.escapeHtml(
                        metadata.translatedLicense || trans(displayName, {}, metadata.language),
                    );
                }
            }

            // Strip out the read-only classes from the <td> wrappers just in case they slipped through
            html = html.replace(/<td class="mceNonEditable exe-prop-locked\s*"[^>]*>/g, '<td>');

            html = html.replace(
                /<span class="exe-prop-title[^>]*>.*?<\/span>/g,
                `<span class="exe-prop-title">${safeTitle}</span>`,
            );
            html = html.replace(
                /<span class="exe-prop-author[^>]*>.*?<\/span>/g,
                `<span class="exe-prop-author">${safeAuthor}</span>`,
            );
            html = html.replace(
                /<span class="exe-prop-description[^>]*>.*?<\/span>/g,
                `<span class="exe-prop-description">${safeDesc}</span>`,
            );
            html = html.replace(
                /<span class="exe-prop-license[^>]*>[\s\S]*?(?=<\/td>|<\/p>|<\/div>|<\/li>|$)/g,
                `<span class="exe-prop-license">${safeLicenseHtml}</span>`,
            );
        }

        return html;
    }

    /**
     * Collect all content from a page's components (for library detection)
     * @param page - Page to collect content from
     * @returns Combined HTML content from all components
     */
    collectPageContent(page: ExportPage): string {
        const parts: string[] = [];
        for (const block of page.blocks || []) {
            for (const component of block.components || []) {
                if (component.content) {
                    parts.push(component.content);
                }
            }
        }
        return parts.join('\n');
    }

    /**
     * Collect string values nested in JSON iDevice properties.
     * Rich text fields can appear at different depths depending on the iDevice.
     */
    private collectPagePropertyContent(page: ExportPage): string {
        const parts: string[] = [];
        for (const block of page.blocks || []) {
            for (const component of block.components || []) {
                for (const value of iterateJsonPropertyStrings(component.properties)) {
                    parts.push(value);
                }
            }
        }
        return parts.join('\n');
    }

    /**
     * Replace exe-package:elp protocol with client-side download handler
     * This enables the download-source-file iDevice to generate ELPX files on-the-fly
     *
     * @param content - HTML content
     * @param projectTitle - Project title for the download filename
     * @returns Content with exe-package:elp replaced with onclick handler
     */
    replaceElpxProtocol(content: string, projectTitle: string): string {
        if (!content?.includes('exe-package:elp')) {
            return content;
        }

        // Replace href="exe-package:elp" with onclick handler
        let result = content.replace(/href="exe-package:elp"/g, `href="#" onclick="${ELPX_DOWNLOAD_ONCLICK}"`);

        // Replace download="exe-package:elp-name" with actual filename
        const safeTitle = this.escapeHtml(projectTitle);
        result = result.replace(/download="exe-package:elp-name"/g, `download="${safeTitle}.elpx"`);

        return result;
    }

    /**
     * Rewrite exe-node: internal links to their static export paths at render time.
     *
     * Reuses getPageLink() — the same helper that builds navigation links — so internal
     * links and nav links stay consistent (single source of truth). basePath already
     * encodes from-subpage relativity ('' on index, '../' on subpages). The #anchor
     * fragment, if any, is preserved. Unknown targets are left untouched (external link
     * or stale reference) so nothing is silently dropped.
     *
     * Kept out of preprocessPagesForExport so the source HTML that feeds content.xml
     * keeps the exe-node: protocol and survives an export → re-import round trip (#1927).
     *
     * @param content - Rendered page HTML
     * @param allPages - All export pages (used to resolve the target and its filename)
     * @param basePath - Base path of the current page ('' for index, '../' for subpages)
     * @param pageFilenameMap - Collision-safe page id → filename map
     * @returns HTML with exe-node: links replaced by static export paths
     */
    replaceInternalLinks(
        content: string,
        allPages: ExportPage[],
        basePath: string,
        pageFilenameMap?: Map<string, string>,
    ): string {
        if (!content?.includes('exe-node:')) {
            return content;
        }

        return content.replace(/href=["']exe-node:([^"']+)["']/gi, (match, pageIdWithAnchor) => {
            const hashIdx = pageIdWithAnchor.indexOf('#');
            const pageId = hashIdx !== -1 ? pageIdWithAnchor.substring(0, hashIdx) : pageIdWithAnchor;
            const anchorFragment = hashIdx !== -1 ? pageIdWithAnchor.substring(hashIdx) : '';

            const target = allPages.find(p => p.id === pageId);
            if (!target) {
                console.warn(`[PageRenderer] Internal link target not found: ${pageId}`);
                return match;
            }

            const url = this.getPageLink(target, allPages, basePath, pageFilenameMap);
            return `href="${url}${anchorFragment}"`;
        });
    }

    /**
     * Prefix id/name attributes on named anchors (<a> without href) with the page id.
     * Single-page export merges every page into one document, so anchor ids like "intro"
     * on different pages would collide; e.g. <a id="intro"> on page "page-2" becomes
     * <a id="page-2--intro">. Applied at render time so content.xml keeps the raw ids.
     *
     * @param content - Rendered page HTML
     * @param pageId - Id of the page the content belongs to
     * @returns HTML with named-anchor ids/names namespaced
     */
    namespaceSinglePageAnchors(content: string, pageId: string): string {
        if (!content) return content;
        return content.replace(NAMED_ANCHOR_RE, match =>
            match.replace(ID_NAME_ATTR_RE, (_, attr, value) => `${attr}="${pageId}--${value}"`),
        );
    }

    /**
     * Rewrite exe-node: internal links to in-page anchors for single-page export.
     * A link carrying its own anchor (exe-node:pageId#anchor) resolves to the namespaced
     * anchor (#pageId--anchor, matching namespaceSinglePageAnchors); without an anchor it
     * resolves to the page section (#section-pageId). Unknown targets are left untouched.
     * Applied at render time so content.xml keeps the raw exe-node: references (#1927).
     *
     * @param content - Rendered page HTML
     * @param allPages - All export pages (used to validate the target id)
     * @returns HTML with exe-node: links replaced by in-page anchors
     */
    replaceSinglePageInternalLinks(content: string, allPages: ExportPage[]): string {
        if (!content?.includes('exe-node:')) {
            return content;
        }

        const pageIds = new Set(allPages.map(p => p.id));

        return content.replace(/href=["']exe-node:([^"']+)["']/gi, (match, pageIdWithAnchor) => {
            const hashIdx = pageIdWithAnchor.indexOf('#');
            const pageId = hashIdx !== -1 ? pageIdWithAnchor.substring(0, hashIdx) : pageIdWithAnchor;
            const anchor = hashIdx !== -1 ? pageIdWithAnchor.substring(hashIdx + 1) : '';

            if (!pageIds.has(pageId)) {
                console.warn(`[PageRenderer] Internal link target not found: ${pageId}`);
                return match;
            }

            // With an anchor: jump to the namespaced anchor; without: jump to the section.
            return anchor ? `href="#${pageId}--${anchor}"` : `href="#section-${pageId}"`;
        });
    }

    /**
     * Render navigation buttons (prev/next links).
     * Uses pre-translated labels resolved at export time from XLF translations,
     * so the exported HTML already contains the correct text for the content language.
     * @param page - Current page
     * @param allPages - All pages
     * @param basePath - Base path
     * @param navLabels - Translated labels ({ previous, next }); defaults to English
     * @param pageFilenameMap - Optional map for collision-safe filenames
     * @returns Navigation buttons HTML
     */
    renderNavButtons(
        page: ExportPage,
        allPages: ExportPage[],
        basePath: string,
        navLabels?: { previous: string; next: string },
        pageFilenameMap?: Map<string, string>,
    ): string {
        const prevLabel = navLabels?.previous || 'Previous';
        const nextLabel = navLabels?.next || 'Next';

        const currentIndex = allPages.findIndex(p => p.id === page.id);
        const prevPage = currentIndex > 0 ? allPages[currentIndex - 1] : null;
        const nextPage = currentIndex < allPages.length - 1 ? allPages[currentIndex + 1] : null;

        const parts: string[] = ['<div class="nav-buttons">'];

        if (prevPage) {
            const link = this.getPageLink(prevPage, allPages, basePath, pageFilenameMap);
            parts.push(
                `<a href="${link}" title="${prevLabel}" class="nav-button nav-button-left"><span>${prevLabel}</span></a>`,
            );
        } else {
            parts.push(`<span class="nav-button nav-button-left" aria-hidden="true"><span>${prevLabel}</span></span>`);
        }

        if (nextPage) {
            const link = this.getPageLink(nextPage, allPages, basePath, pageFilenameMap);
            parts.push(
                `<a href="${link}" title="${nextLabel}" class="nav-button nav-button-right"><span>${nextLabel}</span></a>`,
            );
        } else {
            parts.push(`<span class="nav-button nav-button-right" aria-hidden="true"><span>${nextLabel}</span></span>`);
        }

        parts.push('</div>');
        return parts.join('\n');
    }

    /**
     * Render pagination (prev/next links) - legacy method kept for backward compatibility
     * @param page - Current page
     * @param allPages - All pages
     * @param basePath - Base path
     * @param language - Language for button text translation
     * @returns Pagination HTML
     * @deprecated Use renderNavButtons instead
     */
    renderPagination(page: ExportPage, allPages: ExportPage[], basePath: string): string {
        return this.renderNavButtons(page, allPages, basePath);
    }

    /**
     * Render complete footer section with license and optional user content
     * @param options - Footer options
     * @returns Footer HTML with siteFooter wrapper
     */
    renderFooterSection(options: {
        license: string;
        licenseUrl?: string;
        userFooterContent?: string;
        language?: string;
        navLabels?: { license?: string; licenseLabel?: string };
    }): string {
        const { license, licenseUrl = '', userFooterContent, language = 'en', navLabels } = options;

        let userFooterHtml = '';
        // Whitespace-only footer content is treated as no content at all
        if (hasUserFooterContent(userFooterContent)) {
            userFooterHtml = `<div id="siteUserFooter"> <div>${userFooterContent}</div>\n</div>`;
        }

        // Skip license section for:
        // - Empty license (no license specified, legacy content with unknown license)
        // - "propietary license" and "not appropriate" (no meaningful license to display)
        if (!shouldShowLicenseFooter(license)) {
            // Tag footers with neither license nor user content so CSS can hide them
            const emptyClass = hasSiteFooterContent(license, userFooterContent) ? '' : ' class="siteFooter-empty"';
            return `<footer id="siteFooter"${emptyClass}><div id="siteFooterContent">${userFooterHtml}</div></footer>`;
        }

        const licenseText = formatLicenseText(license);
        const translatedLicenseText = navLabels?.license || trans(licenseText, {}, language);
        const licenseClass = getLicenseClass(license);
        const licenseLabel = navLabels?.licenseLabel || trans('License', {}, language);

        // If there's a license URL, create a link; otherwise, just show the text
        const licenseContent = licenseUrl
            ? `<a href="${licenseUrl}" class="license">${translatedLicenseText}</a>`
            : `<span class="license">${translatedLicenseText}</span>`;

        return `<footer id="siteFooter"><div id="siteFooterContent"> <div id="packageLicense" class="${licenseClass}"> <p> <span class="license-label">${licenseLabel}: </span>${licenseContent}</p>
</div>
${userFooterHtml}</div></footer>`;
    }

    /**
     * Render "Made with eXeLearning" credit in the document language.
     * @param language - Document language code (e.g. 'es', 'en')
     * @param navLabels - Pre-translated labels (browser-side exports supply these via fetchNavLabels)
     * @returns Made with eXe HTML
     */
    renderMadeWithEXe(language: string = 'en', navLabels?: { madeWith?: string; newWindow?: string }): string {
        const madeWithText = navLabels?.madeWith || trans('Made with eXeLearning', {}, language);
        const newWindowText = navLabels?.newWindow || trans('New window', {}, language);
        return `<p id="made-with-eXe"> <a href="https://exelearning.net/" target="_blank" rel="noopener"> <span>${madeWithText} <span>(${newWindowText})</span></span></a></p>`;
    }

    /**
     * Render license div (inside main, before pagination)
     * @param options - License options
     * @returns License HTML
     * @deprecated Use renderFooterSection instead
     */
    renderLicense(options: { author: string; license: string; licenseUrl?: string }): string {
        const { license, licenseUrl = '' } = options;

        // Skip license for empty, "propietary license", and "not appropriate"
        if (!shouldShowLicenseFooter(license)) {
            return '';
        }

        // If there's a license URL, create a link; otherwise, just show the text
        const licenseContent = licenseUrl
            ? `<a rel="license" href="${licenseUrl}">${this.escapeHtml(license)}</a>`
            : `<span>${this.escapeHtml(license)}</span>`;

        return `<div id="packageLicense" class="${getLicenseClass(license)}">
<p><span>Licensed under the</span> ${licenseContent}</p>
</div>`;
    }

    /**
     * Render footer section (legacy method, kept for backward compatibility)
     * @param options - Footer options
     * @returns Footer HTML
     * @deprecated Use renderFooterSection instead
     */
    renderFooter(options: { author: string; license: string }): string {
        return this.renderLicense({ ...options, licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' });
    }

    /**
     * Generate search data JSON for client-side search functionality
     * @param allPages - All pages in the project
     * @param _basePath - Base path for URLs (unused but kept for API compatibility)
     * @param pageFilenameMap - Map of page IDs to unique filenames (optional, handles title collisions)
     * @returns JSON string with page structure
     */
    generateSearchData(allPages: ExportPage[], _basePath: string, pageFilenameMap?: Map<string, string>): string {
        const pagesData: Record<string, unknown> = {};

        for (let i = 0; i < allPages.length; i++) {
            const page = allPages[i];
            const isIndex = i === 0;
            const prevPage = i > 0 ? allPages[i - 1] : null;
            const nextPage = i < allPages.length - 1 ? allPages[i + 1] : null;

            // Use unique filename from map if available, otherwise generate from title
            const mapFilename = pageFilenameMap?.get(page.id);
            const fileName = isIndex ? 'index.html' : mapFilename || `${this.sanitizeFilename(page.title)}.html`;
            const fileUrl = isIndex ? 'index.html' : `html/${fileName}`;

            const blocksData: Record<string, unknown> = {};
            for (const block of page.blocks || []) {
                const idevicesData: Record<string, unknown> = {};
                for (let j = 0; j < (block.components || []).length; j++) {
                    const component = block.components[j];
                    idevicesData[component.id] = {
                        order: j + 1,
                        htmlView: component.content || '',
                        jsonProperties: JSON.stringify(component.properties || {}),
                    };
                }
                blocksData[block.id] = {
                    name: block.name || '',
                    order: block.order || 1,
                    idevices: idevicesData,
                };
            }

            pagesData[page.id] = {
                name: page.title,
                isIndex,
                fileName,
                fileUrl,
                prePageId: prevPage?.id || null,
                nextPageId: nextPage?.id || null,
                blocks: blocksData,
            };
        }

        return JSON.stringify(pagesData);
    }

    /**
     * Generate the content for search_index.js file
     * @param allPages - All pages in the project
     * @param basePath - Base path for URLs
     * @param pageFilenameMap - Map of page IDs to unique filenames (optional, handles title collisions)
     * @returns JavaScript file content with window.exeSearchData assignment
     */
    generateSearchIndexFile(allPages: ExportPage[], basePath: string, pageFilenameMap?: Map<string, string>): string {
        const searchDataJson = this.generateSearchData(allPages, basePath, pageFilenameMap);
        return `window.exeSearchData = ${searchDataJson};`;
    }

    /**
     * Render favicon link tag
     * @param basePath - Base path for links
     * @param faviconPath - Path to favicon file
     * @param faviconType - MIME type of favicon
     * @returns Link tag HTML
     */
    renderFavicon(
        basePath: string,
        faviconPath: string = 'libs/favicon.ico',
        faviconType: string = 'image/x-icon',
    ): string {
        const faviconHref = `${basePath}${faviconPath}`;
        return `<link rel="icon" type="${this.escapeAttr(faviconType)}" href="${this.escapeAttr(faviconHref)}">`;
    }

    /**
     * META telling the SCORM runtimes to pass a page only when every activity
     * reaches its own mark. Written only when the author asked for it: a page
     * without it is judged by the weighted mean of the marks, as every page was
     * before the option existed.
     * @param enabled - The project's passScoreEveryActivity option
     * @returns The META tag and a line break, or an empty string
     */
    renderPassScoreEveryActivityMeta(enabled?: boolean): string {
        return enabled ? `<meta name="${PASS_SCORE_EVERY_ACTIVITY_META_NAME}" content="true">\n` : '';
    }

    /**
     * Render a single-page HTML document with all pages
     * @param allPages - All pages in the project
     * @param options - Rendering options
     * @returns Complete HTML document
     */
    renderSinglePage(
        allPages: ExportPage[],
        options: {
            projectTitle?: string;
            projectSubtitle?: string;
            language?: string;
            customStyles?: string;
            usedIdevices?: string[];
            author?: string;
            license?: string;
            licenseUrl?: string;
            description?: string;
            faviconPath?: string;
            faviconType?: string;
            detectedLibraries?: string[];
            addMathJax?: boolean;
            linkToElp?: boolean;
            addAccessibilityToolbar?: boolean;
            passScore?: number;
            passScoreEveryActivity?: boolean;
            version?: string;
            addExeLink?: boolean;
            addPrintButton?: boolean;
            userFooterContent?: string;
            navLabels?: Partial<PageRenderOptions['navLabels']>;
            materialIconDataUris?: Map<string, string>;
            printContext?: PrintContext;
            assetExportPathMap?: Map<string, string>;
            /** The style's root .js and .css files; style.js and style.css when not given. */
            themeFiles?: string[];
        } = {},
    ): string {
        const {
            projectTitle = 'eXeLearning',
            projectSubtitle = '',
            language = 'en',
            customStyles = '',
            usedIdevices = [],
            license = '',
            licenseUrl = '',
            description = '',
            faviconPath = 'libs/favicon.ico',
            faviconType = 'image/x-icon',
            addExeLink = true,
            addPrintButton = false,
            userFooterContent = '',
            version,
            detectedLibraries = [],
            addMathJax = false,
            addAccessibilityToolbar = false,
            passScore,
            passScoreEveryActivity = false,
            navLabels,
            materialIconDataUris,
            assetExportPathMap,
            themeFiles = [],
        } = options;

        let contentHtml = '';
        const effectiveDetectedLibraries =
            detectedLibraries.length > 0 ? detectedLibraries : this.detectContentLibrariesForPages(allPages);

        for (const page of allPages) {
            // Check if page title should be hidden and get effective title
            const hideTitle = this.shouldHidePageTitle(page);
            const effectiveTitle = this.getEffectivePageTitle(page);
            // Use sr-av class on .page-title for hiding (matches legacy Symfony approach)
            // This ensures title stays hidden even when theme JS (flux, neo, nova, zen)
            // moves the .page-title element out of .page-header via movePageTitle()
            const pageTitleClass = hideTitle ? 'page-title sr-av' : 'page-title';

            // Render the section content WITHOUT allPages so the multi-page exe-node:
            // rewrite is skipped; single-page uses its own anchor-based rewrite instead.
            let sectionContent = this.renderPageContent(
                page,
                '',
                projectTitle,
                assetExportPathMap,
                {
                    author: options.author,
                    description: options.description,
                    license: options.license,
                    language: options.language,
                    translatedLicense: navLabels?.license,
                },
                materialIconDataUris,
            );
            // Namespace this page's named anchors, then resolve exe-node: links to in-page
            // anchors — both at render time so content.xml keeps the raw source (#1927).
            sectionContent = this.namespaceSinglePageAnchors(sectionContent, page.id);
            sectionContent = this.replaceSinglePageInternalLinks(sectionContent, allPages);

            // Single-page sections use main-header > page-header structure for CSS compatibility
            contentHtml += `<section id="section-${page.id}">
<header class="main-header">
<div class="page-header">
<h1 class="${pageTitleClass}">${this.escapeHtml(effectiveTitle)}</h1>
</div>
</header>
<div class="page-content">
${sectionContent}
</div>
</section>\n`;
        }

        // Build head with scripts first, then CSS (legacy order)
        const jsScripts = this.ideviceRenderer.getJsScripts(usedIdevices, '');
        const cssLinks = this.ideviceRenderer.getCssLinks(usedIdevices, '');

        let ideviceIncludes = '';
        for (let i = 0; i < jsScripts.length; i++) {
            ideviceIncludes += `\n${jsScripts[i]}`;
            if (cssLinks[i]) {
                ideviceIncludes += cssLinks[i];
            }
        }

        // Stylesheet order must match the multi-page export (see buildHead): content-detected
        // libraries and the accessibility toolbar first, then base.css, then the theme last.
        // exe_effects.css styles components with the same specificity the theme uses, so the
        // theme only wins the tie when its sheet comes last (#2282).
        const libraryIncludes = this.renderDetectedLibraries(effectiveDetectedLibraries, '');
        const atoolsIncludes = addAccessibilityToolbar
            ? '\n<script src="libs/exe_atools/exe_atools.js"> </script>\n<link rel="stylesheet" href="libs/exe_atools/exe_atools.css">'
            : '';

        // The style's own scripts, then its stylesheets, as the multi-page export links them. An
        // older style calls them default.js and content.css, so the names come from the files it
        // has; without them, the names every current style uses.
        const rootFiles = themeFiles.length > 0 ? [...themeFiles].sort() : ['style.js', 'style.css'];
        const themeIncludes = [
            ...rootFiles
                .filter(file => file.endsWith('.js'))
                .map(file => `<script src="theme/${this.escapeAttr(file)}"> </script>`),
            ...rootFiles
                .filter(file => file.endsWith('.css'))
                .map(file => `<link rel="stylesheet" href="theme/${this.escapeAttr(file)}">`),
        ].join('\n');

        const effectivePrintLabel = navLabels?.print || trans('Print', {}, language);
        const printButtonHtml = addPrintButton ? this.renderPrintButton(effectivePrintLabel, './') : '';

        return `<!DOCTYPE html>
<html lang="${language}" id="exe-index">
<head>
<meta charset="utf-8">
<meta name="generator" content="eXeLearning${version ? ` ${version}` : ''}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="${PASS_SCORE_META_NAME}" content="${normalizePassScore(passScore)}">
${this.renderPassScoreEveryActivityMeta(passScoreEveryActivity)}<title>${this.escapeHtml(projectTitle)}</title>
${this.renderFavicon('', faviconPath, faviconType)}
<script>document.querySelector("html").classList.add("js");</script>
<script src="libs/jquery/jquery.min.js"> </script>
<script src="libs/common_i18n.js"> </script>
<script src="libs/common.js"> </script>
<script src="libs/exe_export.js"> </script>
${options.printContext ? renderPrintContextScript(options.printContext) : ''}
<script src="libs/bootstrap/bootstrap.bundle.min.js"> </script>
<link rel="stylesheet" href="libs/bootstrap/bootstrap.min.css">${ideviceIncludes}${libraryIncludes}${atoolsIncludes}
<link rel="stylesheet" href="content/css/base.css">
${themeIncludes}
${customStyles ? `<style>\n${customStyles}\n</style>` : ''}
${addMathJax ? `<script src="libs/exe_math/tex-mml-svg.js"> </script>` : ''}
</head>
<body class="exe-export exe-single-page${addPrintButton ? ' has-print-button' : ''}">
<script>document.body.className+=" js"</script>
<div class="exe-content exe-export pre-js siteNav-hidden">
<main class="page">
<header class="package-header">${printButtonHtml}<p class="package-title">${this.escapeHtml(projectTitle)}</p>${projectSubtitle ? `\n<p class="package-subtitle">${this.escapeHtml(projectSubtitle)}</p>` : ''}</header>
${contentHtml}
</main>
${this.renderFooterSection({ license, licenseUrl, userFooterContent, language, navLabels })}
</div>
${addExeLink ? this.renderMadeWithEXe(language, { madeWith: navLabels?.madeWith, newWindow: navLabels?.newWindow }) : ''}
</body>
</html>`;
    }

    /**
     * Render navigation for single-page export (anchor links)
     * @param allPages - All pages
     * @returns Navigation HTML
     */
    renderSinglePageNav(allPages: ExportPage[]): string {
        const rootPages = allPages.filter(p => !p.parentId);

        let html = '<nav id="siteNav" class="single-page-nav">\n<ul>\n';
        for (const page of rootPages) {
            html += this.renderSinglePageNavItem(page, allPages);
        }
        html += '</ul>\n</nav>';

        return html;
    }

    /**
     * Render a single navigation item for single-page (anchor links)
     * @param page - Page
     * @param allPages - All pages
     * @returns Navigation item HTML
     */
    renderSinglePageNavItem(page: ExportPage, allPages: ExportPage[]): string {
        // Skip hidden pages
        if (!this.isPageVisible(page, allPages)) {
            return '';
        }

        // Filter children to only visible ones
        const children = allPages.filter(p => p.parentId === page.id && this.isPageVisible(p, allPages));
        const hasChildren = children.length > 0;

        // Build link classes
        const linkClasses: string[] = [];
        linkClasses.push(hasChildren ? 'daddy' : 'no-ch');

        // Add highlighted-link class if page is highlighted
        if (this.isPageHighlighted(page)) {
            linkClasses.push('highlighted-link');
        }

        let html = '<li>';
        html += ` <a href="#section-${page.id}" class="${linkClasses.join(' ')}">${this.escapeHtml(page.title)}</a>\n`;

        if (hasChildren) {
            html += '<ul class="other-section">\n';
            for (const child of children) {
                html += this.renderSinglePageNavItem(child, allPages);
            }
            html += '</ul>\n';
        }

        html += '</li>\n';
        return html;
    }

    /**
     * Detect content-based libraries from HTML content
     * Scans the content for patterns that indicate specific libraries are needed
     * @param html - HTML content to scan
     * @returns Array of library names detected
     */
    detectContentLibraries(html: string, excludedLibraries: ReadonlySet<string> = new Set()): string[] {
        const detectedLibs: Set<string> = new Set();

        for (const lib of LIBRARY_PATTERNS) {
            if (excludedLibraries.has(lib.name)) {
                continue;
            }

            let found = false;

            switch (lib.type) {
                case 'class':
                    // Look for class="...pattern..." or class='...pattern...'
                    found =
                        html.includes(`class="${lib.pattern}"`) ||
                        html.includes(`class='${lib.pattern}'`) ||
                        new RegExp(`class="[^"]*\\b${lib.pattern}\\b[^"]*"`, 'i').test(html) ||
                        new RegExp(`class='[^']*\\b${lib.pattern}\\b[^']*'`, 'i').test(html);
                    break;

                case 'rel':
                    // Look for rel="pattern" or rel="pattern[X]" (e.g., lightbox, lightbox[gallery1])
                    found =
                        new RegExp(`rel="[^"]*${lib.pattern as string}[^"]*"`, 'i').test(html) ||
                        new RegExp(`rel='[^']*${lib.pattern as string}[^']*'`, 'i').test(html);
                    break;

                case 'regex':
                    // Use provided regex pattern (e.g., for exe-package:elp protocol)
                    found = (lib.pattern as RegExp).test(html);
                    break;
            }

            if (found) {
                detectedLibs.add(lib.name);
            }
        }

        return Array.from(detectedLibs);
    }

    private detectLibrariesForPage(page: ExportPage): string[] {
        const detectedLibs = new Set(this.detectContentLibraries(this.collectPageContent(page)));
        const propertyContent = this.collectPagePropertyContent(page);

        // Math in JSON iDevices is handled by the selective pre-rendering pipeline.
        // Scanning raw properties for these patterns would force MathJax for
        // unsupported iDevices and undo that optimization.
        for (const libName of this.detectContentLibraries(propertyContent, JSON_PROPERTY_LIBRARY_EXCLUSIONS)) {
            detectedLibs.add(libName);
        }

        return Array.from(detectedLibs);
    }

    private detectContentLibrariesForPages(pages: ExportPage[]): string[] {
        const detectedLibs = new Set<string>();
        for (const page of pages) {
            for (const libName of this.detectLibrariesForPage(page)) {
                detectedLibs.add(libName);
            }
        }
        return Array.from(detectedLibs);
    }

    /**
     * Escape HTML special characters
     * @param str - String to escape
     * @returns Escaped string
     */
    escapeHtml(str: string): string {
        if (!str) return '';
        const map: Record<string, string> = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;',
        };
        return String(str).replace(/[&<>"']/g, m => map[m]);
    }

    /**
     * Escape attribute value for use in HTML attributes
     * @param str - String to escape
     * @returns Escaped string safe for attribute values
     */
    escapeAttr(str: string): string {
        if (!str) return '';
        return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    /**
     * Render detected libraries scripts and CSS
     * @param detectedLibraries - List of detected library names
     * @param basePath - Base path for URLs
     * @returns HTML for library includes
     */
    private renderDetectedLibraries(detectedLibraries: string[], basePath: string): string {
        let html = '';
        for (const libName of detectedLibraries) {
            const libPattern = LIBRARY_PATTERNS.find(p => p.name === libName);
            if (!libPattern) continue;

            const jsFiles = libPattern.files.filter(f => f.endsWith('.js'));
            const cssFiles = libPattern.files.filter(f => f.endsWith('.css'));

            for (const jsFile of jsFiles) {
                html += `\n<script src="${basePath}libs/${jsFile}"> </script>`;
            }
            for (const cssFile of cssFiles) {
                html += `\n<link rel="stylesheet" href="${basePath}libs/${cssFile}">`;
            }
        }
        return html;
    }
}
