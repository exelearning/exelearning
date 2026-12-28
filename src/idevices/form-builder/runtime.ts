import {
    type ActiveQuestion,
    mountQuestions,
    type QuestionRuntime,
    type QuestionTexts,
    renderQuestions,
} from '../../shared/idevice/questions/runtime';
import { type PagerTexts, QuestionPager, renderPager } from '../../shared/idevice/questions/pager';
import { multipleChoiceRuntime } from '../../shared/idevice/questions/multiple-choice/runtime';
import { shareOf } from '../../shared/idevice/questions/share';
import { singleChoiceRuntime } from '../../shared/idevice/questions/single-choice/runtime';
import { type ClassicRuntime, createRuntime } from '../../shared/idevice/runtime/bridge';
import { ActivityGrading, type GradingPage } from '../../shared/idevice/runtime/grading';
import { escapeHtml, richHtml } from '../../shared/idevice/runtime/html';
import { formatCount } from '../../shared/idevice/format';
import { gradingMessages } from '../../shared/idevice/grading';
import { type FormBuilderData, formBuilderData, textFor } from './data';

const CHECK = 'exe-activity-check';
const RETRY = 'exe-activity-retry';
const ANSWERS = 'exe-activity-answers';

const QUESTION_RUNTIMES: readonly QuestionRuntime[] = [singleChoiceRuntime, multipleChoiceRuntime];

const questionTexts = (data: FormBuilderData): QuestionTexts => ({
    right: textFor(data, 'right'),
    wrong: textFor(data, 'wrong'),
    hint: textFor(data, 'hint'),
    choose: textFor(data, 'choose'),
    solution: textFor(data, 'solution'),
});

const pagerTexts = (data: FormBuilderData): PagerTexts => ({
    previous: textFor(data, 'previous'),
    next: textFor(data, 'next'),
    position: textFor(data, 'position'),
});

function render(data: FormBuilderData): string {
    // The buttons only work with JavaScript, so they stay hidden until the activity starts. Checking is the main action.
    const button = (className: string, key: 'check' | 'retry' | 'showAnswers') =>
        `<button type="button" class="exe-activity-button ${key === 'check' ? 'is-primary' : 'is-secondary'} ${className}" hidden>${escapeHtml(textFor(data, key))}</button>`;
    const each = data.behaviour.feedback === 'each';
    const answers = data.behaviour.showAnswers ? button(ANSWERS, 'showAnswers') : '';
    const actions = `${each ? button(CHECK, 'check') : ''}${data.behaviour.retry ? button(RETRY, 'retry') : ''}${each ? answers : ''}`;
    const instructions = richHtml(data.instructions);
    return `${instructions ? `<div class="exe-activity-text exe-activity-instructions">${instructions}</div>` : ''}
<div class="exe-activity-questions">
${renderQuestions(QUESTION_RUNTIMES, data.questions, questionTexts(data), actions)}
</div>
${data.behaviour.oneByOne ? renderPager(pagerTexts(data)) : ''}
${each ? '' : button(CHECK, 'check') + answers}
<p class="exe-activity-score" role="status" tabindex="-1"></p>`;
}

export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
    const result = [...items];
    for (let last = result.length - 1; last > 0; last--) {
        const other = Math.floor(random() * (last + 1));
        [result[last], result[other]] = [result[other], result[last]];
    }
    return result;
}

