import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.fixture';
import {
    addIdevice,
    editIdevice,
    gotoWorkarea,
    reloadPage,
    saveIdevice,
    saveProject,
    selectFirstPage,
    waitForAppReady,
    waitForPreviewContent,
} from '../../helpers/workarea-helpers';

// An image whose handler would run if the imported text reached the page as markup. It writes
// to top, so a run inside TinyMCE's frame is seen too.
const probe = '/imported-text-probe.png';
const image = `<img src="${probe}" onerror="top.ranImportedHtml = true">`;
const asEntities = image.replace(/</g, '&lt;').replace(/>/g, '&gt;');
// The same image without quotation marks, which JSON written into the page would escape.
const unquotedImage = `<img src=${probe} onerror=top.ranImportedHtml=true>`;

const quiz = (question: string) => `<?xml version="1.0" encoding="UTF-8"?>
<quiz>
${question}
</quiz>`;
const shortAnswer = (question: string, answer: string) =>
    quiz(`  <question type="shortanswer">
    <questiontext format="html"><text><![CDATA[${question}]]></text></questiontext>
    <answer fraction="100"><text><![CDATA[${answer}]]></text></answer>
  </question>`);
const multiChoice = (question: string, answers: string[]) =>
    quiz(`  <question type="multichoice">
    <questiontext format="html"><text><![CDATA[${question}]]></text></questiontext>
${answers.map((answer, i) => `    <answer fraction="${i ? 0 : 100}"><text><![CDATA[${answer}]]></text></answer>`).join('\n')}
  </question>`);
const trueFalse = (question: string) =>
    quiz(`  <question type="truefalse">
    <questiontext format="html"><text><![CDATA[${question}]]></text></questiontext>
    <answer fraction="100"><text>true</text></answer>
    <answer fraction="0"><text>false</text></answer>
  </question>`);

interface ImportCase {
    device: string;
    source: string;
    file?: { name: string; mimeType: string; body: string };
    /** The file input of the import, when it is not the shared one. */
    input?: string;
    /** Text pasted into Create with AI, instead of a file. */
    ai?: string;
    /** Waits until the import is done, on something the imported markup cannot break. */
    imported: (page: Page) => Promise<void>;
    /** What the author does next with the imported content, before checking that nothing ran. */
    after?: (page: Page) => Promise<void>;
    /** Checks what the iDevice kept, once it is known that nothing ran. */
    kept?: (page: Page) => Promise<void>;
}

/** Text of the TinyMCE editors (one, or all of them), read through their API. */
const editorTexts = (page: Page, id?: string, format = 'text'): Promise<string[]> =>
    page.evaluate(
        ({ id, format }) => {
            const tinymce = (window as any).tinymce;
            const editors = id ? [tinymce.get(id)] : tinymce.get();
            return editors.filter(Boolean).map((editor: any) => editor.getContent({ format }) as string);
        },
        { id, format },
    );
const editorShows = (text: string, id?: string) => async (page: Page) => {
    await expect.poll(async () => (await editorTexts(page, id)).some(content => content.includes(text))).toBe(true);
};
// form: opens the imported question for editing, which loads it into TinyMCE.
const editQuestion = async (page: Page) => {
    await page.locator('#formPreview .QuestionLabel_edit').first().click();
    await editorShows('Is the sky blue?')(page);
};
const editorShowsImageAsText = async (page: Page) => {
    expect((await editorTexts(page)).join('\n')).toContain(image);
};
const importFile = async (page: Page, input: string, file: { name: string; mimeType: string; body: string }) => {
    // Import reads the file once its change handler is wired, which a loaded runner can delay.
    await page.waitForFunction(
        selector => {
            const element = document.querySelector(selector);
            return !!element && !!(window as any).jQuery?._data(element, 'events')?.change;
        },
        input,
        { timeout: 30000 },
    );
    await page.locator(input).setInputFiles({
        name: file.name,
        mimeType: file.mimeType,
        buffer: Buffer.from(file.body),
    });
};
// Games show the imported text as HTML once the iDevice is saved and the game started.
// Pastes generated questions into Create with AI and adds them, as the author does.
const pasteIntoCreateWithAI = async (page: Page, text: string) => {
    await page
        .locator('#node-content .exe-form-tabs a')
        .filter({ hasText: /^\s*(AI|IA)\s*$/ })
        .first()
        .click();
    await page.locator('#eXeETabQuestions').click();
    await page.locator('#eXeEQuestionsArea').fill(text);
    await page.locator('#eXeESaveButton').click();
};
// Create with AI confirms the added questions in an alert that blocks the editor until accepted.
const acceptAddedAlert = async (page: Page) => {
    await page
        .getByRole('dialog')
        .filter({ hasText: 'The questions have been added successfully' })
        .getByRole('button', { name: 'Accept' })
        .click();
};
// Games without a start button show at once.
const savedAndStarted = (start?: string) => async (page: Page) => {
    // Saving reads the form's TinyMCE editors, which a loaded runner can still be rendering.
    await page.waitForFunction(() => ((window as any).tinymce?.get() ?? []).every((editor: any) => editor.initialized));
    const id = await page.locator('#node-content .idevice_node').first().getAttribute('id');
    await saveIdevice(page, id as string);
    if (start) await page.locator(start).click();
};
// What the game shows keeps the formatting of the text file, but not the handler.
const shownSanitized = (selector: string, formatting: string) => async (page: Page) => {
    await expect(page.locator(selector)).toContainText(/\S/);
    const html = await page.locator(selector).innerHTML();
    expect(html).toContain(formatting);
    expect(html).not.toContain('onerror');
};
// trueorfalse: the fields are rich text, so the formatting stays and only the handler goes.
const tofFields = ['tofEQuestionEditor', 'tofEFeedBackEditor', 'tofESuggestionEditor'];
const tofSanitized = async (page: Page) => {
    expect((await editorTexts(page, 'tofEQuestionEditor', 'html')).join('')).toMatch(/<(b|strong)>blue<\/\1>/);
    for (const id of tofFields) {
        expect((await editorTexts(page, id, 'html')).join('')).not.toContain('onerror');
    }
};

