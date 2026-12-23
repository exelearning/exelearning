import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom } from '../testing/dom';
import { EditionForm } from './form';

describe('signal of the form', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('aborts before redrawing, with the elements still in the page, and on closing', () => {
        const log: string[] = [];
        let draw = 0;
        const form = new EditionForm(document.body, {}, [
            {
                id: 'one',
                title: 'One',
                render: form => {
                    const name = `field ${++draw}`;
                    const field = document.createElement('p');
                    form.signal.addEventListener('abort', () => log.push(`${name} ${field.isConnected}`));
                    return [field];
                },
            },
        ]);
        expect(log).toEqual([]);
        form.render();
        expect(log).toEqual(['field 1 true']);
        form.destroy();
        expect(log).toEqual(['field 1 true', 'field 2 true']);
    });
});
