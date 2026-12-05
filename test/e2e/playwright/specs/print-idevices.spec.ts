/**
 * E2E Tests for Print iDevices
 *
 * File → Print iDevices walks the open project, reads each supported activity's stored data and
 * rebuilds it as a paper exercise. These tests cover the flow end to end against a real project:
 * the menu entry, the overlay, and the worksheet itself.
 *
 * The fixture (old_el_cid.elp) carries one Guess activity configured to ask 100% of its eight
 * questions in stored order, giving away 35% of each solution's letters. Those solutions add up
 * to 130 characters across 26 words — so the box counts below are the real numbers for that
 * project, not arbitrary expectations.
 *
 * Which letters are given away is drawn at random on each run, exactly as the activity does on
 * screen, so the hint assertions below bound the count rather than pinning it.
 */

import { chromium, type Browser, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures/auth.fixture';
import { waitForAppReady, gotoWorkarea, openElpFile, hasWebGL } from '../helpers/workarea-helpers';
import { encryptDataGame } from '../../../../src/shared/export/utils/dataGameCipher';
import { unzipSync } from '../../../../src/shared/export';

const FIXTURE = 'test/fixtures/old_el_cid.elp';

/**
 * Carries one activity of each kind the worksheet supports: a crossword with illustrated
 * clues, a test and a select. Counted by component, not by DataGame div: several of the divs in
 * this package sit nested inside other content and are not activities of their own.
 */
const CROSSWORD_FIXTURE = 'test/fixtures/todos-los-idevices_dos_informes.elpx';

/** Questions in the fixture's Guess activity. */
const EXPECTED_QUESTIONS = 8;
/** One box per character of each solution. */
const EXPECTED_BOXES = 130;
/** One group per word of each solution. */
const EXPECTED_GROUPS = 26;

/**
 * Open the fixture project in a fresh workarea, so each test stays isolated.
 */
async function openFixtureProject(page: Page, createProject: (page: Page, title?: string) => Promise<string>) {
    const uuid = await createProject(page, 'Print iDevices Test');

    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await openElpFile(page, FIXTURE);
}

/**
 * Dismiss the alert the importer raises for packages with unresolved references.
 *
 * Some fixtures ship with assets stripped out, and the resulting "Missing files" alert sits over
 * the menu bar. It says nothing about printing, so the tests clear it and move on.
 */
async function dismissImportAlert(page: Page) {
    const alert = page.locator('#modalAlert');

    if (await alert.isVisible().catch(() => false)) {
        await alert.getByRole('button', { name: /accept|aceptar/i }).click();
        await expect(alert).toBeHidden();
    }
}

/**
 * Open File → Print, choose "Activities only (no other content)" and wait for the worksheet to load.
 */
async function openWorksheet(page: Page) {
    await dismissImportAlert(page);
    await page.locator('#dropdownFile').click();

    const entry = page.locator('#navbar-button-export-print');
    await entry.waitFor({ state: 'visible', timeout: 5000 });
    await entry.click();

    // The document is drawn first; the worksheet is chosen once it is, as a user would see it.
    const overlay = page.locator('#printPreviewOverlay');
    await expect(overlay).toHaveAttribute('data-visible', 'true', { timeout: 15000 });
    await expect(overlay).toHaveAttribute('data-busy', 'false', { timeout: 60000 });
    await page.locator('#printOptionsPanel input[name="print-activity-mode"][value="idevices"]').check();

    // The worksheet is generated in memory and handed to the iframe as a blob. Waiting for it to
    // be visible rather than merely attached matters: the overlay keeps the iframe hidden until it
    // loads, and everything inside a hidden frame measures zero.
    const frame = page.frameLocator('.print-preview-iframe');
    await frame.locator('.worksheet').waitFor({ state: 'visible', timeout: 30000 });

    return { overlay, frame };
}

/**
 * A Chromium to print a PDF with, as only Chromium makes PDFs.
 *
 * The page's own browser when it is Chromium; otherwise an installed one, borrowed. A CI job for
 * another browser installs none, so there the caller leaves the paper to the Chromium project.
 *
 * @returns The browser and whether it was borrowed, to close it after; null when there is none
 */
async function chromiumForPdf(page: Page): Promise<{ browser: Browser; borrowed: boolean } | null> {
    const current = page.context().browser()!;
    if (current.browserType().name() === 'chromium') return { browser: current, borrowed: false };
    try {
        return { browser: await chromium.launch(), borrowed: true };
    } catch (error) {
        if (/Executable doesn't exist/.test(String(error))) return null;
        throw error;
    }
}

// Let the print preview finish what it is drawing before the page closes: in Firefox, a page closed
// in the middle of a drawing held up the next test's page past its timeout. The drawing goes on
// after the preview closes, so the overlay's busy flag is not enough to tell.
test.afterEach(async ({ page }) => {
    const idle = () =>
        page.evaluate(() => {
            const preview = (window as any).eXeLearning?.app?.modals?.printpreview;
            return !preview?.generationPromise && !preview?.regenerateTimer;
        });
    await expect.poll(idle, { timeout: 30000 }).toBe(true);
});

test.describe('Print iDevices', () => {
    // Serial: several of these import multi-megabyte fixtures, and running them against one
    // another starves the dev server enough to time out the workarea handshake.
    test.describe.configure({ mode: 'serial' });

    for (const mode of ['idevices', 'in-place', 'appendix']) {
        test(`reports multimedia requirements when every question needs video in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Video-only print regression');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const payload = encryptDataGame(
                JSON.stringify({
                    typeGame: 'Adivina',
                    wordsGame: [{ type: 2, definition: 'Identify the city in the video', word: 'Valencia' }],
                }),
            );
            await page.evaluate(content => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Video activities');
                const block = binding.createBlock(parent.id);
                binding.createComponent(parent.id, block, 'guess', { htmlContent: content });
            }, `<div class="adivina-DataGame js-hidden">${payload}</div>`);

            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);
            const note =
                mode === 'idevices'
                    ? frame.locator('.worksheet-unsupported')
                    : frame.locator('.worksheet-activity-unprintable[data-idevice="guess"]');
            await expect(note).toContainText('Requires multimedia');
            await expect(note).not.toContainText('Invalid or empty activity data');
            if (mode === 'appendix') {
                await expect(frame.locator('.worksheet-activity-reference')).toContainText('See appendix, activity 1');
                await expect(note.locator('.worksheet-activity-title')).toContainText('1.');
            }
        });

        test(`prints literal legacy quiz prompts, case-sensitive hints and wrapped lists in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Legacy worksheet text');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            await page.evaluate(() => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Legacy activities');
                const components = [
                    {
                        type: 'adaptative-quiz',
                        properties: {
                            caseSensitive: true,
                            numRound: 3,
                            questions: [
                                { text: 'Is A<B true?', options: ['Yes', 'No'] },
                                {
                                    typeSelect: 1,
                                    question: 'Sort order',
                                    options: ['Alpha', 'Beta'],
                                },
                                {
                                    typeSelect: 2,
                                    question: 'pH',
                                    solutionWord: 'Acidity < 7 & <script>alert(1)</script>',
                                    percentageShow: 100,
                                },
                                { text: 'Extra question beyond numRound', options: ['X', 'Y'] },
                            ],
                        },
                    },
                    {
                        type: 'scrambled-list',
                        properties: { options: [{ other: 'First' }, { other: ['Second'] }] },
                    },
                ];
                for (const component of components) {
                    const block = binding.createBlock(parent.id);
                    binding.createComponent(parent.id, block, component.type, {
                        htmlContent: '',
                        jsonProperties: JSON.stringify(component.properties),
                    });
                }
            });

            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);
            const quiz = frame.locator('.worksheet-activity[data-idevice="adaptative-quiz"]');
            await expect(quiz.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
            await expect(quiz.locator('.worksheet-item')).toHaveCount(3);
            await expect(quiz.locator('.worksheet-prompt')).toHaveText([
                'Is A<B true?',
                'Sort order',
                'Acidity < 7 & <script>alert(1)</script>',
            ]);
            await expect(frame.locator('body')).not.toContainText('Extra question beyond numRound');
            await expect(quiz.locator('.worksheet-item').nth(0).locator('.worksheet-option-label')).toHaveText([
                'Yes',
                'No',
            ]);
            await expect(quiz.locator('.worksheet-option-box')).toHaveCount(2);
            await expect(quiz.locator('.worksheet-option-line')).toHaveCount(2);
            expect(
                (
                    await quiz.locator('.worksheet-item').nth(1).locator('.worksheet-option-label').allTextContents()
                ).sort(),
            ).toEqual(['Alpha', 'Beta']);
            await expect(quiz.locator('.worksheet-box')).toHaveText(['p', 'H']);
            await expect(quiz.locator('script')).toHaveCount(0);

            const list = frame.locator('.worksheet-activity[data-idevice="scrambled-list"]');
            await expect(list.locator('.worksheet-option-label')).toHaveCount(2);
            expect((await list.locator('.worksheet-option-label').allTextContents()).sort()).toEqual([
                'First',
                'Second',
            ]);
            await expect(list.locator('.worksheet-option-line')).toHaveCount(2);

            if (mode === 'idevices') {
                await page.emulateMedia({ media: 'print' });
                const firstActivityBreak = await quiz.evaluate(el => {
                    const style = window.getComputedStyle(el);
                    return style.breakBefore || style.pageBreakBefore;
                });
                expect(firstActivityBreak).toBe('auto');

                const secondActivityBreak = await list.evaluate(el => {
                    const style = window.getComputedStyle(el);
                    return style.breakBefore || style.pageBreakBefore;
                });
                expect(['page', 'always']).toContain(secondActivityBreak);

                await page.emulateMedia({ media: null });
            }

            if (mode === 'appendix') {
                await page.emulateMedia({ media: 'print' });
                const appendixBreak = await frame.locator('#section-worksheet-appendix').evaluate(el => {
                    const style = window.getComputedStyle(el);
                    return style.breakBefore || style.pageBreakBefore;
                });
                expect(['page', 'always']).toContain(appendixBreak);

                const firstItemBreak = await frame
                    .locator('#section-worksheet-appendix .box-content > :first-child')
                    .evaluate(el => {
                        const style = window.getComputedStyle(el);
                        return style.breakBefore || style.pageBreakBefore;
                    });
                expect(firstItemBreak).toBe('auto');

                const secondItemBreak = await frame
                    .locator('#section-worksheet-appendix .box-content > :not(:first-child)')
                    .first()
                    .evaluate(el => {
                        const style = window.getComputedStyle(el);
                        return style.breakBefore || style.pageBreakBefore;
                    });
                expect(['page', 'always']).toContain(secondItemBreak);

                await page.emulateMedia({ media: null });
            }
        });
    }

    for (const mode of ['idevices', 'in-place', 'appendix']) {
        test(`prints safe form labels, selected card images and stored element groups in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Printed adapter regressions');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const pack = (prefix: string, data: unknown) =>
                `<div class="${prefix}-DataGame">${encryptDataGame(JSON.stringify(data))}</div>`;
            const names = ['Cat', 'Dog', 'Bird'];
            const pictures = names.map(
                name =>
                    'data:image/svg+xml;base64,' +
                    Buffer.from(
                        `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="30"><text x="5" y="20">${name}</text></svg>`,
                    ).toString('base64'),
            );
            const unsafe = '<img src=x onerror="parent.__printRegressionExecuted=true">';
            const script = '<script>parent.__printRegressionExecuted=true</script>';
            const components = [
                {
                    type: 'form',
                    html: '',
                    properties: {
                        msgs: { msgTrue: unsafe, msgFalse: 'False' },
                        questionsData: [
                            { activityType: 'true-false', baseText: '<p>Statement</p>', answer: '1' },
                            {
                                activityType: 'selection',
                                baseText: '<p>Choose</p>',
                                answers: [
                                    [true, 'A<B'],
                                    [false, script],
                                ],
                            },
                            { activityType: 'fill', baseText: '<p>Complete the <u>sentence</u></p>' },
                            {
                                activityType: 'dropdown',
                                baseText: '<p>Choose <u>red</u></p>',
                                wrongAnswersValue: 'blue',
                            },
                        ],
                    },
                },
                {
                    type: 'trueorfalse',
                    html: '',
                    properties: {
                        msgs: { msgTrue: 'True', msgFalse: 'False' },
                        questionsGame: [
                            { question: '<p>First statement</p>' },
                            { question: '<p>Second statement</p>' },
                        ],
                    },
                },
                {
                    type: 'select-media-files',
                    properties: {},
                    html:
                        pack('seleccionamedias', {
                            numberMaxCards: '2',
                            phrasesGame: [
                                {
                                    definition: 'Choose an animal',
                                    cards: names.map(eText => ({ eText, backcolor: '#ff0000' })),
                                },
                            ],
                        }) +
                        pictures
                            .map((src, index) => `<a class="seleccionamedias-LinkImages-0" href="${src}">${index}</a>`)
                            .join(''),
                },
                ...[
                    { groups: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], number: 10 },
                    { groups: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], number: 6 },
                    { groups: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], number: 3 },
                ].map(data => ({
                    type: 'periodic-table',
                    properties: {},
                    html: pack('periodic-table', { ...data, gameType: 2 }),
                })),
                // A Guess whose data its adapter cannot read: the note that stands in for an exercise
                // that could not be built still needs covering in the browser.
                {
                    type: 'guess',
                    properties: {},
                    html: '<div class="adivina-IDevice"><div class="adivina-DataGame js-hidden">not a payload</div></div>',
                },
            ];
            await page.evaluate(components => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Adapter regressions');
                for (const component of components) {
                    const block = binding.createBlock(parent.id);
                    binding.createComponent(parent.id, block, component.type, {
                        htmlContent: component.html,
                        jsonProperties: JSON.stringify(component.properties),
                    });
                }
                // Keep the draw deterministic in this test's isolated page: Dog and Bird survive the cap.
                Math.random = () => 0;
            }, components);
            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);
            const form = frame.locator('[data-idevice="form"]');
            await expect(form.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
            await expect(form.locator('.worksheet-item')).toHaveCount(4);
            await expect(form.locator('.worksheet-gap')).toHaveCount(2);
            await expect(form.locator('.worksheet-option-label')).toHaveText([unsafe, 'False', script, 'A<B']);
            await expect(form.locator('img, script, [onerror]')).toHaveCount(0);
            expect(await page.evaluate(() => '__printRegressionExecuted' in window)).toBe(false);

            const tof = frame.locator('[data-idevice="trueorfalse"]');
            await expect(tof.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
            await expect(tof.locator('.worksheet-item')).toHaveCount(2);
            await expect(tof.locator('.worksheet-option-label')).toHaveText(['True', 'False', 'True', 'False']);

            const cards = frame.locator('[data-idevice="select-media-files"] .worksheet-media-option');
            await expect(cards).toHaveCount(2);
            await expect(
                frame.locator('[data-idevice="select-media-files"] .worksheet-media-option-marked'),
            ).toHaveCount(0);
            for (const [index, name] of ['Dog', 'Bird'].entries()) {
                await expect(cards.nth(index).locator('.worksheet-media-option-text')).toHaveText(name);
                const picture = cards.nth(index).locator('img');
                await expect(picture).toHaveAttribute('src', pictures[index + 1]);
                await expect
                    .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
                    .toBe(true);
            }

            // In the appendix the body keeps a pointer to each exercise, and it carries the same
            // iDevice type as the exercise it points at. The cards are on the exercise.
            const tables = frame.locator(
                '.worksheet-activity[data-idevice="periodic-table"]:not(.worksheet-activity-reference)',
            );
            await expect(tables).toHaveCount(3);
            await expect(tables.nth(0).locator('.worksheet-element-card')).toHaveCount(10);
            const alkali = await tables.nth(1).locator('.worksheet-element-number').allTextContents();
            expect(alkali.map(Number).sort((a, b) => a - b)).toEqual([3, 11, 19, 37, 55, 87]);
            const actinides = await tables.nth(2).locator('.worksheet-element-number').allTextContents();
            expect(actinides).toHaveLength(3);
            expect(actinides.every(number => Number(number) >= 89 && Number(number) <= 103)).toBe(true);

            // The one activity here that could not be built is still accounted for, in the same words
            // on either path: the worksheet lists it at the end, the document stands a note where
            // the activity was.
            const accounted =
                mode === 'idevices'
                    ? frame.locator('.worksheet-unsupported')
                    : frame.locator('.worksheet-activity-unprintable[data-idevice="guess"]');
            await expect(accounted).toContainText('Invalid or empty activity data');
        });
    }

    for (const mode of ['idevices', 'in-place', 'appendix']) {
        test(`prints rubric identity fields and current instruction images in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Rubric and instruction regressions');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const pictureId = 'd60f409d-a1cc-4a34-a56c-d9e8c042afab';
            const components = [
                {
                    type: 'rubric',
                    html:
                        '<div class="exe-rubrics-instructions"><table class="exe-table"><tr><td>Read each criterion</td></tr></table></div>' +
                        '<div class="rubric"><table class="exe-table"><thead><tr><th></th><th>Good</th></tr></thead>' +
                        '<tbody><tr><th>Content</th><td>Complete <span>(4)</span></td></tr></tbody></table>' +
                        '<ul class="exe-rubrics-strings"><li class="activity">Activity</li><li class="name">Learner name</li>' +
                        '<li class="date">Assessment date</li><li class="score">Score</li></ul></div>',
                },
                ...[
                    ['electrical-circuits', 'electrical-circuits'],
                    ['3dmol', 'dmole'],
                ].map(([type, prefix]) => ({
                    type,
                    html:
                        `<div class="${prefix}-instructions"><p>Current diagram <img src="asset://${pictureId}"></p></div>` +
                        `<div class="${prefix}-DataGame">${encryptDataGame(
                            JSON.stringify({
                                instructionsExe: escape('<img src="blob:https://old.example/expired">'),
                                selectsGame: [{ quextion: 'Question', options: ['A', 'B'], numberOptions: 2 }],
                            }),
                        )}</div>`,
                })),
            ];
            await page.evaluate(
                async ({ components, pictureId }) => {
                    const bridge = (window as any).eXeLearning.app.project._yjsBridge;
                    const binding = bridge.structureBinding;
                    const parent = binding.createPage('Printable rubric and diagrams');
                    for (const component of components) {
                        const block = binding.createBlock(parent.id);
                        binding.createComponent(parent.id, block, component.type, { htmlContent: component.html });
                    }
                    const blob = new Blob(
                        [
                            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>',
                        ],
                        { type: 'image/svg+xml' },
                    );
                    await bridge.assetManager.putAsset({
                        id: pictureId,
                        filename: 'diagram.svg',
                        mime: blob.type,
                        size: blob.size,
                        blob,
                    });
                },
                { components, pictureId },
            );
            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);
            const rubric = frame.locator('.worksheet-rubric');
            await expect(rubric.locator('tbody th')).toHaveText('Content');
            await expect(rubric.locator('tbody td')).toContainText('Complete');
            const fields = rubric.locator('.worksheet-rubric-field');
            // The worksheet asks for the date in its own header, so there the rubric drops its date
            // and keeps its name, under the activity it names.
            await expect(fields).toHaveCount(mode === 'idevices' ? 3 : 4);
            await expect(fields.nth(1)).toContainText('Learner name');
            if (mode === 'idevices') {
                await expect(frame.locator('.worksheet-fields')).toBeVisible();
                await expect(fields.filter({ hasText: 'Assessment date' })).toHaveCount(0);
            } else await expect(fields.filter({ hasText: 'Assessment date' })).toBeVisible();
            for (const type of ['electrical-circuits', '3dmol']) {
                const picture = frame.locator(`[data-idevice="${type}"] .worksheet-instructions img`);
                await expect(picture).toHaveAttribute('src', /^blob:/);
                await expect
                    .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
                    .toBe(true);
            }
        });
    }

    for (const mode of ['idevices', 'in-place', 'appendix']) {
        test(`prints a checklist as a list to fill in by hand in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Printable checklist');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const longCriterion =
                'Explain the steps followed and check that every part of the activity is complete. '.repeat(5);
            const picture =
                'data:image/svg+xml,' +
                encodeURIComponent(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="200"><rect width="1400" height="200" fill="gray"/></svg>',
                );
            // Each item kind, including long wording and an oversized illustration. An unreadable
            // criterion must be reported and must not add points to the printed score.
            const html =
                '<div class="listacotejo-IDevice"><div class="listacotejo-DataGame js-hidden">' +
                encryptDataGame(
                    JSON.stringify({
                        typeGame: 'Cotejo',
                        title: 'Unit checklist',
                        userData: true,
                        useScore: true,
                        saveData: true,
                        levels: [
                            { type: '3', nivel: '0', item: 'Heading item', points: '' },
                            { type: '0', nivel: '1', item: longCriterion, points: '5' },
                            {
                                type: '1',
                                nivel: '1',
                                item: `${longCriterion}<img src="${picture}" width="1400" height="200">`,
                                points: '',
                            },
                            { type: '2', nivel: '1', item: 'Selection item', points: '10' },
                            { type: '0', nivel: '1', item: '<math><mi>x</mi></math>', points: '100' },
                        ],
                        msgs: {
                            msgName: 'Learner name',
                            msgDate: 'Checklist date',
                            msgScore: 'Score',
                            msgPoints: 'points',
                            msgDone: 'Done',
                            msgInProgress: 'In progress',
                            msgUnrealized: 'Not completed',
                            msgSave: 'Download',
                            msgReboot: 'Restart',
                        },
                    }),
                ) +
                '</div></div>';
            await page.evaluate(html => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Printable checklist');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'checklist', { htmlContent: html });
            }, html);

            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);

            const checklist = frame.locator('.worksheet-checklist');
            await expect(checklist.locator('.worksheet-checklist-title')).toHaveText('Unit checklist');
            const items = checklist.locator('.worksheet-checklist-item');
            await expect(items).toHaveCount(4);
            // The heading marks nothing; the box and the text item get a box; the selection one its
            // states written out, each with a dotted blank before it to write in.
            await expect(items.nth(0).locator('.worksheet-option-box')).toHaveCount(0);
            await expect(items.nth(1).locator('.worksheet-option-box')).toHaveCount(1);
            await expect(items.nth(1)).toContainText('(5 points)');
            await expect(items.nth(2).locator('.worksheet-checklist-line')).toBeVisible();
            await expect(items.nth(3).locator('.worksheet-checklist-state')).toHaveText([
                'Done',
                'In progress',
                'Not completed',
            ]);
            await expect(items.nth(3).locator('.worksheet-option-box')).toHaveCount(0);
            const blanks = items.nth(3).locator('.worksheet-checklist-state .worksheet-checklist-blank');
            await expect(blanks).toHaveCount(3);
            for (const blank of await blanks.all()) {
                await expect(blank).toHaveCSS('border-bottom-style', 'dotted');
                expect((await blank.boundingBox())?.width).toBeGreaterThan(30);
            }
            await expect(checklist.locator('.worksheet-checklist-score')).toContainText('Score:');
            await expect(checklist.locator('.worksheet-checklist-score')).toContainText('/ 15');
            await expect(frame.locator('.worksheet-unsupported')).toContainText('Invalid or empty activity data');
            await expect(frame.locator('.worksheet-unsupported')).toContainText('(1)');

            // Check actual geometry in both preview and print media. A long criterion must wrap
            // beside its box, and an image must fit the available width without distortion.
            for (const media of ['screen', 'print'] as const) {
                await page.emulateMedia({ media });
                for (const index of [1, 2]) {
                    const geometry = await items.nth(index).evaluate(row => {
                        const box = row.querySelector('.worksheet-option-box')!.getBoundingClientRect();
                        const text = row.querySelector('.worksheet-checklist-text')!;
                        const bounds = text.getBoundingClientRect();
                        return {
                            boxRight: box.right,
                            boxTop: box.top,
                            boxBottom: box.bottom,
                            textLeft: bounds.left,
                            textTop: bounds.top,
                            lineHeight: Number.parseFloat(getComputedStyle(text).lineHeight),
                        };
                    });
                    expect(geometry.boxRight).toBeLessThanOrEqual(geometry.textLeft);
                    expect(geometry.boxBottom).toBeGreaterThan(geometry.textTop);
                    expect(Math.abs(geometry.boxTop - geometry.textTop)).toBeLessThan(geometry.lineHeight);
                }
                const illustration = await items
                    .nth(2)
                    .locator('img')
                    .evaluate(img => {
                        const bounds = img.getBoundingClientRect();
                        const row = img.closest('.worksheet-checklist-item')!.getBoundingClientRect();
                        return { right: bounds.right, rowRight: row.right, ratio: bounds.width / bounds.height };
                    });
                expect(illustration.right).toBeLessThanOrEqual(illustration.rowRight + 1);
                expect(illustration.ratio).toBeCloseTo(7, 1);
            }
            await page.emulateMedia({ media: 'screen' });
            // The worksheet asks for the name and date in its own header, so there the checklist asks
            // for neither.
            const fields = checklist.locator('.worksheet-checklist-field:not(.worksheet-checklist-score)');
            await expect(fields).toHaveText(mode === 'idevices' ? [] : ['Learner name:', 'Checklist date:']);
            // Nothing of the on-screen checklist is left to print: no switches, drop-down or buttons.
            await expect(frame.locator('.CTJP-MainContainer, .toggle-input, select, .CTJP-Capture')).toHaveCount(0);
        });
    }

    test('prints where to find what a challenge embedded, and where each of its links goes', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        // Issue #2634: each challenge pointed at a Genially, and the paper showed a blank instead.
        const uuid = await createProject(page, 'Printable challenge');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        const genially = 'https://view.genial.ly/5bb353835b64ad591a0c0924';
        const article = 'https://es.wikipedia.org/wiki/Gusto';
        const html =
            '<div class="desafio-IDevice"><div class="desafio-ChallengeDescription">' +
            `<p>Revisa la siguiente información:</p><div><iframe src="${genially}" width="1200" height="675"></iframe></div>` +
            `<p>Lee <a href="${article}">este artículo</a></p></div>` +
            '<div class="desafio-DataGame js-hidden">' +
            encryptDataGame(
                JSON.stringify({
                    typeGame: 'desafio',
                    desafioTitle: 'Pandemia',
                    desafioDescription: '<p>Averigua qué pandemia fue</p>',
                    desafioSolution: 'Gripe',
                    challengesGame: [{ title: 'Primer reto', description: '', solution: 'Dulce' }],
                    msgs: { msgChallenge: 'Reto' },
                }),
            ) +
            '</div></div>';
        await page.evaluate(html => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Printable challenge');
            binding.createComponent(parent.id, binding.createBlock(parent.id), 'challenge', { htmlContent: html });
        }, html);

        // Chromium resolves attr(href) into one string; Firefox before 159 reports it unresolved, and
        // Firefox 159 resolves it but keeps the strings apart. Joining adjacent strings covers all three.
        const showsArticle = /\[(https:\/\/es\.wikipedia\.org\/wiki\/Gusto|" attr\(href\) ")\]/;
        const afterContent = (anchor: Locator) =>
            anchor.evaluate(a => getComputedStyle(a, '::after').content.replace(/"\s+"/g, '')).catch(() => null);

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'in-place');
        const exercise = frame.locator('.worksheet-activity[data-idevice="challenge"]');
        const embed = exercise.locator('.worksheet-embed-address');
        const link = exercise.locator(`a[href="${article}"]`);
        // The address stands where the Genially was, and is not written after itself again.
        await expect(embed).toHaveText(genially);
        await expect(embed).toBeVisible();
        expect(await afterContent(embed.locator('a'))).toBe('none');
        await expect(link).toHaveText('este artículo');
        expect(await afterContent(link)).toMatch(showsArticle);

        // Show link URLs takes the address off the link, but not the one the Genially left, which
        // is all there is of it.
        const linkUrls = page.locator('#printOptLinkUrls');
        await linkUrls.uncheck();
        await expect.poll(() => afterContent(link), { timeout: 30000 }).toBe('none');
        await waitForPreview(page);
        await expect(embed).toHaveText(genially);
        await expect(embed).toBeVisible();

        // The worksheet has no such option and writes both out, as the box, ticked, says too.
        const { frame: sheet } = await choosePrintOption(page, 'idevices');
        await expect(linkUrls).toBeDisabled();
        await expect(linkUrls).toBeChecked();
        const sheetEmbed = sheet.locator('.worksheet-activity[data-idevice="challenge"] .worksheet-embed-address');
        await expect(sheetEmbed).toHaveText(genially);
        await expect(sheetEmbed).toBeVisible();
        expect(await afterContent(sheetEmbed.locator('a'))).toBe('none');
        expect(await afterContent(sheet.locator(`a[href="${article}"]`))).toMatch(showsArticle);

        // Back in the document, the box is the user's choice again.
        await choosePrintOption(page, 'in-place');
        await expect(linkUrls).toBeEnabled();
        await expect(linkUrls).not.toBeChecked();
    });

    test('keeps linked answers hidden when an embed precedes a gap', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Linked answer print regression');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        const source = 'https://example.org/map';
        const sentence = (answer: string) =>
            `<p>Capital: <a href="https://es.wikipedia.org/wiki/Toledo">` +
            `<iframe src="${source}"></iframe>${answer}</a>.</p>`;
        const components = [
            {
                type: 'form',
                html: '',
                properties: { questionsData: [{ activityType: 'fill', baseText: sentence('<u>Toledo</u>') }] },
            },
            {
                type: 'complete',
                html:
                    '<div class="completa-IDevice"><div class="completa-DataGame js-hidden">' +
                    encryptDataGame(
                        JSON.stringify({ typeGame: 'Completa', type: 0, textText: escape(sentence('@@Toledo@@')) }),
                    ) +
                    '</div></div>',
                properties: {},
            },
        ];
        await page.evaluate(components => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Linked answer regression');
            for (const component of components) {
                binding.createComponent(parent.id, binding.createBlock(parent.id), component.type, {
                    htmlContent: component.html,
                    jsonProperties: JSON.stringify(component.properties),
                });
            }
        }, components);

        await openPrintPanel(page);
        for (const mode of ['in-place', 'appendix', 'idevices']) {
            const { frame } = await choosePrintOption(page, mode);
            for (const media of ['screen', 'print'] as const) {
                await page.emulateMedia({ media });
                for (const type of ['form', 'complete']) {
                    // In the appendix the body keeps a pointer to the exercise, with the same type.
                    const exercise = frame.locator(
                        `.worksheet-activity[data-idevice="${type}"]:not(.worksheet-activity-reference)`,
                    );
                    await expect(exercise.locator('.worksheet-gap')).toHaveCount(1);
                    await expect(exercise.locator('.worksheet-embed-address')).toHaveText(source);
                    await expect(exercise.locator('.worksheet-embed-address')).toBeVisible();
                    // An empty anchor still prints its href through ::after, so text alone is insufficient.
                    await expect(exercise.locator('a')).toHaveCount(0);
                    await expect(exercise).not.toContainText('Toledo');
                }
            }
            await page.emulateMedia({ media: null });
        }
    });

    test('waits for real molecule surfaces and reuses the viewer across print previews', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        // Without WebGL no molecule is drawn, as with Firefox on the GPU-less CI runners.
        // https://github.com/exelearning/exelearning/issues/2547
        test.skip(!(await hasWebGL(page)), 'This browser has no WebGL to draw the molecules with (issue #2547)');
        const uuid = await createProject(page, 'Molecule capture regressions');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        // Observe the bundled viewer while leaving its WebGL and surface workers intact.
        await page.route('**/3dmol/export/3Dmol-min.js', async route => {
            const response = await route.fetch();
            expect(response.ok()).toBe(true);
            const probe = `;(() => {
                const state = window.__moleculeCaptureProbe = { viewers: new Set(), surfaces: [], captures: 0 };
                const prototype = window.$3Dmol.GLViewer.prototype;
                const pngURI = prototype.pngURI;
                prototype.pngURI = function() {
                    state.viewers.add(this);
                    state.captures++;
                    const surfaces = Object.values(this.surfaces).flat();
                    if (surfaces.length) state.surfaces.push(surfaces.every(surface => surface.done));
                    return pngURI.call(this);
                };
            })();`;
            await route.fulfill({ response, body: `${await response.text()}\n${probe}` });
        });
        const modelData = readFileSync(
            path.join('public', 'files', 'perm', 'idevices', 'base', '3dmol', 'export', 'GLC_ideal.sdf'),
            'utf8',
        );
        const html = `<div class="dmole-DataGame">${encryptDataGame(
            JSON.stringify({
                selectsGame: ['stick', 'surface'].map(modelStyle => ({
                    modelData,
                    modelFormat: 'sdf',
                    modelStyle,
                    quextion: 'Count the atoms',
                    options: ['Six', 'Twelve'],
                    numberOptions: 2,
                })),
            }),
        )}</div>`;
        await page.evaluate(html => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Molecules');
            const block = binding.createBlock(parent.id);
            binding.createComponent(parent.id, block, '3dmol', { htmlContent: html });
        }, html);
        for (let preview = 0; preview < 2; preview++) {
            const { overlay, frame } = await openWorksheet(page);
            const images = frame.locator('[data-idevice="3dmol"] .worksheet-media img');
            await expect(images).toHaveCount(2);
            for (const image of await images.all()) {
                await expect(image).toHaveAttribute('src', /^data:image\/png/);
                await expect
                    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
                    .toBe(true);
            }
            await overlay.locator('.print-preview-close-btn').click();
            await expect(overlay).toHaveAttribute('data-visible', 'false');
            // Let the real ResizeObserver see the detached stage before reopening the preview.
            // The next first question uses sticks, so no asynchronous surface can mask a zero-size canvas.
            await page.waitForFunction(() => {
                const state = (
                    window as unknown as {
                        __moleculeCaptureProbe: { viewers: Set<{ getCanvas(): HTMLCanvasElement }> };
                    }
                ).__moleculeCaptureProbe;
                return [...state.viewers].every(viewer => viewer.getCanvas().width === 0);
            });
        }
        const state = await page.evaluate(() => {
            const state = (
                window as unknown as {
                    __moleculeCaptureProbe: { viewers: Set<unknown>; surfaces: boolean[]; captures: number };
                }
            ).__moleculeCaptureProbe;
            return { viewers: state.viewers.size, surfaces: state.surfaces, captures: state.captures };
        });
        // Each opening draws the molecules twice, two of them each time: the worksheet is reached
        // through the document, whose appendix holds the same exercise.
        expect(state).toEqual({ viewers: 1, surfaces: [true, true, true, true], captures: 8 });

        // Left out, the activity has no exercise to hold a picture, so none is drawn for it.
        const { overlay, frame } = await openWorksheet(page);
        await expect(frame.locator('[data-idevice="3dmol"] .worksheet-media img')).toHaveCount(2);
        const captures = () =>
            page.evaluate(
                () =>
                    (window as unknown as { __moleculeCaptureProbe: { captures: number } }).__moleculeCaptureProbe
                        .captures,
            );
        const drawn = await captures();
        await page.locator('#printOptionsPanel input[name="print-activity-mode"][value="omit"]').check();
        await expect(frame.locator('.dmole-DataGame, [data-idevice="3dmol"]')).toHaveCount(0, { timeout: 30000 });
        await expect(overlay).toHaveAttribute('data-busy', 'false', { timeout: 60000 });
        expect(await captures()).toBe(drawn);
    });

    for (const idevice of [
        'az-quiz-game',
        'guess',
        'quick-questions',
        'quick-questions-multiple-choice',
        'hidden-image',
        'word-search',
    ] as const) {
        for (const mode of ['idevices', 'in-place', 'appendix']) {
            test(`keeps ${idevice} illustrations inside two columns in ${mode} mode`, async ({
                authenticatedPage: page,
                createProject,
            }) => {
                const uuid = await createProject(page, 'Two-column illustrated questions');
                await gotoWorkarea(page, uuid);
                await waitForAppReady(page);
                const picture = await page.evaluate(() => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 400;
                    canvas.height = 300;
                    const context = canvas.getContext('2d')!;
                    context.fillStyle = '#bbccee';
                    context.fillRect(0, 0, 400, 300);
                    return canvas.toDataURL('image/png');
                });
                const prefix = {
                    guess: 'adivina',
                    'az-quiz-game': 'rosco',
                    'quick-questions': 'quext',
                    'quick-questions-multiple-choice': 'selecciona',
                    'hidden-image': 'hiddenimage',
                    'word-search': 'sopa',
                }[idevice];
                const questions = [
                    { type: 1, quextion: 'First illustration', question: 'First illustration', url: picture },
                    {
                        type: 0,
                        quextion: `<p>Natural size</p><img src="${picture}">`,
                        question: `<p>Natural size</p><img src="${picture}">`,
                    },
                    {
                        type: 3,
                        quextion: 'Small illustration',
                        question: `<p>Small illustration</p><img src="${picture}" width="40" height="30">`,
                        eText: escape(`<img src="${picture}" width="40" height="30">`),
                    },
                    {
                        type: 3,
                        quextion: 'Last illustration',
                        question: `<p>Last illustration</p><img src="${picture}" width="400" height="300">`,
                        eText: escape(`<img src="${picture}" width="400" height="300">`),
                        options: [`<img src="${picture}" width="400" height="300">`, 'No'],
                    },
                ].map(question => ({
                    numberOptions: 2,
                    solution: 0,
                    options: ['Yes', 'No'],
                    ...question,
                }));
                const html = `<div class="${prefix}-DataGame">${encryptDataGame(
                    JSON.stringify({
                        letters: 'ABCD',
                        optionsRamdon: false,
                        percentajeQuestions: 100,
                        percentageShow: 0,
                        answersRamdon: false,
                        questionsGame:
                            idevice === 'quick-questions' || idevice === 'hidden-image' ? questions : undefined,
                        selectsGame: idevice === 'quick-questions-multiple-choice' ? questions : undefined,
                        wordsGame:
                            idevice === 'guess'
                                ? [
                                      {
                                          word: 'ABCDEFGHIJKLMNOPQRSTUVWX',
                                          type: 1,
                                          definition: 'First illustration',
                                          url: picture,
                                      },
                                      {
                                          word: 'BEE',
                                          type: 3,
                                          definition: 'Natural size',
                                          eText: escape(`<img src="${picture}">`),
                                      },
                                      {
                                          word: 'CAT',
                                          type: 3,
                                          definition: 'Small illustration',
                                          eText: escape(`<img src="${picture}" width="40" height="30">`),
                                      },
                                      {
                                          word: 'DOG',
                                          type: 3,
                                          definition: 'Last illustration',
                                          eText: escape(`<img src="${picture}" width="400" height="300">`),
                                      },
                                  ]
                                : [
                                      {
                                          word: 'ANT',
                                          definition: `<p>First illustration</p><img src="${picture}" width="400" height="300">`,
                                      },
                                      { word: 'BEE', definition: `<p>Natural size</p><img src="${picture}">` },
                                      {
                                          word: 'CAT',
                                          definition: `<p>Small illustration</p><img src="${picture}" width="40" height="30">`,
                                      },
                                      {
                                          word: 'DOG',
                                          definition: `<p>Last illustration</p><img src="${picture}" width="400" height="300">`,
                                      },
                                  ],
                    }),
                )}</div>`;
                await page.evaluate(
                    ({ htmlContent, idevice }) => {
                        const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                        const parent = binding.createPage('Illustrated clues');
                        binding.createComponent(parent.id, binding.createBlock(parent.id), idevice, { htmlContent });
                    },
                    { htmlContent: html, idevice },
                );
                await openPrintPanel(page);
                const { frame } = await choosePrintOption(page, mode);
                await page.emulateMedia({ media: 'print' });
                await page.locator('.print-preview-iframe').evaluate((iframe: HTMLIFrameElement) => {
                    iframe.style.width = '180mm';
                });
                const activity = frame.locator(`[data-idevice="${idevice}"]`);
                const pictures = activity.locator('.worksheet-item img');
                await expect(pictures).toHaveCount(
                    idevice === 'quick-questions' ||
                        idevice === 'quick-questions-multiple-choice' ||
                        idevice === 'hidden-image'
                        ? 5
                        : 4,
                );
                for (const picture of await pictures.all()) {
                    await expect
                        .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
                        .toBe(true);
                }
                const geometry = await pictures.evaluateAll(images =>
                    images.map(image => {
                        const bounds = image.getBoundingClientRect();
                        const prompt = image.parentElement!.getBoundingClientRect();
                        return {
                            width: bounds.width,
                            height: bounds.height,
                            left: bounds.left - prompt.left,
                            right: prompt.right - bounds.right,
                        };
                    }),
                );
                for (const bounds of geometry) {
                    expect(bounds.width).toBeGreaterThan(0);
                    expect(bounds.left).toBeGreaterThanOrEqual(-1);
                    expect(bounds.right).toBeGreaterThanOrEqual(-1);
                    expect(Math.abs(bounds.width / bounds.height - 4 / 3)).toBeLessThan(0.02);
                }
                // Small author-sized pictures should not be enlarged to fill a column.
                expect(geometry[2].width).toBeCloseTo(40, 0);
                expect(geometry[0].width).toBeLessThan(400);
                const positions = await activity.locator('.worksheet-item').evaluateAll(items =>
                    items.map(item => {
                        const bounds = item.getBoundingClientRect();
                        return { x: bounds.x, y: bounds.y, overflow: item.scrollWidth - item.clientWidth };
                    }),
                );
                expect(positions).toHaveLength(4);
                expect(positions[0].x).toBeLessThan(positions[1].x);
                expect(Math.abs(positions[0].y - positions[1].y)).toBeLessThan(1);
                expect(positions[2].y).toBeGreaterThan(positions[0].y);
                expect(Math.abs(positions[2].y - positions[3].y)).toBeLessThan(1);
                for (const position of positions) expect(position.overflow).toBeLessThanOrEqual(1);
                if (idevice === 'guess') {
                    await expect(activity.locator('.worksheet-items')).not.toHaveClass(/worksheet-items-plain/);
                    await expect(activity.locator('.worksheet-item').first().locator('.worksheet-box')).toHaveCount(24);
                }
                if (
                    idevice === 'quick-questions' ||
                    idevice === 'quick-questions-multiple-choice' ||
                    idevice === 'hidden-image'
                ) {
                    await expect(activity.locator('.worksheet-items')).not.toHaveClass(/worksheet-items-plain/);
                    await expect(activity.locator('.worksheet-option-box')).toHaveCount(8);
                    await expect(activity.locator('.worksheet-option').first()).toHaveText('Yes');
                    await expect(activity.locator('.worksheet-option').last()).toHaveText('No');
                }
            });
        }
    }

    for (const mode of ['idevices', 'in-place']) {
        test(`preserves sorting statements and printable clues in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Sorting and ring print regressions');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const pack = (prefix: string, data: unknown) =>
                `<div class="${prefix}-DataGame">${encryptDataGame(JSON.stringify(data))}</div>`;
            const cards = Array.from({ length: 10 }, (_, index) => ({
                type: 2,
                eText: index < 5 ? `Heading ${index + 1}` : `Answer ${index - 4}`,
                url: '',
            }));
            const components = [
                {
                    type: 'sort',
                    html: pack('ordena', {
                        type: 1,
                        gameColumns: 5,
                        orderedColumns: true,
                        phrasesGame: [
                            { definition: 'Arrange by increasing age', cards },
                            {
                                definition: 'Unprintable round',
                                cards: [{ type: 0, eText: '', url: '', audio: 'sound.mp3' }, ...cards.slice(1)],
                            },
                        ],
                    }),
                },
                {
                    type: 'az-quiz-game',
                    html: pack('rosco', {
                        letters: 'DC',
                        wordsGame: [
                            { word: 'DOG', type: 0, definition: '<audio controls></audio>', url: '' },
                            { word: 'CAT', type: 0, definition: 'A small feline', url: '' },
                        ],
                    }),
                },
            ];
            await page.evaluate(components => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Printable regressions');
                for (const component of components) {
                    const block = binding.createBlock(parent.id);
                    binding.createComponent(parent.id, block, component.type, { htmlContent: component.html });
                }
            }, components);
            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);
            const sort = frame.locator('[data-idevice="sort"]');
            await expect(sort.locator('.worksheet-prompt')).toHaveText('Arrange by increasing age');
            await expect(sort.locator('.worksheet-order-heading')).toHaveText(
                Array.from({ length: 5 }, (_, index) => `Heading ${index + 1}`),
            );
            await expect(sort.locator('.worksheet-line')).toHaveCount(5);
            const warnings = frame.locator('.worksheet-unsupported');
            await expect(warnings).toHaveCount(mode === 'idevices' ? 1 : 2);
            for (const warning of await warnings.all()) await expect(warning).toBeVisible();
            const ring = frame.locator('[data-idevice="az-quiz-game"]');
            await expect(ring.locator('.worksheet-item')).toHaveCount(1);
            await expect(ring.locator('.worksheet-prompt')).toContainText('A small feline');
            await expect(ring.locator('.worksheet-ring-active')).toHaveText('C');

            await page.emulateMedia({ media: 'print' });
            await page.locator('.print-preview-iframe').evaluate((iframe: HTMLIFrameElement) => {
                // A4's content width with the worksheet's 15 mm margins.
                iframe.style.width = '180mm';
            });
            const geometry = await sort.locator('.worksheet-order').evaluate(list => {
                const bounds = list.getBoundingClientRect();
                return [...list.querySelectorAll('.worksheet-order-card')].map(card => {
                    const box = card.getBoundingClientRect();
                    const line = card.querySelector('.worksheet-line')?.getBoundingClientRect();
                    return {
                        left: box.left - bounds.left,
                        right: bounds.right - box.right,
                        top: box.top,
                        width: box.width,
                        lineWidth: line?.width,
                    };
                });
            });
            expect(geometry).toHaveLength(10);
            for (const box of geometry) {
                expect(box.left).toBeGreaterThanOrEqual(-1);
                expect(box.right).toBeGreaterThanOrEqual(-1);
                if (box.lineWidth !== undefined) expect(Math.abs(box.lineWidth - box.width)).toBeLessThan(1);
            }
            expect(new Set(geometry.slice(0, 5).map(box => Math.round(box.top))).size).toBe(1);
        });
    }

    test('builds a worksheet from the activities in the project', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const { frame } = await openWorksheet(page);

        // One printable item per question, each with its own answer space. Counted inside the
        // Guess activity the numbers describe: the fixture holds other activities too, and every
        // adapter that lands adds its own items to the sheet.
        const guess = frame.locator('.worksheet-activity[data-idevice="guess"]');
        await expect(guess.locator('.worksheet-item')).toHaveCount(EXPECTED_QUESTIONS);
        await expect(guess.locator('.worksheet-answer')).toHaveCount(EXPECTED_QUESTIONS);

        // One box per character of the solution, grouped by word.
        await expect(guess.locator('.worksheet-box')).toHaveCount(EXPECTED_BOXES);
        await expect(guess.locator('.worksheet-box-group')).toHaveCount(EXPECTED_GROUPS);
    });

    test('gives away some letters as hints but not the whole solution', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const { frame } = await openWorksheet(page);

        // The activity gives away 35% of each solution, so both kinds of box must be present:
        // all-empty would mean the setting is ignored, all-filled would print the answers.
        const filled = await frame.locator('.worksheet-box-filled').count();
        expect(filled).toBeGreaterThan(0);
        expect(filled).toBeLessThan(EXPECTED_BOXES);

        // A hint box carries exactly one character; an empty one carries none.
        await expect(frame.locator('.worksheet-box-filled').first()).not.toBeEmpty();

        // Case follows the activity, which is not case sensitive here.
        const firstHint = await frame.locator('.worksheet-box-filled').first().textContent();
        expect(firstHint?.trim()).toBe(firstHint?.trim().toUpperCase());
    });

    test('prints the questions, not the game board', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const { frame } = await openWorksheet(page);

        // The clue is what the student reads; the solution is never spelled out, in either case.
        // Scoped to the Guess activity: other activities on this sheet have prompts of their own.
        const guess = frame.locator('.worksheet-activity[data-idevice="guess"]');
        await expect(guess.locator('.worksheet-prompt').first()).toContainText(
            'Frase fija para nombrar a los personajes',
        );
        await expect(frame.locator('.worksheet')).not.toContainText('Epíteto épico');
        await expect(frame.locator('.worksheet')).not.toContainText('EPÍTETO ÉPICO');

        // None of the interactive chrome should survive into the worksheet.
        await expect(frame.locator('.adivina-IDevice')).toHaveCount(0);
        await expect(frame.locator('.adivina-DataGame')).toHaveCount(0);
    });

    test('groups the activities under their page title', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const { frame } = await openWorksheet(page);

        // The fixture's five activities — a rubric, a checklist, two forms and the Guess — sit on
        // five pages, and each page prints its own heading.
        const pageTitles = frame.locator('.worksheet-page-title');
        await expect(pageTitles).toHaveCount(5);
        for (const title of await pageTitles.all()) await expect(title).not.toBeEmpty();

        // What this is really here for: no activity floats outside a page section. Counting both
        // ways keeps that true however many activities a new adapter adds to the sheet.
        const activities = await frame.locator('.worksheet-activity').count();
        expect(activities).toBe(5);
        await expect(frame.locator('.worksheet-page .worksheet-activity')).toHaveCount(activities);
    });

    test('keeps accented characters intact', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const { frame } = await openWorksheet(page);

        // Mojibake here means the payload was decoded with the wrong unescaping.
        const worksheet = frame.locator('.worksheet');
        await expect(worksheet).toContainText('é');
        await expect(worksheet).not.toContainText('Ã©');
    });

    test('is reached from the print preview, as the File menu has no entry of its own for it', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Worksheet from the preview');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(
            guess => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Activities');
                binding.createComponent(parent.id, binding.createBlock(parent.id, 'Riddles'), 'guess', {
                    htmlContent: guess,
                });
            },
            `<div class="adivina-IDevice"><div class="adivina-DataGame js-hidden">${encryptDataGame(
                JSON.stringify({
                    wordsGame: [{ word: 'sun', definition: 'A star', type: 0 }],
                    percentajeQuestions: 100,
                }),
            )}</div></div>`,
        );

        await page.locator('#dropdownFile').click();
        await expect(page.locator('#navbar-button-export-print')).toBeVisible();
        await expect(page.locator('#navbar-button-print-idevices')).toHaveCount(0);
        await page.keyboard.press('Escape');

        const { overlay, frame } = await openWorksheet(page);
        await expect(overlay.locator('.print-preview-title-text')).toHaveText('Print iDevices');
        await expect(frame.locator('.worksheet')).toContainText('A star');
    });

    test('titles the overlay for the worksheet and restores it afterwards', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const { overlay } = await openWorksheet(page);

        await expect(overlay.locator('.print-preview-title-text')).toHaveText('Print iDevices');

        await overlay.locator('.print-preview-close-btn').click();
        await expect(overlay).toHaveAttribute('data-visible', 'false');

        // The plain print preview shares this overlay, so its heading must come back.
        await page.locator('#dropdownFile').click();
        await page.locator('#navbar-button-export-print').click();

        await expect(overlay).toHaveAttribute('data-visible', 'true', { timeout: 15000 });
        await expect(overlay.locator('.print-preview-title-text')).toHaveText('Print preview');
    });

    /**
     * One test rather than several: the crossword fixture is 22 MB, and importing it from more
     * than one worker at a time starves the server enough to time out the workarea handshake.
     * Every crossword assertion is about the same rendered worksheet anyway.
     */
    test('prints a crossword as a grid above its illustrated, numbered clues', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Print iDevices Crossword');

        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        // Its crossword asks 100% of its questions at difficulty 100, which gives no letters
        // away, and its clues are illustrated.
        await openElpFile(page, CROSSWORD_FIXTURE);

        const { frame } = await openWorksheet(page);

        const activity = frame
            .locator('.worksheet-activity')
            .filter({ has: frame.locator('.worksheet-grid') })
            .first();

        // A grid of cells, with gaps where the puzzle is blocked.
        await expect(activity.locator('.worksheet-grid')).toBeVisible();
        expect(await activity.locator('.worksheet-grid-cell').count()).toBeGreaterThan(0);
        expect(await activity.locator('.worksheet-grid-gap').count()).toBeGreaterThan(0);

        // Difficulty 100 gives nothing away, so a cell holds at most its clue number.
        await expect(activity.locator('.worksheet-grid-cell').first()).toHaveText(/^\d*$/);

        // Clues are numbered from one and answer into the grid, not into boxes of their own.
        const clues = activity.locator('.worksheet-item');
        expect(await clues.count()).toBeGreaterThan(1);
        const numbers = (await clues.evaluateAll(items => items.map(item => item.getAttribute('value')))).map(Number);
        expect(Math.min(...numbers)).toBe(1);
        await expect(activity.locator('.worksheet-answer')).toHaveCount(0);

        // Across on the left and down on the right, each column in number order, split by a rule.
        const columns = activity.locator('.worksheet-clue-column');
        await expect(columns).toHaveCount(2);
        for (const column of await columns.all()) {
            const inColumn = (
                await column
                    .locator('.worksheet-item')
                    .evaluateAll(items => items.map(item => item.getAttribute('value')))
            ).map(Number);
            expect(inColumn).toEqual([...inColumn].sort((a, b) => a - b));
        }
        const [left, right] = await Promise.all([columns.nth(0).boundingBox(), columns.nth(1).boundingBox()]);
        expect(left?.x ?? 0).toBeLessThan(right?.x ?? 0);
        expect(Math.abs((left?.y ?? 0) - (right?.y ?? 0))).toBeLessThan(1);

        // The grid comes before the clue list.
        const gridBox = await activity.locator('.worksheet-grid').boundingBox();
        const cluesBox = await activity.locator('.worksheet-clue-columns').boundingBox();
        expect(gridBox?.y ?? 0).toBeLessThan(cluesBox?.y ?? 0);

        // The activity draws a picture behind its board, so the worksheet does too.
        const backdrop = activity.locator('.worksheet-grid-background');
        await expect(backdrop).toBeVisible();
        // An <img>, not a CSS background: browsers leave background graphics out of printouts.
        expect(await backdrop.evaluate(node => node.tagName)).toBe('IMG');

        // An illustration sits below its definition, at a small size.
        const illustrated = frame
            .locator('.worksheet-item')
            .filter({ has: frame.locator('.worksheet-media-small') })
            .first();
        const promptBox = await illustrated.locator('.worksheet-prompt').boundingBox();
        // Measured on the img: the figure around it is a block, so it spans the whole column.
        const mediaBox = await illustrated.locator('.worksheet-media-small img').boundingBox();

        expect(mediaBox?.y ?? 0).toBeGreaterThan(promptBox?.y ?? 0);
        // Capped at 30mm, which is about 113px, against the 80mm a full question picture gets.
        expect(mediaBox?.width ?? 0).toBeGreaterThan(0);
        expect(mediaBox?.width ?? 0).toBeLessThanOrEqual(120);
    });

    test('prints a test as questions with a box to tick per option', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Print iDevices Test activity');

        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        // Its test asks 100% of its questions in stored order.
        await openElpFile(page, CROSSWORD_FIXTURE);

        const { frame } = await openWorksheet(page);

        const testActivity = frame.locator('.worksheet-activity[data-idevice="quick-questions"]');
        await expect(testActivity).toHaveCount(1);
        const options = testActivity.locator('.worksheet-option');
        expect(await options.count()).toBeGreaterThan(0);

        // Every option carries its own box and its label.
        const first = options.first();
        await expect(first.locator('.worksheet-option-box')).toBeVisible();
        await expect(first.locator('.worksheet-option-label')).not.toBeEmpty();

        // The boxes sit inside a question, under its text.
        const question = testActivity
            .locator('.worksheet-item')
            .filter({ has: frame.locator('.worksheet-options') })
            .first();
        const promptBox = await question.locator('.worksheet-prompt').boundingBox();
        const optionsBox = await question.locator('.worksheet-options').boundingBox();

        expect(optionsBox?.y ?? 0).toBeGreaterThan(promptBox?.y ?? 0);
    });

    // No fixture in the repository has a video question in a Select activity, so leaving those
    // out is covered by the adapter's unit tests rather than here.
    test('prints a select activity with its options', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Print iDevices Select');

        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await openElpFile(page, CROSSWORD_FIXTURE);

        const { frame } = await openWorksheet(page);

        const activity = frame.locator('.worksheet-activity[data-idevice="quick-questions-multiple-choice"]');
        await expect(activity).toHaveCount(1);

        // It asks 100% of its four questions in stored order, so all four print in two columns.
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
        await expect(activity.locator('.worksheet-item')).toHaveCount(4);

        // Its questions offer options to tick.
        expect(await activity.locator('.worksheet-option-box').count()).toBeGreaterThan(0);
    });

    test('prints a word search activity with its grid and clues in two columns', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Print iDevices Word Search');

        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await openElpFile(page, CROSSWORD_FIXTURE);

        const { frame } = await openWorksheet(page);

        const activity = frame.locator('.worksheet-activity[data-idevice="word-search"]');
        await expect(activity).toHaveCount(1);

        // Grid on top
        await expect(activity.locator('.worksheet-word-grid')).toBeVisible();

        // Clues below in two columns with their illustrations
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
        await expect(activity.locator('.worksheet-item')).toHaveCount(5);
        await expect(activity.locator('.worksheet-item .worksheet-media img')).toHaveCount(5);
    });

    test('prints an electrical circuits activity with questions and diagrams in two columns', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices Electrical Circuits');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const circuitSvg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80" width="100" height="80"><rect width="100" height="80" fill="#bbccee"/></svg>';
        const payload = JSON.stringify({
            typeGame: 'ElectricalCircuits',
            version: 3.1,
            selectsGame: [
                {
                    quextion: '¿Cómo están conectadas las bombillas?',
                    description: 'Circuito 1',
                    tikzSvg: circuitSvg,
                    typeSelect: 0,
                    options: ['En serie', 'En paralelo'],
                    numberOptions: 2,
                    solution: 0,
                },
                {
                    quextion: '¿Qué componente es?',
                    description: 'Circuito 2',
                    tikzSvg: circuitSvg,
                    typeSelect: 0,
                    options: ['Resistencia', 'Condensador'],
                    numberOptions: 2,
                    solution: 0,
                },
            ],
        });
        const html = `<div class="electrical-circuits-IDevice"><div class="electrical-circuits-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Circuits Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'electrical-circuits', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="electrical-circuits"]');
        await expect(activity).toHaveCount(1);

        // Rendered in two columns
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
        await expect(activity.locator('.worksheet-item')).toHaveCount(2);

        // Diagrams and options are rendered
        await expect(activity.locator('.worksheet-item .worksheet-media img')).toHaveCount(2);
        await expect(activity.locator('.worksheet-option-box')).toHaveCount(4);
    });

    test('prints electrical circuits in presentation mode in two columns', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices Electrical Circuits Show');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const circuitSvg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80" width="100" height="80"><rect width="100" height="80" fill="#bbccee"/></svg>';
        const payload = JSON.stringify({
            typeGame: 'ElectricalCircuits',
            version: 3.1,
            activityMode: 'show',
            selectsGame: [
                {
                    description: 'Circuito en serie',
                    tikzSvg: circuitSvg,
                },
                {
                    description: 'Circuito en paralelo',
                    tikzSvg: circuitSvg,
                },
            ],
        });
        const html = `<div class="electrical-circuits-IDevice"><div class="electrical-circuits-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Circuits Show Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'electrical-circuits', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="electrical-circuits"]');
        await expect(activity).toHaveCount(1);

        // Rendered in two columns, plain (unnumbered)
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-plain/);
        await expect(activity.locator('.worksheet-item')).toHaveCount(2);

        // Diagrams and descriptions
        await expect(activity.locator('.worksheet-item .worksheet-media img')).toHaveCount(2);
        await expect(activity.locator('.worksheet-extra')).toHaveCount(2);
    });

    test('prints a 3D molecules activity with questions and captures in two columns', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices 3D Molecules');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const picture =
            'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20100%2080%22%20width%3D%22100%22%20height%3D%2280%22%3E%3Crect%20width%3D%22100%22%20height%3D%2280%22%20fill%3D%22%23bbccee%22%2F%3E%3C%2Fsvg%3E';
        const payload = JSON.stringify({
            typeGame: '3DMol',
            version: 1.0,
            selectsGame: [
                {
                    quextion: '¿Cuántos átomos de carbono tiene?',
                    description: 'Glucosa',
                    alt: 'Glucosa',
                    modelImage: picture,
                    typeSelect: 0,
                    options: ['Seis', 'Doce'],
                    numberOptions: 2,
                    solution: 0,
                },
                {
                    quextion: '¿Qué molécula representa?',
                    description: 'Agua',
                    alt: 'Agua',
                    modelImage: picture,
                    typeSelect: 0,
                    options: ['Agua', 'Metano'],
                    numberOptions: 2,
                    solution: 0,
                },
            ],
        });
        const html = `<div class="dmole-IDevice"><div class="dmole-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Molecules Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), '3dmol', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="3dmol"]');
        await expect(activity).toHaveCount(1);

        // Rendered in two columns
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
        await expect(activity.locator('.worksheet-item')).toHaveCount(2);

        // Captures and options are rendered
        await expect(activity.locator('.worksheet-item .worksheet-media img')).toHaveCount(2);
        await expect(activity.locator('.worksheet-option-box')).toHaveCount(4);
    });

    test('prints 3D molecules in presentation mode in two columns', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices 3D Molecules Show');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const picture =
            'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20100%2080%22%20width%3D%22100%22%20height%3D%2280%22%3E%3Crect%20width%3D%22100%22%20height%3D%2280%22%20fill%3D%22%23bbccee%22%2F%3E%3C%2Fsvg%3E';
        const payload = JSON.stringify({
            typeGame: '3DMol',
            version: 1.0,
            activityMode: 'show',
            selectsGame: [
                {
                    description: 'Glucosa en varillas',
                    alt: 'Glucosa',
                    modelImage: picture,
                },
                {
                    description: 'Agua en esferas',
                    alt: 'Agua',
                    modelImage: picture,
                },
            ],
        });
        const html = `<div class="dmole-IDevice"><div class="dmole-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Molecules Show Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), '3dmol', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="3dmol"]');
        await expect(activity).toHaveCount(1);

        // Rendered in two columns, plain (unnumbered)
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-columns/);
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-plain/);
        await expect(activity.locator('.worksheet-item')).toHaveCount(2);

        // Captures and descriptions
        await expect(activity.locator('.worksheet-item .worksheet-media img')).toHaveCount(2);
        await expect(activity.locator('.worksheet-extra')).toHaveCount(2);
    });

    test('prints a padlock activity showing only feedback and no instructions', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices Padlock');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const payload = JSON.stringify({
            candadoSolution: '1234',
            candadoInstructions: '',
            candadoRetro: '',
            candadoAttemps: 3,
        });
        const html = [
            '<div class="candado-IDevice">',
            '<div class="candado-version js-hidden">1</div>',
            '<div class="candado-instructions js-hidden"><p>Pista secreta para resolver el candado</p></div>',
            '<div class="candado-retro js-hidden"><p>¡Enhorabuena! Has desbloqueado el contenido secreto.</p></div>',
            `<div class="candado-DataGame js-hidden">${encryptDataGame(payload)}</div>`,
            '</div>',
        ].join('');

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Padlock Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'padlock', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="padlock"]');
        await expect(activity).toHaveCount(1);

        // Instructions must NOT be printed
        await expect(activity.locator('.worksheet-instructions')).toHaveCount(0);
        await expect(activity).not.toContainText('Pista secreta para resolver el candado');

        // Only feedback is rendered (unnumbered)
        await expect(activity.locator('.worksheet-items')).toHaveClass(/worksheet-items-plain/);
        await expect(activity.locator('.worksheet-item')).toHaveCount(1);
        await expect(activity.locator('.worksheet-item')).toContainText(
            '¡Enhorabuena! Has desbloqueado el contenido secreto.',
        );
    });

    for (const mode of ['idevices', 'in-place', 'appendix']) {
        test(`says a padlock guarding no writing is not available in print, in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Print iDevices empty padlock');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);

            const padlock = (feedback: string) =>
                '<div class="candado-IDevice">' +
                '<div class="candado-instructions js-hidden"><p>Busca el código en la unidad</p></div>' +
                `<div class="candado-retro js-hidden">${feedback}</div>` +
                '</div>';
            await page.evaluate(
                ({ contents }) => {
                    const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                    const parent = binding.createPage('Padlock Page');
                    for (const htmlContent of contents)
                        binding.createComponent(parent.id, binding.createBlock(parent.id), 'padlock', { htmlContent });
                },
                { contents: [padlock('<p>Texto desbloqueado</p>'), padlock('')] },
            );

            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);
            const labels = await page.evaluate(() => ({
                listed: (window as any)._('Not available in print'),
                note: (window as any)._('Not available in print.'),
            }));

            // The lock that guards writing prints it; the empty one has nothing of its own to print.
            await expect(frame.locator('.worksheet-activity[data-idevice="padlock"] .worksheet-item')).toHaveText([
                'Texto desbloqueado',
            ]);
            await expect(frame.locator('body')).not.toContainText('Busca el código en la unidad');

            if (mode === 'idevices') {
                // Listed for the teacher as settled, not as data that could not be read.
                await expect(frame.locator('.worksheet-unsupported')).toContainText(labels.listed);
                return;
            }

            const note = frame.locator(
                '.worksheet-activity-unprintable[data-idevice="padlock"] .worksheet-not-printable',
            );
            await expect(note).toHaveText(labels.note);

            if (mode === 'appendix') {
                // A line-long note follows the exercise before it rather than taking a sheet of its own.
                await page.emulateMedia({ media: 'print' });
                const breaks = await frame.locator('#section-worksheet-appendix .box-content > *').evaluateAll(nodes =>
                    nodes.map(node => {
                        const style = window.getComputedStyle(node);
                        return style.breakBefore || style.pageBreakBefore;
                    }),
                );
                expect(breaks).toEqual(['auto', 'auto']);
                await page.emulateMedia({ media: null });
            }
        });
    }

    test('prints a sort activity in sentence mode with compact writing spaces', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices Sort Sentences');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const payload = JSON.stringify({
            type: 0,
            instructions: 'Arrastra cada carta hasta su posición correcta',
            phrasesGame: [{ phrase: 'Hagas lo que hagas, hazlo bien.' }, { phrase: 'Sólo sé que no sé nada' }],
        });
        const html = `<div class="ordena-IDevice"><div class="ordena-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Sort Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'sort', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="sort"]');
        await expect(activity).toHaveCount(1);

        await expect(activity.locator('.worksheet-item')).toHaveCount(2);
        await expect(activity.locator('.worksheet-writing-space')).toHaveCount(2);

        // Verify the compact writing space has 5mm computed height (~18.9px at 96 DPI)
        const spaceHeight = await activity
            .locator('.worksheet-writing-space')
            .first()
            .evaluate(el => window.getComputedStyle(el).height);
        const heightPx = Number.parseFloat(spaceHeight);
        expect(heightPx).toBeGreaterThan(15);
        expect(heightPx).toBeLessThan(22);
    });

    test('prints a math problems activity with compact writing spaces', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices Math Problems');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const payload = JSON.stringify({
            typeGame: 'MathProblems',
            instructions: 'Resuelve los siguientes problemas',
            questions: [
                { wordingseg: 'Compra {a} manzanas a 2 euros. ¿Cuánto paga?', min: 3, max: 3, decimals: 0 },
                { wordingseg: 'Tiene {a} lápices y regala 1. ¿Cuántos le quedan?', min: 5, max: 5, decimals: 0 },
            ],
        });
        const html = `<div class="mathproblems-IDevice"><div class="mathproblems-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Math Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'mathproblems', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="mathproblems"]');
        await expect(activity).toHaveCount(1);

        await expect(activity.locator('.worksheet-item')).toHaveCount(2);
        await expect(activity.locator('.worksheet-writing-space')).toHaveCount(2);

        // Verify the compact writing space has 5mm computed height (~18.9px at 96 DPI)
        const spaceHeight = await activity
            .locator('.worksheet-writing-space')
            .first()
            .evaluate(el => window.getComputedStyle(el).height);
        const heightPx = Number.parseFloat(spaceHeight);
        expect(heightPx).toBeGreaterThan(15);
        expect(heightPx).toBeLessThan(22);
    });

    // A problem that opened with a picture, in a table cell beside its words or in a paragraph of its
    // own, used to have its number printed at the foot of the picture instead of in front of the
    // question (#2635).
    for (const mode of ['idevices', 'in-place']) {
        test(`numbers a math problem that opens with a picture level with its top in ${mode} mode`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Print iDevices Math Problems Table');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const { picture, formula } = await page.evaluate(() => {
                const canvas = document.createElement('canvas');
                canvas.width = 200;
                canvas.height = 122;
                const context = canvas.getContext('2d')!;
                context.fillStyle = '#bbccee';
                context.fillRect(0, 0, 200, 122);
                const picture = canvas.toDataURL('image/png');
                canvas.width = 65;
                canvas.height = 32;
                context.fillStyle = '#000';
                context.font = '30px serif';
                context.fillText('2x+1', 0, 29);
                return { picture, formula: canvas.toDataURL('image/png') };
            });

            const payload = JSON.stringify({
                typeGame: 'MathProblems',
                optionsRamdon: false,
                percentajeQuestions: 100,
                questions: [
                    {
                        wordingseg:
                            `<table><tbody><tr><td><img src="${picture}" width="200" height="122"></td>` +
                            '<td>Calcula el área de un triángulo de base {b} m y altura {h} m</td></tr></tbody></table>',
                        min: 6,
                        max: 6,
                        decimals: 0,
                    },
                    { wordingseg: 'Tiene {a} lápices y regala 1. ¿Cuántos le quedan?', min: 5, max: 5, decimals: 0 },
                    {
                        wordingseg:
                            `<table><tbody><tr><td>Solve <img src="${formula}" width="65" height="32"> = 5.</td>` +
                            `<th>Check <span><img src="${formula}" width="65" height="32"></span> = 5.</th>` +
                            '</tr></tbody></table>',
                    },
                    {
                        wordingseg:
                            `<p>Solve <img src="${formula}" width="65" height="32"> = 5. ` +
                            `<strong>Check <span><img src="${formula}" width="65" height="32"></span> = 5.</strong></p>`,
                    },
                    {
                        wordingseg:
                            `<table><tbody><tr><td><img src="${picture}" width="200" height="122"><br>Figura 1</td>` +
                            '<td>Calcula el perímetro del triángulo de la figura 1</td></tr></tbody></table>',
                    },
                    {
                        wordingseg:
                            `<p><img src="${picture}" width="200" height="122"></p>` +
                            '<p>¿Cuántos lados tiene esta figura?</p>',
                    },
                ],
            });
            const html = `<div class="mathproblems-IDevice"><div class="mathproblems-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

            await page.evaluate(
                ({ htmlContent }) => {
                    const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                    const parent = binding.createPage('Math Page');
                    binding.createComponent(parent.id, binding.createBlock(parent.id), 'mathproblems', {
                        htmlContent,
                    });
                },
                { htmlContent: html },
            );

            await openPrintPanel(page);
            const { frame } = await choosePrintOption(page, mode);
            await page.emulateMedia({ media: 'print' });

            const items = frame.locator('.worksheet-activity[data-idevice="mathproblems"] .worksheet-item');
            await expect(items).toHaveCount(6);
            for (const image of await items.locator('img').all()) {
                await expect
                    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
                    .toBe(true);
            }

            // A point outside the frame's viewport hits nothing, and the document printed in place
            // does not scroll inside it, so the frame is made as tall as what it holds.
            await page.locator('.print-preview-iframe').evaluate((iframe: HTMLIFrameElement) => {
                iframe.style.height = `${iframe.contentDocument!.documentElement.scrollHeight}px`;
            });

            // A list number has no box of its own to measure, but it belongs to its item: walking
            // down the margin where it is drawn, the rows that land on the item are the number's.
            const numberPlacement = (item: Locator) =>
                item.evaluate(element => {
                    const picture = element.querySelector('img')!.getBoundingClientRect();
                    const wordsCell = element.querySelectorAll('td')[1];
                    let words: DOMRect | null = null;
                    if (wordsCell) {
                        const range = document.createRange();
                        range.selectNodeContents(wordsCell);
                        words = range.getClientRects()[0];
                    }
                    const bounds = element.getBoundingClientRect();
                    const rows: number[] = [];
                    for (let y = Math.floor(bounds.top); y < bounds.bottom; y++) {
                        if (document.elementFromPoint(bounds.left - 8, y) === element) rows.push(y);
                    }
                    return {
                        picture: { top: picture.top, height: picture.height },
                        words: words && { top: words.top, bottom: words.bottom },
                        number: rows.length === 0 ? null : (rows[0] + rows[rows.length - 1]) / 2,
                    };
                });

            // The number at the top of the picture, not at its foot. Beside it, the first line of
            // the words is there too: level with the number, whether or not the picture has a
            // caption, rather than both dropped to the foot of the picture together.
            for (const index of [0, 4, 5]) {
                const placement = await numberPlacement(items.nth(index));
                expect(placement.number).not.toBeNull();
                expect(placement.number!).toBeGreaterThan(placement.picture.top);
                expect(placement.number!).toBeLessThan(placement.picture.top + placement.picture.height / 4);
                if (placement.words) {
                    expect(placement.number!).toBeGreaterThan(placement.words.top);
                    expect(placement.number!).toBeLessThan(placement.words.bottom);
                }
            }

            // A formula among words must align as it does outside a table. The in-place theme
            // centres inline images, whereas the standalone worksheet uses their baseline.
            // An empty inline block measures that baseline independently of either stylesheet.
            const formulas = items.nth(2).locator('img');
            const controls = items.nth(3).locator('img');
            await expect(formulas).toHaveCount(2);
            await expect(controls).toHaveCount(2);
            const baselineOffset = async (formula: Locator) => {
                await expect
                    .poll(() => formula.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
                    .toBe(true);
                return formula.evaluate(img => {
                    const baseline = document.createElement('span');
                    baseline.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
                    img.after(baseline);
                    const offset = img.getBoundingClientRect().bottom - baseline.getBoundingClientRect().bottom;
                    baseline.remove();
                    return offset;
                });
            };
            for (const index of [0, 1]) {
                const offset = await baselineOffset(formulas.nth(index));
                const reference = await baselineOffset(controls.nth(index));
                expect(Math.abs(offset - reference)).toBeLessThan(1);
            }
        });
    }

    test('prints a challenge activity with compact writing spaces for challenge and trials', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices Challenge');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const payload = JSON.stringify({
            typeGame: 'desafio',
            desafioTitle: 'Pandemia reto mundial',
            desafioDescription: '<p>Averigua qué pandemia fue</p>',
            desafioSolution: 'Gripe española',
            desafioType: 0,
            desafioTime: 60,
            instructions: 'Resuelve el desafío y los retos',
            challengesGame: [
                {
                    title: 'Los primeros síntomas',
                    description: '<p>Busca la fecha del primer caso</p>',
                    solution: 'G P Ñ',
                },
                {
                    title: 'Propagación rápida',
                    description: '<p>Encuentra el foco de infección</p>',
                    solution: 'Camp Funston',
                },
            ],
            msgs: { msgChallenge: 'Reto' },
        });
        const html = `<div class="desafio-IDevice"><div class="desafio-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Challenge Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'challenge', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="challenge"]');
        await expect(activity).toHaveCount(1);

        await expect(activity.locator('.worksheet-item')).toHaveCount(3);
        await expect(activity.locator('.worksheet-writing-space')).toHaveCount(3);

        // Verify the compact writing space has 5mm computed height (~18.9px at 96 DPI)
        const spaceHeight = await activity
            .locator('.worksheet-writing-space')
            .first()
            .evaluate(el => window.getComputedStyle(el).height);
        const heightPx = Number.parseFloat(spaceHeight);
        expect(heightPx).toBeGreaterThan(15);
        expect(heightPx).toBeLessThan(22);
    });

    test('prints an identify activity with compact writing spaces', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print iDevices Identify');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const payload = JSON.stringify({
            typeGame: 'identifica',
            instructions: 'Adivina el personaje',
            questionsGame: [
                {
                    question: 'Filósofo griego',
                    numberClues: 2,
                    clues: ['Discípulo de Sócrates', 'Fundó la Academia'],
                    solution: 'Platón',
                },
                {
                    question: 'Científico',
                    numberClues: 1,
                    clues: ['Teoría de la relatividad'],
                    solution: 'Einstein',
                },
            ],
            msgs: { msgClue: 'Pista' },
        });
        const html = `<div class="identifica-IDevice"><div class="identifica-DataGame js-hidden">${encryptDataGame(payload)}</div></div>`;

        await page.evaluate(
            ({ htmlContent }) => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Identify Page');
                binding.createComponent(parent.id, binding.createBlock(parent.id), 'identify', {
                    htmlContent,
                });
            },
            { htmlContent: html },
        );

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        const activity = frame.locator('.worksheet-activity[data-idevice="identify"]');
        await expect(activity).toHaveCount(1);

        await expect(activity.locator('.worksheet-item')).toHaveCount(2);
        await expect(activity.locator('.worksheet-writing-space')).toHaveCount(2);

        // Verify the compact writing space has 5mm computed height (~18.9px at 96 DPI)
        const spaceHeight = await activity
            .locator('.worksheet-writing-space')
            .first()
            .evaluate(el => window.getComputedStyle(el).height);
        const heightPx = Number.parseFloat(spaceHeight);
        expect(heightPx).toBeGreaterThan(15);
        expect(heightPx).toBeLessThan(22);
    });

    test('prints a complete activity as gapped text, with its words when they are offered', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Print iDevices Complete');

        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await openElpFile(page, CROSSWORD_FIXTURE);

        const { frame } = await openWorksheet(page);

        const activities = frame.locator('.worksheet-activity[data-idevice="complete"]');
        await expect(activities).toHaveCount(3);

        // Every one of them prints its text with gaps to fill in.
        for (let index = 0; index < 3; index++) {
            expect(await activities.nth(index).locator('.worksheet-gap').count()).toBeGreaterThan(0);
        }

        // The gaps are sized to the word they hide, so they are not all the same width.
        const widths = await activities
            .first()
            .locator('.worksheet-gap')
            .evaluateAll(nodes => nodes.map(node => (node as HTMLElement).style.width));
        expect(widths.every(width => width.endsWith('mm'))).toBe(true);

        // The drag and select modes list the words above the text; writing them from memory does
        // not, so this project shows both cases.
        const banks = frame.locator('.worksheet-activity[data-idevice="complete"] .worksheet-word-bank');
        expect(await banks.count()).toBeGreaterThan(0);
        expect(await banks.count()).toBeLessThan(3);
        await expect(banks.first().locator('.worksheet-word').first()).not.toBeEmpty();
    });

    test('prints a classify activity as cards facing their containers', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Print iDevices Classify');

        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await openElpFile(page, CROSSWORD_FIXTURE);

        const { frame } = await openWorksheet(page);

        const activity = frame.locator('.worksheet-activity[data-idevice="classify"]');
        await expect(activity).toHaveCount(1);

        const cards = activity.locator('.worksheet-card');
        const containers = activity.locator('.worksheet-container');
        expect(await cards.count()).toBeGreaterThan(0);
        expect(await containers.count()).toBeGreaterThan(0);

        // Cards on the left, containers on the right.
        const cardBox = await cards.first().boundingBox();
        const containerBox = await containers.first().boundingBox();
        expect(cardBox?.x ?? 0).toBeLessThan(containerBox?.x ?? 0);

        // Each container is outlined in its own colour rather than filled. A 2px border is measured
        // beside it, as Firefox can report one at the width it draws it (1.6px on Windows).
        const outline = await containers.first().evaluate(node => {
            const style = getComputedStyle(node as HTMLElement);
            const probe = document.createElement('div');
            probe.style.border = '2px solid';
            document.body.append(probe);
            const twoPixels = getComputedStyle(probe).borderTopWidth;
            probe.remove();
            return { width: style.borderTopWidth, twoPixels, color: style.borderTopColor, fill: style.backgroundColor };
        });
        expect(outline.width).toBe(outline.twoPixels);
        expect(outline.color).not.toBe('rgb(26, 26, 26)');
        expect(outline.fill).toBe('rgba(0, 0, 0, 0)');

        // The exercise is the two columns, so it prints no numbered questions.
        await expect(activity.locator('.worksheet-item')).toHaveCount(0);
    });

    test('closes on Escape', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const { overlay } = await openWorksheet(page);

        await page.keyboard.press('Escape');

        await expect(overlay).toHaveAttribute('data-visible', 'false');
    });

    for (const cardCount of [1, 6]) {
        test(`keeps all nine categories with their ${cardCount} cards on printed sheets`, async ({
            authenticatedPage: page,
            createProject,
        }, testInfo) => {
            const uuid = await createProject(page, 'Nine printable categories');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const html = `<div class="clasifica-DataGame">${encryptDataGame(
                JSON.stringify({
                    numberGroups: 9,
                    groups: Array.from({ length: 9 }, (_, index) => `Category ${index + 1}`),
                    wordsGame: Array.from({ length: cardCount }, (_, index) => ({
                        type: 1,
                        eText: `Printed card ${index + 1}`,
                        group: 8,
                    })),
                }),
            )}</div>`;
            await page.evaluate(html => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Matching exercise');
                const block = binding.createBlock(parent.id);
                binding.createComponent(parent.id, block, 'classify', { htmlContent: html });
            }, html);

            const { frame } = await openWorksheet(page);
            await page.emulateMedia({ media: 'print' });
            const boards = frame.locator('.worksheet-match');
            const expectedSheets = cardCount === 1 ? 1 : 2;
            await expect(boards).toHaveCount(expectedSheets);
            await expect(frame.locator('.worksheet-card')).toHaveCount(cardCount);
            for (const board of await boards.all()) {
                await expect(board.locator('.worksheet-container')).toHaveCount(9);
                const heightMm = await board.evaluate(node => (node.getBoundingClientRect().height * 25.4) / 96);
                expect(heightMm).toBeLessThan(267);
            }

            // Inspect real page breaks as well as the unpaginated DOM. Chromium provides PDF
            // output even when the editor flow above is exercised by the Firefox project.
            // Without one, as in the CI Firefox job: https://github.com/exelearning/exelearning/issues/2547
            const pdf = await chromiumForPdf(page);
            if (!pdf) {
                testInfo.annotations.push({
                    type: 'note',
                    description:
                        'No Chromium to print the PDF with; the Chromium project checks the sheets (issue #2547).',
                });
                return;
            }
            const pdfContext = await pdf.browser.newContext();
            try {
                const pdfPage = await pdfContext.newPage();
                await pdfPage.setContent(
                    `<!DOCTYPE html>${await frame.locator('html').evaluate(node => node.outerHTML)}`,
                );
                const bytes = await pdfPage.pdf({
                    path: testInfo.outputPath('nine-categories.pdf'),
                    format: 'A4',
                    preferCSSPageSize: true,
                });
                await testInfo.attach('nine-categories.pdf', { body: bytes, contentType: 'application/pdf' });
                const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
                const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
                try {
                    const pdf = await task.promise;
                    expect(pdf.numPages).toBe(expectedSheets);
                    const printedCards: string[] = [];
                    for (let index = 1; index <= pdf.numPages; index++) {
                        const content = await (await pdf.getPage(index)).getTextContent();
                        const text = content.items.map(item => ('str' in item ? item.str : '')).join(' ');
                        expect(text).toContain('Printed card');
                        for (let category = 1; category <= 9; category++)
                            expect(text).toContain(`Category ${category}`);
                        printedCards.push(...(text.match(/Printed card \d+/g) || []));
                    }
                    expect(printedCards.sort()).toEqual(
                        Array.from({ length: cardCount }, (_, index) => `Printed card ${index + 1}`),
                    );
                } finally {
                    await task.destroy();
                }
            } finally {
                await pdfContext.close();
                if (pdf.borrowed) await pdf.browser.close();
            }
        });
    }

    test('warns about JSON exercises it cannot read when printing only activities', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'JSON worksheet omissions');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        // Every json activity now has a paper form; one with nothing stored is one it cannot build.
        const types = ['form'];
        await page.evaluate(types => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('JSON exercises');
            const block = binding.createBlock(parent.id);
            for (const type of types) binding.createComponent(parent.id, block, type, { htmlContent: '' });
        }, types);

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');
        const warning = frame.locator('.worksheet-unsupported');
        await expect(warning).toBeVisible();
        await expect(warning.locator('li')).toHaveCount(types.length);
        await expect(warning).toContainText('— JSON exercises: Invalid or empty activity data');
        await expect(frame.locator('.worksheet-activity')).toHaveCount(0);
        await page.emulateMedia({ media: 'print' });
        await expect(warning).toBeHidden();
    });

    test('preserves worksheet formulas, encrypted images, distractors and hidden-block visibility', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Worksheet regression cases');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        const pictureId = 'd60f409d-a1cc-4a34-a56c-d9e8c042afab';
        const pack = (prefix: string, data: Record<string, unknown>) =>
            `<div class="${prefix}-DataGame">${encryptDataGame(JSON.stringify(data))}</div>`;
        const components = [
            {
                type: 'quick-questions',
                html: pack('quext', {
                    questionsGame: [
                        {
                            type: 0,
                            quextion: 'Solve \\(x^2 = 4\\)',
                            numberOptions: 2,
                            options: [`<img src="asset://${pictureId}">`, 'Text'],
                        },
                    ],
                }),
            },
            {
                type: 'complete',
                html: pack('completa', {
                    type: 2,
                    wordsLimit: true,
                    textText: escape('Capital: @@Madrid|Barcelona|Sevilla@@.'),
                }),
            },
            {
                type: 'crossword',
                html: pack('crucigrama', {
                    wordsGame: [
                        { word: 'CASA', definition: 'Home' },
                        { word: 'CAMA', definition: 'Bed' },
                    ],
                    msgs: { msgHorizontals: 'Horizontales', msgVerticals: 'Verticales' },
                }),
            },
        ];
        await page.evaluate(
            async ({ components, pictureId }) => {
                const bridge = (window as any).eXeLearning.app.project._yjsBridge;
                const binding = bridge.structureBinding;
                const parent = binding.createPage('Printable cases');
                const blockId = binding.createBlock(parent.id);
                for (const component of components)
                    binding.createComponent(parent.id, blockId, component.type, {
                        htmlContent: component.html,
                    });
                const hiddenId = binding.createBlock(parent.id, 'Teacher content');
                binding.getBlockMap(parent.id, hiddenId).get('properties').set('teacherOnly', 'true');
                binding.createComponent(parent.id, hiddenId, 'complete', { htmlContent: components[1].html });
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
                const blob = await new Promise<Blob>((resolve, reject) => {
                    canvas.toBlob(
                        value => (value ? resolve(value) : reject(new Error('Could not encode test PNG'))),
                        'image/png',
                    );
                });
                await bridge.assetManager.putAsset({
                    id: pictureId,
                    filename: 'pixel.png',
                    mime: 'image/png',
                    size: blob.size,
                    blob,
                });
            },
            { components, pictureId },
        );
        const { frame } = await openWorksheet(page);
        await expect(frame.locator('.worksheet-activity')).toHaveCount(3);
        const testActivity = frame.locator('[data-idevice="quick-questions"]');
        await expect(testActivity.locator('.worksheet-prompt svg')).toBeVisible();
        await expect(testActivity.locator('.worksheet-prompt')).not.toContainText('\\(');
        await expect(testActivity.locator('.worksheet-option')).toHaveCount(2);
        const picture = testActivity.locator('.worksheet-option img');
        await expect
            .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
            .toBe(true);
        await expect(picture).toHaveAttribute('src', /^blob:/);
        const choices = frame.locator('[data-idevice="complete"] .worksheet-gap-options');
        for (const word of ['Madrid', 'Barcelona', 'Sevilla']) await expect(choices).toContainText(word);
        const crossword = frame.locator('[data-idevice="crossword"]');
        const gridNumbers = await crossword.locator('.worksheet-grid-number').allTextContents();
        // Every clue sits in a column headed by its direction, in the activity's own words, with
        // the number the grid shows.
        const allClues = crossword.locator('.worksheet-item');
        await expect(crossword.locator('.worksheet-clue-column .worksheet-item')).toHaveCount(await allClues.count());
        for (const clue of await allClues.all()) expect(gridNumbers).toContain(await clue.getAttribute('value'));
        for (const heading of await crossword.locator('.worksheet-clue-heading').all())
            await expect(heading).toHaveText(/^(Horizontales|Verticales)$/);

        // The document holds the same exercise in its appendix. There the picture only appears once
        // the payload is read, after the assets the pages use were copied, and it still loads.
        await choosePrintOption(page, 'appendix');
        const appended = frame.locator(
            '#section-worksheet-appendix [data-idevice="quick-questions"] .worksheet-option img',
        );
        await expect(appended).toHaveAttribute('src', /^blob:/, { timeout: 30000 });
        await expect
            .poll(() => appended.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
            .toBe(true);
        await choosePrintOption(page, 'idevices');
        await expect(choices).toBeVisible();
        await page.emulateMedia({ media: 'print' });
        await expect(choices).toBeVisible();
        await expect(testActivity.locator('svg')).toBeVisible();
    });
});

/**
 * Open File → Print and return the panel that offers the print options.
 *
 * Printing opens the preview at once, with the panel beside it. When the project has no
 * interactive activity the panel offers only the document options.
 */
async function openPrintPanel(page: Page) {
    await dismissImportAlert(page);
    await page.locator('#dropdownFile').click();

    const entry = page.locator('#navbar-button-export-print');
    await entry.waitFor({ state: 'visible', timeout: 5000 });
    await entry.click();

    return page.locator('#printOptionsPanel');
}

/**
 * Wait for the preview to be drawn: the overlay has stopped being busy and its document is shown.
 *
 * Changing an option draws the preview again, and until the new document has loaded the frame
 * still holds the old one, so a test that read it sooner would be reading the wrong document.
 */
async function waitForPreview(page: Page) {
    const overlay = page.locator('#printPreviewOverlay');
    await expect(overlay).toHaveAttribute('data-visible', 'true', { timeout: 15000 });
    await expect(overlay).toHaveAttribute('data-busy', 'false', { timeout: 60000 });

    const frame = page.frameLocator('.print-preview-iframe');
    // Hidden frames measure zero, so wait for the document to actually be shown.
    await frame.locator('body').waitFor({ state: 'visible', timeout: 30000 });

    return { overlay, frame };
}

/**
 * Choose what to do with the interactive activities and wait for the preview that follows.
 */
async function choosePrintOption(page: Page, value: string) {
    const panel = page.locator('#printOptionsPanel');
    await panel.waitFor({ state: 'visible', timeout: 15000 });
    await panel.locator(`input[name="print-activity-mode"][value="${value}"]`).check();

    return waitForPreview(page);
}

test.describe('Print: choosing what happens to the interactive activities', () => {
    // Serial for the same reason as above: these import multi-megabyte fixtures.
    test.describe.configure({ mode: 'serial' });

    test('offers only the document options when the project has no interactive activity', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        // A project straight off the template has prose and no games in it.
        const uuid = await createProject(page, 'Print Without Activities');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const panel = await openPrintPanel(page);

        await expect(page.locator('#printPreviewOverlay')).toHaveAttribute('data-visible', 'true', {
            timeout: 15000,
        });
        await expect(panel).toBeVisible();
        await expect(page.locator('.print-preview-options-btn')).toBeVisible();
        await expect(panel.locator('input[name="print-activity-mode"]')).toHaveCount(0);
        await expect(panel.locator('#printOptLinkUrls')).toBeChecked();
        // With no activities to choose, the note does not offer to. What it shows is what counts.
        await expect(panel.locator('.print-options-intro-text')).toHaveText(
            'All visible content will be printed. You can choose whether to show hidden content.',
            { useInnerText: true },
        );
        // With no activity at all, there is no list of them to choose from.
        await expect(panel.locator('.print-activities-selection')).toHaveCount(0);
    });

    test('prints an iDevice it does not know as it always has, rather than as an activity', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Print a custom iDevice');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        // One an administrator installed: content of its own, which no adapter knows.
        await page.evaluate(() => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Custom content');
            binding.createComponent(parent.id, binding.createBlock(parent.id, 'Custom block'), 'my-accordion', {
                htmlContent: '<p>Content of the custom block</p>',
            });
        });

        const panel = await openPrintPanel(page);
        const { frame } = await waitForPreview(page);

        // Nothing to ask about, so nothing moves: the content prints where the author put it.
        await expect(panel.locator('input[name="print-activity-mode"]')).toHaveCount(0);
        await expect(frame.getByText('Content of the custom block')).toBeVisible();
        await expect(frame.locator('.worksheet-reference')).toHaveCount(0);
        await expect(frame.locator('#section-worksheet-appendix')).toHaveCount(0);
    });

    test('offers the options beside the preview when the project has them, with printing them in place preselected', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });

        await expect(page.locator('#printPreviewOverlay')).toHaveAttribute('data-visible', 'true');
        await expect(panel.locator('input[name="print-activity-mode"]')).toHaveCount(4);
        await expect(panel.locator('input[name="print-activity-mode"][value="in-place"]')).toBeChecked();

        // One section under another, each set off from the one above by a rule: the document
        // options, then what to print, then which activities.
        const sections = [
            panel.locator('.print-options-document'),
            panel.locator('.print-options-activities > .print-options-group'),
            panel.locator('.print-activities-selection'),
        ];
        const tops: number[] = [];
        for (const section of sections) tops.push((await section.boundingBox())!.y);
        expect(tops).toEqual([...tops].sort((a, b) => a - b));
        for (const section of sections.slice(1)) {
            const rule = await section.evaluate(node => {
                const style = getComputedStyle(node);
                return { style: style.borderTopStyle, width: Number.parseFloat(style.borderTopWidth) };
            });
            expect(rule.style).toBe('solid');
            expect(rule.width).toBeGreaterThan(0);
        }

        // Worded as the reviewed design words them, under a note that says what can be chosen.
        await expect(panel.locator('.print-options-intro-text')).toHaveText(
            'All visible content will be printed. You can choose which activities to include and whether to show hidden content.',
            { useInnerText: true },
        );
        await expect(panel.locator('label[for="printOptUnfoldBlocks"]')).toHaveText(
            'Print the content of minimized boxes',
        );
        await expect(sections[1].locator('legend')).toHaveText('What would you like to print?');
        await expect(sections[1].locator('label')).toHaveText([
            'Content with activities',
            'Content with activities in an appendix',
            'Activities only (no other content)',
            'Content without activities',
        ]);
        await expect(sections[2].locator('legend')).toHaveText('Activities');

        // The preview is drawn at once, for the choice that is preselected: each exercise where the
        // author put it, with no pointer into an appendix.
        const { frame } = await waitForPreview(page);
        await expect(frame.locator('.worksheet-reference')).toHaveCount(0);
        await expect(
            frame.locator('.worksheet-activity[data-idevice="guess"]:not(.worksheet-activity-reference)'),
        ).toHaveCount(1);
    });

    test('docks the panel beside the preview, 30% wider than the Styles panel', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });

        const panelBox = await panel.boundingBox();
        const previewBox = await page.locator('.print-preview-content').boundingBox();
        // The Styles panel is 320px wide.
        expect(Math.round(panelBox!.width)).toBe(416);
        // Beside the preview, never over it.
        expect(previewBox!.x + previewBox!.width).toBeLessThanOrEqual(panelBox!.x + 1);
    });

    test('closes the options with the preview', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        await page.locator('.print-preview-close-btn').click();

        await expect(page.locator('#printPreviewOverlay')).toHaveAttribute('data-visible', 'false');
        await expect(panel).toBeHidden();
    });

    test('hides the options from their own button and shows them again from the header', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        const toggle = page.locator('.print-preview-options-btn');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');

        await panel.locator('.print-options-close').click();
        await expect(panel).toBeHidden();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');

        await toggle.click();
        await expect(panel).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    });

    test('draws the preview again when the choice changes, without closing it', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        await openPrintPanel(page);
        const { frame } = await waitForPreview(page);
        await expect(frame.locator('.worksheet-activity[data-idevice="guess"]')).toHaveCount(1);
        await expect(frame.locator('.worksheet-reference')).toHaveCount(0);

        await choosePrintOption(page, 'omit');
        await expect(frame.locator('.worksheet-activity')).toHaveCount(0);
        await expect(frame.locator('.exe-single-page')).toBeVisible();

        await choosePrintOption(page, 'idevices');
        await expect(frame.locator('.worksheet')).toBeVisible();
        await expect(frame.locator('.exe-single-page')).toHaveCount(0);

        await choosePrintOption(page, 'appendix');
        await expect(frame.locator('.exe-single-page')).toBeVisible();
        await expect(frame.locator('.worksheet-reference').first()).toBeVisible();
    });

    test('titles the overlay for the worksheet while only the activities are chosen', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        await openPrintPanel(page);
        const { overlay } = await waitForPreview(page);
        const title = overlay.locator('.print-preview-title-text');
        await expect(title).toHaveText('Print preview');

        await choosePrintOption(page, 'idevices');
        await expect(title).toHaveText('Print iDevices');

        await choosePrintOption(page, 'appendix');
        await expect(title).toHaveText('Print preview');
    });

    test('does not allow printing while the preview is being drawn again', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await waitForPreview(page);
        const print = page.locator('.print-preview-print-btn');
        await expect(print).toBeEnabled();

        // A choice other than the preselected one, so the preview is drawn again.
        await panel.locator('input[name="print-activity-mode"][value="appendix"]').check();
        await expect(page.locator('#printPreviewOverlay')).toHaveAttribute('data-busy', 'true');
        await expect(print).toBeDisabled();

        await waitForPreview(page);
        await expect(print).toBeEnabled();
    });

    test('keeps printing disabled after a failed regeneration and recovers with new options', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);
        const panel = await openPrintPanel(page);
        await waitForPreview(page);
        await page.evaluate(() => {
            const app = window as any;
            const original = app.generatePrintPreview;
            app.generatePrintPreview = () => {
                app.generatePrintPreview = original;
                throw new Error('Print regeneration test failure');
            };
        });

        await panel.locator('input[value="appendix"]').check();
        await expect(page.locator('.print-preview-error')).toContainText('Print regeneration test failure');
        await expect(page.locator('#printPreviewOverlay')).toHaveAttribute('data-busy', 'false');
        await expect(page.locator('.print-preview-print-btn')).toBeDisabled();
        await expect(page.locator('.print-preview-iframe')).toHaveAttribute('src', 'about:blank');

        const { frame } = await choosePrintOption(page, 'omit');
        await expect(page.locator('.print-preview-print-btn')).toBeEnabled();
        await expect(page.locator('.print-preview-error')).toHaveCount(0);
        await expect(frame.locator('.worksheet-activity')).toHaveCount(0);
        await expect(frame.locator('.exe-single-page')).toBeVisible();
    });

    test('runs only the latest pending options after a slow generation finishes', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);
        const panel = await openPrintPanel(page);
        await waitForPreview(page);
        await page.evaluate(() => {
            const app = window as any;
            const state = { calls: [] as string[], release: () => {}, restore: () => {} };
            const gate = new Promise<void>(resolve => {
                state.release = resolve;
            });
            const originalDocument = app.generatePrintPreview;
            const originalWorksheet = app.generateWorksheet;
            const generateDocument = originalDocument || app.SharedExporters.generatePrintPreview;
            const generateWorksheet = originalWorksheet || app.SharedExporters.generateWorksheet;
            app.generatePrintPreview = async (...args: any[]) => {
                state.calls.push(args[2].activities.mode);
                if (state.calls.length === 1) await gate;
                return generateDocument(...args);
            };
            app.generateWorksheet = async (...args: any[]) => {
                state.calls.push('idevices');
                return generateWorksheet(...args);
            };
            state.restore = () => {
                app.generatePrintPreview = originalDocument;
                app.generateWorksheet = originalWorksheet;
            };
            app.__printGenerationTest = state;
        });
        try {
            await panel.locator('input[value="appendix"]').check();
            await expect
                .poll(() => page.evaluate(() => (window as any).__printGenerationTest.calls))
                .toEqual(['appendix']);
            for (const choice of ['omit', 'idevices', 'in-place']) {
                await panel.locator(`input[value="${choice}"]`).check();
                await expect
                    .poll(() =>
                        page.evaluate(
                            () => (window as any).eXeLearning.app.modals.printpreview.regenerateTimer === null,
                        ),
                    )
                    .toBe(true);
            }
            expect(await page.evaluate(() => (window as any).__printGenerationTest.calls)).toEqual(['appendix']);
            await expect(page.locator('.print-preview-print-btn')).toBeDisabled();
            await page.evaluate(() => (window as any).__printGenerationTest.release());
            const { frame } = await waitForPreview(page);
            expect(await page.evaluate(() => (window as any).__printGenerationTest.calls)).toEqual([
                'appendix',
                'in-place',
            ]);
            await expect(frame.locator('.worksheet-activity[data-idevice="guess"]')).toHaveCount(1);
            await expect(frame.locator('.worksheet-reference')).toHaveCount(0);
            await expect(page.locator('.print-preview-print-btn')).toBeEnabled();
        } finally {
            await page.evaluate(() => {
                const state = (window as any).__printGenerationTest;
                state.release();
                state.restore();
                delete (window as any).__printGenerationTest;
            });
        }
    });

    test('leaves the activity out of the document when asked to', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'omit');

        // Neither the game nor an exercise in its place; the project's prose stays.
        await expect(frame.locator('.adivina-DataGame')).toHaveCount(0);
        await expect(frame.locator('.worksheet-activity')).toHaveCount(0);
        await expect(frame.locator('.exe-single-page')).toBeVisible();
    });

    test('prints the exercise where the author put it', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'in-place');

        // The exercise replaces the game board, inside the document rather than on a sheet of
        // its own.
        const exercise = '.worksheet-activity[data-idevice="guess"]';
        await expect(frame.locator(exercise)).toHaveCount(1);
        // The fixture holds five activities with a paper form — a rubric, a checklist, two forms and
        // the Guess — and a download button, which has none and never will. Unless its title is
        // asked for, it is left out without even a note.
        const converted = '.worksheet-activity:not(.worksheet-activity-reference):not(.worksheet-activity-unprintable)';
        await expect(frame.locator(converted)).toHaveCount(5);
        await expect(frame.locator('.worksheet-activity-unprintable')).toHaveCount(0);
        await expect(frame.locator('.exe-download-package-link')).toHaveCount(0);
        await expect(frame.locator('.worksheet-box')).toHaveCount(EXPECTED_BOXES);
        await expect(frame.locator('.adivina-DataGame')).toHaveCount(0);
        await expect(frame.locator(`.exe-single-page ${exercise}`)).toHaveCount(1);
        await expect(frame.locator(`.exe-single-page ${converted}`)).toHaveCount(5);

        // The exercise sits inside the component the activity occupied, and the wrapper does not
        // answer to the same class the exercise does.
        await expect(frame.locator(`.idevice_node.printable-activity ${exercise}`)).toHaveCount(1);
        await expect(frame.locator(`.idevice_node.printable-activity ${converted}`)).toHaveCount(5);
    });

    test('points into an appendix and prints the exercise there', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'appendix');

        // One pointer per interactive activity, numbered from one without gaps.
        const references = frame.locator('.worksheet-reference');
        const count = await references.count();
        expect(count).toBeGreaterThan(0);
        for (let index = 0; index < count; index++) {
            await expect(references.nth(index)).toContainText(String(index + 1));
        }

        // The appendix holds one entry per pointer, under the matching number. This is the
        // correspondence the mode lives or dies by: a pointer to the wrong exercise is worse
        // than no appendix at all.
        const appendixTitles = frame.locator('.worksheet-activity-title').last();
        await expect(appendixTitles).toContainText(`${count}.`);
        await expect(frame.locator('.worksheet-box')).toHaveCount(EXPECTED_BOXES);
    });

    test('prints the worksheet alone when only the activities were asked for', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        await openPrintPanel(page);
        const { frame } = await choosePrintOption(page, 'idevices');

        // The same worksheet File → Print iDevices produces: the sheet, not the document.
        await expect(frame.locator('.worksheet')).toBeVisible();
        await expect(frame.locator('.worksheet-box')).toHaveCount(EXPECTED_BOXES);
        await expect(frame.locator('.exe-single-page')).toHaveCount(0);
    });
});

test.describe('Print: choosing which interactive activities to print', () => {
    // Serial for the same reason as above: these import multi-megabyte fixtures.
    test.describe.configure({ mode: 'serial' });

    const SELECTED = 'input[name="print-activity-selected"]';

    for (const mode of ['idevices', 'in-place', 'appendix']) {
        for (const selection of ['all', 'second']) {
            test(`prints ${selection} listed activities with shared legacy ids in ${mode} mode`, async ({
                authenticatedPage: page,
                createProject,
            }) => {
                const uuid = await createProject(page, 'Print selection regression');
                await gotoWorkarea(page, uuid);
                await waitForAppReady(page);
                await page.evaluate(() => {
                    const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                    const visible = binding.createPage('Visible activities');
                    const block = binding.createBlock(visible.id);
                    const addQuestion = (pageId: string, blockId: string, id: string, question: string) =>
                        binding.createComponent(pageId, blockId, 'adaptative-quiz', {
                            id,
                            htmlContent: '',
                            jsonProperties: JSON.stringify({
                                questionsGame: [{ question, typeSelect: 0, options: ['Yes', 'No'] }],
                            }),
                        });
                    addQuestion(visible.id, block, '20251021091936FIRST', 'First visible question');
                    addQuestion(visible.id, block, '20251021091936SECOND', 'Second visible question');

                    const hidden = binding.createPage('Hidden parent');
                    binding.updatePage(hidden.id, { properties: { visibility: 'false' } });
                    const child = binding.createPage('Hidden descendant', hidden.id);
                    addQuestion(child.id, binding.createBlock(child.id), 'hidden-question', 'Hidden question');
                });

                const panel = await openPrintPanel(page);
                await expect(panel.locator(SELECTED)).toHaveCount(2);
                await expect(panel.locator(`${SELECTED}[value="hidden-question"]`)).toHaveCount(0);
                if (selection === 'second') await panel.locator(`${SELECTED}[value="20251021091936FIRST"]`).uncheck();
                const { frame } = await choosePrintOption(page, mode);

                await expect(frame.locator('.worksheet-prompt')).toHaveText(
                    selection === 'all'
                        ? ['First visible question', 'Second visible question']
                        : ['Second visible question'],
                );
                await expect(frame.locator('body')).not.toContainText('Hidden question');
                await expect(frame.locator('body')).not.toContainText('Hidden descendant');
            });
        }
    }

    /** The component id of the fixture's Guess activity, as the options panel lists it. */
    async function guessId(page: Page): Promise<string> {
        return page.evaluate(() => {
            const app = window as any;
            const list: { id: string; type: string }[] = app.SharedExporters.listProjectInteractiveActivities(
                app.eXeLearning.app.project._yjsBridge.documentManager,
            );
            return list.find(activity => activity.type === 'guess')?.id ?? '';
        });
    }

    test('lists every activity, those with a printed form ticked, only while activities are to be printed', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        const selection = panel.locator('.print-activities-selection');

        // A rubric, a checklist, two forms and the Guess, each ticked, and the download button: it
        // can never be printed, so it is listed cleared and marked as printing its title only.
        await expect(selection).toBeVisible();
        await expect(selection.locator(SELECTED)).toHaveCount(6);
        await expect(selection.locator(`${SELECTED}:checked`)).toHaveCount(5);
        const cleared = selection.locator(`${SELECTED}:not(:checked)`);
        await expect(cleared).toHaveCount(1);
        await expect(cleared).toHaveAccessibleDescription('Title only');
        const selectAll = selection.locator('#print-activity-select-all');
        await expect(selectAll).not.toBeChecked();
        expect(await selectAll.evaluate(node => (node as HTMLInputElement).indeterminate)).toBe(true);
        // Named by page, then by block or iDevice.
        await expect(selection.locator('.print-activities-list label').first()).toContainText(' — ');

        await panel.locator('input[name="print-activity-mode"][value="omit"]').check();
        await expect(selection).toBeHidden();
        await panel.locator('input[name="print-activity-mode"][value="appendix"]').check();
        await expect(selection).toBeVisible();
    });

    test('cannot be printed with none ticked, unless none is to be printed', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        await waitForPreview(page);
        const print = page.locator('.print-preview-print-btn');
        const status = panel.locator('.print-options-status');
        const selectAll = panel.locator('#print-activity-select-all');
        await expect(print).toBeEnabled();
        await expect(status).toBeEmpty();

        // "Select all" starts half ticked, as the download button starts cleared: ticking it ticks
        // every activity, and clearing it then clears them all.
        await selectAll.check();
        await selectAll.uncheck();
        for (const box of await panel.locator(SELECTED).all()) await expect(box).not.toBeChecked();
        await waitForPreview(page);
        await expect(print).toBeDisabled();
        await expect(status).toContainText('Select at least one activity');

        await panel.locator('input[name="print-activity-mode"][value="omit"]').check();
        await waitForPreview(page);
        await expect(print).toBeEnabled();
        await expect(status).toBeEmpty();

        await panel.locator('input[name="print-activity-mode"][value="in-place"]').check();
        await waitForPreview(page);
        await expect(print).toBeDisabled();

        // One is enough, and "all" shows that only some are ticked.
        await panel.locator(SELECTED).first().check();
        await waitForPreview(page);
        await expect(print).toBeEnabled();
        await expect(status).toBeEmpty();
        expect(await selectAll.evaluate(node => (node as HTMLInputElement).indeterminate)).toBe(true);
    });

    test('leaves out of the document an activity left unticked', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        await panel.locator(`${SELECTED}[value="${await guessId(page)}"]`).uncheck();
        const { frame } = await choosePrintOption(page, 'appendix');

        // Neither the game, nor its exercise, nor a pointer to one.
        await expect(frame.locator('.worksheet-activity[data-idevice="guess"]')).toHaveCount(0);
        await expect(frame.locator('.adivina-DataGame')).toHaveCount(0);
        // The other four that can be printed are numbered from one without a gap.
        const references = frame.locator('.worksheet-reference');
        await expect(references).toHaveCount(4);
        for (let index = 0; index < 4; index++) await expect(references.nth(index)).toContainText(String(index + 1));
    });

    test('leaves off the worksheet an activity left unticked', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        await openFixtureProject(page, createProject);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        await panel.locator(`${SELECTED}[value="${await guessId(page)}"]`).uncheck();
        const { frame } = await choosePrintOption(page, 'idevices');

        await expect(frame.locator('.worksheet')).toBeVisible();
        await expect(frame.locator('.worksheet-activity[data-idevice="guess"]')).toHaveCount(0);
        await expect(frame.locator('.worksheet-activity').first()).toBeVisible();
    });

    test('scrolls only the list of a large project, and the whole panel when the window is short', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        // Tall enough for the options and part of the list.
        await page.setViewportSize({ width: 1280, height: 900 });
        const uuid = await createProject(page, 'Print many activities');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await openElpFile(page, CROSSWORD_FIXTURE);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        expect(await panel.locator(SELECTED).count()).toBeGreaterThan(5);
        const body = panel.locator('.print-options-body');
        const list = panel.locator('.print-activities-list');
        const overflows = (box: Locator) => box.evaluate(node => node.scrollHeight > node.clientHeight + 1);

        /**
         * Reach the last activity by scrolling it into view, and check that it shows inside the list
         * and the panel, and that it can be clicked there, ticked or cleared as it starts: the last
         * may be one that can never be printed.
         */
        async function clickLastActivity() {
            const last = panel.locator(SELECTED).last();
            await last.scrollIntoViewIfNeeded();
            await expect(last).toBeInViewport();
            const wasChecked = await last.isChecked();
            await last.click();
            await expect(last).toBeChecked({ checked: !wasChecked });
            const lastBox = (await last.boundingBox())!;
            const listBox = (await list.boundingBox())!;
            const panelBox = (await panel.boundingBox())!;
            const bottom = Math.min(listBox.y + listBox.height, panelBox.y + panelBox.height);
            expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(bottom + 1);
        }

        // Only the list scrolls, so the options above it stay where they are.
        expect(await overflows(list)).toBe(true);
        expect(await overflows(body)).toBe(false);
        const choice = panel.locator('input[name="print-activity-mode"]').first();
        const choiceTop = (await choice.boundingBox())!.y;
        await clickLastActivity();
        expect((await choice.boundingBox())!.y).toBeCloseTo(choiceTop, 0);

        // Too short for the options and three activities: the list keeps three, and the panel
        // scrolls as a whole to reach them.
        await page.setViewportSize({ width: 1280, height: 600 });
        await expect.poll(() => overflows(body)).toBe(true);
        const row = (await list.locator('.form-check').first().boundingBox())!.height;
        expect((await list.boundingBox())!.height).toBeGreaterThanOrEqual(3 * row - 1);
        await clickLastActivity();
    });
});

test.describe('Print: the activities that can never be printed', () => {
    const SELECTED = 'input[name="print-activity-selected"]';
    const TITLE_ONLY = '.print-activities-title-only';

    /** A padlock's markup, guarding the given writing. */
    const padlock = (feedback: string) =>
        '<div class="candado-IDevice">' +
        '<div class="candado-instructions js-hidden"><p>Busca el código en la unidad</p></div>' +
        `<div class="candado-retro js-hidden">${feedback}</div>` +
        '</div>';

    /** Open a new project holding the given activities on one page, each in a block named as given. */
    async function openProjectWith(
        page: Page,
        createProject: (page: Page, title?: string) => Promise<string>,
        activities: { type: string; html: string; block: string }[],
    ) {
        const uuid = await createProject(page, 'Print unprintable activities');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(activities => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Activities');
            for (const { type, html, block } of activities)
                binding.createComponent(parent.id, binding.createBlock(parent.id, block), type, { htmlContent: html });
        }, activities);
    }

    /** A padlock that prints its writing, beside a map and a website that can never be printed. */
    const MIXED = [
        { type: 'padlock', html: padlock('<p>Texto desbloqueado</p>'), block: 'Candado' },
        { type: 'map', html: '', block: 'Mapa de la península' },
        { type: 'external-website', html: '', block: 'Web del museo' },
    ];

    test('marks none as printing its title only when the project has none, a padlock guarding nothing included', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await openProjectWith(page, createProject, [{ type: 'padlock', html: padlock(''), block: 'Candado vacío' }]);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        await expect(panel.locator(SELECTED)).toHaveCount(1);
        await expect(panel.locator(SELECTED)).toBeChecked();
        await expect(panel.locator(TITLE_ONLY)).toHaveCount(0);

        // A padlock can be printed. One that guards nothing still says so where it stood.
        const { frame } = await choosePrintOption(page, 'in-place');
        await expect(frame.locator('.worksheet-activity-unprintable[data-idevice="padlock"]')).toHaveCount(1);
    });

    test('lists them cleared and marked title only, and prints their titles once ticked', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await openProjectWith(page, createProject, MIXED);

        const panel = await openPrintPanel(page);
        await panel.waitFor({ state: 'visible', timeout: 15000 });
        const boxes = panel.locator(SELECTED);
        await expect(boxes).toHaveCount(3);
        // Listed with the others, each marked; only the activity with a printed form starts ticked.
        await expect(boxes.nth(0)).toBeChecked();
        await expect(boxes.nth(1)).not.toBeChecked();
        await expect(boxes.nth(2)).not.toBeChecked();
        await expect(panel.locator(TITLE_ONLY)).toHaveText(['Title only', 'Title only']);
        await expect(panel.locator('#print-activity-select-all')).not.toBeChecked();

        // In the appendix: no pointer, no entry and no block for them.
        let { frame } = await choosePrintOption(page, 'appendix');
        await expect(frame.locator('.worksheet-reference')).toHaveCount(1);
        await expect(frame.locator('.worksheet-activity[data-idevice="padlock"] .worksheet-item')).toHaveText(
            'Texto desbloqueado',
        );
        await expect(frame.locator('.worksheet-activity-unprintable')).toHaveCount(0);
        await expect(frame.locator('body')).not.toContainText('Mapa de la península');
        await expect(frame.locator('body')).not.toContainText('Web del museo');

        // Ticked, each takes a number, a pointer and its note.
        await boxes.nth(1).check();
        await boxes.nth(2).check();
        await expect(panel.locator('#print-activity-select-all')).toBeChecked();
        ({ frame } = await waitForPreview(page));
        await expect(frame.locator('.worksheet-reference')).toHaveCount(3);
        const notes = frame.locator('#section-worksheet-appendix .worksheet-activity-unprintable');
        await expect(notes).toHaveCount(2);
        await expect(notes.nth(0)).toHaveAttribute('data-idevice', 'map');
        await expect(notes.nth(0)).toContainText('Mapa de la península');
        await expect(notes.nth(1)).toHaveAttribute('data-idevice', 'external-website');
        await expect(notes.nth(1)).toContainText('Web del museo');
        // An entry is its heading and its note, so a page break never comes between them.
        await expect(notes.nth(0)).toHaveCSS('break-inside', 'avoid');

        // Where the author put them, each block keeps its title above the note.
        ({ frame } = await choosePrintOption(page, 'in-place'));
        await expect(frame.locator('.worksheet-activity-unprintable')).toHaveCount(2);
        await expect(frame.locator('body')).toContainText('Mapa de la península');

        // Cleared again, they go from the page, blocks and all.
        await boxes.nth(1).uncheck();
        await boxes.nth(2).uncheck();
        ({ frame } = await waitForPreview(page));
        await expect(frame.locator('.worksheet-activity-unprintable')).toHaveCount(0);
        await expect(frame.locator('body')).not.toContainText('Mapa de la península');

        // With no activity to print, there is no list to choose from.
        await panel.locator('input[name="print-activity-mode"][value="omit"]').check();
        await expect(panel.locator('.print-activities-selection')).toBeHidden();
    });

    test('leaves them out of the teacher’s note on the worksheet until ticked', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await openProjectWith(page, createProject, MIXED);

        const panel = await openPrintPanel(page);
        let { frame } = await choosePrintOption(page, 'idevices');
        await expect(frame.locator('.worksheet-activity[data-idevice="padlock"]')).toHaveCount(1);
        await expect(frame.locator('.worksheet-unsupported')).toHaveCount(0);

        const boxes = panel.locator(SELECTED);
        await expect(boxes.nth(1)).toBeEnabled();
        await boxes.nth(1).check();
        await boxes.nth(2).check();
        ({ frame } = await waitForPreview(page));
        const note = frame.locator('.worksheet-unsupported');
        await expect(note.locator('li')).toHaveCount(2);
        // Named as the editor names their iDevices, not by their types, and promised nothing.
        const names = await page.evaluate(() =>
            ['map', 'external-website'].map(
                type => (window as any).eXeLearning.app.idevices.getIdeviceInstalled(type).title as string,
            ),
        );
        await expect(note.locator('li')).toHaveText([
            `${names[0]} — Activities: Not available in print (1)`,
            `${names[1]} — Activities: Not available in print (1)`,
        ]);
        await expect(note).not.toContainText(/\byet\b/);
    });
});

test.describe('Print: a folded block opens on paper', () => {
    test('prints a folded block that is visible, and leaves the hidden ones folded', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Folded blocks');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        // Three blocks, all folded. Only the first is the reader's to see.
        await page.evaluate(() => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Folded');
            const kinds: [string, string, string][] = [
                ['ep-open', '', ''],
                ['ep-hidden', 'visibility', 'false'],
                ['ep-teacher', 'teacherOnly', 'true'],
            ];
            for (const [cssClass, property, value] of kinds) {
                const block = binding.createBlock(parent.id, `Block ${cssClass}`);
                const properties = binding.getBlockMap(parent.id, block).get('properties');
                properties.set('cssClass', cssClass);
                properties.set('minimized', 'true');
                if (property) properties.set(property, value);
                binding.createComponent(parent.id, block, 'text', {
                    htmlContent: `<p>Content of ${cssClass}</p>`,
                });
            }
        });

        // Nothing here is an interactive activity, so Print opens the preview with nothing to
        // choose about activities — which is the path most projects take, and the one this rule
        // has to hold on.
        const panel = await openPrintPanel(page);
        await expect(page.locator('#printPreviewOverlay')).toHaveAttribute('data-visible', 'true', {
            timeout: 15000,
        });
        const frame = page.frameLocator('.print-preview-iframe');
        await frame.locator('body').waitFor({ state: 'visible', timeout: 30000 });

        const content = (cssClass: string) => frame.locator(`article.${cssClass} .box-content`);

        // With "Print the content of minimized boxes" ticked, the preview shows the folded block open, as it
        // prints, with no toggle to fold it back.
        await panel.locator('#printOptUnfoldBlocks').check();
        await expect(content('ep-open')).toBeVisible();
        await expect(frame.locator('article.ep-open .box-toggle')).toBeHidden();

        await page.emulateMedia({ media: 'print' });
        await expect(content('ep-open')).toBeVisible();
        await expect(content('ep-open')).toContainText('Content of ep-open');
        // Folded is not the same as hidden: neither of these is the reader's to see.
        await expect(frame.locator('article.ep-hidden')).toBeHidden();
        await expect(frame.locator('article.ep-teacher')).toBeHidden();

        // Nor does opening it on screen show what is hidden.
        await page.emulateMedia({ media: 'screen' });
        await expect(frame.locator('article.ep-hidden')).toBeHidden();
        await expect(frame.locator('article.ep-teacher')).toBeHidden();
    });

    test('prints the blocks as the preview shows them unless "Print the content of minimized boxes" is ticked', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Print as shown');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        // Two blocks the author folded and one left open.
        await page.evaluate(() => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('As shown');
            const kinds: [string, boolean][] = [
                ['ep-folded', true],
                ['ep-reopened', true],
                ['ep-closed', false],
            ];
            for (const [cssClass, minimized] of kinds) {
                const block = binding.createBlock(parent.id, `Block ${cssClass}`);
                const properties = binding.getBlockMap(parent.id, block).get('properties');
                properties.set('cssClass', cssClass);
                properties.set('minimized', String(minimized));
                binding.createComponent(parent.id, block, 'text', {
                    htmlContent: `<p>Content of ${cssClass}</p>`,
                });
            }
        });

        const panel = await openPrintPanel(page);
        await waitForPreview(page);
        const frame = page.frameLocator('.print-preview-iframe');
        const content = (cssClass: string) => frame.locator(`article.${cssClass} .box-content`);
        const toggle = (cssClass: string) => frame.locator(`article.${cssClass} .box-toggle`);
        const option = panel.locator('#printOptUnfoldBlocks');

        // Cleared at first: the preview keeps the author's folds, with their toggles.
        await expect(option).not.toBeChecked();
        await expect(frame.locator('html')).toHaveClass(/\bexe-print-as-shown\b/);
        await expect(content('ep-folded')).toBeHidden();
        await expect(content('ep-closed')).toBeVisible();
        await expect(toggle('ep-folded')).toBeVisible();

        // Printing everything, the preview opens every block, as it prints, and offers no toggle.
        await option.check();
        for (const cssClass of ['ep-folded', 'ep-reopened', 'ep-closed']) await expect(content(cssClass)).toBeVisible();
        await expect(toggle('ep-folded')).toBeHidden();

        // Printing as shown, the author's folds and the toggles come back. The reader opens one of
        // the folded blocks and folds the open one, in the preview.
        await option.uncheck();
        await waitForPreview(page);
        // The preview is not drawn again, or what the reader does would be lost.
        await expect(frame.locator('html')).toHaveClass(/\bexe-print-as-shown\b/);
        await expect(content('ep-folded')).toBeHidden();
        await expect(content('ep-reopened')).toBeHidden();
        await toggle('ep-reopened').click();
        await expect(content('ep-reopened')).toBeVisible();
        await toggle('ep-closed').click();
        await expect(content('ep-closed')).toBeHidden();

        await page.emulateMedia({ media: 'print' });
        await expect(content('ep-folded')).toBeHidden();
        await expect(content('ep-reopened')).toBeVisible();
        await expect(content('ep-closed')).toBeHidden();

        // Ticked again, every block is open, on screen and on paper.
        await page.emulateMedia({ media: 'screen' });
        await option.check();
        await expect(frame.locator('html')).not.toHaveClass(/\bexe-print-as-shown\b/);
        await expect(content('ep-closed')).toBeVisible();
        await page.emulateMedia({ media: 'print' });
        await expect(content('ep-folded')).toBeVisible();
        await expect(content('ep-reopened')).toBeVisible();
        await expect(content('ep-closed')).toBeVisible();

        // Cleared once more, what the reader did is still there.
        await page.emulateMedia({ media: 'screen' });
        await option.uncheck();
        await expect(content('ep-reopened')).toBeVisible();
        await expect(content('ep-closed')).toBeHidden();

        // The fallback must copy these live folds, not reload the author's original HTML.
        await frame.locator('body').evaluate(() => {
            window.print = () => {};
            const canvas = document.createElement('canvas');
            canvas.id = 'snapshot-drawing';
            canvas.width = 20;
            canvas.height = 20;
            canvas.getContext('2d')!.fillRect(0, 0, 20, 20);
            document.querySelector('article.ep-reopened .box-content')!.append(canvas);
        });
        await page.locator('.print-preview-print-btn').click();
        await expect(page.locator('.print-preview-notice')).toBeVisible();
        const [tab] = await Promise.all([
            page.context().waitForEvent('page'),
            page.locator('.print-preview-open-tab-btn').click(),
        ]);
        await tab.waitForURL(/^blob:/);
        await tab.waitForLoadState();
        await expect(tab.locator('html')).toHaveClass(/\bexe-print-as-shown\b/);
        await expect(tab.locator('article.ep-folded .box-content')).toBeHidden();
        await expect(tab.locator('article.ep-reopened .box-content')).toBeVisible();
        await expect(tab.locator('article.ep-closed .box-content')).toBeHidden();
        await expect(tab.locator('img#snapshot-drawing')).toHaveAttribute('src', /^data:image\/png/);
        expect(await tab.evaluate(() => window.opener)).toBeNull();
        await page.locator('.print-preview-close-btn').click();
        await tab.emulateMedia({ media: 'print' });
        await expect(tab.locator('article.ep-folded .box-content')).toBeHidden();
        await expect(tab.locator('article.ep-reopened .box-content')).toBeVisible();
        await expect(tab.locator('article.ep-closed .box-content')).toBeHidden();
        await tab.close();
    });

    test('offers no choice about folded blocks for the worksheet', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Worksheet folds');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await openElpFile(page, FIXTURE);

        const panel = await openPrintPanel(page);
        await waitForPreview(page);
        await expect(panel.locator('#printOptUnfoldBlocks')).toBeEnabled();

        await choosePrintOption(page, 'idevices');
        await expect(panel.locator('#printOptUnfoldBlocks')).toBeDisabled();
    });
});

test.describe('Print: every iDevice of a block', () => {
    /** What the block holds, as each line reads on paper. */
    const PRINTED = [
        'First text',
        'First feedback',
        'Second text',
        'Second feedback',
        'First UDL content',
        'Second UDL content',
    ];

    /**
     * Open the panel on a block holding two Text iDevices with their feedback and two UDL ones,
     * with an activity in another block so that the panel offers the document's choices.
     *
     * Each pair's ids begin with the same 14 characters, as the editor makes them and as an
     * imported project has them: printing used to take the second of each pair for a duplicate.
     */
    async function openBlockOfPairs(
        page: Page,
        createProject: (page: Page, title?: string) => Promise<string>,
        minimized: boolean,
    ) {
        const uuid = await createProject(page, 'Two of a kind');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(minimized => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            // A Text iDevice's markup, its feedback folded behind its button as the editor writes it.
            const text = (body: string, feedback: string) =>
                `<p>${body}</p><div class="iDevice_buttons feedback-button js-required">` +
                '<input type="button" class="feedbacktooglebutton" value="Show feedback"></div>' +
                `<div class="feedback js-feedback js-hidden" style="display: none;"><p>${feedback}</p></div>`;
            const parent = binding.createPage('Two of a kind');
            const block = binding.createBlock(parent.id, 'Pairs');
            const properties = binding.getBlockMap(parent.id, block).get('properties');
            properties.set('cssClass', 'ep-pairs');
            properties.set('minimized', String(minimized));
            binding.createComponent(parent.id, block, 'text', {
                id: 'idevice-1792142548773-k5l2boxls',
                htmlContent: text('First text', 'First feedback'),
            });
            binding.createComponent(parent.id, block, 'text', {
                id: 'idevice-1792142582173-47ljbrp27',
                htmlContent: text('Second text', 'Second feedback'),
            });
            binding.createComponent(parent.id, block, 'udl-content', {
                id: '20251021091936QALZGN',
                htmlContent: '<p>First UDL content</p>',
            });
            binding.createComponent(parent.id, block, 'udl-content', {
                id: '20251021091936TCNYKR',
                htmlContent: '<p>Second UDL content</p>',
            });
            binding.createComponent(parent.id, binding.createBlock(parent.id, 'Quiz'), 'adaptative-quiz', {
                htmlContent: '',
                jsonProperties: JSON.stringify({
                    questionsGame: [{ question: 'A question', typeSelect: 0, options: ['Yes', 'No'] }],
                }),
            });
        }, minimized);

        return openPrintPanel(page);
    }

    test('prints both of each pair, feedback included, in every choice that prints the document', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await openBlockOfPairs(page, createProject, false);

        for (const mode of ['appendix', 'in-place', 'omit']) {
            const { frame } = await choosePrintOption(page, mode);
            const block = frame.locator('article.ep-pairs');
            await page.emulateMedia({ media: 'print' });
            for (const line of PRINTED) await expect(block.getByText(line)).toBeVisible();
            await page.emulateMedia({ media: 'screen' });
        }
    });

    test('prints a folded block of pairs closed as shown, and every one of them once unfolded', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const panel = await openBlockOfPairs(page, createProject, true);
        const { frame } = await waitForPreview(page);
        const block = frame.locator('article.ep-pairs');

        // As shown: the author folded it, so its content stays off paper.
        await page.emulateMedia({ media: 'print' });
        await expect(block.locator('.box-content')).toBeHidden();

        await page.emulateMedia({ media: 'screen' });
        await panel.locator('#printOptUnfoldBlocks').check();
        await page.emulateMedia({ media: 'print' });
        for (const line of PRINTED) await expect(block.getByText(line)).toBeVisible();
        await page.emulateMedia({ media: 'screen' });
    });
});

test.describe('Print: teacher-only content', () => {
    test('restores activities only after hiding and showing the only activities, kept for teachers', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Only teacher activities');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(() => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Teacher activities');
            const block = binding.createBlock(parent.id, 'Teacher quiz');
            binding.getBlockMap(parent.id, block).get('properties').set('teacherOnly', 'true');
            binding.createComponent(parent.id, block, 'adaptative-quiz', {
                id: 'teacher-quiz',
                htmlContent: '',
                jsonProperties: JSON.stringify({
                    questionsGame: [{ question: 'A teacher question', typeSelect: 0, options: ['Yes', 'No'] }],
                }),
            });
        });

        const panel = await openPrintPanel(page);
        const option = panel.locator('#printOptTeacherOnly');
        await waitForPreview(page);
        await option.check();
        let { frame } = await choosePrintOption(page, 'idevices');
        await expect(frame.locator('.worksheet')).toBeVisible();
        await expect(frame.locator('.worksheet')).toContainText('A teacher question');

        await option.uncheck();
        ({ frame } = await waitForPreview(page));
        await expect(frame.locator('body.exe-single-page')).toBeVisible();
        await expect(frame.locator('#teacher-quiz')).toHaveCount(0);
        await expect(panel.locator('input[name="print-activity-mode"]')).toHaveCount(0);
        await option.check();
        await expect(panel.locator('input[name="print-activity-mode"][value="idevices"]')).toBeChecked();
        ({ frame } = await waitForPreview(page));
        await expect(frame.locator('.worksheet')).toBeVisible();
        await expect(frame.locator('.worksheet')).toContainText('A teacher question');
    });

    test('is offered when the project has some, and prints once ticked, its activities as the others', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Teacher notes');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(() => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const quiz = (question: string) => ({
                htmlContent: '',
                jsonProperties: JSON.stringify({
                    questionsGame: [{ question, typeSelect: 0, options: ['Yes', 'No'] }],
                }),
            });
            const parent = binding.createPage('For the class');
            const lesson = binding.createBlock(parent.id, 'Lesson');
            binding.createComponent(parent.id, lesson, 'text', { htmlContent: '<p>Lesson text</p>' });
            binding.createComponent(parent.id, lesson, 'adaptative-quiz', quiz('A question'));
            const notes = binding.createBlock(parent.id, 'Notes');
            const properties = binding.getBlockMap(parent.id, notes).get('properties');
            properties.set('cssClass', 'ep-teacher-notes');
            properties.set('teacherOnly', 'true');
            binding.createComponent(parent.id, notes, 'text', {
                id: 'teacher-notes',
                htmlContent: '<p>Teacher notes</p>',
            });
            binding.createComponent(parent.id, notes, 'adaptative-quiz', { id: 'teacher-quiz', ...quiz('Q') });
        });

        const panel = await openPrintPanel(page);
        const option = panel.locator('#printOptTeacherOnly');
        const teacherBox = panel.locator('input[name="print-activity-selected"][value="teacher-quiz"]');
        let { frame } = await waitForPreview(page);
        const notes = () => frame.locator('#teacher-notes');

        // Offered, and clear: content kept for teachers prints only when asked for, its activity
        // neither listed nor in the document.
        await expect(option).toBeVisible();
        await expect(option).not.toBeChecked();
        await expect(teacherBox).toHaveCount(0);
        await expect(frame.locator('#teacher-quiz')).toHaveCount(0);
        await page.emulateMedia({ media: 'print' });
        await expect(notes()).toBeHidden();
        await page.emulateMedia({ media: 'screen' });

        // Ticked, the notes print, and the activity is listed, marked and ticked: in the appendix,
        // a pointer stands where it was and its exercise is at the back.
        await option.check();
        await expect(teacherBox).toBeChecked();
        await expect(teacherBox).toHaveAccessibleDescription('Teacher only');
        ({ frame } = await choosePrintOption(page, 'appendix'));
        await page.emulateMedia({ media: 'print' });
        await expect(notes()).toBeVisible();
        await expect(notes()).toContainText('Teacher notes');
        await expect(frame.locator('#teacher-quiz .worksheet-reference')).toBeVisible();
        await expect(frame.locator('#teacher-quiz-appendix')).toBeVisible();
        await page.emulateMedia({ media: 'screen' });

        // Where it was, an exercise, as any other activity.
        ({ frame } = await choosePrintOption(page, 'in-place'));
        await page.emulateMedia({ media: 'print' });
        await expect(notes()).toBeVisible();
        await expect(frame.locator('#teacher-quiz .worksheet-activity')).toBeVisible();
        await page.emulateMedia({ media: 'screen' });

        // Cleared again, both go.
        await option.uncheck();
        await expect(teacherBox).toHaveCount(0);
        ({ frame } = await waitForPreview(page));
        await expect(frame.locator('#teacher-quiz')).toHaveCount(0);
        await page.emulateMedia({ media: 'print' });
        await expect(notes()).toBeHidden();
        await page.emulateMedia({ media: 'screen' });
    });

    test('is not offered when the project has none', async ({ authenticatedPage: page, createProject }) => {
        const uuid = await createProject(page, 'No teacher notes');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        const panel = await openPrintPanel(page);
        await waitForPreview(page);

        await expect(panel.locator('#printOptUnfoldBlocks')).toBeVisible();
        await expect(panel.locator('#printOptTeacherOnly')).toBeHidden();
    });
});

test.describe('Print: feedback folds as the preview shows it', () => {
    for (const { type, missingTranslations, missingTemplate } of [
        { type: 'text', missingTranslations: false, missingTemplate: false },
        { type: 'casestudy', missingTranslations: false, missingTemplate: false },
        { type: 'text', missingTranslations: true, missingTemplate: false },
        { type: 'text', missingTranslations: true, missingTemplate: true },
    ]) {
        test(`prints ${type} feedback open and lets it fold, missing translations=${missingTranslations}, missing template=${missingTemplate}`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, 'Feedback on paper');
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            const scriptErrors: string[] = [];
            page.on('pageerror', error => scriptErrors.push(error.message));
            const warnings: string[] = [];
            page.on('console', message => {
                if (message.type() === 'warning') warnings.push(message.text());
            });
            let unavailableLocales = 0;
            let unavailableTemplates = 0;
            if (missingTranslations) {
                // Simulate unavailable compiled locales, with or without a source template to fall back to.
                await page.route('**/common_i18n.*.js*', route => {
                    unavailableLocales++;
                    return route.fulfill({ status: 503, body: 'Unavailable' });
                });
            }
            if (missingTemplate) {
                await page.route('**/common_i18n.js*', route => {
                    unavailableTemplates++;
                    return route.fulfill({ status: 503, body: 'Unavailable' });
                });
            }
            await page.evaluate(type => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Feedback');
                const block = binding.createBlock(parent.id, 'With feedback');
                binding.createComponent(
                    parent.id,
                    block,
                    type,
                    type === 'text'
                        ? {
                              htmlContent:
                                  '<p>Question text</p><div class="iDevice_buttons feedback-button js-required">' +
                                  '<input type="button" class="feedbacktooglebutton" value="Show feedback"></div>' +
                                  '<div class="feedback js-feedback js-hidden" style="display: none;"><p>The answer</p></div>',
                          }
                        : {
                              htmlContent: '',
                              jsonProperties: JSON.stringify({
                                  history: '<p>A case to study</p>',
                                  textInfoDurationInput: '',
                                  textInfoParticipantsInput: '',
                                  activities: [{ activity: '<p>Question text</p>', feedback: '<p>The answer</p>' }],
                              }),
                          },
                );
            }, type);

            const panel = await openPrintPanel(page);
            const { frame } = await waitForPreview(page);
            const feedback = frame.locator('.feedback');
            const option = panel.locator('#printOptUnfoldBlocks');

            // Open on paper by default, as printing has always left it.
            await page.emulateMedia({ media: 'print' });
            await expect(feedback).toBeVisible();
            await page.emulateMedia({ media: 'screen' });

            // Printing as shown, its button folds it, on screen and on paper.
            await frame.locator('.feedbacktooglebutton').click();
            await expect(feedback).toBeHidden();
            await page.emulateMedia({ media: 'print' });
            await expect(feedback).toBeHidden();
            await page.emulateMedia({ media: 'screen' });

            // Printing every box open prints every feedback open too.
            await option.check();
            await page.emulateMedia({ media: 'print' });
            await expect(feedback).toBeVisible();
            await page.emulateMedia({ media: 'screen' });

            // Back to printing as shown, the feedback the user folded stays folded.
            await option.uncheck();
            await page.emulateMedia({ media: 'print' });
            await expect(feedback).toBeHidden();
            await page.emulateMedia({ media: 'screen' });
            expect(scriptErrors).toEqual([]);
            if (missingTranslations) expect(unavailableLocales).toBeGreaterThan(0);
            if (missingTemplate) {
                expect(unavailableTemplates).toBeGreaterThan(0);
                expect(warnings).toContain(
                    '[PrintPreviewExporter] Translation resources unavailable; continuing without shared translations.',
                );
            }
        });
    }
});

test.describe('Print: when printing does not start', () => {
    /** Open the preview of a new project, ready to print. */
    async function openPreview(page: Page, createProject: (page: Page, title?: string) => Promise<string>) {
        const uuid = await createProject(page, 'Printing does not start');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await openPrintPanel(page);
        return waitForPreview(page);
    }

    test('says so, and opens the preview in a tab of its own', async ({ authenticatedPage: page, createProject }) => {
        const { frame } = await openPreview(page, createProject);
        // A browser that does not let the page print: print() returns, nothing opens, no error.
        await frame.locator('body').evaluate(() => {
            window.print = () => {};
        });
        const notice = page.locator('.print-preview-notice');
        await expect(notice).toBeHidden();

        await page.locator('.print-preview-print-btn').click();

        await expect(notice).toBeVisible({ timeout: 10000 });
        await expect(notice).toHaveAttribute('role', 'alert');
        // A browser cannot make a PDF of its own: that way out is the desktop app's.
        await expect(page.locator('.print-preview-pdf-btn')).toBeHidden();
        await expect(page.locator('.print-preview-notice-pdf-btn')).toBeHidden();
        const [tab] = await Promise.all([
            page.context().waitForEvent('page'),
            page.locator('.print-preview-open-tab-btn').click(),
        ]);
        await tab.waitForURL(/^blob:/);
        await tab.waitForLoadState();
        expect(tab.url()).toMatch(/^blob:/);
        await expect(tab.locator('body.exe-single-page')).toHaveCount(1);
        await tab.close();
    });

    for (const canceled of [false, true]) {
        test(
            'uses the native result after beforeprint, canceled=' + canceled,
            async ({ authenticatedPage: page, createProject }) => {
                await openPreview(page, createProject);
                await page.evaluate(cancel => {
                    (window as any).electronAPI = {
                        printPreview: async (url: string) => {
                            const frame = document.querySelector<HTMLIFrameElement>('.print-preview-iframe')!;
                            frame.contentWindow!.dispatchEvent(new Event('beforeprint'));
                            (window as any).__printedSnapshot = await (await fetch(url)).text();
                            return { success: false, canceled: cancel, error: 'No valid printers available' };
                        },
                    };
                }, canceled);
                await page.locator('.print-preview-print-btn').click();
                await expect
                    .poll(() => page.evaluate(() => (window as any).__printedSnapshot || ''))
                    .toContain('exe-single-page');
                await expect(page.locator('.print-preview-print-btn')).toBeEnabled();
                if (canceled) await expect(page.locator('.print-preview-notice')).toBeHidden();
                else await expect(page.locator('.print-preview-notice')).toBeVisible();
            },
        );
    }

    test('stays quiet when printing starts', async ({ authenticatedPage: page, createProject, browserName }) => {
        const { frame } = await openPreview(page, createProject);
        if (browserName !== 'chromium') {
            // Firefox and WebKit hold the page while their print dialog is open, so the click would
            // never return. There print stands in for what it does first: firing beforeprint.
            await frame.locator('body').evaluate(() => {
                window.print = () => {
                    window.dispatchEvent(new Event('beforeprint'));
                };
            });
        }
        const started = frame
            .locator('body')
            .evaluate(
                () => new Promise<boolean>(resolve => window.addEventListener('beforeprint', () => resolve(true))),
            );

        await page.locator('.print-preview-print-btn').click();

        expect(await started).toBe(true);
        // Past the wait for printing to start, which beforeprint has already ended.
        await page.waitForTimeout(3000);
        await expect(page.locator('.print-preview-notice')).toBeHidden();
    });
});

test.describe('Print: text is laid out in the preview as on paper', () => {
    test('styles links, code and quotes, and leaves the margin, as they print', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Text on paper');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(() => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Text');
            // A quote written the way the editor writes it: its paragraph on a line of its own. The
            // link is external: those take the text's colour, while a link within the page keeps
            // the style's, as the controls iDevices build from links do.
            binding.createComponent(parent.id, binding.createBlock(parent.id, 'Text'), 'text', {
                htmlContent:
                    '<p id="lead" style="color: rgb(10, 20, 30)">See <a id="link" href="https://example.org/">the lead</a>.</p>' +
                    `<pre id="code">${'x'.repeat(400)}</pre>` +
                    '<blockquote id="quote">\n  <p>A quotation of one line.</p>\n</blockquote>',
            });
        });

        await openPrintPanel(page);
        const { frame } = await waitForPreview(page);
        const measure = () =>
            frame.locator('body').evaluate(() => {
                const style = (id: string) => getComputedStyle(document.getElementById(id)!);
                return {
                    linkColour: style('link').color,
                    linkLine: style('link').textDecorationLine,
                    codeWraps: style('code').whiteSpace,
                    codeOverflows:
                        document.getElementById('code')!.scrollWidth > document.getElementById('code')!.clientWidth,
                    quoteHeight: document.getElementById('quote')!.getBoundingClientRect().height,
                    paperMargin: getComputedStyle(document.querySelector('.exe-single-page')!).paddingLeft,
                };
            });

        const screen = await measure();
        expect(screen.linkColour).toBe('rgb(10, 20, 30)');
        expect(screen.linkLine).toBe('underline');
        expect(screen.codeWraps).toBe('pre-wrap');
        expect(screen.codeOverflows).toBe(false);
        // 15 mm at 96 dpi.
        expect(Number.parseFloat(screen.paperMargin)).toBeCloseTo(56.69, 1);

        await page.emulateMedia({ media: 'print' });
        const paper = await measure();
        await page.emulateMedia({ media: null });
        expect(paper.linkColour).toBe(screen.linkColour);
        expect(paper.linkLine).toBe('underline');
        expect(paper.codeWraps).toBe('pre-wrap');
        expect(paper.codeOverflows).toBe(false);
        // No blank lines from the quote's own line breaks on paper.
        expect(paper.quoteHeight).toBe(screen.quoteHeight);
    });

    test('leaves the paper margin as the only one, with a style that pads its content on screen', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Padded style');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        // Universal pads its content on screen, and takes the padding off on paper.
        await page.evaluate(() => (window as any).eXeLearning.app.themes.selectTheme('universal', true, true));

        await openPrintPanel(page);
        const { frame } = await waitForPreview(page);
        const padding = await frame.locator('body').evaluate(() => ({
            paper: getComputedStyle(document.body).paddingLeft,
            content: getComputedStyle(document.querySelector('.exe-content')!).paddingLeft,
        }));

        expect(Number.parseFloat(padding.paper)).toBeCloseTo(56.69, 1);
        expect(padding.content).toBe('0px');
    });
});

test.describe('Print: a formula shows once', () => {
    /**
     * Whether the MathML a pre-rendered formula carries for screen readers is out of sight, on
     * screen and on paper. Shown, it repeats the formula the SVG already draws.
     */
    async function mathmlHidden(page: Page, frame: FrameLocator) {
        // WebKit sizes <math> by its content whatever `width` says: there the clip hides it.
        const widthApplies = page.context().browser()?.browserType().name() !== 'webkit';
        const hidden = () =>
            frame
                .locator('.exe-math-rendered math')
                .first()
                .evaluate((math, widthApplies) => {
                    const box = math.getBoundingClientRect();
                    const style = getComputedStyle(math);
                    const narrow = widthApplies ? box.width <= 1 : style.clipPath === 'inset(50%)';
                    return style.position === 'absolute' && narrow && box.height <= 1;
                }, widthApplies);
        const screen = await hidden();
        await page.emulateMedia({ media: 'print' });
        const paper = await hidden();
        await page.emulateMedia({ media: null });
        return { screen, paper };
    }

    test('in the document and on the worksheet', async ({ authenticatedPage: page, createProject }) => {
        const uuid = await createProject(page, 'Formulas print once');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(
            guessHtml => {
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Formulas');
                binding.createComponent(parent.id, binding.createBlock(parent.id, 'Text'), 'text', {
                    htmlContent: '<div class="exe-text"><p>Pythagoras: \\(x^2 + y^2 = z^2\\)</p></div>',
                });
                binding.createComponent(parent.id, binding.createBlock(parent.id, 'Guess'), 'guess', {
                    htmlContent: guessHtml,
                });
            },
            `<div class="adivina-IDevice"><div class="adivina-DataGame js-hidden">${encryptDataGame(
                JSON.stringify({
                    wordsGame: [{ word: 'square', definition: 'The name of \\(x^2\\)', type: 0 }],
                    percentajeQuestions: 100,
                }),
            )}</div></div>`,
        );

        await openPrintPanel(page);
        let { frame } = await choosePrintOption(page, 'in-place');
        await expect(frame.locator('.exe-math-rendered svg').first()).toBeVisible();
        expect(await mathmlHidden(page, frame)).toEqual({ screen: true, paper: true });

        ({ frame } = await choosePrintOption(page, 'idevices'));
        await expect(frame.locator('.worksheet .exe-math-rendered svg').first()).toBeVisible();
        expect(await mathmlHidden(page, frame)).toEqual({ screen: true, paper: true });
    });
});

test.describe('Print: a website whose style fixes its header', () => {
    /** Export the open project as a website and return its files. */
    async function exportWebsite(page: Page): Promise<Record<string, Uint8Array>> {
        await page.locator('#dropdownFile').click();
        const submenu = page.locator('#dropdownExportAs:visible, #dropdownExportAsOffline:visible').first();
        if ((await submenu.count()) > 0) await submenu.click();
        const option = page
            .locator('#navbar-button-export-html5:visible, #navbar-button-exportas-html5:visible')
            .first();
        const download = page.waitForEvent('download', { timeout: 90000 });
        await option.click();
        return unzipSync(new Uint8Array(readFileSync((await (await download).path())!)));
    }

    const TYPES: Record<string, string> = {
        html: 'text/html',
        css: 'text/css',
        js: 'text/javascript',
        svg: 'image/svg+xml',
    };

    // On paper a fixed element is laid over the top of every sheet. These four styles fix their
    // header, which on the first sheet covered the page title.
    for (const style of ['flux', 'neo', 'nova', 'zen']) {
        test(`keeps the ${style} page title clear of the header on paper`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            const uuid = await createProject(page, `Fixed header ${style}`);
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            await page.evaluate(theme => (window as any).eXeLearning.app.themes.selectTheme(theme, true, true), style);
            const files = await exportWebsite(page);

            const site = await page.context().newPage();
            await site.route('http://export.test/**', route => {
                const file = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
                const body = files[file];
                if (!body) return route.fulfill({ status: 404, body: '' });
                const type = TYPES[file.split('.').pop() || ''] || 'application/octet-stream';
                return route.fulfill({ status: 200, contentType: type, body: Buffer.from(body) });
            });
            // The width of an A4 sheet between its margins.
            await site.setViewportSize({ width: 718, height: 1000 });
            await site.goto('http://export.test/index.html');
            await site.emulateMedia({ media: 'print' });

            const paper = await site.evaluate(() => {
                const header = document.querySelector('.main-header, .page > header') as HTMLElement;
                const title = document.querySelector('.page-title') as HTMLElement;
                const box = title.getBoundingClientRect();
                const atTitle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
                return { header: getComputedStyle(header).position, titleOnTop: !!atTitle && title.contains(atTitle) };
            });
            expect(paper.header).toBe('static');
            expect(paper.titleOnTop).toBe(true);
            await site.close();
        });
    }
});

test.describe('Print: titles stay legible without their backgrounds', () => {
    // Each of these styles writes a title in white over a background browsers leave off the page.
    for (const { style, title, colour } of [
        { style: 'educablue', title: 'article.box .box-head .box-title', colour: 'rgb(0, 0, 0)' },
        { style: 'flux', title: 'section > .main-header .page-title', colour: 'rgb(40, 37, 115)' },
    ]) {
        test(`prints the ${style} title dark rather than white`, async ({ authenticatedPage: page, createProject }) => {
            const uuid = await createProject(page, `Legible titles ${style}`);
            await gotoWorkarea(page, uuid);
            await waitForAppReady(page);
            await page.evaluate(async theme => {
                await (window as any).eXeLearning.app.themes.selectTheme(theme, true, true);
                const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
                const parent = binding.createPage('Titled page');
                binding.createComponent(parent.id, binding.createBlock(parent.id, 'Titled block'), 'text', {
                    htmlContent: '<p>Some text</p>',
                });
            }, style);

            await openPrintPanel(page);
            const { frame } = await waitForPreview(page);
            const heading = frame.locator(title).first();
            await expect(heading).toBeVisible();
            await expect(heading).toHaveCSS('color', 'rgb(255, 255, 255)');

            await page.emulateMedia({ media: 'print' });
            await expect(heading).toHaveCSS('color', colour);
            await page.emulateMedia({ media: null });
        });
    }
});

test.describe('Print: the link to eXe', () => {
    test('stays out of the preview, as it stays off paper', async ({ authenticatedPage: page, createProject }) => {
        const uuid = await createProject(page, 'Link to eXe');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);

        await openPrintPanel(page);
        const { frame } = await waitForPreview(page);
        const link = frame.locator('#made-with-eXe');

        await expect(link).toHaveCount(1);
        await expect(link).toBeHidden();
        await page.emulateMedia({ media: 'print' });
        await expect(link).toBeHidden();
        await page.emulateMedia({ media: null });
    });
});

test.describe('Print: Material icons reach the paper', () => {
    test('keeps the colour of a Material block icon when printing, and of nothing around it', async ({
        authenticatedPage: page,
        createProject,
    }, testInfo) => {
        const uuid = await createProject(page, 'Material icon');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        // Select a theme that shows icons on paper so this test does not depend on the default
        // theme. Visibility also matters: print-color-adjust alone cannot prove an icon prints.
        await page.evaluate(() => (window as any).eXeLearning.app.themes.selectTheme('universal', true, true));

        await page.evaluate(() => {
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Icons');
            const block = binding.createBlock(parent.id, 'Block with a Material icon');
            binding.updateBlock(block, { icon: { source: 'material', value: 'lightbulb' } });
            binding.createComponent(parent.id, block, 'text', { htmlContent: '<p>Some text</p>' });
        });

        await openPrintPanel(page);
        const { frame } = await waitForPreview(page);
        const icon = frame.locator('article.box .box-icon .exe-material-icon');
        await expect(icon).toHaveCount(1);

        // The icon is a background colour cut out by a mask. Browsers leave backgrounds off the
        // page unless the reader turns on "Background graphics", so the icon has to keep its own.
        const colourAdjust = (element: Element) => {
            const style = getComputedStyle(element);
            return style.printColorAdjust || (style as any).webkitPrintColorAdjust;
        };
        await page.emulateMedia({ media: 'print' });
        await expect(icon).toBeVisible();
        expect(await icon.evaluate(colourAdjust)).toBe('exact');
        // Only the icon: every other background stays the reader's choice.
        expect(await frame.locator('article.box').first().evaluate(colourAdjust)).toBe('economy');

        // Give the real icon and an ordinary background distinct colours, then inspect the
        // rendered PDF with backgrounds disabled. This catches a missing mask or an icon that
        // has the right computed property but never reaches the paper. Without a Chromium, as in
        // the CI Firefox job: https://github.com/exelearning/exelearning/issues/2547
        const pdf = await chromiumForPdf(page);
        if (!pdf) {
            testInfo.annotations.push({
                type: 'note',
                description: 'No Chromium to print the PDF with; the Chromium project checks the paper (issue #2547).',
            });
            await page.emulateMedia({ media: null });
            return;
        }
        const pdfContext = await pdf.browser.newContext();
        try {
            const pdfPage = await pdfContext.newPage();
            await pdfPage.setContent(`<!DOCTYPE html>${await frame.locator('html').evaluate(node => node.outerHTML)}`);
            await pdfPage.locator('.exe-material-icon').evaluate(el => {
                (el as HTMLElement).style.color = 'rgb(231, 17, 119)';
            });
            await pdfPage
                .locator('article.box')
                .first()
                .evaluate(el => {
                    (el as HTMLElement).style.backgroundColor = 'rgb(17, 31, 231)';
                });
            const bytes = await pdfPage.pdf({ format: 'A4', printBackground: false, preferCSSPageSize: true });
            await testInfo.attach('material-icon-without-backgrounds.pdf', {
                body: bytes,
                contentType: 'application/pdf',
            });
            const colours = await page.evaluate(
                async ({ data, moduleUrl }) => {
                    const { getDocument, GlobalWorkerOptions } = await import(moduleUrl);
                    GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', moduleUrl).href;
                    const task = getDocument({ data: new Uint8Array(data) });
                    let iconPixels = 0;
                    let backgroundPixels = 0;
                    try {
                        const pdf = await task.promise;
                        for (let index = 1; index <= pdf.numPages; index++) {
                            const sheet = await pdf.getPage(index);
                            const viewport = sheet.getViewport({ scale: 1 });
                            const canvas = document.createElement('canvas');
                            canvas.width = Math.ceil(viewport.width);
                            canvas.height = Math.ceil(viewport.height);
                            await sheet.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
                            const pixels = canvas
                                .getContext('2d')!
                                .getImageData(0, 0, canvas.width, canvas.height).data;
                            for (let offset = 0; offset < pixels.length; offset += 4) {
                                const r = pixels[offset];
                                const g = pixels[offset + 1];
                                const b = pixels[offset + 2];
                                if (Math.abs(r - 231) < 3 && Math.abs(g - 17) < 3 && Math.abs(b - 119) < 3)
                                    iconPixels++;
                                if (Math.abs(r - 17) < 3 && Math.abs(g - 31) < 3 && Math.abs(b - 231) < 3)
                                    backgroundPixels++;
                            }
                        }
                    } finally {
                        await task.destroy();
                    }
                    return { iconPixels, backgroundPixels };
                },
                { data: [...bytes], moduleUrl: new URL('/libs/pdfjs/pdf.min.js', page.url()).href },
            );
            expect(colours.iconPixels).toBeGreaterThan(10);
            expect(colours.backgroundPixels).toBe(0);
        } finally {
            await pdfContext.close();
            if (pdf.borrowed) await pdf.browser.close();
        }
        await page.emulateMedia({ media: null });
    });

    test('respects a theme that deliberately hides block icons on paper', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, 'Educablue print icons');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await page.evaluate(async () => {
            await (window as any).eXeLearning.app.themes.selectTheme('educablue', true, true);
            const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
            const parent = binding.createPage('Icons');
            const block = binding.createBlock(parent.id, 'Hidden on paper');
            binding.updateBlock(block, { icon: { source: 'material', value: 'lightbulb' } });
            binding.createComponent(parent.id, block, 'text', { htmlContent: '<p>Some text</p>' });
        });
        await openPrintPanel(page);
        const { frame } = await waitForPreview(page);
        const icon = frame.locator('article.box .box-icon .exe-material-icon');
        await expect(icon).toBeVisible();
        await page.emulateMedia({ media: 'print' });
        await expect(icon).toBeHidden();
        await page.emulateMedia({ media: null });
    });
});
