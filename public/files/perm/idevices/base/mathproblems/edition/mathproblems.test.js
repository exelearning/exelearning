/**
 * Unit tests for the mathproblems iDevice edition code.
 *
 * They exercise the edition lifecycle: the formula listener is delegated on
 * `document` and the question importer owns a `FileReader`, so both must be
 * released when the editor closes rather than surviving into a later edition.
 */

/* eslint-disable no-undef */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('mathproblems iDevice (edition)', () => {
    let $exeDevice;

    beforeEach(() => {
        global.$exeDevice = undefined;
        $exeDevice = global.loadIdevice(join(__dirname, 'mathproblems.js'));

        global.$exeDevicesEdition.iDevice.gamification.itinerary = {
            addEvents: vi.fn(),
            setValues: vi.fn(),
        };

        document.body.innerHTML = `
            <form id="mathproblemsQEIdeviceForm">
                <div id="eXeGameExportImport">
                    <input type="file" id="eXeGameImportGame" />
                    <button id="eXeGameExportQuestions"></button>
                </div>
                <input type="text" id="eCQformula" />
                <div id="eQCVariablesContainer"></div>
                <div id="eCQAleaContainer"></div>
                <input type="checkbox" id="eCQDefinidedVariables" />
                <input type="text" id="eCQTime" />
                <button id="eCQAdd"></button>
                <button id="eCQPaste"></button>
            </form>`;
    });

    afterEach(() => {
        if (!$exeDevice.$lifecycle.isDestroyed()) $exeDevice.$lifecycle.destroy();
        delete global.$exeDevicesEdition.iDevice.gamification.itinerary;
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    describe('i18n', () => {
        it('has category and name defined', () => {
            expect($exeDevice.i18n.category).toBeDefined();
            expect($exeDevice.i18n.name).toBeDefined();
        });
    });

    describe('updateVariables', () => {
        it('creates one input per placeholder found in the formula', () => {
            $('#eCQformula').val('{a} + {b} - {a}');

            $exeDevice.updateVariables();

            expect($('#eQCVariablesContainer .MTOE-ValuesInput').length).toBe(2);
        });

        const write = (field, text) => $(field).val(text).trigger('input');
        const domains = () => $('.MTOE-ValuesInput').map((_i, field) => field.value).get();

        // The fields are drawn again with each key, and they came back empty.
        it('keeps the domains while the formula is written again', () => {
            $exeDevice.addEvents();
            write('#eCQformula', '{a}-{b}');
            write($('.MTOE-ValuesInput').eq(0), '1 - 5');
            write($('.MTOE-ValuesInput').eq(1), '-3');

            for (const formula of ['{a}-{b', '', '{b}', '{b}*{a}+{c}']) write('#eCQformula', formula);

            expect(domains()).toEqual(['-3', '1 - 5', '']);
        });

        it('shows the domains of each question, and none in a new one', () => {
            vi.spyOn($exeDevice, 'validateQuestion').mockReturnValue(true);
            vi.spyOn(tinyMCE, 'get').mockReturnValue({ setContent: () => {} });
            $exeDevice.addEvents();
            $exeDevice.questions = ['1 - 5', '7'].map(value => ({
                ...$exeDevice.getCuestionDefault(),
                formula: '{a}',
                domains: [{ name: 'a', value }],
            }));

            $exeDevice.showQuestion(0);
            expect(domains()).toEqual(['1 - 5']);
            $exeDevice.nextQuestion();
            expect(domains()).toEqual(['7']);
            $exeDevice.addQuestion();
            write('#eCQformula', '{a}');
            expect(domains()).toEqual(['']);
        });
    });

    describe('onlyNumbers', () => {
        it.each([
            ['12', '12'],
            ['-5', '-5'],
            ['--5', '-5'],
            ['5-', '5'],
            ['1a0', '10'],
        ])('turns %s, written key by key, into %s', (keys, number) => {
            const field = { value: '' };

            for (const key of keys) {
                field.value += key;
                $exeDevice.onlyNumbers(field);
            }

            expect(field.value).toBe(number);
        });
    });

    describe('validateQuestion', () => {
        beforeEach(() => {
            eXe.app.clearHistory();
            $exeDevice.questions = [$exeDevice.getCuestionDefault()];
            $('#mathproblemsQEIdeviceForm').append(`
                <textarea id="eCQwording"></textarea>
                <textarea id="eCQfeedbackQuestion"></textarea>
                <input type="text" id="eCQmin" value="1" />
                <input type="text" id="eCQmax" value="10" />`);
        });

        function validate(formula, wording, ...domains) {
            $('#eCQformula').val(formula);
            $('#eCQwording').val(wording);
            $('#eCQDefinidedVariables').prop('checked', domains.length > 0);
            $exeDevice.updateVariables();
            $('.MTOE-ValuesInput').each((i, field) => $(field).val(domains[i]));
            return $exeDevice.validateQuestion();
        }

        it.each([
            ['in another order', '{b}-{a}', 'Take {a} from {b}'],
            ['more than once', '{a}*{a}-{b}*{b}', 'What is {a}² − {b}²?'],
            ['in every answer', '{a}+{b}|{b}-{a}', 'Add and subtract {a} and {b}'],
            ['nowhere', '5-5', 'What is 5 − 5?'],
        ])('accepts a question with its variables %s', (_case, formula, wording) => {
            expect(validate(formula, wording)).toBe(true);
            expect($exeDevice.questions[0]).toMatchObject({ formula, wording });
        });

        it.each([
            ['the text and the formula have different ones', '{a}+{c}', 'What is {a} + {b}?'],
            ['the second answer has a different one', '{a}+{b}|{a}+{c}', 'What is {a} + {b}?'],
            ['the second answer has fewer', '{a}+{b}|{a}', 'What is {a} + {b}?'],
            ['the text has none', '{a}+{b}', 'What is it?'],
            ['the formula has none', '5-5', 'What is {a} − {a}?'],
        ])('refuses a question when %s', (_case, formula, wording) => {
            expect(validate(formula, wording)).toBe(false);
            expect(eXe.app.getLastAlert()).toBe('The question text and the formula should have the same variables');
            expect($exeDevice.questions[0].formula).toBe('');
        });

        it.each([
            ['powers, functions and decimals', 'Math.sqrt({a}**2)*Math.max({b},0.5)', 'With {a} and {b}'],
            ['digits after a variable', '{a}000+{b}.5', '{a} thousand and {b} and a half'],
            ['digits before a variable that the text shows too', '1{a}+{a}{b}', 'Add 1{a} and <em>{a}</em>{b}'],
            ['a list of numbers', '[31,28,31][{a}-1]', 'How many days does the month {a} have?'],
            ['commas between the numbers of a function', 'Math.max({a},0.5,2)+Math.pow({a},2)', 'With {a}'],
            ['commas in a function of its own', '((x,y)=>x*y)({a},2)', 'Twice {a}'],
            ['commas in a list inside a function', 'Math.round([1,2,3][{a}-1])', 'The number {a}'],
        ])('accepts a formula with %s', (_case, formula, wording) => {
            expect(validate(formula, wording)).toBe(true);
        });

        // None of them gives what the author means, and some stop the activity.
        it.each([
            ['a variable of several letters', '{base}*2', 'Twice {b}'],
            ['a variable with the name of a property of the page', '{length}*2', 'Twice {length}'],
            ['a power that is not one', '{a}^2', 'The square of {a}'],
            ['no sign between a number and a variable', '2{a}', 'Twice {a}'],
            ['no sign between two variables', '{a}+{a}{b}', 'Add {a} to {a} times {b}'],
            ['no sign before a parenthesis', '2({a}+1)', 'Twice the number after {a}'],
            ['no sign after a parenthesis', '({a}+1){b}', 'The number after {a} times {b}'],
            ['a comma for the decimals', '{a}*0,5', 'Half of {a}'],
            ['that comma in parentheses', '{a}*(0,5)', 'Half of {a}'],
            ['that comma in parentheses inside a function', 'Math.max({a}*(0,5),2)', 'Half of {a}, or 2'],
            ['that comma in a function of one number', 'Math.sqrt(0,25)*{a}', 'Half of {a}'],
            ['that comma after the numbers of a function', 'Math.pow({a},0,5)', 'The square root of {a}'],
            ['that comma after a function', '2*Math.sqrt({a}),5', 'With {a}'],
            ['that comma after a function of its own', '(x=>2*x)({a}),5', 'With {a}'],
            ['a comma at the end', '5,', 'What is 5?'],
            // JavaScript takes that point as the one of the decimals.
            ['a point after a number', '{a}.toFixed(1)', 'What is {a}?'],
            ['a parenthesis left open', '({a}+1)*(2', 'With {a}'],
            ['a function that does not exist', 'sqrt({a})', 'The square root of {a}'],
            ['a second answer that is not correct', '{a}|{a}*', 'With {a}'],
            ['an empty answer', '5|', 'What is 5?'],
        ])('refuses a formula with %s', (_case, formula, wording) => {
            // A negative number would bring a sign with it: (1+1)-3
            $('#eCQmin').val('-10');

            expect(validate(formula, wording)).toBe(false);
            expect(eXe.app.getLastAlert()).toMatch(/^The formula is not correct\./);
            expect($exeDevice.questions[0].formula).toBe('');
        });

        // The activity could not ask them: 1/0, or the square root of -1.
        it.each([
            ['{a}/({a}-{a})', []],
            ['Math.sqrt(-{a})', []],
            ['{a}|Math.sqrt({a}-5)', ['1 - 4']],
            ['1/{a}', ['0']],
        ])('refuses %s when it has no solution with the numbers of %j', (formula, domains) => {
            expect(validate(formula, 'With {a}', ...domains)).toBe(false);
            expect(eXe.app.getLastAlert()).toBe('The formula has no solution with these numbers');
            expect($exeDevice.questions[0].formula).toBe('');
        });

        it.each([
            ['{a}/({a}-5)', ['5, 6']],
            ['Math.sqrt({a}-1000)', ['1 - 1000']],
            // The sign of a negative number may be the operator.
            ['({a}){b}', ['5', '-3']],
            ['{a}-{b}000', ['5', '-3']],
        ])('accepts %s when it has one with some numbers of %j', (formula, domains) => {
            expect(validate(formula, formula, ...domains)).toBe(true);
        });

        it.each([
            ['!2 - 4', '1 - 5, !2 - 4'],
            ['!0.1 - 0.3', '0 - 1.0, !0.1 - 0.3'],
            ['!-5 - -3', '-9 - 9, !-5 - -3, !0'],
            ['!1 - 9 # 2', '1 - 9, !1 - 9 # 2'],
        ])('accepts %s to exclude a range', (_range, domain) => {
            expect(validate('{a}', 'What is {a}?', domain)).toBe(true);
            expect($exeDevice.questions[0].domains).toEqual([{ name: 'a', value: domain }]);
        });

        it.each(['!4 - 2', '5, 1 - !3', '5, !1 - !3', '1 - 5, !', '!3 - 1 # 1', '1 - 9 # !2', '1 - 3, !1 - 5', '!5', ''])(
            'refuses the domain %j',
            domain => {
                expect(validate('{a}', 'What is {a}?', domain)).toBe(false);
                expect(eXe.app.getLastAlert()).toBe('The domain of at least one variable is not correct');
            }
        );

        // Otherwise the editor could accept what the activity cannot ask.
        it.each(['drawProblem', 'replaceInFormula', 'getDomainNumbers', 'getRandomNo'])(
            'works out the formula as the activity does: %s',
            name => {
                const activity = readFileSync(join(__dirname, '../export/mathproblems.js'), 'utf-8');

                expect($exeDevice[name].toString().length).toBeGreaterThan(100);
                expect(activity).toContain(`    ${name}: ${$exeDevice[name].toString()},\n`);
            }
        );

        it.each([
            ['#eCQmin', ''],
            ['#eCQmax', '-'],
        ])('refuses a question without the number of %s', (field, text) => {
            $(field).val(text);

            expect(validate('{a}+{b}', 'What is {a} + {b}?')).toBe(false);
            expect(eXe.app.getLastAlert()).toBe('Only the Feedback is optional');
        });

        it('does not need those numbers when each variable has its domain', () => {
            $('#eCQmin, #eCQmax').val('');
            $('#eCQDefinidedVariables').prop('checked', true);
            $('#eCQformula').val('{a}');
            $('#eCQwording').val('What is {a}?');
            $exeDevice.updateVariables();
            $('.MTOE-ValuesInput').val('1 - 5');

            expect($exeDevice.validateQuestion()).toBe(true);
        });
    });

    describe('pasteQuestion', () => {
        const formulas = () => $exeDevice.questions.map(question => question.formula);
        const helpers = () => global.$exeDevices.iDevice.gamification.helpers;

        beforeEach(() => {
            helpers().arrayMove = (list, from, to) => list.splice(to, 0, list.splice(from, 1)[0]);
            vi.spyOn($exeDevice, 'validateQuestion').mockImplementation(() => {
                const question = { ...$exeDevice.questions[$exeDevice.active], formula: $('#eCQformula').val() };
                if (question.formula) $exeDevice.questions[$exeDevice.active] = question;
                return question.formula != '';
            });
            $exeDevice.questions = ['1', '2', '3'].map(formula => ({ ...$exeDevice.getCuestionDefault(), formula }));
            $exeDevice.active = 0;
            $exeDevice.showQuestion(0);
        });

        afterEach(() => {
            delete helpers().arrayMove;
        });

        it('moves the question that was cut', () => {
            $exeDevice.cutQuestion();
            $exeDevice.lastQuestion();
            $exeDevice.pasteQuestion();

            expect(formulas()).toEqual(['2', '3', '1']);
            expect($('#eCQformula').val()).toBe('1');
        });

        it.each([
            ['cutQuestion', ['22', '1', '3']],
            ['copyQuestion', ['1', '22', '1', '3']],
        ])('keeps the changes in the question where it is pasted after %s', (method, pasted) => {
            $exeDevice[method]();
            $exeDevice.nextQuestion();
            $('#eCQformula').val('22');
            $exeDevice.pasteQuestion();

            expect(formulas()).toEqual(pasted);
            expect($('#eCQformula').val()).toBe('1');
        });

        it.each(['cutQuestion', 'copyQuestion'])('waits after %s until the open question is correct', method => {
            $exeDevice[method]();
            $exeDevice.nextQuestion();
            $('#eCQformula').val('');
            $exeDevice.pasteQuestion();
            expect(formulas()).toEqual(['1', '2', '3']);
            expect($('#eCQformula').val()).toBe('');

            $('#eCQformula').val('2');
            $exeDevice.pasteQuestion();
            expect(formulas()).toContain('1');
            expect($('#eCQformula').val()).toBe('1');
        });

        // The one that was cut is not in the game that has just been imported.
        it.each([
            ['cutQuestion', ['8', '9'], true],
            ['copyQuestion', ['8', '1', '9'], false],
        ])('pastes in an imported game only what was copied: %s', (method, pasted, isHidden) => {
            helpers().isJsonString = JSON.parse;
            vi.spyOn($exeDevice, 'updateFieldGame').mockImplementation(({ questions }) => {
                Object.assign($exeDevice, { questions, active: 0 });
            });
            $exeDevice.lastQuestion();
            $exeDevice.firstQuestion();
            $exeDevice[method]();
            const questions = ['8', '9'].map(formula => ({ ...$exeDevice.getCuestionDefault(), formula }));
            $exeDevice.importGame(JSON.stringify({ typeGame: 'MathProblems', questions }));

            expect($('#eCQPaste').css('display') == 'none').toBe(isHidden);
            $exeDevice.pasteQuestion();
            expect(formulas()).toEqual(pasted);
            delete helpers().isJsonString;
        });
    });

    describe('loadPreviousValues', () => {
        it('brings back the custom texts', () => {
            const helpers = global.$exeDevices.iDevice.gamification.helpers;
            Object.assign(helpers, { decrypt: text => text, isJsonString: JSON.parse });
            vi.spyOn($exeDevice, 'updateFieldGame').mockImplementation(() => {});
            $('#mathproblemsQEIdeviceForm').append('<input type="text" id="ci18n_msgReply" value="Reply" />');
            const game = { questions: [$exeDevice.getCuestionDefault()], msgs: { msgReply: 'Send' } };
            $exeDevice.idevicePreviousData = `<div class="mathproblems-DataGame">${JSON.stringify(game)}</div>`;

            $exeDevice.loadPreviousValues();

            expect($('#ci18n_msgReply').val()).toBe('Send');
            delete helpers.decrypt;
            delete helpers.isJsonString;
        });
    });

    describe('the number of questions', () => {
        const count = () => $('#eCQNumeroPercentaje').text();

        beforeEach(() => {
            $('#mathproblemsQEIdeviceForm').append(`
                <input type="number" id="eCQPercentajeQuestions" value="100" />
                <span id="eCQNumeroPercentaje">1/1</span>
                <input type="text" id="eCQNumberQuestion" value="1" />`);
            vi.spyOn($exeDevice, 'validateQuestion').mockReturnValue(true);
            $exeDevice.questions = ['1', '2', '3'].map(formula => ({ ...$exeDevice.getCuestionDefault(), formula }));
            $exeDevice.addEvents();
        });

        it.each([
            ['100', '3/3'],
            ['50', '2/3'],
            ['1', '1/3'],
        ])('shows how many questions the %s percent is', (percentage, questions) => {
            $('#eCQPercentajeQuestions').val(percentage).trigger('keyup');

            expect(count()).toBe(questions);
        });

        it('counts a question that is copied and pasted', () => {
            $exeDevice.copyQuestion();
            $exeDevice.pasteQuestion();

            expect(count()).toBe('4/4');
        });

        it('counts the first question of a new activity', () => {
            $exeDevice.questions = [];
            $('#eCQPercentajeQuestions').trigger('click');

            expect(count()).toBe('1/1');
        });

        function goTo(number) {
            $('#eCQNumberQuestion').val(number).trigger($.Event('keyup', { keyCode: 13 }));
            return [$('#eCQNumberQuestion').val(), $('#eCQformula').val()];
        }

        it.each([
            ['3', '3'],
            ['9', '3'],
            ['0', '2'],
            ['x', '2'],
        ])('goes from question 2 to %s and shows question %s', (number, question) => {
            goTo('2');

            expect(goTo(number)).toEqual([question, question]);
        });

        it('waits for the Enter key, because the number may not be finished', () => {
            $('#eCQNumberQuestion').val('3').trigger($.Event('keyup', { keyCode: 51 }));

            expect($exeDevice.active).toBe(0);
        });

        it('stays in a question that is not correct', () => {
            $('#eCQformula').val('{a}^2');
            $exeDevice.validateQuestion.mockReturnValue(false);

            expect(goTo('2')).toEqual(['1', '{a}^2']);
        });
    });

    describe('edition lifecycle teardown', () => {
        it('rebuilds the variables while the edition is open', () => {
            $exeDevice.addEvents();

            $('#eCQformula').val('{x}').trigger('input');

            expect($('#eQCVariablesContainer .MTOE-VariableName').text()).toBe('x');
        });

        it('stops rebuilding the variables once the edition is closed', () => {
            $exeDevice.addEvents();
            $('#eCQformula').val('{x}').trigger('input');

            $exeDevice.$lifecycle.destroy();
            $('#eCQformula').val('{y}').trigger('input');

            expect($('#eQCVariablesContainer .MTOE-VariableName').text()).toBe('x');
        });

        it('leaves unrelated document handlers in place after teardown', () => {
            const unrelated = vi.fn();
            $(document).on('input.mtpUnrelated', '#eCQformula', unrelated);
            $exeDevice.addEvents();

            $exeDevice.$lifecycle.destroy();
            $('#eCQformula').trigger('input');

            expect(unrelated).toHaveBeenCalledTimes(1);
            $(document).off('input.mtpUnrelated');
        });

        it('imports a game file read by the edition', async () => {
            const importGame = vi.fn();
            $exeDevice.importGame = importGame;
            $exeDevice.addEvents();

            const event = $.Event('change');
            event.target = {
                files: [new File(['{"a":1}'], 'game.json', { type: 'application/json' })],
            };
            $('#eXeGameImportGame').trigger(event);

            await vi.waitFor(() => expect(importGame).toHaveBeenCalledWith('{"a":1}'));
        });

        it('aborts an in-flight import read and never imports into a closed edition', async () => {
            const abortSpy = vi.spyOn(window.FileReader.prototype, 'abort');
            const importGame = vi.fn();
            $exeDevice.importGame = importGame;
            $exeDevice.addEvents();

            const event = $.Event('change');
            event.target = {
                files: [new File(['{"a":1}'], 'game.json', { type: 'application/json' })],
            };
            $('#eXeGameImportGame').trigger(event);

            $exeDevice.$lifecycle.destroy();
            await new Promise(resolve => setTimeout(resolve, 20));

            expect(abortSpy).toHaveBeenCalledTimes(1);
            expect(importGame).not.toHaveBeenCalled();
            abortSpy.mockRestore();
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
            source = readFileSync(join(__dirname, 'mathproblems.js'), 'utf-8');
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

describe('mathproblems minimum score text', () => {
    it('offers the notice of the minimum score among the custom texts', () => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'mathproblems.js'));
        device.refreshTranslations();

        expect(device.ci18n.msgPassScore).toBe('Minimum score needed to pass this activity: %s');
    });
});

// Without them, screen readers read "undefined:" before each message, and
// nothing happened after replying with nothing.
describe('mathproblems texts of the activity', () => {
    it('saves every text that the activity uses', () => {
        global.$exeDevice = undefined;
        const device = global.loadIdevice(join(__dirname, 'mathproblems.js'));
        device.refreshTranslations();
        const activity = readFileSync(join(__dirname, '../export/mathproblems.js'), 'utf-8');
        const used = new Set([...activity.matchAll(/msgs\.(\w+)/g)].map(match => match[1]));

        expect(used).toContain('msgIndicateWord');
        expect([...used].filter(text => !device.ci18n[text])).toEqual([]);
    });
});
