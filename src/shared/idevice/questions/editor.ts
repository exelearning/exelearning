import type { Issue } from '../contract';
import type { EditionForm } from '../editor/form';
import { itemList } from '../editor/itemList';
import { format } from '../format';
import type { Question, QuestionData } from './data';

/** How one type of question is edited. The statement goes in the field `path.text`. */
export interface QuestionEditor<Q extends Question = Question> {
    data: QuestionData<Q>;
    render<T>(form: EditionForm<T>, question: Q, path: string): Node[];
    /** What stops learners from answering it. */
    validate(question: Q, path: string): Issue[];
}

/** The types an iDevice offers. New questions are of the first one. */
export type QuestionEditors = readonly [QuestionEditor, ...QuestionEditor[]];

function editorOf(editors: QuestionEditors, question: Question): QuestionEditor {
    const editor = editors.find(item => item.data.type === question.type);
    if (!editor) throw new Error(`No editor for this type of question: ${question.type}`);
    return editor;
}

const questionName = (position: number): string => format(_('Question %s'), position);

/** List of questions of any of the given types. */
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
        create: () => editors[0].data.create(),
        duplicate: question => editorOf(editors, question).data.duplicate(question),
        summary: question => question.text,
        renderItem: (question, itemPath) => editorOf(editors, question).render(form, question, itemPath),
        firstField: itemPath => `${itemPath}.text`,
    });

/** What is missing in a list of questions. */
export const validateQuestions = (questions: Question[], path: string, editors: QuestionEditors): Issue[] =>
    questions.length
        ? questions.flatMap((question, position) =>
              editorOf(editors, question)
                  .validate(question, `${path}.${question.id}`)
                  .map(issue => ({ ...issue, where: questionName(position + 1) })),
          )
        : [{ path, message: _('Add at least one question.') }];
