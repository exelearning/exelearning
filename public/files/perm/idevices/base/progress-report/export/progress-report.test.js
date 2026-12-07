/**
 * Unit tests for progress-report iDevice (export)
 *
 * Tests pure functions that don't depend on DOM manipulation:
 * - normalizeFileName: File name normalization (removes accents, special chars)
 * - formatNumber: Number formatting
 * - addZero: Leading zero addition
 * - extractEvaluationDataHtml: HTML data extraction
 * - buildNestedPages: Page structure building
 */
/* eslint-disable no-undef */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Helper to load iDevice file and expose $eXeInforme globally.
 * Replaces 'var $eXeInforme' with 'global.$eXeInforme' to make it accessible.
 */
function loadIdevice(code) {
  // Mock required dependencies
  global.$ = () => ({
    length: 0,
    eq: () => ({ attr: () => '' }),
    each: () => {},
    hasClass: () => false,
    attr: () => '',
    find: () => ({ length: 0, each: () => {}, text: () => '' }),
    html: () => '',
  });
  global.jQuery = global.$;

  global.eXe = {
    app: {
      isInExe: () => false,
      getIdeviceInstalledExportPath: () => '',
      clearHistory: () => {},
      _confirmResponses: new Map(),
    },
  };

  global.$exeDevices = {
    iDevice: {
      gamification: {
        helpers: {
          supportedBrowser: () => true,
          sanitizeJSONString: (str) => str,
          isJsonString: (str) => {
            if (!str) return false;
            try {
              return JSON.parse(str);
            } catch {
              return false;
            }
          },
        },
      },
    },
  };

  // Replace 'var $eXeInforme' with 'global.$eXeInforme' anywhere in the code
  const modifiedCode = code.replace(/var\s+\$eXeInforme\s*=/, 'global.$eXeInforme =');
  // Execute the modified code using eval in global context
  // eslint-disable-next-line no-eval
  (0, eval)(modifiedCode);
  return global.$eXeInforme;
}

