import { describe, expect, it } from 'bun:test';
import { renderAiNotice } from './aiNotice';

const texts = { generated: 'By <AI>', reviewed: 'By AI, reviewed' };

describe('notice of content generated with AI', () => {
    it('is only shown until the review, by default', () => {
        expect(renderAiNotice('pending', 'unreviewed', texts)).toContain('<span>By &lt;AI&gt;</span>');
        expect(renderAiNotice('reviewed', 'unreviewed', texts)).toBe('');
        expect(renderAiNotice(undefined, 'unreviewed', texts)).toBe('');
    });

    it('tells what has been reviewed from what has not when it is always shown', () => {
        expect(renderAiNotice('pending', 'always', texts)).toContain('By &lt;AI&gt;');
        expect(renderAiNotice('reviewed', 'always', texts)).toContain('By AI, reviewed');
        expect(renderAiNotice(undefined, 'always', texts)).toBe('');
    });
});
