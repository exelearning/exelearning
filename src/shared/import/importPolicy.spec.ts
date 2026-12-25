/**
 * Tests for the shared ELP/ELPX import policy.
 *
 * This module is the single source of truth for decompression limits across
 * every runtime (hosted web, server, CLI, static PWA, embedded, Electron
 * desktop) and for the desktop-compatibility check used by the ELPX export
 * warning. The conservative defaults must stay conservative; only the desktop
 * runtime receives the larger, explicit policy.
 */
import { describe, it, expect } from 'bun:test';
import { DOMParser, type Element, type Node } from '@xmldom/xmldom';

import {
    CONSERVATIVE_ZIP_LIMITS,
    DESKTOP_ZIP_LIMITS,
    DESKTOP_CONFIRM_ENTRY_BYTES,
    getZipLimitsForRuntime,
    validateZipLimits,
    assertInspectionWithinLimits,
    exceedsNodeLimit,
    firstTagName,
    getDesktopExportCompatibility,
    formatBytes,
    ImportCancelledError,
    limitParser,
    ZipLimitError,
} from './importPolicy';

const MiB = 1024 * 1024;

describe('conservative vs desktop limits', () => {
    it('keeps the conservative defaults at 200 MiB per entry / 500 MiB total / 10000 entries', () => {
        expect(CONSERVATIVE_ZIP_LIMITS.maxEntryBytes).toBe(200 * MiB);
        expect(CONSERVATIVE_ZIP_LIMITS.maxTotalBytes).toBe(500 * MiB);
        expect(CONSERVATIVE_ZIP_LIMITS.maxEntries).toBe(10000);
    });

    it('raises the byte and node caps for desktop, keeping the entry-count cap conservative', () => {
        expect(DESKTOP_ZIP_LIMITS.maxEntryBytes).toBeGreaterThan(CONSERVATIVE_ZIP_LIMITS.maxEntryBytes);
        expect(DESKTOP_ZIP_LIMITS.maxTotalBytes).toBeGreaterThan(CONSERVATIVE_ZIP_LIMITS.maxTotalBytes);
        expect(DESKTOP_ZIP_LIMITS.maxNodes).toBeGreaterThan(CONSERVATIVE_ZIP_LIMITS.maxNodes);
        expect(DESKTOP_ZIP_LIMITS.maxEntries).toBe(CONSERVATIVE_ZIP_LIMITS.maxEntries);
    });

    it('admits twice the largest real documents: 235,000 nodes everywhere and 1,110,000 on desktop', () => {
        expect(CONSERVATIVE_ZIP_LIMITS.maxNodes).toBeGreaterThan(2 * 235_000);
        expect(DESKTOP_ZIP_LIMITS.maxNodes).toBeGreaterThan(2 * 1_110_000);
    });

    it('lets desktop accept a document that the conservative policy refuses', () => {
        const xml = '<br/>'.repeat(CONSERVATIVE_ZIP_LIMITS.maxNodes + 1);
        expect(exceedsNodeLimit(xml, 'text/xml', CONSERVATIVE_ZIP_LIMITS.maxNodes)).toBe(true);
        expect(exceedsNodeLimit(xml, 'text/xml', DESKTOP_ZIP_LIMITS.maxNodes)).toBe(false);
    });

    it('lets desktop accept the reported ~360 MiB real-world asset', () => {
        expect(DESKTOP_ZIP_LIMITS.maxEntryBytes).toBeGreaterThanOrEqual(360 * MiB);
    });

    it('asks for desktop confirmation exactly at the conservative per-entry threshold', () => {
        expect(DESKTOP_CONFIRM_ENTRY_BYTES).toBe(CONSERVATIVE_ZIP_LIMITS.maxEntryBytes);
    });
});

describe('getZipLimitsForRuntime', () => {
    it('returns conservative limits for hosted/server/CLI/static/embedded', () => {
        expect(getZipLimitsForRuntime('hosted')).toEqual(CONSERVATIVE_ZIP_LIMITS);
    });

    it('returns the explicit desktop policy for the desktop runtime', () => {
        expect(getZipLimitsForRuntime('desktop')).toEqual(DESKTOP_ZIP_LIMITS);
    });
});

