/**
 * Tests for progress-report edition iDevice
 */

/* eslint-disable no-undef */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load the iDevice code
const iDevicePath = path.join(__dirname, 'progress-report.js');
const iDeviceCode = fs.readFileSync(iDevicePath, 'utf8');

// The real jQuery installed by the Vitest setup, kept aside because
// loadIdevice() below replaces the global with a stub for the pure-function
// tests. The lifecycle tests put it back.
const realJQuery = global.$;

/**
 * Helper to load the iDevice with mocked globals
 */
function loadIdevice() {
    // Create mock for $exeDevices.iDevice.gamification.helpers.isJsonString
    const isJsonString = (str) => {
        try {
            return JSON.parse(str);
        } catch (e) {
            return false;
        }
    };

    // Mock $eXeInforme for normalizeFileName reference in buildNestedPages
    global.$eXeInforme = {
        normalizeFileName: (fileName) => fileName?.toLowerCase().replace(/\s+/g, '-') || '',
        getEvaluatioID: () => ({ evaluation: false, ideviceID: '', evaluationID: '' }),
    };

    // Mock $exeDevices
    global.$exeDevices = {
        iDevice: {
            gamification: {
                helpers: {
                    isJsonString,
                },
            },
        },
    };

    // Mock $exeDevicesEdition
    global.$exeDevicesEdition = {
        iDevice: {
            gamification: {
                common: {
                    getLanguageTab: () => '',
                },
            },
            tabs: {
                init: () => {},
            },
        },
    };

    // Mock jQuery
    global.$ = (typeof mock !== 'undefined' ? mock : function() {})(() => ({
        val: () => '',
        find: () => ({ length: 0 }),
        hide: () => {},
        show: () => {},
        on: () => {},
        data: () => null,
        each: () => {},
        children: () => ({ length: 0, each: () => {} }),
    }));
    global.jQuery = global.$;

    // Mock eXeLearning
    global.eXeLearning = {
        app: {
            project: {
                odeId: 'test-ode-id',
            },
        },
    };

    // Mock translation function
    global._ = (str) => str;

    // Replace 'var $exeDevice' with 'global.$exeDevice' to expose it
    const modifiedCode = iDeviceCode.replace(/var \$exeDevice/, 'global.$exeDevice');
    eval(modifiedCode);

    return global.$exeDevice;
}

