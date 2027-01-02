import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.fixture';
import {
    addIdevice,
    editIdevice,
    gotoWorkarea,
    saveIdevice,
    selectFirstPage,
    waitForAppReady,
} from '../../helpers/workarea-helpers';

// Issue #2983: the page froze right after saving the iDevice when the numbers
// drawn for any of its problems made the solution zero.
const FORMULAS = { real: '{a}*{c}+{b}*{d}', imaginary: '{b}*{c}-{a}*{d}' };
const PROBLEMS = 5;

test.beforeEach(async ({ authenticatedPage: page, createProject }) => {
    test.setTimeout(90000);
    const uuid = await createProject(page, 'Math problems with zero as a solution');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'mathproblems');
    await waitForEditors(page);
});

async function waitForEditors(page: Page) {
    await page.waitForFunction(() =>
        ['eCQwording', 'eCQfeedbackQuestion', 'eCQFeedBackEditor', 'eXeGameInstructions', 'eXeIdeviceTextAfter'].every(
            id => (window as any).tinymce?.get(id)?.initialized,
        ),
    );
}

async function writeProblem(page: Page, problem: number, formula: string, wording: string) {
    if (problem > 1) await page.locator('#eCQAdd').click();
    await expect(page.locator('#eCQNumQuestions')).toHaveText(String(problem));
    await page.locator('#eCQformula').fill(formula);
    await page.evaluate(html => (window as any).tinymce.get('eCQwording').setContent(html), `<p>${wording}</p>`);
}

async function defineDomains(page: Page, ...domains: string[]) {
    // A new question keeps this option as it was in the previous one.
    const option = page.locator('#eCQDefinidedVariables');
    if (!(await option.isChecked())) await page.locator('label[for="eCQDefinidedVariables"]').click();
    for (const [position, domain] of domains.entries()) {
        await page.locator('.MTOE-ValuesInput').nth(position).fill(domain);
    }
}

async function addProblem(page: Page, problem: number, part: keyof typeof FORMULAS) {
    const wording = `Given z = {a} + {b}i and w = {c} − {d}i, what is the ${part} part of z · w?`;
    await writeProblem(page, problem, FORMULAS[part], wording);
    // The real part is positive for 1–5. Fix all four variables at 1 for an imaginary part of zero.
    await page.locator('#eCQmin').fill('1');
    await page.locator('#eCQmax').fill(part === 'real' ? '5' : '1');
}

async function saveAndCheckProblems(page: Page, ideviceId: string, count: number) {
    await saveIdevice(page, ideviceId);
    await expect(page.locator('#mthpStartGame-0')).toBeVisible();
    const stored = await page.evaluate(id => {
        const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
        return binding.getComponent(id).htmlContent as string;
    }, ideviceId);
    expect(stored.match(/mathproblems-LinkWordings/g)).toHaveLength(count);
}

// Adding a question checks the current one first, as saving does.
async function expectRefused(page: Page, warning: string) {
    await page.locator('#eCQAdd').click();
    const alert = page.locator('#modalAlert');
    await expect(alert).toHaveAttribute('data-open', 'true');
    await expect(alert).toContainText(warning);
    await alert.locator('.modal-footer .close').click();
    await expect(alert).toHaveAttribute('data-open', 'false');
    await expect(page.locator('#eCQNumQuestions')).toHaveText('1');
}

test('Math problems can be saved and played when a solution is zero', async ({ authenticatedPage: page }) => {
    const ideviceId = (await page.locator('#node-content .idevice_node.mathproblems').getAttribute('id'))!;
    for (let problem = 1; problem <= PROBLEMS; problem++) {
        await addProblem(page, problem, 'imaginary');
    }
    await saveAndCheckProblems(page, ideviceId, PROBLEMS);

    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpMultimedia-0')).toContainText('Given z = 1 + 1i and w = 1 − 1i');
    await expect(page.locator('#mthpPNumber-0')).toHaveText(String(PROBLEMS));
    await page.locator('#mthpEdAnswer-0').fill('0');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('1');
    await expect(page.locator('#mthpPErrors-0')).toHaveText('0');
});

