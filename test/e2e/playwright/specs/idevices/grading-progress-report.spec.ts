import { test, expect } from '../../fixtures/auth.fixture';
import {
    addIdevice,
    editIdevice,
    expandIdeviceCategory,
    getPreviewFrame,
    gotoWorkarea,
    saveIdevice,
    selectFirstPage,
    waitForAppReady,
    waitForPreviewContent,
} from '../../helpers/workarea-helpers';

for (const device of [
    { name: '3dmol', form: '#dMoleIdeviceForm' },
    { name: 'electrical-circuits', form: '#electricalCircuitsIdeviceForm' },
]) {
    test(`${device.name} opens progress report help without changing report settings`, async ({
        authenticatedPage: page,
        createProject,
    }) => {
        const uuid = await createProject(page, `${device.name} progress report help`);
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await selectFirstPage(page);
        if (device.name === '3dmol') {
            // The generic helper uses a class selector, which cannot start with a digit.
            await expandIdeviceCategory(page, /Science|Ciencia/i);
            await page.locator('.idevice_item[id="3dmol"]').click();
            await expect(page.locator('#dmoleModelFileName')).not.toBeEmpty({ timeout: 20000 });
        } else {
            await addIdevice(page, device.name);
        }
        const form = page.locator(device.form);
        await form
            .locator('.exe-form-tabs a')
            .filter({ hasText: /^Grading$/ })
            .click();
        const report = form.locator('#eXeProgressReport');
        const identifier = form.locator('#eXeProgressReportID');
        const help = form.locator('#eXeProgressReportHelp');
        const link = form.locator('#eXeProgressReportHelpLnk');
        const reportId = await identifier.inputValue();

        for (const enabled of [false, true]) {
            await report.setChecked(enabled);
            await expect(help).toBeHidden();
            await link.locator('img').click();
            await expect(help).toBeVisible();
            await link.click();
            await expect(help).toBeHidden();
            await expect(report).toBeChecked({ checked: enabled });
            await expect(identifier).toBeEnabled({ enabled });
            await expect(identifier).toHaveValue(reportId);
        }
    });
}

test('trueorfalse offers the grading controls only with the Test option on', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const uuid = await createProject(page, 'True or false grading notice');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'trueorfalse');
    const form = page.locator('#trueorfalseIdeviceForm');
    const tab = (name: RegExp) => form.locator('.exe-form-tabs a').filter({ hasText: name });
    const notice = form.locator('#tofEGradingNotice');
    const identifier = form.locator('#eXeProgressReportID');
    const headings = form.locator('.exe-evaluation-section-title');
    const scorm = form.locator('#eXeGameSCORMAutoSave');

    await tab(/^Grading$/).click();
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText('Enable the Test option in the iDevice settings.');
    await expect(identifier).toBeHidden();
    await expect(headings).toHaveCount(3);
    for (const heading of await headings.all()) await expect(heading).toBeHidden();

    await tab(/^General settings$/).click();
    await form
        .locator('legend a')
        .filter({ hasText: /^Options$/ })
        .click();
    await form.locator('#tofEIsTest').check();
    await tab(/^Grading$/).click();
    await expect(notice).toBeHidden();
    await expect(identifier).toBeVisible();
    for (const heading of await headings.all()) await expect(heading).toBeVisible();

    // Turning the option off again clears the SCORM choice it was backing.
    await scorm.check();
    await tab(/^General settings$/).click();
    await form.locator('#tofEIsTest').uncheck();
    await tab(/^Grading$/).click();
    await expect(notice).toBeVisible();
    await expect(scorm).toBeHidden();
    await expect(form.locator('#eXeGameSCORMNoSave')).toBeChecked();
});

