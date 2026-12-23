import type { Issue } from '../contract';
import { format } from '../format';
import { button, h, hiddenText } from './dom';
import { requiredMark } from './fields';
import { icon } from './icons';

/** Event sent to a folded container so that it unfolds before the focus goes to a field inside it. */
export const REVEAL_EVENT = 'exe-kit-reveal';

/** Says that a folded item or group holds errors. */
const errorMark = (): HTMLElement => h('span', { class: 'exe-kit-item-error' }, icon('alert'), hiddenText(_('Errors')));

/** A part of the form. It does not know where it is shown: today each section is a tab. */
export interface Section<T> {
    id: string;
    title: string;
    render(form: EditionForm<T>): Node[];
    /** Seldom used, such as Texts: its tab is put last, at the end of the row, and looks quieter. */
    secondary?: boolean;
    /** Only what stops the activity from working. An empty optional field is not an issue. */
    validate?(data: T): Issue[];
}

interface SectionIssue extends Issue {
    section: string;
}

/**
 * The form of an iDevice: its sections, which errors are shown and where the focus goes.
 *
 * Fields write straight into `data`. An error is shown once its field has been left or once the author has tried to
 * save, so something just added is never born in red.
 */
export class EditionForm<T> {
    private readonly touched = new Set<string>();
    private readonly events = new AbortController();
    private drawn = new AbortController();
    private readonly root = h('div', { class: 'exe-kit' });
    // Bootstrap alerts, told apart from the others by a class of the kit.
    private readonly summary = h('div', { class: 'alert alert-danger exe-kit-alert', hidden: true });
    private readonly notice = h('div', { class: 'alert alert-info exe-kit-alert', hidden: true });
    private readonly tabs = h('div', { class: 'exe-kit-tabs', role: 'tablist' });
    private readonly panel = h('div', { class: 'exe-kit-panel', id: 'exe-kit-panel', tabindex: '-1' });
    private readonly live = h('div', { class: 'exe-kit-sr', role: 'status' });
    private readonly sections: Section<T>[];
    private active: string;
    private summaryShown = false;
    private pointerDown = false;
    private refreshPending = false;

    constructor(
        host: HTMLElement,
        readonly data: T,
        sections: Section<T>[],
        initialSection?: string,
    ) {
        // Secondary sections go last, whatever the order they are given in: their tab sits at the end of the row.
        this.sections = [
            ...sections.filter(section => !section.secondary),
            ...sections.filter(section => section.secondary),
        ];
        this.active = initialSection ?? this.sections[0].id;
        // A form with a single section has nothing to choose between.
        const tabbed = sections.length > 1;
        if (tabbed) {
            this.buildTabs();
            this.panel.setAttribute('role', 'tabpanel');
        }
        this.root.append(this.summary, this.notice, ...(tabbed ? [this.tabs] : []), this.panel, this.live);
        host.replaceChildren(this.root);

        const { signal } = this.events;
        this.root.addEventListener('pointerdown', () => (this.pointerDown = true), { signal, capture: true });
        for (const type of ['pointerup', 'pointercancel'] as const) {
            document.addEventListener(type, () => this.releasePointer(), { signal, capture: true });
        }
        this.render();
    }

    destroy(): void {
        this.drawn.abort();
        this.events.abort();
    }

    /**
     * Aborted when what is in view is about to be redrawn or the form closes. Whatever a field starts outside its own
     * elements (a listener on the document, a timer, a player, a text editor) is released with it. Take it while
     * drawing: each time the section is drawn there is a new one. The elements are still in the page when it aborts.
     */
    get signal(): AbortSignal {
        return this.drawn.signal;
    }

    /** Id of the control bound to a path. */
    fieldId(path: string): string {
        return `exe-kit-${path.replace(/[^\w-]/g, '-')}`;
    }

