import { expect, it } from 'bun:test';
import { installDom } from '../../shared/idevice/testing/dom';

it('publishes the export object where the application looks for it', async () => {
    const restore = installDom();
    try {
        await import('./export.entry');
        const published = (window as unknown as Record<string, object>).$formbuilder;
        expect(Object.keys(published)).toEqual(['renderView', 'renderBehaviour', 'init']);
    } finally {
        restore();
    }
});