describe('validateZipLimits', () => {
    it('accepts a valid full limits object', () => {
        const limits = { maxTotalBytes: 10, maxEntryBytes: 5, maxEntries: 3, maxNodes: 1 };
        expect(validateZipLimits(limits)).toEqual(limits);
    });

    it.each([
        ['negative entry bytes', { maxTotalBytes: 10, maxEntryBytes: -1, maxEntries: 3 }],
        ['zero total bytes', { maxTotalBytes: 0, maxEntryBytes: 5, maxEntries: 3 }],
        ['NaN entry bytes', { maxTotalBytes: 10, maxEntryBytes: Number.NaN, maxEntries: 3 }],
        ['infinite total bytes', { maxTotalBytes: Number.POSITIVE_INFINITY, maxEntryBytes: 5, maxEntries: 3 }],
        ['non-integer entry count', { maxTotalBytes: 10, maxEntryBytes: 5, maxEntries: 2.5 }],
        ['zero entry count', { maxTotalBytes: 10, maxEntryBytes: 5, maxEntries: 0 }],
        ['entry larger than total (inconsistent)', { maxTotalBytes: 4, maxEntryBytes: 5, maxEntries: 3 }],
        ['infinite node count', { maxTotalBytes: 10, maxEntryBytes: 5, maxEntries: 3, maxNodes: Infinity }],
        ['fractional node count', { maxTotalBytes: 10, maxEntryBytes: 5, maxEntries: 3, maxNodes: 1.5 }],
    ])('rejects %s', (_label, limits) => {
        expect(() => validateZipLimits({ maxNodes: 1, ...limits })).toThrow();
    });
});

describe('assertInspectionWithinLimits', () => {
    const limits = { maxTotalBytes: 100, maxEntryBytes: 40, maxEntries: 3, maxNodes: 1 };
    const inspect = (entries: { name: string; size: number }[]) => ({
        entries,
        totalBytes: entries.reduce((sum, e) => sum + e.size, 0),
        entryCount: entries.length,
        largestEntry: entries.reduce<{ name: string; size: number } | null>(
            (max, e) => (max === null || e.size > max.size ? e : max),
            null,
        ),
    });

    it('does not throw when the archive is within limits', () => {
        expect(() => assertInspectionWithinLimits(inspect([{ name: 'a', size: 40 }]), limits, 'archive')).not.toThrow();
    });

    it('accepts an entry exactly equal to the per-entry limit (> comparison)', () => {
        expect(() => assertInspectionWithinLimits(inspect([{ name: 'a', size: 40 }]), limits, 'archive')).not.toThrow();
    });

    it('rejects an entry one byte over the per-entry limit with structured details', () => {
        try {
            assertInspectionWithinLimits(inspect([{ name: 'big.mp4', size: 41 }]), limits, 'archive');
            throw new Error('expected ZipLimitError');
        } catch (err) {
            expect(err).toBeInstanceOf(ZipLimitError);
            const details = (err as ZipLimitError).details;
            expect(details.kind).toBe('entry-size');
            expect(details.entryName).toBe('big.mp4');
            expect(details.actualValue).toBe(41);
            expect(details.limitValue).toBe(40);
            expect(details.archiveLabel).toBe('archive');
        }
    });

    it('rejects when cumulative size exceeds the total limit', () => {
        try {
            assertInspectionWithinLimits(
                inspect([
                    { name: 'a', size: 40 },
                    { name: 'b', size: 40 },
                    { name: 'c', size: 40 },
                ]),
                limits,
                'archive',
            );
            throw new Error('expected ZipLimitError');
        } catch (err) {
            expect((err as ZipLimitError).details.kind).toBe('total-size');
        }
    });

    it('rejects when the entry count exceeds the cap', () => {
        try {
            assertInspectionWithinLimits(
                inspect([
                    { name: 'a', size: 1 },
                    { name: 'b', size: 1 },
                    { name: 'c', size: 1 },
                    { name: 'd', size: 1 },
                ]),
                limits,
                'archive',
            );
            throw new Error('expected ZipLimitError');
        } catch (err) {
            expect((err as ZipLimitError).details.kind).toBe('entry-count');
        }
    });
});

