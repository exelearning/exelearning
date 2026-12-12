import type { Page, Locator } from '@playwright/test';
import { test, expect } from '../../fixtures/auth.fixture';
import { addTextIdevice, gotoWorkarea, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * E2E tests for the "Insert HTML code as text" (pastecode) dialog.
 *
 * The dialog keeps its options in a single shared object (PasteCodeDialog).
 * getValues() repopulated that object without resetting it first, so the
 * previous block's highlight options — notably the "Line highlight" line list,
 * which is not stored as a preference — leaked into the next, brand-new code
 * block and were written into the saved markup (hightlight-2and5). The fix
 * resets the state at the start of getValues(). See issue #2889.
 *
 * This is the same class of bug (state kept between uses without being reset)
 * as #2825 / #2826.
 */

const pasteCodeBtn = (page: Page): Locator => page.locator('button[aria-label="Insert HTML code as text"]').first();
const dialogOf = (page: Page): Locator => page.locator('.tox-dialog').last();
const lineHighlightField = (dialog: Locator): Locator => dialog.locator('input.tox-textfield').first();
const content = (page: Page): Promise<string> =>
    page.evaluate(() => (window as any).tinymce.get('textTextarea').getContent());

async function waitEditor(page: Page): Promise<void> {
    await page.waitForFunction(
        () => {
            const e = (window as any).tinymce?.get('textTextarea');
            return !!e && e.initialized && !e.removed;
        },
        undefined,
        { timeout: 20000 },
    );
}

async function openDialog(page: Page): Promise<Locator> {
    await pasteCodeBtn(page).click();
    const dialog = dialogOf(page);
    await dialog.waitFor({ state: 'visible', timeout: 10000 });
    return dialog;
}

// Insert a styled, syntax-highlighted JavaScript block that highlights lines 2,5.
async function insertHighlightedBlock(page: Page, code: string): Promise<void> {
    const dialog = await openDialog(page);
    await dialog.locator('textarea.tox-textarea').fill(code);
    await dialog.getByText('Include Styles (improves presentation)').click();
    await dialog.getByText('Highlight syntax').click();
    await dialog.locator('button.tox-listbox').first().click({ force: true });
    await page.locator('.tox-collection__item', { hasText: 'JavaScript' }).first().click();
    await lineHighlightField(dialog).fill('2,5');
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).toBeHidden({ timeout: 10000 });
}

async function setup(page: Page, createProject: any, name: string): Promise<void> {
    const uuid = await createProject(page, name);
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await addTextIdevice(page);
    await waitEditor(page);
    // The pastecode button lives on a toolbar row that starts hidden.
    await page.locator('button[aria-label="Toolbar Toggle"]').first().click();
    await expect(pasteCodeBtn(page)).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => {
        const e = (window as any).tinymce.get('textTextarea');
        e.setContent('<p>first</p>');
        e.focus();
        e.selection.select(e.getBody().querySelector('p'), true);
    });
}

test.describe('Insert HTML code as text — dialog state reset', () => {
    test("does not carry the previous block's highlighted lines into a new block", async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await setup(page, createProject, 'Pastecode reset leak');

        await insertHighlightedBlock(page, 'const a = 1;\nconst b = 2;\nconst c = 3;');
        expect(await content(page)).toContain('hightlight-2and5');

        // Move the caret to a brand-new, unrelated paragraph.
        await page.evaluate(() => {
            const e = (window as any).tinymce.get('textTextarea');
            e.setContent(e.getContent() + '<p>second brand new line</p>');
            const ps = e.getBody().querySelectorAll('p');
            e.focus();
            e.selection.select(ps[ps.length - 1], true);
            e.nodeChanged();
        });

        // Opening the dialog for the new block must start clean: no leftover lines.
        const dialog = await openDialog(page);
        await expect(lineHighlightField(dialog)).toHaveValue('', { timeout: 10000 });

        // Saving a one-line snippet without touching the options must not inherit
        // the previous block's highlighted lines.
        await dialog.locator('textarea.tox-textarea').fill('print("hello")');
        await dialog.locator('button:has-text("Save")').click();
        await expect(dialog).toBeHidden({ timeout: 10000 });

        const html = await content(page);
        expect((html.match(/hightlight-2and5/g) || []).length).toBe(1);
    });

    test("still shows an existing highlighted block's own options when editing it", async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        await setup(page, createProject, 'Pastecode reset edit');

        await insertHighlightedBlock(page, 'const a = 1;\nconst b = 2;\nconst c = 3;');

        // Select the existing code block and reopen the dialog on it.
        await page.evaluate(() => {
            const e = (window as any).tinymce.get('textTextarea');
            const code = e.getBody().querySelector('div.highlighted-code code');
            e.focus();
            e.selection.select(code, true);
            e.nodeChanged();
        });

        const dialog = await openDialog(page);
        // The block's own options are shown: language JavaScript, its highlighted lines.
        await expect(lineHighlightField(dialog)).toHaveValue('2,5', { timeout: 10000 });
        await expect(dialog.locator('button.tox-listbox').first()).toContainText('JavaScript');
        const highlightChecked = await dialog.locator('.tox-checkbox input[type="checkbox"]').nth(1).isChecked();
        expect(highlightChecked).toBe(true);
    });
});
