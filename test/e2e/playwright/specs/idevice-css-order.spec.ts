import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';
import { changeTheme, editIdevice, gotoWorkarea, selectFirstPage, waitForAppReady } from '../helpers/workarea-helpers';

/**
 * In exported pages the styles of the theme come after those of the iDevices, so the theme wins with rules of the same
 * weight. The editor must load them in the same order, or it shows something else than what is published.
 */

const ID = 'idevice-css-order';

/** Colour of an element that the iDevice and the theme both style, with rules of the same weight. */
const winner = (page: Page) =>
    page.evaluate(() => {
        const views = document.querySelectorAll('head style[idevice][status="export"]');
        const themes = document.querySelectorAll('head .theme-style');
        if (!views.length || !themes.length) return 'styles not loaded';
        for (const view of views) view.append('.css-order-probe { color: rgb(255, 0, 0); }');
        for (const theme of themes) theme.append('.css-order-probe { color: rgb(0, 0, 255); }');
        const probe = document.createElement('p');
        probe.className = 'css-order-probe';
        document.querySelector('#node-content')?.append(probe);
        const { color } = window.getComputedStyle(probe);
        probe.remove();
        return color;
    });

test('the theme wins over the styles of an iDevice in the editor, as in exported pages', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const projectUuid = await createProject(page, 'CSS order');
    await gotoWorkarea(page, projectUuid);
    await waitForAppReady(page);
    await page.evaluate(id => {
        const bridge = (window as any).eXeLearning.app.project._yjsBridge;
        const firstPage = bridge.documentManager.getNavigation().get(0).get('id');
        const block = bridge.structureBinding.createBlock(firstPage, 'Order');
        bridge.structureBinding.createComponent(firstPage, block, 'text', {
            id,
            htmlContent: '<div class="exe-text"><p>Hello</p></div>',
        });
    }, ID);
    await selectFirstPage(page);
    await expect(page.locator(`.idevice_node[id="${ID}"]`)).toContainText('Hello');
    await expect.poll(() => winner(page)).toBe('rgb(0, 0, 255)');

    // Changing the theme with the iDevice in view keeps the order.
    await changeTheme(page, 'zen');
    await expect(page.locator('head .theme-style.prev-theme-style')).toHaveCount(0);
    await expect.poll(() => winner(page)).toBe('rgb(0, 0, 255)');

    // The form is not restyled by the theme: its styles still come after.
    await editIdevice(page, ID);
    const formAfterTheme = () =>
        page.evaluate(() => {
            const styles = [...document.querySelectorAll('head style')];
            const form = styles.findIndex(style => style.getAttribute('status') === 'edition');
            return form > styles.map(style => style.classList.contains('theme-style')).lastIndexOf(true);
        });
    await expect.poll(formAfterTheme).toBe(true);
});
