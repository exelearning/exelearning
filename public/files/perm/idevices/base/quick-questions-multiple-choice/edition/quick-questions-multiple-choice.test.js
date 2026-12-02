/**
 * Unit tests for Quick multiple choice (quick-questions-multiple-choice)
 * iDevice edition.
 *
 * The workarea clears the global $exeDevice when the editor closes
 * (ideviceNode.js), but DOM event handlers bound by addEvents stay attached.
 * Late events must not throw (issue #2271).
 */

/* eslint-disable no-undef */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Handlers whose callback is a single guarded call: [selector, event, method]
const delegatedHandlers = [
    ['.SLCNE-EPanel input.SLCNE-Type', 'click', 'changeTypeQuestion'],
    ['.SLCNE-EPanel input.SLCNE-TypeSelect', 'click', 'showTypeQuestion'],
    ['.SLCNE-EPanel input.SLCNE-Number', 'click', 'showOptions'],
    ['#seleccionaEAdd', 'click', 'addQuestion'],
    ['#seleccionaEFirst', 'click', 'firstQuestion'],
    ['#seleccionaEPrevious', 'click', 'previousQuestion'],
    ['#seleccionaENext', 'click', 'nextQuestion'],
    ['#seleccionaELast', 'click', 'lastQuestion'],
    ['#seleccionaEDelete', 'click', 'removeQuestion'],
    ['#seleccionaECopy', 'click', 'copyQuestion'],
    ['#seleccionaECut', 'click', 'cutQuestion'],
    ['#seleccionaEPaste', 'click', 'pasteQuestion'],
    ['#seleccionaEPlayVideo', 'click', 'playVideoQuestion'],
    ['#seleccionaECheckSoundVideo', 'change', 'playVideoQuestion'],
    ['#eXeGameExportQuestions', 'click', 'exportQuestions'],
    ['.SLCNE-ESolution', 'change', 'clickSolution'],
    ['#seleccionaEImage', 'click', 'clickImage'],
    ['#seleccionaEVideoIntroPlay', 'click', 'playVideoIntro1'],
    ['#seleccionaEVIPlayI', 'click', 'playVideoIntro2'],
    ['#seleccionaEVIClose', 'click', 'stopVideoIntro'],
    [
        '#quickMultipleQEIdeviceForm input.SLCNE-TypeGame',
        'click',
        'updateGameMode',
    ],
    ['.SLCNE-TypeOrder', 'click', 'showSelectOrder'],
    ['#seleccionaECustomMessages', 'change', 'showSelectOrder'],
    ['#seleccionaEPercentajeQuestionsValue', 'keyup', 'updateQuestionsNumber'],
    ['#seleccionaEPercentajeQuestionsValue', 'click', 'updateQuestionsNumber'],
    [
        '#seleccionaEPercentajeQuestionsValue',
        'focusout',
        'updateQuestionsNumber',
    ],
];

// Handlers with a guard clause at the top: [selector, event]
const guardedHandlers = [
    ['#seleccionaEInitVideo', 'focusout'],
    ['#seleccionaGlobalTimeButton', 'click'],
    ['#seleccionaEScoreQuestion', 'focusout'],
    ['#eXeGameImportGame', 'change'],
    ['#seleccionaEInitVideo', 'click'],
    ['#seleccionaEEndVideo', 'click'],
    ['#seleccionaESilenceVideo', 'click'],
    ['#seleccionaEVideoTime', 'click'],
    ['#seleccionaEVIStart', 'click'],
    ['#seleccionaEVIEnd', 'click'],
    ['#seleccionaEVITime', 'click'],
    ['#seleccionaEURLImage', 'change'],
    ['#seleccionaEPlayImage', 'click'],
];

