import type { Issue } from '../contract.types';
import { type AiKind, AiSource, pendingAnswer } from '../editor/aiPanel';
import { selectField } from '../editor/fields';
import type { EditionForm } from '../editor/form';
import { itemList } from '../editor/itemList';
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

const changeType = (question: Question, { data }: QuestionEditor): Question =>
    data.from?.(question) ?? { ...data.create(), id: question.id, text: question.text };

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

/** Creating questions with AI, with the types that say how. */
function aiSource(path: string, editors: QuestionEditors): AiSource<Question> | undefined {
    const kinds = editors.flatMap(({ ai, data, name }) => (ai ? [{ ...ai, type: data.type, name }] : []));
    if (!kinds.length) return undefined;
    return {
        kinds,
        countLabel: _('Number of questions'),
        kindsLabel: _('Types of question'),
        addLabel: _('Add these questions'),
        ask: (count, topic) => format(_('Write %1 questions about this topic: %2'), count, topic),
        criteria: _('Clear questions, with one idea each, and wrong answers that sound possible.'),
        fields: () => [
            _('"text" is the question. In "options", "correct" says whether each answer is right.'),
            _('Change the position of the right answers from one question to another.'),
            _('"feedbackRight" and "feedbackWrong" are what learners read after answering, and "hint" is a clue.'),
        ],
        identity: question => editorOf(editors, question).ai?.identity?.(question) ?? '',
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
        duplicate: question => editorOf(editors, question).data.duplicate(question),
        summary: question => plainTextOf(question.text),
        renderItem: (question, itemPath) => [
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
