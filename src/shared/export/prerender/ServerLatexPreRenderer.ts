/**
 * ServerLatexPreRenderer
 *
 * Pre-renders LaTeX expressions to SVG+MathML using MathJax's Node.js API.
 * This allows CLI exports to include pre-rendered math without bundling MathJax (~1MB).
 *
 * Output format:
 * <span class="exe-math-rendered" data-latex="\frac{1}{2}" data-display="inline|block">
 *   <svg>...</svg>
 *   <math>...</math>
 * </span>
 *
 * Based on the browser-side LatexPreRenderer.js, adapted for Node.js using
 * MathJax's liteAdaptor (no DOM required).
 */

import { mathjax } from '@mathjax/src/js/mathjax.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import type { LatexPreRenderResult, ServerLatexPreRendererInterface } from './interfaces';
import { TEX_PACKAGES } from './mathjax-packages';
import { decryptDataGame, encryptDataGame } from '../utils/dataGameCipher';

// LaTeX detection patterns (for hasLatex quick check)
const HAS_LATEX_PATTERN = /\\\(|\\\[|\$\$|\\begin\{|\\(?:eq)?ref\{/;

// Patterns for matching LaTeX in HTML (may contain <br>, &nbsp;, etc.)
const LATEX_PATTERNS: Array<{ regex: RegExp; display: 'inline' | 'block' }> = [
    // Display: \[...\] (may span multiple lines with <br>)
    { regex: /\\\[[\s\S]*?\\\]/g, display: 'block' },
    // Display: $$...$$ (may span multiple lines with <br>)
    { regex: /\$\$([\s\S]*?)\$\$/g, display: 'block' },
    // Block: \begin{...}...\end{...} (may span multiple lines with <br>)
    // Exclude TikZ/circuitikz environments (handled by TikZJax, not MathJax),
    // as LatexPreRenderer.js does: electrical-circuits keeps its circuits in them.
    { regex: /\\begin\{(?!(?:tikzpicture|circuitikz)\})[^}]+\}[\s\S]*?\\end\{[^}]+\}/g, display: 'block' },
    // Inline: \(...\) (typically single line but support multi)
    { regex: /\\\([\s\S]*?\\\)/g, display: 'inline' },
    // Bare \ref{...} and \eqref{...} - used in text mode to reference equations
    { regex: /\\(?:eq)?ref\{[^}]+\}/g, display: 'inline' },
];

// TikZ code, which TikZJax draws, not MathJax. Nothing inside it is a formula,
// not even an environment such as a circuit's \begin{scope}. Only a closed block
// counts: a \begin that is never closed is a mention, not code TikZJax could draw.
// Mirrors TIKZ_BLOCK in LatexPreRenderer.js.
const TIKZ_BLOCK = /\\begin\{(tikzpicture|circuitikz)\}[\s\S]*?\\end\{\1\}/g;

interface TextRange {
    start: number;
    end: number;
}

/**
 * The TikZ code of a text, where no formula is searched. In HTML, a \begin
 * inside an attribute or an element whose content is skipped, such as code,
 * opens no block: it is a mention, and the search goes on from its next character.
 */
function findTikzRanges(text: string, html = true): TextRange[] {
    const ranges: TextRange[] = [];
    TIKZ_BLOCK.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TIKZ_BLOCK.exec(text)) !== null) {
        if (html && shouldSkipPosition(text, match.index)) {
            TIKZ_BLOCK.lastIndex = match.index + 1;
            continue;
        }
        ranges.push({ start: match.index, end: match.index + match[0].length });
    }
    return ranges;
}

function overlapsRanges(ranges: TextRange[], start: number, end: number): boolean {
    return ranges.some(range => start < range.end && end > range.start);
}

// Patterns for numbered equation environments (define labels, must be processed first)
const NUMBERED_EQUATION_ENVS = new Set(['equation', 'align', 'gather', 'multline', 'flalign', 'alignat', 'eqnarray']);

