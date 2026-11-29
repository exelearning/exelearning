import type { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/auth.fixture';
import { addTextIdevice, gotoWorkarea, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * E2E tests for the "Quote With Authorship" (blockquoteandcite) content model.
 * The plugin used to read only the first <p> of a quote and rebuild the whole
 * quote as a single <p>, so editing a multi-paragraph quote lost every
 * paragraph but the first, and line breaks typed in the dialog were dropped.
 * See issue #2825 (points 3 and 4).
 */

async function openTextEditor(page: Page) {
    await page.waitForFunction(
        () => {
            const t = (window as any).tinymce;
            const e = t?.get('textTextarea');
            return !!e && e.initialized && !e.removed;
        },
        undefined,
        { timeout: 20000 },
    );
    await page.locator('button[aria-label="Toolbar Toggle"]').first().click();
}

function handles(page: Page) {
    const dialog = page.locator('.tox-dialog').last();
    return {
        body: page.frameLocator('#textTextarea_ifr').locator('body'),
        quoteButton: page.locator('button[aria-label="Quote With Authorship"]').first(),
        dialog,
        quoteField: dialog.locator('textarea'),
        authorField: dialog.locator('input.tox-textfield').nth(1),
        saveBtn: dialog.locator('button', { hasText: 'Save' }),
    };
}

const content = (page: Page) => page.evaluate(() => (window as any).tinymce.get('textTextarea').getContent());

test.describe('Quote With Authorship content', () => {
    test('editing a multi-paragraph quote keeps every paragraph', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote content A');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        // A quote that already has two paragraphs (e.g. typed in the editor).
        await page.evaluate(() => {
            const e = (window as any).tinymce.get('textTextarea');
            e.setContent(
                '<p>Intro paragraph</p>' +
                    '<blockquote class="exe-quote-cite styled-qc"><p>Para one</p><p>Para two</p>' +
                    '<cite>Author A</cite></blockquote>',
            );
            e.focus();
        });

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();

        // The field shows both paragraphs as text (not only the first, not HTML).
        await expect(h.quoteField).toHaveValue(/Para one[\s\S]*Para two/);

        // Save without changes: both paragraphs must survive.
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        const html = await content(page);
        expect(html).toContain('Para one');
        expect(html).toContain('Para two');
        await expect(h.body.locator('blockquote.exe-quote-cite p')).toHaveCount(2);
    });

    test('line breaks typed in the quote are kept', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote content B');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await page.evaluate(() => {
            const e = (window as any).tinymce.get('textTextarea');
            e.setContent('<p>Intro paragraph</p>');
            e.focus();
            const p = e.getBody().querySelector('p');
            e.selection.select(p, true);
            e.selection.collapse(true);
        });

        const h = handles(page);
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.quoteField.fill('Line one\nLine two\n\nSecond paragraph');
        await h.authorField.fill('Author');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        const html = await content(page);
        // Two paragraphs, with a line break inside the first one.
        await expect(h.body.locator('blockquote.exe-quote-cite p')).toHaveCount(2);
        expect(html).toContain('<br');
        expect(html).toContain('Line one');
        expect(html).toContain('Line two');
        expect(html).toContain('Second paragraph');
    });
});
