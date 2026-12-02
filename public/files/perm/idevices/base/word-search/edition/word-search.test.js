/**
 * Unit tests for the word-search iDevice editor.
 *
 * Cover numeric field limits on keyup, and the edition lifecycle teardown of
 * clue-audio preview and game-import file readers.
 */

/* eslint-disable no-undef */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('word-search iDevice edition', () => {
  let $exeDevice;
  let previousItinerary;

  beforeEach(() => {
    global.$exeDevice = undefined;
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
            <input id="sopaETime" />
      </form>`;
    $exeDevice = global.loadIdevice(join(__dirname, 'word-search.js'));
    $exeDevice.addEvents();
  });

  afterEach(() => {
    $exeDevicesEdition.iDevice.gamification.itinerary = previousItinerary;
    document.body.innerHTML = '';
  });

  describe('numeric field limits', () => {
    it('keeps a 2-digit time', () => {
      $('#sopaETime').val('45').trigger('keyup');

      expect($('#sopaETime').val()).toBe('45');
    });

    it('truncates the time beyond 2 digits and drops non-digits', () => {
      $('#sopaETime').val('1a234').trigger('keyup');

      expect($('#sopaETime').val()).toBe('12');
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
            source = readFileSync(join(__dirname, 'word-search.js'), 'utf-8');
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

/**
 * Audio double with a real event target, so `canplaythrough` can be dispatched
 * the way the platform would.
 */
function createFakeAudioClass() {
    return class FakeAudio extends EventTarget {
        constructor(src) {
            super();
            FakeAudio.instances.push(this);
            this.src = src;
            this.pause = vi.fn();
            this.load = vi.fn();
            this.play = vi.fn();
        }

        removeAttribute() {
            this.src = '';
        }
    };
}

/** FileReader double that fires only when a test says so. */
class FakeFileReader {
    constructor() {
        FakeFileReader.instances.push(this);
        this.readyState = 0;
        this.onload = null;
        this.abort = vi.fn(() => {
            this.readyState = 2;
        });
    }

    readAsText() {
        this.readyState = 1;
    }

    fire(result) {
        this.readyState = 2;
        if (this.onload) this.onload({ target: { result } });
    }
}
FakeFileReader.instances = [];

describe('word-search iDevice edition lifecycle', () => {
    let $exeDevice;
    let FakeAudio;
    let originalAudio;
    let originalFileReader;
    let originalMedia;
    let originalItinerary;

    beforeEach(() => {
        FakeAudio = createFakeAudioClass();
        FakeAudio.instances = [];
        FakeFileReader.instances = [];

        originalAudio = global.Audio;
        originalFileReader = global.FileReader;
        originalMedia = $exeDevices.iDevice.gamification.media;
        originalItinerary = $exeDevicesEdition.iDevice.gamification.itinerary;

        global.Audio = FakeAudio;
        window.Audio = FakeAudio;
        global.FileReader = FakeFileReader;
        window.FileReader = FakeFileReader;
        $exeDevices.iDevice.gamification.media = { extractURLGD: u => u };
        $exeDevicesEdition.iDevice.gamification.itinerary = { addEvents: vi.fn() };

        global.$exeDevice = undefined;
        $exeDevice = global.loadIdevice(join(__dirname, 'word-search.js'));
    });

    afterEach(() => {
        if ($exeDevice && $exeDevice.$lifecycle) $exeDevice.$lifecycle.destroy();
        global.Audio = originalAudio;
        window.Audio = originalAudio;
        global.FileReader = originalFileReader;
        window.FileReader = originalFileReader;
        $exeDevices.iDevice.gamification.media = originalMedia;
        $exeDevicesEdition.iDevice.gamification.itinerary = originalItinerary;
    });

    describe('audio preview', () => {
        it('plays the clip once it can play through while the edition is open', () => {
            $exeDevice.playSound('clue.mp3');
            const audio = FakeAudio.instances[0];

            audio.dispatchEvent(new Event('canplaythrough'));

            expect(audio.play).toHaveBeenCalledTimes(1);
        });

        it('stops the clip when the edition closes', () => {
            $exeDevice.playSound('clue.mp3');
            const audio = FakeAudio.instances[0];

            $exeDevice.$lifecycle.destroy();

            expect(audio.pause).toHaveBeenCalledTimes(1);
            expect(audio.load).toHaveBeenCalledTimes(1);
            expect(audio.src).toBe('');
        });

        it('never starts a clip that finished buffering after the edition closed', () => {
            $exeDevice.playSound('clue.mp3');
            const audio = FakeAudio.instances[0];

            $exeDevice.$lifecycle.destroy();
            audio.dispatchEvent(new Event('canplaythrough'));

            expect(audio.play).not.toHaveBeenCalled();
        });

        it('never plays through the iDevice that replaced this one', () => {
            const first = $exeDevice;
            first.playSound('clue.mp3');
            const audio = FakeAudio.instances[0];
            first.$lifecycle.destroy();

            const secondAudio = { play: vi.fn() };
            global.$exeDevice = { playerAudio: secondAudio };
            audio.dispatchEvent(new Event('canplaythrough'));

            expect(secondAudio.play).not.toHaveBeenCalled();
            global.$exeDevice = first;
        });
    });

    describe('game import', () => {
        const selectFile = () => {
            const input = document.getElementById('eXeGameImportGame');
            Object.defineProperty(input, 'files', {
                value: [{ name: 'game.txt', type: 'text/plain' }],
                configurable: true,
            });
            $(input).trigger('change');
        };

        beforeEach(() => {
            ['eXeGameImportGame', 'eXeGameExportQuestions', 'eXeGameExportImport'].forEach(id => {
                const input = document.createElement('input');
                input.type = 'file';
                input.id = id;
                document.body.appendChild(input);
            });
            $exeDevice.questionsGame = [];
            $exeDevice.addEvents();
        });

        it('imports the game while the edition is open', () => {
            const importGame = vi.spyOn($exeDevice, 'importGame').mockImplementation(() => {});

            selectFile();
            FakeFileReader.instances[0].fire('word list');

            expect(importGame).toHaveBeenCalledWith('word list', 'text/plain');
            importGame.mockRestore();
        });

        it('aborts an in-flight read when the edition closes', () => {
            selectFile();
            const reader = FakeFileReader.instances[0];
            expect(reader.readyState).toBe(1);

            $exeDevice.$lifecycle.destroy();

            expect(reader.abort).toHaveBeenCalledTimes(1);
        });

        it('ignores a late read callback instead of importing into a closed edition', () => {
            const importGame = vi.spyOn($exeDevice, 'importGame').mockImplementation(() => {});

            selectFile();
            const reader = FakeFileReader.instances[0];
            $exeDevice.$lifecycle.destroy();
            reader.fire('word list');

            expect(importGame).not.toHaveBeenCalled();
            importGame.mockRestore();
        });

        it('never imports into the iDevice that replaced this one', () => {
            const first = $exeDevice;
            selectFile();
            const reader = FakeFileReader.instances[0];
            first.$lifecycle.destroy();

            const second = { importGame: vi.fn() };
            global.$exeDevice = second;
            reader.fire('word list');

            expect(second.importGame).not.toHaveBeenCalled();
            global.$exeDevice = first;
        });
    });
});

describe('word-search minimum score text', () => {
  it('offers the notice of the minimum score among the custom texts', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'word-search.js'));
    device.refreshTranslations();

    expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
  });
});

describe('word-search Moodle import', () => {
  it('writes the definition for its HTML field and keeps the word as text', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'word-search.js'));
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

  it('keeps the "<" of a formula in the definition', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'word-search.js'));
    const addWords = vi.spyOn(device, 'addWords').mockImplementation(() => {});
    device.importCuestionaryXML(String.raw`<quiz><question type="shortanswer">
      <questiontext format="html"><text>&lt;p&gt;When is \(x&lt;y\) true?&lt;/p&gt;</text></questiontext>
      <answer fraction="100"><text>ORDER</text></answer>
    </question></quiz>`);

    expect(addWords.mock.calls[0][0]).toEqual([{ word: 'ORDER', definition: String.raw`When is \(x&lt;y\) true?` }]);
  });
});

describe('word-search text and glossary imports', () => {
  const handler = '<img src="x" onerror="window.ran = true">';
  let device;
  let added;

  beforeEach(() => {
    global.$exeDevice = undefined;
    device = global.loadIdevice(join(__dirname, 'word-search.js'));
    added = [];
    vi.spyOn(device, 'addWords').mockImplementation(words => added.push(...words));
  });

  afterEach(() => {
    delete window.SanitizeHtml;
  });

  it('sanitizes the definition of a line, from a file or from Create with AI, and keeps the word as text', () => {
    window.SanitizeHtml = { sanitizeImportedHtml: vi.fn(html => `sanitized:${html}`) };

    device.insertWords([`WATER#H<sub>2</sub>O${handler}`, 'R&D#Research']);

    expect(added[0]).toMatchObject({ word: 'WATER', definition: `sanitized:H<sub>2</sub>O${handler}` });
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
    expect(added[0].definition).not.toMatch(/<[A-Za-z/!?]/);
  });

  it('keeps the words of lines and glossary entries as plain text, as typed ones', () => {
    device.insertWords(['A&lt;B#Less than', 'A&amp;lt;B#Literal reference']);
    device.importGlosary(`<GLOSSARY><INFO><ENTRIES><ENTRY>
      <CONCEPT>A&amp;lt;B</CONCEPT><DEFINITION>Less than</DEFINITION>
    </ENTRY></ENTRIES></INFO></GLOSSARY>`);

    // Their length is the length of the word, not of its escaped form.
    expect(added.map(item => item.word)).toEqual(['A<B', 'A&lt;B', 'A<B']);
  });

  it('writes a "#" of a word or definition as &num; in the text file and reads it back', () => {
    const words = [
      { word: 'CSHARP', definition: String.raw`Uses C# and \(\#\)` },
      { word: 'C#', definition: 'A language' },
    ];
    const lines = device.getLinesQuestions(words);

    expect(lines).toEqual([String.raw`CSHARP#Uses C&num; and \(\&num;\)`, 'C&num;#A language']);

    device.insertWords(lines);

    expect(added.map(({ word, definition }) => ({ word, definition }))).toEqual(words);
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
