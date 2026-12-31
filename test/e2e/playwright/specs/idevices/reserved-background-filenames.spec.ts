import type { FrameLocator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.fixture';
import { storedIdevice } from '../../helpers/idevice-clock-helpers';
import {
    downloadProject,
    getPreviewFrame,
    gotoWorkarea,
    openElpFile,
    serveWebSiteExport,
    waitForAppReady,
} from '../../helpers/workarea-helpers';

// Each pair could be confused by decoding a name as a URL or as HTML (#2952, #2966).
const names = [
    'Live%20Well.png',
    'Live Well.png',
    'a&copy;.png',
    'a©.png',
    'a"b.png',
    'a%22b.png',
    'a?b.png',
    'a%3Fb.png',
    'fondo#1.png',
    'fondo%231.png',
];

test('reopened crosswords preview and export their own backgrounds when filenames look alike', async ({
    authenticatedPage: page,
    createProject,
}, testInfo) => {
    test.setTimeout(90000);
    await gotoWorkarea(page, await createProject(page, 'Background filenames'));
    await waitForAppReady(page);
    await page.evaluate(
        async ({ names, html }) => {
            const { $, $exeDevices, eXeLearning } = window as any;
            const bridge = eXeLearning.app.project._yjsBridge;
            const { helpers } = $exeDevices.iDevice.gamification;
            const { id: pageId } = bridge.structureBinding.createPage('Backgrounds');
            const canvas = document.createElement('canvas');
            canvas.height = 80;
            for (const [index, name] of names.entries()) {
                // Distinct widths catch a successful request for the wrong image.
                canvas.width = 80 + index;
                const blob = await new Promise<Blob>(resolve => canvas.toBlob(data => resolve(data!)));
                const url = await bridge.assetManager.insertImage(new File([blob], name, { type: 'image/png' }));
                const markup = $('<div>').html(html);
                const data = markup.find('.crucigrama-DataGame');
                const raw = data.text().trim();
                const encrypted = !raw.startsWith('{');
                const game = JSON.parse(encrypted ? helpers.decrypt(raw) : raw);
                Object.assign(game, { hasBack: true, showMinimize: false, time: 0 });
                if (game.itinerary) game.itinerary.showCodeAccess = false;
                const json = JSON.stringify(game);
                data.text(encrypted ? helpers.encrypt(json) : json);
                markup.find('.crucigrama-LinkAudios, .crucigrama-LinkImages').remove();
                markup.find('.crucigrama-LinkBack').attr('href', url);
                const block = bridge.structureBinding.createBlock(pageId);
                bridge.structureBinding.createComponent(pageId, block, 'crossword', {
                    htmlContent: markup.html(),
                    jsonProperties: { urlBack: url },
                });
            }
        },
        { names, html: storedIdevice('crossword').html },
    );

    const project = testInfo.outputPath('backgrounds.elpx');
    await (await downloadProject(page)).saveAs(project);
    await gotoWorkarea(page, await createProject(page, 'Reopened backgrounds'));
    await waitForAppReady(page);
    await openElpFile(page, project, 2);
    await expect(page.locator('#modalAlert')).toBeHidden();
    const restored = await page.evaluate(() => {
        const { assetManager } = (window as any).eXeLearning.app.project._yjsBridge;
        return assetManager.getAllAssetsMetadata().map((asset: { filename: string }) => asset.filename);
    });
    expect(restored).toEqual(expect.arrayContaining(names));

    await page.locator('#head-bottom-preview').click();
    const preview = getPreviewFrame(page);
    await preview.getByRole('link', { name: 'Backgrounds', exact: true }).click();
    await expectBackgrounds(preview);

    const origin = 'http://background-filenames.test';
    await serveWebSiteExport(page, origin);
    await page.goto(`${origin}/html/backgrounds.html`);
    await expectBackgrounds(page);
});

async function expectBackgrounds(root: Page | FrameLocator): Promise<void> {
    const boards = root.locator('.CCGMP-Crucigrama');
    await expect(boards).toHaveCount(names.length);
    for (const [index, name] of names.entries()) {
        const board = boards.nth(index);
        await expect(board, name).toHaveCSS('background-image', /^url\(/);
        const width = await board.evaluate(async element => {
            const address = getComputedStyle(element).backgroundImage.match(/^url\("(.*)"\)$/)?.[1];
            if (!address) return 0;
            const image = new Image();
            image.src = address;
            await image.decode();
            return image.naturalWidth;
        });
        expect(width, name).toBe(80 + index);
    }
}