test('rubric reports its custom pass mark in the workarea and preview', async ({
    authenticatedPage: page,
    createProject,
}) => {
    test.setTimeout(120000);
    const uuid = await createProject(page, 'Rubric progress report');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'rubric');
    await page.locator('#ri_CreateNewRubric').click();
    await expect(page.locator('#ri_Table')).toBeVisible();
    const rubric = page.locator('#node-content .idevice_node.rubric');
    const rubricId = (await rubric.getAttribute('id'))!;
    const rows = page.locator('#ri_Table tbody tr');
    for (let index = 0; index < (await rows.count()); index++) {
        await rows.nth(index).locator('input.ri_Weight').nth(0).fill('4');
        await rows.nth(index).locator('input.ri_Weight').nth(1).fill('3');
    }
    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Grading$/ })
        .click();
    await page.locator('#eXeProgressReport').check();
    const reportId = await page.locator('#eXeProgressReportID').inputValue();
    await page.locator('#eXePassScoreCustom').check();
    await page.locator('#eXePassScoreValue').fill('8');
    await saveIdevice(page, rubricId);
    // The mark is not the 5 a learner takes for granted, so it is announced
    // right above the table.
    const notice = rubric.locator('.exe-pass-score-notice');
    await expect(notice).toHaveText('Minimum score needed to pass this activity: 8');
    expect(await notice.evaluate(element => element.nextElementSibling?.className)).toBe('exe-rubrics-table-slot');
    await expect(rubric.locator('.Games-ReportIconDiv')).toBeVisible();
    await expect
        .poll(() =>
            rubric
                .locator('.Games-ReportIconDiv img')
                .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
        )
        .toBe(true);

    await addIdevice(page, 'progress-report');
    await expect(page.locator('#informeEEvaluationID')).toHaveValue(reportId);
    await expect(page.locator(`#informeEPages [data-component-id="${rubricId}"]`)).toHaveAttribute(
        'data-is-evaluable',
        'true',
    );
    const reportNodeId = (await page.locator('#node-content .idevice_node.progress-report').getAttribute('id'))!;
    await saveIdevice(page, reportNodeId);

    expect(await waitForPreviewContent(page, 30000)).toBe(true);
    const frame = getPreviewFrame(page);
    const previewRubric = frame.locator('.idevice_node.rubric');
    await previewRubric.waitFor({ state: 'visible', timeout: 30000 });
    await expect(previewRubric.locator('.exe-pass-score-notice')).toHaveText(
        'Minimum score needed to pass this activity: 8',
    );
    const previewRows = previewRubric.locator('tbody tr');
    await expect(previewRows.first().locator('input[type="checkbox"]').nth(1)).toBeVisible();
    for (let index = 0; index < (await previewRows.count()); index++) {
        await previewRows.nth(index).locator('input[type="checkbox"]').nth(1).check();
    }
    await expect(previewRubric.locator('.Games-ReportIconDiv')).toContainText('7.50');
    await expect(previewRubric.locator('.Games-ReportIconDiv img')).toHaveAttribute('src', /exequextrerrors\.svg$/);
    await expect
        .poll(() =>
            previewRubric
                .locator('.Games-ReportIconDiv img')
                .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
        )
        .toBe(true);
    const reportRow = frame.locator(`.IFPP-ComponentItem[data-component-id="${rubricId}"]`);
    await expect(reportRow).toHaveAttribute('data-is-evaluable', 'true');
    await expect(reportRow.locator('.IFPP-ComponentScore')).toHaveText('7.50');
    await expect(reportRow.locator('.IFPP-IdiviceIconFail')).toBeVisible();

    for (let index = 0; index < (await previewRows.count()); index++) {
        await previewRows.nth(index).locator('input[type="checkbox"]').first().check();
    }
    await expect(previewRubric.locator('.Games-ReportIconDiv')).toContainText('10.00');
    await expect(previewRubric.locator('.Games-ReportIconDiv img')).toHaveAttribute('src', /exequexthits\.svg$/);
    await expect
        .poll(() =>
            previewRubric
                .locator('.Games-ReportIconDiv img')
                .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
        )
        .toBe(true);
    await expect(reportRow.locator('.IFPP-ComponentScore')).toHaveText('10');
    await expect(reportRow.locator('.IFPP-IdiviceIconPass')).toBeVisible();
});

