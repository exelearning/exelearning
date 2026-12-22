import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../testing/dom';
import { h } from './dom';
import { EditionForm } from './form';
import { group } from './group';

describe('group', () => {
    let restore: () => void;
    let form: EditionForm<object>;
    const render = (open?: boolean) =>
        group(form, { id: 'more', title: 'More', open }, h('p', { id: 'inside' }, 'Inside'), false, null, undefined);

    beforeEach(() => {
        restore = installDom();
        form = new EditionForm(document.body.appendChild(document.createElement('div')), {}, [
            { id: 'only', title: 'Only', render: () => [] },
        ]);
    });
    afterEach(() => {
        form.destroy();
        restore();
    });

    it('is a fieldset named by the button that folds it', () => {
        const element = render(false);
        const toggle = query<HTMLButtonElement>('legend > button', element);
        const body = query(`#${toggle.getAttribute('aria-controls')}`, element);
        expect(element.tagName).toBe('FIELDSET');
        expect(toggle.textContent).toBe('More');
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(body.hidden).toBe(true);
        expect(body.children).toHaveLength(1);

        toggle.click();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(body.hidden).toBe(false);
        expect(element.classList.contains('is-open')).toBe(true);
    });

    it('is open unless told otherwise, and remembers what the author chose', () => {
        query<HTMLButtonElement>('button', render()).click();
        expect(query('.exe-kit-group-body', render()).hidden).toBe(true);
    });
});
