import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { SingleChoiceQuestion } from '../../shared/idevice/questions/single-choice/data';
import type { Game, Gamification } from '../../shared/idevice/runtime/grading';
import { installDom, query } from '../../shared/idevice/testing/dom';
import { stopClock } from '../../shared/idevice/testing/time';
import { type FormBuilderData, formBuilderData, textFor } from './data';
import { formBuilderRuntime, shuffled } from './runtime';

const texts = {
    check: 'Check',
    right: 'Correct',
    wrong: 'Incorrect',
    retry: 'Try again',
    hint: 'Hint',
    choose: 'Select an answer.',
    showAnswers: 'Show answers',
    solution: 'Correct answer',
    previous: 'Previous',
    next: 'Next',
    position: 'Question %1 of %2',
    start: 'Start',
    timeLeft: 'Left: %1',
    timeUsed: 'Used: %1 of %2',
    timeOver: 'Time is up.',
    passed: 'You passed',
    notPassed: 'You failed',
    score: 'Score',
    generatedWithAi: 'Made with AI',
    generatedWithAiAndReviewed: 'Made with AI, reviewed',
};

const question = (id: string) => ({
    id,
    text: `<b>${id}</b>?`,
    options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
    ],
    correctOptionId: 'a',
    feedbackWrong: 'Read $& again',
    hint: 'Think',
});

const sample = (behaviour: Partial<FormBuilderData['behaviour']> = {}, ideviceId = 'one') => ({
    version: 1,
    ideviceId,
    instructions: 'First\n\nSecond\nline',
    questions: [question('q1'), question('q2')],
    behaviour: { showAnswers: true, ...behaviour },
    defaultTexts: texts,
});

