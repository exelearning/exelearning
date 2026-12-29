/**
 * On import, a Form (`form`) whose questions are all of selection becomes a Form builder. The importer has already
 * turned the Multichoice and Multiselect of eXeLearning 2.9 into that Form, so this covers them too.
 *
 * To remove it: this file, its spec and its calls in `ElpxImporter.ts`.
 */
import { asArray, asString, isRecord } from '../../shared/idevice/data';
import { gradingTextDefinitions } from '../../shared/idevice/editor/grading';
import { MIN_OPTIONS } from '../../shared/idevice/questions/choice/data';
import { isBlank, type RichText, richTextFrom } from '../../shared/idevice/richText';
import { escapeHtml } from '../../shared/idevice/runtime/html';
import type { TextKey } from './data';
import { formBuilderForStorage, validateFormBuilder } from './editor';
import { formBuilderRuntime } from './runtime';

const isTextOrMissing = (value: unknown): boolean => value === undefined || value === null || typeof value === 'string';

const isOption = (raw: unknown): boolean =>
    Array.isArray(raw) && typeof raw[0] === 'boolean' && typeof raw[1] === 'string' && isTextOrMissing(raw[2]);

/** Whether everything in a question is something this file knows how to read. */
function isKnownQuestion(raw: unknown): raw is Record<string, unknown> {
    if (!isRecord(raw) || raw.activityType !== 'selection' || typeof raw.baseText !== 'string') return false;
    const options = asArray(raw.answers);
    const right = options.filter(option => asArray(option)[0] === true).length;
    return (
        options.length >= MIN_OPTIONS &&
        options.every(isOption) &&
        (raw.selectionType === 'multiple' || (raw.selectionType === 'single' && right === 1)) &&
        [raw.feedbackRight, raw.feedbackWrong, raw.feedback, raw.suggestion, raw.hint].every(isTextOrMissing) &&
        // Only one place for both.
        (isBlankHtml(raw.suggestion) || isBlankHtml(raw.hint))
    );
}

/** Texts of the Form that the learner reads, as the Form writes them, and the ones that say the same here. */
const formTexts = (): { key: string; written: string; same: TextKey[]; onlyIn?: string }[] => [
    // Those of the shared grading code are the same in both, but for the first, whose text is not.
    ...gradingTextDefinitions(c_('Form'))
        .filter(({ key }) => key !== 'msgYouScore')
        .map(({ key, default: written }) => ({ key, written, same: [key] })),
    { key: 'msgCheck', written: c_('Check'), same: ['check'] },
    { key: 'msgOk', written: c_('Correct'), same: ['right'] },
    { key: 'msgKO', written: c_('Incorrect'), same: ['wrong'] },
    { key: 'msgReset', written: c_('Reset'), same: ['retry'] },
    { key: 'msgShowAnswers', written: c_('Show answers'), same: ['showAnswers'] },
    { key: 'msgSuggestion', written: c_('Suggestion'), same: ['hint'] },
    { key: 'msgPrevious', written: c_('Previous'), same: ['previous'] },
    { key: 'msgNext', written: c_('Next'), same: ['next'] },
    { key: 'msgPlayStart', written: c_('Click here to start'), same: ['start'] },
    { key: 'msgTime', written: c_('Time per question'), same: ['timeLeft'] },
    { key: 'msgYouScore', written: c_('You scores is'), same: ['score', 'msgYouScore'] },
    { key: 'msgTestResultPass', written: c_('Congratulations! You passed the test'), same: ['passed'] },
    { key: 'msgTestResultNotPass', written: c_('Sorry. You failed the test'), same: ['notPassed'] },
    // No place for them in the Form builder. They are only seen in the questions of their type.
    {
        key: 'msgSingleSelectionHelp',
        written: c_('Multiple choice with only one correct answer'),
        same: [],
        onlyIn: 'single',
    },
    {
        key: 'msgMultipleSelectionHelp',
        written: c_('Multiple choice with multiple corrects answers'),
        same: [],
        onlyIn: 'multiple',
    },
];

/** The texts the author changed, or null if any of them has no place here. The Form stores all of them. */
function readTexts(raw: unknown, selectionTypes: unknown[]): Partial<Record<TextKey, string>> | null {
    const stored = isRecord(raw) ? raw : {};
    const texts: Partial<Record<TextKey, string>> = {};
    for (const { key, written, same, onlyIn } of formTexts()) {
        const text = asString(stored[key]).trim();
        if (!text || text === written || (onlyIn && !selectionTypes.includes(onlyIn))) continue;
        if (!same.length) return null;
        for (const name of same) texts[name] = text;
    }
    return texts;
}

/** Text of the button that saves the score: the learner sees the one of the custom texts, if the author changed it. */
function readSaveText(raw: Record<string, unknown>, older: unknown): unknown {
    const own = isRecord(raw.msgs) ? asString(raw.msgs.msgSaveScore).trim() : '';
    return own && own !== c_('Save score') ? own : (raw.textButtonScorm ?? older);
}

const isBlankHtml = (raw: unknown): boolean => isBlank({ format: 'html', value: asString(raw) });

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
        // The one of the Form or the one of 2.9. The Form shows its own as HTML, although it is written as text.
        hint: richTextFrom(asString(isBlankHtml(raw.suggestion) ? raw.hint : raw.suggestion)),
        ...(raw.selectionType === 'multiple'
            ? { type: 'multiple-choice', correctOptionIds: right.map(option => option.id) }
            : { type: 'single-choice', correctOptionId: right[0]?.id }),
    };
}

/**
 * Data of the Form as data of the Form builder, or null if anything would be lost: something the Form builder cannot
 * do, something that is not recognized or a question that is not complete.
 */
export function fromForm(raw: Record<string, unknown>) {
    const questions = asArray(raw.questionsData);
    if (!questions.every(isKnownQuestion) || !isBlankHtml(raw.eXeIdeviceTextAfter)) return null;
    const texts = readTexts(
        raw.msgs,
        questions.map(question => question.selectionType),
    );
    if (!texts) return null;
    const scorm = isRecord(raw.exportScorm) ? raw.exportScorm : {};
    const data = formBuilderForStorage({
        // The grading keys are the same in both.
        ...raw,
        isScorm: raw.isScorm ?? (scorm.saveScore ? 1 : 0),
        textButtonScorm: readSaveText(raw, scorm.buttonTextSave),
        version: 1,
        instructions: richTextFrom(asString(raw.eXeFormInstructions)),
        questions: questions.map(readQuestion),
        texts,
        // The Form corrects everything at once and lets the learner start again.
        behaviour: {
            feedback: 'end',
            retry: true,
            // On unless the author turned it off, as in the Form.
            showAnswers: raw.addBtnAnswers !== false,
            // The Form always says it.
            passMessage: true,
            shuffleQuestions: raw.questionsRandom === true,
            percentageQuestions: raw.percentageQuestions,
            oneByOne: raw.showSlider === true,
            timeLimit: raw.time,
        },
    });
    return validateFormBuilder(data).length ? null : data;
}

/**
 * Load the texts for learners in the language of the project that is going to be imported, which are the ones its Forms
 * have: the application does it when that language changes, which is after the conversion. If the project is added to
 * the open one, load those of the open one again later. If they cannot be loaded, the import goes on all the same.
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
