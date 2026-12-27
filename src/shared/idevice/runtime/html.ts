import type { RichText } from '../richText';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, char => ENTITIES[char]);

/** Plain text written by the author, as paragraphs. Blank text gives nothing. Valid XML too, for ePub. */
export const paragraphs = (text: string): string =>
    text
        .split(/\n\s*\n/)
        .map(part => part.trim())
        .filter(part => part !== '')
        .map(part => `<p>${escapeHtml(part).replace(/\n/g, '<br />')}</p>`)
        .join('');

/** Text of the author as markup: plain text escaped and in paragraphs, HTML as it is. */
export const richHtml = (text: RichText): string => (typeof text === 'string' ? paragraphs(text) : text.value);
