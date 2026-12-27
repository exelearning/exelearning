import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../testing/dom';
import { confirmLoss } from './confirm';

describe('confirm before losing something', () => {
    let restore: () => void;
    let asked: [string, string][];
    let accept: () => void;
    let done: number;
    const close = () => query('#modalConfirm').dispatchEvent(new Event('hidden.bs.modal'));
    const ask = () => confirmLoss('Delete: Question 1', 'Sure?', () => done++);

    beforeEach(() => {
        restore = installDom();
        asked = [];
        done = 0;
        document.body.innerHTML = '<button id="opener"></button><div id="modalConfirm"></div>';
        const confirm = (title: string, body: string, onAccept: () => void) => {
            asked.push([title, body]);
            accept = onAccept;
        };
        Object.assign(window, { eXe: { app: { confirm } } });
        query('#opener').focus();
    });
    afterEach(() => restore());

    it('acts once the dialog of the application has closed, and asks only once', () => {
        ask();
        ask();
        expect(asked).toEqual([['Delete: Question 1', 'Sure?']]);
        accept();
        expect(done).toBe(0);
        close();
        close();
        expect(done).toBe(1);
    });

    it('does nothing when the author cancels, and gives the focus back', () => {
        ask();
        query('#opener').blur();
        close();
        expect(done).toBe(0);
        expect(document.activeElement?.id).toBe('opener');
        // It can be asked again.
        ask();
        accept();
        close();
        expect(done).toBe(1);
    });

    it('asks with the browser where there is no dialog of the application', () => {
        query('#modalConfirm').remove();
        Object.assign(window, { confirm: () => false });
        ask();
        expect(done).toBe(0);
        Object.assign(window, { confirm: () => true });
        ask();
        expect(done).toBe(1);
    });
});
