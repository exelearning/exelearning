import type { DataContract, VersionedData } from './contract';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const asString = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);

export const asBoolean = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : fallback);

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** One of the allowed values, or the first one. */
export const asOneOf = <T extends string>(value: unknown, allowed: readonly [T, ...T[]]): T =>
    allowed.find(item => item === value) ?? allowed[0];

/** Id for an item inside the stored data. Unique within one iDevice, which is all it needs to be. */
export const newId = (): string => Math.random().toString(36).slice(2, 10).padEnd(8, '0');

/**
 * Read stored data: upgrade it step by step to the current version and normalize it.
 * Nothing stored yet gives the data of a new iDevice.
 */
export function loadData<T extends VersionedData>(contract: DataContract<T>, stored: unknown): T {
    if (!isRecord(stored) || Object.keys(stored).length === 0) return contract.create();
    let raw = stored;
    for (let version = typeof raw.version === 'number' ? raw.version : 1; version < contract.version; version++) {
        raw = contract.upgrades?.[version]?.(raw) ?? raw;
    }
    return contract.parse(raw);
}
