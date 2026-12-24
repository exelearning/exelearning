/**
 * Unified Import System - TypeScript Interfaces
 *
 * These interfaces provide a common abstraction layer for the import system,
 * enabling the same import code to work in both:
 * - Frontend (browser): Using IndexedDB for assets
 * - Backend (CLI): Using filesystem for assets
 */

import type { UnresolvedAssetRef } from './unresolvedAssetRefs';

/**
 * Progress phases during import
 */
export type ImportPhase = 'decompress' | 'assets' | 'structure' | 'precache';

/**
 * Progress information reported during import
 */
export interface ImportProgress {
    phase: ImportPhase;
    percent: number;
    message: string;
}

/**
 * Callback for reporting asset extraction progress
 * @param current - Current asset number being processed (1-indexed)
 * @param total - Total number of assets to process
 * @param filename - Name of the file currently being extracted
 */
export type AssetProgressCallback = (current: number, total: number, filename: string) => void;

/**
 * Asset metadata for storage
 */
export interface AssetMetadata {
    filename: string;
    mimeType: string;
    /** Folder path within the project (e.g., 'resources/', 'images/') */
    folderPath?: string;
    /** Original path from the ZIP file */
    originalPath?: string;
}

/**
 * Asset handler interface
 * Allows different implementations for browser (IndexedDB) and server (filesystem)
 */
export interface AssetHandler {
    /**
     * Store an asset and return its ID
     * @param id - Asset identifier (UUID)
     * @param data - Asset binary data
     * @param metadata - Asset metadata
     * @returns Asset ID (may be same as input or generated)
     */
    storeAsset(id: string, data: Uint8Array, metadata: AssetMetadata): Promise<string>;

    /**
     * Extract all assets from a ZIP object
     * @param zip - Extracted ZIP files object from fflate {path: Uint8Array}
     * @param onAssetProgress - Optional callback for reporting extraction progress
     * @returns Map of original path to asset ID
     */
    extractAssetsFromZip(
        zip: Record<string, Uint8Array>,
        onAssetProgress?: AssetProgressCallback,
    ): Promise<Map<string, string>>;

    /**
     * Convert {{context_path}} references to asset:// URLs
     * @param html - HTML content with {{context_path}} references
     * @param assetMap - Map of original paths to asset IDs
     * @returns HTML with asset:// URLs
     */
    convertContextPathToAssetRefs(html: string, assetMap: Map<string, string>): string;

    /**
     * Preload all assets for immediate rendering (optional)
     */
    preloadAllAssets?(): Promise<void>;

    /**
     * Clear all stored assets (optional)
     */
    clear?(): Promise<void>;

    /**
     * Extract embedded theme files from a ZIP object (optional)
     * Theme files are stored in the `theme/` directory in ELP/ELPX files.
     *
     * @param zip - Extracted ZIP files object from fflate {path: Uint8Array}
     * @returns Theme info including name, directory path, and whether it's downloadable
     */
    extractThemeFromZip?(zip: Record<string, Uint8Array>): Promise<{
        themeName: string | null;
        themeDir: string | null;
        downloadable: boolean;
    }>;
}

/**
 * Import options
 */
export interface ElpxImportOptions {
    /** If true, clears existing structure before import (default: true) */
    clearExisting?: boolean;
    /** Parent page ID to import under (null for root level) */
    parentId?: string | null;
    /** Progress callback */
    onProgress?: (progress: ImportProgress) => void;
    /** Hook run once the document has been read but before any mutation (e.g.
     * clearing the previous project's assets). Never runs on rejection or
     * cancellation, guaranteeing the current project is left unchanged. */
    beforeImport?: () => Promise<void> | void;
    /** Clear IndexedDB before import (for testing) */
    clearIndexedDB?: boolean;
}

/**
 * Import result statistics
 */
export interface ElpxImportResult {
    pages: number;
    blocks: number;
    components: number;
    assets: number;
    /** Theme name from imported project (if any) */
    theme?: string | null;
    /**
     * Cached ZIP contents from import.
     * Used to avoid re-unzipping the file for theme import.
     * Only populated in browser environment for performance optimization.
     */
    zipContents?: Record<string, Uint8Array>;
    /**
     * Activities that reference files the package does not contain (#2223).
     * Their references are preserved as-is; this is what lets the caller tell
     * the author which files are missing instead of showing a raw placeholder.
     */
    missingAssets?: UnresolvedAssetRef[];
    /**
     * Activities whose persisted jsonProperties could not be parsed (#2190).
     * Their raw payload is preserved verbatim in the document; this report is
     * what lets the caller warn the author instead of only logging to console.
     */
    malformedProperties?: MalformedPropertiesRef[];
    /**
     * Activities whose damaged jsonProperties were repaired on import (#2611),
     * so the caller can ask the author to check them.
     */
    repairedProperties?: MalformedPropertiesRef[];
}

