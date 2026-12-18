/**
 * ServerLatexPreRenderer Unit Tests
 */

import { describe, it, expect, beforeAll } from 'bun:test';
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

        it('leaves a formula with a formatting tag as an example of LaTeX code', async () => {
            const html = '<p>Example: \\( x = <em class="x">variable</em> \\) vs \\( x = 5 \\)</p>';
            const result = await renderer.preRender(html);

            expect(result.count).toBe(1);
            expect(result.html).toContain('\\( x = <em class="x">variable</em> \\)');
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

        it('renders the formula after a tag whose attribute holds an opening delimiter', async () => {
            // The "\(" of the title used to pair with the "\)" of the formula
            // and take it out with the skipped match.
            const html = String.raw`<p><a href="#" title="\(">link</a> then \(x+1\)</p>`;
            const result = await renderer.preRender(html);

            expect(result.count).toBe(1);
            expect(result.html).toContain(String.raw`title="\("`);
            expect(result.html).toContain(String.raw`data-latex="\(x+1\)"`);
        });

        it('leaves TikZ code whole, a scope inside it included', async () => {
            const circuit = String.raw`\begin{circuitikz}\begin{scope}\draw (0,0) to[R] (2,0);\end{scope}\end{circuitikz}`;

            const result = await renderer.preRender(String.raw`<p>\(x\) and ${circuit}</p>`);

            expect(result.count).toBe(1);
            expect(result.html).toContain(circuit);
        });

        it('takes a \\begin in code or an attribute for a mention, not for TikZ code', async () => {
            // Each of these used to leave every later formula of the page unrendered.
            const html =
                String.raw`<code>\begin{circuitikz}</code><p>\(a\)</p>` +
                String.raw`<p><a href="#" title="\begin{tikzpicture}">link</a> then \(b\)</p>` +
                String.raw`<p>Write <code>\begin{tikzpicture}</code>, then \(c\), then <code>\end{tikzpicture}</code>.</p>`;

            const result = await renderer.preRender(html);

            expect(result.count).toBe(3);
            for (const name of ['a', 'b', 'c']) {
                expect(result.html).toContain(String.raw`data-latex="\(${name}\)"`);
            }
        });

        it('takes a \\begin that is never closed for a mention, not for TikZ code', async () => {
            const html = String.raw`<p>Write \begin{tikzpicture} to start a drawing.</p><p>\(x\)</p>`;

            const result = await renderer.preRender(html);

            expect(result.count).toBe(1);
            expect(result.html).toContain(String.raw`data-latex="\(x\)"`);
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

        it('leaves the circuits of electrical-circuits to TikZJax, as the browser does', async () => {
            const tikz = String.raw`\begin{circuitikz}\begin{scope}[shift={(1,0)}]\draw (0,0) to[R] (2,0);\end{scope}\end{circuitikz}`;
            const data = { questionsGame: [{ quextion: String.raw`Is \(R_1<R_2\)?`, tikzCode: tikz }] };
            const cls = 'electrical-circuits-DataGame js-hidden';
            const html = `<div class="${cls}">${encryptDataGame(JSON.stringify(data))}</div>`;

            const result = await renderer.preRenderDataGameLatex(html);
            const inner = result.html.match(new RegExp(`<div class="${cls}">([\\s\\S]*?)</div>`))![1];
            const [question] = JSON.parse(decryptDataGame(inner)).questionsGame;

            expect(question.quextion).toContain('exe-math-rendered');
            expect(question.tikzCode).toBe(tikz);
        });

        it('takes a \\begin in code in an HTML field of a game for a mention, not for TikZ code', async () => {
            const data = { questionsGame: [{ quextion: String.raw`<code>\begin{circuitikz}</code> then \(x\)` }] };
            const cls = 'quick-questions-DataGame js-hidden';
            const html = `<div class="${cls}">${encryptDataGame(JSON.stringify(data))}</div>`;

            const result = await renderer.preRenderDataGameLatex(html);
            const inner = result.html.match(new RegExp(`<div class="${cls}">([\\s\\S]*?)</div>`))![1];
            const [question] = JSON.parse(decryptDataGame(inner)).questionsGame;

            expect(question.quextion).toContain(String.raw`data-latex="\(x\)"`);
        });

        describe('JSON written as text (trivial)', () => {
            const asText = (json: string) => json.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const fromText = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
            // As trivial's edition stores it, and as its game reads it back.
            const withSolution = (q: string, solution: string) => ({
                q,
                s: btoa(encodeURIComponent(String(q.length) + solution)),
            });
            const solutionOf = (q: { q: string; s: string }) => unescape(atob(q.s)).slice(String(q.q.length).length);
            const dataGameOf = (html: string) =>
                html.match(/<div class="trivial-DataGame js-hidden">([\s\S]*?)<\/div>/)![1];

            it('pre-renders its questions and keeps their solutions', async () => {
                const game = {
                    typeGame: 'Trivial',
                    temas: [
                        [
                            { ...withSolution(String.raw`Is \(a<b\) & true?`, 'B'), o: [String.raw`\(x\)`, 'No'] },
                            withSolution('Plain', 'A'),
                        ],
                    ],
                };
                const html = `<div class="trivial-DataGame js-hidden">${asText(JSON.stringify(game))}</div>`;

                const result = await renderer.preRenderDataGameLatex(html);

                expect(result.count).toBe(1);
                const stored = dataGameOf(result.html);
                // Still text: no markup the page would read as elements.
                expect(stored).not.toContain('<');
                const [question, plain] = JSON.parse(fromText(stored)).temas[0];
                expect(question.q).toContain('exe-math-rendered');
                expect(question.q).toContain(' & true?');
                expect(question.o[0]).toContain('exe-math-rendered');
                // The rendered question is longer, so its solution was stored again.
                expect(String(question.q.length).length).toBeGreaterThan(2);
                expect(solutionOf(question)).toBe('B');
                expect(plain).toEqual(game.temas[0][1]);
            });

            it('leaves alone a DataGame whose markup the page reads as elements', async () => {
                const html = String.raw`<div class="mapa-DataGame js-hidden">{"title":"<b>\(x\)</b>"}</div>`;

                const result = await renderer.preRenderDataGameLatex(html);

                expect(result.count).toBe(0);
                expect(result.html).toBe(html);
            });

            it('is left to this pass by preRender, which renders the rest of the page', async () => {
                const dataGame = String.raw`<div class="trivial-DataGame js-hidden">{"q":"Is \(a&lt;b\)?"}</div>`;

                const result = await renderer.preRender(String.raw`${dataGame}<p>\(y\)</p>`);

                expect(result.html).toContain(dataGame);
                expect(result.count).toBe(1);
            });

            it('keeps its dollars through both passes, as the browser does', async () => {
                // "$$", "$&", "$'" and "$`" are replacement patterns of String.replace.
                const tail = "costs $$5, a $& b, it's $' here, before $` after";
                const game = { typeGame: 'Trivial', temas: [[withSolution(String.raw`\(x\) ${tail}`, 'A')]] };
                const html = String.raw`<p>\(y\)</p><div class="trivial-DataGame js-hidden">${asText(JSON.stringify(game))}</div>`;

                const first = await renderer.preRenderDataGameLatex(html);
                const result = await renderer.preRender(first.html);

                expect(result.count).toBe(1);
                expect(dataGameOf(result.html)).toBe(dataGameOf(first.html));
                const [question] = JSON.parse(fromText(dataGameOf(result.html))).temas[0];
                expect(question.q).toContain(tail);
                expect(solutionOf(question)).toBe('A');
            });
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

        it('writes the "$" patterns of the JSON back as text', async () => {
            const feedback = "It costs $$ here; $& and $' are text too, as is $`";
            const html = buildIdevice('trueorfalse', {
                questionsGame: [{ question: String.raw`<p>\(x^2\) costs \(5\$\)</p>`, feedback }],
            });

            const result = await renderer.preRender(html);

            const [question] = decodeJsonAttr(result.html).questionsGame;
            expect(question.feedback).toBe(feedback);
            expect(question.question).toContain(String.raw`data-latex="\(5\$\)"`);
        });

        it('takes a \\begin in code in an HTML field for a mention, not for TikZ code', async () => {
            const html = buildIdevice('trueorfalse', {
                questionsGame: [{ question: String.raw`<code>\begin{circuitikz}</code> then \(x\)` }],
            });

            const result = await renderer.preRender(html);

            expect(decodeJsonAttr(result.html).questionsGame[0].question).toContain(String.raw`data-latex="\(x\)"`);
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

        it('keeps the comparisons of a form answer, which is plain text, and of its question', async () => {
            const html = buildIdevice('form', {
                questionsData: [
                    {
                        baseText: '<p>When is \\(a < b \\land b > 0\\) true?</p>',
                        answers: [
                            [true, '\\(a<b \\land b>0\\)'],
                            [false, 'Never'],
                        ],
                    },
                ],
            });
            // The characters MathJax drew, read from the SVG.
            const glyphsOf = (rendered: string): string =>
                [...rendered.matchAll(/data-c="([0-9A-F]+)"/g)]
                    .map(m => String.fromCodePoint(Number.parseInt(m[1], 16)))
                    .join('');

            const result = await renderer.preRender(html);

            // Read as HTML, "<b \land b>" and "< b \land b >" were removed as tags.
            const decoded = decodeJsonAttr(result.html);
            expect(glyphsOf(decoded.questionsData[0].baseText)).toBe('𝑎<𝑏∧𝑏>0');
            expect(glyphsOf(decoded.questionsData[0].answers[0][1])).toBe('𝑎<𝑏∧𝑏>0');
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

        const glyphsOf = (rendered: string): string =>
            [...rendered.matchAll(/data-c="([0-9A-F]+)"/g)]
                .map(m => String.fromCodePoint(Number.parseInt(m[1], 16)))
                .join('');

        it('renders comparisons resembling tags after literal text without changing the surrounding text', async () => {
            const prefix = 'Literal &lt; and unfinished < before ';
            const suffix = ' after <b> and &#60;';
            const answer = `${prefix}\\(x<y>z\\) and \\(a<b>c\\)${suffix}`;
            const data = {
                questionsData: [
                    {
                        answers: [
                            [true, answer],
                            [false, '<y> &lt; no formula'],
                        ],
                    },
                ],
            };

            const result = await renderer.preRender(buildIdevice('form', data));
            const decoded = decodeJsonAttr(result.html);
            const rendered = decoded.questionsData[0].answers[0][1];

            expect(glyphsOf(rendered)).toBe('𝑥<𝑦>𝑧𝑎<𝑏>𝑐');
            expect(rendered).not.toContain('data-mml-node="merror"');
            expect(rendered.startsWith(prefix)).toBe(true);
            expect(rendered.endsWith(suffix)).toBe(true);
            expect(rendered).toContain('data-latex="\\(x&lt;y&gt;z\\)"');
            expect(rendered).toContain('data-latex="\\(a&lt;b&gt;c\\)"');
            expect(decoded.questionsData[0].answers[0][0]).toBe(true);
            expect(decoded.questionsData[0].answers[1]).toEqual([false, '<y> &lt; no formula']);
            expect(data.questionsData[0].answers[0][1]).toBe(answer);
        });

        it('keeps literal entities inside plain TeX and matrix ampersands intact', async () => {
            const literal = String.raw`\(\text{\&lt; \&amp;}\)`;
            const matrix = String.raw`\[\begin{pmatrix}a&b\\c&d\end{pmatrix}\]`;
            const result = await renderer.preRender(
                buildIdevice('form', {
                    questionsData: [
                        {
                            answers: [
                                [true, literal],
                                [false, matrix],
                            ],
                        },
                    ],
                }),
            );
            const decoded = decodeJsonAttr(result.html);
            const [entityAnswer, matrixAnswer] = decoded.questionsData[0].answers;

            expect(entityAnswer[1]).toContain(`data-latex="${escapeAttr(literal)}"`);
            expect(glyphsOf(entityAnswer[1])).toBe('&lt; &amp;');
            expect(entityAnswer[1]).not.toContain('data-mml-node="merror"');
            expect(matrixAnswer[1]).toContain(`data-latex="${escapeAttr(matrix)}"`);
            expect(glyphsOf(matrixAnswer[1])).toBe('(𝑎𝑏𝑐𝑑)');
            expect(matrixAnswer[1]).not.toContain('data-mml-node="merror"');
        });

        it('handles answer tuples represented as objects by the export URL transformation', async () => {
            const result = await renderer.preRender(
                buildIdevice('form', {
                    questionsData: [{ answers: [{ 0: true, 1: String.raw`\(x<y>z\)` }] }],
                }),
            );
            const answer = decodeJsonAttr(result.html).questionsData[0].answers[0];

            expect(glyphsOf(answer[1])).toBe('𝑥<𝑦>𝑧');
            expect(answer[0]).toBe(true);
            expect(Array.isArray(answer)).toBe(false);
        });

        it('keeps HTML field handling and literal-compared fields outside the Form answer path', async () => {
            const htmlFormula = String.raw`\(x+<span class="variable">y</span>\)`;
            const data = {
                questionsData: [
                    {
                        baseText: `<p>${htmlFormula}</p>`,
                        feedbackRight: `<p>${htmlFormula}</p>`,
                        answers: [[true, String.raw`\(x<y>z\)`]],
                        wrongAnswersValue: String.raw`\(x<y>z\)|other`,
                    },
                ],
                itinerary: { codeAccess: String.raw`\(x<y>z\)` },
                buttonText: String.raw`\(x<y>z\)`,
            };
            const decoded = decodeJsonAttr((await renderer.preRender(buildIdevice('form', data))).html);

            expect(glyphsOf(decoded.questionsData[0].baseText)).toBe('𝑥+𝑦');
            expect(glyphsOf(decoded.questionsData[0].feedbackRight)).toBe('𝑥+𝑦');
            expect(decoded.questionsData[0].wrongAnswersValue).toBe(data.questionsData[0].wrongAnswersValue);
            expect(decoded.itinerary).toEqual(data.itinerary);
            expect(decoded.buttonText).toBe(data.buttonText);

            // The same array shape in another iDevice retains its existing HTML contract.
            const otherResult = await renderer.preRender(
                buildIdevice('trueorfalse', {
                    questionsData: [{ answers: [[true, htmlFormula]] }],
                }),
            );
            const other = decodeJsonAttr(otherResult.html);
            expect(glyphsOf(other.questionsData[0].answers[0][1])).toBe('𝑥+𝑦');
        });

        it('preserves rendered options on repeat passes while rendering a newly appended formula', async () => {
            const first = await renderer.preRender(
                buildIdevice('form', {
                    questionsData: [{ answers: [[true, String.raw`\(x<y>z\)`]] }],
                }),
            );
            const original = decodeJsonAttr(first.html).questionsData[0].answers[0][1];
            const repeated = await renderer.preRender(first.html);
            expect(decodeJsonAttr(repeated.html).questionsData[0].answers[0][1]).toBe(original);

            const prefix = `${original} and unfinished < before `;
            const mixed = await renderer.preRender(
                buildIdevice('form', {
                    questionsData: [{ answers: [[true, prefix + String.raw`\(a<b>c\)`]] }],
                }),
            );
            const answer = decodeJsonAttr(mixed.html).questionsData[0].answers[0][1];
            expect(answer.startsWith(prefix)).toBe(true);
            expect((answer.match(/class="exe-math-rendered"/g) || []).length).toBe(2);
            expect(glyphsOf(answer)).toBe('𝑥<𝑦>𝑧𝑎<𝑏>𝑐');
        });

        it('keeps equation numbering and forward references within a plain option', async () => {
            const answer = String.raw`See \eqref{plain-comparison}. \begin{equation}x<y>z\label{plain-comparison}\end{equation}`;
            const result = await renderer.preRender(
                buildIdevice('form', {
                    questionsData: [{ answers: [[true, answer]] }],
                }),
            );
            const rendered = decodeJsonAttr(result.html).questionsData[0].answers[0][1];

            expect((rendered.match(/class="exe-math-rendered"/g) || []).length).toBe(2);
            expect(glyphsOf(rendered)).toContain('(1)');
            expect(glyphsOf(rendered)).toContain('𝑥<𝑦>𝑧');
            expect(rendered).not.toContain('data-mml-node="merror"');
            expect(rendered).not.toContain('???');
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
