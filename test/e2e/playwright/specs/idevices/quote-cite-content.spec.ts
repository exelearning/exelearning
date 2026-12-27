import type { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/auth.fixture';
import { addTextIdevice, gotoWorkarea, waitForAppReady } from '../../helpers/workarea-helpers';

/**
 * E2E tests for the "Quote With Authorship" (blockquoteandcite) content model.
 * Covers multi-paragraph quotes, line breaks, preservation of inline HTML
 * formatting/media and legacy quotes, non-destructive guard when editing
 * formatted bodies, escaping, whitespace/empty paragraphs, and language fields.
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
        styledCheckbox: dialog.locator('input[type="checkbox"]'),
        quoteField: dialog.locator('textarea'),
        quoteLangField: dialog.locator('input.tox-textfield').nth(0),
        authorField: dialog.locator('input.tox-textfield').nth(1),
        authorLangField: dialog.locator('input.tox-textfield').nth(2),
        saveBtn: dialog.locator('button', { hasText: 'Save' }),
        cancelBtn: dialog.locator('button', { hasText: 'Cancel' }),
    };
}

const content = (page: Page) => page.evaluate(() => (window as any).tinymce.get('textTextarea').getContent());

async function setEditorHtml(page: Page, html: string) {
    await page.evaluate(value => {
        const e = (window as any).tinymce.get('textTextarea');
        e.setContent(value);
        e.focus();
    }, html);
}

test.describe('Quote With Authorship content', () => {
    test('editing a multi-paragraph quote keeps every paragraph', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote content A');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await setEditorHtml(
            page,
            '<p>Intro paragraph</p>' +
                '<blockquote class="exe-quote-cite styled-qc"><p>Para one</p><p>Para two</p>' +
                '<cite>Author A</cite></blockquote>',
        );

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();

        await expect(h.quoteField).toHaveValue(/Para one[\s\S]*Para two/);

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
        await expect(h.body.locator('blockquote.exe-quote-cite p')).toHaveCount(2);
        expect(html).toContain('<br');
        expect(html).toContain('Line one');
        expect(html).toContain('Line two');
        expect(html).toContain('Second paragraph');
    });

    test('opening and saving a formatted quote without changes preserves inline HTML', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote formatted noop');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await setEditorHtml(
            page,
            '<blockquote class="exe-quote-cite styled-qc" lang="en">' +
                '<p>This is <strong>important</strong> and <em>emphasized</em>.</p>' +
                '<p>Read the <a href="https://example.com">source</a>.</p>' +
                '<cite lang="es">Author A</cite></blockquote>',
        );

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await expect(h.quoteField).toHaveValue('This is important and emphasized.\n\nRead the source.');

        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        const html = await content(page);
        expect(html).toContain('<strong>important</strong>');
        expect(html).toContain('<em>emphasized</em>');
        expect(html).toContain('<a href="https://example.com">source</a>');
        expect(html).toContain('<cite lang="es">Author A</cite>');
    });

    test('changing only authorship and languages preserves bold, italic, links and paragraphs', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote formatted author edit');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await setEditorHtml(
            page,
            '<blockquote class="exe-quote-cite styled-qc" lang="en">' +
                '<p>This is <strong>important</strong> and <em>italic</em>.</p>' +
                '<p>Read the <a href="https://example.com">source</a>.</p>' +
                '<cite lang="es">Author A</cite></blockquote>',
        );

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();

        await h.quoteLangField.fill('fr');
        await h.authorField.fill('Author B');
        await h.authorLangField.fill('pt');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        const html = await content(page);
        expect(html).toContain('lang="fr"');
        expect(html).toContain('<strong>important</strong>');
        expect(html).toContain('<em>italic</em>');
        expect(html).toContain('<a href="https://example.com">source</a>');
        expect(html).toContain('<cite lang="pt">Author B</cite>');
        await expect(h.body.locator('blockquote.exe-quote-cite p')).toHaveCount(2);
    });

    test('editing the text of a formatted quote warns before discarding formatting', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote formatted confirm');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await setEditorHtml(
            page,
            '<blockquote class="exe-quote-cite styled-qc">' +
                '<p>This is <strong>important</strong>.</p>' +
                '<cite>Author A</cite></blockquote>',
        );

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();

        await h.quoteField.fill('Replaced plain text');
        await h.saveBtn.click();

        const confirmDialog = page.locator('.tox-confirm-dialog');
        await expect(confirmDialog).toBeVisible();

        // Cancelling the confirmation keeps the original formatted quote intact.
        await confirmDialog.locator('button', { hasText: 'No' }).click();
        await expect(confirmDialog).toBeHidden();
        await expect(h.dialog).toBeVisible();
        await h.cancelBtn.click();
        await expect(h.dialog).toBeHidden();

        let html = await content(page);
        expect(html).toContain('<strong>important</strong>');

        // Confirming explicitly replaces the body with plain text.
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.quoteField.fill('Replaced plain text');
        await h.saveBtn.click();
        await expect(confirmDialog).toBeVisible();
        await confirmDialog.locator('button', { hasText: 'Yes' }).click();
        await expect(h.dialog).toBeHidden();

        html = await content(page);
        expect(html).toContain('Replaced plain text');
        expect(html).not.toContain('<strong>');
    });

    test('preserves legacy project quote content including line breaks, inline markup and images', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote legacy');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        const dotImg = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
        await setEditorHtml(
            page,
            '<blockquote class="exe-quote-cite styled-qc">\n' +
                `<p class="legacy">Legacy <span lang="fr">citation</span><br />\nsecond line <img src="${dotImg}" alt="dot" /></p>\n` +
                '<cite>Legacy Author</cite></blockquote>',
        );

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await expect(h.quoteField).toHaveValue('Legacy citation\nsecond line ');

        await h.authorField.fill('Updated Author');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        const html = await content(page);
        expect(html).toContain('class="legacy"');
        expect(html).toContain('<span lang="fr">citation</span>');
        expect(html).toContain('<img');
        expect(html).toContain('<cite>Updated Author</cite>');
    });

    test('preserves line breaks when reopening and editing an existing quote', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote reopen linebreaks');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await setEditorHtml(
            page,
            '<blockquote class="exe-quote-cite styled-qc">' +
                '<p>Line one<br />Line two</p>' +
                '<p>Second paragraph</p>' +
                '<cite>Author</cite></blockquote>',
        );

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await expect(h.quoteField).toHaveValue('Line one\nLine two\n\nSecond paragraph');

        await h.quoteField.fill('Line one\nLine two\n\nSecond paragraph\nLine three');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        await expect(h.body.locator('blockquote.exe-quote-cite p')).toHaveCount(2);
        await expect(h.body.locator('blockquote.exe-quote-cite p').nth(0).locator('br')).toHaveCount(1);
        await expect(h.body.locator('blockquote.exe-quote-cite p').nth(1).locator('br')).toHaveCount(1);
    });

    test('escapes <, > and & in quote text across save and reopen', async ({ authenticatedPage, createProject }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote escaping');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await setEditorHtml(page, '<p>Intro</p>');

        const h = handles(page);
        await h.body.locator('p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await h.quoteField.fill('2 < 3 & 5 > 4 <b>not bold</b>');
        await h.authorField.fill('Author');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        await expect(h.body.locator('blockquote.exe-quote-cite b')).toHaveCount(0);
        await expect(h.body.locator('blockquote.exe-quote-cite p').first()).toHaveText('2 < 3 & 5 > 4 <b>not bold</b>');

        // Reopening still shows literal characters and keeps them escaped on save.
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await expect(h.quoteField).toHaveValue('2 < 3 & 5 > 4 <b>not bold</b>');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();
        await expect(h.body.locator('blockquote.exe-quote-cite b')).toHaveCount(0);
    });

    test('preserves empty paragraphs, non-breaking spaces, languages and authorship', async ({
        authenticatedPage,
        createProject,
    }) => {
        const page = authenticatedPage;
        const uuid = await createProject(page, 'Quote whitespace and langs');
        await gotoWorkarea(page, uuid);
        await waitForAppReady(page);
        await addTextIdevice(page);
        await openTextEditor(page);

        await setEditorHtml(
            page,
            '<blockquote class="exe-quote-cite styled-qc" lang="en">' +
                '<p>Stanza\u00a0one</p>' +
                '<p>&nbsp;</p>' +
                '<p>Stanza two</p>' +
                '<cite lang="es">Poet A</cite></blockquote>',
        );

        const h = handles(page);
        await h.body.locator('blockquote.exe-quote-cite p').first().click();
        await h.quoteButton.click();
        await expect(h.dialog).toBeVisible();
        await expect(h.quoteLangField).toHaveValue('en');
        await expect(h.authorField).toHaveValue('Poet A');
        await expect(h.authorLangField).toHaveValue('es');

        await h.authorField.fill('Poet B');
        await h.saveBtn.click();
        await expect(h.dialog).toBeHidden();

        const html = await content(page);
        await expect(h.body.locator('blockquote.exe-quote-cite p')).toHaveCount(3);
        expect(html).toContain('Stanza\u00a0one');
        expect(html).toContain('<blockquote class="exe-quote-cite styled-qc" lang="en">');
        expect(html).toContain('<cite lang="es">Poet B</cite>');
    });
});