const cardShown = (input: string, text: RegExp) => async (page: Page) => {
    await expect(page.locator(input)).toHaveValue(text);
};
const questionShown = async (page: Page) => {
    await expect(page.locator('#formPreview')).toContainText('Is the sky blue?');
};
// Markup written as entities is text, and is shown as written where the iDevice renders HTML.
const shownAsWritten = (preview: string, text: string) => async (page: Page) => {
    await expect(page.locator(preview)).toContainText(text);
};

const cases: ImportCase[] = [];
for (const [device, input, preview] of [
    ['relate', '#rclEText', '#rclETextDiv'],
    ['flipcards', '#flipcardsEText', '#flipcardsETextDiv'],
]) {
    cases.push(
        {
            device,
            source: 'a Moodle answer whose image is written as entities',
            file: {
                name: 'cards.xml',
                mimeType: 'text/xml',
                body: shortAnswer('Capital of France?', `Paris ${asEntities}`),
            },
            imported: cardShown(input, /Paris/),
            kept: shownAsWritten(preview, `Paris ${image}`),
        },
        {
            device,
            source: 'a text file with a %-encoded image and an image tag',
            file: {
                name: 'cards.txt',
                mimeType: 'text/plain',
                body: `Capital ${encodeURIComponent(image)}#Paris ${image}`,
            },
            imported: cardShown(input, /Capital/),
        },
    );
}
cases.push(
    {
        device: 'form',
        source: 'a text file with an image tag',
        file: { name: 'questions.txt', mimeType: 'text/plain', body: `1#Is the sky blue?${image}` },
        imported: questionShown,
    },
    {
        device: 'form',
        source: 'a Moodle question whose image is written as entities',
        file: { name: 'questions.xml', mimeType: 'text/xml', body: trueFalse(`Is the sky blue? ${asEntities}`) },
        imported: questionShown,
        kept: shownAsWritten('#formPreview', `Is the sky blue? ${image}`),
    },
    {
        device: 'form',
        source: 'Moodle answers written as entities',
        file: {
            name: 'questions.xml',
            mimeType: 'text/xml',
            body: multiChoice('Is the sky blue?', ['&lt;p&gt;', `Paris ${asEntities}`]),
        },
        imported: questionShown,
        // The answers are plain text, shown as written, as main shows them.
        kept: async page => {
            await expect(page.locator('#formPreview .selection-buttons-container label')).toHaveText([
                '<p>',
                `Paris ${image}`,
            ]);
        },
    },
    {
        device: 'form',
        source: 'a Moodle true/false question written as entities, and edits it,',
        file: { name: 'questions.xml', mimeType: 'text/xml', body: trueFalse(`Is the sky blue? ${asEntities}`) },
        imported: questionShown,
        after: editQuestion,
        kept: editorShowsImageAsText,
    },
    {
        device: 'form',
        source: 'a Moodle multiple-choice question written as entities, and edits it,',
        file: {
            name: 'questions.xml',
            mimeType: 'text/xml',
            body: multiChoice(`Is the sky blue? ${asEntities}`, ['Yes', 'No']),
        },
        imported: questionShown,
        after: editQuestion,
        kept: editorShowsImageAsText,
    },
    {
        device: 'trueorfalse',
        source: 'a Moodle question with an image tag',
        file: {
            name: 'questions.xml',
            mimeType: 'text/xml',
            body: trueFalse(`<p>Is the sky <b>blue</b>?${image}</p>`),
        },
        imported: editorShows('Is the sky blue?', 'tofEQuestionEditor'),
        kept: tofSanitized,
    },
    {
        device: 'trueorfalse',
        source: 'a text file with image tags in every field',
        file: {
            name: 'questions.txt',
            mimeType: 'text/plain',
            body: `Is the sky <b>blue</b>?${image}#1#A hint${image}#Yes${image}`,
        },
        imported: editorShows('Is the sky blue?', 'tofEQuestionEditor'),
        kept: tofSanitized,
    },
    {
        device: 'quick-questions',
        source: 'a text file with image tags, saves it and starts the game,',
        file: {
            name: 'questions.txt',
            mimeType: 'text/plain',
            body: `0#Is H<sub>2</sub>O water?${image}#Yes${image}#No`,
        },
        imported: async page => {
            await expect(page.locator('#quextEQuestion')).toHaveValue(/Is H<sub>2<\/sub>O water\?/);
        },
        after: savedAndStarted('#quextStartGame-0'),
        kept: shownSanitized('#quextQuestion-0', '<sub>2</sub>'),
    },
    {
        device: 'quick-questions',
        source: 'a text file whose question has a formula with "<" and ">" and an image tag, saves it and starts the game,',
        file: {
            name: 'questions.txt',
            mimeType: 'text/plain',
            body: String.raw`0#When is \(x<y\land y>0\) true?${image}#Always#Never`,
        },
        // The "<" in the formula is no tag, not even with a ">" after it: the question is kept whole.
        // The sanitizer writes that ">" as &gt;.
        imported: async page => {
            await expect(page.locator('#quextEQuestion')).toHaveValue(
                /^When is \\\(x&lt;y\\land y&gt;0\\\) true\?<img/,
            );
        },
        after: savedAndStarted('#quextStartGame-0'),
        kept: async page => {
            const question = page.locator('#quextQuestion-0');
            await expect(question).toContainText('true?');
            await expect(question.locator('mjx-container, .exe-math-rendered')).toHaveCount(1);
            // The rendered formula holds all of its TeX.
            const tex = await question.evaluate(element => {
                const rendered = element.querySelector('.exe-math-rendered');
                if (rendered) return rendered.getAttribute('data-latex');
                const items = (window as any).MathJax?.startup?.document?.getMathItemsWithin?.(element) ?? [];
                return items.map((item: any) => item.math).join();
            });
            expect(tex).toContain(String.raw`x<y\land y>0`);
        },
    },
    {
        device: 'quick-questions-multiple-choice',
        source: 'a text file with image tags, saves it and starts the game,',
        file: {
            name: 'questions.txt',
            mimeType: 'text/plain',
            body: `A#Is H<sub>2</sub>O water?${image}#Yes${image}#No`,
        },
        imported: async page => {
            await expect(page.locator('#seleccionaEQuestion')).toHaveValue(/Is H<sub>2<\/sub>O water\?/);
        },
        after: savedAndStarted('#seleccionaStartGame-0'),
        kept: shownSanitized('#seleccionaQuestion-0', '<sub>2</sub>'),
    },
    {
        device: 'trivial',
        source: 'a text file into a topic with image tags, saves it and shows the question,',
        input: '#trivialLoadGame',
        file: {
            name: 'questions.txt',
            mimeType: 'text/plain',
            body: `A#Is H<sub>2</sub>O water?${unquotedImage}#Yes${unquotedImage}#No`,
        },
        imported: async page => {
            await expect
                .poll(() =>
                    page.evaluate(() =>
                        (window as any).$exeDevice.temas[0].some((q: any) => q.quextion.includes('Is H')),
                    ),
                )
                .toBe(true);
        },
        // A player, the start, and the imported question: what a throw leads to.
        after: async page => {
            // The board has two topics, and every topic needs its questions: the second gets the same file.
            await page.evaluate(() => {
                const device = (window as any).$exeDevice;
                device.temas[1] = JSON.parse(JSON.stringify(device.temas[0]));
            });
            const id = await page.locator('#node-content .idevice_node').first().getAttribute('id');
            await saveIdevice(page, id as string);
            await page.waitForFunction(() => (window as any).$eXeTrivial?.options?.[0]);
            await page.evaluate(() => {
                const game = (window as any).$eXeTrivial;
                (window as any).$('#trivialNameGamers-0 input').val('Ana');
                game.startGame(0);
                const index = game.options[0].temas[0].findIndex((q: any) => q.quextion.includes('Is H'));
                game.showQuestion(0, index, 0);
            });
        },
        kept: shownSanitized('#trivialQuestion-0', '<sub>2</sub>'),
    },
    {
        device: 'crossword',
        source: 'definitions with image tags, saves it and shows the definitions,',
        file: {
            name: 'words.txt',
            mimeType: 'text/plain',
            body: `WATER#H<sub>2</sub>O${image}\nTEA#A hot drink${image}\nRATE#A speed`,
        },
        imported: async page => {
            await expect
                .poll(() => page.evaluate(() => (window as any).$exeDevice.wordsGame.length))
                .toBeGreaterThanOrEqual(3);
        },
        // The puzzle shows at once: the link shows its definitions.
        after: savedAndStarted('#ccgmShowDefinitions-0'),
        kept: shownSanitized('#ccgmDefinitions-0', '<sub>2</sub>'),
    },
    {
        device: 'crossword',
        source: 'a Moodle quiz whose answer holds a tag in an element read as text, saves it and shows the definitions,',
        file: {
            name: 'quiz.xml',
            mimeType: 'text/xml',
            // The board has 16 squares, and the puzzle is built around the longest word: the tag
            // fits it once written as text. Unclosed, it is closed by the markup the list puts
            // after the word.
            body: quiz(`  <question type="shortanswer">
    <questiontext format="html"><text>To fill</text></questiontext>
    <answer fraction="100"><text>load</text></answer>
  </question>
  <question type="shortanswer">
    <questiontext format="html"><text>Music with words</text></questiontext>
    <answer fraction="100"><text>song</text></answer>
  </question>
  <question type="shortanswer">
    <questiontext format="html"><text>A tag</text></questiontext>
    <answer fraction="100"><text><![CDATA[<textarea><svg/onload=f</textarea>]]></text></answer>
  </question>`),
        },
        imported: async page => {
            await expect
                .poll(() => page.evaluate(() => (window as any).$exeDevice.wordsGame.length))
                .toBeGreaterThanOrEqual(3);
        },
        after: savedAndStarted('#ccgmShowDefinitions-0'),
        // The list of definitions writes each word as HTML: the tag shows as text.
        kept: async page => {
            const definitions = page.locator('#ccgmDefinitions-0');
            await expect(definitions).toContainText('<svg/onload=f');
            await expect(definitions.locator('svg')).toHaveCount(0);
        },
    },
    {
        device: 'guess',
        source: 'definitions with image tags, saves it and starts the game,',
        file: {
            name: 'words.txt',
            mimeType: 'text/plain',
            body: `WATER#H<sub>2</sub>O${image}\nWATERFALL#Falling H<sub>2</sub>O${image}`,
        },
        imported: async page => {
            await expect(page.locator('#adivinaEDefinitionWord')).toHaveValue(/H<sub>2<\/sub>O/);
        },
        after: savedAndStarted('#adivinaStartGame-0'),
        kept: shownSanitized('#adivinaDefinition-0', '<sub>2</sub>'),
    },
    {
        device: 'word-search',
        source: 'definitions with image tags and saves it, which shows the puzzle,',
        file: {
            name: 'words.txt',
            mimeType: 'text/plain',
            body: `WATER#H<sub>2</sub>O${image}\nTEA#A hot drink${image}\nRATE#A speed`,
        },
        imported: async page => {
            await expect
                .poll(() => page.evaluate(() => (window as any).$exeDevice.wordsGame.length))
                .toBeGreaterThanOrEqual(3);
        },
        after: savedAndStarted(),
        kept: shownSanitized('#sopaWords-0', '<sub>2</sub>'),
    },
    {
        device: 'discover',
        source: 'cards from Create with AI with image tags, saves it and starts the game,',
        ai: `H<sub>2</sub>O${image}#Water\nCO<sub>2</sub>#Carbon dioxide\nNaCl#Salt`,
        imported: acceptAddedAlert,
        after: savedAndStarted('#descubreStartGame2-0'),
        kept: shownSanitized('#descubreMultimedia-0', '<sub>2</sub>'),
    },
    {
        device: 'discover',
        source: 'a text file of cards with image tags, saves it and starts the game,',
        file: {
            name: 'cards.txt',
            mimeType: 'text/plain',
            body: `H<sub>2</sub>O${image}#Water#Agua\nCO<sub>2</sub>#Carbon dioxide\nNaCl#Salt#Sal#Sel`,
        },
        imported: async page => {
            await expect(page.locator('#descubreENumQuestions')).toHaveText('3');
        },
        after: savedAndStarted('#descubreStartGame2-0'),
        kept: shownSanitized('#descubreMultimedia-0', '<sub>2</sub>'),
    },
    {
        device: 'discover',
        source: 'a Moodle answer whose image is written as entities, saves it and starts the game,',
        file: {
            name: 'cards.xml',
            mimeType: 'text/xml',
            body: shortAnswer('Capital of France?', `Paris ${asEntities}`),
        },
        imported: cardShown('#descubreEText-0', /Paris/),
        after: savedAndStarted('#descubreStartGame2-0'),
        kept: shownAsWritten('#descubreMultimedia-0', `Paris ${image}`),
    },
    {
        device: 'identify',
        source: 'a question and clues with image tags and saves it, which starts the game,',
        file: {
            name: 'questions.txt',
            mimeType: 'text/plain',
            body: `Water#What is H<sub>2</sub>O?${image}#A liquid${image}#Wet#Clear`,
        },
        imported: async page => {
            await expect
                .poll(() =>
                    page.evaluate(() =>
                        (window as any).$exeDevice.questionsGame.some((q: any) => q.question.includes('H<sub>2')),
                    ),
                )
                .toBe(true);
        },
        after: savedAndStarted(),
        kept: shownSanitized('#idfMessageClue-0', '<sub>2</sub>'),
    },
    {
        device: 'classify',
        source: 'cards with image tags, saves it and starts the game,',
        file: {
            name: 'cards.txt',
            mimeType: 'text/plain',
            body: `0#H<sub>2</sub>O${image}\n0#CO<sub>2</sub>\n1#Iron${image}\n1#Gold`,
        },
        imported: async page => {
            await expect
                .poll(() =>
                    page.evaluate(() =>
                        (window as any).$exeDevice.wordsGame.some((q: any) => q.eText.includes('H<sub>2')),
                    ),
                )
                .toBe(true);
        },
        after: savedAndStarted('#clasificaStartGame-0'),
        kept: shownSanitized('#clasificaMainContainer-0', '<sub>2</sub>'),
    },
    {
        device: 'az-quiz-game',
        source: 'a definition with a tag written as entities, saves it and starts the game,',
        file: { name: 'words.txt', mimeType: 'text/plain', body: `Apple#${asEntities} A fruit#0` },
        imported: async page => {
            await expect(page.locator('.roscoDefinitionEdition').first()).toHaveValue(/A fruit/);
        },
        after: savedAndStarted('#roscoStartGame-0'),
        // Saving reads the field once, and what that leaves shows as written.
        kept: async page => {
            await expect(page.locator('#roscoPDefinition-0')).toContainText(`${image} A fruit`);
            expect(await page.locator('#roscoPDefinition-0 img').count()).toBe(0);
        },
    },
    {
        device: 'az-quiz-game',
        source: 'a Moodle answer and question whose markup is written as entities, saves it and starts the game,',
        file: { name: 'quiz.xml', mimeType: 'text/xml', body: shortAnswer(`Less ${asEntities} than`, 'A&lt;B') },
        // The fields are HTML source, which saving reads once: they hold the text written for them.
        imported: async page => {
            await expect(page.locator('.roscoWordEdition').first()).toHaveValue('A&lt;B');
        },
        after: savedAndStarted('#roscoStartGame-0'),
        kept: async page => {
            await expect(page.locator('#roscoPDefinition-0')).toContainText(`Less ${image} than`);
            expect(await page.locator('#roscoPDefinition-0 img').count()).toBe(0);
            await page.locator('#roscoEdReply-0').fill('A<B');
            await page.locator('#roscoBtnReply-0').click();
            await expect(page.locator('#roscotPHits-0')).toHaveText('1');
        },
    },
    {
        device: 'scrambled-list',
        source: 'a text file whose element closes its field and adds an image, and saves it,',
        file: { name: 'list.txt', mimeType: 'text/plain', body: `First">${image}#H<sub>2</sub>O#Third` },
        imported: async page => {
            await expect(page.locator('#sortableListFormList2')).toHaveValue('Third');
            // The quotation mark stays in the value instead of ending it.
            await expect(page.locator('#sortableListFormList0')).toHaveValue(/^First"/);
        },
        after: savedAndStarted(),
        kept: shownSanitized('#node-content .exe-sortableList-options', '<sub>2</sub>'),
    },
);

for (const { device, source, file, input = '#eXeGameImportGame', ai, imported, after, kept } of cases) {
    test(`${device} imports ${source} without running it`, async ({ authenticatedPage: page, createProject }) => {
        // Every request for the probe image fails at once.
        await page.route(`**${probe}`, route => route.fulfill({ status: 404, body: '' }));
        const uuid = await createProject(page, `${device} import`);
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await selectFirstPage(page);
        await addIdevice(page, device);
        if (ai) {
            await pasteIntoCreateWithAI(page, ai);
        } else if (file) {
            await importFile(page, input, file);
        }
        await imported(page);
        await after?.(page);

        // The same image, loaded now in the page: once its handler has run, the imported one's would have.
        await page.evaluate(src => {
            const control = document.createElement('img');
            control.onerror = () => {
                (window as any).ranControl = true;
            };
            control.src = src;
        }, probe);
        await page.waitForFunction(() => (window as any).ranControl === true);
        expect(await page.evaluate(() => (window as any).ranImportedHtml)).toBeUndefined();
        await kept?.(page);
    });
}

test('quick-questions preserves imported formula formatting and keeps attribute and code delimiters separate', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Imported formula formatting');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'quick-questions');
    await importFile(page, '#eXeGameImportGame', {
        name: 'questions.txt',
        mimeType: 'text/plain',
        body:
            '0#<a href="/help" title="\\(">help</a> ' +
            '\\[a+b=<BR><SPAN style=color:red>c</SPAN>\\] ' +
            '<code>\\(</code> starts; <code>\\)</code> ends; <code>\\begin{tikzpicture}</code> draws. ' +
            '\\(d<span style=color:red>+e</span>=f\\) ' +
            // A tag in forms the browser accepts: an unquoted value with "=", and a stray "/".
            '<a href=/x?a=b title="\\(" / x>more</a> \\(x<y\\) and \\(p<q\\)#Yes#No',
    });
    await expect(page.locator('#quextEQuestion')).toHaveValue(/help<\/a>/);
    expect(await page.locator('#quextEQuestion').inputValue()).toContain('>more</a> \\(x&lt;y\\) and \\(p&lt;q\\)');
    await savedAndStarted()(page);
    expect(await waitForPreviewContent(page)).toBe(true);
    const preview = page.frameLocator('#preview-iframe');
    await preview.locator('#quextStartGame-0').click();
    const question = preview.locator('#quextQuestion-0');
    await expect(question.locator('a')).toHaveText(['help', 'more']);
    await expect(question.locator('code')).toHaveText(['\\(', '\\)', '\\begin{tikzpicture}']);
    // The "\(" of the second title, skipped, no longer takes "\(x<y\)" with it, and the
    // \begin{tikzpicture} in code, a mention, opens no TikZ code that hides what follows.
    await expect(question.locator('.exe-math-rendered')).toHaveCount(4);
    const formulas = await question
        .locator('.exe-math-rendered')
        .evaluateAll(elements => elements.map(element => element.getAttribute('data-latex')?.replace(/\s/g, '')));
    expect(formulas).toEqual(['\\[a+b=c\\]', '\\(d+e=f\\)', '\\(x<y\\)', '\\(p<q\\)']);
});

