import { type AiOrigin, aiOriginOf } from '../ai';
import { asArray, asString, isRecord } from '../data';
import type { RichText } from '../richText';

/**
 * What every question has. Its type says how it is read, edited and answered; each side of an iDevice (data, editor and
 * export) lists the types it offers, so that the export never carries editor code.
 */
export interface Question {
    id: string;
    type: string;
    /** The statement. */
    text: RichText;
    /** Only when an AI assistant wrote it, whatever its type. The shared code reads it and keeps it, not the types. */
    ai?: AiOrigin;
}

/** How one type of question is stored. */
export interface QuestionData<Q extends Question = Question> {
    type: Q['type'];
    /** A new question, empty. */
    create(): Q;
    /** Read a stored question. The same data always gives the same result; its id may be empty (see `parseList`). */
    parse(raw: Record<string, unknown>): Q;
    /** A copy with ids of its own. */
    duplicate(question: Q): Q;
    /**
     * The same question, with its id, when the author changes it from another type to this one. It keeps what both
     * types have. Without this, only the statement is kept.
     */
    from?(question: Question): Q;
}

/** The types an iDevice offers. The first one is that of new questions and of those stored without a type. */
export type QuestionTypes = readonly [QuestionData, ...QuestionData[]];

const findType = (types: QuestionTypes, raw: Record<string, unknown>): QuestionData | undefined => {
    const type = asString(raw.type);
    return type ? types.find(item => item.type === type) : types[0];
};

/** Whether every question of a stored list is of a known type. For `supports` in the data contract. */
export const knowsQuestions = (types: QuestionTypes, stored: unknown): boolean =>
    asArray(stored)
        .filter(isRecord)
        .every(raw => findType(types, raw) !== undefined);

/** Reader of questions of the given types, for `parseList`. It never reads a question as one of another type. */
export const questionParser =
    (types: QuestionTypes) =>
    (raw: Record<string, unknown>): Question => {
        const type = findType(types, raw);
        if (!type) throw new Error(`Unknown type of question: ${raw.type}`);
        return { ...type.parse(raw), ...aiOriginOf(raw) };
    };
