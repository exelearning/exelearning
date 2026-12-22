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
 * - clozeText with gaps marked as {{answer}}
 * - the checkCaps and strictMarking options of the ClozeField
 * - the feedback, shown once the learner checks the answers
 *
 * The form iDevice has nothing like the instant marking and the score
 * toggle of the legacy cloze, so those two options are not kept.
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
    capitalization?: boolean;
    strict?: boolean;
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
        const questionsData = this.extractClozeQuestions(dict);
        const instructions = this.extractHtmlView(dict);
        const feedback = this.extractFeedback(dict).content;

        const props: Record<string, unknown> = {};

        if (questionsData.length > 0) {
            // eXe 2.x keeps the marking options in the ClozeField, and the form
            // iDevice reads them per question.
            const clozeDict = this.findClozeFieldDict(dict);
            const capitalization = clozeDict ? this.findDictBoolValue(clozeDict, 'checkCaps') : false;
            const strict = clozeDict ? this.findDictBoolValue(clozeDict, 'strictMarking') : false;
            for (const question of questionsData) {
                question.capitalization = capitalization;
                question.strict = strict;
                // eXe 2.x showed the feedback only after the learner submitted
                // the answers, and it often lists them: the question feedback
                // keeps it hidden until "Check".
                if (feedback?.trim()) {
                    question.feedbackRight = feedback;
                    question.feedbackWrong = feedback;
                }
            }
            props.questionsData = questionsData;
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

    /**
     * Find the dictionary of the ClozeField, wherever the iDevice keeps it
     *
     * @param dict - Dictionary element of the ClozeIdevice
     * @returns The ClozeField dictionary, or null if there is none
     */
    private findClozeFieldDict(dict: Element): Element | null {
        const clozeField =
            this.findDictInstance(dict, '_content') ||
            this.findDictInstance(dict, '_cloze') ||
            this.getDirectChildrenByTagName(dict, 'instance').find(inst =>
                (inst.getAttribute('class') || '').includes('ClozeField'),
            );
        return clozeField ? this.getDirectChildByTagName(clozeField, 'dictionary') : null;
    }

    /**
     * Extract cloze questions from the legacy format
     *
     * Structure (Symfony OdeOldXmlFillIdevice.php):
     * - _content -> exe.engine.field.ClozeField
     * - ClozeField contains _encodedContent with the cloze text
     * - Gaps are marked with <u> tags
     *
     * @param dict - Dictionary element of the ClozeIdevice
     * @returns Array of question objects in form iDevice format
     */
    private extractClozeQuestions(dict: Element): FillQuestion[] {
        const questionsData: FillQuestion[] = [];

        // Try ClozeField via _content key first (Symfony approach)
        const contentInst = this.findDictInstance(dict, '_content');
        if (contentInst) {
            const clozeDict = this.getDirectChildByTagName(contentInst, 'dictionary');
            if (clozeDict) {
                // Symfony extracts from _encodedContent
                // Prefer content_w_resourcePaths (resources/-prefixed image src,
                // resolvable to asset://) over _encodedContent (bare image src).
                const encodedContent =
                    this.findDictStringValue(clozeDict, 'content_w_resourcePaths') ||
                    this.findDictStringValue(clozeDict, '_encodedContent');
                if (encodedContent) {
                    const parsedText = this.parseClozeText(encodedContent);
                    if (parsedText.baseText) {
                        questionsData.push({
                            activityType: 'fill',
                            baseText: parsedText.baseText,
                            answers: parsedText.answers || [],
                        });
                        return questionsData;
                    }
                }
            }
        }

        // Try _cloze key
        const clozeInst = this.findDictInstance(dict, '_cloze');
        if (clozeInst) {
            const clozeDict = this.getDirectChildByTagName(clozeInst, 'dictionary');
            if (clozeDict) {
                const clozeText =
                    this.findDictStringValue(clozeDict, 'content_w_resourcePaths') ||
                    this.findDictStringValue(clozeDict, '_encodedContent') ||
                    this.findDictStringValue(clozeDict, '_clozeText') ||
                    this.findDictStringValue(clozeDict, 'clozeText');

                if (clozeText) {
                    const parsedText = this.parseClozeText(clozeText);
                    if (parsedText.baseText) {
                        questionsData.push({
                            activityType: 'fill',
                            baseText: parsedText.baseText,
                            answers: parsedText.answers || [],
                        });
                        return questionsData;
                    }
                }
            }
        }

        // Try ClozeField by class directly
        const clozeFieldByClass = this.getDirectChildrenByTagName(dict, 'instance').find(inst =>
            (inst.getAttribute('class') || '').includes('ClozeField'),
        );
        if (clozeFieldByClass) {
            const clozeDict = this.getDirectChildByTagName(clozeFieldByClass, 'dictionary');
            if (clozeDict) {
                // Prefer content_w_resourcePaths (resources/-prefixed image src,
                // resolvable to asset://) over _encodedContent (bare image src).
                const encodedContent =
                    this.findDictStringValue(clozeDict, 'content_w_resourcePaths') ||
                    this.findDictStringValue(clozeDict, '_encodedContent');
                if (encodedContent) {
                    const parsedText = this.parseClozeText(encodedContent);
                    if (parsedText.baseText) {
                        questionsData.push({
                            activityType: 'fill',
                            baseText: parsedText.baseText,
                            answers: parsedText.answers || [],
                        });
                        return questionsData;
                    }
                }
            }
        }

        // Fallback to alternative structure
        return this.extractClozeFromFields(dict);
    }

    /**
     * Alternative extraction from fields list
     */
    private extractClozeFromFields(dict: Element): FillQuestion[] {
        const questionsData: FillQuestion[] = [];

        // Look for clozeTextArea
        const clozeTextArea = this.findDictInstance(dict, 'clozeTextArea');
        if (clozeTextArea) {
            const content = this.extractTextAreaFieldContent(clozeTextArea);
            if (content) {
                const parsedText = this.parseClozeText(content);
                if (parsedText.baseText) {
                    questionsData.push({
                        activityType: 'fill',
                        baseText: parsedText.baseText,
                        answers: parsedText.answers || [],
                    });
                }
            }
        }

        return questionsData;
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
