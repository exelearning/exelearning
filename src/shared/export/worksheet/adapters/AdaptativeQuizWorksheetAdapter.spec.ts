import { describe, expect, it } from 'bun:test';
import type { PrintableActivity, PrintableItem, UnsupportedActivity } from '../types';
import { AdaptativeQuizWorksheetAdapter } from './AdaptativeQuizWorksheetAdapter';

/** One question, as the editor stores one: six option slots whatever the author filled. */
function question(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        type: 0,
        typeSelect: 0,
        url: '',
        author: '',
        alt: '',
        question: '¿Qué orgánulo guarda el material genético?',
        numberOptions: 4,
        options: [
            { text: 'Mitocondria', audio: '' },
            { text: 'Núcleo', audio: '' },
            { text: 'Ribosoma', audio: '' },
            { text: 'Vacuola', audio: '' },
            { text: 'Borrador', audio: '' },
            { text: '', audio: '' },
        ],
        solutionMulti: [1],
        solutionOrder: [],
        solutionWord: '',
        percentageShow: 35,
        difficulty: 2,
        ...overrides,
    };
}

function properties(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { typeGame: 'adaptativeQuiz', questionsGame: [question()], ...overrides };
}

function build(overrides: Record<string, unknown> = {}, options = {}): PrintableActivity | null {
    return AdaptativeQuizWorksheetAdapter.build('', {
        properties: properties(overrides),
        random: () => 0.42,
        ...options,
    });
}

/** The options a question offers. */
function labelsOf(item: PrintableItem): string[] {
    if (item.answer?.kind !== 'options') throw new Error('Expected options');

    return item.answer.labels;
}

