import { readFileSync } from 'node:fs';
import { expect, test } from '../../fixtures/auth.fixture';
import { addIdevice, gotoWorkarea, selectFirstPage, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * In a line of these text files "#" separates the fields, so a "#" in a text
 * is written as &num; (writeTextFileField). Imported, it is a "#" again; the
 * export writes it back as &num;, so the file comes out as it went in.
 */
const cases: { device: string; lines: string[]; exported?: (line: string) => string }[] = [
    { device: 'az-quiz-game', lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too'] },
    { device: 'crossword', lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too'] },
    { device: 'guess', lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too'] },
    { device: 'word-search', lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too'] },
    {
        device: 'quick-questions',
        lines: ['1#Which one is C&num;?#F&num;#C&num;', '0#Is \\(\\&num;A\\) a number?#Yes#No'],
    },
    {
        device: 'quick-questions-multiple-choice',
        lines: ['B#Which one is C&num;?#F&num;#C&num;', 'CSHARP#Which language is C&num;?'],
    },
    {
        device: 'trueorfalse',
        lines: ['Is C&num; a language?#1#Think of .NET.#Yes: C&num;.', 'Is \\(\\&num;A\\) a letter?#0#Count.#No.'],
        exported: line => `v-f#${line}`,
    },
];

for (const { device, lines, exported = (line: string) => line } of cases) {
    test(`${device} reads a "#" written as &num; in its text file and writes it back the same way`, async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, `${device} text file hash`);
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await selectFirstPage(page);
        await addIdevice(page, device);
        // Import reads the file once its change handler is wired.
        await page.waitForFunction(() => {
            const input = document.querySelector('#eXeGameImportGame');
            return !!input && !!(window as any).jQuery?._data(input, 'events')?.change;
        });

        await page.locator('#eXeGameImportGame').setInputFiles({
            name: 'questions.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from(lines.join('\n')),
        });
        // Imported, the "#" is in the editor again: in its data or in a field of the form.
        await page.waitForFunction(() => {
            const device = (window as any).$exeDevice;
            const data = JSON.stringify(device?.wordsGame ?? []) + JSON.stringify(device?.questionsGame ?? []);
            const fields = [...document.querySelectorAll<HTMLInputElement>('input[type="text"]')];
            return data.includes('C#') || fields.some(field => field.value.includes('C#'));
        });

        await page
            .locator('.exe-form-tabs a')
            .filter({ hasText: /^Import\/Export$/ })
            .click();
        const downloadPromise = page.waitForEvent('download');
        await page.locator('#eXeGameExportQuestions').click();
        const download = await downloadPromise;

        expect(readFileSync(await download.path(), 'utf8')).toBe(lines.map(exported).join('\n'));
    });
}
