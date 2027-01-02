/**
 * Files whose name means something else in a URL, in HTML or in JSON (#2966).
 *
 * Every link of every format is followed the way a browser does, and has to lead to the file
 * that the project uses. The packages are read back with the real importer.
 */

import { describe, it, expect } from 'bun:test';
import * as Y from 'yjs';
import { unzipSync } from 'fflate';
import type {
    AssetProvider,
    ElpxExportOptions,
    ExportAsset,
    ExportDocument,
    ExportPage,
    ResourceProvider,
} from './interfaces';
import { FileSystemAssetHandler } from '../import/FileSystemAssetHandler';
import type { AssetMetadata } from '../import/interfaces';
import { ElpxImporter } from '../import/ElpxImporter';
import { ServerYjsDocumentWrapper } from './adapters/ServerYjsDocumentWrapper';
import { YjsDocumentAdapter } from './adapters/YjsDocumentAdapter';
import { ComponentExporter } from './exporters/ComponentExporter';
import { ElpxExporter } from './exporters/ElpxExporter';
import { Epub3Exporter } from './exporters/Epub3Exporter';
import { Html5Exporter } from './exporters/Html5Exporter';
import { ImsExporter } from './exporters/ImsExporter';
import { PageElpxExporter } from './exporters/PageElpxExporter';
import { PageExporter } from './exporters/PageExporter';
import { Scorm12Exporter } from './exporters/Scorm12Exporter';
import { Scorm2004Exporter } from './exporters/Scorm2004Exporter';
import { generateOdeXml } from './generators/OdeXmlGenerator';
import { FflateZipProvider } from './providers/FflateZipProvider';
import { SCORM12_RUNTIME_SOURCE_PATHS } from './utils/Scorm12Runtime';

/** Names with special characters, next to the ones they could be mistaken for. */
const PATHS = [
    'photo#1.png',
    'photo%231.png',
    'what?.png',
    'Live Well.png',
    'Live%20Well.png',
    '100%.png',
    'photo&copy;.png',
    'Tom & Jerry.png',
    'a"b.png',
    'a\u2028b.png',
    "l'ete (1).png",
    'Unit 1/cover.png',
    'Unit 2/cover.png',
    'Unit 1/Unit 1 map.png',
    'Unit 2/Unit 1 map.png',
    'guide.pdf',
    'guide#1.pdf',
    '100% guide.pdf',
];

/** How content.xml writes the names that it cannot hold. The XML parser turns U+2028 into a line break. */
const ENCODED: Record<string, string> = {
    'a"b.png': '%61%22%62%2E%70%6E%67',
    'a\u2028b.png': '%61%E2%80%A8%62%2E%70%6E%67',
};

const FORMATS = {
    website: Html5Exporter,
    'single page': PageExporter,
    'SCORM 1.2': Scorm12Exporter,
    'SCORM 2004': Scorm2004Exporter,
    IMS: ImsExporter,
    EPUB: Epub3Exporter,
    ELPX: ElpxExporter,
};
const eachFormat = Object.entries(FORMATS);

const text = (value: string) => new TextEncoder().encode(value);
const textOf = (data: Uint8Array | undefined) => data && new TextDecoder().decode(data);
const idOf = (path: string) => `00000000-0000-4000-8000-${String(PATHS.indexOf(path)).padStart(12, '0')}`;
const refTo = (path: string) => `asset://${idOf(path)}${path.slice(path.lastIndexOf('.'))}`;

function projectAsset(path: string, id = idOf(path)): ExportAsset {
    const slash = path.lastIndexOf('/');
    return {
        id,
        filename: path.slice(slash + 1),
        folderPath: path.slice(0, Math.max(slash, 0)),
        originalPath: `${id}/${path.slice(slash + 1)}`,
        mime: path.endsWith('.pdf') ? 'application/pdf' : 'image/png',
        data: text(`bytes of ${path}`),
    };
}

function providerOf(list: ExportAsset[]): AssetProvider {
    return {
        getProjectAssets: async () => list,
        getAllAssets: async () => list,
        getAsset: async id => list.find(asset => asset.id === id) || null,
        listAssetMetadata: async () =>
            list.map(({ id, filename, folderPath, mime }) => ({ id, filename, folderPath, mime })),
        forEachAsset: async callback => {
            for (const asset of list) await callback(asset);
            return list.length;
        },
    };
}

