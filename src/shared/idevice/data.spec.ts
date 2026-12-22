import { describe, expect, it } from 'bun:test';
import type { DataContract } from './contract';
import { asArray, asBoolean, asOneOf, asString, isRecord, loadData, newId, withUniqueIds } from './data';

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

describe('withUniqueIds', () => {
    const ids = (values: string[]) =>
        withUniqueIds(
            values.map(id => ({ id })),
            'q',
        ).map(item => item.id);

    it('keeps the ids it has', () => {
        const items = [{ id: 'a' }, { id: 'b' }];
        expect(withUniqueIds(items, 'q')).toEqual(items);
        expect(withUniqueIds(items, 'q')[0]).toBe(items[0]);
    });

    it('gives the missing ones from their position, the same every time', () => {
        expect(ids(['', 'b', ''])).toEqual(['q1', 'b', 'q3']);
        expect(ids(['', 'b', ''])).toEqual(ids(['', 'b', '']));
    });

    it('keeps a repeated id only the first time', () => {
        expect(ids(['a', 'a', 'b'])).toEqual(['a', 'q2', 'b']);
    });

    it('never gives an id that another item has', () => {
        expect(ids(['', 'q1', 'q1-2'])).toEqual(['q1-3', 'q1', 'q1-2']);
        expect(ids(['q2', 'q2'])).toEqual(['q2', 'q2-2']);
    });
});
