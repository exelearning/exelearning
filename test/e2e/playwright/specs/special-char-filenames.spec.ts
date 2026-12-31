import { readFileSync } from 'node:fs';
import type { FrameLocator, Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { test, expect } from '../fixtures/auth.fixture';
import { getPreviewFrame, gotoWorkarea, waitForAppReady } from '../helpers/workarea-helpers';

/** Files whose name means something else in a URL, in HTML or in JSON (#2966). */
const images = [
    'photo#1.png',
    'photo%231.png',
    'what?.png',
    'Live%20Well.png',
    'Live Well.png',
    '100%.png',
    'photo&copy;.png',
    'a"b.png',
    'Tom & Jerry.png',
    'Unit 1/cover.png',
    'Unit 2/cover.png',
];
const icon = 'icon#1.png';
const documents = ['guide#1.pdf', '100% guide.pdf'];
// This extensionless attachment is named exactly like the encoded form of a"b.png.
const attachment = '%61%22%62%2E%70%6E%67';
const allFiles = [...images, icon, ...documents, attachment];

type CreateProject = (page: Page, title?: string) => Promise<string>;

/** Open a project with a block that uses every file. Each image has its own width, to tell them apart. */
async function openProject(page: Page, createProject: CreateProject): Promise<void> {
    const uuid = await createProject(page, 'Special asset filenames');
    await gotoWorkarea(page, uuid);
    await waitForAppReady(page);
    await page.evaluate(
        async ({ images, icon, documents, attachment, pdf }) => {
            const bridge = (window as any).eXeLearning.app.project._yjsBridge;
            const insert = (data: BlobPart, path: string, type: string) => {
                const folders = path.split('/');
                const file = new File([data], folders.pop()!, { type });
                return bridge.assetManager.insertImage(file, { folderPath: folders.join('/') });
            };
            const canvas = document.createElement('canvas');
            canvas.height = 1;
            const insertImage = async (width: number, path: string) => {
                canvas.width = width;
                const blob = await new Promise<Blob>(resolve => canvas.toBlob(data => resolve(data!)));
                return insert(blob, path, 'image/png');
            };

            let html = '<p><a href="exe-package:elp" download="exe-package:elp-name">Get the project</a></p>';
            for (const [index, path] of images.entries()) {
                html += `<img src="${await insertImage(index + 1, path)}" alt="asset-${index}">`;
            }
            for (const [index, name] of documents.entries()) {
                const data = Uint8Array.from(atob(pdf), char => char.charCodeAt(0));
                // Files with the same content share their id: tell the two documents apart
                const url = await insert(new Blob([data, `\n% ${index}`]), name, 'application/pdf');
                html += `<a href="${url}${index === 0 ? '#page=2' : ''}" target="_blank">document-${index}</a>`;
            }
            const link = await insert('different bytes', attachment, 'application/octet-stream');
            html += `<a href="${link}">Attachment</a>`;
            const pageId = bridge.documentManager.getNavigation().get(0).get('id');
            const blockId = bridge.structureBinding.createBlock(pageId, 'Special filenames');
            const iconUrl = await insertImage(images.length + 1, icon);
            bridge.structureBinding.updateBlock(blockId, { icon: { source: 'asset', value: iconUrl } });
            bridge.structureBinding.createComponent(pageId, blockId, 'text', {
                htmlContent: html,
                jsonProperties: { textTextarea: html },
            });
        },
        { images, icon, documents, attachment, pdf: readFileSync('test/fixtures/sample-1.pdf').toString('base64') },
    );
}

/** Export the project with the exporter that the menu uses. */
async function exportProject(page: Page, format: string): Promise<Record<string, Uint8Array>> {
    const data = await page.evaluate(async format => {
        const app = window as any;
        const bridge = app.eXeLearning.app.project._yjsBridge;
        const result = await app.SharedExporters.quickExport(
            format,
            bridge.documentManager,
            bridge.assetCache || null,
            bridge.resourceFetcher || null,
            {},
            bridge.assetManager,
        );
        if (!result.success) throw new Error(result.error);
        const blob = new Blob([result.data]);
        return new Promise<string>(resolve => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.readAsDataURL(blob);
        });
    }, format);
    return unzipSync(new Uint8Array(Buffer.from(data, 'base64')));
}