test('scrambled-list shows the learner their score outside the editor', async ({
    authenticatedPage: page,
    createProject,
}) => {
    test.setTimeout(120000);
    const uuid = await createProject(page, 'Scrambled list progress report');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    const stamp = Date.now();
    await page.evaluate(
        ({ ideviceId, evaluationID }) => {
            const bridge = (window as any).eXeLearning.app.project._yjsBridge;
            const pageId = bridge.documentManager.getNavigation().get(0).get('id');
            const blockId =
                bridge.structureBinding.getBlocks(pageId)?.[0]?.id ??
                bridge.structureBinding.createBlock(pageId, 'Content');
            // The editor stores the component id in the properties on save
            // (IdeviceNode), and the export renders the list's ids from it.
            bridge.structureBinding.createComponent(pageId, blockId, 'scrambled-list', {
                id: ideviceId,
                htmlContent: '',
                jsonProperties: {
                    ideviceId,
                    instructions: '<p>Put them in order</p>',
                    options: ['First', 'Second', 'Third'],
                    buttonText: 'Check',
                    rightText: 'Right!',
                    wrongText: 'Sorry',
                    evaluation: true,
                    evaluationID,
                },
            });
        },
        { ideviceId: `idevice-scrambled-${stamp}`, evaluationID: `scrambled-${stamp}` },
    );

    // The preview runs the same markup as an exported package. The icon used
    // to be looked for in a container only the editor has, so outside it the
    // learner never saw their score.
    expect(await waitForPreviewContent(page, 30000)).toBe(true);
    const activity = getPreviewFrame(page).locator('.idevice_node.scrambled-list');
    await activity.waitFor({ state: 'visible', timeout: 30000 });
    const icon = activity.locator('.Games-ReportIconDiv');
    await expect(icon).toContainText('Incomplete activity');

    await activity.locator('#exe-sortableList-0').evaluate(list => {
        const items = [...list.children] as HTMLElement[];
        items
            .sort((a, b) => Number(a.dataset.origIndex) - Number(b.dataset.origIndex))
            .forEach(item => list.appendChild(item));
    });
    await activity.locator('.exe-sortableList-check-0').click();

    await expect(icon).toContainText('10.00');
    await expect(icon.locator('img')).toHaveAttribute('src', /exequexthits\.svg$/);
});

test('new true-or-false activities offer a report only in test mode', async ({
    authenticatedPage: page,
    createProject,
}) => {
    test.setTimeout(120000);
    const uuid = await createProject(page, 'True or false report availability');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'trueorfalse');
    const nodeId = (await page.locator('#node-content .idevice_node.trueorfalse').getAttribute('id'))!;
    await expect(page.locator('#tofEIsTest')).not.toBeChecked();
    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Grading$/ })
        .click();
    await expect(page.locator('.exe-progress-report-wrapper')).toBeHidden();

    await page.locator('.exe-form-tabs a').first().click();
    await page.getByRole('link', { name: 'Options', exact: true }).click();
    await page.locator('#tofEIsTest').check();
    await page.waitForFunction(() => (window as any).tinymce?.get('tofEQuestionEditor')?.initialized);
    await page.evaluate(() =>
        (window as any).tinymce.get('tofEQuestionEditor').setContent('<p>The Earth is a planet.</p>'),
    );
    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Grading$/ })
        .click();
    await expect(page.locator('.exe-progress-report-wrapper')).toBeVisible();
    await page.locator('#eXeProgressReport').check();
    const reportId = await page.locator('#eXeProgressReportID').inputValue();
    await saveIdevice(page, nodeId);

    await editIdevice(page, nodeId);
    await expect(page.locator('#tofEIsTest')).toBeChecked();
    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Grading$/ })
        .click();
    await expect(page.locator('.exe-progress-report-wrapper')).toBeVisible();
    await expect(page.locator('#eXeProgressReport')).toBeChecked();
    await expect(page.locator('#eXeProgressReportID')).toHaveValue(reportId);
    await page.locator('.exe-form-tabs a').first().click();
    await page.getByRole('link', { name: 'Options', exact: true }).click();
    await page.locator('#tofEIsTest').uncheck();
    await page
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Grading$/ })
        .click();
    await expect(page.locator('.exe-progress-report-wrapper')).toBeHidden();
    await saveIdevice(page, nodeId);
    expect(await waitForPreviewContent(page, 30000)).toBe(true);
    const activity = getPreviewFrame(page).locator('.idevice_node.trueorfalse');
    await expect(activity).toBeVisible({ timeout: 30000 });
    await expect(activity.locator('.Games-ReportIconDiv')).toHaveCount(0);
});

