import { describe, expect, it } from 'bun:test';
import {
    createGrading,
    GRADING_TEXT_KEYS,
    gradingMessages,
    isGraded,
    normalizePassScore,
    normalizeWeight,
    parseGrading,
} from './grading';

describe('grading data', () => {
    it('keeps the minimum score between 0 and 10, with one decimal', () => {
        expect(normalizePassScore(7.46)).toBe(7.5);
        expect(normalizePassScore('0')).toBe(0);
        expect(normalizePassScore(12)).toBe(10);
        expect(normalizePassScore(-1)).toBe(0);
        // Not a number is the default, not 0: 0 means that any mark passes.
        expect(normalizePassScore('')).toBe(5);
        expect(normalizePassScore(undefined)).toBe(5);
    });

    it('keeps the weight whole, between 1 and 100', () => {
        expect(normalizeWeight('40')).toBe(40);
        expect(normalizeWeight(250)).toBe(100);
        expect(normalizeWeight(0)).toBe(1);
        expect(normalizeWeight(33.4)).toBe(33);
        expect(normalizeWeight('abc')).toBe(100);
    });

    it('reads what the classic iDevices store', () => {
        expect(
            parseGrading({
                isScorm: '2',
                textButtonScorm: 'Send',
                weighted: 50,
                repeatActivity: false,
                evaluation: true,
                evaluationID: 'report-1',
                passScoreMode: 'custom',
                passScoreCustom: '6.5',
            }),
        ).toEqual({
            isScorm: 2,
            textButtonScorm: 'Send',
            weighted: 50,
            repeatActivity: true,
            evaluation: true,
            evaluationID: 'report-1',
            passScoreMode: 'custom',
            passScoreCustom: 6.5,
        });
    });

    it('turns anything unknown into the data of a new iDevice', () => {
        expect(parseGrading({ isScorm: 7, passScoreMode: 'other', weighted: null })).toEqual(createGrading());
    });

    it('gives the shared code every text, from the author or the default one', () => {
        const defaults = Object.fromEntries(GRADING_TEXT_KEYS.map(key => [key, `default ${key}`]));
        const texts = Object.fromEntries(GRADING_TEXT_KEYS.map(key => [key, '']));
        const messages = gradingMessages({
            texts: { ...texts, msgYouScore: ' Mark ' },
            defaultTexts: defaults,
        } as never);
        expect(Object.keys(messages)).toEqual([...GRADING_TEXT_KEYS]);
        expect(messages.msgYouScore).toBe('Mark');
        expect(messages.msgPassScore).toBe('default msgPassScore');
    });

    it('is graded when the score is saved or reported', () => {
        expect(isGraded(createGrading())).toBe(false);
        expect(isGraded({ ...createGrading(), isScorm: 1 })).toBe(true);
        expect(isGraded({ ...createGrading(), evaluation: true })).toBe(true);
    });
});
