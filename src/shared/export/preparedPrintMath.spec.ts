import { describe, expect, it, spyOn } from 'bun:test';
import { preparePrintMath, renderPreparedPrintText, resolvePreparedPrintMolecules } from './preparedPrintMath';
import { ServerLatexPreRenderer } from './prerender/ServerLatexPreRenderer';
import { WorksheetExporter } from './exporters/WorksheetExporter';
import { applyActivityMode } from './exporters/printActivityModes';
import { encryptDataGame } from './utils/dataGameCipher';
import { getWorksheetAdapter } from './worksheet/adapters/registry';
import { sanitizeHtml } from './worksheet/sanitizeHtml';
import { captureMolecules } from './worksheet/moleculeCapture';
import type { ExportDocument, ExportMetadata, ExportPage } from './interfaces';

const formula = String.raw`\(x^2\)`;
/** The specs only set the printed fields; the rest of ExportMetadata does not matter here. */
const meta = (fields: Partial<ExportMetadata> = {}) => fields as ExportMetadata;
const metadata = meta({
    title: `Course ${formula}`,
    subtitle: `Subtitle ${formula}`,
    footer: `<p>${formula}</p>`,
});
function pages(
    type = 'mathematicaloperations',
    content = '<div class="mathoperations-DataGame">{"mode":1,"number":2,"min":2,"max":9,"operations":"1000"}</div>',
): ExportPage[] {
    return [
        {
            id: 'page',
            title: `Page ${formula}`,
            parentId: null,
            order: 0,
            properties: { titlePage: `Heading ${formula}` },
            blocks: [
                {
                    id: 'block',
                    name: `Exercise ${formula}`,
                    order: 0,
                    components: [{ id: 'activity', type, order: 0, content, properties: {} }],
                },
            ],
        },
    ];
}
function hooks() {
    const renderer = new ServerLatexPreRenderer();
    return {
        preRenderLatex: (html: string) => renderer.preRender(html),
        preRenderDataGameLatex: (html: string) => renderer.preRenderDataGameLatex(html),
    };
}

