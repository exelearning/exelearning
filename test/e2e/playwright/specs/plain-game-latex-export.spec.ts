import { strFromU8, unzipSync } from 'fflate';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';
import { storedIdevice } from '../helpers/idevice-clock-helpers';
import { gotoWorkarea, waitForAppReady } from '../helpers/workarea-helpers';

/**
 * Formulas of the games that keep their data as plain JSON, in an export without MathJax (#2941).
 *
 * The pass that draws the formulas of a page used to write its SVG inside that JSON, which stopped
 * the game, and it did not see the ones Flip cards and Relate percent-encode, which showed as source.
 */

const EXPORT_ORIGIN = 'http://export.test';
const IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#ddd"/></svg>')}`;

/** An iDevice as its editor saves it, with its stored data changed and without its media. */
function game(type: string, prefix: string, change: (data: any) => void, extra = '') {
    const stored = storedIdevice(type).html.match(new RegExp(`${prefix}-DataGame[^>]*>([\\s\\S]*?)</div>`))?.[1] ?? '';
    const data = JSON.parse(stored);
    Object.assign(data, { isScorm: 0, evaluation: false, showMinimize: false });
    change(data);
    const json = JSON.stringify(data);
    return {
        type,
        html: `<div class="${prefix}-IDevice"><div class="${prefix}-DataGame js-hidden">${json}</div>${extra}</div>`,
    };
}

/** Export the games as a website, one after another on its only page, and open it. */
async function openExport(page: Page, games: { type: string; html: string }[]) {
    const base64 = await page.evaluate(async games => {
        const bridge = (window as any).eXeLearning.app.project._yjsBridge;
        const pageId = bridge.documentManager.getNavigation().get(0).get('id');
        for (const { type, html } of games) {
            const blockId = bridge.structureBinding.createBlock(pageId, type);
            bridge.structureBinding.createComponent(pageId, blockId, type, { htmlContent: html });
        }
        bridge.documentManager.getMetadata().set('addMathJax', false);
        const exported = await (window as any).SharedExporters.quickExport(
            'html5',
            bridge.documentManager,
            bridge.assetCache || null,
            bridge.resourceFetcher || null,
            {},
            bridge.assetManager || null,
        );
        if (!exported.success) throw new Error(exported.error);
        const reader = new FileReader();
        reader.readAsDataURL(new Blob([exported.data]));
        await new Promise(resolve => {
            reader.onload = resolve;
        });
        return (reader.result as string).split(',')[1];
    }, games);
    const files = unzipSync(new Uint8Array(Buffer.from(base64, 'base64')));

    const errors: string[] = [];
    const web = await page.context().newPage();
    web.on('pageerror', error => errors.push(error.message));
    await web.route(`${EXPORT_ORIGIN}/**`, route => {
        const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
        const contentType = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }[
            path.split('.').pop() ?? ''
        ];
        return files[path]
            ? route.fulfill({ body: Buffer.from(files[path]), contentType })
            : route.fulfill({ status: 404 });
    });
    await web.goto(`${EXPORT_ORIGIN}/index.html`);
    return { web, files, errors };
}

const FORMULA = '.exe-math-rendered > svg';
const encoded = (text: string) => encodeURIComponent(text);

