/**
 * Shared ELP/ELPX import policy — the single source of truth for how much a
 * given runtime is allowed to decompress, and for the desktop-compatibility
 * check used by the ELPX export warning.
 *
 * Why this module exists
 * ----------------------
 * `fflate.unzipSync` returns every entry fully decompressed in memory, so a
 * tiny upload can expand to tens of GB and OOM a shared server (a "ZIP bomb").
 * The importer therefore refuses oversized entries BEFORE they are inflated,
 * using three independent caps (per-entry, cumulative, entry-count).
 *
 * Those caps must be conservative for hosted web, server, CLI, static PWA and
 * embedded runtimes, which share memory with many users. The Electron desktop
 * application, however, runs on the user's own machine and legitimately needs
 * to open projects containing a single large media asset (e.g. a ~360 MB
 * lecture video) that the conservative per-entry cap would reject. See #2193.
 *
 * The fix is NOT to relax the shared defaults. Instead this module exposes two
 * explicit, validated policies and a runtime selector. The core importer stays
 * environment-agnostic: it merely receives validated limits. The desktop
 * per-entry threshold is ALSO the source of truth for the export-side warning,
 * so the editor never silently produces an ELPX the desktop app cannot reopen.
 *
 * NOTE (documented limitation, intentional): the desktop path still uses the
 * synchronous in-memory `unzipSync`. The desktop caps below bound that memory
 * use; they are not a claim that synchronous extraction is safe for
 * arbitrarily large archives. Streaming/lazy extraction remains future work.
 */

const MiB = 1024 * 1024;

/**
 * Decompression safety limits (ZIP-bomb / resource-exhaustion protection).
 * The first three caps are enforced against the sizes declared in the ZIP
 * central directory before any entry is inflated, and the last one against the
 * text of each document before it is parsed.
 */
export interface ZipDecompressionLimits {
    /** Maximum total uncompressed bytes across all entries. */
    maxTotalBytes: number;
    /** Maximum uncompressed bytes for any single entry. */
    maxEntryBytes: number;
    /** Maximum number of entries in the archive. */
    maxEntries: number;
    /** Maximum number of tags and attributes in a document of the archive. */
    maxNodes: number;
}

/**
 * Conservative limits applied to hosted web, server, CLI, static PWA and
 * embedded imports. These are the historical defaults and MUST stay
 * conservative — every non-desktop runtime shares memory with other users.
 */
export const CONSERVATIVE_ZIP_LIMITS: ZipDecompressionLimits = {
    maxTotalBytes: 500 * MiB, // 500 MiB cumulative
    maxEntryBytes: 200 * MiB, // 200 MiB per entry
    maxEntries: 10000, // entry-count cap
    maxNodes: 500_000, // the largest real project within the caps above has 235,000
};

/**
 * Backwards-compatible alias. Historically the importer's default limits lived
 * in `ElpxImporter.ts` as `DEFAULT_ZIP_LIMITS`; that symbol now points here so
 * there is a single definition. Every runtime that does not explicitly opt into
 * the desktop policy uses these conservative defaults.
 */
export const DEFAULT_ZIP_LIMITS: ZipDecompressionLimits = CONSERVATIVE_ZIP_LIMITS;

/**
 * Explicit policy for the Electron desktop application. The per-entry cap is
 * raised to 1 GiB so a single large media asset (the #2193 failure was a
 * ~360 MB MP4) can be opened, and the cumulative cap to 2 GiB. The entry-count
 * cap is deliberately left at the conservative value. These bounds keep the
 * synchronous in-memory extraction path from being effectively unlimited.
 */
export const DESKTOP_ZIP_LIMITS: ZipDecompressionLimits = {
    maxTotalBytes: 2048 * MiB, // 2 GiB cumulative
    maxEntryBytes: 1024 * MiB, // 1 GiB per entry
    maxEntries: 10000, // entry-count cap (same as conservative)
    maxNodes: 3_000_000, // the largest real project within the caps above has 1,110,000
};

/**
 * Per-entry size above which the desktop application asks the user to confirm a
 * large import. It is the conservative per-entry cap: anything a non-desktop
 * runtime would reject triggers a confirmation on desktop (up to the desktop
 * hard limit), so a large import is never silently retried with weaker
 * protections.
 */
export const DESKTOP_CONFIRM_ENTRY_BYTES: number = CONSERVATIVE_ZIP_LIMITS.maxEntryBytes;

/** Runtimes that select an import policy. Everything that is not the Electron
 * desktop app ("hosted") shares the conservative policy. */
export type ImportRuntime = 'desktop' | 'hosted';

/** Select the decompression limits for a runtime. */
export function getZipLimitsForRuntime(runtime: ImportRuntime): ZipDecompressionLimits {
    return runtime === 'desktop' ? DESKTOP_ZIP_LIMITS : CONSERVATIVE_ZIP_LIMITS;
}