    /** Rebuild the section in view. Needed when fields appear, disappear or move; typing does not need it. */
    render(): void {
        const focused = document.activeElement?.id;
        this.drawn.abort();
        this.drawn = new AbortController();
        const section = this.sections.find(item => item.id === this.active) ?? this.sections[0];
        if (this.panel.hasAttribute('role')) this.panel.setAttribute('aria-labelledby', this.tabId(section.id));
        this.panel.replaceChildren(...section.render(this));
        if (this.panel.querySelector('[aria-required="true"]')) {
            this.panel.prepend(h('p', { class: 'exe-kit-legend' }, requiredMark(), ' ', _('Required field')));
        }
        // A notice is about the last change; the next one leaves it behind.
        this.notice.hidden = true;
        this.refresh();
        if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    }

    /** The author has finished with a field: from now on its error, if any, is shown. */
    touch(path: string): void {
        this.touched.add(path);
        // Showing an error moves what is below it. While the mouse button is down that would take the target away
        // from under the pointer and the click would be lost.
        this.refreshPending = true;
        this.flush();
    }

    /** Bring errors and counters up to date with the data. */
    refresh(): void {
        const issues = this.issues().filter(issue => this.touched.has(issue.path));
        this.refreshFields(issues);
        this.refreshTabs(issues);
        this.refreshIndex(issues);
        this.refreshSummary(issues);
    }

    /**
     * Whether everything required is there. If not, show every error, explain that nothing was saved and take the
     * author to the first one.
     */
    validate(): boolean {
        const issues = this.issues();
        if (!issues.length) return true;
        for (const issue of issues) this.touched.add(issue.path);
        this.summaryShown = true;
        this.notice.hidden = true;
        this.goTo(issues[0]);
        this.announce(format(_('The iDevice has not been saved. Fields to fix: %s'), issues.length));
        return false;
    }

    /**
     * Tell the author what has just happened, with a way back if there is one. It has no close button: it goes away
     * with the next change.
     */
    notify(text: string, undo?: () => void): void {
        const actions = undo
            ? [
                  button({
                      label: _('Undo'),
                      kind: 'quiet',
                      onClick: () => {
                          undo();
                          this.render();
                          this.panel.focus({ preventScroll: true });
                      },
                  }),
              ]
            : [];
        this.notice.replaceChildren(h('p', {}, text), ...actions);
        this.notice.hidden = false;
        this.announce(text);
    }

    announce(text: string): void {
        // Emptied first, so that the same text twice in a row is announced twice.
        this.live.textContent = '';
        setTimeout(() => {
            this.live.textContent = text;
        }, 50);
    }

    /** Focus the control bound to a path in the section in view. */
    focus(path: string): void {
        const control = [...this.panel.querySelectorAll<HTMLElement>('[data-kit-path]')].find(
            item => item.dataset.kitPath === path,
        );
        const target = control?.matches('fieldset') ? control.querySelector<HTMLElement>('input') : control;
        target?.closest('[hidden][data-kit-reveal]')?.dispatchEvent(new Event(REVEAL_EVENT));
        target?.scrollIntoView({ block: 'center' });
        target?.focus({ preventScroll: true });
    }

    private issues(): SectionIssue[] {
        return this.sections.flatMap(section =>
            (section.validate?.(this.data) ?? []).map(issue => ({ ...issue, section: section.id })),
        );
    }

    private goTo(issue: SectionIssue): void {
        this.active = issue.section;
        this.render();
        this.focus(issue.path);
    }

    private refreshFields(issues: SectionIssue[]): void {
        const messages = new Map(issues.map(issue => [issue.path, issue.message]));
        for (const element of this.panel.querySelectorAll<HTMLElement>('[data-kit-error]')) {
            const message = messages.get(element.dataset.kitError ?? '');
            element.hidden = !message;
            const visible = element.classList.contains('exe-kit-error');
            element.replaceChildren(...(!message ? [] : visible ? [icon('alert'), message] : [message]));
        }
        for (const help of this.panel.querySelectorAll<HTMLElement>('[data-kit-help]')) {
            help.hidden = messages.has(help.dataset.kitHelp ?? '');
        }
        for (const control of this.panel.querySelectorAll<HTMLElement>('[data-kit-path]')) {
            if (messages.has(control.dataset.kitPath ?? '')) control.setAttribute('aria-invalid', 'true');
            else control.removeAttribute('aria-invalid');
        }
    }