test.describe('Formulas of games with plain data, exported without MathJax', () => {
    test.beforeEach(async ({ authenticatedPage: page, createProject }) => {
        await gotoWorkarea(page, await createProject(page, 'Plain game LaTeX'));
        await waitForAppReady(page);
    });

    test('Flip cards and Relate draw percent-encoded and raw formulas', async ({ authenticatedPage: page }) => {
        const setCards = (data: any) => {
            const card = { ...data.cardsGame[0], url: '', urlBk: '', audio: '', audioBk: '' };
            data.cardsGame = [
                // As the editor saves a card, and as it leaves one imported from a text file.
                { ...card, eText: encoded('Half: \\(\\frac{1}{2}\\)'), eTextBk: encoded('\\(0.5\\)') },
                { ...card, eText: '\\(2^{10} < 2^{11}\\)', eTextBk: '1024' },
            ];
            data.type = 0;
            data.percentajeCards = 100;
        };
        const { web, files, errors } = await openExport(page, [
            game('flipcards', 'flipcards', setCards),
            game('relate', 'relaciona', setCards),
        ]);

        await expect(web.locator(`.FLCDSP-CardDraw ${FORMULA}`)).toHaveCount(3);
        await expect(web.locator(`.RLCP-EText ${FORMULA}`)).toHaveCount(3);
        for (const selector of ['.FLCDSP-CardDraw', '.RLCP-EText']) {
            const texts = await web.locator(selector).allTextContents();
            expect(texts.join(' ')).toContain('Half: ');
            expect(texts.join(' ')).not.toContain('\\(');
        }

        // A back that holds only a formula shows, at the size the formulas have with MathJax.
        const back = web.locator('.FLCDSP-ETextBack').filter({ has: web.locator(FORMULA) });
        await expect(back).toHaveCSS('display', 'flex');
        await expect(back).toHaveCSS('font-size', '18px');

        // Nothing is added to the package for them, and the data travels as it was stored.
        expect(Object.keys(files).filter(name => name.includes('exe_math'))).toEqual([]);
        expect(strFromU8(files['index.html'])).toContain(encoded('\\(\\frac{1}{2}\\)'));
        expect(errors).toEqual([]);
    });

    test('Drag and drop and Before/After draw their formulas', async ({ authenticatedPage: page }) => {
        const { web, errors } = await openExport(page, [
            game('dragdrop', 'dragdrop', data => {
                data.cardsGame = [{ ...data.cardsGame[0], definition: '\\(a^2\\)', url: IMAGE, audio: '' }];
            }),
            game('beforeafter', 'beforeafter', data => {
                const card = { ...data.cardsGame[0], url: IMAGE, urlBk: IMAGE };
                data.cardsGame = [
                    { ...card, eText: '\\(b^2\\)', eTextBk: 'Before' },
                    { ...card, eText: 'After', eTextBk: '\\(c^2\\)', description: '\\(d^2\\)' },
                ];
            }),
        ]);

        await expect(web.locator(`#dadPDragTargetsContainer-0 ${FORMULA}`)).toHaveCount(1);
        await expect(web.locator(`#bfafTitleAfter-0 ${FORMULA}`)).toBeVisible();
        // The next pair is written when the learner reaches it.
        await web.evaluate(() => (window as any).$eXeBeforeAfter.showImage(1, 0));
        await expect(web.locator(`#bfafTitleBefore-0 ${FORMULA}`)).toBeVisible();
        await expect(web.locator(`#bfafpDescription-0 ${FORMULA}`)).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('Trivial draws its formulas and keeps the right answer', async ({ authenticatedPage: page }) => {
        const quextion = '\\(x^2 = 4\\)?';
        const { web, errors } = await openExport(page, [
            game('trivial', 'trivial', data => {
                Object.assign(data.temas[0][0], {
                    p: 3,
                    t: '\\(y^2\\)',
                    c: 0,
                    q: quextion,
                    o: ['\\(\\pm 2\\)', '3', '4', '5'],
                    s: btoa(encodeURIComponent(`${quextion.length}A`)),
                    u: '',
                });
                data.answersRamdon = false;
            }),
        ]);

        await expect(web.locator('#trivialMainContainer-0')).toBeVisible();
        const rightAnswer = await web.evaluate(() => {
            const trivial = (window as any).$eXeTrivial;
            (window as any).$('#trivialNameGamers-0 input').val('Ana');
            trivial.startGame(0);
            const index = trivial.options[0].temas[0].findIndex((q: any) => q.quextion.includes('x^2'));
            trivial.showGameQuestion(0, 0);
            trivial.options[0].activeTema = 0;
            trivial.showQuestion(0, index, 0);
            const { options, solution } = trivial.options[0].temas[0][index];
            return options['ABCD'.indexOf(solution)];
        });
        expect(rightAnswer).toBe('\\(\\pm 2\\)');
        await expect(web.locator(`#trivialQuestion-0 ${FORMULA}`)).toHaveCount(1);
        await expect(web.locator(`#trivialOptionsDiv-0 ${FORMULA}`)).toHaveCount(1);
        await expect(web.locator(`#trivialEText-0 ${FORMULA}`)).toHaveCount(1);
        expect(errors).toEqual([]);
    });

    test('Map draws the titles of its points and accepts the right one', async ({ authenticatedPage: page }) => {
        const { web, errors } = await openExport(page, [
            game(
                'map',
                'mapa',
                data => {
                    const point = {
                        ...data.points[0],
                        map: { ...data.points[0].map, url: '', pts: [] },
                        type: 0,
                        url: IMAGE,
                        audio: '',
                        slides: [],
                    };
                    data.points = [
                        { ...point, id: 'p1', x: 0.3, y: 0.3, title: 'Area \\(\\pi r^2\\)' },
                        { ...point, id: 'p2', x: 0.6, y: 0.6, title: 'Side \\(l^2\\)' },
                    ];
                    // The learner picks the title of the point they are shown.
                    data.evaluationG = 1;
                },
                `<img src="${IMAGE}" class="js-hidden mapa-ImageMap" data-id="0" />`,
            ),
        ]);

        const options = web.locator('#mapaOptionsTest-0 .MPQ-OptionTest');
        await expect(options).toHaveCount(2);
        await expect(web.locator(`#mapaOptionsTest-0 ${FORMULA}`)).toHaveCount(2);
        await web.evaluate(() => {
            const map = (window as any).$eXeMapa;
            map.startGame(0);
            map.options[0].activeMap.active = 0;
            map.options[0].tilteRect = map.options[0].activeMap.pts[0].title;
            map.options[0].showData = false;
            (window as any).$('#mapaOptionsTest-0 .MPQ-OptionTest').first().trigger('click');
        });
        expect(await web.evaluate(() => (window as any).$eXeMapa.options[0].hits)).toBe(1);
        await expect(web.locator(`#mapaTitlePoint-0 ${FORMULA}`)).toHaveCount(1);
        expect(errors).toEqual([]);
    });
});
