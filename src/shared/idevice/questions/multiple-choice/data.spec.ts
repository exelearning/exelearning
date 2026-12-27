import { describe, expect, it } from 'bun:test';
import { singleChoiceData } from '../single-choice/data';
import { type MultipleChoiceQuestion, multipleChoiceData } from './data';

const stored = (): MultipleChoiceQuestion => ({
    id: 'q7',
    type: 'multiple-choice',
    text: 'Which are even?',
    options: [
        { id: 'x', text: '2' },
        { id: 'y', text: '3' },
        { id: 'z', text: '4' },
    ],
    correctOptionIds: ['x', 'z'],
    feedbackRight: 'Good',
    feedbackWrong: 'Bad',
    hint: 'Think',
});
const parse = (raw: object) => multipleChoiceData.parse(raw as Record<string, unknown>);

describe('multiple-choice data', () => {
    it('creates an empty question and reads a stored one as it is', () => {
        expect(multipleChoiceData.create().correctOptionIds).toEqual([]);
        expect(parse(stored())).toEqual(stored());
    });

    it('keeps only answers that point to a stored option, once and in the order of the options', () => {
        const read = parse({ ...stored(), correctOptionIds: ['z', 'gone', 'x', 'z', null] });
        expect(read.correctOptionIds).toEqual(['x', 'z']);
        // An id given while reading depends on the position: the stored answer meant something else.
        expect(parse({ options: [{ text: 'A' }], correctOptionIds: ['o1'] }).correctOptionIds).toEqual([]);
        expect(parse({ correctOptionIds: 'x' }).correctOptionIds).toEqual([]);
    });

    it('duplicates with ids of its own and the same right options', () => {
        const copy = multipleChoiceData.duplicate({ ...stored(), correctOptionIds: ['x', 'deleted', 'z'] });
        expect(copy.id).not.toBe('q7');
        expect(copy.options.map(option => option.id)).not.toContain('x');
        expect(copy.correctOptionIds).toEqual([copy.options[0].id, copy.options[2].id]);
    });

    it('becomes a single choice and back without losing what both have', () => {
        const single = singleChoiceData.from!({ ...stored(), correctOptionIds: ['z'] } as MultipleChoiceQuestion);
        const { correctOptionIds: _several, ...shared } = stored();
        expect(single).toEqual({ ...shared, type: 'single-choice', correctOptionId: 'z' });
        expect(multipleChoiceData.from!(single)).toEqual({ ...stored(), correctOptionIds: ['z'] });
        // Among several right options, the author has to choose.
        expect(singleChoiceData.from!(stored()).correctOptionId).toBe('');
        expect(multipleChoiceData.from!(singleChoiceData.create()).correctOptionIds).toEqual([]);
    });

    it('takes the statement of a question without options', () => {
        const read = multipleChoiceData.from!({ id: 'q1', type: 'other', text: 'One?' });
        expect(read).toMatchObject({ id: 'q1', type: 'multiple-choice', text: 'One?', hint: '' });
        expect(read.options).toHaveLength(2);
    });
});
