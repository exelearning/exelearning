/**
 * Unit tests for the quick-questions iDevice editor.
 *
 * Cover numeric field limits on keyup, and the edition lifecycle teardown of
 * resources that outlive the form (YouTube players, polling clock, answer
 * sound, local video elements and game-import file readers).
 */

/* eslint-disable no-undef */
import { readFileSync } from 'fs';


import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('quick-questions iDevice edition', () => {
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
            <input id="quextETimeSilence" />
      </form>`;
    $exeDevice = global.loadIdevice(join(__dirname, 'quick-questions.js'));
    $exeDevice.addEvents();
  });

  afterEach(() => {
    $exeDevicesEdition.iDevice.gamification.itinerary = previousItinerary;
    document.body.innerHTML = '';
  });

  describe('numeric field limits', () => {
    it('keeps a 3-digit silence time', () => {
      $('#quextETimeSilence').val('120').trigger('keyup');

      expect($('#quextETimeSilence').val()).toBe('120');
    });

    it('truncates the silence time beyond 3 digits and drops non-digits', () => {
      $('#quextETimeSilence').val('1a2345').trigger('keyup');

      expect($('#quextETimeSilence').val()).toBe('123');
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
            source = readFileSync(join(__dirname, 'quick-questions.js'), 'utf-8');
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

function buildForm() {
    document.body.innerHTML = `
        <div id="gameQEIdeviceForm">
            <div id="eXeGameExportImport">
                <p class="exe-field-instructions"></p>
                <input id="eXeGameImportGame" type="file" />
                <a href="#" id="eXeGameExportQuestions"></a>
            </div>
            <input id="quextEURLYoutube" type="text" value="" />
            <input id="quextEInitVideo" type="text" value="00:00:00" />
            <input id="quextEEndVideo" type="text" value="00:00:00" />
            <input id="quextESilenceVideo" type="text" value="00:00:00" />
            <input id="quextETimeSilence" type="text" value="0" />
            <input id="quextEScoreQuestion" type="text" value="1" />
            <input id="quextENumberQuestion" type="text" value="1" />
            <input id="quextEAlt" type="text" value="" />
            <video id="quextEVideoLocal"></video>
            <video id="quextEVILocal"></video>
        </div>`;
}

describe('quick-questions edition: lifecycle teardown (#2293)', () => {
    let $exeDevice;
    let players;
    let originalYT;
    let originalReady;
    let scriptTag;

    function fakeYouTubeApi() {
        players = [];
        global.YT = {
            Player: function (id, options) {
                this.id = id;
                this.options = options || {};
                this.destroy = vi.fn();
                players.push(this);
            },
        };
    }

    beforeEach(() => {
        vi.useFakeTimers();
        global.$exeDevice = undefined;
        buildForm();
        // loadYoutubeApi inserts its tag before the first script of the page.
        scriptTag = document.createElement('script');
        document.head.appendChild(scriptTag);
        originalYT = global.YT;
        originalReady = window.onYouTubeIframeAPIReady;
        global.$exeDevices.iDevice.gamification.media = {
            getIDYoutube: vi.fn(() => false),
            getURLVideoMediaTeca: vi.fn(() => false),
            extractURLGD: vi.fn(url => url),
        };
        global.$exeDevicesEdition.iDevice.gamification.itinerary = {
            getTab: vi.fn(() => ''),
            addEvents: vi.fn(),
            getValues: vi.fn(() => ({})),
            setValues: vi.fn(),
        };
        $exeDevice = global.loadIdevice(join(__dirname, 'quick-questions.js'));
    });

    afterEach(() => {
        if ($exeDevice && $exeDevice.$lifecycle) {
            $exeDevice.$lifecycle.destroy();
        }
        global.YT = originalYT;
        window.onYouTubeIframeAPIReady = originalReady;
        scriptTag.remove();
        global.$exeDevice = undefined;
        document.body.innerHTML = '';
        vi.useRealTimers();
    });

    describe('video clock', () => {
        it('stops ticking once the edition closes', () => {
            const spy = vi.spyOn($exeDevice, 'updateTimerDisplay').mockImplementation(() => {});

            $exeDevice.clockVideo.start('remote');
            vi.advanceTimersByTime(2000);
            expect(spy).toHaveBeenCalledTimes(2);

            $exeDevice.$lifecycle.destroy();
            vi.advanceTimersByTime(5000);
            expect(spy).toHaveBeenCalledTimes(2);
        });

        it('never drives the iDevice opened after it', () => {
            const spy = vi.spyOn($exeDevice, 'updateTimerDisplayVILocal').mockImplementation(() => {});
            $exeDevice.clockVideo.start('localintro');

            const laterDevice = { updateTimerDisplayVILocal: vi.fn() };
            global.$exeDevice = laterDevice;
            vi.advanceTimersByTime(1000);

            expect(spy).toHaveBeenCalledTimes(1);
            expect(laterDevice.updateTimerDisplayVILocal).not.toHaveBeenCalled();
        });

        it('stop() leaves the clock cancellable more than once', () => {
            const spy = vi.spyOn($exeDevice, 'updateTimerDisplay').mockImplementation(() => {});
            $exeDevice.clockVideo.start('remote');
            $exeDevice.clockVideo.stop();
            $exeDevice.clockVideo.stop();

            vi.advanceTimersByTime(3000);
            expect(spy).not.toHaveBeenCalled();
        });
    });

    describe('YouTube players', () => {
        it('destroys both players created by loadPlayerYoutube', () => {
            fakeYouTubeApi();
            $exeDevice.loadPlayerYoutube();
            expect(players).toHaveLength(2);

            $exeDevice.$lifecycle.destroy();
            players.forEach(player => expect(player.destroy).toHaveBeenCalledTimes(1));
        });

        it('ignores a player event delivered after the edition closed', () => {
            fakeYouTubeApi();
            const spy = vi.spyOn($exeDevice, 'clickPlay').mockImplementation(() => {});
            $exeDevice.loadPlayerYoutube();
            const onReady = players[0].options.events.onReady;

            onReady();
            expect(spy).toHaveBeenCalledTimes(1);

            $exeDevice.$lifecycle.destroy();
            onReady();
            expect(spy).toHaveBeenCalledTimes(1);
        });

        it('restores the global API ready callback on teardown', () => {
            const previous = vi.fn();
            window.onYouTubeIframeAPIReady = previous;
            global.YT = undefined;

            $exeDevice.loadYoutubeApi();
            expect(window.onYouTubeIframeAPIReady).not.toBe(previous);

            $exeDevice.$lifecycle.destroy();
            expect(window.onYouTubeIframeAPIReady).toBe(previous);
            expect(previous).not.toHaveBeenCalled();
        });
    });

    describe('media elements', () => {
        it('stops the answer sound and drops its listener on teardown', () => {
            $exeDevice.playSound('sound.mp3');
            const audio = $exeDevice.playerAudio;
            const play = vi.spyOn(audio, 'play').mockImplementation(() => {});
            const pause = vi.spyOn(audio, 'pause');

            audio.dispatchEvent(new Event('canplaythrough'));
            expect(play).toHaveBeenCalledTimes(1);

            $exeDevice.$lifecycle.destroy();
            expect(pause).toHaveBeenCalledTimes(1);
            expect(audio.getAttribute('src')).toBeNull();
            audio.dispatchEvent(new Event('canplaythrough'));
            expect(play).toHaveBeenCalledTimes(1);
        });

        it('stops both local video players on teardown', () => {
            $exeDevice.questionsGame = [{}];
            $exeDevice.initQuestions();

            const local = document.getElementById('quextEVideoLocal');
            const intro = document.getElementById('quextEVILocal');
            local.setAttribute('src', 'question.mp4');
            intro.setAttribute('src', 'intro.mp4');
            const pauseLocal = vi.spyOn(local, 'pause');
            const pauseIntro = vi.spyOn(intro, 'pause');

            $exeDevice.$lifecycle.destroy();

            expect(pauseLocal).toHaveBeenCalledTimes(1);
            expect(pauseIntro).toHaveBeenCalledTimes(1);
            expect(local.getAttribute('src')).toBeNull();
            expect(intro.getAttribute('src')).toBeNull();
        });
    });

    describe('game import', () => {
        it('aborts an in-flight read and ignores its late result', () => {
            $exeDevice.addEvents();
            const importGame = vi.spyOn($exeDevice, 'importGame').mockImplementation(() => {});
            const input = document.getElementById('eXeGameImportGame');
            const file = new File(['question'], 'game.txt', {
                type: 'text/plain',
            });
            Object.defineProperty(input, 'files', {
                value: [file],
                configurable: true,
            });

            const readers = [];
            const realFileReader = global.FileReader;
            class FakeFileReader {
                constructor() {
                    this.readyState = 0;
                    this.onload = null;
                    this.aborted = false;
                    readers.push(this);
                }
                readAsText() {
                    this.readyState = 1;
                }
                abort() {
                    this.aborted = true;
                    this.readyState = 2;
                }
                fireLoad(result) {
                    this.readyState = 2;
                    this.onload({ target: { result } });
                }
            }
            global.FileReader = FakeFileReader;
            window.FileReader = FakeFileReader;

            try {
                $(input).trigger('change');
                readers[0].fireLoad('finished');
                expect(importGame).toHaveBeenCalledTimes(1);

                $(input).trigger('change');
                const pending = readers[1];
                $exeDevice.$lifecycle.destroy();

                expect(readers[0].aborted).toBe(false);
                expect(pending.aborted).toBe(true);
                pending.onload({ target: { result: 'late' } });
                expect(importGame).toHaveBeenCalledTimes(1);
            } finally {
                global.FileReader = realFileReader;
                window.FileReader = realFileReader;
            }
        });
    });

    describe('accessibility confirmation', () => {
        it('does not save a later iDevice when answered too late', () => {
            let confirmed;
            const originalConfirm = global.eXe.app.confirm;
            global.eXe.app.confirm = vi.fn((title, message, callback) => {
                confirmed = callback;
            });
            const saveButton = document.createElement('button');
            saveButton.className = 'button-save-idevice';
            const click = vi.spyOn(saveButton, 'click');
            document.body.appendChild(saveButton);

            try {
                $exeDevice.checkAltImage = true;
                $exeDevice.validateAlt();
                expect(typeof confirmed).toBe('function');

                $exeDevice.$lifecycle.destroy();
                confirmed();

                expect(click).not.toHaveBeenCalled();
                expect($exeDevice.checkAltImage).toBe(true);
            } finally {
                global.eXe.app.confirm = originalConfirm;
            }
        });
    });
});

describe('quick-questions minimum score text', () => {
  it('offers the notice of the minimum score among the custom texts', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'quick-questions.js'));
    device.refreshTranslations();

    expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
  });
});

describe('quick-questions edition: a rich-text question', () => {
  const helpers = () => global.$exeDevices.iDevice.gamification.helpers;
  const editionHelpers = () => global.$exeDevicesEdition.iDevice.gamification.helpers;
  let previousDecode;
  let previousStopSound;
  let setContent;

  beforeEach(() => {
    global.$exeDevice = undefined;
    buildForm();
    previousDecode = helpers().decodeStoredText;
    previousStopSound = editionHelpers().stopSound;
    editionHelpers().stopSound = vi.fn();
    // As common.js decodes it: this text is one escape() could have written.
    helpers().decodeStoredText = vi.fn((text) => unescape(text));
    setContent = vi.fn();
    vi.spyOn(global.tinyMCE, 'get').mockReturnValue({ setContent, getContent: () => '', hide: vi.fn(), show: vi.fn() });
  });

  afterEach(() => {
    helpers().decodeStoredText = previousDecode;
    editionHelpers().stopSound = previousStopSound;
    vi.restoreAllMocks();
    global.$exeDevice = undefined;
    document.body.innerHTML = '';
  });

  it('shows the text it was loaded with, already decoded, as it is', () => {
    const $exeDevice = global.loadIdevice(join(__dirname, 'quick-questions.js'));
    const question = $exeDevice.getCuestionDefault();
    question.type = 3;
    // Loading or importing decoded it once already; a second pass would turn %2F into "/".
    question.eText = 'wiki/AC%2FDC';
    $exeDevice.questionsGame = [question];

    $exeDevice.showQuestion(0);

    expect(setContent).toHaveBeenCalledWith('wiki/AC%2FDC');
    expect(question.eText).toBe('wiki/AC%2FDC');
  });
});

describe('quick-questions Moodle import', () => {
  it('writes the question and its options for their HTML fields', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'quick-questions.js'));
    const addQuestions = vi.spyOn(device, 'addQuestions').mockImplementation(() => {});
    device.importCuestionaryXML(`<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <question type="multichoice">
    <questiontext format="html"><text>What does &amp;lt;p&amp;gt; do?</text></questiontext>
    <answer fraction="100"><text>It starts a &amp;lt;p&amp;gt;</text></answer>
    <answer fraction="0"><text>Nothing</text></answer>
  </question>
</quiz>`);
    const [[[question]]] = addQuestions.mock.calls;

    // Shown as HTML, each reads as written: "<p>", not a paragraph.
    expect(question.quextion).toBe('What does &lt;p> do?');
    expect(question.options.slice(0, 2)).toEqual(['It starts a &lt;p>', 'Nothing']);
  });

  it('keeps the "<" of the formulas of the question and of its options', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'quick-questions.js'));
    const addQuestions = vi.spyOn(device, 'addQuestions').mockImplementation(() => {});
    device.importCuestionaryXML(String.raw`<quiz><question type="multichoice">
      <questiontext format="html"><text>&lt;p&gt;When is \(x&lt;y\) true?&lt;/p&gt;</text></questiontext>
      <answer fraction="100"><text>\(a&lt;b\)</text></answer>
      <answer fraction="0"><text>Never</text></answer>
    </question></quiz>`);
    const [[[question]]] = addQuestions.mock.calls;

    expect(question.quextion).toBe(String.raw`When is \(x&lt;y\) true?`);
    expect(question.options.slice(0, 2)).toEqual([String.raw`\(a&lt;b\)`, 'Never']);
  });
});

describe('quick-questions text import', () => {
  const handler = '<img src="x" onerror="window.ran = true">';
  let device;
  let added;

  beforeEach(() => {
    global.$exeDevice = undefined;
    device = global.loadIdevice(join(__dirname, 'quick-questions.js'));
    added = [];
    vi.spyOn(device, 'addQuestions').mockImplementation(questions => added.push(...questions));
  });

  afterEach(() => {
    delete window.SanitizeHtml;
  });

  it('sanitizes the question and options of each line, which also carries Create with AI output', () => {
    window.SanitizeHtml = { sanitizeImportedHtml: vi.fn(html => `sanitized:${html}`) };

    device.insertQuestions([`0#Is H<sub>2</sub>O water?${handler}#Yes${handler}#No`]);

    expect(added[0].quextion).toBe(`sanitized:Is H<sub>2</sub>O water?${handler}`);
    expect(added[0].options.slice(0, 2)).toEqual([`sanitized:Yes${handler}`, 'No']);
  });

  it('keeps plain text as it is', () => {
    device.insertQuestions(['1#R&D or Q&A?#R&D#Q&A']);

    expect(added[0].quextion).toBe('R&D or Q&A?');
    expect(added[0].options.slice(0, 2)).toEqual(['R&D', 'Q&A']);
    expect(added[0].solution).toBe(1);
  });

  it('writes a "#" of the question or an option as &num; in the text file and reads it back', () => {
    const question = { solution: 1, quextion: String.raw`Which one is \(\#A\)?`, options: ['F#', 'C#', '', ''] };
    const lines = device.getLinesQuestions([question]);

    expect(lines).toEqual([String.raw`1#Which one is \(\&num;A\)?#F&num;#C&num;`]);

    device.insertQuestions(lines);

    expect(added[0]).toMatchObject(question);
  });

  it('reads a %-escape in a text file as written, even a whole field made of them', () => {
    device.insertQuestions(['0#100%25#New%20York#%3Cb%3E']);

    expect(added[0].quextion).toBe('100%25');
    expect(added[0].options.slice(0, 2)).toEqual(['New%20York', '%3Cb%3E']);
  });

  it('writes a line break and a %-escape so that the text file reads back as written', () => {
    const question = { solution: 0, quextion: 'Line one\nline two: New%20York', options: ['Yes', 'No', '', ''] };
    const lines = device.getLinesQuestions([question]);

    expect(lines).toEqual(['0#Line one&NewLine;line two: New&percnt;20York#Yes#No']);

    device.insertQuestions(lines);

    expect(added[0]).toMatchObject(question);
  });
});
