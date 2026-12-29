import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { SingleChoiceQuestion } from '../../shared/idevice/questions/single-choice/data';
import { buttonNamed, installDom, query, type } from '../../shared/idevice/testing/dom';
import { type FormBuilderData, TEXT_KEYS } from './data';
import { formBuilderEdition, formBuilderForStorage } from './editor';

/** The statement is the only text of a question that is required. */
const STATEMENT = 'textarea[aria-required]';

const stored = () => ({
    version: 1,
    instructions: 'Read',
    questions: [
        {
            id: 'q1',
            type: 'single-choice',
            text: 'One?',
            options: [
                { id: 'a', text: 'Yes' },
                { id: 'b', text: 'No' },
            ],
            correctOptionId: 'a',
            hint: 'Think',
        },
    ],
});

describe('form-builder edition', () => {
    let restore: () => void;
    let host: HTMLElement;
    const edition = formBuilderEdition();
    const save = () => edition.save() as FormBuilderData;
    const items = () => document.querySelectorAll('.exe-kit-item');
    const fields = () => [...document.querySelectorAll<HTMLInputElement>('.exe-kit-option .exe-kit-input')];

    beforeEach(() => {
        restore = installDom();
        host = document.body.appendChild(document.createElement('div'));
    });
    afterEach(() => {
        edition.destroyEdition();
        restore();
    });

    it('prepares data written outside the editor as saving does: ids and default texts stored', () => {
        const stored = formBuilderForStorage({
            questions: [{ text: 'One?', options: [{ text: 'Yes' }, { text: 'No' }] }],
        });
        expect(stored.questions[0].id).toBe('q1');
        expect(stored.defaultTexts).toMatchObject({ check: 'Check', msgYouScore: 'Your score' });
        expect(stored.textButtonScorm).toBe('Save score');
        expect(formBuilderForStorage(stored)).toEqual(stored);
    });

    it('does not save before it is open', () => {
        expect(edition.validateBeforeSave()).toBe(false);
        expect(edition.save()).toBe(false);
    });

    it('starts with one empty question and does not save until it can be answered', () => {
        edition.init(host, {});
        expect(items()).toHaveLength(1);
        expect(edition.save()).toBe(false);
        const errors = [...document.querySelectorAll('.exe-kit-alert li')].map(item => item.textContent);
        expect(errors).toEqual([
            'Question 1: Please write the question.',
            'Question 1: Option A is empty.',
            'Question 1: Option B is empty.',
            'Question 1: Mark which option is the correct answer.',
        ]);

        type(query<HTMLTextAreaElement>('textarea'), 'Capital of Italy?');
        type(fields()[0], 'Rome');
        type(fields()[1], 'Venice');
        const radio = query<HTMLInputElement>('input[type="radio"]');
        radio.checked = true;
        radio.dispatchEvent(new Event('change'));

        const data = save();
        const question = data.questions[0] as SingleChoiceQuestion;
        expect(question.text).toBe('Capital of Italy?');
        expect(question.correctOptionId).toBe(question.options[0].id);
        expect(data.defaultTexts.check).toBe('Check');
        expect(document.querySelector('.is-correct')).not.toBeNull();
    });

    it('gives back what was stored, without touching the original', () => {
        const original = stored();
        edition.init(host, original);
        expect(save()).toMatchObject(stored());
        type(query<HTMLTextAreaElement>('textarea'), 'Changed?');
        expect(original.questions[0].text).toBe('One?');
        expect(query<HTMLDetailsElement>('details').open).toBe(true);
    });

    it('keeps the feedback open while the author fills in the question', () => {
        edition.init(host, {});
        const feedback = () => query<HTMLDetailsElement>('details');
        expect(feedback().open).toBe(false);
        feedback().open = true;
        feedback().dispatchEvent(new Event('toggle'));
        const radio = query<HTMLInputElement>('input[type="radio"]');
        radio.checked = true;
        radio.dispatchEvent(new Event('change'));
        expect(document.querySelector('.is-correct')).not.toBeNull();
        expect(feedback().open).toBe(true);
    });

    it('adds and removes options, asking first only when they have text', () => {
        edition.init(host, stored());
        expect(document.querySelectorAll('.exe-kit-option .is-danger')).toHaveLength(0);
        buttonNamed('Add new option').click();
        expect(document.activeElement).toBe(fields()[2]);
        expect(edition.validateBeforeSave()).toBe(false);
        expect(query('.exe-kit-alert li').textContent).toBe('Question 1: Option C is empty.');

        Object.assign(window, { confirm: () => false });
        buttonNamed('Delete: Option A').click();
        expect(fields().map(field => field.value)).toEqual(['Yes', 'No', '']);
        buttonNamed('Delete: Option C').click();
        expect(fields().map(field => field.value)).toEqual(['Yes', 'No']);
    });

    it('turns a question into multiple choice, keeps what was written and stores every right option', () => {
        edition.init(host, stored());
        const typeOf = () => query<HTMLSelectElement>('.exe-kit-item select');
        typeOf().value = 'multiple-choice';
        typeOf().dispatchEvent(new Event('change'));
        const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.exe-kit-option input[type="checkbox"]')];
        expect(boxes().map(box => box.checked)).toEqual([true, false]);
        boxes()[1].click();
        const { correctOptionId: _single, ...shared } = stored().questions[0];
        expect(save().questions[0]).toMatchObject({
            ...shared,
            type: 'multiple-choice',
            correctOptionIds: ['a', 'b'],
        });

        boxes()[0].click();
        boxes()[1].click();
        expect(edition.validateBeforeSave()).toBe(false);
        expect(document.body.textContent).toContain('Mark at least one correct answer.');
    });

    it('adds the texts of the answers when the author turns them on in an activity saved without them', () => {
        const before = { ...stored(), behaviour: { feedback: 'each', retry: true }, defaultTexts: { check: 'Check' } };
        edition.init(host, before);
        buttonNamed('Settings').click();
        const box = query<HTMLInputElement>('[id$="behaviour-showAnswers"]');
        expect(box.checked).toBe(false);
        box.click();
        expect(save()).toMatchObject({
            behaviour: { showAnswers: true },
            defaultTexts: { showAnswers: 'Show answers', solution: 'Correct answer' },
        });
    });

    it('forgets a right option that was deleted', () => {
        const [question] = stored().questions;
        edition.init(host, {
            ...stored(),
            questions: [
                {
                    ...question,
                    type: 'multiple-choice',
                    options: [...question.options, { id: 'c', text: 'Maybe' }],
                    correctOptionIds: ['a', 'c'],
                },
            ],
        });
        buttonNamed('Delete: Option C').click();
        expect(save().questions[0]).toMatchObject({ correctOptionIds: ['a'] });
    });

    it('duplicates a question with ids of its own', () => {
        edition.init(host, stored());
        buttonNamed('Duplicate: Question 1').click();
        const [one, two] = save().questions as SingleChoiceQuestion[];
        expect(two.text).toBe(one.text);
        expect(two.id).not.toBe(one.id);
        expect(two.correctOptionId).toBe(two.options[0].id);
        expect(two.options[0].id).not.toBe(one.options[0].id);
    });

    it('moves and deletes questions, asking first only when something is written in them', () => {
        edition.init(host, stored());
        buttonNamed('Add question').click();
        const texts = () => [...document.querySelectorAll<HTMLTextAreaElement>(STATEMENT)].map(item => item.value);
        expect(document.activeElement).toBe(document.querySelectorAll(STATEMENT)[1]);
        buttonNamed('Move up: Question 1').click();
        expect(texts()).toEqual(['One?', '']);
        buttonNamed('Move up: Question 2').click();
        expect(texts()).toEqual(['', 'One?']);
        buttonNamed('Move down: Question 1').click();
        expect(texts()).toEqual(['One?', '']);

        expect(edition.validateBeforeSave()).toBe(false);
        const [first, second] = document.querySelectorAll('.exe-kit-item-toggle');
        expect(first.classList.contains('has-errors')).toBe(false);
        expect(second.classList.contains('has-errors')).toBe(true);
        expect(second.querySelector('.exe-kit-item-error')?.textContent).toBe('Errors');

        Object.assign(window, { confirm: () => false });
        buttonNamed('Delete: Question 2').click();
        expect(document.activeElement?.id).toBe(first.id);
        buttonNamed('Delete: Question 1').click();
        expect(items()).toHaveLength(1);
        Object.assign(window, { confirm: () => true });
        buttonNamed('Delete: Question 1').click();
        expect(items()).toHaveLength(0);
        expect(edition.validateBeforeSave()).toBe(false);
        expect(query('[data-kit-error="questions"]').textContent).toContain('Add at least one question.');
        expect(document.activeElement).toBe(buttonNamed('Add question'));
    });

    it('stores the ids given to questions read without them, and they travel with each question', () => {
        const question = (text: string) => ({ ...stored().questions[0], id: undefined, text });
        edition.init(host, { ...stored(), questions: [question('One?'), question('Two?')] });
        buttonNamed('Move up: Question 2').click();
        const saved = save().questions;
        expect(saved.map(item => [item.id, item.text])).toEqual([
            ['q2', 'Two?'],
            ['q1', 'One?'],
        ]);
    });

    it('asks for the right option when the author leaves the options without marking it', () => {
        edition.init(host, { ...stored(), questions: [{ ...stored().questions[0], correctOptionId: 'gone' }] });
        const options = query('fieldset');
        const error = query('[data-kit-error$=".correct"]');
        const leave = (relatedTarget: Element | null) =>
            options.dispatchEvent(new FocusEvent('focusout', { relatedTarget: relatedTarget as never }));
        leave(null);
        leave(fields()[0]);
        expect(error.hidden).toBe(true);
        leave(query('summary'));
        expect(error.hidden).toBe(false);
        // In place of the help, so that the options below do not move.
        expect(query('[data-kit-help$=".correct"]').hidden).toBe(true);
        expect(error.nextElementSibling?.classList.contains('exe-kit-option')).toBe(true);
    });

    describe('list of questions', () => {
        const two = () => ({
            ...stored(),
            questions: [stored().questions[0], { ...stored().questions[0], id: 'q2', text: 'Two?' }],
        });
        const toggles = () => [...document.querySelectorAll<HTMLButtonElement>('.exe-kit-item-toggle')];
        const bodies = () => [...document.querySelectorAll<HTMLElement>('.exe-kit-item-body')];
        /** Pointer event on the handle of an item; items are laid out 100 px tall, one under the other. */
        const pointer = (type: string, position: number, clientY = 0, button = 0) => {
            document.querySelectorAll<HTMLElement>('.exe-kit-item').forEach((item, index) => {
                item.getBoundingClientRect = () =>
                    ({ top: index * 100, height: 100, bottom: index * 100 + 100 }) as DOMRect;
            });
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperties(event, { clientY: { value: clientY }, button: { value: button } });
            document.querySelectorAll('.exe-kit-drag')[position].dispatchEvent(event);
        };
        const order = () => save().questions.map(question => question.id);

        it('folds each question into one line, and unfolds any number of them', () => {
            edition.init(host, two());
            expect(bodies().map(body => body.hidden)).toEqual([true, true]);
            expect(toggles()[1].getAttribute('aria-label')).toBe('Question 2: Two?');
            toggles()[0].click();
            toggles()[1].click();
            expect(bodies().map(body => body.hidden)).toEqual([false, false]);
            expect(toggles()[0].getAttribute('aria-expanded')).toBe('true');
            expect(buttonNamed('Collapse all')).toBeDefined();

            type(document.querySelectorAll<HTMLTextAreaElement>(STATEMENT)[1], 'Second?');
            expect(toggles()[1].getAttribute('aria-label')).toBe('Question 2: Second?');
            toggles()[0].click();
            buttonNamed('Expand all').click();
            expect(bodies().every(body => !body.hidden)).toBe(true);
            buttonNamed('Collapse all').click();
            expect(bodies().every(body => body.hidden)).toBe(true);
        });

        it('unfolds a question to take the author to what is missing in it', () => {
            const data = two();
            data.questions[1].text = '';
            edition.init(host, data);
            expect(edition.validateBeforeSave()).toBe(false);
            expect(bodies().map(body => body.hidden)).toEqual([true, false]);
            expect(document.activeElement).toBe(document.querySelectorAll(STATEMENT)[1]);
        });

        it('moves a question by dragging it by its handle', () => {
            edition.init(host, two());
            const items = () => [...document.querySelectorAll<HTMLElement>('.exe-kit-item')];

            pointer('pointerdown', 0, 50, 2);
            pointer('pointermove', 0, 250);
            expect(document.querySelector('.is-dragged, .is-drop-after')).toBeNull();

            pointer('pointerdown', 0, 50);
            expect(items()[0].classList.contains('is-dragged')).toBe(true);
            pointer('pointermove', 0, 250);
            expect(items()[1].classList.contains('is-drop-after')).toBe(true);
            pointer('pointerup', 0, 250);
            expect(order()).toEqual(['q2', 'q1']);

            pointer('pointerdown', 1, 150);
            pointer('pointermove', 1, 10);
            expect(items()[0].classList.contains('is-drop-before')).toBe(true);
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            expect(order()).toEqual(['q2', 'q1']);
            expect(document.querySelector('.is-drop-before, .is-drop-after, .is-dragged')).toBeNull();

            pointer('pointerdown', 1, 150);
            pointer('pointermove', 1, 10);
            pointer('pointerup', 1, 10);
            expect(order()).toEqual(['q1', 'q2']);

            pointer('pointerdown', 0, 50);
            pointer('pointercancel', 0, 250);
            expect(order()).toEqual(['q1', 'q2']);

            // Closing the editor halfway leaves nothing listening on the document.
            pointer('pointerdown', 0, 50);
            const dragged = query('.is-dragged');
            edition.destroyEdition();
            expect(dragged.classList.contains('is-dragged')).toBe(false);
        });
    });

    it('opens on the questions, followed by instructions, settings, grading and texts', () => {
        edition.init(host, stored());
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        expect(tabs.map(tab => tab.textContent)).toEqual(['Questions', 'Instructions', 'Settings', 'Grading', 'Texts']);
        expect(tabs[0].getAttribute('aria-selected')).toBe('true');
        // Seldom used: quieter, at the end of the row.
        expect(tabs.map(tab => tab.classList.contains('is-secondary'))).toEqual([false, false, false, false, true]);
        buttonNamed('Instructions').click();
        type(query<HTMLTextAreaElement>('textarea'), 'New');
        expect(save()).toMatchObject({ instructions: { format: 'html', value: 'New' } });
    });

    it('groups the settings, all open', () => {
        edition.init(host, stored());
        buttonNamed('Settings').click();
        const toggles = [...document.querySelectorAll('.exe-kit-group-toggle')];
        expect(toggles.map(toggle => [toggle.textContent, toggle.getAttribute('aria-expanded')])).toEqual([
            ['Presentation', 'true'],
            ['Answers', 'true'],
        ]);
        expect(document.querySelectorAll('.exe-kit-group-body:not([hidden]) input[type="checkbox"]')).toHaveLength(6);
        const share = query<HTMLInputElement>('[data-kit-path="behaviour.percentageQuestions"]');
        const { length } = stored().questions;
        type(share, '1');
        expect(query('output').textContent).toBe(`1 of ${length} questions`);
        expect(save()).toMatchObject({ behaviour: { percentageQuestions: 1 } });
    });

    it('lets the author choose when the notice of AI is shown, also before there are any', () => {
        edition.init(host, stored());
        buttonNamed('Settings').click();
        const notice = query<HTMLSelectElement>('[data-kit-path="behaviour.aiNotice"]');
        expect(notice.value).toBe('unreviewed');
        notice.value = 'always';
        notice.dispatchEvent(new Event('change'));
        expect(save()).toMatchObject({ behaviour: { aiNotice: 'always' } });
    });

    it('saves questions of AI not reviewed, and those reviewed stay so when they are edited', () => {
        const [question] = stored().questions;
        const questions = [
            { ...question, ai: 'reviewed' },
            { ...question, id: 'q2', ai: 'pending' },
        ];
        edition.init(host, { ...stored(), questions });
        type(query<HTMLTextAreaElement>(STATEMENT), 'Changed?');
        expect(save().questions).toMatchObject([{ text: 'Changed?', ai: 'reviewed' }, { ai: 'pending' }]);
        expect(save().defaultTexts.generatedWithAi).toBe('Generated with AI');
    });

    it('lets the author change every text the learner reads, in the Texts tab', () => {
        edition.init(host, stored());
        buttonNamed('Texts').click();
        const paths = [...document.querySelectorAll('.exe-kit-text-grid [data-kit-path]')].map(field =>
            field.getAttribute('data-kit-path'),
        );
        expect(paths).toEqual(TEXT_KEYS.map(key => `texts.${key}`));
        expect(query('[data-kit-group="texts-grading"] .exe-kit-group-toggle').textContent).toBe('Grading');
        const check = query<HTMLInputElement>('#exe-kit-texts-check');
        expect(check.placeholder).toBe('Check');
        type(check, 'Go');
        expect(save()).toMatchObject({ texts: { check: 'Go' } });
        const saved = save();
        expect(Object.keys(saved.defaultTexts)).toEqual([...TEXT_KEYS, 'unsupported']);
        expect(saved.defaultTexts).toMatchObject({ score: 'Score: %1 / %2', msgTypeGame: 'Form builder' });
    });

    it('writes the interface in the language of the application and the texts of learners in that of the content', () => {
        const globals = globalThis as unknown as Record<string, (text: string) => string>;
        globals._ = text => `[ui] ${text}`;
        globals.c_ = text => `[content] ${text}`;
        edition.init(host, stored());
        buttonNamed('[ui] Texts').click();
        expect(query('.exe-kit-intro').textContent).toBe('[ui] Type your own texts or use the default ones:');
        expect(query('label[for="exe-kit-texts-check"]').textContent).toBe('[ui] Button to check the answer');
        expect(query<HTMLInputElement>('#exe-kit-texts-check').placeholder).toBe('[content] Check');
        buttonNamed('[ui] Grading').click();
        const scorm = query<HTMLInputElement>('#exe-kit-isScorm-2');
        scorm.checked = true;
        scorm.dispatchEvent(new Event('change'));
        expect(query<HTMLInputElement>('#exe-kit-textButtonScorm').placeholder).toBe('[content] Save score');
        expect(save()).toMatchObject({
            textButtonScorm: '[content] Save score',
            defaultTexts: { check: '[content] Check', msgYouScore: '[content] Your score' },
        });
    });

    it('stores the grading where the shared code of the export reads it', () => {
        edition.init(host, stored());
        expect(save()).toMatchObject({
            isScorm: 0,
            textButtonScorm: 'Save score',
            weighted: 100,
            repeatActivity: true,
            evaluation: false,
            passScoreMode: 'global',
            defaultTexts: { msgYouScore: 'Your score', msgTypeGame: 'Form builder' },
        });

        buttonNamed('Grading').click();
        const button = query<HTMLInputElement>('#exe-kit-isScorm-2');
        button.checked = true;
        button.dispatchEvent(new Event('change'));
        type(query<HTMLInputElement>('#exe-kit-textButtonScorm'), 'Send');
        expect(save()).toMatchObject({ isScorm: 2, textButtonScorm: 'Send' });
    });
});
