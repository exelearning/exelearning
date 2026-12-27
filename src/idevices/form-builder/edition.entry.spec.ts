import { expect, it } from 'bun:test';
import { installDom } from '../../shared/idevice/testing/dom';

it('publishes the edition object where the application looks for it', async () => {
    const restore = installDom();
    try {
        await import('./edition.entry');
        const published = (window as unknown as Record<string, object>).$exeDevice;
        expect(Object.keys(published)).toEqual(['init', 'validateBeforeSave', 'save', 'destroyEdition']);
    } finally {
        restore();
    }
});
