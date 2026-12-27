import { test, expect } from '../fixtures/auth.fixture';
import type { Page } from '@playwright/test';
import { addTextIdeviceWithContent, gotoWorkarea, waitForAppReady } from '../helpers/workarea-helpers';

/**
 * Browser page translation must not break the editor (#2857, follow-up to #43).
 *
 * The workarea icons are icon-font ligatures: the icon name is plain text in
 * the DOM. When Chrome translates the page it rewrites that text, the icons
 * disappear and their (now much longer, invisible) text pushes the layout
 * apart: the undo/redo buttons become wide empty boxes and the box header
 * collapses.
 *
 * Real browser translation cannot run here (it needs the translation service),
 * so the spec applies the same DOM rewrite a translator does: every text node
 * outside a `translate="no"` / `.notranslate` subtree is replaced by translated
 * text wrapped in <font>.
 */

const ICON_SELECTOR = '.exe-icon, .auto-icon, #nav_list .root-icon';

type IconReport = { icons: number; unprotected: string[] };

/** Rewrite the page the way a translator does. Returns the number of text nodes it translated. */
async function translatePage(page: Page): Promise<number> {
    return page.evaluate(() => {
        const textNodes: Text[] = [];
        const collect = (node: Node) => {
            for (const child of Array.from(node.childNodes)) {
                if (child.nodeType === Node.TEXT_NODE) {
                    if (child.textContent?.trim()) textNodes.push(child as Text);
                } else if (child.nodeType === Node.ELEMENT_NODE) {
                    const tag = (child as Element).tagName;
                    if (tag !== 'SCRIPT' && tag !== 'STYLE' && tag !== 'TEXTAREA' && tag !== 'IFRAME') collect(child);
                }
            }
        };
        collect(document.body);

        let translated = 0;
        for (const node of textNodes) {
            if (node.parentElement?.closest('[translate="no"], .notranslate')) continue;
            const font = document.createElement('font');
            font.setAttribute('style', 'vertical-align: inherit;');
            font.textContent = `traducido ${node.textContent}`;
            node.replaceWith(font);
            translated += 1;
        }
        return translated;
    });
}

/** Icons whose ligature text was rewritten by the translator. */
async function getTranslatedIcons(page: Page): Promise<string[]> {
    return page.evaluate(
        selector =>
            Array.from(document.querySelectorAll(selector))
                .filter(icon => icon.querySelector('font'))
                .map(icon => `${icon.className}: ${icon.textContent?.trim()}`),
        ICON_SELECTOR,
    );
}

test.describe('Browser page translation (#2857)', () => {
    test('icons are protected before the document finishes loading', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;

        // Browser translators start once the document has been parsed. An icon
        // that is only protected later has already been translated by then.
        await page.addInitScript(selector => {
            document.addEventListener('DOMContentLoaded', () => {
                const icons = Array.from(document.querySelectorAll(selector));
                (window as unknown as { __iconsAtDomContentLoaded: IconReport }).__iconsAtDomContentLoaded = {
                    icons: icons.length,
                    unprotected: icons
                        .filter(icon => icon.getAttribute('translate') !== 'no')
                        .map(icon => `${icon.className}: ${icon.textContent?.trim()}`),
                };
            });
        }, ICON_SELECTOR);

        const projectUuid = await createProject(page, 'Browser translation - early protection');
        await gotoWorkarea(page, projectUuid);
        await waitForAppReady(page);

        const report = await page.evaluate(
            () => (window as unknown as { __iconsAtDomContentLoaded?: IconReport }).__iconsAtDomContentLoaded,
        );
        expect(report, 'the DOMContentLoaded probe should have run').toBeDefined();
        expect(report?.icons).toBeGreaterThan(0);
        expect(report?.unprotected).toEqual([]);
    });

    test('a translated page keeps its icons and the box header layout', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;

        const projectUuid = await createProject(page, 'Browser translation - icons');
        await gotoWorkarea(page, projectUuid);
        await waitForAppReady(page);
        await addTextIdeviceWithContent(page, 'Some content');

        // Rendered long after start-up: the box header and its collapse toggle.
        const boxToggle = page.locator('#node-content article.box header.box-head .btn-toggle').first();
        await expect(boxToggle).toBeVisible();
        const undoButton = page.locator('#head-top-undo-button, #yjs-undo-redo button').first();
        await expect(undoButton).toBeAttached();
        const toggleWidthBefore = (await boxToggle.boundingBox())?.width ?? 0;
        const undoWidthBefore = (await undoButton.boundingBox())?.width ?? 0;
        expect(toggleWidthBefore).toBeGreaterThan(0);

        const translatedNodes = await translatePage(page);

        // The translator did rewrite the page...
        expect(translatedNodes).toBeGreaterThan(10);
        // ...but no icon ligature was touched.
        expect(await getTranslatedIcons(page)).toEqual([]);
        // The collapse toggle and the undo button keep their size, so the box
        // header and the toolbar do not get pushed apart.
        const toggleWidthAfter = (await boxToggle.boundingBox())?.width ?? 0;
        const undoWidthAfter = (await undoButton.boundingBox())?.width ?? 0;
        expect(toggleWidthAfter).toBeCloseTo(toggleWidthBefore, 0);
        expect(undoWidthAfter).toBeCloseTo(undoWidthBefore, 0);
    });
});
