import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom } from '../testing/dom';
import { button, h, hiddenText } from './dom';

describe('elements of the form', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('creates elements, with text as text and without the attributes that are off', () => {
        const element = h('p', { id: 'a', hidden: true, title: undefined, lang: false }, '<b>', null, h('i'), false);
        expect(element.outerHTML).toBe('<p id="a" hidden="">&lt;b&gt;<i></i></p>');
        expect(hiddenText('A').outerHTML).toBe('<span class="exe-kit-sr">A</span>');
    });

    it('creates buttons that say what they do, also with only an icon', () => {
        let clicks = 0;
        const add = button({ label: 'Add', icon: 'add', kind: 'add', onClick: () => clicks++ });
        expect([add.type, add.textContent, add.getAttribute('aria-label')]).toEqual(['button', 'Add', null]);
        const remove = button({ label: 'Delete', icon: 'delete', kind: 'icon', danger: true, onClick: () => clicks++ });
        expect([remove.textContent, remove.getAttribute('aria-label'), remove.title]).toEqual(['', 'Delete', 'Delete']);
        expect(remove.className).toBe('exe-kit-button is-icon is-danger');
        add.click();
        remove.click();
        expect(clicks).toBe(2);
    });

    it('keeps an unavailable button in reach of the focus, without doing anything', () => {
        let clicks = 0;
        const up = button({ label: 'Up', unavailable: true, onClick: () => clicks++ });
        up.click();
        expect([clicks, up.disabled, up.getAttribute('aria-disabled')]).toEqual([0, false, 'true']);
    });
});
