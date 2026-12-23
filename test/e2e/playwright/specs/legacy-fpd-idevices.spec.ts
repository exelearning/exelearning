import { test, expect } from '../fixtures/auth.fixture';
import type { Locator, Page } from '@playwright/test';
import * as path from 'path';
import { gotoWorkarea, navigateToPageByTitle, openElpFile, waitForAppReady } from '../helpers/workarea-helpers';

/**
 * Issue #2930: an eXe 2.9 package with FPD iDevices lost the questions of its
 * assessment activities on import, and its blocks showed English or type-name
 * titles instead of the ones eXe 2.9 showed. Their feedback was not shown
 * either, and their icons, which no style had, became broken images. The
 * fixture is the example attached to the issue.
 */
const FPD_ELP_FIXTURE = path.resolve(__dirname, '../../../fixtures/old_elp_fpd_idevices.elp');

/** Titles of the blocks on the current page, in order; '' for an untitled block. */
const blockTitles = (page: Page): Promise<string[]> =>
    page
        .locator('#node-content article.box:not(#empty_articles)')
        .evaluateAll(boxes => boxes.map(box => box.querySelector('.box-title')?.textContent?.trim() ?? ''));

/**
 * Opens the page titled `title` and waits for its content. A page that is
 * already selected is not clicked again: that click starts renaming it.
 */
const openPage = async (page: Page, title: string): Promise<void> => {
    const selectedTitle = await page.evaluate(
        () =>
            document.querySelector('.nav-element.selected:not([nav-id="root"]) > .nav-element-text')?.textContent ?? '',
    );
    if (selectedTitle.trim() !== title) {
        await navigateToPageByTitle(page, title);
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
});
