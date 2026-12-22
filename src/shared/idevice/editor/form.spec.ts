import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { buttonNamed, installDom, query, type } from '../testing/dom';
import { h } from './dom';
import { checkboxField, customField, fieldError, helpFor, optionalFields, selectField, textField } from './fields';
import { EditionForm, type Section } from './form';

interface Sample {
    title: string;
    note: string;
    size: 'small' | 'big';
    open: boolean;
    map: string;
}

const first: Section<Sample> = {
    id: 'first',
    title: 'First',
    render: form => [
        textField(form, {
            target: form.data,
            key: 'title',
            path: 'title',
            label: 'Title',
            help: 'Help',
            required: true,
        }),
        optionalFields(
            form,
            { path: 'more', title: 'More', open: false },
            textField(form, { target: form.data, key: 'note', path: 'note', label: 'Note' }),
        ),
    ],
    validate: data => (data.title ? [] : [{ path: 'title', message: 'Write the title', where: 'Start' }]),
};

const second: Section<Sample> = {
    id: 'second',
    title: 'Second',
    render: form => [
        selectField(form, {
            target: form.data,
            key: 'size',
            path: 'size',
            label: 'Size',
            options: [
                { value: 'small', label: 'Small' },
                { value: 'big', label: 'Big' },
            ],
        }),
        checkboxField(form, { target: form.data, key: 'open', path: 'open', label: 'Open' }),
        customField(form, {
            path: 'map',
            label: 'Map',
            help: 'Pick one',
            mount: host => {
                const input = h('input', { type: 'text', id: 'custom' });
                host.append(input);
            },
        }),
    ],
    validate: data => (data.map ? [] : [{ path: 'map', message: 'Pick a place' }]),
};

const later = () => new Promise(resolve => setTimeout(resolve, 60));

