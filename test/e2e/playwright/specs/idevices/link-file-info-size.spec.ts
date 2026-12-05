import { readFileSync } from 'fs';
import type { Page, Locator } from '@playwright/test';
import { test, expect } from '../../fixtures/auth.fixture';
import { addTextIdevice, gotoWorkarea, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * E2E tests for the "Insert/edit link" (exelink) file-information feature.
 *
 * "Include File Information" adds the file type and size next to a link, e.g.
 * "(pdf - 36.79 KB)". Two bugs were fixed:
 *   1. The size was measured by reading the file as text and counting
 *      characters (res.length), not bytes, so binary files (PDF, images...)
 *      showed a size 4-5% too small. It is now read as bytes (blob.size).
 *   2. The "KB" abbreviation was expanded to "KyloBytes" (typo) instead of
 *      "KiloBytes".
 *
 * See the "Enlace" findings in the manual review.
 */

const PDF_FIXTURE = 'test/fixtures/sample-1.pdf';
const JPG_FIXTURE = 'test/fixtures/sample-2.jpg';

async function openEditorWithSelection(page: Page): Promise<void> {
    await page.waitForFunction(
        () => {
            const e = (window as any).tinymce?.get('textTextarea');
            return !!e && e.initialized && !e.removed;
        },
        undefined,
        { timeout: 20000 },
    );
    await page.evaluate(() => {
        const e = (window as any).tinymce.get('textTextarea');
        e.setContent('<p>download</p>');
        e.focus();
        const p = e.getBody().querySelector('p');
        e.selection.select(p, true);
        e.execCommand('mceLink');
    });
}

function dialogOf(page: Page): Locator {
    return page.locator('.tox-dialog').last();
}

// The exelink plugin mis-assigns element ids when the target/rel catalogs are
// present (and the label "for" no longer matches), so fields are located by
// their visible label text instead.
function fieldByLabel(dialog: Locator, label: string): Locator {
    return dialog.locator(`.tox-form__group:has(label.tox-label:text-is("${label}")) input.tox-textfield`);
}

const content = (page: Page) => page.evaluate(() => (window as any).tinymce.get('textTextarea').getContent());

test.describe('Link "Include File Information"', () => {
    test('shows the file size in bytes, not the character count', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Link file size bytes');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);

        // Serve a real binary file (a PDF) whose byte length differs from the
        // number of characters it decodes to as text. Reading it as text counts
        // 35994 characters; the real size is 37674 bytes.
        const pdfBytes = readFileSync(PDF_FIXTURE);
        const realBytes = pdfBytes.length;
        await page.route('**/e2e-link-size-check.pdf', route =>
            route.fulfill({ status: 200, contentType: 'application/pdf', body: pdfBytes }),
        );

        await openEditorWithSelection(page);
        const dialog = dialogOf(page);
        await dialog.waitFor({ state: 'visible', timeout: 10000 });

        const source = dialog.locator('input.tox-textfield').first();
        await source.fill('/e2e-link-size-check.pdf');
        await source.blur();

        await dialog.getByText('Include File Information').click();

        const fileSize = fieldByLabel(dialog, 'File size');
        // The size is fetched asynchronously; wait for the real byte count.
        await expect(fileSize).toHaveValue(String(realBytes), { timeout: 10000 });
    });

    test('labels the KB abbreviation as "KiloBytes"', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Link KiloBytes label');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);

        await openEditorWithSelection(page);
        const dialog = dialogOf(page);
        await dialog.waitFor({ state: 'visible', timeout: 10000 });

        // Browse -> upload a real file through the Media Library -> select it.
        await dialog.locator('button.tox-browse-url').click();
        await page.waitForSelector('#modalFileManager.show, #modalFileManager[data-open="true"]', { timeout: 10000 });
        await page.locator('#modalFileManager .media-library-upload-input').setInputFiles(PDF_FIXTURE);
        const item = page.locator('#modalFileManager .media-library-item').first();
        await expect(item).toBeVisible({ timeout: 15000 });
        const insertBtn = page.locator('#modalFileManager .media-library-insert-btn');
        if (await insertBtn.isDisabled()) {
            await item.click();
        }
        await expect(insertBtn).toBeEnabled({ timeout: 10000 });
        await insertBtn.click();
        await expect(page.locator('#modalFileManager')).toBeHidden({ timeout: 10000 });

        // Turn on file information and wait for the size/extension to resolve.
        await dialog.getByText('Include File Information').click();
        const fileSize = fieldByLabel(dialog, 'File size');
        await expect(fileSize).not.toHaveValue('', { timeout: 10000 });

        // Choose the "KiloBytes" unit. The field works, but the plugin leaves a
        // stale aria-disabled="true" on the group wrapper, so force the click.
        await dialog.locator('button[title="Unit"]').click({ force: true });
        await page.locator('.tox-collection__item', { hasText: 'KiloBytes' }).click();

        await dialog.locator('button:has-text("Save")').click();
        await expect(dialog).toBeHidden({ timeout: 10000 });

        // The saved markup abbreviates KB as "KiloBytes" and stores the correct
        // size in KB: 37674 bytes / 1024 = 36.79 KB (not 35994 / 1024 = 35.15).
        await expect.poll(async () => await content(page), { timeout: 10000 }).toContain('title="KiloBytes"');
        const html = await content(page);
        expect(html).toContain('(pdf - 36.79 ');
        expect(html).not.toContain('KyloBytes');
        expect(html).not.toContain('35.15');
    });

    test('updates the size when the URL changes while file information is enabled', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Link file size url change');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);

        // Two different binary files served on two URLs (37674 vs 35047 bytes).
        const pdfBytes = readFileSync(PDF_FIXTURE);
        const jpgBytes = readFileSync(JPG_FIXTURE);
        await page.route('**/e2e-first.pdf', route =>
            route.fulfill({ status: 200, contentType: 'application/pdf', body: pdfBytes }),
        );
        await page.route('**/e2e-second.jpg', route =>
            route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpgBytes }),
        );

        await openEditorWithSelection(page);
        const dialog = dialogOf(page);
        await dialog.waitFor({ state: 'visible', timeout: 10000 });

        const source = dialog.locator('input.tox-textfield').first();
        await source.fill('/e2e-first.pdf');
        await source.blur();
        await dialog.getByText('Include File Information').click();

        const fileSize = fieldByLabel(dialog, 'File size');
        await expect(fileSize).toHaveValue(String(pdfBytes.length), { timeout: 10000 });

        // Change the URL with file information already enabled: this exercises the
        // second fetch path (the url onChange handler), which must also size the
        // new file in bytes.
        await source.fill('/e2e-second.jpg');
        await source.blur();
        await expect(fileSize).toHaveValue(String(jpgBytes.length), { timeout: 10000 });
    });
});