/** Every image of the page has to be its own one, not just any that loads. */
async function expectEveryImage(root: Page | FrameLocator): Promise<void> {
    const pictures = root.locator('img[alt^="asset-"]');
    await expect(pictures).toHaveCount(images.length);
    for (const index of images.keys()) {
        await expect(pictures.nth(index)).toHaveJSProperty('naturalWidth', index + 1);
    }
    await expect(root.locator('.box-icon img').last()).toHaveJSProperty('naturalWidth', images.length + 1);
}

/** Every link opens its document, in the page that the link says. */
async function expectEveryDocument(page: Page, preview: FrameLocator): Promise<void> {
    for (const [index, name] of documents.entries()) {
        const [viewer] = await Promise.all([
            page.context().waitForEvent('page'),
            preview.getByRole('link', { name: `document-${index}`, exact: true }).click(),
        ]);
        await expect(viewer).toHaveTitle(name);
        await expect(viewer.locator('#pn')).toHaveText(index === 0 ? '2' : '1');
        await viewer.close();
    }
}

test('shows files with special characters in their name in the preview', async ({
    authenticatedPage: page,
    createProject,
}) => {
    await openProject(page, createProject);

    await page.locator('#head-bottom-preview').click();

    await expectEveryImage(getPreviewFrame(page));
    await expect(page.locator('#preview-iframe')).toHaveAttribute('src', /\/viewer\//);
    await expectEveryDocument(page, getPreviewFrame(page));
});

test('shows them in the preview without Service Worker', async ({ authenticatedPage: page, createProject }) => {
    await page.addInitScript(() => {
        ServiceWorkerContainer.prototype.register = () => Promise.reject(new Error('Disabled by the test'));
    });
    await openProject(page, createProject);

    await page.locator('#head-bottom-preview').click();

    await expectEveryImage(getPreviewFrame(page));
    await expect(page.locator('#preview-iframe')).toHaveAttribute('src', /^blob:/);
    await expectEveryDocument(page, getPreviewFrame(page));
});

test('print preview keeps the texts and the links to other courses that name a file', async ({
    authenticatedPage: page,
    createProject,
}) => {
    await openProject(page, createProject);
    const links = [
        'https://other.example/course/content/resources/photo%231.png',
        'https://other.example/content/resources/guide%231.pdf#page=2',
        'https://other.example/files?list=intro.pdf,content/resources/guide%231.pdf#page=2',
        'https://other.example/viewer?filter=score&lt;3&amp;file=content/resources/guide%231.pdf#page=2',
        'https:&#47;&#47;other.example/viewer?file=content/resources/guide%231.pdf',
        'sms:+1234?body=content/resources/guide%231.pdf',
        `https://other.example/viewer?text=${'a'.repeat(5100)}&amp;file=content/resources/guide%231.pdf`,
    ];
    const paths = ['guide#1.pdf', 'Unit 1/cover.png', 'photo%231.png'].map(name => `content/resources/${name}`);
    const text = `See ${paths[0]}. The cover (${paths[1]}), viewer.html?file=${paths[2]} and more: ${paths[0]}`;
    const contents = [text, ...links];
    await page.evaluate(([text, ...links]) => {
        const app = (window as any).eXeLearning.app;
        const bridge = app.project._yjsBridge;
        const pageId = bridge.documentManager.getNavigation().get(0).get('id');
        const blockId = bridge.structureBinding.createBlock(pageId, 'Other courses');
        const pdf = 'content/resources/guide%231.pdf#page=2';
        const html = [
            ...links.map((url, i) => `<a href="${url}">Other course ${i}</a>`),
            `<a href="viewer.html?base%5B0%5D=https://other.example/&amp;file=${pdf}">Local viewer</a>`,
            `<a href="viewer.html?file=${encodeURIComponent(pdf)}">Encoded PDF</a>`,
            `<p id="paths">${text}</p>`,
        ].join(' ');
        bridge.structureBinding.createComponent(pageId, blockId, 'text', {
            htmlContent: html,
            jsonProperties: { textTextarea: html },
        });
        return app.modals.printpreview.show();
    }, contents);
    await expect(page.locator('#printPreviewOverlay')).toHaveAttribute('data-busy', 'false', { timeout: 30000 });
    const preview = page.frameLocator('.print-preview-iframe');
    await expectEveryImage(preview);
    await expect(preview.locator('#paths')).toHaveText(text);
    for (const [i, url] of links.entries()) {
        const href = url.replaceAll('&lt;', '<').replaceAll('&amp;', '&').replaceAll('&#47;', '/');
        await expect(preview.getByRole('link', { name: `Other course ${i}` })).toHaveAttribute('href', href);
    }
    await expect(preview.getByRole('link', { name: 'Local viewer' })).toHaveAttribute('href', /file=blob:.*#page=2$/);
    const encoded = await preview.getByRole('link', { name: 'Encoded PDF' }).getAttribute('href');
    expect(new URL(encoded!, 'https://course.example/').searchParams.get('file')).toMatch(/^blob:.*#page=2$/);
});

test('keeps them when the project is exported and opened again', async ({ authenticatedPage: page, createProject }) => {
    await openProject(page, createProject);
    const elpx = await exportProject(page, 'elpx');
    expect(Object.keys(elpx)).toEqual(expect.arrayContaining(allFiles.map(path => `content/resources/${path}`)));

    const files = Object.entries(elpx)
        .filter(([name]) => name === 'content.xml' || name.startsWith('content/resources/'))
        .map(([name, data]) => [name, [...data]] as const);

    // A separate document and asset cache, so that no file can come from the original project
    const reopened = await page.evaluate(async files => {
        const app = window as any;
        const entries = files.map(([name, data]) => [name, Uint8Array.from(data)]);
        const doc = new app.Y.Doc();
        const assets = new app.AssetManager(crypto.randomUUID());
        assets.setYjsBridge({ getAssetsMap: () => doc.getMap('assets') });
        try {
            const importer = new app.ElpxImporterCore(doc, new app.BrowserAssetHandler(assets), console);
            const stats = await importer.importFromBuffer(app.fflate.zipSync(Object.fromEntries(entries)));
            const blocks = doc.getArray('navigation').get(0).get('blocks').toArray();
            const block = blocks.find((item: any) => item.get('blockName') === 'Special filenames');
            const html = String(block.get('components').get(0).get('htmlView'));
            const paths = Array.from(`${html}${block.get('iconName')}`.matchAll(/asset:\/\/([0-9a-f-]+)/gi), match => {
                const { folderPath, filename } = assets.getAssetMetadata(match[1]);
                return [folderPath, filename].filter(Boolean).join('/');
            });
            return { paths, missing: stats.missingAssets, pageLink: html.includes('.pdf#page=2"') };
        } finally {
            assets.cleanup();
            doc.destroy();
        }
    }, files);

    expect(reopened).toEqual({ paths: [...images, ...documents, attachment, icon], missing: [], pageLink: true });
});

test('shows them in the exported website and in the project downloaded from it', async ({
    authenticatedPage: page,
    createProject,
}) => {
    await openProject(page, createProject);
    const website = await exportProject(page, 'html5');
    const types: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
    const visitor = await page.context().newPage();
    await visitor.route('http://website.test/**', route => {
        const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
        const contentType = types[name.split('.').pop()!];
        return website[name]
            ? route.fulfill({ body: Buffer.from(website[name]), contentType })
            : route.fulfill({ status: 404 });
    });

    await visitor.goto('http://website.test/index.html');
    await expectEveryImage(visitor);

    const [download] = await Promise.all([
        visitor.waitForEvent('download'),
        visitor.getByRole('link', { name: 'Get the project' }).click(),
    ]);
    const project = unzipSync(new Uint8Array(readFileSync((await download.path())!)));
    for (const name of ['content.xml', ...allFiles.map(path => `content/resources/${path}`)]) {
        expect(Buffer.from(project[name] ?? []).equals(website[name]), name).toBe(true);
    }
});
