/**
 * Tests for Translations Sort Command
 */
import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeXlf(targetLang: string, units: { id: string; resname: string; source: string; target: string }[]): string {
    const body = units
        .map(
            u =>
                `      <trans-unit id="${u.id}" resname="${u.resname}">\n` +
                `        <source>${u.source}</source>\n` +
                `        <target>${u.target}</target>\n` +
                `      </trans-unit>`,
        )
        .join('\n');

    return (
        `<?xml version="1.0" encoding="utf-8"?>\n` +
        `<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" version="1.2">\n` +
        `  <file source-language="en" target-language="${targetLang}" datatype="plaintext" original="file.ext">\n` +
        `    <body>\n` +
        body +
        `\n    </body>\n` +
        `  </file>\n` +
        `</xliff>`
    );
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

describe('Translations Sort Command', () => {
    const testDir = path.join(process.cwd(), 'test', 'temp', 'translations-sort-test');
    const testTranslationsDir = path.join(testDir, 'translations');
    const originalCwd = process.cwd;

    // Three trans-units in EN reference order: A → B → C
    const unitA = { id: 'id_A', resname: 'Key A', source: 'Key A', target: '' };
    const unitB = { id: 'id_B', resname: 'Key B', source: 'Key B', target: '' };
    const unitC = { id: 'id_C', resname: 'Key C', source: 'Key C', target: '' };

    const enXlfContent = makeXlf('en', [unitA, unitB, unitC]);
    // Spanish file starts in order B → A → C (intentionally shuffled)
    const esXlfShuffled = makeXlf('es', [
        { ...unitB, target: 'Clave B' },
        { ...unitA, target: 'Clave A' },
        { ...unitC, target: 'Clave C' },
    ]);

    beforeEach(async () => {
        await fs.ensureDir(testTranslationsDir);
        await fs.writeFile(path.join(testTranslationsDir, 'messages.en.xlf'), enXlfContent);
        await fs.writeFile(path.join(testTranslationsDir, 'messages.es.xlf'), esXlfShuffled);
        process.cwd = () => testDir;
    });

    afterEach(async () => {
        process.cwd = originalCwd;
        const { resetDependencies } = await import('./translations-sort');
        resetDependencies();
        if (await fs.pathExists(testDir)) {
            await fs.remove(testDir);
        }
    });

    describe('direct CLI entry point', () => {
        it('reports successful sorting and a zero exit status', async () => {
            const { runCli, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });
            const log = spyOn(console, 'log').mockImplementation(() => {});
            try {
                expect(await runCli(['bun', 'translations-sort.ts', '--locale=es'])).toBe(0);
                expect(log.mock.calls.some(args => String(args[0]).includes('SUCCESS'))).toBe(true);
                const sorted = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf8');
                expect(sorted.indexOf('id_A')).toBeLessThan(sorted.indexOf('id_B'));
            } finally {
                log.mockRestore();
            }
        });

        it.each([
            ['--help', 0, '--locale'],
            ['--locale=zz', 1, 'Unknown locale'],
        ] as const)('runs the actual CLI process for %s', async (flag, status, expected) => {
            const child = Bun.spawn([process.execPath, path.join(import.meta.dir, 'translations-sort.ts'), flag], {
                cwd: testDir,
                stdout: 'pipe',
                stderr: 'pipe',
            });
            const [stdout, stderr, exit] = await Promise.all([
                new Response(child.stdout).text(),
                new Response(child.stderr).text(),
                child.exited,
            ]);
            expect(exit).toBe(status);
            expect(stdout + stderr).toContain(expected);
        });

        it('prints help without extracting or sorting', async () => {
            const { runCli, configure } = await import('./translations-sort');
            configure({
                extractKeys: async () => {
                    throw new Error('help must not extract');
                },
            });
            const before = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf8');
            const log = spyOn(console, 'log').mockImplementation(() => {});
            try {
                expect(await runCli(['bun', 'translations-sort.ts', '--help'])).toBe(0);
                expect(log.mock.calls.some(args => String(args[0]).includes('--locale'))).toBe(true);
                expect(await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf8')).toBe(before);
            } finally {
                log.mockRestore();
            }
        });

        it.each([false, true])('returns failure for validation/extraction errors (throws: %s)', async throws => {
            const { runCli, configure } = await import('./translations-sort');
            configure({
                extractKeys: async () => {
                    throw new Error('extraction unavailable');
                },
            });
            const log = spyOn(console, 'error').mockImplementation(() => {});
            try {
                expect(await runCli(['bun', 'translations-sort.ts', `--locale=${throws ? 'es' : 'zz'}`])).toBe(1);
                expect(
                    log.mock.calls.some(args =>
                        String(args[0]).includes(throws ? 'extraction unavailable' : 'Unknown locale'),
                    ),
                ).toBe(true);
            } finally {
                log.mockRestore();
            }
        });
    });

    // -----------------------------------------------------------------------
    // Argument validation
    // -----------------------------------------------------------------------

    describe('argument validation', () => {
        it('should fail for an unknown locale', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            const result = await execute([], { locale: 'zz' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('Unknown locale');
            expect(result.message).toContain('zz');
        });

        it('should fail when messages.en.xlf does not exist', async () => {
            await fs.remove(path.join(testTranslationsDir, 'messages.en.xlf'));

            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            const result = await execute([], {});

            expect(result.success).toBe(false);
            expect(result.message).toContain('Reference file not found');
        });
    });

    // -----------------------------------------------------------------------
    // Sync check
    // -----------------------------------------------------------------------

    describe('sync check', () => {
        it('should fail and list new keys when extracted set has keys missing from messages.en.xlf', async () => {
            const { execute, configure } = await import('./translations-sort');
            // New key "Key D" is in source but not yet in messages.en.xlf
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C', 'Key D']) });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('not in sync');
            expect(result.message).toContain('Key D');
            expect(result.message).toContain('make translations');
            // Temp file must be cleaned up on failure
            expect(await fs.pathExists(path.join(testTranslationsDir, 'messages.tmp.xlf'))).toBe(false);
        });

        it('should succeed when extracted keys exactly match messages.en.xlf', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(true);
        });
    });

    // -----------------------------------------------------------------------
    // Sorting — specific locale
    // -----------------------------------------------------------------------

    describe('sorting a specific locale', () => {
        it('should reorder trans-units to match messages.en.xlf order', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(true);
            expect(result.message).toContain('messages.es.xlf');

            const sorted = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf-8');
            const posA = sorted.indexOf('id="id_A"');
            const posB = sorted.indexOf('id="id_B"');
            const posC = sorted.indexOf('id="id_C"');
            expect(posA).toBeLessThan(posB);
            expect(posB).toBeLessThan(posC);
        });

        it('should preserve translations during reordering', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf-8');
            expect(sorted).toContain('Clave A');
            expect(sorted).toContain('Clave B');
            expect(sorted).toContain('Clave C');
        });

        it('should use canonical 6/8-space indentation', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf-8');
            expect(sorted).toMatch(/^ {6}<trans-unit /m);
            expect(sorted).toMatch(/^ {8}<source>/m);
            expect(sorted).toMatch(/^ {8}<target>/m);
        });

        it('should preserve CDATA in target', async () => {
            const esWithCdata = makeXlf('es', [
                { ...unitB, target: '<![CDATA[&percnt; of correct answers]]>' },
                { ...unitA, target: 'Clave A' },
                { ...unitC, target: 'Clave C' },
            ]);
            await fs.writeFile(path.join(testTranslationsDir, 'messages.es.xlf'), esWithCdata);

            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf-8');
            expect(sorted).toContain('<![CDATA[&percnt; of correct answers]]>');
        });

        it('should delete the temp file after success', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            await execute([], { locale: 'es' });

            expect(await fs.pathExists(path.join(testTranslationsDir, 'messages.tmp.xlf'))).toBe(false);
        });

        it('should fail and preserve temp file when re-verification detects a missing string', async () => {
            // Inject a readFileForVerification that returns en.xlf without one unit,
            // simulating a hypothetical sort bug that drops a trans-unit.
            const truncatedEn = makeXlf('en', [unitA, unitB]); // unitC is missing

            const { execute, configure } = await import('./translations-sort');
            configure({
                extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']),
                readFileForVerification: () => truncatedEn,
            });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('Re-verification failed');
            expect(result.message).toContain('1 string(s)');
            // Temp file must be preserved for inspection
            expect(await fs.pathExists(path.join(testTranslationsDir, 'messages.tmp.xlf'))).toBe(true);
        });
    });

    // -----------------------------------------------------------------------
    // Sorting — all locales
    // -----------------------------------------------------------------------

    describe('sorting all locales', () => {
        it('should sort every XLF file present in the directory', async () => {
            // Add a second locale file (Catalan) also shuffled
            const caXlf = makeXlf('ca', [
                { ...unitC, target: 'Clau C' },
                { ...unitA, target: 'Clau A' },
                { ...unitB, target: 'Clau B' },
            ]);
            await fs.writeFile(path.join(testTranslationsDir, 'messages.ca.xlf'), caXlf);

            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            const result = await execute([], {});

            expect(result.success).toBe(true);
            expect(result.message).toContain('XLF file(s)');

            for (const file of ['messages.es.xlf', 'messages.ca.xlf']) {
                const sorted = await fs.readFile(path.join(testTranslationsDir, file), 'utf-8');
                const posA = sorted.indexOf('id="id_A"');
                const posB = sorted.indexOf('id="id_B"');
                const posC = sorted.indexOf('id="id_C"');
                expect(posA).toBeLessThan(posB);
                expect(posB).toBeLessThan(posC);
            }
        });

        it('should skip and warn about missing locale files without failing', async () => {
            // Remove Spanish file to simulate a missing locale
            await fs.remove(path.join(testTranslationsDir, 'messages.es.xlf'));

            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            const result = await execute([], {});

            // Should still succeed (other locales, if present, are sorted)
            expect(result.success).toBe(true);
        });
    });

    // -----------------------------------------------------------------------
    // printHelp
    // -----------------------------------------------------------------------

    describe('printHelp', () => {
        it('should print help text without throwing', async () => {
            const { printHelp } = await import('./translations-sort');
            expect(() => printHelp()).not.toThrow();
        });
    });

    // -----------------------------------------------------------------------
    // Extra units not in reference (edge case)
    // -----------------------------------------------------------------------

    describe('untrusted generated sources', () => {
        const edicuatex = {
            path: 'public/app/common/edicuatex',
            regenerateWith: 'make vendor-edicuatex',
            reason: 'holds the EdiCuaTeX equation editor strings',
        };

        /**
         * Runs `body` with console output captured, and always puts the console back.
         *
         * try/finally rather than a restore statement after the awaited call: a rejection
         * there would leave the stubs installed, and every later test in the file would
         * push into a dead array instead of writing to the console.
         */
        async function withCapturedConsole(body: () => Promise<void>): Promise<string> {
            const captured: string[] = [];
            const originalWarn = console.warn;
            const originalLog = console.log;
            console.warn = (msg: string) => captured.push(String(msg));
            console.log = (msg: string) => captured.push(String(msg));

            try {
                await body();
            } finally {
                console.warn = originalWarn;
                console.log = originalLog;
            }

            return captured.join('\n');
        }

        it('should warn but still sort, since sorting cannot delete a trans-unit', async () => {
            let succeeded: boolean | undefined;

            const output = await withCapturedConsole(async () => {
                const { execute, configure } = await import('./translations-sort');
                configure({
                    extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']),
                    findUntrustedGenerated: () => [
                        { source: edicuatex, kind: 'missing', detail: 'the directory is not on disk' },
                    ],
                });
                succeeded = (await execute([], { locale: 'es' })).success;
            });

            expect(succeeded).toBe(true);
            expect(output).toContain('public/app/common/edicuatex');
            expect(output).toContain('make vendor-edicuatex');
        });

        it('should warn about a tree that is on disk but short of the files its generator writes', async () => {
            let succeeded: boolean | undefined;

            const output = await withCapturedConsole(async () => {
                const { execute, configure } = await import('./translations-sort');
                configure({
                    extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']),
                    findUntrustedGenerated: () => [
                        { source: edicuatex, kind: 'incomplete', detail: '2 file(s) not written: lang/en.js' },
                    ],
                });
                succeeded = (await execute([], { locale: 'es' })).success;
            });

            expect(succeeded).toBe(true);
            expect(output).toContain('incomplete');
            expect(output).toContain('lang/en.js');
        });

        it('should not warn when every generated tree is trustworthy', async () => {
            let succeeded: boolean | undefined;

            const output = await withCapturedConsole(async () => {
                const { execute, configure } = await import('./translations-sort');
                configure({
                    extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']),
                    findUntrustedGenerated: () => [],
                });
                succeeded = (await execute([], { locale: 'es' })).success;
            });

            expect(succeeded).toBe(true);
            expect(output).not.toContain('Generated source tree');
        });
    });

    describe('edge cases', () => {
        it('should append trans-units not present in reference order at the end', async () => {
            // es.xlf has an extra unit "id_X" that is NOT in messages.en.xlf
            const esWithExtra = makeXlf('es', [
                { ...unitB, target: 'Clave B' },
                { id: 'id_X', resname: 'Key X', source: 'Key X', target: 'Clave X' },
                { ...unitA, target: 'Clave A' },
                { ...unitC, target: 'Clave C' },
            ]);
            await fs.writeFile(path.join(testTranslationsDir, 'messages.es.xlf'), esWithExtra);

            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf-8');
            // Known units sorted first
            const posA = sorted.indexOf('id="id_A"');
            const posB = sorted.indexOf('id="id_B"');
            const posC = sorted.indexOf('id="id_C"');
            const posX = sorted.indexOf('id="id_X"');
            expect(posA).toBeLessThan(posB);
            expect(posB).toBeLessThan(posC);
            // Extra unit still present
            expect(posX).toBeGreaterThan(-1);
        });

        it('should normalise irregular indentation in the source file', async () => {
            // Write a file with non-standard 12-space indentation on one trans-unit
            const esIrregular =
                `<?xml version="1.0" encoding="utf-8"?>\n` +
                `<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" version="1.2">\n` +
                `  <file source-language="en" target-language="es" datatype="plaintext" original="file.ext">\n` +
                `    <body>\n` +
                `            <trans-unit id="id_A" resname="Key A">\n` +
                `              <source>Key A</source>\n` +
                `              <target>Clave A</target>\n` +
                `            </trans-unit>\n` +
                `      <trans-unit id="id_B" resname="Key B">\n` +
                `        <source>Key B</source>\n` +
                `        <target>Clave B</target>\n` +
                `      </trans-unit>\n` +
                `      <trans-unit id="id_C" resname="Key C">\n` +
                `        <source>Key C</source>\n` +
                `        <target>Clave C</target>\n` +
                `      </trans-unit>\n` +
                `    </body>\n` +
                `  </file>\n` +
                `</xliff>`;
            await fs.writeFile(path.join(testTranslationsDir, 'messages.es.xlf'), esIrregular);

            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A', 'Key B', 'Key C']) });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(path.join(testTranslationsDir, 'messages.es.xlf'), 'utf-8');
            // All trans-units should now use 6-space indent
            const lines = sorted.split('\n').filter(l => l.includes('<trans-unit'));
            for (const line of lines) {
                expect(line).toMatch(/^ {6}<trans-unit /);
            }
        });
    });

    // -----------------------------------------------------------------------
    // Execution flow, content preservation and known defects
    // -----------------------------------------------------------------------

    describe('execution flow', () => {
        const keysABC = async () => new Set(['Key A', 'Key B', 'Key C']);
        const esPath = () => path.join(testTranslationsDir, 'messages.es.xlf');
        const tmpPath = () => path.join(testTranslationsDir, 'messages.tmp.xlf');
        let logSpy: ReturnType<typeof spyOn>;
        let warnSpy: ReturnType<typeof spyOn>;

        beforeEach(() => {
            logSpy = spyOn(console, 'log').mockImplementation(() => {});
            warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
        });

        afterEach(() => {
            logSpy.mockRestore();
            warnSpy.mockRestore();
        });

        it('should not scan sources or write files when the locale is unknown', async () => {
            const { execute, configure } = await import('./translations-sort');
            let extractCalls = 0;
            configure({
                extractKeys: async () => {
                    extractCalls++;
                    return keysABC();
                },
                findUntrustedGenerated: () => [],
            });

            const result = await execute([], { locale: 'xx-unknown' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('Available: ');
            expect(result.message).toContain('es');
            expect(extractCalls).toBe(0);
            expect(await fs.readFile(esPath(), 'utf-8')).toBe(esXlfShuffled);
            expect(await fs.pathExists(tmpPath())).toBe(false);
        });

        it('should not scan sources when the reference file is missing', async () => {
            await fs.remove(path.join(testTranslationsDir, 'messages.en.xlf'));
            const { execute, configure } = await import('./translations-sort');
            let extractCalls = 0;
            configure({
                extractKeys: async () => {
                    extractCalls++;
                    return keysABC();
                },
                findUntrustedGenerated: () => [],
            });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(false);
            expect(result.message).toContain(path.join(testTranslationsDir, 'messages.en.xlf'));
            expect(extractCalls).toBe(0);
        });

        it('should leave locale files untouched when messages.en.xlf is out of sync', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({
                extractKeys: async () => new Set(['Key A', 'Key B', 'Key C', 'Key D', 'Key E']),
                findUntrustedGenerated: () => [],
            });

            const result = await execute([], {});

            expect(result.success).toBe(false);
            expect(result.message).toContain('  + Key D');
            expect(result.message).toContain('  + Key E');
            expect(result.message).not.toContain('+ Key A');
            expect(await fs.readFile(esPath(), 'utf-8')).toBe(esXlfShuffled);
        });

        it('should treat stale keys in messages.en.xlf as in sync and keep them', async () => {
            // Sorting never deletes: keys no longer found in the source do not block the sort.
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: async () => new Set(['Key A']), findUntrustedGenerated: () => [] });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(true);
            const sorted = await fs.readFile(esPath(), 'utf-8');
            expect(sorted).toContain('Clave B');
            expect(sorted).toContain('Clave C');
        });

        it('should match XML-escaped resnames against the raw extracted keys', async () => {
            const escapedUnit = {
                id: 'id_E',
                resname: 'Tom &amp; &quot;Jerry&quot;',
                source: 'Tom &amp; "Jerry"',
                target: '',
            };
            await fs.writeFile(
                path.join(testTranslationsDir, 'messages.en.xlf'),
                makeXlf('en', [unitA, escapedUnit, unitB, unitC]),
            );
            await fs.writeFile(
                esPath(),
                makeXlf('es', [
                    { ...unitC, target: 'Clave C' },
                    { ...escapedUnit, target: 'Tom &amp; "Jerry" ES' },
                    { ...unitA, target: 'Clave A' },
                    { ...unitB, target: 'Clave B' },
                ]),
            );
            const { execute, configure } = await import('./translations-sort');
            configure({
                extractKeys: async () => new Set(['Key A', 'Tom & "Jerry"', 'Key B', 'Key C']),
                findUntrustedGenerated: () => [],
            });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(true);
            const sorted = await fs.readFile(esPath(), 'utf-8');
            const ids = [...sorted.matchAll(/<trans-unit id="([^"]+)"/g)].map(m => m[1]);
            expect(ids).toEqual(['id_A', 'id_E', 'id_B', 'id_C']);
            expect(sorted).toContain('resname="Tom &amp; &quot;Jerry&quot;"');
            expect(sorted).toContain('<target>Tom &amp; "Jerry" ES</target>');
        });

        it('should count every sorted locale file and warn about the missing ones', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            const result = await execute([], {});

            // Only en and es exist in the fixture; every other locale is skipped with a warning.
            expect(result.success).toBe(true);
            expect(result.message).toContain('Successfully sorted 2 XLF file(s)');
            const warnings = warnSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
            expect(warnings).toContain('skipping: messages.ca.xlf');
            expect(warnings).not.toContain('messages.es.xlf');
            expect(await fs.pathExists(tmpPath())).toBe(false);
        });

        it('should be idempotent when run twice', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            await execute([], { locale: 'es' });
            const first = await fs.readFile(esPath(), 'utf-8');
            await execute([], { locale: 'es' });
            const second = await fs.readFile(esPath(), 'utf-8');

            expect(second).toBe(first);
        });

        it('should keep the XML prolog and file header outside <body> verbatim', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(esPath(), 'utf-8');
            const header = esXlfShuffled.slice(0, esXlfShuffled.indexOf('<body>'));
            const footer = esXlfShuffled.slice(esXlfShuffled.indexOf('</body>'));
            expect(sorted.startsWith(header)).toBe(true);
            expect(sorted.endsWith(footer)).toBe(true);
        });

        it('should write an empty <target> for a trans-unit that had none', async () => {
            const noTarget =
                `<?xml version="1.0" encoding="utf-8"?>\n<xliff version="1.2">\n  <file target-language="es">\n    <body>\n` +
                `      <trans-unit id="id_B" resname="Key B">\n        <source>Key B</source>\n      </trans-unit>\n` +
                `      <trans-unit id="id_A" resname="Key A">\n        <source>Key A</source>\n` +
                `        <target>Clave A</target>\n      </trans-unit>\n` +
                `    </body>\n  </file>\n</xliff>`;
            await fs.writeFile(esPath(), noTarget);
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(esPath(), 'utf-8');
            expect(sorted.indexOf('id="id_A"')).toBeLessThan(sorted.indexOf('id="id_B"'));
            expect(sorted).toContain(
                '      <trans-unit id="id_B" resname="Key B">\n        <source>Key B</source>\n' +
                    '        <target></target>\n      </trans-unit>',
            );
        });

        it('should leave a locale file without trans-units structurally intact', async () => {
            await fs.writeFile(esPath(), makeXlf('es', []));
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(true);
            const sorted = await fs.readFile(esPath(), 'utf-8');
            expect(sorted).toContain('<body>\n    </body>');
            expect(sorted).not.toContain('<trans-unit');
        });

        it('should log progress for scanning and for each sorted file', async () => {
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            await execute([], { locale: 'es' });

            const logs = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
            expect(logs).toContain('Found 3 unique translation keys in source');
            expect(logs).toContain('Sorted: messages.es.xlf');
        });

        it('should preserve dollar sequences in targets verbatim', async () => {
            const tricky = 'Pay $$5 or $& or $1';
            await fs.writeFile(
                esPath(),
                makeXlf('es', [
                    { ...unitB, target: tricky },
                    { ...unitA, target: 'Clave A' },
                    { ...unitC, target: 'Clave C' },
                ]),
            );
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            await execute([], { locale: 'es' });

            const sorted = await fs.readFile(esPath(), 'utf-8');
            expect(sorted).toContain(`<target>${tricky}</target>`);
            expect(sorted.match(/<trans-unit /g)?.length).toBe(3);
        });

        it('should not drop a trans-unit that shares a line with <body>', async () => {
            const sameLine =
                `<?xml version="1.0" encoding="utf-8"?>\n<xliff version="1.2">\n  <file target-language="es">\n` +
                `    <body><trans-unit id="id_B" resname="Key B"><source>Key B</source>` +
                `<target>Clave B</target></trans-unit>\n` +
                `      <trans-unit id="id_A" resname="Key A">\n        <source>Key A</source>\n` +
                `        <target>Clave A</target>\n      </trans-unit>\n` +
                `    </body>\n  </file>\n</xliff>`;
            await fs.writeFile(esPath(), sameLine);
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            const result = await execute([], { locale: 'es' });

            const sorted = await fs.readFile(esPath(), 'utf-8');
            expect(result.success).toBe(true);
            expect(sorted).toContain('Clave B');
        });

        it('should refuse to sort and leave the file unchanged when two trans-units share an id', async () => {
            const duplicated = makeXlf('es', [
                { ...unitB, target: 'Clave B' },
                { ...unitA, target: 'Clave A' },
                { ...unitA, target: 'Clave A otra' },
            ]);
            await fs.writeFile(esPath(), duplicated);
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('Refusing to sort messages.es.xlf (left unchanged)');
            expect(result.message).toContain('found 3 trans-unit(s) but only 2 could be parsed');
            expect(await fs.readFile(esPath(), 'utf-8')).toBe(duplicated);
            expect(await fs.pathExists(tmpPath())).toBe(false);
        });

        it('should refuse to sort when a trans-unit has no id', async () => {
            const original = makeXlf('es', [{ ...unitA, target: 'Clave A' }]).replace(
                '</trans-unit>',
                '</trans-unit>\n      <trans-unit resname="Key B">\n        <source>Key B</source>\n      </trans-unit>',
            );
            await fs.writeFile(esPath(), original);
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('found 2 trans-unit(s) but only 1 could be parsed');
            expect(await fs.readFile(esPath(), 'utf-8')).toBe(original);
        });

        it('should leave a locale file without a <body> element untouched', async () => {
            const noBody = `<?xml version="1.0" encoding="utf-8"?>\n<xliff version="1.2">\n  <file target-language="es"/>\n</xliff>`;
            await fs.writeFile(esPath(), noBody);
            const { execute, configure } = await import('./translations-sort');
            configure({ extractKeys: keysABC, findUntrustedGenerated: () => [] });

            const result = await execute([], { locale: 'es' });

            expect(result.success).toBe(true);
            expect(await fs.readFile(esPath(), 'utf-8')).toBe(noBody);
        });
    });

    // -----------------------------------------------------------------------
    // Direct execution (import.meta.main) in a child process
    // -----------------------------------------------------------------------

    describe('direct execution', () => {
        const scriptPath = path.join(import.meta.dir, 'translations-sort.ts');
        let cliDir: string;

        beforeEach(async () => {
            // A fresh cwd with no source tree: extraction finds no keys, and nothing
            // under the repository's real translations/ directory is read or written.
            cliDir = await fs.mkdtemp(path.join(os.tmpdir(), 'translations-sort-cli-'));
            await fs.ensureDir(path.join(cliDir, 'translations'));
        });

        afterEach(async () => {
            await fs.remove(cliDir);
        });

        function runScript(...args: string[]): { exitCode: number; output: string } {
            const proc = Bun.spawnSync([process.execPath, scriptPath, ...args], {
                cwd: cliDir,
                env: { ...process.env, NO_COLOR: '1' },
                stdout: 'pipe',
                stderr: 'pipe',
            });
            return { exitCode: proc.exitCode, output: proc.stdout.toString() + proc.stderr.toString() };
        }

        it('should print help and exit 0 with --help', () => {
            const { exitCode, output } = runScript('--help');

            expect(exitCode).toBe(0);
            expect(output).toContain('translations:sort');
            expect(output).toContain('--locale <code>');
        });

        it('should exit 1 and report an unknown locale', () => {
            const { exitCode, output } = runScript('--locale=zz');

            expect(exitCode).toBe(1);
            expect(output).toContain('Unknown locale: zz');
        });

        it('should sort the files of its working directory and exit 0', async () => {
            await fs.writeFile(path.join(cliDir, 'translations', 'messages.en.xlf'), enXlfContent);
            await fs.writeFile(path.join(cliDir, 'translations', 'messages.es.xlf'), esXlfShuffled);

            const { exitCode, output } = runScript('--locale=es');

            expect(exitCode).toBe(0);
            expect(output).toContain('Successfully sorted messages.es.xlf');
            const sorted = await fs.readFile(path.join(cliDir, 'translations', 'messages.es.xlf'), 'utf-8');
            expect(sorted.indexOf('id="id_A"')).toBeLessThan(sorted.indexOf('id="id_B"'));
            expect(await fs.pathExists(path.join(cliDir, 'translations', 'messages.tmp.xlf'))).toBe(false);
        });

        it('should exit 1 when the source has strings missing from messages.en.xlf', async () => {
            await fs.writeFile(path.join(cliDir, 'translations', 'messages.en.xlf'), enXlfContent);
            await fs.ensureDir(path.join(cliDir, 'src'));
            await fs.writeFile(path.join(cliDir, 'src', 'feature.ts'), "export const label = _('Brand new key');\n");

            const { exitCode, output } = runScript();

            expect(exitCode).toBe(1);
            expect(output).toContain('not in sync');
            expect(output).toContain('+ Brand new key');
        });

        it('should exit 1 with the error message when execution throws', async () => {
            // A directory where the reference file should be passes the existence check
            // but makes the read throw EISDIR, exercising the rejection handler.
            await fs.ensureDir(path.join(cliDir, 'translations', 'messages.en.xlf'));

            const { exitCode, output } = runScript();

            expect(exitCode).toBe(1);
            expect(output).toContain('EISDIR');
        });
    });
});
