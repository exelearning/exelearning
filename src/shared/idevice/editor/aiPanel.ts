import type { Issue } from '../contract.types';
import { asNumber } from '../data';
import { format } from '../format';
import { readGenerated, type UnreadItem } from '../generated';
import { assistants, contentLanguage, copyText, openAssistant, preferredAssistant } from './aiAssistants';
import { confirmLoss } from './confirm';
import { button, h } from './dom';
import { checkboxField, controlAttributes, fieldError, numberField, selectField, textField } from './fields';
import { type EditionForm, FOCUS_EVENT } from './form';
import { icon } from './icons';

/** Something else the author chooses about the request, e.g. which items have a hint. The first option is the default. */
export interface AiChoice {
    key: string;
    label: string;
    options: readonly [{ value: string; label: string }, ...{ value: string; label: string }[]];
}

/** Value chosen in each `AiChoice`, by its key. */
export type AiChosen = Record<string, string>;

/** One kind of item an assistant can write. */
export interface AiKind<I> {
    /** Value of `type` in the answer. */
    type: string;
    name(): string;
    /** What makes it different, for the assistant. */
    help(): string;
    /** The object the assistant has to imitate. Without `chosen`, with every field it can have. */
    example(chosen?: AiChosen): Record<string, unknown>;
    read(raw: Record<string, unknown>): I;
}

/** What a list needs to be filled in with AI. The panel is the same for every list. */
export interface AiSource<I> {
    kinds: readonly AiKind<I>[];
    countLabel: string;
    kindsLabel: string;
    /** Button that adds what has been pasted, e.g. "Add these questions". */
    addLabel: string;
    /** The sentence that asks for them, e.g. "Write 10 questions about this topic: …". */
    ask(count: number, topic: string): string;
    /** Teaching criteria the author starts from. Short. */
    criteria: string;
    choices?: readonly AiChoice[];
    /** What each field of the answer means. */
    fields(chosen: AiChosen): string[];
    /**
     * What makes two items the same for who reads them, so that nothing is added twice. Empty when there is not enough
     * to tell. Without it, everything is added.
     */
    identity?(item: I): string;
    /** Whether the author has already accepted the item. With all of them accepted, deleting them together is no longer offered. */
    isAccepted?(item: I): boolean;
    /** What is still missing in the items added, so that it is marked. */
    missing(items: I[]): Issue[];
    /**
     * Put the items in the list. By default they go at the end. For lists where that is not enough: items that belong
     * to groups, or a list that is replaced.
     */
    accept?(items: I[]): void;
}

export interface AiPanelOptions<I extends { id: string }> {
    items: I[];
    /** Path of the list. */
    path: string;
    source: AiSource<I>;
    /** Whether nothing has been written in the item: a list with only one of those is empty. */
    isBlank(item: I): boolean;
    /** Fold the items, so that the list and the panel are seen together. */
    foldItems(): void;
    /** Take the author to an item. */
    show(item: I): void;
}

const MAX_COUNT = 30;

const asCount = (value: string): number => {
    const count = asNumber(value);
    return Number.isFinite(count) ? Math.round(Math.min(MAX_COUNT, Math.max(1, count))) : 10;
};

type Step = 'asking' | 'pasting';

interface State {
    open: boolean;
    /** The step unfolded, only one at a time, and whether the request is seen. */
    step: Step | null;
    whole: boolean;
    topic: string;
    level: string;
    count: number;
    kinds: Record<string, boolean>;
    chosen: AiChosen;
    criteria: string;
    assistant: string;
    answer: string;
    unread: UnreadItem[];
    /** Ids of the last items added. */
    added: string[];
    /** The last time: whether anything was added, and how many were left out because they were in the list. */
    isNew: boolean;
    repeated: number;
}

/** What has been written in the panel of each list: kept apart from the data, which it never reaches. */
const states = new WeakMap<object, State>();