test('quick-questions keeps the text after a formula or a tag a line does not close, and reads <b> in a formula as a comparison', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Text that breaks off');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'quick-questions');
    await importFile(page, '#eXeGameImportGame', {
        name: 'questions.txt',
        mimeType: 'text/plain',
        body: '0#Is \\(a<b>c\\) true when \\(x<y and x<y?#Yes#No',
    });
    // The browser would read "<b>" as bold and drop what follows "\(x<y".
    expect(await page.locator('#quextEQuestion').inputValue()).toContain(
        'Is \\(a&lt;b>c\\) true when \\(x&lt;y and x&lt;y?',
    );
    await savedAndStarted()(page);
    expect(await waitForPreviewContent(page)).toBe(true);
    const preview = page.frameLocator('#preview-iframe');
    await preview.locator('#quextStartGame-0').click();
    const question = preview.locator('#quextQuestion-0');
    await expect(question).toContainText('true when \\(x<y and x<y?');
    await expect(question.locator('b')).toHaveCount(0);
    await expect(question.locator('.exe-math-rendered')).toHaveCount(1);
    await expect(question.locator('.exe-math-rendered')).toHaveAttribute('data-latex', '\\(a<b>c\\)');
});

test('crossword preserves canonical Moodle answers through editing, saving and preview', async ({
    authenticatedPage: page,
    createProject,
}) => {
    test.setTimeout(60000);
    const uuid = await createProject(page, 'Crossword canonical answers');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'crossword');
    await importFile(page, '#eXeGameImportGame', {
        name: 'quiz.xml',
        mimeType: 'text/xml',
        body: quiz(
            '<question type="shortanswer"><questiontext><text>Less than</text></questiontext>' +
                '<answer fraction="100"><text><![CDATA[A&lt;B]]></text></answer></question>' +
                '<question type="shortanswer"><questiontext><text>An animal</text></questiontext>' +
                '<answer fraction="100"><text>BAT</text></answer></question>' +
                // A short answer is plain text: its "<" opens no tag.
                '<question type="shortanswer"><questiontext><text>Also less than</text></questiontext>' +
                '<answer fraction="100"><text><![CDATA[C<D]]></text></answer></question>',
        ),
    });
    await expect(page.locator('#ccgmESolutionWord')).toHaveValue('A<B');
    const id = await page.locator('#node-content .idevice_node').first().getAttribute('id');
    await savedAndStarted()(page);
    await saveProject(page);
    await reloadPage(page);
    await selectFirstPage(page);
    await editIdevice(page, id!);
    await expect(page.locator('#ccgmESolutionWord')).toHaveValue('A<B');
    await savedAndStarted()(page);
    expect(await waitForPreviewContent(page)).toBe(true);
    const preview = page.frameLocator('#preview-iframe');
    await preview.locator('#ccgmShowDefinitions-0').click();
    await expect(preview.locator('.CCGMP-WordDef').filter({ hasText: 'A<B' })).toHaveText('A<B');
    const state = await preview.locator('#ccgmCrossword-0').evaluate(() => {
        const options = (window as any).$eXeCrucigrama.options[0];
        const index = options.wordsGame.findIndex((item: any) => item.word === 'A<B');
        return {
            words: options.wordsGame.map((item: any) => item.word).sort(),
            letters: options.mappedWords[index].map(({ row, col }: any) => options.grid[row][col].letter),
        };
    });
    expect(state).toEqual({ words: ['A<B', 'BAT', 'C<D'], letters: ['A', '<', 'B'] });
});

