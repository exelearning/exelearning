import type { DataContract, VersionedData } from '../contract.types';
import { isUnsupported, loadData, normalizeForStorage } from '../data';
import { h } from './dom';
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

const deepCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** In place of the form, for data from a later version. */
const unsupportedNotice = (): HTMLElement =>
    h(
        'div',
        { class: 'exe-kit' },
        h(
            'div',
            { class: 'alert alert-warning exe-kit-alert', role: 'alert' },
            h(
                'p',
                {},
                _(
                    'This activity was created with a later version of eXeLearning. Please update eXeLearning to view or edit it.',
                ),
            ),
        ),
    );

export function createEdition<T extends VersionedData>(definition: EditionDefinition<T>): ClassicEdition {
    let form: EditionForm<T> | null = null;
    return {
        init(element, previousData) {
            form?.destroy();
            form = null;
            // Without a form nothing can be saved, so the stored data stays as it is.
            if (isUnsupported(definition.data, previousData)) {
                element.replaceChildren(unsupportedNotice());
                return;
            }
            // A copy: discarding the changes must leave the stored data as it was.
            const data = loadData(definition.data, previousData ? deepCopy(previousData) : null);
            form = new EditionForm(element, data, definition.sections(), definition.initialSection);
        },

        validateBeforeSave: () => form?.validate() ?? false,

        save() {
            if (!form?.validate()) return false;
            // Through the same door as any other source: what is stored is what will be read, without leftovers.
            return normalizeForStorage(definition.data, deepCopy(form.data), definition.beforeSave ?? (data => data));
        },

        destroyEdition() {
            form?.destroy();
            form = null;
        },
    };
}
