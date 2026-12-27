import { readFileSync } from 'node:fs';
import { expect, test } from '../../fixtures/auth.fixture';
import { addIdevice, gotoWorkarea, selectFirstPage, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * Memory cards store the text of each side %-encoded. Earlier versions wrote
 * their text file in that form too, and those files still import; the export
 * now writes the text as the author wrote it, with a "#" as &num;, a line
 * break as &NewLine; and a "%" before two hexadecimal digits as &percnt;, so
 * that none of them is taken for a separator or for the earlier encoding.
 */
test('flipcards reads the %-encoded text file of earlier versions and exports the cards as plain text', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'flipcards text file');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'flipcards');
    // Import reads the file once its change handler is wired.
    await page.waitForFunction(() => {
        const input = document.querySelector('#eXeGameImportGame');
        return !!input && !!(window as any).jQuery?._data(input, 'events')?.change;
    });

    // Each side as the card stores it, which is how earlier versions exported it.
    const stored = (text: string) => encodeURIComponent(text.replace('%', '&percnt;'));
    const cards = [
        ['C#language', 'Programming'],
        ['100%25', 'A literal percent sequence'],
        ['¿Qué es H2O?', '50% off'],
    ];
    await page.locator('#eXeGameImportGame').setInputFiles({
        name: 'cards.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(cards.map(sides => sides.map(stored).join('#')).join('\n')),
    });
    await expect(page.locator('#flipcardsEText')).toHaveValue('C#language');
    await expect(page.locator('#flipcardsETextBack')).toHaveValue('Programming');

    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Import\/Export$/ })
        .click();
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#eXeGameExportQuestions').click();
    const download = await downloadPromise;

    expect(readFileSync(await download.path(), 'utf8')).toBe(
        ['C&num;language#Programming', '100&percnt;25#A literal percent sequence', '¿Qué es H2O?#50% off'].join('\n'),
    );
});

test('flipcards keeps a line break and a %-escape of a card through its text file', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'flipcards text file round trip');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'flipcards');
    await page.waitForFunction(() => {
        const input = document.querySelector('#eXeGameImportGame');
        return !!input && !!(window as any).jQuery?._data(input, 'events')?.change;
    });
    // The sides of each card, as the card holds them once decoded.
    const cards = () =>
        page.evaluate(() => {
            const device = (window as any).$exeDevice;
            return device.cardsGame
                .filter((card: any) => card.eText)
                .map((card: any) => [
                    device.decodeURIComponentSafe(card.eText),
                    device.decodeURIComponentSafe(card.eTextBk),
                ]);
        });

    // A Moodle question whose text has two lines, and texts that look %-encoded.
    await page.locator('#eXeGameImportGame').setInputFiles({
        name: 'cards.xml',
        mimeType: 'text/xml',
        buffer: Buffer.from(
            '<quiz>' +
                '<question type="shortanswer"><questiontext format="html"><text>line one\nline two</text></questiontext>' +
                '<answer fraction="100"><text>Front</text></answer></question>' +
                '<question type="shortanswer"><questiontext format="html"><text>%3Cb%3E</text></questiontext>' +
                '<answer fraction="100"><text>100%25</text></answer></question>' +
                '</quiz>',
        ),
    });
    const imported = [
        ['Front', 'line one\nline two'],
        ['100%25', '%3Cb%3E'],
    ];
    await expect.poll(cards).toEqual(imported);

    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Import\/Export$/ })
        .click();
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#eXeGameExportQuestions').click();
    const exported = readFileSync(await (await downloadPromise).path(), 'utf8');

    expect(exported).toBe(['Front#line one&NewLine;line two', '100&percnt;25#&percnt;3Cb&percnt;3E'].join('\n'));

    // Imported again, the file gives the same cards.
    await page.locator('#eXeGameImportGame').setInputFiles({
        name: 'cards.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(exported),
    });
    await expect.poll(cards).toEqual([...imported, ...imported]);
});
