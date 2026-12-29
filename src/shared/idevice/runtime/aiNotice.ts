import { AI_ICON, type AiNotice, type AiOrigin } from '../ai';
import { escapeHtml } from './html';

export interface AiNoticeTexts {
    generated: string;
    /** Only with the notice always in view. */
    reviewed: string;
}

/**
 * Tells learners that something was written by an AI assistant. The text is always in view, and not in a tooltip: it
 * has to be seen on a touch screen and on paper too. Valid XML, for ePub.
 */
export function renderAiNotice(origin: AiOrigin | undefined, when: AiNotice, texts: AiNoticeTexts): string {
    if (!origin || (origin === 'reviewed' && when !== 'always')) return '';
    const paths = AI_ICON.map(path => `<path d="${path}"></path>`).join('');
    return `<p class="exe-activity-ai is-${origin}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg> <span>${escapeHtml(origin === 'reviewed' ? texts.reviewed : texts.generated)}</span></p>`;
}
