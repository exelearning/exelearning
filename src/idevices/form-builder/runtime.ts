import {
    type ActiveQuestion,
    mountQuestions,
    type QuestionRuntime,
    type QuestionTexts,
    renderQuestions,
} from '../../shared/idevice/questions/runtime';
import { focusQuestion, type PagerTexts, QuestionPager, renderPager } from '../../shared/idevice/questions/pager';
import { multipleChoiceRuntime } from '../../shared/idevice/questions/multiple-choice/runtime';
import { shareOf } from '../../shared/idevice/questions/share';
import { singleChoiceRuntime } from '../../shared/idevice/questions/single-choice/runtime';
import { renderAiNotice } from '../../shared/idevice/runtime/aiNotice';
import { type ClassicRuntime, createRuntime } from '../../shared/idevice/runtime/bridge';
import { ActivityGrading, evaluationMark, type GradingPage, isPassed } from '../../shared/idevice/runtime/grading';
import { escapeHtml, figure, richHtml } from '../../shared/idevice/runtime/html';
import { ActivityTimer, renderTimer, type TimerTexts } from '../../shared/idevice/runtime/timer';
import { countParts } from '../../shared/idevice/format';
import { gradingMessages } from '../../shared/idevice/grading';
import { type FormBuilderData, formBuilderData, textFor } from './data';

const CHECK = 'exe-activity-check';
const RETRY = 'exe-activity-retry';
const ANSWERS = 'exe-activity-answers';
const RESTART = 'exe-activity-restart';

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

const timerTexts = (data: FormBuilderData): TimerTexts => ({
    start: textFor(data, 'start'),
    timeLeft: textFor(data, 'timeLeft'),
    timeUsed: textFor(data, 'timeUsed'),
    timeOver: textFor(data, 'timeOver'),
});

