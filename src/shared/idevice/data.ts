import type { DataContract, VersionedData } from './contract';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const asString = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);

export const asBoolean = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : fallback);

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** One of the allowed values, or the first one. */
export const asOneOf = <T extends string>(value: unknown, allowed: readonly [T, ...T[]]): T =>
    allowed.find(item => item === value) ?? allowed[0];

/**
 * Id for an item the author creates in the editor, stored at once. Unique within one iDevice, which is all it needs
 * to be. Never use it while reading data: see `withUniqueIds`.
 */
export const newId = (): string => Math.random().toString(36).slice(2, 10).padEnd(8, '0');

/**
 * Give every item of a list an id of its own, the same every time the same data is read. An item keeps its id unless
 * it has none or repeats one already used; then it gets one from its position (`q1`, `q2`…), never one that another
 * item already has. Data from converters, the API or written by hand may lack ids; reading it twice, as the export
 * does to draw and then to start the activity, must give the same ids, or the two would not find each other.
 */
export function withUniqueIds<T extends { id: string }>(items: T[], prefix: string): T[] {
    const taken = new Set(items.map(item => item.id).filter(Boolean));
    const used = new Set<string>();
    return items.map((item, position) => {
        let id = item.id;
        if (!id || used.has(id)) {
            const base = `${prefix}${position + 1}`;
            id = base;
            for (let copy = 2; taken.has(id) || used.has(id); copy++) id = `${base}-${copy}`;
        }
        used.add(id);
        return id === item.id ? item : { ...item, id };
    });
}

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
