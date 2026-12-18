import type { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/auth.fixture';
import { addTextIdevice, gotoWorkarea, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * E2E tests for the "Quote With Authorship" (blockquoteandcite) plugin state.
 * The plugin used to keep "am I editing a quote?" state between dialogs, which
 * (1) deleted an unrelated quote when inserting a new one and (2) broke the
 * button with a console error. See issue #2825.
 */

async function openEditor(page: Page) {
    await page.waitForFunction(
        () => {
            const t = (window as any).tinymce;
            const e = t?.get('textTextarea');
            return !!e && e.initialized && !e.removed;
        },
        undefined,
        { timeout: 20000 },
    );
    await page.evaluate(() => {
        const e = (window as any).tinymce.get('textTextarea');
        e.setContent('<p>Intro paragraph</p>');
        e.focus();
        const p = e.getBody().querySelector('p');
        e.selection.select(p, true);
        e.selection.collapse(true);
    });
    // The row with "Quote With Authorship" is hidden behind the toolbar toggle.
    await page.locator('button[aria-label="Toolbar Toggle"]').first().click();
}

function editorHandles(page: Page) {
    const dialog = page.locator('.tox-dialog').last();
    return {
        body: page.frameLocator('#textTextarea_ifr').locator('body'),
        quoteButton: page.locator('button[aria-label="Quote With Authorship"]').first(),
        dialog,
        quoteField: dialog.locator('textarea'),
        saveBtn: dialog.locator('button', { hasText: 'Save' }),
        cancelBtn: dialog.locator('button', { hasText: 'Cancel' }),
    };
}

function getContent(page: Page) {
    return page.evaluate(() => (window as any).tinymce.get('textTextarea').getContent());
}

test.describe('Quote With Authorship plugin state', () => {
    test('inserting a new quote does not delete a previously-opened quote', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote cite state A');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openEditor(page);

        const h = editorHandles(page);
        await expect(h.quoteButton).toBeVisible();

        // Insert the first quote.
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.quoteField.fill('First quote');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();
        await expect(h.body.locator('blockquote.exe-quote-cite')).toHaveCount(1);

        // Open its dialog and Cancel (this used to leave stale "editing" state).
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.cancelBtn.click();
        await expect(h.dialog).toBeHidden();

        // Insert a second quote in another paragraph.
        await h.body.locator('p', { hasText: 'Intro paragraph' }).first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.quoteField.fill('Second quote');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        // Both quotes must survive (the first one used to be deleted silently).
        const html = await getContent(page);
        expect(html).toContain('First quote');
        expect(html).toContain('Second quote');
        await expect(h.body.locator('blockquote.exe-quote-cite')).toHaveCount(2);
    });

    test('the button keeps working after leaving a quote for a normal paragraph', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const errors: string[] = [];
        page.on('console', msg => {
            if (msg.type() === 'error') errors.push(msg.text());
        });

        const uuid = await createProject(page, 'Quote cite state B');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openEditor(page);

        const h = editorHandles(page);
        await expect(h.quoteButton).toBeVisible();

        // Insert a quote and open/close its dialog once.
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.quoteField.fill('A quote');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.cancelBtn.click();
        await expect(h.dialog).toBeHidden();

        // Move from the quote to a normal paragraph, then press the button.
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.body.locator('p', { hasText: 'Intro paragraph' }).first().click();
        await h.quoteButton.click();

        // The dialog must open (it used to throw and stop responding).
        await expect(h.dialog).toBeVisible();
        expect(errors.join('\n')).not.toContain('getElementsByTagName');
    });
});
