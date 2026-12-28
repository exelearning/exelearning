import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query, type } from '../testing/dom';
import {
    checkboxField,
    fieldError,
    helpFor,
    numberField,
    optionalFields,
    radioField,
    sectionIntro,
    selectField,
    textField,
} from './fields';
import { EditionForm } from './form';

const sample = () => ({ text: 'A', size: 'small', on: false, mark: 5 });
type Sample = ReturnType<typeof sample>;

describe('fields of the form', () => {
    let restore: () => void;
    let form: EditionForm<Sample>;
    let data: Sample;
    const open = (render: (form: EditionForm<Sample>) => Node[]) => {
        data = sample();
        form = new EditionForm(document.body, data, [{ id: 'one', title: 'One', render }]);
    };
    const change = (control: HTMLElement) => control.dispatchEvent(new Event('change'));

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => {
        form?.destroy();
        restore();
    });

    it('stores what is typed, in one line or several', () => {
        open(form => [
            textField(form, { target: form.data, key: 'text', path: 'text', label: 'Text', multiline: true }),
        ]);
        const control = query<HTMLTextAreaElement>('textarea');
        expect([control.value, query('label').getAttribute('for')]).toEqual(['A', control.id]);
        type(control, 'B');
        expect(data.text).toBe('B');
    });

    it('marks a required field, and ties the help to it wherever it goes', () => {
        const options = { key: 'text', path: 'text', label: 'Text', help: 'Help', required: true } as const;
        open(form => [textField(form, { ...options, target: form.data, helpBelow: true })]);
        const control = query('input');
        expect(control.getAttribute('aria-required')).toBe('true');
        expect(control.getAttribute('aria-describedby')).toBe(`${control.id}-help ${control.id}-error`);
        expect(control.nextElementSibling?.id).toBe(`${control.id}-help`);
    });

    it('stores a choice and tells the iDevice before drawing the section again', () => {
        const seen: string[] = [];
        open(form => [
            selectField(form, {
                target: form.data,
                key: 'size',
                path: 'size',
                label: 'Size',
                options: ['small', 'big'].map(value => ({ value, label: value })),
                onChange: () => seen.push(data.size),
            }),
        ]);
        const before = query<HTMLSelectElement>('select');
        before.value = 'big';
        change(before);
        expect(seen).toEqual(['big']);
        expect(query('select')).not.toBe(before);
        expect(query<HTMLSelectElement>('select').value).toBe('big');
    });

    it('stores a checkbox, and draws the section again only when asked', () => {
        const seen: boolean[] = [];
        let rerender = false;
        const render = (form: EditionForm<Sample>) => [
            checkboxField(form, {
                target: form.data,
                key: 'on',
                path: 'on',
                label: 'On',
                rerender,
                onChange: checked => seen.push(checked),
            }),
        ];
        open(render);
        const box = query<HTMLInputElement>('input');
        box.checked = true;
        change(box);
        expect([data.on, query('input') === box]).toEqual([true, true]);
        rerender = true;
        form.render();
        const drawn = query<HTMLInputElement>('input');
        drawn.checked = false;
        change(drawn);
        expect([data.on, query('input') === drawn]).toEqual([false, false]);
        expect(seen).toEqual([true, false]);
    });

    it('corrects a number when the author leaves the field, not while typing', () => {
        open(form => [
            numberField(form, {
                target: form.data,
                key: 'mark',
                path: 'mark',
                label: 'Mark',
                min: 0,
                max: 10,
                step: 0.5,
                unit: '%',
                meaning: value => `${value} of 10`,
                normalize: value => Math.min(10, Number(value) || 0),
            }),
        ]);
        const control = query<HTMLInputElement>('input');
        expect(control.getAttribute('inputmode')).toBe('decimal');
        expect(query('.exe-kit-number').textContent).toBe('%5 of 10');
        type(control, '99');
        expect(query('output').textContent).toBe('10 of 10');
        expect([data.mark, control.value]).toEqual([10, '99']);
        control.dispatchEvent(new Event('blur'));
        expect(control.value).toBe('10');
    });

    it('offers a few choices in view, each with its help', () => {
        open(form => [
            radioField(form, {
                target: form.data,
                key: 'size',
                path: 'size',
                label: 'Size',
                options: [
                    { value: 'small', label: 'Small' },
                    { value: 'big', label: 'Big', help: 'Takes the whole page' },
                ],
            }),
        ]);
        const radios = () => [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
        expect(radios().map(radio => radio.checked)).toEqual([true, false]);
        expect(query(`#${radios()[1].getAttribute('aria-describedby')}`).textContent).toBe('Takes the whole page');
        radios()[1].checked = true;
        change(radios()[1]);
        expect(data.size).toBe('big');
        expect(radios().map(radio => radio.checked)).toEqual([false, true]);
    });

    it('remembers whether the author opened the optional fields', () => {
        open(form => [optionalFields(form, { path: 'more', title: 'More', open: false }, sectionIntro('Intro'))]);
        const details = query<HTMLDetailsElement>('details');
        expect([details.open, details.textContent]).toEqual([false, 'MoreIntro']);
        details.open = true;
        details.dispatchEvent(new Event('toggle'));
        form.render();
        expect(query<HTMLDetailsElement>('details').open).toBe(true);
    });

    it('keeps the place of an error, hidden, seen by all or only by assistive technology', () => {
        open(form => [fieldError(form, 'a'), fieldError(form, 'b', true), helpFor('b', 'Help')]);
        const [quiet, visible] = document.querySelectorAll<HTMLElement>('[data-kit-error]');
        expect([quiet.className, visible.className]).toEqual(['exe-kit-sr', 'exe-kit-error']);
        expect([quiet.hidden, visible.hidden]).toEqual([true, true]);
        expect(query('[data-kit-help="b"]').textContent).toBe('Help');
    });
});
