/**
 * Unit tests for crossword iDevice
 *
 * Tests pure functions that don't depend on DOM manipulation:
 * - getCuestionDefault: Default question structure
 * - escapeHtml: HTML escaping
 * - validTime: Time format validation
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

describe('crossword iDevice', () => {
  let $exeDevice;

  beforeEach(() => {
    // Reset $exeDevice before loading
    global.$exeDevice = undefined;

    // Read and execute the iDevice file
    const filePath = join(__dirname, 'crossword.js');
    const code = readFileSync(filePath, 'utf-8');

    // Load iDevice and get reference
    $exeDevice = loadIdevice(code);
  });

  describe('getCuestionDefault', () => {
    it('returns a default question object with correct structure', () => {
      const defaultQuestion = $exeDevice.getCuestionDefault();

      expect(defaultQuestion).toEqual({
        word: '',
        definition: '',
        url: '',
        audio: '',
        x: 0,
        y: 0,
        author: '',
        alt: '',
      });
    });

    it('returns a new object each time', () => {
      const q1 = $exeDevice.getCuestionDefault();
      const q2 = $exeDevice.getCuestionDefault();

      expect(q1).not.toBe(q2);
      q1.word = 'modified';
      expect(q2.word).toBe('');
    });

    it('has word property as empty string', () => {
      const defaultQuestion = $exeDevice.getCuestionDefault();
      expect(defaultQuestion.word).toBe('');
    });

    it('has definition property as empty string', () => {
      const defaultQuestion = $exeDevice.getCuestionDefault();
      expect(defaultQuestion.definition).toBe('');
    });

    it('has coordinates initialized to 0', () => {
      const defaultQuestion = $exeDevice.getCuestionDefault();
      expect(defaultQuestion.x).toBe(0);
      expect(defaultQuestion.y).toBe(0);
    });
  });

  describe('escapeHtml', () => {
    it('escapes ampersand', () => {
      expect($exeDevice.escapeHtml('&')).toBe('&amp;');
      expect($exeDevice.escapeHtml('a & b')).toBe('a &amp; b');
    });

    it('escapes less than', () => {
      expect($exeDevice.escapeHtml('<')).toBe('&lt;');
      expect($exeDevice.escapeHtml('<div>')).toBe('&lt;div&gt;');
    });

    it('escapes greater than', () => {
      expect($exeDevice.escapeHtml('>')).toBe('&gt;');
    });

    it('escapes double quotes', () => {
      expect($exeDevice.escapeHtml('"')).toBe('&quot;');
      expect($exeDevice.escapeHtml('say "hello"')).toBe('say &quot;hello&quot;');
    });

    it('escapes single quotes', () => {
      expect($exeDevice.escapeHtml("'")).toBe('&#39;');
      expect($exeDevice.escapeHtml("it's")).toBe('it&#39;s');
    });

    it('escapes multiple characters', () => {
      expect($exeDevice.escapeHtml('<script>alert("XSS")</script>')).toBe(
        '&lt;script&gt;alert(&quot;XSS&quot;)&lt;/script&gt;'
      );
    });

    it('handles empty string', () => {
      expect($exeDevice.escapeHtml('')).toBe('');
    });

    it('handles string with no special characters', () => {
      expect($exeDevice.escapeHtml('Hello World')).toBe('Hello World');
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
      expect($exeDevice.validTime('25:00:00')).toBe(false);
    });

    it('returns false for invalid minutes', () => {
      expect($exeDevice.validTime('12:60:00')).toBe(false);
      expect($exeDevice.validTime('12:99:00')).toBe(false);
    });

    it('returns false for invalid seconds', () => {
      expect($exeDevice.validTime('12:30:60')).toBe(false);
      expect($exeDevice.validTime('12:30:99')).toBe(false);
    });

    it('returns false for wrong length', () => {
      expect($exeDevice.validTime('12:30')).toBe(false);
      expect($exeDevice.validTime('')).toBe(false);
    });
  });

  describe('i18n', () => {
    it('has category and name defined', () => {
      expect($exeDevice.i18n).toBeDefined();
      expect($exeDevice.i18n.category).toBeDefined();
      expect($exeDevice.i18n.name).toBeDefined();
    });
  });

  describe('classIdevice', () => {
    it('has correct class identifier', () => {
      expect($exeDevice.classIdevice).toBe('crossword');
    });
  });

  describe('edition lifecycle', () => {
    let originalItinerary;
    let originalMedia;

    beforeEach(() => {
      document.body.innerHTML = `
        <div id="crosswordForm">
          <span class="toggle-item" role="switch">
            <input id="tgl" class="toggle-input" type="checkbox" data-target="#tgt">
          </span>
          <div id="tgt"></div>
          <input id="eXeGameImportGame" type="file">
        </div>
      `;
      originalItinerary = global.$exeDevicesEdition.iDevice.gamification.itinerary;
      global.$exeDevicesEdition.iDevice.gamification.itinerary = { addEvents: vi.fn() };
      originalMedia = global.$exeDevices.iDevice.gamification.media;
      global.$exeDevices.iDevice.gamification.media = { extractURLGD: url => url };
      global.$exeDevicesEdition.iDevice.gamification.helpers.stopSound = vi.fn();
      $exeDevice.addEvents();
    });

    afterEach(() => {
      // Close the edition the test opened, so its document handlers cannot
      // leak into the next one — exactly what the workarea does on teardown.
      $exeDevice.$lifecycle.destroy();
      global.$exeDevicesEdition.iDevice.gamification.itinerary = originalItinerary;
      global.$exeDevices.iDevice.gamification.media = originalMedia;
      document.body.innerHTML = '';
    });

    describe('delegated .toggle-input handler on document', () => {
      it('reacts to a change while the edition is open', () => {
        const $input = $('#tgl');
        $input.prop('checked', true).trigger('change');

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
        $(document).on('change.crosswordUnrelated', '.toggle-input', unrelated);

        $exeDevice.$lifecycle.destroy();
        $('#tgl').trigger('change');

        expect(unrelated).toHaveBeenCalledTimes(1);
        $(document).off('change.crosswordUnrelated');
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
            value: [new File(['word|clue'], 'game.txt', { type: 'text/plain' })],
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
        reader.onload({ target: { result: 'word|clue' } });

        expect(importGame).not.toHaveBeenCalled();
      });

      it('imports a load that resolves while the edition is open', () => {
        const reader = pickFile();
        const importGame = vi.fn();
        $exeDevice.importGame = importGame;

        reader.onload({ target: { result: 'word|clue' } });

        expect(importGame).toHaveBeenCalledWith('word|clue', 'text/plain');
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
    });
  });
});

describe('default image edition/export dedup', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const editionDir = __dirname;
  const exportDir = path.join(editionDir, '..', 'export');

  it('ships the default image only in export/ (edition previews the export copy)', () => {
    expect(fs.existsSync(path.join(exportDir, 'ccgmbackground.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(editionDir, 'ccgmbackground.jpg'))).toBe(false);
  });

  it('routes every edition reference to the export copy', () => {
    const source = fs.readFileSync(path.join(editionDir, 'crossword.js'), 'utf-8');
    const refs = source.split('ccgmbackground.jpg').length - 1;
    const routed = source.split("replace(/\\/edition\\/?$/, '/export/')").length - 1;
    expect(refs).toBeGreaterThan(0);
    expect(routed).toBeGreaterThan(0);
    // No unrouted direct reference may sneak back in.
    expect(source).not.toContain("path + 'ccgmbackground.jpg'");
    expect(source).not.toContain('${path}ccgmbackground.jpg');
    expect(source).not.toContain('${$exeDevice.idevicePath}ccgmbackground.jpg');
  });

  /**
   * The pass-score control is a shared block in common_edition.js, exercised by
   * its own tests. What is specific to this iDevice -- and what silently breaks
   * if someone edits the form -- is the wiring: all four call sites have to be
   * present, and the two saved fields have to reach the stored data. Reading
   * the source is how that is checked without standing up the whole edition
   * form.
   */
  describe('pass score wiring', () => {
      let source;

      beforeEach(() => {
          source = readFileSync(join(__dirname, 'crossword.js'), 'utf-8');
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
});

describe('crossword minimum score text', () => {
  it('offers the notice of the minimum score among the custom texts', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'crossword.js'));
    device.refreshTranslations();

    expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
  });
});

