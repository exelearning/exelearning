/**
 * FileSystemAssetHandler
 *
 * Server-side implementation of AssetHandler that stores assets to the filesystem.
 * Used by CLI commands to extract assets during ELP import.
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import { existsSync, mkdirSync } from 'fs';
import type { AssetHandler, AssetMetadata, AssetProgressCallback } from './interfaces';
import { type AssetPathMatch, AssetPathReader, replaceReferences, writeAssetPath } from '../export/utils/urlPath';

/**
 * Directories within an ELP that contain project assets
 * Can be top-level (resources/, images/) or nested (content/resources/)
 */
const ASSET_DIRECTORIES = ['resources', 'images', 'media', 'files', 'attachments'];

/**
 * Theme directory in ELP/ELPX files
 */
const THEME_DIRECTORY = 'theme';

/**
 * Media file extensions that should be treated as assets
 * Used to detect root-level assets in legacy ELP files
 */
const MEDIA_EXTENSIONS = [
    '.jpg',
    '.jpeg',
    '.png',
    '.gif',
    '.svg',
    '.webp',
    '.ico',
    '.bmp',
    '.mp3',
    '.wav',
    '.ogg',
    '.mp4',
    '.webm',
    '.ogv',
    '.avi',
    '.pdf',
    '.doc',
    '.docx',
    '.xls',
    '.xlsx',
    '.ppt',
    '.pptx',
    '.zip',
    '.swf',
    '.flv',
];

/**
 * System files that should not be treated as assets even if at root level
 */
const SYSTEM_FILES = ['content.xml', 'contentv3.xml', 'content.data', 'content.xsd', 'imsmanifest.xml'];

/**
 * Check if a path contains an asset directory
 * Supports both top-level (resources/file.jpg), nested (content/resources/id/file.jpg),
 * and root-level media files (legacy ELP format)
 */
function isAssetPath(zipPath: string): {
    isAsset: boolean;
    assetDir: string;
    relativePath: string;
    isRootLevel: boolean;
} {
    const pathParts = zipPath.split('/');

    // Skip directories
    if (zipPath.endsWith('/')) {
        return { isAsset: false, assetDir: '', relativePath: '', isRootLevel: false };
    }

    // Check for nested asset paths like content/resources/
    if (pathParts[0] === 'content' && pathParts.length > 2) {
        const contentSubdir = pathParts[1].toLowerCase();
        if (ASSET_DIRECTORIES.includes(contentSubdir)) {
            // Keep full path after 'content/' (e.g., resources/id/file.jpg)
            return {
                isAsset: true,
                assetDir: 'content',
                relativePath: pathParts.slice(1).join('/'),
                isRootLevel: false,
            };
        }
    }

    // Check for top-level asset directories
    if (pathParts.length > 1) {
        const topLevel = pathParts[0].toLowerCase();
        if (ASSET_DIRECTORIES.includes(topLevel)) {
            return {
                isAsset: true,
                assetDir: pathParts[0],
                relativePath: pathParts.join('/'),
                isRootLevel: false,
            };
        }
    }

    // Check for root-level media files (legacy ELP format)
    // These are files stored at the root but referenced as resources/filename in the XML
    if (pathParts.length === 1) {
        const filename = pathParts[0].toLowerCase();

        // Skip system files
        if (SYSTEM_FILES.includes(filename)) {
            return { isAsset: false, assetDir: '', relativePath: '', isRootLevel: false };
        }

        // Check if it's a media file by extension
        const ext = path.extname(filename);
        if (MEDIA_EXTENSIONS.includes(ext)) {
            // Store with just the filename - folder will be 'resources' from assetDir
            return {
                isAsset: true,
                assetDir: 'resources',
                relativePath: pathParts[0], // Just the filename, not resources/filename
                isRootLevel: true,
            };
        }
    }

    return { isAsset: false, assetDir: '', relativePath: '', isRootLevel: false };
}

/**
 * Get MIME type from filename extension
 */
function getMimeType(filename: string): string {
    const ext = path.extname(filename).toLowerCase();
    const mimeTypes: Record<string, string> = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.webp': 'image/webp',
        '.ico': 'image/x-icon',
        '.bmp': 'image/bmp',
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav',
        '.ogg': 'audio/ogg',
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.ogv': 'video/ogg',
        '.avi': 'video/x-msvideo',
        '.pdf': 'application/pdf',
        '.doc': 'application/msword',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xls': 'application/vnd.ms-excel',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.ppt': 'application/vnd.ms-powerpoint',
        '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        '.zip': 'application/zip',
        '.rar': 'application/x-rar-compressed',
        '.7z': 'application/x-7z-compressed',
        '.json': 'application/json',
        '.xml': 'application/xml',
        '.html': 'text/html',
        '.htm': 'text/html',
        '.css': 'text/css',
        '.js': 'text/javascript',
        '.txt': 'text/plain',
        '.csv': 'text/csv',
        '.ttf': 'font/ttf',
        '.otf': 'font/otf',
        '.woff': 'font/woff',
        '.woff2': 'font/woff2',
        '.eot': 'application/vnd.ms-fontobject',
    };
    return mimeTypes[ext] || 'application/octet-stream';
}

