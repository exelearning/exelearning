/**
 * MultichoiceHandler
 *
 * Handles legacy MultichoiceIdevice and MultiSelectIdevice, and their FPD
 * variants, which store the same question fields (issue #2930).
 * Converts to modern 'form' iDevice with questionsData.
 *
 * Legacy XML structure:
 * - exe.engine.multichoiceidevice.MultichoiceIdevice (single choice)
 * - exe.engine.eleccionmultiplefpdidevice.EleccionmultiplefpdIdevice (single choice)
 * - exe.engine.multiselectidevice.MultiSelectIdevice (multiple choice)
 * - exe.engine.seleccionmultiplefpdidevice.SeleccionmultiplefpdIdevice (multiple choice)
 *
 * Uses QuizQuestionField with QuizOptionField for options.
 */

import { BaseLegacyHandler } from './BaseLegacyHandler';
import type { IdeviceHandlerContext, FeedbackResult } from './IdeviceHandler';

// The first two entries are the native form answer. Keep the optional
// feedback in its historical third slot and images with the same option.
type QuestionAnswer = [boolean, string, string?, OptionImage[]?];
interface OptionImage {
    src: string;
    alt: string;
    width?: string;
    height?: string;
}

/** One `<img>` tag. Quoted values are consumed whole, so a ">" inside one does not end the tag. */
const IMG_TAG = /<img\b((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi;
/** One attribute of a tag, with a double-quoted, single-quoted or bare value. */
const TAG_ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
/** eXe 2.9 kept other characters as typed and escaped only these. */
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

/**
 * Question data structure for form iDevice
 */
interface QuestionData {
    activityType: string;
    selectionType: string;
    baseText: string;
    answers: QuestionAnswer[];
    suggestion?: string;
    feedbackRight?: string;
    feedbackWrong?: string;
}

export class MultichoiceHandler extends BaseLegacyHandler {
    // Track the iDevice class to determine selection type
    private _isMultiSelect = false;

    /**
     * Check if this handler can process the given legacy class
     * Also stores whether this is a MultiSelect iDevice for later use
     */
    canHandle(className: string, _ideviceType?: string): boolean {
        const isMultiSelect =
            className.includes('MultiSelectIdevice') || className.includes('SeleccionmultiplefpdIdevice');
        const canHandleThis =
            isMultiSelect ||
            className.includes('MultichoiceIdevice') ||
            className.includes('EleccionmultiplefpdIdevice');
        if (canHandleThis) {
            // Store whether this is a multi-select iDevice
            // MultiSelectIdevice allows multiple answers (checkboxes)
            // MultichoiceIdevice allows only one answer (radio buttons)
            this._isMultiSelect = isMultiSelect;
        }
        return canHandleThis;
    }

    /**
     * Get the target modern iDevice type
     */
    getTargetType(): string {
        return 'form';
    }

    /**
     * Extract instructions HTML (if present)
     * MultichoiceIdevice typically doesn't have instructionsForLearners,
     * but we check anyway for compatibility.
     */
    extractHtmlView(dict: Element, _context?: IdeviceHandlerContext): string {
        if (!dict) return '';

        // Look for instructionsForLearners (may not exist in Multichoice)
        const instructionsArea = this.findDictInstance(dict, 'instructionsForLearners');
        if (instructionsArea) {
            return this.extractTextAreaFieldContent(instructionsArea);
        }

        return '';
    }

    /**
     * Extract feedback from iDevice level (if present)
     * MultichoiceIdevice has per-option feedback, not iDevice-level,
     * but we check for compatibility with other formats.
     */
    extractFeedback(dict: Element, _context?: IdeviceHandlerContext): FeedbackResult {
        if (!dict) return { content: '', buttonCaption: '' };

        // Look for feedback TextAreaField at iDevice level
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
     * Extract questionsData and optionally eXeFormInstructions from the legacy format
     * Only sets properties that have actual content - no defaults.
     */
    extractProperties(dict: Element, _ideviceId?: string): Record<string, unknown> {
        const questionsData = this.extractQuestions(dict);
        const instructions = this.extractHtmlView(dict);
        const feedback = this.extractFeedback(dict);

        const props: Record<string, unknown> = {};

        if (questionsData.length > 0) {
            props.questionsData = questionsData;
        }

        // Only set instructions if we have actual content
        if (instructions?.trim()) {
            props.eXeFormInstructions = instructions;
        }

        // Only set feedback if we have actual content
        if (feedback.content?.trim()) {
            props.eXeIdeviceTextAfter = feedback.content;
        }

        return props;
    }

    /**
     * Extract questions from legacy MultichoiceIdevice format
     *
     * Structure:
     * - questions -> list of QuizQuestionField (single choice) or SelectQuestionField (multiple choice)
     * - questionTextArea -> question text
     * - QuizQuestionField.hintTextArea -> hint for the question
     * - SelectQuestionField.feedbackTextArea -> feedback for the whole question
     * - options -> list of QuizOptionField / SelectOptionField
     * - answerTextArea -> option text
     * - isCorrect -> boolean
     * - QuizOptionField.feedbackTextArea -> feedback for this option
     *
     * Single choice feedback belongs to the selected option. Multi-select
     * feedback belongs to the question, independently of the learner's answer.
     *
     * @param dict - Dictionary element of the MultichoiceIdevice
     * @returns Array of question objects in form iDevice format
     */
    private extractQuestions(dict: Element): QuestionData[] {
        const questionsData: QuestionData[] = [];

        // Find "questions" list in dictionary
        const questionsList = this.findDictList(dict, 'questions');
        if (!questionsList) return questionsData;

        // Iterate each QuizQuestionField
        const questionFields = this.getDirectChildrenByTagName(questionsList, 'instance');
        for (const questionField of questionFields) {
            const qDict = this.getDirectChildByTagName(questionField, 'dictionary');
            if (!qDict) continue;

            // Extract question text from questionTextArea
            const questionTextArea = this.findDictInstance(qDict, 'questionTextArea');
            const questionText = questionTextArea ? this.extractTextAreaFieldContent(questionTextArea) : '';

            // Extract hint from hintTextArea
            const hintTextArea = this.findDictInstance(qDict, 'hintTextArea');
            const hint = hintTextArea ? this.extractTextAreaFieldContent(hintTextArea) : '';

            // Feedback for the whole question (multiple choice)
            const questionFeedbackArea = this.findDictInstance(qDict, 'feedbackTextArea');
            const questionFeedback = questionFeedbackArea ? this.extractTextAreaFieldContent(questionFeedbackArea) : '';

            // Extract options from options list
            const optionsList = this.findDictList(qDict, 'options');
            const answers: QuestionAnswer[] = [];

            if (optionsList) {
                const optionFields = this.getDirectChildrenByTagName(optionsList, 'instance');
                for (const optionField of optionFields) {
                    const optDict = this.getDirectChildByTagName(optionField, 'dictionary');
                    if (!optDict) continue;

                    // Get answer text from answerTextArea.
                    // Use the RAW (still entity-encoded) value so stripHtmlTags
                    // removes the real <p> tags first and decodes &lt;/&gt;/&amp;
                    // afterwards. This preserves a literal "<": "<p>A&lt;B</p>"
                    // becomes "A<B" instead of decoding to "<p>A<B</p>" and being
                    // truncated to "A".
                    const answerTextArea = this.findDictInstance(optDict, 'answerTextArea');
                    const optionRaw = answerTextArea ? this.extractTextAreaFieldRawContent(answerTextArea) : '';
                    // Images go first, read as whole tags: stripHtmlTags would end one
                    // at a ">" inside its alt and leave the rest of the tag as text.
                    const optionText = this.stripHtmlTags(optionRaw.replace(IMG_TAG, ''));

                    // Get isCorrect flag
                    const isCorrect = this.findDictBoolValue(optDict, 'isCorrect');

                    // Get per-option feedback
                    const feedbackTextArea = this.findDictInstance(optDict, 'feedbackTextArea');
                    const optionFeedback = feedbackTextArea ? this.extractTextAreaFieldContent(feedbackTextArea) : '';

                    const answer: QuestionAnswer = [isCorrect, optionText];
                    const images = this.optionImages(optionRaw);
                    if (optionFeedback.trim() || images.length) answer.push(optionFeedback);
                    if (images.length) answer.push(images);
                    answers.push(answer);
                }
            }

            // Only add if we have a question or answers
            if (questionText || answers.length > 0) {
                // Selection type is based on iDevice type, not number of correct answers:
                // - MultiSelectIdevice: 'multiple' (checkboxes, multiple answers allowed)
                // - MultichoiceIdevice: 'single' (radio buttons, only one answer)
                const questionData: QuestionData = {
                    activityType: 'selection',
                    selectionType: this._isMultiSelect ? 'multiple' : 'single',
                    baseText: questionText,
                    answers: answers,
                };

                // Add hint if present
                if (hint?.trim()) {
                    questionData.suggestion = hint;
                }

                if (questionFeedback.trim()) {
                    questionData.feedbackRight = questionFeedback;
                    questionData.feedbackWrong = questionFeedback;
                }

                questionsData.push(questionData);
            }
        }

        return questionsData;
    }

    /**
     * Keep image data without treating plain option text as executable markup.
     *
     * Read with regular expressions, like the rest of the legacy handlers, so the
     * importers bundle carries no HTML parser. A tag they misread can at worst
     * lose an image: the form renders only these values, escaped, never the
     * option's HTML.
     */
    private optionImages(html: string): OptionImage[] {
        const images: OptionImage[] = [];
        for (const [, tag] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(IMG_TAG)) {
            const attrs = new Map<string, string>();
            for (const [, name, double, single, bare] of tag.matchAll(TAG_ATTRIBUTE)) {
                const key = name.toLowerCase();
                // As in HTML, the first of two equal attributes wins.
                if (!attrs.has(key)) attrs.set(key, this.decodeAttribute(double ?? single ?? bare ?? ''));
            }
            const src = attrs.get('src');
            if (!src) continue;
            const image: OptionImage = { src, alt: attrs.get('alt') ?? '' };
            const width = attrs.get('width') ?? '';
            const height = attrs.get('height') ?? '';
            if (/^\d+$/.test(width)) image.width = width;
            if (/^\d+$/.test(height)) image.height = height;
            images.push(image);
        }
        return images;
    }

    /** Decode the character references of an attribute value in one pass. */
    private decodeAttribute(value: string): string {
        return value.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
            if (name) return NAMED_ENTITIES[name] ?? entity;
            const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
        });
    }
}