// Tags that should skip LaTeX processing
const SKIP_CONTENT_TAGS = new Set(['script', 'style', 'code', 'pre', 'textarea', 'noscript']);

// JSON iDevices whose LaTeX lives in NESTED fields (questions/answers/feedback)
// and must be pre-rendered recursively inside data-idevice-json-data. Mirrors
// RECURSIVE_JSON_LATEX_IDEVICES in public/app/common/LatexPreRenderer.js.
const RECURSIVE_JSON_LATEX_IDEVICES = new Set(['trueorfalse', 'adaptative-quiz', 'scrambled-list', 'form']);

// JSON keys whose values are compared/used verbatim at runtime, or rendered in a
// context that cannot show an SVG (access codes, identifiers, button labels placed
// in an <input value="">). These must never be turned into pre-rendered <span>
// markup -- even if they contain LaTeX-like delimiters. Otherwise the substituted
// SVG would change the literal (e.g. adaptative-quiz enterCodeAccess() matches
// itinerary.codeAccess), appear as raw markup (scrambled-list buttonText), or
// corrupt an <option value=""> while breaking the value/answer comparison
// (form dropdown wrongAnswersValue).
// Mirrors NON_RENDERABLE_JSON_KEYS in public/app/common/LatexPreRenderer.js.
const NON_RENDERABLE_JSON_KEYS = new Set(['codeAccess', 'buttonText', 'wrongAnswersValue']);

// The markup inside a formula: a comment or a well-formed tag, as
// protectImportedLatex reads it in public/app/common/common_edition.js. Any other
// "<" is a comparison, even with a ">" after it, as in "a<b \land b>0" or
// "a < b \land b > 0": plain-text fields, such as form answers, keep it raw.
// Mirrors FORMULA_MARKUP in public/app/common/LatexPreRenderer.js.
const FORMULA_MARKUP =
    /<!--[\s\S]*?-->|<\/?[A-Za-z][\w:-]*(?:\s+[A-Za-z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/g;

// A game's DataGame div and its content: encrypted JSON, or JSON written as
// text (trivial). Mirrors DATA_GAME_DIV in public/app/common/LatexPreRenderer.js.
const DATA_GAME_DIV = /(<div\b[^>]*\bclass="[^"]*DataGame[^"]*"[^>]*>)([\s\S]*?)(<\/div>)/gi;

// Entities a page may write in a DataGame written as text.
const GAME_TEXT_ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: '\u00a0',
};

/**
 * The text of a DataGame written as text, as the game reads it with .text().
 */
function decodeGameText(text: string): string {
    return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (entity, dec, hex, name) => {
        const code = dec ? Number(dec) : hex ? Number.parseInt(hex, 16) : null;
        if (code !== null) return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
        return GAME_TEXT_ENTITIES[name] ?? entity;
    });
}

/**
 * Write JSON as the text of a DataGame, as trivial does.
 */
