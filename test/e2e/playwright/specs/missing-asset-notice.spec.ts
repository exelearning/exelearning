/**
 * Regression coverage for #2223, #2242 and #2681.
 *
 * `missing-asset-refs.elpx` is a Classify activity whose package carries no
 * `content/resources/` at all, so its eight references have nothing to resolve
 * against. The importer preserves them on purpose, which used to leave the
 * author reading raw `{{context_path}}/…` placeholders in the form fields with
 * nothing saying a file was missing. The import must now say so, naming each
 * file whole: one of the eight has spaces, and #2681 was that such a name
 * reached the notice cut at the first space.
 *
 * The opposite case is covered too: a file the package does carry must not be
 * reported, whatever its name.
 */
import * as fs from 'fs';
import * as path from 'path';
import { expect, test } from '../fixtures/auth.fixture';
import {
    addTextIdeviceWithContent,
    downloadProject,
    exportIdevice,
    getFirstBlockAndIdeviceIds,
    gotoWorkarea,
    listZipContents,
    openElpFile,
    selectFirstPage,
    waitForAppReady,
} from '../helpers/workarea-helpers';

const FIXTURE = path.resolve(__dirname, '../../../fixtures/missing-asset-refs.elpx');

test.describe('Missing asset notice', () => {
    test('importing a package with unresolvable references names the affected activity', async ({
        authenticatedPage,
        createProject,
    }) => {
        test.setTimeout(120000);
        const page = authenticatedPage;

        const projectUuid = await createProject(page, 'Missing asset notice');
        await gotoWorkarea(page, projectUuid);
        await waitForAppReady(page);
        await openElpFile(page, FIXTURE, 1);

        const modal = page.locator('#modalAlert');
        await expect(modal).toBeVisible({ timeout: 30000 });
        const title = await page.evaluate(
            () => (window as any).eXeLearning.app.idevices.getIdeviceInstalled('classify').title,
        );
        await expect(modal).toContainText(`iDevice 1 (${title}) on page "Classify content"`);
        await expect(modal.locator('li strong')).not.toHaveText('classify');
        await expect(modal).toContainText('Programaci_n sensor movimiento.png');
    });

    // The path used to be cut at the apostrophe, so the file counted as missing although the package had it.
    test('a reopened project keeps an image with an apostrophe in its file name', async ({
        authenticatedPage: page,
        createProject,
    }, testInfo) => {
        test.setTimeout(120000);
        const fileName = "Live Well (1) it's l'été.png";

        await gotoWorkarea(page, await createProject(page, 'Apostrophe'));
        await waitForAppReady(page);
        const url = await page.evaluate(async fileName => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 80;
            canvas.getContext('2d')!.fillRect(0, 0, 80, 80);
            const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
            const { assetManager } = (window as any).eXeLearning.app.project._yjsBridge;
            return assetManager.insertImage(new File([blob!], fileName, { type: 'image/png' }));
        }, fileName);
        await addTextIdeviceWithContent(page, `<p><img src="${url}" alt="Apostrophe" width="80" height="80"></p>`);
        const projectFile = testInfo.outputPath('apostrophe.elpx');
        await (await downloadProject(page)).saveAs(projectFile);

        await gotoWorkarea(page, await createProject(page, 'Apostrophe reopened'));
        await waitForAppReady(page);
        await openElpFile(page, projectFile, 1);
        const content = await page.evaluate(() =>
            JSON.stringify((window as any).eXeLearning.app.project._yjsBridge.documentManager.getNavigation()),
        );
        expect(content, 'the reference was left unresolved').not.toContain('{{context_path}}');
        expect(content).toContain('asset://');
        await selectFirstPage(page);

        const image = page.locator('#node-content .idevice_node.text img[alt="Apostrophe"]');
        await expect
            .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth), { timeout: 20000 })
            .toBe(80);
        await expect(page.locator('#modalAlert')).toBeHidden();

        // Exporting only the iDevice takes the files it refers to, so a reference left unresolved loses them.
        const ideviceFile = testInfo.outputPath('apostrophe.idevice');
        const { ideviceId } = await getFirstBlockAndIdeviceIds(page);
        await (await exportIdevice(page, ideviceId)).saveAs(ideviceFile);
        expect(await listZipContents(fs.readFileSync(ideviceFile))).toContain(`content/resources/${fileName}`);
    });
});
