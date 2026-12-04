import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { NON_RENDERABLE_JSON_KEYS } from './jsonLatexPolicy';

const repoRoot = path.resolve(import.meta.dir, '../../../..');
const browserRendererPath = path.join(repoRoot, 'public/app/common/LatexPreRenderer.js');

/** Reads the NON_RENDERABLE_JSON_KEYS set literal out of the browser pre-renderer. */
function readBrowserKeys(): string[] {
    const source = fs.readFileSync(browserRendererPath, 'utf8');
    const match = source.match(/const NON_RENDERABLE_JSON_KEYS = new Set\(\[([^\]]*)\]\);/);
    if (!match) throw new Error('NON_RENDERABLE_JSON_KEYS not found in LatexPreRenderer.js');
    return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

describe('jsonLatexPolicy', () => {
    it('keeps the keys whose values are compared or shown verbatim', () => {
        expect([...NON_RENDERABLE_JSON_KEYS].sort()).toEqual(['buttonText', 'codeAccess', 'wrongAnswersValue']);
    });

    it('matches the browser pre-renderer, so editor and server exports leave the same values alone', () => {
        expect([...NON_RENDERABLE_JSON_KEYS].sort()).toEqual(readBrowserKeys().sort());
    });
});
