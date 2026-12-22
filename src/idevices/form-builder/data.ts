import type { DataContract } from '../../shared/idevice/contract';
import { asArray, asBoolean, asOneOf, asString, isRecord, withUniqueIds } from '../../shared/idevice/data';
import { createGrading, GRADING_TEXT_KEYS, type GradingData, parseGrading } from '../../shared/idevice/grading';
import {
    createSingleChoice,
    parseSingleChoice,
    type SingleChoiceQuestion,
} from '../../shared/idevice/questions/single-choice/data';

import { parseTextValues, type TextData, type TextValues } from '../../shared/idevice/texts';

/** Texts of the activity itself. */
export const ACTIVITY_TEXT_KEYS = ['check', 'right', 'wrong', 'retry', 'hint', 'choose', 'score'] as const;
/** Every text the learner reads: those of the activity and those of the shared grading code. */
export const TEXT_KEYS = [...ACTIVITY_TEXT_KEYS, ...GRADING_TEXT_KEYS] as const;
export type TextKey = (typeof TEXT_KEYS)[number];
export type Texts = TextValues<TextKey>;

/** The grading keys sit at the top, where the shared code of the export looks for them. */
export interface FormBuilderData extends GradingData, TextData<TextKey> {
    version: 1;
    instructions: string;
    questions: SingleChoiceQuestion[];
    behaviour: {
        /** `each`: every question has its own button. `end`: all of them are corrected at once. */
        feedback: 'each' | 'end';
        retry: boolean;
        shuffleQuestions: boolean;
        shuffleOptions: boolean;
    };
}

const parseTexts = (raw: unknown): Texts => parseTextValues(TEXT_KEYS, raw);

export const formBuilderData: DataContract<FormBuilderData> = {
    version: 1,

    create: () => ({
        version: 1,
        instructions: '',
        questions: [createSingleChoice()],
        behaviour: { feedback: 'each', retry: true, shuffleQuestions: false, shuffleOptions: false },
        texts: parseTexts(null),
        defaultTexts: parseTexts(null),
        ...createGrading(),
    }),

    parse(raw) {
        const behaviour = isRecord(raw.behaviour) ? raw.behaviour : {};
        return {
            version: 1,
            instructions: asString(raw.instructions),
            questions: withUniqueIds(asArray(raw.questions).map(parseSingleChoice), 'q'),
            behaviour: {
                feedback: asOneOf(behaviour.feedback, ['each', 'end']),
                retry: asBoolean(behaviour.retry, true),
                shuffleQuestions: asBoolean(behaviour.shuffleQuestions),
                shuffleOptions: asBoolean(behaviour.shuffleOptions),
            },
            texts: parseTexts(raw.texts),
            defaultTexts: parseTexts(raw.defaultTexts),
            ...parseGrading(raw),
        };
    },
};

export { textOf as textFor } from '../../shared/idevice/texts';
