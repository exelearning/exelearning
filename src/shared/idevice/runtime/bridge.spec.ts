import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { DataContract } from '../contract.types';
import { asString } from '../data';
import { installDom, query } from '../testing/dom';
import { createRuntime } from './bridge';

interface Sample {
    version: number;
    text: string;
}
const contract: DataContract<Sample> = {
    version: 2,
    create: () => ({ version: 2, text: 'new' }),
    parse: raw => ({ version: 2, text: asString(raw.text) }),
};

describe('export object of an iDevice', () => {
    let restore: () => void;
    let mounted: [string, string, AbortSignal][];
    const runtime = createRuntime<Sample>({
        className: 'sample',
        data: contract,
        render: data => `<b>${data.text}</b>`,
        mount: (_root, data, instanceId, signal) => mounted.push([data.text, instanceId, signal]),
    });

    beforeEach(() => {
        restore = installDom();
        mounted = [];
    });
    afterEach(() => restore());

    it('puts the activity in the template, whatever its text has', () => {
        expect(runtime.renderView({ version: 2, text: '$& $1' }, null, '<div>{content}</div>')).toBe(
            '<div><div class="exe-activity sample"><b>$& $1</b></div></div>',
        );
        expect(runtime.renderView({ version: 2, text: 'A' }, null, '')).toContain('<b>A</b>');
        for (const nothing of [null, {}, 'text']) expect(runtime.renderView(nothing, null, '{content}')).toBe(false);
    });

    it('starts each activity of the page once', () => {
        const data = { version: 2, text: 'A', ideviceId: 'one' };
        document.body.innerHTML = `<div id="one">${runtime.renderView(data, null, '')}</div>`;
        runtime.renderBehaviour(data);
        runtime.renderBehaviour(data);
        runtime.init();
        expect(mounted.map(([text, id, signal]) => [text, id, signal.aborted])).toEqual([['A', 'one', false]]);
        for (const other of [null, { text: 'A' }, { ...data, ideviceId: 'gone' }]) runtime.renderBehaviour(other);
        expect(mounted).toHaveLength(1);
    });

    it('shows a notice in place of an activity from a later version, also over its saved markup', () => {
        const data = { version: 3, text: 'A', ideviceId: 'one' };
        expect(runtime.renderView(data, null, '')).toContain('alert-warning');
        document.body.innerHTML = '<div id="one"><div class="exe-activity sample"><b>A</b></div></div>';
        runtime.renderBehaviour(data);
        expect(query('.sample').innerHTML).toContain('alert-warning');
        expect(mounted).toEqual([]);
    });
});
