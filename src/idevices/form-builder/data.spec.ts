import { describe, expect, it } from 'bun:test';
import { loadData } from '../../shared/idevice/data';
import { formBuilderData } from './data';

describe('form-builder data', () => {
    it('creates one empty question', () => {
        const data = formBuilderData.create();
        expect(data.questions).toHaveLength(1);
        expect(data.behaviour).toEqual({
            feedback: 'each',
            retry: true,
            showAnswers: true,
            passMessage: false,
            shuffleQuestions: false,
            percentageQuestions: 100,
            shuffleOptions: false,
            oneByOne: false,
            timeLimit: 0,
            aiNotice: 'unreviewed',
        });
    });

    it('keeps which questions an AI assistant wrote, whatever their type', () => {
        const questions = [
            { id: 'a', ai: 'pending' },
            { id: 'b', type: 'multiple-choice', ai: 'reviewed' },
            { id: 'c' },
        ];
        const read = loadData(formBuilderData, { questions, behaviour: { aiNotice: 'always' } });
        expect(read.questions.map(question => question.ai)).toEqual(['pending', 'reviewed', undefined]);
        expect('ai' in read.questions[2]).toBe(false);
        expect(read.behaviour.aiNotice).toBe('always');
    });

    it('reads data without ids, as converters or the API may send it, the same every time', () => {
        const raw = {
            questions: [
                { text: 'One?', options: [{ text: 'Yes' }, { text: 'No' }] },
                { id: 'q1', text: 'Two?', options: [{ text: 'Yes' }, { text: 'No' }] },
                { id: 'q1', text: 'Three?', options: [{ text: 'Yes' }, { text: 'No' }] },
            ],
        };
        const read = loadData(formBuilderData, raw);
        expect(read.questions.map(question => question.id)).toEqual(['q1-2', 'q1', 'q3']);
        expect(loadData(formBuilderData, raw)).toEqual(read);
    });
});
