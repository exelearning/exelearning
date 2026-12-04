/**
 * Tests for ExportAssetResolver
 */
import { describe, it, expect } from 'bun:test';
import { ExportAssetResolver } from './ExportAssetResolver';

describe('ExportAssetResolver', () => {
    describe('constructor', () => {
        it('should use default options', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('asset://uuid/file.jpg')).toBe('content/resources/uuid/file.jpg');
        });

        it('should use custom basePath', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            expect(resolver.resolve('asset://uuid/file.jpg')).toBe('../content/resources/uuid/file.jpg');
        });

        it('should use custom resourceDir', () => {
            const resolver = new ExportAssetResolver({ resourceDir: 'assets' });
            expect(resolver.resolve('asset://uuid/file.jpg')).toBe('assets/uuid/file.jpg');
        });
    });

    describe('resolve', () => {
        it('should resolve asset:// URLs to relative paths', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('asset://abc123/image.jpg')).toBe('content/resources/abc123/image.jpg');
        });

        it('should handle files with spaces in names', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('asset://abc123/my image.jpg')).toBe('content/resources/abc123/my image.jpg');
        });

        it('should preserve blob: URLs', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('blob:http://localhost/abc123')).toBe('blob:http://localhost/abc123');
        });

        it('should preserve data: URLs', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('data:image/png;base64,abc')).toBe('data:image/png;base64,abc');
        });

        it('should handle {{context_path}} placeholders', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('{{context_path}}/uuid/file.jpg')).toBe('content/resources/uuid/file.jpg');
        });

        it('should return unchanged for other URLs', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('https://example.com/image.jpg')).toBe('https://example.com/image.jpg');
        });
    });

    describe('resolveSync', () => {
        it('should work identically to resolve', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            expect(resolver.resolveSync('asset://uuid/file.jpg')).toBe('../content/resources/uuid/file.jpg');
        });
    });

    describe('processHtml', () => {
        it('should resolve all asset:// URLs in HTML', () => {
            const resolver = new ExportAssetResolver();
            const html = '<img src="asset://uuid1/img.jpg"><img src="asset://uuid2/photo.png">';
            const result = resolver.processHtml(html);
            expect(result).toBe(
                '<img src="content/resources/uuid1/img.jpg"><img src="content/resources/uuid2/photo.png">',
            );
        });

        it('should resolve {{context_path}} placeholders in HTML', () => {
            const resolver = new ExportAssetResolver();
            const html = '<img src="{{context_path}}/uuid/file.jpg">';
            const result = resolver.processHtml(html);
            expect(result).toBe('<img src="content/resources/uuid/file.jpg">');
        });

        it('should handle empty HTML', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml('')).toBe('');
        });

        it('should preserve blob: URLs in HTML', () => {
            const resolver = new ExportAssetResolver();
            const html = '<img src="blob:http://localhost/abc123">';
            const result = resolver.processHtml(html);
            expect(result).toBe('<img src="blob:http://localhost/abc123">');
        });

        it('should apply basePath to all resolved URLs', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            const html = '<img src="asset://uuid/file.jpg">';
            const result = resolver.processHtml(html);
            expect(result).toBe('<img src="../content/resources/uuid/file.jpg">');
        });

        it('should handle files/tmp paths', () => {
            const resolver = new ExportAssetResolver();
            const html = '<img src="files/tmp/session123/uuid/file.jpg">';
            const result = resolver.processHtml(html);
            expect(result).toBe('<img src="content/resources/uuid/file.jpg">');
        });
    });

    describe('processHtmlSync', () => {
        it('should work identically to processHtml', () => {
            const resolver = new ExportAssetResolver();
            const html = '<img src="asset://uuid/file.jpg">';
            const result = resolver.processHtmlSync(html);
            expect(result).toBe('<img src="content/resources/uuid/file.jpg">');
        });
    });

    describe('withBasePath', () => {
        it('should create a new resolver with different basePath', () => {
            const resolver = new ExportAssetResolver({ resourceDir: 'assets' });
            const subpageResolver = resolver.withBasePath('../');

            expect(resolver.resolve('asset://uuid/file.jpg')).toBe('assets/uuid/file.jpg');
            expect(subpageResolver.resolve('asset://uuid/file.jpg')).toBe('../assets/uuid/file.jpg');
        });

        it('should preserve resourceDir when creating new resolver', () => {
            const resolver = new ExportAssetResolver({ resourceDir: 'custom' });
            const subpageResolver = resolver.withBasePath('../../');

            expect(subpageResolver.resolve('asset://uuid/file.jpg')).toBe('../../custom/uuid/file.jpg');
        });

        it('should not mutate the original resolver', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            const other = resolver.withBasePath('');

            expect(other).not.toBe(resolver);
            expect(other).toBeInstanceOf(ExportAssetResolver);
            expect(resolver.resolve('asset://uuid/a.png')).toBe('../content/resources/uuid/a.png');
            expect(other.resolve('asset://uuid/a.png')).toBe('content/resources/uuid/a.png');
        });
    });

    describe('resolve edge cases', () => {
        it('should resolve an asset:// URL with an empty path to the resource directory', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('asset://')).toBe('content/resources/');
        });

        it('should return an empty string unchanged', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('')).toBe('');
        });

        it('should keep nested path segments of asset:// URLs', () => {
            const resolver = new ExportAssetResolver({ basePath: '../../' });
            expect(resolver.resolve('asset://uuid/sub/dir/file.mp3')).toBe(
                '../../content/resources/uuid/sub/dir/file.mp3',
            );
        });

        it('should pass traversal-like segments through verbatim without normalising them', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('asset://uuid/../../etc/passwd')).toBe('content/resources/uuid/../../etc/passwd');
        });

        it('should leave a {{context_path}} placeholder without trailing slash untouched', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('{{context_path}}')).toBe('{{context_path}}');
        });

        it('should replace a {{context_path}}/ placeholder that is not at the start', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            expect(resolver.resolve('prefix/{{context_path}}/uuid/f.jpg')).toBe(
                'prefix/../content/resources/uuid/f.jpg',
            );
        });

        it('should not treat protocol-like strings that merely contain asset:// as assets', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.resolve('https://example.com/?u=asset://uuid/f.jpg')).toBe(
                'https://example.com/?u=asset://uuid/f.jpg',
            );
        });

        it('should fall back to defaults when options are explicitly undefined', () => {
            const resolver = new ExportAssetResolver({ basePath: undefined, resourceDir: undefined });
            expect(resolver.resolve('asset://uuid/f.jpg')).toBe('content/resources/uuid/f.jpg');
        });

        it('should honour an empty resourceDir', () => {
            const resolver = new ExportAssetResolver({ resourceDir: '' });
            expect(resolver.resolve('asset://uuid/f.jpg')).toBe('/uuid/f.jpg');
        });
    });

    describe('processHtml edge cases', () => {
        it('should return an empty string for null or undefined input', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml(null as unknown as string)).toBe('');
            expect(resolver.processHtmlSync(undefined as unknown as string)).toBe('');
        });

        it('should return HTML without asset references unchanged', () => {
            const resolver = new ExportAssetResolver();
            const html = '<p>Hello <a href="https://example.com/x.jpg">link</a></p>';
            expect(resolver.processHtml(html)).toBe(html);
        });

        it('should keep {{context_path}} placeholders that point to blob: or data: URLs', () => {
            const resolver = new ExportAssetResolver();
            const blob = '<img src="{{context_path}}/blob:http://localhost/1">';
            const data = '<img src="{{context_path}}/data:image/png;base64,AAA">';
            expect(resolver.processHtml(blob)).toBe(blob);
            expect(resolver.processHtml(data)).toBe(data);
        });

        it('should keep asset:// references that wrap blob: or data: URLs', () => {
            const resolver = new ExportAssetResolver();
            const blob = '<img src="asset://blob:http://localhost/1">';
            const data = "<img src='asset://data:image/png;base64,AAA'>";
            expect(resolver.processHtml(blob)).toBe(blob);
            expect(resolver.processHtml(data)).toBe(data);
        });

        it('should keep files/tmp paths whose relative part is a blob: or data: URL', () => {
            const resolver = new ExportAssetResolver();
            const blob = '<img src="files/tmp/session/blob:x/y">';
            const data = '<img src="files/tmp/session/data:x/y">';
            expect(resolver.processHtml(blob)).toBe(blob);
            expect(resolver.processHtml(data)).toBe(data);
        });

        it('should leave files/tmp paths without a uuid/file pair untouched', () => {
            const resolver = new ExportAssetResolver();
            const html = '<img src="files/tmp/onlyone.jpg">';
            expect(resolver.processHtml(html)).toBe(html);
        });

        it('should resolve quoted /files/tmp/ paths whose temp segment contains spaces', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            expect(resolver.processHtml('<img src="/files/tmp/my session/pic.jpg">')).toBe(
                '<img src="../content/resources/pic.jpg">',
            );
            // Single quotes are normalised to double quotes by this rule
            expect(resolver.processHtml("<img src='/files/tmp/my session/pic.jpg'>")).toBe(
                '<img src="../content/resources/pic.jpg">',
            );
        });

        it('should keep quoted /files/tmp/ paths that end in blob: or data: URLs', () => {
            const resolver = new ExportAssetResolver();
            const blob = '<img src="/files/tmp/my session/blob:x">';
            const data = '<img src="/files/tmp/my session/data:x">';
            expect(resolver.processHtml(blob)).toBe(blob);
            expect(resolver.processHtml(data)).toBe(data);
        });

        it('should resolve {{context_path}} both in attributes and in text', () => {
            const resolver = new ExportAssetResolver();
            const html = '<a href="{{context_path}}/a/b.pdf">{{context_path}}/c.pdf</a>';
            expect(resolver.processHtml(html)).toBe('<a href="content/resources/a/b.pdf">content/resources/c.pdf</a>');
        });

        it('should resolve asset:// URLs with spaces inside attributes', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml('<img src="asset://uuid/my photo.jpg" alt="x">')).toBe(
                '<img src="content/resources/uuid/my photo.jpg" alt="x">',
            );
        });

        it('should pass traversal-like asset paths through verbatim', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml('<img src="asset://uuid/../../etc/passwd">')).toBe(
                '<img src="content/resources/uuid/../../etc/passwd">',
            );
        });

        it('should resolve mixed reference kinds in one document', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            const html =
                '<img src="data:image/png;base64,AAA"><img src="asset://u1/a.png">' +
                '<img src="{{context_path}}/u2/b.png"><img src="files/tmp/s/u3/c.png">';
            expect(resolver.processHtml(html)).toBe(
                '<img src="data:image/png;base64,AAA"><img src="../content/resources/u1/a.png">' +
                    '<img src="../content/resources/u2/b.png"><img src="../content/resources/u3/c.png">',
            );
        });

        it('should keep the uuid directory of a files/tmp path followed by other markup containing a slash', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml('<img src="files/tmp/s/u3/c.png"><a href="https://example.com/x">x</a>')).toBe(
                '<img src="content/resources/u3/c.png"><a href="https://example.com/x">x</a>',
            );
        });

        it('should not let a files/tmp path cross quotes or whitespace into later markup', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml("<img src='files/tmp/s/u3/c.png'></a>")).toBe(
                "<img src='content/resources/u3/c.png'></a>",
            );
            expect(resolver.processHtml('see files/tmp/2025/01/16/sess/u3/c.png and </p>')).toBe(
                'see content/resources/u3/c.png and </p>',
            );
            // Two paths in one document keep their own uuid directories
            expect(resolver.processHtml('<img src="files/tmp/s/u1/a.png"><img src="files/tmp/s/u2/b.png">')).toBe(
                '<img src="content/resources/u1/a.png"><img src="content/resources/u2/b.png">',
            );
        });

        it('should resolve quoted root-relative /files/tmp/ paths to relative package paths', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml('<img src="/files/tmp/session/uuid/f.jpg">')).toBe(
                '<img src="content/resources/uuid/f.jpg">',
            );
        });

        it('should resolve root-relative /files/tmp/ paths in single-quoted, unquoted and CSS url() values', () => {
            const resolver = new ExportAssetResolver({ basePath: '../' });
            expect(resolver.processHtml("<img src='/files/tmp/2025/01/16/sess/uuid/f.jpg'>")).toBe(
                "<img src='../content/resources/uuid/f.jpg'>",
            );
            expect(resolver.processHtml('<img src=/files/tmp/s/uuid/f.jpg alt="x">')).toBe(
                '<img src=../content/resources/uuid/f.jpg alt="x">',
            );
            expect(resolver.processHtml('<div style="background:url(/files/tmp/s/uuid/bg.png)"></div>')).toBe(
                '<div style="background:url(../content/resources/uuid/bg.png)"></div>',
            );
            expect(resolver.processHtml('<img srcset="/files/tmp/s/u1/a.png 1x,/files/tmp/s/u2/b.png 2x">')).toBe(
                '<img srcset="../content/resources/u1/a.png 1x,../content/resources/u2/b.png 2x">',
            );
            expect(resolver.processHtml('/files/tmp/s/uuid/f.jpg')).toBe('../content/resources/uuid/f.jpg');
        });

        it('should keep the slash before files/tmp when it is part of a longer URL', () => {
            const resolver = new ExportAssetResolver();
            expect(resolver.processHtml('<img src="http://host/files/tmp/s/uuid/f.jpg">')).toBe(
                '<img src="http://host/content/resources/uuid/f.jpg">',
            );
        });
    });
});
