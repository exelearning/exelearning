import type { Question } from './data';

/** Texts of a question the learner reads, already in the language of the content. */
export interface QuestionTexts {
    right: string;
    wrong: string;
    hint: string;
    /** Asks for an answer when there is none. */
    choose: string;
    /** Next to what was right, when the learner asks for the answers. */
    solution: string;
}

export type QuestionResult = 'right' | 'wrong' | 'unanswered';

/** A question already in the page, whatever its type. */
export interface ActiveQuestion {
    readonly element: HTMLElement;
    /**
     * Correct the answer, show the result and close the question. Without an answer, ask for one, or, if `final`,
     * correct it as it is.
     */
    check(final?: boolean): QuestionResult;
    reset(): void;
    focusAnswer(): void;
    focusResult(): void;
    /** Point out what was right, without changing what the learner answered. `reset` takes it away. */
    showSolution(): void;
    /** Focus what `showSolution` pointed out. */
    focusSolution(): void;
    /** Only in types with options whose order does not matter. */
    shuffleOptions?(shuffle: (elements: Element[]) => Element[]): void;
}

/** How one type of question is shown and answered in the export. */
export interface QuestionRuntime<Q extends Question = Question> {
    type: Q['type'];
    /**
     * Markup of the question, with every author text escaped, in an element with its id in `data-question`. `actions`
     * is the markup of the buttons, and goes at the end. `notice`, if any, goes right after the statement.
     */
    render(question: Q, texts: QuestionTexts, actions: string, notice?: string): string;
    /** Bring that markup to life. `signal` aborts when the activity leaves the page (see `RuntimeDefinition.mount`). */
    mount(
        element: HTMLElement,
        question: Q,
        texts: QuestionTexts,
        instanceId: string,
        signal: AbortSignal,
    ): ActiveQuestion;
}

function runtimeOf(types: readonly QuestionRuntime[], question: Question): QuestionRuntime {
    const type = types.find(item => item.type === question.type);
    if (!type) throw new Error(`This type of question cannot be shown: ${question.type}`);
    return type;
}

/** Markup of a list of questions of any of the given types. `noticeOf` gives what is said about each one. */
export const renderQuestions = (
    types: readonly QuestionRuntime[],
    questions: Question[],
    texts: QuestionTexts,
    actions: string,
    noticeOf: (question: Question) => string = () => '',
): string =>
    questions
        .map(question => runtimeOf(types, question).render(question, texts, actions, noticeOf(question)))
        .join('\n');

/** Start the questions drawn by `renderQuestions` inside `list`. */
export function mountQuestions(
    types: readonly QuestionRuntime[],
    list: Element,
    questions: Question[],
    texts: QuestionTexts,
    instanceId: string,
    signal: AbortSignal,
): ActiveQuestion[] {
    const elements = [...list.querySelectorAll<HTMLElement>('[data-question]')];
    return questions.flatMap(question => {
        const element = elements.find(item => item.dataset.question === question.id);
        return element ? [runtimeOf(types, question).mount(element, question, texts, instanceId, signal)] : [];
    });
}
