/** What the panel to create with AI takes from the application and the browser: assistants, language and clipboard. */

interface App {
    locale?: { lang?: string | null; _contentLang?: string | null };
    api?: {
        parameters?: { userPreferencesConfig?: { defaultAI?: { value?: string; options?: Record<string, string> } } };
    };
    user?: { preferences?: { preferences?: { defaultAI?: { value?: string } } } };
}

const app = (): App | undefined => (window as { eXeLearning?: { app?: App } }).eXeLearning?.app;

/**
 * Whether AI is offered. The only place that decides it, for the day there is a setting. Until then, custom CSS can
 * hide what has the class `exe-ai` (everything) or `exe-ai-external` (what opens an external service).
 */
export const aiAvailable = (): boolean => true;

export interface Assistant {
    name: string;
    /** Address the request is added to. */
    url: string;
}

/** The ones of the preferences of the user, so that there is no other list. */
export const assistants = (): Assistant[] =>
    Object.entries(app()?.api?.parameters?.userPreferencesConfig?.defaultAI?.options ?? {}).map(([url, name]) => ({
        name,
        url,
    }));

/** Address of the assistant the user prefers. */
export function preferredAssistant(): string {
    const all = assistants();
    const preferred = app()?.user?.preferences?.preferences?.defaultAI?.value;
    return (all.find(item => item.url === preferred) ?? all[0])?.url ?? '';
}

/** The language of the content, named in that of the application. Empty when it is not known. */
export function contentLanguage(): string {
    const { lang, _contentLang: content } = app()?.locale ?? {};
    if (!content) return '';
    try {
        return new Intl.DisplayNames([lang || 'en'], { type: 'language' }).of(content) ?? content;
    } catch {
        return content;
    }
}

/** On Windows the desktop application cannot open longer addresses. In a browser, the limits are those of services. */
const maxUrl = (): number => ('electronAPI' in window ? 2000 : 6000);

/** Open an assistant with the request written, or empty when it does not fit: the author has it copied. */
export function openAssistant(url: string, request: string): void {
    const full = `${url}${encodeURIComponent(request)}`;
    window.open(full.length > maxUrl() ? url.split('?')[0] : full, '_blank', 'noopener');
}

/**
 * Copy a text. First the way that needs no secure connection and is over at once, before a new tab takes the focus.
 * Resolves to whether it could be copied.
 */
export async function copyText(text: string): Promise<boolean> {
    const focused = document.activeElement as HTMLElement | null;
    const source = document.createElement('textarea');
    source.value = text;
    source.setAttribute('readonly', '');
    source.style.cssText = 'position: fixed; top: 0; opacity: 0';
    document.body.append(source);
    source.select();
    let copied = false;
    try {
        copied = document.execCommand('copy');
    } catch {}
    source.remove();
    focused?.focus({ preventScroll: true });
    if (copied) return true;
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}