describe('exceedsNodeLimit', () => {
    /** What the parser builds: elements, attributes, comments, instructions, CDATA sections and doctypes. */
    function countBuilt(node: Node): number {
        let count = 0;
        for (let child = node.firstChild; child; child = child.nextSibling) {
            if (child.nodeType !== child.TEXT_NODE) count += 1 + ((child as Element).attributes?.length ?? 0);
            count += countBuilt(child);
        }
        return count;
    }

    const elements = '<b/>'.repeat(20);
    const names = Array.from({ length: 20 }, (_, i) => `n${i}`);
    const attributes = ` ${names.join(' ')} `;
    /** What the parser takes as space between attributes, or turns into it before reading. */
    const separators = '\0\u0001 \u0080\u0085\u2028\u2029';

    it.each([
        ['text/xml', 'elements, text and values', `<?xml version="1.0"?><a b="1" c='2'>x${elements}y</a>`],
        ['text/xml', 'sections', `<a>${'<!----><?p?><![CDATA[]]>'.repeat(20)}</a>`],
        ['text/xml', 'attributes without a value', `<a${attributes}/>`],
        ['text/xml', 'every separator', `<a ${names.map((name, i) => name + separators[i % 7]).join('')}/>`],
        [
            'text/xml',
            'names that are space in JavaScript',
            `<a ${names.map((_, i) => `${'\ufeff\u1680'[i % 2].repeat(i + 1)}=""`).join(' ')}/>`,
        ],
        ['text/xml', 'a value that only has the closing quote', `<a b=v"${attributes}c="">x</a>`],
        ['text/xml', 'a value without equals sign', `<a b"x="${attributes}c="">x</a>`],
        ['text/xml', 'values that touch', `<a b"x="${names.map(name => `${name}"-"`).join('')}>x</a>`],
        ['text/xml', 'a comment start in an instruction', `<a><?p <!-- ?>${elements}<!-- --></a>`],
        ['text/xml', 'a comment start in an end tag', `<a><b></b\n<!-- >${elements}<!-- --></a>`],
        ['text/xml', 'a comment start in a doctype', `<!DOCTYPE a SYSTEM "<!--"><a>${elements}<!-- --></a>`],
        ['text/xml', 'a comment start in an entity', `<!DOCTYPE a [<!ENTITY e "<!--">]><a>${elements}<!-- --></a>`],
        ['text/xml', 'the end of a doctype in its file name', `<!DOCTYPE a SYSTEM "><!--"><a>${elements}<!-- --></a>`],
        [
            'text/xml',
            'a comment start in an element declaration',
            `<!DOCTYPE a [<!ELEMENT b (<!--)>]><a>${elements}<!-- --></a>`,
        ],
        ['text/html', 'elements, text and values', `<!DOCTYPE html><div class="1" id='2'>x${elements}y</div>`],
        ['text/html', 'attributes without a value', `<div${attributes}></div>`],
        ['text/html', 'a tag in a value', `<div title="<b c='"${attributes}id=''></div>`],
        ['text/html', 'a value without equals sign, in single quotes', `<a b'x='${attributes}c=''>x</a>`],
        ['text/html', 'a value outside a tag', `b="<div>${elements}</div>"`],
        ['text/html', 'a value outside a tag, in single quotes', `b='<div>${elements}</div>'`],
        ['text/html', 'a comment start in a script', `<div><script><!--</script>${elements}<!-- --></div>`],
    ])('never counts fewer nodes than the parser builds (%s, %s)', (mimeType, _name, text) => {
        const built = countBuilt(new DOMParser({ onError: () => {} }).parseFromString(text, mimeType));

        expect(built).toBeGreaterThan(20);
        expect(exceedsNodeLimit(text, mimeType as 'text/xml', built - 1)).toBe(true);
    });

    const html = '<p class="x">It\'s "some" text</p>'.repeat(20);

    it.each([
        ['text/xml', 'a CDATA section', `<a><![CDATA[${html}]]> it's text </a>`, 3],
        ['text/xml', 'a comment', `<a><!-- ${html} --> it's text </a>`, 3],
        [
            'text/xml',
            'a value, except 120 entities',
            `<a b="${html.replace(/</g, '&lt;').replace(/"/g, '&quot;')}"/>`,
            14,
        ],
        ['text/xml', 'a value in single quotes, with spaces around', "<a b = 'x y z' >one two</a>", 3],
        ['text/xml', 'a doctype', '<!DOCTYPE ode SYSTEM "content.dtd"> <ode/>', 2],
        ['text/html', 'the numbers of a drawing', `<path d="${'M 10 20 '.repeat(20)}"/> it's text`, 2],
    ])('does not count what is inside (%s, %s)', (mimeType, _name, text, count) => {
        expect(exceedsNodeLimit(text, mimeType as 'text/xml', count)).toBe(false);
        expect(exceedsNodeLimit(text, mimeType as 'text/xml', count - 1)).toBe(true);
    });

    it.each(['text/xml', 'text/html'] as const)('accepts exactly the limit and not one more (%s)', mimeType => {
        expect(exceedsNodeLimit('<br/>'.repeat(100), mimeType, 100)).toBe(false);
        expect(exceedsNodeLimit('<br/>'.repeat(101), mimeType, 100)).toBe(true);
    });

    it.each(['text/xml', 'text/html'] as const)('counts ten entities as one tag (%s)', mimeType => {
        const text = `<a b="${'&lt;'.repeat(50)}">${'&amp;'.repeat(50)}</a>`;

        expect(exceedsNodeLimit(text, mimeType, 13)).toBe(false);
        expect(exceedsNodeLimit(text, mimeType, 12)).toBe(true);
    });

    it('counts a page, a block or an activity as 25 tags, but not the lists that contain them', () => {
        const text = '<odeNavStructures><odeNavStructure/><odePagStructure/><odeComponent/></odeNavStructures>';

        expect(exceedsNodeLimit(text, 'text/xml', 77)).toBe(false);
        expect(exceedsNodeLimit(text, 'text/xml', 76)).toBe(true);
    });

    it.each([
        ['', 4],
        ['<b ">', 6],
    ])('counts more a <title> in a long page, because the parser looks for its end (%p)', (start, nodes) => {
        const text = `${start}<title></title><b></b>${' '.repeat(300_000)}`;
        expect(exceedsNodeLimit(text, 'text/html', nodes + 10)).toBe(false);
        expect(exceedsNodeLimit(text, 'text/html', nodes + 9)).toBe(true);
        expect(exceedsNodeLimit(text, 'text/xml', nodes)).toBe(false);
    });

    it.each(['SCRIPT', 'style', 'textarea'])('counts more a <%s> in a long page too', name => {
        expect(exceedsNodeLimit(`<${name}></${name}>${' '.repeat(300_000)}`, 'text/html', 11)).toBe(true);
    });

    // The parser refuses a section that is left open, so there is no need to look for the end of the others
    it.each([
        ['<!--', 1],
        ['<?', 1],
        ['<![CDATA[', 1],
        ['</', 1],
        ['/ ', 100_000],
    ])('goes only once through a long text of %p', (unit, count) => {
        const start = performance.now();

        expect(exceedsNodeLimit(unit.repeat(100_000), 'text/xml', count)).toBe(false);
        expect(performance.now() - start).toBeLessThan(1000);
    });
});