function escapeGameText(json: string): string {
    return json.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * The JSON of a DataGame: encrypted, or written as text (trivial). null when
 * it cannot be read.
 */
function readGameData(content: string): { json: string; plain: boolean } | null {
    // Encrypted JSON is escape()d, so it never starts with "{".
    if (!content.startsWith('{')) return { json: decryptDataGame(content), plain: false };
    // Markup in it is read by the page, not as text: leave it alone.
    if (content.includes('<')) return null;
    return { json: decodeGameText(content), plain: true };
}

interface TrivialQuestion {
    q?: unknown;
    s?: unknown;
}

/**
 * Keep trivial's solutions after its questions are pre-rendered. Each question
 * stores its solution in "s" after the number of digits of the question's
 * length, so a longer question needs that prefix again.
 * Mirrors keepTrivialSolutions in public/app/common/LatexPreRenderer.js.
 */
function keepTrivialSolutions(original: unknown, processed: unknown): void {
    const game = original as { typeGame?: unknown; temas?: unknown };
    if (game?.typeGame !== 'Trivial' || !Array.isArray(game.temas)) return;
    const processedTemas = (processed as { temas?: unknown })?.temas;
    game.temas.forEach((tema: unknown, z: number) => {
        if (!Array.isArray(tema)) return;
        tema.forEach((question: TrivialQuestion, i: number) => {
            const target = (
                Array.isArray(processedTemas) && Array.isArray(processedTemas[z]) ? processedTemas[z][i] : undefined
            ) as TrivialQuestion | undefined;
            if (!question || !target || typeof question.q !== 'string' || typeof question.s !== 'string') return;
            if (typeof target.q !== 'string' || target.q === question.q) return;
            try {
                // "s" is btoa(encodeURIComponent(length + solution)): the
                // length is digits, which encodeURIComponent leaves as they are.
                const encodedSolution = atob(question.s).slice(String(question.q.length).length);
                target.s = btoa(String(target.q.length) + encodedSolution);
            } catch {
                // An "s" that is not base64 is kept as it was.
            }
        });
    });
}

/**
 * Clean LaTeX string by removing HTML tags and decoding entities
 */
function cleanLatexFromHtml(latexWithHtml: string): string {
    // Remove <br> tags - replace with newlines
    let clean = latexWithHtml.replace(/<br\s*\/?>/gi, '\n');
    // Remove the other markup, before decoding entities
    clean = clean.replace(FORMULA_MARKUP, '');
    // Decode common HTML entities
    clean = clean
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number.parseInt(code, 10)))
        .replace(/&#x([a-fA-F0-9]+);/g, (_, code) => String.fromCharCode(Number.parseInt(code, 16)));
    return clean;
}

/**
 * Clean LaTeX string by removing delimiters
 */
function cleanLatexDelimiters(latex: string): string {
    if (latex.startsWith('\\(') && latex.endsWith('\\)')) {
        return latex.slice(2, -2);
    }
    if (latex.startsWith('\\[') && latex.endsWith('\\]')) {
        return latex.slice(2, -2);
    }
    if (latex.startsWith('$$') && latex.endsWith('$$')) {
        return latex.slice(2, -2);
    }
    if (latex.startsWith('$') && latex.endsWith('$')) {
        return latex.slice(1, -1);
    }
    return latex;
}

/**
 * Escape HTML special characters for use in attributes
 */
