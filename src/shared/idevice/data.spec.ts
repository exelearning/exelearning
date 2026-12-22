import { describe, expect, it } from 'bun:test';
import type { DataContract } from './contract';
import { asArray, asBoolean, asOneOf, asString, isRecord, loadData, newId } from './data';

interface Sample {
    version: 3;
    title: string;
}

const contract: DataContract<Sample> = {
    version: 3,
    create: () => ({ version: 3, title: 'new' }),
    parse: raw => ({ version: 3, title: asString(raw.title) }),
    // There is no upgrade from 2 to 3: a version that only adds fields does not need one.
    upgrades: { 1: raw => ({ title: raw.name }) },
};

describe('loadData', () => {
    it('creates new data when nothing has been stored', () => {
        for (const stored of [undefined, null, {}, 'text', []]) {
            expect(loadData(contract, stored)).toEqual({ version: 3, title: 'new' });
        }
    });

    it('upgrades old data step by step', () => {
        expect(loadData(contract, { version: 1, name: 'old' })).toEqual({ version: 3, title: 'old' });
    });

    it('takes data without a version as the first one', () => {
        expect(loadData(contract, { name: 'older' }).title).toBe('older');
    });

    it('leaves current data as it is', () => {
        expect(loadData(contract, { version: 3, title: 'kept' }).title).toBe('kept');
    });
});

describe('normalizers', () => {
    it('replace values of another type', () => {
        expect(asString(4, 'x')).toBe('x');
        expect(asBoolean('true')).toBe(false);
        expect(asBoolean(true)).toBe(true);
        expect(asArray({})).toEqual([]);
        expect(asOneOf('c', ['a', 'b'])).toBe('a');
        expect(asOneOf('b', ['a', 'b'])).toBe('b');
        expect(isRecord([])).toBe(false);
    });

    it('gives short ids that do not repeat', () => {
        const ids = new Set(Array.from({ length: 500 }, newId));
        expect(ids.size).toBe(500);
        expect([...ids].every(id => /^[a-z0-9]{8}$/.test(id))).toBe(true);
    });
});
