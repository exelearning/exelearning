import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom } from '../testing/dom';
import { signalWhileInPage } from './lifetime';

const settle = () => new Promise(done => setTimeout(done, 5));

describe('signalWhileInPage', () => {
    let restore: () => void;
    const add = () => document.body.appendChild(document.createElement('div'));

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('aborts only for the activity that leaves the page', async () => {
        const [one, two] = [add(), add()];
        const [first, second] = [signalWhileInPage(one), signalWhileInPage(two)];
        one.remove();
        await settle();
        expect([first.aborted, second.aborted]).toEqual([true, false]);
    });

    it('aborts when the element around the activity is emptied', async () => {
        const host = add();
        const signal = signalWhileInPage(host.appendChild(document.createElement('p')));
        host.innerHTML = '';
        await settle();
        expect(signal.aborted).toBe(true);
    });

    it('keeps an activity that is only moved', async () => {
        const [one, two] = [add(), add()];
        const signal = signalWhileInPage(one);
        two.after(one);
        await settle();
        expect(signal.aborted).toBe(false);
    });
});
