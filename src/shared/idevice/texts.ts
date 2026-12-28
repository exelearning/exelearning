/**
 * Texts the learner reads, shared by the edition and the export.
 *
 * Each one is stored twice: what the author wrote in Custom texts (`texts`, empty means the default) and the default
 * in the language of the content (`defaultTexts`), filled in when the iDevice is saved, because the exported page
 * cannot translate. The edition interface goes in the language of the application (`_()`); these texts go in the
 * language of the content (`c_()`), which may be another.
 */
import { asString, isRecord } from './data';

export type TextValues<K extends string> = Record<K, string>;

export interface TextData<K extends string> {
    /** What the author wrote. Empty means the default text. */
    texts: TextValues<K>;
    /** Default texts in the language of the content. */
    defaultTexts: TextValues<K>;
}

/**
 * Key, in `defaultTexts`, of the notice that an earlier version of eXeLearning shows in place of the activity. Every
 * version stores it, because the export of the earlier one can neither translate nor know the data. Never rename it.
 */
export const UNSUPPORTED_KEY = 'unsupported';

/** That notice, from data that cannot be read. */
export function unsupportedText(stored: unknown): string {
    const texts = isRecord(stored) && isRecord(stored.defaultTexts) ? stored.defaultTexts : {};
    return (
        asString(texts[UNSUPPORTED_KEY]) ||
        'This activity was created with a later version of eXeLearning. Please update eXeLearning to view or edit it.'
    );
}

/** One string for each key: missing or wrong values are empty. */
export function parseTextValues<K extends string>(keys: readonly K[], raw: unknown): TextValues<K> {
    const source = isRecord(raw) ? raw : {};
    return Object.fromEntries(keys.map(key => [key, asString(source[key])])) as TextValues<K>;
}

/** `timeLeft` as "Time left", and `msgScore` as "Score". */
function readable(key: string): string {
    const words = key
        .replace(/^msg(?=[A-Z])/, '')
        .replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`)
        .trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Text the learner reads: the one of the author or, if empty, the default one. An activity saved before the text
 * existed has neither until it is saved again: it gets the key as words, in English, because the export cannot
 * translate. So name the keys after what they say.
 */
export const textOf = <K extends string>(data: TextData<K>, key: K): string =>
    data.texts[key]?.trim() || data.defaultTexts[key] || readable(key);
