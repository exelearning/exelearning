import { type AiOrigin, aiOriginOf } from '../ai';
import type { Issue } from '../contract.types';
import { type AiKind, type AiSource, pendingAnswer } from '../editor/aiPanel';
import { confirmLoss } from '../editor/confirm';
import { button, h } from '../editor/dom';
import { checkboxField, selectField } from '../editor/fields';
import type { EditionForm } from '../editor/form';
import { icon } from '../editor/icons';
import { type ItemNote, itemList } from '../editor/itemList';
import { format } from '../format';
import { plainTextOf } from '../richText';
import type { Question, QuestionData } from './data';

/** How one type of question is edited. The statement goes in the field `path.text`. */
export interface QuestionEditor<Q extends Question = Question> {
    data: QuestionData<Q>;
    /** Name of the type, for the author. */
    name(): string;
    render<T>(form: EditionForm<T>, question: Q, path: string): Node[];
    /** What stops learners from answering it. */
    validate(question: Q, path: string): Issue[];
    /** How an AI assistant writes it. Without it, this type is not offered there. */
    ai?: Omit<AiKind<Q>, 'type' | 'name'> & {
        /** The same in two questions that say the same. See `AiSource`. */
        identity?(question: Q): string;
    };
}

/** The types an iDevice offers. The first question is of the first one; the next ones, like the last in the list. */
export type QuestionEditors = readonly [QuestionEditor, ...QuestionEditor[]];

function editorOf(editors: QuestionEditors, question: Question): QuestionEditor {
    const editor = editors.find(item => item.data.type === question.type);
    if (!editor) throw new Error(`No editor for this type of question: ${question.type}`);
    return editor;
}

const questionName = (position: number): string => format(_('Question %s'), position);

const changeType = (question: Question, { data }: QuestionEditor): Question => ({
    ...(data.from?.(question) ?? { ...data.create(), id: question.id, text: question.text }),
    ...aiOriginOf(question),
});

/** Field to choose the type of a question. */
function typeField<T>(
    form: EditionForm<T>,
    items: Question[],
    question: Question,
    path: string,
    editors: QuestionEditors,
): HTMLElement {
    const target = { type: question.type };
    return selectField(form, {
        target,
        key: 'type',
        path: `${path}.type`,
        label: _('Question type'),
        options: editors.map(editor => ({ value: editor.data.type, label: editor.name() })),
        onChange: () => {
            items[items.indexOf(question)] = changeType(question, editorOf(editors, { ...question, ...target }));
        },
    });
}

/** What a question says, to tell whether the author has written anything in it. */
const withoutIds = (question: Question): string =>
    JSON.stringify(question, (key, value) => (key === 'id' ? undefined : value));

/** Where the author says that a question of an AI assistant has been checked. Changing the question does not say it. */
function reviewField<T>(form: EditionForm<T>, question: Question, path: string): HTMLElement {
    const target = { reviewed: question.ai === 'reviewed' };
    return h(
        'div',
        { class: 'exe-kit-ai-review' },
        h('span', {}, icon('ai'), _('Generated with AI')),
        checkboxField(form, {
            target,
            key: 'reviewed',
            path: `${path}.reviewed`,
            label: _('Reviewed: I have checked that its content is correct'),
            rerender: true,
            onChange: reviewed => {
                question.ai = reviewed ? 'reviewed' : 'pending';
            },
        }),
    );
}

/** The origin is always seen in the list. What is still to be reviewed says more, and stands out. */
function aiNote({ ai }: Question): ItemNote | undefined {
    if (!ai) return undefined;
    return ai === 'pending'
        ? { text: _('AI, not reviewed'), pending: true }
        : { text: _('AI'), spoken: _('AI, reviewed') };
}

/** The same for all of them at once: it marks those still to be reviewed or, if there are none, takes the marks away. */
function reviewAll<T>(form: EditionForm<T>, items: Question[], path: string): Node[] {
    const generated = items.filter(question => question.ai);
    if (generated.length < 2) return [];
    const pending = generated.filter(question => question.ai === 'pending');
    const id = `${form.fieldId(path)}-review`;
    const mark = (questions: Question[], ai: AiOrigin, done: string) => {
        for (const question of questions) question.ai = ai;
        form.render();
        document.getElementById(id)?.focus();
        form.announce(format(done, questions.length));
    };
    if (!pending.length) {
        return [
            button({
                id,
                label: _('Mark all as not reviewed'),
                kind: 'quiet',
                onClick: () => mark(generated, 'pending', _('Marked as not reviewed: %s')),
            }),
        ];
    }
    const label = format(_('Mark all as reviewed (%s)'), pending.length);
    return [
        button({
            id,
            label,
            kind: 'quiet',
            onClick: () =>
                confirmLoss(label, _('Have you checked that the content of all these questions is correct?'), () =>
                    mark(pending, 'reviewed', _('Marked as reviewed: %s')),
                ),
        }),
    ];
}

