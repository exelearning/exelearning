import { describe, it, expect, beforeAll } from 'bun:test';
import { Elysia } from 'elysia';
import { staticFilesPlugin } from './static-files';

describe('staticFilesPlugin', () => {
    // Same order as src/index.ts: static files first, page routes after.
    const app = new Elysia().use(staticFilesPlugin).get('/', () => Response.redirect('/workarea', 302));
    // Let async plugins mount, as listen() does.
    beforeAll(() => app.modules);

    it('does not shadow the root route registered after it', async () => {
        const res = await app.handle(new Request('http://localhost/'));
        expect(res.status).toBe(302);
        expect(res.headers.get('location')).toBe('/workarea');
    });

    it('still serves files from public/', async () => {
        const res = await app.handle(new Request('http://localhost/favicon.ico'));
        expect(res.status).toBe(200);
    });
});