test('az-quiz-game keeps the "#" of a Moodle question and gives a text file word a letter its text holds', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Rosco letters');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'az-quiz-game');
    const field = (letter: string, kind: 'Word' | 'Definition') =>
        page
            .locator('.roscoWordMutimediaEdition')
            .filter({ has: page.locator('h3.roscoLetterEdition', { hasText: new RegExp(`^${letter}$`) }) })
            .locator(`.rosco${kind}Edition`);

    // The words of a Moodle quiz used to be joined with "#", which cut the question there.
    await importFile(page, '#eXeGameImportGame', {
        name: 'quiz.xml',
        mimeType: 'text/xml',
        body: shortAnswer('Uses C# and F#', 'APPLE'),
    });
    await expect(field('A', 'Definition')).toHaveValue('Uses C# and F#');

    // "A&amp;E" is the word "A&E": the letter it contains is the E, not the A of "amp", which saving would reject.
    await importFile(page, '#eXeGameImportGame', {
        name: 'words.txt',
        mimeType: 'text/plain',
        body: 'A&amp;E#Letters#1',
    });
    await expect(field('E', 'Word')).toHaveValue('A&amp;E');
    await savedAndStarted('#roscoStartGame-0')(page);
    await expect(page.locator('#roscoPDefinition-0')).toBeVisible();
});

