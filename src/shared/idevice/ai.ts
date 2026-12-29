/** What was written by an AI assistant: how it is stored, and when learners are told. */
import { asOneOf } from './data';

/** Whether the author has checked it. Without this, the author wrote it. It is kept once reviewed: it says the origin. */
export type AiOrigin = 'pending' | 'reviewed';

/** When learners are told: until the author has reviewed it, or always. The first one is the default. */
export const AI_NOTICES = ['unreviewed', 'always'] as const;
export type AiNotice = (typeof AI_NOTICES)[number];

export const asAiNotice = (value: unknown): AiNotice => asOneOf(value, AI_NOTICES);

/** The mark of a stored item, to spread into it: nothing when the author wrote it. A wrong value counts as unreviewed. */
export const aiOriginOf = (raw: { ai?: unknown }): { ai?: AiOrigin } =>
    raw.ai ? { ai: raw.ai === 'reviewed' ? 'reviewed' : 'pending' } : {};

/** Sparkles, in a box of 24. The editor and the export draw the same ones. */
export const AI_ICON = ['M10 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', 'M19 2v5', 'M16.5 4.5h5'];