function buildForm() {
    document.body.innerHTML = `
        <div id="quickMultipleQEIdeviceForm">
            <div class="SLCNE-EPanel">
                <input class="SLCNE-Type" type="radio" value="1" />
                <input class="SLCNE-TypeSelect" type="radio" value="1" />
                <input class="SLCNE-Number" type="radio" value="3" />
            </div>
            <input class="SLCNE-TypeGame" type="radio" value="1" />
            <input class="SLCNE-TypeOrder" type="radio" value="1" />
            <input class="SLCNE-ESolution" type="checkbox" value="A" />
            <a href="#" id="seleccionaEAdd"></a>
            <a href="#" id="seleccionaEFirst"></a>
            <a href="#" id="seleccionaEPrevious"></a>
            <a href="#" id="seleccionaENext"></a>
            <a href="#" id="seleccionaELast"></a>
            <a href="#" id="seleccionaEDelete"></a>
            <a href="#" id="seleccionaECopy"></a>
            <a href="#" id="seleccionaECut"></a>
            <a href="#" id="seleccionaEPaste"></a>
            <a href="#" id="seleccionaEPlayVideo"></a>
            <input id="seleccionaECheckSoundVideo" type="checkbox" />
            <input id="seleccionaECheckImageVideo" type="checkbox" />
            <div id="eXeGameExportImport">
                <p class="exe-field-instructions"></p>
                <input id="eXeGameImportGame" type="file" />
                <a href="#" id="eXeGameExportQuestions"></a>
            </div>
            <img id="seleccionaEImage" alt="" />
            <a href="#" id="seleccionaEVideoIntroPlay"></a>
            <a href="#" id="seleccionaEVIPlayI"></a>
            <a href="#" id="seleccionaEVIClose"></a>
            <input id="seleccionaECustomMessages" type="checkbox" />
            <input id="seleccionaECustomScore" type="checkbox" />
            <input id="seleccionaEHasFeedBack" type="checkbox" />
            <input id="seleccionaEUseLives" type="checkbox" />
            <input id="seleccionaEPercentajeQuestionsValue" type="text" value="50" />
            <input id="seleccionaEInitVideo" type="text" value="00:00:00" />
            <input id="seleccionaEEndVideo" type="text" value="00:00:00" />
            <input id="seleccionaESilenceVideo" type="text" value="00:00:00" />
            <span id="seleccionaEVideoTime">00:01:00</span>
            <input id="seleccionaEVIStart" type="text" value="00:00:00" />
            <input id="seleccionaEVIEnd" type="text" value="00:00:00" />
            <span id="seleccionaEVITime">00:02:00</span>
            <a href="#" id="seleccionaGlobalTimeButton"></a>
            <input id="seleccionaEGlobalTimes" type="text" value="30" />
            <input id="seleccionaEScoreQuestion" type="text" value="abc" />
            <input id="seleccionaEURLImage" type="text" value="picture.png" />
            <a href="#" id="seleccionaEPlayImage"></a>
            <input id="seleccionaEAlt" type="text" value="" />
            <input id="seleccionaEXImage" type="text" value="0" />
            <input id="seleccionaEYImage" type="text" value="0" />
            <input id="seleccionaENumberQuestion" type="text" value="2" />
            <input id="seleccionaEURLAudio" type="text" value="" />
        </div>`;
}

