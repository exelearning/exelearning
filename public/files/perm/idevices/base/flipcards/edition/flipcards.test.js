/**
 * Unit tests for flipcards iDevice
 *
 * Tests pure functions that don't depend on DOM manipulation:
 * - escapeHtml: HTML character escaping
 * - validTime: Time format validation
 * - getCardDefault: Default card object structure
 * - placeImageWindows: Image dimension calculations (with mocked jQuery)
 */

/* eslint-disable no-undef */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Helper to load iDevice file and expose $exeDevice globally.
 * Replaces 'var $exeDevice' with 'global.$exeDevice' to make it accessible.
 */
function loadIdevice(code) {
  // Replace 'var $exeDevice' with 'global.$exeDevice' anywhere in the code
  const modifiedCode = code.replace(/var\s+\$exeDevice\s*=/, 'global.$exeDevice =');
  // Execute the modified code using eval in global context
  // eslint-disable-next-line no-eval
  (0, eval)(modifiedCode);
  // The edition scripts register their timers, handlers and disposers through
  // `this.$lifecycle`, exactly as IdeviceNode provides it in the workarea.
  global.attachEditionLifecycle(global.$exeDevice);
  return global.$exeDevice;
}

describe('flipcards iDevice', () => {
  let $exeDevice;

  beforeEach(() => {
    // Reset $exeDevice before loading
    global.$exeDevice = undefined;

    // Read and execute the iDevice file
    const filePath = join(__dirname, 'flipcards.js');
    const code = readFileSync(filePath, 'utf-8');

    // Load iDevice and get reference
    $exeDevice = loadIdevice(code);
  });

  describe('addCards', () => {
    beforeEach(() => {
      $exeDevice.cardsGame = [];
      vi.spyOn($exeDevice, 'postImportProcessing').mockImplementation(() => {});
    });

    it('stores imported texts as text, encoded as the form stores them', () => {
      $exeDevice.addCards([
        {
          eText: 'Paris &lt;img src="x" onerror="window.ran = true"&gt;',
          eTextBk: 'Capital %3Cimg%20src%3Dx%3E 100%',
        },
      ]);

      expect($exeDevice.cardsGame).toHaveLength(1);
      const [card] = $exeDevice.cardsGame;
      // The card shows the image written as entities as the text it was.
      expect($exeDevice.decodeURIComponentSafe(card.eText)).toBe(
        'Paris &lt;img src="x" onerror="window.ran = true">'
      );
      // A %-encoded tag stays the text it was, and a % no longer breaks the card.
      expect($exeDevice.decodeURIComponentSafe(card.eTextBk)).toBe('Capital %3Cimg%20src%3Dx%3E 100%');
    });

    it('leaves out a card whose side was only markup', () => {
      $exeDevice.addCards([{ eText: '<img src="x" onerror="window.ran = true">', eTextBk: 'Back' }]);

      expect($exeDevice.cardsGame).toHaveLength(0);
    });
  });

  describe('formulas in the imports', () => {
    // happy-dom misreads CDATA; use Moodle's equivalent XML-escaped form here.
    const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const front = String.raw`\(a<b\)`;
    const back = String.raw`<p>When is \(x<y\) true?</p>`;

    beforeEach(() => {
      $exeDevice.cardsGame = [];
      vi.spyOn($exeDevice, 'postImportProcessing').mockImplementation(() => {});
    });

    it.each([
      ['a text file', () => $exeDevice.insertCards([`${front}#${back}`])],
      [
        'a Moodle quiz',
        () =>
          $exeDevice.importCuestionaryXML(`<quiz><question type="shortanswer">
            <questiontext format="html"><text>${xml(back)}</text></questiontext>
            <answer fraction="100"><text>${xml(front)}</text></answer>
          </question></quiz>`),
      ],
      [
        'a glossary',
        () =>
          $exeDevice.importGlosary(`<GLOSSARY><INFO><ENTRIES><ENTRY>
            <CONCEPT>${xml(front)}</CONCEPT><DEFINITION>${xml(back)}</DEFINITION>
          </ENTRY></ENTRIES></INFO></GLOSSARY>`),
      ],
    ])('keeps the "<" of the formulas on both sides of a card from %s', (_source, importCards) => {
      importCards();

      expect(
        $exeDevice.cardsGame.map((card) => [
          $exeDevice.decodeURIComponentSafe(card.eText),
          $exeDevice.decodeURIComponentSafe(card.eTextBk),
        ])
      ).toEqual([[String.raw`\(a&lt;b\)`, String.raw`When is \(x&lt;y\) true?`]]);
    });
  });

  describe('text file export and import', () => {
    const stored = (text) => $exeDevice.encodeURIComponentSafe(text);
    const texts = () =>
      $exeDevice.cardsGame.map((card) => [
        $exeDevice.decodeURIComponentSafe(card.eText),
        $exeDevice.decodeURIComponentSafe(card.eTextBk),
      ]);

    beforeEach(() => {
      $exeDevice.cardsGame = [];
      vi.spyOn($exeDevice, 'postImportProcessing').mockImplementation(() => {});
    });

    it('writes the text of each side as written, not as the card stores it, with a "#" as &num;', () => {
      const lines = $exeDevice.getLinesQuestions([
        { eText: stored('Nueva York'), eTextBk: stored('50% off, café') },
        { eText: stored('C#language'), eTextBk: stored('Programming') },
      ]);

      expect(lines).toEqual(['Nueva York#50% off, café', 'C&num;language#Programming']);
      expect(lines[1].split('#')).toHaveLength(2);
    });

    it('writes a line break as &NewLine; and a %-escape as &percnt;, so that the line reads back as written', () => {
      const lines = $exeDevice.getLinesQuestions([
        { eText: stored('100%25'), eTextBk: stored('line one\nline two') },
      ]);

      expect(lines).toEqual(['100&percnt;25#line one&NewLine;line two']);
    });

    it('reads an exported file back into the same cards', () => {
      const cards = [
        ['New York', 'Nueva York'],
        ['C#language', 'Programming'],
        ['50% off', 'café, 100%'],
        ['Use %20 for a space', 'H&#8322;O and &num;'],
        ['What does &lt;p> do?', 'It starts a paragraph'],
        ['100%25', 'New%20York'],
        ['%3Cb%3E', 'line one\nline two'],
      ];

      $exeDevice.importText(
        $exeDevice
          .getLinesQuestions(cards.map(([front, back]) => ({ eText: stored(front), eTextBk: stored(back) })))
          .join('\n')
      );

      expect(texts()).toEqual([
        ['New York', 'Nueva York'],
        ['C#language', 'Programming'],
        ['50% off', 'café, 100%'],
        // Read as text, as every import is: a reference gives its character.
        ['Use %20 for a space', 'H₂O and #'],
        ['What does &lt;p> do?', 'It starts a paragraph'],
        ['100%25', 'New%20York'],
        ['%3Cb%3E', 'line one\nline two'],
      ]);
    });

    it('keeps the line breaks of a card imported from Moodle through an exported file', () => {
      $exeDevice.importMoodle(
        '<quiz><question type="shortanswer"><questiontext format="html"><text>line one\nline two</text>' +
          '</questiontext><answer fraction="100"><text>Front</text></answer></question></quiz>'
      );
      const file = $exeDevice.getLinesQuestions($exeDevice.cardsGame).join('\n');
      $exeDevice.cardsGame = [];

      $exeDevice.importText(file);

      expect(texts()).toEqual([['Front', 'line one\nline two']]);
    });

    it('still reads the %-encoded text files of earlier versions', () => {
      const cards = [
        ['New York', 'Nueva York'],
        ['C#language', 'Programming'],
        ['100%25', 'A literal percent sequence'],
        ['50% off', 'café, 100%'],
      ];

      $exeDevice.importText(cards.map((sides) => sides.map(stored).join('#')).join('\n'));

      expect(texts()).toEqual(cards);
    });

    it('reads text written by hand as written, a stray "%" included', () => {
      $exeDevice.insertCards(['New York#Nueva York', '50% off#Half price', 'Vitamin%B12#100%']);

      expect(texts()).toEqual([
        ['New York', 'Nueva York'],
        ['50% off', 'Half price'],
        ['Vitamin%B12', '100%'],
      ]);
    });

    it('reads the lines of Create with AI as written, without decoding them', () => {
      $exeDevice.insertGeneratedCards(['New%20York#100%25', '50% off#Vitamin%B12']);

      expect(texts()).toEqual([
        ['New%20York', '100%25'],
        ['50% off', 'Vitamin%B12'],
      ]);
    });

    it('still reads a decoded tag as text', () => {
      $exeDevice.insertCards([
        `${encodeURIComponent('<img src="x" onerror="window.ran = true">')}#Back`,
        `${encodeURIComponent('Paris<img src="x" onerror="window.ran = true">')}#Capital`,
      ]);

      expect(texts()).toEqual([['Paris', 'Capital']]);
    });
  });

  describe('escapeHtml', () => {
    it('escapes ampersand', () => {
      expect($exeDevice.escapeHtml('foo & bar')).toBe('foo &amp; bar');
    });

    it('escapes less than', () => {
      expect($exeDevice.escapeHtml('a < b')).toBe('a &lt; b');
    });

    it('escapes greater than', () => {
      expect($exeDevice.escapeHtml('a > b')).toBe('a &gt; b');
    });

    it('escapes double quotes', () => {
      expect($exeDevice.escapeHtml('say "hello"')).toBe('say &quot;hello&quot;');
    });

    it('escapes single quotes', () => {
      expect($exeDevice.escapeHtml("it's")).toBe('it&#39;s');
    });

    it('escapes multiple special characters', () => {
      const input = '<script>alert("xss")</script>';
      const expected = '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;';
      expect($exeDevice.escapeHtml(input)).toBe(expected);
    });

    it('returns empty string for empty input', () => {
      expect($exeDevice.escapeHtml('')).toBe('');
    });
  });

  describe('validTime', () => {
    it('returns true for valid time format hh:mm:ss', () => {
      expect($exeDevice.validTime('00:00:00')).toBe(true);
      expect($exeDevice.validTime('23:59:59')).toBe(true);
      expect($exeDevice.validTime('12:30:45')).toBe(true);
    });

    it('returns false for invalid hours', () => {
      expect($exeDevice.validTime('24:00:00')).toBe(false);
    });

    it('returns false for invalid minutes', () => {
      expect($exeDevice.validTime('12:60:00')).toBe(false);
    });

    it('returns false for invalid seconds', () => {
      expect($exeDevice.validTime('12:30:60')).toBe(false);
    });

    it('returns false for wrong format', () => {
      expect($exeDevice.validTime('1:30:45')).toBe(false);
    });

    it('returns false for wrong length', () => {
      expect($exeDevice.validTime('12:30')).toBe(false);
      expect($exeDevice.validTime('')).toBe(false);
    });

    it('returns false for non-numeric characters', () => {
      expect($exeDevice.validTime('aa:bb:cc')).toBe(false);
    });
  });

  describe('getCardDefault', () => {
    it('returns object with id as empty string', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.id).toBe('');
    });

    it('returns object with type as 2', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.type).toBe(2);
    });

    it('returns object with url as empty string', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.url).toBe('');
    });

    it('returns object with audio as empty string', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.audio).toBe('');
    });

    it('returns object with coordinate properties', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.x).toBe(0);
      expect(card.y).toBe(0);
      expect(card.xBk).toBe(0);
      expect(card.yBk).toBe(0);
    });

    it('returns object with front text properties', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.eText).toBe('');
      expect(card.color).toBe('#000000');
      expect(card.backcolor).toBe('#ffffff');
    });

    it('returns object with back text properties', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.eTextBk).toBe('');
      expect(card.colorBk).toBe('#000000');
      expect(card.backcolorBk).toBe('#ffffff');
    });

    it('returns object with back url and audio properties', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.urlBk).toBe('');
      expect(card.audioBk).toBe('');
    });

    it('returns object with correct property as 0', () => {
      const card = $exeDevice.getCardDefault();
      expect(card.correct).toBe(0);
    });

    it('returns a new object each time', () => {
      const c1 = $exeDevice.getCardDefault();
      const c2 = $exeDevice.getCardDefault();
      expect(c1).not.toBe(c2);
    });
  });

  describe('placeImageWindows', () => {
    // Helper to create a mock image with real DOM parent dimensions
    const createMockImage = (parentWidth, parentHeight) => {
      const parent = document.createElement('div');
      parent.style.width = `${parentWidth}px`;
      parent.style.height = `${parentHeight}px`;
      Object.defineProperty(parent, 'offsetWidth', {
        value: parentWidth,
        configurable: true,
      });
      Object.defineProperty(parent, 'offsetHeight', {
        value: parentHeight,
        configurable: true,
      });
      const img = document.createElement('img');
      parent.appendChild(img);
      document.body.appendChild(parent);
      return {
        mockImage: img,
        cleanup: () => {
          parent.remove();
        },
      };
    };

    it('calculates dimensions for landscape image in square container', () => {
      const { mockImage, cleanup } = createMockImage(200, 200);

      const result = $exeDevice.placeImageWindows(mockImage, 400, 300);

      expect(result.w).toBe(200);
      expect(result.h).toBe(150);
      expect(result.x).toBe(0);
      expect(result.y).toBe(25);

      cleanup();
    });

    it('calculates dimensions for portrait image in square container', () => {
      const { mockImage, cleanup } = createMockImage(200, 200);

      const result = $exeDevice.placeImageWindows(mockImage, 300, 400);

      expect(result.w).toBe(150);
      expect(result.h).toBe(200);
      expect(result.x).toBe(25);
      expect(result.y).toBe(0);

      cleanup();
    });

    it('returns object with required properties', () => {
      const { mockImage, cleanup } = createMockImage(100, 100);

      const result = $exeDevice.placeImageWindows(mockImage, 200, 200);

      expect(result).toHaveProperty('w');
      expect(result).toHaveProperty('h');
      expect(result).toHaveProperty('x');
      expect(result).toHaveProperty('y');

      cleanup();
    });
  });

  describe('i18n', () => {
    it('is defined', () => {
      expect($exeDevice.i18n).toBeDefined();
    });

    it('has name defined', () => {
      expect($exeDevice.i18n.name).toBeDefined();
    });
  });

  describe('cardsGame', () => {
    it('is defined as an empty array', () => {
      expect($exeDevice.cardsGame).toBeDefined();
      expect(Array.isArray($exeDevice.cardsGame)).toBe(true);
      expect($exeDevice.cardsGame.length).toBe(0);
    });
  });

  describe('showMessage', () => {
    it('exists as a function', () => {
      expect(typeof $exeDevice.showMessage).toBe('function');
    });
  });

  describe('validateData', () => {
    it('exists as a function', () => {
      expect(typeof $exeDevice.validateData).toBe('function');
    });
  });

  describe('createForm', () => {
    let originalExeLearning;
    let originalExeDevicesEdition;
    let container;

    beforeEach(() => {
      container = document.createElement('div');
      $exeDevice.ideviceBody = container;
      $exeDevice.idevicePath = '/test/';
      $exeDevice.ci18n = {};

      originalExeLearning = global.eXeLearning;
      originalExeDevicesEdition = global.$exeDevicesEdition;

      global.eXeLearning = {
        app: {
          project: { odeId: 'ode-id' },
        },
      };
      global.$exeDevicesEdition = {
        iDevice: {
          tabs: { init: vi.fn() },
          common: {
            getTextFieldset: vi.fn(() => '<div class="mock-after"></div>'),
            getIdeviceDescription: vi.fn(
              () =>
                '<p class="alert alert-info alert-dismissible fade show mb-3" role="alert">mock description<button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Hide"></button></p>',
            ),
          },
          gamification: {
            instructions: { getFieldset: vi.fn(() => '<div class="mock-instructions"></div>') },
            itinerary: {
              getTab: vi.fn(() => '<div class="mock-itinerary"></div>'),
              addEvents: vi.fn(),
            },
            scorm: {
              getTab: vi.fn(() => '<div class="mock-scorm"></div>'),
              init: vi.fn(),
            },
            common: { getLanguageTab: vi.fn(() => '<div class="mock-language"></div>') },
            share: {
              getTab: vi.fn(() => '<div class="mock-share"></div>'),
              getTabIA: vi.fn(() => '<div class="mock-share-ia"></div>'),
              addEvents: vi.fn(),
            },
            progressBar: {
              getContents: vi.fn(() => '<div class="mock-progress-bar"></div>'),
              setValues: vi.fn(),
              getValues: vi.fn(() => ({ evaluation: false, evaluationID: '' })),
              addEvents: vi.fn(),
            },
            passScore: {
              getContents: vi.fn(() => '<div class="mock-pass-score"></div>'),
              setValues: vi.fn(),
              getValues: vi.fn(() => ({ passScoreMode: 'global', passScoreCustom: 5 })),
              addEvents: vi.fn(),
            },
          },
        },
      };
      $exeDevice.enableForm = vi.fn();
    });

    afterEach(() => {
      global.eXeLearning = originalExeLearning;
      global.$exeDevicesEdition = originalExeDevicesEdition;
    });

    it('hands its asset path to the Grading tab, which renders the report', () => {
      // The iDevice used to render the progress report itself. The tab does it
      // now, and it needs this path for the report's help icon -- so what this
      // iDevice still owns is passing it along.
      $exeDevice.createForm();
      const scorm = global.$exeDevicesEdition.iDevice.gamification.scorm;
      expect(scorm.getTab).toHaveBeenCalledWith('/test/');
      expect(container.querySelector('.mock-scorm')).not.toBeNull();
    });
  });

  describe('addEvents', () => {
    let originalExeDevicesEdition;

    beforeEach(() => {
      originalExeDevicesEdition = global.$exeDevicesEdition;
      global.$exeDevicesEdition = {
        iDevice: {
          gamification: {
            itinerary: { addEvents: vi.fn() },
            share: { addEvents: vi.fn() },
            progressBar: { addEvents: vi.fn() },
            passScore: { addEvents: vi.fn() },
          },
        },
      };
    });

    afterEach(() => {
      // Close the edition, so the handlers addEvents() delegated on document
      // do not leak into the next test.
      $exeDevice.$lifecycle.destroy();
      global.$exeDevicesEdition = originalExeDevicesEdition;
    });

    it('registers shared progress bar events', () => {
      $exeDevice.addEvents();
      expect(
        global.$exeDevicesEdition.iDevice.gamification.progressBar.addEvents,
      ).toHaveBeenCalledTimes(1);
    });

    it('hands Create with AI the reader that does not decode its lines', () => {
      $exeDevice.addEvents();
      expect(global.$exeDevicesEdition.iDevice.gamification.share.addEvents).toHaveBeenCalledWith(
        0,
        $exeDevice.insertGeneratedCards,
      );
    });
  });

  // The editor truncates its numeric fields on keyup. Capping them at one digit
  // made ordinary values impossible to enter: the second keystroke was dropped,
  // so an author aiming for 10 silently ended up with 1.
  describe('numeric field limits', () => {
    let previousItinerary;

    beforeEach(() => {
      previousItinerary = $exeDevicesEdition.iDevice.gamification.itinerary;
      // addEvents wires the whole editor. The itinerary component lives outside
      // this iDevice's source, so it is stubbed rather than exercised here.
      $exeDevicesEdition.iDevice.gamification.itinerary = {
        addEvents: () => {},
        getTab: () => '',
        init: () => {},
        setValues: () => {},
      };
      document.body.innerHTML = `
        <script></script>
        <form id="gameQEIdeviceForm">
          <input id="flipcardsETime" />
        </form>`;
      $exeDevice.addEvents();
    });

    afterEach(() => {
      $exeDevice.$lifecycle.destroy();
      $exeDevicesEdition.iDevice.gamification.itinerary = previousItinerary;
      document.body.innerHTML = '';
    });

    it('keeps a 2-digit time', () => {
      $('#flipcardsETime').val('45').trigger('keyup');

      expect($('#flipcardsETime').val()).toBe('45');
    });

    it('truncates the time beyond 2 digits and drops non-digits', () => {
      $('#flipcardsETime').val('1a234').trigger('keyup');

      expect($('#flipcardsETime').val()).toBe('12');
    });
  });

    /**
     * The pass-score control is a shared block in common_edition.js, exercised
     * by its own tests. What is specific to this iDevice -- and what silently
     * breaks if someone edits the form -- is the wiring: all four call sites
     * have to be present, and the two saved fields have to reach the stored
     * data. Reading the source is how that is checked without standing up the
     * whole edition form.
     */
    describe('pass score wiring', () => {
        let source;

        beforeEach(() => {
            source = readFileSync(join(__dirname, 'flipcards.js'), 'utf-8');
        });

        it('delegates the evaluation controls to the shared tab', () => {
            // The pass score and the progress report used to be rendered here,
            // loose in the general options. They now live in the Grading tab,
            // so rendering them again would show each control twice.
            expect(source).not.toContain('passScore.getContents(');
            expect(source).not.toContain('progressBar.getContents(');
            expect(source).toContain('gamification.scorm.getTab(');
        });

        it('restores the control when the iDevice is reopened', () => {
            expect(source).toContain('gamification.passScore.setValues(');
            expect(source).toContain('passScoreMode: game.passScoreMode');
            expect(source).toContain('passScoreCustom: game.passScoreCustom');
        });

        it('saves the mode and the customised mark, and nothing else', () => {
            expect(source).toContain('gamification.passScore.getValues()');
            expect(source).toContain('passScoreMode: passScore.passScoreMode');
            expect(source).toContain('passScoreCustom: passScore.passScoreCustom');
            // The project value is never copied into the iDevice: it is read
            // live, so an iDevice on the global mode follows the project.
            expect(source).not.toContain('passScoreGlobal');
        });

        it('wires the radio and input handlers', () => {
            expect(source).toContain('gamification.passScore.addEvents()');
        });
    });

  describe('edition lifecycle', () => {
    let savedGamification;
    let savedMedia;

    beforeEach(() => {
      savedGamification = global.$exeDevicesEdition.iDevice.gamification;
      global.$exeDevicesEdition.iDevice.gamification = {
        ...savedGamification,
        progressBar: { addEvents: vi.fn() },
        itinerary: { addEvents: vi.fn() },
        share: { addEvents: vi.fn(), downloadBlob: vi.fn(() => true) },
        helpers: { stopSound: vi.fn(), playSound: vi.fn() },
      };
      savedMedia = global.$exeDevices.iDevice.gamification.media;
      global.$exeDevices.iDevice.gamification.media = {
        extractURLGD: (url) => url,
      };

      document.body.innerHTML = `
        <div id="flipcardsIdeviceForm">
          <span class="toggle-item" role="switch">
            <input id="tgl" class="toggle-input" type="checkbox" data-target="#tgt">
          </span>
          <div id="tgt"></div>
          <input id="eXeGameImportGame" type="file">
        </div>
      `;

      $exeDevice.addEvents();
    });

    afterEach(() => {
      // Close the edition the test opened, so its document handlers cannot
      // leak into the next one.
      $exeDevice.$lifecycle.destroy();
      document.body.innerHTML = '';
      global.$exeDevicesEdition.iDevice.gamification = savedGamification;
      global.$exeDevices.iDevice.gamification.media = savedMedia;
    });

    describe('delegated .toggle-input handler on document', () => {
      it('reacts to a change while the edition is open', () => {
        $('#tgl').prop('checked', true).trigger('change');

        expect($('.toggle-item').attr('aria-checked')).toBe('true');
        expect($('#tgt').css('display')).toBe('flex');
      });

      it('stops reacting once the edition is closed', () => {
        $('#tgl').prop('checked', true).trigger('change');
        expect($('.toggle-item').attr('aria-checked')).toBe('true');

        $exeDevice.$lifecycle.destroy();
        $('.toggle-item').attr('aria-checked', 'stale');
        $('#tgl').prop('checked', false).trigger('change');

        expect($('.toggle-item').attr('aria-checked')).toBe('stale');
      });

      it('leaves unrelated document handlers registered', () => {
        const unrelated = vi.fn();
        $(document).on('change.flipcardsUnrelated', '.toggle-input', unrelated);

        $exeDevice.$lifecycle.destroy();
        $('#tgl').trigger('change');

        expect(unrelated).toHaveBeenCalledTimes(1);
        $(document).off('change.flipcardsUnrelated');
      });
    });

    describe('import FileReader', () => {
      /**
       * Drive the file input the way a user picking a file does, and hand back
       * the FileReader the edition created for it.
       *
       * @returns {FileReader}
       */
      function pickFile() {
        const readers = [];
        const RealFileReader = global.FileReader;
        class TrackedFileReader extends RealFileReader {
          constructor() {
            super();
            readers.push(this);
          }
        }
        global.FileReader = TrackedFileReader;
        try {
          const input = document.getElementById('eXeGameImportGame');
          Object.defineProperty(input, 'files', {
            configurable: true,
            value: [new File(['card'], 'game.txt', { type: 'text/plain' })],
          });
          $(input).trigger('change');
        } finally {
          global.FileReader = RealFileReader;
        }
        return readers[0];
      }

      it('aborts a read that is still in flight when the edition closes', () => {
        const reader = pickFile();
        expect(reader).toBeDefined();
        const abort = vi.spyOn(reader, 'abort');

        expect(reader.readyState).toBe(1);
        $exeDevice.$lifecycle.destroy();

        expect(abort).toHaveBeenCalledTimes(1);
        abort.mockRestore();
      });

      it('discards a load that resolves after the edition closed', () => {
        const reader = pickFile();
        const importGame = vi.fn();
        $exeDevice.importGame = importGame;

        $exeDevice.$lifecycle.destroy();
        reader.onload({ target: { result: 'card' } });

        expect(importGame).not.toHaveBeenCalled();
      });

      it('imports a load that resolves while the edition is open', () => {
        const reader = pickFile();
        const importGame = vi.fn();
        $exeDevice.importGame = importGame;

        reader.onload({ target: { result: 'card' } });

        expect(importGame).toHaveBeenCalledWith('card', 'text/plain');
      });
    });

    describe('preview audio', () => {
      it('stops playback and releases the stream when the edition closes', () => {
        $exeDevice.playSound('files/beep.mp3');
        const player = $exeDevice.playerAudio;
        const pause = vi.spyOn(player, 'pause');

        $exeDevice.$lifecycle.destroy();

        expect(pause).toHaveBeenCalledTimes(1);
        expect(player.hasAttribute('src')).toBe(false);
        pause.mockRestore();
      });

      it('plays on canplaythrough while open, and stays silent afterwards', () => {
        $exeDevice.playSound('files/beep.mp3');
        const player = $exeDevice.playerAudio;
        const play = vi.spyOn(player, 'play').mockReturnValue(undefined);

        player.dispatchEvent(new Event('canplaythrough'));
        expect(play).toHaveBeenCalledTimes(1);

        $exeDevice.$lifecycle.destroy();
        player.dispatchEvent(new Event('canplaythrough'));

        expect(play).toHaveBeenCalledTimes(1);
        play.mockRestore();
      });
    });
  });
});

describe('flipcards minimum score text', () => {
  it('offers the notice of the minimum score among the custom texts', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'flipcards.js'));
    device.refreshTranslations();

    expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
  });
});
