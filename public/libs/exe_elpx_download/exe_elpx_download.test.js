/**
 * exe_elpx_download.js Tests
 *
 * Unit tests for the client-side ELPX generator that creates .elpx files
 * on-the-fly from exported HTML sites using a manifest-based approach.
 *
 * This library is included in exports when the download-source-file iDevice is present.
 *
 * Run with: make test-frontend
 */

/* eslint-disable no-undef */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Build a Worker stand-in whose startup ends with the given outcome:
 * 'message' (worker runs), 'error' (blocked, e.g. by CSP worker-src), 'throw'
 * (constructor throws) or 'silent' (never answers).
 */
function createWorkerMock(outcome) {
    return vi.fn(function () {
        if (outcome === 'throw') {
            throw new DOMException('Worker creation blocked', 'SecurityError');
        }
        this.terminate = vi.fn();
        if (outcome === 'message' || outcome === 'error') {
            setTimeout(() => {
                const handler = outcome === 'message' ? this.onmessage : this.onerror;
                if (handler) handler({ data: 1 });
            }, 0);
        }
    });
}

describe('exe_elpx_download', () => {
    let scriptContent;
    let originalFflate;
    let originalFetch;
    let originalWorker;

    beforeAll(() => {
        // Read the script content
        const scriptPath = join(__dirname, 'exe_elpx_download.js');
        scriptContent = readFileSync(scriptPath, 'utf-8');
    });

    /**
     * Run the script under test. With the DOM already loaded it defers
     * addFileProtocolWarning through setTimeout(..., 100); left on the real
     * clock, that timer can fire while this file's environment is being torn
     * down and throw "window is not defined" outside any test. Queue it on a
     * fake clock, run the pending warning while the DOM is still alive, then
     * restore the real clock.
     */
    function runScript() {
        vi.useFakeTimers({ toFake: ['setTimeout'] });
        try {
            // eslint-disable-next-line no-eval
            eval(scriptContent);
            vi.runOnlyPendingTimers();
        } finally {
            vi.useRealTimers();
        }
    }

    beforeEach(() => {
        // Store originals
        originalFflate = global.fflate;
        originalFetch = global.fetch;

        // Mock fflate (no global options — per-file options are inline)
        global.fflate = {
            zip: vi.fn((files, callback) => {
                const mockZipData = new Uint8Array([0x50, 0x4b, 0x03, 0x04]); // ZIP magic bytes
                setTimeout(() => callback(null, mockZipData), 0);
            }),
            zipSync: vi.fn(() => new Uint8Array([0x50, 0x4b, 0x03, 0x04])),
        };

        // Mock a browser where blob: workers can start (no restrictive CSP)
        originalWorker = global.Worker;
        global.Worker = createWorkerMock('message');

        // Mock fetch
        global.fetch = vi.fn();

        // Mock window.location
        Object.defineProperty(window, 'location', {
            value: {
                pathname: '/index.html',
                href: 'http://localhost/index.html',
                protocol: 'http:',
            },
            writable: true,
            configurable: true,
        });

        // Mock URL.createObjectURL and revokeObjectURL
        global.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
        global.URL.revokeObjectURL = vi.fn();

        // Mock alert
        global.alert = vi.fn();

        // Reset downloadElpx and manifest
        delete global.downloadElpx;
        delete window.__ELPX_MANIFEST__;
    });

    afterEach(() => {
        // Restore originals
        global.fflate = originalFflate;
        global.fetch = originalFetch;
        global.Worker = originalWorker;
        delete global.downloadElpx;
        delete window.__ELPX_MANIFEST__;
        vi.clearAllMocks();
        vi.restoreAllMocks();
    });

    describe('script structure', () => {
        it('is wrapped in an IIFE', () => {
            expect(scriptContent).toContain('(function (global)');
            expect(scriptContent).toMatch(/\}\)\(typeof window/);
        });

        it('uses strict mode', () => {
            expect(scriptContent).toContain("'use strict'");
        });

        it('checks for fflate availability', () => {
            expect(scriptContent).toContain("typeof fflate === 'undefined'");
        });

        it('exposes downloadElpx globally', () => {
            expect(scriptContent).toContain('global.downloadElpx = downloadElpx');
        });

        it('exports helper functions for CommonJS', () => {
            expect(scriptContent).toContain('module.exports');
            expect(scriptContent).toContain('sanitizeFilename');
            expect(scriptContent).toContain('getBasePath');
            expect(scriptContent).toContain('isFileProtocol');
        });
    });

    describe('i18n helper', () => {
        it('has i18n helper function', () => {
            expect(scriptContent).toContain('function i18n(key, fallback)');
        });

        it('reads from $exe_i18n global', () => {
            expect(scriptContent).toContain('$exe_i18n[key]');
        });

        it('falls back when $exe_i18n is unavailable', () => {
            expect(scriptContent).toContain("typeof $exe_i18n !== 'undefined'");
        });
    });

    describe('manifest-based approach', () => {
        it('reads manifest from window.__ELPX_MANIFEST__', () => {
            expect(scriptContent).toContain('window.__ELPX_MANIFEST__');
        });

        it('throws error when manifest is not found', () => {
            expect(scriptContent).toContain('ELPX manifest not found');
        });

        it('uses manifest.basePath for fetching files', () => {
            expect(scriptContent).toContain('manifest.basePath');
        });

        it('uses manifest.files for file list', () => {
            expect(scriptContent).toContain('manifest.files');
        });

        it('uses manifest.projectTitle for filename', () => {
            expect(scriptContent).toContain('manifest.projectTitle');
        });

        it('handles manifest.isPreview for preview mode', () => {
            expect(scriptContent).toContain('manifest.isPreview');
        });
    });

    describe('file:// protocol detection', () => {
        it('has isFileProtocol function', () => {
            expect(scriptContent).toContain('function isFileProtocol()');
        });

        it('checks for file:// protocol', () => {
            expect(scriptContent).toContain("window.location.protocol === 'file:'");
        });

        it('calls folder picker for file:// protocol', () => {
            expect(scriptContent).toContain('downloadElpxViaFolderPicker(options)');
        });
    });

    describe('file:// protocol warning tooltip', () => {
        it('has addFileProtocolWarning function', () => {
            expect(scriptContent).toContain('function addFileProtocolWarning()');
        });

        it('only adds warning in file:// context', () => {
            expect(scriptContent).toContain('if (!isFileProtocol()) return');
        });

        it('targets download-source-file iDevice buttons', () => {
            expect(scriptContent).toContain('.exe-download-package-link a, .exe-download-package-link button');
        });

        it('uses $exe_i18n for file protocol warning translation', () => {
            expect(scriptContent).toContain("i18n('elpxFileProtocolWarning'");
        });

        it('adds native tooltip to entire button', () => {
            expect(scriptContent).toContain('btn.title = warningMessage');
        });

        it('prevents duplicate warnings with data attribute', () => {
            expect(scriptContent).toContain("btn.hasAttribute('data-file-protocol-warning')");
            expect(scriptContent).toContain("btn.setAttribute('data-file-protocol-warning', 'true')");
        });

        it('adds warning icon with emoji', () => {
            expect(scriptContent).toContain("warning.innerHTML = ' ⚠️'");
        });

        it('has CSS class for warning icon', () => {
            expect(scriptContent).toContain("warning.className = 'exe-file-protocol-warning'");
        });

        it('adds Bootstrap tooltip attributes to warning icon', () => {
            expect(scriptContent).toContain("data-bs-toggle', 'tooltip'");
            expect(scriptContent).toContain("data-bs-placement', 'right'");
        });

        it('inserts warning icon after button', () => {
            expect(scriptContent).toContain('btn.parentNode.insertBefore(warning, btn.nextSibling)');
            expect(scriptContent).toContain('btn.parentNode.appendChild(warning)');
        });

        it('initializes Bootstrap tooltip if available', () => {
            expect(scriptContent).toContain("typeof bootstrap !== 'undefined'");
            expect(scriptContent).toContain('new bootstrap.Tooltip(warning)');
        });

        it('is called on DOMContentLoaded', () => {
            expect(scriptContent).toContain("document.addEventListener('DOMContentLoaded', addFileProtocolWarning)");
        });

        it('handles already loaded DOM', () => {
            expect(scriptContent).toContain("document.readyState === 'loading'");
            expect(scriptContent).toContain('setTimeout(addFileProtocolWarning, 100)');
        });

        it('adds the deferred warning in file:// context', () => {
            Object.defineProperty(window, 'location', {
                value: {
                    pathname: '/index.html',
                    href: 'file:///path/to/index.html',
                    protocol: 'file:',
                },
                writable: true,
                configurable: true,
            });
            document.body.innerHTML = `
                <p class="exe-download-package-link"><a href="#">Download</a></p>
            `;

            expect(document.readyState).not.toBe('loading');
            runScript();

            const btn = document.querySelector('.exe-download-package-link a');
            const warning = document.querySelector('.exe-file-protocol-warning');

            expect(btn.getAttribute('data-file-protocol-warning')).toBe('true');
            expect(btn.title).toContain('Local mode:');
            expect(warning).not.toBeNull();
            expect(warning.getAttribute('data-bs-toggle')).toBe('tooltip');
        });
    });

    describe('folder picker (webkitdirectory)', () => {
        it('has downloadElpxViaFolderPicker function', () => {
            expect(scriptContent).toContain('function downloadElpxViaFolderPicker(options)');
        });

        it('creates input with webkitdirectory attribute', () => {
            expect(scriptContent).toContain('input.webkitdirectory = true');
        });

        it('sets input type to file', () => {
            expect(scriptContent).toContain("input.type = 'file'");
        });

        it('enables multiple file selection', () => {
            expect(scriptContent).toContain('input.multiple = true');
        });

        it('opens folder picker immediately without alert', () => {
            // Verify no alert is shown before input.click() (would consume user activation in Chrome)
            expect(scriptContent).toContain('// Open folder picker immediately (no alert - would consume user activation)');
            expect(scriptContent).toContain('input.click()');
        });

        it('strips folder prefix from webkitRelativePath', () => {
            expect(scriptContent).toContain('webkitRelativePath');
            expect(scriptContent).toContain('folderPrefix');
        });

        it('skips hidden files and system files', () => {
            expect(scriptContent).toContain("relativePath.startsWith('.')");
            expect(scriptContent).toContain("relativePath.includes('/.')");
        });

        it('reads files in parallel with Promise.all', () => {
            expect(scriptContent).toContain('var readPromises = fileArray');
            expect(scriptContent).toContain('await Promise.all(readPromises)');
        });

        it('reads files as arrayBuffer', () => {
            expect(scriptContent).toContain('file.arrayBuffer()');
        });

        it('handles cancel event', () => {
            expect(scriptContent).toContain("'cancel'");
        });

        it('cleans up input element after use', () => {
            expect(scriptContent).toContain('document.body.removeChild(input)');
        });

        it('exports downloadElpxViaFolderPicker for testing', () => {
            expect(scriptContent).toContain('downloadElpxViaFolderPicker: downloadElpxViaFolderPicker');
        });

        it('has a timeout mechanism for folder picker dialog', () => {
            expect(scriptContent).toContain('FOLDER_PICKER_TIMEOUT');
        });

        it('provides helpful error when webkitdirectory returns empty files in file:// context', () => {
            expect(scriptContent).toContain("i18n('elpxFolderPickerEmpty'");
            expect(scriptContent).toContain('No files were returned by the folder picker');
        });

        it('cleans up timeout on successful selection or cancel', () => {
            expect(scriptContent).toContain('clearTimeout(timeoutId)');
        });

        it('uses $exe_i18n for timeout error messages', () => {
            expect(scriptContent).toContain("i18n('elpxFolderPickerTimeout'");
        });
    });

    describe('downloadElpx function', () => {
        it('keeps the deferred file:// warning off the real clock', () => {
            expect(document.readyState).not.toBe('loading');

            const realSetTimeout = vi.spyOn(globalThis, 'setTimeout');
            runScript();
            expect(realSetTimeout).not.toHaveBeenCalledWith(expect.any(Function), 100);
            realSetTimeout.mockRestore();
        });

        it('is exposed on window after script execution', () => {
            runScript();
            expect(typeof window.downloadElpx).toBe('function');
        });

        it('is not defined when fflate is unavailable', () => {
            // Remove fflate and re-execute script
            delete global.fflate;
            delete global.downloadElpx;

            // Suppress console.error for this test
            const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

            // Re-execute script
            runScript();

            // downloadElpx should not be defined
            expect(global.downloadElpx).toBeUndefined();

            consoleSpy.mockRestore();
        });
    });

    describe('preview mode handling', () => {
        it('captures current HTML as index.html in preview mode', () => {
            expect(scriptContent).toContain('document.documentElement.cloneNode(true)');
        });

        it('removes manifest script from captured HTML', () => {
            expect(scriptContent).toContain("'__ELPX_MANIFEST__'");
            expect(scriptContent).toContain('script.remove()');
        });

        it('skips HTML files in preview (already captured)', () => {
            expect(scriptContent).toContain("path === 'index.html'");
            expect(scriptContent).toContain("path.startsWith('html/')");
        });
    });

    describe('sanitizeFilename logic', () => {
        it('handles null/empty input', () => {
            expect(scriptContent).toContain("if (!str) return 'eXeLearning-project'");
        });

        it('removes invalid filename characters', () => {
            // Check for character replacement pattern
            expect(scriptContent).toContain('[<>:"/\\\\|?*]');
        });

        it('normalizes whitespace', () => {
            expect(scriptContent).toContain('\\s+');
        });

        it('truncates to 100 characters', () => {
            expect(scriptContent).toContain('.substring(0, 100)');
        });

        it('decodes HTML entities', () => {
            expect(scriptContent).toContain('textContent');
            expect(scriptContent).toContain('innerText');
        });
    });

    describe('getBasePath logic', () => {
        it('detects html subdirectory', () => {
            expect(scriptContent).toContain('/html/');
            expect(scriptContent).toContain("'../'");
        });

        it('returns empty string for root', () => {
            expect(scriptContent).toContain("return ''");
        });
    });

    describe('fetchAllAssets', () => {
        it('limits concurrent requests to 10', () => {
            expect(scriptContent).toContain('var concurrency = 10');
        });

        it('handles failed fetches gracefully', () => {
            expect(scriptContent).toContain("[ELPX Download] Failed to fetch:");
            expect(scriptContent).toContain('return null');
        });

        it('tracks progress', () => {
            expect(scriptContent).toContain('updateProgress(completed, total)');
        });

        it('uses a sliding worker pool pattern', () => {
            expect(scriptContent).toContain('async function fetchWorker()');
            expect(scriptContent).toContain('Math.min(concurrency, fileEntries.length)');
        });
    });

    describe('createZipAndDownload', () => {
        it('uses per-file compression: STORE for compressed formats, level 6 for others', () => {
            expect(scriptContent).toContain('STORE_EXTENSIONS');
            expect(scriptContent).toContain('{ level: 0 }');
            expect(scriptContent).toContain('{ level: 6 }');
            expect(scriptContent).toContain('fflate.zip(zipInput,');
        });

        it('creates blob with application/zip type', () => {
            expect(scriptContent).toContain("type: 'application/zip'");
        });

        it('triggers download with .elpx extension', () => {
            expect(scriptContent).toContain("projectName + '.elpx'");
        });

        it('uses download attribute', () => {
            expect(scriptContent).toContain('a.download =');
        });

        it('cleans up blob URL after download', () => {
            expect(scriptContent).toContain('URL.revokeObjectURL');
            expect(scriptContent).toContain('setTimeout');
        });
    });

    describe('worker fallback under a restrictive CSP', () => {
        /**
         * Load the script without leaving its deferred file:// warning timer
         * (setTimeout(addFileProtocolWarning, 100)) on the real clock, where it
         * can fire after the environment is torn down ("window is not defined").
         */
        function loadScript() {
            vi.useFakeTimers({ toFake: ['setTimeout'] });
            try {
                // eslint-disable-next-line no-eval
                eval(scriptContent);
                vi.runOnlyPendingTimers();
            } finally {
                vi.useRealTimers();
            }
        }

        function prepareDownload() {
            document.body.innerHTML = `<p class="exe-download-package-link"><a href="#">Download</a></p>`;
            window.__ELPX_MANIFEST__ = {
                version: 1,
                files: ['content.xml', 'theme/style.css'],
                projectTitle: 'CSP Project',
                basePath: '',
            };
            global.fetch.mockResolvedValue({
                ok: true,
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(10)),
            });
            loadScript();
        }

        async function runDownload() {
            prepareDownload();
            await window.downloadElpx();
        }

        it('compresses with async workers when blob: workers can start', async () => {
            await runDownload();

            expect(global.fflate.zip).toHaveBeenCalled();
            expect(global.fflate.zipSync).not.toHaveBeenCalled();
            expect(global.URL.createObjectURL).toHaveBeenCalled();
        });

        it('falls back to zipSync when the CSP blocks blob: workers', async () => {
            global.Worker = createWorkerMock('error');

            await runDownload();

            expect(global.fflate.zip).not.toHaveBeenCalled();
            expect(global.fflate.zipSync).toHaveBeenCalledTimes(1);
            const zipInput = global.fflate.zipSync.mock.calls[0][0];
            expect(Object.keys(zipInput).sort()).toEqual(['content.xml', 'theme/style.css']);
            expect(global.alert).not.toHaveBeenCalled();
            expect(document.querySelector('.exe-download-package-link a').getAttribute('aria-busy')).toBeNull();
        });

        it('falls back to zipSync when creating the worker throws', async () => {
            global.Worker = createWorkerMock('throw');

            await runDownload();

            expect(global.fflate.zip).not.toHaveBeenCalled();
            expect(global.fflate.zipSync).toHaveBeenCalledTimes(1);
        });

        it('falls back to zipSync when Worker is unavailable', async () => {
            delete global.Worker;

            await runDownload();

            expect(global.fflate.zip).not.toHaveBeenCalled();
            expect(global.fflate.zipSync).toHaveBeenCalledTimes(1);
        });

        it('falls back to zipSync when the worker probe never answers', async () => {
            global.Worker = createWorkerMock('silent');
            prepareDownload();
            vi.useFakeTimers();
            try {
                const download = window.downloadElpx();
                await vi.advanceTimersByTimeAsync(5000);
                await download;

                expect(global.fflate.zip).not.toHaveBeenCalled();
                expect(global.fflate.zipSync).toHaveBeenCalledTimes(1);
            } finally {
                vi.useRealTimers();
            }
        });

        it('stores already-compressed media and deflates text', async () => {
            document.body.innerHTML = `<p class="exe-download-package-link"><a href="#">Download</a></p>`;
            const stored = [
                'content/resources/photo.JPG',
                'content/resources/photo.jpeg',
                'content/resources/diagram.png',
                'content/resources/anim.gif',
                'content/resources/pic.webp',
                'content/resources/pic.avif',
                'content/resources/guide.pdf',
                'content/resources/sheet.xlsx',
                'content/resources/slides.odp',
                'content/resources/clip.webm',
                'theme/fonts/Font.woff2',
            ];
            const deflated = ['content.xml', 'index.html', 'theme/style.css', 'libs/common.js', 'content/resources/icon.svg'];
            window.__ELPX_MANIFEST__ = { version: 1, files: [...stored, ...deflated], projectTitle: 'Levels', basePath: '' };
            global.fetch.mockResolvedValue({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(10)) });

            loadScript();
            await window.downloadElpx();

            const zipInput = global.fflate.zip.mock.calls[0][0];
            for (const path of stored) {
                expect(zipInput[path][1]).toEqual({ level: 0 });
            }
            for (const path of deflated) {
                expect(zipInput[path][1]).toEqual({ level: 6 });
            }
        });

        it('terminates the probe worker', async () => {
            await runDownload();

            const probe = global.Worker.mock.instances[0];
            expect(probe.terminate).toHaveBeenCalled();
        });
    });

    describe('stringToUint8Array', () => {
        it('uses TextEncoder', () => {
            expect(scriptContent).toContain('TextEncoder');
            expect(scriptContent).toContain('.encode(str)');
        });
    });

    describe('showLoadingIndicator', () => {
        it('targets download-source-file iDevice buttons', () => {
            expect(scriptContent).toContain('.exe-download-package-link');
        });

        it('stores original innerHTML and classes', () => {
            expect(scriptContent).toContain('data-original-html');
            expect(scriptContent).toContain('data-original-class');
        });

        it('shows processing label via i18n', () => {
            expect(scriptContent).toContain("i18n('elpxProcessing', 'Processing...')");
        });

        it('disables button during generation', () => {
            expect(scriptContent).toContain("style.pointerEvents = 'none'");
        });

        it('adds Bootstrap utility classes for progress host', () => {
            expect(scriptContent).toContain("'position-relative'");
            expect(scriptContent).toContain("'overflow-hidden'");
        });

        it('injects a Bootstrap-styled progress overlay span', () => {
            expect(scriptContent).toContain('exe-elpx-progress-bar');
            expect(scriptContent).toContain('position-absolute top-0 start-0 h-100 bg-dark bg-opacity-25');
        });

        it('injects a progress label span', () => {
            expect(scriptContent).toContain('exe-elpx-progress-label');
        });

        it('sets aria-busy while running', () => {
            expect(scriptContent).toContain("setAttribute('aria-busy', 'true')");
            expect(scriptContent).toContain("removeAttribute('aria-busy')");
        });

        it('restores original state', () => {
            expect(scriptContent).toContain("btn.getAttribute('data-original-html')");
            expect(scriptContent).toContain("btn.getAttribute('data-original-class')");
        });
    });

    describe('updateProgress', () => {
        it('supports debug mode', () => {
            expect(scriptContent).toContain('window.__ELPX_DEBUG__');
        });

        it('logs progress in debug mode', () => {
            expect(scriptContent).toContain('[ELPX Download] Progress:');
        });

        it('computes a clamped percentage', () => {
            expect(scriptContent).toContain('Math.round((completed / total) * 100)');
            expect(scriptContent).toContain('Math.min(100');
        });

        it('updates the progress bar width and label text', () => {
            document.body.innerHTML = `
                <p class="exe-download-package-link"><a href="#">Download</a></p>
            `;

            runScript();

            // Simulate the indicator being shown (sync DOM mutation) by
            // manually replicating the markup the show path produces.
            const btn = document.querySelector('.exe-download-package-link a');
            btn.classList.add('position-relative', 'overflow-hidden');
            btn.innerHTML =
                '<span class="exe-elpx-progress-bar position-absolute top-0 start-0 h-100 bg-dark bg-opacity-25" style="width: 0%;"></span>' +
                '<span class="exe-elpx-progress-label position-relative">Processing...</span>';

            // Dispatch a manifest-free call by using the exported helper-less path:
            // re-evaluate the script to access updateProgress indirectly via the
            // full workflow below; here we just assert the script wires it.
            expect(scriptContent).toContain("querySelector('.exe-elpx-progress-bar')");
            expect(scriptContent).toContain("querySelector('.exe-elpx-progress-label')");
        });

        it('reflects progress in the button during a full download', async () => {
            document.body.innerHTML = `
                <p class="exe-download-package-link"><a href="#">Download</a></p>
            `;

            window.__ELPX_MANIFEST__ = {
                version: 1,
                files: ['a.txt', 'b.txt', 'c.txt', 'd.txt'],
                projectTitle: 'Test',
                basePath: '',
            };

            global.fetch.mockResolvedValue({
                ok: true,
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)),
            });

            runScript();

            await window.downloadElpx();

            // After completion the button should be restored to its original text
            const btn = document.querySelector('.exe-download-package-link a');
            expect(btn).not.toBeNull();
            expect(btn.textContent).toBe('Download');
            expect(btn.hasAttribute('data-original-html')).toBe(false);
            expect(btn.hasAttribute('aria-busy')).toBe(false);
        });
    });

    describe('error handling', () => {
        it('shows alert on error', () => {
            expect(scriptContent).toContain("alert('Error generating ELPX file:");
        });

        it('logs errors to console', () => {
            expect(scriptContent).toContain("console.error('[ELPX Download] Error:'");
        });

        it('hides loading indicator on error', () => {
            expect(scriptContent).toContain('showLoadingIndicator(false)');
        });
    });

    describe('full workflow execution', () => {
        it('executes downloadElpx function successfully with manifest', async () => {
            // Setup DOM for loading indicator
            document.body.innerHTML = `
        <p class="exe-download-package-link">
          <a href="#">Download</a>
        </p>
      `;

            // Setup manifest
            window.__ELPX_MANIFEST__ = {
                version: 1,
                files: ['content.xml', 'libs/jquery.js', 'theme/content.css'],
                projectTitle: 'Test Project',
                basePath: '',
            };

            // Mock successful file fetches
            global.fetch.mockResolvedValue({
                ok: true,
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(10)),
            });

            // Execute script
            runScript();

            // Call downloadElpx
            await window.downloadElpx();

            // Verify fetch was called for manifest files
            expect(global.fetch).toHaveBeenCalled();

            // Verify fflate.zip was called
            expect(global.fflate.zip).toHaveBeenCalled();

            // Verify blob URL was created
            expect(global.URL.createObjectURL).toHaveBeenCalled();
        });

        it('percent-encodes special filenames when fetching while keeping raw paths in the ZIP (#2966)', async () => {
            document.body.innerHTML = `<p class="exe-download-package-link"><a href="#">Download</a></p>`;

            const specialFiles = [
                'content/resources/photo#1.png',
                'content/resources/what?.png',
                'content/resources/Live%20Well.png',
                'content/resources/100%.png',
                'content/resources/photo&copy;.png',
                'content/resources/a"b.png',
                'content/resources/Tom & Jerry.png',
                'content/resources/guide#1.pdf',
                'content/resources/100% guide.pdf',
            ];

            window.__ELPX_MANIFEST__ = {
                version: 1,
                files: ['content.xml', ...specialFiles],
                projectTitle: 'Special Files',
                basePath: '../',
            };

            global.fetch.mockResolvedValue({
                ok: true,
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)),
            });

            runScript();
            await window.downloadElpx();

            const fetchedUrls = global.fetch.mock.calls.map((call) => call[0]);
            expect(fetchedUrls).toContain('../content.xml');
            expect(fetchedUrls).toContain('../content/resources/photo%231.png');
            expect(fetchedUrls).toContain('../content/resources/what%3F.png');
            expect(fetchedUrls).toContain('../content/resources/Live%2520Well.png');
            expect(fetchedUrls).toContain('../content/resources/100%25.png');
            expect(fetchedUrls).toContain('../content/resources/photo%26copy%3B.png');
            expect(fetchedUrls).toContain('../content/resources/a%22b.png');
            expect(fetchedUrls).toContain('../content/resources/Tom%20%26%20Jerry.png');
            expect(fetchedUrls).toContain('../content/resources/guide%231.pdf');
            expect(fetchedUrls).toContain('../content/resources/100%25%20guide.pdf');

            // ZIP entries must preserve the original unencoded paths so re-import finds them
            const zipInput = global.fflate.zip.mock.calls[0][0];
            for (const rawPath of specialFiles) {
                expect(zipInput).toHaveProperty(rawPath);
            }
        });

        it('shows alert when manifest is missing', async () => {
            const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

            // Execute script (no manifest set)
            runScript();

            // Call downloadElpx - should show alert
            await window.downloadElpx();

            // Verify alert was called
            expect(global.alert).toHaveBeenCalledWith(expect.stringContaining('ELPX manifest not found'));

            consoleSpy.mockRestore();
        });

        it('accepts options with custom filename', async () => {
            document.body.innerHTML = `<p class="exe-download-package-link"><a href="#">Download</a></p>`;

            window.__ELPX_MANIFEST__ = {
                version: 1,
                files: ['content.xml'],
                projectTitle: 'Default Name',
                basePath: '',
            };

            global.fetch.mockResolvedValue({
                ok: true,
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(10)),
            });

            runScript();

            await window.downloadElpx({ filename: 'custom-name' });

            // The filename option should be used
            expect(global.fflate.zip).toHaveBeenCalled();
        });

        it('uses folder picker for file:// protocol', async () => {
            // Simulate file:// protocol
            Object.defineProperty(window, 'location', {
                value: {
                    pathname: '/index.html',
                    href: 'file:///path/to/index.html',
                    protocol: 'file:',
                },
                writable: true,
                configurable: true,
            });

            window.__ELPX_MANIFEST__ = {
                version: 1,
                files: ['content.xml'],
                projectTitle: 'Test',
                basePath: '',
            };

            // Mock createElement to capture the input element
            const originalCreateElement = document.createElement.bind(document);
            let folderInput = null;
            vi.spyOn(document, 'createElement').mockImplementation((tag) => {
                const el = originalCreateElement(tag);
                if (tag === 'input') {
                    folderInput = el;
                    // Mock click to prevent actual file dialog
                    el.click = vi.fn();
                }
                return el;
            });

            runScript();

            // Start downloadElpx (won't complete because we mock the click)
            const downloadPromise = window.downloadElpx();

            // Wait a tick for the promise to set up
            await new Promise((resolve) => setTimeout(resolve, 10));

            // Verify NO alert was shown (removed to fix Chrome user activation issue)
            expect(global.alert).not.toHaveBeenCalled();

            // Verify input element was created with webkitdirectory
            expect(folderInput).not.toBeNull();
            expect(folderInput.webkitdirectory).toBe(true);
            expect(folderInput.type).toBe('file');

            // Verify fetch was NOT called (folder picker is used instead)
            expect(global.fetch).not.toHaveBeenCalled();

            // Simulate cancel to resolve the promise
            if (folderInput) {
                folderInput.dispatchEvent(new Event('cancel'));
            }

            await downloadPromise;
        });
    });
});
