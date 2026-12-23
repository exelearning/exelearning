import { expect, it } from 'bun:test';
import { join } from 'node:path';
import { buildFormTable, writeFormModule } from './generate-form-messages';
import { FORM_LABELS } from '../src/shared/import/legacy-handlers/formMessages.generated';

it('keeps imported form labels in sync with the shipped catalogues', () => {
    expect(buildFormTable(join(import.meta.dir, '..'))).toEqual(FORM_LABELS);
});

it('writes the source language even when no translated catalogues exist', () => {
    let output = '';
    writeFormModule('/repo', {
        listFiles: () => [],
        readFile: () => '',
        writeFile: (file, source) => {
            expect(file).toBe(join('/repo', 'src/shared/import/legacy-handlers/formMessages.generated.ts'));
            output = source;
        },
    });
    expect(output).toContain(JSON.stringify({ en: FORM_LABELS.en }, null, 4));
});

it('reports a missing label with its locale and key', () => {
    expect(() =>
        buildFormTable('/repo', {
            listFiles: () => ['messages.xx.xlf'],
            readFile: () => '<xliff/>',
            writeFile: () => {},
        }),
    ).toThrow('Missing form translation: xx.msgYouScore');
});
