import { readFileSync } from 'node:fs';
import { expect, test } from '../../fixtures/auth.fixture';
import { addIdevice, gotoWorkarea, selectFirstPage, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * A line of the text file is "question#solution#suggestion#feedback", the
 * order the import and Create with AI read. The export wrote the feedback
 * before the suggestion, so a file exported and imported again swapped them.
 */
test('trueorfalse exports its questions in the order its import reads them', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'trueorfalse text file');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'trueorfalse');
    // Import reads the file once its change handler is wired.
    await page.waitForFunction(() => {
        const input = document.querySelector('#eXeGameImportGame');
        return !!input && !!(window as any).jQuery?._data(input, 'events')?.change;
    });

    const lines = [
        'The Moon is a star.#0#Think of the Sun.#It is a satellite.',
        'Water boils at 100 °C at sea level.#1#Think of a kettle.#Right.',
    ];
    await page.locator('#eXeGameImportGame').setInputFiles({
        name: 'questions.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(lines.join('\n')),
    });
    await expect
        .poll(() => page.evaluate(() => (window as any).$exeDevice?.questionsGame?.length ?? 0))
        .toBeGreaterThanOrEqual(lines.length);

    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Import\/Export$/ })
        .click();
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#eXeGameExportQuestions').click();
    const download = await downloadPromise;

    expect(readFileSync(await download.path(), 'utf8')).toBe(lines.map(line => `v-f#${line}`).join('\n'));
});