describe('progress-report edition iDevice', () => {
    let $exeDevice;

    beforeEach(() => {
        // Reset globals before each test for isolation
        global.$exeDevice = undefined;
        $exeDevice = loadIdevice();
    });

    describe('normalizeFileName', () => {
        test('should handle basic accented characters', () => {
            expect($exeDevice.normalizeFileName('café')).toBe('cafe');
            expect($exeDevice.normalizeFileName('naïve')).toBe('naive');
        });

        test('should convert spaces to hyphens', () => {
            expect($exeDevice.normalizeFileName('hello world')).toBe('hello-world');
        });

        test('should handle special Spanish characters', () => {
            expect($exeDevice.normalizeFileName('niño')).toBe('nino');
            expect($exeDevice.normalizeFileName('España')).toBe('espana');
        });

        test('should handle German umlauts', () => {
            expect($exeDevice.normalizeFileName('München')).toBe('muenchen');
            // Note: ß is not in the replacement map so it stays as is
            expect($exeDevice.normalizeFileName('Größe')).toBe('groeße');
        });

        test('should convert to lowercase', () => {
            expect($exeDevice.normalizeFileName('HELLO')).toBe('hello');
            expect($exeDevice.normalizeFileName('TeSt')).toBe('test');
        });

        test('should handle empty string', () => {
            expect($exeDevice.normalizeFileName('')).toBe('');
        });

        test('should handle null/undefined', () => {
            expect($exeDevice.normalizeFileName(null)).toBe('');
            expect($exeDevice.normalizeFileName(undefined)).toBe('');
        });

        test('should handle Polish characters', () => {
            expect($exeDevice.normalizeFileName('łódź')).toBe('lodz');
            expect($exeDevice.normalizeFileName('żółć')).toBe('zolc');
        });

        test('should handle Czech characters', () => {
            // š -> sh, ž -> zh, ť -> t, č -> ch, ý -> y according to replacement map
            expect($exeDevice.normalizeFileName('Příliš')).toBe('prilish');
            expect($exeDevice.normalizeFileName('žluťoučký')).toBe('zhlutouchky');
        });
    });

    describe('extractEvaluationDataHtml', () => {
        test('should extract data from valid HTML', () => {
            const html =
                '<div data-id="idev123" data-evaluationid="eval456" data-evaluationb="true"></div>';
            const result = $exeDevice.extractEvaluationDataHtml(html);
            expect(result).toEqual({
                dataId: 'idev123',
                evaluationId: 'eval456',
                evaluation: true,
            });
        });

        test('should return false for invalid HTML', () => {
            expect($exeDevice.extractEvaluationDataHtml('<div></div>')).toBe(false);
            expect($exeDevice.extractEvaluationDataHtml('')).toBe(false);
            expect($exeDevice.extractEvaluationDataHtml(null)).toBe(false);
        });

        test('should handle evaluation boolean variations', () => {
            const html1 =
                '<div data-id="id1" data-evaluationid="eval1" data-evaluationb="false"></div>';
            const result1 = $exeDevice.extractEvaluationDataHtml(html1);
            expect(result1.evaluation).toBe(false);

            const html2 =
                '<div data-id="id2" data-evaluationid="eval2" data-evaluationb="1"></div>';
            const result2 = $exeDevice.extractEvaluationDataHtml(html2);
            expect(result2.evaluation).toBe(true);

            const html3 =
                '<div data-id="id3" data-evaluationid="eval3" data-evaluationb="yes"></div>';
            const result3 = $exeDevice.extractEvaluationDataHtml(html3);
            expect(result3.evaluation).toBe(true);
        });

        test('should default to true when evaluationb is missing', () => {
            const html =
                '<div data-id="id1" data-evaluationid="eval1"></div>';
            const result = $exeDevice.extractEvaluationDataHtml(html);
            expect(result.evaluation).toBe(true);
        });
    });

    describe('extractEvaluationDataJSON', () => {
        test('should extract data from valid JSON', () => {
            const json = JSON.stringify({
                evaluationID: 'eval789',
                id: 'idev123',
                'data-evaluation': 'true',
            });
            const result = $exeDevice.extractEvaluationDataJSON(json);
            expect(result).toEqual({
                dataId: 'idev123',
                evaluationId: 'eval789',
                evaluation: true,
            });
        });

        test('should return false for invalid JSON', () => {
            expect($exeDevice.extractEvaluationDataJSON('not json')).toBe(false);
            expect($exeDevice.extractEvaluationDataJSON('')).toBe(false);
            expect($exeDevice.extractEvaluationDataJSON(null)).toBe(false);
        });

        test('should handle alternative property names', () => {
            const json = JSON.stringify({
                evaluationId: 'eval1',
                ideviceId: 'idev1',
                'data-evaluationb': 'yes',
            });
            const result = $exeDevice.extractEvaluationDataJSON(json);
            expect(result.evaluationId).toBe('eval1');
            expect(result.dataId).toBe('idev1');
            expect(result.evaluation).toBe(true);
        });

        test('should return false when no evaluationId', () => {
            const json = JSON.stringify({ id: 'idev1' });
            expect($exeDevice.extractEvaluationDataJSON(json)).toBe(false);
        });
    });

    describe('getEvaluatioID', () => {
        test('should extract from HTML when available', () => {
            const html =
                '<div data-id="idev123" data-evaluationid="eval456" data-evaluationb="true"></div>';
            const result = $exeDevice.getEvaluatioID(html, null);
            expect(result).toEqual({
                evaluation: true,
                ideviceID: 'idev123',
                evaluationID: 'eval456',
            });
        });

        test('should fall back to JSON when HTML fails', () => {
            const json = JSON.stringify({
                evaluationID: 'eval789',
                id: 'idev456',
                'data-evaluation': 'true',
            });
            const result = $exeDevice.getEvaluatioID('<div></div>', json);
            expect(result.evaluationID).toBe('eval789');
            expect(result.ideviceID).toBe('idev456');
        });

        test('should return empty values when both fail', () => {
            const result = $exeDevice.getEvaluatioID('<div></div>', 'invalid');
            expect(result).toEqual({
                evaluation: false,
                ideviceID: '',
                evaluationID: '',
            });
        });
    });

    describe('buildNestedPages', () => {
        test('should handle empty array', () => {
            const result = $exeDevice.buildNestedPages([]);
            expect(result).toEqual([]);
        });

        test('should handle flat pages', () => {
            const data = [
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Page 1',
                    ode_nav_structure_sync_order: 1,
                },
                {
                    odePageId: 'page2',
                    odeParentPageId: null,
                    pageName: 'Page 2',
                    ode_nav_structure_sync_order: 2,
                },
            ];
            const result = $exeDevice.buildNestedPages(data);
            expect(result.length).toBe(2);
            expect(result[0].title).toBe('Page 1');
            expect(result[1].title).toBe('Page 2');
        });

        test('should handle nested pages', () => {
            const data = [
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Parent',
                    ode_nav_structure_sync_order: 1,
                },
                {
                    odePageId: 'page2',
                    odeParentPageId: 'page1',
                    pageName: 'Child',
                    ode_nav_structure_sync_order: 1,
                },
            ];
            const result = $exeDevice.buildNestedPages(data);
            expect(result.length).toBe(1);
            expect(result[0].children.length).toBe(1);
            expect(result[0].children[0].title).toBe('Child');
        });

        test('should add components to pages', () => {
            const data = [
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Page 1',
                    ode_nav_structure_sync_order: 1,
                    componentId: 'comp1',
                    blockName: 'Block 1',
                    blockOrder: 0,
                    ode_components_sync_order: 1,
                },
            ];
            const result = $exeDevice.buildNestedPages(data);
            expect(result[0].components.length).toBe(1);
            expect(result[0].components[0].blockName).toBe('Block 1');
        });

        test('should sort pages by order', () => {
            const data = [
                {
                    odePageId: 'page2',
                    odeParentPageId: null,
                    pageName: 'Page B',
                    ode_nav_structure_sync_order: 2,
                },
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Page A',
                    ode_nav_structure_sync_order: 1,
                },
            ];
            const result = $exeDevice.buildNestedPages(data);
            expect(result[0].title).toBe('Page A');
            expect(result[1].title).toBe('Page B');
        });

        test('should sort components by blockOrder then ode_components_sync_order', () => {
            const data = [
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Page 1',
                    ode_nav_structure_sync_order: 1,
                    componentId: 'comp2',
                    blockName: 'Block 2',
                    blockOrder: 2,
                    ode_components_sync_order: 1,
                },
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Page 1',
                    ode_nav_structure_sync_order: 1,
                    componentId: 'comp1',
                    blockName: 'Block 1',
                    blockOrder: 1,
                    ode_components_sync_order: 1,
                },
            ];
            const result = $exeDevice.buildNestedPages(data);
            expect(result[0].components[0].blockName).toBe('Block 1');
            expect(result[0].components[1].blockName).toBe('Block 2');
        });

        test('should set first page url to index', () => {
            const data = [
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Home Page',
                    ode_nav_structure_sync_order: 1,
                },
            ];
            const result = $exeDevice.buildNestedPages(data);
            expect(result[0].url).toBe('index');
        });

        test('should handle null rows gracefully', () => {
            const data = [
                null,
                {
                    odePageId: 'page1',
                    odeParentPageId: null,
                    pageName: 'Page 1',
                    ode_nav_structure_sync_order: 1,
                },
                undefined,
            ];
            const result = $exeDevice.buildNestedPages(data);
            expect(result.length).toBe(1);
        });
    });

    // Note: edition version doesn't have 'options' property - it uses form elements instead

    describe('i18n property', () => {
        test('should have i18n translations defined', () => {
            expect($exeDevice.i18n).toBeDefined();
            expect(typeof $exeDevice.i18n).toBe('object');
        });
    });

    describe('ci18n property', () => {
        test('should have ci18n for custom translations', () => {
            expect($exeDevice.ci18n).toBeDefined();
            expect(typeof $exeDevice.ci18n).toBe('object');
        });
    });

    describe('typeshow property', () => {
        test('should have default typeshow value', () => {
            expect($exeDevice.typeshow).toBeDefined();
            expect(typeof $exeDevice.typeshow).toBe('number');
        });
    });

    describe('applyTypeShow', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.applyTypeShow).toBe('function');
        });
    });

    describe('showPages', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.showPages).toBe('function');
        });
    });

    describe('generateHtmlFromPagesEdition', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.generateHtmlFromPagesEdition).toBe('function');
        });
    });

    describe('setMessagesInfo', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.setMessagesInfo).toBe('function');
        });
    });

    describe('createForm', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.createForm).toBe('function');
        });
    });

    describe('init', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.init).toBe('function');
        });
    });

    describe('refreshTranslations', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.refreshTranslations).toBe('function');
        });
    });

    describe('getIdevicesBySessionId', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.getIdevicesBySessionId).toBe('function');
        });
    });

    describe('extractIdevicesFromYjs', () => {
        test('should be defined as a function', () => {
            expect(typeof $exeDevice.extractIdevicesFromYjs).toBe('function');
        });

        test('should use page order instead of navigation index', () => {
            const makeYMap = (data) => ({
                get: (key) => data[key],
            });

            const pageA = makeYMap({
                id: 'page-a',
                title: 'Page A',
                parentId: null,
                order: 9,
                blocks: {
                    length: 0,
                    get: () => null,
                },
            });

            const pageB = makeYMap({
                id: 'page-b',
                title: 'Page B',
                parentId: null,
                order: 2,
                blocks: {
                    length: 0,
                    get: () => null,
                },
            });

            const navigation = {
                length: 2,
                get: (idx) => (idx === 0 ? pageA : pageB),
            };

            const yjsBridge = {
                documentManager: {
                    ydoc: {
                        getArray: () => navigation,
                    },
                },
            };

            const result = $exeDevice.extractIdevicesFromYjs(
                yjsBridge,
                'session-1'
            );

            const rowA = result.find((row) => row.odePageId === 'page-a');
            const rowB = result.find((row) => row.odePageId === 'page-b');

            expect(rowA.ode_nav_structure_sync_order).toBe(9);
            expect(rowB.ode_nav_structure_sync_order).toBe(2);
        });
    });

    describe('msgs property', () => {
        test('should be defined as an object', () => {
            expect($exeDevice.msgs).toBeDefined();
            expect(typeof $exeDevice.msgs).toBe('object');
        });
    });

    describe('id property', () => {
        test('should be an empty string initially', () => {
            expect($exeDevice.id).toBeDefined();
            expect(typeof $exeDevice.id).toBe('string');
        });
    });

    describe('number property', () => {
        test('should be a number', () => {
            expect(typeof $exeDevice.number).toBe('number');
            expect($exeDevice.number).toBe(0);
        });
    });

    describe('sessionIdevices property', () => {
        test('should be defined', () => {
            expect($exeDevice.sessionIdevices).toBeDefined();
        });
    });

    describe('edition lifecycle teardown', () => {
        let lifecycle;

        beforeEach(() => {
            // This file stubs jQuery for the pure-function tests; the lifecycle
            // handlers need the real one back.
            global.$ = realJQuery;
            global.jQuery = realJQuery;
            window.$ = realJQuery;
            window.jQuery = realJQuery;

            lifecycle = global.attachEditionLifecycle($exeDevice);

            document.body.innerHTML = `
                <form id="informeQEIdeviceForm">
                    <input type="radio" name="showtype" value="0" />
                    <button id="informeERefresh"></button>
                    <div id="informeEPages"></div>
                </form>`;
        });

        afterEach(() => {
            if (!lifecycle.isDestroyed()) lifecycle.destroy();
            document.body.innerHTML = '';
        });

        test('redraws the pages when the display type is clicked', () => {
            $exeDevice.showPages = vi.fn();
            $exeDevice.addEvents();

            realJQuery('input[name="showtype"]').trigger('click');

            expect($exeDevice.showPages).toHaveBeenCalledTimes(1);
        });

        test('stops handling display type clicks once the edition is closed', () => {
            $exeDevice.showPages = vi.fn();
            $exeDevice.addEvents();

            lifecycle.destroy();
            realJQuery('input[name="showtype"]').trigger('click');

            expect($exeDevice.showPages).not.toHaveBeenCalled();
        });

        test('leaves unrelated document handlers in place after teardown', () => {
            const unrelated = vi.fn();
            realJQuery(document).on('click.informeUnrelated', 'input[name="showtype"]', unrelated);
            $exeDevice.showPages = vi.fn();
            $exeDevice.addEvents();

            lifecycle.destroy();
            realJQuery('input[name="showtype"]').trigger('click');

            expect(unrelated).toHaveBeenCalledTimes(1);
            realJQuery(document).off('click.informeUnrelated');
        });

        test('does not apply a load that resolves after the edition closed', async () => {
            let resolveApi;
            global.eXeLearning = {
                app: {
                    project: { odeSession: 'session-1' },
                    api: {
                        getIdevicesBySessionId: () =>
                            new Promise(resolve => {
                                resolveApi = resolve;
                            }),
                    },
                },
            };
            $exeDevice.sessionIdevices = 'untouched';
            $exeDevice.buildNestedPages = vi.fn(() => []);
            $exeDevice.showPages = vi.fn();

            const pending = $exeDevice.getIdevicesBySessionId();
            lifecycle.destroy();
            resolveApi({ data: [{ id: 'a' }] });
            await pending;

            expect($exeDevice.buildNestedPages).not.toHaveBeenCalled();
            expect($exeDevice.showPages).not.toHaveBeenCalled();
            expect($exeDevice.sessionIdevices).toBe('untouched');
        });

        test('applies a load that resolves while the edition is open', async () => {
            global.eXeLearning = {
                app: {
                    project: { odeSession: 'session-1' },
                    api: {
                        getIdevicesBySessionId: () => Promise.resolve({ data: [{ id: 'a' }] }),
                    },
                },
            };
            $exeDevice.buildNestedPages = vi.fn(() => ['page']);
            $exeDevice.generateHtmlFromPagesEdition = vi.fn(() => '<p>ok</p>');
            $exeDevice.showPages = vi.fn();

            await $exeDevice.getIdevicesBySessionId();

            expect($exeDevice.sessionIdevices).toEqual(['page']);
            expect($exeDevice.showPages).toHaveBeenCalledTimes(1);
            expect(realJQuery('#informeEPages').html()).toBe('<p>ok</p>');
        });
    });

    describe('iDevice type names (#2892)', () => {
        // Interface in English, project in Spanish: `title` is what the menu
        // shows, `sourceTitle` the config.xml text c_() translates.
        const installed = {
            classify: { sourceTitle: 'Classify', title: 'Classify' },
            relate: { sourceTitle: 'Relate', title: 'Relate' },
            odd: { sourceTitle: 'Odd', title: 'Odd' },
            broken: { title: 'No source title' },
        };
        const projectCatalogue = {
            Classify: 'Clasifica',
            Relate: 'Relaciona',
            Odd: 'A <b>B</b> &amp; C',
        };
        const pages = () => [
            {
                id: 'page-1',
                title: 'Page <i>1</i> & co',
                components: [
                    { ideviceID: 'a', blockName: 'Block <b>A</b>', odeIdeviceTypeName: 'classify' },
                    { ideviceID: 'b', blockName: 'Block B', odeIdeviceTypeName: 'third-party' },
                ],
                children: [
                    {
                        id: 'page-2',
                        title: 'Child',
                        components: [{ ideviceID: 'c', blockName: 'Block C', odeIdeviceTypeName: 'relate' }],
                        children: [],
                    },
                ],
            },
        ];
        let originalC;

        beforeEach(() => {
            global.$ = realJQuery;
            global.jQuery = realJQuery;
            window.$ = realJQuery;
            window.jQuery = realJQuery;

            originalC = global.c_;
            global.c_ = (text) => projectCatalogue[text] || text;
            global.eXeLearning.app.idevices = { list: { installed } };
        });

        afterEach(() => {
            global.c_ = originalC;
            document.body.innerHTML = '';
        });

        describe('getTypeNames', () => {
            test("names every installed type in the project's language", () => {
                expect($exeDevice.getTypeNames()).toEqual({
                    classify: 'Clasifica',
                    relate: 'Relaciona',
                    odd: 'A <b>B</b> &amp; C',
                });
            });

            test('names nothing when no iDevice is installed', () => {
                global.eXeLearning.app.idevices = undefined;

                expect($exeDevice.getTypeNames()).toEqual({});
            });
        });

        describe('generateHtmlFromPagesEdition', () => {
            const render = (checked) => {
                document.body.innerHTML = `
                    <input id="informeEEvaluationID" value="report-1" />
                    <input type="checkbox" id="informeEShowTypeGame" ${checked ? 'checked' : ''} />`;
                return $exeDevice.generateHtmlFromPagesEdition(pages());
            };

            test('shows the translated names down the whole tree', () => {
                const html = render(true);

                expect(html).toContain('<div class="informeEType">(Clasifica)</div>');
                expect(html).toContain('<div class="informeEType">(Relaciona)</div>');
                // Not installed: the identifier, as before.
                expect(html).toContain('<div class="informeEType">(third-party)</div>');
                expect(html).not.toContain('id="informeEType"');
            });

            test('shows no type once the option is unticked', () => {
                // A checkbox's value is "on" either way, which used to show them.
                expect(render(false)).not.toContain('informeEType');
            });

            test('shows a name as text, not markup', () => {
                $exeDevice.sessionIdevices = null;
                const tree = pages();
                tree[0].components[0].odeIdeviceTypeName = 'odd';
                document.body.innerHTML = `<input type="checkbox" id="informeEShowTypeGame" checked />`;

                const html = $exeDevice.generateHtmlFromPagesEdition(tree);

                expect(html).toContain('(A &lt;b&gt;B&lt;/b&gt; &amp;amp; C)');
            });
        });

        describe('saved payload', () => {
            const formHtml = `
                <input id="informeEEvaluationID" value="report-1" />
                <input type="checkbox" id="informeEShowDate" />
                <input type="checkbox" id="informeEShowTypeGame" checked />
                <input type="checkbox" id="informeEActiveLinks" />
                <input type="checkbox" id="informeEUserData" />
                <input type="radio" name="showtype" value="0" checked />`;

            const reopen = (savedHtml) => {
                $exeDevice.idevicePreviousData = savedHtml;
                $exeDevice.updateFieldGame = vi.fn();
                global.$exeDevicesEdition.iDevice.gamification.common.setLanguageTabValues = vi.fn();
                $exeDevice.loadPreviousValues();
                return $exeDevice.updateFieldGame.mock.calls[0][0];
            };

            beforeEach(() => {
                document.body.innerHTML = formHtml;
                $exeDevice.ci18n = {};
                $exeDevice.msgs = {};
            });

            test('stores the type names, so a package with no editor can show them', () => {
                $exeDevice.sessionIdevices = pages();

                const saved = reopen($exeDevice.save());

                expect(saved.typeNames).toEqual({
                    classify: 'Clasifica',
                    relate: 'Relaciona',
                    odd: 'A <b>B</b> &amp; C',
                });
            });

            test('reads back names and titles holding markup or entities unchanged', () => {
                $exeDevice.sessionIdevices = pages();

                const saved = reopen($exeDevice.save());

                expect(saved.typeNames.odd).toBe('A <b>B</b> &amp; C');
                expect(saved.sessionIdevices).toEqual(pages());
            });

            test('leaves no markup in the payload', () => {
                $exeDevice.sessionIdevices = pages();

                const payload = $exeDevice.save().match(/<div class="informe-DataGame js-hidden">([\s\S]*?)<\/div>/)[1];

                expect(payload).not.toMatch(/[<>]/);
                expect(payload).toContain('&lt;b&gt;');
            });

            test('still reads a report saved before the payload was escaped', () => {
                const legacy = `<div class="informe-IDevice"><div class="informe-DataGame js-hidden">${JSON.stringify({
                    evaluationID: 'report-1',
                    showTypeGame: true,
                    sessionIdevices: [{ id: 'p', title: 'Q & A', components: [], children: [] }],
                })}</div></div>`;

                const saved = reopen(legacy);

                expect(saved.typeNames).toBeUndefined();
                expect(saved.sessionIdevices[0].title).toBe('Q & A');
            });
        });

        describe('show type toggle', () => {
            let lifecycle;

            beforeEach(() => {
                lifecycle = global.attachEditionLifecycle($exeDevice);
                document.body.innerHTML = `
                    <input type="checkbox" id="informeEShowTypeGame" checked />
                    <div id="informeEPages">Loading</div>`;
                $exeDevice.showPages = vi.fn();
            });

            afterEach(() => {
                if (!lifecycle.isDestroyed()) lifecycle.destroy();
            });

            test('redraws the rows with or without the type as the author toggles it', () => {
                $exeDevice.sessionIdevices = pages();
                $exeDevice.addEvents();
                $exeDevice.renderPages();
                expect(realJQuery('#informeEPages .informeEType')).toHaveLength(3);

                realJQuery('#informeEShowTypeGame').prop('checked', false).trigger('change');

                expect(realJQuery('#informeEPages .informeEType')).toHaveLength(0);
                expect(realJQuery('#informeEPages .IFPE-ComponentItem')).toHaveLength(3);
            });

            test('stops redrawing once the edition is closed', () => {
                $exeDevice.renderPages = vi.fn();
                $exeDevice.addEvents();

                lifecycle.destroy();
                realJQuery('#informeEShowTypeGame').trigger('change');

                expect($exeDevice.renderPages).not.toHaveBeenCalled();
            });

            test('draws nothing before the course map has loaded', () => {
                $exeDevice.sessionIdevices = null;

                $exeDevice.renderPages();

                expect(realJQuery('#informeEPages').html()).toBe('Loading');
                expect($exeDevice.showPages).not.toHaveBeenCalled();
            });
        });
    });
});