describe('quick-questions-multiple-choice edition: $exeDevice guards (#2271)', () => {
    let $exeDevice;

    beforeEach(() => {
        global.$exeDevice = undefined;
        buildForm();
        global.$exeDevices.iDevice.gamification.media = {
            getIDYoutube: vi.fn(() => false),
            getURLVideoMediaTeca: vi.fn(() => false),
            extractURLGD: vi.fn((url) => url),
        };
        global.$exeDevicesEdition.iDevice.gamification.itinerary = {
            getTab: vi.fn(() => ''),
            addEvents: vi.fn(),
            getValues: vi.fn(() => ({})),
            setValues: vi.fn(),
        };
        $exeDevice = global.loadIdevice(
            join(__dirname, 'quick-questions-multiple-choice.js')
        );
        $exeDevice.addEvents();
    });

    afterEach(() => {
        global.$exeDevice = undefined;
        document.body.innerHTML = '';
    });

    describe('after the editor cleared the global $exeDevice', () => {
        beforeEach(() => {
            global.$exeDevice = undefined;
        });

        it.each([...delegatedHandlers, ...guardedHandlers])(
            'does not throw on %s %s',
            (selector, event) => {
                expect(() => $(selector).trigger(event)).not.toThrow();
            }
        );

        it('does not throw on question number Enter keyup', () => {
            expect(() =>
                $('#seleccionaENumberQuestion').trigger(
                    $.Event('keyup', { keyCode: 13 })
                )
            ).not.toThrow();
        });

        it('does not throw on empty audio URL change', () => {
            expect(() =>
                $('#seleccionaEURLAudio').trigger('change')
            ).not.toThrow();
        });

        it('does not throw in detached player callbacks', () => {
            const { clickPlay, onPlayerReady } = $exeDevice;
            expect(() => clickPlay()).not.toThrow();
            expect(() => onPlayerReady()).not.toThrow();
        });

        it('does not throw when a question image finishes loading late', () => {
            global.$exeDevice = $exeDevice;
            $exeDevice.showImage('picture.png', 0, 0, 'alt', 1);
            global.$exeDevice = undefined;
            const img = document.getElementById('seleccionaEImage');
            Object.defineProperty(img, 'complete', { value: true });
            Object.defineProperty(img, 'naturalWidth', { value: 100 });
            Object.defineProperty(img, 'naturalHeight', { value: 50 });
            expect(() => $(img).trigger('load')).not.toThrow();
            expect(() => $(img).trigger('error')).not.toThrow();
        });
    });

    describe('with $exeDevice still active', () => {
        it.each(delegatedHandlers)(
            '%s %s still calls %s',
            (selector, event, method) => {
                const spy = vi
                    .spyOn($exeDevice, method)
                    .mockImplementation(() => {});
                $(selector).trigger(event);
                expect(spy).toHaveBeenCalled();
            }
        );

        it('init video click still records the focused field', () => {
            $('#seleccionaEInitVideo').trigger('click');
            expect($exeDevice.timeVideoFocus).toBe(0);
            $('#seleccionaEEndVideo').trigger('click');
            expect($exeDevice.timeVideoFocus).toBe(1);
        });

        it('video time click still copies the time into the field', () => {
            $exeDevice.timeVideoFocus = 1;
            $('#seleccionaEVideoTime').trigger('click');
            expect($('#seleccionaEEndVideo').val()).toBe('00:01:00');
        });

        it('focusout still validates the time format', () => {
            const spy = vi
                .spyOn($exeDevice, 'validTime')
                .mockReturnValue(true);
            $('#seleccionaEInitVideo').trigger('focusout');
            expect(spy).toHaveBeenCalledWith('00:00:00');
        });

        it('global time button still updates every question', () => {
            $exeDevice.selectsGame = [{ time: 0 }, { time: 5 }];
            $('#seleccionaGlobalTimeButton').trigger('click');
            expect($exeDevice.selectsGame.map((q) => q.time)).toEqual([
                30, 30,
            ]);
        });

        it('score focusout still validates and resets bad scores', () => {
            $('#seleccionaEScoreQuestion').trigger('focusout');
            expect($('#seleccionaEScoreQuestion').val()).toBe('1');
        });

        it('image URL change still shows the image', () => {
            const spy = vi
                .spyOn($exeDevice, 'showImage')
                .mockImplementation(() => {});
            $('#seleccionaEURLImage').trigger('change');
            expect(spy).toHaveBeenCalledWith('picture.png', 0, 0, '');
        });
    });

    // The field truncates on keyup. Capped at one digit, a silence of 10 seconds
    // or more was impossible to type: the second keystroke was dropped and the
    // author was left with a different activity than they intended.
    describe('silence time limit', () => {
        beforeEach(() => {
            $('#quickMultipleQEIdeviceForm').append(
                '<input id="seleccionaETimeSilence" />'
            );
            $exeDevice.addEvents();
        });

        it('keeps a three-digit silence time', () => {
            $('#seleccionaETimeSilence').val('120').trigger('keyup');

            expect($('#seleccionaETimeSilence').val()).toBe('120');
        });

        it('truncates beyond three digits and drops non-digits', () => {
            $('#seleccionaETimeSilence').val('1a2345').trigger('keyup');

            expect($('#seleccionaETimeSilence').val()).toBe('123');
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
            source = readFileSync(join(__dirname, 'quick-questions-multiple-choice.js'), 'utf-8');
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
 * Edition lifecycle teardown (#2293).
 *
 * Everything this editor creates that can outlive its form — YouTube players,
 * the polling clock, the answer sound, the local video elements and the import
 * file readers — must be released when the edition closes, and none of their
 * callbacks may reach a later edition.
 */
describe('quick-questions-multiple-choice edition: lifecycle teardown (#2293)', () => {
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
        document.body.insertAdjacentHTML(
            'beforeend',
            '<video id="seleccionaEVideoLocal"></video>' + '<video id="seleccionaEVILocal"></video>',
        );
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
        $exeDevice = global.loadIdevice(join(__dirname, 'quick-questions-multiple-choice.js'));
        $exeDevice.addEvents();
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
            const spy = vi.spyOn($exeDevice, 'updateTimerDisplayLocal').mockImplementation(() => {});
            $exeDevice.clockVideo.start('local');

            const laterDevice = { updateTimerDisplayLocal: vi.fn() };
            global.$exeDevice = laterDevice;
            vi.advanceTimersByTime(1000);

            expect(spy).toHaveBeenCalledTimes(1);
            expect(laterDevice.updateTimerDisplayLocal).not.toHaveBeenCalled();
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

        it('destroys both players created when the API becomes ready', () => {
            fakeYouTubeApi();
            $exeDevice.youTubeReady();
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
            const spy = vi.spyOn($exeDevice, 'youTubeReady').mockImplementation(() => {});

            $exeDevice.loadYoutubeApi();
            const bound = window.onYouTubeIframeAPIReady;
            expect(bound).not.toBe(previous);
            bound();
            expect(spy).toHaveBeenCalledTimes(1);

            $exeDevice.$lifecycle.destroy();
            expect(window.onYouTubeIframeAPIReady).toBe(previous);
            bound();
            expect(spy).toHaveBeenCalledTimes(1);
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
            $exeDevice.selectsGame = [{}];
            vi.spyOn($exeDevice, 'showTypeQuestion').mockImplementation(() => {});
            $exeDevice.initQuestions();

            const local = document.getElementById('seleccionaEVideoLocal');
            const intro = document.getElementById('seleccionaEVILocal');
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
});

describe('quick-questions-multiple-choice minimum score text', () => {
    it('offers the notice of the minimum score among the custom texts', () => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'quick-questions-multiple-choice.js'));
        device.refreshTranslations();

        expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
    });
});

describe('quick-questions-multiple-choice Moodle import', () => {
    it('writes the question and its options for their HTML fields', () => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'quick-questions-multiple-choice.js'));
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
        const device = global.loadIdevice(join(__dirname, 'quick-questions-multiple-choice.js'));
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

    it.each([
        [String.raw`When is \(x<y\land y>0\) true?`, String.raw`When is \(x<y\land y>0\) true?`],
        [String.raw`\[a<b\] and $$c<d$$`, String.raw`\[a<b\] and $$c<d$$`],
        [String.raw`\begin{align}a&<b\\c&<d\end{align}`, String.raw`\begin{align}a&<b\\c&<d\end{align}`],
        [String.raw`<b>Given</b> \(x&lt;y\) after`, String.raw`Given \(x<y\) after`],
    ])('preserves glossary TeX and surrounding text: %s', (definition, expectedText) => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'quick-questions-multiple-choice.js'));
        const addQuestions = vi.spyOn(device, 'addQuestions').mockImplementation(() => {});
        // happy-dom misreads CDATA; use Moodle's equivalent XML-escaped form here.
        const xmlText = definition.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        device.importGlosary(`<GLOSSARY><INFO><ENTRIES><ENTRY>
          <CONCEPT>WATER</CONCEPT><DEFINITION>${xmlText}</DEFINITION>
        </ENTRY></ENTRIES></INFO></GLOSSARY>`);
        const [[[question]]] = addQuestions.mock.calls;
        const template = document.createElement('template');
        template.innerHTML = question.quextion;
        expect(template.content.textContent).toBe(expectedText);
        expect(template.content.querySelector('*')).toBeNull();
        expect(question.solutionQuestion).toBe('WATER');
    });

    it('writes the definition of a glossary entry, its question, as text, an unclosed tag included', () => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'quick-questions-multiple-choice.js'));
        const addQuestions = vi.spyOn(device, 'addQuestions').mockImplementation(() => {});
        // A pattern that drops complete tags let this one through, and the LaTeX prerenderer
        // closed it with the markup it writes for the formula.
        device.importGlosary(`<?xml version="1.0" encoding="UTF-8"?>
<GLOSSARY><INFO><ENTRIES><ENTRY>
  <CONCEPT>WATER</CONCEPT>
  <DEFINITION>&lt;p&gt;H&lt;sub&gt;2&lt;/sub&gt;O &amp;lt;b&amp;gt; &lt;img src=x onerror=alert(1);// \\(x\\)</DEFINITION>
</ENTRY></ENTRIES></INFO></GLOSSARY>`);
        const [[[question]]] = addQuestions.mock.calls;

        expect(question.solutionQuestion).toBe('WATER');
        expect(question.quextion.startsWith('H2O &lt;b> ')).toBe(true);
        // happy-dom keeps the attributes of the unclosed tag as text; a browser drops them. Neither opens a tag.
        expect(question.quextion).not.toMatch(/<[A-Za-z/!?]/);
    });
});

