/**
 * Tests for Theme Parser
 */
import { describe, it, expect } from 'bun:test';
import {
    parseThemeConfig,
    parseThemeConfigBasic,
    compareThemeIconNames,
    sortThemeIcons,
    type ThemeFileSystemReader,
    type ThemePathUtils,
} from './theme-parser';

describe('theme-parser', () => {
    // Mock file system for testing
    const createMockFs = (files: Record<string, string> = {}, dirs: string[] = []): ThemeFileSystemReader => ({
        existsSync: (path: string) => path in files || dirs.includes(path),
        readFileSync: (path: string, _encoding: 'utf-8') => files[path] || '',
        readdirSync: (path: string, options?: { withFileTypes: boolean }) => {
            const prefix = path.endsWith('/') ? path : path + '/';
            const entries = Object.keys(files)
                .filter(f => f.startsWith(prefix) && !f.slice(prefix.length).includes('/'))
                .map(f => f.slice(prefix.length));

            if (options?.withFileTypes) {
                return entries.map(name => ({
                    name,
                    isFile: () => true,
                    isDirectory: () => false,
                }));
            }
            return entries;
        },
    });

    // Mock path utilities
    const mockPath: ThemePathUtils = {
        join: (...paths: string[]) => paths.filter(Boolean).join('/'),
        extname: (p: string) => {
            const match = p.match(/\.[^./]+$/);
            return match ? match[0] : '';
        },
        basename: (p: string, ext?: string) => {
            const base = p.split('/').pop() || p;
            return ext && base.endsWith(ext) ? base.slice(0, -ext.length) : base;
        },
    };

    describe('parseThemeConfig', () => {
        it('should parse basic theme config', () => {
            const xmlContent = `<?xml version="1.0" encoding="utf-8"?>
<theme>
    <name>Base Theme</name>
    <version>1.0</version>
    <exe-version>3.0</exe-version>
    <author>eXeLearning</author>
    <description>A clean, minimal theme</description>
    <downloadable>1</downloadable>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'base',
                themePath: '/themes/base',
                type: 'base',
                themeUrl: '/files/perm/themes/base/base',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.id).toBe('base');
            expect(config!.name).toBe('base');
            expect(config!.dirName).toBe('base');
            expect(config!.displayName).toBe('Base Theme');
            expect(config!.title).toBe('Base Theme');
            expect(config!.type).toBe('base');
            expect(config!.version).toBe('1.0');
            expect(config!.compatibility).toBe('3.0');
            expect(config!.author).toBe('eXeLearning');
            expect(config!.description).toBe('A clean, minimal theme');
            expect(config!.downloadable).toBe('1');
            expect(config!.valid).toBe(true);
        });

        it('should use title tag if name not present', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <title>Modern Theme</title>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'modern',
                themePath: '/themes/modern',
                type: 'base',
                themeUrl: '/files/perm/themes/base/modern',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.displayName).toBe('Modern Theme');
            expect(config!.title).toBe('Modern Theme');
        });

        it('should fall back to themeId for display name', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <version>1.0</version>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'minimal',
                themePath: '/themes/minimal',
                type: 'base',
                themeUrl: '/files/perm/themes/base/minimal',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.displayName).toBe('minimal');
            expect(config!.title).toBe('minimal');
        });

        it('should scan for CSS files', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Multi CSS</name>
</theme>`;

            const mockFs = createMockFs(
                {
                    '/themes/multi/style.css': '/* main style */',
                    '/themes/multi/print.css': '/* print style */',
                    '/themes/multi/mobile.css': '/* mobile style */',
                },
                ['/themes/multi'],
            );

            const config = parseThemeConfig(xmlContent, {
                themeId: 'multi',
                themePath: '/themes/multi',
                type: 'base',
                themeUrl: '/files/perm/themes/base/multi',
                fs: mockFs,
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.cssFiles).toContain('style.css');
            expect(config!.cssFiles).toContain('print.css');
            expect(config!.cssFiles).toContain('mobile.css');
        });

        it('should default to style.css if no CSS files found', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Empty</name>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'empty',
                themePath: '/themes/empty',
                type: 'base',
                themeUrl: '/files/perm/themes/base/empty',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.cssFiles).toEqual(['style.css']);
        });

        it('should scan for JS files', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Interactive</name>
</theme>`;

            const mockFs = createMockFs(
                {
                    '/themes/interactive/theme.js': '// theme js',
                    '/themes/interactive/effects.js': '// effects',
                },
                ['/themes/interactive'],
            );

            const config = parseThemeConfig(xmlContent, {
                themeId: 'interactive',
                themePath: '/themes/interactive',
                type: 'base',
                themeUrl: '/files/perm/themes/base/interactive',
                fs: mockFs,
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.js).toContain('theme.js');
            expect(config!.js).toContain('effects.js');
        });

        it('should scan for icon files', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>With Icons</name>
</theme>`;

            const mockFs = createMockFs(
                {
                    '/themes/icons/icons/arrow.svg': '<svg></svg>',
                    '/themes/icons/icons/star.png': 'binary',
                    '/themes/icons/icons/check.gif': 'binary',
                },
                ['/themes/icons', '/themes/icons/icons'],
            );

            const config = parseThemeConfig(xmlContent, {
                themeId: 'icons',
                themePath: '/themes/icons',
                type: 'base',
                themeUrl: '/files/perm/themes/base/icons',
                fs: mockFs,
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.icons).toHaveProperty('arrow');
            expect(config!.icons.arrow.id).toBe('arrow');
            expect(config!.icons.arrow.type).toBe('img');
            expect(config!.icons.arrow.value).toBe('/files/perm/themes/base/icons/icons/arrow.svg');

            expect(config!.icons).toHaveProperty('star');
            expect(config!.icons.star.value).toBe('/files/perm/themes/base/icons/icons/star.png');
        });

        it('should return icons sorted by id regardless of readdir order (#2411)', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Unsorted Icons</name>
</theme>`;

            // createMockFs yields entries in object-key order, i.e. unsorted here
            const mockFs = createMockFs(
                {
                    '/themes/u/icons/udl_rep_informarse.svg': '<svg></svg>',
                    '/themes/u/icons/udl_exp_grupohomogeneo.svg': '<svg></svg>',
                    '/themes/u/icons/udl_eng_reto.svg': '<svg></svg>',
                    '/themes/u/icons/udl_eng_curiosidad.svg': '<svg></svg>',
                },
                ['/themes/u', '/themes/u/icons'],
            );

            const config = parseThemeConfig(xmlContent, {
                themeId: 'u',
                themePath: '/themes/u',
                type: 'base',
                themeUrl: '/files/perm/themes/base/u',
                fs: mockFs,
                path: mockPath,
            });

            expect(Object.keys(config!.icons)).toEqual([
                'udl_eng_curiosidad',
                'udl_eng_reto',
                'udl_exp_grupohomogeneo',
                'udl_rep_informarse',
            ]);
        });

        it('should use provided preview URL', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Custom Preview</name>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'custom',
                themePath: '/themes/custom',
                type: 'base',
                themeUrl: '/files/perm/themes/base/custom',
                previewUrl: '/style/custom/preview.png',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.preview).toBe('/style/custom/preview.png');
        });

        it('should default preview URL to theme URL + preview.png', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Default Preview</name>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'default',
                themePath: '/themes/default',
                type: 'site',
                themeUrl: '/site-files/themes/default',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.preview).toBe('/site-files/themes/default/preview.png');
        });

        it('should handle site type themes', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Site Theme</name>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'site-theme',
                themePath: '/data/themes/site/site-theme',
                type: 'site',
                themeUrl: '/v3.0/site-files/themes/site-theme',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.type).toBe('site');
            expect(config!.url).toBe('/v3.0/site-files/themes/site-theme');
        });

        it('should handle user type themes', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>User Theme</name>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'my-theme',
                themePath: '/user/themes/my-theme',
                type: 'user',
                themeUrl: '/user/themes/my-theme',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.type).toBe('user');
        });

        it('should use defaults for missing values', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
</theme>`;

            const config = parseThemeConfig(xmlContent, {
                themeId: 'empty',
                themePath: '/themes/empty',
                type: 'base',
                themeUrl: '/files/perm/themes/base/empty',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).not.toBeNull();
            expect(config!.version).toBe('1.0');
            expect(config!.compatibility).toBe('3.0');
            expect(config!.author).toBe('');
            expect(config!.description).toBe('');
            expect(config!.downloadable).toBe('1');
        });
    });

    describe('sortThemeIcons', () => {
        const icon = (id: string) => ({ id, title: id, type: 'img' as const, value: `/icons/${id}.svg` });

        it('returns a copy keyed in alphabetical order', () => {
            const input = { zeta: icon('zeta'), alpha: icon('alpha'), mid: icon('mid') };

            const sorted = sortThemeIcons(input);

            expect(Object.keys(sorted)).toEqual(['alpha', 'mid', 'zeta']);
            expect(sorted.alpha).toBe(input.alpha);
            expect(Object.keys(input)).toEqual(['zeta', 'alpha', 'mid']);
        });

        it('orders numeric suffixes naturally', () => {
            const sorted = sortThemeIcons({ icon10: icon('icon10'), icon2: icon('icon2'), icon1: icon('icon1') });

            expect(Object.keys(sorted)).toEqual(['icon1', 'icon2', 'icon10']);
        });

        it('returns an empty record for empty input', () => {
            expect(sortThemeIcons({})).toEqual({});
        });
    });

    describe('compareThemeIconNames', () => {
        it('compares names alphabetically with numeric awareness', () => {
            expect(compareThemeIconNames('a', 'b')).toBeLessThan(0);
            expect(compareThemeIconNames('b', 'a')).toBeGreaterThan(0);
            expect(compareThemeIconNames('same', 'same')).toBe(0);
            expect(compareThemeIconNames('icon2', 'icon10')).toBeLessThan(0);
        });
    });

    describe('parseThemeConfigBasic', () => {
        it('should parse basic fields without file system access', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Simple Theme</name>
    <version>2.0</version>
    <author>Test Author</author>
    <license>MIT</license>
</theme>`;

            const config = parseThemeConfigBasic(xmlContent, 'simple', 'base');

            expect(config).not.toBeNull();
            expect(config!.id).toBe('simple');
            expect(config!.displayName).toBe('Simple Theme');
            expect(config!.version).toBe('2.0');
            expect(config!.author).toBe('Test Author');
            expect(config!.license).toBe('MIT');
            expect(config!.type).toBe('base');
        });

        it('should not include file-dependent fields', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Test</name>
</theme>`;

            const config = parseThemeConfigBasic(xmlContent, 'test');

            expect(config).not.toBeNull();
            // These fields require file system access, so shouldn't be in basic config
            expect(config!.cssFiles).toBeUndefined();
            expect(config!.js).toBeUndefined();
            expect(config!.icons).toBeUndefined();
        });

        it('should default type to base', () => {
            const xmlContent = `<?xml version="1.0"?>
<theme>
    <name>Test</name>
</theme>`;

            const config = parseThemeConfigBasic(xmlContent, 'test');

            expect(config).not.toBeNull();
            expect(config!.type).toBe('base');
        });
    });

    describe('parseThemeConfig edge cases', () => {
        const baseOptions = {
            themeId: 'edge',
            themePath: '/themes/edge',
            type: 'base' as const,
            themeUrl: '/files/perm/themes/base/edge',
        };

        it('reads every optional metadata field and keeps similarly named tags apart', () => {
            const xmlContent = `<theme>
    <name>  Full Theme  </name>
    <version>4.2</version>
    <exe-version>3.1</exe-version>
    <author>Jane</author>
    <author-url>https://example.org/jane</author-url>
    <license>CC-BY-SA</license>
    <license-url>https://creativecommons.org/licenses/by-sa/4.0/</license-url>
    <description>
        Multi-line
        description
    </description>
    <downloadable>0</downloadable>
</theme>`;

            const config = parseThemeConfig(xmlContent, { ...baseOptions, fs: createMockFs(), path: mockPath });

            expect(config).not.toBeNull();
            expect(config!.displayName).toBe('Full Theme');
            expect(config!.version).toBe('4.2');
            expect(config!.compatibility).toBe('3.1');
            expect(config!.author).toBe('Jane');
            expect(config!.authorUrl).toBe('https://example.org/jane');
            expect(config!.license).toBe('CC-BY-SA');
            expect(config!.licenseUrl).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
            expect(config!.description).toBe('Multi-line\n        description');
            expect(config!.downloadable).toBe('0');
        });

        it('prefers <name> over <title> and uses the first occurrence of a tag', () => {
            const xmlContent = '<theme><title>Title</title><name>First</name><name>Second</name></theme>';

            const config = parseThemeConfig(xmlContent, { ...baseOptions, fs: createMockFs(), path: mockPath });

            expect(config!.displayName).toBe('First');
            expect(config!.title).toBe('First');
            // id/name/dirName always come from the directory, never from the XML
            expect(config!.name).toBe('edge');
            expect(config!.dirName).toBe('edge');
        });

        it('falls back to the theme id when name and title are empty or whitespace', () => {
            const xmlContent = '<theme><name>   </name><title></title></theme>';

            const config = parseThemeConfig(xmlContent, { ...baseOptions, fs: createMockFs(), path: mockPath });

            expect(config!.displayName).toBe('edge');
        });

        it('treats malformed or non-XML content as a theme with default metadata', () => {
            for (const xmlContent of [
                '',
                'not xml at all',
                '<theme><name>Unclosed</theme>',
                '<name attr="x">A</name>',
            ]) {
                const config = parseThemeConfig(xmlContent, { ...baseOptions, fs: createMockFs(), path: mockPath });

                expect(config).not.toBeNull();
                expect(config!.valid).toBe(true);
                expect(config!.displayName).toBe('edge');
                expect(config!.version).toBe('1.0');
                expect(config!.compatibility).toBe('3.0');
                expect(config!.downloadable).toBe('1');
                expect(config!.authorUrl).toBe('');
                expect(config!.licenseUrl).toBe('');
            }
        });

        it('returns null when the content is not a string', () => {
            const config = parseThemeConfig(null as unknown as string, {
                ...baseOptions,
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config).toBeNull();
        });

        it('returns null when the file system reader throws', () => {
            const throwingFs: ThemeFileSystemReader = {
                existsSync: () => {
                    throw new Error('EACCES');
                },
                readFileSync: () => '',
                readdirSync: () => [],
            };

            const config = parseThemeConfig('<theme><name>X</name></theme>', {
                ...baseOptions,
                fs: throwingFs,
                path: mockPath,
            });

            expect(config).toBeNull();
        });

        it('returns null when readdirSync throws while scanning the theme directory', () => {
            const fsReader: ThemeFileSystemReader = {
                existsSync: () => true,
                readFileSync: () => '',
                readdirSync: () => {
                    throw new Error('ENOTDIR');
                },
            };

            expect(parseThemeConfig('<theme/>', { ...baseOptions, fs: fsReader, path: mockPath })).toBeNull();
        });

        it('accepts plain string entries from readdirSync', () => {
            const calls: Array<{ path: string; options?: { withFileTypes: boolean } }> = [];
            const fsReader: ThemeFileSystemReader = {
                existsSync: p => p === '/themes/edge' || p === '/themes/edge/icons',
                readFileSync: () => '',
                readdirSync: (p, options) => {
                    calls.push({ path: p, options });
                    return p === '/themes/edge/icons'
                        ? ['b.png', 'a.svg', 'notes.txt']
                        : ['style.css', 'theme.js', 'readme.md', 'css'];
                },
            };

            const config = parseThemeConfig('<theme/>', { ...baseOptions, fs: fsReader, path: mockPath });

            expect(config!.cssFiles).toEqual(['style.css']);
            expect(config!.js).toEqual(['theme.js']);
            expect(Object.keys(config!.icons)).toEqual(['a', 'b']);
            expect(config!.icons.b.value).toBe('/files/perm/themes/base/edge/icons/b.png');
            expect(calls).toHaveLength(3);
            expect(calls.every(c => c.options?.withFileTypes === true)).toBe(true);
        });

        it('ignores directories and entries without isFile when scanning', () => {
            type DirEntry = { isFile(): boolean; isDirectory(): boolean; name: string };
            const dirEntry = (name: string): DirEntry => ({ name, isFile: () => false, isDirectory: () => true });
            const fsReader: ThemeFileSystemReader = {
                existsSync: () => true,
                readFileSync: () => '',
                readdirSync: p =>
                    p.endsWith('/icons')
                        ? [dirEntry('folder.png'), { name: 'ok.gif', isFile: () => true, isDirectory: () => false }]
                        : [dirEntry('legacy.css'), dirEntry('vendor.js'), { name: 'odd.css' } as unknown as DirEntry],
            };

            const config = parseThemeConfig('<theme/>', { ...baseOptions, fs: fsReader, path: mockPath });

            expect(config!.cssFiles).toEqual(['style.css']);
            expect(config!.js).toEqual([]);
            expect(Object.keys(config!.icons)).toEqual(['ok']);
        });

        it('accepts jpg and jpeg icons and skips unsupported or upper-case extensions', () => {
            const mockFs = createMockFs(
                {
                    '/themes/edge/icons/photo.jpg': 'binary',
                    '/themes/edge/icons/large.jpeg': 'binary',
                    '/themes/edge/icons/vector.webp': 'binary',
                    '/themes/edge/icons/SHOUT.PNG': 'binary',
                    '/themes/edge/icons/info.txt': 'text',
                },
                ['/themes/edge', '/themes/edge/icons'],
            );

            const config = parseThemeConfig('<theme/>', { ...baseOptions, fs: mockFs, path: mockPath });

            expect(Object.keys(config!.icons)).toEqual(['large', 'photo']);
            expect(config!.icons.photo).toEqual({
                id: 'photo',
                title: 'photo',
                type: 'img',
                value: '/files/perm/themes/base/edge/icons/photo.jpg',
            });
            expect(config!.icons.large.value).toBe('/files/perm/themes/base/edge/icons/large.jpeg');
        });

        it('returns empty icons when the theme has no icons directory', () => {
            const mockFs = createMockFs({ '/themes/edge/style.css': '' }, ['/themes/edge']);

            const config = parseThemeConfig('<theme/>', { ...baseOptions, fs: mockFs, path: mockPath });

            expect(config!.icons).toEqual({});
            expect(config!.cssFiles).toEqual(['style.css']);
        });

        it('treats an empty previewUrl as missing', () => {
            const config = parseThemeConfig('<theme/>', {
                ...baseOptions,
                previewUrl: '',
                fs: createMockFs(),
                path: mockPath,
            });

            expect(config!.preview).toBe('/files/perm/themes/base/edge/preview.png');
        });

        it('uses a no-op file system when none is provided', () => {
            const joined: string[][] = [];
            const pathUtils: ThemePathUtils = {
                ...mockPath,
                join: (...paths: string[]) => {
                    joined.push(paths);
                    return mockPath.join(...paths);
                },
            };

            const config = parseThemeConfig('<theme><name>No FS</name></theme>', {
                ...baseOptions,
                path: pathUtils,
            });

            expect(config).not.toBeNull();
            expect(config!.displayName).toBe('No FS');
            expect(config!.cssFiles).toEqual(['style.css']);
            expect(config!.js).toEqual([]);
            expect(config!.icons).toEqual({});
            expect(joined).toEqual([['/themes/edge', 'icons']]);
        });

        it('uses built-in POSIX path helpers when none are provided', () => {
            const existsCalls: string[] = [];
            const fsReader: ThemeFileSystemReader = {
                existsSync: p => {
                    existsCalls.push(p);
                    return p === '/themes/edge/icons';
                },
                readFileSync: () => '',
                readdirSync: () => ['arrow.left.svg', 'star.png', 'photo.jpeg'],
            };

            const config = parseThemeConfig('<theme/>', { ...baseOptions, fs: fsReader });

            expect(existsCalls).toContain('/themes/edge/icons');
            expect(Object.keys(config!.icons)).toEqual(['arrow.left', 'photo', 'star']);
            expect(config!.icons['arrow.left'].value).toBe('/files/perm/themes/base/edge/icons/arrow.left.svg');
            expect(config!.icons.photo.id).toBe('photo');
        });

        it('built-in basename strips nested directories from entry names', () => {
            const fsReader: ThemeFileSystemReader = {
                existsSync: p => p === '/themes/edge/icons',
                readFileSync: () => '',
                readdirSync: () => ['sub/dir/nested.png'],
            };

            const config = parseThemeConfig('<theme/>', { ...baseOptions, fs: fsReader });

            expect(Object.keys(config!.icons)).toEqual(['nested']);
            expect(config!.icons.nested.value).toBe('/files/perm/themes/base/edge/icons/sub/dir/nested.png');
        });
    });

    describe('parseThemeConfigBasic edge cases', () => {
        it('falls back to title and then to the theme id for the display name', () => {
            expect(parseThemeConfigBasic('<theme><title>Only Title</title></theme>', 't')!.displayName).toBe(
                'Only Title',
            );
            expect(parseThemeConfigBasic('<theme></theme>', 't')!.displayName).toBe('t');
        });

        it('fills every field with defaults for empty or malformed content', () => {
            for (const xmlContent of ['', 'garbage', '<theme><version>2.0</theme>']) {
                expect(parseThemeConfigBasic(xmlContent, 'broken', 'user')).toEqual({
                    id: 'broken',
                    name: 'broken',
                    dirName: 'broken',
                    displayName: 'broken',
                    title: 'broken',
                    type: 'user',
                    version: '1.0',
                    compatibility: '3.0',
                    author: '',
                    authorUrl: '',
                    license: '',
                    licenseUrl: '',
                    description: '',
                    downloadable: '1',
                    valid: true,
                });
            }
        });

        it('reads all optional metadata fields', () => {
            const xmlContent = `<theme>
    <name>Site</name>
    <exe-version>3.2</exe-version>
    <author-url>https://a.example</author-url>
    <license-url>https://l.example</license-url>
    <description>Desc</description>
    <downloadable>0</downloadable>
</theme>`;

            const config = parseThemeConfigBasic(xmlContent, 'site', 'site');

            expect(config).toMatchObject({
                type: 'site',
                compatibility: '3.2',
                author: '',
                authorUrl: 'https://a.example',
                license: '',
                licenseUrl: 'https://l.example',
                description: 'Desc',
                downloadable: '0',
            });
        });

        it('returns null when the content is not a string', () => {
            expect(parseThemeConfigBasic(undefined as unknown as string, 'x')).toBeNull();
            expect(parseThemeConfigBasic(42 as unknown as string, 'x', 'site')).toBeNull();
        });
    });
});
