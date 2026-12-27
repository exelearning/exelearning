/**
 * Tests for Tmp Cleanup Command
 */
import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import * as nodeFs from 'fs';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';
import { execute, printHelp, runCli, type TmpCleanupDependencies } from './tmp-cleanup';

describe('Tmp Cleanup Command', () => {
    const testDir = path.join(process.cwd(), 'test', 'temp', 'tmp-cleanup-test');
    const originalEnv = { ...process.env };

    beforeEach(async () => {
        await fs.ensureDir(testDir);
        // Set files dir to test directory
        process.env.ELYSIA_FILES_DIR = testDir;
        // Create tmp subdirectory
        await fs.ensureDir(path.join(testDir, 'tmp'));
    });

    afterEach(async () => {
        await fs.remove(testDir);
        process.env = { ...originalEnv };
    });

    describe('execute', () => {
        it('should return success when tmp directory is empty', async () => {
            const result = await execute([], {});

            expect(result.success).toBe(true);
            expect(result.stats?.filesRemoved).toBe(0);
            expect(result.stats?.dirsRemoved).toBe(0);
        });

        it('should return success when tmp directory does not exist', async () => {
            await fs.remove(path.join(testDir, 'tmp'));
            const result = await execute([], {});

            expect(result.success).toBe(true);
            expect(result.message).toContain('does not exist');
        });

        it('should remove old files', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const oldFile = path.join(tmpDir, 'old.txt');

            // Create file and set mtime to 2 days ago
            await fs.writeFile(oldFile, 'old content');
            const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
            await fs.utimes(oldFile, twoDaysAgo / 1000, twoDaysAgo / 1000);

            const result = await execute([], { 'max-age': '86400' }); // 24 hours

            expect(result.success).toBe(true);
            expect(result.stats?.filesRemoved).toBe(1);
            expect(await fs.pathExists(oldFile)).toBe(false);
        });

        it('should skip recent files', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const recentFile = path.join(tmpDir, 'recent.txt');

            // Create recent file
            await fs.writeFile(recentFile, 'recent content');

            const result = await execute([], { 'max-age': '86400' });

            expect(result.success).toBe(true);
            expect(result.stats?.skipped).toBeGreaterThan(0);
            expect(await fs.pathExists(recentFile)).toBe(true);
        });

        it('should remove empty directories', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const emptyDir = path.join(tmpDir, 'empty');

            await fs.ensureDir(emptyDir);

            const result = await execute([], { 'max-age': '86400' });

            expect(result.success).toBe(true);
            expect(result.stats?.dirsRemoved).toBe(1);
            expect(await fs.pathExists(emptyDir)).toBe(false);
        });

        it('should handle dry-run mode', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const oldFile = path.join(tmpDir, 'old-dryrun.txt');

            await fs.writeFile(oldFile, 'content');
            const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
            await fs.utimes(oldFile, twoDaysAgo / 1000, twoDaysAgo / 1000);

            const result = await execute([], { 'max-age': '86400', 'dry-run': true });

            expect(result.success).toBe(true);
            expect(result.stats?.filesRemoved).toBe(1); // Counted but not removed
            // File should still exist in dry-run
            expect(await fs.pathExists(oldFile)).toBe(true);
        });

        it('should recursively clean subdirectories', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const subDir = path.join(tmpDir, 'sub', 'deep');
            const oldFile = path.join(subDir, 'old.txt');

            await fs.ensureDir(subDir);
            await fs.writeFile(oldFile, 'content');
            const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
            await fs.utimes(oldFile, twoDaysAgo / 1000, twoDaysAgo / 1000);

            const result = await execute([], { 'max-age': '86400' });

            expect(result.success).toBe(true);
            expect(result.stats?.filesRemoved).toBeGreaterThan(0);
        });

        it('should reject invalid max-age', async () => {
            const result = await execute([], { 'max-age': '0' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('greater than zero');
        });

        it('should reject negative max-age', async () => {
            const result = await execute([], { 'max-age': '-100' });

            expect(result.success).toBe(false);
            expect(result.message).toContain('greater than zero');
        });

        it('should use custom max-age', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const file = path.join(tmpDir, 'test.txt');

            await fs.writeFile(file, 'content');
            // Set mtime to 2 hours ago
            const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
            await fs.utimes(file, twoHoursAgo / 1000, twoHoursAgo / 1000);

            // With 1 hour max-age, file should be removed
            const result = await execute([], { 'max-age': '3600' });

            expect(result.success).toBe(true);
            expect(result.stats?.filesRemoved).toBe(1);
        });

        it('should handle mixed old and new files', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const oldFile = path.join(tmpDir, 'old.txt');
            const newFile = path.join(tmpDir, 'new.txt');

            // Create old file
            await fs.writeFile(oldFile, 'old');
            const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
            await fs.utimes(oldFile, twoDaysAgo / 1000, twoDaysAgo / 1000);

            // Create new file (uses current time by default)
            await fs.writeFile(newFile, 'new');

            const result = await execute([], { 'max-age': '86400' });

            expect(result.success).toBe(true);
            expect(result.stats?.filesRemoved).toBe(1);
            expect(result.stats?.skipped).toBe(1);
            expect(await fs.pathExists(oldFile)).toBe(false);
            expect(await fs.pathExists(newFile)).toBe(true);
        });

        it('should report failures gracefully', async () => {
            // This tests that failures are recorded but don't crash the process
            const tmpDir = path.join(testDir, 'tmp');
            await fs.ensureDir(tmpDir);

            const result = await execute([], {});

            expect(result.stats?.failures).toBeDefined();
            expect(Array.isArray(result.stats?.failures)).toBe(true);
        });

        it('should log directory removal in dry-run mode', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const emptyDir = path.join(tmpDir, 'empty-dryrun');
            await fs.ensureDir(emptyDir);

            const result = await execute([], { 'max-age': '86400', 'dry-run': true });

            expect(result.success).toBe(true);
            expect(result.stats?.dirsRemoved).toBeGreaterThan(0);
            // Directory should still exist in dry-run
            expect(await fs.pathExists(emptyDir)).toBe(true);
        });

        it('should skip directories with recent content', async () => {
            const tmpDir = path.join(testDir, 'tmp');
            const subDir = path.join(tmpDir, 'recent-dir');
            await fs.ensureDir(subDir);
            // Create a recent file inside
            await fs.writeFile(path.join(subDir, 'recent.txt'), 'content');

            const result = await execute([], { 'max-age': '86400' });

            expect(result.success).toBe(true);
            expect(result.stats?.skipped).toBeGreaterThan(0);
        });
    });

    describe('printHelp', () => {
        it('should not throw and contain key sections', () => {
            const originalLog = console.log;
            let output = '';
            console.log = (msg: string) => {
                output += msg;
            };

            expect(() => printHelp()).not.toThrow();

            console.log = originalLog;

            expect(output).toContain('tmp:cleanup');
            expect(output).toContain('--max-age');
            expect(output).toContain('--dry-run');
        });
    });

    describe('runCli', () => {
        const defaultDeps: TmpCleanupDependencies = {
            getTempDir: () => testDir,
        };

        it('should show help when --help flag is passed', async () => {
            let exitCode = -1;
            const mockExit = (code: number) => {
                exitCode = code;
            };

            await runCli(['bun', 'cli', '--help'], defaultDeps, mockExit);

            expect(exitCode).toBe(0);
        });

        it('should show help when -h flag is passed', async () => {
            let exitCode = -1;
            const mockExit = (code: number) => {
                exitCode = code;
            };

            await runCli(['bun', 'cli', '-h'], defaultDeps, mockExit);

            expect(exitCode).toBe(0);
        });

        it('should exit with success when cleaning', async () => {
            let exitCode = -1;
            const mockExit = (code: number) => {
                exitCode = code;
            };

            await runCli(['bun', 'cli', 'tmp:cleanup'], defaultDeps, mockExit);

            expect(exitCode).toBe(0);
        });

        it('should exit with success on dry run', async () => {
            let exitCode = -1;
            const mockExit = (code: number) => {
                exitCode = code;
            };

            await runCli(['bun', 'cli', 'tmp:cleanup', '--dry-run'], defaultDeps, mockExit);

            expect(exitCode).toBe(0);
        });

        it('should exit with error when max-age is invalid', async () => {
            let exitCode = -1;
            const mockExit = (code: number) => {
                exitCode = code;
            };

            // Invalid max-age (0) should fail
            await runCli(['bun', 'cli', 'tmp:cleanup', '--max-age=0'], defaultDeps, mockExit);

            expect(exitCode).toBe(1);
        });

        it('should exit with success with valid max-age', async () => {
            let exitCode = -1;
            const mockExit = (code: number) => {
                exitCode = code;
            };

            await runCli(['bun', 'cli', 'tmp:cleanup', '--max-age=3600'], defaultDeps, mockExit);

            expect(exitCode).toBe(0);
        });
    });
});

