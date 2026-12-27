import { readFileSync } from 'node:fs';
import type { FrameLocator, Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { lookup } from 'mime-types';
import { test, expect, isStaticProject } from '../../fixtures/auth.fixture';
import {
    addIdevice,
    addPage,
    editIdevice,
    gotoWorkarea,
    saveIdevice,
    selectFirstPage,
    selectNavNode,
    waitForAppReady,
} from '../../helpers/workarea-helpers';

/**
 * The activity of the shared kit (Refs #2769) in every package an author can download: it starts, corrects and scores
 * outside the editor, on the home page and on a subpage, with several activities on one page.
 */

const ORIGIN = 'http://form-builder-export.test';
/** Everything that would break a page if it were not escaped, in HTML or in the stricter XHTML of ePub. */
const STATEMENT = `Is 3 < 5 & "x" > 'y'? </script><b>100% ñ</b>`;
const FEEDBACK = 'Because 3 < 5 & so on';
const LMS = {
    scorm12: { source: 'node_modules/scorm-again/dist/scorm12.js', api: 'Scorm12API', name: 'API' },
    scorm2004: { source: 'node_modules/scorm-again/dist/scorm2004.js', api: 'Scorm2004API', name: 'API_1484_11' },
} as const;

type Files = Record<string, Uint8Array>;

const PACKAGES: Record<string, string> = {
    html5: 'index.html',
    'html5-sp': 'index.html',
    ims: 'index.html',
    scorm12: 'index.html',
    epub3: 'EPUB/index.xhtml',
};

async function addActivity(page: Page, statement: string, right = 'Yes & <right>', feedback = FEEDBACK): Promise<void> {
    await addIdevice(page, 'form-builder');
    const node = page.locator('.idevice_node.form-builder[mode="edition"]');
    const form = node.locator('.exe-kit');
    await form.locator('textarea').first().fill(statement);
    const options = form.locator('.exe-kit-option .exe-kit-input');
    await options.nth(0).fill(right);
    await options.nth(1).fill('No');
    await form.locator('input[type="radio"]').first().check();
    await form.locator('summary', { hasText: 'Feedback (optional)' }).click();
    await form.getByLabel('Message shown when answer is correct', { exact: true }).fill(feedback);
    await form.getByRole('tab', { name: 'Grading' }).click();
    await form.getByLabel('Automatically save the score').check();
    await form.getByLabel('Progress report', { exact: true }).check();
    await form.getByLabel('Identifier').fill('export-report');
    await saveIdevice(page, (await node.getAttribute('id')) as string);
}

/** Through the same call as the File menu. */
async function exportAs(page: Page, format: string): Promise<Files> {
    const base64 = await page.evaluate(async format => {
        const bridge = (window as any).eXeLearning.app.project._yjsBridge;
        const result = await (window as any).SharedExporters.quickExport(
            format,
            bridge.documentManager,
            bridge.assetCache || null,
            bridge.resourceFetcher,
            {},
            bridge.assetManager,
        );
        if (!result.success) throw new Error(result.error);
        const url = await new Promise<string>(done => {
            const reader = new FileReader();
            reader.onload = () => done(reader.result as string);
            reader.readAsDataURL(new Blob([result.data]));
        });
        return url.slice(url.indexOf(',') + 1);
    }, format);
    return unzipSync(Buffer.from(base64, 'base64'));
}

/** Serve a package. What it asks for and does not have, and its errors, end in `problems`. */
async function serve(page: Page, files: Files): Promise<string[]> {
    const problems: string[] = [];
    page.on('pageerror', error => problems.push(error.stack ?? error.message));
    page.on('console', message => {
        if (message.type() !== 'error') return;
        // Missing files are listed below, by name; `unload` is how SCORM 2004 pages end, whatever they contain.
        if (/^Failed to load resource|unload is not allowed/.test(message.text())) return;
        problems.push(message.text());
    });
    await page.route(`${ORIGIN}/**`, async route => {
        const key = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
        if (key === 'lms') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
        const bytes = files[key];
        if (!bytes && key !== 'favicon.ico') problems.push(`Missing from the package: ${key}`);
        await route.fulfill({
            status: bytes ? 200 : 404,
            contentType: lookup(key) || 'application/octet-stream',
            body: bytes ? Buffer.from(bytes) : '',
        });
    });
    return problems;
}

/** Answer every activity, the first one wrong before. By role: `getByLabel` finds nothing in the XHTML of ePub. */
async function solve(view: Page | FrameLocator, statements: string[]): Promise<void> {
    const activities = view.locator('.exe-form-builder');
    await expect(activities).toHaveCount(statements.length);
    for (const [index, statement] of statements.entries()) {
        const activity = activities.nth(index);
        await expect(activity.locator('legend')).toHaveText(statement);
        const check = activity.locator('.exe-activity-check');
        await expect(check).toBeVisible();
        if (index === 0) {
            await activity.getByRole('radio', { name: 'No' }).check();
            await check.click();
            await expect(activity.locator('.exe-activity-result')).toHaveClass(/is-wrong/);
            await activity.locator('.exe-activity-retry').click();
        }
        await activity.getByRole('radio', { name: 'Yes & <right>' }).check();
        await check.click();
        await expect(activity.locator('.exe-activity-result')).toHaveClass(/is-right/);
        await expect(activity.locator('.exe-activity-result')).toContainText(FEEDBACK);
        await expect(activity.locator('.exe-activity-score')).toContainText('1 / 1');
    }
    // One activity does not answer for another.
    await expect(view.locator('.exe-activity-result.is-right')).toHaveCount(statements.length);
}

/** The styles of the kit arrived: without them the button is the grey one of the browser. */
async function expectStyled(view: Page | FrameLocator): Promise<void> {
    const button = view.locator('.exe-form-builder .exe-activity-check').first();
    await expect(button).toHaveCSS('background-color', 'rgb(108, 117, 125)');
}

test('works in every exported package', async ({ authenticatedPage: page, createProject, browser }, testInfo) => {
    test.setTimeout(240000);
    // Static mode already has an isolated local project from authenticatedPage.
    if (!isStaticProject(testInfo)) await gotoWorkarea(page, await createProject(page, 'Form builder exports'));
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addActivity(page, STATEMENT);
    await addActivity(page, 'Second activity');
    await selectNavNode(page, await addPage(page, 'Subpage'));
    await addActivity(page, 'On a subpage');
    const home = [STATEMENT, 'Second activity'];
    const subpage = ['On a subpage'];

    /** A context of its own has no editor globals, cached resources or service workers. */
    const inFreshPage = async (files: Files, run: (view: Page) => Promise<void>) => {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        try {
            const view = await context.newPage();
            const problems = await serve(view, files);
            await run(view);
            expect(problems).toEqual([]);
        } finally {
            await context.close();
        }
    };

    for (const [format, pages] of [
        ['html5', { 'index.html': home, 'html/subpage.html': subpage }],
        ['html5-sp', { 'index.html': [...home, ...subpage] }],
        ['ims', { 'index.html': home, 'html/subpage.html': subpage }],
        ['epub3', { 'EPUB/index.xhtml': home, 'EPUB/html/subpage.xhtml': subpage }],
    ] as [string, Record<string, string[]>][]) {
        await test.step(format, async () => {
            const files = await exportAs(page, format);
            for (const [path, statements] of Object.entries(pages)) {
                expect(Object.keys(files)).toContain(path);
                await inFreshPage(files, async view => {
                    await view.goto(`${ORIGIN}/${path}`);
                    await expectStyled(view);
                    await solve(view, statements);
                    // The progress report keeps each finished activity in the browser of the learner.
                    const report = await view.evaluate(() => JSON.stringify({ ...localStorage }));
                    expect(report).toContain('export-report');
                });
            }
        });
    }

    await test.step('without JavaScript', async () => {
        // What search engines and many ePub readers get: the page itself has the content.
        const files = await exportAs(page, 'html5');
        const context = await browser.newContext({ javaScriptEnabled: false });
        try {
            const view = await context.newPage();
            await serve(view, files);
            await view.goto(`${ORIGIN}/index.html`);
            const activity = view.locator('.exe-form-builder').first();
            await expect(activity.locator('legend')).toHaveText(STATEMENT);
            await expect(activity.locator('legend')).toBeVisible();
            await expect(activity.getByText('Yes & <right>')).toBeVisible();
            // Nothing that would do nothing.
            await expect(activity.locator('.exe-activity-check')).toBeHidden();
        } finally {
            await context.close();
        }
    });

    for (const [format, lms] of Object.entries(LMS)) {
        await test.step(format, async () => {
            const files = await exportAs(page, format);
            // Every other exporter adds the eXeLearning logo; the one of SCORM 2004, hidden in the menu, does not.
            if (format === 'scorm2004') files['content/img/exe_powered_logo.png'] ??= new Uint8Array();
            for (const [path, statements] of [
                ['index.html', home],
                ['html/subpage.html', subpage],
            ] as [string, string[]][]) {
                await inFreshPage(files, async view => {
                    // The shared code tells the learner in a dialog when the score cannot be saved.
                    const dialogs: string[] = [];
                    view.on('dialog', async dialog => {
                        dialogs.push(dialog.message());
                        await dialog.dismiss();
                    });
                    await view.goto(`${ORIGIN}/lms`);
                    await view.addScriptTag({ content: readFileSync(lms.source, 'utf8') });
                    await view.evaluate(
                        ({ lms, path }) => {
                            const host = window as any;
                            host[lms.name] = new host[lms.api]({ autocommit: false, lmsCommitUrl: false, logLevel: 5 });
                            const iframe = document.createElement('iframe');
                            iframe.id = 'sco';
                            iframe.style.cssText = 'width: 1000px; height: 700px';
                            iframe.src = `/${path}`;
                            document.body.append(iframe);
                        },
                        { lms, path },
                    );
                    const sco = view.frameLocator('#sco');
                    await expectStyled(sco);
                    await solve(sco, statements);
                    const score = () =>
                        view.evaluate(name => {
                            const api = (window as any)[name];
                            return name === 'API'
                                ? api.LMSGetValue('cmi.core.score.raw')
                                : api.GetValue('cmi.score.raw');
                        }, lms.name);
                    await expect.poll(score).toBe('100');
                    expect(dialogs).toEqual([]);
                });
            }
        });
    }
});

test('shows formulas wherever the author writes them', async ({
    authenticatedPage: page,
    createProject,
    browser,
}, testInfo) => {
    test.setTimeout(180000);
    if (!isStaticProject(testInfo)) await gotoWorkarea(page, await createProject(page, 'Form builder formulas'));
    await waitForAppReady(page);
    await selectFirstPage(page);
    // `<` is escaped in the page and has to reach the formula; the feedback is only seen after answering.
    await addActivity(page, 'If \\(a < b\\), solve \\[\\frac{x}{2} = 1\\]', '\\(x = 2\\)', 'Since \\(2/2 = 1\\)');

    const expectFormulas = async (view: Page | FrameLocator) => {
        const activity = view.locator('.exe-form-builder');
        await expect(activity.locator('legend svg')).toHaveCount(2);
        await expect(activity.locator('.exe-activity-option svg')).toHaveCount(1);
        await activity.locator('input[type="radio"]').first().check();
        await activity.locator('.exe-activity-check').click();
        const result = activity.locator('.exe-activity-result');
        await expect(result).toHaveClass(/is-right/);
        await expect(result.locator('svg')).toBeVisible();
        for (const part of ['legend', '.exe-activity-options', '.exe-activity-result']) {
            expect(await activity.locator(part).innerText()).not.toMatch(/\\[([]|exe-math|<svg/);
        }
    };
    await test.step('editor', () => expectFormulas(page));
    for (const [format, path] of Object.entries(PACKAGES)) {
        await test.step(format, async () => {
            const files = await exportAs(page, format);
            const context = await browser.newContext({ serviceWorkers: 'block' });
            try {
                const view = await context.newPage();
                const problems = await serve(view, files);
                await view.goto(`${ORIGIN}/${path}`);
                await expectFormulas(view);
                // Opened without an LMS here; the test above has one.
                expect(problems.filter(problem => !problem.includes('SCORM API not available'))).toEqual([]);
            } finally {
                await context.close();
            }
        });
    }
});

test('carries the format and the images of the texts to every package', async ({
    authenticatedPage: page,
    createProject,
    browser,
}) => {
    test.setTimeout(90000);
    await gotoWorkarea(page, await createProject(page, 'Form builder format'));
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addActivity(page, 'Water is', 'Yes', 'Because');

    const node = page.locator('.idevice_node.form-builder').first();
    const id = (await node.getAttribute('id')) as string;
    await editIdevice(page, id);
    const form = node.locator('.exe-kit');
    const editorOf = async (field: string) => {
        const body = form.locator('.exe-kit-rich').filter({ hasText: field }).frameLocator('iframe').locator('body');
        await expect(body).toBeVisible();
        // The body is there before the editor listens to the keyboard.
        await page.waitForFunction(() => (window as any).tinymce.editors.every((editor: any) => editor.initialized));
        return body;
    };
    await form.getByRole('button', { name: 'Statement: Editor' }).click();
    const statement = await editorOf('Statement');
    await statement.press('Control+End');
    await page.keyboard.type(' H');
    await page.evaluate(() => (window as any).tinymce.activeEditor.execCommand('Subscript'));
    await page.keyboard.type('2');
    // Marking an option does not close the editor nor lose what is in it.
    await form.locator('.exe-kit-option input[type="radio"]').first().check();
    await expect(statement.locator('sub')).toHaveText('2');

    await form.getByRole('tab', { name: 'Instructions' }).click();
    await (await editorOf('Instructions')).click();
    await page.evaluate(async () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
        const blob = await new Promise<Blob>(done => canvas.toBlob(image => done(image as Blob), 'image/png'));
        const { assetManager } = (window as any).eXeLearning.app.project._yjsBridge;
        const url = await assetManager.insertImage(new File([blob], 'water.png', { type: 'image/png' }));
        (window as any).tinymce.activeEditor.insertContent(`<p>Look: <img src="${url}" alt="Water"></p>`);
    });
    await saveIdevice(page, id);

    const expectFormat = async (view: Page | ReturnType<Page['locator']>) => {
        await expect(view.locator('.exe-form-builder legend sub')).toHaveText('2');
        // As in the editor: with the whole statement in bold, the bold of the author would not be seen.
        await expect(view.locator('.exe-form-builder legend')).toHaveCSS('font-weight', '400');
        const image = view.locator('.exe-activity-instructions img');
        await expect(image).toHaveAttribute('alt', 'Water');
        await expect.poll(() => image.evaluate((item: HTMLImageElement) => item.naturalWidth)).toBe(40);
    };
    await expectFormat(node);

    // Opened again, the text is still in its editor.
    await editIdevice(page, id);
    await expect((await editorOf('Statement')).locator('sub')).toHaveText('2');
    await saveIdevice(page, id);

    for (const [format, entry] of Object.entries(PACKAGES)) {
        await test.step(format, async () => {
            const files = await exportAs(page, format);
            const context = await browser.newContext();
            try {
                const view = await context.newPage();
                const problems = await serve(view, files);
                await view.goto(`${ORIGIN}/${entry}`);
                await expectFormat(view);
                expect(problems.filter(problem => !problem.includes('SCORM API not available'))).toEqual([]);
            } finally {
                await context.close();
            }
        });
    }
});
