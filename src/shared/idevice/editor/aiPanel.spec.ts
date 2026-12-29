import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { Issue } from '../contract.types';
import { asId, asString, newId } from '../data';
import { buttonNamed, installDom, query, type } from '../testing/dom';
import { type AiSource, pendingAnswer } from './aiPanel';
import { h } from './dom';
import { EditionForm } from './form';
import { itemList } from './itemList';

interface Word {
    id: string;
    text: string;
}

const kind = (name: string) => ({
    type: name,
    name: () => `Kind ${name}`,
    help: () => `Help of ${name}.`,
    example: () => ({ type: name, text: '…' }),
    read: (raw: Record<string, unknown>): Word => ({ id: asId(raw.id) || newId(), text: asString(raw.text) }),
});
const missing = (words: Word[]): Issue[] =>
    words.filter(word => !word.text).map(word => ({ path: `words.${word.id}.text`, message: 'Empty' }));
const source = (more: Partial<AiSource<Word>> = {}): AiSource<Word> => ({
    kinds: [kind('noun'), kind('verb')],
    countLabel: 'Number of words',
    kindsLabel: 'Kinds of word',
    addLabel: 'Add these words',
    ask: (count, topic) => `Write ${count} words about ${topic}`,
    criteria: 'Easy ones.',
    fields: () => ['"text" is the word.'],
    missing,
    ...more,
});

const settle = () => new Promise(done => setTimeout(done, 60));
const answerWith = (...texts: string[]) => JSON.stringify(texts.map(text => ({ type: 'noun', id: `w-${text}`, text })));