describe('form-builder runtime', () => {
    let restore: () => void;
    const runtime = formBuilderRuntime();

    const show = (data: Record<string, unknown> & { ideviceId: string }) => {
        const host = document.body.appendChild(document.createElement('div'));
        host.id = data.ideviceId;
        host.innerHTML = runtime.renderView(data, null, '<div class="t">{content}</div>') as string;
        runtime.renderBehaviour(data);
        runtime.init();
        return host;
    };
    const card = (host: Element, position: number) => {
        const element = host.querySelectorAll<HTMLElement>('.exe-activity-question')[position];
        return {
            element,
            answer: (value: string) => {
                query<HTMLInputElement>(`input[value="${value}"]`, element).checked = true;
            },
            check: () => query<HTMLButtonElement>('.exe-activity-check', element),
            retry: () => query<HTMLButtonElement>('.exe-activity-retry', element),
            result: () => query('.exe-activity-result', element),
        };
    };
    const score = (host: Element) => query('.exe-activity-score', host).textContent;

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('has nothing to show without data', () => {
        expect(runtime.renderView({}, null, '{content}')).toBe(false);
        runtime.renderBehaviour(null);
        runtime.renderBehaviour(sample());
        expect(document.querySelector('.exe-activity')).toBeNull();
    });

    it('shows author texts as text', () => {
        const host = show(sample());
        expect(query('legend', host).textContent).toBe('<b>q1</b>?');
        // In a paragraph and with the common class, so that plain text is spaced as HTML would be.
        expect(query('legend.exe-activity-text > p', host).textContent).toBe('<b>q1</b>?');
        expect(query('.exe-activity-instructions', host).innerHTML).toBe('<p>First</p><p>Second<br>line</p>');
        expect(query('.t', host).firstElementChild?.className).toBe('exe-activity exe-form-builder');
    });

    it('shows the format of the texts that have it, in the page and in the result', () => {
        const html = (value: string) => ({ format: 'html', value });
        const rich = {
            ...question('q1'),
            text: html('<p>H<sub>2</sub>O?</p>'),
            feedbackWrong: html('<p><em>Read</em> $& again</p>'),
        };
        const data = { ...sample(), instructions: html('<p><b>Go</b></p>'), questions: [rich] };
        const host = show(data);
        expect(query('.exe-activity-instructions', host).innerHTML).toBe('<p><b>Go</b></p>');
        expect(query('legend', host).innerHTML).toBe('<p>H<sub>2</sub>O?</p>');
        const first = card(host, 0);
        first.answer('b');
        first.check().click();
        expect(first.result().innerHTML).toContain('<p><em>Read</em> $&amp; again</p>');
    });

    it('tells which questions are generated with AI until they are reviewed, or always', () => {
        const questions = [{ ...question('q1'), ai: 'pending' }, { ...question('q2'), ai: 'reviewed' }, question('q3')];
        const notices = (behaviour: Partial<FormBuilderData['behaviour']>, id: string) =>
            [...show({ ...sample(behaviour, id), questions }).querySelectorAll('.exe-activity-question')].map(
                item => item.querySelector('legend + .exe-activity-ai')?.textContent?.trim() ?? '',
            );
        expect(notices({}, 'one')).toEqual(['Made with AI', '', '']);
        expect(notices({ aiNotice: 'always' }, 'two')).toEqual(['Made with AI', 'Made with AI, reviewed', '']);
    });

    it('is complete without JavaScript, and does not offer buttons that would not work', () => {
        const html = runtime.renderView(sample(), null, '') as string;
        expect(html.match(/<button/g)?.length).toBe(html.match(/<button[^>]* hidden>/g)?.length);
    });

    it('asks for an answer, corrects it and lets the learner try again', () => {
        const host = show(sample());
        const first = card(host, 0);
        first.check().click();
        expect(first.result().textContent).toBe('Select an answer.');
        expect(document.activeElement).toBe(query('input', first.element));

        first.answer('b');
        first.check().click();
        expect(first.result().className).toContain('is-wrong');
        expect(first.result().textContent).toBe('IncorrectRead $& again');
        expect(first.check().hidden).toBe(true);
        expect(document.activeElement).toBe(first.retry());

        first.retry().click();
        expect(first.result().textContent).toBe('');
        expect(query<HTMLInputElement>('input:checked, input', first.element).disabled).toBe(false);
        first.answer('a');
        first.check().click();
        expect(first.result().className).toContain('is-right');
        expect(first.retry().hidden).toBe(true);
        // Nothing to press after a right answer: the focus goes to the result instead of the top of the page.
        expect(document.activeElement).toBe(first.result());
        expect(score(host)).toBe('');

        const second = card(host, 1);
        second.answer('b');
        second.check().click();
        expect(score(host)).toBe('Score: 1 / 2');
        second.retry().click();
        expect(score(host)).toBe('');
    });

    it('takes a multiple choice as right with every right option marked and no other', () => {
        const several = {
            ...question('q1'),
            type: 'multiple-choice',
            options: ['a', 'b', 'c'].map(id => ({ id, text: id })),
            correctOptionIds: ['a', 'c'],
        };
        const first = card(show({ ...sample(), questions: [several] } as ReturnType<typeof sample>), 0);
        first.check().click();
        expect(first.result().textContent).toBe('Select an answer.');
        for (const [marked, right] of [
            [['a'], false],
            [['a', 'b'], false],
            [['a', 'b', 'c'], false],
            [['a', 'c'], true],
        ] as const) {
            for (const id of marked) first.answer(id);
            first.check().click();
            expect(first.result().classList.contains('is-right')).toBe(right);
            if (!right) first.retry().click();
        }
        expect(first.element.querySelectorAll('input[type="checkbox"]:disabled')).toHaveLength(3);
    });

    it('can correct all the questions at the end', () => {
        const host = show(sample({ feedback: 'end', retry: false }));
        const all = query<HTMLButtonElement>('.exe-activity-check', host);
        expect(host.querySelectorAll('.exe-activity-check')).toHaveLength(1);
        card(host, 0).answer('a');
        card(host, 1).answer('b');
        all.click();
        expect(all.hidden).toBe(true);
        expect(score(host)).toBe('Score: 1 / 2');
        expect(document.activeElement).toBe(query('.exe-activity-score', host));
        expect(host.querySelector('.exe-activity-retry')).toBeNull();
    });

    it('ends the activity when correcting at the end, with what has no answer as not right', () => {
        const host = show(sample({ feedback: 'end' }));
        card(host, 0).answer('a');
        query<HTMLButtonElement>('.exe-activity-end > .exe-activity-check', host).click();
        expect(score(host)).toBe('Score: 1 / 2');
        const blank = card(host, 1);
        expect(blank.result().className).toContain('is-wrong');
        expect(blank.element.querySelectorAll('input:disabled')).toHaveLength(2);
        expect(blank.element.querySelector('.exe-activity-retry')).toBeNull();
    });

    it('starts the whole activity again when correcting at the end, also if everything was right', () => {
        const host = show(sample({ feedback: 'end', oneByOne: true }));
        const [all, restart] = ['check', 'restart'].map(name =>
            query<HTMLButtonElement>(`.exe-activity-end > .exe-activity-${name}`, host),
        );
        query<HTMLButtonElement>('.exe-activity-next', host).click();
        for (const position of [0, 1]) card(host, position).answer('a');
        expect(restart.hidden).toBe(true);
        all.click();
        expect([score(host), restart.hidden]).toEqual(['Score: 2 / 2', false]);
        restart.click();
        expect([score(host), restart.hidden]).toEqual(['', true]);
        expect(host.querySelectorAll('input:checked, input:disabled')).toHaveLength(0);
        expect(document.activeElement).toBe(card(host, 0).element);
    });

    it('tells a screen reader the score once, and not every result, when correcting at the end', () => {
        const live = (host: Element) =>
            [...host.querySelectorAll('[role="status"]')].filter(element => element.textContent?.trim()).length;
        const host = show(sample({ feedback: 'end' }));
        query<HTMLButtonElement>('.exe-activity-end > .exe-activity-check', host).click();
        // Neither the results nor the score, which has the focus.
        expect(live(host)).toBe(0);
        query<HTMLButtonElement>('.exe-activity-restart', host).click();
        expect(card(host, 0).result().getAttribute('role')).toBe('status');
        const each = show(sample({}, 'two'));
        card(each, 0).answer('a');
        card(each, 0).check().click();
        expect(live(each)).toBe(1);
    });

    it('tells the progress report that it counts', () => {
        const data = { ...sample(), evaluation: true, evaluationID: 'report1' };
        const view = (id?: string) => runtime.renderView(data, null, '{content}', id) as string;
        // The expression of the progress report.
        const found = (html: string) => html.match(/data-id="([^"]+)"[^>]*data-evaluationid="([^"]+)"/)?.slice(1);
        expect(found(view())).toEqual(['one', 'report1']);
        // The workarea gives the id apart: the data does not have it the first time.
        expect(found(view('other'))).toEqual(['other', 'report1']);
        expect(view()).toContain('data-evaluationb="true"');
        expect(runtime.renderView(sample(), null, '{content}')).not.toContain('data-evaluation');
    });

    it('shows the format of a hint', () => {
        const withHint = (hint: unknown) =>
            runtime.renderView({ ...sample(), questions: [{ ...question('q1'), hint }] }, null, '{content}') as string;
        const link = '<a href="x">this</a>';
        expect(withHint({ format: 'html', value: `<p>See ${link}</p>` })).toContain(link);
        expect(withHint({ format: 'html', value: '<p>&nbsp;</p>' })).not.toContain('exe-activity-hint');
    });

    it('shows the feedback itself and not a copy, also after trying again', () => {
        const html = { format: 'html', value: '<p class="effect">Read</p>' };
        const data = { ...sample(), questions: [{ ...question('q1'), feedbackWrong: html }] };
        const host = show(data);
        const effect = query('.effect', host);
        const first = card(host, 0);
        for (let time = 0; time < 2; time++) {
            first.answer('b');
            first.check().click();
            expect(first.result().contains(effect)).toBe(true);
            first.retry().click();
            expect(first.result().childNodes).toHaveLength(0);
        }
        expect(host.querySelectorAll('.effect')).toHaveLength(1);
    });

    it('offers the right answer of each question once it is failed', () => {
        const host = show(sample());
        const first = card(host, 0);
        const answers = query<HTMLButtonElement>('.exe-activity-answers', first.element);
        expect(answers.hidden).toBe(true);
        first.answer('b');
        first.check().click();
        expect(answers.hidden).toBe(false);
        answers.click();
        expect(answers.hidden).toBe(true);
        expect(query('.exe-activity-option:has(.exe-activity-solution)', first.element).textContent).toContain('Yes');
        expect(document.activeElement?.textContent).toContain('Correct answer');
        expect(card(host, 1).element.querySelector('.exe-activity-solution')).toBeNull();

        first.retry().click();
        expect(host.querySelector('.exe-activity-solution')).toBeNull();
        first.answer('a');
        first.check().click();
        expect(answers.hidden).toBe(true);
    });

    it('offers all the right answers with one button when correcting at the end', () => {
        const host = show(sample({ feedback: 'end' }));
        expect(host.querySelectorAll('.exe-activity-answers')).toHaveLength(1);
        const answers = query<HTMLButtonElement>('.exe-activity-end > .exe-activity-answers', host);
        const all = query<HTMLButtonElement>('.exe-activity-end > .exe-activity-check', host);
        card(host, 0).answer('a');
        all.click();
        expect(answers.hidden).toBe(false);
        answers.click();
        // The first one is right already: there is nothing to point out.
        expect(card(host, 0).element.querySelector('.exe-activity-solution')).toBeNull();
        expect(card(host, 1).element.querySelectorAll('.exe-activity-solution')).toHaveLength(1);
        expect(score(host)).toBe('Score: 1 / 2');

        query<HTMLButtonElement>('.exe-activity-restart', host).click();
        expect(answers.hidden).toBe(true);
        expect(host.querySelector('.exe-activity-solution')).toBeNull();
        card(host, 1).answer('b');
        all.click();
        expect(answers.hidden).toBe(false);
    });

    it('leaves an activity saved before that button existed as it was, without the names of texts it does not have', () => {
        const { showAnswers: _button, solution: _solution, ...before } = texts;
        const data = { ...sample(), behaviour: { feedback: 'each', retry: true }, defaultTexts: before };
        const html = runtime.renderView(data, null, '{content}') as string;
        expect(html).not.toContain('exe-activity-answers');
        expect(html).not.toContain('showAnswers');
    });

    it('says at the end whether the minimum score is reached, if the author wants it', () => {
        const finish = (ideviceId: string, answers: string[]) => {
            const data = { passScoreMode: 'custom', passScoreCustom: 6, ...sample({ passMessage: true }, ideviceId) };
            const host = show(data);
            answers.forEach((answer, position) => {
                expect(score(host)).toBe('');
                card(host, position).answer(answer);
                card(host, position).check().click();
            });
            return host;
        };
        const failed = finish('one', ['a', 'b']);
        expect(score(failed)).toBe('Score: 1 / 2 You failed');
        expect(query('.exe-activity-score-value', failed).textContent).toBe('1 / 2');
        expect(query('.exe-activity-verdict', failed).className).toContain('is-danger');
        card(failed, 1).retry().click();
        expect(score(failed)).toBe('');
        const passed = finish('two', ['a', 'a']);
        expect(score(passed)).toBe('Score: 2 / 2 You passed');
        expect(query('.exe-activity-verdict', passed).className).toContain('is-success');
    });

    it('asks a share of the questions: the first ones or, if they are shuffled, any', () => {
        const ids = (host: Element) =>
            [...host.querySelectorAll<HTMLElement>('[data-question]')].map(item => item.dataset.question);
        const data = sample({ percentageQuestions: 50 });
        const host = show(data);
        expect(ids(host)).toEqual(['q1']);
        card(host, 0).answer('a');
        card(host, 0).check().click();
        expect(score(host)).toBe('Score: 1 / 1');
        // Without JavaScript, all of them.
        expect(runtime.renderView(data, null, '{content}')).toContain('data-question="q2"');

        const random = Math.random;
        Math.random = () => 0;
        expect(ids(show(sample({ percentageQuestions: 50, shuffleQuestions: true }, 'two')))).toEqual(['q2']);
        Math.random = random;
    });

    describe('with a time limit', () => {
        let time: ReturnType<typeof stopClock>;
        beforeEach(() => {
            time = stopClock();
        });
        afterEach(() => {
            document.body.replaceChildren();
            time.restore();
        });
        const button = (host: Element, name: string) =>
            query<HTMLButtonElement>(`.exe-activity-end > .exe-activity-${name}`, host);
        const list = (host: Element) => query('.exe-activity-questions', host);
        const start = (host: Element) => query<HTMLButtonElement>('.exe-activity-start', host).click();
        const shown = (host: Element) => query('.exe-activity-time', host).textContent;

        it('shows the questions when the learner starts, and corrects them when the time ends', () => {
            const host = show(sample({ timeLimit: 1, feedback: 'end', oneByOne: true }));
            const pager = query('.exe-activity-pager', host);
            expect([list(host).hidden, pager.hidden, button(host, 'check').hidden]).toEqual([true, true, true]);
            start(host);
            expect([list(host).hidden, pager.hidden]).toEqual([false, false]);
            expect(document.activeElement).toBe(card(host, 0).element);
            card(host, 0).answer('a');
            time.pass(60);
            expect(shown(host)).toBe('Time is up.');
            expect(score(host)).toBe('Score: 1 / 2');
            expect(document.activeElement).toBe(query('.exe-activity-score', host));

            button(host, 'restart').click();
            expect([shown(host), score(host), button(host, 'restart').hidden]).toEqual(['Left: 1:00', '', true]);
            expect(host.querySelectorAll('input:checked')).toHaveLength(0);
            time.pass(60);
            expect(score(host)).toBe('Score: 0 / 2');
        });

        it('stops the time when everything is corrected, and offers to start again only if something is wrong', () => {
            const host = show(sample({ timeLimit: 1 }));
            start(host);
            card(host, 0).answer('b');
            card(host, 0).check().click();
            // One by one while there is time.
            card(host, 0).retry().click();
            card(host, 0).answer('a');
            card(host, 0).check().click();
            card(host, 1).answer('b');
            time.pass(10);
            card(host, 1).check().click();
            time.pass(90);
            expect(shown(host)).toBe('Used: 0:10 of 1:00');
            expect(card(host, 1).retry().hidden).toBe(true);
            button(host, 'restart').click();
            for (const position of [0, 1]) {
                card(host, position).answer('a');
                card(host, position).check().click();
            }
            expect(score(host)).toBe('Score: 2 / 2');
            expect(button(host, 'restart').hidden).toBe(true);
        });

        it('shows everything without JavaScript, and has no way to start again if there are no retries', () => {
            const html = runtime.renderView(sample({ timeLimit: 1, retry: false }), null, '{content}') as string;
            expect(html).toContain('<div class="exe-activity-timer" hidden>');
            expect(html).not.toMatch(/exe-activity-questions"[^>]*hidden|exe-activity-restart/);
            expect(runtime.renderView(sample(), null, '{content}')).not.toContain('exe-activity-timer');
        });
    });

    describe('one question at a time', () => {
        const inView = (host: Element) =>
            [...host.querySelectorAll<HTMLElement>('.exe-activity-question')].filter(item => !item.hidden);
        const next = (host: Element) => query<HTMLButtonElement>('.exe-activity-next', host);

        it('corrects each question in its turn', () => {
            const host = show(sample({ oneByOne: true }));
            expect(inView(host)).toEqual([card(host, 0).element]);
            card(host, 0).answer('a');
            card(host, 0).check().click();
            next(host).click();
            expect(inView(host)).toEqual([card(host, 1).element]);
            card(host, 1).answer('a');
            card(host, 1).check().click();
            expect(score(host)).toBe('Score: 2 / 2');
        });

        it('offers the button that ends the activity at the last question, and goes to what was failed', () => {
            const host = show(sample({ oneByOne: true, feedback: 'end' }));
            const all = query<HTMLButtonElement>('.exe-activity-end > .exe-activity-check', host);
            expect(all.hidden).toBe(true);
            next(host).click();
            expect(all.hidden).toBe(false);
            card(host, 1).answer('a');
            all.click();
            expect(all.hidden).toBe(true);
            expect(score(host)).toBe('Score: 1 / 2');
            query<HTMLButtonElement>('.exe-activity-end > .exe-activity-answers', host).click();
            expect(inView(host)).toEqual([card(host, 0).element]);
            expect(document.activeElement?.textContent).toContain('Correct answer');
            query<HTMLButtonElement>('.exe-activity-restart', host).click();
            // From the first question: the button waits for the last one again.
            expect(all.hidden).toBe(true);
        });

        it('follows the order in which the questions are seen', () => {
            const random = Math.random;
            Math.random = () => 0;
            const host = show(sample({ oneByOne: true, shuffleQuestions: true }));
            Math.random = random;
            expect(inView(host).map(item => item.dataset.question)).toEqual(['q2']);
            next(host).click();
            expect(inView(host).map(item => item.dataset.question)).toEqual(['q1']);
        });

        it('leaves the whole list in the page, for who has no JavaScript', () => {
            const html = runtime.renderView(sample({ oneByOne: true }), null, '{content}') as string;
            expect(html).not.toMatch(/<fieldset[^>]*hidden/);
            expect(html).toContain('<div class="exe-activity-pager" hidden>');
            expect(runtime.renderView(sample(), null, '{content}')).not.toContain('exe-activity-pager');
        });
    });

    it('has no button for the answers if the author turned it off', () => {
        for (const feedback of ['each', 'end'] as const) {
            const data = sample({ feedback, showAnswers: false });
            expect(runtime.renderView(data, null, '{content}')).not.toContain('exe-activity-answers');
        }
    });

    it('adds the numbers to a result without placeholders, also one with a literal %', () => {
        const host = show({ ...sample({ feedback: 'end' }), texts: { score: 'Result (100%)' } });
        card(host, 0).answer('a');
        card(host, 1).answer('a');
        query<HTMLButtonElement>('.exe-activity-check', host).click();
        expect(score(host)).toBe('Result (100%): 2 / 2');
    });

    it('puts the numbers where the text of the result says, in any order', () => {
        const data = { ...sample({ feedback: 'end' }), texts: { score: '%2 questions, %1 right' } };
        const host = show(data);
        card(host, 0).answer('a');
        card(host, 1).answer('b');
        query<HTMLButtonElement>('.exe-activity-check', host).click();
        expect(score(host)).toBe('2 questions, 1 right');
    });

    it('brings the common button back when the activity is tried again', () => {
        const host = show(sample({ feedback: 'end' }));
        const all = query<HTMLButtonElement>('.exe-activity-end > .exe-activity-check', host);
        card(host, 0).answer('b');
        card(host, 1).answer('a');
        all.click();
        query<HTMLButtonElement>('.exe-activity-restart', host).click();
        expect(all.hidden).toBe(false);
    });

    it('keeps two copies in the same page apart, and starts each one once', () => {
        const one = show(sample());
        const two = show(sample({}, 'two'));
        runtime.renderBehaviour(sample());
        card(one, 0).answer('b');
        card(two, 0).answer('a');
        expect(query<HTMLInputElement>('input', one).name).not.toBe(query<HTMLInputElement>('input', two).name);
        card(one, 0).check().click();
        expect(card(one, 0).result().className).toContain('is-wrong');
        expect(card(two, 0).result().textContent).toBe('');
    });

    it('works with questions stored without ids, as converters or the API may send them', () => {
        const data = sample();
        const host = show({
            ...data,
            // The answer points to an option, so the options keep their ids.
            questions: data.questions.map(({ id: _id, ...question }) => question),
        });
        const first = card(host, 0);
        first.answer('a');
        first.check().click();
        expect(first.result().className).toContain('is-right');
        const second = card(host, 1);
        second.answer('b');
        second.check().click();
        expect(score(host)).toBe('Score: 1 / 2');
    });

    it('shuffles without losing anything', () => {
        const host = show(sample({ shuffleQuestions: true, shuffleOptions: true }));
        const ids = [...host.querySelectorAll<HTMLElement>('[data-question]')].map(item => item.dataset.question);
        expect(ids.sort()).toEqual(['q1', 'q2']);
        expect(host.querySelectorAll('input')).toHaveLength(4);
        expect(shuffled([1, 2, 3], () => 0)).toEqual([2, 3, 1]);
    });

    it('asks for an answer from the first option as it is seen, also when they are shuffled', () => {
        const random = Math.random;
        Math.random = () => 0;
        const host = show(sample({ shuffleOptions: true }));
        Math.random = random;
        const first = card(host, 0);
        expect(query<HTMLInputElement>('input', first.element).value).toBe('b');
        first.check().click();
        expect(document.activeElement).toBe(query('input', first.element));
        query<HTMLButtonElement>('.exe-activity-check', card(host, 1).element).click();
        expect(document.activeElement).toBe(query('input', card(host, 1).element));
    });

    it('reports its score through the shared grading code', () => {
        const scores: [string, number, boolean][] = [];
        const record = (name: string) => (game: Game) => scores.push([name, game.scorerp, game.gameOver]);
        const shared = {
            scorm: {
                registerActivity: () => {},
                sendScoreNew: (_auto: boolean, game: Game) => record('sent')(game),
                getUserName: () => '',
                getPreviousScore: () => '',
            },
            report: {
                saveEvaluation: record('report'),
                updateEvaluationIcon: () => {},
                showPassScoreNotice: () => null,
            },
        } satisfies Gamification;
        const graded = formBuilderRuntime({ $exeDevices: { iDevice: { gamification: shared } }, document });
        const data = { ...sample({}, 'graded'), isScorm: 1, evaluation: true, evaluationID: 'report-1' };
        const host = document.body.appendChild(document.createElement('div'));
        host.id = data.ideviceId;
        host.innerHTML = graded.renderView(data, null, '{content}') as string;
        graded.renderBehaviour(data);

        const first = card(host, 0);
        first.answer('a');
        first.check().click();
        const second = card(host, 1);
        second.answer('b');
        second.check().click();
        expect(scores).toEqual([
            ['sent', 5, false],
            ['report', 5, true],
            ['sent', 5, true],
        ]);
    });
});

describe('form-builder data', () => {
    it('repairs incomplete data, leaving out what is not a question', () => {
        const data = formBuilderData.parse({
            questions: [null, 'text', { options: [{ text: 'Only' }], correctOptionId: 'x' }],
        });
        expect(data.questions).toHaveLength(1);
        const questions = data.questions as SingleChoiceQuestion[];
        expect(questions.every(item => item.options.length === 2 && item.correctOptionId === '')).toBe(true);
        expect(data.behaviour).toEqual({
            feedback: 'each',
            retry: true,
            showAnswers: false,
            passMessage: false,
            shuffleQuestions: false,
            percentageQuestions: 100,
            shuffleOptions: false,
            oneByOne: false,
            timeLimit: 0,
            aiNotice: 'unreviewed',
        });
    });

    it('prefers the text of the author to the default one', () => {
        const data = formBuilderData.parse({
            texts: { check: ' Go ' },
            defaultTexts: { check: 'Check', right: 'Yes' },
        });
        expect(textFor(data, 'check')).toBe('Go');
        expect(textFor(data, 'right')).toBe('Yes');
        expect(textFor(data, 'wrong')).toBe('Wrong');
    });
});
