import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom } from '../testing/dom';
import { showWithMath } from './math';

const settle = (time = 10) => new Promise(done => setTimeout(done, time));

describe('formulas of short texts', () => {
    let restore: () => void;
    let element: HTMLElement;
    let drawn: string[];
    beforeEach(() => {
        restore = installDom();
        element = document.createElement('span');
        document.body.append(element);
        drawn = [];
        const typesetPromise = async ([target]: HTMLElement[]) => {
            drawn.push(target.textContent ?? '');
            throw new Error('A formula with a mistake');
        };
        Object.assign(window, { MathJax: { typesetPromise } });
    });
    afterEach(() => {
        Object.assign(window, { MathJax: undefined });
        restore();
    });

    it('draws only the texts with formulas, and once when the text changes quickly', async () => {
        showWithMath(element, 'Plain');
        await settle();
        expect([element.textContent, drawn]).toEqual(['Plain', []]);
        showWithMath(element, '\\(\\href{javascript:alert(1)}{x}\\)');
        await settle();
        expect(drawn).toEqual([]);
        showWithMath(element, '\\(x\\)', 5);
        showWithMath(element, '\\(x^2\\)', 5);
        await settle(40);
        expect(drawn).toEqual(['\\(x^2\\)']);
    });

    it('leaves the text as it is without MathJax or out of the page', async () => {
        showWithMath(element, '\\(x\\)');
        element.remove();
        await settle();
        document.body.append(element);
        Object.assign(window, { MathJax: undefined });
        showWithMath(element, '\\(y\\)');
        await settle();
        expect([element.textContent, drawn]).toEqual(['\\(y\\)', []]);
    });
});
