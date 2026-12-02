/**
 * Unit tests for Discover iDevice Edition
 * Tests the core functions used in the discover edition interface
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Mock global objects
global.$ = vi.fn(() => ({
    val: vi.fn(),
    text: vi.fn(),
    css: vi.fn(),
    show: vi.fn(),
    hide: vi.fn(),
    width: vi.fn(() => 100),
    height: vi.fn(() => 100),
    parent: vi.fn(() => ({
        width: vi.fn(() => 100),
        height: vi.fn(() => 100)
    })),
    offset: vi.fn(() => ({ left: 0, top: 0 })),
    position: vi.fn(() => ({ left: 0, top: 0 }))
}));

global.c_ = vi.fn((str) => str);
global._ = vi.fn((str) => str);

// Mock the discover device object with only the functions we want to test
const $exeDevice = {
    NUMMAXCARD: 4,
    
    /**
     * Convert hex color to rgba with 0.7 opacity
     */
    hexToRgba: function (hex) {
        hex = hex.replace(/^#/, '');
        if (!/^[\da-f]{3}([\da-f]{3})?$/i.test(hex))
            throw new Error('Color hexadecimal inválido');
        if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
        const [r, g, b] = [
            hex.slice(0, 2),
            hex.slice(2, 4),
            hex.slice(4, 6),
        ].map((v) => parseInt(v, 16));
        return `rgba(${r}, ${g}, ${b}, 0.7)`;
    },

    /**
     * Get default question structure
     */
    getQuestionDefault: function() {
        const data = [];
        for (let i = 0; i < this.NUMMAXCARD; i++) {
            data.push({
                type: 0,
                url: '',
                audio: '',
                x: 0,
                y: 0,
                author: '',
                alt: '',
                eText: '',
                color: '#000000',
                backcolor: '#ffffff',
            });
        }
        return {
            data,
            msgError: '',
            msgHit: '',
        };
    },

    /**
     * Escape quotes in text
     */
    escapeQuotes: function(str) {
        return str
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    /**
     * Calculate image placement within container
     */
    placeImageWindows: function (image, naturalWidth, naturalHeight) {
        // Mock image parent dimensions
        const wDiv = 100;
        const hDiv = 100;
        
        const varW = naturalWidth / wDiv,
            varH = naturalHeight / hDiv;

        let wImage = wDiv,
            hImage = hDiv,
            xImagen = 0,
            yImagen = 0;
        
        if (varW > varH) {
            wImage = parseInt(wDiv);
            hImage = parseInt(naturalHeight / varW);
            yImagen = parseInt((hDiv - hImage) / 2);
        } else {
            wImage = parseInt(naturalWidth / varH);
            hImage = parseInt(hDiv);
            xImagen = parseInt((wDiv - wImage) / 2);
        }

        return {
            w: wImage,
            h: hImage,
            x: xImagen,
            y: yImagen,
        };
    },

    /**
     * Create links for images in game data
     */
    createlinksImage: function (wordsGame) {
        let html = '';
        for (let i = 0; i < wordsGame.length; i++) {
            const q = wordsGame[i];
            for (let k = 0; k < this.NUMMAXCARD; k++) {
                const p = q.data[k];
                let linkImage = '';
                if (
                    typeof p.url != 'undefined' &&
                    p.url.length > 0 &&
                    p.url.indexOf('http') != 0
                ) {
                    linkImage =
                        '<a href="' +
                        p.url +
                        '" class="js-hidden descubre-LinkImages-' +
                        k +
                        '">' +
                        i +
                        '</a>';
                }
                html += linkImage;
            }
        }
        return html;
    },

    /**
     * Create links for audio in game data
     */
    createlinksAudio: function (wordsGame) {
        let html = '';
        for (let i = 0; i < wordsGame.length; i++) {
            const q = wordsGame[i];
            for (let k = 0; k < this.NUMMAXCARD; k++) {
                const p = q.data[k];
                let linkImage = '';
                if (
                    p.audio &&
                    typeof p.audio === 'string' &&
                    p.audio.indexOf('http') != 0 &&
                    p.audio.length > 4
                ) {
                    linkImage =
                        '<a href="' +
                        p.audio +
                        '" class="js-hidden descubre-LinkAudios-' +
                        k +
                        '">' +
                        i +
                        '</a>';
                }
                html += linkImage;
            }
        }
        return html;
    }
};

describe('Discover Edition Functions', () => {
    describe('hexToRgba', () => {
        it('should convert 6-digit hex to rgba', () => {
            expect($exeDevice.hexToRgba('#ff0000')).toBe('rgba(255, 0, 0, 0.7)');
            expect($exeDevice.hexToRgba('#00ff00')).toBe('rgba(0, 255, 0, 0.7)');
            expect($exeDevice.hexToRgba('#0000ff')).toBe('rgba(0, 0, 255, 0.7)');
        });

        it('should convert 3-digit hex to rgba', () => {
            expect($exeDevice.hexToRgba('#f00')).toBe('rgba(255, 0, 0, 0.7)');
            expect($exeDevice.hexToRgba('#0f0')).toBe('rgba(0, 255, 0, 0.7)');
            expect($exeDevice.hexToRgba('#00f')).toBe('rgba(0, 0, 255, 0.7)');
        });

        it('should handle hex without # prefix', () => {
            expect($exeDevice.hexToRgba('ff0000')).toBe('rgba(255, 0, 0, 0.7)');
            expect($exeDevice.hexToRgba('fff')).toBe('rgba(255, 255, 255, 0.7)');
        });

        it('should throw error for invalid hex', () => {
            expect(() => $exeDevice.hexToRgba('invalid')).toThrow('Color hexadecimal inválido');
            expect(() => $exeDevice.hexToRgba('#gg0000')).toThrow('Color hexadecimal inválido');
            expect(() => $exeDevice.hexToRgba('#ff')).toThrow('Color hexadecimal inválido');
        });

        it('should handle black and white', () => {
            expect($exeDevice.hexToRgba('#000000')).toBe('rgba(0, 0, 0, 0.7)');
            expect($exeDevice.hexToRgba('#ffffff')).toBe('rgba(255, 255, 255, 0.7)');
            expect($exeDevice.hexToRgba('#000')).toBe('rgba(0, 0, 0, 0.7)');
            expect($exeDevice.hexToRgba('#fff')).toBe('rgba(255, 255, 255, 0.7)');
        });
    });

    describe('getQuestionDefault', () => {
        it('should create default question with 4 cards', () => {
            const question = $exeDevice.getQuestionDefault();
            
            expect(question).toHaveProperty('data');
            expect(question).toHaveProperty('msgError');
            expect(question).toHaveProperty('msgHit');
            expect(question.data).toHaveLength(4);
            expect(question.msgError).toBe('');
            expect(question.msgHit).toBe('');
        });

        it('should have correct default card structure', () => {
            const question = $exeDevice.getQuestionDefault();
            const card = question.data[0];
            
            expect(card).toEqual({
                type: 0,
                url: '',
                audio: '',
                x: 0,
                y: 0,
                author: '',
                alt: '',
                eText: '',
                color: '#000000',
                backcolor: '#ffffff',
            });
        });

        it('should create independent card objects', () => {
            const question = $exeDevice.getQuestionDefault();
            question.data[0].url = 'test.jpg';
            
            expect(question.data[1].url).toBe('');
            expect(question.data[2].url).toBe('');
            expect(question.data[3].url).toBe('');
        });
    });

    describe('escapeQuotes', () => {
        it('should escape quotes and ampersands', () => {
            expect($exeDevice.escapeQuotes('Hello "World"')).toBe('Hello &quot;World&quot;');
            expect($exeDevice.escapeQuotes("Hello 'World'")).toBe('Hello &#39;World&#39;');
            expect($exeDevice.escapeQuotes('Hello & World')).toBe('Hello &amp; World');
        });

        it('should handle mixed quotes and ampersands', () => {
            expect($exeDevice.escapeQuotes('A "test" & \'example\'')).toBe('A &quot;test&quot; &amp; &#39;example&#39;');
        });

        it('should handle empty string', () => {
            expect($exeDevice.escapeQuotes('')).toBe('');
        });

        it('should handle strings without special characters', () => {
            expect($exeDevice.escapeQuotes('Plain text')).toBe('Plain text');
        });
    });

    describe('placeImageWindows', () => {
        it('should scale wide image to fit container', () => {
            const result = $exeDevice.placeImageWindows(null, 200, 100);
            
            expect(result.w).toBe(100);
            expect(result.h).toBe(50);
            expect(result.x).toBe(0);
            expect(result.y).toBe(25);
        });

        it('should scale tall image to fit container', () => {
            const result = $exeDevice.placeImageWindows(null, 100, 200);
            
            expect(result.w).toBe(50);
            expect(result.h).toBe(100);
            expect(result.x).toBe(25);
            expect(result.y).toBe(0);
        });

        it('should handle square image', () => {
            const result = $exeDevice.placeImageWindows(null, 100, 100);
            
            expect(result.w).toBe(100);
            expect(result.h).toBe(100);
            expect(result.x).toBe(0);
            expect(result.y).toBe(0);
        });

        it('should handle very wide image', () => {
            const result = $exeDevice.placeImageWindows(null, 400, 100);
            
            expect(result.w).toBe(100);
            expect(result.h).toBe(25);
            expect(result.x).toBe(0);
            expect(result.y).toBe(37); // (100 - 25) / 2 = 37.5 -> 37
        });

        it('should handle very tall image', () => {
            const result = $exeDevice.placeImageWindows(null, 100, 400);
            
            expect(result.w).toBe(25);
            expect(result.h).toBe(100);
            expect(result.x).toBe(37); // (100 - 25) / 2 = 37.5 -> 37
            expect(result.y).toBe(0);
        });
    });

    describe('createlinksImage', () => {
        it('should create image links for local files only', () => {
            const wordsGame = [{
                data: [
                    { url: 'image1.jpg' },
                    { url: 'http://example.com/image2.jpg' },
                    { url: 'image3.png' },
                    { url: '' }
                ]
            }];
            
            const result = $exeDevice.createlinksImage(wordsGame);
            
            expect(result).toContain('href="image1.jpg"');
            expect(result).toContain('href="image3.png"');
            expect(result).not.toContain('href="http://example.com/image2.jpg"');
            expect(result).toContain('descubre-LinkImages-0');
            expect(result).toContain('descubre-LinkImages-2');
        });

        it('should handle multiple questions', () => {
            const wordsGame = [
                { data: [{ url: 'q1_image1.jpg' }, { url: '' }, { url: '' }, { url: '' }] },
                { data: [{ url: 'q2_image1.jpg' }, { url: 'q2_image2.jpg' }, { url: '' }, { url: '' }] }
            ];
            
            const result = $exeDevice.createlinksImage(wordsGame);
            
            expect(result).toContain('href="q1_image1.jpg"');
            expect(result).toContain('href="q2_image1.jpg"');
            expect(result).toContain('href="q2_image2.jpg"');
            expect(result).toContain('>0</a>'); // Question index 0
            expect(result).toContain('>1</a>'); // Question index 1
        });

        it('should return empty string for no images', () => {
            const wordsGame = [{
                data: [
                    { url: '' },
                    { url: 'http://example.com/image.jpg' },
                    { url: '' },
                    { url: '' }
                ]
            }];
            
            const result = $exeDevice.createlinksImage(wordsGame);
            expect(result).toBe('');
        });
    });

    describe('createlinksAudio', () => {
        it('should create audio links for local files only', () => {
            const wordsGame = [{
                data: [
                    { audio: 'audio1.mp3' },
                    { audio: 'http://example.com/audio2.mp3' },
                    { audio: 'audio3.wav' },
                    { audio: 'mp3' } // Too short (length <= 4)
                ]
            }];
            
            const result = $exeDevice.createlinksAudio(wordsGame);
            
            expect(result).toContain('href="audio1.mp3"');
            expect(result).toContain('href="audio3.wav"');
            expect(result).not.toContain('href="http://example.com/audio2.mp3"');
            expect(result).not.toContain('href="mp3"');
            expect(result).toContain('descubre-LinkAudios-0');
            expect(result).toContain('descubre-LinkAudios-2');
        });

        it('should handle multiple questions with audio', () => {
            const wordsGame = [
                { data: [{ audio: 'q1_audio1.mp3' }, { audio: '' }, { audio: '' }, { audio: '' }] },
                { data: [{ audio: 'q2_audio1.wav' }, { audio: 'q2_audio2.ogg' }, { audio: '' }, { audio: '' }] }
            ];
            
            const result = $exeDevice.createlinksAudio(wordsGame);
            
            expect(result).toContain('href="q1_audio1.mp3"');
            expect(result).toContain('href="q2_audio1.wav"');
            expect(result).toContain('href="q2_audio2.ogg"');
            expect(result).toContain('>0</a>'); // Question index 0
            expect(result).toContain('>1</a>'); // Question index 1
        });

        it('should return empty string for no valid audio', () => {
            const wordsGame = [{
                data: [
                    { audio: '' },
                    { audio: 'http://example.com/audio.mp3' },
                    { audio: 'mp3' },
                    { audio: 'wav' }
                ]
            }];
            
            const result = $exeDevice.createlinksAudio(wordsGame);
            expect(result).toBe('');
        });

        it('should handle undefined audio properties', () => {
            const wordsGame = [{
                data: [
                    {},
                    { audio: undefined },
                    { audio: null },
                    { audio: 'valid_audio.mp3' }
                ]
            }];
            
            const result = $exeDevice.createlinksAudio(wordsGame);
            expect(result).toContain('href="valid_audio.mp3"');
            expect(result).toContain('descubre-LinkAudios-3');
        });
    });

    describe('loadPreviousValues regression', () => {
        it('should call showQuestion(0) when previous data is empty', () => {
            const realExeDevice = global.loadIdevice(join(__dirname, 'discover.js'));
            const showQuestionSpy = vi.fn();

            realExeDevice.showQuestion = showQuestionSpy;
            realExeDevice.idevicePreviousData = '';

            realExeDevice.loadPreviousValues();

            expect(showQuestionSpy).toHaveBeenCalledTimes(1);
            expect(showQuestionSpy).toHaveBeenCalledWith(0);
        });
    });

    describe('real exportQuestions regression', () => {
        it('downloads question text with the discover filename and container', async () => {
            const realExeDevice = global.loadIdevice(join(__dirname, 'discover.js'));
            const downloadBlob = vi.fn(() => true);
            const question = realExeDevice.getQuestionDefault();
            question.data[0].eText = 'Card';
            question.data[1].eText = 'Pair';

            global.$exeDevicesEdition.iDevice.gamification.share = { downloadBlob };
            // The question shown is read from the form, which this test does not build.
            vi.spyOn(realExeDevice, 'validateQuestion').mockReturnValue(true);
            vi.spyOn(realExeDevice, 'validateData').mockReturnValue({
                wordsGame: [question],
                gameMode: 0,
            });

            expect(realExeDevice.exportQuestions()).toBe(true);
            expect(downloadBlob).toHaveBeenCalledTimes(1);
            expect(await downloadBlob.mock.calls[0][0].text()).toBe('Card#Pair');
            expect(downloadBlob.mock.calls[0][1]).toBe('words-descubre.txt');
            expect(downloadBlob.mock.calls[0][2]).toBe('descubreQEIdeviceForm');
        });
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
          source = readFileSync(join(__dirname, 'discover.js'), 'utf-8');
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
        // This file stubs the global `$` for the pure-function tests, but the
        // lifecycle tests drive real DOM events, so real jQuery is restored
        // while they run.
        const jq = window.jQuery;
        let device;
        let savedGlobals;

        beforeEach(() => {
            savedGlobals = {
                $: global.$,
                jQuery: global.jQuery,
                gamification: global.$exeDevicesEdition.iDevice.gamification,
                media: global.$exeDevices.iDevice.gamification.media,
            };
            global.$ = jq;
            global.jQuery = jq;
            global.$exeDevicesEdition.iDevice.gamification = {
                ...savedGlobals.gamification,
                progressBar: { addEvents: vi.fn() },
                itinerary: { addEvents: vi.fn() },
                share: { addEvents: vi.fn(), downloadBlob: vi.fn(() => true) },
                helpers: { stopSound: vi.fn(), playSound: vi.fn() },
            };
            global.$exeDevices.iDevice.gamification.media = {
                extractURLGD: url => url,
            };

            document.body.innerHTML = `
                <div id="descubreQEIdeviceForm">
                    <span class="toggle-item" role="switch">
                        <input id="tgl" class="toggle-input" type="checkbox" data-target="#tgt">
                    </span>
                    <div id="tgt"></div>
                    <div id="eXeGameExportImport"><p class="exe-field-instructions"></p></div>
                    <input id="eXeGameImportGame" type="file">
                </div>
            `;

            device = global.loadIdevice(join(__dirname, 'discover.js'));
            device.addEvents();
        });

        it('names the formats it imports, Moodle XML included', () => {
            expect(jq('#eXeGameExportImport .exe-field-instructions').text()).toBe(
                'Supported formats: txt, xml(Moodle)'
            );
            expect(jq('#eXeGameImportGame').attr('accept')).toBe('.txt, .xml');

            const input = document.getElementById('eXeGameImportGame');
            for (const files of [[], [new File(['%PDF'], 'game.pdf', { type: 'application/pdf' })]]) {
                Object.defineProperty(input, 'files', { configurable: true, value: files });
                jq(input).trigger('change');
                expect(eXe.app.getLastAlert()).toBe('Select a file (txt, xml)');
            }
        });

        afterEach(() => {
            // Close the edition the test opened, so its document handlers
            // cannot leak into the next one.
            device.$lifecycle.destroy();
            document.body.innerHTML = '';
            global.$ = savedGlobals.$;
            global.jQuery = savedGlobals.jQuery;
            global.$exeDevicesEdition.iDevice.gamification = savedGlobals.gamification;
            global.$exeDevices.iDevice.gamification.media = savedGlobals.media;
        });

        describe('delegated .toggle-input handler on document', () => {
            it('reacts to a change while the edition is open', () => {
                jq('#tgl').prop('checked', true).trigger('change');

                expect(jq('.toggle-item').attr('aria-checked')).toBe('true');
                expect(jq('#tgt').css('display')).toBe('flex');
            });

            it('stops reacting once the edition is closed', () => {
                jq('#tgl').prop('checked', true).trigger('change');
                expect(jq('.toggle-item').attr('aria-checked')).toBe('true');

                device.$lifecycle.destroy();
                jq('.toggle-item').attr('aria-checked', 'stale');
                jq('#tgl').prop('checked', false).trigger('change');

                expect(jq('.toggle-item').attr('aria-checked')).toBe('stale');
            });

            it('leaves unrelated document handlers registered', () => {
                const unrelated = vi.fn();
                jq(document).on('change.discoverUnrelated', '.toggle-input', unrelated);

                device.$lifecycle.destroy();
                jq('#tgl').trigger('change');

                expect(unrelated).toHaveBeenCalledTimes(1);
                jq(document).off('change.discoverUnrelated');
            });
        });

        describe('import FileReader', () => {
            /**
             * Drive the file input the way a user picking a file does, and hand
             * back the FileReader the edition created for it.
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
                    jq(input).trigger('change');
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
                device.$lifecycle.destroy();

                expect(abort).toHaveBeenCalledTimes(1);
                abort.mockRestore();
            });

            it('discards a load that resolves after the edition closed', () => {
                const reader = pickFile();
                const importGame = vi.fn();
                device.importGame = importGame;

                device.$lifecycle.destroy();
                reader.onload({ target: { result: 'card' } });

                expect(importGame).not.toHaveBeenCalled();
            });

            it('imports a load that resolves while the edition is open', () => {
                const reader = pickFile();
                const importGame = vi.fn();
                device.importGame = importGame;

                reader.onload({ target: { result: 'card' } });

                expect(importGame).toHaveBeenCalledWith('card', 'text/plain');
            });
        });

        describe('preview audio', () => {
            it('stops playback and releases the stream when the edition closes', () => {
                device.playSound('files/beep.mp3');
                const player = device.playerAudio;
                const pause = vi.spyOn(player, 'pause');

                device.$lifecycle.destroy();

                expect(pause).toHaveBeenCalledTimes(1);
                expect(player.hasAttribute('src')).toBe(false);
                pause.mockRestore();
            });

            it('plays on canplaythrough while open, and stays silent afterwards', () => {
                device.playSound('files/beep.mp3');
                const player = device.playerAudio;
                const play = vi.spyOn(player, 'play').mockReturnValue(undefined);

                player.dispatchEvent(new Event('canplaythrough'));
                expect(play).toHaveBeenCalledTimes(1);

                device.$lifecycle.destroy();
                player.dispatchEvent(new Event('canplaythrough'));

                expect(play).toHaveBeenCalledTimes(1);
                play.mockRestore();
            });
        });
    });
});

describe('discover minimum score text', () => {
    it('offers the notice of the minimum score among the custom texts', () => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'discover.js'));
        device.refreshTranslations();

        expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
    });
});

describe('discover imports and exports', () => {
    const handler = '<img src="x" onerror="window.ran = true">';
    const noQuestions = 'Sorry, there are no questions for this type of activity.';
    // addCards also sets the game mode through jQuery: the real one, as the lifecycle tests use.
    const jq = window.jQuery;
    let device;
    let saved;

    /** A question whose cards have these texts. */
    const question = (...texts) => {
        const q = device.getQuestionDefault();
        texts.forEach((text, i) => {
            q.data[i].eText = text;
        });
        return q;
    };
    /** The texts of the cards of each question in the game. */
    const texts = () => device.wordsGame.map(q => q.data.map(card => card.eText));
    const gameMode = () => jq('input[name=qtxgamemode]:checked').val();
    const shown = id => jq(id).css('display') !== 'none';

    // happy-dom misreads CDATA; use Moodle's equivalent XML-escaped form here.
    const xml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const quiz = questions => `<?xml version="1.0" encoding="UTF-8"?><quiz>${questions}</quiz>`;
    const answer = (fraction, text) => `<answer fraction="${fraction}"><text>${xml(text)}</text></answer>`;
    const moodleQuestion = (type, text, answers) =>
        `<question type="${type}"><questiontext format="html"><text>${xml(text)}</text></questiontext>${answers}</question>`;
    const glossary = entries =>
        `<?xml version="1.0" encoding="UTF-8"?><GLOSSARY><INFO><NAME>G</NAME><ENTRIES>${entries}</ENTRIES></INFO></GLOSSARY>`;
    const entry = (concept, definition) =>
        `<ENTRY><CONCEPT>${xml(concept)}</CONCEPT><DEFINITION>${xml(definition)}</DEFINITION></ENTRY>`;

    beforeEach(() => {
        saved = { $: global.$, jQuery: global.jQuery, gamification: global.$exeDevicesEdition.iDevice.gamification };
        global.$ = jq;
        global.jQuery = jq;
        // Exporting reads the question shown from the form, which stops its sound, and downloads a file.
        global.$exeDevicesEdition.iDevice.gamification = {
            ...saved.gamification,
            helpers: { ...saved.gamification.helpers, stopSound: vi.fn() },
            share: { ...saved.gamification.share, downloadBlob: vi.fn(() => true) },
        };
        global.$exeDevice = undefined;
        document.body.innerHTML = `
            <input type="radio" name="qtxgamemode" value="0" checked>
            <input type="radio" name="qtxgamemode" value="1">
            <input type="radio" name="qtxgamemode" value="2">
            <div id="descubreEDatosCarta-2"></div>
            <div id="descubreEDatosCarta-3"></div>
            <button id="descubreEPaste"></button>
            <span id="descubreENumQuestions"></span>
        `;
        device = global.loadIdevice(join(__dirname, 'discover.js'));
        device.wordsGame = [device.getQuestionDefault()];
        // Showing a question fills the whole edition form, which these tests do not build.
        vi.spyOn(device, 'showQuestion').mockImplementation(() => {});
    });

    afterEach(() => {
        delete window.SanitizeHtml;
        document.body.innerHTML = '';
        global.$ = saved.$;
        global.jQuery = saved.jQuery;
        global.$exeDevicesEdition.iDevice.gamification = saved.gamification;
    });

    describe('text file and Create with AI', () => {
        it('keeps the first 20 questions, as adding them by hand allows, and says so', () => {
            device.setMessagesInfo();
            const showMessage = vi.spyOn(device, 'showMessage').mockImplementation(() => {});
            const lines = Array.from({ length: 25 }, (_, i) => `Q${i + 1}#A${i + 1}${i === 24 ? '#B#C' : ''}`);

            device.importText(lines.join('\n'));

            expect(texts()).toHaveLength(20);
            expect(texts()[19]).toEqual(['Q20', 'A20', '', '']);
            // The question left out, with four cards, does not decide the mode.
            expect(gameMode()).toBe('0');
            expect(jq('#descubreENumQuestions').text()).toBe('20');
            expect(showMessage).toHaveBeenCalledWith('Maximum number of pairs: 20');
        });

        it('says nothing when the questions fit', () => {
            const showMessage = vi.spyOn(device, 'showMessage').mockImplementation(() => {});

            device.importText('A#B\nC#D');

            expect(texts()).toHaveLength(2);
            expect(showMessage).not.toHaveBeenCalled();
        });

        it('takes from each question as many cards as the one with the fewest has', () => {
            device.importText('A#B#C\nD#E\nF#G#H#I');

            expect(texts()).toEqual([
                ['A', 'B', '', ''],
                ['D', 'E', '', ''],
                ['F', 'G', '', ''],
            ]);
            expect(gameMode()).toBe('0');
            expect(shown('#descubreEDatosCarta-2')).toBe(false);
            expect(shown('#descubreEDatosCarta-3')).toBe(false);
        });

        it.each([
            ['trios', 'A#B#C\nD#E#F#G', '1', [true, false], [['A', 'B', 'C', ''], ['D', 'E', 'F', '']]],
            ['quartets', 'A#B#C#D\nE#F#G#H', '2', [true, true], [['A', 'B', 'C', 'D'], ['E', 'F', 'G', 'H']]],
        ])('plays %s when no question has fewer cards', (name, content, mode, panels, expected) => {
            jq('#descubreEDatosCarta-2, #descubreEDatosCarta-3').hide();

            device.importText(content);

            expect(texts()).toEqual(expected);
            expect(gameMode()).toBe(mode);
            expect([shown('#descubreEDatosCarta-2'), shown('#descubreEDatosCarta-3')]).toEqual(panels);
        });

        it('leaves out the lines without two cards, with an empty card or with more than four', () => {
            device.importText('Sun\nMoon#\n#Star\nA##B\n1#2#3#4#5\n\nSol#Luna\r\n  Tierra # Earth  ');

            expect(texts()).toEqual([
                ['Sol', 'Luna', '', ''],
                ['Tierra', 'Earth', '', ''],
            ]);
        });

        it('counts only the cards whose text is left after sanitizing', () => {
            device.insertCards([`${handler}#Sol#Luna`, `${handler}#Mars`, 'Venus#Lucero#Vesper']);

            expect(texts()).toEqual([
                ['Sol', 'Luna', '', ''],
                ['Venus', 'Lucero', '', ''],
            ]);
        });

        it('sanitizes the text of each card, keeping plain text as it is', () => {
            window.SanitizeHtml = { sanitizeImportedHtml: vi.fn(html => `sanitized:${html}`) };

            device.insertCards([`H<sub>2</sub>O${handler}#R&D`]);

            expect(texts()).toEqual([[`sanitized:H<sub>2</sub>O${handler}`, 'R&D', '', '']]);
        });

        it('reads an &num; in a text as "#", as the export writes it, and an &amp;num; as &num;', () => {
            device.importText('C&num;#Sharp &amp;num;');

            expect(texts()).toEqual([['C#', 'Sharp &num;', '', '']]);
        });

        it('reads the text file export of flipcards, whose cards are %-encoded', () => {
            // flipcards writes the first "%" of a text as &percnt;, then encodes it.
            const flipcardsExport = text => encodeURIComponent(text.replace('%', '&percnt;'));
            const pairs = [
                ['¿Qué es H2O?', 'Agua'],
                ['C#language', 'Programming'],
                ['50% off', 'café, 100%'],
            ];

            device.importText(pairs.map(sides => sides.map(flipcardsExport).join('#')).join('\n'));

            expect(texts()).toEqual(pairs.map(sides => [...sides, '', '']));
        });

        it('does not decode a text written by hand or by its own export', () => {
            device.importText(
                device.getLinesQuestions([question('Use %20 for a space', '50% off')], 0) +
                    '\nH%2O#%E9\nC%23&num;#Sharp'
            );

            expect(texts()).toEqual([
                ['Use %20 for a space', '50% off', '', ''],
                // Not %-escapes, or not UTF-8 once decoded.
                ['H%2O', '%E9', '', ''],
                // A text with an &num; is this export's, not an encoded one.
                ['C%23#', 'Sharp', '', ''],
            ]);
        });

        it('still sanitizes a decoded text', () => {
            device.importText(`${encodeURIComponent(`Paris${handler}`)}#Capital`);

            expect(texts()).toEqual([['Paris', 'Capital', '', '']]);
        });

        it('replaces the questions of the game, and a question copied or cut before', () => {
            device.wordsGame = [question('Old', 'Viejo'), question('Older', 'Más viejo')];
            device.typeEdit = 1;

            device.importText('Sol#Luna');

            expect(texts()).toEqual([['Sol', 'Luna', '', '']]);
            expect(device.active).toBe(0);
            expect(device.showQuestion).toHaveBeenCalledWith(0);
            expect(jq('#descubreENumQuestions').text()).toBe('1');
            expect(device.typeEdit).toBe(-1);
            expect(shown('#descubreEPaste')).toBe(false);
        });

        it('keeps the questions of the game and warns when no line is a question', () => {
            device.wordsGame = [question('Old', 'Viejo', 'Antiguo')];
            jq('input[name=qtxgamemode][value=1]').prop('checked', true);

            device.importText('Sun\nMoon#');

            expect(texts()).toEqual([['Old', 'Viejo', 'Antiguo', '']]);
            expect(gameMode()).toBe('1');
            expect(eXe.app.getLastAlert()).toBe(noQuestions);
        });

        it('reads a file through importGame', () => {
            device.importGame('Sol#Luna\nTierra#Earth', 'text/plain');

            expect(texts()).toEqual([
                ['Sol', 'Luna', '', ''],
                ['Tierra', 'Earth', '', ''],
            ]);
        });
    });

    describe('Moodle', () => {
        it('makes a pair of each short answer question, with its best answer, and plays pairs', () => {
            device.wordsGame = [question('A', 'B', 'C', 'D')];
            jq('input[name=qtxgamemode][value=2]').prop('checked', true);

            device.importGame(
                quiz(
                    moodleQuestion('shortanswer', '<p>Capital of France?</p>', answer(50, 'Lyon') + answer(100, 'Paris')) +
                        moodleQuestion('multichoice', 'Pick one', answer(100, 'One') + answer(0, 'Two')) +
                        moodleQuestion('shortanswer', '<p>The red planet</p>', answer(100, 'Mars')) +
                        moodleQuestion('shortanswer', 'No answer', ''),
                ),
                'text/xml',
            );

            expect(texts()).toEqual([
                ['Paris', 'Capital of France?', '', ''],
                ['Mars', 'The red planet', '', ''],
            ]);
            expect(gameMode()).toBe('0');
        });

        it('keeps only the text of a question, written so that the game shows it as written', () => {
            device.importGame(
                quiz(
                    moodleQuestion(
                        'shortanswer',
                        'Capital <b>of</b>\n<i>France</i>?',
                        answer(100, 'Paris &lt;img src="x" onerror="window.ran = true"&gt; &amp; R&D'),
                    ),
                ),
                'text/xml',
            );

            expect(texts()).toEqual([['Paris &lt;img src="x" onerror="window.ran = true"> & R&D', 'Capital of France?', '', '']]);
        });

        it('keeps the "<" of the formulas of a question and of its answer', () => {
            device.importGame(
                quiz(
                    moodleQuestion(
                        'shortanswer',
                        '<p>When is \\(x<y\\) true? As Moodle writes it: \\(x&lt;y\\)</p>',
                        answer(100, '\\(a<b\\)'),
                    ),
                ),
                'text/xml',
            );

            expect(texts()).toEqual([
                ['\\(a&lt;b\\)', 'When is \\(x&lt;y\\) true? As Moodle writes it: \\(x&lt;y\\)', '', ''],
            ]);
        });

        it('makes a pair of each glossary entry, keeping the "<" of a formula and joining its lines', () => {
            device.importGame(
                glossary(
                    entry('Order', '<p>\\(x<y\\) when y is greater</p>') +
                        entry('Water', '<p>H<sub>2</sub>O</p>\n<p>A liquid</p>') +
                        entry('AT&T', '<p>A company</p>') +
                        entry('Empty', ''),
                ),
                'text/xml',
            );

            expect(texts()).toEqual([
                ['Order', '\\(x&lt;y\\) when y is greater', '', ''],
                ['Water', 'H2O A liquid', '', ''],
                ['AT&T', 'A company', '', ''],
            ]);
            expect(gameMode()).toBe('0');
        });

        it('warns when a file has no short answer question', () => {
            device.wordsGame = [question('Old', 'Viejo')];

            device.importGame(quiz(moodleQuestion('multichoice', 'Pick one', answer(100, 'One'))), 'text/xml');

            expect(texts()).toEqual([['Old', 'Viejo', '', '']]);
            expect(eXe.app.getLastAlert()).toBe(noQuestions);
        });
    });

    describe('text file export', () => {
        it('writes a line for each question, with the cards the game mode uses', () => {
            const lines = device.getLinesQuestions(
                [question('Sol', 'Sun', 'Soleil', 'Sonne'), question(' Luna ', 'Moon', 'Lune')],
                1,
            );

            expect(lines).toEqual(['Sol#Sun#Soleil', 'Luna#Moon#Lune']);
        });

        it('leaves out a question with a card that has no text', () => {
            const imageOnly = question('Sol', '', 'Soleil');
            imageOnly.data[1].url = 'files/sun.png';

            expect(device.getLinesQuestions([imageOnly, question('Luna', 'Moon', 'Lune')], 1)).toEqual([
                'Luna#Moon#Lune',
            ]);
        });

        it('writes a "#" in a text as &num;, and an &num; that it has with one more "amp;"', () => {
            const [line] = device.getLinesQuestions([question('C#', 'H&#8322;O, \\(\\#\\), &num; and &amp;num;')], 0);

            expect(line).toBe('C&num;#H&&num;8322;O, \\(\\&num;\\), &amp;num; and &amp;amp;num;');
            expect(line.split('#')).toHaveLength(2);
        });

        it('reads an exported file back into the same questions', () => {
            // The sanitizer keeps harmless formatting, as DOMPurify does.
            window.SanitizeHtml = { sanitizeImportedHtml: html => html };
            const questions = [
                question('Sol', 'Sun', 'Soleil'),
                question('H<sub>2</sub>O', 'Water', 'Agua'),
                question('3 < 5', 'R&D', 'Tom &amp; Jerry'),
                question('C#', 'A <a href="#top">language</a>', '\\(\\#\\)'),
                question('H&#8322;O', '&num; and #', '&amp;num; and &amp;amp;num;'),
            ];

            device.importText(device.getLinesQuestions(questions, 1).join('\n'));

            expect(texts()).toEqual(questions.map(q => q.data.map(card => card.eText)));
            expect(gameMode()).toBe('1');
        });

        describe('the export button', () => {
            const downloadBlob = () => global.$exeDevicesEdition.iDevice.gamification.share.downloadBlob;

            /** The form's fields for the cards of the question shown, with these texts typed in them. */
            const typeInForm = (...cardTexts) => {
                const fields = 'XImage YImage Author Alt URLImage URLAudio Text Color BackColor'.split(' ');
                jq('body').append(
                    [0, 1, 2, 3].flatMap(k => fields.map(field => `<input id="descubreE${field}-${k}">`)).join(''),
                );
                cardTexts.forEach((text, k) => jq(`#descubreEText-${k}`).val(text));
            };

            beforeEach(() => {
                device.wordsGame = [question('Sol', 'Sun'), question('Luna', 'Moon')];
                device.active = 1;
            });

            it('exports the question shown as it is in the form, as saving does', async () => {
                typeInForm('Tierra', 'Earth');
                // The rest of the form is checked as when saving, which these tests do not build.
                vi.spyOn(device, 'validateData').mockImplementation(() => ({
                    wordsGame: device.wordsGame,
                    gameMode: 0,
                }));

                expect(device.exportQuestions()).toBe(true);

                expect(await downloadBlob().mock.calls[0][0].text()).toBe('Sol#Sun\nTierra#Earth');
            });

            it('exports nothing while the question shown is incomplete', () => {
                device.setMessagesInfo();
                typeInForm('Tierra', '');
                const validateData = vi.spyOn(device, 'validateData');

                expect(device.exportQuestions()).toBe(false);

                expect(validateData).not.toHaveBeenCalled();
                expect(downloadBlob()).not.toHaveBeenCalled();
                expect(eXe.app.getLastAlert()).toBe(device.msgs.msgCompleteData);
            });
        });
    });
});
