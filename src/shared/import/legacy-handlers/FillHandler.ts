/**
 * FillHandler
 *
 * Handles legacy ClozeIdevice, ClozeActivityIdevice, and ClozeLanguageIdevice.
 * Converts to modern 'form' iDevice with fill-in-blanks questions.
 *
 * Legacy XML structure:
 * - exe.engine.clozeidevice.ClozeIdevice
 * - exe.engine.clozeactivityidevice.ClozeActivityIdevice
 * - exe.engine.clozelang.ClozeLanguageIdevice (FPD variant)
 * - exe.engine.clozefpdidevice.ClozefpdIdevice (FPD variant, issue #2930)
 *
 * Extracts:
 * - clozeText with gaps marked as <u>answer</u>
 * - the grading, instant marking and score options of the ClozeField
 * - the feedback, shown once the learner checks the answers
 */

import { BaseLegacyHandler } from './BaseLegacyHandler';
import type { IdeviceHandlerContext, FeedbackResult } from './IdeviceHandler';

/**
 * Fill question data structure
 */
interface FillQuestion {
    activityType: 'fill';
    baseText: string;
    answers: string[];
    capitalization: boolean;
    strict: boolean;
    legacyCloze: { instantMarking: boolean; showScore: boolean };
    feedbackRight?: string;
    feedbackWrong?: string;
}

/**
 * Parsed cloze text result
 */
interface ParsedClozeText {
    baseText: string;
    answers: string[];
}

export class FillHandler extends BaseLegacyHandler {
    /**
     * Check if this handler can process the given legacy class
     */
    canHandle(className: string, _ideviceType?: string): boolean {
        return (
            className.includes('ClozeIdevice') ||
            className.includes('ClozeActivityIdevice') ||
            className.includes('ClozeLanguageIdevice') ||
            className.includes('ClozeLangIdevice') ||
            className.includes('ClozefpdIdevice') ||
            className.includes('ClozelangfpdIdevice')
        );
    }

    /**
     * Get the target modern iDevice type
     */
    getTargetType(): string {
        return 'form';
    }

    /**
     * Extract the cloze text (instructions/content before gaps)
     */
    extractHtmlView(dict: Element, _context?: IdeviceHandlerContext): string {
        if (!dict) return '';

        // Look for instructionsForLearners
        const instructionsArea = this.findDictInstance(dict, 'instructionsForLearners');
        if (instructionsArea) {
            return this.extractTextAreaFieldContent(instructionsArea);
        }

        return '';
    }

    /**
     * Extract feedback content from legacy format
     * Maps to the question feedback in modern form iDevice
     */
    extractFeedback(dict: Element, _context?: IdeviceHandlerContext): FeedbackResult {
        if (!dict) return { content: '', buttonCaption: '' };

        // ClozeIdevice uses 'feedback' key (TextAreaField)
        const feedbackField =
            this.findDictInstance(dict, 'feedback') || this.findDictInstance(dict, 'feedbackTextArea');

        if (feedbackField) {
            return {
                content: this.extractTextAreaFieldContent(feedbackField),
                buttonCaption: '',
            };
        }

        return { content: '', buttonCaption: '' };
    }

    /**
     * Extract properties including questionsData and eXeFormInstructions
     */
    extractProperties(dict: Element, _ideviceId?: string): Record<string, unknown> {
        const { field, text } = this.readClozeField(dict);
        const instructions = this.extractHtmlView(dict);
        const feedback = this.extractFeedback(dict).content;

        const props: Record<string, unknown> = {};

        if (text) {
            const flag = (key: string, fallback = false) =>
                field ? this.findDictBoolValue(field, key, fallback) : fallback;
            const question: FillQuestion = {
                activityType: 'fill',
                ...this.parseClozeText(text),
                capitalization: flag('checkCaps'),
                strict: flag('strictMarking'),
                legacyCloze: {
                    instantMarking: flag('instantMarking'),
                    // Only Clozelang had a toggle. Standard clozes always showed the score.
                    showScore: flag('showScore', true),
                },
            };
            // Legacy feedback often lists the answers. Keep it hidden until "Check".
            if (feedback?.trim()) {
                question.feedbackRight = feedback;
                question.feedbackWrong = feedback;
            }
            props.questionsData = [question];
        } else if (feedback?.trim()) {
            // Without a question there is nowhere to attach it: keep it visible
            props.eXeIdeviceTextAfter = feedback;
        }

        // Add instructions if present
        if (instructions) {
            props.eXeFormInstructions = instructions;
        }

        return props;
    }

    /** Read the text and marking options from the same field. */
    private readClozeField(dict: Element): { field: Element | null; text: string } {
        const candidates = [
            this.findDictInstance(dict, '_content'),
            this.findDictInstance(dict, '_cloze'),
            ...this.getDirectChildrenByTagName(dict, 'instance').filter(inst =>
                /Cloze(?:lang)?Field/i.test(inst.getAttribute('class') || ''),
            ),
        ];
        for (const instance of new Set(candidates)) {
            if (!instance) continue;
            const field = this.getDirectChildByTagName(instance, 'dictionary');
            if (!field) continue;
            const text = this.clozeText(field);
            if (text) return { field, text };
        }
        return { field: null, text: this.extractTextAreaFieldContent(this.findDictInstance(dict, 'clozeTextArea')) };
    }

    private clozeText(field: Element): string {
        // Prefer resources/ paths over bare filenames so the importer resolves images.
        return (
            this.findDictStringValue(field, 'content_w_resourcePaths') ||
            this.findDictStringValue(field, '_encodedContent') ||
            this.findDictStringValue(field, '_clozeText') ||
            this.findDictStringValue(field, 'clozeText') ||
            ''
        );
    }

    /**
     * Parse cloze text to normalize format for the form iDevice renderer
     *
     * The form iDevice renderer (export/form.js getProcessTextFillQuestion)
     * expects <u>word</u> tags in baseText and converts them to <input> fields.
     *
     * Legacy formats that need normalization:
     * - <u class="exe-cloze-word">word</u> -> <u>word</u>
     * - <span class="cloze-blank">word</span> -> <u>word</u>
     * - <input data-answer="word"> -> <u>word</u>
     *
     * Simple <u>word</u> tags are kept as-is (already correct format).
     *
     * @param text - Raw cloze text
     * @returns { baseText, answers }
     */
    private parseClozeText(text: string): ParsedClozeText {
        if (!text) return { baseText: '', answers: [] };

        let baseText = text;

        // Step 1: Normalize all variant formats to simple <u>word</u>

        // <u class="exe-cloze-word">word</u> -> <u>word</u>
        baseText = baseText.replace(
            /<u[^>]*class="[^"]*exe-cloze-word[^"]*"[^>]*>([^<]+)<\/u>/gi,
            (_match, word) => '<u>' + word.trim() + '</u>',
        );

        // <span class="cloze-blank">word</span> -> <u>word</u>
        baseText = baseText.replace(
            /<span[^>]*class="[^"]*cloze-blank[^"]*"[^>]*>([^<]+)<\/span>/gi,
            (_match, word) => '<u>' + word.trim() + '</u>',
        );

        // <input data-answer="word"> -> <u>word</u>
        baseText = baseText.replace(
            /<input[^>]*data-answer="([^"]+)"[^>]*>/gi,
            (_match, word) => '<u>' + word + '</u>',
        );

        // Step 2: Extract all answers from normalized <u>word</u> tags
        const answers: string[] = [];
        baseText.replace(/<u>([^<]+)<\/u>/gi, (_match, word) => {
            answers.push(word.trim());
            return _match; // Don't modify, just extract
        });

        return { baseText, answers };
    }
}