/** What the author wants in the request about the hints. Few words: the request may travel in an address. */
const hintFields = (hints: string): string[] => {
    if (hints === 'all') return [_('"hint" is a clue that does not give the answer.')];
    if (hints === 'hard') {
        return [_('"hint" is a clue that does not give the answer. Write it only in the difficult questions.')];
    }
    return [];
};

/** Creating questions with AI, with the types that say how. */
function aiSource(path: string, editors: QuestionEditors): AiSource<Question> | undefined {
    const kinds = editors.flatMap(({ ai, data, name }): AiKind<Question>[] => {
        if (!ai) return [];
        return [
            {
                ...ai,
                type: data.type,
                name,
                // Assistants imitate the example: without hints, it has none.
                example: chosen => {
                    const { hint, ...rest } = ai.example();
                    return hint === undefined || chosen?.hints === 'none' ? rest : { ...rest, hint };
                },
                read: raw => ({ ...ai.read(raw), ai: 'pending' }),
            },
        ];
    });
    if (!kinds.length) return undefined;
    return {
        kinds,
        countLabel: _('Number of questions'),
        kindsLabel: _('Types of question'),
        addLabel: _('Add these questions'),
        ask: (count, topic) => format(_('Write %1 questions about this topic: %2'), count, topic),
        criteria: _('Clear questions, with one idea each, and wrong answers that sound possible.'),
        choices: [
            {
                key: 'hints',
                label: _('Hints'),
                options: [
                    { value: 'none', label: _('None') },
                    { value: 'hard', label: _('Only in the difficult questions') },
                    { value: 'all', label: _('In all the questions') },
                ],
            },
        ],
        fields: chosen => [
            _('"text" is the question. In "options", "correct" says whether each answer is right.'),
            _('Change the position of the right answers from one question to another.'),
            _('"feedbackRight" says briefly why the answer is right.'),
            _('"feedbackWrong" is read before trying again: it must not give clues about the answer.'),
            ...hintFields(chosen.hints),
        ],
        identity: question => editorOf(editors, question).ai?.identity?.(question) ?? '',
        isAccepted: question => question.ai !== 'pending',
        missing: questions => validateQuestions(questions, path, editors),
    };
}

/** List of questions of any of the given types. With more than one, the author chooses the type in each question. */
export const questionList = <T>(
    form: EditionForm<T>,
    items: Question[],
    path: string,
    editors: QuestionEditors,
): Node[] =>
    itemList(form, {
        items,
        path,
        itemName: questionName,
        addLabel: _('Add question'),
        deleteQuestion: _("Are you sure you want to delete this question? This can't be undone."),
        isBlank: question => withoutIds(question) === withoutIds(editorOf(editors, question).data.create()),
        create: () => (items.length ? editorOf(editors, items[items.length - 1]) : editors[0]).data.create(),
        duplicate: question => ({
            ...editorOf(editors, question).data.duplicate(question),
            ...aiOriginOf(question),
        }),
        summary: question => plainTextOf(question.text),
        aiNote,
        tools: reviewAll(form, items, path),
        renderItem: (question, itemPath) => [
            ...(question.ai ? [reviewField(form, question, itemPath)] : []),
            ...(editors.length > 1 ? [typeField(form, items, question, itemPath, editors)] : []),
            ...editorOf(editors, question).render(form, question, itemPath),
        ],
        firstField: itemPath => `${itemPath}.text`,
        ai: aiSource(path, editors),
    });

/** What is missing in a list of questions. */
export const validateQuestions = (questions: Question[], path: string, editors: QuestionEditors): Issue[] => [
    ...pendingAnswer(questions, path),
    ...(questions.length
        ? questions.flatMap((question, position) =>
              editorOf(editors, question)
                  .validate(question, `${path}.${question.id}`)
                  .map(issue => ({ ...issue, where: questionName(position + 1) })),
          )
        : [{ path, message: _('Add at least one question.') }]),
];
