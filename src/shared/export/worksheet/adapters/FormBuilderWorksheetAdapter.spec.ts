import { describe, expect, it } from 'bun:test';
import { FormBuilderWorksheetAdapter } from './FormBuilderWorksheetAdapter';

const question = (id: string, extra = {}) => ({
    id,
    type: 'single-choice',
    text: `Is ${id} < 3?`,
    options: [
        { id: 'a', text: 'Yes <b>' },
        { id: 'b', text: 'No' },
        { id: 'c', text: ' ' },
    ],
    correctOptionId: 'a',
    hint: 'Secret hint',
    feedbackRight: 'Secret feedback',
    ...extra,
});
const properties = (extra = {}) => ({ version: 1, questions: [question('q1')], ...extra });
const build = (data: Record<string, unknown> | undefined, options = {}) =>
    FormBuilderWorksheetAdapter.build('', { properties: data, random: () => 0, ...options });

describe('FormBuilderWorksheetAdapter', () => {
    it('prints each question with its options, and nothing that gives the answer away', () => {
        const activity = build(properties({ instructions: 'Read\nthis' }), { title: 'Quiz' });
        expect(activity).toEqual({
            ideviceType: 'form-builder',
            title: 'Quiz',
            twoColumns: true,
            instructions: '<p>Read<br />this</p>',
            items: [
                {
                    prompt: '<p>Is q1 &lt; 3?</p>',
                    answer: { kind: 'options', labels: ['Yes &lt;b&gt;', 'No'], marker: 'box' },
                },
            ],
        });
        expect(JSON.stringify(activity)).not.toContain('Secret');
        expect(build(properties())?.title).toBe('Form builder');
    });

    it('keeps the format of the statement but no scripts', () => {
        const text = { format: 'html', value: '<p>H<sub>2</sub>O<script>alert(1)</script></p>' };
        const questions = [question('q1', { type: 'multiple-choice', correctOptionIds: ['a'], text })];
        const prompt = build(properties({ questions }))?.items[0].prompt;
        expect(prompt).toContain('H<sub>2</sub>O');
        expect(prompt).not.toContain('script');
    });

    it('shuffles only what the activity shuffles', () => {
        const questions = [question('q1'), question('q2'), question('q3')];
        const order = (behaviour: object) =>
            build(properties({ questions, behaviour }))?.items.map(item => [
                item.prompt.match(/q\d/)?.[0],
                (item.answer as { labels: string[] }).labels[0],
            ]);
        const written = order({});
        expect(written?.map(([id]) => id)).toEqual(['q1', 'q2', 'q3']);
        expect(order({ shuffleQuestions: true })?.map(([id]) => id)).not.toEqual(['q1', 'q2', 'q3']);
        expect(order({ shuffleOptions: true })?.[0][1]).toBe('No');
    });

    it('prints the share of the questions that the activity asks', () => {
        const questions = [question('q1'), question('q2'), question('q3'), question('q4')];
        const activity = build(properties({ questions, behaviour: { percentageQuestions: 50 } }));
        expect(activity?.items.map(item => item.prompt)).toEqual(['<p>Is q1 &lt; 3?</p>', '<p>Is q2 &lt; 3?</p>']);
    });

    it('leaves out what cannot be asked, and says so', () => {
        const omitted: string[] = [];
        const onOmission = (reason: string) => omitted.push(reason);
        const questions = [question('q1', { text: '' }), question('q2', { options: [] }), question('q3')];
        expect(build(properties({ questions }), { onOmission })?.items).toHaveLength(1);
        expect(omitted).toEqual(['invalid-data', 'invalid-data']);
        expect(build(properties({ questions: questions.slice(0, 2) }))).toBeNull();
    });

    it('prints nothing without data or with data of a later version', () => {
        expect(build(undefined)).toBeNull();
        expect(build({})).toBeNull();
        expect(build(properties({ version: 99 }))).toBeNull();
    });
});
