import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.fixture';
import { storedIdevice } from '../../helpers/idevice-clock-helpers';
import { gotoWorkarea, serveWebSiteExport, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * An export keeps the name the author's file had, and these iDevices show the image through a CSS
 * url(). Unquoted, a space or a bracket in the name made the browser drop the image; the editor
 * never showed it, because there the image is a blob: address without any of them (#2952).
 */
const FILE_NAME = "Live Well (1) it's.png";

/** An iDevice that shows an image of the author's as a CSS background. */
interface ImageIdevice {
    type: string;
    /** Class prefix of the element holding the iDevice's data, e.g. 'listacotejo' for `.listacotejo-DataGame`. */
    dataGame: string;
    /** Changes to the stored data, so that the image is used and drawn without starting the game. */
    data: Record<string, unknown>;
    /** Classes of the hidden elements that hold the image's address, when it is not one of the game's own images. */
    links: string[];
    /** Where the image is shown, with the pseudo-element when it is one that shows it. */
    shown: string[];
}

const IDEVICES: ImageIdevice[] = [
    {
        type: 'crossword',
        dataGame: 'crucigrama',
        data: { hasBack: true },
        links: ['crucigrama-LinkBack'],
        shown: ['#ccgmCrossword-0'],
    },
    {
        type: 'complete',
        dataGame: 'completa',
        data: { hasBack: true },
        links: ['completa-LinkBack'],
        shown: ['#cmptGameContainer-0::before'],
    },
    {
        type: 'flipcards',
        dataGame: 'flipcards',
        data: { type: 3 },
        links: ['flipcard-ImageBack'],
        shown: ['.FLCDSP-CardFrontMemory'],
    },
    {
        type: 'discover',
        dataGame: 'descubre',
        data: {},
        links: ['descubre-ImageBack'],
        shown: ['.DescubreQP-CardFront'],
    },
    {
        type: 'classify',
        dataGame: 'clasifica',
        data: {},
        links: ['clasifica-ImageBack'],
        shown: ['.CQP-CardFront'],
    },
    {
        type: 'sort',
        dataGame: 'ordena',
        data: { type: 1 },
        links: ['ordena-ImageBack'],
        shown: ['.ODNP-CardFront'],
    },
    {
        type: 'checklist',
        dataGame: 'listacotejo',
        data: { hasLogo: true, hasCommunity: true, hasDecorative: true },
        links: ['listacotejo-LinkCommunity', 'listacotejo-LinkLogo', 'listacotejo-LinkDecorative'],
        shown: ['.CTJP-Images', '.CTJP-ImgDecorative'],
    },
    {
        type: 'puzzle',
        dataGame: 'puzzle',
        data: {},
        links: [],
        shown: ['.PZLP-Tile, .PZLP-TileChange'],
    },
];

/** Adds a page with the iDevices to the open project, all of them showing one image with that file name. */
async function addPageWithImages(page: Page, title: string): Promise<void> {
    await page.evaluate(
        async ({ title, fileName, idevices }) => {
            const { $, $exeDevices, eXeLearning } = window as any;
            const { helpers } = $exeDevices.iDevice.gamification;
            const bridge = eXeLearning.app.project._yjsBridge;

            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 80;
            canvas.getContext('2d')!.fillRect(0, 0, 80, 80);
            const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
            const url = await bridge.assetManager.insertImage(new File([blob!], fileName, { type: 'image/png' }));

            const parent = bridge.structureBinding.createPage(title);
            for (const { type, html, dataGame, data, links } of idevices) {
                const $markup = $('<div>').html(html);
                const $data = $markup.find(`.${dataGame}-DataGame`).first();
                const raw = $data.text().trim();
                const encrypted = !raw.startsWith('{');
                const stored = JSON.parse(encrypted ? helpers.decrypt(raw) : raw);
                Object.assign(stored, { time: 0, showMinimize: false }, data);
                if (stored.itinerary) stored.itinerary.showCodeAccess = false;
                const json = JSON.stringify(stored);
                $data.text(encrypted ? helpers.encrypt(json) : json);

                // The images of the stored games are not in this project: they all take this one.
                $markup.find('a[class*="LinkImages"]').attr('href', url);
                for (const link of links) $markup.find(`.${link}`).remove();
                // Written as text, as the editors do: the workarea takes the src away from an <img> it finds
                // with an asset address, to load it.
                const written = links
                    .map(link =>
                        link.startsWith('listacotejo')
                            ? `<img src="${url}" class="js-hidden ${link}">`
                            : `<a href="${url}" class="js-hidden ${link}"></a>`,
                    )
                    .join('');
                const htmlContent = $markup.html().replace(/<\/div>\s*$/, `${written}</div>`);

                const block = bridge.structureBinding.createBlock(parent.id);
                bridge.structureBinding.createComponent(parent.id, block, type, { htmlContent });
            }
        },
        {
            title,
            fileName: FILE_NAME,
            idevices: IDEVICES.map(idevice => ({ ...idevice, html: storedIdevice(idevice.type).html })),
        },
    );
}

/** What the browser makes of each iDevice's image: 'shown', or what is wrong with it. */
async function imageStates(page: Page): Promise<Record<string, string>> {
    return page.evaluate(
        async ({ idevices, fileName }) => {
            const stateOf = async (element: Element, pseudo?: string) => {
                const address = getComputedStyle(element, pseudo).backgroundImage.match(/^url\("(.*)"\)$/)?.[1];
                if (!address) return 'dropped by the browser';
                if (!decodeURIComponent(address).endsWith(`/content/resources/${fileName}`)) return `is ${address}`;
                const image = new Image();
                image.src = address;
                return image.decode().then(
                    () => 'shown',
                    () => 'not in the export',
                );
            };

            const states: Record<string, string> = {};
            for (const { type, shown } of idevices) {
                const found: string[] = [];
                for (const place of shown) {
                    const [selector, pseudo] = place.split('::');
                    const elements = [...document.querySelectorAll(selector)];
                    if (!elements.length) found.push(`no ${selector}`);
                    for (const element of elements) found.push(await stateOf(element, pseudo && `::${pseudo}`));
                }
                states[type] = [...new Set(found)].join(', ');
            }
            return states;
        },
        { idevices: IDEVICES, fileName: FILE_NAME },
    );
}

test('Exported iDevices show their images whatever characters the file names have', async ({
    authenticatedPage: page,
    createProject,
}) => {
    await gotoWorkarea(page, await createProject(page, 'Image file names'));
    await waitForAppReady(page);
    await addPageWithImages(page, 'Images');

    const origin = 'http://image-file-names.test';
    const files = await serveWebSiteExport(page, origin);
    expect(files, 'the export renamed the image').toContain(`content/resources/${FILE_NAME}`);

    await page.goto(`${origin}/html/images.html`);
    await expect
        .poll(() => imageStates(page), { message: 'the images of the exported iDevices', timeout: 20000 })
        .toEqual(Object.fromEntries(IDEVICES.map(({ type }) => [type, 'shown'])));

    // The solution draws the pieces anew. Resizing them would set their image again, but nothing does.
    await page.evaluate(() => (window as any).$eXePuzzle.showSholution(0));
    expect((await imageStates(page)).puzzle, "the pieces of the puzzle's solution").toBe('shown');
});
