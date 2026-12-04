import { describe, it, expect } from 'bun:test';
import { printMetadataHasLatex, printPagesHaveLatex } from './printMath';
import { encryptDataGame } from './utils/dataGameCipher';
import type { ExportMetadata, ExportPage } from './interfaces';

/** The checks only read the printed fields; the rest of ExportMetadata does not matter here. */
const meta = (fields: Partial<ExportMetadata>) => fields as ExportMetadata;

const pages = (content: string, properties: Record<string, unknown> = {}, title = 'Page'): ExportPage[] => [
    {
        id: 'p',
        title,
        parentId: null,
        order: 0,
        blocks: [
            {
                id: 'b',
                name: 'Block',
                order: 0,
                components: [{ id: 'c', type: 'text', order: 0, content, properties }],
            },
        ],
    },
];
const game = (data: unknown) => `<div class="quext-DataGame js-hidden">${encryptDataGame(JSON.stringify(data))}</div>`;

describe('printPagesHaveLatex', () => {
    it.each(['\\(x\\)', '\\[x\\]', '$$x$$', '\\begin{align}x\\end{align}', '\\ref{eq}', '\\eqref{eq}'])(
        'finds %s, the delimiters the preview renders',
        formula => {
            expect(printPagesHaveLatex(pages(`<p>${formula}</p>`))).toBe(true);
        },
    );

    it('finds a formula in a title or deep in the properties of a JSON activity', () => {
        expect(printPagesHaveLatex(pages('<p>Text</p>', {}, 'Unit \\(1\\)'))).toBe(true);
        expect(printPagesHaveLatex(pages('', { questions: [{ options: ['a', '\\(b\\)'] }] }))).toBe(true);
    });

    it("finds a formula only a game's encrypted data holds, in any of its games", () => {
        const content = game({ question: 'No maths here' }) + game({ question: 'Solve \\(x^2=1\\)' });
        // Encrypted, the formula is not in the text a plain search reads.
        expect(content).not.toContain('\\(');
        expect(printPagesHaveLatex(pages(content))).toBe(true);
        expect(printPagesHaveLatex(pages(game({ question: 'No maths here' })))).toBe(false);
    });

    it('finds nothing in plain text, single dollar signs or pages without components', () => {
        expect(printPagesHaveLatex(pages('<p>From $5 to $9 (or less)</p>', { note: 'x [y]' }))).toBe(false);
        expect(printPagesHaveLatex([{ id: 'p', title: 'Empty', parentId: null, order: 0, blocks: [] }])).toBe(false);
        expect(printPagesHaveLatex([{ id: 'p', title: 'No blocks', parentId: null, order: 0 } as ExportPage])).toBe(
            false,
        );
        expect(printPagesHaveLatex([])).toBe(false);
    });

    it('finds saved formulas whose source has no delimiters, including encrypted games', () => {
        const saved = '<span class="exe-math-rendered" data-latex="x^2"><svg></svg></span>';
        expect(printPagesHaveLatex(pages(saved))).toBe(true);
        expect(printPagesHaveLatex(pages(game({ question: saved })))).toBe(true);
    });

    it.each([false, true])('finds generated fractions in numeric settings (encrypted: %s)', encrypted => {
        const data = JSON.stringify({ mode: 1, number: 2, min: 4, max: 4, operations: ['+'] });
        const content = `<div class="mathoperations-DataGame js-hidden">${encrypted ? encryptDataGame(data) : data}</div>`;
        const document = pages(content);
        document[0].blocks[0].components[0].type = 'mathematicaloperations';
        expect(content).not.toContain('\\(');
        expect(printPagesHaveLatex(document)).toBe(true);
    });

    it.each(['{"mode":0}', '{"mode":2}', 'broken', ''])('does not load MathJax for nonfraction settings: %s', data => {
        const document = pages(`<div class="mathoperations-DataGame">${data}</div>`);
        document[0].blocks[0].components[0].type = 'mathematicaloperations';
        expect(printPagesHaveLatex(document)).toBe(false);
    });
});

describe('printMetadataHasLatex', () => {
    it.each(['title', 'subtitle', 'footer', 'author', 'license'])('finds formulas in %s', field => {
        expect(printMetadataHasLatex(meta({ title: 'Course', [field]: 'Formula \\(x^2\\)' }))).toBe(true);
    });

    it('ignores metadata that is not printed and plain text', () => {
        expect(printMetadataHasLatex(meta({ title: 'Course', subtitle: '$5', description: '\\(not printed\\)' }))).toBe(
            false,
        );
    });
});
