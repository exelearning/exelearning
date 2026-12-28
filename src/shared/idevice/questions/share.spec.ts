import { describe, expect, it } from 'bun:test';
import { shareCount, shareOf } from './share';

describe('share of the questions', () => {
    it('rounds as the classic iDevices, and leaves at least one', () => {
        expect([shareCount(10, 100), shareCount(10, 25), shareCount(10, 1), shareCount(3, 50)]).toEqual([10, 3, 1, 2]);
        expect(shareCount(0, 50)).toBe(0);
    });

    it('takes the first ones', () => {
        expect(shareOf(['a', 'b', 'c', 'd'], 50)).toEqual(['a', 'b']);
        expect(shareOf(['a', 'b'], 100)).toEqual(['a', 'b']);
        expect(shareOf([], 50)).toEqual([]);
    });
});