    private refreshTabs(issues: SectionIssue[]): void {
        for (const tab of this.tabs.querySelectorAll<HTMLElement>('[data-kit-tab]')) {
            const id = tab.dataset.kitTab;
            tab.setAttribute('aria-selected', String(id === this.active));
            tab.tabIndex = id === this.active ? 0 : -1;
            tab.querySelector('.exe-kit-count')?.remove();
            const count = issues.filter(issue => issue.section === id).length;
            if (count) {
                tab.append(
                    h(
                        'span',
                        { class: 'exe-kit-count' },
                        hiddenText(format(_('Errors: %s'), count)),
                        h('span', { 'aria-hidden': 'true' }, String(count)),
                    ),
                );
            }
        }
    }

    /** Mark the items of a list that contain errors, so that they are seen also when folded. */
    private refreshIndex(issues: SectionIssue[]): void {
        for (const head of this.panel.querySelectorAll<HTMLElement>('[data-kit-item]')) {
            const wrong = issues.some(issue => issue.path.startsWith(`${head.dataset.kitItem}.`));
            head.classList.toggle('has-errors', wrong);
            head.querySelector('.exe-kit-item-error')?.remove();
            if (wrong) head.append(errorMark());
        }
        // Groups: after refreshFields, which marks the controls.
        for (const element of this.panel.querySelectorAll<HTMLElement>('[data-kit-group]')) {
            const toggle = element.querySelector<HTMLElement>('.exe-kit-group-toggle');
            if (!toggle) continue;
            const wrong = element.querySelector('[aria-invalid="true"]') !== null;
            toggle.classList.toggle('has-errors', wrong);
            toggle.querySelector('.exe-kit-item-error')?.remove();
            if (wrong) toggle.append(errorMark());
        }
    }

    private refreshSummary(issues: SectionIssue[]): void {
        if (!issues.length) this.summaryShown = false;
        this.summary.hidden = !this.summaryShown;
        if (!this.summaryShown) return;
        const links = issues.map(issue => {
            const label = issue.where ? format(_('%1: %2'), issue.where, issue.message) : issue.message;
            const link = h('button', { type: 'button', class: 'exe-kit-link' }, label);
            link.addEventListener('click', () => this.goTo(issue));
            return h('li', {}, link);
        });
        this.summary.replaceChildren(
            h('strong', {}, _('The iDevice has not been saved.')),
            ' ',
            _('What you have written is still here. Fix these fields:'),
            h('ul', {}, ...links),
        );
    }

    private tabId(section: string): string {
        return `exe-kit-tab-${section}`;
    }

    private buildTabs(): void {
        for (const section of this.sections) {
            const tab = h(
                'button',
                {
                    type: 'button',
                    role: 'tab',
                    id: this.tabId(section.id),
                    class: section.secondary ? 'is-secondary' : undefined,
                    'data-kit-tab': section.id,
                    'aria-controls': this.panel.id,
                },
                section.title,
            );
            tab.addEventListener('click', () => this.open(section.id));
            this.tabs.append(tab);
        }
        this.tabs.addEventListener('keydown', event => {
            const last = this.sections.length - 1;
            const current = this.sections.findIndex(section => section.id === this.active);
            const next: Record<string, number> = {
                ArrowRight: current === last ? 0 : current + 1,
                ArrowLeft: current === 0 ? last : current - 1,
                Home: 0,
                End: last,
            };
            if (!(event.key in next)) return;
            event.preventDefault();
            this.open(this.sections[next[event.key]].id);
        });
    }

    private open(section: string): void {
        this.active = section;
        this.render();
        document.getElementById(this.tabId(section))?.focus();
    }

    private releasePointer(): void {
        this.pointerDown = false;
        // After the click that follows, which may still belong to an element about to move.
        setTimeout(() => this.flush(), 0);
    }

    private flush(): void {
        if (!this.refreshPending || this.pointerDown || this.events.signal.aborted) return;
        this.refreshPending = false;
        this.refresh();
    }
}