/**
 * Validate a fully-specified limits object at one boundary. Rejects values that
 * would disable or corrupt the ZIP-bomb protection: non-finite, non-positive,
 * non-integer counts, and inconsistent caps (an entry cap larger than the
 * total cap can never be reached). Returns the same object when valid so it can
 * be used inline.
 */
export function validateZipLimits(limits: ZipDecompressionLimits): ZipDecompressionLimits {
    const { maxTotalBytes, maxEntryBytes, maxEntries, maxNodes } = limits ?? ({} as ZipDecompressionLimits);

    const isPositiveFinite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

    if (!isPositiveFinite(maxTotalBytes)) {
        throw new TypeError(`Invalid maxTotalBytes: expected a positive finite number, got ${String(maxTotalBytes)}.`);
    }
    if (!isPositiveFinite(maxEntryBytes)) {
        throw new TypeError(`Invalid maxEntryBytes: expected a positive finite number, got ${String(maxEntryBytes)}.`);
    }
    if (!isPositiveFinite(maxEntries) || !Number.isInteger(maxEntries)) {
        throw new TypeError(`Invalid maxEntries: expected a positive integer, got ${String(maxEntries)}.`);
    }
    if (!isPositiveFinite(maxNodes) || !Number.isInteger(maxNodes)) {
        throw new TypeError(`Invalid maxNodes: expected a positive integer, got ${String(maxNodes)}.`);
    }
    if (maxEntryBytes > maxTotalBytes) {
        throw new RangeError(
            `Invalid limits: maxEntryBytes (${maxEntryBytes}) cannot exceed maxTotalBytes (${maxTotalBytes}).`,
        );
    }

    return limits;
}

/**
 * What the parser takes as space between names, with the line breaks that it normalizes first.
 * Not `\s`: two of its characters can be part of a name.
 */
const SPACE = String.raw`\0-\x20\x80\x85\u2028\u2029`;
const NAME = `[^${SPACE}<>"'=]+`;

/** A tag, or an attribute with its value, and the text after the tag. Or a quote that starts no value. */
const HTML_NODE = `(?:<${NAME}|${NAME}(?:[${SPACE}]*=[${SPACE}]*(?:"[^<"]*"|'[^<']*'))?)(?:[${SPACE}]*/?>[^<]*)?|["']`;

/** The same, or a whole comment, instruction, CDATA section, end tag or doctype that only names a file. */
const XML_NODE = String.raw`(?:<!--[^]*?(?:-->|$)|<\?[^]*?(?:\?>|$)|<!\[CDATA\[[^]*?(?:\]\]>|$)|</[^>]*>?|<!DOCTYPE[^<>"'[]*(?:(?:"[^<>"]*"|'[^<>']*')\s*){0,2}(?:\[\s*]\s*)?>)[^<]*|${HTML_NODE}`;

/** Elements that count more the longer a page is, because the parser looks for their end in all the rest. */
const RAW_TEXT = /^<(?:script|style|textarea|title)\b/i;

/** A page, a block or an activity, which count more because a project keeps much more for each than for a tag. */
const PART = /^<ode(?:NavStructure|PagStructure|Component)\b/;
export const PART_WEIGHT = 25;

/**
 * Whether the parser would build more than `limit` nodes from a text. It may count too many but
 * never too few, also when the text is not well formed: after a quote that starts no value, or in
 * a doctype that does more than name a file, it is no longer known what is inside a value or a
 * comment, so every word counts. Ten entities count as one node.
 */
export function exceedsNodeLimit(text: string, mimeType: 'text/xml' | 'text/html', limit: number): boolean {
    return countNodes(text, mimeType, limit) > limit;
}

/** The count of {@link exceedsNodeLimit}, which stops above the limit. */
export function countNodes(text: string, mimeType: 'text/xml' | 'text/html', limit: number): number {
    const html = mimeType === 'text/html';
    let nodes = new RegExp(html ? HTML_NODE : XML_NODE, 'g');
    let match: RegExpExecArray | null;
    let entities = 0;
    for (let at = text.indexOf('&'); at >= 0; at = text.indexOf('&', at + 1)) entities++;
    let count = Math.floor(entities / 10);
    while (count <= limit && (match = nodes.exec(text))) {
        count += html && RAW_TEXT.test(match[0]) ? 1 + Math.floor(text.length / 10_000) : 1;
        if (PART.test(match[0])) count += PART_WEIGHT - 1;
        if (match[0] === '"' || match[0] === "'" || (!html && match[0] === '<!DOCTYPE')) {
            const { lastIndex } = nodes;
            nodes = new RegExp(`<?${NAME}`, 'g');
            nodes.lastIndex = lastIndex;
        }
    }
    return count;
}