describe('EditionForm', () => {
    let restore: () => void;
    let host: HTMLElement;
    let data: Sample;
    let form: EditionForm<Sample>;

    beforeEach(() => {
        restore = installDom();
        host = document.body.appendChild(document.createElement('div'));
        data = { title: '', note: '', size: 'small', open: false, map: '' };
        form = new EditionForm(host, data, [first, second]);
    });
    afterEach(() => {
        form.destroy();
        restore();
    });

    const errorOf = (path: string) => query(`[data-kit-error="${path}"]`);
    const title = () => query<HTMLInputElement>('[data-kit-path="title"]');

    it('labels fields, and ties help and error to the control', () => {
        expect(query('label').getAttribute('for')).toBe(title().id);
        expect(title().getAttribute('aria-describedby')).toBe(`${title().id}-help ${title().id}-error`);
        expect(title().getAttribute('aria-required')).toBe('true');
    });

    it('is not born in red, and shows the error of a field once it is left', () => {
        expect(errorOf('title').hidden).toBe(true);
        title().focus();
        title().blur();
        expect(errorOf('title').hidden).toBe(false);
        expect(errorOf('title').textContent).toContain('Write the title');
        expect(title().getAttribute('aria-invalid')).toBe('true');

        type(title(), 'Something');
        expect(data.title).toBe('Something');
        expect(errorOf('title').hidden).toBe(true);
        expect(title().hasAttribute('aria-invalid')).toBe(false);
    });

    it('never marks an empty optional field', () => {
        const note = query<HTMLInputElement>('[data-kit-path="note"]');
        note.focus();
        note.blur();
        form.validate();
        expect(errorOf('note').hidden).toBe(true);
    });

    it('waits for the mouse button before moving the page with an error', async () => {
        title().focus();
        query('.exe-kit').dispatchEvent(new Event('pointerdown', { bubbles: true }));
        title().blur();
        expect(errorOf('title').hidden).toBe(true);
        document.dispatchEvent(new Event('pointerup'));
        await later();
        expect(errorOf('title').hidden).toBe(false);
    });

    it('explains every error when it cannot be saved, and goes to the first one', async () => {
        buttonNamed('Second').click();
        expect(form.validate()).toBe(false);

        const summary = query('.exe-kit-alert.alert-danger');
        expect(summary.hidden).toBe(false);
        expect([...summary.querySelectorAll('li')].map(item => item.textContent)).toEqual([
            'Start: Write the title',
            'Pick a place',
        ]);
        expect(document.activeElement).toBe(title());
        expect([...document.querySelectorAll('.exe-kit-count')].map(item => item.lastChild?.textContent)).toEqual([
            '1',
            '1',
        ]);
        await later();
        expect(query('[role="status"]').textContent).toContain('Fields to fix: 2');

        buttonNamed('Pick a place').click();
        expect((document.activeElement as HTMLElement).dataset.kitPath).toBe('map');
        expect(errorOf('map').hidden).toBe(false);
    });

    it('takes the summary away when everything is fixed', () => {
        form.validate();
        data.map = 'here';
        type(title(), 'Done');
        expect(query('.exe-kit-alert.alert-danger').hidden).toBe(true);
        expect(form.validate()).toBe(true);
    });

    it('moves between tabs with the keyboard', () => {
        const press = (key: string) =>
            query('[role="tablist"]').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        const selected = () => query('[aria-selected="true"]').textContent;
        press('ArrowRight');
        expect(selected()).toBe('Second');
        expect(document.activeElement?.textContent).toBe('Second');
        press('ArrowRight');
        expect(selected()).toBe('First');
        press('ArrowLeft');
        expect(selected()).toBe('Second');
        press('Home');
        expect(selected()).toBe('First');
        press('End');
        expect(selected()).toBe('Second');
        press('a');
        expect(selected()).toBe('Second');
    });

    it('stores choices and keeps the focus where it was', () => {
        buttonNamed('Second').click();
        const select = query<HTMLSelectElement>('select');
        select.focus();
        select.selectedIndex = 1;
        select.dispatchEvent(new Event('change'));
        expect(data.size).toBe('big');
        expect(document.activeElement?.id).toBe(select.id);

        const check = query<HTMLInputElement>('input[type="checkbox"]');
        check.checked = true;
        check.dispatchEvent(new Event('change'));
        expect(data.open).toBe(true);
    });

    it('shows the error of a custom control when the focus leaves it', () => {
        buttonNamed('Second').click();
        const custom = query('#custom');
        custom.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: custom as never }));
        expect(errorOf('map').hidden).toBe(true);
        custom.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        expect(errorOf('map').hidden).toBe(false);
    });

    it('offers a way back in its notices', () => {
        form.notify('Deleted', () => {
            data.title = 'Back';
        });
        const notice = query('.exe-kit-alert.alert-info');
        expect(notice.hidden).toBe(false);
        buttonNamed('Undo').click();
        expect(title().value).toBe('Back');
        expect(notice.hidden).toBe(true);

        form.notify('Copied');
        expect(notice.textContent).not.toContain('Undo');
        expect(notice.querySelector('button')).toBeNull();
        form.render();
        expect(notice.hidden).toBe(true);
    });

    it('marks required fields beforehand, and explains their errors only to assistive technology', () => {
        expect(query('.exe-kit-legend').textContent).toContain('Required field');
        expect(query('label .exe-kit-required').getAttribute('aria-hidden')).toBe('true');
        title().focus();
        title().blur();
        expect(errorOf('title').className).toBe('exe-kit-sr');
        expect(errorOf('title').querySelector('svg')).toBeNull();
    });

    it('says what is missing in place of the help when the field alone does not tell', () => {
        const help = helpFor('title', 'Help');
        const error = fieldError(form, 'title', true);
        query('.exe-kit-panel').append(help, error);
        form.touch('title');
        expect(help.hidden).toBe(true);
        expect(error.className).toBe('exe-kit-error');
        expect(error.querySelector('svg.exe-kit-icon')).not.toBeNull();
        type(title(), 'Done');
        expect(help.hidden).toBe(false);
        expect(error.hidden).toBe(true);
    });
});

describe('EditionForm with a single section', () => {
    it('shows no tabs', () => {
        const restore = installDom();
        const host = document.body.appendChild(document.createElement('div'));
        const data: Sample = { title: '', note: '', size: 'small', open: false, map: '' };
        const form = new EditionForm(host, data, [first]);
        expect(document.querySelector('[role="tablist"]')).toBeNull();
        expect(query('.exe-kit-panel').hasAttribute('role')).toBe(false);
        expect(query('.exe-kit-panel').hasAttribute('aria-labelledby')).toBe(false);
        expect(form.validate()).toBe(false);
        expect(document.activeElement?.getAttribute('data-kit-path')).toBe('title');
        form.destroy();
        restore();
    });
});