describe('crossword Moodle import', () => {
  it('writes the definition for its HTML field and keeps the word as text', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'crossword.js'));
    const addWords = vi.spyOn(device, 'addWords').mockImplementation(() => {});
    device.importCuestionaryXML(`<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <question type="shortanswer">
    <questiontext format="html"><text>What does &amp;lt;p&amp;gt; start?</text></questiontext>
    <answer fraction="100"><text>paragraph</text></answer>
  </question>
</quiz>`);
    const [[words]] = addWords.mock.calls;

    // Shown as HTML, the definition reads as written: "<p>", not a paragraph.
    expect(words).toEqual([{ word: 'paragraph', definition: 'What does &lt;p> start?' }]);
  });

  it('keeps a word whose element is read as text canonical for the runtime to escape', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'crossword.js'));
    const addWords = vi.spyOn(device, 'addWords').mockImplementation(() => {});
    device.importCuestionaryXML(`<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <question type="shortanswer">
    <questiontext format="html"><text>A tag</text></questiontext>
    <answer fraction="100"><text>&lt;style&gt;&lt;img src=x onerror=alert(1)&gt;&lt;/style&gt;</text></answer>
  </question>
</quiz>`);
    const [[words]] = addWords.mock.calls;

    // The grid consumes plain text; the definitions list escapes at its HTML sink.
    expect(words[0].word).toBe('<img src=x onerror=alert(1)>');
  });

  it('keeps a Moodle answer canonical when it contains a markup character', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'crossword.js'));
    const addWords = vi.spyOn(device, 'addWords').mockImplementation(() => {});
    device.importCuestionaryXML(`<quiz><question type="shortanswer">
      <questiontext><text>Less than</text></questiontext>
      <answer fraction="100"><text>A&amp;lt;B</text></answer>
    </question></quiz>`);
    expect(addWords.mock.calls[0][0][0].word).toBe('A<B');
  });

  it('keeps the "<" of a formula in the definition', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'crossword.js'));
    const addWords = vi.spyOn(device, 'addWords').mockImplementation(() => {});
    device.importCuestionaryXML(String.raw`<quiz><question type="shortanswer">
      <questiontext format="html"><text>&lt;p&gt;When is \(x&lt;y\) true?&lt;/p&gt;</text></questiontext>
      <answer fraction="100"><text>ORDER</text></answer>
    </question></quiz>`);

    expect(addWords.mock.calls[0][0]).toEqual([{ word: 'ORDER', definition: String.raw`When is \(x&lt;y\) true?` }]);
  });
});

