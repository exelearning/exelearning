import { isBlank, type RichText } from '../../richText';
import { escapeHtml, richHtml } from '../../runtime/html';
import type { ActiveQuestion, QuestionResult, QuestionRuntime, QuestionTexts } from '../runtime';
import type { ChoiceQuestion } from './data';

type Control = 'radio' | 'checkbox';

/** Markup of one question. `notice` goes after the statement and `actions` after the options. */
function renderChoice(
    question: ChoiceQuestion,
    control: Control,
    texts: QuestionTexts,
    actions: string,
    notice = '',
): string {
    const options = question.options
        .map(
            option => `<li><label class="exe-activity-option">
<input type="${control}" name="${escapeHtml(question.id)}" value="${escapeHtml(option.id)}">
<span>${escapeHtml(option.text)}</span>
</label></li>`,
        )
        .join('\n');
    const hint = !isBlank(question.hint)
        ? `<details class="exe-activity-hint"><summary>${escapeHtml(texts.hint)}</summary><div class="exe-activity-text exe-activity-hint-content">${richHtml(question.hint)}</div></details>`
        : '';
    // In the page from the start, hidden: the exports turn the formulas of the page into images.
    const result = (name: QuestionResult, title: string, feedback: RichText = '') =>
        `<div data-result="${name}" hidden="hidden"><p><strong>${escapeHtml(title)}</strong></p>${richHtml(feedback)}</div>`;
    return `<fieldset class="exe-activity-question" data-question="${escapeHtml(question.id)}">
<legend class="exe-activity-text">${richHtml(question.text)}</legend>
${notice}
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
class ActiveChoice implements ActiveQuestion {
    private readonly result: HTMLElement;
    private readonly inputs: HTMLInputElement[];
    /** Where what the result shows came from. */
    private source: Element | null = null;

    constructor(
        readonly element: HTMLElement,
        name: string,
        private readonly rightIds: string[],
        private readonly solution: string,
    ) {
        this.result = element.querySelector<HTMLElement>('.exe-activity-result')!;
        this.inputs = [...element.querySelectorAll<HTMLInputElement>('.exe-activity-option input')];
        // Radio buttons with the same name are one group in the whole page, and a duplicated iDevice repeats the ids
        // of its questions.
        for (const input of this.inputs) input.name = name;
    }

    check(final = false): QuestionResult {
        const marked = this.inputs.filter(input => input.checked).map(input => input.value);
        if (!marked.length && !final) {
            this.show('unanswered');
            return 'unanswered';
        }
        const right = marked.length === this.rightIds.length && marked.every(id => this.rightIds.includes(id));
        // Corrected with the rest: one message for each question would be too many, and the score sums them up.
        if (final) this.result.removeAttribute('role');
        this.show(right ? 'right' : 'wrong');
        for (const input of this.inputs) input.disabled = true;
        return right ? 'right' : 'wrong';
    }

    reset(): void {
        for (const input of this.inputs) {
            input.checked = false;
            input.disabled = false;
        }
        for (const note of this.element.querySelectorAll('.exe-activity-solution')) note.remove();
        this.result.className = 'exe-activity-result';
        this.result.setAttribute('role', 'status');
        this.putBack();
    }

    /** Focus the first option as it is seen, which may not be the first one written if they were shuffled. */
    focusAnswer(): void {
        this.element.querySelector<HTMLInputElement>('.exe-activity-option input')?.focus();
    }

    /** Focus the result, so that the learner goes on from there and a screen reader reads it. */
    focusResult(): void {
        this.result.focus();
    }

    /** In words, inside the label of the option: a colour alone would not tell it to everyone. */
    showSolution(): void {
        for (const input of this.inputs) {
            const label = input.closest('label')!;
            if (!this.rightIds.includes(input.value) || label.querySelector('.exe-activity-solution')) continue;
            const note = document.createElement('strong');
            note.className = 'exe-activity-solution';
            note.textContent = this.solution;
            label.append(note);
        }
    }

    focusSolution(): void {
        const label = this.element.querySelector('.exe-activity-solution')?.closest('label');
        if (!label) {
            this.focusResult();
            return;
        }
        // Its control is disabled and cannot take the focus.
        label.tabIndex = -1;
        label.focus();
    }

    shuffleOptions(shuffle: (elements: Element[]) => Element[]): void {
        const list = this.element.querySelector('.exe-activity-options')!;
        list.append(...shuffle([...list.children]));
    }

    private show(result: QuestionResult): void {
        // Bootstrap alert, which every export carries; the class of the kit lets a style tell it apart.
        const alert = { right: 'alert-success', wrong: 'alert-danger', unanswered: 'alert-warning' }[result];
        this.result.className = `exe-activity-result exe-activity-text alert ${alert} exe-activity-alert is-${result}`;
        this.putBack();
        this.source = this.element.querySelector(`[data-result="${result}"]`);
        // Moved, not copied: a copy would lose the behaviour of effects such as an accordion.
        this.result.append(...(this.source?.childNodes ?? []));
    }

    private putBack(): void {
        this.source?.append(...this.result.childNodes);
        this.source = null;
    }
}

/** A type of question with options. It is right with every option of `rightIds` marked and no other. */
export const choiceRuntime = <Q extends ChoiceQuestion>(
    type: Q['type'],
    control: Control,
    rightIds: (question: Q) => string[],
): QuestionRuntime<Q> => ({
    type,
    render: (question, texts, actions, notice) => renderChoice(question, control, texts, actions, notice),
    mount: (element, question, texts, instanceId) =>
        new ActiveChoice(element, `${instanceId}-${question.id}`, rightIds(question), texts.solution),
});