/** An activity whose persisted jsonProperties could not be parsed (#2190). */
export interface MalformedPropertiesRef {
    componentId: string;
    ideviceType: string;
}

/**
 * Logger interface for cross-environment logging
 */
export interface Logger {
    log(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
}

/**
 * Default logger implementation (no-op for tests, console for runtime)
 */
export const defaultLogger: Logger = {
    log: (...args) => {
        if (process.env.DEBUG === '1' || process.env.APP_DEBUG === '1') {
            console.log(...args);
        }
    },
    warn: (...args) => console.warn(...args),
    error: (...args) => console.error(...args),
};

/**
 * Block property defaults (from ODE_PAG_STRUCTURE_SYNC_PROPERTIES_CONFIG)
 */
export const BLOCK_PROPERTY_DEFAULTS = {
    visibility: 'true',
    teacherOnly: 'false',
    allowToggle: 'true',
    minimized: 'false',
    identifier: '',
    cssClass: '',
} as const;

/**
 * Component property defaults
 */
export const COMPONENT_PROPERTY_DEFAULTS = {
    visibility: 'true',
    teacherOnly: 'false',
    identifier: '',
    cssClass: '',
} as const;

/**
 * Page property defaults
 */
export const PAGE_PROPERTY_DEFAULTS = {
    visibility: 'true',
    highlight: 'false',
    hidePageTitle: 'false',
    editableInPage: 'false',
    titlePage: '',
    titleNode: '',
} as const;

/**
 * Legacy iDevice type name aliases
 * Maps old type names to new standardized names
 */
export const LEGACY_TYPE_ALIASES: Record<string, string> = {
    'download-package': 'download-source-file',
};

/**
 * Localized feedback button translations
 * Maps language codes to their translated "Show Feedback" text
 * Used by both LegacyXmlParser and legacy iDevice handlers
 */
export const FEEDBACK_TRANSLATIONS: Record<string, string> = {
    es: 'Mostrar retroalimentación',
    en: 'Show Feedback',
    ca: 'Mostra la retroalimentació',
    eu: 'Erakutsi feedbacka',
    gl: 'Mostrar retroalimentación',
    pt: 'Mostrar feedback',
    fr: 'Afficher le feedback',
    de: 'Feedback anzeigen',
    it: 'Mostra feedback',
    nl: 'Toon feedback',
    pl: 'Pokaż informację zwrotną',
    ru: 'Показать отзыв',
    zh: '显示反馈',
    ja: 'フィードバックを表示',
    ar: 'إظهار الملاحظات',
};

/**
 * Plain JS data structure for a page (before Yjs conversion)
 */
export interface PageData {
    id: string;
    pageId: string;
    pageName: string;
    title: string;
    parentId: string | null;
    order: number;
    createdAt: string;
    blocks: BlockData[];
    properties: Record<string, unknown>;
}

/**
 * Plain JS data structure for a block (before Yjs conversion)
 */
export interface BlockData {
    id: string;
    blockId: string;
    blockName: string;
    iconName: string;
    order: number;
    createdAt: string;
    components: ComponentData[];
    properties: Record<string, unknown>;
}

/**
 * Plain JS data structure for a component (before Yjs conversion)
 */
export interface ComponentData {
    id: string;
    ideviceId: string;
    ideviceType: string;
    type: string;
    order: number;
    createdAt: string;
    htmlView: string;
    properties: Record<string, unknown> | null;
    /**
     * Raw jsonProperties payload that could not be parsed, preserved verbatim
     * so the damaged activity's data survives the import (#2190). Mutually
     * exclusive with `properties`.
     */
    malformedProperties?: string;
    componentProps: Record<string, string>;
    structureProps: Record<string, unknown>;
}

/**
 * Metadata extracted from ODE properties
 */
export interface OdeMetadata {
    title: string;
    subtitle: string;
    author: string;
    language: string;
    description: string;
    license: string;
    theme: string;
    addPagination: boolean;
    addSearchBox: boolean;
    addExeLink: boolean;
    addAccessibilityToolbar: boolean;
    exportSource: boolean;
    extraHeadContent: string;
    footer: string;
    /** Enable MathJax for LaTeX rendering (default: false) */
    addMathJax: boolean;
    /** Global font family (default: 'default') */
    globalFont: string;
    /** Project-wide mark out of 10 an activity needs to be passed (default: 5) */
    passScore: number;
    /** Pass a SCORM page only when every activity reaches its own mark (default: false) */
    passScoreEveryActivity: boolean;
    /** Project screenshot/thumbnail as base64 data URL (optional) */
    screenshot?: string;
    /** Stable ODE identifier preserved from <odeResources><odeId> (optional) */
    odeIdentifier?: string;
    /** Stable ODE version identifier preserved from <odeResources><odeVersionId> (optional) */
    odeVersionId?: string;
    /** SCORM manifest identifier override preserved from <odeResources><scormIdentifier> (optional) */
    scormIdentifier?: string;
}