describe('quick-questions-multiple-choice text import', () => {
  const handler = '<img src="x" onerror="window.ran = true">';
  let device;
  let added;

  beforeEach(() => {
    global.$exeDevice = undefined;
    device = global.loadIdevice(join(__dirname, 'quick-questions-multiple-choice.js'));
    added = [];
    vi.spyOn(device, 'addQuestions').mockImplementation(questions => added.push(...questions));
  });

  afterEach(() => {
    delete window.SanitizeHtml;
  });

  it('sanitizes the question and options of each line, which also carries Create with AI output', () => {
    window.SanitizeHtml = { sanitizeImportedHtml: vi.fn(html => `sanitized:${html}`) };

    device.insertQuestions([`A#Is H<sub>2</sub>O water?${handler}#Yes${handler}#No`, `water#What is H<sub>2</sub>O?${handler}`]);

    expect(added[0].quextion).toBe(`sanitized:Is H<sub>2</sub>O water?${handler}`);
    expect(added[0].options.slice(0, 2)).toEqual([`sanitized:Yes${handler}`, 'No']);
    expect(added[1].quextion).toBe(`sanitized:What is H<sub>2</sub>O?${handler}`);
    // The word of a written answer is drawn letter by letter, as text.
    expect(added[1].solutionQuestion).toBe('water');
  });

  it('keeps plain text as it is', () => {
    device.insertQuestions(['B#R&D or Q&A?#R&D#Q&A']);

    expect(added[0].quextion).toBe('R&D or Q&A?');
    expect(added[0].options.slice(0, 2)).toEqual(['R&D', 'Q&A']);
    expect(added[0].solution).toBe('B');
  });

  it('writes a "#" of a question, an option or a written answer as &num; in the text file and reads it back', () => {
    const choice = { typeSelect: 0, solution: 'B', quextion: 'Which one is C#?', options: ['F#', 'C#', '', ''] };
    const written = { typeSelect: 2, solutionQuestion: 'C#', quextion: String.raw`Name \(\#A\)` };
    const lines = device.getLinesQuestions([choice, written]);

    expect(lines).toEqual(['B#Which one is C&num;?#F&num;#C&num;', String.raw`C&num;#Name \(\&num;A\)`]);

    device.insertQuestions(lines);

    expect(added[0]).toMatchObject({ solution: 'B', quextion: choice.quextion, options: choice.options });
    expect(added[1]).toMatchObject(written);
  });
});