describe('firstTagName', () => {
    it.each([
        '<a/>',
        '<a>b</a>',
        '<a\n>b<c/></a>',
        '<a:b xmlns:a="u"/>',
        '<?xml version="1.0"?>\n<!-- <b> > <c d="e"> --><?f <g>?><a/>',
        '<!DOCTYPE a SYSTEM "b"><a/>',
        '<!DOCTYPE a [<!ELEMENT a (b)><!ENTITY c "d">]><a/>',
    ])('names the same tag as the parser in %j', xml => {
        const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement;

        expect(firstTagName(xml)).toBe(root?.tagName);
    });

    it('names no tag when there is none', () => {
        expect(firstTagName('text <!-- <a> -->')).toBeUndefined();
    });
});

describe('limitParser', () => {
    const parse = (text: string, mimeType: string) =>
        limitParser(new DOMParser({ onError: () => {} })).parseFromString(text, mimeType);

    it.each(['text/xml', 'text/html'])('accepts 100 namespaces inside each other, and more in a row (%s)', mimeType => {
        const nested = (count: number) => '<a xmlns:n="u">'.repeat(count) + '</a>'.repeat(count);

        expect(() => parse(nested(100), mimeType)).not.toThrow();
        expect(() => parse(nested(101), mimeType)).toThrow('Too many nested namespaces');
        expect(() => parse(`<a>${nested(1).repeat(5000)}</a>`, mimeType)).not.toThrow();
    });

    const unread = (count: number) => `<a>${'<b/><b 1=""/>'.repeat(count)}</a>`;
    const values = (count: number) => Array.from({ length: count }, (_, i) => `b${i}=<a`).join(' ');

    it.each([
        ['text/xml', 'tags that cannot be read', unread],
        ['text/html', 'tags that cannot be read', unread],
        ['text/html', 'unquoted values with a tag', (count: number) => `<a ${values(count)} >x</a>`],
    ])('accepts 100 problems (%s, %s)', (mimeType, _name, text) => {
        expect(() => parse(text(100), mimeType)).not.toThrow();
        expect(() => parse(text(101), mimeType)).toThrow('Too many tags that cannot be read');
    });

    it('accepts any number of the problems that take no longer', () => {
        const text = `<a>${'<b title="1&2" class=x hidden>1 & 2</b>'.repeat(300)}</a>`;

        expect(() => parse(text, 'text/html')).not.toThrow();
    });

    it('reports the first 100 problems, and always the one that stops it', () => {
        const report = (text: string) => {
            const levels: string[] = [];
            const parser = limitParser(new DOMParser({ onError: level => void levels.push(level) }));
            try {
                parser.parseFromString(text, 'text/xml');
            } catch {}
            return levels;
        };

        expect(report(`<a>${'&b;'.repeat(300)}</a>`)).toEqual(Array(100).fill('error'));
        expect(report(`<a>${'&b;'.repeat(300)}</b>`)).toEqual([...Array(100).fill('error'), 'fatalError']);
    });
});

