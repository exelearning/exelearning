import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom } from '../testing/dom';
import { icon } from './icons';

describe('icons', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('draws one path for each line, in the colour of the text', () => {
        const svg = icon('arrowUp');
        expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
        expect(svg.getAttribute('class')).toBe('exe-kit-icon is-arrowUp');
        expect(svg.getAttribute('stroke')).toBe('currentColor');
        expect([...svg.children].map(path => path.getAttribute('d'))).toEqual(['M12 19V5', 'm5 12 7-7 7 7']);
    });

    it('is only decoration for assistive technology and the keyboard', () => {
        const svg = icon('delete');
        expect([svg.getAttribute('aria-hidden'), svg.getAttribute('focusable')]).toEqual(['true', 'false']);
    });
});
