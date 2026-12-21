import fs from 'node:fs';
import { expect, test } from '../fixtures/auth.fixture';
import {
    addIdevice,
    editIdevice,
    gotoWorkarea,
    reloadPage,
    saveIdevice,
    selectFirstPage,
    waitForAppReady,
} from '../helpers/workarea-helpers';

test('EdiCuaTeX respects the build profile and preserves formula source', async ({
    authenticatedPage: page,
    createProject,
}, testInfo) => {
    const experimental = process.env.EXE_ENABLE_TEMML === 'true';
    // The database matrix builds public/ inside Docker, outside the Playwright runner.
    if (!process.env.E2E_BASE_URL) {
        const root = testInfo.project.name === 'static' ? 'dist/static' : 'public';
        const optional = root + '/app/common/edicuatex/js/temml';
        expect(fs.existsSync(root + '/app/common/exe_math/tex-mml-svg.js')).toBe(true);
        expect(fs.existsSync(optional)).toBe(experimental);
        if (experimental) {
            expect(fs.readdirSync(optional).sort()).toEqual(fs.readdirSync('node_modules/edicuatex/js/temml').sort());
        }
    }
    await gotoWorkarea(page, await createProject(page, 'Equation editor'));
    await waitForAppReady(page);
    await selectFirstPage(page);
    await addIdevice(page, 'text');
    const id = await page.locator('.idevice_node.text').first().getAttribute('id');
    const requests: string[] = [];
    const failures: string[] = [];
    page.on('request', request => {
        if (request.frame().url().includes('/edicuatex/')) requests.push(request.url());
    });
    page.on('response', response => {
        if (response.status() >= 400 && response.url().includes('/app/common/')) failures.push(response.url());
    });
    const open = async (engine?: string) => {
        await page.waitForFunction(() => (window as any).tinymce?.activeEditor?.initialized);
        const settings = await page.evaluate(engine => {
            localStorage.setItem('mathEngine', 'temml');
            localStorage.setItem('latexRecents', '{');
            localStorage.setItem('latexAddedMenus', '{}');
            localStorage.setItem('latexDisabledMenus', 'null');
            const editor = (window as any).tinymce.activeEditor;
            const initial = editor.settings.edicuatex_engine;
            if (engine) editor.settings.edicuatex_engine = engine;
            editor.selection.select(editor.getBody(), true);
            editor.ui.registry.getAll().buttons.edicuatex.onAction();
            return [initial, editor.settings.edicuatex_available_engines];
        }, engine);
        expect(settings).toEqual(['mathjax', experimental ? ['mathjax', 'temml'] : ['mathjax']]);
    };
    await open();
    const frame = page.frameLocator('iframe[src*="/edicuatex/"]');
    const input = frame.locator('#latex-input');
    await expect(frame.locator('.toolbar-btn svg').first()).toBeVisible();
    const editorUrl = await input.evaluate(element => element.ownerDocument.URL);
    for (const entry of ['index.html', 'menus/editor.html']) {
        const response = await page.request.get(new URL(entry, editorUrl).href);
        expect(response.ok()).toBe(true);
        const html = await response.text();
        expect(html).toContain('js/math-renderer.js');
        expect(html.includes('data-mathjax-only')).toBe(!experimental);
    }
    await expect(frame.locator('#renderer-settings')).toBeHidden();
    await input.fill('\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}');
    await expect(frame.locator('#preview mtd')).toHaveText(['1', '2', '3', '4']);
    await input.fill('\\frac{a}{b}+\\alph');
    await expect(frame.locator('#preview mfrac')).toHaveText('ab');
    await expect(frame.locator('#preview mtext[mathcolor="red"]')).toHaveText('\\alph');
    const source = 'x<y>z &amp; a\\% + π';
    await input.fill(source);
    await frame.locator('#delimiter-selector').selectOption('parentheses');
    await frame.locator('#insert-button').click();
    await saveIdevice(page, id!);
    await reloadPage(page);
    await selectFirstPage(page);
    await editIdevice(page, id!);
    expect(requests.filter(url => url.includes('/temml/'))).toEqual([]);
    requests.length = 0;
    await open('temml');
    await expect(input).toHaveValue(source);
    await input.fill('\\ce{H2O}');
    await expect(frame.locator(experimental ? '#preview > math msub' : '#preview svg').first()).toBeVisible();
    if (experimental) expect(requests.some(url => url.includes('/exe_math/'))).toBe(false);
    await input.fill('\\bbox[red]{x}');
    await expect(frame.locator('#preview svg')).toBeVisible();
    await input.fill('\\frac{1}{2}');
    await expect(frame.locator('#preview mfrac')).toHaveText('12');
    await frame.locator('#view-image-button').click();
    await expect(frame.locator('#modal-message img')).toHaveAttribute('src', /^data:image\/png/);
    expect(requests.some(url => url.includes('/temml/'))).toBe(experimental);
    expect(failures).toEqual([]);
    expect(requests.filter(url => new URL(url).origin !== new URL(page.url()).origin)).toEqual([]);
});
