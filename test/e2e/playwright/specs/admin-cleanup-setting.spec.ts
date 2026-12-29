import { test, expect } from '@playwright/test';

/**
 * Automatic project cleanup is configured from /admin > Projects, below the
 * project list (#2671).
 * The spec keeps CLEANUP_ENABLED off: enabling it would run a real cleanup on the
 * shared E2E server and delete the drafts other specs are working with.
 */
test.describe('Admin project cleanup settings', () => {
    test('shows the cleanup settings and the eligible-project count, and saves them', async ({ page }, testInfo) => {
        if (testInfo.project.name.includes('static')) {
            test.skip(true, 'The admin panel requires server routes');
        }

        const loginResponse = await page.request.post('/api/auth/login', {
            data: { email: 'admin@exelearning.test', password: 'AdminPass123!' },
        });
        expect(loginResponse.ok()).toBeTruthy();

        await page.goto('/admin');
        await page.waitForLoadState('domcontentloaded');

        // The cleanup is part of the project management: no menu entry of its own
        await expect(page.locator('.admin-nav-link[data-section="cleanup"]')).toHaveCount(0);

        const previewLoaded = page.waitForResponse(res => res.url().includes('/api/admin/cleanup/preview'));
        await page.locator('.admin-nav-link[data-section="projects"]').click();

        const section = page.locator('#projects #projectCleanup');
        await expect(section).toBeVisible();

        // Enabling is destructive, so the panel says so before anything is saved
        await expect(section.getByText('Only two kinds of private projects', { exact: false })).toBeVisible();
        await expect(section.getByText('Deletion is permanent', { exact: false })).toBeVisible();

        await expect(section.locator('#cleanupEnabledToggle')).not.toBeChecked();
        await expect(previewLoaded).resolves.toBeTruthy();
        await expect(section.locator('#cleanupPreviewResult')).toContainText('Total:');

        // Remember what this server was configured with, to put it back below.
        const before = {
            interval: await section.locator('#cleanupIntervalInput').inputValue(),
            unsaved: await section.locator('#cleanupUnsavedInput').inputValue(),
            guest: await section.locator('#cleanupGuestInput').inputValue(),
        };

        // Retention values are saved; the feature itself stays disabled
        await section.locator('#cleanupIntervalInput').fill('12');
        await section.locator('#cleanupUnsavedInput').fill('48');
        await section.locator('#cleanupGuestInput').fill('14');

        const saved = page.waitForResponse(
            res => res.url().includes('/api/admin/settings') && res.request().method() === 'PUT',
        );
        await section.locator('#cleanupSaveBtn').click();
        const response = await saved;
        expect(response.ok()).toBeTruthy();
        expect(response.request().postDataJSON()).toEqual({
            settings: [
                { key: 'CLEANUP_ENABLED', value: 'false', type: 'boolean' },
                { key: 'CLEANUP_INTERVAL_HOURS', value: '12', type: 'number' },
                { key: 'CLEANUP_UNSAVED_AGE_HOURS', value: '48', type: 'number' },
                { key: 'CLEANUP_GUEST_AGE_DAYS', value: '14', type: 'number' },
            ],
        });
        await expect(section.locator('#cleanupSaveStatus')).toHaveText('Saved');

        // The stored values take precedence over the environment after a reload
        await page.reload();
        await page.waitForLoadState('domcontentloaded');
        await page.locator('.admin-nav-link[data-section="projects"]').click();
        await expect(page.locator('#cleanupIntervalInput')).toHaveValue('12');
        await expect(page.locator('#cleanupUnsavedInput')).toHaveValue('48');
        await expect(page.locator('#cleanupGuestInput')).toHaveValue('14');
        await expect(page.locator('#cleanupEnabledToggle')).not.toBeChecked();

        // Restore the rows this test wrote. Once app_settings holds a cleanup
        // key it permanently outranks the environment, so leaving 12/48/14
        // behind would change what every later run of the suite -- and any
        // manual check on this server -- sees as the configured retention.
        const restore = page.waitForResponse(
            res => res.url().includes('/api/admin/settings') && res.request().method() === 'PUT',
        );
        await page.locator('#cleanupIntervalInput').fill(String(before.interval));
        await page.locator('#cleanupUnsavedInput').fill(String(before.unsaved));
        await page.locator('#cleanupGuestInput').fill(String(before.guest));
        await page.locator('#cleanupSaveBtn').click();
        expect((await restore).ok()).toBeTruthy();
    });

    // Enabling runs a sweep at once, so the count has to be known first
    // (review of #2673): the preview follows the form, and enabling asks.
    test('counts with the form values and asks before enabling', async ({ page }, testInfo) => {
        if (testInfo.project.name.includes('static')) {
            test.skip(true, 'The admin panel requires server routes');
        }

        const loginResponse = await page.request.post('/api/auth/login', {
            data: { email: 'admin@exelearning.test', password: 'AdminPass123!' },
        });
        expect(loginResponse.ok()).toBeTruthy();

        await page.goto('/admin');
        await page.waitForLoadState('domcontentloaded');
        await page.locator('.admin-nav-link[data-section="projects"]').click();
        const section = page.locator('#projectCleanup');
        await expect(section.locator('#cleanupEnabledToggle')).not.toBeChecked();

        // Typing a retention value recounts with it, before anything is saved
        const recount = page.waitForResponse(
            res => res.url().includes('/api/admin/cleanup/preview') && res.url().includes('unsavedAgeHours=36'),
        );
        await section.locator('#cleanupUnsavedInput').fill('36');
        const preview = await recount;
        expect(preview.ok()).toBeTruthy();
        expect((await preview.json()).unsavedAgeHours).toBe(36);

        // Enabling asks with the count; dismissing it saves nothing
        let puts = 0;
        page.on('request', req => {
            if (req.url().includes('/api/admin/settings') && req.method() === 'PUT') puts++;
        });
        // Dismiss it as soon as it opens: an open dialog freezes the page, and the
        // click that opened it may still be waiting for the page to finish.
        const dialogDismissed = page.waitForEvent('dialog').then(async dialog => {
            await dialog.dismiss();
            return dialog;
        });
        await section.locator('#cleanupEnabledToggle').check();
        await section.locator('#cleanupSaveBtn').click();
        const dialog = await dialogDismissed;
        expect(dialog.type()).toBe('confirm');
        expect(dialog.message()).toMatch(/deletes \d+ projects right now/);

        await expect(section.locator('#cleanupSaveBtn')).toBeEnabled();
        expect(puts).toBe(0);
        const settings = await (await page.request.get('/api/admin/settings')).json();
        expect(settings.settings.CLEANUP_ENABLED.value).not.toBe('true');
    });

    test('rejects an invalid retention value', async ({ page }, testInfo) => {
        if (testInfo.project.name.includes('static')) {
            test.skip(true, 'The admin panel requires server routes');
        }

        const loginResponse = await page.request.post('/api/auth/login', {
            data: { email: 'admin@exelearning.test', password: 'AdminPass123!' },
        });
        expect(loginResponse.ok()).toBeTruthy();

        const response = await page.request.put('/api/admin/settings', {
            data: { settings: [{ key: 'CLEANUP_INTERVAL_HOURS', value: '0', type: 'number' }] },
        });

        expect(response.status()).toBe(400);
        expect((await response.json()).message).toContain('CLEANUP_INTERVAL_HOURS');
    });
});
