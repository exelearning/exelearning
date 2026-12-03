/**
 * Unit tests for the Relate iDevice edition script.
 *
 * Covers the resources the edition owns and that outlive the edition form
 * unless the edition lifecycle releases them: the import FileReader and the
 * audio preview player.
 */

/* eslint-disable no-undef */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('relate iDevice', () => {
    let $exeDevice;

    beforeEach(() => {
        global.$exeDevice = undefined;
        // `loadIdevice` also attaches the real EditionLifecycle, exactly as
        // IdeviceNode does before calling init() in the workarea.
        $exeDevice = global.loadIdevice(join(__dirname, 'relate.js'));
    });

    describe('classIdevice', () => {
        it('has correct class identifier', () => {
            expect($exeDevice.classIdevice).toBe('relate');
        });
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

    describe('text file export and import', () => {
        // The text file export of earlier flipcards versions wrote each side
        // as flipcards stores it, encoded as relate stores its cards.
        const flipcardsExport = text => $exeDevice.encodeURIComponentSafe(text);
        const stored = text => $exeDevice.encodeURIComponentSafe(text);
        const texts = () =>
            $exeDevice.cardsGame.map(card => [
                $exeDevice.decodeURIComponentSafe(card.eText),
                $exeDevice.decodeURIComponentSafe(card.eTextBk),
            ]);

        beforeEach(() => {
            $exeDevice.cardsGame = [];
            vi.spyOn($exeDevice, 'postImportProcessing').mockImplementation(() => {});
        });

        it('writes the text of each side as written, with a "#" as &num; so that it separates no sides', () => {
            const lines = $exeDevice.getLinesQuestions([
                { eText: stored('Nueva York'), eTextBk: stored('50% off, café') },
                { eText: stored('C#language'), eTextBk: stored('Programming') },
            ]);

            expect(lines).toEqual(['Nueva York#50% off, café', 'C&num;language#Programming']);
            expect(lines[1].split('#')).toHaveLength(2);
        });

        it('reads an exported file back into the same cards', () => {
            const cards = [
                ['New York', 'Nueva York'],
                ['C#language', 'Programming'],
                ['50% off', 'café, 100%'],
                ['Use %20 for a space', '&num; and &amp;num;'],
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
                ['Use %20 for a space', '# and &amp;num;'],
                ['100%25', 'New%20York'],
                ['%3Cb%3E', 'line one\nline two'],
            ]);
        });

        it('reads the earlier, %-encoded text file export of flipcards into the cards it had', () => {
            const cards = [
                ['¿Qué es H2O?', 'Agua'],
                ['New York', 'Nueva York'],
                ['C#language', 'Programming'],
                ['50% off', 'café, 100%'],
                ['100%25', 'A literal percent sequence'],
            ];

            $exeDevice.importText(cards.map(sides => sides.map(flipcardsExport).join('#')).join('\n'));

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

    describe('formulas in the imports', () => {
        // happy-dom misreads CDATA; use Moodle's equivalent XML-escaped form here.
        const xml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
                $exeDevice.cardsGame.map(card => [
                    $exeDevice.decodeURIComponentSafe(card.eText),
                    $exeDevice.decodeURIComponentSafe(card.eTextBk),
                ]),
            ).toEqual([[String.raw`\(a&lt;b\)`, String.raw`When is \(x&lt;y\) true?`]]);
        });
    });

    describe('XML files that are not Moodle files', () => {
        it.each([
            ['a broken file', '<quiz><question></quiz>'],
            ['a well-formed file that is neither a quiz nor a glossary', '<rss><channel/></rss>'],
        ])('says the format is wrong for %s, without throwing', (_kind, xml) => {
            const alert = vi.spyOn(eXe.app, 'alert').mockImplementation(() => {});

            expect(() => $exeDevice.importMoodle(xml)).not.toThrow();

            expect(alert).toHaveBeenCalledWith('Sorry, wrong file format');
            alert.mockRestore();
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
                extractURLGD: url => url,
            };

            document.body.innerHTML = `
        <div id="relateQIdeviceForm">
          <input id="eXeGameImportGame" type="file">
        </div>
      `;

            $exeDevice.addEvents();
        });

        afterEach(() => {
            // Close the edition the test opened, so nothing it registered leaks
            // into the next one.
            $exeDevice.$lifecycle.destroy();
            document.body.innerHTML = '';
            global.$exeDevicesEdition.iDevice.gamification = savedGamification;
            global.$exeDevices.iDevice.gamification.media = savedMedia;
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

        it('hands Create with AI the reader that does not decode its lines', () => {
            expect(global.$exeDevicesEdition.iDevice.gamification.share.addEvents).toHaveBeenCalledWith(
                0,
                $exeDevice.insertGeneratedCards,
            );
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
            source = readFileSync(join(__dirname, 'relate.js'), 'utf-8');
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

describe('relate minimum score text', () => {
    it('offers the notice of the minimum score among the custom texts', () => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'relate.js'));
        device.refreshTranslations();

        expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
    });
});
