import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom } from '../testing/dom';
import { aiAvailable, assistants, contentLanguage, copyText, openAssistant, preferredAssistant } from './aiAssistants';

const ONE = 'https://one.example/?q=';
const TWO = 'https://two.example/new?q=';

describe('assistants, language and clipboard', () => {
    let restore: () => void;
    let navigatorBefore: PropertyDescriptor | undefined;
    const setApp = (app: unknown) => Object.assign(window, { eXeLearning: { app } });
    const setClipboard = (clipboard: unknown) =>
        Object.defineProperty(globalThis, 'navigator', { value: { clipboard }, configurable: true });

    beforeEach(() => {
        restore = installDom();
        navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    });
    afterEach(() => {
        if (navigatorBefore) Object.defineProperty(globalThis, 'navigator', navigatorBefore);
        restore();
    });

    it('offers the assistants of the preferences, the preferred one first chosen', () => {
        expect([aiAvailable(), assistants(), preferredAssistant()]).toEqual([true, [], '']);
        const api = {
            parameters: { userPreferencesConfig: { defaultAI: { options: { [ONE]: 'One', [TWO]: 'Two' } } } },
        };
        setApp({ api });
        expect(assistants()).toEqual([
            { name: 'One', url: ONE },
            { name: 'Two', url: TWO },
        ]);
        expect(preferredAssistant()).toBe(ONE);
        setApp({ api, user: { preferences: { preferences: { defaultAI: { value: TWO } } } } });
        expect(preferredAssistant()).toBe(TWO);
        setApp({ api, user: { preferences: { preferences: { defaultAI: { value: 'https://gone.example' } } } } });
        expect(preferredAssistant()).toBe(ONE);
    });

    it('names the language of the content in that of the application', () => {
        expect(contentLanguage()).toBe('');
        setApp({ locale: { lang: 'en', _contentLang: 'es' } });
        expect(contentLanguage()).toBe('Spanish');
        setApp({ locale: { _contentLang: 'fr' } });
        expect(contentLanguage()).toBe('French');
        setApp({ locale: { lang: 'en', _contentLang: 'not a language' } });
        expect(contentLanguage()).toBe('not a language');
    });

    it('opens the assistant with the request, or empty when it does not fit', () => {
        const opened: unknown[][] = [];
        Object.assign(window, { open: (...args: unknown[]) => opened.push(args) });
        openAssistant(TWO, 'a & b');
        openAssistant(TWO, 'a'.repeat(7000));
        openAssistant(TWO, 'a'.repeat(3000));
        Object.assign(window, { electronAPI: {} });
        openAssistant(TWO, 'a'.repeat(3000));
        Reflect.deleteProperty(window, 'electronAPI');
        expect(opened).toEqual([
            [`${TWO}a%20%26%20b`, '_blank', 'noopener'],
            ['https://two.example/new', '_blank', 'noopener'],
            [`${TWO}${'a'.repeat(3000)}`, '_blank', 'noopener'],
            ['https://two.example/new', '_blank', 'noopener'],
        ]);
    });

    it('copies in the way the browser allows, and gives the focus back', async () => {
        document.body.innerHTML = '<button>Copy</button>';
        const opener = document.querySelector('button')!;
        opener.focus();
        const copied: string[] = [];
        setClipboard({ writeText: async (text: string) => void copied.push(`clipboard ${text}`) });
        document.execCommand = () => {
            copied.push(document.querySelector('textarea')!.value);
            return true;
        };
        expect(await copyText('A')).toBe(true);
        expect(document.activeElement === opener).toBe(true);
        expect(document.querySelector('textarea')).toBeNull();

        document.execCommand = () => {
            throw new Error('Not allowed');
        };
        expect(await copyText('B')).toBe(true);
        expect(copied).toEqual(['A', 'clipboard B']);

        // Without a secure connection there is no clipboard.
        setClipboard(undefined);
        expect(await copyText('C')).toBe(false);
    });
});
