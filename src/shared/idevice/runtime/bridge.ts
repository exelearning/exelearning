import type { DataContract, VersionedData } from '../contract';
import { isRecord, loadData } from '../data';

export interface RuntimeDefinition<T extends VersionedData> {
    /** Class of the element that wraps one activity. */
    className: string;
    data: DataContract<T>;
    /** Markup of the activity, with every author text escaped. */
    render(data: T): string;
    /** Bring the rendered markup to life. Called once for each activity on the page. */
    mount(root: HTMLElement, data: T, instanceId: string): void;
}

/** What `ideviceNode.js` and `exe_export.js` expect of the export object of a JSON iDevice. */
export interface ClassicRuntime {
    renderView(data: unknown, accessibility: unknown, template: string): string | false;
    renderBehaviour(data: unknown): void;
    init(): void;
}

export function createRuntime<T extends VersionedData>(definition: RuntimeDefinition<T>): ClassicRuntime {
    return {
        renderView(data, _accessibility, template) {
            if (!isRecord(data) || Object.keys(data).length === 0) return false;
            const activity = definition.render(loadData(definition.data, data));
            const content = `<div class="exe-activity ${definition.className}">${activity}</div>`;
            // A function, because `$&` and the like are special in a replacement string.
            return (template || '{content}').replace('{content}', () => content);
        },

        renderBehaviour(data) {
            if (!isRecord(data) || typeof data.ideviceId !== 'string') return;
            const root = document
                .getElementById(data.ideviceId)
                ?.querySelector<HTMLElement>(`.exe-activity.${definition.className}`);
            if (!root || root.dataset.exeMounted) return;
            root.dataset.exeMounted = 'true';
            definition.mount(root, loadData(definition.data, data), data.ideviceId);
        },

        init() {},
    };
}