const resources: ResourceProvider = {
    fetchTheme: async () => new Map([['style.css', text('body {}')]]),
    fetchIdeviceResources: async () => new Map(),
    fetchBaseLibraries: async () => new Map([['common.js', text('')]]),
    fetchScormFiles: async version =>
        new Map(
            (version === '1.2' ? SCORM12_RUNTIME_SOURCE_PATHS : ['SCORM_API_wrapper.js', 'SCOFunctions.js']).map(
                path => [path, text('')],
            ),
        ),
    fetchLibraryFiles: async () => new Map(),
    fetchContentCss: async () => new Map([['content/css/base.css', text('body {}')]]),
    normalizeIdeviceType: type => type,
    fetchExeLogo: async () => null,
    fetchGlobalFontFiles: async () => null,
    fetchI18nFile: async () => '',
    fetchI18nTranslations: async () => new Map(),
};

function component(id: string, type: string, content: string, properties: Record<string, unknown> = {}) {
    return { id, type, order: 0, content, properties };
}

/** Two pages that use every file in the HTML, and some of them also in properties and in an icon. */
function createPages(): ExportPage[] {
    const html = PATHS.map(path =>
        path.endsWith('.pdf')
            ? `<a href="${refTo(path)}#page=2">${idOf(path)}</a>`
            : `<img src="${refTo(path)}" alt="">`,
    ).join('');
    return [
        {
            id: 'page-1',
            title: 'Home',
            parentId: null,
            order: 0,
            blocks: [
                {
                    id: 'block-1',
                    name: 'All the files',
                    iconName: refTo('photo#1.png'),
                    order: 0,
                    components: [
                        component('text', 'text', html, { textTextarea: html }),
                        component('gallery', 'image-gallery', '', {
                            '0': { img: refTo('a"b.png'), thumbnail: refTo('photo%231.png') },
                        }),
                        component('download', 'download-source-file', '<a href="exe-package:elp">Download</a>'),
                    ],
                },
            ],
        },
        {
            id: 'page-2',
            title: 'Subpage',
            parentId: 'page-1',
            order: 1,
            blocks: [{ id: 'block-2', name: 'In a folder', order: 0, components: [component('sub', 'text', html)] }],
        },
    ];
}

function documentOf(pages: ExportPage[]): ExportDocument {
    const meta = { title: 'Special names', author: '', language: 'en', theme: 'base', exportSource: true };
    return {
        getMetadata: () => meta,
        getNavigation: () => pages,
        getContentXml: async (processed = pages) => generateOdeXml(meta, processed),
    };
}

type Files = Record<string, Uint8Array>;

async function exportWith(
    Exporter: (typeof FORMATS)[keyof typeof FORMATS],
    pages = createPages(),
    options: Parameters<Html5Exporter['export']>[0] = {},
    { document = documentOf(pages), assets = PATHS.map(path => projectAsset(path)) } = {},
): Promise<Uint8Array> {
    const exporter = new Exporter(document, resources, providerOf(assets), new FflateZipProvider());
    const result = await exporter.export(options);
    if (!result.success) throw new Error(result.error);
    return result.data as Uint8Array;
}

const unescapeXml = (value: string) =>
    value
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');

/** The content of the file that a URL of `page` leads to, and the fragment of the URL. */
function follow(files: Files, page: string, url: string): [content: string | undefined, fragment: string] {
    const { pathname, hash } = new URL(url, `http://site/${page}`);
    return [textOf(files[decodeURIComponent(pathname.slice(1))]), hash];
}

