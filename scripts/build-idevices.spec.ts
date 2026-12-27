import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { buildIdevice, callsTranslation, isEditorModule } from './build-idevices';

const root = resolve(import.meta.dir, '..');

describe('build-idevices', () => {
    let folder: string;
    beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), 'exe-idevices-'));
    });
    afterEach(() => rmSync(folder, { recursive: true, force: true }));

    it('tells editor modules apart', () => {
        expect(isEditorModule('C:\\kit\\editor\\form.ts')).toBe(true);
        expect(isEditorModule('/kit/questions/single-choice/editor.ts')).toBe(true);
        expect(isEditorModule('/kit/runtime/html.ts')).toBe(false);
    });

    it('keeps the committed files of form-builder up to date', async () => {
        const written = await buildIdevice('form-builder', undefined, folder);
        expect(written).toHaveLength(4);
        for (const path of written) {
            const committed = path.replace(folder, join(root, 'public/files/perm/idevices/base/form-builder'));
            expect(readFileSync(path, 'utf8')).toBe(readFileSync(committed, 'utf8').replace(/\r\n/g, '\n'));
        }
        const [, , script] = written;
        expect(readFileSync(script, 'utf8')).toContain('$formbuilder');
        expect(readFileSync(script, 'utf8')).not.toContain('exe-kit');
    });

    it('leaves the shared styles of learners in base.css, and adds only those of the iDevice', async () => {
        for (const side of ['edition', 'export']) writeFileSync(join(folder, `${side}.entry.ts`), 'console.log(1);');
        writeFileSync(join(folder, 'export.css'), '.exe-sample { color: red; }');
        const [, , , css] = await buildIdevice('sample', folder, join(folder, 'out'));
        expect(readFileSync(css, 'utf8')).toMatch(/^\/\*.*\*\/\n\.exe-sample \{ color: red; \}$/);
        const base = readFileSync(join(root, 'public/style/workarea/base.css'), 'utf8');
        expect(base).toContain('.exe-activity .exe-activity-button {');
    });

    it('finds calls to the translation functions', () => {
        expect(callsTranslation("x = _('Play');")).toBe(true);
        expect(callsTranslation('x = c_( "Play");')).toBe(true);
        expect(callsTranslation('x = do_("a"); y = a._("b"); // _() and c_()')).toBe(false);
    });

    it('stops when the export translates, because exported pages cannot', async () => {
        writeFileSync(join(folder, 'edition.entry.ts'), "console.log(_('Play'));");
        writeFileSync(join(folder, 'export.entry.ts'), "console.log(c_('Play'));");
        await expect(buildIdevice('sample', folder, join(folder, 'out'))).rejects.toThrow('calls _() or c_()');
    });

    it('stops when the export imports editor code', async () => {
        mkdirSync(join(folder, 'editor'));
        writeFileSync(join(folder, 'editor/panel.ts'), 'export const panel = 1;');
        writeFileSync(join(folder, 'edition.entry.ts'), "import { panel } from './editor/panel'; console.log(panel);");
        writeFileSync(join(folder, 'export.entry.ts'), "import { panel } from './editor/panel'; console.log(panel);");
        await expect(buildIdevice('sample', folder, join(folder, 'out'))).rejects.toThrow();
    });
});
