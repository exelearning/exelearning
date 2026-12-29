/**
 * Form builder ('form-builder') worksheet adapter
 *
 * Prints each question with its options to tick. Which ones are right, the hint and the feedback are never printed.
 * The data is read by the iDevice itself, so every version it can open can be printed too.
 */

import { type FormBuilderData, formBuilderData } from '../../../../idevices/form-builder/data';
import { isRecord, isUnsupported, loadData } from '../../../idevice/data';
import type { ChoiceQuestion } from '../../../idevice/questions/choice/data';
import { isBlank } from '../../../idevice/richText';
import { richHtml } from '../../../idevice/runtime/html';
import { selectQuestions, shuffleWith } from '../questionSelection';
import { escapeText, sanitizeHtml } from '../sanitizeHtml';
import type { PrintableActivity, PrintableItem, WorksheetAdapter, WorksheetAdapterOptions } from '../types';

export const FormBuilderWorksheetAdapter: WorksheetAdapter = {
    ideviceType: 'form-builder',
    defaultTitle: 'Form builder',

    build(_html: string, options: WorksheetAdapterOptions = {}): PrintableActivity | null {
        const stored = options.properties;
        if (!isRecord(stored) || !Array.isArray(stored.questions) || isUnsupported(formBuilderData, stored))
            return null;
        const data: FormBuilderData = loadData(formBuilderData, stored);
        const random = options.random ?? Math.random;

        const items = data.questions.flatMap((question): PrintableItem[] => {
            // Every type there is today has options.
            const labels = (question as ChoiceQuestion).options
                .filter(option => option.text.trim())
                .map(option => escapeText(option.text));
            if (isBlank(question.text) || labels.length === 0) {
                options.onOmission?.('invalid-data');
                return [];
            }
            const shown = data.behaviour.shuffleOptions ? shuffleWith(labels, random) : labels;
            return [
                {
                    prompt: sanitizeHtml(richHtml(question.text)),
                    answer: { kind: 'options', labels: shown, marker: 'box' },
                },
            ];
        });
        if (items.length === 0) return null;

        const { percentageQuestions, shuffleQuestions } = data.behaviour;
        const activity: PrintableActivity = {
            ideviceType: 'form-builder',
            title: options.title || FormBuilderWorksheetAdapter.defaultTitle,
            twoColumns: true,
            items: selectQuestions(items, percentageQuestions, shuffleQuestions, random),
        };
        const instructions = sanitizeHtml(richHtml(data.instructions));
        if (instructions) activity.instructions = instructions;
        return activity;
    },
};
