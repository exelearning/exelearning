import { readFileSync } from 'node:fs';
import { expect, test } from '../../fixtures/auth.fixture';
import { addIdevice, gotoWorkarea, selectFirstPage, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * Memory cards store the text of each side %-encoded. Earlier versions wrote
 * their text file in that form too, and those files still import; the export
 * now writes the text as the author wrote it, with a "#" as &num; so that it
 * is not taken for the separator.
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
        ['C&num;language#Programming', '100%25#A literal percent sequence', '¿Qué es H2O?#50% off'].join('\n'),
    );
});