/** The name of the first tag of a document, without building its tree. */
export function firstTagName(xml: string): string | undefined {
    for (const [match] of xml.matchAll(new RegExp(XML_NODE, 'g'))) {
        const name = /^<([^?!/>\s][^/>\s]*)/.exec(match);
        if (name) return name[1];
    }
    return undefined;
}

/** Real documents have up to three namespaces inside each other, and five tags that cannot be read. */
const MAX_SLOW_MARKUP = 100;

/** Problems of a document that are reported. A project can have millions of them, and each is a line in the log. */
const MAX_REPORTS = 100;

/**
 * Make an `@xmldom/xmldom` parser refuse two things whose time grows with the square of their number:
 * namespaces declared inside each other, because it goes through all of them for every name, and
 * tags that it cannot read, because it goes back and reads them as text. This is done in the object
 * that builds its tree because only the parser knows what is a tag in a page.
 */
export function limitParser<T>(parser: T): T {
    interface TreeBuilder {
        reportError(level: string, message: string): void;
        fatalError(message: string): never;
    }
    const target = parser as { domHandler: new (...args: unknown[]) => TreeBuilder };
    target.domHandler = class extends target.domHandler {
        private namespaces = 0;
        private unread = 0;
        private reports = 0;

        startPrefixMapping(): void {
            if (++this.namespaces > MAX_SLOW_MARKUP) this.fatalError('Too many nested namespaces');
        }

        endPrefixMapping(): void {
            this.namespaces--;
        }

        reportError(level: string, message: string): void {
            // A `<` here is a tag in a value without quotes, which is read again if the outer tag fails
            if (/<|^element parse error/.test(message) && ++this.unread > MAX_SLOW_MARKUP) {
                this.fatalError('Too many tags that cannot be read');
            }
            if (++this.reports <= MAX_REPORTS || level === 'fatalError') super.reportError(level, message);
        }
    };
    return parser;
}

/** The kind of limit a {@link ZipLimitError} refers to. */
export type ZipLimitKind = 'entry-size' | 'total-size' | 'entry-count' | 'node-count';

/**
 * Structured description of a limit violation so UI code can render an
 * actionable, translated message without parsing the human-readable string.
 */
export interface ZipLimitDetails {
    kind: ZipLimitKind;
    archiveLabel: string;
    entryName?: string;
    actualValue: number;
    limitValue: number;
}

/**
 * Thrown when a ZIP archive, or its document, is over the configured limits,
 * before the entry is inflated or the tree of the document is built.
 * Carries {@link ZipLimitDetails} so callers can build actionable messages.
 */
export class ZipLimitError extends Error {
    readonly details: ZipLimitDetails;

    constructor(message: string, details: ZipLimitDetails) {
        super(message);
        this.name = 'ZipLimitError';
        this.details = details;
        // Preserve prototype chain across the TS/bundle boundary.
        Object.setPrototypeOf(this, ZipLimitError.prototype);
    }
}

/** Build the canonical per-entry-size error (message kept stable for tests). */
export function entrySizeError(label: string, entryName: string, actual: number, limit: number): ZipLimitError {
    return new ZipLimitError(
        `Entry '${entryName}' in ${label} is too large when decompressed (${actual} bytes > ${limit} byte limit).`,
        { kind: 'entry-size', archiveLabel: label, entryName, actualValue: actual, limitValue: limit },
    );
}

/** Build the canonical cumulative-size error (message kept stable for tests). */
export function totalSizeError(label: string, actual: number, limit: number): ZipLimitError {
    return new ZipLimitError(
        `${label} exceeds the maximum total decompressed size (${actual} bytes > ${limit} byte limit).`,
        { kind: 'total-size', archiveLabel: label, actualValue: actual, limitValue: limit },
    );
}

/** Build the canonical entry-count error (message kept stable for tests). */
export function entryCountError(label: string, actual: number, limit: number): ZipLimitError {
    return new ZipLimitError(`${label} exceeds the maximum allowed number of entries (${limit}).`, {
        kind: 'entry-count',
        archiveLabel: label,
        actualValue: actual,
        limitValue: limit,
    });
}

/** Build the canonical node-count {@link ZipLimitError}. */
export function nodeCountError(label: string, limit: number): ZipLimitError {
    return new ZipLimitError(`${label} exceeds the maximum allowed number of tags and attributes (${limit}).`, {
        kind: 'node-count',
        archiveLabel: label,
        actualValue: limit + 1,
        limitValue: limit,
    });
}

/** Throw the canonical node-count error when a text {@link exceedsNodeLimit}. */
export function assertWithinNodeLimit(
    label: string,
    text: string,
    mimeType: 'text/xml' | 'text/html',
    limit: number = DEFAULT_ZIP_LIMITS.maxNodes,
): void {
    if (exceedsNodeLimit(text, mimeType, limit)) throw nodeCountError(label, limit);
}