describe('Tmp Cleanup Command (isolated temp root)', () => {
    const HOUR_MS = 60 * 60 * 1000;
    const realStatSync = nodeFs.statSync;
    let root: string;
    let deps: TmpCleanupDependencies;
    let logs: string[];
    let warns: string[];
    let errors: string[];
    let restorers: Array<() => void>;

    /** Set a path's mtime to `msAgo` milliseconds before now. */
    async function age(target: string, msAgo: number): Promise<void> {
        const when = (Date.now() - msAgo) / 1000;
        await fs.utimes(target, when, when);
    }

    /** Make statSync throw `thrown` for one path; every other path is stat'ed for real. */
    function failStatFor(failingPath: string, thrown: unknown): void {
        const spy = spyOn(nodeFs, 'statSync').mockImplementation(((p: nodeFs.PathLike, ...rest: unknown[]) => {
            if (String(p) === failingPath) throw thrown;
            return (realStatSync as (...args: unknown[]) => unknown)(p, ...rest);
        }) as typeof nodeFs.statSync);
        restorers.push(() => spy.mockRestore());
    }

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'tmp-cleanup-edge-'));
        deps = { getTempDir: () => root };
        logs = [];
        warns = [];
        errors = [];
        const logSpy = spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
            logs.push(args.map(String).join(' '));
        });
        const warnSpy = spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
            warns.push(args.map(String).join(' '));
        });
        const errorSpy = spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
            errors.push(args.map(String).join(' '));
        });
        restorers = [() => logSpy.mockRestore(), () => warnSpy.mockRestore(), () => errorSpy.mockRestore()];
    });

    afterEach(async () => {
        for (const restore of restorers.reverse()) restore();
        await fs.remove(root);
    });

    describe('execute', () => {
        it('should never remove the temp root itself, even when it is empty and old', async () => {
            await age(root, 48 * HOUR_MS);

            const result = await execute([], { 'max-age': '60' }, deps);

            expect(result.success).toBe(true);
            expect(result.stats).toEqual({ filesRemoved: 0, dirsRemoved: 0, skipped: 0, failures: [] });
            expect(await fs.pathExists(root)).toBe(true);
        });

        it('should log the swept directory and the threshold it applies', async () => {
            await execute([], { 'max-age': '7200' }, deps);

            expect(logs.some(l => l.includes(`Temporary directory: ${root}`))).toBe(true);
            expect(logs.some(l => /Threshold: \d{4}-\d{2}-\d{2}T.*Z \(7200 seconds ago\)/.test(l))).toBe(true);
            expect(warns.some(w => w.includes('Dry run mode'))).toBe(false);
        });

        it('should fall back to the 24-hour default when max-age is not a number', async () => {
            const file = path.join(root, 'twelve-hours.txt');
            await fs.writeFile(file, 'x');
            await age(file, 12 * HOUR_MS);

            const result = await execute([], { 'max-age': 'soon' }, deps);

            expect(result.success).toBe(true);
            expect(result.stats?.skipped).toBe(1);
            expect(await fs.pathExists(file)).toBe(true);
            expect(logs.some(l => l.includes('(86400 seconds ago)'))).toBe(true);
        });

        it('should remove files just past the threshold and keep files just inside it', async () => {
            const older = path.join(root, 'older.txt');
            const newer = path.join(root, 'newer.txt');
            await fs.writeFile(older, 'x');
            await fs.writeFile(newer, 'x');
            await age(older, HOUR_MS + 5 * 60 * 1000);
            await age(newer, HOUR_MS - 5 * 60 * 1000);

            const result = await execute([], { 'max-age': '3600' }, deps);

            expect(result.stats).toEqual({ filesRemoved: 1, dirsRemoved: 0, skipped: 1, failures: [] });
            expect(result.message).toBe('Removed: 1 files, 0 directories. Skipped: 1 entries (newer than threshold)');
            expect(await fs.pathExists(older)).toBe(false);
            expect(await fs.pathExists(newer)).toBe(true);
        });

        it('should remove an old directory together with recent content inside it', async () => {
            const oldDir = path.join(root, 'old-session');
            const recentFile = path.join(oldDir, 'recent.txt');
            await fs.ensureDir(oldDir);
            await fs.writeFile(recentFile, 'x');
            await age(oldDir, 48 * HOUR_MS);

            const result = await execute([], { 'max-age': '86400' }, deps);

            expect(result.stats).toEqual({ filesRemoved: 0, dirsRemoved: 1, skipped: 1, failures: [] });
            expect(await fs.pathExists(oldDir)).toBe(false);
        });

        it('should remove recent directories that become empty once their old files are gone', async () => {
            const nested = path.join(root, 'a', 'b');
            const oldFile = path.join(nested, 'old.txt');
            await fs.ensureDir(nested);
            await fs.writeFile(oldFile, 'x');
            await age(oldFile, 48 * HOUR_MS);

            const result = await execute([], { 'max-age': '86400' }, deps);

            expect(result.stats).toEqual({ filesRemoved: 1, dirsRemoved: 2, skipped: 0, failures: [] });
            expect(await fs.pathExists(path.join(root, 'a'))).toBe(false);
        });

        it('should report the same counts in dry-run mode as the real run', async () => {
            const nested = path.join(root, 'a', 'b');
            const oldFile = path.join(nested, 'old.txt');
            await fs.ensureDir(nested);
            await fs.writeFile(oldFile, 'x');
            await age(oldFile, 48 * HOUR_MS);

            const preview = await execute([], { 'max-age': '86400', 'dry-run': true }, deps);
            const real = await execute([], { 'max-age': '86400' }, deps);

            expect(preview.stats).toEqual(real.stats!);
        });

        it('should leave the tree untouched when previewing directories that would become empty', async () => {
            const nested = path.join(root, 'a', 'b');
            const oldFile = path.join(nested, 'old.txt');
            await fs.ensureDir(nested);
            await fs.writeFile(oldFile, 'x');
            await age(oldFile, 48 * HOUR_MS);

            const result = await execute([], { 'max-age': '86400', 'dry-run': true }, deps);

            expect(result.stats).toEqual({ filesRemoved: 1, dirsRemoved: 2, skipped: 0, failures: [] });
            expect(logs.some(l => l.includes(`Would remove directory: ${nested}`))).toBe(true);
            expect(logs.some(l => l.includes(`Would remove directory: ${path.join(root, 'a')}`))).toBe(true);
            expect(await fs.pathExists(oldFile)).toBe(true);
        });

        it('should keep a recent directory holding one old and one recent file in both modes', async () => {
            const dir = path.join(root, 'mixed');
            const oldFile = path.join(dir, 'old.txt');
            const recentFile = path.join(dir, 'recent.txt');
            await fs.ensureDir(dir);
            await fs.writeFile(oldFile, 'x');
            await fs.writeFile(recentFile, 'x');
            await age(oldFile, 48 * HOUR_MS);

            const preview = await execute([], { 'max-age': '86400', 'dry-run': true }, deps);
            const real = await execute([], { 'max-age': '86400' }, deps);

            const expected = { filesRemoved: 1, dirsRemoved: 0, skipped: 2, failures: [] };
            expect(preview.stats).toEqual(expected);
            expect(real.stats).toEqual(expected);
            expect(await fs.pathExists(recentFile)).toBe(true);
            expect(await fs.pathExists(oldFile)).toBe(false);
        });

        it('should report the same counts for nested old trees with a recent branch', async () => {
            // a/ (recent) -> b/ (recent, only old file) and c/ (recent, one recent file)
            const b = path.join(root, 'a', 'b');
            const c = path.join(root, 'a', 'c');
            await fs.ensureDir(b);
            await fs.ensureDir(c);
            await fs.writeFile(path.join(b, 'old.txt'), 'x');
            await fs.writeFile(path.join(c, 'recent.txt'), 'x');
            await age(path.join(b, 'old.txt'), 48 * HOUR_MS);

            const preview = await execute([], { 'max-age': '86400', 'dry-run': true }, deps);
            const real = await execute([], { 'max-age': '86400' }, deps);

            const expected = { filesRemoved: 1, dirsRemoved: 1, skipped: 3, failures: [] };
            expect(preview.stats).toEqual(expected);
            expect(real.stats).toEqual(expected);
            expect(await fs.pathExists(b)).toBe(false);
            expect(await fs.pathExists(path.join(c, 'recent.txt'))).toBe(true);
        });

        it('should log every entry it would remove in dry-run mode and delete nothing', async () => {
            const oldFile = path.join(root, 'old.txt');
            const emptyDir = path.join(root, 'empty');
            await fs.writeFile(oldFile, 'x');
            await fs.ensureDir(emptyDir);
            await age(oldFile, 48 * HOUR_MS);

            const result = await execute([], { 'dry-run': true }, deps);

            expect(result.message).toBe(
                'Would remove: 1 files, 1 directories. Skipped: 0 entries (newer than threshold)',
            );
            expect(warns.some(w => w.includes('Dry run mode - no files will be deleted'))).toBe(true);
            expect(logs.some(l => l.includes(`Would remove file: ${oldFile}`))).toBe(true);
            expect(logs.some(l => l.includes(`Would remove directory: ${emptyDir}`))).toBe(true);
            expect(await fs.pathExists(oldFile)).toBe(true);
            expect(await fs.pathExists(emptyDir)).toBe(true);
        });

        it('should not log per-entry removals outside dry-run mode', async () => {
            const oldFile = path.join(root, 'old.txt');
            await fs.writeFile(oldFile, 'x');
            await age(oldFile, 48 * HOUR_MS);

            const result = await execute([], {}, deps);

            expect(result.stats?.filesRemoved).toBe(1);
            expect(logs.some(l => l.includes('Would remove'))).toBe(false);
        });

        it('should record a stat failure, keep the entry, and still clean its siblings', async () => {
            const locked = path.join(root, 'locked.txt');
            const oldFile = path.join(root, 'old.txt');
            await fs.writeFile(locked, 'x');
            await fs.writeFile(oldFile, 'x');
            await age(locked, 48 * HOUR_MS);
            await age(oldFile, 48 * HOUR_MS);
            failStatFor(locked, new Error('EACCES: permission denied'));

            const result = await execute([], {}, deps);

            expect(result.success).toBe(false);
            expect(result.stats?.failures).toEqual([`${locked}: EACCES: permission denied`]);
            expect(result.stats?.filesRemoved).toBe(1);
            expect(result.message).toContain('. Failures: 1');
            expect(await fs.pathExists(locked)).toBe(true);
            expect(await fs.pathExists(oldFile)).toBe(false);
        });

        it('should stringify a non-Error value thrown while inspecting an entry', async () => {
            const odd = path.join(root, 'odd.txt');
            await fs.writeFile(odd, 'x');
            failStatFor(odd, 'stat exploded');

            const result = await execute([], {}, deps);

            expect(result.success).toBe(false);
            expect(result.stats?.failures).toEqual([`${odd}: stat exploded`]);
        });

        it('should propagate failures from nested directories and keep the parent', async () => {
            const sub = path.join(root, 'sub');
            const bad = path.join(sub, 'bad.txt');
            await fs.ensureDir(sub);
            await fs.writeFile(bad, 'x');
            await age(bad, 48 * HOUR_MS);
            failStatFor(bad, new Error('EIO: i/o error'));

            const result = await execute([], {}, deps);

            expect(result.success).toBe(false);
            expect(result.stats?.failures).toEqual([`${bad}: EIO: i/o error`]);
            expect(result.stats?.skipped).toBe(1);
            expect(await fs.pathExists(bad)).toBe(true);
        });

        it('should report nothing to do when the directory disappears before the sweep', async () => {
            const vanishing = path.join(root, 'vanished');
            // The first existence check (in execute) sees the directory; it is gone by the
            // time the sweep starts, as when another cleanup removes it concurrently.
            const existsSpy = spyOn(nodeFs, 'existsSync').mockImplementationOnce(() => true);
            restorers.push(() => existsSpy.mockRestore());

            const result = await execute([], {}, { getTempDir: () => vanishing });

            expect(result.success).toBe(true);
            expect(result.stats).toEqual({ filesRemoved: 0, dirsRemoved: 0, skipped: 0, failures: [] });
            expect(result.message).toBe('Removed: 0 files, 0 directories. Skipped: 0 entries (newer than threshold)');
        });

        it('should unlink an old symlink without touching the directory it points to', async () => {
            const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'tmp-cleanup-outside-'));
            try {
                const precious = path.join(outside, 'precious.txt');
                await fs.writeFile(precious, 'keep me');
                await age(outside, 48 * HOUR_MS);
                const link = path.join(root, 'link');
                await fs.symlink(outside, link, 'junction');

                const result = await execute([], {}, deps);

                expect(result.success).toBe(true);
                expect(result.stats?.filesRemoved).toBe(1);
                expect(await fs.pathExists(link)).toBe(false);
                expect(await fs.readFile(precious, 'utf-8')).toBe('keep me');
            } finally {
                await fs.remove(outside);
            }
        });

        it('should report a dangling symlink as a failure', async () => {
            const link = path.join(root, 'dangling');
            await fs.symlink(path.join(root, 'missing-target'), link, 'junction');

            const result = await execute([], {}, deps);

            expect(result.success).toBe(false);
            expect(result.stats?.failures).toHaveLength(1);
            expect(result.stats?.failures[0]).toStartWith(`${link}: `);
        });
    });

    describe('runCli', () => {
        let exitCodes: number[];
        const exit = (code: number) => {
            exitCodes.push(code);
        };

        beforeEach(() => {
            exitCodes = [];
        });

        it('should print help without touching the temp directory', async () => {
            let lookups = 0;
            await runCli(
                ['bun', 'cli', '--help'],
                {
                    getTempDir: () => {
                        lookups++;
                        return root;
                    },
                },
                exit,
            );

            expect(exitCodes).toEqual([0]);
            expect(lookups).toBe(0);
            expect(logs.join('\n')).toContain('--max-age <seconds>');
        });

        it('should exit through process.exit when no exit function is injected', async () => {
            const exitSpy = spyOn(process, 'exit').mockImplementation((() => undefined) as typeof process.exit);
            restorers.push(() => exitSpy.mockRestore());

            await runCli(['bun', 'cli', '--max-age=0'], deps);

            expect(exitSpy).toHaveBeenCalledTimes(1);
            expect(exitSpy).toHaveBeenCalledWith(1);
        });

        it('should print a success line and no failure list on a clean run', async () => {
            await runCli(['bun', 'cli'], deps, exit);

            expect(exitCodes).toEqual([0]);
            expect(logs.some(l => l.includes('SUCCESS') && l.includes('Removed: 0 files'))).toBe(true);
            expect(logs.some(l => l.includes('Failed paths:'))).toBe(false);
            expect(errors).toEqual([]);
        });

        it('should list every failed path and exit 1 when entries cannot be inspected', async () => {
            const bad = path.join(root, 'bad.txt');
            await fs.writeFile(bad, 'x');
            failStatFor(bad, new Error('EPERM: operation not permitted'));

            await runCli(['bun', 'cli'], deps, exit);

            expect(exitCodes).toEqual([1]);
            expect(errors.some(e => e.includes('ERROR') && e.includes('Failures: 1'))).toBe(true);
            const failedIdx = logs.findIndex(l => l.includes('Failed paths:'));
            expect(failedIdx).toBeGreaterThan(-1);
            expect(logs[failedIdx + 1]).toBe(`  ${bad}: EPERM: operation not permitted`);
        });

        it('should report the error and exit 1 when resolving the temp directory throws', async () => {
            await runCli(
                ['bun', 'cli'],
                {
                    getTempDir: () => {
                        throw new Error('FILES_DIR is not configured');
                    },
                },
                exit,
            );

            expect(exitCodes).toEqual([1]);
            expect(errors.some(e => e.includes('FILES_DIR is not configured'))).toBe(true);
        });

        it('should stringify a non-Error thrown value and exit 1', async () => {
            await runCli(
                ['bun', 'cli'],
                {
                    getTempDir: () => {
                        throw 42;
                    },
                },
                exit,
            );

            expect(exitCodes).toEqual([1]);
            expect(errors.some(e => e.endsWith(' 42'))).toBe(true);
        });
    });

    describe('direct execution', () => {
        const scriptPath = path.join(import.meta.dir, 'tmp-cleanup.ts');

        function runScript(filesDir: string, ...args: string[]): { exitCode: number; output: string } {
            const proc = Bun.spawnSync([process.execPath, scriptPath, ...args], {
                cwd: root,
                env: { ...process.env, ELYSIA_FILES_DIR: filesDir },
                stdout: 'pipe',
                stderr: 'pipe',
            });
            return { exitCode: proc.exitCode, output: proc.stdout.toString() + proc.stderr.toString() };
        }

        it('should clean <FILES_DIR>/tmp and exit 0 when run as a script', async () => {
            const tmpDir = path.join(root, 'tmp');
            const oldFile = path.join(tmpDir, 'old.bin');
            const outsideTmp = path.join(root, 'project.elp');
            await fs.ensureDir(tmpDir);
            await fs.writeFile(oldFile, 'x');
            await fs.writeFile(outsideTmp, 'x');
            await age(oldFile, 48 * HOUR_MS);
            await age(outsideTmp, 48 * HOUR_MS);

            const { exitCode, output } = runScript(root, '--max-age=3600');

            expect(exitCode).toBe(0);
            expect(output).toContain('Removed: 1 files, 0 directories');
            expect(await fs.pathExists(oldFile)).toBe(false);
            expect(await fs.pathExists(outsideTmp)).toBe(true);
        });

        it('should exit 1 when run as a script with an invalid max-age', () => {
            const { exitCode, output } = runScript(root, '--max-age=-5');

            expect(exitCode).toBe(1);
            expect(output).toContain('Maximum age must be greater than zero seconds');
        });
    });
});
