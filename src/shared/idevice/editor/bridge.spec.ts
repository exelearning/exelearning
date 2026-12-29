import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { DataContract } from '../contract.types';
import { asString } from '../data';
import { installDom, query, type } from '../testing/dom';
import { createEdition } from './bridge';
import { textField } from './fields';

interface Sample {
    version: number;
    text: string;
}
const contract: DataContract<Sample> = {
    version: 2,
    create: () => ({ version: 2, text: 'new' }),
    parse: raw => ({ version: 2, text: asString(raw.text) }),
};

describe('edition object of an iDevice', () => {
    let restore: () => void;
    const edition = createEdition<Sample>({
        data: contract,
        sections: () => [
            {
                id: 'one',
                title: 'One',
                render: form => [textField(form, { target: form.data, key: 'text', path: 'text', label: 'Text' })],
                validate: data => (data.text ? [] : [{ path: 'text', message: 'Empty' }]),
            },
        ],
        beforeSave: data => ({ ...data, text: `${data.text}!` }),
    });
    const input = () => query<HTMLInputElement>('input');

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => {
        edition.destroyEdition();
        restore();
    });

    it('edits a copy, and completes the data on saving', () => {
        const stored = { version: 2, text: 'A', leftover: 1 };
        edition.init(document.body, stored);
        type(input(), 'B');
        expect(stored.text).toBe('A');
        expect(edition.save()).toEqual({ version: 2, text: 'B!' });
    });

    it('starts with new data, and does not save while something is missing', () => {
        edition.init(document.body, null);
        expect(input().value).toBe('new');
        type(input(), '');
        expect(edition.validateBeforeSave()).toBe(false);
        expect(edition.save()).toBe(false);
    });

    it('neither edits nor saves data from a later version, nor once it is closed', () => {
        edition.init(document.body, { version: 3 });
        expect(query('[role="alert"]').textContent).toContain('later version');
        expect(edition.save()).toBe(false);
        edition.init(document.body, null);
        edition.destroyEdition();
        expect(edition.validateBeforeSave()).toBe(false);
    });
});
