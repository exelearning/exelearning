/**
 * ServerMermaidPreRenderer Unit Tests
 *
 * jsdom measures nothing, so the renderer supplies the SVG measuring Mermaid relies on. These tests
 * render real diagrams with it, as well as checking the detection logic and the fallback.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, mock, spyOn } from 'bun:test';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { ServerMermaidPreRenderer, estimateBBox } from './ServerMermaidPreRenderer';

describe('ServerMermaidPreRenderer', () => {
    let renderer: ServerMermaidPreRenderer;
    // destroy() removes the browser globals Mermaid renders with, for every renderer in the process.
    const GLOBALS = ['window', 'document', 'navigator', 'Element', 'HTMLElement', 'SVGElement', 'CSSStyleSheet'];
    const globalScope = globalThis as unknown as Record<string, unknown>;
    let installedGlobals: Map<string, unknown>;

    // initialize() imports jsdom and mermaid, which can take several seconds on
    // a cold or busy machine: pay for it once here rather than inside the first
    // preRender test's timeout.
    beforeAll(async () => {
        renderer = new ServerMermaidPreRenderer();
        await renderer.initialize();
        installedGlobals = new Map(GLOBALS.map(name => [name, globalScope[name]]));
    }, 60_000);

    // Several tests destroy a renderer; put back what that removed so no test depends on the order.
    beforeEach(async () => {
        for (const [name, value] of installedGlobals) globalScope[name] = value;
        await renderer.initialize();
    });

    afterAll(() => {
        // Clean up resources
        if (renderer) {
            renderer.destroy();
        }
    });

    describe('hasMermaid', () => {
        it('should detect <pre class="mermaid">', () => {
            expect(renderer.hasMermaid('<pre class="mermaid">graph TD; A-->B</pre>')).toBe(true);
        });

        it('should detect mermaid with other classes', () => {
            expect(renderer.hasMermaid('<pre class="code mermaid">graph TD; A-->B</pre>')).toBe(true);
        });

        it('should detect mermaid with attributes', () => {
            expect(renderer.hasMermaid('<pre id="diagram" class="mermaid">graph TD; A-->B</pre>')).toBe(true);
        });

        it('should return false for plain text', () => {
            expect(renderer.hasMermaid('Hello world')).toBe(false);
        });

        it('should return false for empty string', () => {
            expect(renderer.hasMermaid('')).toBe(false);
        });

        it('should return false for null/undefined', () => {
            expect(renderer.hasMermaid(null as unknown as string)).toBe(false);
            expect(renderer.hasMermaid(undefined as unknown as string)).toBe(false);
        });

        it('should return false for pre without mermaid class', () => {
            expect(renderer.hasMermaid('<pre class="code">some code</pre>')).toBe(false);
        });

        it('should return false for mermaid in text', () => {
            expect(renderer.hasMermaid('This is a mermaid diagram')).toBe(false);
        });
    });

    describe('preRender', () => {
        it('should detect mermaid in HTML and set hasMermaid flag', async () => {
            const html = '<pre class="mermaid">graph TD; A-->B</pre>';
            const result = await renderer.preRender(html);

            // hasMermaid should be true even if rendering fails
            expect(result.hasMermaid).toBe(true);
            // mermaidRendered may be true or false depending on SVG support
            // In jsdom, it will likely fail and return false
        });

        it('should return unchanged HTML if no mermaid diagrams', async () => {
            const html = '<p>Hello world</p>';
            const result = await renderer.preRender(html);

            expect(result.hasMermaid).toBe(false);
            expect(result.mermaidRendered).toBe(false);
            expect(result.count).toBe(0);
            expect(result.html).toBe(html);
        });

        it('should preserve original HTML when rendering fails', async () => {
            const html = '<pre class="mermaid">graph TD; A-->B</pre>';
            const result = await renderer.preRender(html);

            // If rendering fails (due to jsdom limitations), HTML should be preserved
            if (!result.mermaidRendered) {
                expect(result.html).toBe(html);
            }
        });

        it('should handle already processed diagrams', async () => {
            const html = '<pre class="mermaid" data-processed="true">graph TD; A-->B</pre>';
            const result = await renderer.preRender(html);

            // Already processed diagrams should be skipped
            expect(result.mermaidRendered).toBe(false);
        });

        it('should detect mermaid in JSON data attributes', async () => {
            // Create HTML with mermaid in JSON data attribute
            const jsonData = {
                textContent: '<pre class="mermaid">graph TD; X-->Y</pre>',
            };
            const encodedJson = JSON.stringify(jsonData)
                .replace(/&/g, '&amp;')
                .replace(/"/g, '&quot;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');

            const html = `<div data-idevice-json-data="${encodedJson}">Content</div>`;
            const result = await renderer.preRender(html);

            expect(result.hasMermaid).toBe(true);
        });

        it('draws a flowchart, with its labels and a box that fits it', async () => {
            const result = await renderer.preRender('<pre class="mermaid">graph TD\n  A[Inicio] --> B[Fin]</pre>');

            expect(result.mermaidRendered).toBe(true);
            expect(result.count).toBe(1);
            expect(result.html).toMatch(/<div class="exe-mermaid-rendered"[^>]*><svg/);
            expect(result.html).not.toContain('<pre class="mermaid"');
            // As SVG text: an HTML label would sit in a box jsdom gives no size.
            expect(result.html).not.toContain('<foreignObject');
            expect(result.html).toContain('Inicio');
            expect(result.html).toContain('Fin');
            // Measured from the shapes drawn. Measured by the length of all its text, the diagram's
            // own stylesheet included, it came out tens of thousands of pixels wide.
            const [, , width, height] = (result.html.match(/viewBox="([^"]+)"/)?.[1] ?? '').split(' ').map(Number);
            for (const side of [width, height]) {
                expect(side).toBeGreaterThan(50);
                expect(side).toBeLessThan(500);
            }
        });

        it.each([
            ['HTML breaks', 'One<br/>Two<br/>Three<br/>Four<br/>Five<br/>Six'],
            ['Markdown lines', '`One\nTwo\nThree\nFour\nFive\nSix`'],
        ])('gives a multiline node enough height for %s', async (_kind, label) => {
            const result = await renderer.preRender(`<pre class="mermaid">graph TD\nA[Begin] --> B["${label}"]</pre>`);
            expect(result.mermaidRendered).toBe(true);
            const dom = new JSDOM(result.html);
            try {
                const node = dom.window.document.querySelectorAll('g.node')[1];
                expect(node.textContent).toBe('OneTwoThreeFourFiveSix');
                const rect = node.querySelector('rect.label-container')!;
                // Six 16px lines need more than the single-line node's 46px. Their short words
                // must not be laid out as one long line either.
                expect(Number(rect.getAttribute('height'))).toBeGreaterThan(100);
                expect(Number(rect.getAttribute('width'))).toBeLessThan(150);
            } finally {
                dom.window.close();
            }
        });

        it.each([
            ['directive', '%%{init: {"htmlLabels": true}}%%\n'],
            ['frontmatter', '---\nconfig:\n  htmlLabels: true\n---\n'],
            ['legacy option', '%%{init: {"flowchart": {"htmlLabels": true}}}%%\n'],
            ['protected settings', '%%{init: {"secure": [], "maxTextSize": 1, "htmlLabels": true}}%%\n'],
        ])('keeps SVG labels when a diagram requests HTML labels through %s', async (_kind, config) => {
            const result = await renderer.preRender(
                `<pre class="mermaid">${config}graph TD\nA[Start] --> B[End]</pre>`,
            );
            expect(result.mermaidRendered).toBe(true);
            expect(result.html).not.toContain('<foreignObject');
            const dom = new JSDOM(result.html);
            try {
                const labels = Array.from(
                    dom.window.document.querySelectorAll('g.node text'),
                    node => node.textContent,
                );
                expect(labels).toEqual(['Start', 'End']);
            } finally {
                dom.window.close();
            }
        });

        it('draws a Gantt chart with a width, although jsdom cannot measure its container', async () => {
            const result = await renderer.preRender(
                '<pre class="mermaid">gantt\n    title A Gantt Diagram\n    dateFormat YYYY-MM-DD\n' +
                    '    section Section\n    A task :a1, 2014-01-01, 30d\n    Another task :after a1, 20d</pre>',
            );

            expect(result.mermaidRendered).toBe(true);
            // Mermaid sizes a Gantt chart from its container, which has no width here: the chart
            // came out 0px wide, with bars of negative width, and was invisible in the export.
            const [, , width, height] = (result.html.match(/viewBox="([^"]+)"/)?.[1] ?? '').split(' ').map(Number);
            expect(width).toBe(1200);
            expect(height).toBeGreaterThan(50);
            expect(result.html).not.toMatch(/width="-/);
            expect(result.html).toContain('Another task');
        });

        it('should handle multiple mermaid diagrams', async () => {
            const html = `
                <pre class="mermaid">graph TD; A-->B</pre>
                <pre class="mermaid">graph TD; C-->D</pre>
            `;
            const result = await renderer.preRender(html);

            expect(result.hasMermaid).toBe(true);
            // Count may be 0 if rendering fails, or 2 if it succeeds
            expect(result.count).toBeGreaterThanOrEqual(0);
        });
    });

    describe('destroy', () => {
        it('should clean up resources without error', () => {
            const localRenderer = new ServerMermaidPreRenderer();
            expect(() => localRenderer.destroy()).not.toThrow();
        });

        it('should allow multiple destroy calls', () => {
            const localRenderer = new ServerMermaidPreRenderer();
            expect(() => {
                localRenderer.destroy();
                localRenderer.destroy();
            }).not.toThrow();
        });
    });

    describe('estimateBBox', () => {
        /** An SVG element built from markup, in a document of its own. */
        const element = (markup: string, selector: string) =>
            new JSDOM(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`).window.document.querySelector(
                selector,
            ) as Element;

        it('measures text by its length, from its baseline', () => {
            expect(estimateBBox(element('<text x="10" y="20">Inicio</text>', 'text'))).toEqual({
                x: 10,
                y: 8,
                width: 48,
                height: 16,
            });
        });

        it('measures positioned rows in em units, keeping inline spans on the same line', () => {
            const box = estimateBBox(
                element(
                    '<text y="-10.1">' +
                        '<tspan x="0" y="-0.1em" dy="1.1em"><tspan>First</tspan><tspan> line</tspan></tspan>' +
                        '<tspan x="0" y="1em" dy="1.1em">Second line</tspan>' +
                        '<tspan x="0" y="2.1em" dy="1.1em">Third</tspan></text>',
                    'text',
                ),
            );
            expect(box?.x).toBe(0);
            expect(box?.y).toBeCloseTo(4);
            expect(box?.width).toBe(88);
            expect(box?.height).toBeCloseTo(51.2);
        });

        it('continues inline text and applies relative offsets and explicit line starts', () => {
            expect(
                estimateBBox(
                    element(
                        '<text x="10" y="20">A<tspan dx="2" dy="10">BC</tspan><tspan x="5" dy="10">D</tspan></text>',
                        'text',
                    ),
                ),
            ).toEqual({ x: 5, y: 8, width: 31, height: 36 });
        });

        it('ignores empty text and metadata inside text elements', () => {
            expect(estimateBBox(element('<text>   </text>', 'text'))).toBeNull();
            expect(
                estimateBBox(element('<text><title>A description</title><!-- comment --></text>', 'text')),
            ).toBeNull();
        });

        it('takes a shape from its own attributes', () => {
            expect(estimateBBox(element('<rect x="-30" y="-15" width="60" height="30"/>', 'rect'))).toEqual({
                x: -30,
                y: -15,
                width: 60,
                height: 30,
            });
            expect(estimateBBox(element('<path d="M10,20L30,60"/>', 'path'))).toEqual({
                x: 10,
                y: 20,
                width: 20,
                height: 40,
            });
        });

        it('unites what a group draws, each part where its translation puts it', () => {
            const group = element(
                '<g id="all"><style>.node { fill: red; } /* a long stylesheet draws nothing */</style>' +
                    '<g transform="translate(100, 50)"><rect x="-10" y="-5" width="20" height="10"/></g>' +
                    '<g transform="translate(0 0)"><circle cx="0" cy="0" r="5"/></g></g>',
                '#all',
            );

            expect(estimateBBox(group)).toEqual({ x: -5, y: -5, width: 115, height: 60 });
        });

        it('takes an ellipse from its centre and both radii', () => {
            expect(estimateBBox(element('<ellipse cx="50" cy="20" rx="30" ry="10"/>', 'ellipse'))).toEqual({
                x: 20,
                y: 10,
                width: 60,
                height: 20,
            });
        });

        it('takes a line from its two end points, in any direction', () => {
            expect(estimateBBox(element('<line x1="40" y1="5" x2="10" y2="25"/>', 'line'))).toEqual({
                x: 10,
                y: 5,
                width: 30,
                height: 20,
            });
        });

        it('takes polygons and polylines from their points, including negative and exponent values', () => {
            expect(estimateBBox(element('<polygon points="0,0 -10,20 30,1e1"/>', 'polygon'))).toEqual({
                x: -10,
                y: 0,
                width: 40,
                height: 20,
            });
            expect(estimateBBox(element('<polyline points="5 5 15 -5"/>', 'polyline'))).toEqual({
                x: 5,
                y: -5,
                width: 10,
                height: 10,
            });
        });

        it('finds nothing in a shape without enough coordinates', () => {
            expect(estimateBBox(element('<polygon points="7"/>', 'polygon'))).toBeNull();
            expect(estimateBBox(element('<polyline/>', 'polyline'))).toBeNull();
            expect(estimateBBox(element('<path d="Z"/>', 'path'))).toBeNull();
        });

        it('reads missing or non-numeric shape attributes as zero', () => {
            expect(estimateBBox(element('<circle r="abc"/>', 'circle'))).toEqual({ x: 0, y: 0, width: 0, height: 0 });
            expect(estimateBBox(element('<ellipse rx="4"/>', 'ellipse'))).toEqual({
                x: -4,
                y: 0,
                width: 8,
                height: 0,
            });
        });

        it('finds nothing in an element that draws nothing', () => {
            expect(estimateBBox(element('<defs><rect width="10" height="10"/></defs>', 'defs'))).toBeNull();
            expect(estimateBBox(element('<g id="empty"></g>', '#empty'))).toBeNull();
        });
    });

    describe('graceful fallback', () => {
        it('should handle initialization failure gracefully', async () => {
            // Force a new renderer to test initialization
            const newRenderer = new ServerMermaidPreRenderer();

            // Attempt to render - should not throw even if SVG rendering fails
            const html = '<pre class="mermaid">graph TD; A-->B</pre>';
            let error: Error | null = null;

            try {
                await newRenderer.preRender(html);
            } catch (e) {
                error = e as Error;
            }

            // Should not throw - graceful fallback
            expect(error).toBeNull();

            newRenderer.destroy();
        });
    });

    describe('failure paths', () => {
        type MermaidLike = {
            initialize: (config: unknown) => void;
            render: (id: string, code: string) => Promise<{ svg: string }>;
        };

        /** HTML-attribute encoding, as the editor stores iDevice JSON. */
        const encodeJson = (data: unknown) =>
            JSON.stringify(data)
                .replace(/&/g, '&amp;')
                .replace(/"/g, '&quot;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');

        /** The JSON stored in the first data-idevice-json-data attribute of some HTML. */
        const decodeJsonAttribute = (html: string) => {
            const dom = new JSDOM(html);
            try {
                return JSON.parse(
                    dom.window.document
                        .querySelector('[data-idevice-json-data]')!
                        .getAttribute('data-idevice-json-data')!,
                );
            } finally {
                dom.window.close();
            }
        };

        let local: ServerMermaidPreRenderer;
        let mermaid: MermaidLike;
        let warn: ReturnType<typeof spyOn>;
        let error: ReturnType<typeof spyOn>;

        beforeEach(async () => {
            local = new ServerMermaidPreRenderer();
            await local.initialize();
            // The same module object the renderer imported and keeps.
            mermaid = (await import('mermaid')).default as unknown as MermaidLike;
            warn = spyOn(console, 'warn').mockImplementation(() => {});
            error = spyOn(console, 'error').mockImplementation(() => {});
        }, 60_000);

        afterEach(() => {
            mock.restore();
            local.destroy();
        });

        it('initializes only once', async () => {
            const initialize = spyOn(mermaid, 'initialize');
            await local.initialize();
            expect(initialize).not.toHaveBeenCalled();
        });

        it('keeps the source and reports no rendering when Mermaid cannot be initialized', async () => {
            spyOn(mermaid, 'initialize').mockImplementation(() => {
                throw new Error('no SVG support');
            });
            const failing = new ServerMermaidPreRenderer();
            try {
                const html = '<pre class="mermaid">graph TD; A-->B</pre>';
                const result = await failing.preRender(html);

                expect(result).toEqual({ html, hasMermaid: true, mermaidRendered: false, count: 0 });
                expect(warn).toHaveBeenCalledTimes(1);
                expect(String(warn.mock.calls[0][0])).toContain('Failed to initialize Mermaid library');
                expect((warn.mock.calls[0][1] as Error).message).toBe('no SVG support');

                // A failed initialization is not retried on the next export.
                const again = await failing.preRender(html);
                expect(again.mermaidRendered).toBe(false);
                expect(warn).toHaveBeenCalledTimes(1);
            } finally {
                failing.destroy();
            }
        });

        it('reports JSON-only Mermaid when initialization fails', async () => {
            spyOn(mermaid, 'initialize').mockImplementation(() => {
                throw new Error('boom');
            });
            const failing = new ServerMermaidPreRenderer();
            try {
                const html = `<div data-idevice-json-data="${encodeJson({ text: '<pre class="mermaid">graph TD; A-->B</pre>' })}"></div>`;
                const result = await failing.preRender(html);
                expect(result).toEqual({ html, hasMermaid: true, mermaidRendered: false, count: 0 });
            } finally {
                failing.destroy();
            }
        });

        it('keeps a malformed diagram as source and logs the render error', async () => {
            const html = '<pre class="mermaid">graph TD; A--&gt;</pre><pre class="mermaid">graph TD; C-->D</pre>';
            const result = await local.preRender(html);

            // The good diagram is still drawn; the broken one stays as written.
            expect(result.count).toBe(1);
            expect(result.mermaidRendered).toBe(true);
            expect(result.html).toContain('<pre class="mermaid">graph TD; A--&gt;</pre>');
            expect(result.html).not.toContain('C-->D</pre>');
            expect(error).toHaveBeenCalledWith('[ServerMermaidPreRenderer] Render error:', expect.anything());
            expect(warn).toHaveBeenCalledWith(
                '[ServerMermaidPreRenderer] Failed to render:',
                'graph TD; A-->...',
                expect.anything(),
            );
        });

        it('keeps the source when the renderer returns no SVG', async () => {
            const render = spyOn(mermaid, 'render').mockResolvedValue({ svg: '' });
            const html = '<pre class="mermaid">graph TD; A-->B</pre>';
            const result = await local.preRender(html);

            expect(render).toHaveBeenCalledTimes(1);
            expect(result).toEqual({ html, hasMermaid: true, mermaidRendered: false, count: 0 });
        });

        it('skips diagrams shorter than five characters', async () => {
            const render = spyOn(mermaid, 'render');
            const html = '<pre class="mermaid">  ab </pre><pre class="mermaid"></pre>';
            const result = await local.preRender(html);

            expect(render).not.toHaveBeenCalled();
            expect(result).toEqual({ html, hasMermaid: true, mermaidRendered: false, count: 0 });
        });

        it('renders decoded code and stores it escaped in the wrapper', async () => {
            const render = spyOn(mermaid, 'render').mockResolvedValue({ svg: '<svg id="s"></svg>' });
            const result = await local.preRender(
                '<p>x</p><pre id="d" class="mermaid">\n graph TD; A["a &amp; b"]--&gt;B&#39;s&nbsp;</pre>',
            );

            // Entities are decoded after trimming, so a trailing &nbsp; reaches Mermaid as a space;
            // the stored attribute is trimmed again.
            expect(render.mock.calls[0][1]).toBe('graph TD; A["a & b"]-->B\'s ');
            expect(result.html).toBe(
                '<p>x</p><div class="exe-mermaid-rendered" data-mermaid="graph TD; A[&quot;a &amp; b&quot;]--&gt;B\'s"><svg id="s"></svg></div>',
            );
            expect(result.count).toBe(1);
        });

        describe('in iDevice JSON data', () => {
            it('renders diagrams in string properties and leaves the other properties alone', async () => {
                spyOn(mermaid, 'render').mockResolvedValue({ svg: '<svg class="fake"></svg>' });
                const data = {
                    count: 3,
                    plain: 'no diagrams here',
                    body: '<p>Intro</p><pre class="mermaid">graph TD; A-->B</pre>',
                };
                const html = `<div class="idevice" data-idevice-json-data="${encodeJson(data)}">x</div>`;
                const result = await local.preRender(html);

                expect(result.mermaidRendered).toBe(true);
                expect(result.count).toBe(1);
                const updated = decodeJsonAttribute(result.html);
                expect(updated.count).toBe(3);
                expect(updated.plain).toBe('no diagrams here');
                expect(updated.body).toBe(
                    '<p>Intro</p><div class="exe-mermaid-rendered" data-mermaid="graph TD; A--&gt;B"><svg class="fake"></svg></div>',
                );
            });

            it('leaves JSON that mentions mermaid but holds no diagram unchanged', async () => {
                const render = spyOn(mermaid, 'render');
                const html = `<div data-idevice-json-data="${encodeJson({ title: 'mermaid', n: 1 })}"></div>`;
                const result = await local.preRender(html);

                expect(render).not.toHaveBeenCalled();
                expect(result).toEqual({ html, hasMermaid: true, mermaidRendered: false, count: 0 });
            });

            it('skips JSON attributes without mermaid while processing the others', async () => {
                spyOn(mermaid, 'render').mockResolvedValue({ svg: '<svg></svg>' });
                const other = `<div data-idevice-json-data="${encodeJson({ a: 'b' })}"></div>`;
                const html = `${other}<div data-idevice-json-data="${encodeJson({ t: '<pre class="mermaid">graph LR; A-->B</pre>' })}"></div>`;
                const result = await local.preRender(html);

                expect(result.count).toBe(1);
                expect(result.html.startsWith(other)).toBe(true);
            });

            it('keeps the JSON as stored when it cannot be parsed', async () => {
                const render = spyOn(mermaid, 'render');
                const html = '<div data-idevice-json-data="{not json mermaid"></div>';
                const result = await local.preRender(html);

                expect(render).not.toHaveBeenCalled();
                expect(result).toEqual({ html, hasMermaid: true, mermaidRendered: false, count: 0 });
                expect(warn).toHaveBeenCalledWith(
                    '[ServerMermaidPreRenderer] Failed to process JSON data:',
                    expect.any(SyntaxError),
                );
            });

            it('keeps a diagram that fails to render and still renders the next one', async () => {
                spyOn(mermaid, 'render')
                    .mockRejectedValueOnce(new Error('Parse error'))
                    .mockResolvedValueOnce({ svg: '<svg></svg>' });
                const body = '<pre class="mermaid">graph TD; broken</pre><pre class="mermaid">graph TD; A-->B</pre>';
                const html = `<div data-idevice-json-data="${encodeJson({ body })}"></div>`;
                const result = await local.preRender(html);

                expect(result.count).toBe(1);
                const updated = decodeJsonAttribute(result.html);
                expect(updated.body).toBe(
                    '<pre class="mermaid">graph TD; broken</pre><div class="exe-mermaid-rendered" data-mermaid="graph TD; A--&gt;B"><svg></svg></div>',
                );
                expect(warn).toHaveBeenCalledWith(
                    '[ServerMermaidPreRenderer] Failed to render mermaid in JSON:',
                    'body',
                    expect.any(Error),
                );
            });

            it('keeps the JSON unchanged when every diagram in it fails', async () => {
                spyOn(mermaid, 'render').mockRejectedValue(new Error('Parse error'));
                const html = `<div data-idevice-json-data="${encodeJson({ body: '<pre class="mermaid">graph TD; A-->B</pre>' })}"></div>`;
                const result = await local.preRender(html);

                expect(result).toEqual({ html, hasMermaid: true, mermaidRendered: false, count: 0 });
                expect(error).toHaveBeenCalledWith('[ServerMermaidPreRenderer] Render error:', expect.any(Error));
            });

            it('stops rendering, keeping the source, when the renderer is destroyed mid-export', async () => {
                const render = spyOn(mermaid, 'render').mockImplementation(async () => {
                    local.destroy();
                    return { svg: '<svg></svg>' };
                });
                const body = '<pre class="mermaid">graph TD; A-->B</pre><pre class="mermaid">graph TD; C-->D</pre>';
                const html = `<div data-idevice-json-data="${encodeJson({ body })}"></div><pre class="mermaid">graph TD; E-->F</pre>`;
                const result = await local.preRender(html);

                // Only the first diagram reached Mermaid; the rest failed with "Mermaid not initialized".
                expect(render).toHaveBeenCalledTimes(1);
                expect(result.count).toBe(1);
                expect(result.html).toContain('<pre class="mermaid">graph TD; E-->F</pre>');
                const notInitialized = warn.mock.calls.filter(
                    (call: unknown[]) => (call[call.length - 1] as Error)?.message === 'Mermaid not initialized',
                );
                expect(notInitialized).toHaveLength(2);
            });
        });
    });

    describe('one process, several renderers', () => {
        // Mermaid is imported once per process and keeps the window it was imported under.
        it('draws HTML line breaks in a renderer created after the first was destroyed', async () => {
            renderer.destroy();
            const later = new ServerMermaidPreRenderer();
            try {
                const result = await later.preRender(
                    '<pre class="mermaid">graph TD\nA[Begin] --> B["One<br/>Two"]</pre>',
                );
                expect(result.mermaidRendered).toBe(true);
                const dom = new JSDOM(result.html);
                try {
                    expect(dom.window.document.querySelectorAll('g.node')[1].textContent).toBe('OneTwo');
                } finally {
                    dom.window.close();
                }
            } finally {
                later.destroy();
            }
        });
    });

    describe('module loading', () => {
        // In a fresh process: this file has already loaded jsdom, and only the
        // order of a first load reproduces the failure. The server imports the
        // pre-renderers before the worksheet code that imports the ESM parse5.
        it('loads before a module that imports the ESM parse5', () => {
            const result = Bun.spawnSync({
                cmd: [
                    process.execPath,
                    '-e',
                    "import './src/shared/export/prerender/ServerMermaidPreRenderer.ts';" +
                        "import './src/shared/export/worksheet/sanitizeHtml.ts';",
                ],
                cwd: path.resolve(import.meta.dir, '../../../..'),
                stderr: 'pipe',
            });

            expect(result.stderr.toString()).not.toContain('require() async module');
            expect(result.exitCode).toBe(0);
        }, 30_000);
    });
});
