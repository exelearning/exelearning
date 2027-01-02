/**
 * Unit tests for the mathproblems iDevice (export/runtime).
 *
 * common.js derives completion from `gameOver === true || auto !== true`, and
 * updateScore reports automatically, so without the flag a page carrying a
 * mathproblems stayed `incomplete` in the LMS however well the learner did:
 * the gameOver() that runs after the reveal delay comes too late for the
 * report that carries the final score.
 */

/* eslint-disable no-undef */
import '../../../../../../../public/vitest.setup.js';

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function loadExportIdevice(code) {
    const modifiedCode = code
        .replace(/var\s+\$eXeMathProblems\s*=/, 'global.$eXeMathProblems =')
        .replace(
            /\$\(function\s*\(\)\s*\{\s*\$eXeMathProblems\.init\(\);\s*\}\);?/g,
            ''
        );

    // eslint-disable-next-line no-eval
    (0, eval)(modifiedCode);
    return global.$eXeMathProblems;
}

describe('mathproblems iDevice export', () => {
    let $eXeMathProblems;

    beforeEach(() => {
        global.$eXeMathProblems = undefined;
        const code = readFileSync(join(__dirname, 'mathproblems.js'), 'utf-8');
        $eXeMathProblems = loadExportIdevice(code);
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    describe('completion on the last question', () => {
        function setupAnswer(overrides) {
            document.body.innerHTML = `
                <div id="mthpMainContainer-0">
                    <div id="mthpPHits-0"></div>
                    <div id="mthpPErrors-0"></div>
                    <div id="mthpPScore-0"></div>
                    <div id="mthpRepeatActivity-0"></div>
                </div>`;
            $eXeMathProblems.initialScore = '';
            $eXeMathProblems.options[0] = Object.assign(
                {
                    id: 0,
                    isScorm: 1,
                    scorm: { repeatActivity: true },
                    gameOver: false,
                    hits: 2,
                    errors: 0,
                    numberQuestions: 3,
                    obtainedClue: false,
                    itinerary: { showClue: false, percentageClue: 0, clueGame: '' },
                    msgs: { msgYouScore: 'Score', msgInformation: 'info' },
                },
                overrides
            );
            vi.spyOn($eXeMathProblems, 'getMessageAnswer').mockReturnValue('');
            vi.spyOn($eXeMathProblems, 'sendScore').mockImplementation(() => {});
            vi.spyOn($eXeMathProblems, 'showMessage').mockImplementation(() => {});
            vi.spyOn($eXeMathProblems, 'saveEvaluation').mockImplementation(() => {});
        }

        it('marks the activity finished when no questions are left', () => {
            // 2 hits + this one = 3 of 3.
            setupAnswer({ hits: 2, errors: 0, numberQuestions: 3 });

            $eXeMathProblems.updateScore(true, 0);

            expect($eXeMathProblems.options[0].gameOver).toBe(true);
        });

        // Running out of questions through errors ends the attempt just the same.
        it('marks it finished when the last question is answered wrongly', () => {
            setupAnswer({ hits: 1, errors: 1, numberQuestions: 3 });

            $eXeMathProblems.updateScore(false, 0);

            expect($eXeMathProblems.options[0].gameOver).toBe(true);
        });

        // An intermediate answer must not close the attempt: the page would go
        // to passed/failed while the learner is still playing.
        it('leaves the activity unfinished while questions remain', () => {
            setupAnswer({ hits: 0, errors: 0, numberQuestions: 3 });

            $eXeMathProblems.updateScore(true, 0);

            expect($eXeMathProblems.options[0].gameOver).toBe(false);
        });

        it('raises the flag before it reports, so the two cannot disagree', () => {
            setupAnswer({ hits: 2, errors: 0, numberQuestions: 3 });
            let flagWhenReported;
            $eXeMathProblems.sendScore.mockImplementation(() => {
                flagWhenReported = $eXeMathProblems.options[0].gameOver;
            });

            $eXeMathProblems.updateScore(true, 0);

            expect($eXeMathProblems.sendScore).toHaveBeenCalledWith(true, 0);
            expect(flagWhenReported).toBe(true);
        });
    });

    // Saving an iDevice, opening its page or finishing a game draws the numbers
    // of every problem. That used to look for three wrong answers within 30% of
    // the solution, in a loop that never ended when there were not three to be
    // found: the page froze with nothing in the console (#2983).
    describe('drawing the problems', () => {
        // Far more draws than any of these problems needs. Failing at the limit
        // reports an endless loop, which would hang the test run instead.
        const MAX_DRAWS = 1000;

        beforeEach(() => {
            const random = Math.random;
            let draws = 0;
            vi.spyOn(Math, 'random').mockImplementation(() => {
                if (++draws > MAX_DRAWS) throw new Error('Endless loop drawing the problems');
                return random();
            });
        });

        function drawProblem(formula, overrides) {
            const question = Object.assign(
                { formula, wordingseg: `<p>${formula}</p>`, min: 1, max: 10, decimals: 0 },
                overrides
            );
            $eXeMathProblems.loadProblems({ questions: [question] });
            return question;
        }

        it.each([
            ['zero', '{a}-{a}', '0'],
            ['zero without variables', '5-5', '0'],
            ['a positive number close to zero', '{a}/{a}/50', '0.02'],
            ['a negative number close to zero', '{a}/{a}/-20', '-0.05'],
            ['several numbers, one of them zero', '{a}-{a}|{a}/{a}', '0|1'],
            ['any other number', '{a}/{a}*12', '12'],
        ])('finishes when the solution is %s', (_case, formula, solution) => {
            expect(drawProblem(formula).solution).toBe(solution);
        });

        // {a} is 4 and {b} is 3, 4 or 5. Zero used to be the right answer of a
        // square root of a negative number, and infinity the one of a division
        // by zero.
        it.each([
            ['a division by zero', '{a}/({a}-{b})', 0.5, 0.9, '-4', '4/(4-5)'],
            ['the square root of a negative number', 'Math.sqrt({a}-{b})', 0.9, 0, '1', 'Math.sqrt(4-3)'],
            ['a second answer without a solution', '{a}|{a}/({a}-{b})', 0.5, 0, '4|4', '4|4/(4-3)'],
        ])('draws other numbers after %s', (_case, formula, first, second, solution, wording) => {
            for (const draw of [0, first, 0, second]) Math.random.mockReturnValueOnce(draw);
            const question = drawProblem(formula, {
                definedVariables: true,
                domains: [
                    { name: 'a', value: '4' },
                    { name: 'b', value: '3 - 5' },
                ],
            });

            expect(question.solution).toBe(solution);
            expect(question.wording).toBe(`<p>${wording}</p>`);
        });

        // Only the last of the thousand numbers has a solution.
        it('finds the numbers of a formula that hardly ever has a solution', () => {
            for (let draw = 0; draw < 500; draw++) Math.random.mockReturnValueOnce(draw / 1000);
            Math.random.mockReturnValueOnce(1 - Number.EPSILON);

            const question = drawProblem('Math.sqrt({a}-1000)', { max: 1000 });

            expect(question.solution).toBe('0');
            expect(question.wording).toBe('<p>Math.sqrt(1000-1000)</p>');
        });

        describe('when a formula never has a solution', () => {
            const impossible = ['{a}/({a}-{a})', 'Math.sqrt(-{a})', '{a}|{a}/0', '{base}*2', '({a}+1', 'sqrt({a})'];
            const draw = (...formulas) => {
                const options = {
                    questions: formulas.map(formula => ({ formula, wordingseg: formula, min: 2, max: 2, decimals: 0 })),
                };
                $eXeMathProblems.loadProblems(options);
                return options.questions;
            };

            beforeEach(() => {
                // It takes all the draws to know it.
                Math.random.mockImplementation(() => 0.5);
            });

            // A formula that is not correct stopped the activity from loading,
            // and the ones after it on the page.
            it.each(impossible)('leaves out the question of %s, and keeps the others', formula => {
                expect(draw('{a}+1', formula, '{a}+2').map(({ wording, solution }) => [wording, solution])).toEqual([
                    ['2+1', '3'],
                    ['2+2', '4'],
                ]);
            });

            it.each(['{a}/({a}-{a})', 'Math.sqrt(-{a})', 'sqrt({a})'])('has no right answer, and does not show one, if %s is the only question', formula => {
                const questions = draw(formula);
                $eXeMathProblems.options[0] = {
                    questions,
                    activeQuestion: 0,
                    errorType: 1,
                    errorRelative: 0.5,
                    showSolution: true,
                    msgs: { msgSuccesses: 'Right', msgFailures: 'Wrong', msgNotCorrect: 'The right answer is:' },
                };

                expect(questions).toHaveLength(1);
                expect(['0', '1', '2', 'NaN'].filter(answer => $eXeMathProblems.validateAnswers(answer, 0))).toEqual([]);
                expect($eXeMathProblems.getMessageAnswer(false, 0)).toBe('Wrong');
            });
        });

        it('keeps the numbers of a question that finds no others to play again', () => {
            const options = {
                questions: [{ formula: 'Math.sqrt({a}-5)', wordingseg: '{a}', min: 1, max: 9, decimals: 0 }],
            };
            Math.random.mockReturnValueOnce(1 - Number.EPSILON);
            $eXeMathProblems.loadProblems(options);
            Math.random.mockImplementation(() => 0);
            $eXeMathProblems.loadProblems(options);

            expect(options.questions).toMatchObject([{ wording: '9', solution: '2' }]);
        });

        // The editor refuses it now, but there may be projects with it. It
        // stopped the activity from loading, and the ones after it on the page.
        it('draws a variable that only the second answer has', () => {
            const question = drawProblem('{a}+{b}|{a}+{c}', { wordingseg: '<p>{a} + {b} + {d}</p>', min: 2, max: 2 });

            expect(question.solution).toBe('4|4');
            expect(question.wording).toBe('<p>2 + 2 + {d}</p>');
        });

        it('finishes when the domain of the variables gives zero', () => {
            const question = drawProblem('{a}*{b}', {
                definedVariables: true,
                domains: [
                    { name: 'a', value: '0' },
                    { name: 'b', value: '1 - 5' },
                ],
            });

            expect(question.solution).toBe('0');
        });

        // The problems of the issue: the imaginary part of a product and a
        // difference of squares are zero for some of the numbers drawn, so the
        // more problems there were, the sooner one of them froze the page.
        it('draws an activity whose problems may or may not give zero', () => {
            const formulas = ['{a}*{c}+{b}*{d}', '{b}*{c}-{a}*{d}', '{a}*{a}-{b}*{b}', '{a}**2-{b}**2', '{a}-{b}'];

            for (let round = 0; round < 20; round++) {
                for (const formula of formulas) {
                    const question = drawProblem(formula, { max: 2 });

                    expect(question.wording).not.toContain('{');
                    expect(Number.isFinite(Number(question.solution))).toBe(true);
                }
            }
        });

        it('accepts zero as the answer of a problem whose solution is zero', () => {
            const question = drawProblem('{a}-{a}');
            $eXeMathProblems.options[0] = { questions: [question], activeQuestion: 0, errorType: 0 };

            expect($eXeMathProblems.validateAnswers('0', 0)).toBe(true);
            expect($eXeMathProblems.validateAnswers('1', 0)).toBe(false);
        });

        it.each([
            ['subtracts it', '{a}-{b}', '8'],
            ['changes its sign', '-{b}*{a}', '15'],
            ['raises it to a power', '{b}**2-{a}|{b}**2+{a}', '4|14'],
            ['raises it after an operator', '{a} + {b}**2|{a}*{b}**2|{a}/{b}**2|{a}%{b}**2', '14|45|0.56|5'],
            ['raises it inside parentheses', '({b}**2-{a})|Math.max({a},{b}**2)', '4|9'],
            ['takes its sign as the operator', '{a}{b}|{b}{b}|({a}){b}', '2|-6|2'],
            ['uses it as part of a longer number', '{b}000+{b}.{a}+{b}{a}', '-3038.5'],
            ['subtracts that longer number', '{a}-{b}000|{a}-{b}.5|{a}-{b}{a}|{a} - {b}0**2', '3005|8.5|40|-895'],
            ['compares it', '{b}>{a}?{a}:{b}**2|{a}>{b}&&{b}**2', '9|9'],
        ])('accepts a negative number when the formula %s', (_case, formula, solution) => {
            const question = drawProblem(formula, {
                definedVariables: true,
                domains: [
                    { name: 'a', value: '5' },
                    { name: 'b', value: '-3' },
                ],
            });

            expect(question.solution).toBe(solution);
        });

        it.each([
            ['1 to 10', { min: 1, max: 10 }, '1', '10'],
            ['5 to 10', { min: 5, max: 10 }, '5', '10'],
            ['0 to 5', { min: 0, max: 5 }, '0', '5'],
            ['5 to 5', { min: 5, max: 5 }, '5', '5'],
            ['-5 to -1', { min: -5, max: -1 }, '-5', '-1'],
            ['10 to 5', { min: 10, max: 5 }, '5', '10'],
            ['5 to 10 with decimals', { min: 5, max: 10, decimals: 2 }, '5', '10'],
        ])('draws from the smallest to the highest number of the range %s', (_range, range, smallest, highest) => {
            Math.random.mockReturnValueOnce(0);
            expect(drawProblem('{a}', range).solution).toBe(smallest);

            Math.random.mockReturnValueOnce(1 - Number.EPSILON);
            expect(drawProblem('{a}', range).solution).toBe(highest);
        });

        it.each([
            ['0 - 0.3', [0, 0.1, 0.2, 0.3]],
            ['-0.3 - 0.3', [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3]],
            ['0 - 0.6 # 0.2', [0, 0.2, 0.4, 0.6]],
            ['0 - 1 # 0.4', [0, 0.4, 0.8]],
            ['0 - 0.4, !0.1 - 0.3', [0, 0.4]],
            ['1 - 4, !2', [1, 3, 4]],
            ['7, 1 - 3, 2', [7, 1, 2, 3]],
            ['1 - 9, !1 - 9 # 2', [2, 4, 6, 8]],
            ['2 - 4.0', [2, 3, 4]],
            ['1 - 3, !1 - 5', []],
            // Adding one to these did not change them, so the loop never ended.
            ['9007199254740990 - 9007199254740991 # 1', [9007199254740990, 9007199254740991]],
            ['9007199254740991 - 9007199254740992', [9007199254740991, 9007199254740992]],
        ])('lists the numbers of the domain %s', (domain, numbers) => {
            expect($eXeMathProblems.getDomainNumbers(domain)).toEqual(numbers);
        });

        it('draws every number of a domain', () => {
            const drawn = new Set();
            for (let i = 0; i < 100; i++) {
                Math.random.mockReturnValueOnce(i / 100);
                const domains = [{ name: 'a', value: '1 - 5, !2' }];
                drawn.add(drawProblem('{a}', { definedVariables: true, domains }).solution);
            }

            expect([...drawn]).toEqual(['1', '3', '4', '5']);
        });

        it('draws a question whose text is missing', () => {
            expect(drawProblem('5-5', { wordingseg: undefined })).toMatchObject({ solution: '0', wording: '' });
        });

        // 3.toFixed(1) is not correct either, so it is not a matter of the sign.
        it('does not correct a formula only for its negative numbers', () => {
            const numbers = { '{a}': -3, '{b}': 3 };

            expect($eXeMathProblems.replaceInFormula('{a}.toFixed(1)+{b}.toFixed(1)', numbers)).toBe(
                '-3.toFixed(1)+3.toFixed(1)'
            );
        });

        // JavaScript writes it as -1e-7.
        it('subtracts a very small negative number', () => {
            const domains = [{ name: 'a', value: '-0.0000001' }];

            expect(drawProblem('5-{a}*10000000', { definedVariables: true, domains }).solution).toBe('6');
        });

        it('draws 1 when all the numbers are excluded, as in the projects that have it', () => {
            const domains = [{ name: 'a', value: '!3' }];

            expect(drawProblem('{a}', { definedVariables: true, domains }).solution).toBe('1');
        });

        it('takes only some numbers of a domain that is too long to list', () => {
            let draws = 0;
            Math.random.mockImplementation(() => (draws++ % 1000) / 1000);

            const numbers = $eXeMathProblems.getDomainNumbers('1 - 1000000000, !500000001, 7');

            expect(numbers).toHaveLength(1000);
            expect(Math.max(...numbers)).toBe(999000001);
            expect(numbers).toContain(7);
            expect(numbers).not.toContain(500000001);
        });
    });

    // A relative margin was negative with a negative solution, so not even the
    // exact answer was right.
    describe('the margin of error', () => {
        it.each([
            ['10 % of 10', { errorType: 1, errorRelative: 0.1 }, '10', ['9', '10', '11'], ['8.99', '11.01']],
            ['10 % of -10', { errorType: 1, errorRelative: 0.1 }, '-10', ['-9', '-10', '-11'], ['-8.99', '-11.01', '10']],
            ['10 % of 0.7', { errorType: 1, errorRelative: 0.1 }, '0.7', ['0.63', '0.77'], ['0.62', '0.78']],
            ['0.05', { errorType: 2, errorAbsolute: 0.05 }, '12.35', ['12.3', '12.4'], ['12.29', '12.41']],
            ['nothing', { errorType: 0 }, '-10', ['-10'], ['-9.99', '-10.01', '10']],
        ])('accepts the answers up to %s away, and no others', (_margin, margin, solution, right, wrong) => {
            const isRight = answer => {
                $eXeMathProblems.options[0] = { questions: [{ solution }], activeQuestion: 0, ...margin };
                return $eXeMathProblems.validateAnswers(answer, 0);
            };

            expect(right.filter(isRight)).toEqual(right);
            expect(wrong.filter(isRight)).toEqual([]);
        });

        // -10 is near both solutions, and -9 only near the first one.
        it.each([
            ['-10|-11', ['-9|-10', '-10|-9', '-10|-11', '-12|-11', '-10', '-12'], ['-9|-9.5', '-9|-8', '-10|-11|-10.5', '-13']],
            ['10|11|12', ['9|10|11', '11|10|9', '10|11|9', '11|9|10'], ['9|9.5|12', '9|10|14']],
        ])('takes the answers to %s in any order', (solution, right, wrong) => {
            const isRight = answer => {
                $eXeMathProblems.options[0] = {
                    questions: [{ solution }],
                    activeQuestion: 0,
                    errorType: 1,
                    errorRelative: 0.1,
                };
                return $eXeMathProblems.validateAnswers(answer, 0);
            };

            expect(right.filter(isRight)).toEqual(right);
            expect(wrong.filter(isRight)).toEqual([]);
        });
    });

    // Each question is followed by a wait that shows its solution. A second
    // step during that wait, or a second wait, used to skip a question.
    describe('going on to the next question', () => {
        beforeEach(() => {
            vi.useFakeTimers();
            vi.spyOn($eXeMathProblems, 'uptateTime').mockImplementation(() => {});
            vi.spyOn($eXeMathProblems, 'gameOver').mockImplementation(() => {});
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        /** Plays questions of five seconds that show their solution for three. */
        function play(...solutions) {
            $eXeMathProblems.options[0] = {
                questions: solutions.map((solution, n) => ({
                    solution,
                    wording: `Question ${n + 1}`,
                    textFeedBack: '',
                    time: 5,
                })),
                showSolution: true,
                timeShowSolution: 3,
                itinerary: {},
                scorm: {},
                msgs: { msgSuccesses: '', msgFailures: '', msgIndicateWord: 'Please write the answer' },
            };
            document.body.innerHTML = $eXeMathProblems.createInterfaceMathP(0);
            $eXeMathProblems.addEvents(0);
            $eXeMathProblems.startGame(0);
        }

        function reply(answer) {
            $('#mthpEdAnswer-0').val(answer);
            $('#mathBtnReply-0').trigger('click');
        }

        const shown = () => $('#mthpMultimedia-0').text();

        it('shows it after the solution', () => {
            play('1', '2', '3');
            reply('1');

            vi.advanceTimersByTime(2999);
            expect(shown()).toBe('Question 1');
            vi.advanceTimersByTime(1);
            expect(shown()).toBe('Question 2');
        });

        it('skips none when moving on while the solution is shown', () => {
            play('1', '2', '3');
            reply('1');

            $('#mthpBtnMoveOn-0').trigger('click');
            expect(shown()).toBe('Question 2');
            vi.advanceTimersByTime(3000);
            expect(shown()).toBe('Question 2');
        });

        it('ends the game once when moving on from the last solution', () => {
            play('1');
            reply('1');

            $('#mthpBtnMoveOn-0').trigger('click');
            vi.advanceTimersByTime(3000);

            expect($eXeMathProblems.gameOver).toHaveBeenCalledTimes(1);
        });

        it('ends the game once when the time of the last answer runs out', () => {
            play('1');
            $('#mthpEdAnswer-0').val('1');

            vi.advanceTimersByTime(5000 + 3000);

            expect($eXeMathProblems.gameOver).toHaveBeenCalledTimes(1);
        });

        it.each([
            ['the answer', '1', 1],
            ['nothing', '', 0],
            ['an unfinished answer', '1+', 0],
        ])('skips none when the time runs out with %s written', (_case, answer, hits) => {
            play('1', '2', '3');
            $('#mthpEdAnswer-0').val(answer);

            vi.advanceTimersByTime(5000);
            expect($eXeMathProblems.options[0].hits).toBe(hits);
            expect(shown()).toBe('Question 1');
            // It is too late to ask for the answer.
            expect($('#mthpMessage-0').text()).not.toContain('Please write');
            // And to answer.
            expect($('#mthpEdAnswer-0').prop('disabled')).toBe(true);
            reply('1');
            expect($eXeMathProblems.options[0]).toMatchObject({ hits, errors: 0 });
            vi.advanceTimersByTime(3000);
            expect(shown()).toBe('Question 2');
            expect($('#mthpEdAnswer-0').prop('disabled')).toBe(false);
            reply('2');
            expect($eXeMathProblems.options[0].hits).toBe(hits + 1);
        });

        // As with its clock, below.
        it("leaves the next page's game alone while the solution is shown", () => {
            play('1');
            reply('1');
            play('1', '2');

            vi.advanceTimersByTime(3000);

            expect($eXeMathProblems.gameOver).not.toHaveBeenCalled();
            expect(shown()).toBe('Question 1');
        });

        it.each(['1.5|2.5', '1,5|2,5', '2,5|1.5'])('accepts two answers written as %s', answer => {
            play('1.5|2.5', '2');
            reply(answer);

            expect($eXeMathProblems.options[0]).toMatchObject({ hits: 1, errors: 0 });
        });

        it.each([
            ['right', 'only one of two solutions', '2.5', { hits: 1, errors: 0 }],
            ['wrong', 'one of two solutions and another number', '2.5|3', { hits: 0, errors: 1 }],
        ])('counts as %s %s', (_result, _case, answer, score) => {
            play('1.5|2.5', '2');
            reply(answer);

            expect($eXeMathProblems.options[0]).toMatchObject(score);
        });

        it.each(['', ' ', '1-', '1|', 'x'])('asks for the answer, and waits for it, after %j', answer => {
            play('1', '2');
            reply(answer);

            expect($('#mthpMessageDiv-0').text().trim()).toBe('Please write the answer');
            vi.advanceTimersByTime(4000);
            expect(shown()).toBe('Question 1');
            reply('1');
            expect($eXeMathProblems.options[0]).toMatchObject({ hits: 1, errors: 0 });
        });
    });

    // The editor never reloads the document between pages, and a game's ids
    // are numbered by position: the next page's first game takes the ids this
    // one had. The clock used to find that game by id and run it, counting
    // down on its display and answering its question when its own time ran
    // out.
    describe('the clock of a game', () => {
        const instance = 0;

        beforeEach(() => {
            vi.useFakeTimers();
            document.body.innerHTML = `<div id="mthpMainContainer-${instance}"></div>`;
            $eXeMathProblems.options = [{ gameStarted: false, questions: [{}] }];
            for (const method of ['updateGameBoard', 'uptateTime', 'newQuestion', 'answerQuestion', 'gameOver']) {
                vi.spyOn($eXeMathProblems, method).mockImplementation(() => {});
            }
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        /** Start the game and put its first problem on the clock, as newQuestion does. */
        function startGame() {
            $eXeMathProblems.startGame(instance);
            Object.assign($eXeMathProblems.options[instance], { activeCounter: true, counter: 30 });
        }

        it('counts down on its own game', () => {
            startGame();

            vi.advanceTimersByTime(3000);

            expect($eXeMathProblems.uptateTime).toHaveBeenLastCalledWith(27, instance);
        });

        it('answers its own problem when the time runs out', () => {
            startGame();

            vi.advanceTimersByTime(30000);

            expect($eXeMathProblems.answerQuestion).toHaveBeenCalledWith(instance);
        });

        it("leaves the next page's game alone, though it takes the same ids", () => {
            startGame();
            vi.advanceTimersByTime(1000);

            // The author moves to another page, whose first game is numbered the same.
            document.body.innerHTML = `<div id="mthpMainContainer-${instance}"></div>`;
            $eXeMathProblems.options[instance] = { gameStarted: true, activeCounter: true, counter: 30 };
            $eXeMathProblems.uptateTime.mockClear();
            vi.advanceTimersByTime(60000);

            expect($eXeMathProblems.uptateTime).not.toHaveBeenCalled();
            expect($eXeMathProblems.answerQuestion).not.toHaveBeenCalled();
            expect($eXeMathProblems.options[instance].counter).toBe(30);
        });
    });
});

describe('mathproblems minimum score notice', () => {
    it('asks for the notice right after its interface replaces the stored data', () => {
        const source = readFileSync(join(__dirname, 'mathproblems.js'), 'utf-8');
        const loadGame = source.slice(source.indexOf('loadGame: function'));

        // The main container comes with the interface, so from that line on the
        // notice can go right before it, below the instructions.
        expect(loadGame).toMatch(
            /mOption\.main = [^\n]+[\s\S]*?dl\.before\(\w+\)\.remove\(\);\s*\$exeDevices\.iDevice\.gamification\.report\.showPassScoreNotice\(mOption\);/
        );
    });
});
