import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { getIdeviceConfig, getIdeviceExportFiles } from '../shared/export/browser/idevice-config-browser';
import { getWorksheetAdapter } from '../shared/export/worksheet/adapters/registry';

const root = resolve(import.meta.dir, '../..');
const read = (path: string): string => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '');

/** Lists of iDevices whose formulas are drawn when exporting, in the browser and in the server. */
const FORMULA_LISTS = [
    'public/app/common/LatexPreRenderer.js',
    'src/shared/export/prerender/ServerLatexPreRenderer.ts',
];

/** Whether an iDevice says, with `export const print = false` in its data.ts, that it has no version on paper. */
const isNotPrinted = (id: string): boolean =>
    /^export const print = false;/m.test(read(join('src/idevices', id, 'data.ts')));

/** Whether the exported page loads every script and style of the iDevice, and nothing that is not there. */
function loadsAll(id: string, files: string[]): boolean {
    // Its own files may not be there: they are generated, not in Git.
    const own = [`${id}.js`, `${id}.css`];
    const present = files.filter(name => /\.(m?js|css)$/.test(name) && !name.endsWith('.test.js'));
    const loaded = [...getIdeviceExportFiles(id, '.js'), ...getIdeviceExportFiles(id, '.css')];
    return [...new Set([...own, ...present])].sort().join() === loaded.sort().join();
}

/** What an iDevice of the kit still needs in the core, written by hand until the build does it (D23 of the design). */
function missing(id: string): string[] {
    const folder = join('public/files/perm/idevices/base', id);
    const config = read(join(folder, 'config.xml'));
    const tag = (name: string) => config.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];
    const files = [...config.matchAll(/<filename>([^<]*)<\/filename>/g)].map(match => match[1]);
    const icon = tag('url');

    const exported = join(root, folder, 'export');

    const checks: Record<string, boolean> = {
        'config.xml: name, css-class and component-type json':
            tag('name') === id && tag('css-class') === id && tag('component-type') === 'json',
        'config.xml: the generated files, for the editor and for learners':
            files.join() === [`${id}.js`, `${id}.css`, `${id}.js`, `${id}.css`].join(),
        'config.xml: an icon that exists': !!icon && existsSync(join(root, folder, icon)),
        // exe_export.js looks for this name to start the activity.
        'export.entry.ts: the global object of the iDevice': read(join('src/idevices', id, 'export.entry.ts')).includes(
            `$${id.split('-').join('')}:`,
        ),
        'idevice-config-browser.ts: jsonIdevices':
            getIdeviceConfig(id).cssClass === id && getIdeviceConfig(id).componentType === 'json',
        'idevice-config-browser.ts: IDEVICE_JS_DEPENDENCIES and IDEVICE_CSS_DEPENDENCIES': loadsAll(
            id,
            existsSync(exported) ? readdirSync(exported) : [],
        ),
        'registry.ts: a printable version, or print = false in data.ts':
            (getWorksheetAdapter(id)?.ideviceType === id) !== isNotPrinted(id),
    };
    for (const path of FORMULA_LISTS) {
        const list = read(path).match(/RECURSIVE_JSON_LATEX_IDEVICES = new Set\(\[([^\]]*)\]/)?.[1] ?? '';
        checks[`${path}: RECURSIVE_JSON_LATEX_IDEVICES`] = list.includes(`'${id}'`);
    }
    return Object.keys(checks).filter(name => !checks[name]);
}

const idevices = readdirSync(import.meta.dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);

describe('registration of the iDevices of the kit', () => {
    it.each(idevices)('%s is in every list of the core', id => {
        expect(missing(id)).toEqual([]);
    });

    it('notices an iDevice that is in none', () => {
        expect(idevices).not.toContain('not-registered');
        // Everything but the libraries: it has none, and none is expected.
        expect(missing('not-registered')).toHaveLength(8);
    });

    it('notices a library that the export would not load, or that is not there', () => {
        const libraries = ['simple-lightbox.min.js', 'simple-lightbox.min.css'];
        expect(loadsAll('image-gallery', [...libraries, 'image-gallery.html', 'image-gallery.test.js'])).toBe(true);
        expect(loadsAll('image-gallery', [...libraries, 'other.min.js'])).toBe(false);
        expect(loadsAll('image-gallery', [])).toBe(false);
    });
});
