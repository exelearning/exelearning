import { beforeEach, afterEach, describe, expect, it } from 'bun:test';
import { AssetUrlResolver } from './AssetUrlResolver';
import type { AssetProvider, ExportAsset } from '../interfaces';

const originalCreateObjectURL = URL.createObjectURL;

/** Build a provider over a fixed set of assets, optionally without the streaming method. */
function providerOf(assets: ExportAsset[], streaming = true): AssetProvider {
    const provider: Partial<AssetProvider> = {
        getAllAssets: async () => assets,
    };

    if (streaming) {
        provider.forEachAsset = async (callback: (asset: ExportAsset) => Promise<void>) => {
            for (const asset of assets) await callback(asset);
            return assets.length;
        };
    }

    return provider as AssetProvider;
}

function assetOf(overrides: Partial<ExportAsset> = {}): ExportAsset {
    return {
        id: 'uuid-1',
        filename: 'castle.png',
        mime: 'image/png',
        data: new Blob(['bytes'], { type: 'image/png' }),
        ...overrides,
    } as ExportAsset;
}

describe('AssetUrlResolver', () => {
    beforeEach(() => {
        let counter = 0;
        URL.createObjectURL = () => `blob:http://localhost/${++counter}`;
    });

    afterEach(() => {
        URL.createObjectURL = originalCreateObjectURL;
    });

    it('rewrites asset:// references to blob URLs', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf()]));
        await resolver.build();

        expect(resolver.resolve('<img src="asset://uuid-1">')).toBe('<img src="blob:http://localhost/1">');
    });

    it('rewrites content/resources references by filename', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf()]));
        await resolver.build();

        expect(resolver.resolve('<img src="content/resources/castle.png">')).toBe(
            '<img src="blob:http://localhost/1">',
        );
    });

    it('matches a reference that carries an extension the id lacks', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf({ id: 'uuid-1', filename: 'other.png' })]));
        await resolver.build();

        expect(resolver.resolve('<img src="asset://uuid-1.png">')).toBe('<img src="blob:http://localhost/1">');
    });

    it('falls back to the export path for unknown asset:// references', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf()]));
        await resolver.build();

        expect(resolver.resolve('<img src="asset://missing">')).toBe('<img src="content/resources/missing">');
    });

    it('leaves unknown content/resources references untouched', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf()]));
        await resolver.build();

        expect(resolver.resolve('<img src="content/resources/missing.png">')).toBe(
            '<img src="content/resources/missing.png">',
        );
    });

    it('does not consume JSON escape characters', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf()]));
        await resolver.build();

        expect(resolver.resolve('{"url":"asset://uuid-1","alt":"a"}')).toBe(
            '{"url":"blob:http://localhost/1","alt":"a"}',
        );
    });

    it('rewrites every reference in a string', async () => {
        const resolver = new AssetUrlResolver(
            providerOf([assetOf({ id: 'a', filename: 'a.png' }), assetOf({ id: 'b', filename: 'b.png' })]),
        );
        await resolver.build();

        const resolved = resolver.resolve('<a href="asset://a">0</a><a href="asset://b">1</a>');

        expect(resolved).toBe('<a href="blob:http://localhost/1">0</a><a href="blob:http://localhost/2">1</a>');
    });

    it('falls back to getAllAssets when streaming is unavailable', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf()], false));
        await resolver.build();

        expect(resolver.resolve('asset://uuid-1')).toBe('blob:http://localhost/1');
    });

    it('builds only once', async () => {
        const resolver = new AssetUrlResolver(providerOf([assetOf()]));
        await resolver.build();
        await resolver.build();

        expect(resolver.resolve('asset://uuid-1')).toBe('blob:http://localhost/1');
    });

    describe('building only what some content references', () => {
        const three = () => [
            assetOf({ id: 'a', filename: 'a.png' }),
            assetOf({ id: 'b', filename: 'b.png', folderPath: 'docs' }),
            assetOf({ id: 'c', filename: 'c.png' }),
        ];
        let walks: number;
        /** The three assets, counting how often they are walked. */
        const counted = () => {
            walks = 0;
            const provider = providerOf(three());
            const walk = provider.forEachAsset!;
            provider.forEachAsset = async callback => {
                walks++;
                return walk(callback);
            };
            return provider;
        };

        it('copies only the assets the content references', async () => {
            const resolver = new AssetUrlResolver(counted());
            await resolver.build('<img src="asset://a.png"><img src="content/resources/docs/b.png">');

            expect(resolver.resolve('asset://a content/resources/docs/b.png asset://c')).toBe(
                'blob:http://localhost/1 blob:http://localhost/2 content/resources/c',
            );
        });

        it('adds what a later call references, without copying again what is mapped', async () => {
            const resolver = new AssetUrlResolver(counted());
            await resolver.build('asset://a');
            await resolver.build('asset://a asset://c');

            expect(resolver.resolve('asset://a asset://c')).toBe('blob:http://localhost/1 blob:http://localhost/2');
        });

        it('does not walk the assets again when everything referenced is mapped', async () => {
            const resolver = new AssetUrlResolver(counted());
            await resolver.build('asset://a');
            await resolver.build('<img src="asset://a.png"> <img src="content/resources/a.png">');

            expect(walks).toBe(1);
        });

        it('maps the rest when later asked for every asset, and nothing after that', async () => {
            const resolver = new AssetUrlResolver(counted());
            await resolver.build('asset://a');
            await resolver.build();
            await resolver.build('asset://missing');

            expect(resolver.resolve('asset://a asset://b asset://c')).toBe(
                'blob:http://localhost/1 blob:http://localhost/2 blob:http://localhost/3',
            );
            expect(walks).toBe(2);
        });

        it('starts again once disposed', async () => {
            const resolver = new AssetUrlResolver(counted());
            await resolver.build();
            resolver.dispose();
            await resolver.build('asset://b');

            expect(resolver.resolve('asset://b')).toBe('blob:http://localhost/4');
        });
    });

    describe('without usable assets', () => {
        it('passes content through when there is no provider', async () => {
            const resolver = new AssetUrlResolver(null);
            await resolver.build();

            expect(resolver.resolve('<img src="asset://uuid-1">')).toBe('<img src="asset://uuid-1">');
        });

        it('skips assets that carry no data', async () => {
            const resolver = new AssetUrlResolver(providerOf([assetOf({ data: undefined })]));
            await resolver.build();

            expect(resolver.resolve('asset://uuid-1')).toBe('content/resources/uuid-1');
        });

        it('survives a provider that throws', async () => {
            const provider = {
                forEachAsset: async () => {
                    throw new Error('provider exploded');
                },
                getAllAssets: async () => [],
            } as unknown as AssetProvider;

            const resolver = new AssetUrlResolver(provider);
            await resolver.build();

            expect(resolver.resolve('asset://uuid-1')).toBe('content/resources/uuid-1');
        });

        it('returns empty content unchanged', async () => {
            const resolver = new AssetUrlResolver(providerOf([assetOf()]));
            await resolver.build();

            expect(resolver.resolve('')).toBe('');
        });
    });

    describe('percent-encoded filenames and fragments (#2966)', () => {
        it('only loads project URLs, even when other sites use the same export layout', async () => {
            const resolver = new AssetUrlResolver(providerOf([assetOf({ filename: 'cover 1.png' })]));
            const path = 'content/resources/cover%201.png';
            const external = [
                '<img src="https://other.example/course/' + path + '">',
                '<img src="//other.example/' + path + '">',
                '<a href="https://other.example/view?file=' + path + '">external</a>',
                'url(https://other.example/' + path + ')',
                'other/' + path,
            ].join(' ');
            await resolver.build(external);
            expect(resolver.resolve(path)).toBe(path);
            await resolver.build('url(../' + path + ')');
            expect(resolver.resolve(external)).toBe(external);
            expect(resolver.resolve('&quot;' + path + '&quot;')).toBe('&quot;blob:http://localhost/1&quot;');
            for (const prefix of ['', './', '../', '../../', '/', '{{context_path}}/']) {
                expect(resolver.resolve('url(' + prefix + path + ')')).toBe('url(blob:http://localhost/1)');
            }
        });

        it.each([
            ['<img srcset="URL 1x,URL 2x">', true],
            ['<img data-src=URL>', true],
            ['<iframe src="libs/viewer.html?a=1&amp;file=URL#page=2"></iframe>', true],
            ['<p style="background:url(&#39;URL&#39;)"></p>', true],
            ['&lt;p style=\\&quot;background:url(&amp;quot;URL&amp;quot;)\\&quot;&gt;', true],
            ['<iframe src="libs/viewer.html?from=https://other.example/&amp;file=URL"></iframe>', true],
            ['<iframe src="viewer.html?base%5B0%5D=https://other.example/&amp;file=URL"></iframe>', true],
            ['<a href="viewer.html?base[0]=https://other.example/&file=URL">', true],
            ['<a href="https://other.example/?filter=score&lt;3&amp;file=URL">', false],
            ['<a href="https:&#47;&#47;other.example/?file=URL">', false],
            ['<a href="sms:+1234?body=URL">', false],
            ['<a href="  https://other.example/files?list=intro.pdf, URL">', false],
            ['<a href="https://other.example/files?list=intro.pdf,\nURL">', false],
            ['<img srcset="https://other.example/img)?file=URL 1x">', false],
            ['<img srcset=" https://other.example/first.png 1x,URL 2x">', true],
            ['{"files":"a.pdf|URL","html":"<img srcset=\\"URL 1x,\\n\\tURL 2x\\">"}', true],
            [`<img srcset="a.png 1x,\n${' '.repeat(60)}URL 2x">`, true],
            ['<img src=\'URL\' data-src=&apos;URL&apos; onclick="show(`URL`)">', true],
            ['<p style="background: #fff url( URL )"></p>', true],
            ['{"html":"<p>Text</p>","url":"URL","pdf":"viewer.html?file=URL"}', true],
            ['<iframe src="viewer.html?title=&lt;b&gt;Unit&lt;/b&gt;&amp;file=URL"></iframe>', true],
            ['<p>See URL.</p>', false],
            [`<p>The photo (URL), viewer.html?file=URL ${'and more '.repeat(200)}, URL</p>`, false],
            ['<p>https://other.example/?q="unit 1"&amp;file=URL</p>', false],
            ['{"html":"<p class=\\"a\\">Path: URL</p>"}', false],
            ['{"question":"See URL.","answers":["The photo (URL)","It is\\n(URL)","File: URL"]}', false],
            ['<img title="Visita l\'https://other.example/" src="URL">', true],
            ['<p>The parents\' https://other.example/</p><img src="URL">', true],
            ['<p>\'https://other.example/</p><img src="URL">', true],
            ['<img srcset="https://other.example/?title=&quot;x&quot;&amp;file=URL 1x">', false],
            ['<iframe src="https://other.example/view?a=1&amp;file=URL"></iframe>', false],
            ['<iframe src=//other.example/view?file=URL></iframe>', false],
            ['<p style="background:url(&quot;//other.example/view?file=URL&quot;)"></p>', false],
            ['<img srcset="https://other.example/URL 1x,https://other.example/URL 2x">', false],
            ['<a href="https://other.example/files?list=intro.pdf,URL#page=2"></a>', false],
            ['<img srcset="URL 1x, https://other.example/?q=&lt;b&gt;x&lt;/b&gt;&amp;file=">', true],
            // The tags in the address of another website are not those of the page
            ['<img srcset="https://other.example/?list=&lt;li&gt;a&lt;/li&gt;,b 1x, URL 2x">', true],
            ['<p style="background:url(https://other.example/&lt;b&gt;/a.png),url(URL)"></p>', true],
            [
                '<img srcset="https://other.example/&lt;b&gt;/a.png, https://other.example/?q=&lt;i&gt;&amp;file=URL">',
                false,
            ],
            ['<a href="https://other.example/?q=&lt;b class=&quot;a&quot;&gt;c&lt;/b&gt;&amp;file=URL"></a>', false],
            ['<iframe src="viewer.html?title=a&lt;br&gt;b&amp;file=URL"></iframe>', true],
            ['<p>Open "URL" and "viewer.html?file=URL".</p>', false],
            ['<img srcset="a.png 1x, https://other.example/?q=&lt;b&gt;x&lt;/b&gt;&amp;file=URL 2x">', false],
            ['<p style="background:url(https://other.example/?q=&lt;b&gt;x&lt;/b&gt;&amp;file=URL)"></p>', false],
            ['<a href="https://other.example/files?list=intro.pdf, URL"></a>', false],
            ["<a href=\"https://other.example/files?list='intro.pdf','URL'\"></a>", false],
            ['<a href="https://other.example/unit (1)/my files/URL"></a>', false],
            ['{"url":"https://other.example/search?q=\\"intro\\",URL"}', false],
            ['<a href="mailto:someone@other.example?body=Look at URL"></a>', false],
            ['<p>&lt;code&gt;URL&lt;/code&gt;</p>', false],
        ])('finds a project URL wherever it starts, and only there: %s', async (context, isLocal) => {
            const resolver = new AssetUrlResolver(providerOf([assetOf({ filename: 'cover 1.png' })]));
            const html = context.replaceAll('URL', 'content/resources/cover%201.png');
            await resolver.build(html);
            await resolver.build('url(content/resources/cover%201.png)');

            expect(resolver.resolve(html)).toBe(isLocal ? context.replaceAll('URL', 'blob:http://localhost/1') : html);
        });

        it('tells the URLs of the project after a very long text, such as an embedded image', async () => {
            const resolver = new AssetUrlResolver(providerOf([assetOf({ filename: 'a.pdf' })]));
            const long = 'iVBORw0KGgo/'.repeat(100);
            const image = `<img src="data:image/png;base64,${long}">`;
            const external = `<a href="https://other.example/${long}?file=content/resources/a.pdf">`;
            await resolver.build(`${image}<a href="content/resources/a.pdf">${external}`);

            expect(resolver.resolve(`${image}<a href="content/resources/a.pdf">${external}`)).toBe(
                `${image}<a href="blob:http://localhost/1">${external}`,
            );
        });

        it('reads the scheme in capitals too', async () => {
            const resolver = new AssetUrlResolver(providerOf([assetOf({ id: 'asset-1', filename: 'a.pdf' })]));
            await resolver.build('ASSET://asset-1');

            expect(resolver.resolve('<a href="ASSET://asset-1#page=2">')).toBe(
                '<a href="blob:http://localhost/1#page=2">',
            );
        });

        it('finds a file of the project in the URL of another website that shows it', async () => {
            const resolver = new AssetUrlResolver(providerOf([assetOf({ id: 'asset-1', filename: 'a.pdf' })]));
            for (const url of ['asset://asset-1', '{{context_path}}/content/resources/a.pdf']) {
                const viewer = `<iframe src="https://docs.example/?list='${url}'&amp;file=content/resources/a.pdf">`;
                await resolver.build(viewer);

                expect(resolver.resolve(viewer)).toBe(viewer.replace(url, 'blob:http://localhost/1'));
            }
        });

        it('loads the space variant even after a previous pass cached the literal percent sequence', async () => {
            const resolver = new AssetUrlResolver(
                providerOf([
                    assetOf({ id: 'percent', filename: 'Live%20Well.png' }),
                    assetOf({ id: 'space', filename: 'Live Well.png' }),
                ]),
            );
            const percent = 'content/resources/Live%2520Well.png';
            const space = 'content/resources/Live%20Well.png';
            await resolver.build(percent);
            await resolver.build(space);
            expect(resolver.resolve(percent)).toBe('blob:http://localhost/1');
            expect(resolver.resolve(space)).toBe('blob:http://localhost/2');
        });

        it('resolves an encoded PDF URL only inside a local viewer and keeps its page', async () => {
            const resolver = new AssetUrlResolver(
                providerOf([assetOf({ filename: 'guide#1.pdf', mime: 'application/pdf' })]),
            );
            const file = encodeURIComponent('../content/resources/guide%231.pdf#page=2');
            const local = 'viewer.html?file=' + file;
            const remote = 'https://other.example/' + local;
            await resolver.build(remote);
            expect(resolver.resolve(local)).toBe(local);
            await resolver.build(local);
            const blobUrl = 'blob:http://localhost/1';
            expect(resolver.resolve(local)).toBe('viewer.html?file=' + encodeURIComponent(blobUrl + '#page=2'));
            for (const other of [remote, file, `<p>Open ${local}</p>`]) expect(resolver.resolve(other)).toBe(other);
        });

        it('keeps the PDF page when converting UUID references to blob URLs for printing', async () => {
            const id = '88888888-8888-8888-8888-888888888888';
            const resolver = new AssetUrlResolver(
                providerOf([assetOf({ id, filename: 'guide#1.pdf', mime: 'application/pdf' })]),
            );
            const html = `<a href="asset://${id}.pdf#page=2">P2</a>`;
            await resolver.build(html);
            expect(resolver.resolve(html)).toBe('<a href="blob:http://localhost/1#page=2">P2</a>');
        });

        it('resolves percent-encoded content/resources references and preserves PDF fragments', async () => {
            const resolver = new AssetUrlResolver(
                providerOf([
                    assetOf({ id: 'u1', filename: 'photo#1.png' }),
                    assetOf({ id: 'u2', filename: 'guide#1.pdf', mime: 'application/pdf' }),
                ]),
            );
            const html =
                '<img src="content/resources/photo%231.png"><a href="content/resources/guide%231.pdf#page=2">P2</a>';

            await resolver.build(html);

            expect(resolver.resolve(html)).toBe(
                '<img src="blob:http://localhost/1"><a href="blob:http://localhost/2#page=2">P2</a>',
            );
        });

        it('finds each file by its own folder, and reads a whole name with quotes inside JSON', async () => {
            const [first, second] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
            const resolver = new AssetUrlResolver(
                providerOf([
                    assetOf({ id: first, filename: 'a"b.png', folderPath: 'Unit 1' }),
                    assetOf({ id: second, filename: 'a"b.png', folderPath: 'Unit 2' }),
                ]),
            );
            const json = JSON.stringify({
                url: 'content/resources/Unit%202/a%22b.png',
                reference: `asset://${first}/a"b.png`,
            });
            await resolver.build(json);

            expect(JSON.parse(resolver.resolve(json))).toEqual({
                url: 'blob:http://localhost/2',
                reference: 'blob:http://localhost/1',
            });
        });

        it.each([
            ['<img src="content/resources/Tom &amp; Jerry.png">', 1],
            ['<img src="content/resources/Tom &#38; Jerry.png#page=2">', 1],
            ["<img src='content/resources/l&#39;ete (1).png'>", 2],
            ["<img src='{{context_path}}/content/resources/l&#x27;ete%20(1).png'>", 2],
            ["<iframe src='viewer.html?file=content%2Fresources%2Fl&#39;ete%20(1).png&amp;page=2'></iframe>", 2],
            ['<iframe srcdoc="<embed src=\'viewer.html?file=content%2Fresources%2Fl&amp;apos;ete%20(1).png\'>">', 2],
            ['<div data-json="{&quot;image&quot;:&quot;content/resources/Tom &amp;amp; Jerry.png&quot;}">', 1],
            [JSON.stringify({ html: '<img src="content/resources/a&quot;b.png">' }), 3],
            [JSON.stringify({ image: 'content/resources/a"b.png' }), 3],
            // A name that nobody escaped
            ['<img src="content/resources/photo&copy;.png">', 4],
        ])('finds a name with some of its characters escaped: %s', async (html, number) => {
            const names = ['Tom & Jerry.png', "l'ete (1).png", 'a"b.png', 'photo&copy;.png', 'photo©.png', 'Tom'];
            const resolver = new AssetUrlResolver(
                providerOf(names.map(filename => assetOf({ id: filename, filename }))),
            );
            await resolver.build();

            const blobUrl = `blob:http://localhost/${number}`;
            const resolved = resolver.resolve(html);
            expect(resolved).toBe(
                html
                    .replace(/(?:\{\{context_path\}\}\/)?content\/resources\/.*?\.png/, blobUrl)
                    .replace(/content%2Fresources%2F.*?\.png/, encodeURIComponent(blobUrl)),
            );
        });

        it('takes a URL for a path and an asset:// reference for an id', async () => {
            const id = '33333333-3333-4333-8333-333333333333';
            const resolver = new AssetUrlResolver(
                providerOf([assetOf({ id, filename: 'photo.png' }), assetOf({ id: 'other', filename: `${id}.png` })]),
            );
            const html = `<img src="content/resources/${id}.png"><img src="asset://${id}.png">`;
            await resolver.build(html);

            expect(resolver.resolve(html)).toBe(
                '<img src="blob:http://localhost/2"><img src="blob:http://localhost/1">',
            );
        });
    });
});
