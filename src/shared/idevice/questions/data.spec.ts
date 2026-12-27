import { describe, expect, it } from 'bun:test';
import { asId, asString, newId } from '../data';
import { knowsQuestions, type Question, type QuestionData, questionParser } from './data';

const data = (type: string): QuestionData => ({
    type,
    create: () => ({ id: newId(), type, text: `new ${type}` }),
    parse: raw => ({ id: asId(raw.id), type, text: asString(raw.text) }),
    duplicate: question => ({ ...question, id: newId(), text: `copy of ${question.text}` }),
});
const types = [data('one'), data('two')] as const;
const stored = (): Question[] => [
    { id: 'a', type: 'two', text: 'A' },
    { id: 'b', type: 'one', text: '' },
];

describe('data of the types of question', () => {
    it('reads each question as its type, and one without it as the first', () => {
        const parse = questionParser(types);
        expect(parse({ id: 'a', type: 'two', text: 'A' })).toEqual({ id: 'a', type: 'two', text: 'A' });
        expect(parse({ id: 'b' }).type).toBe('one');
        expect(() => parse({ type: 'three' })).toThrow('three');
    });

    it('tells whether it knows every question', () => {
        expect(knowsQuestions(types, stored())).toBe(true);
        expect(knowsQuestions(types, [{ text: 'No type' }, null])).toBe(true);
        expect(knowsQuestions(types, undefined)).toBe(true);
        expect(knowsQuestions(types, [...stored(), { type: 'three' }])).toBe(false);
    });
});
