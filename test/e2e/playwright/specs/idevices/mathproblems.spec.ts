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
        await saveAndCheckProblems(page, ideviceId, problem);

        await editIdevice(page, ideviceId);
        await waitForEditors(page);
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
    await writeProblem(page, 1, '{a}+{b}', 'What is {a} + {b}?');
    await page.locator('#eCQmin').fill('5');
    await page.locator('#eCQmax').fill('5');

    await writeProblem(page, 2, '{a}-{b}', 'What is {a} − ({b})?');
    await page.locator('label[for="eCQDefinidedVariables"]').click();
    await page.locator('.MTOE-ValuesInput').nth(0).fill('5');
    await page.locator('.MTOE-ValuesInput').nth(1).fill('-3');
    await saveAndCheckProblems(page, ideviceId, 2);

    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is 5 + 5?');
    await page.locator('#mthpEdAnswer-0').fill('10');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('1');

    await expect(page.locator('#mthpMultimedia-0')).toContainText('What is 5 − (-3)?');
    await page.locator('#mthpEdAnswer-0').fill('8');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('2');
    await expect(page.locator('#mthpPErrors-0')).toHaveText('0');
});
