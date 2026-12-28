/**
 * On import, a Form (`form`) whose questions are all of selection becomes a Form builder. The importer has already
 * turned the Multichoice and Multiselect of eXeLearning 2.9 into that Form, so this covers them too.
 *
 * To remove it: this file, its spec and its calls in `ElpxImporter.ts`.
 */
import { asArray, asString, isRecord } from '../../shared/idevice/data';
import { plainTextOf, type RichText, richTextFrom } from '../../shared/idevice/richText';
import { escapeHtml } from '../../shared/idevice/runtime/html';
import { formBuilderForStorage } from './editor';
import { formBuilderRuntime } from './runtime';

/** An option of the Form: whether it is right, its text and, only from 2.9, its feedback as HTML. */
const readOption = (raw: unknown, position: number) => {
    const [right, text, feedback] = asArray(raw);
    return { id: `o${position + 1}`, right: right === true, text: asString(text), feedback: asString(feedback) };
};
type Option = ReturnType<typeof readOption>;

/**
 * The feedback of the options in one text. With more than one option, each feedback goes after the option it is about:
 * the learner may have chosen another.
 */
function joinFeedback(options: Option[]): string {
    if (options.length === 1) return options[0].feedback;
    return options
        .filter(option => option.feedback.trim())
        .map(option => `<p><strong>${escapeHtml(option.text)}</strong></p>${option.feedback}`)
        .join('');
}

function readQuestion(raw: Record<string, unknown>) {
    const options = asArray(raw.answers).map(readOption);
    const right = options.filter(option => option.right);
    const feedback = (own: unknown, of: Option[]): RichText => richTextFrom(asString(own) || joinFeedback(of));
    return {
        id: raw.id,
        text: richTextFrom(asString(raw.baseText)),
        options: options.map(({ id, text }) => ({ id, text })),
        feedbackRight: feedback(raw.feedbackRight || raw.feedback, right),
        feedbackWrong: feedback(
            raw.feedbackWrong,
            options.filter(option => !option.right),
        ),
        // The Form stores it as text; 2.9, as HTML.
        hint: asString(raw.suggestion) || plainTextOf({ format: 'html', value: asString(raw.hint) }),
        ...(raw.selectionType === 'multiple'
            ? { type: 'multiple-choice', correctOptionIds: right.map(option => option.id) }
            : { type: 'single-choice', correctOptionId: right[0]?.id }),
    };
}

/** Data of the Form as data of the Form builder, or null if it has something the Form builder cannot do yet. */
export function fromForm(raw: Record<string, unknown>) {
    const questions = asArray(raw.questionsData).filter(isRecord);
    const fits =
        questions.length > 0 &&
        questions.every(question => question.activityType === 'selection') &&
        !(Number(raw.time) > 0) &&
        !asString(raw.eXeIdeviceTextAfter).trim();
    if (!fits) return null;
    const scorm = isRecord(raw.exportScorm) ? raw.exportScorm : {};
    return formBuilderForStorage({
        // The grading keys are the same in both.
        ...raw,
        isScorm: raw.isScorm ?? (scorm.saveScore ? 1 : 0),
        textButtonScorm: raw.textButtonScorm ?? scorm.buttonTextSave,
        version: 1,
        instructions: richTextFrom(asString(raw.eXeFormInstructions)),
        questions: questions.map(readQuestion),
        // The Form corrects everything at once and lets the learner start again.
        behaviour: {
            feedback: 'end',
            retry: true,
            // On unless the author turned it off, as in the Form.
            showAnswers: raw.addBtnAnswers !== false,
            shuffleQuestions: raw.questionsRandom === true,
            percentageQuestions: raw.percentageQuestions,
            oneByOne: raw.showSlider === true,
        },
    });
}

/**
 * Load the texts for learners in the language of the project before it replaces the open one: the application does it
 * when that language changes, which is after the conversion. If they cannot be loaded, the project opens all the same.
 */
export async function loadTextsOfProject(language: string | undefined): Promise<void> {
    const { eXeLearning } = globalThis as unknown as {
        eXeLearning?: { app?: { locale?: { loadContentTranslationsStrings?(language: string): Promise<void> } } };
    };
    if (!language) return;
    try {
        await eXeLearning?.app?.locale?.loadContentTranslationsStrings?.(language);
    } catch (error) {
        console.error(error);
    }
}

interface ImportedComponent {
    id: string;
    ideviceType: string;
    type: string;
    htmlView: string;
    properties: unknown;
}

/** The component as a Form builder, or as it came. */
export function importForm<C extends ImportedComponent>(component: C): C {
    // Without the application there are no texts in the language of the content: on a server it stays a Form.
    if (component.ideviceType !== 'form' || !isRecord(component.properties) || typeof c_ !== 'function') {
        return component;
    }
    const data = fromForm(component.properties);
    if (!data) return component;
    const properties = { ...data, ideviceId: component.id };
    return {
        ...component,
        ideviceType: 'form-builder',
        type: 'form-builder',
        properties,
        htmlView: formBuilderRuntime().renderView(properties, null, '{content}') || '',
    };
}