/** A single archive entry's declared metadata (name + uncompressed size). */
export interface ArchiveEntryInfo {
    name: string;
    size: number;
}

/**
 * Result of inspecting a ZIP archive's central directory WITHOUT inflating any
 * entry. Produced by `inspectZipArchive` (see ElpxImporter.ts).
 */
export interface ArchiveInspection {
    entries: ArchiveEntryInfo[];
    totalBytes: number;
    entryCount: number;
    largestEntry: ArchiveEntryInfo | null;
}

/**
 * Assert that a pre-computed archive inspection fits within the given limits,
 * throwing a structured {@link ZipLimitError} otherwise. Used as a preflight so
 * an oversized archive is rejected before any inflation or project mutation.
 * Comparisons use `>` so a value exactly equal to a limit is accepted.
 */
export function assertInspectionWithinLimits(
    inspection: ArchiveInspection,
    limits: ZipDecompressionLimits,
    label: string,
): void {
    validateZipLimits(limits);

    if (inspection.entryCount > limits.maxEntries) {
        throw entryCountError(label, inspection.entryCount, limits.maxEntries);
    }
    if (inspection.largestEntry && inspection.largestEntry.size > limits.maxEntryBytes) {
        throw entrySizeError(label, inspection.largestEntry.name, inspection.largestEntry.size, limits.maxEntryBytes);
    }
    if (inspection.totalBytes > limits.maxTotalBytes) {
        throw totalSizeError(label, inspection.totalBytes, limits.maxTotalBytes);
    }
}

/** Thrown when the user cancels a controlled large-file desktop import. Distinct
 * from {@link ZipLimitError} so callers can silently leave the project
 * unchanged instead of showing an error. */
export class ImportCancelledError extends Error {
    constructor(message = 'Import cancelled by user') {
        super(message);
        this.name = 'ImportCancelledError';
        Object.setPrototypeOf(this, ImportCancelledError.prototype);
    }
}

/** An asset considered for desktop-export compatibility (name + byte size). */
export interface ExportAssetInfo {
    name: string;
    size: number;
}

/** Result of {@link getDesktopExportCompatibility}. */
export interface DesktopExportCompatibility {
    /** True when the export can be reopened by the desktop application. */
    compatible: boolean;
    /** Cumulative size of all assets considered. */
    totalBytes: number;
    /** Desktop per-entry limit used for the check. */
    entryLimit: number;
    /** Desktop cumulative limit used for the check. */
    totalLimit: number;
    /** The largest asset overall (may still be compatible), or null when empty. */
    largestAsset: ExportAssetInfo | null;
    /** The largest asset exceeding the desktop per-entry limit, or null. */
    oversizedAsset: ExportAssetInfo | null;
    /** True when the cumulative size exceeds the desktop total limit. */
    exceedsTotal: boolean;
}

/**
 * Determine whether an ELPX built from these assets could be reopened by the
 * desktop application, using the desktop policy as the single source of truth.
 * An export is incompatible when any asset exceeds the desktop per-entry limit
 * or the cumulative size exceeds the desktop total limit. Assets exactly at a
 * limit are compatible (`>` comparison).
 */
export function getDesktopExportCompatibility(
    assets: ExportAssetInfo[],
    limits: ZipDecompressionLimits = DESKTOP_ZIP_LIMITS,
): DesktopExportCompatibility {
    let totalBytes = 0;
    let largestAsset: ExportAssetInfo | null = null;
    let oversizedAsset: ExportAssetInfo | null = null;

    for (const asset of assets) {
        const size = Number.isFinite(asset.size) && asset.size > 0 ? asset.size : 0;
        totalBytes += size;
        if (largestAsset === null || size > largestAsset.size) {
            largestAsset = { name: asset.name, size };
        }
        if (size > limits.maxEntryBytes && (oversizedAsset === null || size > oversizedAsset.size)) {
            oversizedAsset = { name: asset.name, size };
        }
    }

    const exceedsTotal = totalBytes > limits.maxTotalBytes;

    return {
        compatible: oversizedAsset === null && !exceedsTotal,
        totalBytes,
        entryLimit: limits.maxEntryBytes,
        totalLimit: limits.maxTotalBytes,
        largestAsset,
        oversizedAsset,
        exceedsTotal,
    };
}

/**
 * Format a byte count as a short human-readable string (1024-based, one
 * decimal place). Used by import/export messages so both surfaces render sizes
 * identically. Kept dependency-free so it works in the bundle and in tests.
 */
export function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) {
        return '0 B';
    }
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
        value /= 1024;
        unitIndex += 1;
    }
    if (unitIndex === 0) {
        return `${value} B`;
    }
    return `${value.toFixed(1)} ${units[unitIndex]}`;
}
