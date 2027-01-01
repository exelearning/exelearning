import { expect, test } from '../../fixtures/auth.fixture';
import {
    addIdevice,
    gotoWorkarea,
    saveIdevice,
    selectFirstPage,
    waitForAppReady,
} from '../../helpers/workarea-helpers';

// Issue #2983: the page froze right after saving the iDevice when the numbers
// drawn for any of its problems made the solution zero.
const WORDING = '<p>Given z = {a} + {b}i and w = {c} − {d}i, what is the imaginary part of z · w?</p>';
const FORMULA = '{b}*{c}-{a}*{d}';
const PROBLEMS = 5;

test('Math problems can be saved and played when a solution is zero', async ({
    authenticatedPage: page,
    createProject,
}) => {
    test.setTimeout(90000);
    const uuid = await createProject(page, 'Math problems with zero as a solution');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'mathproblems');

    const node = page.locator('#node-content .idevice_node.mathproblems').first();
    const ideviceId = (await node.getAttribute('id'))!;
    await page.waitForFunction(() =>
        ['eCQwording', 'eCQfeedbackQuestion', 'eCQFeedBackEditor', 'eXeGameInstructions', 'eXeIdeviceTextAfter'].every(
            id => (window as any).tinymce?.get(id)?.initialized,
        ),
    );

    for (let problem = 1; problem <= PROBLEMS; problem++) {
        if (problem > 1) await page.locator('#eCQAdd').click();
        await expect(page.locator('#eCQNumQuestions')).toHaveText(String(problem));
        await page.locator('#eCQformula').fill(FORMULA);
        await page.evaluate(wording => (window as any).tinymce.get('eCQwording').setContent(wording), WORDING);
        // Every number drawn is 1, so the solution is always 1 · 1 − 1 · 1.
        await page.locator('#eCQmin').fill('1');
        await page.locator('#eCQmax').fill('1');
    }
    await saveIdevice(page, ideviceId);

    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpMultimedia-0')).toContainText('Given z = 1 + 1i and w = 1 − 1i');
    await expect(page.locator('#mthpPNumber-0')).toHaveText(String(PROBLEMS));
    await page.locator('#mthpEdAnswer-0').fill('0');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpPHits-0')).toHaveText('1');
    await expect(page.locator('#mthpPErrors-0')).toHaveText('0');

    const stored = await page.evaluate(id => {
        const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
        return binding.getComponent(id).htmlContent as string;
    }, ideviceId);
    expect(stored.match(/mathproblems-LinkWordings/g)).toHaveLength(PROBLEMS);
});
