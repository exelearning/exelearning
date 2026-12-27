import { expect, test } from '@playwright/test';
import path from 'node:path';

// happy-dom does not reproduce these parser states. Load the complete production
// library in a real browser; no editor project or copied helper is needed here.
test.beforeEach(async ({ page }) => {
    await page.setContent('<!doctype html><title>Imported text helpers</title><div id="imported-text"></div>');
    await page.addScriptTag({ path: path.resolve('public/app/common/common_edition.js') });
});

const markup = '<b>Literal</b><img src="/remove-tags-probe.png" onerror="window.ranImportedHtml = true">';
const content = `${markup} &lt;example&gt;`;

for (const tag of ['textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']) {
    test(`removeTags reads ${tag} inertly and its escaped result stays text`, async ({ page, browserName }) => {
        // textarea and title are RCDATA, so they decode entities but keep tag-shaped text.
        // Chromium parses noscript's contents inside a template as markup;
        // Firefox keeps them as raw text. Neither result is safe HTML by itself.
        const expected =
            tag === 'textarea' || tag === 'title'
                ? `${markup} <example>`
                : tag === 'noscript' && browserName !== 'firefox'
                  ? 'Literal <example>'
                  : content;

        const result = await page.evaluate(
            ({ tag, content }) => {
                const common = (window as any).$exeDevicesEdition.iDevice.common;
                (window as any).ranImportedHtml = false;
                const text = common.removeTags(`<${tag}>${content}</${tag}>`);
                const target = document.getElementById('imported-text')!;
                target.innerHTML = common.escapeTags(text);
                return { text, renderedText: target.textContent };
            },
            { tag, content },
        );

        expect(result.text).toBe(expected);
        expect(result.renderedText).toBe(expected);
        await expect(page.locator('#imported-text')).toHaveText(expected);
        await expect(page.locator('#imported-text *')).toHaveCount(0);
        expect(await page.evaluate(() => (window as any).ranImportedHtml)).toBe(false);
    });
}
