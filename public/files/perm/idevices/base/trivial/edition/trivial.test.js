/**
 * Unit tests for the trivial iDevice editor.
 *
 * Cover numeric field limits on keyup, and the edition lifecycle teardown of
 * resources that outlive the form (YouTube player, local video, polling
 * intervals and import file readers).
 */

/* eslint-disable no-undef */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('trivial iDevice edition', () => {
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
            <input id="trivialETimeSilence" />
      </form>`;
    $exeDevice = global.loadIdevice(join(__dirname, 'trivial.js'));
    $exeDevice.addEvents();
  });

  afterEach(() => {
    $exeDevicesEdition.iDevice.gamification.itinerary = previousItinerary;
    document.body.innerHTML = '';
  });

  describe('numeric field limits', () => {
    it('keeps a 3-digit silence time', () => {
      $('#trivialETimeSilence').val('120').trigger('keyup');

      expect($('#trivialETimeSilence').val()).toBe('120');
    });

    it('truncates the silence time beyond 3 digits and drops non-digits', () => {
      $('#trivialETimeSilence').val('1a2345').trigger('keyup');

      expect($('#trivialETimeSilence').val()).toBe('123');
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
            source = readFileSync(join(__dirname, 'trivial.js'), 'utf-8');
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
 * FileReader double that never resolves on its own, so a test decides exactly
 * when (and whether) the load callback fires.
 */
class FakeFileReader {
    constructor() {
        FakeFileReader.instances.push(this);
        this.readyState = 0;
        this.onload = null;
        this.result = null;
        this.abort = vi.fn(() => {
            this.readyState = 2;
        });
    }

    readAsText() {
        this.readyState = 1;
    }

    /** Fire the load callback as the platform would. */
    fire(result) {
        this.result = result;
        this.readyState = 2;
        if (this.onload) this.onload({ target: { result } });
    }
}
FakeFileReader.instances = [];

/** Minimal YT.Player double: records construction options and destruction. */
class FakeYTPlayer {
    constructor(id, options) {
        FakeYTPlayer.instances.push(this);
        this.id = id;
        this.options = options;
        this.destroy = vi.fn();
        this.mute = vi.fn();
        this.unMute = vi.fn();
        this.pauseVideo = vi.fn();
        this.playVideo = vi.fn();
        this.loadVideoById = vi.fn();
        this.getCurrentTime = vi.fn(() => 0);
    }
}
FakeYTPlayer.instances = [];

describe('trivial iDevice edition lifecycle', () => {
    let $exeDevice;
    let originalFileReader;
    let originalYT;
    let originalItinerary;
    let originalStopSound;

    beforeEach(() => {
        FakeFileReader.instances = [];
        FakeYTPlayer.instances = [];

        originalFileReader = global.FileReader;
        originalYT = global.YT;
        originalItinerary = $exeDevicesEdition.iDevice.gamification.itinerary;
        originalStopSound = $exeDevicesEdition.iDevice.gamification.helpers.stopSound;

        global.FileReader = FakeFileReader;
        window.FileReader = FakeFileReader;
        $exeDevicesEdition.iDevice.gamification.itinerary = { addEvents: vi.fn() };
        $exeDevicesEdition.iDevice.gamification.helpers.stopSound = vi.fn();
        $exeDevicesEdition.iDevice.voiceRecorder = { initVoiceRecorders: vi.fn() };

        global.$exeDevice = undefined;
        $exeDevice = global.loadIdevice(join(__dirname, 'trivial.js'));
    });

    afterEach(() => {
        if ($exeDevice && $exeDevice.$lifecycle) $exeDevice.$lifecycle.destroy();
        global.FileReader = originalFileReader;
        window.FileReader = originalFileReader;
        global.YT = originalYT;
        $exeDevicesEdition.iDevice.gamification.itinerary = originalItinerary;
        $exeDevicesEdition.iDevice.gamification.helpers.stopSound = originalStopSound;
        vi.useRealTimers();
    });

    describe('video polling intervals', () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        it('keeps refreshing the YouTube timer while the edition is open', () => {
            $exeDevice.player = new FakeYTPlayer('trivialEVideo', {});
            const refresh = vi.spyOn($exeDevice, 'updateTimerDisplay').mockImplementation(() => {});

            $exeDevice.startVideo('abc', 5, 20, 0);
            vi.advanceTimersByTime(3000);

            expect(refresh).toHaveBeenCalledTimes(3);
            refresh.mockRestore();
        });

        it('stops refreshing the YouTube timer once the edition is closed', () => {
            $exeDevice.player = new FakeYTPlayer('trivialEVideo', {});
            const refresh = vi.spyOn($exeDevice, 'updateTimerDisplay').mockImplementation(() => {});

            $exeDevice.startVideo('abc', 5, 20, 0);
            vi.advanceTimersByTime(1000);
            expect(refresh).toHaveBeenCalledTimes(1);

            $exeDevice.$lifecycle.destroy();
            vi.advanceTimersByTime(10000);

            expect(refresh).toHaveBeenCalledTimes(1);
            refresh.mockRestore();
        });

        it('stops refreshing the local video timer once the edition is closed', () => {
            $exeDevice.localPlayer = { src: '', currentTime: 0, play: vi.fn(), pause: vi.fn() };
            const refresh = vi.spyOn($exeDevice, 'updateTimerDisplayLocal').mockImplementation(() => {});

            $exeDevice.startVideo('local.mp4', 1, 9, 1);
            vi.advanceTimersByTime(2000);
            expect(refresh).toHaveBeenCalledTimes(2);

            $exeDevice.$lifecycle.destroy();
            vi.advanceTimersByTime(10000);

            expect(refresh).toHaveBeenCalledTimes(2);
            refresh.mockRestore();
        });

        it('stops the timer that playVideo starts once the edition is closed', () => {
            $exeDevice.player = new FakeYTPlayer('trivialEVideo', {});
            const refresh = vi.spyOn($exeDevice, 'updateTimerDisplay').mockImplementation(() => {});

            $exeDevice.playVideo();
            vi.advanceTimersByTime(1000);
            expect(refresh).toHaveBeenCalledTimes(1);

            $exeDevice.$lifecycle.destroy();
            vi.advanceTimersByTime(10000);

            expect(refresh).toHaveBeenCalledTimes(1);
            refresh.mockRestore();
        });

        it('still lets stopVideo cancel the running interval', () => {
            $exeDevice.player = new FakeYTPlayer('trivialEVideo', {});
            const refresh = vi.spyOn($exeDevice, 'updateTimerDisplay').mockImplementation(() => {});

            $exeDevice.playVideo();
            vi.advanceTimersByTime(1000);
            $exeDevice.stopVideo();
            vi.advanceTimersByTime(5000);

            expect(refresh).toHaveBeenCalledTimes(1);
            expect($exeDevice.player.pauseVideo).toHaveBeenCalled();
            refresh.mockRestore();
        });

        /**
         * The defect this whole change is about: a timer created by edition A must
         * never call into the iDevice that replaces it.
         */
        it('never drives a later iDevice through the global', () => {
            $exeDevice.player = new FakeYTPlayer('trivialEVideo', {});
            const first = $exeDevice;
            const refresh = vi.spyOn(first, 'updateTimerDisplay').mockImplementation(() => {});

            first.startVideo('abc', 5, 20, 0);
            first.$lifecycle.destroy();

            // A different iDevice edition takes over the global.
            const second = { updateTimerDisplay: vi.fn() };
            global.$exeDevice = second;
            vi.advanceTimersByTime(10000);

            expect(second.updateTimerDisplay).not.toHaveBeenCalled();
            expect(refresh).not.toHaveBeenCalled();
            refresh.mockRestore();
            global.$exeDevice = first;
        });
    });

    describe('YouTube player', () => {
        beforeEach(() => {
            global.YT = { Player: FakeYTPlayer };
            window.YT = global.YT;
        });

        it('destroys the player created by youTubeReady when the edition closes', () => {
            $exeDevice.youTubeReady();

            const player = FakeYTPlayer.instances[0];
            expect(player).toBeDefined();
            expect(player.destroy).not.toHaveBeenCalled();

            $exeDevice.$lifecycle.destroy();

            expect(player.destroy).toHaveBeenCalledTimes(1);
        });

        it('destroys the player created by loadPlayerYoutube when the edition closes', () => {
            $exeDevice.loadPlayerYoutube();

            const player = FakeYTPlayer.instances[0];
            expect(player).toBeDefined();

            $exeDevice.$lifecycle.destroy();

            expect(player.destroy).toHaveBeenCalledTimes(1);
        });

        it('keeps the player events tied to the edition that created them', () => {
            const ready = vi.spyOn($exeDevice, 'onPlayerReady').mockImplementation(() => {});
            $exeDevice.youTubeReady();

            const player = FakeYTPlayer.instances[0];
            player.options.events.onReady({});
            expect(ready).toHaveBeenCalledTimes(1);

            $exeDevice.$lifecycle.destroy();
            player.options.events.onReady({});

            expect(ready).toHaveBeenCalledTimes(1);
            ready.mockRestore();
        });

        it('leaves the YouTube API ready callback inert after the edition closes', () => {
            // The API script is only injected when YT is not loaded yet.
            global.YT = undefined;
            window.YT = undefined;
            document.body.appendChild(document.createElement('script'));

            const ready = vi.spyOn($exeDevice, 'youTubeReady').mockImplementation(() => {});
            $exeDevice.loadYoutubeApi();

            const apiCallback = window.onYouTubeIframeAPIReady;
            expect(typeof apiCallback).toBe('function');

            apiCallback();
            expect(ready).toHaveBeenCalledTimes(1);

            $exeDevice.$lifecycle.destroy();
            apiCallback();

            expect(ready).toHaveBeenCalledTimes(1);
            ready.mockRestore();
        });

        it('restores the global API ready callback on teardown', () => {
            const previous = vi.fn();
            window.onYouTubeIframeAPIReady = previous;
            global.YT = undefined;
            window.YT = undefined;
            document.body.appendChild(document.createElement('script'));

            $exeDevice.loadYoutubeApi();
            expect(window.onYouTubeIframeAPIReady).not.toBe(previous);

            $exeDevice.$lifecycle.destroy();

            expect(window.onYouTubeIframeAPIReady).toBe(previous);
            expect(previous).not.toHaveBeenCalled();
        });

        /**
         * A later edition owns the global by the time this one closes, so
         * putting the old value back would undo the newer registration.
         */
        it('leaves a callback installed after it alone', () => {
            global.YT = undefined;
            window.YT = undefined;
            document.body.appendChild(document.createElement('script'));

            $exeDevice.loadYoutubeApi();
            const laterCallback = vi.fn();
            window.onYouTubeIframeAPIReady = laterCallback;

            $exeDevice.$lifecycle.destroy();

            expect(window.onYouTubeIframeAPIReady).toBe(laterCallback);
        });
    });

    describe('local video element', () => {
        it('stops the local player when the edition closes', () => {
            const video = document.createElement('video');
            video.id = 'trivialEVideoLocal';
            video.setAttribute('src', 'local.mp4');
            video.pause = vi.fn();
            video.load = vi.fn();
            document.body.appendChild(video);

            $exeDevice.initQuestions();
            expect($exeDevice.localPlayer).toBe(video);

            $exeDevice.$lifecycle.destroy();

            expect(video.pause).toHaveBeenCalledTimes(1);
            expect(video.load).toHaveBeenCalledTimes(1);
            expect(video.hasAttribute('src')).toBe(false);
        });
    });

    describe('Load file reader', () => {
        /** Builds the Load input `addEvents` wires the reader to. */
        const buildLoadInput = () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.id = 'trivialLoadGame';
            document.body.appendChild(input);
        };

        const selectFile = (id, file) => {
            const input = document.getElementById(id);
            Object.defineProperty(input, 'files', { value: [file], configurable: true });
            $(input).trigger('change');
        };

        beforeEach(() => {
            buildLoadInput();
            $exeDevice.questionsGame = [];
            $exeDevice.addEvents();
        });

        it('adds a text file while the edition is open', () => {
            const gameAdd = vi.spyOn($exeDevice, 'gameAdd').mockImplementation(() => {});

            selectFile('trivialLoadGame', { name: 'questions.txt', type: 'text/plain' });
            const reader = FakeFileReader.instances[0];
            reader.fire('a#Question#Answer#Other');

            expect(gameAdd).toHaveBeenCalledWith('a#Question#Answer#Other', 'text/plain');
            gameAdd.mockRestore();
        });

        it('aborts an in-flight read when the edition closes', () => {
            selectFile('trivialLoadGame', { name: 'questions.txt', type: 'text/plain' });
            const reader = FakeFileReader.instances[0];
            expect(reader.readyState).toBe(1);

            $exeDevice.$lifecycle.destroy();

            expect(reader.abort).toHaveBeenCalledTimes(1);
        });

        it('ignores a late gameAdd callback once the edition is closed', () => {
            const gameAdd = vi.spyOn($exeDevice, 'gameAdd').mockImplementation(() => {});

            selectFile('trivialLoadGame', { name: 'questions.txt', type: 'text/plain' });
            const reader = FakeFileReader.instances[0];

            $exeDevice.$lifecycle.destroy();
            reader.fire('a#Question#Answer#Other');

            expect(gameAdd).not.toHaveBeenCalled();
            gameAdd.mockRestore();
        });

        it('refuses a JSON game file without reading it', () => {
            eXe.app.alert.mockClear();

            selectFile('trivialLoadGame', { name: 'game.json', type: 'application/json' });

            expect(FakeFileReader.instances).toHaveLength(0);
            expect(eXe.app.alert).toHaveBeenCalledWith('Select a file (txt, xml)');
        });
    });
});

describe('trivial minimum score text', () => {
  it('offers the notice of the minimum score among the custom texts', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'trivial.js'));
    device.refreshTranslations();

    expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
  });
});

describe('trivial Moodle import', () => {
  it('writes the question and its options for their HTML fields', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'trivial.js'));
    device.selectsGame = [];
    const [question] = device.importCuestionaryXML(`<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <question type="multichoice">
    <questiontext format="html"><text>What does &amp;lt;p&amp;gt; do?</text></questiontext>
    <answer fraction="100"><text>It starts a &amp;lt;p&amp;gt;</text></answer>
    <answer fraction="0"><text>Nothing</text></answer>
  </question>
</quiz>`);

    // Shown as HTML, each reads as written: "<p>", not a paragraph.
    expect(question.quextion).toBe('What does &lt;p> do?');
    expect(question.options.slice(0, 2)).toEqual(['It starts a &lt;p>', 'Nothing']);
  });

  it('keeps the "<" of the formulas of the question and of its options', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'trivial.js'));
    device.selectsGame = [];
    const [question] = device.importCuestionaryXML(String.raw`<quiz><question type="multichoice">
      <questiontext format="html"><text>&lt;p&gt;When is \(x&lt;y\) true?&lt;/p&gt;</text></questiontext>
      <answer fraction="100"><text>\(a&lt;b\)</text></answer>
      <answer fraction="0"><text>Never</text></answer>
    </question></quiz>`);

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
      const device = global.loadIdevice(join(__dirname, 'trivial.js'));
      device.selectsGame = [];
      // happy-dom misreads CDATA; use Moodle's equivalent XML-escaped form here.
      const xmlText = definition.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const [question] = device.importGlosary(`<GLOSSARY><INFO><ENTRIES><ENTRY>
        <CONCEPT>WATER</CONCEPT><DEFINITION>${xmlText}</DEFINITION>
      </ENTRY></ENTRIES></INFO></GLOSSARY>`);
      const template = document.createElement('template');
      template.innerHTML = question.quextion;
      expect(template.content.textContent).toBe(expectedText);
      expect(template.content.querySelector('*')).toBeNull();
      expect(question.solutionQuestion).toBe('WATER');
  });

  it('writes the definition of a glossary entry, its question, as text, an unclosed tag included', () => {
    global.$exeDevice = undefined;
    const device = global.loadIdevice(join(__dirname, 'trivial.js'));
    device.selectsGame = [];
    const [question] = device.importGlosary(`<?xml version="1.0" encoding="UTF-8"?>
<GLOSSARY><INFO><ENTRIES><ENTRY>
  <CONCEPT>WATER</CONCEPT>
  <DEFINITION>&lt;p&gt;H&lt;sub&gt;2&lt;/sub&gt;O &amp;lt;b&amp;gt; &lt;img src=x onerror=alert(1);// \\(x\\)</DEFINITION>
</ENTRY></ENTRIES></INFO></GLOSSARY>`);

    expect(question.solutionQuestion).toBe('WATER');
    expect(question.quextion.startsWith('H2O &lt;b> ')).toBe(true);
    // happy-dom keeps the attributes of the unclosed tag as text; a browser drops them. Neither opens a tag.
    expect(question.quextion).not.toMatch(/<[A-Za-z/!?]/);
  });

  it.each([
      ['a broken file', '<quiz><question></quiz>', 'alert'],
      ['a well-formed file that is neither a quiz nor a glossary', '<rss><channel/></rss>', 'showMessage'],
  ])('says once that the format is wrong for %s', (_kind, xml, told) => {
      global.$exeDevice = undefined;
      const device = global.loadIdevice(join(__dirname, 'trivial.js'));
      const alert = vi.spyOn(eXe.app, 'alert').mockImplementation(() => {});
      const showMessage = vi.spyOn(device, 'showMessage').mockImplementation(() => {});

      expect(() => device.gameAdd(xml, 'text/xml')).not.toThrow();

      const calls = { alert: alert.mock.calls, showMessage: showMessage.mock.calls };
      expect(calls[told]).toEqual([['Sorry, wrong file format']]);
      expect(alert.mock.calls.length + showMessage.mock.calls.length).toBe(1);
      alert.mockRestore();
      showMessage.mockRestore();
  });
});

describe('trivial text import', () => {
  const handler = '<img src="x" onerror="window.ran = true">';
  let device;

  beforeEach(() => {
    global.$exeDevice = undefined;
    device = global.loadIdevice(join(__dirname, 'trivial.js'));
    device.temas = [[]];
    device.activeTema = 0;
  });

  afterEach(() => {
    delete window.SanitizeHtml;
  });

  it('sanitizes the question and options of each line', () => {
    window.SanitizeHtml = { sanitizeCollaborativeHtml: vi.fn(html => `sanitized:${html}`) };

    const [choice, written] = device.importText(
      `A#Is H<sub>2</sub>O water?${handler}#Yes${handler}#No\nwater#What is H<sub>2</sub>O?${handler}`
    );

    expect(choice.quextion).toBe(`sanitized:Is H<sub>2</sub>O water?${handler}`);
    expect(choice.options.slice(0, 2)).toEqual([`sanitized:Yes${handler}`, 'No']);
    expect(written.quextion).toBe(`sanitized:What is H<sub>2</sub>O?${handler}`);
    // The word of a written answer is drawn letter by letter, as text.
    expect(written.solutionQuestion).toBe('water');
  });

  it('keeps plain text as it is', () => {
    const [question] = device.importText('B#R&D or Q&A?#R&D#Q&A');

    expect(question.quextion).toBe('R&D or Q&A?');
    expect(question.options.slice(0, 2)).toEqual(['R&D', 'Q&A']);
    expect(question.solution).toBe('B');
  });
});
