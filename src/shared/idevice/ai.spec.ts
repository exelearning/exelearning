import { describe, expect, it } from 'bun:test';
import { aiOriginOf, asAiNotice } from './ai';

describe('origin of what an AI assistant wrote', () => {
    it('is only there when it was stored, and counts as unreviewed when in doubt', () => {
        expect(aiOriginOf({})).toEqual({});
        expect(aiOriginOf({ ai: '' })).toEqual({});
        expect(aiOriginOf({ ai: 'reviewed' })).toEqual({ ai: 'reviewed' });
        expect(aiOriginOf({ ai: 'pending' })).toEqual({ ai: 'pending' });
        expect(aiOriginOf({ ai: true })).toEqual({ ai: 'pending' });
    });

    it('is told until it is reviewed, unless the author says always', () => {
        expect(asAiNotice(undefined)).toBe('unreviewed');
        expect(asAiNotice('always')).toBe('always');
    });
});
