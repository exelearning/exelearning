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
import { MathML } from '@mathjax/src/js/input/mathml.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import type { LatexPreRenderResult, ServerLatexPreRendererInterface } from './interfaces';
import { TEX_PACKAGES } from './mathjax-packages';
import { decryptDataGame, encryptDataGame } from '../utils/dataGameCipher';
import { nodeText } from '../worksheet/sanitizeHtml';
import { parseFragment } from 'parse5';

// LaTeX detection patterns (for hasLatex quick check)
const HAS_LATEX_PATTERN = /\\\(|\\\[|\$\$|\\begin\{|\\(?:eq)?ref\{/;

// Up to the code of a formula inserted with the button of eXeLearning 2.x
const ENGINE_CODE = /exe-math-engine[^>]*>(?:(?!exe-math-(?:engine|code))[\s\S])*exe-math-code[^>]*>/.source;

// MathML blocks of eXeLearning 2.x. Browsers ignore some of their elements, such as <mfenced>,
// so they are drawn too. Any other MathML is left to the browser.
const MATHML_BLOCK_PATTERN = new RegExp(`(${ENGINE_CODE}(?:(?!</)[\\s\\S])*?)(<math[\\s>][\\s\\S]*?</math>)`, 'gi');

// That button also accepted LaTeX without delimiters. The code may have <br>, but no other tag.
const LATEX_BLOCK_PATTERN = new RegExp(`(${ENGINE_CODE})([^<]*(?:<br\\b[^>]*>[^<]*)*)(?=</)`, 'gi');

// LaTeX with delimiters, or with an environment that does not need them
const DELIMITED_LATEX_PATTERN =
    /^\s*\$|\$\$|(?<!\\)\\[[\]()]|\\begin\{(?:equation|align|gather|multline|flalign|alignat|eqnarray|tikzpicture|circuitikz)\*?\}/;

// Patterns for matching LaTeX in HTML (may contain <br>, &nbsp;, etc.)
const LATEX_PATTERNS: Array<{ regex: RegExp; display: 'inline' | 'block' }> = [
    // Display: \[...\] (may span multiple lines with <br>)
    { regex: /\\\[[\s\S]*?\\\]/g, display: 'block' },
    // Display: $$...$$ (may span multiple lines with <br>)
    { regex: /\$\$([\s\S]*?)\$\$/g, display: 'block' },
    // Block: \begin{...}...\end{...} (may span multiple lines with <br>)
    { regex: /\\begin\{[^}]+\}[\s\S]*?\\end\{[^}]+\}/g, display: 'block' },
    // Inline: \(...\) (typically single line but support multi)
    { regex: /\\\([\s\S]*?\\\)/g, display: 'inline' },
    // Bare \ref{...} and \eqref{...} - used in text mode to reference equations
    { regex: /\\(?:eq)?ref\{[^}]+\}/g, display: 'inline' },
];

// Patterns for numbered equation environments (define labels, must be processed first)
const NUMBERED_EQUATION_ENVS = new Set(['equation', 'align', 'gather', 'multline', 'flalign', 'alignat', 'eqnarray']);

// Tags that should skip LaTeX processing
const SKIP_CONTENT_TAGS = new Set(['script', 'style', 'code', 'pre', 'textarea', 'noscript']);

// JSON iDevices whose LaTeX lives in NESTED fields (questions/answers/feedback)
// and must be pre-rendered recursively inside data-idevice-json-data. Mirrors
// RECURSIVE_JSON_LATEX_IDEVICES in public/app/common/LatexPreRenderer.js.
const RECURSIVE_JSON_LATEX_IDEVICES = new Set([
    'trueorfalse',
    'adaptative-quiz',
    'scrambled-list',
    'form',
    'casestudy',
    'magnifier',
]);

// JSON keys whose values are compared/used verbatim at runtime, or rendered in a
// context that cannot show an SVG (access codes, identifiers, button labels placed
// in an <input value="">). These must never be turned into pre-rendered <span>
// markup -- even if they contain LaTeX-like delimiters. Otherwise the substituted
// SVG would change the literal (e.g. adaptative-quiz enterCodeAccess() matches
// itinerary.codeAccess), appear as raw markup (scrambled-list buttonText), or
// corrupt an <option value=""> while breaking the value/answer comparison
// (form dropdown wrongAnswersValue). casestudy button captions and info labels, and
// image alternative texts, also end up inside an attribute.
// Mirrors NON_RENDERABLE_JSON_KEYS in public/app/common/LatexPreRenderer.js.
const NON_RENDERABLE_JSON_KEYS = new Set([
    'codeAccess',
    'buttonText',
    'wrongAnswersValue',
    'buttonCaption',
    'textInfoDurationTextInput',
    'textInfoParticipantsTextInput',
    'alt',
]);

// Formulas already drawn for a game whose data is not encrypted. They travel next to the data,
// which is left as it is, and $exeDevices.iDevice.gamification.math.updateLatex() places them.
// Mirrored in public/app/common/LatexPreRenderer.js and read in public/app/common/common.js.
const FORMULAS_CLASS = 'exe-math-formulas';

// Comments, elements whose content is text and tags, told apart as browsers do: a "<div>" inside a
// <textarea>, a comment or an attribute is not an element.
const ATTRIBUTES = /[^>=]*(?:=(?:\s*"[^"]*"|\s*'[^']*'|(?!\s*["']))[^>=]*)*/.source;
const HTML_TOKENS = new RegExp(
    [
        '<!--(?:-?>|[\\s\\S]*?--!?>)',
        `<(textarea|title|style|script|xmp|iframe|noembed|noframes|noscript)(?=[\\s/>])${ATTRIBUTES}(?<!/)>[\\s\\S]*?</\\1(?=[\\s/>])[^>]*>`,
        `</?([a-z][^\\s/>]*)${ATTRIBUTES}>`,
    ].join('|'),
    'gi',
);

/**
 * Locate each game's original source for both passes. TinyMCE instructions in
 * the JSON can contain their own divs. Re-serializing the DOM would change the
 * payload, so count nested divs and slice at the matching closing tag.
 */
function* gameBlocks(html: string) {
    if (!/DataGame|exe-math-formulas/i.test(html)) return;
    let wrapper = '';
    let depth = 0;
    let start = 0;
    let contentStart = 0;
    for (const match of html.matchAll(HTML_TOKENS)) {
        if (!match[2]) continue; // Comment or text
        const tag = match[0];
        const name = match[2].toLowerCase();
        const end = match.index + tag.length;
        if (!depth) {
            const classes = tag.match(/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
            if (!classes) continue;
            const value = classes[1] ?? classes[2];
            const isBlock =
                name === 'div'
                    ? /DataGame/i.test(value)
                    : name === 'template' && value.split(/\s+/).includes(FORMULAS_CLASS);
            if (!isBlock) continue;
            wrapper = name;
            start = match.index;
            contentStart = end;
            depth = 1;
        } else if (name === wrapper) {
            depth += tag.startsWith('</') ? -1 : 1;
            if (!depth) yield { start, contentStart, contentEnd: match.index, end, template: name === 'template' };
        }
    }
}

/**
 * Take the game data out of the HTML, so that a formula in it is not mistaken for visible text.
 */
function protectGameData(html: string): { html: string; restore: (processed: string) => string } {
    const contents: string[] = [];
    let masked = '';
    let cursor = 0;
    for (const { contentStart, contentEnd } of gameBlocks(html)) {
        masked += html.slice(cursor, contentStart) + `__EXE_GAME_DATA_${contents.length}__`;
        contents.push(html.slice(contentStart, contentEnd));
        cursor = contentEnd;
    }
    masked += html.slice(cursor);
    return {
        html: masked,
        restore: processed => processed.replace(/__EXE_GAME_DATA_(\d+)__/g, (_match, i) => contents[Number(i)]),
    };
}

/**
 * Read the data of a game that stores it as plain JSON, as its runtime does: from the text of the block.
 *
 * @returns The data, or null when it cannot be read
 */
function parsePlainGameData(content: string): unknown {
    const text = nodeText(parseFragment(content));
    // Raw control characters are not valid JSON, but the runtimes accept them.
    for (const candidate of [text, content, text.replace(/\p{Cc}/gu, ' ')]) {
        try {
            return JSON.parse(candidate);
        } catch {
            // Try the next reading.
        }
    }
    return null;
}

/**
 * The text a game shows for a stored string. Some games percent-encode it and some do not, and the
 * same activity can hold both, so each string is looked at on its own.
 */
function decodeGameText(value: string): string {
    if (HAS_LATEX_PATTERN.test(value) || !/%(?:5c|24)/i.test(value)) return value;
    let decoded: string;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        decoded = unescape(value);
    }
    return decoded.replaceAll('&percnt;', '%');
}

/**
 * Collect the formulas of every string in a game's data, each one once.
 */
function collectFormulas(data: unknown, formulas: Set<string> = new Set()): Set<string> {
    if (typeof data === 'string') {
        const text = decodeGameText(data);
        const matches = LATEX_PATTERNS.flatMap(({ regex }) => [...text.matchAll(regex)]);
        matches.sort((a, b) => a.index - b.index);
        let lastEnd = 0;
        for (const match of matches) {
            if (match.index < lastEnd) continue;
            // As in a browser, "<" only opens a tag before a letter, "/" or "!".
            formulas.add(match[0].replace(/<(?![a-z/!])/gi, '&lt;'));
            lastEnd = match.index + match[0].length;
        }
    } else if (data && typeof data === 'object') {
        for (const value of Object.values(data)) collectFormulas(value, formulas);
    }
    return formulas;
}

/**
 * Clean LaTeX string by removing HTML tags and decoding entities
 */
function cleanLatexFromHtml(latexWithHtml: string): string {
    // Remove <br> tags - replace with newlines
    let clean = latexWithHtml.replace(/<br\s*\/?>/gi, '\n');
    // Remove any other HTML tags
    clean = clean.replace(/<[^>]+>/g, '');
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
 * Delimit the LaTeX blocks of eXeLearning 2.x that have no delimiters, as $exe.math.init() does for MathJax
 */
function delimitLatexBlocks(html: string): string {
    return html.replace(LATEX_BLOCK_PATTERN, (block, opening, code, position) => {
        const delimited = !code.trim() || DELIMITED_LATEX_PATTERN.test(code);
        if (delimited || shouldSkipPosition(html, position + opening.length)) return block;
        return `${opening}\\[${code.trim()}\\]`;
    });
}

/**
 * Check if LaTeX is a numbered equation environment
 */
function isNumberedEquationEnv(latex: string): boolean {
    const clean = cleanLatexFromHtml(latex);
    const match = clean.match(/\\begin\{([^}*]+)(\*)?\}/);
    if (!match) return false;
    const envName = match[1];
    const isStarred = match[2] === '*';
    return NUMBERED_EQUATION_ENVS.has(envName) && !isStarred;
}

/**
 * Whether there is something to draw: LaTeX or an old MathML block
 */
function hasMath(html: string): boolean {
    return HAS_LATEX_PATTERN.test(html) || html.includes('exe-math-engine');
}

/**
 * Check if LaTeX contains a reference (\ref or \eqref)
 */
function containsReference(latex: string): boolean {
    const clean = cleanLatexFromHtml(latex);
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
            InputJax: [this.tex, new MathML()],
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

            // The whole drawing: it has nested <svg> elements when it includes stretched pieces
            const svg = this.adaptor.tags(node, 'svg')[0];
            const svgHtml = svg ? this.adaptor.outerHTML(svg) : '';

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
     * Draw the MathML blocks of eXeLearning 2.x. The MathML stays next to the drawing for screen readers.
     *
     * @param html - HTML without game data
     */
    private async preRenderMathmlBlocks(html: string): Promise<{ html: string; count: number }> {
        let result = '';
        let cursor = 0;
        let count = 0;
        for (const match of html.matchAll(MATHML_BLOCK_PATTERN)) {
            const mathml = match[2];
            const start = match.index + match[1].length;
            if (shouldSkipPosition(html, start)) continue; // In an attribute, for example
            try {
                const node = await this.htmlDoc.convertPromise(mathml, { format: 'MathML' });
                const display = /^<math[^>]*\sdisplay\s*=\s*["']?block/i.test(mathml) ? 'block' : 'inline';
                const svg = this.adaptor.outerHTML(this.adaptor.tags(node, 'svg')[0]);
                result += html.slice(cursor, start) + this.createRenderedWrapperHtml('', '', display, svg, mathml);
                cursor = start + mathml.length;
                count++;
            } catch (error) {
                console.warn('[ServerLatexPreRenderer] Failed to render MathML:', error);
            }
        }
        return { html: result + html.slice(cursor), count };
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
     */
    async preRender(html: string): Promise<LatexPreRenderResult> {
        const jsonPass = await this.preRenderJsonDataAttributes(html);
        const gameData = protectGameData(jsonPass.html || '');
        const blocks = await this.preRenderMathmlBlocks(gameData.html);
        const bodyResult = await this.preRenderHtmlBody(delimitLatexBlocks(blocks.html));
        const count = bodyResult.count + blocks.count + jsonPass.count;

        return {
            html: jsonPass.html ? gameData.restore(bodyResult.html) : jsonPass.html,
            hasLatex: bodyResult.hasLatex || jsonPass.count > 0,
            latexRendered: bodyResult.latexRendered || blocks.count + jsonPass.count > 0,
            count,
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
            if (!hasMath(jsonStr)) continue;

            try {
                const data = JSON.parse(jsonStr);
                const newJsonStr = JSON.stringify(await this.preRenderLatexInGameData(data));
                if (newJsonStr === jsonStr) continue;

                // Functions, so that "$" in the data is not taken as a replacement pattern.
                const newTag = match[0].replace(
                    `data-idevice-json-data="${escapedJson}"`,
                    () => `data-idevice-json-data="${escapeHtmlAttribute(newJsonStr)}"`,
                );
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
    private async preRenderHtmlBody(html: string): Promise<LatexPreRenderResult> {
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
        const formattingTagPattern = /<(strong|em|b|i|u|mark|s|del|ins|sub|sup)\b[^>]*>/i;

        for (const pattern of LATEX_PATTERNS) {
            pattern.regex.lastIndex = 0;
            let match: RegExpExecArray | null;
            while ((match = pattern.regex.exec(html)) !== null) {
                if (shouldSkipPosition(html, match.index)) {
                    continue;
                }
                if (formattingTagPattern.test(match[0])) {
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
            m.isNumberedEquation = isNumberedEquationEnv(m.matchWithHtml);
            m.hasReference = containsReference(m.matchWithHtml);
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
            const cleanLatex = cleanLatexFromHtml(m.matchWithHtml);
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
            const cleanLatex = cleanLatexFromHtml(m.matchWithHtml);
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
            const cleanLatex = cleanLatexFromHtml(m.matchWithHtml);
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
    private async preRenderString(text: string): Promise<string> {
        if (!text || typeof text !== 'string' || !hasMath(text)) {
            return text;
        }

        const blocks = await this.preRenderMathmlBlocks(text);
        const result = await this.preRenderHtmlBody(delimitLatexBlocks(blocks.html));
        return result.html;
    }

    /**
     * Recursively process game data, pre-rendering LaTeX in string fields
     */
    private async preRenderLatexInGameData(data: unknown): Promise<unknown> {
        if (typeof data === 'string') {
            return await this.preRenderString(data);
        }
        if (Array.isArray(data)) {
            const result: unknown[] = [];
            for (const item of data) {
                result.push(await this.preRenderLatexInGameData(item));
            }
            return result;
        }
        if (typeof data === 'object' && data !== null) {
            const result: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(data)) {
                // Leave literal-compared fields (codes/identifiers) untouched.
                result[key] = NON_RENDERABLE_JSON_KEYS.has(key) ? value : await this.preRenderLatexInGameData(value);
            }
            return result;
        }
        return data;
    }

    /**
     * Pre-render the LaTeX of the games, which keep their data in hidden DataGame blocks.
     *
     * Encrypted data is decrypted, processed and encrypted again. Data stored as plain JSON is left
     * untouched, because games compare, sort and measure those strings: its formulas are added next
     * to it, for the runtime to place them where the text is shown.
     */
    async preRenderDataGameLatex(html: string): Promise<{ html: string; count: number }> {
        if (!html || typeof html !== 'string') {
            return { html, count: 0 };
        }

        let result = '';
        let lastIndex = 0;
        let totalCount = 0;

        for (const { start, end, contentStart, contentEnd, template } of gameBlocks(html)) {
            if (template) continue;
            const block = html.slice(start, end);
            const content = html.slice(contentStart, contentEnd).trim();
            if (!content) continue;

            let newBlock: string | null = null;
            try {
                newBlock = content.startsWith('{')
                    ? await this.addPlainGameFormulas(block, content)
                    : await this.preRenderEncryptedGame(block, content);
            } catch (error) {
                console.warn('[ServerLatexPreRenderer] Failed to process DataGame:', error);
            }
            if (newBlock === null) continue;

            result += html.slice(lastIndex, start) + newBlock;
            lastIndex = end;
            totalCount++;
        }

        return { html: result + html.slice(lastIndex), count: totalCount };
    }

    /**
     * @returns The block with its LaTeX pre-rendered, or null when it has none
     */
    private async preRenderEncryptedGame(block: string, content: string): Promise<string | null> {
        const decrypted = decryptDataGame(content);
        if (!hasMath(decrypted)) return null;

        const data = await this.preRenderLatexInGameData(JSON.parse(decrypted));
        return block.replace(content, () => encryptDataGame(JSON.stringify(data)));
    }

    /**
     * @returns The block followed by its formulas, or null when it has none that can be drawn
     */
    private async addPlainGameFormulas(block: string, content: string): Promise<string | null> {
        const data = parsePlainGameData(content);
        if (data === null) {
            if (this.hasLatex(decodeGameText(content))) {
                console.warn('[ServerLatexPreRenderer] Unreadable game data: its formulas will show as LaTeX source');
            }
            return null;
        }

        let rendered = '';
        for (const formula of collectFormulas(data)) {
            const formulaHtml = await this.preRenderString(formula);
            if (formulaHtml !== formula) rendered += formulaHtml;
        }
        return rendered ? `${block}<template class="${FORMULAS_CLASS}">${rendered}</template>` : null;
    }
}
