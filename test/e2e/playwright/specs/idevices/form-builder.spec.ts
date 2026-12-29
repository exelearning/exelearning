import type { Page } from '@playwright/test';
import { test, expect, isStaticProject } from '../../fixtures/auth.fixture';
import {
    addIdevice,
    editIdevice,
    getPreviewFrame,
    gotoWorkarea,
    navigateToPageByTitle,
    openElpFile,
    saveIdevice,
    saveProject,
    selectFirstPage,
    waitForAppReady,
    waitForPreviewContent,
} from '../../helpers/workarea-helpers';

/**
 * form-builder is the reference iDevice of the shared kit (Refs #2769): errors are shown next to the fields, never in
 * a dialog, and nothing written is lost.
 */

const NODE = '#node-content article .idevice_node.form-builder';

async function openWorkarea(page: Page, projectUuid: string): Promise<void> {
    await gotoWorkarea(page, projectUuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
}

test.describe('form-builder iDevice', () => {
    test('explains errors in the form, saves once fixed and works for learners', async ({
        authenticatedPage: page,
        createProject,
    }, testInfo) => {
        const projectUuid = await createProject(page, 'Form builder');
        await openWorkarea(page, projectUuid);
        await addIdevice(page, 'form-builder');

        const node = page.locator(NODE).first();
        const form = node.locator('.exe-kit');
        await expect(form).toBeVisible();
        await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
        const id = (await node.getAttribute('id')) as string;

        // Saving with everything empty: still in edition, no dialog, focus on the first error.
        await node.locator('.btn-save-idevice').click();
        await expect(form.locator('.exe-kit-alert.alert-danger li')).toHaveCount(4);
        const statement = form.locator('textarea').first();
        await expect(statement).toBeFocused();
        await expect(statement).toHaveAttribute('aria-invalid', 'true');
        // The dialog of classic iDevices opens half a second after a failed save.
        await page.waitForTimeout(800);
        await expect(page.locator('.modal.show')).toHaveCount(0);
        await expect(node).toHaveAttribute('mode', 'edition');

        await statement.fill('Capital of Italy?');
        const options = form.locator('.exe-kit-option .exe-kit-input');
        await options.nth(0).fill('Rome');
        await options.nth(1).fill('Venice');
        await form.locator('input[type="radio"]').first().check();
        await expect(form.locator('.exe-kit-alert.alert-danger')).toBeHidden();
        await saveIdevice(page, id);

        const activity = page.locator(NODE).first().locator('.exe-form-builder');
        await expect(activity.locator('legend')).toHaveText('Capital of Italy?');

        // What was saved survives a reload, where there is a server to keep it, and can be edited again.
        if (!isStaticProject(testInfo)) {
            await saveProject(page);
            await openWorkarea(page, projectUuid);
        }
        await editIdevice(page, id);
        await expect(page.locator(`${NODE} textarea`).first()).toHaveValue('Capital of Italy?');
        await expect(page.locator(`${NODE} input[type="radio"]`).first()).toBeChecked();
        await saveIdevice(page, id);

        // And the exported activity corrects the answers.
        expect(await waitForPreviewContent(page)).toBe(true);
        const preview = getPreviewFrame(page).locator('.exe-form-builder');
        await preview.locator('input[type="radio"]').nth(1).check();
        await preview.locator('.exe-activity-check').click();
        await expect(preview.locator('.exe-activity-result')).toHaveClass(/is-wrong/);
        await preview.getByRole('button', { name: 'Show answers' }).click();
        const solution = preview.locator('.exe-activity-option', { hasText: 'Correct answer' });
        await expect(solution).toHaveCount(1);
        await expect(solution).toContainText('Rome');
        await expect(solution).toBeFocused();
        await expect(preview.locator('input[type="radio"]').nth(1)).toBeChecked();
        await preview.locator('.exe-activity-retry').click();
        await expect(solution).toHaveCount(0);
        await preview.locator('input[type="radio"]').first().check();
        await preview.locator('.exe-activity-check').click();
        await expect(preview.locator('.exe-activity-result')).toHaveClass(/is-right/);
        await expect(preview.locator('.exe-activity-score')).toContainText('1 / 1');
    });

    test('grades with the shared code: progress report and minimum score', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const projectUuid = await createProject(page, 'Form builder grading');
        await openWorkarea(page, projectUuid);
        await addIdevice(page, 'form-builder');

        const node = page.locator(NODE).first();
        const form = node.locator('.exe-kit');
        const id = (await node.getAttribute('id')) as string;
        await expect(form.getByRole('tab', { name: 'Questions' })).toHaveAttribute('aria-selected', 'true');
        await form.locator('textarea').first().fill('Capital of Italy?');
        const options = form.locator('.exe-kit-option .exe-kit-input');
        await options.nth(0).fill('Rome');
        await options.nth(1).fill('Venice');
        await form.locator('input[type="radio"]').first().check();

        await form.getByRole('tab', { name: 'Grading' }).click();
        await form.getByLabel('Progress report', { exact: true }).check();
        const identifier = form.getByLabel('Identifier');
        await identifier.fill('abc');
        await node.locator('.btn-save-idevice').click();
        await expect(identifier).toBeFocused();
        await expect(identifier).toHaveAttribute('aria-invalid', 'true');
        await expect(node).toHaveAttribute('mode', 'edition');

        await identifier.fill('capitals-report');
        await form.getByLabel('Customize').check();
        await form.locator('#exe-kit-passScoreCustom').fill('7');
        await saveIdevice(page, id);

        // The shared code of the export tells the learner the mark, because it is not the usual 5.
        const view = page.locator(NODE).first();
        await expect(view.locator('.exe-pass-score-notice')).toContainText('7');
        // The state is told with words: an icon there was taken for one more option.
        await expect(view.locator('.exe-activity-status')).toContainText('Incomplete activity');
        await expect(view.locator('.exe-activity-status img')).toBeHidden();
    });

    test('mixes single and multiple choice, changing the type of a question', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await openWorkarea(page, await createProject(page, 'Form builder types'));
        await addIdevice(page, 'form-builder');
        const node = page.locator(NODE).first();
        const id = (await node.getAttribute('id')) as string;
        const item = (position: number) => node.locator('.exe-kit-item').nth(position);
        const fill = async (position: number, statement: string, options: string[]) => {
            await item(position).locator('textarea').first().fill(statement);
            for (const [index, text] of options.entries()) {
                await item(position).locator('.exe-kit-option .exe-kit-input').nth(index).fill(text);
            }
        };
        await fill(0, 'Capital of Italy?', ['Rome', 'Venice']);
        await item(0).locator('input[type="radio"]').first().check();

        await node.getByRole('button', { name: 'Add question' }).click();
        await item(1).getByRole('button', { name: 'Add new option' }).click();
        await fill(1, 'Which are even?', ['2', '3', '4']);
        await item(1).locator('input[type="radio"]').first().check();
        // What was written and marked stays.
        await item(1).getByLabel('Question type').selectOption({ label: 'Multiple choice' });
        const boxes = item(1).locator('.exe-kit-option input[type="checkbox"]');
        await expect(boxes.nth(0)).toBeChecked();
        await expect(item(1).locator('textarea').first()).toHaveValue('Which are even?');
        await boxes.nth(2).check();
        await saveIdevice(page, id);

        const activity = page.locator(NODE).first().locator('.exe-form-builder');
        const question = activity.locator('.exe-activity-question').nth(1);
        await question.getByRole('checkbox', { name: '2' }).check();
        await question.locator('.exe-activity-check').click();
        await expect(question.locator('.exe-activity-result')).toHaveClass(/is-wrong/);
        await question.locator('.exe-activity-retry').click();
        await question.getByRole('checkbox', { name: '2' }).check();
        await question.getByRole('checkbox', { name: '4' }).check();
        await question.locator('.exe-activity-check').click();
        await expect(question.locator('.exe-activity-result')).toHaveClass(/is-right/);
        await activity.getByRole('radio', { name: 'Rome' }).check();
        await activity.locator('.exe-activity-question').first().locator('.exe-activity-check').click();
        await expect(activity.locator('.exe-activity-score')).toContainText('2 / 2');
    });

    test('shows one question at a time and corrects them all at the end', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await openWorkarea(page, await createProject(page, 'Form builder one by one'));
        await addIdevice(page, 'form-builder');
        const node = page.locator(NODE).first();
        const id = (await node.getAttribute('id')) as string;
        const item = (position: number) => node.locator('.exe-kit-item').nth(position);
        const fill = async (position: number, texts: string[]) => {
            await item(position).locator('textarea').first().fill(texts[0]);
            await item(position).locator('.exe-kit-option .exe-kit-input').nth(0).fill(texts[1]);
            await item(position).locator('.exe-kit-option .exe-kit-input').nth(1).fill(texts[2]);
            await item(position).locator('input[type="radio"]').first().check();
        };
        await fill(0, ['Capital of Italy?', 'Rome', 'Venice']);
        await node.getByRole('button', { name: 'Add question' }).click();
        await fill(1, ['Capital of France?', 'Paris', 'Lyon']);
        await node.getByRole('tab', { name: 'Settings' }).click();
        await node.getByLabel('Show one question at a time').check();
        await node.getByLabel('When answers are corrected').selectOption({ label: 'All of them at the end' });
        await saveIdevice(page, id);
        // Each option takes the whole row, in the workarea too.
        const list = await node.locator('.exe-activity-options').first().boundingBox();
        const option = await node.locator('.exe-activity-option').first().boundingBox();
        expect(option?.width).toBeCloseTo(list?.width ?? 0, 0);

        expect(await waitForPreviewContent(page)).toBe(true);
        const preview = getPreviewFrame(page).locator('.exe-form-builder');
        const [italy, france] = ['Capital of Italy?', 'Capital of France?'].map(name =>
            preview.getByRole('group', { name }),
        );
        const check = preview.getByRole('button', { name: 'Check' });
        await expect(italy).toBeVisible();
        await expect(france).toBeHidden();
        await expect(check).toBeHidden();
        await expect(preview.getByText('1 of 2', { exact: true })).toBeVisible();
        await italy.getByRole('radio', { name: 'Venice' }).check();
        await preview.getByRole('button', { name: 'Next' }).click();
        await expect(italy).toBeHidden();
        await expect(france).toBeFocused();
        await france.getByRole('radio', { name: 'Paris' }).check();
        await check.click();
        await expect(preview.locator('.exe-activity-score')).toContainText('1 / 2');
        await preview.getByRole('button', { name: 'Show answers' }).click();
        await expect(france).toBeHidden();
        await expect(italy.locator('.exe-activity-option', { hasText: 'Correct answer' })).toBeFocused();
        await preview.getByRole('button', { name: 'Try again' }).click();
        await expect(italy).toBeFocused();
        await expect(preview.locator('input:checked')).toHaveCount(0);
        await expect(check).toBeHidden();

        // On paper, all of them.
        await page.emulateMedia({ media: 'print' });
        await expect(preview.locator('.exe-activity-question').nth(1)).toHaveCSS('display', 'block');
        await page.emulateMedia({ media: null });
    });

    test('counts in the progress report from the first time it is saved', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await openWorkarea(page, await createProject(page, 'Form builder report'));
        await addIdevice(page, 'form-builder');
        const node = page.locator(NODE).first();
        const id = (await node.getAttribute('id')) as string;
        await node.locator('textarea').first().fill('Capital of Italy?');
        await node.locator('.exe-kit-option .exe-kit-input').nth(0).fill('Rome');
        await node.locator('.exe-kit-option .exe-kit-input').nth(1).fill('Venice');
        await node.locator('input[type="radio"]').first().check();
        await node.getByRole('tab', { name: 'Grading' }).click();
        await node.getByLabel('Progress report', { exact: true }).check();
        const report = await node.getByLabel('Identifier').inputValue();
        await saveIdevice(page, id);

        await addIdevice(page, 'progress-report');
        await expect(page.locator('#informeEEvaluationID')).toHaveValue(report);
        const row = `[data-component-id="${id}"]`;
        await expect(page.locator(`#informeEPages ${row}`)).toHaveAttribute('data-is-evaluable', 'true');
        const reportNode = page.locator('#node-content .idevice_node.progress-report');
        await saveIdevice(page, (await reportNode.getAttribute('id')) as string);

        expect(await waitForPreviewContent(page, 30000)).toBe(true);
        const frame = getPreviewFrame(page);
        await frame.locator('.exe-form-builder').getByRole('radio', { name: 'Rome' }).check();
        await frame.locator('.exe-form-builder .exe-activity-check').click();
        const item = frame.locator(`.IFPP-ComponentItem${row}`);
        await expect(item).toHaveAttribute('data-is-evaluable', 'true');
        await expect(item.locator('.IFPP-ComponentScore')).toHaveText('10');
    });

    test('creates questions with the answer of an AI assistant', async ({
        authenticatedPage: page,
        createProject,
        browserName,
    }) => {
        // Firefox has no such permission: there, only what the panel shows can be checked.
        const canRead = browserName === 'chromium';
        if (canRead) await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        const projectUuid = await createProject(page, 'Form builder AI');
        await openWorkarea(page, projectUuid);
        await addIdevice(page, 'form-builder');
        const node = page.locator(NODE).first();
        const form = node.locator('.exe-kit');
        const id = (await node.getAttribute('id')) as string;
        await form.getByRole('button', { name: 'Create with AI' }).click();
        const panel = form.getByRole('group', { name: 'Create with AI' });
        const topic = panel.getByLabel('Topic');
        await expect(topic).toBeFocused();
        await expect(topic).toBeInViewport();
        await expect(form.locator('.exe-kit-item-toggle')).toHaveAttribute('aria-expanded', 'false');
        await topic.fill('Fractions');
        // The assistants are those of the preferences.
        await expect(panel.getByLabel('AI assistant').locator('option')).not.toHaveCount(0);

        // The request leaves with its format, and the next step is to paste.
        await panel.getByRole('button', { name: 'Copy the request' }).click();
        const answer = panel.getByRole('textbox', { name: "2. Paste the AI assistant's answer" });
        await expect(answer).toBeFocused();
        await expect(panel).toContainText('Copied. Paste it');
        await expect(topic).toBeHidden();
        const request = await panel.locator('textarea[readonly]').inputValue();
        const copied = canRead ? await page.evaluate(() => navigator.clipboard.readText()) : request;
        expect(copied).toContain('Write 10 questions about this topic: Fractions');
        expect(copied).toContain('"type":"multiple-choice"');
        expect(copied).not.toContain('hint');

        await answer.fill(String.raw`Here you are:
\`\`\`json
[
 {"type": "single-choice", "text": "Which one is \(\frac{1}{2}\)?", "options": [{"text": "0.5", "correct": true}, {"text": "2", "correct": false}]},
 {"type": "multiple-choice", "text": "Which ones are even?", "options": [{"text": "2", "correct": false}, {"text": "3", "correct": false}]},
 {"type": "single-choice", "text": "Cut
`);
        await panel.getByRole('button', { name: 'Add these questions' }).click();
        const items = form.locator('.exe-kit-item');
        await expect(items).toHaveCount(2);
        await expect(items.first().locator('.exe-kit-item-summary mjx-container')).toHaveCount(1);
        await expect(form.locator('.exe-kit-item-toggle.has-errors')).toHaveCount(1);
        await expect(answer).toHaveValue(/^\{"type": "single-choice", "text": "Cut/);

        // What is missing is completed in the form, as in any other question.
        await node.locator('.btn-save-idevice').click();
        await expect(form.locator('.exe-kit-alert.alert-danger li').first()).toContainText('has not been added');
        await expect(answer).toBeFocused();
        // The same question again is not added.
        await answer.fill(
            String.raw`[{"type": "single-choice", "text": "Which one is \(\frac{1}{2}\)?", "options": ["2", "0.5"]}]`,
        );
        await panel.getByRole('button', { name: 'Add these questions' }).click();
        await expect(panel).toContainText('already in the list: 1.');
        await expect(items).toHaveCount(2);
        // With all of it read, the panel folds, and what was added is said over the first one, in view.
        await answer.fill('[{"type": "single-choice", "text": "Extra", "options": ["2", "4"]}]');
        await panel.getByRole('button', { name: 'Add these questions' }).click();
        await expect(items).toHaveCount(3);
        await expect(panel).toBeHidden();
        const added = form.locator('.exe-kit-ai-added');
        await expect(added).toBeInViewport();
        await added.getByRole('button', { name: 'Delete the last 1 added' }).click();
        await page.locator('#modalConfirm').getByRole('button', { name: 'Yes' }).click();
        await expect(items).toHaveCount(2);
        await expect(form.getByRole('button', { name: 'Create with AI' })).toBeFocused();
        await items.nth(1).locator('.exe-kit-item-toggle').click();
        await items.nth(1).locator('.exe-kit-option input[type="checkbox"]').first().check();
        // Both are still to be reviewed: the author checks one of them.
        await expect(form.locator('.exe-kit-item-note')).toHaveText(['AI, not reviewed', 'AI, not reviewed']);
        await expect(form.getByRole('button', { name: 'Mark all as reviewed (2)' })).toBeVisible();
        await items
            .nth(1)
            .getByLabel(/^Reviewed:/)
            .check();
        await expect(form.locator('.exe-kit-item-note')).toHaveText(['AI, not reviewed', 'AI']);
        await saveIdevice(page, id);
        const view = page.locator(NODE).first();
        await expect(view.locator('legend')).toHaveCount(2);
        await expect(view.getByRole('radio', { name: '0.5' })).toBeVisible();
        // Learners are told about the other one, in view and not in a tooltip.
        await expect(view.locator('.exe-activity-ai')).toHaveCount(1);
        await expect(view.locator('.exe-activity-ai')).toBeVisible();
        await expect(view.locator('.exe-activity-ai')).toHaveText('Generated with AI');
        await expect(view.locator('.exe-activity-ai svg')).toBeVisible();
        const stored = await page.evaluate(() => {
            const bridge = (window as any).eXeLearning.app.project._yjsBridge;
            return JSON.stringify(bridge.getDocumentManager().getDoc().getArray('navigation').toJSON());
        });
        expect(stored).toContain('frac{1}{2}');
        expect(stored).not.toContain('Fractions');
    });

    test('asks only a share of the questions', async ({ authenticatedPage: page, createProject }) => {
        await openWorkarea(page, await createProject(page, 'Form builder share'));
        await addIdevice(page, 'form-builder');
        const node = page.locator(NODE).first();
        const id = (await node.getAttribute('id')) as string;
        await node.getByRole('button', { name: 'Add question' }).click();
        for (const [position, statement] of ['First one?', 'Second one?'].entries()) {
            const item = node.locator('.exe-kit-item').nth(position);
            await item.locator('textarea').first().fill(statement);
            await item.locator('.exe-kit-option .exe-kit-input').nth(0).fill('Yes');
            await item.locator('.exe-kit-option .exe-kit-input').nth(1).fill('No');
            await item.locator('input[type="radio"]').first().check();
        }
        await node.getByRole('tab', { name: 'Settings' }).click();
        await expect(node.getByText('2 of 2 questions')).toBeVisible();
        await node.getByLabel('Percentage of questions').fill('50');
        await expect(node.getByText('1 of 2 questions')).toBeVisible();
        await saveIdevice(page, id);

        expect(await waitForPreviewContent(page)).toBe(true);
        const preview = getPreviewFrame(page).locator('.exe-form-builder');
        await expect(preview.getByRole('group', { name: 'First one?' })).toBeVisible();
        await expect(preview.locator('.exe-activity-question')).toHaveCount(1);
        await preview.getByRole('radio', { name: 'Yes' }).check();
        await preview.getByRole('button', { name: 'Check' }).click();
        await expect(preview.locator('.exe-activity-score')).toContainText('1 / 1');
    });

    test('corrects the activity when the time ends', async ({ authenticatedPage: page, createProject }) => {
        await openWorkarea(page, await createProject(page, 'Form builder time'));
        await addIdevice(page, 'form-builder');
        const node = page.locator(NODE).first();
        const id = (await node.getAttribute('id')) as string;
        await node.locator('textarea').first().fill('Is water wet?');
        await node.locator('.exe-kit-option .exe-kit-input').nth(0).fill('Yes');
        await node.locator('.exe-kit-option .exe-kit-input').nth(1).fill('No');
        await node.locator('input[type="radio"]').first().check();
        await node.getByRole('tab', { name: 'Settings' }).click();
        await node.getByLabel('Time limit (minutes)').fill('5');
        await node.getByLabel('Tell learners at the end if they reach the minimum score').check();
        await saveIdevice(page, id);

        expect(await waitForPreviewContent(page)).toBe(true);
        const preview = getPreviewFrame(page).locator('.exe-form-builder');
        const question = preview.getByRole('group', { name: 'Is water wet?' });
        await expect(preview.getByText('Time left: 5:00')).toBeVisible();
        await expect(question).toBeHidden();
        // From here the time of the page is ours.
        await page.clock.install();
        await preview.getByRole('button', { name: 'Start' }).click();
        await expect(question).toBeFocused();
        await question.getByRole('radio', { name: 'Yes' }).check();
        await page.clock.fastForward('05:00');
        await expect(preview.locator('.exe-activity-time')).toHaveText('Time is up.');
        await expect(preview.locator('.exe-activity-score')).toContainText('1 / 1');
        await expect(preview.locator('.exe-activity-verdict')).toHaveText('Congratulations! You passed the test');
    });

    test('lets the author change the texts of learners in the Texts tab, laid out in columns', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const projectUuid = await createProject(page, 'Form builder texts');
        await openWorkarea(page, projectUuid);
        await addIdevice(page, 'form-builder');

        const node = page.locator(NODE).first();
        const form = node.locator('.exe-kit');
        const id = (await node.getAttribute('id')) as string;
        await form.locator('textarea').first().fill('Capital of Italy?');
        const options = form.locator('.exe-kit-option .exe-kit-input');
        await options.nth(0).fill('Rome');
        await options.nth(1).fill('Venice');
        await form.locator('input[type="radio"]').first().check();

        // Seldom used: the last tab, at the end of the row.
        const tabs = form.getByRole('tab');
        await expect(tabs.last()).toHaveText('Texts');
        const [grading, texts] = await Promise.all([
            form.getByRole('tab', { name: 'Grading' }).boundingBox(),
            tabs.last().boundingBox(),
        ]);
        expect((texts?.x ?? 0) - ((grading?.x ?? 0) + (grading?.width ?? 0))).toBeGreaterThan(40);
        await tabs.last().click();

        // Several columns, and the fields of a row level even when a label takes two lines.
        const fields = form.locator('.exe-kit-text-grid .exe-kit-field');
        const boxes = await fields.evaluateAll(items =>
            items.map(item => ({
                row: Math.round(item.getBoundingClientRect().top),
                input: (item.querySelector('.exe-kit-input') as HTMLElement).getBoundingClientRect().top,
            })),
        );
        const rows = new Map<number, number[]>();
        for (const box of boxes) rows.set(box.row, [...(rows.get(box.row) ?? []), box.input]);
        expect(Math.max(...[...rows.values()].map(tops => tops.length))).toBeGreaterThan(1);
        for (const tops of rows.values()) expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
        // Grading texts, seldom changed, folded.
        const gradingTexts = form.locator('[data-kit-group="texts-grading"] .exe-kit-group-toggle');
        await expect(gradingTexts).toHaveText('Grading');
        await expect(gradingTexts).toHaveAttribute('aria-expanded', 'false');

        await form.getByLabel('Button to check the answer').fill('Verify');
        await saveIdevice(page, id);
        await expect(page.locator(NODE).first().locator('.exe-activity-check').first()).toHaveText('Verify');
    });

    test('asks to update eXeLearning when the activity comes from a later version, and leaves it as it was', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const projectUuid = await createProject(page, 'Form builder later version');
        await gotoWorkarea(page, projectUuid);
        await waitForAppReady(page);

        const id = 'idevice-later-version';
        const notice = 'Made with a later version.';
        const stored = JSON.stringify({ version: 99, ideviceId: id, defaultTexts: { unsupported: notice }, news: [1] });
        await page.evaluate(
            ({ id, stored }) => {
                const bridge = (window as any).eXeLearning.app.project._yjsBridge;
                const firstPage = bridge.documentManager.getNavigation().get(0).get('id');
                const block = bridge.structureBinding.createBlock(firstPage, 'Later');
                bridge.structureBinding.createComponent(firstPage, block, 'form-builder', {
                    id,
                    // What the later version drew when it was saved.
                    htmlContent: '<div class="exe-activity exe-form-builder"><p>New kind of activity</p></div>',
                    jsonProperties: stored,
                });
            },
            { id, stored },
        );
        await selectFirstPage(page);
        const node = page.locator(`.idevice_node[id="${id}"]`);
        await expect(node.locator('.exe-form-builder')).toHaveText(notice);

        // Nothing to edit nor to save; the author can only leave.
        await editIdevice(page, id);
        await expect(node.getByRole('alert')).toContainText('Please update eXeLearning to view or edit it.');
        await node.locator('.btn-save-idevice').click();
        await expect(node).toHaveAttribute('mode', 'edition');
        await node.locator('.btn-undo-idevice').click();
        const confirm = page.locator('.modal.show .confirm');
        await confirm.click({ timeout: 3000 }).catch(() => {});
        await expect(node).toHaveAttribute('mode', 'export');
        await expect(node.locator('.exe-form-builder')).toHaveText(notice);

        const kept = await page.evaluate(id => {
            const bridge = (window as any).eXeLearning.app.project._yjsBridge;
            const pages = bridge.documentManager.getNavigation().toJSON();
            const components = pages.flatMap((item: any) => item.blocks.flatMap((block: any) => block.components));
            return components.find((component: any) => component.id === id).jsonProperties;
        }, id);
        expect(JSON.parse(kept)).toMatchObject(JSON.parse(stored));

        expect(await waitForPreviewContent(page)).toBe(true);
        await expect(getPreviewFrame(page).locator('.exe-form-builder')).toHaveText(notice);
    });

    test('asks before losing what the author wrote, and answers with the keyboard', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        await gotoWorkarea(page, await createProject(page, 'Form builder confirm'));
        await waitForAppReady(page);
        await selectFirstPage(page);
        await addIdevice(page, 'form-builder');
        const form = page.locator('.idevice_node.form-builder .exe-kit');
        const dialog = page.getByTestId('modal-confirm');
        const statement = form.getByRole('textbox', { name: 'Statement' });
        await statement.fill('One');
        await form.getByRole('button', { name: 'Statement: Editor' }).click();
        const body = form.frameLocator('iframe').locator('body');
        await expect(body).toBeVisible();
        await page.waitForFunction(() => (window as any).tinymce.activeEditor?.initialized);
        await body.press('Control+a');
        await page.keyboard.press('Control+b');
        await expect(body.locator('strong')).toHaveText('One');

        const plain = form.getByRole('button', { name: 'Statement: Plain text' });
        await plain.click();
        await expect(dialog.getByTestId('confirm-action')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(plain).toBeFocused();
        await expect(body.locator('strong')).toHaveText('One');

        await plain.click();
        await expect(dialog.getByTestId('confirm-action')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(dialog).toBeHidden();
        await expect(statement).toHaveValue('One');
        await expect(statement).toBeFocused();

        // Nothing is asked for an empty question, and one that is written goes away with Enter.
        await form.getByRole('button', { name: 'Add question' }).click();
        await form.getByRole('button', { name: 'Delete: Question 2' }).click();
        await expect(form.locator('.exe-kit-item')).toHaveCount(1);
        await form.getByRole('button', { name: 'Delete: Question 1' }).click();
        await expect(dialog.getByTestId('confirm-action')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(form.locator('.exe-kit-item')).toHaveCount(0);
        await expect(form.getByRole('button', { name: 'Add question' })).toBeFocused();
    });

    test('opens the multiple choice of eXeLearning 2.9, ready to edit and to answer', async ({
        authenticatedPage: page,
        createProject,
    }) => {
        test.setTimeout(60000);
        await gotoWorkarea(page, await createProject(page, 'Form builder import'));
        await waitForAppReady(page);
        await openElpFile(page, 'test/fixtures/old_manual_exe29_compressed.elp', 5);
        await navigateToPageByTitle(page, 'Pregunta de selección múltiple');
        const node = page.locator('.idevice_node.form-builder').first();
        await expect(node.locator('.exe-activity-option')).toHaveCount(3);

        const id = (await node.getAttribute('id')) as string;
        await editIdevice(page, id);
        await expect(node.locator('.exe-kit-option .exe-kit-input').first()).toHaveValue(/Fuente Vaqueros/);
        await expect(node.locator('.exe-kit-option input[type="checkbox"]').first()).toBeChecked();
        await saveIdevice(page, id);
        await node.locator('input[type="checkbox"]').first().check();
        await node.locator('.exe-activity-check').click();
        await expect(node.locator('.exe-activity-result')).toHaveClass(/is-wrong/);
    });
});
