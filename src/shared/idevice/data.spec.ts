import { describe, expect, it } from 'bun:test';
import type { DataContract } from './contract.types';
import {
    asArray,
    asBoolean,
    asId,
    asOneOf,
    asPercentage,
    asString,
    isRecord,
    isUnsupported,
    loadData,
    newId,
    normalizeForStorage,
    parseList,
    withUniqueIds,
} from './data';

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

describe('isUnsupported', () => {
    it('finds data of a later version, which cannot be read', () => {
        expect(isUnsupported(contract, { version: 4 })).toBe(true);
        expect(() => loadData(contract, { version: 4 })).toThrow('later version');
        for (const stored of [null, {}, { version: 1 }, { version: 3 }]) {
            expect(isUnsupported(contract, stored)).toBe(false);
        }
    });

    it('asks the contract only about data of the current version: older data is upgraded first', () => {
        const strict = { ...contract, supports: () => false };
        expect(isUnsupported(strict, { version: 3 })).toBe(true);
        expect(isUnsupported(strict, { version: 2 })).toBe(false);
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

describe('asId', () => {
    it('keeps ids that fit in paths, HTML ids and radio names', () => {
        expect(asId('q-1_A')).toBe('q-1_A');
        expect(asId(7)).toBe('7');
    });

    it('takes anything else as missing', () => {
        for (const value of ['', ' ', 'a.b', 'a b', 'x'.repeat(65), Number.NaN, 1.5, null, {}, true]) {
            expect(asId(value)).toBe('');
        }
    });
});

describe('parseList', () => {
    const parseItem = (raw: Record<string, unknown>) => ({ id: asId(raw.id), text: asString(raw.text) });

    it('reads only objects, each with an id of its own', () => {
        expect(parseList([{ id: 'a', text: 'A' }, null, 'x', 5, { text: 'B' }], parseItem, 'i')).toEqual([
            { id: 'a', text: 'A' },
            { id: 'i2', text: 'B' },
        ]);
        expect(parseList('not a list', parseItem, 'i')).toEqual([]);
    });

    it('adds empty items up to the minimum', () => {
        expect(parseList([], parseItem, 'i', 2)).toEqual([
            { id: 'i1', text: '' },
            { id: 'i2', text: '' },
        ]);
    });
});

describe('normalizeForStorage', () => {
    it('reads data as the editor does and completes it as saving does', () => {
        const stored = normalizeForStorage(contract, { version: 1, name: 'Old' }, data => ({
            ...data,
            title: data.title.toUpperCase(),
        }));
        expect(stored).toEqual({ version: 3, title: 'OLD' });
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

describe('asPercentage', () => {
    it('is whole, between 1 and 100', () => {
        expect(['40', 250, 0, 33.4].map(asPercentage)).toEqual([40, 100, 1, 33]);
    });

    it('is everything when it is missing or not a number', () => {
        expect(['abc', '', undefined, null].map(asPercentage)).toEqual([100, 100, 100, 100]);
    });
});
