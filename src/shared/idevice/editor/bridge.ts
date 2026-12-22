import type { DataContract, VersionedData } from '../contract';
import { loadData } from '../data';
import { EditionForm, type Section } from './form';

export interface EditionDefinition<T extends VersionedData> {
    data: DataContract<T>;
    sections(): Section<T>[];
    /** Section in view when the editor opens. The first one if missing. */
    initialSection?: string;
    /** Last chance to complete the data about to be stored. */
    beforeSave?(data: T): T;
}

/** What `ideviceNode.js` expects of `$exeDevice`. */
export interface ClassicEdition {
    init(element: HTMLElement, previousData: unknown): void;
    /** `false` when something required is missing. The form has already told the author, and stays open. */
    validateBeforeSave(): boolean;
    save(): object | false;
    destroyEdition(): void;
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export function createEdition<T extends VersionedData>(definition: EditionDefinition<T>): ClassicEdition {
    let form: EditionForm<T> | null = null;
    return {
        init(element, previousData) {
            // A copy: discarding the changes must leave the stored data as it was.
            const data = loadData(definition.data, previousData ? copy(previousData) : null);
            form = new EditionForm(element, data, definition.sections(), definition.initialSection);
        },

        validateBeforeSave: () => form?.validate() ?? false,

        save() {
            if (!form?.validate()) return false;
            const data = copy(form.data);
            return definition.beforeSave ? definition.beforeSave(data) : data;
        },

        destroyEdition() {
            form?.destroy();
            form = null;
        },
    };
}