test('Math problems can be saved and reopened after each question when the fifth solution is zero', async ({
    authenticatedPage: page,
}) => {
    const ideviceId = (await page.locator('#node-content .idevice_node.mathproblems').getAttribute('id'))!;
    for (let problem = 1; problem <= PROBLEMS; problem++) {
        const part = problem === PROBLEMS ? 'imaginary' : 'real';
        await addProblem(page, problem, part);
        if (problem === 1) {
            // What the author writes here has to come back each time.
            const tabs = page.locator('#gameQEIdeviceForm .exe-form-tabs a');
            await tabs.filter({ hasText: 'Custom texts' }).click();
            await page.locator('#ci18n_msgReply').fill('Send');
        }
        await saveAndCheckProblems(page, ideviceId, problem);

        await editIdevice(page, ideviceId);
        await waitForEditors(page);
        await expect(page.locator('#ci18n_msgReply')).toHaveValue('Send');
        await expect(page.locator('#eCQNumQuestions')).toHaveText(String(problem));
        await page.locator('#eCQLast').click();
        await expect(page.locator('#eCQNumberQuestion')).toHaveValue(String(problem));
        await expect(page.locator('#eCQformula')).toHaveValue(FORMULAS[part]);
        await expect(page.locator('#eCQmax')).toHaveValue(problem === PROBLEMS ? '1' : '5');
    }
});

test('Math problems keeps to the range of its numbers and accepts negative ones', async ({
    authenticatedPage: page,
}) => {
    const ideviceId = (await page.locator('#node-content .idevice_node.mathproblems').getAttribute('id'))!;
    // Written key by key, as an author does: the editor reads each one.
    await writeProblem(page, 1, '{a}+{b}', 'What is {a} + ({b})?');
    for (const limit of ['#eCQmin', '#eCQmax']) {
        await page.locator(limit).fill('');
        await page.locator(limit).pressSequentially('-5');
    }

    // Writing the formula again does not delete the domains.
    await writeProblem(page, 2, '{a}+{b}', 'What is {a} − ({b})?');
    await defineDomains(page, '5', '-3');
    await page.locator('#eCQformula').fill('');
    await page.locator('#eCQformula').pressSequentially('{a}-{b}');
    await saveAndCheckProblems(page, ideviceId, 2);

    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is -5 + (-5)?');
    await page.locator('#mthpEdAnswer-0').fill('-10');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('1');

    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is 5 − (-3)?');
    await page.locator('#mthpEdAnswer-0').fill('8');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('2');
    await expect(page.locator('#mthpPErrors-0')).toHaveText('0');
});

test('Math problems poses only problems with a solution', async ({ authenticatedPage: page }) => {
    const ideviceId = (await page.locator('#node-content .idevice_node.mathproblems').getAttribute('id'))!;
    // Only the first number of {b} has a solution: with the others, it is the root of a negative number.
    await writeProblem(page, 1, 'Math.sqrt({a}-{b})', 'What is the square root of {a} − {b}?');
    await defineDomains(page, '10', '1 - 14, !2 - 10');

    // Only the last one has a solution here: with the other, it is a division by zero.
    await writeProblem(page, 2, '{a}/({a}-{b})', 'What is {a} / ({a} − {b})?');
    await defineDomains(page, '4', '4 - 5');
    await saveAndCheckProblems(page, ideviceId, 2);

    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is the square root of 10 − 1?');
    await page.locator('#mthpEdAnswer-0').fill('3');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('1');

    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is 4 / (4 − 5)?');
    await page.locator('#mthpEdAnswer-0').fill('-4');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('2');
    await expect(page.locator('#mthpPErrors-0')).toHaveText('0');
});

test('Math problems refuses a question that it cannot pose', async ({ authenticatedPage: page }) => {
    const sameVariables = 'The question text and the formula should have the same variables';
    const ideviceId = (await page.locator('#node-content .idevice_node.mathproblems').getAttribute('id'))!;
    await writeProblem(page, 1, '{a}+{c}', 'Add and subtract {a} and {b}');
    await expectRefused(page, sameVariables);

    await page.locator('#eCQformula').fill('{a}+{b}|{a}-{c}');
    await expectRefused(page, sameVariables);

    await page.locator('#eCQformula').fill('{a}+{b}|2{a}-{b}');
    await expectRefused(page, 'The formula is not correct');

    await page.locator('#eCQformula').fill('{a}*(0,5)+{b}');
    await expectRefused(page, 'The formula is not correct');

    await page.locator('#eCQformula').fill('{a}/({b}-{b})');
    await expectRefused(page, 'The formula has no solution with these numbers');

    await page.locator('#eCQformula').fill('{a}+{b}|{a}-{b}');
    await page.locator('#eCQmin').fill('');
    await expectRefused(page, 'Only the Feedback is optional');

    await page.locator('#eCQmin').fill('10');
    await saveAndCheckProblems(page, ideviceId, 1);
    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpMultimedia-0')).toContainText('Add and subtract 10 and 10');
    await page.locator('#mthpEdAnswer-0').fill('20|0');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('1');
});