describe('panel to create with AI', () => {
    let restore: () => void;
    let form: EditionForm<Word[]>;
    let words: Word[];
    let copied: string[];
    const field = (name: string) => query<HTMLInputElement>(`[data-kit-path="words-ai.${name}"]`);
    const open = (stored: string[], ai: AiSource<Word> = source()) => {
        words = stored.map((text, position) => ({ id: `s${position}`, text }));
        form = new EditionForm(document.body, words, [
            {
                id: 'words',
                title: 'Words',
                validate: words => [...pendingAnswer(words, 'words'), ...missing(words)],
                render: form =>
                    itemList(form, {
                        items: words,
                        path: 'words',
                        itemName: position => `Word ${position}`,
                        addLabel: 'Add word',
                        deleteQuestion: 'Sure?',
                        isBlank: word => !word.text,
                        create: () => ({ id: newId(), text: '' }),
                        duplicate: word => ({ ...word, id: newId() }),
                        summary: word => word.text,
                        renderItem: (word, path) => [h('input', { 'data-kit-path': `${path}.text`, value: word.text })],
                        firstField: path => `${path}.text`,
                        ai,
                    }),
            },
            { id: 'other', title: 'Other', render: () => [] },
        ]);
        buttonNamed('Create with AI').click();
    };
    const paste = (answer: string) => {
        type(field('answer'), answer);
        buttonNamed('Add these words').click();
    };

    beforeEach(() => {
        restore = installDom();
        copied = [];
        document.execCommand = () => {
            copied.push(query<HTMLTextAreaElement>('body > textarea').value);
            return true;
        };
        const options = { 'https://one.example/?q=': 'One', 'https://two.example/?q=': 'Two' };
        Object.assign(window, {
            eXeLearning: {
                app: {
                    locale: { lang: 'en', _contentLang: 'es' },
                    api: { parameters: { userPreferencesConfig: { defaultAI: { options } } } },
                },
            },
        });
    });
    afterEach(async () => {
        // The announcements still to come.
        await settle();
        form.destroy();
        restore();
    });

    it('opens and folds next to the button that adds, inside the classes that hide AI', () => {
        open(['A']);
        const toggle = buttonNamed('Create with AI');
        const panel = query(`#${toggle.getAttribute('aria-controls')}`);
        expect([toggle.getAttribute('aria-expanded'), panel.hidden]).toEqual(['true', false]);
        expect(document.activeElement === field('topic')).toBe(true);
        expect([toggle.closest('.exe-ai') !== null, panel.closest('.exe-ai') !== null]).toEqual([true, true]);
        expect(buttonNamed('Send to One').closest('.exe-ai-external')).not.toBeNull();
        expect(buttonNamed('Copy the request').closest('.exe-ai-external')).toBeNull();
        toggle.click();
        expect([toggle.getAttribute('aria-expanded'), panel.hidden]).toEqual(['false', true]);
    });

    it('writes the request with what the author says, and shows it whole', async () => {
        open(['A']);
        buttonNamed('Copy the request').click();
        expect(document.body.textContent).toContain('Write the topic first.');
        type(field('topic'), 'the sea');
        type(field('level'), '3rd year');
        type(field('count'), '99');
        type(field('criteria'), 'Short ones.');
        query<HTMLInputElement>('#exe-kit-words-ai-kind-verb').click();
        const whole = query<HTMLTextAreaElement>('#exe-kit-words-ai-request');
        expect(whole.value).toContain('Write 30 words about the sea\nThey are for this level: 3rd year');
        expect(whole.value).toContain('Write them in this language: Spanish\nShort ones.\n');
        expect(whole.value).toContain('[\n{"type":"noun","text":"…"}\n]');
        expect(whole.value).toContain('Help of noun.\n"text" is the word.');
        expect(whole.value).not.toContain('verb');
        expect(whole.value).toContain('between \\\\( and \\\\)');

        buttonNamed('Copy the request').click();
        await settle();
        expect(copied).toEqual([whole.value]);
        expect(document.body.textContent).toContain('Copied. Paste it');

        query<HTMLInputElement>('#exe-kit-words-ai-kind-noun').click();
        buttonNamed('Copy the request').click();
        expect(document.body.textContent).toContain('Choose at least one type.');
        expect(copied).toHaveLength(1);
    });

    it('asks for what the author chooses in the lists of each source', () => {
        const options = [
            { value: 'no', label: 'No' },
            { value: 'yes', label: 'Yes' },
        ] as const;
        const verb = { ...kind('verb'), example: (chosen?: Record<string, string>) => ({ tense: chosen?.tense }) };
        open(
            ['A'],
            source({
                kinds: [verb],
                choices: [{ key: 'tense', label: 'Tense', options }],
                fields: chosen => [`Tense: ${chosen.tense}.`],
            }),
        );
        const request = () => query<HTMLTextAreaElement>('#exe-kit-words-ai-request').value;
        expect(request()).toContain('{"tense":"no"}');
        const select = query<HTMLSelectElement>('[data-kit-path="words-ai.tense"]');
        select.value = 'yes';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        expect(request()).toContain('{"tense":"yes"}');
        expect(request()).toContain('Tense: yes.');
        expect(field('tense').value).toBe('yes');
    });

    it('leaves out what it does not know, and says when it could not copy', async () => {
        Object.assign(window, { eXeLearning: undefined });
        document.execCommand = () => false;
        open(['A'], source({ kinds: [kind('noun')] }));
        expect(document.querySelector('#exe-kit-words-ai-panel fieldset')).toBeNull();
        expect(document.querySelector('.exe-ai-external')).toBeNull();
        type(field('topic'), 'the sea');
        type(field('count'), 'x');
        const request = query<HTMLTextAreaElement>('#exe-kit-words-ai-request').value;
        expect(request).toContain('Write 10 words about the sea\nEasy ones.');
        const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
        Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
        buttonNamed('Copy the request').click();
        await settle();
        Object.defineProperty(globalThis, 'navigator', before);
        expect(document.body.textContent).toContain('It could not be copied.');
    });

    it('copies and opens the assistant the author chooses', async () => {
        const opened: string[] = [];
        Object.assign(window, { open: (url: string) => opened.push(url) });
        open(['A']);
        buttonNamed('Send to One').click();
        expect(opened).toEqual([]);
        type(field('topic'), 'the sea');
        const assistant = query<HTMLSelectElement>('#exe-kit-words-ai-assistant');
        assistant.value = 'https://two.example/?q=';
        assistant.dispatchEvent(new Event('change', { bubbles: true }));
        buttonNamed('Send to Two').click();
        await settle();
        expect(opened[0]).toStartWith('https://two.example/');
        expect(buttonNamed('Send to Two').textContent).toBe('Send to');
        expect(copied).toHaveLength(1);
        expect(document.body.textContent).toContain('If the assistant opens with nothing written');
    });

    it('adds the items at the end, instead of an empty one, and deletes them together', async () => {
        open(['']);
        paste(answerWith('A', 'B'));
        expect(words.map(word => word.text)).toEqual(['A', 'B']);
        expect(document.activeElement?.id).toBe('exe-kit-words-w-A-title');
        expect(field('answer').value).toBe('');
        // The panel folds, and what it has to say goes where the author is taken: over the first one added.
        const line = () => query('#exe-kit-words-ai-added');
        const next = () => line().parentElement?.nextElementSibling?.getAttribute('aria-labelledby');
        expect(line().textContent).toContain('Added: 2. Check them');
        expect(next()).toBe('exe-kit-words-w-A-title');
        const toggle = () => buttonNamed('Create with AI');
        expect([toggle().getAttribute('aria-expanded'), query('#exe-kit-words-ai-panel').hidden]).toEqual([
            'false',
            true,
        ]);
        toggle().click();
        expect(document.activeElement === field('topic')).toBe(true);
        words[0].text = 'Mine';
        paste(answerWith('C'));
        expect(words.map(word => word.text)).toEqual(['Mine', 'B', 'C']);
        expect(line().textContent).toContain('Added: 1.');
        expect(next()).toBe('exe-kit-words-w-C-title');
        await settle();
        expect(query('.exe-kit > [role="status"]').textContent).toBe('Added: 1. Not read: 0.');
        buttonNamed('Delete the last 1 added').click();
        expect(words.map(word => word.text)).toEqual(['Mine', 'B']);
        expect(document.querySelector('#exe-kit-words-ai-added')).toBeNull();
        expect(document.activeElement).toBe(toggle());
        await settle();
        expect(query('.exe-kit > [role="status"]').textContent).toBe('Deleted: 1');
    });

    it('does not add what is already in the list, nor the same thing twice', async () => {
        open(['A'], source({ identity: word => word.text }));
        paste(answerWith('A', 'B', 'B', '', ''));
        expect(words.map(word => word.text)).toEqual(['A', 'B', '', '']);
        const status = () => query('#exe-kit-words-ai-read').textContent;
        const line = () => query('#exe-kit-words-ai-added').textContent;
        expect(line()).toContain('Added: 3.');
        expect(line()).toContain('already in the list: 2.');
        expect(status()).toBe('');
        await settle();
        expect(query('.exe-kit > [role="status"]').textContent).toContain('Already in the list: 2.');
        paste(answerWith('B'));
        expect(words).toHaveLength(4);
        // Nothing to go to: the panel stays, and says why.
        expect(query('#exe-kit-words-ai-panel').hidden).toBe(false);
        expect(line()).not.toContain('already in the list');
        expect(status()).toBe('Not added, already in the list: 1.');
        // What was added before can still be deleted together.
        buttonNamed('Delete the last 3 added').click();
        expect(words.map(word => word.text)).toEqual(['A']);
        expect(status()).toBe('');
    });

    it('stops offering to delete what was added once all of it is accepted', () => {
        const accepted = new Set<string>();
        open(['A'], source({ isAccepted: word => accepted.has(word.text) }));
        paste(answerWith('B', 'C'));
        const line = () => document.querySelector('#exe-kit-words-ai-added');
        accepted.add('B');
        form.render();
        expect(line()?.textContent).toContain('Added: 2.');
        accepted.add('C');
        form.render();
        expect(line()).toBeNull();
        accepted.clear();
        form.render();
        expect(line()).toBeNull();
    });

    it('marks what is missing, and keeps in the box what cannot be read', () => {
        open(['A']);
        paste(`${answerWith('')} {"type": "noun", "text": "cut`);
        expect(words.map(word => word.text)).toEqual(['A', '']);
        expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
        expect(field('answer').value).toBe('{"type": "noun", "text": "cut');
        expect(query('#exe-kit-words-ai-unread').textContent).toContain('incomplete or has a mistake.');
        // There is still something to do in it.
        expect(query('#exe-kit-words-ai-panel').hidden).toBe(false);
        expect(query('#exe-kit-words-ai-read').textContent).toBe('Added: 1. Not read: 1.');
        paste('{"type": "adverb"}');
        expect(query('#exe-kit-words-ai-unread').textContent).toContain('This type is not available: adverb');
        paste('Sorry, no.');
        expect(document.body.textContent).toContain('Nothing to add was found.');
        expect(document.querySelector('#exe-kit-words-ai-unread')).toBeNull();
        expect(words).toHaveLength(2);
        paste(`${answerWith('B')} {"text": "no type"}`);
        expect(words).toHaveLength(3);
        expect(field('answer').value).toBe('{"text": "no type"}');
    });

    it('does not let the form be saved with an answer that has not been added', async () => {
        open(['A']);
        const error = () => query('#exe-kit-words-ai-answer-error');
        type(field('answer'), answerWith('B'));
        field('answer').dispatchEvent(new Event('blur'));
        expect(error().hidden).toBe(true);
        buttonNamed('Create with AI').click();
        expect(form.validate()).toBe(false);
        expect(query('#exe-kit-words-ai-panel').hidden).toBe(false);
        expect(query<HTMLDetailsElement>('.exe-kit-ai-step + .exe-kit-ai-step').open).toBe(true);
        expect(document.activeElement === field('answer')).toBe(true);
        expect(error().textContent).toContain('has not been added');
        type(field('answer'), ' ');
        expect(error().hidden).toBe(true);
        expect(form.validate()).toBe(true);
        paste(answerWith('B'));
        expect(form.validate()).toBe(true);
        await settle();
    });

    it('lets a list put the items in its own way', () => {
        open(['A'], source({ accept: added => void words.splice(0, words.length, ...added) }));
        paste(answerWith('B'));
        expect(words.map(word => word.text)).toEqual(['B']);
        expect(document.querySelector('#exe-kit-words-ai-where')).toBeNull();
    });

    it('folds the items when the author opens it, and not when saving does', () => {
        open(['A', 'B']);
        const items = () =>
            [...document.querySelectorAll('.exe-kit-item-toggle')].map(item => item.getAttribute('aria-expanded'));
        const first = () => query('.exe-kit-item-toggle');
        first().click();
        // With the panel open, an item can be opened too, and closing the panel changes nothing.
        expect(items()).toEqual(['true', 'false']);
        type(field('answer'), 'half');
        buttonNamed('Create with AI').click();
        expect(items()).toEqual(['true', 'false']);
        form.validate();
        expect(query('#exe-kit-words-ai-panel').hidden).toBe(false);
        expect(items()).toEqual(['true', 'false']);
        buttonNamed('Create with AI').click();
        buttonNamed('Create with AI').click();
        expect(items()).toEqual(['false', 'false']);
    });

    it('has one step open, and goes to the second one when the request leaves', async () => {
        open(['A']);
        const steps = () => [...document.querySelectorAll<HTMLDetailsElement>('.exe-kit-ai-step')];
        const opened = () => steps().map(step => step.open);
        const change = (position: number, open: boolean) => {
            steps()[position].open = open;
            steps()[position].dispatchEvent(new Event('toggle'));
        };
        expect(opened()).toEqual([true, false]);
        type(field('topic'), 'the sea');
        document.execCommand = () => false;
        const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
        Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
        buttonNamed('Copy the request').click();
        await settle();
        Object.defineProperty(globalThis, 'navigator', before);
        expect(opened()).toEqual([true, false]);
        document.execCommand = () => true;
        buttonNamed('Copy the request').click();
        await settle();
        expect(opened()).toEqual([false, true]);
        expect(document.activeElement === field('answer')).toBe(true);
        expect(field('answer').getAttribute('aria-describedby')).toContain('exe-kit-words-ai-sent');
        expect(query('#exe-kit-words-ai-sent').textContent).toContain('Copied.');
        expect(query('#exe-kit-words-ai-asked').textContent).toBe('');
        change(0, true);
        expect(opened()).toEqual([true, false]);
        change(0, false);
        const toggle = buttonNamed('Create with AI');
        toggle.focus();
        toggle.click();
        toggle.click();
        expect(document.activeElement === field('topic')).toBe(false);
        expect(opened()).toEqual([false, false]);
    });

    it('shows the whole request only to read it', () => {
        open(['A']);
        const see = buttonNamed('See the request');
        const whole = query<HTMLTextAreaElement>(`#${see.getAttribute('aria-controls')}`);
        expect([see.getAttribute('aria-expanded'), whole.hidden, whole.readOnly]).toEqual(['false', true, true]);
        see.click();
        expect([see.getAttribute('aria-expanded'), whole.hidden]).toEqual(['true', false]);
    });

    it('keeps what is written in it when the form is drawn again', () => {
        open(['A']);
        type(field('topic'), 'the sea');
        type(field('answer'), 'half');
        buttonNamed('Other').click();
        buttonNamed('Words').click();
        expect([field('topic').value, field('answer').value]).toEqual(['the sea', 'half']);
        expect(query('#exe-kit-words-ai-panel').hidden).toBe(false);
    });
});
