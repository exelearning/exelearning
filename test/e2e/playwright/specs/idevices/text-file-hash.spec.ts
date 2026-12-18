import { readFileSync } from 'node:fs';
import { expect, test } from '../../fixtures/auth.fixture';
import { addIdevice, gotoWorkarea, selectFirstPage, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * In these text files "#" separates the fields and a line break the lines, so
 * writeTextFileField writes a "#" of a text as &num;, a line break as &NewLine;
 * and a "%" before two hexadecimal digits as &percnt;. Imported, each is the
 * character again; the export writes it back the same way, so the file comes
 * out as it went in.
 */
const cases: { device: string; lines: string[]; exported?: (line: string) => string }[] = [
    // Its definition is a one-line field, which keeps no line break.
    {
        device: 'az-quiz-game',
        lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too: New&percnt;20York'],
    },
    {
        device: 'crossword',
        lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too&NewLine;New&percnt;20York'],
    },
    {
        device: 'guess',
        lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too&NewLine;New&percnt;20York'],
    },
    {
        device: 'word-search',
        lines: ['CSHARP#Uses C&num; and \\(\\&num;\\)', 'FSHARP#F&num; is one too&NewLine;New&percnt;20York'],
    },
    {
        device: 'quick-questions',
        lines: [
            '1#Which one is C&num;?#F&num;#C&num;',
            '0#Is \\(\\&num;A\\) a number?&NewLine;New&percnt;20York#Yes#No',
        ],
    },
    {
        device: 'quick-questions-multiple-choice',
        lines: ['B#Which one is C&num;?#F&num;#C&num;', 'CSHARP#Which language is C&num;?&NewLine;New&percnt;20York'],
    },
    {
        device: 'trueorfalse',
        lines: [
            'Is C&num; a language?#1#Think of .NET.#Yes: C&num;.',
            'Is \\(\\&num;A\\) a letter?#0#Count.&NewLine;New&percnt;20York#No.',
        ],
        exported: line => `v-f#${line}`,
    },
];

for (const { device, lines, exported = (line: string) => line } of cases) {
    test(`${device} reads the &num;, &NewLine; and &percnt; of its text file and writes them back the same way`, async ({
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
        // What the editor holds: its data and the fields of its form.
        const editorText = () =>
            page.evaluate(() => {
                const device = (window as any).$exeDevice;
                const fields = [...document.querySelectorAll<HTMLInputElement>('input[type="text"]')];
                const data = [device?.wordsGame, device?.questionsGame, device?.selectsGame];
                return JSON.stringify([...data, fields.map(field => field.value)]);
            });
        // Imported, each reference is its character again.
        await expect.poll(editorText).toContain('C#');
        await expect.poll(editorText).toContain('New%20York');
        expect(await editorText()).not.toContain('&NewLine;');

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