/** An answer pasted in the panel of a list and not added. It would be lost on saving, as nothing else in the form is. */
export const pendingAnswer = (items: object, path: string): Issue[] =>
    states.get(items)?.answer.trim()
        ? [
              {
                  path: `${path}-ai.answer`,
                  message: _('The answer you have pasted has not been added. Add it or empty the box.'),
              },
          ]
        : [];

export interface AiPanel {
    toggle: HTMLElement;
    panel: HTMLElement;
    /** What to say about the last items added, and the item it goes before: the place the author is taken to. */
    added?: { before: string; line: HTMLElement };
}

/**
 * Create items of a list with AI, by hand: the panel writes the request, the author takes it to an assistant and
 * pastes the answer. The author never has to edit the format: it is not in the box of the instructions, and what comes
 * incomplete enters the list with its errors marked.
 */
export function aiPanel<T, I extends { id: string }>(form: EditionForm<T>, options: AiPanelOptions<I>): AiPanel {
    const { items, source } = options;
    const path = `${options.path}-ai`;
    const id = form.fieldId(path);
    const state: State = states.get(items) ?? {
        open: false,
        step: 'asking',
        whole: false,
        topic: '',
        level: '',
        count: 10,
        kinds: Object.fromEntries(source.kinds.map(kind => [kind.type, true])),
        chosen: Object.fromEntries((source.choices ?? []).map(choice => [choice.key, choice.options[0].value])),
        criteria: source.criteria,
        assistant: preferredAssistant(),
        answer: '',
        unread: [],
        added: [],
        isNew: false,
        repeated: 0,
    };
    states.set(items, state);

    const chosen = () => source.kinds.filter(kind => state.kinds[kind.type]);
    const request = (): string => {
        const language = contentLanguage();
        const kinds = chosen();
        return [
            _('Act as a highly experienced teacher.'),
            source.ask(state.count, state.topic.trim()),
            state.level.trim() ? format(_('They are for this level: %s'), state.level.trim()) : null,
            language ? format(_('Write them in this language: %s'), language) : null,
            state.criteria.trim(),
            '',
            _('Answer only with a code block of JSON: a list with one object for each of them, like these:'),
            // Short, one object in each line: it also travels in the address of the assistant.
            `[\n${kinds.map(kind => JSON.stringify(kind.example(state.chosen))).join(',\n')}\n]`,
            ...kinds.map(kind => kind.help()),
            ...source.fields(state.chosen),
            _('Do not change the names of the fields. Write plain text, without HTML or Markdown.'),
            format(
                _('Write formulas in LaTeX between %1 and %2, with every backslash doubled, as JSON needs.'),
                '\\\\(',
                '\\\\)',
            ),
        ]
            .filter(line => line !== null)
            .join('\n')
            .replace(/\n{3,}/g, '\n\n');
    };

    /** Where each step tells what has happened. */
    const notice = (name: string) => {
        const element = h('div', { id: `${id}-${name}`, role: 'status' });
        return {
            element,
            say: (text: string, wrong = false) =>
                element.replaceChildren(
                    h('p', { class: wrong ? 'exe-kit-error' : 'exe-kit-help' }, wrong && icon('alert'), text),
                ),
        };
    };
    const asked = notice('asked');
    const sent = notice('sent');
    const read = notice('read');

    /** What has to be there before the request leaves. */
    const isReady = (): boolean => {
        if (!state.topic.trim()) {
            asked.say(_('Write the topic first.'), true);
            form.focus(`${path}.topic`);
            return false;
        }
        if (!chosen().length) {
            asked.say(_('Choose at least one type.'), true);
            return false;
        }
        return true;
    };
    const copy = async (done: string) => {
        if (await copyText(request())) {
            asked.element.replaceChildren();
            sent.say(done);
            unfold('pasting');
            // Its description says what has happened.
            form.focus(`${path}.answer`);
        } else asked.say(_('It could not be copied. Open the request and copy it from there.'), true);
    };

    const topic = textField(form, {
        target: state,
        key: 'topic',
        path: `${path}.topic`,
        label: _('Topic'),
        required: true,
    });
    const level = textField(form, {
        target: state,
        key: 'level',
        path: `${path}.level`,
        label: _('Level or course'),
    });
    const count = numberField(form, {
        target: state,
        key: 'count',
        path: `${path}.count`,
        label: source.countLabel,
        min: 1,
        max: MAX_COUNT,
        normalize: asCount,
    });
    const kinds =
        source.kinds.length > 1 &&
        h(
            'fieldset',
            { class: 'exe-kit-field exe-kit-ai-kinds' },
            h('legend', {}, source.kindsLabel),
            ...source.kinds.map(kind =>
                h(
                    'div',
                    {},
                    checkboxField(form, {
                        target: state.kinds,
                        key: kind.type,
                        path: `${path}.kind-${kind.type}`,
                        label: kind.name(),
                    }),
                ),
            ),
        );
    const choices = (source.choices ?? []).map(choice =>
        selectField(form, {
            target: state.chosen,
            key: choice.key,
            path: `${path}.${choice.key}`,
            label: choice.label,
            options: [...choice.options],
        }),
    );
    const criteria = textField(form, {
        target: state,
        key: 'criteria',
        path: `${path}.criteria`,
        label: _('Instructions for the AI'),
        help: _(
            'Use the buttons below: they add the format eXeLearning needs to read the answer. The text goes to an external service: do not include personal data.',
        ),
        multiline: true,
    });
    const whole = h('textarea', {
        class: 'exe-kit-input',
        id: `${id}-request`,
        rows: '10',
        readonly: true,
        'aria-label': _('Whole request'),
    });
    whole.hidden = !state.whole;
    const seeWhole = button({
        id: `${id}-whole`,
        label: _('See the request'),
        icon: 'chevron',
        kind: 'quiet',
        onClick: () => {
            state.whole = !state.whole;
            whole.hidden = !state.whole;
            seeWhole.setAttribute('aria-expanded', String(state.whole));
        },
    });
    seeWhole.setAttribute('aria-expanded', String(state.whole));
    seeWhole.setAttribute('aria-controls', whole.id);
    const showRequest = () => {
        whole.value = request();
    };
    showRequest();

    const all = assistants();
    const assistant = h(
        'select',
        { class: 'exe-kit-input', id: `${id}-assistant`, 'aria-label': _('AI assistant') },
        ...all.map(item => h('option', { value: item.url }, item.name)),
    );
    assistant.value = state.assistant;
    const send = button({
        id: `${id}-open`,
        label: _('Send to'),
        onClick: () => {
            if (!isReady()) return;
            void copy(_('Sent, and copied too. If the assistant opens with nothing written, paste it there.'));
            openAssistant(state.assistant, request());
        },
    });
    // The name of the assistant is seen next to the button: here it is also heard.
    const nameSend = () =>
        send.setAttribute('aria-label', format(_('Send to %s'), assistant.selectedOptions[0]?.textContent ?? ''));
    nameSend();
    assistant.addEventListener('change', () => {
        state.assistant = assistant.value;
        nameSend();
    });

    const add = () => {
        const { items: raw, unread } = readGenerated(
            state.answer,
            source.kinds.map(kind => kind.type),
            [...new Set(source.kinds.flatMap(kind => Object.keys(kind.example())))].filter(name => name !== 'type'),
        );
        if (!raw.length && !unread.length) {
            // What was said about the answer before this one.
            state.unread = [];
            document.getElementById(`${id}-unread`)?.remove();
            read.say(_('Nothing to add was found. Paste the whole answer of the AI.'), true);
            form.focus(`${path}.answer`);
            return;
        }
        const written = raw.flatMap(item => {
            const kind = source.kinds.find(one => one.type === item.type);
            return kind ? [kind.read(item)] : [];
        });
        const known = new Set(items.map(item => source.identity?.(item)));
        const added = written.filter(item => {
            const identity = source.identity?.(item);
            if (!identity) return true;
            const isKnown = known.has(identity);
            known.add(identity);
            return !isKnown;
        });
        state.isNew = added.length > 0;
        state.repeated = written.length - added.length;
        state.unread = unread;
        state.answer = unread.map(item => item.text).join('\n\n');
        if (added.length) {
            state.added = added.map(item => item.id);
            if (source.accept) source.accept(added);
            else {
                if (items.length === 1 && options.isBlank(items[0])) items.pop();
                items.push(...added);
            }
        }
        if (added.length && !unread.length) {
            // Done: what comes next is to check the items. The next time, it starts again.
            state.open = false;
            state.step = 'asking';
        }
        form.render();
        form.forget(`${path}.answer`);
        for (const issue of source.missing(added)) form.touch(issue.path);
        form.announce(
            state.repeated
                ? format(
                      _('Added: %1. Not read: %2. Already in the list: %3.'),
                      added.length,
                      unread.length,
                      state.repeated,
                  )
                : format(_('Added: %1. Not read: %2.'), added.length, unread.length),
        );
        if (added.length && !unread.length) options.show(added[0]);
        else form.focus(`${path}.answer`);
    };
    const kept = items.filter(item => state.added.includes(item.id));
    if (source.isAccepted && kept.every(source.isAccepted)) {
        kept.length = 0;
        state.added = [];
    }
    const removeLabel = format(_('Delete the last %s added'), kept.length);
    const removeAdded = () =>
        confirmLoss(
            removeLabel,
            _("Are you sure you want to delete everything added the last time? This can't be undone."),
            () => {
                const added = new Set(state.added);
                items.splice(0, items.length, ...items.filter(item => !added.has(item.id)));
                state.added = [];
                state.repeated = 0;
                form.render();
                document.getElementById(id)?.focus();
                form.announce(format(_('Deleted: %s'), added.size));
            },
        );

    const answerId = form.fieldId(`${path}.answer`);
    const answer = h('textarea', {
        ...controlAttributes(form, { path: `${path}.answer`, label: '' }),
        rows: '5',
        'aria-labelledby': `${id}-paste`,
        'aria-describedby':
            [
                `${answerId}-error`,
                `${id}-sent`,
                !source.accept && `${id}-where`,
                state.unread.length > 0 && `${id}-unread`,
            ]
                .filter(Boolean)
                .join(' ') || undefined,
    });
    answer.value = state.answer;
    // Leaving the box is on the way to the button that adds: what is left in it is only an error on saving.
    answer.addEventListener('input', () => {
        state.answer = answer.value;
        if (state.answer.trim()) form.refresh();
        else form.forget(`${path}.answer`);
    });
    answer.addEventListener(FOCUS_EVENT, () => {
        show(true);
        unfold('pasting');
    });

    const repeated =
        state.repeated > 0 &&
        h('p', { class: 'exe-kit-help' }, format(_('Not added, already in the list: %s.'), state.repeated));
    // With nothing new, or something left in the box, the author is still here: the line of the list is out of view.
    if (state.isNew && state.unread.length) {
        read.say(format(_('Added: %1. Not read: %2.'), state.added.length, state.unread.length));
    } else if (!state.isNew && repeated) read.element.append(repeated);
    const line =
        kept.length > 0 &&
        h(
            'div',
            { class: 'exe-ai' },
            h(
                'div',
                { class: 'exe-kit-ai-added', id: `${id}-added` },
                h(
                    'p',
                    { class: 'exe-kit-help' },
                    format(_('Added: %s. Check them: the AI can make mistakes.'), kept.length),
                ),
                state.isNew && repeated,
                button({
                    id: `${id}-remove`,
                    label: removeLabel,
                    icon: 'delete',
                    kind: 'quiet',
                    danger: true,
                    onClick: removeAdded,
                }),
            ),
        );

    // The text is in the box: here, only what to do with it.
    const reasons = new Set(
        state.unread.map(item =>
            item.reason === 'unknown'
                ? format(_('This type is not available: %s'), item.type ?? '')
                : _('What is left in the box is incomplete or has a mistake. Ask the AI to write it again.'),
        ),
    );

    /** One of the two steps, which folds. */
    const step = (key: Step, title: HTMLElement, ...content: Parameters<typeof h>[2][]) => {
        const element = h(
            'details',
            { class: 'exe-kit-optional exe-kit-ai-step', open: state.step === key },
            h('summary', {}, icon('chevron'), title),
            h('div', {}, ...content),
        ) as HTMLDetailsElement;
        element.addEventListener('toggle', () => {
            if (element.open) unfold(key);
            else if (state.step === key) state.step = null;
        });
        return element;
    };
    const asking = step(
        'asking',
        h('h4', {}, _('1. Ask an AI assistant')),
        topic,
        h('div', { class: 'exe-kit-ai-row' }, level, count),
        kinds,
        ...choices,
        criteria,
        h(
            'div',
            { class: 'exe-kit-ai-row' },
            button({
                id: `${id}-copy`,
                label: _('Copy the request'),
                icon: 'duplicate',
                kind: 'add',
                onClick: () => {
                    if (isReady())
                        void copy(_('Copied. Paste it into your AI assistant and come back with the answer.'));
                },
            }),
            all.length > 0 &&
                h('div', { class: 'exe-ai-external' }, h('div', { class: 'input-group' }, send, assistant)),
            seeWhole,
        ),
        asked.element,
        whole,
    );
    const pasting = step(
        'pasting',
        h('h4', { id: `${id}-paste` }, _("2. Paste the AI assistant's answer")),
        sent.element,
        answer,
        fieldError(form, `${path}.answer`, true),
        reasons.size > 0 &&
            h(
                'div',
                { class: 'alert alert-danger exe-kit-alert', id: `${id}-unread` },
                ...[...reasons].map(reason => h('p', {}, reason)),
            ),
        !source.accept &&
            h('p', { class: 'exe-kit-help', id: `${id}-where` }, _('They are added after the ones you already have.')),
        h(
            'div',
            { class: 'exe-kit-ai-row' },
            button({ id: `${id}-add`, label: source.addLabel, icon: 'add', kind: 'add', onClick: add }),
        ),
        read.element,
    );
    const unfold = (key: Step) => {
        state.step = key;
        asking.open = key === 'asking';
        pasting.open = key === 'pasting';
    };
    const drawn = h(
        'div',
        { class: 'exe-kit-ai', id: `${id}-panel`, role: 'group', 'aria-label': _('Create with AI') },
        asking,
        pasting,
    );
    drawn.addEventListener('input', showRequest);
    drawn.addEventListener('change', showRequest);
    drawn.hidden = !state.open;

    const toggle = button({
        id,
        label: _('Create with AI'),
        icon: 'chevron',
        kind: 'add',
        onClick: () => setOpen(!state.open),
    });
    toggle.setAttribute('aria-controls', drawn.id);
    const show = (open: boolean) => {
        state.open = open;
        drawn.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
    };
    const setOpen = (open: boolean) => {
        show(open);
        if (!open) return;
        options.foldItems();
        if (asking.open) form.focus(`${path}.topic`);
        else toggle.scrollIntoView({ block: 'nearest' });
    };
    toggle.setAttribute('aria-expanded', String(state.open));

    // The class to hide AI goes in elements without styles of their own, which nothing shows again.
    return {
        toggle: h('span', { class: 'exe-ai' }, toggle),
        panel: h('div', { class: 'exe-ai' }, drawn),
        added: line ? { before: kept[0].id, line } : undefined,
    };
}
