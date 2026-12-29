import { test, expect } from '../fixtures/auth.fixture';
import type { Locator, Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import * as path from 'path';
import {
    downloadProject,
    editIdevice,
    getPreviewFrame,
    gotoWorkarea,
    navigateInPreview,
    openElpFile,
    saveIdevice,
    waitForAppReady,
    waitForPreviewContent,
    waitForServiceWorker,
} from '../helpers/workarea-helpers';

/**
 * Issue #2930: an eXe 2.9 package with FPD iDevices lost the questions of its
 * assessment activities on import, and its blocks showed English or type-name
 * titles instead of the ones eXe 2.9 showed. Their feedback was not shown
 * either, and their icons, which no style had, became broken images. The
 * first fixture is the example attached to the issue; the second one has every
 * FPD iDevice with all its fields filled in, saved again by eXe 2.9.
 */
const FPD_ELP_FIXTURE = path.resolve(__dirname, '../../../fixtures/old_elp_fpd_idevices.elp');
const FPD_ALL_ELP_FIXTURE = path.resolve(__dirname, '../../../fixtures/old_elp_fpd_all_idevices.elp');

/** Use an existing bundled image as the entire first option. */
async function writeImageOptionProject(file: string, transform: (xml: string) => string = xml => xml) {
    const files = unzipSync(await readFile(FPD_ALL_ELP_FIXTURE));
    const xml = strFromU8(files['contentv3.xml']).replace(
        '[P1 · Opción 1] Oxígeno',
        '&lt;img alt=&quot;Red&quot; src=&quot;resources/fpd-debes-conocer-roja.png&quot; /&gt;',
    );
    files['contentv3.xml'] = strToU8(transform(xml));
    await writeFile(file, zipSync(files));
}

/** Titles of the blocks on the current page, in order; '' for an untitled block. */
const blockTitles = (page: Page): Promise<string[]> =>
    page
        .locator('#node-content article.box:not(#empty_articles)')
        .evaluateAll(boxes => boxes.map(box => box.querySelector('.box-title')?.textContent?.trim() ?? ''));

/**
 * Opens the page titled `title` and waits for its content. A page that is
 * already selected is not clicked again: that click starts renaming it.
 * Saving an iDevice redraws the page tree, so the entry is clicked through a
 * locator, which is resolved again if the redraw replaces it mid-action.
 */
const openPage = async (page: Page, title: string): Promise<void> => {
    const selectedTitle = await page.evaluate(
        () =>
            document.querySelector('.nav-element.selected:not([nav-id="root"]) > .nav-element-text')?.textContent ?? '',
    );
    if (selectedTitle.trim() !== title) {
        await page
            .locator('.nav-element:not([nav-id="root"]) > .nav-element-text')
            .filter({ has: page.getByText(title, { exact: true }) })
            .click();
    }
    await expect(page.locator('#page-title-node-content')).toHaveText(title);
};

/** The block of the current page titled exactly `title`. */
const blockTitled = (page: Page, title: string): Locator =>
    page
        .locator('#node-content article.box')
        .filter({ has: page.locator('.box-title').getByText(title, { exact: true }) });

test.describe('Legacy ELP Import - eXe 2.9 FPD iDevices (issue #2930)', () => {
    test.beforeEach(({}, testInfo) => {
        if (testInfo.project.name === 'static') {
            test.skip(true, 'Legacy ELP import tests run only in online mode');
        }
    });

    test('keeps the assessment questions and the block headers eXe 2.9 showed', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;

        const projectUuid = await createProject(page, 'Legacy FPD iDevices test');
        await gotoWorkarea(page, projectUuid);
        await waitForAppReady(page);

        await openElpFile(page, FPD_ELP_FIXTURE, 2);

        // The imported document: block names, types and question counts.
        const stored = await page.evaluate(() => {
            const doc = (window as any).eXeLearning.app.project._yjsBridge.getDocumentManager().getDoc();
            return doc
                .getArray('navigation')
                .toArray()
                .map((pageMap: any) => ({
                    name: pageMap.get('pageName'),
                    blocks: pageMap
                        .get('blocks')
                        .toArray()
                        .map((block: any) => {
                            const component = block.get('components').get(0);
                            const props = JSON.parse(component.get('jsonProperties') || '{}');
                            const questions = props.questionsData || props.questionsGame || [];
                            return {
                                name: block.get('blockName'),
                                type: component.get('type'),
                                questions: questions.length,
                            };
                        }),
                }));
        });

        expect(stored.map((p: { name: string }) => p.name)).toEqual(['Inicio', 'Otros ejemplos']);
        expect(stored[0].blocks[4]).toEqual({ name: 'Autoevaluación', type: 'form', questions: 2 });
        expect(stored[1].blocks.slice(0, 4)).toEqual([
            { name: 'Autoevaluación Elección múltiple', type: 'form', questions: 1 },
            { name: 'Autoevaluación Espacios en Blanco', type: 'form', questions: 1 },
            { name: 'Autoevaluación Selección Múltiple', type: 'form', questions: 1 },
            { name: 'Autoevaluación Verdadero/Falso', type: 'trueorfalse', questions: 1 },
        ]);

        // No style of eXe 2.9 had an image for the FPD icons: no block keeps one.
        const iconNames = await page.evaluate(() => {
            const doc = (window as any).eXeLearning.app.project._yjsBridge.getDocumentManager().getDoc();
            return doc
                .getArray('navigation')
                .toArray()
                .flatMap((pageMap: any) =>
                    pageMap
                        .get('blocks')
                        .toArray()
                        .map((block: any) => block.get('iconName')),
                );
        });
        expect(iconNames).toHaveLength(18);
        expect([...new Set(iconNames)]).toEqual(['']);

        // First page: translated titles, no title where eXe 2.9 showed none,
        // and both questions of the self-assessment with their four options.
        await openPage(page, 'Inicio');
        await expect
            .poll(() => blockTitles(page))
            .toEqual(['Caso práctico', '', '', 'Para saber más', 'Autoevaluación', 'Debes conocer']);

        const selfAssessment = blockTitled(page, 'Autoevaluación');
        await expect(selfAssessment.locator('input[type="radio"]')).toHaveCount(8);
        await expect(selfAssessment).toContainText('Desarrollo sostenido');

        // Second page: every assessment activity shows its answer controls.
        await openPage(page, 'Otros ejemplos');
        await expect(blockTitled(page, 'Autoevaluación Elección múltiple').locator('input[type="radio"]')).toHaveCount(
            3,
        );
        await expect(blockTitled(page, 'Autoevaluación Espacios en Blanco').locator('input[type="text"]')).toHaveCount(
            5,
        );
        await expect(
            blockTitled(page, 'Autoevaluación Selección Múltiple').locator('input[type="checkbox"]'),
        ).toHaveCount(4);
        await expect(blockTitled(page, 'Autoevaluación Verdadero/Falso').locator('input[type="radio"]')).toHaveCount(2);
        await expect
            .poll(() => blockTitles(page))
            .toEqual([
                'Autoevaluación Elección múltiple',
                'Autoevaluación Espacios en Blanco',
                'Autoevaluación Selección Múltiple',
                'Autoevaluación Verdadero/Falso',
                'Caso práctico',
                'Citas Para Pensar',
                'Debes conocer',
                '',
                'Ejercicio Resuelto',
                'Para saber más',
                'Recomendación',
                'Reflexiona',
            ]);
    });

    test('shows the feedback of the multiple and single choice activities once checked', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;

        const projectUuid = await createProject(page, 'Legacy FPD feedback test');
        await gotoWorkarea(page, projectUuid);
        await waitForAppReady(page);

        await openElpFile(page, FPD_ELP_FIXTURE, 2);
        await openPage(page, 'Otros ejemplos');

        // Single choice: eXe 2.9 kept the feedback in the right option.
        const singleChoice = blockTitled(page, 'Autoevaluación Elección múltiple');
        await expect(singleChoice.locator('[id^="form-button-check-"]')).toHaveValue('Comprobar');
        await expect(singleChoice.locator('[id^="form-button-reset-"]')).toHaveValue('Reiniciar');
        await expect(singleChoice.locator('[id^="form-button-show-answers-"]')).toHaveValue('Mostrar respuestas');
        await expect(singleChoice.locator('.form-feedback-message')).toHaveCount(0);
        await singleChoice.locator('input[type="radio"]').first().check();
        await singleChoice.locator('[id^="form-button-check-"]').click();
        await expect(singleChoice.locator('.form-feedback-message.form-feedback-correct')).toContainText(
            'Ut enim ad minim veniam',
        );

        // Multiple choice: eXe 2.9 kept one feedback for the whole question.
        const multipleChoice = blockTitled(page, 'Autoevaluación Selección Múltiple');
        await expect(multipleChoice.locator('.form-feedback-message')).toHaveCount(0);
        await multipleChoice.locator('input[type="checkbox"]').nth(1).check();
        await multipleChoice.locator('input[type="checkbox"]').nth(3).check();
        await multipleChoice.locator('[id^="form-button-check-"]').click();
        await expect(multipleChoice.locator('.form-feedback-message.form-feedback-correct')).toContainText(
            'dolor sit amet',
        );
    });

    test('gives no credit for a question imported without options', async ({
        authenticatedPage: page,
        createProject,
    }, info) => {
        const input = info.outputPath('no-options.elp');
        const files = unzipSync(await readFile(FPD_ALL_ELP_FIXTURE));
        const xml = await page.evaluate(source => {
            const doc = new DOMParser().parseFromString(source, 'application/xml');
            const options = doc.querySelector('instance[class="exe.engine.field.QuizOptionField"]')?.parentElement;
            if (options?.tagName !== 'list') throw new Error('Missing quiz options in the FPD fixture');
            options.replaceChildren();
            return new XMLSerializer().serializeToString(doc);
        }, strFromU8(files['contentv3.xml']));
        files['contentv3.xml'] = strToU8(xml);
        await writeFile(input, zipSync(files));

        await gotoWorkarea(page, await createProject(page, 'FPD empty options'));
        await waitForAppReady(page);
        await openElpFile(page, input, 6);
        await openPage(page, 'Elección y selección múltiple');
        const form = page.locator('#node-content .idevice_node.form').first();
        const questions = form.locator('.FormView_selection');
        const check = form.locator('[id^="form-button-check-"]');
        const score = form.locator('[id^="form-score-"]');
        await expect(questions).toHaveCount(2);
        await expect(questions.first().locator('input[type="radio"]')).toHaveCount(0);
        await check.click();
        await expect(questions.first().locator('.form-feedback-wrong')).toBeVisible();
        await expect(score).toContainText('0/2');

        await form.locator('[id^="form-button-reset-"]').click();
        await questions.nth(1).locator('input[type="radio"]').first().check();
        await check.click();
        await expect(score).toContainText('1/2');
    });

    test('keeps the hints, feedback and marking options eXe 2.9 gave the learner', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;

        const projectUuid = await createProject(page, 'Legacy FPD learner options test');
        await gotoWorkarea(page, projectUuid);
        await waitForAppReady(page);

        await openElpFile(page, FPD_ALL_ELP_FIXTURE, 6);

        // Choosing oxygen must not reveal the other wrong options.
        await openPage(page, 'Elección y selección múltiple');
        const singleChoice = page.locator('#node-content article.box').first();
        const firstQuestion = singleChoice.locator('.FormView_question').first();
        await firstQuestion.locator('.FRMP-SuggestionIcon').click();
        await expect(firstQuestion.locator('.FRMP-Suggestion')).toContainText('Se produce al quemar combustibles');
        await firstQuestion.locator('input[type="radio"]').first().check();
        await singleChoice.locator('[id^="form-button-check-"]').click();
        const wrongFeedback = firstQuestion.locator('.form-feedback-message.form-feedback-wrong');
        await expect(wrongFeedback).toContainText('no es un gas de efecto invernadero');
        await expect(wrongFeedback).not.toContainText('Retroalimentación 2');
        await expect(wrongFeedback).not.toContainText('Retroalimentación 4');
        await singleChoice.locator('[id^="form-button-reset-"]').click();
        await firstQuestion.locator('input[type="radio"]').nth(1).check();
        await singleChoice.locator('[id^="form-button-check-"]').click();
        await expect(wrongFeedback).toContainText('[P1 · Retroalimentación 2]');
        await expect(wrongFeedback).not.toContainText('[P1 · Retroalimentación 1]');

        await openPage(page, 'Verdadero o falso y espacios en blanco');
        const fillIn = async (block: Locator, words: string[]) => {
            for (const [index, word] of words.entries()) {
                await block.locator('input.fillInput').nth(index).fill(word);
            }
            await block.locator('[id^="form-button-check-"]').click();
        };

        // Cloze checking case, strictly: the feedback, which gives the words
        // away, only appears once the learner checks the answers.
        const cloze = page.locator('#node-content article.box').nth(1);
        await expect(cloze.getByText('Las palabras eran')).toHaveCount(0);
        await fillIn(cloze, ['Energía', 'sol', 'efecto invernadero', 'azul']);
        await expect(cloze.locator('.form-feedback-message.form-feedback-wrong')).toContainText('Las palabras eran');
        await expect(cloze.locator('[id^="form-score-"]')).toContainText('2/4');
        // eXe 2.9 compared the typed text as it was, spaces included.
        await cloze.locator('[id^="form-button-reset-"]').click();
        await fillIn(cloze, [' energía ', 'Sol', 'efecto invernadero', 'azul']);
        await expect(cloze.locator('[id^="form-score-"]')).toContainText('3/4');

        // Even in loose mode, 2.9 required short words to match exactly.
        const clozeLang = page.locator('#node-content article.box').nth(2);
        const secondGap = clozeLang.locator('input.fillInput').nth(1);
        await secondGap.fill('liv');
        await expect(secondGap).toHaveAttribute('aria-invalid', 'true');
        await fillIn(clozeLang, ['Is', 'liv', 'have']);
        await expect(clozeLang.locator('.form-feedback-message.form-feedback-wrong')).toContainText('The words were');
        await expect(clozeLang.locator('[id^="form-score-"]')).toContainText('2/3');
        await clozeLang.locator('[id^="form-button-reset-"]').click();
        await expect(secondGap).not.toHaveAttribute('aria-invalid');
        await fillIn(clozeLang, ['Is', 'live', 'have']);
        await expect(clozeLang.locator('.form-feedback-message.form-feedback-correct')).toContainText('The words were');
    });

    for (const [file, count, title] of [
        [FPD_ELP_FIXTURE, 2, 'Otros ejemplos'],
        [FPD_ALL_ELP_FIXTURE, 6, 'Verdadero o falso y espacios en blanco'],
    ] as const) {
        test(`saves an imported empty statement in ${title}`, async ({ authenticatedPage: page, createProject }) => {
            await gotoWorkarea(page, await createProject(page, 'FPD empty statement'));
            await waitForAppReady(page);
            await openElpFile(page, file, count);
            await openPage(page, title);
            const device = page.locator('#node-content .idevice_node.trueorfalse').first();
            const id = (await device.getAttribute('id'))!;
            const statements = () =>
                page.evaluate(deviceId => {
                    const doc = (window as any).eXeLearning.app.project._yjsBridge.getDocumentManager().getDoc();
                    const component = doc
                        .getArray('navigation')
                        .toArray()
                        .flatMap((node: any) => node.get('blocks').toArray())
                        .map((block: any) => block.get('components').get(0))
                        .find((item: any) => item.get('id') === deviceId || item.get('ideviceId') === deviceId);
                    return JSON.parse(component.get('jsonProperties')).questionsGame;
                }, id);
            const before = await statements();
            expect(before.at(-1)).toMatchObject({ question: '', legacyEmptyStatement: true });
            await editIdevice(page, id);
            await page.waitForFunction(() => (window as any).tinymce?.get('tofEQuestionEditor')?.initialized);
            await saveIdevice(page, id);
            await expect.poll(statements).toEqual(before);
        });
    }

    test('preserves image-only options and ignores empty cloze alternatives', async ({
        authenticatedPage: page,
        createProject,
    }, info) => {
        test.slow();
        const input = info.outputPath('variation.elp');
        await writeImageOptionProject(input, xml =>
            xml
                .replaceAll('&lt;u&gt;Sol&lt;/u&gt;', '&lt;u&gt;|Sol|sol|&lt;/u&gt;')
                .replaceAll('value="Sol"', 'value="|Sol|sol|"')
                .replace(/value="showScore"><\/string>\s*<bool value="1"/, flag => flag.replace('"1"', '"0"')),
        );
        await gotoWorkarea(page, await createProject(page, 'FPD alternatives'));
        await waitForAppReady(page);
        await openElpFile(page, input, 6);
        await openPage(page, 'Elección y selección múltiple');
        const device = page.locator('#node-content .idevice_node.form').first();
        const image = device.locator('.button-response-form label img[alt="Red"]');
        await expect(image).toHaveJSProperty('complete', true);
        await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        const editFirstQuestion = async (form: Locator) => {
            const id = (await form.getAttribute('id'))!;
            await editIdevice(page, id);
            await form.locator('.QuestionLabel_edit').first().click();
            await page.waitForFunction(() => {
                const field = document.querySelector<HTMLTextAreaElement>('#formPreviewTextareaContainer textarea');
                return field && (window as any).tinymce?.get(field.id)?.initialized;
            });
            return id;
        };
        const id = await editFirstQuestion(device);
        const feedback = device.locator('textarea[name="optionFeedback"]').first();
        await expect(feedback).toHaveValue(/Retroalimentación 1/);
        await feedback.fill('Updated explanation');
        // A new option gets its own feedback field, which goes away with it.
        const feedbacks = device.locator('textarea[name="optionFeedback"]');
        const optionCount = await feedbacks.count();
        await device.locator('#formPreview_buttonAddOption').click();
        await expect(feedbacks).toHaveCount(optionCount + 1);
        await device.locator(`#remove_option_${optionCount + 1}`).click();
        await expect(feedbacks).toHaveCount(optionCount);
        await device.locator('#saveQuestion').click();
        await saveIdevice(page, id);
        await openPage(page, 'Verdadero o falso y espacios en blanco');
        const cloze = page.locator('#node-content .idevice_node.form').first();
        const clozeId = await editFirstQuestion(cloze);
        await cloze.locator('#saveQuestion').click();
        await saveIdevice(page, clozeId);
        await expect(cloze.locator('.fillInput')).toHaveCount(4);

        const saved = info.outputPath('edited.elpx');
        await (await downloadProject(page)).saveAs(saved);
        await gotoWorkarea(page, await createProject(page, 'Reopen edited FPD'));
        await waitForAppReady(page);
        await openElpFile(page, saved, 6);
        await openPage(page, 'Elección y selección múltiple');
        await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        await device.locator('input[type="radio"]').first().check();
        await device.locator('[id^="form-button-check-"]').click();
        await expect(device.locator('.form-feedback-message').first()).toHaveText('Updated explanation');
        await openPage(page, 'Verdadero o falso y espacios en blanco');
        for (const [index, word] of ['energía', '', 'efecto invernadero', 'azul'].entries()) {
            await cloze.locator('.fillInput').nth(index).fill(word);
        }
        await cloze.locator('[id^="form-button-check-"]').click();
        await expect(cloze.locator('.form-feedback-wrong')).toBeVisible();
        await expect(cloze.locator('[id^="form-score-"]')).toContainText('3/4');
        // As eXe 2.9 did, the solution of a gap lists every alternative.
        await cloze.locator('[id^="form-button-show-answers-"]').click();
        await expect(cloze.locator('.fillInput').nth(1)).toHaveValue('Sol — sol');
        const language = page.locator('#node-content .idevice_node.form').nth(1);
        await language.locator('.fillInput').nth(1).fill('liv');
        await expect(language.locator('.fillInput').nth(1)).toHaveAttribute('aria-invalid', 'true');
        await language.locator('[id^="form-button-check-"]').click();
        await expect(language.locator('.form-feedback-wrong')).toBeVisible();
        await expect(language.locator('[id^="form-score-"]')).toBeHidden();
    });

    test('loads option and selected feedback images in preview', async ({
        authenticatedPage: page,
        createProject,
    }, info) => {
        const input = info.outputPath('images.elp');
        await writeImageOptionProject(input);
        await gotoWorkarea(page, await createProject(page, 'FPD preview'));
        await waitForAppReady(page);
        await openElpFile(page, input, 6);
        const title = 'Elección y selección múltiple';
        await openPage(page, title);
        await waitForServiceWorker(page);
        expect(await waitForPreviewContent(page)).toBe(true);
        const frame = getPreviewFrame(page);
        if (!(await frame.locator('.idevice_node.form').count())) await navigateInPreview(page, title);
        const form = frame.locator('.idevice_node.form').first();
        const optionImage = form.locator('.button-response-form label img[alt="Red"]');
        await expect(optionImage).toBeVisible();
        await expect
            .poll(() => optionImage.evaluate(node => (node as HTMLImageElement).naturalWidth))
            .toBeGreaterThan(0);
        const second = form.locator('.FormView_question').nth(1);
        await second.locator('input[type="radio"]').first().check();
        await form.locator('[id^="form-button-check-"]').click();
        const image = second.locator('.form-feedback-correct img');
        await expect(image).toBeVisible();
        await expect(image).toHaveJSProperty('naturalWidth', 240);
    });
});