describe('getDesktopExportCompatibility', () => {
    it('reports compatible when every asset is within the desktop policy', () => {
        const result = getDesktopExportCompatibility([
            { name: 'small.png', size: 10 * MiB },
            { name: 'medium.mp4', size: 300 * MiB },
        ]);
        expect(result.compatible).toBe(true);
        expect(result.oversizedAsset).toBeNull();
        expect(result.exceedsTotal).toBe(false);
    });

    it('does not warn about an asset between the conservative and desktop limits', () => {
        // 300 MiB is above the 200 MiB conservative cap but well within the
        // 1 GiB desktop cap, so the desktop app can open it (with confirmation).
        const result = getDesktopExportCompatibility([{ name: 'video.mp4', size: 300 * MiB }]);
        expect(result.compatible).toBe(true);
    });

    it('flags the largest asset that exceeds the desktop per-entry limit', () => {
        const result = getDesktopExportCompatibility([
            { name: 'ok.mp4', size: 500 * MiB },
            { name: 'huge.mp4', size: 1500 * MiB },
            { name: 'big.mp4', size: 1100 * MiB },
        ]);
        expect(result.compatible).toBe(false);
        expect(result.oversizedAsset).not.toBeNull();
        expect(result.oversizedAsset?.name).toBe('huge.mp4');
        expect(result.entryLimit).toBe(DESKTOP_ZIP_LIMITS.maxEntryBytes);
    });

    it('treats an asset exactly at the desktop per-entry limit as compatible', () => {
        const result = getDesktopExportCompatibility([{ name: 'edge.mp4', size: DESKTOP_ZIP_LIMITS.maxEntryBytes }]);
        expect(result.compatible).toBe(true);
    });

    it('flags an export whose cumulative size exceeds the desktop total limit', () => {
        const asset = { name: 'part.mp4', size: 800 * MiB };
        const result = getDesktopExportCompatibility([asset, asset, asset, asset]);
        expect(result.compatible).toBe(false);
        expect(result.exceedsTotal).toBe(true);
        expect(result.totalBytes).toBe(4 * 800 * MiB);
    });
});

describe('formatBytes', () => {
    it('formats bytes across units', () => {
        expect(formatBytes(0)).toBe('0 B');
        expect(formatBytes(1024)).toBe('1.0 KB');
        expect(formatBytes(200 * MiB)).toBe('200.0 MB');
        expect(formatBytes(1024 * MiB)).toBe('1.0 GB');
    });
});

describe('ImportCancelledError', () => {
    it('is a named Error', () => {
        const err = new ImportCancelledError('cancelled');
        expect(err).toBeInstanceOf(Error);
        expect(err.name).toBe('ImportCancelledError');
        expect(err.message).toBe('cancelled');
    });
});
