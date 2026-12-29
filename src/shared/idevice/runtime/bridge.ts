import type { DataContract, VersionedData } from '../contract.types';
import { asString, isRecord, isUnsupported, loadData } from '../data';
import { unsupportedText } from '../texts';
import { escapeHtml } from './html';
import { signalWhileInPage } from './lifetime';

export interface RuntimeDefinition<T extends VersionedData> {
    /** Class of the element that wraps one activity. */
    className: string;
    data: DataContract<T>;
    /** Markup of the activity, with every author text escaped. The id is empty if it is not known yet. */
    render(data: T, instanceId: string): string;
    /**
     * Bring the rendered markup to life. Called once for each activity on the page. `signal` aborts when the activity
     * leaves the page: release with it whatever is started outside its elements (listeners on the document, timers,
     * players).
     */
    mount(root: HTMLElement, data: T, instanceId: string, signal: AbortSignal): void;
}

/** What `ideviceNode.js` and `exe_export.js` expect of the export object of a JSON iDevice. */
export interface ClassicRuntime {
    renderView(data: unknown, accessibility: unknown, template: string, instanceId?: string): string | false;
    renderBehaviour(data: unknown): void;
    init(): void;
}

/** In place of an activity from a later version. */
const unsupportedNotice = (data: unknown): string =>
    `<p class="alert alert-warning exe-activity-alert">${escapeHtml(unsupportedText(data))}</p>`;

export function createRuntime<T extends VersionedData>(definition: RuntimeDefinition<T>): ClassicRuntime {
    return {
        renderView(data, _accessibility, template, instanceId) {
            if (!isRecord(data) || Object.keys(data).length === 0) return false;
            const activity = isUnsupported(definition.data, data)
                ? unsupportedNotice(data)
                : definition.render(loadData(definition.data, data), instanceId || asString(data.ideviceId));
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
            // The export carries the markup saved by the later version, which this code cannot bring to life.
            if (isUnsupported(definition.data, data)) {
                root.innerHTML = unsupportedNotice(data);
                return;
            }
            definition.mount(root, loadData(definition.data, data), data.ideviceId, signalWhileInPage(root));
        },

        init() {},
    };
}