function escapeHtmlAttribute(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Decode an HTML attribute value escaped by escapeHtmlAttribute (and the
 * browser's setAttribute). Reverses the entity replacements; &amp; is decoded
 * last so sequences like &amp;lt; round-trip correctly.
 */
function decodeHtmlAttribute(text: string): string {
    return text
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');
}

/**
 * Check if a position in HTML is inside an attribute value or skip element
 */
function shouldSkipPosition(html: string, position: number): boolean {
    let inTag = false;
    let inAttrValue = false;
    let attrQuoteChar: string | null = null;
    const skipElementStack: string[] = [];
    let renderedSpanDepth = 0;

    for (let i = 0; i < position; i++) {
        const char = html[i];

        if (!inTag && char === '<') {
            inTag = true;
            inAttrValue = false;
            attrQuoteChar = null;

            let j = i + 1;
            let isClosing = false;
            if (html[j] === '/') {
                isClosing = true;
                j++;
            }

            let tagName = '';
            while (j < html.length && /[a-zA-Z0-9]/.test(html[j])) {
                tagName += html[j].toLowerCase();
                j++;
            }

            if (tagName && SKIP_CONTENT_TAGS.has(tagName)) {
                if (isClosing) {
                    if (skipElementStack.length > 0 && skipElementStack[skipElementStack.length - 1] === tagName) {
                        skipElementStack.pop();
                    }
                } else {
                    skipElementStack.push(tagName);
                }
            }

            // Skip content inside already pre-rendered wrappers so we don't double-process
            if (tagName === 'span') {
                if (isClosing) {
                    if (renderedSpanDepth > 0) {
                        renderedSpanDepth--;
                    }
                } else {
                    const tagEnd = html.indexOf('>', i);
                    if (tagEnd !== -1) {
                        const tagContent = html.substring(i, tagEnd + 1);
                        if (/class\s*=\s*["'][^"']*\bexe-math-rendered\b[^"']*["']/i.test(tagContent)) {
                            renderedSpanDepth++;
                        }
                    }
                }
            }
        } else if (inTag && !inAttrValue && char === '>') {
            inTag = false;
        } else if (inTag && !inAttrValue && char === '=' && i + 1 < html.length) {
            const nextChar = html[i + 1];
            if (nextChar === '"' || nextChar === "'") {
                inAttrValue = true;
                attrQuoteChar = nextChar;
                i++;
            }
        } else if (inAttrValue && char === attrQuoteChar) {
            inAttrValue = false;
            attrQuoteChar = null;
        }
    }

    return inAttrValue || skipElementStack.length > 0 || renderedSpanDepth > 0;
}

/**
 * Check if LaTeX is a numbered equation environment
 */
function isNumberedEquationEnv(latex: string, plainText = false): boolean {
    const clean = plainText ? latex : cleanLatexFromHtml(latex);
    const match = clean.match(/\\begin\{([^}*]+)(\*)?\}/);
    if (!match) return false;
    const envName = match[1];
    const isStarred = match[2] === '*';
    return NUMBERED_EQUATION_ENVS.has(envName) && !isStarred;
}

/**
 * Check if LaTeX contains a reference (\ref or \eqref)
 */
function containsReference(latex: string, plainText = false): boolean {
    const clean = plainText ? latex : cleanLatexFromHtml(latex);
    return /\\(?:eq)?ref\{[^}]+\}/.test(clean);
}

interface LatexMatch {
    matchWithHtml: string;
    start: number;
    end: number;
    display: 'inline' | 'block';
    isNumberedEquation?: boolean;
    hasReference?: boolean;
    rendered?: string;
}

/**
 * Server-side LaTeX Pre-renderer using the MathJax 4 Node.js API
 */
export class ServerLatexPreRenderer implements ServerLatexPreRendererInterface {
    private adaptor: ReturnType<typeof liteAdaptor>;
    private tex: InstanceType<typeof TeX<unknown, unknown, unknown>>;
    private svg: InstanceType<typeof SVG<unknown, unknown, unknown>>;
    private htmlDoc: ReturnType<typeof mathjax.document>;

    constructor() {
        // MathJax 4 splits the font into a base set plus ranges it fetches on demand
        // (calligraphic, fraktur, double-struck, script, cyrillic...). The combined
        // component the browser loads carries the base set only — verified by bytes:
        // none of svg/dynamic/*.js appears inside tex-mml-svg.js — so the browser needs
        // the ranges on disk (vendored under exe_math/fonts, see scripts/vendor-mathjax.ts)
        // and a Node consumer needs a loader. Without either, the glyph silently
        // disappears from the output.
        mathjax.asyncLoad = (name: string) => import(name);

        // Create adaptor for Node.js (no DOM)
        this.adaptor = liteAdaptor();
        RegisterHTMLHandler(this.adaptor);

        // Create TeX input processor with the same packages the browser enables
        this.tex = new TeX({
            packages: TEX_PACKAGES,
            // Enable equation numbering and tagging
            tags: 'ams',
        });

        // Create SVG output processor
        this.svg = new SVG({
            fontCache: 'local',
            // MathJax 4 breaks in-line formulas at every top-level operator and emits
            // one <svg> per fragment; renderLatexExpression keeps a single <svg>, so
            // `\( x = 3 = 4 = 5 \)` exported as a lone `x` (issue #2440). Pre-rendered
            // SVG cannot reflow, so ask for one <svg> per formula. Mirrors
            // `svg.linebreaks.inline` in public/app/common/common.js.
            linebreaks: { inline: false },
        });

        // Create document for processing
        this.htmlDoc = mathjax.document('', {
            InputJax: this.tex,
            OutputJax: this.svg,
        });
    }

    /**
     * Check if HTML contains LaTeX expressions
     */
    hasLatex(html: string): boolean {
        return !!(html && HAS_LATEX_PATTERN.test(html));
    }

    /**
     * Render a single LaTeX expression to SVG+MathML
     */
    private async renderLatexExpression(
        latex: string,
        display: 'inline' | 'block',
    ): Promise<{ svg: string; mathml: string }> {
        const cleanLatex = cleanLatexDelimiters(latex);

        try {
            // Reset the document for fresh rendering
            this.htmlDoc.clear();

            // Convert to MathML first for accessibility. convertPromise, not convert, so
            // MathJax can await a font range it does not have yet; the synchronous call
            // drops the glyph instead.
            const node = await this.htmlDoc.convertPromise(cleanLatex, { display: display === 'block' });

            // Get SVG output
            const svgOutput = this.adaptor.outerHTML(node);

            // Extract just the SVG element from the wrapper
            const svgMatch = svgOutput.match(/<svg[^>]*>[\s\S]*?<\/svg>/i);
            const svgHtml = svgMatch ? svgMatch[0] : '';

            // Generate MathML using tex2mml
            let mathmlHtml = '';
            try {
                const mmlNode = await this.htmlDoc.convertPromise(cleanLatex, {
                    display: display === 'block',
                    em: 16,
                    ex: 8,
                    containerWidth: 80 * 16,
                });
                // Try to extract MathML from assistive-mml if present
                const assistiveMml = this.adaptor.innerHTML(mmlNode);
                const mathMatch = assistiveMml.match(/<math[^>]*>[\s\S]*?<\/math>/i);
                if (mathMatch) {
                    mathmlHtml = mathMatch[0];
                }
            } catch {
                // MathML generation failed, continue without it
            }

            return { svg: svgHtml, mathml: mathmlHtml };
        } catch (error) {
            console.error('[ServerLatexPreRenderer] Render error:', error);
            throw error;
        }
    }

    /**
     * Create the rendered wrapper HTML string
     */
    private createRenderedWrapperHtml(
        _originalLatex: string,
        cleanLatex: string,
        display: 'inline' | 'block',
        svg: string,
        mathml: string,
    ): string {
        const displayAttr = display === 'block' ? ' data-display="block"' : '';
        const inner = svg + (mathml || '');
        return `<span class="exe-math-rendered" data-latex="${escapeHtmlAttribute(cleanLatex)}"${displayAttr}>${inner}</span>`;
    }

    /**
     * Pre-render all LaTeX expressions in HTML.
     *
     * Runs two passes: first the data-idevice-json-data attributes of nested-field
     * JSON iDevices (the body pass skips attribute values), then the visible body.
     * A game's DataGame is data, not text of the page: only preRenderDataGameLatex
     * reads it. Read as text, the formulas in trivial's JSON broke the JSON.
     */
    async preRender(html: string): Promise<LatexPreRenderResult> {
        const jsonPass = await this.preRenderJsonDataAttributes(html);

        const games: string[] = [];
        const body =
            typeof jsonPass.html === 'string'
                ? jsonPass.html.replace(DATA_GAME_DIV, (_match, openTag: string, content: string, closeTag: string) => {
                      games.push(content);
                      return `${openTag}__LATEX_DATAGAME_${games.length - 1}__${closeTag}`;
                  })
                : jsonPass.html;
        const bodyResult = await this.preRenderHtmlBody(body);
        const restored = games.length
            ? bodyResult.html.replace(
                  /__LATEX_DATAGAME_(\d+)__/g,
                  (match, index: string) => games[Number(index)] ?? match,
              )
            : bodyResult.html;

        return {
            html: restored,
            hasLatex: bodyResult.hasLatex || jsonPass.count > 0,
            latexRendered: bodyResult.latexRendered || jsonPass.count > 0,
            count: bodyResult.count + jsonPass.count,
        };
    }

    /**
     * Pre-render LaTeX stored inside data-idevice-json-data attributes.
     *
     * Only iDevices in RECURSIVE_JSON_LATEX_IDEVICES are processed; others
     * escape/transform their text at runtime and must not receive pre-rendered
     * SVG in their properties. Mirrors preRenderPerIdevice in the browser renderer.
     */
    private async preRenderJsonDataAttributes(html: string): Promise<{ html: string; count: number }> {
        if (!html || typeof html !== 'string') {
            return { html, count: 0 };
        }

        // Opening div tags exposing both the iDevice type and its JSON payload.
        // IdeviceRenderer emits data-idevice-type before data-idevice-json-data,
        // and attribute values are entity-escaped (no raw " or > inside them).
        const tagPattern = /<div\b[^>]*\bdata-idevice-type="([^"]+)"[^>]*\bdata-idevice-json-data="([^"]*)"[^>]*>/g;
        const matches = [...html.matchAll(tagPattern)];
        if (matches.length === 0) {
            return { html, count: 0 };
        }

        let result = html;
        let count = 0;

        for (const match of matches) {
            const ideviceType = match[1];
            const escapedJson = match[2];
            if (!RECURSIVE_JSON_LATEX_IDEVICES.has(ideviceType)) continue;

            const jsonStr = decodeHtmlAttribute(escapedJson);
            if (!this.hasLatex(jsonStr)) continue;

            try {
                const data = JSON.parse(jsonStr);
                const newJsonStr = JSON.stringify(await this.preRenderLatexInGameData(data, ideviceType));
                if (newJsonStr === jsonStr) continue;

                // Function replacers: the JSON is text, so a "$$", "$&" or "$'" in it
                // must not be read as a replacement pattern.
                const newAttribute = `data-idevice-json-data="${escapeHtmlAttribute(newJsonStr)}"`;
                const newTag = match[0].replace(`data-idevice-json-data="${escapedJson}"`, () => newAttribute);
                result = result.replace(match[0], () => newTag);
                count++;
            } catch (error) {
                console.warn('[ServerLatexPreRenderer] Failed to process JSON data attribute:', error);
            }
        }

        return { html: result, count };
    }

    /**
     * Pre-render all LaTeX expressions in the visible HTML body.
     */
    private async preRenderHtmlBody(html: string, plainText = false): Promise<LatexPreRenderResult> {
        // Quick check: any LaTeX at all?
        if (!html || !HAS_LATEX_PATTERN.test(html)) {
            return {
                html,
                hasLatex: false,
                latexRendered: false,
                count: 0,
            };
        }

        // Collect all matches
        const allMatches: LatexMatch[] = [];
        // A plain-text option may already contain our generated wrappers on a
        // second export pass. Preserve those fragments, without interpreting
        // the rest of the option as HTML. This is only an idempotence check;
        // the runtime still validates rendered math before displaying it.
        const renderedMathPattern =
            /<span class="exe-math-rendered" data-latex="[^"]*"(?: data-display="(?:block|inline)")?><svg\b[\s\S]*?<\/svg>(?:<math\b[\s\S]*?<\/math>)?<\/span>/g;
        const renderedRanges = plainText
            ? [...html.matchAll(renderedMathPattern)].map(match => ({
                  start: match.index,
                  end: match.index + match[0].length,
              }))
            : [];
        // A formatting tag marks the formula as an example of LaTeX code. Only a
        // well-formed one counts, as in FORMULA_MARKUP: "<b \land b>" in a
        // plain-text field is a comparison.
        const formattingTagPattern =
            /<(?:strong|em|b|i|u|mark|s|del|ins|sub|sup)(?:\s+[A-Za-z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/i;

        const tikzRanges = findTikzRanges(html, !plainText);
        for (const pattern of LATEX_PATTERNS) {
            pattern.regex.lastIndex = 0;
            let match: RegExpExecArray | null;
            while ((match = pattern.regex.exec(html)) !== null) {
                const matchStart = match.index;
                const matchEnd = matchStart + match[0].length;
                // TikZ code is skipped in any field. A skipped match is searched
                // again from its next character, so that a delimiter in a
                // title="\(" does not take with it the formula after the tag.
                if (
                    overlapsRanges(tikzRanges, matchStart, matchEnd) ||
                    (plainText
                        ? overlapsRanges(renderedRanges, matchStart, matchEnd)
                        : shouldSkipPosition(html, match.index))
                ) {
                    pattern.regex.lastIndex = matchStart + 1;
                    continue;
                }
                if (!plainText && formattingTagPattern.test(match[0])) {
                    continue;
                }
                allMatches.push({
                    matchWithHtml: match[0],
                    start: match.index,
                    end: match.index + match[0].length,
                    display: pattern.display,
                });
            }
        }

        if (allMatches.length === 0) {
            return {
                html,
                hasLatex: true,
                latexRendered: false,
                count: 0,
            };
        }

        // Sort by start position
        allMatches.sort((a, b) => a.start - b.start);

        // Remove overlapping matches
        const filteredMatches: LatexMatch[] = [];
        let lastEnd = -1;
        for (const m of allMatches) {
            if (m.start >= lastEnd) {
                filteredMatches.push(m);
                lastEnd = m.end;
            }
        }

        if (filteredMatches.length === 0) {
            return {
                html,
                hasLatex: true,
                latexRendered: false,
                count: 0,
            };
        }

        // Classify each match
        for (const m of filteredMatches) {
            m.isNumberedEquation = isNumberedEquationEnv(m.matchWithHtml, plainText);
            m.hasReference = containsReference(m.matchWithHtml, plainText);
        }

        // Separate matches by type for phased rendering
        const equations = filteredMatches.filter(m => m.isNumberedEquation);
        const withReferences = filteredMatches.filter(m => m.hasReference && !m.isNumberedEquation);
        const others = filteredMatches.filter(m => !m.isNumberedEquation && !m.hasReference);

        let totalReplaced = 0;
        let totalErrors = 0;

        // Reset equation numbering
        this.tex.parseOptions.tags.reset?.();

        // PHASE 1: Render numbered equations first (registers labels)
        for (const m of equations) {
            const cleanLatex = plainText ? m.matchWithHtml : cleanLatexFromHtml(m.matchWithHtml);
            try {
                const { svg, mathml } = await this.renderLatexExpression(cleanLatex, m.display);
                m.rendered = this.createRenderedWrapperHtml(m.matchWithHtml, cleanLatex, m.display, svg, mathml);
                totalReplaced++;
            } catch (error) {
                console.warn('[ServerLatexPreRenderer] Failed to render equation:', cleanLatex, error);
                m.rendered = m.matchWithHtml;
                totalErrors++;
            }
        }

        // PHASE 2: Render expressions with references
        for (const m of withReferences) {
            const cleanLatex = plainText ? m.matchWithHtml : cleanLatexFromHtml(m.matchWithHtml);
            try {
                const { svg, mathml } = await this.renderLatexExpression(cleanLatex, m.display);
                m.rendered = this.createRenderedWrapperHtml(m.matchWithHtml, cleanLatex, m.display, svg, mathml);
                totalReplaced++;
            } catch (error) {
                console.warn('[ServerLatexPreRenderer] Failed to render reference:', cleanLatex, error);
                m.rendered = m.matchWithHtml;
                totalErrors++;
            }
        }

        // PHASE 3: Render other LaTeX
        for (const m of others) {
            const cleanLatex = plainText ? m.matchWithHtml : cleanLatexFromHtml(m.matchWithHtml);
            try {
                const { svg, mathml } = await this.renderLatexExpression(cleanLatex, m.display);
                m.rendered = this.createRenderedWrapperHtml(m.matchWithHtml, cleanLatex, m.display, svg, mathml);
                totalReplaced++;
            } catch (error) {
                console.warn('[ServerLatexPreRenderer] Failed to render:', cleanLatex, error);
                m.rendered = m.matchWithHtml;
                totalErrors++;
            }
        }

        // Build new HTML with replacements
        let newHtml = '';
        let lastIndex = 0;
        for (const m of filteredMatches) {
            newHtml += html.slice(lastIndex, m.start);
            newHtml += m.rendered;
            lastIndex = m.end;
        }
        newHtml += html.slice(lastIndex);

        return {
            html: newHtml,
            hasLatex: true,
            latexRendered: totalReplaced > 0,
            count: totalReplaced,
        };
    }

    /**
     * Pre-render a single string value (for JSON properties)
     */
    private async preRenderString(text: string, plainText = false): Promise<string> {
        if (!text || typeof text !== 'string' || !this.hasLatex(text)) {
            return text;
        }

        const result = await this.preRenderHtmlBody(text, plainText);
        return result.html;
    }

    /**
     * Recursively process game data, pre-rendering LaTeX in string fields
     */
    private async preRenderLatexInGameData(
        data: unknown,
        ideviceType = '',
        path: Array<string | number> = [],
    ): Promise<unknown> {
        if (typeof data === 'string') {
            // Form selection options are [isCorrect, plainText]. Scope by the
            // complete field path so other iDevices and HTML fields keep their
            // current contract. Legacy questions may omit activityType.
            // IdeviceRenderer's URL pass turns nested tuples into objects with
            // numeric keys, so the exported label can also have the key "1".
            const plainText =
                ideviceType === 'form' &&
                path.length === 5 &&
                path[0] === 'questionsData' &&
                typeof path[1] === 'number' &&
                path[2] === 'answers' &&
                typeof path[3] === 'number' &&
                (path[4] === 1 || path[4] === '1');
            return await this.preRenderString(data, plainText);
        }
        if (Array.isArray(data)) {
            const result: unknown[] = [];
            for (const [index, item] of data.entries()) {
                result.push(await this.preRenderLatexInGameData(item, ideviceType, [...path, index]));
            }
            return result;
        }
        if (typeof data === 'object' && data !== null) {
            const result: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(data)) {
                // Leave literal-compared fields (codes/identifiers) untouched.
                result[key] = NON_RENDERABLE_JSON_KEYS.has(key)
                    ? value
                    : await this.preRenderLatexInGameData(value, ideviceType, [...path, key]);
            }
            return result;
        }
        return data;
    }

    /**
     * Pre-render LaTeX inside DataGame divs, encrypted or written as text
     */
    async preRenderDataGameLatex(html: string): Promise<{ html: string; count: number }> {
        if (!html || typeof html !== 'string') {
            return { html, count: 0 };
        }

        // Find all DataGame divs
        const dataGamePattern = /<div[^>]*class="[^"]*DataGame[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
        const matches = [...html.matchAll(dataGamePattern)];

        if (matches.length === 0) {
            return { html, count: 0 };
        }

        let result = html;
        let totalCount = 0;

        for (const match of matches) {
            const fullMatch = match[0];
            const encryptedContent = match[1].trim();

            if (!encryptedContent) continue;

            try {
                // Decrypt the content, or read it as JSON written as text
                const game = readGameData(encryptedContent);

                // Quick check for LaTeX
                if (!game || !this.hasLatex(game.json)) continue;

                // Parse JSON
                const data = JSON.parse(game.json);

                // Pre-render LaTeX in all string fields
                const processedData = await this.preRenderLatexInGameData(data);
                keepTrivialSolutions(data, processedData);

                // Write it back as it was written: encrypted, or as text
                const json = JSON.stringify(processedData);
                const newEncrypted = game.plain ? escapeGameText(json) : encryptDataGame(json);

                // Replace in HTML ("$" in a formula is no replacement pattern)
                const newDiv = fullMatch.replace(encryptedContent, () => newEncrypted);
                result = result.replace(fullMatch, () => newDiv);

                totalCount++;
            } catch (error) {
                console.warn('[ServerLatexPreRenderer] Failed to process DataGame:', error);
            }
        }

        return { html: result, count: totalCount };
    }
}