/** What the links to project files of a page lead to, wherever they are: attributes or data. */
function linkedFrom(files: Files, page: string) {
    const urls = unescapeXml(textOf(files[page]) ?? '').matchAll(/(?:\.\.\/)?content\/resources\/[^"'\\\s<>)]*/g);
    return Array.from(urls, ([url]) => follow(files, page, url));
}

const pagesOf = (files: Files) => Object.keys(files).filter(name => /\.x?html$/.test(name) && !/nav|toc/.test(name));
const contents = (paths: string[]) => new Set<string | undefined>(paths.map(path => `bytes of ${path}`));
const contentXmlOf = (files: Files) => textOf(files['content.xml'] ?? files['EPUB/content.xml'])!;

/** Import a package as the command line does. Only the disk is replaced: Windows rejects ? and ". */
async function importPackage(data: Uint8Array) {
    const stored: ExportAsset[] = [];
    class MemoryFiles extends FileSystemAssetHandler {
        async storeAsset(id: string, content: Uint8Array, metadata: AssetMetadata) {
            stored.push({ ...projectAsset(id, id), data: content, mime: metadata.mimeType });
            return id;
        }
        async extractThemeFromZip() {
            return { themeName: null, themeDir: null, downloadable: false };
        }
    }
    const ydoc = new Y.Doc();
    const stats = await new ElpxImporter(ydoc, new MemoryFiles('')).importFromBuffer(data);
    return { ydoc, stats, stored };
}

describe('Files with special characters in their name (#2966)', () => {
    it.each(eachFormat)('%s: every link leads to its file', async (_name, Exporter) => {
        const files = unzipSync(await exportWith(Exporter));

        const pages = pagesOf(files);
        expect(pages.length).toBe(Exporter === PageExporter ? 1 : 2);
        for (const page of pages) {
            const linked = linkedFrom(files, page);
            expect(new Set(linked.map(([content]) => content))).toEqual(contents(PATHS));
            const withPage = linked.filter(([, fragment]) => fragment === '#page=2').map(([content]) => content);
            expect(new Set(withPage)).toEqual(contents(PATHS.filter(path => path.endsWith('.pdf'))));
            expect(textOf(files[page])).not.toContain('asset://');
            expect(textOf(files[page])).not.toContain('{{context_path}}');
        }
    });

    it('preview: every link leads to its file, also when only the properties name it', async () => {
        const pages = createPages();
        pages[0].blocks[0].components = [
            component('form', 'form', '', {
                questionsData: PATHS.map(path => ({ baseText: `<p><img src="${refTo(path)}"></p>` })),
            }),
        ];
        const assets = [...PATHS, 'unused.png'].map(path => projectAsset(path));
        const exporter = new Html5Exporter(documentOf(pages), resources, providerOf(assets), new FflateZipProvider());

        const map = await exporter.generateForPreview();

        const files = Object.fromEntries([...map].map(([path, data]) => [path, new Uint8Array(data)]));
        for (const page of ['index.html', 'html/subpage.html']) {
            expect(new Set(linkedFrom(files, page).map(([content]) => content))).toEqual(contents(PATHS));
        }
        expect(files['content/resources/unused.png']).toBeUndefined();
    });

    it.each(eachFormat)('%s: shows the custom icon of a block', async (_name, Exporter) => {
        const [home] = createPages();
        home.blocks[0].components = [component('text', 'text', '<p>Text</p>')];
        const files = unzipSync(await exportWith(Exporter, [home]));

        expect(linkedFrom(files, pagesOf(files)[0]).map(([content]) => content)).toEqual(['bytes of photo#1.png']);
    });

    it.each([
        ['SCORM 1.2', Scorm12Exporter, 'imsmanifest.xml'],
        ['SCORM 2004', Scorm2004Exporter, 'imsmanifest.xml'],
        ['IMS', ImsExporter, 'imsmanifest.xml'],
        ['EPUB', Epub3Exporter, 'EPUB/package.opf'],
    ] as const)('%s: every file of the manifest is in the package', async (_name, Exporter, manifest) => {
        const files = unzipSync(await exportWith(Exporter));

        const hrefs = [...textOf(files[manifest])!.matchAll(/<(?:file|item) [^>]*?href="([^"]*)"/g)];
        const listed = hrefs.map(([, href]) => follow(files, manifest, unescapeXml(href))[0]);
        expect(listed).not.toContain(undefined);
        for (const content of contents(PATHS)) expect(listed.filter(item => item === content)).toHaveLength(1);
    });

    it('website: lists the files by their real name for the download of the project', async () => {
        const files = unzipSync(await exportWith(Html5Exporter));

        const manifest = JSON.parse(/=(\{[\s\S]*\});/.exec(textOf(files['libs/elpx-manifest.js'])!)![1]);
        expect(manifest.files).toEqual(expect.arrayContaining(PATHS.map(path => `content/resources/${path}`)));
        for (const path of manifest.files) expect(Object.keys(files)).toContain(path);
    });

    describe('content.xml', () => {
        it.each(eachFormat)(
            '%s: names each file as the ZIP does, which released versions read',
            async (_n, Exporter) => {
                const xml = contentXmlOf(unzipSync(await exportWith(Exporter)));

                for (const path of PATHS) {
                    const name = ENCODED[path] ?? path;
                    const after = path.endsWith('.pdf') ? '#page=2"' : '"';
                    expect(xml).toContain(`{{context_path}}/content/resources/${name}${after}`);
                }
                expect(xml).toContain(`<iconName>${refTo('photo#1.png')}</iconName>`);
                expect(xml).toContain('<value>{{context_path}}/content/resources/photo#1.png</value>');
            },
        );

        it.each(eachFormat)('%s: reopens with every file, and exports them again', async (_name, Exporter) => {
            const { ydoc, stats, stored } = await importPackage(await exportWith(Exporter));
            try {
                expect(stats.missingAssets).toEqual([]);
                expect(stats.malformedProperties).toEqual([]);
                expect(stored.map(asset => asset.id).sort()).toEqual([...PATHS].sort());

                const document = new YjsDocumentAdapter(new ServerYjsDocumentWrapper(ydoc, 'project'));
                const again = unzipSync(await exportWith(Html5Exporter, [], {}, { document, assets: stored }));
                const original = unzipSync(await exportWith(Html5Exporter));
                for (const page of ['index.html', 'html/subpage.html']) {
                    expect(linkedFrom(again, page)).toEqual(linkedFrom(original, page));
                }
            } finally {
                ydoc.destroy();
            }
        });

        it('keeps a quoted image distinct from an extensionless attachment after CLI re-export', async () => {
            const image = projectAsset('a"b.png');
            const attachment = {
                ...projectAsset('%61%22%62%2E%70%6E%67', idOf('photo#1.png')),
                mime: 'application/octet-stream',
            };
            const [home] = createPages();
            home.blocks[0].iconName = '';
            const html = `<img src="asset://${image.id}.png"><a href="asset://${attachment.id}">file</a>`;
            home.blocks[0].components = [component('text', 'text', html)];
            const data = await exportWith(ElpxExporter, [home], {}, { assets: [image, attachment] });
            const { ydoc, stats, stored } = await importPackage(data);
            try {
                expect(stats.missingAssets).toEqual([]);
                const document = new YjsDocumentAdapter(new ServerYjsDocumentWrapper(ydoc, 'project'));
                const again = unzipSync(await exportWith(Html5Exporter, [], {}, { document, assets: stored }));
                expect(linkedFrom(again, 'index.html')).toEqual([
                    ['bytes of a"b.png', ''],
                    ['bytes of %61%22%62%2E%70%6E%67', ''],
                ]);
            } finally {
                ydoc.destroy();
            }
        });

        it('keeps the hidden pages of the packages that can be edited again', async () => {
            const pages = createPages();
            pages[1].properties = { visibility: false };
            for (const [name, Exporter] of eachFormat) {
                const xml = contentXmlOf(unzipSync(await exportWith(Exporter, pages)));
                // The single page has never included them.
                const hasHiddenPage = xml.includes('In a folder');
                expect({ name, hasHiddenPage }).toEqual({ name, hasHiddenPage: Exporter !== PageExporter });
                expect(xml.replace(/<iconName>[^<]*/g, '')).not.toContain('asset://');
            }
        });

        it('keeps the source of the diagrams that the pages draw', async () => {
            const [home] = createPages();
            home.blocks[0].components = [component('text', 'text', '<pre class="mermaid">graph TD</pre>')];
            const preRenderMermaid = async (html: string) => ({
                html: html.replace(/<pre class="mermaid">.*?<\/pre>/, '<svg id="diagram"></svg>'),
                hasMermaid: true,
                mermaidRendered: true,
                count: 1,
            });

            for (const Exporter of [PageExporter, Html5Exporter, ElpxExporter]) {
                const files = unzipSync(await exportWith(Exporter, [home], { preRenderMermaid }));
                expect(textOf(files['index.html'])).toContain('<svg id="diagram">');
                expect(contentXmlOf(files)).toContain('<pre class="mermaid">graph TD</pre>');
            }
        });
    });

    it('page export: packs the files of the exported pages only', async () => {
        const pages = createPages();
        pages[1].parentId = null;
        pages[1].blocks[0].iconName = refTo('what?.png');
        pages[1].blocks[0].components = [
            component('html', 'text', `<img src="${refTo('Unit 2/cover.png')}">`, { img: refTo('photo%231.png') }),
        ];
        const assets = providerOf(PATHS.map(path => projectAsset(path)));
        const exporter = new PageElpxExporter(documentOf(pages), resources, assets, new FflateZipProvider());

        const options: ElpxExportOptions = { rootPageId: 'page-2' };
        const result = await exporter.export(options);

        const names = Object.keys(unzipSync(result.data as Uint8Array));
        expect(names.filter(name => name.startsWith('content/resources/')).sort()).toEqual(
            ['Unit 2/cover.png', 'photo%231.png', 'what?.png'].map(path => `content/resources/${path}`),
        );
    });

    it('activity export: packs its files and the icon of its block', async () => {
        const assets = providerOf(PATHS.map(path => projectAsset(path)));
        const exporter = new ComponentExporter(documentOf(createPages()), resources, assets, new FflateZipProvider());

        const result = await exporter.exportComponent('block-1', 'gallery');

        expect(result.error).toBeUndefined();
        const files = unzipSync(result.data as Uint8Array);
        expect(Object.keys(files).sort()).toEqual([
            'content.xml',
            ...['a"b.png', 'photo#1.png', 'photo%231.png'].map(path => `content/resources/${path}`),
        ]);
        const xml = contentXmlOf(files);
        expect(xml).toContain('{{context_path}}/content/resources/%61%22%62%2E%70%6E%67');
        expect(xml).toContain('{{context_path}}/content/resources/photo%231.png');
        expect(xml).toContain('&quot;iconAsset&quot;:&quot;{{context_path}}/content/resources/photo#1.png&quot;');
    });
});