test('true-or-false tells the learner its minimum score, in quiz mode only', async ({
    authenticatedPage: page,
    createProject,
}) => {
    test.setTimeout(150000);
    const uuid = await createProject(page, 'True or false minimum score notice');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'trueorfalse');
    const nodeId = (await page.locator('#node-content .idevice_node.trueorfalse').getAttribute('id'))!;
    const form = page.locator('#trueorfalseIdeviceForm');
    const optionsTab = async () => {
        await form.locator('.exe-form-tabs a').first().click();
        await form.getByRole('link', { name: 'Options', exact: true }).click();
    };

    await optionsTab();
    await page.locator('#tofEIsTest').check();
    await page.waitForFunction(() => (window as any).tinymce?.get('tofEQuestionEditor')?.initialized);
    await page.evaluate(() =>
        (window as any).tinymce.get('tofEQuestionEditor').setContent('<p>The Earth is a planet.</p>'),
    );
    await form
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Grading$/ })
        .click();
    await page.locator('#eXeProgressReport').check();
    await page.locator('#eXePassScoreCustom').check();
    await page.locator('#eXePassScoreValue').fill('7');
    await saveIdevice(page, nodeId);

    // Below the instructions, right above the activity.
    const activity = page.locator('#node-content .idevice_node.trueorfalse');
    const notice = activity.locator('.exe-pass-score-notice');
    await expect(notice).toHaveText('Minimum score needed to pass this activity: 7');
    await expect(notice).toHaveClass(/text-danger/);
    await expect(notice).toHaveClass(/text-center/);
    expect(await notice.evaluate(element => element.nextElementSibling?.id)).toBe(`tofPMainContainer-${nodeId}`);
    expect(await notice.evaluate(element => element.previousElementSibling?.className)).toContain('TOFP-instructions');

    // Outside quiz mode nothing judges the mark, so nothing announces it.
    await editIdevice(page, nodeId);
    await optionsTab();
    await page.locator('#tofEIsTest').uncheck();
    await saveIdevice(page, nodeId);
    await expect(activity.locator('#tofPMainContainer-' + nodeId)).toBeVisible();
    await expect(activity.locator('.exe-pass-score-notice')).toHaveCount(0);

    // Saving outside quiz mode also saved the report as off, and without its
    // identifier, so back in quiz mode the author turns it on and names it again
    // before anything judges the mark.
    await editIdevice(page, nodeId);
    await optionsTab();
    await page.locator('#tofEIsTest').check();
    await form
        .locator('.exe-form-tabs a')
        .filter({ hasText: /^Grading$/ })
        .click();
    await page.locator('#eXeProgressReport').check();
    await page.locator('#eXeProgressReportID').fill('tof-report');
    await saveIdevice(page, nodeId);
    await expect(notice).toHaveText('Minimum score needed to pass this activity: 7');
    // The learner's result goes inside the activity. Its icon used to be looked
    // for in a container only the editor has, so only the editor showed it.
    const resultIcon = '.exe-trueorfalse-container > .Games-ReportIconDiv';
    await expect(activity.locator(resultIcon)).toContainText('Incomplete activity');

    expect(await waitForPreviewContent(page, 30000)).toBe(true);
    const previewActivity = getPreviewFrame(page).locator('.idevice_node.trueorfalse');
    await expect(previewActivity.locator('.exe-pass-score-notice')).toHaveText(
        'Minimum score needed to pass this activity: 7',
        { timeout: 30000 },
    );
    await expect(previewActivity.locator(resultIcon)).toContainText('Incomplete activity');
});
