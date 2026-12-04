/* eslint-disable no-undef */
import '../../../../../../../public/vitest.setup.js';

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function loadExportIdevice(code) {
    const modifiedCode = code
        .replace(/var\s+\$eXeSopa\s*=/, 'global.$eXeSopa =')
        .replace(/\$\(function\s*\(\)\s*\{\s*\$eXeSopa\.init\(\);\s*\}\);?/g, '');

    // eslint-disable-next-line no-eval
    (0, eval)(modifiedCode);
    return global.$eXeSopa;
}

describe('word-search iDevice export', () => {
    let $eXeSopa;
    let originalMedia;
    let originalReport;
    let originalSendScoreNew;

    beforeEach(() => {
        global.$eXeSopa = undefined;
        originalMedia = global.$exeDevices.iDevice.gamification.media;
        originalReport = global.$exeDevices.iDevice.gamification.report;
        originalSendScoreNew =
            global.$exeDevices.iDevice.gamification.scorm.sendScoreNew;
        global.$exeDevices.iDevice.gamification.media = {
            stopSound: vi.fn(),
        };
        global.$exeDevices.iDevice.gamification.report = {
            saveEvaluation: vi.fn(),
        };
        global.$exeDevices.iDevice.gamification.scorm.sendScoreNew = vi.fn();

        const code = readFileSync(join(__dirname, 'word-search.js'), 'utf-8');
        $eXeSopa = loadExportIdevice(code);
    });

    afterEach(() => {
        global.$exeDevices.iDevice.gamification.media = originalMedia;
        global.$exeDevices.iDevice.gamification.report = originalReport;
        global.$exeDevices.iDevice.gamification.scorm.sendScoreNew =
            originalSendScoreNew;
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    // The countdown indicator is shown exactly when the activity has a time
    // limit. It used to be half-shown without one: the counter was hidden but
    // the clock icon was not, leaving a clock that never moved next to nothing.
    describe('countdown indicator visibility', () => {
        function setupInstance(time) {
            document.body.innerHTML = `
                <div class="idevice_node"><div id="sopaMainContainer-0">
                    <strong id="sopaPTimeTitle-0"></strong>
                    <div id="sopaPTimeIcon-0" class="exeQuextIcons-Time"></div>
                    <p id="sopaPTime-0"></p>
                    <a id="sopaStartGame-0"></a>
                    <div id="sopaDivImgHome-0"></div>
                </div></div>`;
            global.$exeDevices.iDevice.gamification.report.updateEvaluationIcon =
                vi.fn();
            global.$exeDevices.iDevice.gamification.scorm.registerActivity =
                vi.fn();
            $eXeSopa.instances[0] = {
                itinerary: { showCodeAccess: false, clueGame: 'clue' },
                wordsGame: ['a', 'b'],
                msgs: { mgsGameStart: 'start', msgInformation: 'info' },
                numberQuestions: 2,
                instructions: '',
                time,
                isScorm: 1,
                showResolve: false,
            };
            vi.spyOn($eXeSopa, 'removeEvents').mockImplementation(() => {});
            vi.spyOn($eXeSopa, 'showMessage').mockImplementation(() => {});
        }

        function indicatorDisplays() {
            return [
                $('#sopaPTimeTitle-0').css('display'),
                $('#sopaPTimeIcon-0').css('display'),
                $('#sopaPTime-0').css('display'),
            ];
        }

        it('shows label, icon and counter on a timed activity', () => {
            vi.useFakeTimers();
            setupInstance(60);

            $eXeSopa.addEvents(0);

            for (const display of indicatorDisplays()) {
                expect(display).not.toBe('none');
            }
            // The activity is still playable: the Start button stays visible.
            expect($('#sopaStartGame-0').css('display')).not.toBe('none');

            vi.clearAllTimers();
            vi.useRealTimers();
        });

        it('hides label, icon and counter when there is no time limit', () => {
            vi.useFakeTimers();
            setupInstance(0);

            $eXeSopa.addEvents(0);

            for (const display of indicatorDisplays()) {
                expect(display).toBe('none');
            }

            vi.clearAllTimers();
            vi.useRealTimers();
        });
    });

    describe('showTimeIndicator', () => {
        beforeEach(() => {
            document.body.innerHTML = `
                <strong id="sopaPTimeTitle-3"></strong>
                <div id="sopaPTimeIcon-3"></div>
                <p id="sopaPTime-3"></p>`;
        });

        it('toggles the three pieces together', () => {
            $eXeSopa.showTimeIndicator(3, false);

            expect($('#sopaPTimeTitle-3').css('display')).toBe('none');
            expect($('#sopaPTimeIcon-3').css('display')).toBe('none');
            expect($('#sopaPTime-3').css('display')).toBe('none');

            $eXeSopa.showTimeIndicator(3, true);

            expect($('#sopaPTimeTitle-3').css('display')).not.toBe('none');
            expect($('#sopaPTimeIcon-3').css('display')).not.toBe('none');
            expect($('#sopaPTime-3').css('display')).not.toBe('none');
        });

        // Each instance owns its own indicator, so toggling one must not reach
        // the other's clock.
        it('only touches the instance it was given', () => {
            $('body').append(
                '<div id="sopaPTimeIcon-4"></div><p id="sopaPTime-4"></p>'
            );

            $eXeSopa.showTimeIndicator(3, false);

            expect($('#sopaPTimeIcon-4').css('display')).not.toBe('none');
            expect($('#sopaPTime-4').css('display')).not.toBe('none');
        });
    });

    // Only a timed activity has a start button: without a time limit the game
    // is already running when enable() finishes and the button stays hidden.
    describe('SCORM reporting when a timed game starts', () => {
        function setupInstance(overrides = {}) {
            document.body.innerHTML = `
                <div class="idevice_node">
                    <div id="sopaMainContainer-0">
                        <div id="sopaResolve-0"></div>
                        <div id="sopaMessage-0"></div>
                        <div id="sopaMultimedia-0"></div>
                        <div id="sopaDivImgHome-0"></div>
                        <div id="sopaPHits-0"></div>
                        <div id="sopaPScore-0"></div>
                        <div id="sopaStartGame-0"></div>
                        <div id="sopaPTime-0"></div>
                    </div>
                </div>`;
            $eXeSopa.instances[0] = Object.assign(
                {
                    main: 'sopaMainContainer-0',
                    instanceId: 0,
                    isScorm: 1,
                    time: 1,
                    gameStarted: false,
                    gameOver: false,
                    hits: 0,
                    score: 0,
                    showResolve: false,
                    wordsGame: [{ audio: '' }, { audio: '' }],
                    numberQuestions: 2,
                    itinerary: { showClue: false, percentageClue: 0 },
                    msgs: { msgYouScore: 'Score' },
                },
                overrides
            );
            vi.spyOn($eXeSopa, 'uptateTime').mockImplementation(() => {});
            vi.spyOn($eXeSopa, 'sendScore').mockImplementation(() => {});
            vi.useFakeTimers();
        }

        afterEach(() => {
            vi.clearAllTimers();
            vi.useRealTimers();
        });

        it('saveScormScore reports only in automatic SCORM mode', () => {
            setupInstance({ isScorm: 1 });
            $eXeSopa.saveScormScore(0);
            expect($eXeSopa.sendScore).toHaveBeenCalledWith(true, 0);

            $eXeSopa.sendScore.mockClear();
            $eXeSopa.instances[0].isScorm = 2;
            $eXeSopa.saveScormScore(0);
            expect($eXeSopa.sendScore).not.toHaveBeenCalled();
        });

        // The defect: pressing the start button left the LMS holding the
        // previous attempt's grade and status until a word was found.
        it('publishes the cleared state when a finished game is restarted', () => {
            setupInstance({ hits: 2, score: 10, gameOver: true });
            let stateWhenReported;
            $eXeSopa.sendScore.mockImplementation(() => {
                const { hits, score, gameOver, gameStarted } =
                    $eXeSopa.instances[0];
                stateWhenReported = { hits, score, gameOver, gameStarted };
            });

            $eXeSopa.startGame(0);

            expect(stateWhenReported).toEqual({
                hits: 0,
                score: 0,
                gameOver: false,
                // sendScoreNew ignores a game that reports as neither started
                // nor over.
                gameStarted: true,
            });
        });

        it('does not report a game that was already running', () => {
            setupInstance({ gameStarted: true });

            $eXeSopa.startGame(0);

            expect($eXeSopa.sendScore).not.toHaveBeenCalled();
        });

        /** The code field and the maximize link the entry drives. */
        function addCodeAccessDom(typed) {
            $('#sopaMainContainer-0').append(`
                <div id="sopaCodeAccessDiv-0"></div>
                <div id="sopaMesajeAccesCodeE-0"></div>
                <div id="sopaCubierta-0"></div>
                <div id="sopaGameContainer-0"></div>
                <a id="sopaLinkMaximize-0" href="#"></a>
                <input id="sopaCodeAccessE-0" value="${typed}" />`);
            $eXeSopa.instances[0].itinerary.showCodeAccess = true;
            $eXeSopa.instances[0].itinerary.codeAccess = 'abre';
        }

        // Without a clock the grid is live from the moment the page loads and
        // there is no play button — that one only appears with a timer — so the
        // code is the last chance to publish the opening zero.
        it('publishes the opening zero when an untimed grid is opened by code', () => {
            setupInstance({ time: 0, gameStarted: true, hits: 2, score: 10 });
            addCodeAccessDom('AbrE');

            $eXeSopa.enterCodeAccess(0);

            expect($eXeSopa.sendScore).toHaveBeenCalledWith(true, 0);
        });

        // The defect: with a clock the code only uncovered the board, leaving
        // the learner in front of a play button they had already earned. A
        // valid code is the start, as it is in every other timed iDevice.
        it('starts a timed grid when the code opens it', () => {
            setupInstance({ time: 1, gameStarted: false });
            addCodeAccessDom('abre');

            $eXeSopa.enterCodeAccess(0);

            expect($eXeSopa.instances[0].gameStarted).toBe(true);
            expect($eXeSopa.sendScore).toHaveBeenCalledWith(true, 0);
        });

        it('does not start a timed grid when the code is wrong', () => {
            setupInstance({ time: 1, gameStarted: false });
            addCodeAccessDom('nope');

            $eXeSopa.enterCodeAccess(0);

            expect($eXeSopa.instances[0].gameStarted).toBe(false);
            expect($eXeSopa.sendScore).not.toHaveBeenCalled();
        });

        it('reports nothing when the code is wrong', () => {
            setupInstance({ time: 0, gameStarted: true });
            addCodeAccessDom('nope');

            $eXeSopa.enterCodeAccess(0);

            expect($eXeSopa.sendScore).not.toHaveBeenCalled();
            expect($('#sopaCodeAccessE-0').val()).toBe('');
        });

        it('does not auto-report in manual SCORM mode', () => {
            setupInstance({ time: 0, gameStarted: true, isScorm: 2 });
            addCodeAccessDom('abre');

            $eXeSopa.enterCodeAccess(0);

            expect($eXeSopa.sendScore).not.toHaveBeenCalled();
        });
    });

    // The editor never reloads the document between pages, and a game's ids
    // are numbered by position: the next page's first game takes the ids this
    // one had. The clock used to find that game by id and run it, counting
    // down on its display and ending it when its own time ran out.
    describe('the clock of a timed game', () => {
        const instance = 0;

        beforeEach(() => {
            vi.useFakeTimers();
            document.body.innerHTML = `<div id="sopaMainContainer-${instance}"></div>`;
            $eXeSopa.instances = [{ gameStarted: false, time: 1, game: { solve: vi.fn() } }];
            for (const method of ['uptateTime', 'saveScormScore', 'gameOver']) {
                vi.spyOn($eXeSopa, method).mockImplementation(() => {});
            }
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('counts down on its own game', () => {
            $eXeSopa.startGame(instance);

            vi.advanceTimersByTime(3000);

            expect($eXeSopa.uptateTime).toHaveBeenLastCalledWith(57, instance);
        });

        it('ends its own game when the time runs out', () => {
            $eXeSopa.startGame(instance);

            vi.advanceTimersByTime(60000);

            expect($eXeSopa.gameOver).toHaveBeenCalledWith(2, instance);
        });

        it("leaves the next page's game alone, though it takes the same ids", () => {
            $eXeSopa.startGame(instance);
            vi.advanceTimersByTime(1000);

            // The author moves to another page, whose first game is numbered the same.
            document.body.innerHTML = `<div id="sopaMainContainer-${instance}"></div>`;
            $eXeSopa.instances[instance] = { gameStarted: true, activeCounter: true, counter: 240 };
            $eXeSopa.uptateTime.mockClear();
            vi.advanceTimersByTime(120000);

            expect($eXeSopa.uptateTime).not.toHaveBeenCalled();
            expect($eXeSopa.gameOver).not.toHaveBeenCalled();
            expect($eXeSopa.instances[instance].counter).toBe(240);
        });
    });

    describe('the list of words', () => {
        it('keeps a quotation mark of a word inside its value attribute', () => {
            document.body.innerHTML = '<ul id="sopaWords-0"></ul>';

            window.WordFindGame.append($('#sopaWords-0'), 'a"onclick="x', 'A <b>definition</b>', 0, false, false);

            const input = document.querySelector('#sopaWords-0 input.SSP-Word');
            expect(input.value).toBe('a"onclick="x');
            expect(input.getAttributeNames()).toEqual(['class', 'value']);
            expect(document.querySelector('#sopaWords-0 b').textContent).toBe('definition');
        });

        // A word is stored as text, as the editor shows it: imported as
        // "a&amp;lt;b", it is "a&lt;b", six characters.
        it.each(['a&lt;b', 'a&lt;b&quot;c&amp;d', 'a"b&c', 'AT&T'])(
            'keeps the stored word %s as text in both list builders',
            (word) => {
                document.body.innerHTML = '<ul id="sopaWords-0"><li id="wordAnchor"></li></ul>';

                window.WordFindGame.append($('#sopaWords-0'), word, 'Definition', 0, false, false);
                window.WordFindGame.insertWordBefore($('#wordAnchor'), word);

                for (const input of document.querySelectorAll('#sopaWords-0 input.SSP-Word')) {
                    expect(input.value).toBe(word);
                    expect(input.getAttribute('value')).toBe(word);
                    expect(input.getAttributeNames()).toEqual(['class', 'value']);
                }
                expect(document.querySelectorAll('#sopaWords-0 input.SSP-Word')).toHaveLength(2);
            },
        );
    });

    describe('playing with a quoted word', () => {
        const words = ['a"b', 'cat'];

        function createGame(instance, list = words) {
            $('body').append(`<div id="sopaMainContainer-${instance}">
                <ul id="sopaWords-${instance}"></ul>
                <div id="sopaPuzzle-${instance}"></div>
                <span id="sopaPHits-${instance}">0</span>
                <span id="sopaPScore-${instance}">0</span>
            </div>`);
            list.forEach((word, index) => {
                window.WordFindGame.append($(`#sopaWords-${instance}`), word, word, index, false, false);
            });
            $eXeSopa.instances[instance] = {
                gameOver: false,
                score: 0,
                hits: 0,
                wordsGame: list.map(word => ({ word, audio: '' })),
                itinerary: { showClue: false },
                isScorm: 0,
            };
            return new window.WordFindGame(`#sopaPuzzle-${instance}`, { instanceId: instance });
        }

        beforeEach(() => {
            // Fix the grid so mouse selection tests the runtime's word handling,
            // independently of the randomized puzzle placement.
            vi.spyOn(window.wordfind, 'newPuzzleLax').mockImplementation(() => [
                ['a', '"', 'b'],
                ['c', 'a', 't'],
            ]);
            vi.spyOn($eXeSopa, 'getMessageAnswer').mockReturnValue('Found');
            vi.spyOn($eXeSopa, 'showMessage').mockImplementation(() => {});
            vi.spyOn($eXeSopa, 'saveEvaluation').mockImplementation(() => {});
            vi.spyOn($eXeSopa, 'gameOver').mockImplementation(() => {});
        });

        it('solves quoted and ordinary words in only the requested instance', () => {
            const game = createGame(0);
            createGame(1);

            game.solve();

            expect($('#sopaWords-0 .SPP-WordFound').toArray().map(input => input.value)).toEqual(words);
            expect($('#sopaPuzzle-0 .solved')).toHaveLength(6);
            expect($('#sopaWords-1 .SPP-WordFound')).toHaveLength(0);
            expect($('#sopaPuzzle-1 .solved')).toHaveLength(0);
        });

        it('solves a word written with capitals, which the puzzle finds in lower case', () => {
            const game = createGame(0, ['a"b', 'Cat']);

            game.solve();

            expect($('#sopaWords-0 .SPP-WordFound').toArray().map(input => input.value)).toEqual(['a"b', 'Cat']);
        });

        it('scores a selected quoted word, then an ordinary word, without touching another instance', () => {
            createGame(0);
            createGame(1);
            const selectRow = row => {
                const cells = $(`#sopaPuzzle-0 .SPP-PuzzleSquare[y="${row}"]`);
                cells.eq(0).trigger('mousedown');
                cells.eq(1).trigger('mouseenter');
                cells.eq(2).trigger('mouseenter').trigger('mouseup');
            };

            selectRow(0);

            expect($eXeSopa.instances[0]).toMatchObject({ hits: 1, score: 5 });
            expect($('#sopaPHits-0').text()).toBe('1');
            expect($('#sopaPScore-0').text()).toBe('5');
            expect($('#sopaWords-0 .SPP-WordFound').val()).toBe('a"b');
            expect($('#sopaWords-0 .SPP-WordFound')).toHaveLength(1);
            expect($eXeSopa.gameOver).not.toHaveBeenCalled();

            selectRow(1);

            expect($eXeSopa.instances[0]).toMatchObject({ hits: 2, score: 10 });
            expect($('#sopaWords-0 .SPP-WordFound')).toHaveLength(2);
            expect($eXeSopa.saveEvaluation).toHaveBeenCalledTimes(2);
            expect($eXeSopa.gameOver).toHaveBeenCalledWith(0, 0);
            expect($eXeSopa.instances[1]).toMatchObject({ hits: 0, score: 0 });
            expect($('#sopaWords-1 .SPP-WordFound')).toHaveLength(0);
        });
    });
});

describe('word-search minimum score notice', () => {
    it('asks for the notice right after its interface replaces the stored data', () => {
        const source = readFileSync(join(__dirname, 'word-search.js'), 'utf-8');
        const loadGame = source.slice(source.search(/\bloadGame: function/));

        // The main container comes with the interface, so from that line on the
        // notice can go right before it, below the instructions.
        expect(loadGame).toMatch(
            /mOption\.main = [^\n]+[\s\S]*?dl\.before\(\w+\)\.remove\(\);\s*\$exeDevices\.iDevice\.gamification\.report\.showPassScoreNotice\(mOption\);/
        );
    });
});