test('word-search finds a quoted word, keeps the text of a word written with entities and solves the remaining words, one with capitals included', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Word-search quoted answer');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'word-search');
    await importFile(page, '#eXeGameImportGame', {
        name: 'words.txt',
        mimeType: 'text/plain',
        body: 'a"b#Quoted word\ncat#An animal\na&amp;lt;b#Less than\nDog#Another animal',
    });
    await expect
        .poll(() => page.evaluate(() => (window as any).$exeDevice.wordsGame.map((item: any) => item.word)))
        .toEqual(['a"b', 'cat', 'a&lt;b', 'Dog']);
    await savedAndStarted()(page);
    expect(await waitForPreviewContent(page)).toBe(true);
    const preview = page.frameLocator('#preview-iframe');
    await expect(preview.locator('#sopaPuzzle-0 .SPP-PuzzleSquare').first()).toBeVisible();
    // The game plays the six characters of the stored text, not the "a<b" decoding it would give.
    const listed = await preview
        .locator('#sopaWords-0 input.SSP-Word')
        .evaluateAll(inputs => inputs.map(input => (input as HTMLInputElement).value));
    expect(listed).toEqual(['a"b', 'cat', 'a&lt;b', 'Dog']);
    const cells = await preview.locator('#sopaPuzzle-0').evaluate(element => {
        const board: string[][] = [];
        element.querySelectorAll<HTMLButtonElement>('.SPP-PuzzleSquare').forEach(cell => {
            const x = Number(cell.getAttribute('x'));
            const y = Number(cell.getAttribute('y'));
            (board[y] ??= [])[x] = cell.textContent!;
        });
        const wordfind = (window as any).wordfind;
        const found = wordfind.solve(board, ['a"b']).found[0];
        return Array.from({ length: 3 }, (_, index) =>
            wordfind.orientations[found.orientation](found.x, found.y, index),
        );
    });
    for (let index = 0; index < cells.length; index++) {
        const { x, y } = cells[index];
        const cell = preview.locator('#sopaPuzzle-0 .SPP-PuzzleSquare[x="' + x + '"][y="' + y + '"]');
        await cell.hover();
        if (index === 0) await page.mouse.down();
    }
    await page.mouse.up();
    await expect(preview.locator('#sopaPHits-0')).toHaveText('1');
    await expect(preview.locator('#sopaWords-0 .SPP-WordFound')).toHaveValue('a"b');
    await preview.locator('#sopaResolve-0').click();
    // Solve marks the word with capitals too.
    await expect(preview.locator('#sopaWords-0 .SPP-WordFound')).toHaveCount(4);
    await expect
        .poll(() => preview.locator('#sopaPuzzle-0').evaluate(() => (window as any).$eXeSopa.instances[0].gameOver))
        .toBe(true);
});

