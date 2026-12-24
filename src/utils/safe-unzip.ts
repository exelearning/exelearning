/**
 * Safe ZIP decompression utility — single source of truth for ZIP-bomb
 * (decompression-bomb) protection across every server-side `unzipSync` sink and
 * the ELP/ELPX importer, which also runs in the browser.
 *
 * Background: `fflate.unzipSync` returns every entry fully decompressed in
 * memory. DEFLATE reaches ratios near 1000:1 on repetitive data, so a tiny
 * upload (~50 KB) can declare/inflate to tens of GB and OOM the shared server.
 * The ELP/ELPX import, the file-manager extraction, theme/template upload
 * validation, and generic ZIP service share one bounded inflate path instead of
 * re-implementing (and forgetting) it.
 *
 * The `filter` callback receives each entry's sizes (as recorded in the ZIP
 * central directory) and runs BEFORE the entry is inflated, so we refuse
 * oversized/over-numerous archives without materialising the offending bytes.
 *
 * Those sizes are declared, not measured, so the caps count the one that fflate
 * obeys, which is the most it can return for the entry:
 * - a compressed entry is inflated into a buffer of exactly `originalSize`, so
 *   one that declares too little comes back truncated (corrupt), never larger;
 * - a stored entry is copied by `size`, and its `originalSize` is not used.
 * The spec pins both because the memory bound depends on them.
 */
import { unzipSync } from 'fflate';
import {
    DEFAULT_ZIP_LIMITS,
    entryCountError,
    entrySizeError,
    totalSizeError,
    type ZipDecompressionLimits,
} from '../shared/import/importPolicy';

// The limits and the error type come from the shared import policy so every
// server unzip sink and the ELP/ELPX importer report the same ZipLimitError
// (with structured `details`) against the same conservative caps.
export { DEFAULT_ZIP_LIMITS, ZipLimitError, type ZipDecompressionLimits } from '../shared/import/importPolicy';

/** Options for {@link safeUnzipSync}. */
export interface SafeUnzipOptions {
    /** Override any subset of the default decompression limits. */
    limits?: Partial<ZipDecompressionLimits>;
    /** Human-readable archive label used in error messages. */
    label?: string;
    /** Injectable fflate (defaults to the real module; used for testing/DI). */
    fflate?: { unzipSync: typeof unzipSync };
}

/**
 * Decompress a ZIP buffer with hard limits enforced BEFORE inflation, so a zip
 * bomb cannot OOM the process. Throws {@link ZipLimitError} when a per-entry,
 * cumulative, or entry-count cap would be exceeded.
 */
export function safeUnzipSync(buffer: Uint8Array, options: SafeUnzipOptions = {}): Record<string, Uint8Array> {
    const { maxTotalBytes, maxEntryBytes, maxEntries } = { ...DEFAULT_ZIP_LIMITS, ...options.limits };
    const label = options.label ?? 'archive';
    const fflate = options.fflate ?? { unzipSync };
    let cumulativeBytes = 0;
    let entryCount = 0;

    return fflate.unzipSync(buffer, {
        filter: file => {
            entryCount++;
            if (entryCount > maxEntries) {
                throw entryCountError(label, entryCount, maxEntries);
            }

            // The most fflate can return for this entry (see the module comment).
            const entrySize = file.compression ? file.originalSize : file.size;
            if (entrySize > maxEntryBytes) {
                throw entrySizeError(label, file.name, entrySize, maxEntryBytes);
            }

            cumulativeBytes += entrySize;
            if (cumulativeBytes > maxTotalBytes) {
                throw totalSizeError(label, cumulativeBytes, maxTotalBytes);
            }

            return true;
        },
    });
}
