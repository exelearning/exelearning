import {
    type ActiveQuestion,
    mountQuestions,
    type QuestionRuntime,
    type QuestionTexts,
    renderQuestions,
} from '../../shared/idevice/questions/runtime';
import { multipleChoiceRuntime } from '../../shared/idevice/questions/multiple-choice/runtime';
import { singleChoiceRuntime } from '../../shared/idevice/questions/single-choice/runtime';
import { type ClassicRuntime, createRuntime } from '../../shared/idevice/runtime/bridge';
import { ActivityGrading, type GradingPage } from '../../shared/idevice/runtime/grading';
import { escapeHtml, richHtml } from '../../shared/idevice/runtime/html';
import { format } from '../../shared/idevice/format';
import { gradingMessages } from '../../shared/idevice/grading';
import { type FormBuilderData, formBuilderData, textFor } from './data';

const CHECK = 'exe-activity-check';
const RETRY = 'exe-activity-retry';

const QUESTION_RUNTIMES: readonly QuestionRuntime[] = [singleChoiceRuntime, multipleChoiceRuntime];

const questionTexts = (data: FormBuilderData): QuestionTexts => ({
    right: textFor(data, 'right'),
    wrong: textFor(data, 'wrong'),
    hint: textFor(data, 'hint'),
    choose: textFor(data, 'choose'),
});

/**
 * The result at the end. A text without placeholders, as saved before it had them, is followed by the numbers; a
 * literal `%`, as in "100%", is not a placeholder.
 */
const scoreText = (template: string, right: number, total: number): string =>
    /%(\d|s)/.test(template) ? format(template, right, total) : format(`${template}: %1 / %2`, right, total);

function render(data: FormBuilderData): string {
    // The buttons only work with JavaScript, so they stay hidden until the activity starts. Checking is the main action.
    const button = (className: string, key: 'check' | 'retry') =>
        `<button type="button" class="exe-activity-button ${key === 'check' ? 'is-primary' : 'is-secondary'} ${className}" hidden>${escapeHtml(textFor(data, key))}</button>`;
    const each = data.behaviour.feedback === 'each';
    const actions = `${each ? button(CHECK, 'check') : ''}${data.behaviour.retry ? button(RETRY, 'retry') : ''}`;
    const instructions = richHtml(data.instructions);
    return `${instructions ? `<div class="exe-activity-text exe-activity-instructions">${instructions}</div>` : ''}
<div class="exe-activity-questions">
${renderQuestions(QUESTION_RUNTIMES, data.questions, questionTexts(data), actions)}
</div>
${each ? '' : button(CHECK, 'check')}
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
    const questions = mountQuestions(QUESTION_RUNTIMES, list, data.questions, questionTexts(data), instanceId, signal);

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
        score.textContent = finished ? scoreText(textFor(data, 'score'), right, questions.length) : '';
        grading?.update(right, finished);
    };
    const checkAll = root.querySelector<HTMLButtonElement>(`:scope > .${CHECK}`);

    const check = (question: ActiveQuestion, final = false) => {
        const result = question.check(final);
        if (result === 'unanswered') return false;
        results.set(question, result);
        const checkOne = question.element.querySelector<HTMLButtonElement>(`.${CHECK}`);
        const retry = question.element.querySelector<HTMLButtonElement>(`.${RETRY}`);
        if (checkOne) checkOne.hidden = true;
        if (retry) retry.hidden = result === 'right';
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
        retry?.addEventListener('click', () => {
            question.reset();
            results.delete(question);
            retry.hidden = true;
            if (checkOne) checkOne.hidden = false;
            if (checkAll) checkAll.hidden = false;
            showScore();
            question.focusAnswer();
        });
    }
    if (checkAll) {
        checkAll.hidden = false;
        checkAll.addEventListener('click', () => {
            // As in the activities of eXeLearning with one button for everything: it ends the activity, and what has no
            // answer does not count as right.
            for (const question of questions) if (!results.has(question)) check(question, true);
            checkAll.hidden = true;
            showScore();
            // The button is gone: the focus goes to the score, the closing of the activity.
            score.focus();
        });
    }
    if (data.behaviour.shuffleQuestions) list.append(...shuffled(questions).map(question => question.element));
}

export const formBuilderRuntime = (page?: GradingPage): ClassicRuntime =>
    createRuntime({
        className: 'exe-form-builder',
        data: formBuilderData,
        render,
        mount: (root, data, instanceId, signal) => mount(root, data, instanceId, signal, page),
    });
