import { test, expect } from '../../fixtures/auth.fixture';
import { storedIdevice } from '../../helpers/idevice-clock-helpers';
import { getPreviewFrame, gotoWorkarea, waitForAppReady, waitForPreviewContent } from '../../helpers/workarea-helpers';

/**
 * Trivial keeps its questions as JSON written as text in its DataGame. The
 * preview draws the formulas before the page is shown: it drew them inside that
 * JSON, as if it were text of the page, and the game could no longer read it.
 * Drawn as data, a question is longer, and trivial keeps its solution after the
 * number of digits of the question's length, so the solution must follow.
 */
test('Trivial plays a board whose questions have formulas in the preview', async ({
    authenticatedPage: page,
    createProject,
}) => {
    // The preview draws every formula of the board before it is shown.
    test.setTimeout(90000);
    const uuid = await createProject(page, 'Trivial formulas');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);

    const expected = await page.evaluate(stored => {
        const $ = (window as any).$;
        const $wrapper = $('<div>').html(stored);
        const $data = $wrapper.find('.trivial-DataGame').first();
        const data = JSON.parse($data.text());
        const solutions: Record<string, string> = {};
        data.temas[0].forEach((question: { q: string; s: string }, index: number) => {
            const solution = unescape(atob(question.s)).slice(String(question.q.length).length);
            const marker = `[Q${index}]`;
            question.q = `${marker} Is \\(a<b\\) when \\(b>a\\)? ${question.q}`;
            question.s = btoa(encodeURIComponent(String(question.q.length) + solution));
            solutions[marker] = solution;
        });
        // Written back as text, as the editor writes it.
        $data.text(JSON.stringify(data));

        const binding = (window as any).eXeLearning.app.project._yjsBridge.structureBinding;
        const target = binding.createPage('Formulas');
        binding.createComponent(target.id, binding.createBlock(target.id), 'trivial', {
            htmlContent: $wrapper.html(),
        });
        return solutions;
    }, storedIdevice('trivial').html);

    await waitForPreviewContent(page);
    const frame = getPreviewFrame(page);
    // The preview starts on the first page, and the game is on the second.
    await expect(async () => {
        await frame.locator('nav a', { hasText: 'Formulas' }).first().click({ timeout: 10000 });
        await frame.locator('#trivialMainContainer-0').waitFor({ state: 'attached', timeout: 10000 });
    }).toPass({ timeout: 60000 });

    const questions = await frame.locator('body').evaluate(() =>
        ((window as any).$eXeTrivial.options[0].temas[0] as Array<{ quextion: string; solution: string }>).map(
            question => ({
                marker: (question.quextion.match(/\[Q\d+\]/) || [''])[0],
                rendered: question.quextion.includes('exe-math-rendered'),
                solution: question.solution,
            }),
        ),
    );

    expect(questions).toHaveLength(Object.keys(expected).length);
    for (const question of questions) {
        expect(question.rendered).toBe(true);
        expect(question.solution).toBe(expected[question.marker]);
    }
});