// electrical-circuits has no file import: its questions come from Create with AI, through the same parser.
test('electrical-circuits loads questions from Create with AI, saves them and starts the game without running them', async ({
    authenticatedPage: page,
    createProject,
}) => {
    // Each circuit is compiled with TikZJax before it is added.
    test.setTimeout(150000);
    await page.route(`**${probe}`, route => route.fulfill({ status: 404, body: '' }));
    const uuid = await createProject(page, 'electrical-circuits AI import');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'electrical-circuits');
    await page.locator('#elceTikzCode').waitFor({ state: 'attached' });

    await pasteIntoCreateWithAI(
        page,
        String.raw`A resistor#\begin{circuitikz}\draw (0,0) to[R=10 \Omega] (3,0);\end{circuitikz}#A#Is R<sub>1</sub> shown?${image}#Yes${image}#No`,
    );
    await expect
        .poll(
            () =>
                page.evaluate(() =>
                    (window as any).$exeDevice.selectsGame.some((q: any) => /R<sub>1/.test(q.quextion)),
                ),
            {
                timeout: 90000,
            },
        )
        .toBe(true);
    await acceptAddedAlert(page);
    // Only the imported question, without the one the editor starts with.
    await page.evaluate(() => {
        const device = (window as any).$exeDevice;
        device.selectsGame = device.selectsGame.filter((q: any) => /R<sub>1/.test(q.quextion));
        device.active = 0;
        device.showQuestion(0);
    });
    await savedAndStarted('#elcpStartGame-0')(page);

    await page.evaluate(src => {
        const control = document.createElement('img');
        control.onerror = () => {
            (window as any).ranControl = true;
        };
        control.src = src;
    }, probe);
    await page.waitForFunction(() => (window as any).ranControl === true);
    expect(await page.evaluate(() => (window as any).ranImportedHtml)).toBeUndefined();
    await shownSanitized('#elcpQuestion-0', '<sub>1</sub>')(page);
});

