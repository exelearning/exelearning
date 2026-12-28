import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import * as Y from 'yjs';
import { ElpxImporter } from '../../shared/import/ElpxImporter';
import { installDom } from '../../shared/idevice/testing/dom';
import { fromForm, importForm, loadTextsOfProject } from './importForm';

const html = (value: string) => ({ format: 'html', value });

const single = () => ({
    activityType: 'selection',
    selectionType: 'single',
    baseText: '<p>Capital of <b>Italy</b>?</p>',
    answers: [
        [false, 'Venice'],
        [true, 'Rome <3'],
    ],
    feedbackRight: '<p>Yes</p>',
    feedbackWrong: '<p>No, <i>no</i></p>',
    suggestion: 'It is < 3000 years old',
});
const form = () => ({
    ideviceId: 'one',
    eXeFormInstructions: '<p>Read<br />this</p>',
    questionsData: [single()],
    questionsRandom: true,
    percentageQuestions: '100',
    time: '0',
    evaluation: true,
    evaluationID: 'abcdef',
    isScorm: 2,
    textButtonScorm: 'Send',
    weighted: 40,
    passScoreMode: 'custom',
    passScoreCustom: 7,
    msgs: { msgCheck: 'Comprobar' },
});
const component = (properties: unknown, ideviceType = 'form') => ({
    id: 'one',
    ideviceType,
    type: ideviceType,
    htmlView: 'old',
    order: 3,
    properties,
});

