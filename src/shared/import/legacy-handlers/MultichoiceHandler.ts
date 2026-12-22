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

/**
 * Question answer format: [isCorrect, text]
 */
type QuestionAnswer = [boolean, string];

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

/**
 * Feedback the author wrote for one option
 */
interface OptionFeedback {
    optionText: string;
    feedback: string;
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
     * The form iDevice reads the hint from `suggestion` and only has one
     * feedback for a right answer and one for a wrong answer per question, so
     * the per-option feedback is grouped there (see buildFeedback).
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
            const rightOptionFeedback: OptionFeedback[] = [];
            const wrongOptionFeedback: OptionFeedback[] = [];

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
                    const optionText = this.stripHtmlTags(optionRaw);

                    // Get isCorrect flag
                    const isCorrect = this.findDictBoolValue(optDict, 'isCorrect');

                    // Get per-option feedback
                    const feedbackTextArea = this.findDictInstance(optDict, 'feedbackTextArea');
                    const optionFeedback = feedbackTextArea ? this.extractTextAreaFieldContent(feedbackTextArea) : '';

                    answers.push([isCorrect, optionText]);
                    if (optionFeedback?.trim()) {
                        (isCorrect ? rightOptionFeedback : wrongOptionFeedback).push({
                            optionText,
                            feedback: optionFeedback,
                        });
                    }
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

                // A single right option needs no label: it is the one the
                // learner picked. Wrong ones are labelled so the learner can
                // tell which text belongs to the option they chose.
                const feedbackRight = this.buildFeedback(
                    questionFeedback,
                    rightOptionFeedback,
                    rightOptionFeedback.length > 1,
                );
                const feedbackWrong = this.buildFeedback(questionFeedback, wrongOptionFeedback, true);
                if (feedbackRight) {
                    questionData.feedbackRight = feedbackRight;
                }
                if (feedbackWrong) {
                    questionData.feedbackWrong = feedbackWrong;
                }

                questionsData.push(questionData);
            }
        }

        return questionsData;
    }

    /**
     * Join the question feedback and the feedback of some options into one
     * form feedback, optionally heading each option's feedback with its text.
     *
     * @param questionFeedback - Feedback for the whole question ('' if none)
     * @param optionFeedback - Feedback of the options to include
     * @param labelOptions - Whether to head each option's feedback with its text
     * @returns The feedback HTML, or '' when there is none
     */
    private buildFeedback(questionFeedback: string, optionFeedback: OptionFeedback[], labelOptions: boolean): string {
        const parts: string[] = [];
        if (questionFeedback.trim()) {
            parts.push(questionFeedback);
        }
        for (const { optionText, feedback } of optionFeedback) {
            const label =
                labelOptions && optionText.trim() ? `<p><strong>${this.escapeHtml(optionText)}</strong></p>` : '';
            parts.push(label + feedback);
        }
        return parts.join('');
    }
}
