import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.fixture';
import {
    addIdevice,
    gotoWorkarea,
    saveIdevice,
    selectFirstPage,
    waitForAppReady,
} from '../../helpers/workarea-helpers';

/** Adds discover to the first page of a project, ready to import a file. */
const addDiscover = async (page: Page, uuid: string) => {
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'discover');
    // Import reads the file once its change handler is wired.
    await page.waitForFunction(() => {
        const input = document.querySelector('#eXeGameImportGame');
        return !!input && !!(window as any).jQuery?._data(input, 'events')?.change;
    });
};

const importFile = (page: Page, name: string, mimeType: string, body: string) =>
    page.locator('#eXeGameImportGame').setInputFiles({ name, mimeType, buffer: Buffer.from(body) });

const exportQuestions = async (page: Page) => {
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#eXeGameExportQuestions').click();
    return readFileSync(await (await downloadPromise).path(), 'utf8');
};

const shortAnswer = (question: string, answer: string) => `  <question type="shortanswer">
    <questiontext format="html"><text><![CDATA[<p>${question}</p>]]></text></questiontext>
    <answer fraction="100"><text><![CDATA[${answer}]]></text></answer>
  </question>`;

/**
 * Each line of discover's text file is a question: the texts of its two to four cards. The game takes from each
 * question as many cards as the one with the fewest has, the imported questions replace the game's, and the
 * export writes them as the import reads them, the question shown as it is in the form. A Moodle question is a
 * pair, whose formulas keep their "<".
 */
test('discover imports questions of two to four cards, plays the fewest and exports them the same way', async ({
    authenticatedPage: page,
    createProject,
}) => {
    await addDiscover(page, await createProject(page, 'discover text file'));

    await importFile(page, 'quartet.txt', 'text/plain', 'Old#Viejo#Antiguo#Ancient');
    await expect(page.locator('#descubreENumQuestions')).toHaveText('1');
    await expect(page.locator('#descubreGame4')).toBeChecked();

    // Trios: the fewest cards any question has. The line with one card is left out.
    const questions = ['Sol#Sun#Soleil', 'Luna#Moon#Lune', 'H<sub>2</sub>O#Water#Agua'];
    await importFile(
        page,
        'cards.txt',
        'text/plain',
        ['Sol#Sun#Soleil#Sonne', 'Luna#Moon#Lune', 'Only one', 'H<sub>2</sub>O#Water#Agua#Eau'].join('\n'),
    );
    await expect(page.locator('#descubreENumQuestions')).toHaveText('3');
    await expect(page.locator('#descubreGame3')).toBeChecked();
    await expect(page.locator('#descubreEText-0')).toHaveValue('Sol');
    await expect(page.locator('#descubreEText-1')).toHaveValue('Sun');
    await expect(page.locator('#descubreEText-2')).toHaveValue('Soleil');
    await expect(page.locator('#descubreEDatosCarta-2')).toBeVisible();
    await expect(page.locator('#descubreEDatosCarta-3')).toBeHidden();

    // Typed in the question shown, which is exported without moving to another: H₂O written as a reference, and a
    // formula with "#", which the export writes as &num; so that it separates no cards.
    await page.locator('#descubreEText-0').fill('H&#8322;O');
    await page.locator('#descubreEText-1').fill('\\(\\#\\)');
    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Import\/Export$/ })
        .click();
    const exported = await exportQuestions(page);
    expect(exported).toBe(['H&&num;8322;O#\\(\\&num;\\)#Soleil', ...questions.slice(1)].join('\n'));

    await importFile(
        page,
        'questions.xml',
        'text/xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<quiz>
${shortAnswer('Capital of France?', 'Paris')}
${shortAnswer('When is \\(x<y\\) true?', '\\(a<b\\)')}
</quiz>`,
    );
    await expect(page.locator('#descubreENumQuestions')).toHaveText('2');
    await expect(page.locator('#descubreGame2')).toBeChecked();
    await expect(page.locator('#descubreEText-0')).toHaveValue('Paris');
    await expect(page.locator('#descubreEText-1')).toHaveValue('Capital of France?');
    expect(await exportQuestions(page)).toBe('Paris#Capital of France?\n\\(a&lt;b\\)#When is \\(x&lt;y\\) true?');

    // The file exported before reads back as it was typed.
    await importFile(page, 'exported.txt', 'text/plain', exported);
    await expect(page.locator('#descubreENumQuestions')).toHaveText('3');
    await expect(page.locator('#descubreGame3')).toBeChecked();
    await expect(page.locator('#descubreEText-0')).toHaveValue('H&#8322;O');
    await expect(page.locator('#descubreEText-1')).toHaveValue('\\(\\#\\)');
});

// Adding questions by hand stops at 20; an import keeps the first 20 and says so.
test('discover imports at most 20 questions', async ({ authenticatedPage: page, createProject }) => {
    await addDiscover(page, await createProject(page, 'discover question limit'));

    const lines = Array.from({ length: 21 }, (_, i) => `Question ${i + 1}#Answer ${i + 1}`);
    await importFile(page, 'many.txt', 'text/plain', lines.join('\n'));
    await page
        .getByRole('dialog')
        .filter({ hasText: 'Maximum number of pairs: 20' })
        .getByRole('button', { name: 'Accept' })
        .click();
    await expect(page.locator('#descubreENumQuestions')).toHaveText('20');
});

test('discover starts a game whose cards have formulas', async ({ authenticatedPage: page, createProject }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await addDiscover(page, await createProject(page, 'discover formulas'));

    await importFile(page, 'cards.txt', 'text/plain', 'Less than#\\(x<y\\)\nSquare#\\(x^2\\)');
    await expect(page.locator('#descubreENumQuestions')).toHaveText('2');
    // Saving reads the form's TinyMCE editors, which a loaded runner can still be rendering.
    await page.waitForFunction(() => ((window as any).tinymce?.get() ?? []).every((editor: any) => editor.initialized));
    const id = await page.locator('#node-content .idevice_node').first().getAttribute('id');
    await saveIdevice(page, id as string);

    // Sizing the text of a card with a formula used to stop the game before it could start.
    await page.locator('#descubreStartGame2-0').click();
    await expect(page.locator('#descubreMultimedia-0 .DescubreQP-CardContainer')).toHaveCount(4);
    expect(errors).toEqual([]);
});
