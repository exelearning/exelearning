/**
 * One question at a time, with buttons to go back and forward. All of them are in the page: without JavaScript, and on
 * paper, the learner has the whole list.
 */
import { formatCount } from '../format';
import { escapeHtml } from '../runtime/html';
import type { ActiveQuestion } from './runtime';

export interface PagerTexts {
    previous: string;
    next: string;
    /** `%1` is the question in view and `%2` how many there are. */
    position: string;
}

/** Markup of the buttons, hidden until the activity starts. It goes after the questions. */
export function renderPager(texts: PagerTexts): string {
    // The text has its own element, so that a style can hide it from view, not from screen readers, and draw an arrow.
    const button = (name: 'previous' | 'next') =>
        `<button type="button" class="exe-activity-button is-secondary exe-activity-${name}"><span>${escapeHtml(texts[name])}</span></button>`;
    return `<div class="exe-activity-pager" hidden>${button('previous')}<span role="status"></span>${button('next')}</div>`;
}

/** Not to its first control: a screen reader reads the question, and a long one is seen from its beginning. */
export function focusQuestion({ element }: ActiveQuestion): void {
    element.tabIndex = -1;
    element.focus();
}

export class QuestionPager {
    private readonly buttons: Record<'previous' | 'next', HTMLButtonElement>;
    private position = 0;
    /** Whether the learner has got to the last question. */
    seenAll = false;

    /** `questions`, in the order the learner sees them. `onMove` is called when another question comes into view, not at the start. */
    constructor(
        private readonly element: HTMLElement,
        private readonly questions: ActiveQuestion[],
        private readonly texts: PagerTexts,
        private readonly onMove: () => void = () => {},
    ) {
        const button = (name: string) => element.querySelector<HTMLButtonElement>(`.exe-activity-${name}`)!;
        this.buttons = { previous: button('previous'), next: button('next') };
        this.buttons.previous.addEventListener('click', () => this.move(-1));
        this.buttons.next.addEventListener('click', () => this.move(1));
        this.draw();
    }

    /** Bring a question into view, wherever it is. */
    show(question: ActiveQuestion): void {
        const position = this.questions.indexOf(question);
        if (position >= 0 && position !== this.position) this.go(position);
    }

    /** Back to the first question, as when the activity was opened. */
    restart(): void {
        this.seenAll = false;
        this.go(0);
    }

    private move(step: number): void {
        this.go(this.position + step);
        focusQuestion(this.questions[this.position]);
    }

    private go(position: number): void {
        this.position = position;
        this.draw();
        this.onMove();
    }

    private draw(): void {
        const { position } = this;
        this.element.hidden = this.questions.length < 2;
        const last = this.questions.length - 1;
        this.seenAll ||= position >= last;
        for (const [index, question] of this.questions.entries()) question.element.hidden = index !== position;
        this.buttons.previous.disabled = position === 0;
        this.buttons.next.disabled = position >= last;
        const status = this.element.querySelector('[role="status"]')!;
        status.textContent = formatCount(this.texts.position, position + 1, last + 1);
    }
}