test('Math problems applies the margin of error to a negative solution', async ({ authenticatedPage: page }) => {
    const ideviceId = (await page.locator('#node-content .idevice_node.mathproblems').getAttribute('id'))!;
    const options = page.locator('#gameQEIdeviceForm fieldset').filter({ has: page.locator('#eCQRelative') });
    await options.locator('legend a').click();
    await page.locator('label[for="eCQRelative"]').click();
    await page.locator('#eCQPercentajeRelative').fill('0.1');
    await writeProblem(page, 1, '{a}-{b}', 'What is {a} − {b}?');
    await defineDomains(page, '1', '11');
    await writeProblem(page, 2, '{a}-{b}', 'What is {a} − {b}, more or less?');
    await defineDomains(page, '1', '11');
    await saveAndCheckProblems(page, ideviceId, 2);

    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is 1 − 11?');
    await page.locator('#mthpEdAnswer-0').fill('-10');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('1');

    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is 1 − 11, more or less?');
    await page.locator('#mthpEdAnswer-0').fill('-9');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('2');
    await expect(page.locator('#mthpPErrors-0')).toHaveText('0');
});

test('Math problems asks every question, one at a time', async ({ authenticatedPage: page }) => {
    const ideviceId = (await page.locator('#node-content .idevice_node.mathproblems').getAttribute('id'))!;
    await writeProblem(page, 1, '1.5|2.5', 'First question');
    await page.locator('#eCQTime').fill('5');
    await writeProblem(page, 2, '2', 'Second question');
    await writeProblem(page, 3, '3', 'Third question');
    await writeProblem(page, 4, '4', 'Fourth question');
    await page.locator('#eCQTime').fill('2');
    await saveAndCheckProblems(page, ideviceId, 4);
    const question = page.locator('#mthpMultimedia-0');

    // The time of the first one runs out with its answer written.
    await page.locator('#mthpStartGame-0').click();
    await expect(question).toContainText('First question');
    await page.locator('#mthpEdAnswer-0').fill('1,5|2,5');
    await expect(page.locator('#mthpPHits-0')).toHaveText('1', { timeout: 10000 });
    await expect(question).toContainText('Second question');

    // The activity waits for an answer that is not finished.
    await page.locator('#mthpEdAnswer-0').fill('2-');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpMessageDiv-0')).toHaveText('Please write the answer');
    await expect(question).toContainText('Second question');

    // Moving on does not wait for the solution, which is shown for three seconds.
    await page.locator('#mthpEdAnswer-0').fill('2');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('2');
    await page.locator('#mthpBtnMoveOn-0').click();
    await expect(question).toContainText('Third question');
    await page.waitForTimeout(3500);
    await expect(question).toContainText('Third question');

    // When the time runs out without an answer, it is too late to write it.
    await page.locator('#mthpBtnMoveOn-0').click();
    await expect(question).toContainText('Fourth question');
    await page.locator('#mthpEdAnswer-0').fill('4-');
    await expect(page.locator('#mthpEdAnswer-0')).toBeDisabled();
    await expect(question).toContainText('Fourth question');
    await expect(page.locator('#mthpPHits-0')).toHaveText('2');
    await expect(page.locator('#mthpPErrors-0')).toHaveText('0');
});

test('Math problems finds a question by its number and moves it', async ({ authenticatedPage: page }) => {
    for (const problem of [1, 2, 3]) await writeProblem(page, problem, String(problem), `Question ${problem}`);
    await expect(page.locator('#eCQNumeroPercentaje')).toHaveText('3/3');
    await page.locator('#eCQNumberQuestion').fill('1');
    await page.locator('#eCQNumberQuestion').press('Enter');
    await expect(page.locator('#eCQformula')).toHaveValue('1');
    await page.locator('#eCQCut').click();
    await page.locator('#eCQLast').click();
    await expect(page.locator('#eCQformula')).toHaveValue('3');
    // Pasting shows another question, but this change is not lost.
    await page.locator('#eCQformula').fill('33');
    await page.locator('#eCQPaste').click();
    await expect(page.locator('#eCQformula')).toHaveValue('1');

    await page.locator('#eCQFirst').click();
    await expect(page.locator('#eCQformula')).toHaveValue('2');
    await page.locator('#eCQNext').click();
    await expect(page.locator('#eCQformula')).toHaveValue('33');
});