function render(data: FormBuilderData, instanceId: string): string {
    // The buttons only work with JavaScript, so they stay hidden until the activity starts. Checking is the main action.
    const button = (className: string, key: 'check' | 'retry' | 'showAnswers') =>
        `<button type="button" class="exe-activity-button ${key === 'check' ? 'is-primary' : 'is-secondary'} ${className}" hidden>${escapeHtml(textFor(data, key))}</button>`;
    const each = data.behaviour.feedback === 'each';
    const answers = data.behaviour.showAnswers ? button(ANSWERS, 'showAnswers') : '';
    const { retry } = data.behaviour;
    const actions = each ? `${button(CHECK, 'check')}${retry ? button(RETRY, 'retry') : ''}${answers}` : '';
    const limited = data.behaviour.timeLimit > 0;
    const instructions = richHtml(data.instructions);
    const noticeTexts = {
        generated: textFor(data, 'generatedWithAi'),
        reviewed: textFor(data, 'generatedWithAiAndReviewed'),
    };
    return `${instructions ? `<div class="exe-activity-text exe-activity-instructions">${instructions}</div>` : ''}
${limited ? renderTimer(timerTexts(data)) : ''}
<div class="exe-activity-questions">
${renderQuestions(QUESTION_RUNTIMES, data.questions, questionTexts(data), actions, question => renderAiNotice(question.ai, data.behaviour.aiNotice, noticeTexts))}
</div>
${data.behaviour.oneByOne ? renderPager(pagerTexts(data)) : ''}
<div class="exe-activity-end">
<p class="exe-activity-score" role="status" tabindex="-1"></p>
${each ? '' : button(CHECK, 'check') + answers}
${retry && (limited || !each) ? button(RESTART, 'retry') : ''}
</div>
${evaluationMark(data, instanceId)}`;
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
    const list = root.querySelector<HTMLElement>('.exe-activity-questions')!;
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

    /** `focused`: the focus goes to the score, which is then read once. A live region too would be read twice. */
    const showScore = (focused = false) => {
        if (focused) score.removeAttribute('role');
        else score.setAttribute('role', 'status');
        const right = [...results.values()].filter(result => result === 'right').length;
        const finished = results.size === questions.length;
        const parts = countParts(textFor(data, 'score'), right, questions.length);
        score.replaceChildren(...(finished ? figure('score', ...parts) : []));
        if (finished && data.behaviour.passMessage) {
            const passed = isPassed(right, questions.length, data, page);
            const message = document.createElement('span');
            message.className = `exe-activity-verdict exe-activity-note ${passed ? 'is-success' : 'is-danger'}`;
            message.textContent = textFor(data, passed ? 'passed' : 'notPassed');
            score.append(' ', message);
        }
        grading?.update(right, finished);
        if (!finished) return;
        if (timer) {
            // The time is for the whole activity, so trying again is too: question by question there would be no limit.
            timer.stop();
            for (const question of questions) {
                const retry = question.element.querySelector<HTMLButtonElement>(`.${RETRY}`);
                if (retry) retry.hidden = true;
            }
        }
        // Corrected at the end, the whole activity can always be done again, as in the Form.
        if (restart) restart.hidden = data.behaviour.feedback === 'each' && right === questions.length;
    };
    const answersAll = root.querySelector<HTMLButtonElement>(`.exe-activity-end > .${ANSWERS}`);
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

    const checkAll = root.querySelector<HTMLButtonElement>(`.exe-activity-end > .${CHECK}`);
    /** It ends the activity, so with one question at a time it waits until the learner gets to the last one. */
    const offerCheck = () => {
        if (checkAll) checkAll.hidden = list.hidden || results.size === questions.length || pager?.seenAll === false;
    };
    const pagerElement = root.querySelector<HTMLElement>(':scope > .exe-activity-pager');
    const pager = pagerElement
        ? new QuestionPager(pagerElement, questions, pagerTexts(data), () => offerCheck())
        : null;

    const restart = root.querySelector<HTMLButtonElement>(`.exe-activity-end > .${RESTART}`);
    const timerElement = root.querySelector<HTMLElement>(':scope > .exe-activity-timer');
    const timer = timerElement
        ? new ActivityTimer(timerElement, {
              minutes: data.behaviour.timeLimit,
              texts: timerTexts(data),
              signal,
              onStart: () => begin(),
              onEnd: () => finish(),
          })
        : null;
    /** Bring the questions into view, from the first one. */
    const begin = () => {
        list.hidden = false;
        pager?.restart();
        offerCheck();
        if (questions[0]) focusQuestion(questions[0]);
    };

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

    /** End the activity: what has no answer does not count as right. */
    const finish = () => {
        for (const question of questions) if (!results.has(question)) check(question, true);
        offerCheck();
        showScore(true);
        // The button pressed is gone: the focus goes to the score, the closing of the activity.
        score.focus();
    };
    const reset = (question: ActiveQuestion) => {
        question.reset();
        results.delete(question);
        solved.delete(question);
        const checkOne = question.element.querySelector<HTMLButtonElement>(`.${CHECK}`);
        const retry = question.element.querySelector<HTMLButtonElement>(`.${RETRY}`);
        if (retry) retry.hidden = true;
        if (checkOne) checkOne.hidden = false;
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
            reset(question);
            offerAnswers();
            offerCheck();
            showScore();
            question.focusAnswer();
        });
    }
    checkAll?.addEventListener('click', finish);
    restart?.addEventListener('click', () => {
        questions.forEach(reset);
        restart.hidden = true;
        offerAnswers();
        showScore();
        timer?.start();
        begin();
    });
    if (timer) {
        // Until the learner starts.
        list.hidden = true;
        if (pagerElement) pagerElement.hidden = true;
    }
    offerCheck();
}

export const formBuilderRuntime = (page?: GradingPage): ClassicRuntime =>
    createRuntime({
        className: 'exe-form-builder',
        data: formBuilderData,
        render,
        mount: (root, data, instanceId, signal) => mount(root, data, instanceId, signal, page),
    });
