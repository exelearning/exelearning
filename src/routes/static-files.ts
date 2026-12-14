import { staticPlugin } from '@elysiajs/static';

// Awaited so its routes mount in `.use()` order. Left as a promise, Elysia mounts it after every
// sync route, and since @elysiajs/static 1.4.12 it adds its own GET `/` (the assets dir, a 404),
// which then shadows the `/` → `/workarea` redirect in pages.ts.
export const staticFilesPlugin = await staticPlugin({
    assets: 'public',
    prefix: '/',
    alwaysStatic: false,
});
