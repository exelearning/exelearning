/**
 * ServerLatexPreRenderer Unit Tests
 */

import { describe, it, expect, beforeAll, afterEach, spyOn } from 'bun:test';
import { ServerLatexPreRenderer } from './ServerLatexPreRenderer';
import { decryptDataGame, encryptDataGame } from '../utils/dataGameCipher';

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

    describe('delimiters, environments and references', () => {
        const glyphsOf = (html: string): string =>
            [...html.matchAll(/data-c="([0-9A-F]+)"/g)].map(m => String.fromCodePoint(parseInt(m[1], 16))).join('');

        it('renders $$...$$ as a block formula without the dollar delimiters', async () => {
            const result = await renderer.preRender('<p>$$x^2$$</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('data-latex="$$x^2$$" data-display="block"');
            // The dollars are delimiters: only x and 2 are drawn.
            expect(glyphsOf(result.html)).toBe('𝑥2');
        });

        it('renders an empty $$$$ formula without throwing', async () => {
            const result = await renderer.preRender('<p>$$$$</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('data-latex="$$$$"');
            expect(glyphsOf(result.html)).toBe('');
        });

        it('renders a bare \\begin{...}\\end{...} environment as a block', async () => {
            const result = await renderer.preRender('<p>\\begin{matrix}a & b\\end{matrix}</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('data-latex="\\begin{matrix}a &amp; b\\end{matrix}" data-display="block"');
            expect(glyphsOf(result.html)).toBe('𝑎𝑏');
        });

        it('numbers equations first so that a later \\eqref resolves to its label', async () => {
            const html = '<p>See \\eqref{e1}.</p><p>\\begin{equation}\\label{e1}a=b\\end{equation}</p>';
            const result = await renderer.preRender(html);

            expect(result.count).toBe(2);
            expect(result.html).toContain('data-latex="\\eqref{e1}"');
            expect(result.html).toContain('data-latex="\\begin{equation}\\label{e1}a=b\\end{equation}"');
            // The reference precedes the equation in the HTML but still renders as "(1)",
            // not as an unresolved "(???)" marker.
            const refSpan = result.html.match(
                /<span class="exe-math-rendered" data-latex="\\eqref\{e1\}">[\s\S]*?<\/span>/,
            );
            expect(refSpan).not.toBeNull();
            expect(glyphsOf(refSpan![0])).toBe('(1)');
            expect(result.html.indexOf('\\eqref')).toBeLessThan(result.html.indexOf('\\begin{equation}'));
        });

        it('restarts equation numbering on every preRender call', async () => {
            const html = '<p>\\begin{equation}\\label{n1}x\\end{equation} \\ref{n1}</p>';
            const first = await renderer.preRender(html);
            const second = await renderer.preRender(html);

            expect(first.count).toBe(2);
            expect(second.count).toBe(2);
            // The reference resolves to "1" on both calls, never "2" on the second one.
            const refGlyphs = (html: string) =>
                glyphsOf(html.match(/<span class="exe-math-rendered" data-latex="\\ref\{n1\}">[\s\S]*?<\/span>/)![0]);
            expect(refGlyphs(first.html)).toBe('1');
            expect(refGlyphs(second.html)).toBe('1');
        });

        it('keeps the equation number and balanced SVG markup for numbered equations', async () => {
            const result = await renderer.preRender('<p>\\begin{equation}x\\end{equation}</p>');

            expect(result.count).toBe(1);
            expect((result.html.match(/<svg\b/g) || []).length).toBe((result.html.match(/<\/svg>/g) || []).length);
            expect(glyphsOf(result.html)).toBe('𝑥(1)');
        });

        it('keeps every row number and balanced SVG markup for a numbered align', async () => {
            const result = await renderer.preRender('<p>\\begin{align}a&=b\\\\c&=d\\end{align}</p>');

            expect(result.count).toBe(1);
            expect((result.html.match(/<svg\b/g) || []).length).toBe((result.html.match(/<\/svg>/g) || []).length);
            const glyphs = glyphsOf(result.html);
            expect(glyphs).toContain('(1)');
            expect(glyphs).toContain('(2)');
        });

        it('treats starred environments as plain block formulas', async () => {
            const result = await renderer.preRender('<p>\\begin{align*}a&=b\\end{align*}</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('data-display="block"');
            expect(glyphsOf(result.html)).toBe('𝑎=𝑏');
        });

        it('does not render delimiters that wrap formatting tags', async () => {
            const html = '<p>\\(<strong>x</strong>\\)</p>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(false);
            expect(result.count).toBe(0);
            expect(result.html).toBe(html);
        });

        it('keeps only the outer match when patterns overlap', async () => {
            const result = await renderer.preRender('<p>\\[\\begin{matrix}a\\end{matrix}\\]</p>');

            expect(result.count).toBe(1);
            expect((result.html.match(/exe-math-rendered/g) || []).length).toBe(1);
            expect(result.html).toContain('data-latex="\\[\\begin{matrix}a\\end{matrix}\\]"');
        });

        it('decodes numeric HTML entities inside the formula', async () => {
            const result = await renderer.preRender('<p>\\(a &#43; b &#x3D; c\\)</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('data-latex="\\(a + b = c\\)"');
            expect(glyphsOf(result.html)).toBe('𝑎+𝑏=𝑐');
        });

        it('leaves LaTeX inside <pre>, <script> and <style> untouched', async () => {
            const html = '<pre>\\(a\\)</pre><script>var s = "\\(b\\)";</script><style>/* \\(c\\) */</style>';
            const result = await renderer.preRender(html);

            expect(result.hasLatex).toBe(true);
            expect(result.count).toBe(0);
            expect(result.html).toBe(html);
        });

        it('resumes rendering after a skipped element is closed', async () => {
            const result = await renderer.preRender('<pre>\\(a\\)</pre><p>\\(b\\)</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('<pre>\\(a\\)</pre>');
            expect(result.html).toContain('data-latex="\\(b\\)"');
        });

        it('does not re-render LaTeX nested inside an existing exe-math-rendered span', async () => {
            const html = '<span class="exe-math-rendered" data-latex="x"><span>\\(x\\)</span></span><p>\\(y\\)</p>';
            const result = await renderer.preRender(html);

            expect(result.count).toBe(1);
            expect(result.html).toContain('<span>\\(x\\)</span>');
            expect(result.html).toContain('data-latex="\\(y\\)"');
        });
    });

    describe('invalid LaTeX', () => {
        it('renders malformed LaTeX as a MathJax error node instead of throwing', async () => {
            const result = await renderer.preRender('<p>\\(\\frac{1}\\)</p>');

            expect(result.count).toBe(1);
            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('<svg');
            expect(result.html).toContain('data-mml-node="merror"');
        });

        it('renders an undefined macro as its literal name', async () => {
            const result = await renderer.preRender('<p>\\(\\undefinedmacro\\)</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('data-latex="\\(\\undefinedmacro\\)"');
            expect(result.html).toContain('<svg');
        });
    });

    describe('render failures', () => {
        type Internals = {
            htmlDoc: { convertPromise: (math: string, options: object) => Promise<unknown> };
            adaptor: { innerHTML: (node: unknown) => string };
        };
        const internals = () => renderer as unknown as Internals;
        const restorers: Array<() => void> = [];

        afterEach(() => {
            while (restorers.length > 0) restorers.pop()!();
        });

        const failConvert = (predicate: (call: number) => boolean) => {
            const doc = internals().htmlDoc;
            const original = doc.convertPromise.bind(doc);
            let call = 0;
            const spy = spyOn(doc, 'convertPromise').mockImplementation((math: string, options: object) => {
                call++;
                if (predicate(call)) return Promise.reject(new Error('boom'));
                return original(math, options);
            });
            restorers.push(() => spy.mockRestore());
            return spy;
        };

        const silence = (method: 'warn' | 'error') => {
            const spy = spyOn(console, method).mockImplementation(() => {});
            restorers.push(() => spy.mockRestore());
            return spy;
        };

        it('keeps the original LaTeX and logs when a plain formula fails to render', async () => {
            failConvert(() => true);
            const warn = silence('warn');
            const error = silence('error');

            const html = '<p>\\(x^2\\)</p>';
            const result = await renderer.preRender(html);

            expect(result.html).toBe(html);
            expect(result.hasLatex).toBe(true);
            expect(result.latexRendered).toBe(false);
            expect(result.count).toBe(0);
            expect(error).toHaveBeenCalledWith('[ServerLatexPreRenderer] Render error:', expect.any(Error));
            expect(warn).toHaveBeenCalledWith(
                '[ServerLatexPreRenderer] Failed to render:',
                '\\(x^2\\)',
                expect.any(Error),
            );
        });

        it('keeps the original LaTeX when a numbered equation fails to render', async () => {
            failConvert(() => true);
            const warn = silence('warn');
            silence('error');

            const html = '<p>\\begin{equation}a\\end{equation}</p>';
            const result = await renderer.preRender(html);

            expect(result.html).toBe(html);
            expect(result.count).toBe(0);
            expect(warn).toHaveBeenCalledWith(
                '[ServerLatexPreRenderer] Failed to render equation:',
                '\\begin{equation}a\\end{equation}',
                expect.any(Error),
            );
        });

        it('keeps the original LaTeX when a reference fails to render', async () => {
            failConvert(() => true);
            const warn = silence('warn');
            silence('error');

            const html = '<p>See \\ref{a}</p>';
            const result = await renderer.preRender(html);

            expect(result.html).toBe(html);
            expect(result.count).toBe(0);
            expect(warn).toHaveBeenCalledWith(
                '[ServerLatexPreRenderer] Failed to render reference:',
                '\\ref{a}',
                expect.any(Error),
            );
        });

        it('renders the remaining formulas when one of them fails', async () => {
            // Each formula calls convertPromise twice (SVG, then MathML): fail the first SVG only.
            failConvert(call => call === 1);
            silence('warn');
            silence('error');

            const result = await renderer.preRender('<p>\\(a\\) and \\(b\\)</p>');

            expect(result.count).toBe(1);
            expect(result.latexRendered).toBe(true);
            expect(result.html).toContain('<p>\\(a\\) and <span class="exe-math-rendered" data-latex="\\(b\\)">');
        });

        it('still emits the SVG when the MathML conversion fails', async () => {
            failConvert(call => call === 2);
            const error = silence('error');

            const result = await renderer.preRender('<p>\\(x\\)</p>');

            expect(result.count).toBe(1);
            expect(result.html).toContain('<svg');
            expect(result.html).not.toContain('<math');
            expect(error).not.toHaveBeenCalled();
        });

        it('appends the MathML after the SVG when the assistive markup contains it', async () => {
            const adaptor = internals().adaptor;
            const spy = spyOn(adaptor, 'innerHTML').mockReturnValue(
                '<mjx-assistive-mml><math display="inline"><mi>x</mi></math></mjx-assistive-mml>',
            );
            restorers.push(() => spy.mockRestore());

            const result = await renderer.preRender('<p>\\(x\\)</p>');

            expect(result.count).toBe(1);
            expect(result.html).toMatch(/<\/svg><math display="inline"><mi>x<\/mi><\/math><\/span>/);
        });
    });

    describe('input guards and malformed payloads', () => {
        it('returns empty input unchanged from preRender', async () => {
            const result = await renderer.preRender('');

            expect(result).toEqual({ html: '', hasLatex: false, latexRendered: false, count: 0 });
        });

        it('returns non-string input unchanged from preRenderDataGameLatex', async () => {
            expect(await renderer.preRenderDataGameLatex('')).toEqual({ html: '', count: 0 });
            const notAString = 42 as unknown as string;
            expect(await renderer.preRenderDataGameLatex(notAString)).toEqual({ html: notAString, count: 0 });
        });

        it('skips an empty DataGame div', async () => {
            const html = '<div class="quext-DataGame">   </div><p>\\(x\\)</p>';
            const result = await renderer.preRenderDataGameLatex(html);

            expect(result).toEqual({ html, count: 0 });
        });

        it('warns and keeps a DataGame whose decrypted payload is not JSON', async () => {
            const warn = spyOn(console, 'warn').mockImplementation(() => {});
            try {
                const html = `<div class="quext-DataGame">${encryptDataGame('not json \\(x\\)')}</div>`;
                const result = await renderer.preRenderDataGameLatex(html);

                expect(result).toEqual({ html, count: 0 });
                expect(warn).toHaveBeenCalledWith(
                    '[ServerLatexPreRenderer] Failed to process DataGame:',
                    expect.any(Error),
                );
            } finally {
                warn.mockRestore();
            }
        });

        it('pre-renders LaTeX in a DataGame round trip and keeps non-string values', async () => {
            const data = { question: '\\(x\\)', score: 3, done: false, extra: null, list: ['\\(y\\)', 1] };
            const html = `<div class="quext-DataGame js-hidden">${encryptDataGame(JSON.stringify(data))}</div>`;

            const result = await renderer.preRenderDataGameLatex(html);
            const encrypted = result.html.match(/<div class="quext-DataGame js-hidden">([\s\S]*?)<\/div>/)![1];
            const decoded = JSON.parse(decryptDataGame(encrypted));

            expect(result.count).toBe(1);
            expect(decoded.question).toContain('exe-math-rendered');
            expect(decoded.list[0]).toContain('exe-math-rendered');
            expect(decoded.list[1]).toBe(1);
            expect(decoded.score).toBe(3);
            expect(decoded.done).toBe(false);
            expect(decoded.extra).toBeNull();
        });

        it('warns and keeps a json-data attribute that is not valid JSON', async () => {
            const warn = spyOn(console, 'warn').mockImplementation(() => {});
            try {
                const html = '<div data-idevice-type="trueorfalse" data-idevice-json-data="{not json \\(x\\)"></div>';
                const result = await renderer.preRender(html);

                expect(result.html).toBe(html);
                expect(result.count).toBe(0);
                expect(warn).toHaveBeenCalledWith(
                    '[ServerLatexPreRenderer] Failed to process JSON data attribute:',
                    expect.any(Error),
                );
            } finally {
                warn.mockRestore();
            }
        });

        it('leaves a json-data attribute unchanged when its LaTeX sits only in non-renderable keys', async () => {
            const json = JSON.stringify({ codeAccess: '\\(k\\)' }).replace(/"/g, '&quot;');
            const html = `<div data-idevice-type="adaptative-quiz" data-idevice-json-data="${json}"></div>`;

            const result = await renderer.preRender(html);

            expect(result.html).toBe(html);
            expect(result.count).toBe(0);
        });
    });
});
