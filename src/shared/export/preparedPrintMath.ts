/** Prepare the printable copy while the exporting environment still has a formula renderer. */
import { parse, parseFragment, serialize, serializeOuter, type DefaultTreeAdapterMap } from 'parse5';
import type { ExportMetadata, ExportOptions, ExportPage, LatexPreRenderResult } from './interfaces';
import { NON_RENDERABLE_JSON_KEYS } from './prerender/jsonLatexPolicy';
import { printPagesHaveLatex } from './printMath';
import { getWorksheetAdapter } from './worksheet/adapters/registry';
import { captureMolecules, type MoleculeRenderer, type MoleculeView } from './worksheet/moleculeCapture';
import { escapeText } from './worksheet/sanitizeHtml';
import { renderActivityBody, resolveWorksheetLabels } from './worksheet/WorksheetRenderer';
import type { PreparedPrintActivities, PreparedPrintActivity, WorksheetLabels } from './worksheet/types';

const HAS_LATEX = /\\\(|\\\[|\$\$|\\begin\{|\\(?:eq)?ref\{/;
// Rich text as the editor saves it: it wraps what the author writes in block elements, and JSON
// iDevices insert those values as HTML. A label is not rich text even with inline markup in it:
// its iDevice may place it in an attribute, such as a button's value="", where a rendered formula
// would break the tag.
const HAS_BLOCK_MARKUP = /<(?:p|div|ul|ol|table|blockquote|h[1-6]|pre|figure|dl)(?:\s[^>]*)?>/i;
// The renderers leave LaTeX in these elements as it is (noscript included), so it never counts as
// a formula left unrendered, and printing never inserts one there.
const SKIP_MATH = new Set(['script', 'style', 'code', 'pre', 'textarea', 'noscript', 'title', 'svg', 'math']);

function isRenderedFormula(node: DefaultTreeAdapterMap['node']): node is DefaultTreeAdapterMap['element'] {
    return (
        'tagName' in node &&
        node.attrs.some(attr => attr.name === 'class' && attr.value.split(/\s+/).includes('exe-math-rendered'))
    );
}

function skipsMath(node: DefaultTreeAdapterMap['node']): boolean {
    return ('tagName' in node && SKIP_MATH.has(node.tagName)) || isRenderedFormula(node);
}

/** Source inside an attribute, code example or rendered formula does not need an engine. */
function hasUnrenderedMath(html: string): boolean {
    if (!HAS_LATEX.test(html)) return false;
    const text = (node: DefaultTreeAdapterMap['node']): string => {
        if (skipsMath(node)) return '';
        if ('value' in node) return node.value;
        return 'childNodes' in node ? node.childNodes.map(text).join('') : '';
    };
    return HAS_LATEX.test(text(parseFragment(html)));
}

export interface PreparedPrintMath {
    activities: PreparedPrintActivities;
    /**
     * Each formula of a plain heading (project, page or block title...) with its rendered markup.
     * The headings stay plain in the options UI and in attributes. Printing replaces each formula
     * wherever it stands in printed text, so a heading that is trimmed, numbered or combined with
     * other words still prints it rendered.
     */
    formulas: [string, string][];
    /** A server cannot draw WebGL models. Resolve these pictures when printing, without MathJax. */
    molecules?: [string, MoleculeView][];
}

export async function preparePrintMath(
    pages: ExportPage[],
    metadata: ExportMetadata,
    options: ExportOptions = {},
    translations: Map<string, string> = new Map(),
): Promise<{ pages: ExportPage[]; metadata: ExportMetadata; math: PreparedPrintMath }> {
    const math: PreparedPrintMath = { activities: {}, formulas: [] };
    const labels = Object.fromEntries(
        Object.entries(resolveWorksheetLabels()).map(([key, value]) => [key, translations.get(value) || value]),
    ) as WorksheetLabels;
    // A formula the renderer leaves alone (formatting inside it, an unclosed delimiter, no engine
    // ready...) prints as its LaTeX source, as the exported pages show it. Printing must never be
    // the reason an export fails, so it is reported once, at the end.
    const unrendered = new Set<string>();
    const render = async (html: string, where: string): Promise<string> => {
        if (!hasUnrenderedMath(html)) return html;
        let result = html;
        try {
            if (options.preRenderLatex) result = (await options.preRenderLatex(html)).html;
        } catch (error) {
            console.warn(`[preparePrintMath] LaTeX pre-render error in ${where}:`, error);
        }
        if (hasUnrenderedMath(result)) unrendered.add(where);
        return result;
    };
    const formulas = new Map<string, string>();
    const heading = async (value: unknown, where: string) => {
        if (typeof value !== 'string' || !HAS_LATEX.test(value)) return;
        const collect = (node: DefaultTreeAdapterMap['node']) => {
            if (!('childNodes' in node)) return;
            for (const child of node.childNodes) {
                if (!isRenderedFormula(child)) {
                    collect(child);
                    continue;
                }
                // Both renderers keep the delimiters in data-latex; a bare expression is accepted too.
                const latex = child.attrs.find(attr => attr.name === 'data-latex')?.value;
                const source =
                    latex &&
                    [`\\(${latex}\\)`, `\\[${latex}\\]`, `$$${latex}$$`, latex].find(form => value.includes(form));
                if (!source) unrendered.add(where);
                else if (!formulas.has(source)) formulas.set(source, serializeOuter(child));
            }
        };
        collect(parseFragment(await render(escapeText(value), where)));
    };
    // JSON iDevices rebuild their markup from properties when the preview loads, so the formulas
    // of their rich text are rendered here: the exported page shows them rendered too.
    const richText = async (value: unknown, where: string): Promise<unknown> => {
        if (typeof value === 'string') return HAS_BLOCK_MARKUP.test(value) ? render(value, where) : value;
        if (Array.isArray(value)) {
            const result = [];
            for (const item of value) result.push(await richText(item, where));
            return result;
        }
        if (value && typeof value === 'object') {
            const result: Record<string, unknown> = {};
            for (const [key, item] of Object.entries(value))
                result[key] = NON_RENDERABLE_JSON_KEYS.has(key) ? item : await richText(item, where);
            return result;
        }
        return value;
    };
    for (const field of ['title', 'subtitle', 'author', 'license'] as const) await heading(metadata[field], field);
    const printedMetadata = {
        ...metadata,
        footer: metadata.footer ? await render(metadata.footer, 'footer') : metadata.footer,
    };
    const printedPages: ExportPage[] = [];
    for (const page of pages) {
        await heading(page.title, `page "${page.title}"`);
        await heading(page.properties?.titlePage, `page "${page.title}"`);
        const blocks = [];
        for (const block of page.blocks || []) {
            const where = `page "${page.title}", block "${block.name || ''}"`;
            await heading(block.name, where);
            const components = [];
            for (const component of block.components || []) {
                const adapter = getWorksheetAdapter(component.type);
                if (!adapter) {
                    let content = component.content || '';
                    try {
                        if (options.preRenderDataGameLatex)
                            content = (await options.preRenderDataGameLatex(content)).html;
                    } catch (error) {
                        console.warn(`[preparePrintMath] DataGame LaTeX pre-render error in ${where}:`, error);
                    }
                    components.push({
                        ...component,
                        content: await render(content, where),
                        properties: (await richText(component.properties, where)) as typeof component.properties,
                    });
                    continue;
                }
                const pending = math.molecules?.length ?? 0;
                try {
                    let content = component.content || '';
                    let needsPrepared = printPagesHaveLatex([
                        {
                            id: page.id,
                            title: '',
                            parentId: null,
                            order: 0,
                            blocks: [{ id: block.id, name: '', order: 0, components: [component] }],
                        },
                    ]);
                    if (needsPrepared) {
                        content = await captureMolecules(content, async view => {
                            // Keep drawing at print time, as for activities without formulas. Export
                            // must neither require WebGL nor start an unbounded viewer-library load.
                            const image = (view as { modelImage?: unknown }).modelImage;
                            if (typeof image === 'string' && image.startsWith('data:image/')) return image;
                            const pending = (math.molecules ??= []);
                            const placeholder = `data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=#exe-print-molecule-${pending.length}`;
                            pending.push([placeholder, view]);
                            return placeholder;
                        });
                    }
                    // Replay the same draw for the two identity-field layouts. Changing print
                    // mode or selection must not silently change a prepared exercise.
                    const draws: number[] = [];
                    const prepare = async (hasIdentityFields: boolean): Promise<PreparedPrintActivity> => {
                        let draw = 0;
                        const omissions = new Map<PreparedPrintActivity['omissions'][number][0], number>();
                        let activity;
                        try {
                            activity = adapter.build(content, {
                                properties: component.properties,
                                hasIdentityFields,
                                labels,
                                title: translations.get(adapter.defaultTitle) || adapter.defaultTitle,
                                ideviceBasePath: 'idevices/',
                                random: () => {
                                    const index = draw++;
                                    return draws[index] ?? (draws[index] = Math.random());
                                },
                                onOmission: (reason, count = 1) =>
                                    omissions.set(reason, (omissions.get(reason) || 0) + count),
                            });
                        } catch {
                            omissions.set('invalid-data', 1);
                        }
                        if (!activity) return { activity: null, omissions: [...omissions] };
                        const body = renderActivityBody(activity, labels);
                        needsPrepared ||= hasUnrenderedMath(body);
                        return {
                            activity: {
                                ideviceType: activity.ideviceType,
                                title: activity.title,
                                unnumbered: activity.unnumbered,
                                items: [],
                                preRenderedBody: await render(body, where),
                            },
                            omissions: [...omissions],
                        };
                    };
                    // Inspect adapted bodies: an adapter may generate formulas from numeric settings.
                    const document = await prepare(false);
                    const worksheet = await prepare(true);
                    if (needsPrepared) math.activities[component.id] = { document, worksheet };
                } catch (error) {
                    // Printing then converts this activity itself, as it does those without formulas.
                    math.molecules?.splice(pending);
                    console.warn(`[preparePrintMath] Could not prepare the print activity in ${where}:`, error);
                }
                components.push(component);
            }
            blocks.push({ ...block, components });
        }
        printedPages.push({ ...page, blocks });
    }
    math.formulas = [...formulas];
    if (unrendered.size)
        console.warn('[preparePrintMath] Formulas left as LaTeX source in the print package:', [...unrendered]);
    return { pages: printedPages, metadata: printedMetadata, math };
}

/** Complete deferred pictures without regenerating exercises or re-rendering their formulas. */
export async function resolvePreparedPrintMolecules(
    math: PreparedPrintMath | undefined,
    capture: MoleculeRenderer,
    selected?: string[],
): Promise<PreparedPrintActivities | undefined> {
    if (!math?.molecules?.length) return math?.activities;
    const pending = new Map(math.molecules);
    const pictures = new Map<string, string | null>();
    const activities: PreparedPrintActivities = { ...math.activities };
    for (const [id, variants] of Object.entries(activities)) {
        if (selected && !selected.includes(id)) continue;
        activities[id] = { ...variants };
        for (const mode of ['document', 'worksheet'] as const) {
            const prepared = variants[mode];
            if (!prepared.activity?.preRenderedBody) continue;
            const document = parseFragment(prepared.activity.preRenderedBody);
            let missing = 0;
            let resolved = 0;
            const walk = async (node: DefaultTreeAdapterMap['node']): Promise<void> => {
                if (!('childNodes' in node)) return;
                for (const child of [...node.childNodes]) {
                    const src =
                        'attrs' in child && child.tagName === 'img'
                            ? child.attrs.find(attr => attr.name === 'src')
                            : undefined;
                    const view = src && pending.get(src.value);
                    if (src && view) {
                        resolved++;
                        if (!pictures.has(src.value)) pictures.set(src.value, await capture(view).catch(() => null));
                        const picture = pictures.get(src.value);
                        if (picture) src.value = picture;
                        else {
                            missing++;
                            // Show mode has no question without its picture; test mode retains the words.
                            const removed =
                                prepared.activity!.unnumbered && 'parentNode' in node ? node.parentNode : node;
                            if (removed && 'parentNode' in removed && removed.parentNode) {
                                const siblings = removed.parentNode.childNodes;
                                siblings.splice(siblings.indexOf(removed), 1);
                            }
                        }
                    } else await walk(child);
                }
            };
            await walk(document);
            if (!resolved) continue;
            const body = serialize(document);
            const omissions = new Map(prepared.omissions);
            if (missing) omissions.set('media-required', (omissions.get('media-required') || 0) + missing);
            activities[id][mode] = {
                activity: /class="worksheet-item"/.test(body) ? { ...prepared.activity, preRenderedBody: body } : null,
                omissions: [...omissions],
            };
        }
    }
    return activities;
}

/** Insert already-rendered heading formulas in text nodes, never in attributes, code or script data. */
export function renderPreparedPrintText(
    html: string,
    formulas: PreparedPrintMath['formulas'] = [],
): LatexPreRenderResult {
    if (!formulas.length) return { html, hasLatex: false, latexRendered: false, count: 0 };
    const fullDocument = /<!doctype|<html[\s>]/i.test(html);
    const document = fullDocument ? parse(html) : parseFragment(html);
    const replacements = [...formulas].sort(([a], [b]) => b.length - a.length);
    let count = 0;
    const walk = (node: DefaultTreeAdapterMap['node']) => {
        if (skipsMath(node)) return;
        if (!('childNodes' in node)) return;
        for (const child of [...node.childNodes]) {
            if ('value' in child) {
                let remaining = child.value;
                let output = '';
                let changed = false;
                while (remaining) {
                    const match = replacements
                        .map(([source, rendered]) => ({ source, rendered, index: remaining.indexOf(source) }))
                        .filter(item => item.index >= 0)
                        .sort((a, b) => a.index - b.index)[0];
                    if (!match) {
                        output += escapeText(remaining);
                        break;
                    }
                    output += escapeText(remaining.slice(0, match.index)) + match.rendered;
                    remaining = remaining.slice(match.index + match.source.length);
                    changed = true;
                    count++;
                }
                if (changed) {
                    const children = parseFragment(output).childNodes;
                    for (const replacement of children)
                        replacement.parentNode = node as DefaultTreeAdapterMap['parentNode'];
                    node.childNodes.splice(node.childNodes.indexOf(child), 1, ...children);
                }
            } else walk(child);
        }
    };
    walk(document);
    return { html: count ? serialize(document) : html, hasLatex: count > 0, latexRendered: count > 0, count };
}
