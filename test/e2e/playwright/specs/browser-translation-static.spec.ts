import { test, expect } from '../fixtures/auth.fixture';
import type { Page } from '@playwright/test';
import { waitForAppReady } from '../helpers/workarea-helpers';

/**
 * Static build - the document language follows the UI language (#2857).
 *
 * Browsers decide whether to offer a page translation from `<html lang>`, when
 * the document finishes parsing. The static build used to declare
 * `<html lang="en">` whatever language the UI was shown in, so Chrome
 * "translated" a Spanish UI into Spanish and broke the editor.
 *
 * The file name ends in `-static.spec.ts` so only the `static` project runs
 * it: in server mode the language is rendered by the server.
 */

type LangWindow = { __langAtDomContentLoaded?: string };

/** Record `<html lang>` at the moment the browser would make its decision. */
async function recordLangAtDomContentLoaded(page: Page): Promise<void> {
    await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
            (window as unknown as LangWindow).__langAtDomContentLoaded = document.documentElement.lang;
        });
    });
}

const langAtDomContentLoaded = (page: Page) =>
    page.evaluate(() => (window as unknown as LangWindow).__langAtDomContentLoaded);

test.describe('Static build - document language (#2857)', () => {
    test.describe('browser in a language the build ships', () => {
        test.use({ locale: 'es-ES' });

        test('declares the UI language before the document finishes parsing', async ({ page }) => {
            await recordLangAtDomContentLoaded(page);

            await page.goto('/');
            await waitForAppReady(page);

            expect(await langAtDomContentLoaded(page)).toBe('es');
            // Still consistent once the app has loaded its locale.
            expect(await page.evaluate(() => document.documentElement.lang)).toBe('es');
            expect(await page.evaluate(() => document.body.getAttribute('lang'))).toBe('es');
        });
    });

    test.describe('browser in a language the build does not ship', () => {
        test.use({ locale: 'pl-PL' });

        test('declares English, the language the UI falls back to', async ({ page }) => {
            await recordLangAtDomContentLoaded(page);

            await page.goto('/');
            await waitForAppReady(page);

            // The UI is shown in English, so the browser may offer to translate it.
            expect(await langAtDomContentLoaded(page)).toBe('en');
            expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
        });
    });
});
