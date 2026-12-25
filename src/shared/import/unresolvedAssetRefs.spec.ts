import { describe, expect, it } from 'bun:test';
import { addUnresolvedAssetRefs, collectUnresolvedAssetRefs } from './unresolvedAssetRefs';

describe('collectUnresolvedAssetRefs', () => {
    it('returns nothing when every reference was rewritten', () => {
        expect(collectUnresolvedAssetRefs('<img src="asset://uuid/rabbit.svg">')).toEqual([]);
    });

    it('returns the path of a reference the importer could not resolve', () => {
        expect(collectUnresolvedAssetRefs('<img src="{{context_path}}/rabbit.svg">')).toEqual(['rabbit.svg']);
    });

    it('collects every distinct unresolved path, in order', () => {
        const html = '<img src="{{context_path}}/leon.svg"><audio src="{{context_path}}/lion_name.mp3">';

        expect(collectUnresolvedAssetRefs(html)).toEqual(['leon.svg', 'lion_name.mp3']);
    });

    it('reports a repeated path once', () => {
        const html = '<img src="{{context_path}}/leon.svg"><img src="{{context_path}}/leon.svg">';

        expect(collectUnresolvedAssetRefs(html)).toEqual(['leon.svg']);
    });

    it('keeps nested paths intact', () => {
        expect(collectUnresolvedAssetRefs('{{context_path}}/content/resources/a/b.png')).toEqual([
            'content/resources/a/b.png',
        ]);
    });

    it('strips the trailing escape a serialized JSON payload leaves behind', () => {
        // Properties reach the importer as escaped JSON: {"url":"{{context_path}}/rabbit.svg\"}
        expect(collectUnresolvedAssetRefs('{"url":"{{context_path}}/rabbit.svg\\"}')).toEqual(['rabbit.svg']);
    });

    it('keeps a name with spaces whole when the reference sits in an attribute', () => {
        const html = '<img src="{{context_path}}/content/resources/Programaci_n sensor movimiento.png">';

        expect(collectUnresolvedAssetRefs(html)).toEqual(['content/resources/Programaci_n sensor movimiento.png']);
    });

    it('keeps a name with spaces whole in a serialized JSON payload', () => {
        expect(collectUnresolvedAssetRefs('{"url":"{{context_path}}/Crear variable.jpg\\"}')).toEqual([
            'Crear variable.jpg',
        ]);
    });

    it('still ends the path at whitespace when the reference is loose in text', () => {
        expect(collectUnresolvedAssetRefs('missing {{context_path}}/rabbit.svg in this activity')).toEqual([
            'rabbit.svg',
        ]);
    });

    it('ignores a bare placeholder with no path', () => {
        expect(collectUnresolvedAssetRefs('{{context_path}} and {{context_path}}/')).toEqual([]);
    });

    it('tolerates empty and non-string input', () => {
        expect(collectUnresolvedAssetRefs('')).toEqual([]);
        expect(collectUnresolvedAssetRefs(null as unknown as string)).toEqual([]);
        expect(collectUnresolvedAssetRefs(undefined as unknown as string)).toEqual([]);
    });
});

describe('addUnresolvedAssetRefs', () => {
    it('leaves the report untouched when the text resolves cleanly', () => {
        const report: Parameters<typeof addUnresolvedAssetRefs>[0] = [];

        addUnresolvedAssetRefs(report, 'c1', 'classify', '<img src="asset://uuid/a.png">');

        expect(report).toEqual([]);
    });

    it('records the activity that owns an unresolved reference', () => {
        const report: Parameters<typeof addUnresolvedAssetRefs>[0] = [];

        addUnresolvedAssetRefs(report, 'c1', 'classify', '<img src="{{context_path}}/rabbit.svg">');

        expect(report).toEqual([{ componentId: 'c1', ideviceType: 'classify', paths: ['rabbit.svg'] }]);
    });

    it('merges further references into the entry of the same activity', () => {
        const report: Parameters<typeof addUnresolvedAssetRefs>[0] = [];

        addUnresolvedAssetRefs(report, 'c1', 'classify', '{{context_path}}/rabbit.svg');
        addUnresolvedAssetRefs(report, 'c1', 'classify', '{{context_path}}/leon.svg');

        expect(report).toEqual([{ componentId: 'c1', ideviceType: 'classify', paths: ['rabbit.svg', 'leon.svg'] }]);
    });

    it('does not repeat a path already recorded for the activity', () => {
        const report: Parameters<typeof addUnresolvedAssetRefs>[0] = [];

        addUnresolvedAssetRefs(report, 'c1', 'classify', '{{context_path}}/rabbit.svg');
        addUnresolvedAssetRefs(report, 'c1', 'classify', '{{context_path}}/rabbit.svg');

        expect(report).toEqual([{ componentId: 'c1', ideviceType: 'classify', paths: ['rabbit.svg'] }]);
    });

    it('takes a time that grows with the number of references', () => {
        const report: Parameters<typeof addUnresolvedAssetRefs>[0] = [];
        const paths = Array.from({ length: 50_000 }, (_, i) => `${i}.png`);
        const text = `{{context_path}}/${paths.join('"{{context_path}}/')}`;
        const start = performance.now();

        addUnresolvedAssetRefs(report, 'c1', 'text', text);
        addUnresolvedAssetRefs(report, 'c1', 'text', text);

        expect(report).toEqual([{ componentId: 'c1', ideviceType: 'text', paths }]);
        expect(performance.now() - start).toBeLessThan(1000);
    });

    it('takes a time that grows with the number of activities', () => {
        const report: Parameters<typeof addUnresolvedAssetRefs>[0] = [];
        const start = performance.now();

        for (let i = 0; i < 40_000; i++) addUnresolvedAssetRefs(report, `c${i}`, 'text', '{{context_path}}/a.png');

        expect(report).toHaveLength(40_000);
        expect(performance.now() - start).toBeLessThan(1000);
    });

    it('keeps separate activities apart', () => {
        const report: Parameters<typeof addUnresolvedAssetRefs>[0] = [];

        addUnresolvedAssetRefs(report, 'c1', 'classify', '{{context_path}}/rabbit.svg');
        addUnresolvedAssetRefs(report, 'c2', 'text', '{{context_path}}/leon.svg');
        addUnresolvedAssetRefs(report, 'c2', 'text', '{{context_path}}/lion.mp3');

        expect(report).toEqual([
            { componentId: 'c1', ideviceType: 'classify', paths: ['rabbit.svg'] },
            { componentId: 'c2', ideviceType: 'text', paths: ['leon.svg', 'lion.mp3'] },
        ]);
    });
});