/** Everything needed to find the files of a package */
interface PathReaders {
    /** Number of files when the readers were made */
    size: number;
    /** Asset IDs by path in the package, whole or without its first folders */
    paths: AssetPathReader<string>;
    /** Asset IDs by filename, whatever its folder */
    filenames: AssetPathReader<string>;
    ids: AssetPathReader<string>;
}

/** Readers of each asset map: an import converts many texts with the same one. */
const pathReaders = new WeakMap<Map<string, string>, PathReaders>();

/** Find the files of a package that some text names. */
function getPathReaders(assetMap: Map<string, string>): PathReaders {
    const known = pathReaders.get(assetMap);
    if (known?.size === assetMap.size) return known;

    const entries = [...assetMap];
    const inside = (folder: string) =>
        entries.filter(([key]) => key.startsWith(folder)).map(([key, id]) => [key.slice(folder.length), id] as const);
    const readers = {
        size: assetMap.size,
        // The map also has the bare name of each file, which other folders can repeat
        paths: new AssetPathReader([
            ...entries.filter(([key]) => key.includes('/')),
            ...inside('content/'),
            ...inside('content/resources/'),
            ...inside('resources/'),
            ...entries,
            // Released versions wrote "Unit 1/Unit 1 map.png" without its folder
            ...entries.map(
                ([key, id]) => [key.replace(/^(content\/resources\/)([^/"]+)\/\2(?=["'\s>]|$)/, '$1$2'), id] as const,
            ),
        ]),
        filenames: new AssetPathReader(entries.map(([key, id]) => [path.posix.basename(key), id] as const)),
        ids: new AssetPathReader(entries.map(([, id]) => [id, id] as const)),
    };
    pathReaders.set(assetMap, readers);
    return readers;
}

/** Read the file named after a folder of `length` characters, if there is a folder. */
function readAfter(reader: AssetPathReader<string>, text: string, length: number): AssetPathMatch<string> | null {
    const file = length > 0 ? reader.read(text.slice(length)) : null;
    return file && { ...file, length: length + file.length };
}

/**
 * Whether a path fills the attribute that it starts. Only the query or the fragment of the URL can follow it, up to
 * the quote that closes it: any other text belongs to the name of a file that is not in the package.
 */
function fillsAttribute(text: string, length: number): boolean {
    return /^(?:[?#]|\s*(?:["'\\]|$))/.test(text.slice(length));
}

/**
 * FileSystemAssetHandler class
 * Stores assets to the filesystem with UUID-based naming
 */
export class FileSystemAssetHandler implements AssetHandler {
    private extractPath: string;
    private assetIdMap: Map<string, string> = new Map();

    /**
     * Create a new FileSystemAssetHandler
     * @param extractPath - Base directory for asset storage
     */
    constructor(extractPath: string) {
        this.extractPath = extractPath;
    }

    /**
     * Store an asset to the filesystem
     * @param id - Asset identifier (UUID)
     * @param data - Asset binary data
     * @param metadata - Asset metadata
     * @returns Asset ID
     */
    async storeAsset(id: string, data: Uint8Array, metadata: AssetMetadata): Promise<string> {
        // Both folderPath and filename can originate from untrusted ZIP entry
        // names. Normalize backslashes (valid filename chars on POSIX) and
        // resolve against the extract root so any traversal attempt is caught
        // before any directory or file is written.
        const resolvedExtractPath = path.resolve(this.extractPath);
        const safeFolderPath = (metadata.folderPath ?? 'resources').replace(/\\/g, '/');
        const assetDir = path.resolve(resolvedExtractPath, safeFolderPath);

        if (assetDir !== resolvedExtractPath && !assetDir.startsWith(resolvedExtractPath + path.sep)) {
            throw new Error(`Security error: asset folderPath escapes extract directory: ${metadata.folderPath}`);
        }

        if (!existsSync(assetDir)) {
            mkdirSync(assetDir, { recursive: true });
        }

        const filename = metadata.filename.replace(/\\/g, '/');
        const filePath = path.resolve(assetDir, filename);

        if (!filePath.startsWith(assetDir + path.sep)) {
            throw new Error(`Security error: asset filename escapes asset directory: ${metadata.filename}`);
        }

        // Handle duplicate filenames by appending a number
        let finalPath = filePath;
        let counter = 1;
        const ext = path.extname(filename);
        const basename = path.basename(filename, ext);

        while (existsSync(finalPath)) {
            finalPath = path.join(assetDir, `${basename}_${counter}${ext}`);
            counter++;
        }

        await fs.writeFile(finalPath, Buffer.from(data));

        // Store mapping for later reference
        this.assetIdMap.set(id, finalPath);

        return id;
    }

    /**
     * Extract all assets from a ZIP object
     * Preserves the directory structure from the ELP/ELPX file (e.g., content/resources/id/file.jpg)
     * Also handles legacy ELP files where assets are at root level but referenced as resources/filename
     *
     * IMPORTANT: Uses filename-based IDs (not UUIDs) to match what FileSystemAssetProvider expects.
     * This ensures the export can find assets by the ID used in HTML content.
     *
     * @param zip - Extracted ZIP files object from fflate {path: Uint8Array}
     * @param onAssetProgress - Optional callback for reporting extraction progress
     * @returns Map of original path to asset ID
     */
    async extractAssetsFromZip(
        zip: Record<string, Uint8Array>,
        onAssetProgress?: AssetProgressCallback,
    ): Promise<Map<string, string>> {
        const assetMap = new Map<string, string>();

        // Filter to only asset entries first for accurate progress reporting
        const assetEntries: [string, Uint8Array][] = [];
        for (const [zipPath, content] of Object.entries(zip)) {
            const assetInfo = isAssetPath(zipPath);
            if (assetInfo.isAsset) {
                assetEntries.push([zipPath, content]);
            }
        }

        const totalAssets = assetEntries.length;
        let currentAsset = 0;

        for (const [zipPath, content] of assetEntries) {
            currentAsset++;

            const filename = path.basename(zipPath);

            // Report progress if callback provided
            if (onAssetProgress) {
                onAssetProgress(currentAsset, totalAssets, filename);
            }

            // Get asset info (already filtered, but need the paths)
            const assetInfo = isAssetPath(zipPath);
            const mimeType = getMimeType(filename);

            // Determine the folder path (directory structure to preserve)
            // e.g., for content/resources/20251009090601DKVACR/01.jpg -> content/resources/20251009090601DKVACR
            // ZIP entry names are always POSIX, so use path.posix: on Windows path.join
            // would yield backslashes and the ID regex below would strip nothing.
            const folderPath = path.posix.dirname(assetInfo.relativePath);
            const fullFolderPath =
                assetInfo.assetDir === 'content' ? path.posix.join('content', folderPath) : folderPath;

            // Use the same path-based ID FileSystemAssetProvider gives this file,
            // relative to content/resources/ (e.g. 20251009090601DKVACR/01.jpg).
            // The exporter looks asset:// references up by that ID and prefixes
            // content/resources/ itself, so keeping "resources/" here would
            // export the reference as content/resources/resources/... — a path
            // no file is written to.
            const idFolder = fullFolderPath === '.' ? '' : fullFolderPath.replace(/^content\/(resources(\/|$))?/, '');
            const assetId = idFolder ? `${idFolder}/${filename}` : filename;

            // Store the asset with the full folder structure
            await this.storeAsset(assetId, content, {
                filename,
                mimeType,
                folderPath: fullFolderPath,
                originalPath: zipPath,
            });

            // Map original path to asset ID
            assetMap.set(zipPath, assetId);

            // Also map the filename alone for simpler lookups
            if (!assetMap.has(filename)) {
                assetMap.set(filename, assetId);
            }

            // For root-level legacy assets, also map the resources/filename path
            // since legacy XML content references images as src="resources/filename.png"
            if (assetInfo.isRootLevel) {
                const resourcesPath = `resources/${filename}`;
                if (!assetMap.has(resourcesPath)) {
                    assetMap.set(resourcesPath, assetId);
                }
            }
        }

        return assetMap;
    }

    /**
     * Convert {{context_path}} references and direct resource paths to asset:// URLs
     * This creates URLs that the export system can resolve back to file paths
     * The IDs are paths with the original extension, so nothing is added to them
     * Handles both:
     * - Modern format: {{context_path}}/resources/image.png
     * - Legacy format: src="resources/image.png" (direct paths in HTML attributes)
     * @param html - HTML content with asset references
     * @param assetMap - Map of original paths to asset IDs
     * @returns HTML with asset:// URLs
     */
    convertContextPathToAssetRefs(html: string, assetMap: Map<string, string>): string {
        if (!html || typeof html !== 'string') return html;
        if (assetMap.size === 0) return html;

        const { paths, filenames, ids } = getPathReaders(assetMap);
        const toAssetUrl = (asset: AssetPathMatch<string>, text: string) =>
            `asset://${writeAssetPath(asset.value, text.slice(asset.length), ids)}`;

        // Modern format
        const contextPath = /((?:src|href|poster|data)=\\*["'])?\{\{context_path\}\}\//gi;
        const result = replaceReferences(html, contextPath, (text, [, attribute = '']) => {
            const asset = paths.read(text) ?? readAfter(filenames, text, text.startsWith('resources/') ? 10 : 0);
            if (!asset || (attribute && !fillsAttribute(text, asset.length))) return null;
            return { value: attribute + toAssetUrl(asset, text), length: asset.length };
        });

        // Legacy format: the path has to fill the quoted value, with nothing after it but the
        // query or the fragment of the URL
        return replaceReferences(result, /(["'])(?=resources\/)/g, (text, [, quote]) => {
            const folder = text.split(quote, 1)[0].lastIndexOf('/') + 1;
            const asset = paths.read(text) ?? readAfter(filenames, text, folder);
            if (!asset || ![quote, '?', '#'].includes(text[asset.length])) return null;
            return { value: quote + toAssetUrl(asset, text), length: asset.length };
        });
    }

    /**
     * Get the extraction path
     */
    getExtractPath(): string {
        return this.extractPath;
    }

    /**
     * Preload all assets (no-op for filesystem - assets are already on disk)
     */
    async preloadAllAssets(): Promise<void> {
        // No-op for filesystem implementation
    }

    /**
     * Clear all stored assets
     */
    async clear(): Promise<void> {
        // Clean up both possible asset directories
        const resourcesDir = path.join(this.extractPath, 'resources');
        const contentResourcesDir = path.join(this.extractPath, 'content', 'resources');
        const themeDir = path.join(this.extractPath, 'theme');

        if (existsSync(resourcesDir)) {
            await fs.rm(resourcesDir, { recursive: true, force: true });
        }
        if (existsSync(contentResourcesDir)) {
            await fs.rm(contentResourcesDir, { recursive: true, force: true });
        }
        if (existsSync(themeDir)) {
            await fs.rm(themeDir, { recursive: true, force: true });
        }
        this.assetIdMap.clear();
    }

    /**
     * Extract theme files from a ZIP object
     * Theme files are stored in the `theme/` directory in ELP/ELPX files.
     * This extracts them to the same `theme/` directory in the extraction path
     * so they can be used during export.
     *
     * @param zip - Extracted ZIP files object from fflate {path: Uint8Array}
     * @returns Theme info including name and whether it's downloadable
     */
    async extractThemeFromZip(zip: Record<string, Uint8Array>): Promise<{
        themeName: string | null;
        themeDir: string | null;
        downloadable: boolean;
    }> {
        const themeDir = path.resolve(this.extractPath, THEME_DIRECTORY);
        let themeName: string | null = null;
        let downloadable = false;
        let hasThemeFiles = false;

        for (const [zipPath, content] of Object.entries(zip)) {
            // Check if this is a theme file
            if (!zipPath.startsWith(`${THEME_DIRECTORY}/`) || zipPath.endsWith('/')) {
                continue;
            }

            hasThemeFiles = true;

            // Get relative path within theme directory. Normalize backslashes
            // and resolve against themeDir to block Zip Slip via crafted entries
            // such as `theme/../escape.txt`.
            const relativePath = zipPath.substring(THEME_DIRECTORY.length + 1);
            const safeRelativePath = relativePath.replace(/\\/g, '/');
            const fullPath = path.resolve(themeDir, safeRelativePath);

            if (!fullPath.startsWith(themeDir + path.sep)) {
                throw new Error(`Security error: theme entry escapes theme directory: ${zipPath}`);
            }

            // Create directory if needed
            const fileDir = path.dirname(fullPath);
            if (!existsSync(fileDir)) {
                mkdirSync(fileDir, { recursive: true });
            }

            // Write the file
            await fs.writeFile(fullPath, Buffer.from(content));

            // Parse config.xml to get theme info
            if (relativePath === 'config.xml') {
                try {
                    const configXml = new TextDecoder().decode(content);

                    // Extract theme name
                    const nameMatch = configXml.match(/<name>([^<]+)<\/name>/);
                    if (nameMatch) {
                        themeName = nameMatch[1].trim();
                    }

                    // Extract downloadable flag (informational/diagnostic only since
                    // issue #1893: styles embedded in an opened/imported .elpx are always
                    // available, so this value must NOT gate theme extraction or export).
                    const downloadableMatch = configXml.match(/<downloadable>(\d)<\/downloadable>/);
                    if (downloadableMatch) {
                        downloadable = downloadableMatch[1] === '1';
                    }
                } catch {
                    // Ignore config parsing errors, use defaults
                }
            }
        }

        return {
            themeName,
            themeDir: hasThemeFiles ? themeDir : null,
            downloadable,
        };
    }
}