function mount(
    root: HTMLElement,
    data: FormBuilderData,
    instanceId: string,
    signal: AbortSignal,
    page?: GradingPage,
): void {
    const list = root.querySelector('.exe-activity-questions')!;
    const score = root.querySelector<HTMLElement>('.exe-activity-score')!;
    const results = new Map<ActiveQuestion, 'right' | 'wrong'>();
    /** Questions whose right answer is in view. */
    const solved = new Set<ActiveQuestion>();
    const { shuffleQuestions, percentageQuestions } = data.behaviour;
    const asked = shareOf(shuffleQuestions ? shuffled(data.questions) : data.questions, percentageQuestions);
    /** Those of this learner, in the order they are seen. */
    const questions = mountQuestions(QUESTION_RUNTIMES, list, asked, questionTexts(data), instanceId, signal);
    // The others leave the page, and not only the view: they must not be printed either.
    list.replaceChildren(...questions.map(question => question.element));

    const grading = ActivityGrading.create({
        root,
        data,
        texts: gradingMessages(data),
        ideviceName: 'form-builder',
        total: questions.length,
        instanceId,
        page,
    });
    grading?.start(root).catch(error => console.error(error));

    const showScore = () => {
        const right = [...results.values()].filter(result => result === 'right').length;
        const finished = results.size === questions.length;
        score.textContent = finished ? formatCount(textFor(data, 'score'), right, questions.length) : '';
        grading?.update(right, finished);
    };
    const answersAll = root.querySelector<HTMLButtonElement>(`:scope > .${ANSWERS}`);
    /** Questions the learner has failed and whose right answer is not in view yet. */
    const unsolved = () => questions.filter(question => results.get(question) === 'wrong' && !solved.has(question));
    const offerAnswers = () => {
        const pending = unsolved();
        for (const question of questions) {
            const answersOne = question.element.querySelector<HTMLButtonElement>(`.${ANSWERS}`);
            if (answersOne) answersOne.hidden = !pending.includes(question);
        }
        if (answersAll) answersAll.hidden = !pending.length || results.size < questions.length;
    };
    const showAnswers = (failed: ActiveQuestion[]) => {
        for (const question of failed) {
            question.showSolution();
            solved.add(question);
        }
        offerAnswers();
        const first = questions.find(question => failed.includes(question));
        if (!first) return;
        pager?.show(first);
        // The button just pressed is gone.
        first.focusSolution();
    };
    answersAll?.addEventListener('click', () => showAnswers(unsolved()));

    const checkAll = root.querySelector<HTMLButtonElement>(`:scope > .${CHECK}`);
    /** It ends the activity, so with one question at a time it waits until the learner gets to the last one. */
    const offerCheck = () => {
        if (checkAll) checkAll.hidden = results.size === questions.length || pager?.seenAll === false;
    };
    const pagerElement = root.querySelector<HTMLElement>(':scope > .exe-activity-pager');
    const pager = pagerElement
        ? new QuestionPager(pagerElement, questions, pagerTexts(data), () => offerCheck())
        : null;

    const check = (question: ActiveQuestion, final = false) => {
        const result = question.check(final);
        if (result === 'unanswered') return false;
        results.set(question, result);
        const checkOne = question.element.querySelector<HTMLButtonElement>(`.${CHECK}`);
        const retry = question.element.querySelector<HTMLButtonElement>(`.${RETRY}`);
        if (checkOne) checkOne.hidden = true;
        if (retry) retry.hidden = result === 'right';
        offerAnswers();
        return true;
    };

    for (const question of questions) {
        if (data.behaviour.shuffleOptions) question.shuffleOptions?.(shuffled);
        const checkOne = question.element.querySelector<HTMLButtonElement>(`.${CHECK}`);
        const retry = question.element.querySelector<HTMLButtonElement>(`.${RETRY}`);
        if (checkOne) {
            checkOne.hidden = false;
            checkOne.addEventListener('click', () => {
                if (!check(question)) return question.focusAnswer();
                showScore();
                // The button just pressed is gone; without this the focus would go back to the top of the page.
                if (retry && !retry.hidden) retry.focus();
                else question.focusResult();
            });
        }
        question.element.querySelector(`.${ANSWERS}`)?.addEventListener('click', () => showAnswers([question]));
        retry?.addEventListener('click', () => {
            question.reset();
            results.delete(question);
            solved.delete(question);
            offerAnswers();
            retry.hidden = true;
            if (checkOne) checkOne.hidden = false;
            offerCheck();
            showScore();
            question.focusAnswer();
        });
    }
    offerCheck();
    checkAll?.addEventListener('click', () => {
        // As in the activities of eXeLearning with one button for everything: it ends the activity, and what has no
        // answer does not count as right.
        for (const question of questions) if (!results.has(question)) check(question, true);
        offerCheck();
        showScore();
        // The button is gone: the focus goes to the score, the closing of the activity.
        score.focus();
    });
}

export const formBuilderRuntime = (page?: GradingPage): ClassicRuntime =>
    createRuntime({
        className: 'exe-form-builder',
        data: formBuilderData,
        render,
        mount: (root, data, instanceId, signal) => mount(root, data, instanceId, signal, page),
    });