describe('AdaptativeQuizWorksheetAdapter', () => {
    it('declares the iDevice type it handles', () => {
        expect(AdaptativeQuizWorksheetAdapter.ideviceType).toBe('adaptative-quiz');
    });

    it('uses the supplied title and falls back to the default', () => {
        expect(build({}, { title: 'Cuestionario' })?.title).toBe('Cuestionario');
        expect(build()?.title).toBe('Adaptative quiz');
    });

    it('sets questions in two columns', () => {
        expect(build()?.twoColumns).toBe(true);
    });

    it('reads its data from the properties, this being a json activity', () => {
        expect(AdaptativeQuizWorksheetAdapter.build('<div class="adaptative-quiz-IDevice"></div>', {})).toBeNull();
    });

    it('prints every question when numRound is not configured, the adapting being what paper cannot do', () => {
        // On screen the quiz walks levels and no two learners see the same questions.
        const levels = [1, 2, 3].map(difficulty => question({ difficulty }));

        expect(build({ questionsGame: levels })?.items).toHaveLength(3);
    });

    describe('as many questions as a learner answers ("Number of questions")', () => {
        /** Questions stored grouped by level, easiest first, as an author often enters them. */
        const byLevel = (levels: number[]) =>
            levels.map((difficulty, index) => question({ difficulty, question: `L${difficulty}-${index + 1}` }));
        const promptsOf = (activity: PrintableActivity | null) => activity?.items.map(item => item.prompt);

        it('asks that many, read as the runtime reads it, a number or a string alike', () => {
            const list = byLevel([2, 2, 2, 2, 2]);

            expect(promptsOf(build({ questionsGame: list, numRound: 3 }))).toEqual(['L2-1', 'L2-2', 'L2-3']);
            expect(promptsOf(build({ questionsGame: list, numRound: '2' }))).toEqual(['L2-1', 'L2-2']);
            // `parseInt` stops at the first character that is not a digit.
            expect(build({ questionsGame: list, numRound: 2.9 })?.items).toHaveLength(2);
            expect(build({ questionsGame: list, numRound: '4 preguntas' })?.items).toHaveLength(4);
        });

        it('shares them out between the levels instead of taking the first ones stored', () => {
            // Five questions of fifteen stored easy, medium, hard: the first five would all be easy.
            const list = byLevel([1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3]);

            // From the default start, 2, outwards: 2, 1, 3, then 2 and 1 again — in stored order.
            expect(promptsOf(build({ questionsGame: list, numRound: 5 }))).toEqual([
                'L1-1',
                'L1-2',
                'L2-6',
                'L2-7',
                'L3-11',
            ]);
        });

        it('gives the level the quiz starts at, and the ones nearest it, the first turns', () => {
            const list = byLevel([1, 1, 2, 2, 3, 3]);

            expect(promptsOf(build({ questionsGame: list, numRound: 2, initialLevel: 3 }))).toEqual(['L2-3', 'L3-5']);
            expect(promptsOf(build({ questionsGame: list, numRound: 2, initialLevel: '1' }))).toEqual(['L1-1', 'L2-3']);
        });

        it('keeps taking from the levels that still have questions once the others run out', () => {
            const list = byLevel([1, 2, 2, 2, 2]);

            expect(promptsOf(build({ questionsGame: list, numRound: 4 }))).toEqual(['L1-1', 'L2-2', 'L2-3', 'L2-4']);
        });

        it('counts a question with no level as the runtime does, at the medium one', () => {
            const list = [...byLevel([1, 3]), question({ difficulty: undefined, question: 'Sin nivel' })];

            expect(promptsOf(build({ questionsGame: list, numRound: 1 }))).toEqual(['Sin nivel']);
        });

        it('shares out only the questions paper can carry', () => {
            const list = [question({ question: '', text: '' }), ...byLevel([2, 2])];

            expect(promptsOf(build({ questionsGame: list, numRound: 2 }))).toEqual(['L2-1', 'L2-2']);
        });

        it('prints every question when the count is missing, too large, or not a whole number of at least one', () => {
            const list = byLevel([1, 2, 3]);

            for (const numRound of [undefined, 3, 10, 0, 0.5, -5, '', 'invalid']) {
                expect(build({ questionsGame: list, numRound })?.items).toHaveLength(3);
            }
        });
    });

    describe('a question with options to tick', () => {
        it('offers them with a box each', () => {
            const [item] = build()!.items;

            expect(item.answer).toMatchObject({ marker: 'box' });
            expect(labelsOf(item)).toEqual(['Mitocondria', 'Núcleo', 'Ribosoma', 'Vacuola']);
        });

        it('offers only as many as the activity puts in play', () => {
            // The slots past `numberOptions` hold whatever the author last typed there.
            expect(labelsOf(build({ questionsGame: [question({ numberOptions: 2 })] })!.items[0])).toEqual([
                'Mitocondria',
                'Núcleo',
            ]);
        });

        it('never prints which of them are right', () => {
            expect(JSON.stringify(build())).not.toContain('solutionMulti');
        });

        it('keeps them in stored order, the activity asking nothing about it', () => {
            expect(labelsOf(build()!.items[0])).toEqual(['Mitocondria', 'Núcleo', 'Ribosoma', 'Vacuola']);
        });
    });

    describe('a question to put in order', () => {
        const sorted = () =>
            question({
                typeSelect: 1,
                numberOptions: 4,
                question: 'Ordena del más sencillo al más complejo',
                options: [
                    { text: 'Célula' },
                    { text: 'Tejido' },
                    { text: 'Órgano' },
                    { text: 'Aparato' },
                    { text: 'Borrador' },
                    { text: '' },
                ],
                solutionOrder: [1, 2, 3, 4],
            });

        /** The options in play, in the right order: the answer. */
        const stored = ['Célula', 'Tejido', 'Órgano', 'Aparato'];

        it('gives each one a line to write its position on', () => {
            expect(build({ questionsGame: [sorted()] })!.items[0].answer).toMatchObject({ marker: 'line' });
        });

        it('shuffles them, the stored order being the answer', () => {
            const labels = labelsOf(build({ questionsGame: [sorted()] })!.items[0]);

            expect([...labels].sort()).toEqual([...stored].sort());
            expect(labels).not.toEqual(stored);
        });

        it('prints the stored order without retrying when the first shuffle preserves it', () => {
            // The first Fisher-Yates pass keeps every option in place. A retry would move them (#2911).
            const drawsPerShuffle = stored.length - 1;
            let draws = 0;
            const random = () => (draws++ < drawsPerShuffle ? 0.9 : 0);
            const labels = labelsOf(build({ questionsGame: [sorted()] }, { random })!.items[0]);

            expect(labels).toEqual(stored);
            expect(draws).toBe(drawsPerShuffle);
        });

        it('never prints the order itself', () => {
            expect(JSON.stringify(build({ questionsGame: [sorted()] }))).not.toContain('solutionOrder');
        });
    });

    describe('a question answered with a word', () => {
        const word = (overrides: Record<string, unknown> = {}) =>
            question({
                typeSelect: 2,
                // The word is in `question` and the definition in `solutionWord`: the runtime says so.
                question: 'Pasa dos veces',
                options: [],
                solutionWord: 'Doble circulación',
                percentageShow: 0,
                ...overrides,
            });

        it('leaves one box per character, grouped by word', () => {
            const answer = build({ questionsGame: [word()] })!.items[0].answer;
            if (answer?.kind !== 'characterBoxes') throw new Error('Expected boxes');

            expect(answer.groups).toHaveLength(3);
            expect(answer.groups.map(group => group.length)).toEqual([4, 3, 5]);
        });

        it('gives away the share of letters the activity asks for', () => {
            const answer = build({ questionsGame: [word({ percentageShow: 100 })] })!.items[0].answer;
            if (answer?.kind !== 'characterBoxes') throw new Error('Expected boxes');

            expect(answer.groups.flat().every(box => box !== null)).toBe(true);
        });

        it('gives none of it away when the activity gives none', () => {
            const answer = build({ questionsGame: [word()] })!.items[0].answer;
            if (answer?.kind !== 'characterBoxes') throw new Error('Expected boxes');

            expect(answer.groups.flat().every(box => box === null)).toBe(true);
        });

        it('asks the definition and answers with the word, not the other way round', () => {
            // The runtime is explicit: `question` is the word the learner types and
            // `solutionWord` the definition above the input. Reversed, the sheet would print the
            // answer as the question and ask the student to write out the definition.
            const [item] = build({ questionsGame: [word({ percentageShow: 100 })] })!.items;
            const answer = item.answer;
            if (answer?.kind !== 'characterBoxes') throw new Error('Expected boxes');

            expect(item.prompt).toBe('Doble circulación');
            // The default ignores case, so revealed letters are capitalized.
            expect(answer.groups.flat().join('')).toBe('PASADOSVECES');
        });

        it.each([true, false])('honours caseSensitive=%s for revealed letters', caseSensitive => {
            const [item] = build(
                { caseSensitive, questionsGame: [word({ question: 'pH', percentageShow: 50 })] },
                { random: () => 0 },
            )!.items;

            expect(item.answer).toEqual({ kind: 'characterBoxes', groups: [[caseSensitive ? 'p' : 'P', null]] });
        });

        it('leaves out a question with no word to write', () => {
            const omissions: UnsupportedActivity['reason'][] = [];
            const activity = AdaptativeQuizWorksheetAdapter.build('', {
                properties: properties({ questionsGame: [word({ question: '' })] }),
                onOmission: (reason: UnsupportedActivity['reason']) => omissions.push(reason),
            });

            expect(activity).toBeNull();
            expect(omissions).toEqual(['invalid-data']);
        });
    });

    describe('a project saved the old way', () => {
        it('reads questions when questionsGame is absent or malformed', () => {
            for (const questionsGame of [undefined, null, {}]) {
                const activity = build({
                    questionsGame,
                    questions: [question({ question: 'Legacy question', options: ['Yes', 'No'], numberOptions: 2 })],
                });

                expect(activity?.items).toHaveLength(1);
                expect(activity?.items[0].prompt).toBe('Legacy question');
                expect(labelsOf(activity!.items[0])).toEqual(['Yes', 'No']);
            }
        });

        it('prefers questionsGame, including an explicitly empty list', () => {
            const legacy = [question({ question: 'Stale question' })];
            expect(build({ questions: legacy })?.items[0].prompt).toBe('¿Qué orgánulo guarda el material genético?');
            expect(build({ questionsGame: [], questions: legacy })).toBeNull();
        });

        it('keeps its question text under another name, and it is still read', () => {
            const [item] = build({
                questionsGame: [question({ question: undefined, text: 'Del campo antiguo' })],
            })!.items;

            expect(item.prompt).toBe('Del campo antiguo');
        });

        it('stores its options as plain strings, and they are still offered', () => {
            const [item] = build({
                questionsGame: [question({ numberOptions: 3, options: ['Uno', 'Dos', 'Tres', 'Borrador'] })],
            })!.items;

            expect(labelsOf(item)).toEqual(['Uno', 'Dos', 'Tres']);
        });
    });

    describe('a question carrying a picture', () => {
        it('prints it beside the words', () => {
            const [item] = build({
                questionsGame: [question({ type: 1, url: 'asset://abc', alt: 'Una célula', author: 'CEDEC' })],
            })!.items;

            expect(item.media).toEqual({ kind: 'image', src: 'asset://abc', alt: 'Una célula', author: 'CEDEC' });
        });

        it('prints none when the question carries none', () => {
            expect(build()!.items[0].media).toBeUndefined();
            expect(build({ questionsGame: [question({ type: 1, url: '' })] })!.items[0].media).toBeUndefined();
        });
    });

    it('prints option text literally, the activity treating it as text', () => {
        const [item] = build({
            questionsGame: [
                question({ numberOptions: 2, options: [{ text: 'A<B' }, { text: '<img src=x onerror=1>' }] }),
            ],
        })!.items;

        expect(labelsOf(item)).toEqual(['A&lt;B', '&lt;img src=x onerror=1&gt;']);
    });

    it.each([0, 1, 2])('preserves literal text in the prompt of question type %s', typeSelect => {
        const text = 'Is A<B & C>D? <script>alert(1)</script>';
        const [item] = build({
            questionsGame: [question({ typeSelect, question: typeSelect === 2 ? 'Yes' : text, solutionWord: text })],
        })!.items;

        expect(item.prompt).toBe('Is A&lt;B &amp; C&gt;D? &lt;script&gt;alert(1)&lt;/script&gt;');
    });

    describe('instructions and closing text', () => {
        it('reads both from the properties', () => {
            const activity = build({
                eXeFormInstructions: '<p>Elige la respuesta correcta</p>',
                eXeIdeviceTextAfter: '<p>Corrige con tu profesor</p>',
            });

            expect(activity?.instructions).toBe('<p>Elige la respuesta correcta</p>');
            expect(activity?.textAfter).toBe('<p>Corrige con tu profesor</p>');
        });
    });

    describe('what cannot be printed', () => {
        it('skips a component with no properties at all', () => {
            expect(AdaptativeQuizWorksheetAdapter.build('', {})).toBeNull();
        });

        it('skips a quiz with no questions in it', () => {
            expect(build({ questionsGame: [] })).toBeNull();
        });

        it('leaves out a question with nothing to ask or nothing to answer', () => {
            const omissions: UnsupportedActivity['reason'][] = [];
            const activity = AdaptativeQuizWorksheetAdapter.build('', {
                properties: properties({
                    questionsGame: [question(), question({ question: '   ' }), question({ options: [] })],
                }),
                random: () => 0.42,
                onOmission: (reason: UnsupportedActivity['reason']) => omissions.push(reason),
            });

            expect(activity?.items).toHaveLength(1);
            expect(omissions).toEqual(['invalid-data', 'invalid-data']);
        });
    });
});
