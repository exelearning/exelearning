import { escapeHtml, paragraphs } from '../../runtime/html';
import type { ActiveQuestion, QuestionResult, QuestionRuntime, QuestionTexts } from '../runtime';
import type { SingleChoiceQuestion } from './data';

/** Markup of one question. `actions` goes after the options. */
export function renderChoice(question: SingleChoiceQuestion, texts: QuestionTexts, actions: string): string {
    const options = question.options
        .map(
            option => `<li><label class="exe-activity-option">
<input type="radio" name="${escapeHtml(question.id)}" value="${escapeHtml(option.id)}">
<span>${escapeHtml(option.text)}</span>
</label></li>`,
        )
        .join('\n');
    const hint = question.hint.trim()
        ? `<details class="exe-activity-hint"><summary>${escapeHtml(texts.hint)}</summary><div class="exe-activity-text exe-activity-hint-content">${paragraphs(question.hint)}</div></details>`
        : '';
    // In the page from the start, hidden: the exports turn the formulas of the page into images.
    const result = (name: QuestionResult, title: string, feedback = '') =>
        `<div data-result="${name}" hidden="hidden"><p><strong>${escapeHtml(title)}</strong></p>${paragraphs(feedback)}</div>`;
    return `<fieldset class="exe-activity-question" data-question="${escapeHtml(question.id)}">
<legend class="exe-activity-text">${paragraphs(question.text)}</legend>
${hint}
<ul class="exe-activity-options">
${options}
</ul>
${result('right', texts.right, question.feedbackRight)}
${result('wrong', texts.wrong, question.feedbackWrong)}
${result('unanswered', texts.choose)}
<div class="exe-activity-result" role="status" tabindex="-1"></div>
${actions}
</fieldset>`;
}

/** Behaviour of one question already in the page. */
export class ChoiceQuestion implements ActiveQuestion {
    private readonly result: HTMLElement;
    readonly inputs: HTMLInputElement[];

    constructor(
        readonly element: HTMLElement,
        readonly question: SingleChoiceQuestion,
        instanceId: string,
    ) {
        this.result = element.querySelector<HTMLElement>('.exe-activity-result')!;
        this.inputs = [...element.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
        // Radio buttons with the same name are one group in the whole page, and a duplicated iDevice repeats the ids
        // of its questions.
        for (const input of this.inputs) input.name = `${instanceId}-${question.id}`;
    }

    /** Correct the answer, show the result and close the question. Without an answer, ask for one. */
    check(): QuestionResult {
        const answer = this.inputs.find(input => input.checked)?.value;
        if (answer === undefined) {
            this.show('unanswered');
            return 'unanswered';
        }
        const right = answer === this.question.correctOptionId;
        this.show(right ? 'right' : 'wrong');
        for (const input of this.inputs) input.disabled = true;
        return right ? 'right' : 'wrong';
    }

    reset(): void {
        for (const input of this.inputs) {
            input.checked = false;
            input.disabled = false;
        }
        this.result.className = 'exe-activity-result';
        this.result.innerHTML = '';
    }

    /** Focus the first option as it is seen, which may not be the first one written if they were shuffled. */
    focusAnswer(): void {
        this.element.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
    }

    /** Focus the result, so that the learner goes on from there and a screen reader reads it. */
    focusResult(): void {
        this.result.focus();
    }

    shuffleOptions(shuffle: (elements: Element[]) => Element[]): void {
        const list = this.element.querySelector('.exe-activity-options')!;
        list.append(...shuffle([...list.children]));
    }

    private show(result: QuestionResult): void {
        // Bootstrap alert, which every export carries; the class of the kit lets a style tell it apart.
        const alert = { right: 'alert-success', wrong: 'alert-danger', unanswered: 'alert-warning' }[result];
        this.result.className = `exe-activity-result exe-activity-text alert ${alert} exe-activity-alert is-${result}`;
        const content = this.element.querySelector(`[data-result="${result}"]`)?.cloneNode(true);
        this.result.replaceChildren(...(content?.childNodes ?? []));
    }
}

export const singleChoiceRuntime: QuestionRuntime<SingleChoiceQuestion> = {
    type: 'single-choice',
    render: renderChoice,
    mount: (element, question, _texts, instanceId) => new ChoiceQuestion(element, question, instanceId),
};