test('quick-questions-multiple-choice preserves a glossary comparison formula through save and preview', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Glossary comparison formula');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'quick-questions-multiple-choice');
    await importFile(page, '#eXeGameImportGame', {
        name: 'glossary.xml',
        mimeType: 'text/xml',
        body:
            '<GLOSSARY><INFO><ENTRIES><ENTRY><CONCEPT>WATER</CONCEPT>' +
            '<DEFINITION><![CDATA[When is \\(x<y\\land y>0\\) true?]]></DEFINITION>' +
            '</ENTRY></ENTRIES></INFO></GLOSSARY>',
    });
    await expect(page.locator('#seleccionaEQuestion')).toHaveValue('When is \\(x&lt;y\\land y>0\\) true?');
    await savedAndStarted()(page);
    expect(await waitForPreviewContent(page)).toBe(true);
    const preview = page.frameLocator('#preview-iframe');
    await preview.locator('#seleccionaStartGame-0').click();
    const question = preview.locator('#seleccionaQuestion-0');
    await expect(question).toContainText('true?');
    await expect(question.locator('.exe-math-rendered')).toHaveAttribute('data-latex', '\\(x<y\\land y>0\\)');
});

// A glossary definition becomes the question. Its tag has no ">", so a pattern that drops complete
// tags let it through, and the preview's LaTeX prerenderer closed it with the markup it writes for
// the formula after it.
test('quick-questions-multiple-choice imports a glossary whose definition has an unclosed tag and a formula, and the preview shows its text', async ({
    authenticatedPage: page,
    createProject,
}) => {
    await page.route(`**${probe}`, route => route.fulfill({ status: 404, body: '' }));
    const uuid = await createProject(page, 'quick-questions-multiple-choice glossary import');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'quick-questions-multiple-choice');
    await importFile(page, '#eXeGameImportGame', {
        name: 'glossary.xml',
        mimeType: 'text/xml',
        body: `<?xml version="1.0" encoding="UTF-8"?>
<GLOSSARY><INFO><NAME>Glossary</NAME><ENTRIES><ENTRY>
  <CONCEPT>WATER</CONCEPT>
  <DEFINITION><![CDATA[<p>A clear liquid</p><img src=${probe} onerror=top.ranImportedHtml=true;// \\(x\\)]]></DEFINITION>
</ENTRY></ENTRIES></INFO></GLOSSARY>`,
    });
    await expect(page.locator('#seleccionaEQuestion')).toHaveValue(/^A clear liquid/);
    await savedAndStarted()(page);

    expect(await waitForPreviewContent(page)).toBe(true);
    const preview = page.frameLocator('#preview-iframe');
    await preview.locator('#seleccionaStartGame-0').click();
    const question = preview.locator('#seleccionaQuestion-0');
    await expect(question).toContainText('A clear liquid');
    await expect(question.locator('img')).toHaveCount(0);
});

// Read for its text, an imported field took the "<" of a formula, as in \(x<y\), for the start of a
// tag and lost the text from there on.
test('quick-questions keeps the comparison formulas of a Moodle question and its options through save and preview', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Moodle comparison formulas');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'quick-questions');
    await importFile(page, '#eXeGameImportGame', {
        name: 'questions.xml',
        mimeType: 'text/xml',
        body: multiChoice('<p>When is \\(x<y\\) true?</p>', ['\\(a<b\\)', 'Never']),
    });
    await expect(page.locator('#quextEQuestion')).toHaveValue('When is \\(x&lt;y\\) true?');
    await expect(page.locator('#quextEOption0')).toHaveValue('\\(a&lt;b\\)');
    await savedAndStarted()(page);
    expect(await waitForPreviewContent(page)).toBe(true);
    const preview = page.frameLocator('#preview-iframe');
    await preview.locator('#quextStartGame-0').click();
    await expect(preview.locator('#quextQuestion-0 .exe-math-rendered')).toHaveAttribute('data-latex', '\\(x<y\\)');
    await expect(preview.locator('#quextOptionsDiv-0 .exe-math-rendered')).toHaveAttribute('data-latex', '\\(a<b\\)');
});

test('quick-questions keeps a question of a text file in its place: no styles for the page, frames, forms or overlays', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Imported question in its place');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'quick-questions');
    await importFile(page, '#eXeGameImportGame', {
        name: 'questions.txt',
        mimeType: 'text/plain',
        body:
            '0#Which is <b>right</b>? <a class="position-fixed top-0 start-0 w-100 h-100" ' +
            'style="position: fixed; inset: 0; color: blue" href="https://example.com/">Help</a>' +
            '<style>*{display:none}</style><iframe src="https://example.com/"></iframe>' +
            '<form action="https://example.com/"><input name="password"></form>#This one#Not this one',
    });
    await expect(page.locator('#quextEQuestion')).toHaveValue(/^Which is <b>right<\/b>\?/);
    await savedAndStarted('#quextStartGame-0')(page);

    const question = page.locator('#quextQuestion-0');
    await expect(question).toContainText('Which is right? Help');
    // A style block would have hidden the whole page as soon as the question showed.
    await expect(page.locator('#node-content')).toBeVisible();
    await expect(question).not.toContainText('display');
    await expect(question.locator('b')).toHaveText('right');
    expect(await question.locator('style, iframe, form, input').count()).toBe(0);
    const help = question.locator('a');
    await expect(help).toHaveAttribute('href', 'https://example.com/');
    await expect(help).not.toHaveAttribute('class', /./);
    const placed = await help.evaluate(link => [getComputedStyle(link).position, link.style.color]);
    expect(placed).toEqual(['static', 'blue']);
});