describe('import of a Form as a Form builder', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('keeps questions, feedback, instructions and grading', () => {
        const data = fromForm(form())!;
        expect(data).toMatchObject({
            version: 1,
            instructions: 'Read\nthis',
            behaviour: {
                feedback: 'end',
                retry: true,
                showAnswers: true,
                passMessage: true,
                shuffleQuestions: true,
                shuffleOptions: false,
            },
            evaluation: true,
            evaluationID: 'abcdef',
            isScorm: 2,
            textButtonScorm: 'Send',
            weighted: 40,
            passScoreMode: 'custom',
            passScoreCustom: 7,
            texts: { check: 'Comprobar', right: '' },
        });
        expect(data.questions).toEqual([
            {
                id: 'q1',
                type: 'single-choice',
                text: html('<p>Capital of <b>Italy</b>?</p>'),
                options: [
                    { id: 'o1', text: 'Venice' },
                    { id: 'o2', text: 'Rome <3' },
                ],
                correctOptionId: 'o2',
                feedbackRight: 'Yes',
                feedbackWrong: html('<p>No, <i>no</i></p>'),
                hint: 'It is < 3000 years old',
            },
        ] as never);
        expect(data.defaultTexts.check).toBe('Check');
        expect(data).not.toHaveProperty('questionsData');
    });

    it('keeps what 2.9 has in each option: several right answers and their feedback', () => {
        const question = {
            activityType: 'selection',
            selectionType: 'multiple',
            baseText: '<p>Pick</p>',
            answers: [
                [true, 'A', '<p>Good</p>'],
                [false, 'B & C', '<p>Bad</p>'],
                [true, 'D'],
                [false, 'E', '<p>Worse</p>'],
            ],
            hint: '<p>Two &amp; no more</p>',
        };
        expect(fromForm({ questionsData: [question] })).toMatchObject({
            isScorm: 0,
            questions: [
                {
                    type: 'multiple-choice',
                    correctOptionIds: ['o1', 'o3'],
                    // Only one of them has it, but the learner must know which one.
                    feedbackRight: html('<p><strong>A</strong></p><p>Good</p>'),
                    feedbackWrong: html(
                        '<p><strong>B &amp; C</strong></p><p>Bad</p><p><strong>E</strong></p><p>Worse</p>',
                    ),
                    hint: 'Two & no more',
                },
            ],
        } as never);
    });

    it('gives the feedback of the only right option, or the only wrong one, as it is', () => {
        const answers = [
            [true, 'A', '<p>Good</p>'],
            [false, 'B', '<p>Bad</p>'],
        ];
        const question = { activityType: 'selection', selectionType: 'single', baseText: '<p>Pick</p>', answers };
        expect(fromForm({ questionsData: [question] })?.questions[0]).toMatchObject({
            feedbackRight: 'Good',
            feedbackWrong: 'Bad',
        } as never);
    });

    it('reads the older way of storing the score and the feedback', () => {
        const { isScorm: _mode, textButtonScorm: _text, ...older } = form();
        const { feedbackRight: _right, feedbackWrong: _wrong, ...question } = single();
        const data = fromForm({
            ...older,
            exportScorm: { saveScore: true, buttonTextSave: 'Save it' },
            questionsData: [{ ...question, feedback: '<p>Read page 3</p>' }],
        });
        expect(data).toMatchObject({
            isScorm: 1,
            textButtonScorm: 'Save it',
            questions: [{ feedbackRight: 'Read page 3', feedbackWrong: '' }],
        } as never);
    });

    it('keeps the button to show the answers as the author left it', () => {
        expect(fromForm({ ...form(), addBtnAnswers: true })?.behaviour.showAnswers).toBe(true);
        expect(fromForm({ ...form(), addBtnAnswers: false })?.behaviour.showAnswers).toBe(false);
    });

    it('keeps the share of the questions', () => {
        // The editor of the Form stores it as text.
        expect(fromForm({ ...form(), percentageQuestions: '50' })?.behaviour.percentageQuestions).toBe(50);
        expect(fromForm({ ...form(), percentageQuestions: undefined })?.behaviour.percentageQuestions).toBe(100);
    });

    it('keeps the time limit', () => {
        expect(fromForm({ ...form(), time: '5' })?.behaviour.timeLimit).toBe(5);
        expect(fromForm(form())?.behaviour.timeLimit).toBe(0);
    });

    it('keeps the texts that the author changed, and only those', () => {
        const msgs = {
            msgCheck: 'Go',
            msgOk: 'Correct',
            msgYouScore: 'You have',
            msgTypeGame: 'Form',
            msgWeight: 'Value',
            msgPassScore: 'Minimum score needed to pass this activity: %s',
            msgTestResultPass: 'Well done, sailor',
            msgTestResultNotPass: 'Sorry. You failed the test',
        };
        const { texts } = fromForm({ ...form(), msgs })!;
        expect(Object.entries(texts).filter(([, text]) => text)).toEqual([
            ['check', 'Go'],
            ['score', 'You have'],
            ['passed', 'Well done, sailor'],
            ['msgYouScore', 'You have'],
            ['msgWeight', 'Value'],
        ]);
    });

    it('is not converted if a text of the author has no place in the Form builder', () => {
        expect(fromForm({ ...form(), msgs: { msgSingleSelectionHelp: 'Only one, sailor' } })).toBeNull();
        // Never seen: there is no question of that type.
        expect(fromForm({ ...form(), msgs: { msgMultipleSelectionHelp: 'Several, sailor' } })).not.toBeNull();
    });

    it('keeps the format of the hint, which the Form shows as HTML', () => {
        const hintOf = (change: Record<string, unknown>) =>
            (fromForm({ ...form(), questionsData: [{ ...single(), ...change }] })?.questions[0] as { hint?: unknown })
                ?.hint;
        const image = '<p><img src="asset://x/a.png" alt="map"></p>';
        expect(hintOf({ suggestion: '', hint: image })).toEqual(html(image));
        expect(hintOf({ suggestion: 'Use <b>bold</b>' })).toEqual(html('Use <b>bold</b>'));
        expect(hintOf({ suggestion: 'A &amp; B' })).toBe('A & B');
        // Two hints and one place: it stays a Form.
        expect(hintOf({ suggestion: 'One', hint: '<p>Two</p>' })).toBeUndefined();
    });

    it('keeps the text of the button that saves the score', () => {
        const saved = (msgSaveScore: string) => fromForm({ ...form(), msgs: { msgSaveScore } })?.textButtonScorm;
        expect([saved('Send to teacher'), saved('Save score')]).toEqual(['Send to teacher', 'Send']);
    });

    it('is converted if the text after the activity is blank', () => {
        expect(fromForm({ ...form(), eXeIdeviceTextAfter: '<p>&nbsp;</p>' })).not.toBeNull();
    });

    const right = [true, 'Rome'];
    const wrong = [false, 'Venice'];

    it('is not converted if anything in its questions is not recognized', () => {
        const withQuestion = (change: Record<string, unknown>) =>
            fromForm({ ...form(), questionsData: [single(), { ...single(), ...change }] });
        expect(withQuestion({})).not.toBeNull();
        const strange = [
            { activityType: 'other' },
            { selectionType: undefined },
            { baseText: undefined },
            { answers: 'Rome' },
            { answers: [right] },
            { answers: [right, null] },
            { answers: [right, 'Venice'] },
            { answers: [right, ['false', 'Venice']] },
            { answers: [right, [false, 3]] },
            { answers: [right, [false, 'Venice', {}]] },
            // Only one can be right here, and none is not an activity.
            { answers: [right, [true, 'Venice']] },
            { answers: [wrong, wrong] },
            { feedbackRight: ['Yes'] },
            { suggestion: 5 },
        ];
        for (const change of strange) expect([change, withQuestion(change)]).toEqual([change, null]);
        for (const entry of [null, 'text', 7, []]) {
            expect(fromForm({ ...form(), questionsData: [single(), entry] })).toBeNull();
        }
        expect(fromForm({ ...form(), questionsData: { 0: single() } })).toBeNull();
    });

    it('is not converted if a question is not complete, as the author could not save it', () => {
        const withQuestion = (change: Record<string, unknown>) =>
            fromForm({ ...form(), questionsData: [{ ...single(), ...change }] });
        expect(withQuestion({ baseText: '<p> </p>' })).toBeNull();
        expect(withQuestion({ answers: [right, [false, ' ']] })).toBeNull();
        expect(withQuestion({ selectionType: 'multiple', answers: [wrong, wrong] })).toBeNull();
    });

    it('keeps one question at a time', () => {
        expect(fromForm({ ...form(), showSlider: true })?.behaviour.oneByOne).toBe(true);
        expect(fromForm(form())?.behaviour.oneByOne).toBe(false);
    });

    it('replaces the component, with the activity already written for the page', () => {
        const imported = importForm(component(form()));
        expect(imported).toMatchObject({
            id: 'one',
            ideviceType: 'form-builder',
            type: 'form-builder',
            order: 3,
            properties: { ideviceId: 'one' },
        });
        expect(imported.htmlView).toStartWith('<div class="exe-activity exe-form-builder">');
        expect(imported.htmlView).toContain('Rome &lt;3');
    });

    it('leaves as it came whatever the Form builder cannot do yet', () => {
        const others = [
            { ...form(), questionsData: [single(), { activityType: 'true-false', baseText: '', answer: '1' }] },
            { ...form(), questionsData: [] },
            { ...form(), eXeIdeviceTextAfter: '<p>Bye</p>' },
            undefined,
        ];
        for (const properties of others) {
            const original = component(properties);
            expect(importForm(original)).toBe(original);
        }
        const other = component(form(), 'trueorfalse');
        expect(importForm(other)).toBe(other);
    });

    it('leaves it as a Form on a server, where the texts cannot be translated', () => {
        const original = component(form());
        restore();
        expect(importForm(original)).toBe(original);
        restore = installDom();
    });

    it('uses the texts in the language of the project, and opens it even if they cannot be loaded', async () => {
        const host = globalThis as unknown as { eXeLearning?: unknown };
        const before = host.eXeLearning;
        const asked: string[] = [];
        let fails = false;
        host.eXeLearning = {
            app: {
                locale: {
                    async loadContentTranslationsStrings(language: string) {
                        asked.push(language);
                        if (fails) throw new Error('offline');
                        Object.assign(globalThis, { c_: (text: string) => `${language}: ${text}` });
                    },
                },
            },
        };
        const { error } = console;
        const errors: unknown[] = [];
        console.error = (...args) => errors.push(args);
        try {
            const ydoc = new Y.Doc();
            const file = Bun.file(new URL('../../../test/fixtures/old_manual_exe29_compressed.elp', import.meta.url));
            const silent = { log() {}, warn() {}, error() {} };
            await new ElpxImporter(ydoc, null, silent).importFromBuffer(new Uint8Array(await file.arrayBuffer()));
            const language = ydoc.getMap('metadata').get('language') as string;
            expect(asked).toEqual([language]);
            expect(JSON.stringify(ydoc.getArray('navigation').toJSON())).toContain(`${language}: Check`);

            // Added to an open project: its Forms have the texts of their language, and the open one gets its own back.
            ydoc.getMap('metadata').set('language', 'eu');
            const again = new Uint8Array(await file.arrayBuffer());
            await new ElpxImporter(ydoc, null, silent).importFromBuffer(again, { clearExisting: false });
            expect(asked.splice(1)).toEqual([language, 'eu']);
            expect(JSON.stringify(ydoc.getArray('navigation').toJSON())).not.toContain('eu: Check');

            await loadTextsOfProject(undefined);
            expect(asked).toHaveLength(1);
            fails = true;
            await loadTextsOfProject('eu');
            expect(errors).toHaveLength(1);
        } finally {
            console.error = error;
            host.eXeLearning = before;
        }
    });

    it('converts the questions of a project of eXeLearning 2.9 while importing it, and only those that fit', async () => {
        const ydoc = new Y.Doc();
        const file = Bun.file(new URL('../../../test/fixtures/old_manual_exe29_compressed.elp', import.meta.url));
        const silent = { log() {}, warn() {}, error() {} };
        await new ElpxImporter(ydoc, null, silent).importFromBuffer(new Uint8Array(await file.arrayBuffer()));
        const types: string[] = [];
        for (const page of ydoc.getArray<Y.Map<unknown>>('navigation')) {
            for (const block of page.get('blocks') as Y.Array<Y.Map<unknown>>) {
                for (const item of block.get('components') as Y.Array<Y.Map<unknown>>) {
                    const data = JSON.parse((item.get('jsonProperties') as string) ?? '{}');
                    for (const question of data.questions ?? data.questionsData ?? []) {
                        types.push(`${item.get('type')}: ${question.type ?? question.activityType}`);
                    }
                }
            }
        }
        expect(types.filter(type => type.startsWith('form')).sort()).toEqual([
            'form-builder: multiple-choice',
            'form-builder: single-choice',
            'form-builder: single-choice',
            'form-builder: single-choice',
            'form: dropdown',
            'form: fill',
        ]);
    });
});