describe('crossword text and glossary imports', () => {
  const handler = '<img src="x" onerror="window.ran = true">';
  let device;
  let added;

  beforeEach(() => {
    global.$exeDevice = undefined;
    device = global.loadIdevice(join(__dirname, 'crossword.js'));
    added = [];
    vi.spyOn(device, 'addWords').mockImplementation(words => added.push(...words));
  });

  afterEach(() => {
    delete window.SanitizeHtml;
  });

  it('sanitizes the definition of a line, from a file or from Create with AI, and keeps the word as text', () => {
    window.SanitizeHtml = { sanitizeImportedHtml: vi.fn(html => `sanitized:${html}`) };

    device.insertWords([`WATER#H<sub>2</sub>O${handler}`, 'R&D#Research']);

    expect(added[0].definition).toBe(`sanitized:H<sub>2</sub>O${handler}`);
    expect(added[0].word).toBe('WATER');
    expect(added[1]).toMatchObject({ word: 'R&D', definition: 'Research' });
  });

  it('writes the word and definition of a glossary entry as text, an unclosed tag included', () => {
    device.importGlosary(`<?xml version="1.0" encoding="UTF-8"?>
<GLOSSARY><INFO><ENTRIES><ENTRY>
  <CONCEPT>WATER</CONCEPT>
  <DEFINITION>&lt;p&gt;H&lt;sub&gt;2&lt;/sub&gt;O &amp;lt;b&amp;gt; &lt;img src=x onerror=alert(1)</DEFINITION>
</ENTRY></ENTRIES></INFO></GLOSSARY>`);

    expect(added[0].word).toBe('WATER');
    expect(added[0].definition.startsWith('H2O &lt;b> ')).toBe(true);
    // happy-dom keeps the attributes of the unclosed tag as text; a browser drops them. Neither opens a tag.
    expect(added[0].definition).not.toMatch(/<[A-Za-z/!?]/);
  });

  it('keeps TXT and glossary words canonical without counting entity encoding as letters', () => {
    device.insertWords(['A&lt;B#Less than', 'A&amp;lt;B#Literal reference']);
    device.importGlosary(`<GLOSSARY><INFO><ENTRIES><ENTRY>
      <CONCEPT>A&amp;lt;B</CONCEPT><DEFINITION>Less than</DEFINITION>
    </ENTRY></ENTRIES></INFO></GLOSSARY>`);
    expect(added.map(item => item.word)).toEqual(['A<B', 'A&lt;B', 'A<B']);
  });

  it('keeps a "<" that opens no tag in a word from any import', () => {
    device.insertWords(['a<b#Less than']);
    device.importGlosary(`<GLOSSARY><INFO><ENTRIES><ENTRY>
      <CONCEPT>c&lt;d</CONCEPT><DEFINITION>Less than</DEFINITION>
    </ENTRY></ENTRIES></INFO></GLOSSARY>`);
    device.importCuestionaryXML(`<quiz><question type="shortanswer">
      <questiontext><text>Less than</text></questiontext>
      <answer fraction="100"><text>e&lt;f</text></answer>
    </question></quiz>`);
    expect(added.map(item => item.word)).toEqual(['a<b', 'c<d', 'e<f']);
  });

  it.each([
    [String.raw`When is \(x<y\) true?`, String.raw`When is \(x<y\) true?`],
    [String.raw`When is \(x<y\land y>0\) true?`, String.raw`When is \(x<y\land y>0\) true?`],
    [String.raw`\[a<b\] and $$c<d$$`, String.raw`\[a<b\] and $$c<d$$`],
    [String.raw`<b>Given</b> \(x&lt;y\) after`, String.raw`Given \(x<y\) after`],
  ])('keeps the TeX of a glossary definition and writes it as text: %s', (definition, expectedText) => {
    // happy-dom misreads CDATA; use Moodle's equivalent XML-escaped form here.
    const xmlText = definition.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    device.importGlosary(`<GLOSSARY><INFO><ENTRIES><ENTRY>
      <CONCEPT>WATER</CONCEPT><DEFINITION>${xmlText}</DEFINITION>
    </ENTRY></ENTRIES></INFO></GLOSSARY>`);
    const template = document.createElement('template');
    template.innerHTML = added[0].definition;

    expect(template.content.textContent).toBe(expectedText);
    expect(template.content.querySelector('*')).toBeNull();
  });
});

describe('crossword text file', () => {
  it('writes a "#" of a word or definition as &num; and reads it back', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'crossword.js'));
    const addWords = vi.spyOn(device, 'addWords').mockImplementation(() => {});
    const words = [
      { word: 'CSHARP', definition: String.raw`Uses C# and \(\#\)` },
      { word: 'C#', definition: 'A language' },
    ];
    const lines = device.getLinesQuestions(words);

    expect(lines).toEqual([String.raw`CSHARP#Uses C&num; and \(\&num;\)`, 'C&num;#A language']);

    device.insertWords(lines);
    const [[added]] = addWords.mock.calls;

    expect(added.map(({ word, definition }) => ({ word, definition }))).toEqual(words);
  });
});