describe('progress-report iDevice (export)', () => {
  let $eXeInforme;

  beforeEach(() => {
    // Reset $eXeInforme before loading
    global.$eXeInforme = undefined;

    // Read and execute the iDevice file
    const filePath = join(__dirname, 'progress-report.js');
    const code = readFileSync(filePath, 'utf-8');

    // Load iDevice and get reference
    $eXeInforme = loadIdevice(code);
  });

  describe('normalizeFileName', () => {
    // The expectations below mirror BaseExporter.sanitizePageFilename(), which
    // is what actually names the files. Anything this function does on its own
    // is a broken link.
    const asTheExporterWouldName = (title) =>
      (title || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .substring(0, 50) || 'page';

    it('converts accented vowels to plain vowels', () => {
      expect($eXeInforme.normalizeFileName('árbol')).toBe('arbol');
      expect($eXeInforme.normalizeFileName('éxito')).toBe('exito');
      expect($eXeInforme.normalizeFileName('único')).toBe('unico');
    });

    it('converts ñ to n', () => {
      expect($eXeInforme.normalizeFileName('niño')).toBe('nino');
      expect($eXeInforme.normalizeFileName('España')).toBe('espana');
    });

    it('converts to lowercase', () => {
      expect($eXeInforme.normalizeFileName('HELLO')).toBe('hello');
      expect($eXeInforme.normalizeFileName('MiXeD')).toBe('mixed');
    });

    it('replaces spaces with hyphens', () => {
      expect($eXeInforme.normalizeFileName('hello world')).toBe('hello-world');
      expect($eXeInforme.normalizeFileName('a b c')).toBe('a-b-c');
    });

    it('removes special characters', () => {
      expect($eXeInforme.normalizeFileName('hello@world')).toBe('helloworld');
      expect($eXeInforme.normalizeFileName('test#123')).toBe('test123');
      expect($eXeInforme.normalizeFileName('file:name')).toBe('filename');
      expect($eXeInforme.normalizeFileName('A&B')).toBe('ab');
      expect($eXeInforme.normalizeFileName('a_b_c')).toBe('abc');
      expect($eXeInforme.normalizeFileName('versión 1.0')).toBe('version-10');
    });

    it('keeps every separator, as the file name does', () => {
      // 'Adivina - Acceso' is written to adivina---acceso.html.
      expect($eXeInforme.normalizeFileName('Adivina - Acceso')).toBe('adivina---acceso');
      expect($eXeInforme.normalizeFileName('a--b---c')).toBe('a--b---c');
      expect($eXeInforme.normalizeFileName('-hello-')).toBe('-hello-');
      expect($eXeInforme.normalizeFileName('Imagen Oculta -Guardar')).toBe('imagen-oculta--guardar');
    });

    it('strips the diacritic instead of expanding the letter', () => {
      expect($eXeInforme.normalizeFileName('über')).toBe('uber');
      expect($eXeInforme.normalizeFileName('öffnen')).toBe('offnen');
      expect($eXeInforme.normalizeFileName('čeština')).toBe('cestina');
      // Letters that carry no combining mark, such as ß or ł, are dropped.
      expect($eXeInforme.normalizeFileName('größe')).toBe('groe');
      expect($eXeInforme.normalizeFileName('łódź')).toBe('odz');
    });

    it('drops what the exporter cannot put in a file name', () => {
      expect($eXeInforme.normalizeFileName('Nos organizamos 📋')).toBe('nos-organizamos-');
      // Removing the symbol leaves two spaces, and a run of whitespace is one hyphen.
      expect($eXeInforme.normalizeFileName('Página · con signos')).toBe('pagina-con-signos');
    });

    it('falls back to page when nothing is left', () => {
      expect($eXeInforme.normalizeFileName('')).toBe('page');
      expect($eXeInforme.normalizeFileName('Страница')).toBe('page');
      expect($eXeInforme.normalizeFileName('课程页面')).toBe('page');
    });

    it('truncates at fifty characters', () => {
      const title = 'Una pagina con un titulo francamente largo que pasa de los cincuenta caracteres';
      expect($eXeInforme.normalizeFileName(title)).toHaveLength(50);
      expect($eXeInforme.normalizeFileName(title)).toBe(asTheExporterWouldName(title));
    });

    it('handles non-string input', () => {
      expect($eXeInforme.normalizeFileName(null)).toBe('');
      expect($eXeInforme.normalizeFileName(undefined)).toBe('');
      expect($eXeInforme.normalizeFileName(123)).toBe('');
    });

    it('handles Vietnamese characters', () => {
      expect($eXeInforme.normalizeFileName('ầ')).toBe('a');
      expect($eXeInforme.normalizeFileName('ế')).toBe('e');
    });

    it('agrees with the exporter on every title tried here', () => {
      const titles = [
        'Adivina - Acceso',
        'Imagen Oculta -Guardar',
        'Nos organizamos 📋',
        'Über uns',
        'versión 1.0',
        'a_b_c',
        '  espacios   varios  ',
        'Página · con? signos!',
        'Страница',
        '2024 - 2025',
        '---',
      ];

      for (const title of titles) {
        expect($eXeInforme.normalizeFileName(title)).toBe(asTheExporterWouldName(title));
      }
    });
  });

  describe('formatNumber', () => {
    it('returns integer as is', () => {
      expect($eXeInforme.formatNumber(5)).toBe(5);
      expect($eXeInforme.formatNumber(10)).toBe(10);
      expect($eXeInforme.formatNumber(0)).toBe(0);
    });

    it('formats decimal numbers to 2 decimal places', () => {
      expect($eXeInforme.formatNumber(5.5)).toBe('5.50');
      expect($eXeInforme.formatNumber(3.14159)).toBe('3.14');
      expect($eXeInforme.formatNumber(7.999)).toBe('8.00');
    });

    it('returns 0 for non-number inputs', () => {
      expect($eXeInforme.formatNumber('string')).toBe(0);
      expect($eXeInforme.formatNumber(null)).toBe(0);
      expect($eXeInforme.formatNumber(undefined)).toBe(0);
    });

    it('returns 0 for NaN', () => {
      expect($eXeInforme.formatNumber(NaN)).toBe(0);
    });

    it('handles negative numbers', () => {
      expect($eXeInforme.formatNumber(-5)).toBe(-5);
      expect($eXeInforme.formatNumber(-3.14)).toBe('-3.14');
    });
  });

  describe('addZero', () => {
    it('adds leading zero to single digit numbers', () => {
      expect($eXeInforme.addZero(0)).toBe('00');
      expect($eXeInforme.addZero(1)).toBe('01');
      expect($eXeInforme.addZero(9)).toBe('09');
    });

    it('returns two digit numbers as is', () => {
      expect($eXeInforme.addZero(10)).toBe(10);
      expect($eXeInforme.addZero(99)).toBe(99);
    });

    it('returns three digit numbers as is', () => {
      expect($eXeInforme.addZero(100)).toBe(100);
    });
  });

  describe('extractEvaluationDataHtml', () => {
    it('extracts evaluation data from HTML with data attributes', () => {
      const html = '<div data-id="12345" data-evaluationid="eval-001"></div>';
      const result = $eXeInforme.extractEvaluationDataHtml(html);

      expect(result).not.toBe(false);
      expect(result.dataId).toBe('12345');
      expect(result.evaluationId).toBe('eval-001');
      expect(result.evaluation).toBe(true); // default when no evaluationb
    });

    it('extracts evaluation boolean when present', () => {
      const htmlTrue = '<div data-id="123" data-evaluationid="eval" data-evaluationb="true"></div>';
      const resultTrue = $eXeInforme.extractEvaluationDataHtml(htmlTrue);
      expect(resultTrue.evaluation).toBe(true);

      const htmlFalse = '<div data-id="123" data-evaluationid="eval" data-evaluationb="false"></div>';
      const resultFalse = $eXeInforme.extractEvaluationDataHtml(htmlFalse);
      expect(resultFalse.evaluation).toBe(false);
    });

    it('handles evaluation values: 1, yes, on as true', () => {
      const html1 = '<div data-id="123" data-evaluationid="eval" data-evaluationb="1"></div>';
      expect($eXeInforme.extractEvaluationDataHtml(html1).evaluation).toBe(true);

      const htmlYes = '<div data-id="123" data-evaluationid="eval" data-evaluationb="yes"></div>';
      expect($eXeInforme.extractEvaluationDataHtml(htmlYes).evaluation).toBe(true);

      const htmlOn = '<div data-id="123" data-evaluationid="eval" data-evaluationb="on"></div>';
      expect($eXeInforme.extractEvaluationDataHtml(htmlOn).evaluation).toBe(true);
    });

    it('returns false for empty or invalid HTML', () => {
      expect($eXeInforme.extractEvaluationDataHtml('')).toBe(false);
      expect($eXeInforme.extractEvaluationDataHtml(null)).toBe(false);
      expect($eXeInforme.extractEvaluationDataHtml('<div>no data</div>')).toBe(false);
    });

    it('returns false when evaluationid is missing', () => {
      const html = '<div data-id="123"></div>';
      expect($eXeInforme.extractEvaluationDataHtml(html)).toBe(false);
    });
  });

  describe('buildNestedPages', () => {
    it('returns empty array for non-array input', () => {
      expect($eXeInforme.buildNestedPages(null)).toEqual([]);
      expect($eXeInforme.buildNestedPages(undefined)).toEqual([]);
      expect($eXeInforme.buildNestedPages('string')).toEqual([]);
      expect($eXeInforme.buildNestedPages({})).toEqual([]);
    });

    it('returns empty array for empty array input', () => {
      expect($eXeInforme.buildNestedPages([])).toEqual([]);
    });

    it('builds flat pages correctly', () => {
      const data = [
        {
          odePageId: 'page-1',
          odeParentPageId: null,
          pageName: 'Page 1',
          ode_nav_structure_sync_id: 'page-1',
          ode_nav_structure_sync_order: 0,
          navIsActive: 1,
          componentId: null,
        },
        {
          odePageId: 'page-2',
          odeParentPageId: null,
          pageName: 'Page 2',
          ode_nav_structure_sync_id: 'page-2',
          ode_nav_structure_sync_order: 1,
          navIsActive: 1,
          componentId: null,
        },
      ];

      const result = $eXeInforme.buildNestedPages(data);

      expect(result.length).toBe(2);
      expect(result[0].title).toBe('Page 1');
      expect(result[1].title).toBe('Page 2');
    });

    it('builds nested pages with parent-child relationship', () => {
      const data = [
        {
          odePageId: 'parent',
          odeParentPageId: null,
          pageName: 'Parent Page',
          ode_nav_structure_sync_id: 'parent',
          ode_nav_structure_sync_order: 0,
          navIsActive: 1,
          componentId: null,
        },
        {
          odePageId: 'child',
          odeParentPageId: 'parent',
          pageName: 'Child Page',
          ode_nav_structure_sync_id: 'child',
          ode_nav_structure_sync_order: 0,
          navIsActive: 1,
          componentId: null,
        },
      ];

      const result = $eXeInforme.buildNestedPages(data);

      expect(result.length).toBe(1);
      expect(result[0].title).toBe('Parent Page');
      expect(result[0].children.length).toBe(1);
      expect(result[0].children[0].title).toBe('Child Page');
    });

    it('includes components in pages', () => {
      const data = [
        {
          odePageId: 'page-1',
          odeParentPageId: null,
          pageName: 'Page 1',
          ode_nav_structure_sync_id: 'page-1',
          ode_nav_structure_sync_order: 0,
          navIsActive: 1,
          componentId: 'comp-1',
          ode_idevice_id: 'idev-1',
          odeIdeviceTypeName: 'quiz',
          blockName: 'Quiz Block',
          htmlViewer: '',
          jsonProperties: null,
        },
      ];

      const result = $eXeInforme.buildNestedPages(data);

      expect(result.length).toBe(1);
      expect(result[0].components.length).toBe(1);
      expect(result[0].components[0].componentId).toBe('comp-1');
      expect(result[0].components[0].blockName).toBe('Quiz Block');
    });

    it('sorts pages by order', () => {
      const data = [
        {
          odePageId: 'page-3',
          odeParentPageId: null,
          pageName: 'Third',
          ode_nav_structure_sync_id: 'page-3',
          ode_nav_structure_sync_order: 2,
          navIsActive: 1,
          componentId: null,
        },
        {
          odePageId: 'page-1',
          odeParentPageId: null,
          pageName: 'First',
          ode_nav_structure_sync_id: 'page-1',
          ode_nav_structure_sync_order: 0,
          navIsActive: 1,
          componentId: null,
        },
        {
          odePageId: 'page-2',
          odeParentPageId: null,
          pageName: 'Second',
          ode_nav_structure_sync_id: 'page-2',
          ode_nav_structure_sync_order: 1,
          navIsActive: 1,
          componentId: null,
        },
      ];

      const result = $eXeInforme.buildNestedPages(data);

      expect(result[0].title).toBe('First');
      expect(result[1].title).toBe('Second');
      expect(result[2].title).toBe('Third');
    });
  });

  describe('isPreviewMode', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.isPreviewMode).toBe('function');
    });
  });

  describe('getEvaluatioID', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.getEvaluatioID).toBe('function');
    });

    it('returns object with required properties', () => {
      const result = $eXeInforme.getEvaluatioID('', '');
      expect(result).toHaveProperty('evaluation');
      expect(result).toHaveProperty('ideviceID');
      expect(result).toHaveProperty('evaluationID');
    });

    it('returns default values for empty input', () => {
      const result = $eXeInforme.getEvaluatioID('', '');
      expect(result.evaluation).toBe(false);
      expect(result.ideviceID).toBe('');
      expect(result.evaluationID).toBe('');
    });

    it('extracts data from HTML', () => {
      const html = '<div data-id="test-id" data-evaluationid="eval-123"></div>';
      const result = $eXeInforme.getEvaluatioID(html, '');
      expect(result.ideviceID).toBe('test-id');
      expect(result.evaluationID).toBe('eval-123');
    });
  });

  describe('options', () => {
    it('is defined as object', () => {
      expect($eXeInforme.options).toBeDefined();
      expect(typeof $eXeInforme.options).toBe('object');
    });
  });

  describe('createInterfaceinforme', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.createInterfaceinforme).toBe('function');
    });
  });

  describe('loadCourseMap', () => {
    const spyOnLoaders = () => {
      const calls = [];
      $eXeInforme.loadFromDom = (...args) => calls.push(['loadFromDom', ...args]);
      $eXeInforme.loadFromContentXml = (...args) => calls.push(['loadFromContentXml', ...args]);
      $eXeInforme.getIdevicesBySessionId = (...args) => calls.push(['getIdevicesBySessionId', ...args]);
      return calls;
    };

    it('reads the surrounding workarea in preview mode', () => {
      const calls = spyOnLoaders();
      $eXeInforme.isPreviewMode = () => true;
      $eXeInforme._hasPagesMetadata = () => true;

      $eXeInforme.loadCourseMap({}, 0, true);

      expect(calls[0][0]).toBe('loadFromDom');
    });

    it('reads the Y.Doc inside the workarea, passing the init flag', () => {
      const calls = spyOnLoaders();
      $eXeInforme.isPreviewMode = () => false;
      $eXeInforme._hasPagesMetadata = () => false;
      global.eXe.app.isInExe = () => true;

      $eXeInforme.loadCourseMap({}, 2, false);

      expect(calls[0]).toEqual(['getIdevicesBySessionId', false, {}, 2]);
      global.eXe.app.isInExe = () => false;
    });

    it('reads content.xml in an exported package that ships a search index', () => {
      // The search index carries no parent page, so preferring it flattened
      // the report in web exports with the search box enabled.
      const calls = spyOnLoaders();
      $eXeInforme.isPreviewMode = () => false;
      $eXeInforme._hasPagesMetadata = () => true;

      $eXeInforme.loadCourseMap({}, 0, true);

      expect(calls[0][0]).toBe('loadFromContentXml');
    });

    it('reads content.xml in an exported package without a search index', () => {
      const calls = spyOnLoaders();
      $eXeInforme.isPreviewMode = () => false;
      $eXeInforme._hasPagesMetadata = () => false;

      $eXeInforme.loadCourseMap({}, 0, true);

      expect(calls[0][0]).toBe('loadFromContentXml');
    });
  });

  describe('getPackageRoot', () => {
    // The cover lives at the package root and every other page under html/,
    // so the report must walk up a different number of levels depending on
    // where it sits. Getting this wrong 404'd content.xml on the cover.
    it('walks up from a page inside the html folder', () => {
      expect($eXeInforme.getPackageRoot('/pkg/html/pagina.html')).toBe('/pkg');
    });

    it('walks up from the cover, which is the root index.html', () => {
      expect($eXeInforme.getPackageRoot('/pkg/index.html')).toBe('/pkg');
    });

    it('resolves a package served at the site root', () => {
      expect($eXeInforme.getPackageRoot('/index.html')).toBe('');
      expect($eXeInforme.getPackageRoot('/html/pagina.html')).toBe('');
    });

    it('handles a path with no file name', () => {
      expect($eXeInforme.getPackageRoot('/pkg/')).toBe('/pkg');
    });

    it('handles empty input', () => {
      expect($eXeInforme.getPackageRoot('')).toBe('');
      expect($eXeInforme.getPackageRoot(null)).toBe('');
    });
  });

  describe('loadFromContentXml fallback', () => {
    // A package exported with the editable source disabled ships no
    // content.xml (Html5Exporter.addEditableContentXml). Over HTTP that is a
    // 404 with an HTML body, and fetch() resolves it instead of rejecting, so
    // only an explicit check keeps the error page out of the parser and lets
    // the search-index metadata take over.
    const pageXml = `<ode>
      <odeNavStructures>
        <odeNavStructure>
          <odePageId>page-1</odePageId>
          <odeParentPageId></odeParentPageId>
          <pageName>Page 1</pageName>
          <odeNavStructureOrder>1</odeNavStructureOrder>
          <odePagStructures></odePagStructures>
        </odeNavStructure>
      </odeNavStructures>
    </ode>`;
    const notFoundBody = '<!DOCTYPE html><html><body><h1>404 Not Found</h1></body></html>';

    let calls;

    const respondWith = (ok, status, body) => {
      global.fetch = () => Promise.resolve({ ok, status, text: () => Promise.resolve(body) });
    };

    beforeEach(() => {
      calls = [];
      $eXeInforme.loadFromDom = (...args) => calls.push(['loadFromDom', ...args]);
      $eXeInforme.createTableIdevices = (...args) => calls.push(['createTableIdevices', ...args]);
      $eXeInforme.updatePages = () => {};
      $eXeInforme.applyTypeShow = () => {};
      $eXeInforme.generateHtmlFromJsonPages = (pages) => pages;
      $eXeInforme.createPagesHtml = (pages) => pages;
    });

    afterEach(() => {
      delete global.fetch;
    });

    it.each([
      ['/pkg/html/pagina.html', '/pkg/content.xml'],
      ['/pkg/index.html', '/pkg/content.xml'],
      ['/index.html', '/content.xml'],
    ])('fetches content.xml at the package root from %s', async (pathname, expected) => {
      const requested = [];
      global.fetch = (url) => {
        requested.push(url);
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(pageXml) });
      };
      const original = Object.getOwnPropertyDescriptor(window, 'location');
      Object.defineProperty(window, 'location', { value: { pathname }, configurable: true });
      try {
        await $eXeInforme.loadFromContentXml({}, 0);
      } finally {
        Object.defineProperty(window, 'location', original);
      }

      expect(requested).toEqual([expected]);
    });

    it('falls back to the page metadata when the package ships no content.xml', async () => {
      respondWith(false, 404, notFoundBody);
      $eXeInforme._hasPagesMetadata = () => true;

      await $eXeInforme.loadFromContentXml({}, 0);

      expect(calls.map(([name]) => name)).toEqual(['loadFromDom']);
    });

    it('falls back when the server answers 200 with something that is not content.xml', async () => {
      respondWith(true, 200, notFoundBody);
      $eXeInforme._hasPagesMetadata = () => true;

      await $eXeInforme.loadFromContentXml({}, 0);

      expect(calls.map(([name]) => name)).toEqual(['loadFromDom']);
    });

    it('tells the author when neither content.xml nor the metadata is available', async () => {
      respondWith(false, 404, notFoundBody);
      $eXeInforme._hasPagesMetadata = () => false;
      const shown = [];
      global.$ = (selector) => ({ length: 1, show: () => shown.push(selector) });

      await $eXeInforme.loadFromContentXml({}, 3);

      expect(calls).toEqual([]);
      expect(shown).toEqual(['#informeNotLocal-3']);
    });

    it('builds the report from content.xml when it parses to pages', async () => {
      respondWith(true, 200, pageXml);
      $eXeInforme._hasPagesMetadata = () => true;

      await $eXeInforme.loadFromContentXml({}, 0);

      expect(calls.map(([name]) => name)).toEqual(['createTableIdevices']);
      expect(calls[0][1][0].name).toBe('Page 1');
    });
  });

  /**
   * The editor captures the page tree into `sessionIdevices` on every save, and
   * it travels inside the activity's own payload. It is the only course map a
   * SCORM or IMS package carries, since those ship neither content.xml (without
   * the editable source) nor the search index (never).
   */
  describe('loadFromStoredStructure', () => {
    const storedMap = [
      { id: 'page-1', title: 'Cover', url: 'index', components: [], children: [] },
    ];

    let calls;

    beforeEach(() => {
      calls = [];
      $eXeInforme.loadFromDom = (...args) => calls.push(['loadFromDom', ...args]);
      $eXeInforme.createTableIdevices = (...args) => calls.push(['createTableIdevices', ...args]);
      $eXeInforme.updatePages = () => {};
      $eXeInforme.applyTypeShow = () => {};
      $eXeInforme.createPagesHtml = (pages) => pages;
      global.fetch = () =>
        Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('<html>404</html>') });
    });

    afterEach(() => {
      delete global.fetch;
    });

    it('builds the report from the map stored with the iDevice', () => {
      expect($eXeInforme.loadFromStoredStructure({ sessionIdevices: storedMap }, 2)).toBe(true);
      expect(calls).toEqual([['createTableIdevices', storedMap, 2]]);
    });

    it('rescues a package that ships neither content.xml nor a search index', async () => {
      $eXeInforme._hasPagesMetadata = () => false;

      await $eXeInforme.loadFromContentXml({ sessionIdevices: storedMap }, 0);

      expect(calls.map(([name]) => name)).toEqual(['createTableIdevices']);
    });

    it('keeps the page hierarchy the search index would have flattened', async () => {
      // The stored map is preferred over the metadata precisely because it
      // carries children; the search index has no parent at all.
      $eXeInforme._hasPagesMetadata = () => true;
      const nested = [{ ...storedMap[0], children: [{ id: 'page-2', title: 'Child', children: [] }] }];

      await $eXeInforme.loadFromContentXml({ sessionIdevices: nested }, 0);

      expect(calls.map(([name]) => name)).toEqual(['createTableIdevices']);
      expect(calls[0][1][0].children[0].title).toBe('Child');
    });

    it.each([undefined, null, [], 'not an array', {}])(
      'declines a stored map of %p and lets the next source try',
      async (sessionIdevices) => {
        $eXeInforme._hasPagesMetadata = () => true;

        expect($eXeInforme.loadFromStoredStructure({ sessionIdevices }, 0)).toBe(false);

        await $eXeInforme.loadFromContentXml({ sessionIdevices }, 0);
        expect(calls.map(([name]) => name)).toEqual(['loadFromDom']);
      },
    );

    it('prefers content.xml, which is current, over the stored snapshot', async () => {
      global.fetch = () =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(`<ode><odeNavStructures><odeNavStructure>
              <odePageId>fresh</odePageId><odeParentPageId></odeParentPageId>
              <pageName>Fresh page</pageName><odeNavStructureOrder>1</odeNavStructureOrder>
              <odePagStructures></odePagStructures>
            </odeNavStructure></odeNavStructures></ode>`),
        });
      $eXeInforme.generateHtmlFromJsonPages = (pages) => pages;

      await $eXeInforme.loadFromContentXml({ sessionIdevices: storedMap }, 0);

      expect(calls).toHaveLength(1);
      expect(calls[0][1][0].name).toBe('Fresh page');
    });
  });

  describe('iDevice type names (#2892)', () => {
    // A window holding the editor. `titles` are the interface's names and
    // `content` the catalogue of the project's language.
    const editorHost = (sourceTitles, content, titles = {}) => ({
      eXeLearning: {
        app: {
          idevices: {
            getIdeviceInstalled: (type) =>
              sourceTitles[type]
                ? { sourceTitle: sourceTitles[type], title: titles[type] || sourceTitles[type] }
                : null,
          },
        },
      },
      c_: (text) => content[text] || text,
    });
    const component = (type) => ({
      ideviceID: `id-${type}`,
      odeIdeviceId: `id-${type}`,
      blockName: 'Block',
      odeIdeviceTypeName: type,
      evaluation: false,
      evaluationID: '',
    });
    const page = (types) => [
      { title: 'Page', name: 'Page', url: 'index', components: types.map(component), children: [] },
    ];
    const msgs = { msgNoPendientes: '%s', msgSeeActivity: 'Go to the activity' };
    let originalGetHostWindows;

    beforeEach(() => {
      originalGetHostWindows = $eXeInforme.getHostWindows;
      // An exported package: no editor in any window around the page.
      $eXeInforme.getHostWindows = () => [];
    });

    it('names a type with the name the report stored', () => {
      $eXeInforme.options = { typeNames: { classify: 'Clasifica' } };

      expect($eXeInforme.getTypeName('classify')).toBe('Clasifica');
    });

    it('keeps the identifier of a type missing from the stored names', () => {
      $eXeInforme.options = { typeNames: { classify: 'Clasifica' } };

      expect($eXeInforme.getTypeName('scrambled-list')).toBe('scrambled-list');
    });

    it('keeps the identifier in a report saved before the names were stored', () => {
      $eXeInforme.options = {};

      expect($eXeInforme.getTypeName('classify')).toBe('classify');
    });

    it('ignores stored entries that are not names', () => {
      $eXeInforme.options = { typeNames: { classify: '', relate: 42 } };

      expect($eXeInforme.getTypeName('classify')).toBe('classify');
      expect($eXeInforme.getTypeName('relate')).toBe('relate');
    });

    it('names nothing for an activity without a type', () => {
      $eXeInforme.options = { typeNames: { classify: 'Clasifica' } };

      expect($eXeInforme.getTypeName('')).toBe('');
      expect($eXeInforme.getTypeName(null)).toBe('');
    });

    it('asks the editor for a type missing from the stored names', () => {
      $eXeInforme.getHostWindows = () => [editorHost({ relate: 'Relate' }, { Relate: 'Relaciona' })];
      $eXeInforme.options = { typeNames: { classify: 'Clasifica' } };

      expect($eXeInforme.getTypeName('relate')).toBe('Relaciona');
    });

    it('prefers the stored name, so the preview shows what the learner will read', () => {
      $eXeInforme.getHostWindows = () => [editorHost({ classify: 'Classify' }, {})];
      $eXeInforme.options = { typeNames: { classify: 'Clasifica' } };

      expect($eXeInforme.getTypeName('classify')).toBe('Clasifica');
    });

    it("names a type in the project's language, not the interface's", () => {
      // Interface in English, project in Spanish.
      $eXeInforme.getHostWindows = () => [
        editorHost({ classify: 'Classify' }, { Classify: 'Clasifica' }, { classify: 'Classify' }),
      ];
      $eXeInforme.options = {};

      expect($eXeInforme.getTypeName('classify')).toBe('Clasifica');
    });

    it('keeps the identifier when the editor does not know the type', () => {
      $eXeInforme.getHostWindows = () => [editorHost({}, {})];
      $eXeInforme.options = {};

      expect($eXeInforme.getTypeName('third-party')).toBe('third-party');
    });

    it('skips a window it is not allowed to read', () => {
      const crossOrigin = {};
      Object.defineProperty(crossOrigin, 'eXeLearning', {
        get() {
          throw new Error('SecurityError: Blocked a frame from accessing a cross-origin frame');
        },
      });
      $eXeInforme.getHostWindows = () => [crossOrigin, editorHost({ classify: 'Classify' }, { Classify: 'Clasifica' })];
      $eXeInforme.options = {};

      expect($eXeInforme.getTypeName('classify')).toBe('Clasifica');
    });

    it('skips an editor window that cannot translate content', () => {
      const host = editorHost({ classify: 'Classify' }, {});
      delete host.c_;
      $eXeInforme.getHostWindows = () => [host];
      $eXeInforme.options = {};

      expect($eXeInforme.getTypeName('classify')).toBe('classify');
    });

    it('lists each window around the page once', () => {
      const hosts = originalGetHostWindows.call($eXeInforme);

      expect(hosts).toContain(window);
      expect(new Set(hosts).size).toBe(hosts.length);
    });

    it.each(['generateHtmlFromPages', 'generateHtmlFromJsonPages'])(
      '%s shows the translated names, and the identifier when there is none',
      (renderer) => {
        $eXeInforme.options = { showTypeGame: true, typeNames: { classify: 'Clasifica' }, msgs };

        const html = $eXeInforme[renderer](page(['classify', 'relate']));

        expect(html).toContain('<div class="informeType">(Clasifica)</div>');
        expect(html).toContain('<div class="informeType">(relate)</div>');
        // One label per activity: a class, not an id repeated on every row.
        expect(html).not.toContain('id="informeType"');
      }
    );

    it.each(['generateHtmlFromPages', 'generateHtmlFromJsonPages'])(
      '%s shows no type when the report hides them',
      (renderer) => {
        $eXeInforme.options = { showTypeGame: false, typeNames: { classify: 'Clasifica' }, msgs };

        const html = $eXeInforme[renderer](page(['classify']));

        expect(html).not.toContain('informeType');
        expect(html).not.toContain('Clasifica');
      }
    );

    it.each(['generateHtmlFromPages', 'generateHtmlFromJsonPages'])(
      '%s shows no empty label for an activity without a type',
      (renderer) => {
        $eXeInforme.options = { showTypeGame: true, typeNames: {}, msgs };

        const html = $eXeInforme[renderer](page([null]));

        expect(html).not.toContain('informeType');
      }
    );

    it.each(['generateHtmlFromPages', 'generateHtmlFromJsonPages'])(
      '%s shows a name as text, not markup',
      (renderer) => {
        $eXeInforme.options = { showTypeGame: true, typeNames: { classify: 'A <b>B</b> &amp; C' }, msgs };

        const html = $eXeInforme[renderer](page(['classify']));

        expect(html).toContain('(A &lt;b&gt;B&lt;/b&gt; &amp;amp; C)');
        expect(html).not.toContain('<b>B</b>');
      }
    );
  });

  describe('getURLPage', () => {
    // Swapping the descriptor keeps the environment from navigating.
    const from = (href, pageId) => {
      const original = Object.getOwnPropertyDescriptor(window, 'location');
      Object.defineProperty(window, 'location', { value: { href }, configurable: true });
      try {
        return $eXeInforme.getURLPage(pageId);
      } finally {
        Object.defineProperty(window, 'location', original);
      }
    };

    it('is defined as a function', () => {
      expect(typeof $eXeInforme.getURLPage).toBe('function');
    });

    it('returns an empty string without a page', () => {
      expect(from('http://host/index.html', '')).toBe('');
    });

    it('links to a page from the cover', () => {
      expect(from('http://host/index.html', 'leaf')).toBe('http://host/html/leaf.html');
    });

    it('links to a page from another page', () => {
      expect(from('http://host/html/other.html', 'leaf')).toBe('http://host/html/leaf.html');
    });

    it('keeps the subdirectory the package is served from', () => {
      expect(from('http://host/course/index.html', 'leaf')).toBe('http://host/course/html/leaf.html');
      expect(from('http://host/course/html/other.html', 'leaf')).toBe('http://host/course/html/leaf.html');
    });

    it('handles a directory URL with no file name', () => {
      expect(from('http://host/course/', 'leaf')).toBe('http://host/course/html/leaf.html');
      expect(from('http://host/', 'leaf')).toBe('http://host/html/leaf.html');
    });

    it('links back to the cover', () => {
      expect(from('http://host/html/other.html', 'index')).toBe('http://host/index.html');
      expect(from('http://host/course/html/other.html', 'index')).toBe('http://host/course/index.html');
    });

    it('keeps a directory whose name contains a dot', () => {
      expect(from('http://host/my.course/index.html', 'leaf')).toBe('http://host/my.course/html/leaf.html');
    });
  });

  describe('getDateNow', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.getDateNow).toBe('function');
    });

    it('returns a formatted date string', () => {
      const result = $eXeInforme.getDateNow();
      expect(typeof result).toBe('string');
      // Format should be dd/mm/yyyy hh:mm:ss
      expect(result).toMatch(/\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2}/);
    });
  });



  describe('generateHtmlFromJsonPages', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.generateHtmlFromJsonPages).toBe('function');
    });
  });

  describe('createPagesHtml', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.createPagesHtml).toBe('function');
    });
  });

  describe('applyTypeShow', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.applyTypeShow).toBe('function');
    });
  });

  describe('extractIdevicesFromDom', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.extractIdevicesFromDom).toBe('function');
    });
  });

  describe('extractIdevicesFromYjs', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.extractIdevicesFromYjs).toBe('function');
    });
  });



  describe('init', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.init).toBe('function');
    });
  });

  describe('loadFromDom', () => {
    it('is defined as a function', () => {
      expect(typeof $eXeInforme.loadFromDom).toBe('function');
    });
  });

  describe('preview data sources', () => {
    it('extractIdevicesFromPagesData uses window.exeSearchData when data-pages is not available', () => {
      const originalDollar = global.$;
      const originalJQuery = global.jQuery;
      const originalSearchData = window.exeSearchData;

      try {
        global.$ = (selector) => {
          if (selector === '#exe-client-search') {
            return { attr: () => '' };
          }
          return {
            attr: () => '',
            length: 0,
            each: () => {},
            find: () => ({ length: 0, each: () => {}, text: () => '' }),
          };
        };
        global.jQuery = global.$;

        window.exeSearchData = {
          'page-1': {
            name: 'Page 1',
            order: 1,
            blocks: {
              'block-1': {
                name: 'Block 1',
                order: 1,
                idevices: {
                  'idevice-1': {
                    order: 1,
                    htmlView: '<div data-evaluationid="ev-1" data-evaluationb="true"></div>',
                    jsonProperties: null,
                  },
                },
              },
            },
          },
        };

        const result = $eXeInforme.extractIdevicesFromPagesData();
        expect(Array.isArray(result)).toBe(true);
        expect(result.length).toBe(1);
        expect(result[0].odePageId).toBe('page-1');
        expect(result[0].componentId).toBe('idevice-1');
      } finally {
        window.exeSearchData = originalSearchData;
        global.$ = originalDollar;
        global.jQuery = originalJQuery;
      }
    });

    it('extractIdevicesFromPagesData extracts odeIdeviceTypeName from data-idevice-type in htmlView', () => {
      const originalSearchData = window.exeSearchData;

      try {
        window.exeSearchData = {
          'page-1': {
            name: 'Page 1',
            order: 1,
            blocks: {
              'block-1': {
                name: 'Block 1',
                order: 1,
                idevices: {
                  'idevice-typed': {
                    order: 1,
                    htmlView:
                      '<article class="idevice_node quiz" data-idevice-type="quiz" data-idevice-id="idevice-typed"></article>',
                    jsonProperties: null,
                  },
                  'idevice-untyped': {
                    order: 2,
                    htmlView: '<div>no type attribute here</div>',
                    jsonProperties: null,
                  },
                },
              },
            },
          },
        };

        const result = $eXeInforme.extractIdevicesFromPagesData();
        expect(result.length).toBe(2);

        const typed = result.find((r) => r.componentId === 'idevice-typed');
        expect(typed.odeIdeviceTypeName).toBe('quiz');

        const untyped = result.find((r) => r.componentId === 'idevice-untyped');
        expect(untyped.odeIdeviceTypeName).toBe('');
      } finally {
        window.exeSearchData = originalSearchData;
      }
    });

    it('extractIdevicesFromParentYjs reads from window.opener in new-tab preview', () => {
      const originalOpenerDescriptor = Object.getOwnPropertyDescriptor(window, 'opener');
      const originalExtractFromYjs = $eXeInforme.extractIdevicesFromYjs;

      try {
        $eXeInforme.extractIdevicesFromYjs = () => [
          { odePageId: 'page-from-opener', componentId: 'idevice-from-opener' },
        ];

        Object.defineProperty(window, 'opener', {
          configurable: true,
          value: {
            eXeLearning: {
              app: {
                project: {
                  odeSession: 'session-opener',
                  _yjsBridge: {
                    documentManager: {},
                  },
                },
              },
            },
          },
        });

        const result = $eXeInforme.extractIdevicesFromParentYjs();
        expect(Array.isArray(result)).toBe(true);
        expect(result.length).toBe(1);
        expect(result[0].odePageId).toBe('page-from-opener');
      } finally {
        $eXeInforme.extractIdevicesFromYjs = originalExtractFromYjs;

        if (originalOpenerDescriptor) {
          Object.defineProperty(window, 'opener', originalOpenerDescriptor);
        } else {
          delete window.opener;
        }
      }
    });
  });

  describe('ordering regressions', () => {
    it.each(['ode_block_id', 'ode_pag_structure_sync_id'])(
      'keeps tied blocks together using %s, even when input rows are interleaved',
      (blockIdField) => {
        const row = (id, blockId, componentOrder) => ({
          odePageId: 'page-1',
          pageName: 'Page 1',
          componentId: id,
          ode_idevice_id: id,
          [blockIdField]: blockId,
          blockName: 'Same title',
          blockOrder: 1,
          ode_components_sync_order: componentOrder,
        });
        const rows = [
          row('a1', '10', 1),
          row('b0', '2', 0),
          row('a0', '10', 0),
          row('b1', '2', 1),
        ];

        const result = $eXeInforme.buildNestedPages(rows);

        expect(result[0].components.map((component) => component.componentId)).toEqual(['a0', 'a1', 'b0', 'b1']);
        expect(rows.map((row) => row.componentId)).toEqual(['a1', 'b0', 'a0', 'b1']);
      }
    );

    it('keeps legacy rows without block ids grouped by their block order', () => {
      const row = (id, blockOrder, componentOrder) => ({
        odePageId: 'page-1',
        pageName: 'Page 1',
        componentId: id,
        ode_idevice_id: id,
        blockOrder,
        ode_components_sync_order: componentOrder,
      });
      const result = $eXeInforme.buildNestedPages([
        row('b1', 2, 1), row('a1', 1, 1), row('b0', 2, 0), row('a0', 1, 0),
      ]);

      expect(result[0].components.map((component) => component.componentId)).toEqual(['a0', 'a1', 'b0', 'b1']);
    });

    it('buildNestedPages identifies a row by the component id, not the embedded copy', () => {
      // Duplicating a page leaves the original's id inside the htmlView and the
      // payload; the learner's result is stored under the component's own id.
      const result = $eXeInforme.buildNestedPages([
        {
          odePageId: 'page-1',
          odeParentPageId: null,
          pageName: 'Page 1',
          ode_nav_structure_sync_id: 'page-1',
          ode_nav_structure_sync_order: 1,
          navIsActive: 1,
          componentId: 'idevice-copy',
          ode_idevice_id: 'idevice-copy',
          htmlViewer:
            '<div data-id="idevice-original" data-evaluationb="true" data-evaluationid="EV1"></div>',
          jsonProperties: '{"id":"idevice-original","evaluationID":"EV1"}',
          ode_components_sync_order: 0,
        },
      ]);

      const component = result[0].components[0];

      expect(component.ideviceID).toBe('idevice-copy');
      // The evaluation data still comes from the htmlView.
      expect(component.evaluationID).toBe('EV1');
      expect(component.evaluation).toBe(true);
    });

    it('buildNestedPages falls back to the embedded id when the row has none', () => {
      const result = $eXeInforme.buildNestedPages([
        {
          odePageId: 'page-1',
          odeParentPageId: null,
          pageName: 'Page 1',
          ode_nav_structure_sync_id: 'page-1',
          ode_nav_structure_sync_order: 1,
          navIsActive: 1,
          componentId: 'row-without-idevice-id',
          htmlViewer: '<div data-id="idevice-embedded" data-evaluationid="EV1"></div>',
          ode_components_sync_order: 0,
        },
      ]);

      expect(result[0].components[0].ideviceID).toBe('idevice-embedded');
    });

    it('buildNestedPages orders the iDevices of a page block by block', () => {
      // `ode_components_sync_order` counts inside its own block, so the first
      // iDevice of every block shares order 0: without the block order the
      // second block's iDevice lands between the first block's two.
      const row = (componentId, blockId, blockOrder, componentOrder) => ({
        odePageId: 'page-1',
        odeParentPageId: null,
        pageName: 'Page 1',
        ode_nav_structure_sync_id: 'page-1',
        ode_nav_structure_sync_order: 1,
        navIsActive: 1,
        componentId: componentId,
        ode_idevice_id: componentId,
        ode_block_id: blockId,
        blockOrder: blockOrder,
        ode_components_sync_order: componentOrder,
      });

      const result = $eXeInforme.buildNestedPages([
        row('a0', 'block-a', 0, 0),
        row('a1', 'block-a', 0, 1),
        row('b0', 'block-b', 1, 0),
      ]);

      expect(result[0].components.map((c) => c.componentId)).toEqual(['a0', 'a1', 'b0']);
    });

    it('buildNestedPages keeps a block together when two blocks share an order', () => {
      const row = (componentId, blockId, blockOrder, componentOrder) => ({
        odePageId: 'page-1',
        odeParentPageId: null,
        pageName: 'Page 1',
        ode_nav_structure_sync_id: 'page-1',
        ode_nav_structure_sync_order: 1,
        navIsActive: 1,
        componentId: componentId,
        ode_idevice_id: componentId,
        ode_block_id: blockId,
        blockOrder: blockOrder,
        ode_components_sync_order: componentOrder,
      });

      const result = $eXeInforme.buildNestedPages([
        row('a0', 'block-a', 1, 0),
        row('a1', 'block-a', 1, 1),
        row('b0', 'block-b', 1, 0),
        row('b1', 'block-b', 1, 1),
      ]);

      expect(result[0].components.map((c) => c.componentId)).toEqual(['a0', 'a1', 'b0', 'b1']);
    });

    it('buildNestedPages keeps rows without a block order in document order', () => {
      const row = (componentId, componentOrder) => ({
        odePageId: 'page-1',
        odeParentPageId: null,
        pageName: 'Page 1',
        ode_nav_structure_sync_id: 'page-1',
        ode_nav_structure_sync_order: 1,
        navIsActive: 1,
        componentId: componentId,
        ode_idevice_id: componentId,
        ode_components_sync_order: componentOrder,
      });

      const result = $eXeInforme.buildNestedPages([row('first', 0), row('second', 1)]);

      expect(result[0].components.map((c) => c.componentId)).toEqual(['first', 'second']);
    });

    it('extractIdevicesFromYjs uses page order instead of navigation index', () => {
      const makeYMap = (data) => ({
        get: (key) => data[key],
      });

      const pageA = makeYMap({
        id: 'page-a',
        title: 'Page A',
        parentId: null,
        order: 5,
        blocks: {
          length: 0,
          get: () => null,
        },
      });

      const pageB = makeYMap({
        id: 'page-b',
        title: 'Page B',
        parentId: null,
        order: 1,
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

      const result = $eXeInforme.extractIdevicesFromYjs(yjsBridge, 'session-1');

      const rowA = result.find((row) => row.odePageId === 'page-a');
      const rowB = result.find((row) => row.odePageId === 'page-b');

      expect(rowA.ode_nav_structure_sync_order).toBe(5);
      expect(rowB.ode_nav_structure_sync_order).toBe(1);
    });

    it('parseOdeXmlToJson sorts the children of a page that is an only child', () => {
      // The recursion used to stop at any page with a single child, leaving
      // everything below it in the order the file happened to list it.
      const page = ({ id, parent = '', name, order }) => `
        <odeNavStructure>
          <odePageId>${id}</odePageId>
          <odeParentPageId>${parent}</odeParentPageId>
          <pageName>${name}</pageName>
          <odeNavStructureOrder>${order}</odeNavStructureOrder>
          <odePagStructures></odePagStructures>
        </odeNavStructure>`;

      const xml = `<ode>
        <odeNavStructures>
          ${page({ id: 'root', name: 'Root', order: 1 })}
          ${page({ id: 'only-child', parent: 'root', name: 'Only child', order: 1 })}
          ${page({ id: 'second', parent: 'only-child', name: 'Second', order: 2 })}
          ${page({ id: 'first', parent: 'only-child', name: 'First', order: 1 })}
        </odeNavStructures>
      </ode>`;

      const result = $eXeInforme.parseOdeXmlToJson(xml);
      const grandChildren = result[0].children[0].children;

      expect(grandChildren.map((p) => p.id)).toEqual(['first', 'second']);
    });

    it('parseOdeXmlToJson sorts pages by odeNavStructureOrder', () => {
      const originalDOMParser = global.DOMParser;

      const makeTextNode = (value) => ({ textContent: value });
      const makeNavNode = ({ id, parentId, name, order }) => ({
        querySelector: (selector) => {
          if (selector === 'odePageId') return makeTextNode(id);
          if (selector === 'odeParentPageId') return makeTextNode(parentId || '');
          if (selector === 'pageName') return makeTextNode(name);
          if (selector === 'odeNavStructureOrder') return makeTextNode(String(order));
          return null;
        },
        querySelectorAll: (selector) => {
          if (selector === 'odePagStructures > odePagStructure') return [];
          return [];
        },
      });

      const nodeB = makeNavNode({ id: 'page-b', parentId: null, name: 'Page B', order: 2 });
      const nodeA = makeNavNode({ id: 'page-a', parentId: null, name: 'Page A', order: 1 });

      global.DOMParser = class {
        parseFromString() {
          return {
            querySelectorAll: (selector) => {
              if (selector === 'odeNavStructures > odeNavStructure') {
                return [nodeB, nodeA];
              }
              return [];
            },
          };
        }
      };

      try {
        const result = $eXeInforme.parseOdeXmlToJson('<ode />');
        expect(result.map((p) => p.id)).toEqual(['page-a', 'page-b']);
      } finally {
        global.DOMParser = originalDOMParser;
      }
    });
  });

  describe('parseComponentProperties', () => {
    it('returns an empty object for a missing or blank payload', () => {
      expect($eXeInforme.parseComponentProperties(undefined)).toEqual({});
      expect($eXeInforme.parseComponentProperties('')).toEqual({});
      expect($eXeInforme.parseComponentProperties('   ')).toEqual({});
    });

    it('returns an empty object for a malformed payload', () => {
      expect($eXeInforme.parseComponentProperties('{not json')).toEqual({});
    });

    it('returns an empty object for a payload that is not an object', () => {
      expect($eXeInforme.parseComponentProperties('42')).toEqual({});
      expect($eXeInforme.parseComponentProperties('null')).toEqual({});
    });

    it('parses a valid payload', () => {
      expect($eXeInforme.parseComponentProperties('{"typeGame":"Adivina"}')).toEqual({
        typeGame: 'Adivina',
      });
    });
  });

  describe('parseOdeXmlToJson component listing', () => {
    // The exporter wraps htmlView in CDATA, so the markup reaches the parser as
    // text: escaping it here reproduces that. Quotes need no escaping inside XML
    // text, so the JSON payload goes in verbatim.
    const escapeXml = (value) =>
      value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const buildComponent = ({ id, type = '', html = '', json = '', order }) => `
      <odeComponent>
        <odeIdeviceId>${id}</odeIdeviceId>
        <odeIdeviceTypeName>${type}</odeIdeviceTypeName>
        <htmlView>${escapeXml(html)}</htmlView>
        <jsonProperties>${json}</jsonProperties>
        ${order === undefined ? '' : `<odeComponentsOrder>${order}</odeComponentsOrder>`}
      </odeComponent>`;

    const buildBlock = ({ name = 'Block', order, components }) => `
      <odePagStructure>
        <blockName>${name}</blockName>
        ${order === undefined ? '' : `<odePagStructureOrder>${order}</odePagStructureOrder>`}
        <odeComponents>${components.map(buildComponent).join('')}</odeComponents>
      </odePagStructure>`;

    const buildXmlWithBlocks = (blocks) => `<ode>
      <odeNavStructures>
        <odeNavStructure>
          <odePageId>page-1</odePageId>
          <odeParentPageId></odeParentPageId>
          <pageName>Page 1</pageName>
          <odeNavStructureOrder>1</odeNavStructureOrder>
          <odePagStructures>${blocks.map(buildBlock).join('')}</odePagStructures>
        </odeNavStructure>
      </odeNavStructures>
    </ode>`;

    const buildXml = (components, blockName = 'Block') =>
      buildXmlWithBlocks([{ name: blockName, components }]);

    const componentsOfFirstPage = (xml) => $eXeInforme.parseOdeXmlToJson(xml)[0].components;

    it.each([1, 0, '', '   ', undefined, 'invalid'])('keeps XML blocks with order %s together', (order) => {
      const components = componentsOfFirstPage(buildXmlWithBlocks([
        { name: 'Same title', order, components: [{ id: 'a1', order: 1 }, { id: 'a0', order: 0 }] },
        { name: 'Same title', order, components: [{ id: 'b1', order: 1 }, { id: 'b0', order: 0 }] },
      ]));

      expect(components.map((component) => component.odeIdeviceId)).toEqual(['a0', 'a1', 'b0', 'b1']);
    });

    it('uses source positions for blank component orders without moving them before explicit orders', () => {
      const components = componentsOfFirstPage(buildXml([
        { id: 'first', order: 0 }, { id: 'second', order: 1 }, { id: 'third', order: ' ' },
      ]));

      expect(components.map((component) => component.odeIdeviceId)).toEqual(['first', 'second', 'third']);
    });

    it('does not let blank block orders precede blocks with an explicit order', () => {
      const components = componentsOfFirstPage(buildXmlWithBlocks([
        { order: 0, components: [{ id: 'first' }] },
        { order: 1, components: [{ id: 'second' }] },
        { order: ' ', components: [{ id: 'third' }] },
      ]));

      expect(components.map((component) => component.odeIdeviceId)).toEqual(['first', 'second', 'third']);
    });

    it('lists a component once when its payload carries a stale id', () => {
      // Duplicating a page gives the copy a new id but keeps the old one
      // inside jsonProperties, which used to list the activity twice.
      const components = componentsOfFirstPage(
        buildXml([
          {
            id: 'idevice-copy',
            type: 'crossword',
            json: '{"id":"20250605150704JMURGS"}',
          },
        ])
      );

      expect(components).toHaveLength(1);
      expect(components[0].odeIdeviceId).toBe('idevice-copy');
      expect(components[0].odeIdeviceTypeName).toBe('crossword');
    });

    it('lists a component once when its payload carries no id', () => {
      const components = componentsOfFirstPage(
        buildXml([{ id: 'idevice-1', type: 'interactive-video', json: '{"sources":[]}' }])
      );

      expect(components).toHaveLength(1);
      expect(components[0].odeIdeviceTypeName).toBe('interactive-video');
    });

    it('keeps every component of a block, in document order', () => {
      const components = componentsOfFirstPage(
        buildXml([
          { id: 'idevice-1', type: 'text', json: '{"ideviceId":"idevice-1"}' },
          { id: 'idevice-2', type: 'interactive-video', json: '{"sources":[]}' },
        ])
      );

      expect(components.map((c) => c.odeIdeviceId)).toEqual(['idevice-1', 'idevice-2']);
    });

    it('preserves document order for integer-like legacy ids', () => {
      const components = componentsOfFirstPage(
        buildXml([
          { id: '10', type: 'text' },
          { id: '2', type: 'text' },
        ])
      );

      expect(components.map((c) => c.odeIdeviceId)).toEqual(['10', '2']);
    });

    it('keeps components that carry no id at all', () => {
      const components = componentsOfFirstPage(
        buildXml([
          { id: '', type: 'text' },
          { id: '', type: 'crossword' },
        ])
      );

      expect(components.map((c) => c.odeIdeviceTypeName)).toEqual(['text', 'crossword']);
    });

    it('keeps the first entry when a damaged file repeats an id', () => {
      const components = componentsOfFirstPage(
        buildXml([
          { id: 'idevice-1', type: 'text' },
          { id: 'idevice-1', type: 'crossword' },
        ])
      );

      expect(components).toHaveLength(1);
      expect(components[0].odeIdeviceTypeName).toBe('text');
    });

    it('falls back to the payload type when the component declares none', () => {
      const components = componentsOfFirstPage(
        buildXml([{ id: 'idevice-1', json: '{"typeGame":"Adivina"}' }])
      );

      expect(components[0].odeIdeviceTypeName).toBe('Adivina');
    });

    it('takes the evaluation data from the htmlView', () => {
      const components = componentsOfFirstPage(
        buildXml([
          {
            id: 'idevice-1',
            type: 'guess',
            html: '<div data-evaluationid="FROM-HTML" data-evaluationb="true"></div>',
            json: '{"data-evaluationid":"FROM-JSON","data-evaluationb":true}',
          },
        ])
      );

      expect(components[0].evaluationID).toBe('FROM-HTML');
      expect(components[0].evaluation).toBe(true);
    });

    it('falls back to the payload evaluation data when the htmlView has none', () => {
      const components = componentsOfFirstPage(
        buildXml([
          {
            id: 'idevice-1',
            type: 'guess',
            json: '{"data-evaluationid":"FROM-JSON","data-evaluationb":true}',
          },
        ])
      );

      expect(components[0].evaluationID).toBe('FROM-JSON');
      expect(components[0].evaluation).toBe(true);
    });

    it('orders the components of a page by block, then within the block', () => {
      const components = componentsOfFirstPage(
        buildXmlWithBlocks([
          {
            name: 'Second block',
            order: 1,
            components: [{ id: 'b0', type: 'text', order: 0 }],
          },
          {
            name: 'First block',
            order: 0,
            components: [
              { id: 'a1', type: 'text', order: 1 },
              { id: 'a0', type: 'text', order: 0 },
            ],
          },
        ])
      );

      expect(components.map((c) => c.odeIdeviceId)).toEqual(['a0', 'a1', 'b0']);
    });

    it('keeps a block together when two blocks share the same order', () => {
      const components = componentsOfFirstPage(
        buildXmlWithBlocks([
          {
            name: 'First block',
            order: 1,
            components: [
              { id: 'a0', type: 'text', order: 0 },
              { id: 'a1', type: 'text', order: 1 },
            ],
          },
          {
            name: 'Second block',
            order: 1,
            components: [
              { id: 'b0', type: 'text', order: 0 },
              { id: 'b1', type: 'text', order: 1 },
            ],
          },
        ])
      );

      expect(components.map((c) => c.odeIdeviceId)).toEqual(['a0', 'a1', 'b0', 'b1']);
    });

    it('keeps a block together when the block order fields are empty', () => {
      const components = componentsOfFirstPage(
        buildXmlWithBlocks([
          {
            name: 'First block',
            order: '',
            components: [
              { id: 'a0', type: 'text', order: 0 },
              { id: 'a1', type: 'text', order: 1 },
            ],
          },
          {
            name: 'Second block',
            order: '',
            components: [
              { id: 'b0', type: 'text', order: 0 },
              { id: 'b1', type: 'text', order: 1 },
            ],
          },
        ])
      );

      expect(components.map((c) => c.odeIdeviceId)).toEqual(['a0', 'a1', 'b0', 'b1']);
    });

    it('falls back to the position in the file when the order fields are missing', () => {
      const components = componentsOfFirstPage(
        buildXmlWithBlocks([
          { name: 'First block', components: [{ id: 'a0', type: 'text' }] },
          { name: 'Second block', components: [{ id: 'b0', type: 'text' }] },
        ])
      );

      expect(components.map((c) => c.odeIdeviceId)).toEqual(['a0', 'b0']);
    });

    it('lists a component whose payload is malformed', () => {
      const components = componentsOfFirstPage(
        buildXml([{ id: 'idevice-1', type: 'crossword', json: '{broken' }])
      );

      expect(components).toHaveLength(1);
      expect(components[0].odeIdeviceTypeName).toBe('crossword');
    });
  });

  describe('getElectronAPI', () => {
    afterEach(() => {
      delete window.electronAPI;
    });

    it('returns window.electronAPI when present', () => {
      const fakeAPI = { saveBufferAs: vi.fn() };
      window.electronAPI = fakeAPI;
      expect($eXeInforme.getElectronAPI()).toBe(fakeAPI);
    });

    it('returns null when no electronAPI exists', () => {
      expect($eXeInforme.getElectronAPI()).toBeNull();
    });
  });

  describe('saveReport Electron PDF path', () => {
    let mockSaveBufferAs;
    let original$;

    beforeEach(() => {
      mockSaveBufferAs = vi.fn().mockResolvedValue({ saved: true });
      window.electronAPI = { saveBufferAs: mockSaveBufferAs };
      original$ = global.$;
      // Override $ to support .hide()/.show()/.val() used by saveReport
      global.$ = (sel) => {
        if (typeof sel === 'string' && sel.startsWith('#')) {
          const el = document.querySelector(sel);
          return {
            length: el ? 1 : 0,
            hide: vi.fn(),
            show: vi.fn(),
            val: () => ({ trim: () => 'test' }),
          };
        }
        return original$(sel);
      };
    });

    afterEach(() => {
      global.$ = original$;
      delete window.electronAPI;
      delete window.jspdf;
      delete window.html2canvas;
    });

    it('doPdf uses electronAPI.saveBufferAs with Uint8Array instead of pdf.save', async () => {
      const pdfSaveSpy = vi.fn();
      const fakeBlob = new Blob(['fake-pdf-data'], { type: 'application/pdf' });

      const fakeCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
      };

      // Stub createElement so internally-created canvases have getContext
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tag) => {
        const el = origCreateElement(tag);
        if (tag === 'canvas') {
          el.getContext = () => fakeCtx;
          el.toDataURL = () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
        }
        return el;
      });

      window.jspdf = {
        jsPDF: function () {
          this.internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
          this.getImageProperties = () => ({ width: 800, height: 600 });
          this.addImage = vi.fn();
          this.addPage = vi.fn();
          this.output = vi.fn().mockReturnValue(fakeBlob);
          this.save = pdfSaveSpy;
        },
      };

      document.body.innerHTML = `
        <div id="informeTable-0">Content</div>
        <div id="informeButtons-0"></div>
      `;

      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 100;
      window.html2canvas = vi.fn().mockResolvedValue(canvas);

      $eXeInforme.options = {
        userData: false,
        msgs: { msgReport: 'report' },
      };
      $eXeInforme.saveReport(0);

      await new Promise((r) => setTimeout(r, 300));

      expect(pdfSaveSpy).not.toHaveBeenCalled();
      expect(mockSaveBufferAs).toHaveBeenCalledTimes(1);
      expect(mockSaveBufferAs.mock.calls[0][0]).toBeInstanceOf(Uint8Array);
      expect(mockSaveBufferAs.mock.calls[0][1]).toBe('progress-report-pdf');
      expect(mockSaveBufferAs.mock.calls[0][2]).toBe('report.pdf');

      vi.restoreAllMocks();
    });

    it('fallbackPng uses electronAPI.saveBufferAs with Uint8Array when jsPDF unavailable', async () => {
      window.jspdf = undefined;

      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 100;
      canvas.toDataURL = () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';

      document.body.innerHTML = `
        <div id="informeTable-0">Content</div>
        <div id="informeButtons-0"></div>
      `;
      window.html2canvas = vi.fn().mockResolvedValue(canvas);

      $eXeInforme.options = {
        userData: false,
        msgs: { msgReport: 'report' },
      };
      $eXeInforme.saveReport(0);

      await new Promise((r) => setTimeout(r, 300));

      expect(mockSaveBufferAs).toHaveBeenCalledTimes(1);
      expect(mockSaveBufferAs.mock.calls[0][0]).toBeInstanceOf(Uint8Array);
      expect(mockSaveBufferAs.mock.calls[0][0].length).toBeGreaterThan(0);
      expect(mockSaveBufferAs.mock.calls[0][1]).toBe('progress-report-png');
      expect(mockSaveBufferAs.mock.calls[0][2]).toBe('report.png');
    });
  });

  describe('saveReport browser fallback', () => {
    let original$;

    beforeEach(() => {
      original$ = global.$;
      global.$ = (sel) => {
        if (typeof sel === 'string' && sel.startsWith('#')) {
          const el = document.querySelector(sel);
          return {
            length: el ? 1 : 0,
            hide: vi.fn(),
            show: vi.fn(),
            val: () => ({ trim: () => 'test' }),
          };
        }
        return original$(sel);
      };
    });

    afterEach(() => {
      global.$ = original$;
      delete window.jspdf;
      delete window.html2canvas;
    });

    it('doPdf calls pdf.save when not in Electron', async () => {
      const pdfSaveSpy = vi.fn();

      const fakeCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
      };

      // Stub createElement so internally-created canvases have getContext
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tag) => {
        const el = origCreateElement(tag);
        if (tag === 'canvas') {
          el.getContext = () => fakeCtx;
          el.toDataURL = () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
        }
        return el;
      });

      window.jspdf = {
        jsPDF: function () {
          this.internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
          this.getImageProperties = () => ({ width: 800, height: 600 });
          this.addImage = vi.fn();
          this.addPage = vi.fn();
          this.output = vi.fn();
          this.save = pdfSaveSpy;
        },
      };

      document.body.innerHTML = `
        <div id="informeTable-0">Content</div>
        <div id="informeButtons-0"></div>
      `;

      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 100;
      window.html2canvas = vi.fn().mockResolvedValue(canvas);

      $eXeInforme.options = {
        userData: false,
        msgs: { msgReport: 'informe' },
      };
      $eXeInforme.saveReport(0);

      await new Promise((r) => setTimeout(r, 300));

      expect(pdfSaveSpy).toHaveBeenCalledTimes(1);
      expect(pdfSaveSpy).toHaveBeenCalledWith('informe.pdf');

      vi.restoreAllMocks();
    });
  });
});
