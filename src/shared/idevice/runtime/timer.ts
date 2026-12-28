/**
 * Time limit of an activity: a button to start and the time left. What happens at the end is up to the activity.
 */
import { format } from '../format';
import { escapeHtml } from './html';

export interface TimerTexts {
    start: string;
    /** `%1` is the time left, e.g. 4:59, and `%2` the limit. */
    timeLeft: string;
    /** For who ends before: `%1` is the time it took, and `%2` the limit. */
    timeUsed: string;
    timeOver: string;
}

/** Seconds left when a screen reader says it. Every second would be unbearable. */
const SPOKEN = [60, 10];

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * A text with its time, in parts: what goes before the time, the time and what goes after. `total` is the limit, for a
 * second place in the text, if it has one.
 */
function timeParts(text: string, seconds: number, total: number): [label: string, time?: string, rest?: string] {
    const template = /%(\d|s)/.test(text) ? text : `${text.replace(/\s*:?\s*$/, '')}: %1`;
    const [label, rest] = format(template, '\n', clock(total)).split('\n');
    return rest === undefined ? [label] : [label, clock(seconds), rest];
}

/** Markup of the timer, hidden until the activity starts. It goes before what it limits. */
export const renderTimer = (texts: TimerTexts): string =>
    `<div class="exe-activity-timer" hidden><button type="button" class="exe-activity-button is-primary exe-activity-start">${escapeHtml(texts.start)}</button><span class="exe-activity-time" role="timer"></span><span class="sr-av" role="status"></span></div>`;

export interface TimerOptions {
    minutes: number;
    texts: TimerTexts;
    /** Releases the clock when the activity leaves the page. */
    signal: AbortSignal;
    /** The learner has pressed the button. */
    onStart(): void;
    onEnd(): void;
}

export class ActivityTimer {
    private interval: ReturnType<typeof setInterval> | undefined;
    private left = 0;
    /** The limit, in seconds. */
    private readonly total: number;

    constructor(
        private readonly element: HTMLElement,
        private readonly options: TimerOptions,
    ) {
        const button = element.querySelector<HTMLButtonElement>('.exe-activity-start')!;
        button.addEventListener('click', () => {
            button.hidden = true;
            this.start();
            options.onStart();
        });
        options.signal.addEventListener('abort', () => clearInterval(this.interval));
        this.total = options.minutes * 60;
        this.showLeft(this.total);
        element.hidden = false;
    }

    /** Start the count, or start it again with all the time. */
    start(): void {
        clearInterval(this.interval);
        this.say('');
        this.state('is-running');
        // Against the clock and not counting ticks: browsers slow them down in a tab that is not in view.
        const end = Date.now() + this.total * 1000;
        this.showLeft(this.total);
        this.interval = setInterval(() => {
            const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
            if (left === this.left) return;
            const spoken = SPOKEN.some(mark => left <= mark && this.left > mark);
            this.showLeft(left);
            if (left > 0) {
                if (spoken) this.say(timeParts(this.options.texts.timeLeft, left, this.total).join(''));
                return;
            }
            clearInterval(this.interval);
            this.state('is-over');
            this.show(this.options.texts.timeOver);
            this.say(this.options.texts.timeOver);
            this.options.onEnd();
        }, 250);
    }

    /** The learner has ended: say how long it took. Nothing changes if the time was over. */
    stop(): void {
        if (this.left === 0) return;
        clearInterval(this.interval);
        this.state('is-stopped');
        this.show(...timeParts(this.options.texts.timeUsed, this.total - this.left, this.total));
    }

    private state(name: 'is-running' | 'is-stopped' | 'is-over'): void {
        this.element.className = `exe-activity-timer ${name}`;
    }

    private showLeft(seconds: number): void {
        this.left = seconds;
        this.show(...timeParts(this.options.texts.timeLeft, seconds, this.total));
    }

    /** Each part in its element, so that a style can choose which one stands out. */
    private show(label: string, time = '', rest = ''): void {
        const part = (name: string, text: string) => {
            const span = document.createElement('span');
            span.className = `exe-activity-time-${name}`;
            span.textContent = text;
            return span;
        };
        this.element
            .querySelector('.exe-activity-time')!
            .replaceChildren(part('label', label), part('value', time), part('rest', rest));
    }

    private say(text: string): void {
        this.element.querySelector('[role="status"]')!.textContent = text;
    }
}
