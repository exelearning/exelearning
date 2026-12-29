/**
 * iDevice contract: the types every iDevice built on the kit shares between its edition and its export.
 *
 * This file and `data.ts` are the only kit modules both sides may import. Everything under `editor/` belongs to the
 * workarea; everything under `runtime/` is safe inside exported content.
 */

/** Something the author has to fix before the iDevice can be saved. */
export interface Issue {
    /** Path of the field it belongs to, e.g. `questions.q1.text`. */
    path: string;
    message: string;
    /** Where the field is, for the summary, e.g. "Question 2". */
    where?: string;
}

export interface VersionedData {
    version: number;
}

/** How an iDevice stores its data. */
export interface DataContract<T extends VersionedData> {
    /**
     * Version written by the current code. Raise it with any change that an earlier version would lose when saving,
     * such as a new field or type of question: that version then asks to update eXeLearning instead of opening it.
     */
    version: T['version'];
    /** Data of a newly added iDevice. */
    create(): T;
    /**
     * Turn stored data, whatever its origin, into valid current data. The same data must always give the same result:
     * the export reads it twice. Ids are read with `asId` and lists with `parseList`; missing or repeated ids come from
     * `withUniqueIds`, never from `newId`. Those ids depend on the position until the data is stored: writers other
     * than the editor store it through `normalizeForStorage`.
     */
    parse(raw: Record<string, unknown>): T;
    /**
     * Whether the current code knows everything in data of the current version, such as its types of question. If not,
     * it is treated as data from a later version (see `isUnsupported`).
     */
    supports?(raw: Record<string, unknown>): boolean;
    /** Upgrades by origin version: `upgrades[1]` turns version 1 data into version 2. */
    upgrades?: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>;
}

/** Keys of `T` whose value is a string: what a text field can be bound to. */
export type StringKey<T> = { [K in keyof T]-?: T[K] extends string ? K : never }[keyof T];

/** Keys of `T` whose value is a boolean: what a checkbox can be bound to. */
export type BooleanKey<T> = { [K in keyof T]-?: T[K] extends boolean ? K : never }[keyof T];

/** Keys of `T` whose value is a number: what a number field can be bound to. */
export type NumberKey<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T];