test('flipcards keeps the comparison formulas of a text file and of a glossary on its cards', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Card comparison formulas');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'flipcards');
    await importFile(page, '#eXeGameImportGame', {
        name: 'cards.txt',
        mimeType: 'text/plain',
        body: '\\(a<b\\)#When is \\(x<y\\) true?',
    });
    await expect(page.locator('#flipcardsETextDiv')).toHaveText('\\(a<b\\)');
    await expect(page.locator('#flipcardsETextDivBack')).toHaveText('When is \\(x<y\\) true?');

    await importFile(page, '#eXeGameImportGame', {
        name: 'glossary.xml',
        mimeType: 'text/xml',
        body:
            '<GLOSSARY><INFO><ENTRIES><ENTRY><CONCEPT>Order</CONCEPT>' +
            '<DEFINITION><![CDATA[<p>\\(x<y\\) when y is greater</p>]]></DEFINITION>' +
            '</ENTRY></ENTRIES></INFO></GLOSSARY>',
    });
    // The glossary adds its card after the one from the text file.
    await page.locator('#flipcardsELastC').click();
    await expect(page.locator('#flipcardsETextDiv')).toHaveText('Order');
    await expect(page.locator('#flipcardsETextDivBack')).toHaveText('\\(x<y\\) when y is greater');
});

test('flipcards keeps Create with AI cards as written, without decoding them as an exported text file', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Generated cards');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'flipcards');
    await pasteIntoCreateWithAI(page, 'New%20York#100%25 sure');
    await acceptAddedAlert(page);
    await expect
        .poll(() =>
            page.evaluate(() => {
                const device = (window as any).$exeDevice;
                return device.cardsGame.map((card: any) => [
                    device.decodeURIComponentSafe(card.eText),
                    device.decodeURIComponentSafe(card.eTextBk),
                ]);
            }),
        )
        .toEqual([['New%20York', '100%25 sure']]);
});

// The text file export of earlier flipcards versions wrote each side %-encoded, after writing its first "%"
// as &percnt;.
const flipcardsExport = (cards: string[][]) =>
    cards.map(sides => sides.map(text => encodeURIComponent(text.replace('%', '&percnt;'))).join('#')).join('\n');

for (const [device, front, back] of [
    ['relate', '#rclEText', '#rclETextBack'],
    ['discover', '#descubreEText-0', '#descubreEText-1'],
]) {
    test(`${device} reads the earlier, %-encoded text file export of flipcards into the cards it had`, async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Flipcards text export');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await selectFirstPage(page);
        await addIdevice(page, device);
        await importFile(page, '#eXeGameImportGame', {
            name: 'flipcards.txt',
            mimeType: 'text/plain',
            body: flipcardsExport([
                ['¿Qué es H2O?', 'Agua'],
                ['New York', '50% off'],
            ]),
        });
        await expect(page.locator(front)).toHaveValue('¿Qué es H2O?');
        await expect(page.locator(back)).toHaveValue('Agua');
    });
}

test('form keeps the comparison formulas of a Moodle question, of its answers and of a text line through saving and preview', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'Form comparison formulas');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'form');
    const question = 'When are \\(x<y \\land y>0\\) and \\(a < b \\land b > 0\\) true?';
    const answer = 'Literal &lt; and x<y: \\(x<y>z\\) then \\(a<b \\land b>0\\)';
    const otherAnswer = 'Never &lt; <b>';
    await importFile(page, '#eXeGameImportGame', {
        name: 'questions.xml',
        mimeType: 'text/xml',
        body: multiChoice(`<p>${question}</p>`, [
            'Literal &amp;lt; and x&lt;y: \\(x<y>z\\) then \\(a<b \\land b>0\\)',
            'Never &amp;lt; &lt;b&gt;',
        ]),
    });
    await expect(page.locator('#formPreview')).toContainText(question);
    // The answers are plain text, shown as written.
    await expect(page.locator('#formPreview .selection-buttons-container label')).toHaveText([answer, otherAnswer]);

    await importFile(page, '#eXeGameImportGame', {
        name: 'questions.txt',
        mimeType: 'text/plain',
        body: '1#Is \\(p<q\\) when q is greater?',
    });
    await expect(page.locator('#formPreview')).toContainText('Is \\(p<q\\) when q is greater?');

    // The preview renders each formula before the page is built. Read as HTML, the plain-text
    // answer lost "<b \land b>" there, and the question "< b \land b >". A plain
    // answer also keeps "<y>" as a comparison and a literal "<" before its formulas.
    const ideviceId = await page.locator('#node-content .idevice_node').first().getAttribute('id');
    await savedAndStarted()(page);
    expect(await waitForPreviewContent(page)).toBe(true);
    const rendered = page.frameLocator('#preview-iframe').locator('.exe-math-rendered');
    await expect(rendered).toHaveCount(5);
    const formulas = await rendered.evaluateAll(elements =>
        elements.map(element => element.getAttribute('data-latex')),
    );
    expect(formulas.sort()).toEqual(
        ['\\(x<y \\land y>0\\)', '\\(a < b \\land b > 0\\)', '\\(x<y>z\\)', '\\(a<b \\land b>0\\)', '\\(p<q\\)'].sort(),
    );
    const labels = page.frameLocator('#preview-iframe').locator('.selection-buttons-container label');
    expect(
        await labels.first().evaluate(element =>
            Array.from(element.childNodes)
                .filter(node => node.nodeType === Node.TEXT_NODE)
                .map(node => node.textContent)
                .join(''),
        ),
    ).toBe('Literal &lt; and x<y:  then ');
    await expect(labels.nth(1)).toHaveText(otherAnswer);
    await expect(labels.locator('b')).toHaveCount(0);
    // Export rendering must not write SVG or escaped HTML back into the source document.
    await expect
        .poll(async () => {
            return page.evaluate(id => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const data = JSON.parse(binding.getComponent(id).jsonProperties);
                return data.questionsData.find((item: any) => item.activityType === 'selection').answers;
            }, ideviceId);
        })
        .toEqual([
            [true, answer],
            [false, otherAnswer],
        ]);
});
