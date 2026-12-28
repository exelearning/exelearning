import type { DataContract, VersionedData } from './contract.types';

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

/** Letters, digits, `_` and `-`: what goes safely into paths (`questions.q1.text`), HTML ids and radio names. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A stored id, or empty when there is none usable. Numbers become text, as converters and hand-written data often use
 * them; anything else that is not letters, digits, `_` or `-` counts as missing.
 */
export function asId(value: unknown): string {
    const id = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
    return typeof id === 'string' && ID.test(id) ? id : '';
}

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
 * Read a stored list: only objects count, each read by `parseItem`, and each with an id of its own (`withUniqueIds`).
 * `minimum` adds empty items read from `{}` up to that number.
 */
export function parseList<T extends { id: string }>(
    raw: unknown,
    parseItem: (raw: Record<string, unknown>) => T,
    prefix: string,
    minimum = 0,
): T[] {
    const items = asArray(raw).filter(isRecord).map(parseItem);
    while (items.length < minimum) items.push(parseItem({}));
    return withUniqueIds(items, prefix);
}

/**
 * Data ready to be stored by anything other than the editor: a converter, the API, an import or generated content.
 * It is read as the editor reads it (`loadData`) and completed as the editor completes it when saving (`complete`,
 * the same function the edition gives `beforeSave`), so that ids are written once and default texts are there.
 */
export const normalizeForStorage = <T extends VersionedData>(
    contract: DataContract<T>,
    raw: unknown,
    complete: (data: T) => T,
): T => complete(loadData(contract, raw));

/** Version of stored data. Data without one is of the first. */
const versionOf = (raw: Record<string, unknown>): number => (typeof raw.version === 'number' ? raw.version : 1);

/**
 * Whether stored data comes from a later version of eXeLearning, or holds something this one does not know. It is
 * neither edited nor shown, a notice takes its place: reading it as current data would lose what is new in it.
 */
export function isUnsupported<T extends VersionedData>(contract: DataContract<T>, stored: unknown): boolean {
    if (!isRecord(stored)) return false;
    const version = versionOf(stored);
    return version > contract.version || (version === contract.version && contract.supports?.(stored) === false);
}

/**
 * Read stored data: upgrade it step by step to the current version and normalize it.
 * Nothing stored yet gives the data of a new iDevice. Check `isUnsupported` first: such data cannot be read.
 */
export function loadData<T extends VersionedData>(contract: DataContract<T>, stored: unknown): T {
    if (!isRecord(stored) || Object.keys(stored).length === 0) return contract.create();
    if (isUnsupported(contract, stored)) throw new Error('The data comes from a later version of eXeLearning');
    let raw = stored;
    for (let version = versionOf(raw); version < contract.version; version++) {
        raw = contract.upgrades?.[version]?.(raw) ?? raw;
    }
    return contract.parse(raw);
}

/** A number, also if it was stored as text. NaN if it is neither. */
export const asNumber = (value: unknown): number =>
    typeof value === 'number' ? value : Number.parseFloat(String(value));

/** A whole percentage from 1 to 100. Anything else is 100. */
export function asPercentage(value: unknown): number {
    const parsed = asNumber(value);
    if (!Number.isFinite(parsed)) return 100;
    return Math.round(Math.min(100, Math.max(1, parsed)));
}