describe('prepared print math', () => {
    it('renders generated fractions once, then reuses accessible output in all modes without a renderer', async () => {
        const source = pages();
        const before = JSON.stringify(source);
        const prepared = await preparePrintMath(source, metadata, hooks(), new Map([['Operation', 'Operación']]));
        expect(JSON.stringify(source)).toBe(before);
        const body = prepared.math.activities.activity.document.activity?.preRenderedBody || '';
        expect(body).toContain('<svg');
        expect(body).toContain('<math');
        expect(body).toContain('Operación');
        const worksheetBody = prepared.math.activities.activity.worksheet.activity?.preRenderedBody || '';
        // SVG identifiers differ between conversions, while the same exercise is retained.
        expect([...worksheetBody.matchAll(/data-latex="([^"]*)"/g)].map(match => match[1])).toEqual(
            [...body.matchAll(/data-latex="([^"]*)"/g)].map(match => match[1]),
        );
        for (const mode of ['in-place', 'appendix'] as const) {
            const result = applyActivityMode(prepared.pages, mode, { preparedActivities: prepared.math.activities });
            const html = result
                .flatMap(page => page.blocks.flatMap(block => block.components.map(c => c.content)))
                .join('');
            expect(html).toContain(body);
            expect(html).not.toContain('tex-mml-svg.js');
            expect(
                applyActivityMode(prepared.pages, mode, {
                    preparedActivities: prepared.math.activities,
                    selectedActivities: [],
                })[0].blocks,
            ).toEqual([]);
        }
        const document: ExportDocument = { getMetadata: () => prepared.metadata, getNavigation: () => prepared.pages };
        const result = await new WorksheetExporter(document).generate({
            preparedActivities: prepared.math.activities,
            preRenderLatex: async html => renderPreparedPrintText(html, prepared.math.formulas),
        });
        expect(result.success).toBe(true);
        expect(result.html).toContain(worksheetBody);
        expect(result.html).toContain('<h1 class="worksheet-title">Course <span class="exe-math-rendered"');
        result.dispose?.();
    });

    it('prepares encrypted question formulas and preserves original data, omissions and selections', async () => {
        const content = `<div class="adivina-DataGame">${encryptDataGame(
            JSON.stringify({
                percentageShow: 0,
                wordsGame: [
                    { word: 'square', definition: formula, type: 0 },
                    { word: 'audio', definition: '', type: 2 },
                ],
            }),
        )}</div>`;
        const source = pages('guess', content);
        const prepared = await preparePrintMath(source, meta(), hooks());
        expect(prepared.math.activities.activity.document.activity?.preRenderedBody).toContain('<math');
        expect(source[0].blocks[0].components[0].content).toBe(content);
        const document: ExportDocument = { getMetadata: () => meta(), getNavigation: () => prepared.pages };
        const model = await new WorksheetExporter(document).buildModel({
            preparedActivities: prepared.math.activities,
        });
        expect(model.unsupported).toMatchObject([{ reason: 'media-required' }]);
        expect(
            (
                await new WorksheetExporter(document).buildModel({
                    preparedActivities: prepared.math.activities,
                    selectedActivities: [],
                })
            ).pages,
        ).toEqual([]);
    });

    it('renders heading formulas only in printed text and leaves attributes, scripts and code intact', () => {
        const rendered = '<span class="exe-math-rendered"><svg></svg><math><mi>x</mi></math></span>';
        const html = `<!doctype html><html><head><title>${formula}</title></head><body><h1 title="${formula}">Before ${formula} after ${formula}</h1><script>"${formula}"</script><pre>${formula}</pre><code>${formula}</code><noscript>${formula}</noscript></body></html>`;
        const result = renderPreparedPrintText(html, [
            [formula, rendered],
            ['unmatched', 'ignored'],
        ]);
        expect(result.count).toBe(2);
        expect(result.html).toContain(`title="${formula}"`);
        expect(result.html).toContain(`<title>${formula}</title>`);
        expect(result.html).toContain(`<script>"${formula}"</script>`);
        expect(result.html).toContain(`<pre>${formula}</pre>`);
        expect(result.html).toContain(`<noscript>${formula}</noscript>`);
        expect(result.html).toContain(`Before ${rendered} after ${rendered}`);
        expect(renderPreparedPrintText(result.html, [[formula, rendered]]).html).toBe(result.html);
        expect(renderPreparedPrintText('plain', [[formula, rendered]]).html).toBe('plain');
        expect(renderPreparedPrintText('plain').count).toBe(0);
        expect(renderPreparedPrintText(`${formula} & more`, [[formula, rendered]]).html).toContain(
            `${rendered} &amp; more`,
        );
    });

    it('keeps exporting when formulas cannot be pre-rendered, leaving them as LaTeX source', async () => {
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            // No renderer, one that is not ready and one that fails: the package is still built.
            for (const options of [
                {},
                { preRenderLatex: async (html: string) => ({ html, hasLatex: true, latexRendered: false, count: 0 }) },
                {
                    preRenderLatex: async () => {
                        throw new Error('engine unavailable');
                    },
                    preRenderDataGameLatex: async () => {
                        throw new Error('engine unavailable');
                    },
                },
            ]) {
                const prepared = await preparePrintMath(pages(), metadata, options);
                expect(prepared.math.activities.activity.document.activity?.preRenderedBody).toContain(String.raw`\(`);
                expect(prepared.math.formulas).toEqual([]);
                expect(prepared.metadata.footer).toBe(metadata.footer);
            }
            // What the renderer leaves alone on purpose stays as source, next to a formula it draws.
            for (const kept of [
                String.raw`<p>\(x <strong>+</strong> y\)</p>`,
                String.raw`<p>Type \( to open a formula</p>`,
                String.raw`<noscript>\(x\)</noscript>`,
                '<p>Costs 5$$</p>',
            ]) {
                const result = await preparePrintMath(pages('text', `<p>${formula}</p>${kept}`), meta(), hooks());
                const content = result.pages[0].blocks[0].components[0].content;
                expect(content).toContain(kept);
                expect(content).toContain('<svg');
            }
            expect(warn.mock.calls.some(([message]) => String(message).includes('left as LaTeX source'))).toBe(true);
        } finally {
            warn.mockRestore();
        }
    });

    it('leaves an activity to print-time conversion when its preparation fails', async () => {
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const source = pages();
            // A failure outside the adapter, which reports its own, must not take the export down.
            Object.defineProperty(source[0].blocks[0].components[0], 'properties', {
                enumerable: true,
                get: () => {
                    throw new Error('unreadable');
                },
            });
            const prepared = await preparePrintMath(source, meta(), hooks());
            expect(prepared.math.activities).toEqual({});
            expect(prepared.math.molecules).toBeUndefined();
            expect(prepared.pages[0].blocks[0].components[0]).toBe(source[0].blocks[0].components[0]);
            expect(warn.mock.calls.some(([message]) => String(message).includes('Could not prepare'))).toBe(true);
        } finally {
            warn.mockRestore();
        }
    });

    it('renders heading formulas wherever printing trims, numbers or combines the heading', async () => {
        const source = pages();
        source[0].title = `  Page ${formula} `;
        source[0].blocks[0].name = ` Exercise ${formula}  `;
        // A prime is escaped as &#39; before rendering; the source must still be found.
        const derivative = String.raw`\(f'(x)\)`;
        const prepared = await preparePrintMath(source, meta({ title: `Course ${derivative} ${formula} ` }), hooks());
        // One rendering per formula, whatever surrounds it.
        expect(prepared.math.formulas.map(([source]) => source)).toEqual([derivative, formula]);
        const print = async (html: string) => renderPreparedPrintText(html, prepared.math.formulas);
        const document: ExportDocument = { getMetadata: () => prepared.metadata, getNavigation: () => prepared.pages };
        const result = await new WorksheetExporter(document).generate({
            preparedActivities: prepared.math.activities,
            preRenderLatex: print,
        });
        expect(result.html).toMatch(/worksheet-title">\s*Course <span class="exe-math-rendered"[\s\S]*?<\/span> <span/);
        expect(result.html).toMatch(/worksheet-page-title">\s*Page <span class="exe-math-rendered"/);
        expect(result.html).toMatch(/worksheet-activity-title">\s*Exercise <span class="exe-math-rendered"/);
        result.dispose?.();
        const appendix = applyActivityMode(prepared.pages, 'appendix', { preparedActivities: prepared.math.activities })
            .flatMap(page => page.blocks.flatMap(block => block.components.map(c => c.content)))
            .join('');
        expect((await print(appendix)).html).toMatch(/1\. Exercise <span class="exe-math-rendered"/);
    });

    it('ignores delimiters in attributes, code and already rendered formulas', async () => {
        const html = `<p title="${formula}">Example</p><pre>${formula}</pre><code>${formula}</code><span class="exe-math-rendered" data-latex="${formula}"><svg></svg><math><mi>x</mi></math></span>`;
        const source = pages('text', html);
        source[0].title = '';
        source[0].properties = {};
        source[0].blocks[0].name = '';
        const result = await preparePrintMath(source, meta());
        expect(result.pages[0].blocks[0].components[0].content).toBe(html);
    });

    it('keeps delimiters in the lookup when a renderer returns a bare data-latex expression', async () => {
        const heading = `The value x^2 is written as ${formula}`;
        const markup = '<span class="exe-math-rendered" data-latex="x^2"><svg></svg><math></math></span>';
        const prepared = await preparePrintMath([], meta({ title: heading }), {
            preRenderLatex: async () => ({ html: markup, hasLatex: true, latexRendered: true, count: 1 }),
        });
        expect(prepared.math.formulas.map(([source]) => source)).toEqual([formula]);
        const printed = renderPreparedPrintText(`<h1>${heading}</h1>`, prepared.math.formulas);
        expect(printed.count).toBe(1);
        expect(printed.html).toContain(`The value x^2 is written as ${markup}`);
    });

    it.each([
        'text',
        'image-gallery',
        'magnifier',
        'casestudy',
        'markdown-text',
        'three-d-viewer',
        'three-sixty-viewer',
    ])('renders the rich text of unadapted %s JSON and preserves its labels, even with inline markup', async type => {
        expect(getWorksheetAdapter(type)).toBeUndefined();
        const source = pages(type, `<p>${formula}</p>`);
        // An iDevice may place a label in an attribute, such as a button's value="".
        const labels = {
            textFeedbackInput: `<em>Show ${formula}</em>`,
            textInfoDurationTextInput: `<em>${formula} minutes</em>`,
            textInfoParticipantsTextInput: `<em>${formula} students</em>`,
        };
        const properties = {
            ...labels,
            history: `<p>${formula}</p>`,
            activities: [{ activity: `<p>${formula}</p>`, buttonCaption: `<em>Show ${formula}</em>` }],
        };
        source[0].blocks[0].components[0].properties = properties;
        const snapshot = JSON.stringify(properties);
        const prepared = await preparePrintMath(source, meta(), hooks());
        const printed = prepared.pages[0].blocks[0].components[0];
        expect(printed.properties).toMatchObject(labels);
        expect(printed.properties?.history).toContain('<svg');
        expect(printed.properties?.activities).toEqual([
            { activity: expect.stringContaining('<svg'), buttonCaption: `<em>Show ${formula}</em>` },
        ]);
        expect(printed.content).toContain('<svg');
        // The editing data is never rewritten.
        expect(JSON.stringify(properties)).toBe(snapshot);
    });

    it('preserves saved pictures, defers missing molecules and reports failures without losing formulas', async () => {
        const content = `<div class="dmole-DataGame">${encryptDataGame(
            JSON.stringify({
                activityMode: 'test',
                selectsGame: [
                    {
                        modelData: '1\nHydrogen\nH 0 0 0',
                        modelFormat: 'xyz',
                        quextion: formula,
                        options: ['H', 'O'],
                        numberOptions: 2,
                        typeSelect: 0,
                    },
                ],
            }),
        )}</div>`;
        const source = pages('3dmol', content);
        const image = 'data:image/png;base64,aGVsbG8=';
        const captured = await preparePrintMath(
            pages('3dmol', await captureMolecules(content, async () => image)),
            meta(),
            hooks(),
        );
        expect(captured.math.activities.activity.document.activity?.preRenderedBody).toContain(image);
        expect(captured.math.activities.activity.worksheet.activity?.preRenderedBody).toContain('<math');
        const withoutCapture = await preparePrintMath(source, meta(), hooks());
        expect(withoutCapture.math.molecules).toHaveLength(1);
        const original = JSON.stringify(withoutCapture.math);
        let captures = 0;
        const recovered = await resolvePreparedPrintMolecules(withoutCapture.math, async view => {
            expect(view.modelFormat).toBe('xyz');
            captures++;
            return image;
        });
        expect(captures).toBe(1);
        expect(recovered?.activity.document.activity?.preRenderedBody).toContain(image);
        expect(recovered?.activity.document.activity?.preRenderedBody).toContain('<math');
        expect(recovered?.activity.worksheet.activity?.preRenderedBody).not.toContain('#exe-print-molecule');
        expect(JSON.stringify(withoutCapture.math)).toBe(original);
        const unavailable = await resolvePreparedPrintMolecules(withoutCapture.math, async () => {
            throw new Error('no WebGL');
        });
        expect(unavailable?.activity.document.omissions).toEqual([['media-required', 1]]);
        expect(unavailable?.activity.document.activity?.preRenderedBody).toContain('<math');
        expect(unavailable?.activity.document.activity?.preRenderedBody).not.toContain('<img');
        let unused = 0;
        const excluded = await resolvePreparedPrintMolecules(withoutCapture.math, async () => {
            unused++;
            return image;
        }, []);
        expect(unused).toBe(0);
        expect(excluded).toEqual(withoutCapture.math.activities);
        expect(await resolvePreparedPrintMolecules(undefined, async () => image)).toBeUndefined();
        expect(await resolvePreparedPrintMolecules(captured.math, async () => image)).toBe(captured.math.activities);
    });

    it('omits an unavailable molecule in show mode while retaining other prepared activities', async () => {
        const source = pages(
            '3dmol',
            `<div class="dmole-DataGame">${encryptDataGame(
                JSON.stringify({
                    activityMode: 'show',
                    selectsGame: [{ modelData: 'model', description: formula }],
                }),
            )}</div>`,
        );
        source[0].blocks[0].components.push({ ...pages()[0].blocks[0].components[0], id: 'fractions' });
        const prepared = await preparePrintMath(source, meta(), hooks());
        const resolved = await resolvePreparedPrintMolecules(prepared.math, async () => null);
        expect(resolved?.activity.document.activity).toBeNull();
        expect(resolved?.activity.document.omissions).toEqual([['media-required', 1]]);
        expect(resolved?.fractions).toEqual(prepared.math.activities.fractions);
    });

    it('preserves null adapters and their omission reports', async () => {
        const source = pages(
            'guess',
            `<div class="adivina-DataGame">${encryptDataGame(
                JSON.stringify({
                    wordsGame: [{ type: 2, definition: formula, word: 'audio' }],
                }),
            )}</div>`,
        );
        const prepared = await preparePrintMath(source, meta(), hooks());
        expect(prepared.math.activities.activity.document.activity).toBeNull();
        expect(prepared.math.activities.activity.document.omissions).toEqual([['media-required', 1]]);
    });

    it('keeps ordinary activities dynamic and does not require a renderer for plain content', async () => {
        const source = pages(
            'mathematicaloperations',
            '<div class="mathoperations-DataGame">{"mode":0,"number":2}</div>',
        );
        source[0].title = 'Page';
        source[0].properties = {};
        source[0].blocks[0].name = 'Exercise';
        expect((await preparePrintMath(source, meta())).math.activities).toEqual({});
        expect((await preparePrintMath([{ ...source[0], blocks: [] }], meta())).math.formulas).toEqual([]);
    });

    it('renders body, footer and nested rich text formulas, never plain values or literal fields', async () => {
        const source = pages('casestudy', `<p>${formula}</p>`);
        const rich = `<p>${formula}</p>`;
        source[0].blocks[0].components[0].properties = {
            history: rich,
            activities: [{ activity: rich, feedback: rich, buttonCaption: `Show ${formula}`, value: 2, missing: null }],
            codeAccess: rich,
            buttonText: rich,
            wrongAnswersValue: rich,
        };
        const result = await preparePrintMath(source, metadata, hooks());
        const component = result.pages[0].blocks[0].components[0];
        expect(component.content).toContain('<svg');
        expect(component.properties?.history).toContain('<svg');
        expect(component.properties?.activities).toEqual([
            {
                activity: expect.stringContaining('<svg'),
                feedback: expect.stringContaining('<svg'),
                // casestudy places its button caption in value="", where markup would break the tag.
                buttonCaption: `Show ${formula}`,
                value: 2,
                missing: null,
            },
        ]);
        // Compared or used verbatim at runtime, whatever they hold.
        for (const key of ['codeAccess', 'buttonText', 'wrongAnswersValue'])
            expect(component.properties?.[key]).toBe(rich);
        expect(result.metadata.footer).toContain('<math');
    });

    it('recovers saved formula source through sanitization without admitting SVG or author HTML', () => {
        expect(
            sanitizeHtml(
                '<span class="exe-math-rendered" data-latex="x^2"><svg onload="bad()"></svg><math></math></span>',
            ),
        ).toBe(formula);
        expect(sanitizeHtml(`<span class="exe-math-rendered" data-latex="${formula}"><svg></svg></span>`)).toBe(
            formula,
        );
        expect(
            sanitizeHtml(
                '<span class="exe-math-rendered" data-display="block" data-latex="&lt;img onerror=bad()&gt;"><svg></svg></span>',
            ),
        ).toContain('&lt;img');
    });
});
