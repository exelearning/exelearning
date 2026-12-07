/**
 * Inform progress activity (Export)
 *
 * Released under Attribution-ShareAlike 4.0 International License.
 * Author: Manuel Narváez Martínez
 * Ana María Zamora Moreno
 * License: http://creativecommons.org/licenses/by-sa/4.0/
 *
 */
var $eXeInforme = {
    idevicePath: '',
    options: {},
    instances: [],
    isInExe: false,
    data: null,
    dataIDevices: [],
    menusNav: [],

    init: function () {
        this.isInExe = eXe.app.isInExe();

        this.idevicePath = this.isInExe
            ? eXe.app.getIdeviceInstalledExportPath('progress-report')
            : (this.idevicePath = $('.idevice_node.progress-report')
                  .eq(0)
                  .attr('data-idevice-path'));

        this.activities = $('.informe-IDevice');

        if (this.activities.length == 0) {
            $('.informe-IDevice').hide();
            return;
        }

        if (
            !$exeDevices.iDevice.gamification.helpers.supportedBrowser(
                'informe'
            )
        )
            return;

        if ($('#exe-submitButton').length > 0) {
            this.activities.hide();
            if (typeof _ != 'undefined')
                this.activities.before('<p>' + _('Progress report') + '</p>');
            return;
        }

        this.enable();
    },
    loadFromContentXml: function (mOption, instanceIndex) {
        const idx = instanceIndex || 0;
        // content.xml sits at the package root. Resolving it as `../content.xml`
        // only worked from a page inside `html/`: on the cover, which is the
        // root's own index.html, it pointed one level above the package and
        // always 404'd, even when the file was right there.
        const rutaContent = `${$eXeInforme.getPackageRoot(
            window.location.pathname
        )}/content.xml`;
        // Returned so callers -- and tests -- can wait for the report to settle.
        return fetch(rutaContent)
            .then((response) => {
                // A package exported without the editable source ships no
                // content.xml at all, and a web server answers that request
                // with a 404 whose HTML body `fetch` resolves happily. Reject
                // it, or the error page parses to zero pages and the report
                // renders empty instead of falling back below.
                if (!response.ok) {
                    throw new Error(
                        `content.xml unavailable (${response.status})`
                    );
                }
                return response.text();
            })
            .then((xmlString) => {
                const pagesJson = this.parseOdeXmlToJson(xmlString);
                // Same outcome, different cause: a server that rewrites an
                // unknown path to a 200 page, or a truncated content.xml,
                // parses without throwing and yields nothing.
                if (!pagesJson.length) {
                    throw new Error('content.xml carried no pages');
                }
                const pagesHtml = this.generateHtmlFromJsonPages(pagesJson);
                $eXeInforme.createTableIdevices(pagesHtml, idx);
                $eXeInforme.updatePages(mOption.dataIDevices, idx);
                $eXeInforme.applyTypeShow(mOption.typeshow, idx);
            })
            .catch(() => {
                if ($eXeInforme.loadFromStoredStructure(mOption, idx)) return;
                $eXeInforme.loadFromPagesMetadata(mOption, idx);
            });
    },

    /**
     * Build the report from the course map stored inside the iDevice itself.
     *
     * The editor captures the page tree every time the author saves the report
     * (`sessionIdevices`), and it travels inside the activity's own payload, so
     * it is the one source that survives an export with no content.xml --
     * SCORM and IMS packages among them, which never carry the search index
     * either. It keeps the page hierarchy, which that index cannot.
     *
     * It is a snapshot, so content.xml is always preferred: this only runs when
     * that fetch failed. A project edited after the last save of this report
     * shows here as it was then, which is what the 'Update' button in the
     * editor is for.
     *
     * @returns true when the stored map was usable and the report was built
     */
    loadFromStoredStructure: function (mOption, instanceIndex) {
        const idx = instanceIndex || 0;
        const stored = mOption && mOption.sessionIdevices;
        if (!Array.isArray(stored) || stored.length === 0) return false;

        const pages = $eXeInforme.createPagesHtml(stored);
        $eXeInforme.createTableIdevices(pages, idx);
        $eXeInforme.updatePages(mOption.dataIDevices, idx);
        $eXeInforme.applyTypeShow(mOption.typeshow, idx);
        return true;
    },

    /**
     * Fall back to the page metadata shipped with the search box.
     *
     * It lists the same pages but stores no parent, so the report comes out
     * flat. That is still the best available answer when content.xml cannot be
     * read — which is the normal state of a package exported with the editable
     * source disabled, not an error the author can act on.
     */
    loadFromPagesMetadata: function (mOption, instanceIndex) {
        const idx = instanceIndex || 0;
        if ($eXeInforme._hasPagesMetadata()) {
            $eXeInforme.loadFromDom(mOption, idx);
            return;
        }
        const $msg = $(`#informeNotLocal-${idx}`);
        if ($msg.length) {
            $msg.show();
        }
    },

    /**
     * Build the page tree from an exported content.xml.
     *
     * `jsonProperties` is written inside every <odeComponent> and nowhere
     * else, so it must be read from the component itself: reading it from the
     * block descends into the first component and lists that component twice,
     * which is what duplicated a page's activities in exported packages.
     */
    parseOdeXmlToJson: function (xmlString) {
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlString, 'text/xml');
        const navStructures = xmlDoc.querySelectorAll(
            'odeNavStructures > odeNavStructure'
        );
        const flatPages = [];

        navStructures.forEach((pageNode, index) => {
            const odePageId =
                pageNode.querySelector('odePageId')?.textContent || '';
            const odeParentPageId =
                pageNode.querySelector('odeParentPageId')?.textContent || null;
            const name = pageNode.querySelector('pageName')?.textContent || '';
            const parsedOrder = Number(
                pageNode.querySelector('odeNavStructureOrder')?.textContent
            );
            const order = Number.isFinite(parsedOrder) ? parsedOrder : index;
            let components = [];

            const pagStructures = pageNode.querySelectorAll(
                'odePagStructures > odePagStructure'
            );
            pagStructures.forEach((pagStruct, blockIndex) => {
                const blockName =
                    pagStruct.querySelector('blockName')?.textContent || '';
                const blockOrder = $eXeInforme.readOrder(
                    pagStruct,
                    'odePagStructureOrder',
                    blockIndex
                );

                const odeComponents = pagStruct.querySelectorAll(
                    'odeComponents > odeComponent'
                );
                odeComponents.forEach((comp, componentIndex) => {
                    const ideviceId =
                        comp.querySelector('odeIdeviceId')?.textContent || '';
                    const typeName =
                        comp.querySelector('odeIdeviceTypeName')?.textContent ||
                        '';
                    let evaluationID = '',
                        evaluation = false;

                    const htmlViewNode = comp.querySelector('htmlView');
                    if (htmlViewNode && htmlViewNode.textContent) {
                        const matchId = htmlViewNode.textContent.match(
                            /data-evaluationid\s*=\s*['"]([^'"]+)['"]/
                        );
                        if (matchId && matchId[1]) evaluationID = matchId[1];

                        const matchEval = htmlViewNode.textContent.match(
                            /data-evaluationb(?:\s*=\s*['"]([^'"]*)['"])?/
                        );
                        if (!matchEval || matchEval[1] === 'true')
                            evaluation = true;
                    }

                    // The payload only fills the gaps the htmlView left: it is
                    // the older of the two sources and iDevices that store an
                    // outdated copy of their own data must not override it.
                    let typeFromJson = '';
                    if (!typeName || !evaluationID) {
                        const json = $eXeInforme.parseComponentProperties(
                            comp.querySelector('jsonProperties')?.textContent
                        );
                        typeFromJson = json.typeGame || json.type || '';
                        if (!evaluationID && json['data-evaluationid']) {
                            evaluationID = json['data-evaluationid'];
                            evaluation = Boolean(json['data-evaluationb']);
                        }
                    }

                    const componentOrder = $eXeInforme.readOrder(
                        comp,
                        'odeComponentsOrder',
                        componentIndex
                    );

                    components.push({
                        odeIdeviceId: ideviceId,
                        odeIdeviceTypeName: typeName || typeFromJson,
                        blockName,
                        evaluationID,
                        evaluation,
                        blockOrder,
                        // The position in the file identifies the block and
                        // breaks ties between blocks that declare one order.
                        blockIndex,
                        componentOrder,
                    });
                });
            });

            // The order fields are authoritative; the position in the file is
            // only the fallback for an export that omits them.
            $eXeInforme.sortComponentsByBlock(components, {
                blockId: ['blockIndex'],
                blockOrder: 'blockOrder',
                componentOrder: 'componentOrder',
            });

            // An id repeats only in a damaged file; keep the first entry and
            // preserve the order computed above, which an object keyed by id
            // would lose (integer-like legacy ids get hoisted to the front).
            const seenIds = new Set();
            components = components.filter((comp) => {
                if (!comp.odeIdeviceId) return true;
                if (seenIds.has(comp.odeIdeviceId)) return false;
                seenIds.add(comp.odeIdeviceId);
                return true;
            });

            flatPages.push({
                odePageId,
                id: odePageId,
                name,
                order,
                parentID:
                    odeParentPageId && odeParentPageId.trim() !== ''
                        ? odeParentPageId
                        : null,
                children: [],
                components,
            });
        });

        const index = {};
        flatPages.forEach((p) => {
            index[p.odePageId] = p;
        });

        const roots = [];
        flatPages.forEach((p) => {
            if (p.parentID && index[p.parentID]) {
                index[p.parentID].children.push(p);
            } else {
                roots.push(p);
            }
        });

        const sortByOrder = (a, b) => (a.order || 0) - (b.order || 0);
        // Every level is visited, including below a page with a single child:
        // sorting one node is a no-op, but its own subtree still needs sorting.
        const sortTree = (nodes) => {
            nodes.sort(sortByOrder);
            nodes.forEach((node) => {
                if (Array.isArray(node.children) && node.children.length > 0) {
                    sortTree(node.children);
                }
            });
        };
        sortTree(roots);

        return roots;
    },

    /**
     * Order the iDevices a page shows, block by block.
     *
     * The order of an iDevice counts only inside its own block, and two blocks
     * of the same page routinely carry the same order (or none at all), so the
     * block is the outer unit: its declared order first, its position in the
     * source as the tie-break, and only then the order inside the block.
     * Comparing the inner order across blocks interleaves them.
     *
     * `keys.blockId` lists the fields that may carry the block id, in order of
     * preference, because the sources name it differently.
     */
    sortComponentsByBlock: function (components, keys) {
        const blockOf = (component) => {
            for (const key of keys.blockId) {
                const value = component[key];
                if (value !== undefined && value !== null && value !== '') {
                    return String(value);
                }
            }
            return '';
        };
        const blockSequence = new Map();
        components.forEach((component) => {
            const blockId = blockOf(component);
            if (!blockSequence.has(blockId)) {
                blockSequence.set(blockId, blockSequence.size);
            }
        });

        components.sort(
            (a, b) =>
                a[keys.blockOrder] - b[keys.blockOrder] ||
                blockSequence.get(blockOf(a)) - blockSequence.get(blockOf(b)) ||
                a[keys.componentOrder] - b[keys.componentOrder]
        );
        return components;
    },

    /**
     * Read an order field of the XML.
     *
     * A missing, blank or non-numeric value resolves to `fallback` -- the
     * element's position in the file -- and not to 0, which would push it
     * ahead of everything that does declare an order.
     */
    readOrder: function (node, selector, fallback) {
        const raw = node?.querySelector(selector)?.textContent;
        if (raw == null || String(raw).trim() === '') return fallback;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : fallback;
    },

    /**
     * Parse the <jsonProperties> payload of a single <odeComponent>.
     *
     * A missing or malformed payload resolves to an empty object: the
     * component is still listed, only without what the payload would have
     * contributed.
     */
    parseComponentProperties: function (rawJson) {
        if (!rawJson || rawJson.trim().length === 0) return {};
        try {
            const sanitized =
                $exeDevices.iDevice.gamification.helpers.sanitizeJSONString(
                    rawJson
                );
            const parsed = JSON.parse(sanitized);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
            return {};
        }
    },

    enable: function () {
        $eXeInforme.loadGame();
    },

    /**
     * Detect if running in preview mode (exe-preview class on body)
     * Preview mode is when the content is shown in the preview iframe inside eXeLearning
     */
    isPreviewMode: function () {
        const hasExePreview = $('body').hasClass('exe-preview');
        const hasPreview = $('body').hasClass('preview');
        const isViewerPath = /\/viewer\//i.test(window.location.pathname);
        return hasExePreview || hasPreview || isViewerPath;
    },

    /**
     * Returns true when pages metadata is available for DOM extraction.
     * Covers both the data-pages attribute path and the window.exeSearchData path
     * (SW preview opened in a new tab), so all callers use a single consistent check.
     */
    _hasPagesMetadata: function () {
        const rawPages = $('#exe-client-search').attr('data-pages');
        if (rawPages && rawPages.length > 0) return true;
        return !!(typeof window !== 'undefined' && window.exeSearchData);
    },

    /**
     * Extract iDevices from #exe-client-search[data-pages] (export/preview metadata).
     * This source already includes the complete course map, even when a single page is rendered.
     */
    extractIdevicesFromPagesData: function () {
        const items = [];
        // In SW preview opened in a new tab, data can come from search_index.js
        // as window.exeSearchData instead of the data-pages attribute.
        const rawPages = $('#exe-client-search').attr('data-pages');
        const globalPages =
            typeof window !== 'undefined' && window.exeSearchData
                ? window.exeSearchData
                : null;

        if (!rawPages && !globalPages) return items;

        let pagesMap;
        try {
            pagesMap = rawPages ? JSON.parse(rawPages) : globalPages;
        } catch (_) {
            // If parsing data-pages fails, still try exeSearchData object.
            if (!globalPages || typeof globalPages !== 'object') {
                return items;
            }
            pagesMap = globalPages;
        }

        const pageEntries = Object.entries(pagesMap || {});
        pageEntries.sort(([, a], [, b]) => {
            const aOrder = Number(a?.order);
            const bOrder = Number(b?.order);
            if (Number.isFinite(aOrder) && Number.isFinite(bOrder)) {
                return aOrder - bOrder;
            }
            return 0;
        });

        pageEntries.forEach(([pageId, page], pageIdx) => {
            const pageName = page?.name || 'Page ' + (pageIdx + 1);
            const blocks = page?.blocks || {};
            const blockEntries = Object.entries(blocks);

            if (blockEntries.length === 0) {
                items.push({
                    odePageId: pageId,
                    odeParentPageId: null,
                    pageName: pageName,
                    navId: pageId,
                    ode_nav_structure_sync_id: pageId,
                    ode_session_id: 'preview',
                    ode_nav_structure_sync_order: pageIdx + 1,
                    navIsActive: 1,
                    componentId: null,
                    htmlViewer: '',
                    jsonProperties: null,
                    ode_idevice_id: null,
                    odeIdeviceTypeName: null,
                    ode_pag_structure_sync_id: null,
                    componentSessionId: 'preview',
                    componentPageId: pageId,
                    ode_block_id: null,
                    ode_components_sync_order: 0,
                    componentIsActive: 1,
                    blockName: '',
                    blockOrder: 0,
                });
                return;
            }

            blockEntries.forEach(([blockId, block], blockIdx) => {
                const blockName = block?.name || '';
                const blockOrder = Number(block?.order);
                const resolvedBlockOrder = Number.isFinite(blockOrder)
                    ? blockOrder
                    : blockIdx;
                const idevices = block?.idevices || {};
                const ideviceEntries = Object.entries(idevices);

                if (ideviceEntries.length === 0) {
                    items.push({
                        odePageId: pageId,
                        odeParentPageId: null,
                        pageName: pageName,
                        navId: pageId,
                        ode_nav_structure_sync_id: pageId,
                        ode_session_id: 'preview',
                        ode_nav_structure_sync_order: pageIdx + 1,
                        navIsActive: 1,
                        componentId: null,
                        htmlViewer: '',
                        jsonProperties: null,
                        ode_idevice_id: null,
                        odeIdeviceTypeName: null,
                        ode_pag_structure_sync_id: blockId,
                        componentSessionId: 'preview',
                        componentPageId: pageId,
                        ode_block_id: blockId,
                        ode_components_sync_order: 0,
                        componentIsActive: 1,
                        blockName: blockName,
                        blockOrder: resolvedBlockOrder,
                    });
                    return;
                }

                ideviceEntries.forEach(([ideviceId, idevice], ideviceIdx) => {
                    const ideviceOrder = Number(idevice?.order);
                    const resolvedIdeviceOrder = Number.isFinite(ideviceOrder)
                        ? ideviceOrder
                        : ideviceIdx;

                    // Try to recover the iDevice type from the rendered HTML snippet.
                    // The attribute data-idevice-type is present on the root article of every iDevice.
                    const typeMatch = (idevice?.htmlView || '').match(
                        /data-idevice-type="([^"]+)"/
                    );
                    const odeIdeviceTypeName =
                        (typeMatch && typeMatch[1]) || idevice?.type || '';

                    items.push({
                        odePageId: pageId,
                        odeParentPageId: null,
                        pageName: pageName,
                        navId: pageId,
                        ode_nav_structure_sync_id: pageId,
                        ode_session_id: 'preview',
                        ode_nav_structure_sync_order: pageIdx + 1,
                        navIsActive: 1,
                        componentId: ideviceId,
                        htmlViewer: idevice?.htmlView || '',
                        jsonProperties: idevice?.jsonProperties || null,
                        ode_idevice_id: ideviceId,
                        odeIdeviceTypeName: odeIdeviceTypeName,
                        ode_pag_structure_sync_id: blockId,
                        componentSessionId: 'preview',
                        componentPageId: pageId,
                        ode_block_id: blockId,
                        ode_components_sync_order: resolvedIdeviceOrder,
                        componentIsActive: 1,
                        blockName: blockName,
                        blockOrder: resolvedBlockOrder,
                    });
                });
            });
        });

        return items;
    },

    /**
     * Extract iDevices from parent workarea Yjs bridge when running inside preview iframe.
     * This provides the full project structure even if the iframe only renders one page.
     */
    extractIdevicesFromParentYjs: function () {
        try {
            if (typeof window === 'undefined') return [];

            const hostWindows = $eXeInforme.getHostWindows();

            for (let i = 0; i < hostWindows.length; i++) {
                const host = hostWindows[i];
                try {
                    const hostProject = host?.eXeLearning?.app?.project || null;
                    if (!hostProject) continue;

                    const yjsBridge = hostProject._yjsBridge;
                    if (!yjsBridge || !yjsBridge.documentManager) continue;

                    const sessionId = hostProject.odeSession || 'preview';
                    const items = $eXeInforme.extractIdevicesFromYjs(
                        yjsBridge,
                        sessionId
                    );
                    if (Array.isArray(items) && items.length > 0) {
                        return items;
                    }
                } catch (_) {
                    // Cross-origin or inaccessible host window. Try next one.
                }
            }

            return [];
        } catch (_) {
            return [];
        }
    },

    /**
     * Windows that may hold the editor around this page, in the order to ask
     * them: the page itself (the workarea, or an embedded preview), the frame
     * around a preview, and the tab that opened a preview in a new one.
     * Reading any of them can still throw when it is cross-origin.
     */
    getHostWindows: function () {
        if (typeof window === 'undefined') return [];
        return [window, window.parent, window.opener].filter(
            (host, index, array) => host && array.indexOf(host) === index
        );
    },

    /**
     * Name of an iDevice type as the learner should read it.
     *
     * The report stores the names in the project's language at its last save
     * (`typeNames`), so a package with no editor around still shows them. A
     * type missing there -- a report saved before the names were stored, or
     * an iDevice installed afterwards -- is named by the editor when there is
     * one, and otherwise keeps its identifier, as the report always did.
     *
     * @param {string} type - iDevice type, e.g. 'classify'
     * @returns {string} e.g. 'Clasifica'
     */
    getTypeName: function (type) {
        if (!type) return '';
        const stored = $eXeInforme.options?.typeNames;
        const name = stored && stored[type];
        if (typeof name === 'string' && name) return name;
        return $eXeInforme.getInstalledTypeName(type) || type;
    },

    /**
     * Name of an installed iDevice in the project's language, from the editor
     * hosting this page. Empty when there is none, as in an exported package.
     */
    getInstalledTypeName: function (type) {
        const hosts = $eXeInforme.getHostWindows();
        for (let i = 0; i < hosts.length; i++) {
            try {
                const host = hosts[i];
                const idevice =
                    host.eXeLearning?.app?.idevices?.getIdeviceInstalled?.(type);
                if (idevice?.sourceTitle && typeof host.c_ === 'function') {
                    return host.c_(idevice.sourceTitle);
                }
            } catch (_) {
                // Cross-origin host window. Try the next one.
            }
        }
        return '';
    },

    /**
     * The label shown after an activity for its type, or nothing when the
     * report hides types or the activity has none.
     */
    getTypeLabel: function (type) {
        if (!$eXeInforme.options.showTypeGame || !type) return '';
        const name = String($eXeInforme.getTypeName(type))
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        return `<div class="informeType">(${name})</div>`;
    },

    /**
     * Extract iDevices from the DOM in preview mode
     * The preview HTML contains all pages as <article class="spa-page"> with idevice_node articles inside
     */
    extractIdevicesFromDom: function () {
        const fromParentYjs = $eXeInforme.extractIdevicesFromParentYjs();
        if (Array.isArray(fromParentYjs) && fromParentYjs.length > 0) {
            return fromParentYjs;
        }

        const fromPagesData = $eXeInforme.extractIdevicesFromPagesData();
        if (Array.isArray(fromPagesData) && fromPagesData.length > 0) {
            return fromPagesData;
        }

        const items = [];
        let $pages = $('article.spa-page');
        if ($pages.length === 0) {
            $pages = $('main.page');
        }
        if ($pages.length === 0) {
            // Match only elements whose ID starts with "page-" to avoid false positives
            // with generic layout containers (e.g. <main id="wrapper">).
            $pages = $('article[id^="page-"], main[id^="page-"]');
        }

        // Only use body's data-page-id as fallback in single-page exports where the
        // page container element may lack its own id. For multi-page SPA exports each
        // article already carries its own id, so reusing body's value would produce
        // duplicate page IDs across iterations.
        const bodyPageId = $pages.length === 1 ? ($('body').attr('data-page-id') || '') : '';

        $pages.each(function (pageIdx) {
            const $page = $(this);
            const rawPageId =
                $page.attr('data-page-id') ||
                $page.attr('id') ||
                bodyPageId ||
                '';
            const pageId =
                rawPageId
                    .replace(/^page-content-/, '')
                    .replace(/^page-/, '') ||
                'page-' + pageIdx;
            const pageTitle =
                $page.attr('data-page-title') ||
                $page.find('.page-header-spa h1').text() ||
                $page.find('.page-title').first().text() ||
                $('h2.page-title').first().text() ||
                'Page ' + (pageIdx + 1);

            // Find parent from navigation links
            const $navLink = $('a[data-page-id="' + pageId + '"]');
            const parentId = $navLink.attr('data-parent-id') || null;

            // Find iDevice nodes within this page - try multiple selectors
            let $idevices = $page.find('article.idevice_node');
            
            // Try alternative selectors if idevice_node not found
            if ($idevices.length === 0) {
                $idevices = $page.find('[data-idevice-type]');
            }
            if ($idevices.length === 0) {
                $idevices = $page.find('article.box');
            }

            if ($idevices.length === 0) {
                // Page without iDevices - still add the page
                items.push({
                    odePageId: pageId,
                    odeParentPageId: parentId,
                    pageName: pageTitle,
                    navId: pageId,
                    ode_nav_structure_sync_id: pageId,
                    ode_session_id: 'preview',
                    ode_nav_structure_sync_order: pageIdx + 1,
                    navIsActive: 1,
                    componentId: null,
                    htmlViewer: '',
                    jsonProperties: null,
                    ode_idevice_id: null,
                    odeIdeviceTypeName: null,
                    ode_pag_structure_sync_id: null,
                    componentSessionId: 'preview',
                    componentPageId: pageId,
                    ode_block_id: null,
                    ode_components_sync_order: 0,
                    componentIsActive: 1,
                    blockName: '',
                    blockOrder: 0,
                });
            } else {
                $idevices.each(function (ideviceIdx) {
                    const $idevice = $(this);
                    const componentId = $idevice.attr('data-idevice-id') || $idevice.attr('id') || 'idevice-' + pageIdx + '-' + ideviceIdx;
                    const ideviceType = $idevice.attr('data-idevice-type') || $idevice.attr('class').split(' ').find(c => c !== 'idevice_node' && c !== 'box') || 'unknown';
                    
                    // Get block name from parent article.box > header > h1
                    const $parentBox = $idevice.closest('article.box');
                    const blockName = $parentBox.find('.box-title').first().text() || $parentBox.find('.box-head h1').first().text() || '';
                    
                    const htmlViewer = $idevice.html() || '';
                    const $block = $idevice.closest('section.block');
                    const blockId = $block.attr('id') || 'block-' + pageIdx + '-' + ideviceIdx;
                    const blockOrder = $block.index();
                    
                    // Extract evaluation data from the iDevice or its inner DataGame div
                    // The DataGame div has data-evaluationid and data-evaluationb attributes
                    let evaluationId = $idevice.attr('data-evaluationid') || '';
                    let evaluationB = $idevice.attr('data-evaluationb');
                    
                    // If not found on idevice, look for inner DataGame div
                    if (!evaluationId) {
                        const $dataGame = $idevice.find('[data-evaluationid]').first();
                        if ($dataGame.length) {
                            evaluationId = $dataGame.attr('data-evaluationid') || '';
                            evaluationB = $dataGame.attr('data-evaluationb');
                        }
                    }
                    
                    // Parse evaluation boolean
                    let evaluation = false;
                    if (evaluationB === undefined || evaluationB === null) {
                        evaluation = !!evaluationId; // If has evaluationId but no evaluationb, assume true
                    } else {
                        const evalStr = String(evaluationB).toLowerCase();
                        evaluation = evalStr === 'true' || evalStr === '1' || evalStr === 'yes' || evalStr === 'on';
                    }
                    
                    items.push({
                        odePageId: pageId,
                        odeParentPageId: parentId,
                        pageName: pageTitle,
                        navId: pageId,
                        ode_nav_structure_sync_id: pageId,
                        ode_session_id: 'preview',
                        ode_nav_structure_sync_order: pageIdx + 1,
                        navIsActive: 1,
                        componentId: componentId,
                        htmlViewer: htmlViewer,
                        jsonProperties: null,
                        ode_idevice_id: componentId,
                        odeIdeviceTypeName: ideviceType,
                        evaluationID: evaluationId,
                        evaluation: evaluation,
                        ode_pag_structure_sync_id: blockId,
                        componentSessionId: 'preview',
                        componentPageId: pageId,
                        ode_block_id: blockId,
                        ode_components_sync_order: ideviceIdx,
                        componentIsActive: 1,
                        blockName: blockName,
                        blockOrder: blockOrder,
                    });
                });
            }
        });

        return items;
    },

    /**
     * Load iDevices from DOM in preview mode
     * Used when the preview HTML already contains all the page structure
     */
    loadFromDom: function (mOption, instanceIndex) {
        const idx = instanceIndex || 0;
        const data = $eXeInforme.extractIdevicesFromDom();
        const idevices = $eXeInforme.buildNestedPages(data);
        const pages = $eXeInforme.createPagesHtml(idevices);
        $eXeInforme.createTableIdevices(pages, idx);
        $eXeInforme.updatePages(mOption.dataIDevices, idx);
        $eXeInforme.applyTypeShow(mOption.typeshow, idx);
    },

    loadGame: function () {
        $eXeInforme.instances = [];
        $eXeInforme.activities.each(function (i) {
            const $activity = $(this);
            const dl = $('.informe-DataGame', $activity);
            const mOption = $eXeInforme.loadDataGame(dl);
            
            // Store this instance's options in the instances array
            $eXeInforme.instances[i] = mOption;
            $eXeInforme.options = mOption;
            
            const informe = $eXeInforme.createInterfaceinforme(i);
            dl.before(informe).remove();
            
            // Store the container reference for this instance
            const $container = $activity.find('#informeGameContainer-' + i);
            mOption.$container = $container;
            mOption.instanceIndex = i;
            
            if (i === 0) {
                $eXeInforme.addEvents();
            }

            $eXeInforme.loadCourseMap(mOption, i, true);
        });
    },

    /**
     * Load the course map of one instance from the best source available.
     *
     * Inside the preview the surrounding workarea holds the live document, and
     * in the workarea itself the Y.Doc does. An exported package reads
     * content.xml, the only source that carries the page tree: the search index
     * that ships with the search box lists the same pages but stores no parent,
     * so it flattens the report. It stays as the fallback of
     * `loadFromContentXml`, which a package exported with the editable source
     * disabled always takes: it ships no content.xml at all.
     */
    loadCourseMap: function (mOption, instanceIndex, init) {
        if ($eXeInforme.isPreviewMode()) {
            $eXeInforme.loadFromDom(mOption, instanceIndex);
        } else if (eXe.app.isInExe()) {
            $eXeInforme.getIdevicesBySessionId(init, mOption, instanceIndex);
        } else {
            $eXeInforme.loadFromContentXml(mOption, instanceIndex);
        }
    },
    async getIdevicesBySessionId(init, mOption, instanceIndex) {
        const idx = instanceIndex || 0;
        const odeSessionId = eXeLearning.app.project.odeSession;
        let data = [];

        // First try to get data from local Yjs (client-side)
        const yjsBridge = eXeLearning.app.project?._yjsBridge;
        if (yjsBridge && yjsBridge.documentManager) {
            try {
                data = $eXeInforme.extractIdevicesFromYjs(yjsBridge, odeSessionId);
            } catch (err) {
                console.warn('[Progress Report] Failed to load from local Yjs:', err);
            }
        }

        // Fallback to server API if no local data
        if (data.length === 0) {
            try {
                const response = await eXeLearning.app.api.getIdevicesBySessionId(odeSessionId);
                if (response && response.data) {
                    data = response.data;
                }
            } catch (err) {
                console.warn('[Progress Report] Failed to load from server API:', err);
            }
        }

        let idevices = $eXeInforme.buildNestedPages(data);
        const pages = $eXeInforme.createPagesHtml(idevices);
        $eXeInforme.createTableIdevices(pages, idx);
        $eXeInforme.updatePages(mOption.dataIDevices, idx);
        $eXeInforme.applyTypeShow(mOption.typeshow, idx);
    },

    /**
     * Extract iDevices from local Yjs document
     * Reads navigation array -> pages -> blocks -> components structure
     */
    extractIdevicesFromYjs: function (yjsBridge, sessionId) {
        const items = [];
        const ydoc = yjsBridge.documentManager?.ydoc;
        if (!ydoc) {
            console.warn('[Progress Report] No ydoc available');
            return items;
        }

        // Get navigation array (contains all pages as Y.Map)
        const navigation = ydoc.getArray('navigation');
        if (!navigation || navigation.length === 0) {
            console.warn('[Progress Report] No navigation array in ydoc');
            return items;
        }

        for (let pageIdx = 0; pageIdx < navigation.length; pageIdx++) {
            const page = navigation.get(pageIdx);
            if (!page || typeof page.get !== 'function') {
                continue;
            }

            const pageId = page.get('id') || page.get('pageId') || '';
            const pageTitle = page.get('title') || page.get('pageName') || '';
            const parentId = page.get('parentId') || null;
            const parsedPageOrder = Number(page.get('order'));
            const pageOrder = Number.isFinite(parsedPageOrder)
                ? parsedPageOrder
                : pageIdx;

            // Get blocks array
            const blocks = page.get('blocks');

            if (!blocks || blocks.length === 0) {
                // Page without blocks
                items.push({
                    odePageId: pageId,
                    odeParentPageId: parentId,
                    pageName: pageTitle,
                    navId: pageId,
                    ode_nav_structure_sync_id: pageId,
                    ode_session_id: sessionId,
                    ode_nav_structure_sync_order: pageOrder,
                    navIsActive: 1,
                    componentId: null,
                    htmlViewer: null,
                    jsonProperties: null,
                    ode_idevice_id: null,
                    odeIdeviceTypeName: null,
                    ode_pag_structure_sync_id: null,
                    componentSessionId: null,
                    componentPageId: null,
                    ode_block_id: null,
                    ode_components_sync_order: null,
                    componentIsActive: null,
                    blockName: null,
                    blockOrder: null,
                });
                continue;
            }

            for (let blockIdx = 0; blockIdx < blocks.length; blockIdx++) {
                const block = blocks.get(blockIdx);
                if (!block || typeof block.get !== 'function') {
                    continue;
                }

                const blockId = block.get('id') || block.get('blockId') || '';
                const blockName = block.get('blockName') || block.get('name') || '';
                const blockOrder = block.get('order') ?? blockIdx;

                // Get components/idevices array
                const components = block.get('components') || block.get('idevices');

                if (!components || components.length === 0) {
                    // Block without idevices
                    items.push({
                        odePageId: pageId,
                        odeParentPageId: parentId,
                        pageName: pageTitle,
                        navId: pageId,
                        ode_nav_structure_sync_id: pageId,
                        ode_session_id: sessionId,
                        ode_nav_structure_sync_order: pageOrder,
                        navIsActive: 1,
                        componentId: null,
                        htmlViewer: null,
                        jsonProperties: null,
                        ode_idevice_id: null,
                        odeIdeviceTypeName: null,
                        ode_pag_structure_sync_id: blockId,
                        componentSessionId: null,
                        componentPageId: null,
                        ode_block_id: blockId,
                        ode_components_sync_order: null,
                        componentIsActive: null,
                        blockName: blockName,
                        blockOrder: blockOrder,
                    });
                    continue;
                }

                for (let compIdx = 0; compIdx < components.length; compIdx++) {
                    const component = components.get(compIdx);
                    if (!component || typeof component.get !== 'function') {
                        continue;
                    }

                    const componentId = component.get('id') || component.get('ideviceId') || '';
                    const ideviceType = component.get('type') || component.get('ideviceType') || '';
                    // Check multiple possible property names for HTML content
                    const htmlView = component.get('content') || component.get('htmlContent') || component.get('htmlView') || '';
                    const componentOrder = component.get('order') ?? compIdx;

                    // Convert htmlView to string if it's a Y.Text
                    let htmlViewStr = '';
                    if (htmlView && typeof htmlView === 'object' && typeof htmlView.toString === 'function') {
                        htmlViewStr = htmlView.toString();
                    } else if (typeof htmlView === 'string') {
                        htmlViewStr = htmlView;
                    }

                    items.push({
                        odePageId: pageId,
                        odeParentPageId: parentId,
                        pageName: pageTitle,
                        navId: pageId,
                        ode_nav_structure_sync_id: pageId,
                        ode_session_id: sessionId,
                        ode_nav_structure_sync_order: pageOrder,
                        navIsActive: 1,
                        componentId: componentId,
                        htmlViewer: htmlViewStr,
                        jsonProperties: null,
                        ode_idevice_id: componentId,
                        odeIdeviceTypeName: ideviceType,
                        ode_pag_structure_sync_id: blockId,
                        componentSessionId: sessionId,
                        componentPageId: pageId,
                        ode_block_id: blockId,
                        ode_components_sync_order: componentOrder,
                        componentIsActive: 1,
                        blockName: blockName,
                        blockOrder: blockOrder,
                    });
                }
            }
        }

        return items;
    },

    buildNestedPages: function (data) {
        const pageIndex = {};
        const rootPages = [];

        if (!Array.isArray(data)) {
            console.error("El parámetro 'data' debe ser un array.");
            return [];
        }

        data.forEach((row) => {
            if (!row) {
                console.warn(
                    "Se encontró una fila nula o indefinida en 'data'."
                );
                return;
            }

            const rawPageId =
                row.odePageId != null ? String(row.odePageId).trim() : '';
            const rawParentId =
                row.odeParentPageId != null && row.odeParentPageId !== ''
                    ? String(row.odeParentPageId).trim()
                    : null;
            if (!rawPageId) return;

            if (!pageIndex[rawPageId]) {
                const order = Number(row.ode_nav_structure_sync_order) || 0;
                pageIndex[rawPageId] = {
                    id: rawPageId,
                    parentId: rawParentId,
                    title: row.pageName,
                    navId: row.navId,
                    ode_nav_structure_sync_id: row.ode_nav_structure_sync_id,
                    ode_session_id: row.ode_session_id,
                    ode_nav_structure_sync_order: order,
                    navIsActive: row.navIsActive,
                    components: [],
                    children: [],
                    url:
                        !rawParentId && order === 1
                            ? 'index'
                            : $eXeInforme.normalizeFileName(row.pageName),
                };
            }

            if (row.componentId) {
                const dataIDs = $eXeInforme.getEvaluatioID(
                    row.htmlViewer,
                    row.jsonProperties
                );
                // The learner's result is stored under the id of the iDevice's
                // own node in the page, which is the component id, so the row
                // has to carry that one: the copy embedded in the htmlView or
                // in the payload still points at the original after a page is
                // duplicated, and the score would never reach its row.
                const ideviceID = row.ode_idevice_id || dataIDs.ideviceID || '';
                // Use row.evaluationID as fallback if not found in htmlViewer/jsonProperties
                const evaluationID = dataIDs.evaluationID || row.evaluationID || '';
                // Use row.evaluation as fallback
                const evaluation = dataIDs.evaluation !== null ? dataIDs.evaluation : (row.evaluation !== undefined ? row.evaluation : null);
                
                pageIndex[rawPageId].components.push({
                    ideviceID: ideviceID,
                    evaluationID: evaluationID,
                    evaluation: evaluation,
                    componentId: row.componentId,
                    ode_pag_structure_sync_id: row.ode_pag_structure_sync_id,
                    componentSessionId: row.componentSessionId,
                    componentPageId: row.componentPageId,
                    ode_block_id: row.ode_block_id,
                    blockName: row.blockName,
                    ode_idevice_id: row.ode_idevice_id,
                    odeIdeviceTypeName: row.odeIdeviceTypeName,
                    ode_components_sync_order:
                        Number(row.ode_components_sync_order) || 0,
                    blockOrder: Number(row.blockOrder) || 0,
                    componentIsActive: row.componentIsActive,
                });
            }
        });

        Object.values(pageIndex).forEach((p) => {
            if (Array.isArray(p.components) && p.components.length > 1) {
                $eXeInforme.sortComponentsByBlock(p.components, {
                    blockId: ['ode_block_id', 'ode_pag_structure_sync_id'],
                    blockOrder: 'blockOrder',
                    componentOrder: 'ode_components_sync_order',
                });
            }
        });

        Object.values(pageIndex).forEach((page) => {
            const pid = page.parentId;
            if (pid && pageIndex[pid]) {
                pageIndex[pid].children.push(page);
            } else {
                rootPages.push(page);
            }
        });

        const sortByOrder = (a, b) =>
            a.ode_nav_structure_sync_order - b.ode_nav_structure_sync_order;
        Object.values(pageIndex).forEach((p) => {
            if (Array.isArray(p.children) && p.children.length > 1) {
                p.children.sort(sortByOrder);
            }
        });
        rootPages.sort(sortByOrder);

        return rootPages;
    },

    getEvaluatioID(htmlwiew, idevicejson) {
        let leval = { evaluation: false, ideviceID: '', evaluationID: '' };
        const dataHtml = $eXeInforme.extractEvaluationDataHtml(htmlwiew);
        const dataJson = $eXeInforme.extractEvaluationDataJSON(idevicejson);
        if (dataHtml) {
            leval.evaluationID = dataHtml.evaluationId;
            leval.ideviceID = dataHtml.dataId;
            leval.evaluation = dataHtml.evaluation;
        } else if (dataJson) {
            leval.evaluationID = dataJson.evaluationId;
            leval.ideviceID = dataJson.dataId;
            leval.evaluation = dataJson.evaluation;
        }
        return leval;
    },

    extractEvaluationDataHtml: function (htmlText) {
        if (htmlText) {
            const match = htmlText.match(
                /data-id="([^"]+)"[^>]*data-evaluationid="([^"]+)"/
            );
            if (match) {
                const evalMatch = htmlText.match(/data-evaluationb="([^"]+)"/);
                return {
                    dataId: match[1],
                    evaluationId: match[2],
                    evaluation:
                        evalMatch === null ||
                        evalMatch[1].toLowerCase() === 'true' ||
                        evalMatch[1].toLowerCase() === '1' ||
                        evalMatch[1].toLowerCase() === 'yes' ||
                        evalMatch[1].toLowerCase() === 'on',
                };
            }
        }
        return false;
    },

    extractEvaluationDataJSON: function (idevicejson) {
        const obj =
            $exeDevices.iDevice.gamification.helpers.isJsonString(idevicejson);
        if (!obj) return false;

        const evaluationId =
            obj.evaluationID ||
            obj.evaluationId ||
            obj['data-evaluationid'] ||
            '';
        const dataId = obj.id || obj.ideviceId || obj.dataId || '';

        let evaluation = null;
        const rawEval =
            typeof obj['data-evaluation'] !== 'undefined'
                ? obj['data-evaluation']
                : typeof obj['data-evaluationb'] !== 'undefined'
                  ? obj['data-evaluationb']
                  : undefined;

        if (typeof rawEval !== 'undefined') {
            const v = String(rawEval).trim().toLowerCase();
            evaluation = v === 'true' || v === '1' || v === 'yes' || v === 'on';
        }

        if (evaluationId && evaluationId.length > 0)
            return { dataId, evaluationId, evaluation };
        return false;
    },

    loadDataGame(data) {
        const json = data.text(),
            mOptions =
                $exeDevices.iDevice.gamification.helpers.isJsonString(json);
        const tmpData = $eXeInforme.getDataStorage(mOptions.evaluationID);
        mOptions.dataIDevices = Array.isArray(tmpData) ? tmpData : [];

        mOptions.activeLinks =
            this.isInExe ||
            $('body').hasClass('exe-scorm') ||
            typeof mOptions.activeLinks == 'undefined'
                ? false
                : mOptions.activeLinks;

        return mOptions;
    },

    /**
     * Path of the package root, given the path of the page showing the report.
     *
     * The exporter writes the cover to `index.html` at the root and every other
     * page to `html/<name>.html`, so walking up means dropping the file name
     * and then the `html` folder if the page was in one. Both the page links
     * and the content.xml fetch resolve from here: they used to compute it
     * separately, and each got it wrong in a different place.
     */
    getPackageRoot: function (pathname) {
        return String(pathname || '')
            .replace(/\/[^/]*\.[^/]*$/, '')
            .replace(/\/+$/, '')
            .replace(/\/html$/i, '');
    },

    getURLPage: function (pageId) {
        if (!pageId) return '';

        const url = new URL(window.location.href);
        const base = $eXeInforme.getPackageRoot(url.pathname);

        if (pageId === 'index') {
            url.pathname = `${base}/index.html`;
        } else {
            url.pathname = `${base}/html/${pageId}.html`;
        }

        return url.toString();
    },

    createInterfaceinforme: function (instanceIndex) {
        const idx = instanceIndex || 0;
        const msgs = $eXeInforme.options.msgs;
        const download = msgs.msgDownload || 'Descargar informe de progreso';
        const localmod =
            msgs.msgLocalMode ||
            'En modo local, los resultados de las actividades realizadas no se pueden mostrar en el informe';
        const html = `<div class="IFPP-MainContainer" >
                        <p id="informeNotLocal-${idx}" class="informeNotLocal" style="display:none">${localmod}<p>
                        <div class="IFPP-GameContainer" id="informeGameContainer-${idx}">
                            <div id="informeData-${idx}" class="IFPP-Data" ></div>
                        </div>
                            <a id="informeDownloadLink-${idx}" class="informeDownloadLink" href="#" download="imagen.jpg" style="display: none;">${download}</a>
                        </div>
                    </div>`;
        return html;
    },

    /**
     * Turn a page title into the file name the exporter gave that page.
     *
     * This has to stay identical to BaseExporter.sanitizePageFilename(): the
     * report links to files it does not name, and every divergence produced a
     * 404 -- the previous version collapsed repeated separators, so a page
     * titled 'Adivina - Acceso' was linked as 'adivina-acceso.html' while the
     * exporter had written 'adivina---acceso.html'.
     */
    normalizeFileName: function (fileName) {
        if (typeof fileName !== 'string') return '';

        const sanitized = fileName
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9\s-]/g, '')
            .replace(/\s+/g, '-')
            .substring(0, 50);

        // A title written entirely in a non-Latin script strips down to
        // nothing, and the exporter names that page 'page.html'.
        return sanitized || 'page';
    },

    generateHtmlFromPages: function (pages, acc) {
        const isRootCall = !acc;
        acc = acc || { count: 0 };

        let html = isRootCall
            ? '<ul class="IFPP-PagesContainerUl">'
            : '<ul class="IFPP-Children">';
        let firstRootPending = true;

        pages.forEach((page) => {
            const hasParent = Boolean(page.parentId) || Boolean(page.parentID);
            const pageIdAttr =
                !hasParent && firstRootPending ? 'index' : page.id;
            if (!hasParent && firstRootPending) firstRootPending = false;

            let pageHtml = `<li class="IFPP-PageItem" data-page-id="${pageIdAttr}">`;
            pageHtml += `<div class="IFPP-PageTitleDiv">
                            <div class="IFPP-PageIcon"></div>
                            <div class="IFPP-PageTitle">${page.title}</div>
                        </div>`;
            let componentsHtml = '';

            if (page.components && page.components.length > 0) {
                componentsHtml += '<ul class="IFPP-Components">';
                page.components.forEach((component) => {
                    const surl =
                        $eXeInforme.isInExe || !page.title
                            ? ''
                            : $eXeInforme.getURLPage(page.url) +
                              `#${component.ideviceID}`;
                    const isEvaluable =
                        component.evaluation &&
                        component.evaluationID &&
                        $eXeInforme.options.evaluationID &&
                        $eXeInforme.options.evaluationID ==
                            component.evaluationID;

                    if (isEvaluable) {
                        acc.count += 1;
                    }
                    const iconClass = isEvaluable
                        ? 'IFPP-IdiviceIcon'
                        : 'IFPP-IdiviceIconNo';
                    const componentScore = isEvaluable
                        ? `<div class="IFPP-ComponentDateScore">
                               <div class="IFPP-ComponentDate"></div>
                               <div class="IFPP-ComponentScore" style="text-align:right;min-width:1em"></div>
                           </div>`
                        : '';
                    const typeIdevice = $eXeInforme.getTypeLabel(
                        component.odeIdeviceTypeName
                    );

                    const inWeb =
                        !$eXeInforme.isInExe &&
                        location.protocol !== 'file:' &&
                        typeof window.API === 'undefined' &&
                        typeof window.API_1484_11 === 'undefined' &&
                        Boolean($eXeInforme.options?.activeLinks) &&
                        Boolean(isEvaluable) &&
                        typeof surl === 'string' &&
                        surl.length > 4;

                    const showLinks = inWeb
                        ? `<div class="IFPP-PageTitleDiv">
                                <a href="#" class="IFPP-PageTitleDiv IFPP-IdeviceLink" data-page-id="${surl}" data-idevice-id="${component.ideviceID}" title="${$eXeInforme.options.msgs.msgSeeActivity}">
                                    <div class="IFPP-Icon ${iconClass}"></div>
                                    <div class="IFPP-ComponentTitle">${component.blockName || ''}</div>
                                </a>
                                ${typeIdevice}
                            </div>`
                        : `<div class="IFPP-PageTitleDiv">
                                <div class="IFPP-Icon ${iconClass}"></div>
                                <div class="IFPP-ComponentTitle">${component.blockName || ''}</div>
                                ${typeIdevice}
                            </div>`;
                    componentsHtml += `<li class="IFPP-ComponentItem" data-component-id="${component.ideviceID}" data-is-evaluable="${isEvaluable}">
                                            <div class="IFPP-ComponentData">
                                                ${showLinks}
                                            </div>
                                            ${componentScore}
                                        </li>`;
                });
                componentsHtml += '</ul>';
            }

            let childrenHtml = '';
            if (page.children && page.children.length > 0) {
                childrenHtml = $eXeInforme.generateHtmlFromPages(
                    page.children,
                    acc
                );
            }

            pageHtml += componentsHtml;
            pageHtml += childrenHtml;
            pageHtml += '</li>';

            html += pageHtml;
        });
        html += '</ul>';

        if (isRootCall) {
            $eXeInforme.options.number = acc.count;
        }

        $('#informeEvalutationNumber').html(
            $eXeInforme.options.msgs.msgNoPendientes.replace(
                '%s',
                $eXeInforme.options.number
            )
        );

        return html;
    },

    generateHtmlFromJsonPages: function (pages, acc) {
        const isRootCall = !acc;
        acc = acc || { count: 0 };

        let html = isRootCall
            ? '<ul class="IFPP-PagesContainerUl">'
            : '<ul class="IFPP-Children">';
        let pn = true,
            pageId = '';

        pages.forEach((page) => {
            const pId = page.odePageId || page.id || '';
            const pTitle = page.name || page.title || '';
            let pUrl = page.url || $eXeInforme.normalizeFileName(pTitle) || '';
            const hasParent =
                typeof page.parentID != 'undefined' && page.parentID != null;

            if (pn && !hasParent) {
                pUrl = 'index';
                pageId = 'index';
                pn = false;
            } else {
                pageId = pId || '';
            }

            let pageHtml = `<li class="IFPP-PageItem" data-page-id="${pageId}">`;
            pageHtml += `<div class="IFPP-PageTitleDiv">
                        <div class="IFPP-PageIcon"></div>
                        <div class="IFPP-PageTitle">${pTitle}</div>
                     </div>`;

            let componentsHtml = '';
            if (page.components && page.components.length > 0) {
                componentsHtml += '<ul class="IFPP-Components">';

                page.components.forEach((component) => {
                    const ideviceID =
                        component.odeIdeviceId || component.ideviceID || '';
                    const blockName = component.blockName || '';
                    const odeIdeviceTypeName =
                        component.odeIdeviceTypeName || '';
                    const evaluationID = component.evaluationID || '';
                    const evaluation = component.evaluation || false;

                    const surl =
                        $eXeInforme.isInExe || !pTitle
                            ? ''
                            : $eXeInforme.getURLPage(pUrl) + `#${ideviceID}`;

                    const isEvaluable =
                        evaluation &&
                        evaluationID &&
                        $eXeInforme.options.evaluationID &&
                        $eXeInforme.options.evaluationID == evaluationID;

                    if (isEvaluable) {
                        acc.count += 1;
                    }

                    const iconClass = isEvaluable
                        ? 'IFPP-IdiviceIcon'
                        : 'IFPP-IdiviceIconNo';

                    const componentScore = isEvaluable
                        ? `<div class="IFPP-ComponentDateScore">
                           <div class="IFPP-ComponentDate"></div>
                           <div class="IFPP-ComponentScore" style="text-align:right:min-width:1em"></div>
                       </div>`
                        : '';

                    const typeIdevice =
                        $eXeInforme.getTypeLabel(odeIdeviceTypeName);

                    const inWeb =
                        !$eXeInforme.isInExe &&
                        location.protocol !== 'file:' &&
                        typeof window.API === 'undefined' &&
                        typeof window.API_1484_11 === 'undefined' &&
                        Boolean($eXeInforme.options?.activeLinks) &&
                        Boolean(isEvaluable) &&
                        typeof surl === 'string' &&
                        surl.length > 4;

                    const showLinks = inWeb
                        ? `<div class="IFPP-PageTitleDiv">
                           <a href="#" class="IFPP-PageTitleDiv IFPP-IdeviceLink" data-page-id="${surl}" data-idevice-id="${ideviceID}" title="${$eXeInforme.options.msgs.msgSeeActivity}">
                               <div class="IFPP-Icon ${iconClass}"></div>
                               <div class="IFPP-ComponentTitle">${blockName}</div>
                           </a>
                           ${typeIdevice}
                       </div>`
                        : `<div class="IFPP-PageTitleDiv">
                           <div class="IFPP-Icon ${iconClass}"></div>
                           <div class="IFPP-ComponentTitle">${blockName}</div>
                           ${typeIdevice}
                       </div>`;

                    componentsHtml += `<li class="IFPP-ComponentItem" data-component-id="${ideviceID}" data-is-evaluable="${isEvaluable}">
                                       <div class="IFPP-ComponentData">
                                           ${showLinks}
                                       </div>
                                       ${componentScore}
                                   </li>`;
                });

                componentsHtml += '</ul>';
            }

            let childrenHtml = '';
            if (page.children && page.children.length > 0) {
                childrenHtml = $eXeInforme.generateHtmlFromJsonPages(
                    page.children,
                    acc
                );
            }

            pageHtml += componentsHtml;
            pageHtml += childrenHtml;
            pageHtml += '</li>';

            html += pageHtml;
        });

        html += '</ul>';

        if (isRootCall) {
            $eXeInforme.options.number = acc.count;
        }

        $('#informeEvalutationNumber').html(
            $eXeInforme.options.msgs.msgNoPendientes.replace(
                '%s',
                $eXeInforme.options.number
            )
        );

        return html;
    },

    applyTypeShow: function (typeshow, instanceIndex) {
        const idx = instanceIndex || 0;
        const $gameContainer = $(`#informePagesContainer-${idx}`);
        
        if (typeshow == 1) {
            $gameContainer.find('.IFPP-ComponentItem').each(function () {
                const isEvaluable = $(this).data('is-evaluable');
                if (!isEvaluable) {
                    $(this).hide();
                } else {
                    $(this).show();
                }
            });
            $gameContainer.find('.IFPP-PageItem').show();
        } else if (typeshow == 2) {
            $gameContainer.find('.IFPP-ComponentItem').each(function () {
                const isEvaluable = $(this).data('is-evaluable');
                if (!isEvaluable) {
                    $(this).hide();
                    $(this).attr('data-should-show', 'false');
                } else {
                    $(this).show();
                    $(this).attr('data-should-show', 'true');
                }
            });

            function processPageItem($pageItem) {
                let hasEvaluableComponents =
                    $pageItem.find(
                        '> ul.IFPP-Components > .IFPP-ComponentItem[data-should-show="true"]'
                    ).length > 0;

                $pageItem.find('> ul > .IFPP-PageItem').each(function () {
                    const childHasEvaluable = processPageItem($(this));
                    hasEvaluableComponents =
                        hasEvaluableComponents || childHasEvaluable;
                });

                if (hasEvaluableComponents) {
                    $pageItem.show();
                    $pageItem.attr('data-should-show', 'true');
                } else {
                    $pageItem.hide();
                    $pageItem.attr('data-should-show', 'false');
                }

                return hasEvaluableComponents;
            }

            $gameContainer.find('> .IFPP-PagesContainerUl > .IFPP-PageItem').each(function () {
                processPageItem($(this));
            });
        } else {
            $gameContainer.find('.IFPP-ComponentItem').show();
            $gameContainer.find('.IFPP-PageItem').show();
        }
    },

    formatNumber: function (num) {
        if (typeof num !== 'number' || isNaN(num)) return 0;
        return Number.isInteger(num) ? num : num.toFixed(2);
    },

    updatePages: function (data, instanceIndex) {
        const idx = instanceIndex || 0;
        let completed = 0;
        let score = 0;
        let date = '';
        if (data) {
            data.forEach((idevice) => {
                let $idevice = $(`#informeGameContainer-${idx}`).find(
                    `.IFPP-ComponentItem[data-component-id="${idevice.id}"]`
                );
                if ($idevice.length === 1) {
                    completed++;
                    let sp = parseFloat(idevice.score) || 0;
                    score += sp;
                    date = idevice.date;
                    $idevice.find('.IFPP-ComponentDate').text(date);
                    $idevice
                        .find('.IFPP-ComponentScore')
                        .text($eXeInforme.formatNumber(sp));

                    // The verdict is not recomputed here. Each activity was
                    // judged against its own pass mark when it reported, and
                    // stored the outcome in `state` (2 = passed). Comparing
                    // the score against a literal 5 instead contradicted that:
                    // an activity whose author set the mark at 8 was listed as
                    // "not passed" in its own row and painted green here.
                    // A record written by the live event may carry no state, so
                    // the project mark is the fallback -- never a literal 5.
                    let passed =
                        typeof idevice.state === 'undefined'
                            ? sp >= $exe.passScore.get()
                            : idevice.state === 2;
                    let bgc = passed ? '#007F5F' : '#B61E1E';
                    let icon = passed
                        ? 'IFPP-IdiviceIconPass'
                        : 'IFPP-IdiviceIconFail';
                    $idevice
                        .find('.IFPP-Icon')
                        .removeClass(
                            'IFPP-IdiviceIconFail IFPP-IdiviceIconPass IFPP-IdiviceIcon'
                        )
                        .addClass(icon);
                    $idevice.find('.IFPP-ComponentScore').css({ color: bgc });
                }
            });
        }

        let scorepartial = completed > 0 ? score / completed : 0;
        scorepartial = $eXeInforme.formatNumber(scorepartial);

        let scoretotal = score / $eXeInforme.options.number;
        scoretotal = $eXeInforme.formatNumber(scoretotal);

        // The average spans activities that may each carry a different mark,
        // so the project's is the only threshold that means anything for it.
        let bgc = scoretotal < $exe.passScore.get() ? '#B61E1E' : '#007F5F';
        $(`#informeTotalActivities-${idx}`).text(
            $eXeInforme.options.msgs.mssActivitiesNumber.replace(
                '%s',
                $eXeInforme.options.number
            )
        );
        $(`#informeCompletedActivities-${idx}`).text(
            $eXeInforme.options.msgs.msgActivitiesCompleted.replace(
                '%s',
                completed
            )
        );

        $(`#informeTotalScore-${idx}`).text(
            $eXeInforme.options.msgs.msgAverageScore1.replace('%s', scoretotal)
        );
        $(`#informeTotalScoreA-${idx}`).text(
            $eXeInforme.options.msgs.msgAverageScoreCompleted.replace(
                '%s',
                scorepartial
            )
        );

        $(`#informeScoretTotal-${idx}`).text(scoretotal);
        $(`#informeScoreBar-${idx}`).css({ 'background-color': bgc });
    },

    createPagesHtml: function (idevices) {
        let pages =
            $eXeInforme.options.msgs.msgReload ||
            'Edita este idevice para actualizar sus contenidos';
        if (idevices) {
            pages = $eXeInforme.generateHtmlFromPages(idevices);
        }
        return pages;
    },

    createTableIdevices: function (pages, instanceIndex) {
        const idx = instanceIndex || 0;
        let userDisplay = $eXeInforme.options.userData ? 'flex' : 'none';
        let table = `
            <div class="IFPP-Table" id="informeTable-${idx}">
                <div id="informeTitleProyect-${idx}" class="IFPP-Title">
                    ${$eXeInforme.options.msgs.msgReportTitle}
                </div>
                <div id="informeUserData-${idx}" class="IFPP-UserData" style="display:${userDisplay};">
                    <div id="informeUserNameDiv-${idx}" class="IFPP-UserName">
                        <label for="informeUserName-${idx}">${$eXeInforme.options.msgs.msgName}: </label>
                        <input type="text" id="informeUserName-${idx}" class="informeUserName">
                    </div>
                    <div id="informeUserDateDiv-${idx}" class="IFPP-UserDate">
                        <label for="informeUserDate-${idx}">${$eXeInforme.options.msgs.msgDate}: </label>
                        <input type="text" id="informeUserDate-${idx}" class="informeUserDate" disabled>
                    </div>
                </div>
                <div class="IFPP-Header">
                    <div id="informeTotalActivities-${idx}" class="informeTotalActivities"></div>
                    <div id="informeCompletedActivities-${idx}" class="informeCompletedActivities"></div>
                    <div id="informeTotalScoreA-${idx}" class="informeTotalScoreA"></div>
                    <div id="informeTotalScore-${idx}" class="informeTotalScore"></div>
                </div>
                <div id="informePlusDiv-${idx}" class="IFPP-Plus">
                    <div>${$eXeInforme.options.msgs.mgsSections}:</div>
                        <div class="IFPP-PagesContainer" id="informePagesContainer-${idx}">${pages}</div>
                        <div id="informeScoreBar-${idx}" class="IFPP-GameScore">
                            <div>${$eXeInforme.options.msgs.msgAverageScore}</div>
                            <div id="informeScoretTotal-${idx}" class="informeScoretTotal"></div>
                        </div>
                    </div>
                    <div id="informeButtons-${idx}" class="IFPP-LinksInforme" style="background-color:white; text-align:right">
                        <button id="informeReboot-${idx}" class="btn btn-primary informeReboot" type="button" data-instance="${idx}">${$eXeInforme.options.msgs.msgReboot}</button>
                        <button id="informeCapture-${idx}" class="btn btn-primary informeCapture" type="button" data-instance="${idx}">${$eXeInforme.options.msgs.msgSave}</button>
                    </div>
                </div>`;

        $(`#informeData-${idx}`).empty();
        $(`#informeData-${idx}`).append(table);
        $(`#informeUserDate-${idx}`).val($eXeInforme.getDateNow());
    },

    getDataStorage: function (id) {
        const key = 'dataEvaluation-' + id;
        const parsed = $exeDevices.iDevice.gamification.helpers.isJsonString(
            localStorage.getItem(key)
        );
        return parsed && Array.isArray(parsed.activities)
            ? parsed.activities
            : [];
    },

    // Handler for gamification-evaluation-saved event (stored as named function for removal)
    _onGamificationSaved: function (ev) {
        const d = ev && ev.detail ? ev.detail : null;
        if (!d) return;
        const targetEval = $eXeInforme?.options?.evaluationID;
        const eventEval = d.evaluationID || d.evaluationId;
        if (
            !targetEval ||
            !eventEval ||
            String(targetEval) !== String(eventEval)
        )
            return;

        const data = $eXeInforme.updateIdevicesData(d);
        $eXeInforme.updatePages(data);
    },

    addEvents: function () {
        // Remove any previously registered handlers to avoid duplicates
        $(document).off('click.informeReport');
        window.removeEventListener('gamification-evaluation-saved', $eXeInforme._onGamificationSaved);
        
        // Use document-level delegation to handle all instances with namespace
        $(document).on('click.informeReport', '.informeReboot', function (e) {
            e.preventDefault();
            const idx = $(this).data('instance') || 0;
            const mOption = $eXeInforme.instances[idx] || $eXeInforme.options;
            if (confirm(mOption.msgs.msgDelete)) {
                localStorage.removeItem(
                    'dataEvaluation-' + mOption.evaluationID
                );
                mOption.dataIDevices = [];
                $eXeInforme.loadCourseMap(mOption, idx, false);
            }
        });

        $(document).on('click.informeReport', '.informeCapture', function (e) {
            e.preventDefault();
            const idx = $(this).data('instance') || 0;
            $eXeInforme.saveReport(idx);
        });

        $(document).on('click.informeReport', '.IFPP-IdeviceLink', function (e) {
            e.preventDefault();
            const url = $(this).data('page-id');
            const idevice = $(this).data('idevice-id');
            if (!url || !idevice) return;
            localStorage.setItem('hashScrolled', idevice);
            try {
                window.location.href = url;
            } catch (_) {}
        });

        // Add window event listener
        window.addEventListener('gamification-evaluation-saved', $eXeInforme._onGamificationSaved);
    },
    updateIdevicesData: function (detail) {
        try {
            if (!detail) return this.dataIDevices || [];
            const ideviceId = String(detail.ideviceId || detail.id || '');
            if (!ideviceId) return this.dataIDevices || [];

            const rawScore = parseFloat(detail.score);
            const score = isNaN(rawScore) ? 0 : rawScore;
            const now = this.getDateNow();
            const state =
                typeof detail.state !== 'undefined' ? detail.state : undefined;
            const ideviceType = detail.ideviceType || '';

            if (!Array.isArray(this.dataIDevices)) this.dataIDevices = [];

            const idx = this.dataIDevices.findIndex(
                (x) => String(x.id) === ideviceId
            );
            if (idx >= 0) {
                this.dataIDevices[idx].score = score;
                this.dataIDevices[idx].date = now;
                if (state !== undefined) this.dataIDevices[idx].state = state;
                if (ideviceType)
                    this.dataIDevices[idx].ideviceType = ideviceType;
            } else {
                this.dataIDevices.push({
                    id: ideviceId,
                    score: score,
                    date: now,
                    state: state,
                    ideviceType: ideviceType,
                });
            }
            return this.dataIDevices;
        } catch (e) {
            console.error('updateIdevicesData error:', e);
            return this.dataIDevices || [];
        }
    },
    getElectronAPI: function () {
        try {
            if (window.electronAPI) return window.electronAPI;
            if (window.parent && window.parent !== window && window.parent.electronAPI) {
                return window.parent.electronAPI;
            }
        } catch (_e) {
            // Cross-origin access blocked
        }
        return null;
    },

    saveReport: function (instanceIndex) {
        const idx = instanceIndex || 0;
        if ($eXeInforme.options.userData) {
            if ($(`#informeUserName-${idx}`).val().trim() === '') {
                var msg =
                    $eXeInforme.options.msgs.msgNotCompleted +
                    ': ' +
                    $eXeInforme.options.msgs.msgName;
                alert(msg);
                return;
            }
        }
        var divElement = document.getElementById(`informeTable-${idx}`);
        if (!divElement) {
            console.error(
                'No se encontró el elemento con el ID proporcionado.'
            );
            return;
        }
        $(`#informeButtons-${idx}`).hide();
        const captureTarget = $eXeInforme.buildCaptureTarget(divElement);
        html2canvas(captureTarget || divElement, {
            backgroundColor: '#ffffff',
            scale: 2,
            useCORS: true,
            logging: false,
            onclone: function (clonedDoc) {
                var links = clonedDoc.querySelectorAll(
                    'link[rel="stylesheet"]'
                );
                for (var i = 0; i < links.length; i++) {
                    links[i].parentNode &&
                        links[i].parentNode.removeChild(links[i]);
                }
            },
        })
            .then(function (canvas) {
                const imgData = canvas.toDataURL('image/png');
                const fileBase =
                    $eXeInforme.options.msgs.msgReport || 'informe';
                const doPdf = function () {
                    try {
                        if (!(window.jspdf && window.jspdf.jsPDF)) return false;
                        const { jsPDF } = window.jspdf;
                        const pdf = new jsPDF({
                            orientation: 'p',
                            unit: 'mm',
                            format: 'a4',
                        });
                        const pageWidth = pdf.internal.pageSize.getWidth();
                        const pageHeight = pdf.internal.pageSize.getHeight();
                        const horizontalMargin = 10;
                        const imgWidth = Math.max(
                            20,
                            pageWidth - horizontalMargin * 2
                        );
                        const xOffset = (pageWidth - imgWidth) / 2;
                        const imgProps = {
                            width: canvas.width,
                            height: canvas.height,
                        };
                        const imgHeight =
                            (imgProps.height * imgWidth) / imgProps.width;
                        let y = 0;
                        const pageCanvas = document.createElement('canvas');
                        const ctx = pageCanvas.getContext('2d');
                        const ratio = imgWidth / imgProps.width;
                        pageCanvas.width = imgProps.width;
                        pageCanvas.height = Math.min(
                            imgProps.height,
                            Math.round(pageHeight / ratio)
                        );

                        let sY = 0;
                        while (sY < imgProps.height) {
                            const sliceHeight = Math.min(
                                pageCanvas.height,
                                imgProps.height - sY
                            );
                            pageCanvas.height = sliceHeight;
                            ctx.clearRect(
                                0,
                                0,
                                pageCanvas.width,
                                pageCanvas.height
                            );
                            ctx.drawImage(
                                canvas,
                                0,
                                sY,
                                pageCanvas.width,
                                sliceHeight,
                                0,
                                0,
                                pageCanvas.width,
                                sliceHeight
                            );
                            const sliceData = pageCanvas.toDataURL('image/png');
                            const sliceHeightMM = sliceHeight * ratio;
                            if (y > 0) pdf.addPage();
                            pdf.addImage(
                                sliceData,
                                'PNG',
                                xOffset,
                                0,
                                imgWidth,
                                sliceHeightMM
                            );
                            sY += sliceHeight;
                            y += sliceHeightMM;
                        }
                        const pdfFileName = fileBase + '.pdf';
                        const electronAPI = $eXeInforme.getElectronAPI();
                        if (electronAPI && typeof electronAPI.saveBufferAs === 'function') {
                            const blob = pdf.output('blob');
                            const reader = new FileReader();
                            reader.onload = function () {
                                const uint8 = new Uint8Array(reader.result);
                                electronAPI.saveBufferAs(uint8, 'progress-report-pdf', pdfFileName);
                            };
                            reader.readAsArrayBuffer(blob);
                            return true;
                        }
                        pdf.save(pdfFileName);
                        return true;
                    } catch (e) {
                        console.error('PDF generation error:', e);
                        return false;
                    }
                };

                const fallbackPng = function () {
                    try {
                        const pngName = fileBase + '.png';
                        const electronAPI = $eXeInforme.getElectronAPI();
                        if (electronAPI && typeof electronAPI.saveBufferAs === 'function') {
                            const base64 = imgData.split(',')[1];
                            const binaryString = atob(base64);
                            const bytes = new Uint8Array(binaryString.length);
                            for (let i = 0; i < binaryString.length; i++) {
                                bytes[i] = binaryString.charCodeAt(i);
                            }
                            electronAPI.saveBufferAs(bytes, 'progress-report-png', pngName);
                            return;
                        }
                        const link = document.createElement('a');
                        link.href = imgData;
                        link.download = pngName;
                        link.click();
                    } catch (e) {
                        console.error('PNG download error:', e);
                    }
                };

                if (window.jspdf && window.jspdf.jsPDF) {
                    if (!doPdf()) fallbackPng();
                } else {
                    $eXeInforme.ensureJsPDF(
                        () => {
                            if (!doPdf()) fallbackPng();
                        },
                        () => fallbackPng()
                    );
                }
            })
            .catch(function (error) {
                $(`#informeButtons-${idx}`).show();
                console.error('Error al generar la captura: ', error);
            })
            .finally(function () {
                if (
                    captureTarget &&
                    captureTarget.getAttribute &&
                    captureTarget.getAttribute('data-progress-capture-temp') ===
                        '1'
                ) {
                    captureTarget.parentNode &&
                        captureTarget.parentNode.removeChild(captureTarget);
                }
                $(`#informeButtons-${idx}`).show();
            });
    },

    buildCaptureTarget: function (sourceElement) {
        if (!sourceElement) return null;

        var temp = document.createElement('div');
        temp.className = 'IFPP-MainContainer';
        temp.setAttribute('data-progress-capture-temp', '1');
        temp.style.position = 'fixed';
        temp.style.left = '-99999px';
        temp.style.top = '0';
        temp.style.width = '1200px';
        temp.style.background = '#fff';
        temp.style.padding = '16px';
        temp.style.boxSizing = 'border-box';
        temp.style.zIndex = '-1';

        temp.appendChild(this.cloneNodeWithComputedStyles(sourceElement));
        document.body.appendChild(temp);
        return temp;
    },

    cloneNodeWithComputedStyles: function (sourceNode) {
        var clone = sourceNode.cloneNode(true);
        this.applyComputedStylesRecursive(sourceNode, clone);
        return clone;
    },

    applyComputedStylesRecursive: function (sourceNode, targetNode) {
        if (
            !sourceNode ||
            !targetNode ||
            sourceNode.nodeType !== 1 ||
            targetNode.nodeType !== 1
        ) {
            return;
        }

        var computed = window.getComputedStyle(sourceNode);
        if (computed) {
            for (var i = 0; i < computed.length; i++) {
                var prop = computed[i];
                var value = computed.getPropertyValue(prop);
                if (value && value !== '') {
                    targetNode.style.setProperty(prop, value);
                }
            }
        }

        var sourceChildren = sourceNode.children;
        var targetChildren = targetNode.children;
        var childCount = Math.min(sourceChildren.length, targetChildren.length);
        for (var j = 0; j < childCount; j++) {
            this.applyComputedStylesRecursive(
                sourceChildren[j],
                targetChildren[j]
            );
        }
    },

    showMessage: function (type, message) {
        var colors = [
                '#555555',
                $eXeInforme.borderColors.red,
                $eXeInforme.borderColors.green,
                $eXeInforme.borderColors.blue,
                $eXeInforme.borderColors.yellow,
            ],
            color = colors[type];
        $('#informePAuthor-' + instance).text(message);
        $('#informePAuthor-' + instance).css({
            color: color,
        });
    },

    getDateNow: function () {
        var dateNow = new Date();
        var dia = $eXeInforme.addZero(dateNow.getDate());
        var mes = $eXeInforme.addZero(dateNow.getMonth() + 1);
        var anio = dateNow.getFullYear();
        var hora = $eXeInforme.addZero(dateNow.getHours());
        var minutos = $eXeInforme.addZero(dateNow.getMinutes());
        var segundos = $eXeInforme.addZero(dateNow.getSeconds());

        return (
            dia +
            '/' +
            mes +
            '/' +
            anio +
            ' ' +
            hora +
            ':' +
            minutos +
            ':' +
            segundos
        );
    },

    addZero: function (number) {
        return number < 10 ? '0' + number : number;
    },

    ensureJsPDF: function (onReady, onError) {
        try {
            if (window.jspdf && window.jspdf.jsPDF) {
                onReady();
                return;
            }
        } catch (_) {}
        const scriptId = 'jspdf-umd-loader';
        if (document.getElementById(scriptId)) {
            let tries = 0;
            const iv = setInterval(() => {
                tries++;
                if (window.jspdf && window.jspdf.jsPDF) {
                    clearInterval(iv);
                    onReady();
                } else if (tries > 50) {
                    clearInterval(iv);
                    onError && onError();
                }
            }, 100);
            return;
        }
        const s = document.createElement('script');
        s.id = scriptId;
        s.src = 'https://cdn.jsdelivr.net/npm/jspdf/dist/jspdf.umd.min.js';
        s.async = true;
        s.onload = function () {
            onReady();
        };
        s.onerror = function () {
            onError && onError();
        };
        document.head.appendChild(s);
    },
};
$(function () {
    $eXeInforme.init();
});
