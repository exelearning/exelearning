/**
 * ServerLatexPreRenderer Unit Tests
 */

import { describe, it, expect, beforeAll, spyOn } from 'bun:test';
import { decryptDataGame, encryptDataGame } from '../utils/dataGameCipher';
import { ServerLatexPreRenderer } from './ServerLatexPreRenderer';

describe('ServerLatexPreRenderer', () => {
    let renderer: ServerLatexPreRenderer;

    beforeAll(() => {
        renderer = new ServerLatexPreRenderer();
    });

    describe('hasLatex', () => {
        it('should detect inline LaTeX with \\( \\)', () => {
            expect(renderer.hasLatex('Hello \\(x^2\\) world')).toBe(true);
        });

        it('should detect display LaTeX with \\[ \\]', () => {
            expect(renderer.hasLatex('Hello \\[x^2\\] world')).toBe(true);
        });

        it('should detect display LaTeX with $$', () => {
            expect(renderer.hasLatex('Hello $$x^2$$ world')).toBe(true);
        });

        it('should detect \\begin{equation}', () => {
            expect(renderer.hasLatex('Hello \\begin{equation}x^2\\end{equation} world')).toBe(true);
        });

        it('should detect \\ref{...}', () => {
            expect(renderer.hasLatex('See equation \\ref{eq1}')).toBe(true);
        });

        it('should detect \\eqref{...}', () => {
            expect(renderer.hasLatex('See equation \\eqref{eq1}')).toBe(true);
        });

        it('should return false for plain text', () => {
            expect(renderer.hasLatex('Hello world')).toBe(false);
        });

        it('should return false for empty string', () => {
            expect(renderer.hasLatex('')).toBe(false);
        });

        it('should return false for null/undefined', () => {
            expect(renderer.hasLatex(null as unknown as string)).toBe(false);
            expect(renderer.hasLatex(undefined as unknown as string)).toBe(false);
        });
    });

    describe('preRender', () => {
        it('renders numbered equations before references and preserves surrounding prose', async () => {
            const html = String.raw`<p>Equation</p>\\begin{equation}x=2\\label{coverage-eq}\\end{equation}<p>See \\eqref{coverage-eq} and \\(x+1\\).</p>`;
            const result = await renderer.preRender(html);
            expect(result.count).toBe(3);
            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('<p>Equation</p>');
            expect(result.html.match(/class="exe-math-rendered"/g)).toHaveLength(3);
            expect(result.html).toContain('<svg');
        });

        it('should pre-render inline LaTeX to SVG', async () => {
            const html = '<p>The formula \\(x^2\\) is simple.</p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(1);
            expect(result.html).toContain('exe-math-rendered');
            expect(result.html).toContain('<svg');
            expect(result.html).toContain('data-latex');
        });

        it('should pre-render display LaTeX to SVG', async () => {
            const html = '<p>The formula: \\[x^2 + y^2 = z^2\\]</p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(1);
            expect(result.html).toContain('exe-math-rendered');
            expect(result.html).toContain('data-display="block"');
            expect(result.html).toContain('<svg');
        });

        it('should pre-render multiple LaTeX expressions', async () => {
            const html = '<p>Given \\(a\\) and \\(b\\), we have \\[a + b = c\\]</p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(3);
        });

        it('should handle LaTeX with HTML entities', async () => {
            const html = '<p>Formula: \\(a &lt; b\\)</p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(1);
        });

        it('should handle LaTeX spanning <br> tags', async () => {
            const html = '<p>\\[a + b =<br>c\\]</p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(1);
        });

        it('should pre-render inline LaTeX inside span elements', async () => {
            const html = '<p><span style="color:#c00">\\(x^2\\)</span></p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(1);
            expect(result.html).toContain('exe-math-rendered');
        });

        it('should skip LaTeX inside <code> tags', async () => {
            const html = '<p>Example: <code>\\(x^2\\)</code></p>';
            const result = await renderer.preRender(html);

            // The LaTeX pattern is detected but should be skipped
            expect(result.html).not.toContain('exe-math-rendered');
        });

        it('should skip LaTeX inside attribute values', async () => {
            const html = '<p data-formula="\\(x^2\\)">Content</p>';
            const result = await renderer.preRender(html);

            // LaTeX in attribute should not be rendered
            expect(result.html).toContain('data-formula="\\(x^2\\)"');
        });

        it('should return unchanged HTML for text without LaTeX', async () => {
            const html = '<p>Hello world</p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(false);
            expect(result.latexRendered).toBe(false);
            expect(result.count).toBe(0);
            expect(result.html).toBe(html);
        });

        it('should skip already pre-rendered content', async () => {
            // HTML with pre-rendered LaTeX but no raw LaTeX patterns
            const html = '<span class="exe-math-rendered" data-latex="x^2"><svg></svg></span>';
            const result = await renderer.preRender(html);

            // No raw LaTeX patterns detected (exe-math-rendered is already processed)
            expect(result.hasLatex).toBe(false);
            expect(result.latexRendered).toBe(false);
            expect(result.count).toBe(0);
        });

        it('should render raw LaTeX even if content already has exe-math-rendered', async () => {
            // HTML with both raw LaTeX and already-rendered content
            const html = '<p>\\(new\\) <span class="exe-math-rendered"><svg></svg></span></p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(1);
        });

        it('should render pending formulas in mixed table content with pre-rendered spans', async () => {
            const html = `
<table border="1" cellpadding="6" style="margin-left: auto; margin-right: auto;">
<tbody>
<tr>
<th style="width: 137px; text-align: center;"><span style="font-size: 12pt;"><span class="exe-math-rendered" data-latex="\\(\\LaTeX\\)"><svg></svg></span></span></th>
<th style="width: 151px; text-align: center;"><span style="font-size: 12pt;">Resultado</span></th>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="font-size: 12pt; color: #0000ff;">&nbsp;\\mathrm{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathrm{ABCdef}\\)</span></td>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="font-size: 12pt; color: #0000ff;">&nbsp;\\mathit{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathit{ABCdef}\\)</span></td>
</tr>
</tbody>
</table>
`;

            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(2);
            expect(result.html).toContain('data-latex="\\(\\mathrm{ABCdef}\\)"');
            expect(result.html).toContain('data-latex="\\(\\mathit{ABCdef}\\)"');
        });

        it('should render all pending ABCdef formulas from provided mixed pre-rendered table', async () => {
            const html = `
<table border="1" cellpadding="6" style="margin-left: auto; margin-right: auto;">
<tbody>
<tr>
<th style="width: 304px; text-align: center;" colspan="2"><span style="font-size: 12pt;">Tipografías matemáticas</span></th>
</tr>
<tr>
<th style="width: 137px; text-align: center;"><span style="font-size: 12pt;"><span class="exe-math-rendered" data-latex="\\(\\LaTeX\\)"><svg></svg><math></math></span></span></th>
<th style="width: 151px; text-align: center;"><span style="font-size: 12pt;">Resultado</span></th>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="font-size: 12pt; color: #0000ff;">&nbsp;\\mathrm{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathrm{ABCdef}\\)</span></td>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="font-size: 12pt; color: #0000ff;">&nbsp;\\mathit{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathit{ABCdef}\\)</span></td>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="font-size: 12pt; color: #0000ff;">&nbsp;\\mathbb{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathbb{ABCdef}\\)</span></td>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="font-size: 12pt; color: #0000ff;">&nbsp;\\mathcal{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathcal{ABCdef}\\)</span></td>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="color: #0000ff; font-size: 12pt;">&nbsp;\\mathfrak{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathfrak{ABCdef}\\)</span></td>
</tr>
<tr>
<td style="width: 137px; text-align: center;"><span style="font-size: 12pt; color: #0000ff;">&nbsp;\\mathscr{ABCdef}</span></td>
<td style="width: 151px; text-align: center;"><span style="font-size: 12pt; color: #000000;">\\(\\mathscr{ABCdef}\\)</span></td>
</tr>
</tbody>
</table>`;

            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(true);
            expect(result.count).toBe(6);
            expect(result.html).toContain('data-latex="\\(\\mathrm{ABCdef}\\)"');
            expect(result.html).toContain('data-latex="\\(\\mathit{ABCdef}\\)"');
            expect(result.html).toContain('data-latex="\\(\\mathbb{ABCdef}\\)"');
            expect(result.html).toContain('data-latex="\\(\\mathcal{ABCdef}\\)"');
            expect(result.html).toContain('data-latex="\\(\\mathfrak{ABCdef}\\)"');
            expect(result.html).toContain('data-latex="\\(\\mathscr{ABCdef}\\)"');
        });

        it('draws the glyphs of font ranges MathJax loads on demand', async () => {
            // The assertions above only prove the expressions were recognised: they read
            // data-latex, which is the input echoed back. MathJax 4 keeps \mathbb,
            // \mathcal, \mathfrak and \mathscr in font ranges outside the combined
            // component, and a range it cannot load does not fail -- it falls back to
            // drawing the character with an <text> element in the CSS `unknownFamily`,
            // so data-latex, the MathML and the character counts all still look right.
            // This is the Node counterpart of the guard in latex-rendering.spec.ts, and
            // it is what covers `mathjax.asyncLoad`, which is the only thing making those
            // ranges resolvable here. Without it a silent glyph loss in the CLI and the
            // external API would reach a package with nobody watching.
            const html = '<p>\\(\\mathbb{R} \\subset \\mathcal{L}\\)</p>';

            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('<path');
            expect(result.html).toMatch(/<path[^>]+\sd="[^"]+"/);
            expect(result.html).not.toContain('<text');
        });

        it('should handle fractions', async () => {
            const html = '<p>\\(\\frac{1}{2}\\)</p>';
            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
        });

        it('should handle square roots', async () => {
            const html = '<p>\\(\\sqrt{x}\\)</p>';
            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
        });

        it('should handle Greek letters', async () => {
            const html = '<p>\\(\\alpha + \\beta = \\gamma\\)</p>';
            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
        });

        it('should handle sums and integrals', async () => {
            const html = '<p>\\[\\sum_{i=1}^n x_i\\]</p>';
            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
        });

        it('should handle matrices', async () => {
            const html = '<p>\\[\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}\\]</p>';
            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
        });
    });

    it('keeps the whole drawing of a formula with stretched pieces', async () => {
        const { html } = await renderer.preRender('<p>\\[\\begin{pmatrix}1\\\\2\\\\3\\end{pmatrix}+B\\]</p><p>End</p>');
        const count = (text: string) => html.split(text).length - 1;
        expect(count('<svg')).toBeGreaterThan(1);
        expect(count('</svg>')).toBe(count('<svg'));
        expect(html).toContain('data-c="1D435"'); // B, after the matrix
        expect(html).toEndWith('</svg></span></p><p>End</p>');
    });

    describe('LaTeX blocks of eXeLearning 2.x without delimiters (#2941)', () => {
        const block = (code: string) =>
            `<span class="exe-math code-only exe-math-engine"><span class="exe-math-code">${code}</span></span>`;

        it('draws the whole code as a display formula', async () => {
            for (const code of [
                'P(A)=\\frac{a}{b}',
                ' x &lt; 1<br /> y ',
                'A=\\begin{pmatrix}a \\\\[2pt] b\\end{pmatrix}^{-1}',
            ]) {
                const { html, count } = await renderer.preRender(block(code));
                expect(count).toBe(1);
                expect(html).toMatch(
                    /^<span class="exe-math code-only exe-math-engine"><span class="exe-math-code"><span class="exe-math-rendered" data-latex="\\\[[^"]*\\\]" data-display="block"><svg/,
                );
                expect(html).toEndWith('</svg></span></span></span>');
                // Exporters may draw a page twice
                expect(await renderer.preRender(html)).toMatchObject({ html, count: 0 });
            }
        });

        it('does not add delimiters to the code that has them or does not need them', async () => {
            for (const [code, latex] of [
                ['\\[x\\]', '\\[x\\]'],
                ['\\(x\\)', '\\(x\\)'],
                ['$$x$$', '$$x$$'],
                ['a \\(x\\) b', '\\(x\\)'],
                ['\\begin{align*}x\\end{align*}', '\\begin{align*}x\\end{align*}'],
            ]) {
                const { html, count } = await renderer.preRender(block(code));
                expect(count).toBe(1);
                expect(html).toContain(`data-latex="${latex}"`);
            }
        });

        it('leaves alone empty blocks, other blocks and the ones that are not elements of the page', async () => {
            for (const html of [
                block(' '),
                block('$x$'),
                block('<em>x</em>'),
                '<span class="exe-math show-image"><span class="exe-math-code">x</span></span>',
                `<pre>${block('x')}</pre><i title='${block('x')}'></i>`,
                `<div class="x-DataGame">${JSON.stringify({ instructions: block('x') })}</div>`,
            ]) {
                expect(await renderer.preRender(html)).toMatchObject({ html, latexRendered: false, count: 0 });
            }
        });

        it('draws those in the data of a JSON iDevice', async () => {
            const json = JSON.stringify({ question: block('x') });
            const attribute = json.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const { html, count } = await renderer.preRender(
                `<div data-idevice-type="form" data-idevice-json-data="${attribute}"></div>`,
            );
            expect(count).toBe(1);
            expect(html).toContain('exe-math-rendered');
        });
    });

    describe('MathML blocks of eXeLearning 2.x (#2941)', () => {
        const interval = '<math><mfenced open="[" close=")"><mi>a</mi><mi>b</mi></mfenced></math>';
        const block = (code: string, image = '') =>
            `<div class="exe-math exe-math-engine">${image}<p class="exe-math-code">${code}</p></div>`;
        const opening = '<span class="exe-math-rendered" data-latex="">';

        it('draws them, brackets included, and keeps the MathML for screen readers', async () => {
            const html = block(interval, '<div class="exe-math-img"><img src="a.gif"></div>') + '<p>\\(x\\)</p>';
            const result = await renderer.preRender(html);
            expect(result).toMatchObject({ latexRendered: true, count: 2 });
            expect(result.html).toContain('<p class="exe-math-code">' + opening + '<svg');
            expect(result.html).toContain('</svg>' + interval + '</span></p>');
            expect(result.html).toContain('data-c="5B"');
            // Exporters may draw a page twice
            expect(await renderer.preRender(result.html)).toMatchObject({ html: result.html, count: 0 });
        });

        it('keeps the display style', async () => {
            const { html } = await renderer.preRender(block('<math display="block"><mi>a</mi></math>'));
            expect(html).toContain('<span class="exe-math-rendered" data-latex="" data-display="block"><svg');
        });

        it('leaves alone any other MathML, and the one in the data of a game', async () => {
            for (const html of [
                `<p>${interval}</p>`,
                `<pre>${block(interval)}</pre><i title='${block(interval)}'></i>`,
                `<div class="exe-math show-image"><p class="exe-math-code">${interval}</p></div>`,
                block('$x$') + `<p>${interval}</p>`,
                `<div class="x-DataGame">${JSON.stringify({ instructions: block(interval) })}</div>`,
            ]) {
                expect(await renderer.preRender(html)).toMatchObject({ html, latexRendered: false, count: 0 });
            }
        });

        it('leaves as it is the one that cannot be drawn', async () => {
            const warn = spyOn(console, 'warn').mockImplementation(() => {});
            const broken = new ServerLatexPreRenderer();
            (broken as any).htmlDoc.convertPromise = () => Promise.reject(new Error('no'));
            try {
                expect(await broken.preRender(block(interval))).toMatchObject({ html: block(interval), count: 0 });
                expect(warn).toHaveBeenCalledTimes(1);
            } finally {
                warn.mockRestore();
            }
        });

        it('draws those in the data of a JSON iDevice and of an encrypted game', async () => {
            const json = JSON.stringify({ question: block(interval) });
            const attribute = json.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const form = await renderer.preRender(
                `<div data-idevice-type="form" data-idevice-json-data="${attribute}"></div>`,
            );
            expect(form.count).toBe(1);
            expect(form.html).toContain('exe-math-rendered');

            const game = await renderer.preRenderDataGameLatex(
                `<div class="x-DataGame">${encryptDataGame(json)}</div>`,
            );
            expect(game.count).toBe(1);
            const data = decryptDataGame(game.html.replace(/^<div class="x-DataGame">|<\/div>$/g, ''));
            expect(JSON.parse(data).question).toContain(opening + '<svg');
        });
    });

    describe('preRenderDataGameLatex', () => {
        it('should decrypt, pre-render, and re-encrypt DataGame content', async () => {
            // Create encrypted JSON with LaTeX
            const gameData = { question: 'What is \\(x^2\\)?' };
            const jsonStr = JSON.stringify(gameData);

            // Encrypt (XOR with key 146)
            let encrypted = '';
            for (let i = 0; i < jsonStr.length; i++) {
                encrypted += String.fromCharCode(jsonStr.charCodeAt(i) ^ 146);
            }
            const escapedEncrypted = escape(encrypted);

            const html = `<div class="quext-DataGame">${escapedEncrypted}</div>`;
            const result = await renderer.preRenderDataGameLatex(html);

            expect(result.count).toBe(1);
            // The content should be different (re-encrypted with pre-rendered LaTeX)
            expect(result.html).not.toBe(html);
        });

        it('should return unchanged HTML if no DataGame divs', async () => {
            const html = '<p>Hello world</p>';
            const result = await renderer.preRenderDataGameLatex(html);

            expect(result.count).toBe(0);
            expect(result.html).toBe(html);
        });

        it('should skip DataGame without LaTeX', async () => {
            const gameData = { question: 'What is 2 + 2?' };
            const jsonStr = JSON.stringify(gameData);

            let encrypted = '';
            for (let i = 0; i < jsonStr.length; i++) {
                encrypted += String.fromCharCode(jsonStr.charCodeAt(i) ^ 146);
            }
            const escapedEncrypted = escape(encrypted);

            const html = `<div class="quext-DataGame">${escapedEncrypted}</div>`;
            const result = await renderer.preRenderDataGameLatex(html);

            expect(result.count).toBe(0);
            expect(result.html).toBe(html);
        });

        it('leaves a game with damaged data as it is and still draws the next one', async () => {
            const warn = spyOn(console, 'warn').mockImplementation(() => {});
            const game = (json: string): string => `<div class="quext-DataGame">${encryptDataGame(json)}</div>`;
            const json = JSON.stringify({ question: '\\(x^2\\)' });
            const damaged = game(json.slice(0, -1));
            try {
                const result = await renderer.preRenderDataGameLatex(damaged + game(json));

                expect(result.count).toBe(1);
                expect(result.html).toStartWith(damaged);
                const next = result.html.slice(damaged.length).replace(/^<div class="quext-DataGame">|<\/div>$/g, '');
                expect(JSON.parse(decryptDataGame(next)).question).toContain('<svg');
                expect(warn.mock.calls).toEqual([
                    ['[ServerLatexPreRenderer] Failed to process DataGame:', expect.any(SyntaxError)],
                ]);
            } finally {
                warn.mockRestore();
            }
        });
    });

    describe('games that keep their data as plain JSON (#2941)', () => {
        const game = (data: unknown): string =>
            `<div class="flipcards-DataGame js-hidden">${typeof data === 'string' ? data : JSON.stringify(data)}</div>`;
        const drawn = (html: string): string[] =>
            [...html.matchAll(/class="exe-math-rendered" data-latex="([^"]*)"/g)].map(match => match[1]);

        it('adds the formulas next to the data and leaves the data as it is', async () => {
            const block = game({
                cardsGame: [{ eText: '\\(x^2\\)' }, { eText: encodeURIComponent('\\(50\\&percnt;\\)') }],
            });
            const result = await renderer.preRenderDataGameLatex(`<p>A</p>${block}<p>B</p>`);

            expect(result.count).toBe(1);
            expect(result.html).toStartWith(`<p>A</p>${block}<template class="exe-math-formulas"><span`);
            expect(result.html).toEndWith('</template><p>B</p>');
            expect(drawn(result.html)).toEqual(['\\(x^2\\)', '\\(50\\%\\)']);
        });

        it('draws each formula once and tells a comparison from a tag', async () => {
            const result = await renderer.preRenderDataGameLatex(
                game({ a: 'If \\(a < b\\) or \\[\\begin{matrix}1\\end{matrix}\\]', b: ['\\(a < b\\)'] }),
            );
            expect(drawn(result.html)).toEqual(['\\(a &lt; b\\)', '\\[\\begin{matrix}1\\end{matrix}\\]']);
        });

        it('keeps the whole JSON when instructions contain nested divs, including in the body pass', async () => {
            const first = game({
                instructions: '<div><!-- </div> --><div>Match each pair.</div></div>',
                cardsGame: [{ eText: '\\(\\frac{1}{2}\\)', eTextBk: encodeURIComponent('\\(2^{10}\\)') }],
            });
            const second = game({ cardsGame: [{ eText: '\\(a < b\\)' }] });
            const games = await renderer.preRenderDataGameLatex(first + '<p>\\(y\\)</p>' + second);
            expect(games.count).toBe(2);
            const result = await renderer.preRender(games.html);
            expect(result.count).toBe(1);
            expect(result.html).toContain(first + '<template class="exe-math-formulas">');
            expect(result.html).toContain(second + '<template class="exe-math-formulas">');
            expect(drawn(result.html)).toEqual(['\\(\\frac{1}{2}\\)', '\\(2^{10}\\)', '\\(y\\)', '\\(a &lt; b\\)']);
        });

        it.each([
            '<textarea></div></textarea>',
            '<textarea rows="2"><div></textarea>',
            '<style>/* </div> */</style>',
            '<iframe></div></iframe>',
            '<p title="</div>">x</p>',
            '<!--><svg><title/></svg>',
        ])('does not take for a tag what the browser reads as text: %s', async instructions => {
            const blocks = [instructions, 'b'].map(text => game({ instructions: text, a: '\\(x\\)' }));
            const games = await renderer.preRenderDataGameLatex(blocks.join('<p>\\(y\\)</p>'));
            expect(games.count).toBe(2);
            const { html } = await renderer.preRender(games.html);
            for (const block of blocks) expect(html).toContain(block + '<template class="exe-math-formulas">');
            expect(drawn(html)).toEqual(['\\(x\\)', '\\(y\\)', '\\(x\\)']);
        });

        it('reads data with raw control characters and texts escaped as Latin-1', async () => {
            const result = await renderer.preRenderDataGameLatex(game('{"a":"1\n2","b":"%F3 %5C(x%5C)"}'));
            expect(drawn(result.html)).toEqual(['\\(x\\)']);
        });

        it('leaves alone a game without formulas or that cannot be read', async () => {
            const warn = spyOn(console, 'warn').mockImplementation(() => {});
            try {
                for (const block of [game({ a: '100%25' }), game('{broken'), game('{broken \\(x\\)')]) {
                    expect(await renderer.preRenderDataGameLatex(block)).toEqual({ html: block, count: 0 });
                }
                expect(warn).toHaveBeenCalledTimes(1);
            } finally {
                warn.mockRestore();
            }
        });

        it('does not touch the data nor its formulas when drawing the visible body', async () => {
            const { html } = await renderer.preRenderDataGameLatex(game({ a: '\\(x\\)', price: '$& $1' }));
            const result = await renderer.preRender(`${html}<p>\\(y\\)</p>`);
            expect(result.html).toStartWith(html);
            expect(result.count).toBe(1);

            const onlyGame = await renderer.preRender(html);
            expect(onlyGame).toEqual({ html, hasLatex: false, latexRendered: false, count: 0 });
        });
    });

    describe('data-idevice-json-data pre-render (parity with browser)', () => {
        // Mirror IdeviceRenderer.escapeAttr so the fixture matches export output.
        const escapeAttr = (s: string): string =>
            s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        const buildIdevice = (type: string, data: unknown): string =>
            `<div id="id1" class="idevice_node ${type}" data-idevice-path="idevices/${type}/" data-idevice-type="${type}" data-idevice-component-type="json" data-idevice-json-data="${escapeAttr(JSON.stringify(data))}"></div>`;

        it('recursively pre-renders nested LaTeX for trueorfalse', async () => {
            const html = buildIdevice('trueorfalse', {
                eXeGameInstructions: '<p>Intro \\(a\\)</p>',
                questionsGame: [{ question: '<p>\\(x^2\\)</p>', feedback: '<p>\\(y^2\\)</p>' }],
            });

            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.count).toBeGreaterThan(0);
            expect(result.html).toContain('exe-math-rendered');
            // Raw delimiters must be gone from the (now pre-rendered) attribute.
            expect(result.html).not.toContain('\\(x^2\\)');
        });

        it('recursively pre-renders nested LaTeX for adaptative-quiz', async () => {
            const html = buildIdevice('adaptative-quiz', {
                questions: [{ question: 'Solve \\(x^2\\)', options: [{ text: '\\(i\\)' }, { text: '1' }] }],
            });

            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
            expect(result.html).not.toContain('\\(x^2\\)');
        });

        it('does NOT pre-render JSON LaTeX for non-allowlisted iDevices', async () => {
            const html = buildIdevice('classify', {
                questions: [{ question: '<p>\\(x^2\\)</p>' }],
            });

            const result = await renderer.preRender(html);

            // Attribute left untouched (this iDevice transforms text at runtime → MathJax).
            expect(result.html).toBe(html);
            expect(result.html).not.toContain('exe-math-rendered');
        });

        it('recursively pre-renders nested LaTeX for form questions', async () => {
            const html = buildIdevice('form', {
                eXeFormInstructions: '<p>Intro \\(a\\)</p>',
                questionsData: [
                    {
                        baseText: '<p>Solve \\(x^2\\)</p>',
                        answers: [
                            [true, '\\(i\\)'],
                            [false, 'plain'],
                        ],
                        feedbackRight: '<p>Yes \\(y^2\\)</p>',
                        wrongAnswersValue: '\\(z\\)|other',
                    },
                ],
            });

            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
            expect(result.html).not.toContain('\\(x^2\\)');

            const decoded = decodeJsonAttr(result.html);
            expect(decoded.questionsData[0].baseText).toContain('exe-math-rendered');
            expect(decoded.questionsData[0].answers[0][1]).toContain('exe-math-rendered');
            // Dropdown distractors land in an <option value> → kept raw.
            expect(decoded.questionsData[0].wrongAnswersValue).toBe('\\(z\\)|other');
        });

        it('recursively pre-renders nested LaTeX for scrambled-list', async () => {
            const html = buildIdevice('scrambled-list', {
                instructions: '<p>Order: \\(a\\)</p>',
                options: ['\\(x^2\\)', '\\(y^2\\)', 'plain'],
            });

            const result = await renderer.preRender(html);

            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');
            expect(result.html).not.toContain('\\(x^2\\)');
        });

        it('pre-renders the rich text of casestudy and magnifier, but not what goes into an attribute', async () => {
            const caseStudy = {
                history: '<p>Story \\(a\\)</p>',
                textInfoDurationTextInput: 'Time \\(t\\)',
                activities: [
                    { activity: '<p>\\(x^2\\)</p>', feedback: '<p>\\(y^2\\)</p>', buttonCaption: 'See \\(z\\)' },
                ],
            };
            const magnifier = { textTextarea: '<p>Look \\(b\\)</p>', alt: 'Graph of \\(f\\)' };

            const study = decodeJsonAttr((await renderer.preRender(buildIdevice('casestudy', caseStudy))).html);
            const glass = decodeJsonAttr((await renderer.preRender(buildIdevice('magnifier', magnifier))).html);

            const [activity] = study.activities;
            for (const text of [study.history, activity.activity, activity.feedback, glass.textTextarea]) {
                expect(text).toContain('exe-math-rendered');
            }
            expect(study.textInfoDurationTextInput).toBe(caseStudy.textInfoDurationTextInput);
            expect(activity.buttonCaption).toBe(caseStudy.activities[0].buttonCaption);
            expect(glass.alt).toBe(magnifier.alt);
        });

        it.each([
            ['magnifier', { textTextarea: '\\(x\\)', alt: '5 $' }],
            ['casestudy', { history: '\\(x\\)', activities: [{ activity: '', feedback: '', buttonCaption: 'In $' }] }],
            ['form', { eXeFormInstructions: '\\(x\\)', msgs: { a: "$' $$ $&" } }],
        ])('keeps the "$" of the data of %s', async (type, data) => {
            const { html } = await renderer.preRender(buildIdevice(type, data) + '<p>End</p>');
            const [[formula], ...others] = Object.entries(data);
            const saved = decodeJsonAttr(html);
            expect(saved[formula]).toContain('exe-math-rendered');
            for (const [key, value] of others) expect(saved[key]).toEqual(value);
            expect(html).toEndWith('></div><p>End</p>');
        });

        it('does not pre-render scrambled-list buttonText (rendered in an input value)', async () => {
            const html = buildIdevice('scrambled-list', {
                options: ['\\(x^2\\)', 'plain'],
                buttonText: 'Check \\(k\\)',
            });

            const result = await renderer.preRender(html);

            // The option IS rendered...
            expect(result.html).toContain('exe-math-rendered');
            // ...but buttonText (used as an <input value>) stays raw.
            const decoded = decodeJsonAttr(result.html);
            expect(decoded.buttonText).toBe('Check \\(k\\)');
        });

        it('leaves trueorfalse JSON without LaTeX unchanged', async () => {
            const html = buildIdevice('trueorfalse', {
                eXeGameInstructions: '<p>No math here</p>',
                questionsGame: [{ question: '<p>Plain</p>' }],
            });

            const result = await renderer.preRender(html);

            expect(result.html).toBe(html);
            expect(result.count).toBe(0);
        });

        // Reverse of escapeHtmlAttribute (&amp; last) so we can read the JSON back.
        const decodeJsonAttr = (html: string): Record<string, any> => {
            const match = html.match(/data-idevice-json-data="([^"]*)"/);
            if (!match) throw new Error('No data-idevice-json-data attribute found');
            const json = match[1]
                .replace(/&gt;/g, '>')
                .replace(/&lt;/g, '<')
                .replace(/&quot;/g, '"')
                .replace(/&amp;/g, '&');
            return JSON.parse(json);
        };

        it('does not pre-render literal-compared fields like itinerary.codeAccess', async () => {
            const html = buildIdevice('adaptative-quiz', {
                questionsGame: [{ question: 'Solve \\(x^2\\)' }],
                itinerary: {
                    showCodeAccess: true,
                    codeAccess: '\\(secret\\)',
                    messageCodeAccess: 'Enter \\(k\\)',
                },
            });

            const result = await renderer.preRender(html);

            // Visible content (and the visible message field) is still rendered...
            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('exe-math-rendered');

            const decoded = decodeJsonAttr(result.html);
            // ...but the access code, compared verbatim at runtime, is left intact.
            expect(decoded.itinerary.codeAccess).toBe('\\(secret\\)');
            // The neighbouring visible field in the same object IS rendered.
            expect(decoded.itinerary.messageCodeAccess).toContain('exe-math-rendered');
        });
    });

    describe('inline line breaking (issue #2440)', () => {
        // MathJax 4 turns in-line line breaking on by default. With SVG output that is
        // one <svg> per break opportunity (every top-level `=`, `+`, `\mid`, `\,`) and
        // the pre-renderer keeps a single <svg>, so every formula was cut at its first
        // break point: `\( x = 3 = 4 = 5 \)` shipped as a lone `x`. Pre-rendered SVG
        // is static and cannot reflow, so the output jax has to emit one <svg>.
        const glyphsOf = (html: string): string =>
            [...html.matchAll(/data-c="([0-9A-F]+)"/g)].map(m => String.fromCodePoint(parseInt(m[1], 16))).join('');

        it('renders an inline formula with several relation operators as one complete SVG', async () => {
            const result = await renderer.preRender('<p>\\( x = 3 = 4 = 5 \\)</p>');

            expect(result.count).toBe(1);
            expect((result.html.match(/<svg\b/g) || []).length).toBe(1);
            expect(result.html).not.toContain('<mjx-break');
            expect(glyphsOf(result.html)).toBe('𝑥=3=4=5');
        });

        it('keeps the glyphs after every break opportunity of the issue examples', async () => {
            const cases: Array<[string, string]> = [
                ['\\(x^2 + y^2 = z^2\\)', '𝑥2+𝑦2=𝑧2'],
                ['\\(P(A \\mid B) = 1\\)', '𝑃(𝐴∣𝐵)=1'],
            ];
            for (const [latex, glyphs] of cases) {
                const result = await renderer.preRender(`<p>${latex}</p>`);
                expect((result.html.match(/<svg\b/g) || []).length).toBe(1);
                expect(glyphsOf(result.html)).toBe(glyphs);
            }
        });
    });
});
