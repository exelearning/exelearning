/**
 * AssetManager
 *
 * In-memory + Cache API asset management for eXeLearning.
 *
 * Key features:
 * - Assets referenced with asset:// URLs in HTML (not base64 or http://)
 * - Blobs stored in-memory (blobCache) + Cache API (persistent across reloads)
 * - Metadata synced via Yjs Y.Map
 * - Deduplication by SHA-256 hash
 * - Assets downloaded from server on project open, uploaded on save
 *
 * Architecture:
 *   Metadata: Yjs Y.Map (synced between clients)
 *       ↓
 *   Blobs: blobCache Map<assetId, Blob> (in-memory, fast)
 *       ↓
 *   Blobs: Cache API (persistent, survives page reload)
 *       ↓
 *   Display: blobURLCache Map<assetId, blob://>
 *
 * Cache API Persistence:
 * - putAsset() and putBlob() write to both memory and Cache API
 * - getBlob() checks memory first, then falls back to Cache API without
 *   repopulating blobCache by default
 * - deleteAsset() removes from both memory and Cache API
 * - cleanup() clears the entire project cache
 * - Per-project isolation via cache name: exe-assets-{projectId}
 *
 * Benefits:
 * - Assets survive page reload (before saving to server)
 * - No server traffic for local persistence
 * - Works offline
 *
 * Usage:
 *   const manager = new AssetManager(projectId);
 *   await manager.init();
 *   const assetUrl = await manager.insertImage(file);  // Returns "asset://uuid"
 *   const blobUrl = await manager.resolveAssetURL(assetUrl);  // Returns "blob://..."
 */

// Logger is defined globally by yjs-loader.js before this file loads

/**
 * A blob: URL as it appears inside a decoded string — either the whole value
 * ("blob:http://host/id") or embedded in markup (src="blob:http://host/id").
 * The scheme part accepts any origin scheme (http, https, app for Electron —
 * see #2186), and the class stops at the characters that delimit a URL in
 * those contexts, so the surrounding quotes are never part of the match. The
 * final character must not be sentence punctuation: a blob URL always ends in
 * an identifier character, so "see blob:…/abc123, then" must not capture the
 * comma (it would break the exact-string cache lookup and eat the comma).
 * Note: opaque-origin URLs ("blob:null/...") are not a target — they cannot
 * be recovered and never appear in stored content.
 */
const BLOB_URL_IN_TEXT = /blob:[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\\]*[^\s"'<>)\\.,;:!?]/g;

class AssetManager {
  // IndexedDB fallback constants (#1710) — used when Cache API is unavailable
  // (non-secure contexts such as HTTP on a non-loopback host). A single shared
  // DB holds blobs for every project; rows are scoped via the `projectId` index.
  static BLOB_IDB_NAME = 'exe-assets-idb';
  static BLOB_IDB_VERSION = 1;
  static BLOB_IDB_STORE = 'blobs';

  // Centralized, reusable asset-level metadata fields (single source of truth).
  // These are the values that must not be re-entered on each insertion and are
  // propagated to every place the asset is used. Per-instance, context-specific
  // values (alt text, accessibility title, caption heading/notes) are NOT here.
  static CENTRALIZED_METADATA_FIELDS = ['description', 'title', 'license', 'author', 'authorUrl', 'sourceUrl'];

  // iDevice types whose components are IGNORED by the asset-reference scanners.
  // A Resource Report snapshots an asset:// URL for EVERY project asset
  // (resources[].assetUrl), so counting it as a reference would mark every
  // asset as used: reference sorting, the File Manager usage labels and the
  // report's own "used in this project" filter would all become self-referential.
  static REFERENCE_SCAN_EXCLUDED_IDEVICE_TYPES = new Set(['resource-report']);

  /**
   * @param {string} projectId - Project UUID
   */
  constructor(projectId) {
    this.projectId = projectId;

    // In-memory blob storage (replaces IndexedDB)
    // Map: assetId -> Blob
    this.blobCache = new Map();

    // Cache of blob URLs: assetId -> blob:// URL
    this.blobURLCache = new Map();

    // Reverse cache: blob:// URL -> assetId
    this.reverseBlobCache = new Map();

    // Priority queue reference (set externally)
    this.priorityQueue = null;

    // WebSocket handler reference (set externally)
    this.wsHandler = null;

    // Yjs bridge reference (set externally) - source of truth for metadata
    this.yjsBridge = null;

    // Assets included in the latest successful local ELPX/folder save. These
    // remain uploaded=false because no server upload occurred, but they are no
    // longer unsaved from the user's point of view.
    this.locallySavedAssetIds = new Set();

    // Cache API persistence may be unavailable under custom schemes such as
    // app:// in Electron. Disable repeated attempts after the first hard failure
    // to avoid thousands of slow exceptions during large imports.
    this.cachePersistenceDisabled = false;

    // Server config for fallback fetch during export (set via setServerConfig)
    this._serverApiBaseUrl = null;
    this._serverToken = null;
  }

  /**
   * Store server API credentials so getBlobForExport() can fall back to
   * downloading individual assets when both memory and Cache API miss.
   * Called from YjsProjectBridge after init.
   * @param {string} apiBaseUrl - e.g. "https://online.exelearning.dev/api"
   * @param {string} token - Bearer JWT
   */
  setServerConfig(apiBaseUrl, token) {
    this._serverApiBaseUrl = apiBaseUrl;
    this._serverToken = token;
  }

  /**
   * Cache API only accepts HTTP(S) requests. In Electron app:// mode we use a
   * synthetic HTTPS URL so the same cache can still be used when supported.
   * @param {string} id
   * @returns {string}
   * @private
   */
  _getCacheRequestUrl(id) {
    const path = `/asset/${id}`;
    const protocol = window.location?.protocol || '';
    if (protocol === 'http:' || protocol === 'https:') {
      return path;
    }
    return `https://cache.exelearning.invalid${path}`;
  }

  /**
   * Disable Cache API persistence after an unrecoverable runtime failure.
   * @param {Error} error
   * @private
   */
  _disableCachePersistence(error) {
    if (this.cachePersistenceDisabled) {
      return;
    }
    this.cachePersistenceDisabled = true;
    console.warn('[AssetManager] Cache API persistence disabled:', error.message);
  }

  /**
   * Set the priority queue reference
   * @param {AssetPriorityQueue} queue
   */
  setPriorityQueue(queue) {
    this.priorityQueue = queue;
    Logger.log('[AssetManager] Priority queue attached');
  }

  /**
   * Set the WebSocket handler reference
   * @param {AssetWebSocketHandler} handler
   */
  setWebSocketHandler(handler) {
    this.wsHandler = handler;
    Logger.log('[AssetManager] WebSocket handler attached');
  }

  /**
   * Set the Yjs bridge reference for metadata storage
   * @param {YjsProjectBridge} bridge
   */
  setYjsBridge(bridge) {
    this.yjsBridge = bridge;
    Logger.log('[AssetManager] Yjs bridge attached');
  }

  /**
   * Announce locally available blobs to peers via WebSocket.
   * Safe no-op when collaboration handler is unavailable.
   * @param {string} reason - Debug context
   * @returns {Promise<void>}
   * @private
   */
  async _announceAssetAvailability(reason = 'asset update') {
    if (!this.wsHandler || typeof this.wsHandler.announceAssetAvailability !== 'function') {
      return;
    }

    try {
      await this.wsHandler.announceAssetAvailability();
    } catch (err) {
      console.warn(`[AssetManager] Failed to announce assets (${reason}):`, err);
    }
  }

  /**
   * Schedule asset availability announcement without blocking caller flow.
   * @param {string} reason - Debug context
   * @param {number} delayMs - Delay before announcement
   * @private
   */
  _scheduleAssetAvailabilityAnnouncement(reason = 'asset update', delayMs = 100) {
    setTimeout(() => {
      this._announceAssetAvailability(reason);
    }, delayMs);
  }

  // ===== Cache API Methods (persistent storage across page reloads) =====

  /**
   * Get Cache API cache name for this project
   * @returns {string}
   */
  getCacheName() {
    return `exe-assets-${this.projectId}`;
  }

  /**
   * Resolve Cache API storage in browser and test environments.
   * @returns {CacheStorage|null}
   * @private
   */
  _getCacheStorage() {
    if (typeof globalThis !== 'undefined' && globalThis.caches) {
      return globalThis.caches;
    }

    if (typeof window !== 'undefined' && window.caches) {
      return window.caches;
    }

    return null;
  }

  /**
   * Store blob in Cache API for persistence across page reloads.
   * Falls back to IndexedDB when the Cache API is unavailable — e.g. when
   * the app is served over HTTP on a non-loopback host, which the browser
   * treats as a non-secure context and forbids from using Cache API (#1710).
   * @param {string} id - Asset UUID
   * @param {Blob} blob - Asset blob
   * @private
   */
  async _putToCache(id, blob) {
    const cacheStorage = this._getCacheStorage();
    if (!cacheStorage || this.cachePersistenceDisabled) {
      await this._putToIdb(id, blob);
      return;
    }

    try {
      const cache = await cacheStorage.open(this.getCacheName());
      const response = new Response(blob, {
        headers: { 'Content-Type': blob.type || 'application/octet-stream' }
      });
      await cache.put(this._getCacheRequestUrl(id), response);
    } catch (e) {
      console.warn('[AssetManager] Cache API write failed:', e.message);

      const isQuotaExceeded = !!e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''));
      if (isQuotaExceeded) {
        // Browser Cache API storage is full. Surface a clear operator signal;
        // the IDB fallback below takes over as the persistence layer.
        console.warn('[AssetManager] Cache API storage full (QuotaExceededError) — falling back to IndexedDB:', id);
      }

      // For ANY Cache write failure (unsupported scheme, quota exceeded,
      // transient, or unknown), the blob is NOT yet persisted. The Cache API has
      // proven unreliable for this write, so disable it and route persistence to
      // IndexedDB. Disabling also makes _getFromCache read from IDB, keeping the
      // write and read paths consistent — otherwise the IDB-persisted blob would
      // be unreadable (still effectively lost).
      this._disableCachePersistence(e);

      // Fall back to IndexedDB and verify a persistent copy actually landed
      // there. _putToCache must never resolve as success without a confirmed
      // persistent write — otherwise its callers (putAsset/putBlob) evict the
      // only in-memory copy in their .then(), destroying the blob in every store
      // at once (#H7).
      await this._putToIdb(id, blob);
      const persisted = await this._getFromIdb(id);
      if (!persisted) {
        // Neither Cache API nor IndexedDB hold the blob. Re-throw so the
        // caller's .catch() keeps the blob in memory instead of evicting it.
        throw e;
      }
    }
  }

  /**
   * Get blob from Cache API, or IndexedDB fallback when Cache API is
   * unavailable (#1710).
   * @param {string} id - Asset UUID
   * @returns {Promise<Blob|null>}
   * @private
   */
  async _getFromCache(id) {
    const cacheStorage = this._getCacheStorage();
    if (!cacheStorage || this.cachePersistenceDisabled) {
      return this._getFromIdb(id);
    }

    try {
      const cache = await cacheStorage.open(this.getCacheName());
      const response = await cache.match(this._getCacheRequestUrl(id));
      if (response) {
        return await response.blob();
      }
    } catch (e) {
      console.warn('[AssetManager] Cache API read failed:', e.message);
      if (/unsupported|scheme|Failed to execute/i.test(e.message || '')) {
        this._disableCachePersistence(e);
        return this._getFromIdb(id);
      }
    }
    return null;
  }

  /**
   * Delete blob from Cache API (and from IndexedDB fallback when that is
   * the active persistence layer).
   * @param {string} id - Asset UUID
   * @private
   */
  async _deleteFromCache(id) {
    const cacheStorage = this._getCacheStorage();
    if (!cacheStorage || this.cachePersistenceDisabled) {
      await this._deleteFromIdb(id);
      return;
    }

    try {
      const cache = await cacheStorage.open(this.getCacheName());
      await cache.delete(this._getCacheRequestUrl(id));
    } catch (e) {
      // Ignore delete errors
    }
  }

  /**
   * Clear entire cache for this project.
   * Called on project close or after successful save.
   */
  async clearCache() {
    const cacheStorage = this._getCacheStorage();
    if (!cacheStorage || this.cachePersistenceDisabled) {
      await this._clearProjectIdb();
      return;
    }

    try {
      await cacheStorage.delete(this.getCacheName());
      Logger.log('[AssetManager] Cache cleared');
    } catch (e) {
      console.warn('[AssetManager] Cache clear failed:', e.message);
    }
  }

  // ===== IndexedDB fallback (non-secure contexts, #1710) =====
  //
  // Cache API is only available in secure contexts. When eXeLearning is
  // served over HTTP on a non-loopback origin (e.g. http://<LAN-IP>:8082),
  // the browser refuses to open any cache. Without a persistent fallback,
  // asset blobs are lost between "put" and "save" — SaveManager ends up
  // posting an empty multipart upload-session batch, the server replies
  // "No files provided" (400), and a later /assets/by-client-id/... lookup
  // returns 404.
  //
  // IndexedDB has no secure-context restriction, so we mirror the four
  // Cache API primitives here. This fallback activates only when Cache API
  // is unavailable — in secure contexts none of these methods is touched.
  //
  // Storage shape:
  //   DB:    exe-assets-idb
  //   Store: blobs (keyPath "key" = `${projectId}:${assetId}`)
  //   Index: projectId (for per-project scans and clear)

  /**
   * Open (and lazily initialize) the IndexedDB database used as Cache API
   * fallback. Memoized per AssetManager instance. Returns null if IndexedDB
   * is itself unavailable (very old browser, privacy mode rejecting IDB).
   * @returns {Promise<IDBDatabase|null>}
   * @private
   */
  _openBlobIdb() {
    if (this._blobIdbPromise) return this._blobIdbPromise;

    const idb = (typeof globalThis !== 'undefined' && globalThis.indexedDB)
      || (typeof window !== 'undefined' && window.indexedDB)
      || null;
    if (!idb) {
      this._blobIdbPromise = Promise.resolve(null);
      return this._blobIdbPromise;
    }

    this._blobIdbPromise = new Promise((resolve) => {
      let request;
      try {
        request = idb.open(AssetManager.BLOB_IDB_NAME, AssetManager.BLOB_IDB_VERSION);
      } catch (e) {
        console.warn('[AssetManager] IndexedDB open threw:', e.message);
        resolve(null);
        return;
      }

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(AssetManager.BLOB_IDB_STORE)) {
          const store = db.createObjectStore(AssetManager.BLOB_IDB_STORE, { keyPath: 'key' });
          store.createIndex('projectId', 'projectId', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        console.warn('[AssetManager] IndexedDB open failed:', request.error?.message || 'unknown');
        resolve(null);
      };
    });
    return this._blobIdbPromise;
  }

  /**
   * Build compound primary key. Per-project prefix keeps clearProjectIdb
   * scoped without walking the entire store.
   * @param {string} assetId
   * @returns {string}
   * @private
   */
  _buildIdbKey(assetId) {
    return `${this.projectId}:${assetId}`;
  }

  /**
   * Store blob in IndexedDB fallback.
   * @param {string} id - Asset UUID
   * @param {Blob} blob - Asset blob
   * @returns {Promise<void>}
   * @private
   */
  async _putToIdb(id, blob) {
    const db = await this._openBlobIdb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction([AssetManager.BLOB_IDB_STORE], 'readwrite');
        const store = tx.objectStore(AssetManager.BLOB_IDB_STORE);
        const request = store.put({
          key: this._buildIdbKey(id),
          projectId: this.projectId,
          assetId: id,
          blob,
        });
        request.onsuccess = () => resolve();
        request.onerror = () => {
          console.warn('[AssetManager] IndexedDB put failed:', request.error?.message || 'unknown');
          resolve();
        };
      } catch (e) {
        console.warn('[AssetManager] IndexedDB put threw:', e.message);
        resolve();
      }
    });
  }

  /**
   * Retrieve blob from IndexedDB fallback.
   * @param {string} id - Asset UUID
   * @returns {Promise<Blob|null>}
   * @private
   */
  async _getFromIdb(id) {
    const db = await this._openBlobIdb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction([AssetManager.BLOB_IDB_STORE], 'readonly');
        const store = tx.objectStore(AssetManager.BLOB_IDB_STORE);
        const request = store.get(this._buildIdbKey(id));
        request.onsuccess = () => {
          const entry = request.result;
          resolve(entry?.blob instanceof Blob ? entry.blob : null);
        };
        request.onerror = () => {
          console.warn('[AssetManager] IndexedDB get failed:', request.error?.message || 'unknown');
          resolve(null);
        };
      } catch (e) {
        console.warn('[AssetManager] IndexedDB get threw:', e.message);
        resolve(null);
      }
    });
  }

  /**
   * Delete a single blob from IndexedDB fallback.
   * @param {string} id - Asset UUID
   * @returns {Promise<void>}
   * @private
   */
  async _deleteFromIdb(id) {
    const db = await this._openBlobIdb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction([AssetManager.BLOB_IDB_STORE], 'readwrite');
        const store = tx.objectStore(AssetManager.BLOB_IDB_STORE);
        const request = store.delete(this._buildIdbKey(id));
        request.onsuccess = () => resolve();
        request.onerror = () => resolve(); // ignore
      } catch (e) {
        resolve();
      }
    });
  }

  /**
   * Delete every blob belonging to this project from IndexedDB fallback.
   * Mirrors Cache API `clearCache()` — scoped to the current project only,
   * never touches entries for other projects stored in the shared DB.
   * @returns {Promise<void>}
   * @private
   */
  async _clearProjectIdb() {
    const db = await this._openBlobIdb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction([AssetManager.BLOB_IDB_STORE], 'readwrite');
        const store = tx.objectStore(AssetManager.BLOB_IDB_STORE);
        const index = store.index('projectId');
        const cursorReq = index.openCursor(IDBKeyRange.only(this.projectId));
        cursorReq.onsuccess = (event) => {
          const cursor = event.target.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          } else {
            resolve();
          }
        };
        cursorReq.onerror = () => resolve();
      } catch (e) {
        resolve();
      }
    });
  }

  /**
   * Get the Yjs assets Y.Map (metadata storage)
   * @returns {Y.Map|null}
   */
  getAssetsYMap() {
    if (!this.yjsBridge) {
      return null;
    }
    try {
      return this.yjsBridge.getAssetsMap();
    } catch (e) {
      console.warn('[AssetManager] Failed to get assets Y.Map:', e.message);
      return null;
    }
  }

  /**
   * Get asset metadata from Yjs
   * @param {string} assetId
   * @returns {Object|null} Asset metadata {filename, folderPath, mime, size, hash, uploaded, createdAt}
   */
  getAssetMetadata(assetId) {
    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) return null;
    const meta = assetsMap.get(assetId);
    return meta ? { ...meta, id: assetId } : null;
  }

  /**
   * Set asset metadata in Yjs
   * @param {string} assetId
   * @param {Object} metadata - {filename, folderPath, mime, size, hash, uploaded, createdAt,
   *   description, title, license, author, authorUrl, sourceUrl}
   *
   * Note: this writes an explicit whitelist of fields. The centralized metadata
   * fields (description/title/license/author/authorUrl/sourceUrl) MUST be included
   * here so they are preserved across rename/move/import, all of which call this method
   * with a spread of the existing metadata. Dropping them here would silently lose them.
   */
  setAssetMetadata(assetId, metadata) {
    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) {
      return;
    }
    // Store as plain object (Yjs will serialize it)
    const entry = {
      filename: metadata.filename,
      folderPath: metadata.folderPath || '',
      mime: metadata.mime,
      size: metadata.size,
      hash: metadata.hash,
      uploaded: metadata.uploaded || false,
      createdAt: metadata.createdAt || new Date().toISOString()
    };
    // Centralized, reusable metadata: only persist fields that have a value so
    // assets without metadata keep a minimal entry (backward compatible).
    for (const field of AssetManager.CENTRALIZED_METADATA_FIELDS) {
      if (metadata[field] !== undefined && metadata[field] !== null && metadata[field] !== '') {
        entry[field] = metadata[field];
      }
    }
    assetsMap.set(assetId, entry);
    if (metadata.uploaded !== true) {
      this.locallySavedAssetIds.delete(assetId);
    }
    Logger.log(`[AssetManager] Set metadata for ${assetId.substring(0, 8)}... in Yjs`);
  }

  /**
   * Update centralized, reusable metadata for an asset (description, title, license,
   * author, authorUrl, sourceUrl). Merges the patch into the existing Yjs metadata
   * (source of truth) and best-effort persists it to the server via the PATCH endpoint
   * when online.
   *
   * Only the keys present in `patch` are changed; pass an empty string to clear a field.
   * @param {string} assetId
   * @param {{description?: string, title?: string, license?: string, author?: string, authorUrl?: string, sourceUrl?: string}} patch
   * @returns {Promise<boolean>} True if the asset existed and was updated locally
   */
  async updateAssetMetadata(assetId, patch) {
    const assetsMap = this.getAssetsYMap();
    if (!assetsMap || !assetsMap.get(assetId)) {
      Logger.warn(`[AssetManager] updateAssetMetadata: asset ${assetId} not found`);
      return false;
    }

    const ALLOWED = AssetManager.CENTRALIZED_METADATA_FIELDS;

    // Atomic read-modify-write inside a Yjs transaction: re-read the *current* entry
    // and merge only the patched fields, so a debounced flush never clobbers fields a
    // remote collaborator changed in the meantime (field-level update semantics).
    const applyMerge = () => {
      const current = assetsMap.get(assetId);
      if (!current) return;
      const merged = { ...current };
      for (const key of ALLOWED) {
        if (patch[key] !== undefined) {
          merged[key] = typeof patch[key] === 'string' ? patch[key].trim() : patch[key];
        }
      }
      this.setAssetMetadata(assetId, merged);
    };
    if (assetsMap.doc?.transact) {
      assetsMap.doc.transact(applyMerge);
    } else {
      applyMerge();
    }
    Logger.log(`[AssetManager] Updated metadata for ${assetId.substring(0, 8)}... in Yjs`);

    // Best-effort server persistence so the DB/API/CLI/search stay in sync.
    // Failure here is non-fatal: Yjs remains the source of truth and the snapshot
    // will carry the metadata on the next save.
    try {
      await this.syncAssetMetadataToServer(assetId, patch);
    } catch (e) {
      Logger.warn(`[AssetManager] Failed to sync metadata to server for ${assetId}: ${e?.message || e}`);
    }

    return true;
  }

  /**
   * Persist centralized metadata to the server via PATCH so the DB / external API /
   * CLI export / backend search stay in sync with the Yjs source of truth.
   *
   * Mirrors _deleteFromServer: uses the collaborative-session API config and is a
   * no-op in static/offline mode (no token). Fire-and-forget — failures are logged
   * but never block the local Yjs update.
   * @param {string} assetId
   * @param {Object} patch
   * @returns {Promise<void>}
   */
  async syncAssetMetadataToServer(assetId, patch) {
    const config = window.eXeLearning?.config || {};
    const apiBaseUrl = config.apiUrl || `${window.location.origin}/api`;
    const token = config.token || '';
    const projectUuid = this.projectId;

    if (!projectUuid || !token) {
      // Not in a collaborative/server session: Yjs snapshot carries the metadata.
      return;
    }

    const url = `${apiBaseUrl}/projects/${projectUuid}/assets/by-client-id/${encodeURIComponent(assetId)}/metadata`;
    const response = await fetch(url, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(patch)
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || `HTTP ${response.status}`);
    }
  }

  /**
   * Delete asset metadata from Yjs
   * @param {string} assetId
   */
  deleteAssetMetadata(assetId) {
    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) return;
    assetsMap.delete(assetId);
    this.locallySavedAssetIds.delete(assetId);
    Logger.log(`[AssetManager] Deleted metadata for ${assetId.substring(0, 8)}... from Yjs`);
  }

  /**
   * Get all assets metadata from Yjs for this project
   * @returns {Array<Object>} Array of asset metadata objects with id
   */
  getAllAssetsMetadata() {
    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) return [];
    const assets = [];
    assetsMap.forEach((meta, id) => {
      assets.push({ ...meta, id });
    });
    return assets;
  }

  /**
   * Resolve the project Y.Doc (via the attached bridge or the global app bridge).
   * @returns {Object|null} Yjs document or null
   * @private
   */
  _getProjectYDoc() {
    return (
      this.yjsBridge?.documentManager?.ydoc ||
      window.eXeLearning?.app?.project?._yjsBridge?.documentManager?.ydoc ||
      null
    );
  }

  /**
   * Serialize a component's searchable content (htmlContent/htmlView + saved properties)
   * into a single string for asset-reference matching.
   * @param {Object} compMap - Yjs component map
   * @returns {string}
   * @private
   */
  _componentSearchableText(compMap) {
    if (!compMap) return '';
    let text = '';
    // htmlContent is refreshed on every save; htmlView is a legacy fallback only
    // populated during initial ELP import (issue #1674).
    const htmlContent = compMap.get('htmlContent') || compMap.get('htmlView');
    if (htmlContent) {
      text += htmlContent.toString ? htmlContent.toString() : String(htmlContent);
    }
    for (const key of ['jsonProperties', 'ideviceProperties', 'properties']) {
      const props = compMap.get(key);
      if (props) {
        text += JSON.stringify(props.toJSON ? props.toJSON() : props);
      }
    }
    return text;
  }

  /**
   * Iterate every reference-scannable component (iDevice) in the project, invoking the
   * callback with the component Y.Map plus its page/block context. Single shared
   * traversal used by all asset-reference helpers (count, referenced ids, per-id
   * counts, usage locations). Components whose type is in
   * {@link AssetManager.REFERENCE_SCAN_EXCLUDED_IDEVICE_TYPES} are skipped: they
   * snapshot asset:// URLs for assets they merely list (not use), so including them
   * would make every asset count as referenced.
   * @param {(ctx: {compMap: Object, pageMap: Object, blockMap: Object, pageIndex: number, blockIndex: number}) => void} callback
   * @private
   */
  _forEachComponent(callback) {
    const ydoc = this._getProjectYDoc();
    if (!ydoc) return;
    const navigation = ydoc.getArray('navigation');
    if (!navigation) return;
    for (let i = 0; i < navigation.length; i++) {
      const pageMap = navigation.get(i);
      const blocks = pageMap?.get('blocks');
      if (!blocks) continue;
      for (let j = 0; j < blocks.length; j++) {
        const blockMap = blocks.get(j);
        const components = blockMap?.get('components');
        if (!components) continue;
        for (let k = 0; k < components.length; k++) {
          const compMap = components.get(k);
          if (!compMap) continue;
          const ideviceType = compMap.get('ideviceType') || compMap.get('type') || '';
          if (AssetManager.REFERENCE_SCAN_EXCLUDED_IDEVICE_TYPES.has(ideviceType)) continue;
          callback({ compMap, pageMap, blockMap, pageIndex: i, blockIndex: j });
        }
      }
    }
  }

  /**
   * Iterate every component, invoking the callback with its searchable text.
   * Thin wrapper over {@link _forEachComponent}.
   * @param {(text: string) => void} callback
   * @private
   */
  _forEachComponentText(callback) {
    // Resource Report exclusion happens once in _forEachComponent (see
    // REFERENCE_SCAN_EXCLUDED_IDEVICE_TYPES) so every scanner shares it.
    this._forEachComponent(({ compMap }) => callback(this._componentSearchableText(compMap)));
  }

  /**
   * Count how many components (iDevices) reference an asset by its id.
   * Single source of truth for File Manager usage badges and the Resource Report
   * "used in project" filter.
   * @param {string} assetId
   * @returns {number}
   */
  countAssetReferences(assetId) {
    if (!assetId) return 0;
    try {
      const assetRegex = new RegExp(`asset://${assetId}`, 'i');
      let count = 0;
      this._forEachComponentText(text => {
        if (text && assetRegex.test(text)) count++;
      });
      return count;
    } catch (e) {
      console.warn('[AssetManager] Error counting asset references:', e?.message || e);
      return 0;
    }
  }

  /**
   * Get the set of asset ids referenced anywhere in the project (single pass).
   * Ids are normalized (extension stripped) to match getAllAssetsMetadata ids.
   * @returns {Set<string>}
   */
  getReferencedAssetIds() {
    const ids = new Set();
    try {
      const tokenRegex = /asset:\/\/([a-z0-9-]+?)(?:\.[a-z0-9]+)?(?=["'\s)\\]|$)/gi;
      this._forEachComponentText(text => {
        if (!text) return;
        let match;
        while ((match = tokenRegex.exec(text)) !== null) {
          if (match[1]) ids.add(match[1]);
        }
      });
    } catch (e) {
      console.warn('[AssetManager] Error collecting referenced asset ids:', e?.message || e);
    }
    return ids;
  }

  /**
   * Compute reference counts for ALL assets in a SINGLE traversal of the project.
   * Each component is counted at most once per asset id (matching countAssetReferences
   * semantics: "number of iDevices referencing the asset"). Lets the File Manager sort
   * by usage without rescanning the whole project once per asset.
   * @returns {Map<string, number>} assetId -> usage count
   */
  getAllAssetReferenceCounts() {
    const counts = new Map();
    try {
      const tokenRegex = /asset:\/\/([a-z0-9-]+?)(?:\.[a-z0-9]+)?(?=["'\s)\\]|$)/gi;
      this._forEachComponentText(text => {
        if (!text) return;
        const seenInComponent = new Set();
        let match;
        while ((match = tokenRegex.exec(text)) !== null) {
          const id = match[1];
          if (id && !seenInComponent.has(id)) {
            seenInComponent.add(id);
            counts.set(id, (counts.get(id) || 0) + 1);
          }
        }
      });
    } catch (e) {
      console.warn('[AssetManager] Error computing asset reference counts:', e?.message || e);
    }
    return counts;
  }

  /**
   * Resolve a human-readable iDevice display title from its type, using the installed
   * iDevices registry; falls back to the type id.
   * @param {string} ideviceType
   * @returns {string}
   * @private
   */
  _resolveIdeviceTitle(ideviceType) {
    if (!ideviceType) return '';
    const installed =
      (typeof window !== 'undefined' && window.eXeLearning?.app?.idevices?.list?.installed) || {};
    return installed[ideviceType]?.title || ideviceType;
  }

  /**
   * List the locations where an asset is used, with human-readable context
   * (page / block / iDevice). Reuses the same traversal as the reference counters so
   * the count and the "Used in" list always agree.
   * @param {string} assetId
   * @returns {Array<{pageId: string, pageTitle: string, blockId: string, blockTitle: string, ideviceId: string, ideviceTitle: string, ideviceType: string}>}
   */
  getAssetUsageLocations(assetId) {
    const locations = [];
    if (!assetId) return locations;
    try {
      const assetRegex = new RegExp(`asset://${assetId}`, 'i');
      this._forEachComponent(({ compMap, pageMap, blockMap }) => {
        const text = this._componentSearchableText(compMap);
        if (!text || !assetRegex.test(text)) return;
        const ideviceType = compMap.get('ideviceType') || compMap.get('type') || '';
        const customTitle = compMap.get('title');
        locations.push({
          pageId: pageMap?.get('id') || pageMap?.get('pageId') || '',
          pageTitle: pageMap?.get('pageName') || '',
          blockId: blockMap?.get('id') || blockMap?.get('blockId') || '',
          blockTitle: blockMap?.get('blockName') || '',
          ideviceId: compMap.get('ideviceId') || compMap.get('id') || '',
          ideviceTitle: customTitle || this._resolveIdeviceTitle(ideviceType),
          ideviceType,
        });
      });
    } catch (e) {
      console.warn('[AssetManager] Error collecting asset usage locations:', e?.message || e);
    }
    return locations;
  }

  /**
   * Replace the binary content of an existing asset while preserving its identity
   * (same id/clientId), so existing references (asset://id) and centralized metadata
   * (description/title/license/author/authorUrl/sourceUrl) stay intact. The new file's mime/size/
   * hash/filename are applied; createdAt is preserved. Server persistence happens on the
   * next save (idempotent overwrite by clientId), like a normal upload.
   * @param {string} assetId
   * @param {File|Blob} file
   * @param {{keepFilename?: boolean}} [options]
   * @returns {Promise<{success: boolean, assetUrl?: string, filename?: string, mime?: string, size?: number, error?: string}>}
   */
  async replaceAssetContent(assetId, file, options = {}) {
    const metadata = this.getAssetMetadata(assetId);
    if (!metadata) {
      Logger.warn(`[AssetManager] replaceAssetContent: asset ${assetId} not found`);
      return { success: false, error: 'not-found' };
    }

    const arrayBuffer = await file.arrayBuffer();
    const blob = new Blob([arrayBuffer], { type: file.type });
    const hash = await this.calculateHash(blob);
    const mime = file.type || this.getMimeType(file.name || metadata.filename || '');
    const filename = options.keepFilename ? metadata.filename : file.name || metadata.filename;

    // Drop the stale cached blob/URL so the DOM + preview pick up the new content.
    await this.invalidateLocalBlob(assetId, { reason: 'replace-asset-content' });

    // Store the new content under the SAME id, preserving centralized metadata + createdAt.
    await this.putAsset({
      id: assetId,
      projectId: this.projectId,
      blob,
      mime,
      hash,
      size: blob.size,
      uploaded: false,
      createdAt: metadata.createdAt,
      filename,
      folderPath: metadata.folderPath || '',
      description: metadata.description,
      title: metadata.title,
      license: metadata.license,
      author: metadata.author,
      authorUrl: metadata.authorUrl,
      sourceUrl: metadata.sourceUrl,
    });

    // Refresh any DOM media using this asset and let peers fetch the new blob.
    try {
      await this.updateDomImagesForAsset(assetId);
    } catch (e) {
      Logger.warn(`[AssetManager] replaceAssetContent: DOM refresh failed for ${assetId}: ${e?.message || e}`);
    }
    this._scheduleAssetAvailabilityAnnouncement('replaceAssetContent');

    Logger.log(`[AssetManager] Replaced content for ${assetId.substring(0, 8)}... (${filename}, ${blob.size} bytes)`);
    return { success: true, assetUrl: this.getAssetUrl(assetId, filename), filename, mime, size: blob.size };
  }

  /**
   * Generate asset URL in simplified format: asset://uuid.ext
   *
   * This format stores only the UUID and extension, making URLs:
   * - Shorter and cleaner
   * - Rename-friendly (filename not in URL)
   * - Move-friendly (folderPath not in URL)
   * - Free of path separator issues
   *
   * The full path (folderPath/filename) is resolved at export time.
   *
   * @param {string} assetId - UUID of the asset
   * @param {string} filename - Original filename (for extension extraction)
   * @returns {string} asset://uuid.ext format (e.g., "asset://abc123-uuid.jpg")
   */
  getAssetUrl(assetId, filename) {
    const ext = filename?.includes('.') ? filename.split('.').pop().toLowerCase() : '';
    return ext ? `asset://${assetId}.${ext}` : `asset://${assetId}`;
  }

  /**
   * Initialize asset manager
   * Must be called before any other operations.
   *
   * Architecture (in-memory):
   * - Blobs stored in blobCache Map (in-memory only)
   * - Metadata stored in Yjs Y.Map for instant sync
   * - On page reload, blobs are re-fetched via downloadMissingAssets()
   *
   * @returns {Promise<void>}
   */
  async init() {
    // No-op: blobs stored in memory, no database needed
    Logger.log(`[AssetManager] Initialized (in-memory) for project ${this.projectId}`);

    // Request persistent storage to prevent browser from evicting Cache API
    // entries under storage pressure (the main cause of #1685).
    this._requestPersistentStorage();
  }

  /**
   * Request persistent storage so the browser does not evict Cache API entries.
   * Best-effort: fails silently when the API is unavailable or permission denied.
   * @private
   */
  _requestPersistentStorage() {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
    navigator.storage.persist().then(granted => {
      if (granted) {
        Logger.log('[AssetManager] Persistent storage granted');
      } else {
        Logger.log('[AssetManager] Persistent storage denied by browser');
      }
    }).catch(() => {
      // Ignore — not critical
    });
  }

  /**
   * Generate UUID v4
   * @returns {string}
   */
  generateUUID() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    // Fallback for older browsers
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  /**
   * Calculate SHA-256 hash of blob
   * Falls back to a simple hash if crypto.subtle is not available
   * (crypto.subtle requires secure context - HTTPS or localhost)
   * @param {Blob} blob
   * @returns {Promise<string>} Hex string hash
   */
  async calculateHash(blob) {
    const arrayBuffer = await blob.arrayBuffer();

    // crypto.subtle is only available in secure contexts (HTTPS or localhost)
    // In non-secure contexts (HTTP on IP address), use a fallback hash
    if (crypto.subtle?.digest) {
      const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    // Fallback for non-secure contexts (e.g. HTTP on a bare IP address) where
    // crypto.subtle is unavailable. Use a pure-JS SHA-256 that returns the SAME
    // digest as crypto.subtle, so an asset's content-derived id is IDENTICAL in
    // every context (desktop/localhost/HTTPS and HTTP-on-IP). The previous FNV
    // fallback diverged from SHA-256 (different id per context) and a signed-XOR
    // term could emit a '-' that corrupted the UUID — both silently lost images
    // on collaborative/desktop round-trips. See #1941.
    return this._sha256Hex(new Uint8Array(arrayBuffer));
  }

  /**
   * Pure-JS SHA-256 (FIPS 180-4) over a byte array. Returns a 64-char lowercase
   * hex string identical to crypto.subtle.digest('SHA-256', ...). Used only as the
   * non-secure-context fallback for calculateHash() so asset ids stay consistent
   * across contexts. See #1941.
   * @param {Uint8Array} bytes
   * @returns {string} 64-char lowercase hex
   */
  _sha256Hex(bytes) {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

    // Padding: append 0x80, then zeros, then the 64-bit big-endian bit length.
    const l = bytes.length;
    const bitLen = l * 8;
    const withOne = l + 1;
    const k = (56 - (withOne % 64) + 64) % 64;
    const total = withOne + k + 8;
    const m = new Uint8Array(total);
    m.set(bytes);
    m[l] = 0x80;
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    m[total - 8] = (hi >>> 24) & 0xff; m[total - 7] = (hi >>> 16) & 0xff;
    m[total - 6] = (hi >>> 8) & 0xff; m[total - 5] = hi & 0xff;
    m[total - 4] = (lo >>> 24) & 0xff; m[total - 3] = (lo >>> 16) & 0xff;
    m[total - 2] = (lo >>> 8) & 0xff; m[total - 1] = lo & 0xff;

    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < total; i += 64) {
      for (let t = 0; t < 16; t++) {
        w[t] = ((m[i + 4 * t] << 24) | (m[i + 4 * t + 1] << 16) | (m[i + 4 * t + 2] << 8) | m[i + 4 * t + 3]) >>> 0;
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    const hex = (x) => (x >>> 0).toString(16).padStart(8, '0');
    return hex(h0) + hex(h1) + hex(h2) + hex(h3) + hex(h4) + hex(h5) + hex(h6) + hex(h7);
  }

  /**
   * Convert SHA-256 hash to UUID format
   * Takes first 32 hex chars and formats as UUID
   * @param {string} hash - SHA-256 hex string (64 chars)
   * @returns {string} UUID format (8-4-4-4-12)
   */
  hashToUUID(hash) {
    // Use first 32 hex characters of the hash
    const h = hash.substring(0, 32);
    return `${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20, 32)}`;
  }

  /**
   * Create a displayable URL for a blob
   * Uses createObjectURL if available, falls back to data URL if blocked
   * (Some browser extensions like Malwarebytes block createObjectURL)
   * @param {Blob} blob
   * @returns {Promise<string>} blob:// URL or data:// URL
   */
  async createBlobURL(blob) {
    try {
      return URL.createObjectURL(blob);
    } catch (e) {
      console.warn('[AssetManager] createObjectURL blocked, using data URL fallback');
      // Fallback to data URL (base64)
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Failed to read blob as data URL'));
        reader.readAsDataURL(blob);
      });
    }
  }

  /**
   * Create a displayable URL for a blob (sync version, no fallback)
   * @param {Blob} blob
   * @returns {string} blob:// URL
   */
  createBlobURLSync(blob) {
    try {
      return URL.createObjectURL(blob);
    } catch (e) {
      console.warn('[AssetManager] createObjectURL blocked');
      return null;
    }
  }

  /**
   * Whether an asset is a raw SubRip (`.srt`) subtitle file, detected from its
   * stored MIME or filename. The Blob's own `type` is unreliable here --
   * browsers frequently report an empty type for `.srt` uploads -- so we key on
   * `asset.mime`/`asset.filename`. Mirrors `BaseExporter.isSrtSubtitleAsset()`
   * on the export side (issue #2034).
   * @param {{mime?: string, filename?: string, blob?: Blob}} asset
   * @returns {boolean}
   */
  _isSrtSubtitleAsset(asset) {
    if (!asset) return false;
    const mime = (asset.mime || (asset.blob && asset.blob.type) || '').toLowerCase();
    const filename = (asset.filename || '').toLowerCase();
    return (
      filename.endsWith('.srt') ||
      mime === 'application/x-subrip' ||
      mime === 'application/srt' ||
      mime === 'text/srt'
    );
  }

  /**
   * Decode a subtitle blob's raw bytes to text. `.srt` files are usually UTF-8
   * but very frequently Windows-1252/Latin-1 in the wild (accented cues). A
   * non-fatal UTF-8 decode would silently replace every high byte with U+FFFD,
   * so we decode UTF-8 strictly first and fall back to Windows-1252 -- keeping
   * accented captions readable in the live workarea editor. This mirrors the
   * export/preview decode in `BaseExporter.readAssetDataAsText()` so the editor
   * display and the downloaded/preview export never diverge (issue #2035).
   *
   * `Blob.text()` cannot be used here: per the Blob spec it always decodes as
   * UTF-8, turning every Latin-1 byte into mojibake. Read the raw bytes instead.
   * @param {Blob} blob
   * @returns {Promise<string>}
   */
  async _readSubtitleBlobAsText(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder('windows-1252').decode(bytes);
    }
  }

  /**
   * Create a *display* blob URL for an asset. Raw `.srt` subtitle assets are
   * converted to WebVTT on the fly and served as a `text/vtt` blob, so the
   * native `<video><track>` renders cues in the live workarea editor -- the
   * `<track>` element only understands WebVTT, so a raw `.srt` blob produces
   * zero cues (issue #2034).
   *
   * The stored asset is never mutated: it stays `.srt` so it round-trips to the
   * server and the export pipeline (`BaseExporter`) runs its own conversion.
   * Every `blobURLCache` population site must go through here so no path can
   * cache the un-converted `.srt` blob URL first (cache-first lookups would
   * then keep serving it). Single source of truth (AGENTS.md).
   *
   * A blob: URL shares the editor's origin, so an asset whose type can run
   * script as a document (HTML, XML, SVG) is never exposed as-is: any
   * collaborator can upload one and embed or link it (#2621). See
   * _inertDisplayBlob.
   * @param {{mime?: string, filename?: string, blob: Blob}} asset
   * @returns {Promise<string>} blob: (or data:) URL
   */
  async _displayBlobURLForAsset(asset) {
    if (
      asset &&
      asset.blob &&
      this._isSrtSubtitleAsset(asset) &&
      typeof window !== 'undefined' &&
      typeof window.convertSrtToVtt === 'function'
    ) {
      try {
        const text = await this._readSubtitleBlobAsText(asset.blob);
        const { vtt } = window.convertSrtToVtt(text);
        return this.createBlobURL(new Blob([vtt], { type: 'text/vtt' }));
      } catch (e) {
        console.warn('[AssetManager] Failed to convert .srt subtitle to WebVTT for display:', e);
      }
    }
    return this.createBlobURL(await this._inertDisplayBlob(asset && asset.blob ? asset.blob : asset, asset && asset.mime));
  }

  /**
   * Types a browser never renders as a scriptable document when the blob: URL
   * is framed, embedded or opened: one strict type/subtype, so no comma list
   * (a browser takes its last valid type) and no XML. SVG is handled apart
   * because <img> needs it.
   * @private
   */
  static INERT_DISPLAY_TYPE =
    /^(?:(?:image|audio|video|font)\/(?!.*xml$)[a-z0-9][a-z0-9!#$&^_.+-]*|application\/pdf|text\/(?:plain|vtt|css))$/;

  /**
   * A `charset` parameter with a strict token value, ending the type string or
   * followed by another parameter: `utf-8,text/html` does not match.
   * @private
   */
  static DISPLAY_CHARSET_PARAM = /;\s*charset\s*=\s*("?)([a-z0-9][a-z0-9_.:+-]*)\1\s*(?:;|$)/i;

  /**
   * The display copy of a blob, safe to hand to any element. Only inert types
   * pass, re-typed to their bare type/subtype; a text type also keeps a valid
   * charset so non-ASCII text is not garbled. Anything else, untyped blobs
   * included, becomes application/octet-stream (no HTML sniffing). SVG is
   * sanitized so it still works as an image. An untyped blob takes the asset's
   * recorded MIME type first. Both come from Yjs metadata that any
   * collaborator can write (#2621). Returns null only for SVG, which needs the
   * async sanitizer. The stored blob is never changed.
   * @param {Blob} blob
   * @param {string} [mime] - Asset MIME type, used when the blob has none
   * @returns {Blob|null}
   * @private
   */
  _inertDisplayBlobSync(blob, mime) {
    if (!(blob instanceof Blob)) return blob;
    const source = blob.type || mime || '';
    const type = source.split(';')[0].trim().toLowerCase();
    if (type === 'image/svg+xml') return null;
    if (!AssetManager.INERT_DISPLAY_TYPE.test(type)) return new Blob([blob], { type: 'application/octet-stream' });
    const charset = type.startsWith('text/') && source.match(AssetManager.DISPLAY_CHARSET_PARAM);
    const displayType = charset ? `${type};charset=${charset[2].toLowerCase()}` : type;
    return blob.type === displayType ? blob : new Blob([blob], { type: displayType });
  }

  /**
   * @param {Blob} blob
   * @param {string} [mime]
   * @returns {Promise<Blob>}
   * @private
   */
  async _inertDisplayBlob(blob, mime) {
    return this._inertDisplayBlobSync(blob, mime) ?? this._sanitizedSvgBlob(blob);
  }

  /**
   * Remove everything scriptable from an SVG with DOMPurify. The SVG is parsed
   * as XML and only its root element is serialized, so processing instructions
   * (xml-stylesheet/XSLT) are dropped and the namespaces survive. Without
   * DOMPurify, or for SVG that does not parse, the copy is text/plain.
   * @param {Blob} blob
   * @returns {Promise<Blob>}
   * @private
   */
  async _sanitizedSvgBlob(blob) {
    const purify = typeof window !== 'undefined' ? window.DOMPurify : null;
    if (purify && typeof purify.sanitize === 'function') {
      try {
        const doc = new window.DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
        const root = doc.documentElement;
        if (root.namespaceURI === 'http://www.w3.org/2000/svg' && !doc.getElementsByTagName('parsererror').length) {
          purify.sanitize(root, { IN_PLACE: true, USE_PROFILES: { svg: true, svgFilters: true } });
          return new Blob([new window.XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' });
        }
      } catch (e) {
        console.warn('[AssetManager] Failed to sanitize SVG for display:', e);
      }
    }
    return new Blob([blob], { type: 'text/plain' });
  }

  /**
   * Whether a filename ends with a plausible file extension (1-8 alnum chars).
   * `asset-<uuid>` → false; `report.pdf` → true.
   * @param {string|undefined|null} filename
   * @returns {boolean}
   */
  _filenameHasExtension(filename) {
    return typeof filename === 'string' && /\.[a-z0-9]{1,8}$/i.test(filename);
  }

  /**
   * Whether a MIME type is missing or the generic binary fallback.
   * @param {string|undefined|null} mime
   * @returns {boolean}
   */
  _isMimeUnknown(mime) {
    return !mime || mime === 'application/octet-stream';
  }

  /**
   * Whether an asset needs MIME/extension recovery (synchronous pre-check, so
   * the well-formed path stays fully synchronous).
   * @param {Object} asset
   * @returns {boolean}
   */
  _needsTypeRecovery(asset) {
    return !!asset && (this._isMimeUnknown(asset.mime) || !this._filenameHasExtension(asset.filename));
  }

  /**
   * Resolve the mime-sniff helpers. In the browser they arrive via the
   * window.eXeMimeSniff global (mime-sniff.js is a classic <script> loaded by
   * yjs-loader.js); under Vitest they arrive via CommonJS require. Resolved on
   * demand inside methods so this classic-script file declares no top-level
   * binding that could clash with sibling scripts.
   * @returns {{ sniffMimeFromBytes?: Function, extensionForMime?: Function }}
   */
  _mimeSniff() {
    if (typeof window !== 'undefined' && window.eXeMimeSniff) return window.eXeMimeSniff;
    if (typeof require === 'function') {
      try {
        return require('../common/mime-sniff');
      } catch {
        return {};
      }
    }
    return {};
  }

  /**
   * Recover a usable MIME type and filename extension for an asset whose type
   * information was lost. Mutates `asset` in place:
   * - If `mime` is missing/`application/octet-stream`, sniff the blob's magic
   *   bytes; on a hit, set the real MIME and re-type the blob (so `<iframe>`/
   *   `<object>` embeds render inline instead of being downloaded).
   * - If the filename lacks an extension and the MIME is known, append it
   *   (so `getAssetUrl()` produces `asset://<id>.<ext>` and exports keep a name).
   *
   * No-op for assets that already have a known MIME and an extension, so the
   * blob of well-formed assets is never copied.
   *
   * @param {Object} asset - asset with at least `{ mime, filename, blob }`
   * @returns {Promise<Object>} the same asset (mutated)
   */
  async _recoverAssetType(asset) {
    if (!asset) return asset;

    const mimeUnknown = this._isMimeUnknown(asset.mime);
    if (!mimeUnknown && this._filenameHasExtension(asset.filename)) {
      return asset; // already well-formed — do not touch the blob
    }

    const { sniffMimeFromBytes, extensionForMime } = this._mimeSniff();

    if (mimeUnknown && asset.blob && typeof sniffMimeFromBytes === 'function') {
      try {
        const buf = await asset.blob.arrayBuffer();
        const detected = sniffMimeFromBytes(new Uint8Array(buf));
        if (detected) {
          asset.mime = detected;
          if (asset.blob.type !== detected) {
            asset.blob = new Blob([buf], { type: detected });
          }
        }
      } catch (e) {
        // Unable to read the blob — keep the asset as-is.
        if (typeof Logger?.warn === 'function') {
          Logger.warn(`[AssetManager] MIME sniff failed for ${asset.id}:`, e);
        }
      }
    }

    if (asset.filename && !this._filenameHasExtension(asset.filename) && typeof extensionForMime === 'function') {
      const ext = extensionForMime(asset.mime);
      if (ext) asset.filename = `${asset.filename}.${ext}`;
    }

    return asset;
  }

  /**
   * Store asset - metadata to Yjs, blob to in-memory cache
   * @param {Object} asset - Full asset object with blob and metadata
   * @returns {Promise<void>}
   */
  async putAsset(asset) {
    // 0. Recover a real MIME type / extension when they were lost (e.g. assets
    //    exported as `asset-<uuid>` without extension → octet-stream). Without
    //    this, a PDF embedded in an <iframe> is force-downloaded by the browser
    //    instead of rendered. See public/app/common/mime-sniff.js.
    //    Gate on a synchronous pre-check so well-formed assets keep populating
    //    blobCache within the same tick (callers may not await putAsset()).
    if (this._needsTypeRecovery(asset)) {
      await this._recoverAssetType(asset);
    }

    // 1. Store metadata in Yjs (instant sync to other clients).
    // Forward centralized metadata (description/title/license/author/authorUrl/sourceUrl)
    // when present so it survives import (e.g. the ELPX asset-metadata.json sidecar).
    this.setAssetMetadata(asset.id, {
      filename: asset.filename,
      folderPath: asset.folderPath || '',
      mime: asset.mime,
      size: asset.size,
      hash: asset.hash,
      uploaded: asset.uploaded || false,
      createdAt: asset.createdAt || new Date().toISOString(),
      description: asset.description,
      title: asset.title,
      license: asset.license,
      author: asset.author,
      authorUrl: asset.authorUrl,
      sourceUrl: asset.sourceUrl
    });

    // 2. Store blob in memory temporarily (for immediate use by callers)
    this.blobCache.set(asset.id, asset.blob);

    // 3. Persist to Cache API, then evict from memory to save RAM.
    // Blob URLs (URL.createObjectURL) keep the blob alive via browser ref-counting,
    // so DOM elements continue to work. Any code needing the raw Blob can use
    // getBlob() which falls back to Cache API.
    this._putToCache(asset.id, asset.blob).then(() => {
      setTimeout(() => {
        this.blobCache.delete(asset.id);
      }, 0);
    }).catch(() => {
      // Keep in memory if Cache API fails
    });
  }

  /**
   * Store only blob in memory (without updating Yjs metadata)
   * Used when receiving blob from peer/server
   * @param {string} id - Asset UUID
   * @param {Blob} blob - Asset blob
   * @returns {Promise<void>}
   */
  async putBlob(id, blob) {
    // Align the blob's type with the asset's MIME (or recover it by sniffing)
    // so iframe/object embeds render inline instead of being downloaded. This
    // matters for peer/server transfers where the received blob may be
    // application/octet-stream even though the metadata knows the real type.
    blob = await this._normalizeBlobType(id, blob);

    this.blobCache.set(id, blob);
    // Persist to Cache API, then evict from memory to save RAM
    this._putToCache(id, blob).then(() => {
      setTimeout(() => {
        this.blobCache.delete(id);
      }, 0);
    }).catch(() => {
      // Keep in memory if Cache API fails
    });
  }

  /**
   * Return a blob whose `type` matches the asset's real MIME.
   * - Known metadata MIME: align the blob's type to it (cheap; re-wrap only if
   *   it differs).
   * - Unknown metadata MIME: sniff the bytes; on a hit, fix the metadata
   *   (MIME + filename extension) and re-type the blob.
   *
   * @param {string} id - Asset UUID
   * @param {Blob} blob - Incoming blob
   * @returns {Promise<Blob>} possibly re-typed blob
   */
  async _normalizeBlobType(id, blob) {
    if (!blob) return blob;
    const meta = this.getAssetMetadata(id);

    if (!this._isMimeUnknown(meta?.mime)) {
      if (blob.type === meta.mime) return blob;
      try {
        const buf = await blob.arrayBuffer();
        return new Blob([buf], { type: meta.mime });
      } catch {
        return blob;
      }
    }

    const { sniffMimeFromBytes, extensionForMime } = this._mimeSniff();
    if (typeof sniffMimeFromBytes !== 'function') return blob;
    try {
      const buf = await blob.arrayBuffer();
      const detected = sniffMimeFromBytes(new Uint8Array(buf));
      if (!detected) return blob;
      if (meta) {
        const ext =
          !this._filenameHasExtension(meta.filename) && typeof extensionForMime === 'function'
            ? extensionForMime(detected)
            : null;
        this.setAssetMetadata(id, {
          ...meta,
          mime: detected,
          filename: ext ? `${meta.filename}.${ext}` : meta.filename,
        });
      }
      return blob.type === detected ? blob : new Blob([buf], { type: detected });
    } catch {
      return blob;
    }
  }

  /**
   * Self-heal assets whose type information was lost (e.g. older projects whose
   * assets were saved as `asset-<uuid>` without extension and therefore resolve
   * to application/octet-stream). Scans every asset's metadata; for those that
   * need recovery and whose blob is available, sniffs the content and fixes the
   * MIME, filename extension and cached blob type. Idempotent.
   *
   * Intended to run once when a project is opened (and after .elpx import).
   *
   * @returns {Promise<number>} number of assets repaired
   */
  async repairAssetsWithoutType() {
    const all = this.getAllAssetsMetadata();
    let repaired = 0;

    for (const meta of all) {
      if (!this._needsTypeRecovery(meta)) continue;

      let blob = null;
      try {
        blob = await this.getBlob(meta.id);
      } catch {
        blob = null;
      }
      if (!blob) continue; // can't sniff without the bytes — skip for now

      const asset = { id: meta.id, mime: meta.mime, filename: meta.filename, blob };
      await this._recoverAssetType(asset);

      const metaChanged = asset.mime !== meta.mime || asset.filename !== meta.filename;
      const blobChanged = asset.blob !== blob;

      if (metaChanged) {
        this.setAssetMetadata(meta.id, { ...meta, mime: asset.mime, filename: asset.filename });
      }
      if (blobChanged) {
        this.blobCache.set(meta.id, asset.blob);
        if (typeof this._putToCache === 'function') {
          this._putToCache(meta.id, asset.blob).catch(() => {});
        }
      }
      if (metaChanged || blobChanged) repaired++;
    }

    if (repaired > 0) {
      Logger.log(`[AssetManager] Repaired ${repaired} asset(s) missing a usable type/extension`);
    }
    return repaired;
  }

  /**
   * Get blob from memory or Cache API.
   * @param {string} id - Asset UUID
   * @param {Object} options
   * @param {boolean} options.restoreToMemory - Rehydrate blobCache from Cache API (default: false)
   * @returns {Promise<Blob|null>}
   */
  async getBlob(id, options = {}) {
    const { restoreToMemory = false } = options;

    // 1. Check in-memory cache first (fastest)
    const memBlob = this.blobCache.get(id);
    if (memBlob) return memBlob;

    // 2. Fallback to Cache API (survives page reload)
    // Do NOT re-add to blobCache — Cache API is fast enough (~5ms) and
    // keeping blobs in memory causes unbounded RAM growth for large projects.
    const cachedBlob = await this._getFromCache(id);
    if (cachedBlob) {
      if (restoreToMemory) {
        this.blobCache.set(id, cachedBlob);
      }
      return cachedBlob;
    }

    return null;
  }

  /**
   * Get blob for export/preview without repopulating blobCache from Cache API.
   * This keeps the editor working set bounded after save().
   *
   * Falls back to fetching from server when the blob is missing from both
   * memory and Cache API (fixes #1685: browser evicts Cache API entries
   * during long editing sessions, causing exports to silently drop assets).
   *
   * @param {string} id - Asset UUID
   * @returns {Promise<Blob|null>}
   */
  async getBlobForExport(id) {
    const blob = await this.getBlob(id, { restoreToMemory: false });
    if (blob) return blob;

    // Fallback: fetch from server when local blob is gone
    return this._fetchBlobFromServer(id);
  }

  /**
   * Fetch a single asset blob from the server REST API.
   * Used as last-resort fallback when memory + Cache API both miss.
   * @param {string} id - Asset UUID
   * @returns {Promise<Blob|null>}
   * @private
   */
  async _fetchBlobFromServer(id) {
    if (!this._serverApiBaseUrl || !this._serverToken) return null;

    try {
      const response = await fetch(
        `${this._serverApiBaseUrl}/projects/${this.projectId}/assets/${id}`,
        { headers: { 'Authorization': `Bearer ${this._serverToken}` } }
      );
      if (!response.ok) return null;

      const blob = await response.blob();

      // Re-populate Cache API so subsequent calls don't hit the server again
      await this._putToCache(id, blob);

      Logger.log(`[AssetManager] Recovered asset ${id} from server (cache miss)`);
      return blob;
    } catch (e) {
      console.warn(`[AssetManager] Server fallback failed for ${id}:`, e.message);
      return null;
    }
  }

  /**
   * Get raw blob record from memory (includes projectId)
   * Unlike getBlob() which returns just the blob, this returns the full record
   * with id, projectId, and blob - useful for checking which project owns the blob.
   * @param {string} id - Asset UUID
   * @returns {Promise<{id: string, projectId: string, blob: Blob}|null>}
   */
  async getBlobRecord(id) {
    // Use getBlob() to benefit from Cache API fallback
    const blob = await this.getBlob(id);
    if (!blob) return null;
    return {
      id,
      projectId: this.projectId,
      blob
    };
  }

  /**
   * Get asset by ID - combines Yjs metadata + in-memory blob
   * @param {string} id - Asset UUID
   * @returns {Promise<Object|null>}
   */
  async getAsset(id) {
    // Get metadata from Yjs
    const metadata = this.getAssetMetadata(id);

    // Get blob from memory (with Cache API fallback for static mode)
    const blob = await this.getBlob(id);

    // If we have metadata, return combined object
    if (metadata) {
      return {
        ...metadata,
        id,
        projectId: this.projectId,
        blob: blob || null // may be null if blob not cached locally
      };
    }

    // Fallback: if no Yjs metadata but blob exists
    // With in-memory storage, all blobs belong to current project
    if (blob) {
      return {
        id,
        projectId: this.projectId,
        blob: blob,
        // Minimal metadata from blob alone - filename is undefined (not 'unknown')
        // so callers can derive a proper name from MIME type or asset ID
        filename: undefined,
        folderPath: '',
        mime: blob.type || 'application/octet-stream',
        size: blob.size,
        uploaded: false
      };
    }

    return null;
  }

  /**
   * Get all assets for the project - reads from Yjs, optionally with blobs
   * @param {Object} options
   * @param {boolean} options.includeBlobs - Include blobs from memory (default: true)
   * @returns {Promise<Array>}
   */
  async getProjectAssets(options = {}) {
    const { includeBlobs = true } = options;

    // Get metadata from Yjs (instant, synced)
    const metadataList = this.getAllAssetsMetadata();

    if (!includeBlobs) {
      // Return metadata only (fast path for File Manager UI)
      return metadataList.map(meta => ({
        ...meta,
        projectId: this.projectId,
        blob: null
      }));
    }

    Logger.log(`[AssetManager] getProjectAssets: ${metadataList.length} assets from Yjs`);

    // Count how many blobs are cached in memory
    let blobCount = 0;

    // Join metadata with blobs from memory (with Cache API fallback for static mode)
    const assets = await Promise.all(metadataList.map(async meta => {
      const blob = await this.getBlob(meta.id);
      if (blob) blobCount++;
      return {
        ...meta,
        projectId: this.projectId,
        blob: blob || null
      };
    }));

    Logger.log(`[AssetManager] getProjectAssets: ${assets.length} assets (${blobCount} blobs in memory)`);
    return assets;
  }

  /**
   * Get ALL blobs from memory.
   * Used for debugging.
   * @returns {Promise<Array>}
   */
  async getAllBlobsRaw() {
    const blobs = [];
    for (const [id, blob] of this.blobCache.entries()) {
      blobs.push({ id, projectId: this.projectId, blob });
    }
    Logger.log(`[AssetManager] getAllBlobsRaw: Found ${blobs.length} total blobs in memory`);
    return blobs;
  }

  /**
   * @deprecated Use getAllBlobsRaw() instead
   */
  async getAllAssetsRaw() {
    return this.getAllBlobsRaw();
  }

  // =========================================================================
  // Folder Operations (for File Manager)
  // Now use Yjs metadata for instant sync - no blobs needed for folder ops
  // =========================================================================

  /**
   * Get assets in a specific folder (non-recursive)
   * @param {string} folderPath - Folder path ('' for root)
   * @returns {Promise<Array>}
   */
  async getAssetsInFolder(folderPath = '') {
    // Use metadata-only for fast folder browsing
    const assets = await this.getProjectAssets({ includeBlobs: false });
    return assets.filter(a => (a.folderPath || '') === folderPath);
  }

  /**
   * Get unique subfolders at a given path
   * @param {string} parentPath - Parent folder path ('' for root)
   * @returns {Promise<string[]>} Array of subfolder names (not full paths)
   */
  async getSubfolders(parentPath = '') {
    // Use metadata-only for fast folder browsing
    const assets = await this.getProjectAssets({ includeBlobs: false });
    const subfolders = new Set();
    const prefix = parentPath ? parentPath + '/' : '';

    for (const asset of assets) {
      const assetPath = asset.folderPath || '';
      if (!assetPath.startsWith(prefix)) continue;

      const remainingPath = assetPath.slice(prefix.length);
      if (!remainingPath) continue;

      const firstSegment = remainingPath.split('/')[0];
      if (firstSegment) {
        subfolders.add(firstSegment);
      }
    }

    return Array.from(subfolders).sort();
  }

  /**
   * Update an asset's folder path (move to different folder)
   * Updates Yjs metadata directly for instant sync
   * @param {string} assetId - Asset UUID
   * @param {string} newFolderPath - New folder path
   * @returns {Promise<boolean>} True if updated
   */
  async updateAssetFolderPath(assetId, newFolderPath) {
    const metadata = this.getAssetMetadata(assetId);
    if (!metadata) {
      return false;
    }

    // Update metadata in Yjs (instant sync to other clients)
    this.setAssetMetadata(assetId, {
      ...metadata,
      folderPath: newFolderPath,
      uploaded: false // Mark as needing re-upload
    });

    Logger.log(`[AssetManager] Moved asset ${assetId} to folder: ${newFolderPath}`);
    return true;
  }

  /**
   * Rename a folder (update all assets with that folder prefix)
   * Updates Yjs metadata directly for instant sync
   * @param {string} oldPath - Old folder path
   * @param {string} newPath - New folder path
   * @returns {Promise<number>} Number of assets updated
   */
  async renameFolder(oldPath, newPath) {
    if (!oldPath) throw new Error('Cannot rename root folder');

    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) {
      throw new Error('Yjs bridge not available');
    }

    let count = 0;

    // Update in a Yjs transaction for batching
    assetsMap.doc?.transact(() => {
      assetsMap.forEach((meta, assetId) => {
        const assetPath = meta.folderPath || '';
        if (assetPath === oldPath || assetPath.startsWith(oldPath + '/')) {
          // Replace the old prefix with new prefix
          const newFolderPath = assetPath === oldPath
            ? newPath
            : newPath + assetPath.slice(oldPath.length);

          assetsMap.set(assetId, {
            ...meta,
            folderPath: newFolderPath,
            uploaded: false // Mark as needing re-upload
          });
          count++;
        }
      });
    });

    Logger.log(`[AssetManager] Renamed folder ${oldPath} → ${newPath}, updated ${count} assets via Yjs`);

    // No need to broadcast via WebSocket - Yjs handles sync automatically!
    return count;
  }

  /**
   * Delete all assets in a folder recursively
   * @param {string} folderPath - Folder path to delete
   * @returns {Promise<number>} Number of assets deleted
   */
  async deleteFolderContents(folderPath) {
    if (!folderPath) throw new Error('Cannot delete root folder contents');

    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) {
      throw new Error('Yjs bridge not available');
    }

    const toDelete = [];

    // Find assets to delete
    assetsMap.forEach((meta, assetId) => {
      const assetPath = meta.folderPath || '';
      if (assetPath === folderPath || assetPath.startsWith(folderPath + '/')) {
        toDelete.push(assetId);
      }
    });

    // Delete assets locally (skip individual server deletes - we'll do bulk)
    for (const assetId of toDelete) {
      await this.deleteAsset(assetId, { skipServerDelete: true });
    }

    // Bulk delete from server (single HTTP request for efficiency)
    if (toDelete.length > 0) {
      this._deleteMultipleFromServer(toDelete).catch(() => {}); // Fire-and-forget
    }

    Logger.log(`[AssetManager] Deleted folder ${folderPath}, removed ${toDelete.length} assets`);
    return toDelete.length;
  }

  /**
   * Move a folder to a new location
   * Updates Yjs metadata directly for instant sync
   * @param {string} folderPath - Current folder path
   * @param {string} destination - Destination parent path (empty for root)
   * @returns {Promise<number>} Number of assets updated
   */
  async moveFolder(folderPath, destination) {
    if (!folderPath) throw new Error('Cannot move root folder');

    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) {
      throw new Error('Yjs bridge not available');
    }

    // Get folder name
    const folderName = folderPath.split('/').pop();

    // Build new path
    const newPath = destination ? `${destination}/${folderName}` : folderName;

    // If moving to same location, nothing to do
    if (folderPath === newPath) {
      return 0;
    }

    // Prevent moving into itself or a subfolder of itself
    if (newPath.startsWith(folderPath + '/')) {
      throw new Error('Cannot move folder into itself');
    }

    let count = 0;

    // Update in a Yjs transaction for batching
    assetsMap.doc?.transact(() => {
      assetsMap.forEach((meta, assetId) => {
        const assetPath = meta.folderPath || '';
        if (assetPath === folderPath || assetPath.startsWith(folderPath + '/')) {
          // Replace old prefix with new prefix
          const newFolderPath = assetPath === folderPath
            ? newPath
            : newPath + assetPath.slice(folderPath.length);

          assetsMap.set(assetId, {
            ...meta,
            folderPath: newFolderPath,
            uploaded: false // Mark as needing re-upload
          });
          count++;
        }
      });
    });

    Logger.log(`[AssetManager] Moved folder ${folderPath} → ${newPath}, updated ${count} assets via Yjs`);
    return count;
  }

  /**
   * @deprecated Kept for backward compatibility - moveFolder now uses Yjs
   */
  async _moveFolderLegacy(folderPath, destination) {
    // This was the old implementation using getProjectAssets
    const assets = await this.getProjectAssets();
    let count = 0;

    for (const asset of assets) {
      const assetPath = asset.folderPath || '';
      if (assetPath === folderPath || assetPath.startsWith(folderPath + '/')) {
        // Replace old prefix with new prefix
        asset.folderPath = assetPath === folderPath
          ? newPath
          : newPath + assetPath.slice(folderPath.length);
        asset.uploaded = false; // Mark as needing re-upload
        await this.putAsset(asset);
        count++;
      }
    }

    Logger.log(`[AssetManager] Moved folder ${folderPath} → ${newPath}, updated ${count} assets`);
    return count;
  }

  /**
   * Extract folderPath from an imported asset path
   * Handles various path formats:
   * - "mywebsite/css/style.css" → "mywebsite/css" (folder structure)
   * - "content/resources/mywebsite/css/style.css" → "mywebsite/css" (with prefix)
   * - "uuid/image.jpg" or "content/resources/uuid/image.jpg" → "" (legacy format, UUID folder)
   *
   * @param {string} path - Asset path from ZIP
   * @param {string} assetId - The asset's UUID
   * @returns {string} Folder path, or empty string if asset should be in root
   * @private
   */
  _extractFolderPathFromImport(path, assetId) {
    // Remove common prefixes
    let cleanPath = path;
    if (cleanPath.startsWith('content/resources/')) {
      cleanPath = cleanPath.slice('content/resources/'.length);
    } else if (cleanPath.startsWith('resources/')) {
      cleanPath = cleanPath.slice('resources/'.length);
    }

    // Split into parts
    const parts = cleanPath.split('/');

    // Remove the filename (last part)
    parts.pop();

    // If no parts left, it's at root
    if (parts.length === 0) {
      return '';
    }

    // Check if the first part is a UUID (legacy format: uuid/filename)
    // A UUID looks like: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx or shorter 8+ char hex
    const firstPart = parts[0];
    const isUuidLike = /^[a-f0-9-]{8,}$/i.test(firstPart);

    // If first part is UUID-like AND it's the only part, it's legacy format (uuid/file.jpg)
    if (isUuidLike && parts.length === 1) {
      // Check if it matches the asset's UUID (meaning it's just uuid/filename)
      if (firstPart === assetId || firstPart.startsWith(assetId.split('-')[0])) {
        return ''; // Legacy format - treat as root
      }
    }

    // If first part is UUID-like but there are more parts (uuid/folder/file.jpg)
    // This is a legacy format where the UUID was the top folder
    if (isUuidLike && parts.length > 1) {
      // Skip the UUID, use rest as folder path
      return parts.slice(1).join('/');
    }

    // Normal folder structure (folder/subfolder/file.jpg)
    return parts.join('/');
  }

  /**
   * Rename an asset's filename
   * @param {string} assetId - Asset UUID
   * @param {string} newFilename - New filename
   * @returns {Promise<boolean>} True if updated
   */
  async renameAsset(assetId, newFilename) {
    const metadata = this.getAssetMetadata(assetId);
    if (!metadata) {
      return false;
    }

    const oldFilename = metadata.filename;

    // Update metadata in Yjs (instant sync to other clients)
    this.setAssetMetadata(assetId, {
      ...metadata,
      filename: newFilename,
      uploaded: false // Mark as needing re-upload
    });

    Logger.log(`[AssetManager] Renamed asset ${assetId} to: ${newFilename} via Yjs`);

    // No need for WebSocket broadcast - Yjs handles sync automatically!

    // Update asset:// references in Y.Doc (will sync via Yjs to other clients)
    // Note: With new asset://uuid.ext format, references don't include filename
    // So this is now mostly for legacy format compatibility
    this.updateAssetReferencesInYjs(assetId, oldFilename, newFilename);

    return true;
  }

  /**
   * Update asset:// references in Y.Doc when an asset is renamed
   * This updates all htmlContent fields that contain references to this asset
   * @param {string} assetId - Asset UUID
   * @param {string} oldFilename - Previous filename
   * @param {string} newFilename - New filename
   * @returns {number} Number of components updated
   */
  updateAssetReferencesInYjs(assetId, oldFilename, newFilename) {
    const bridge = window.eXeLearning?.app?.project?._yjsBridge;
    if (!bridge?.documentManager) {
      Logger.log('[AssetManager] Cannot update Y.Doc references: no document manager');
      return 0;
    }

    const Y = window.Y;
    if (!Y) {
      Logger.log('[AssetManager] Cannot update Y.Doc references: Yjs not loaded');
      return 0;
    }
    const navigation = bridge.documentManager.getNavigation();
    if (!navigation) {
      Logger.log('[AssetManager] Cannot update Y.Doc references: no navigation');
      return 0;
    }

    // Build the old and new reference patterns using getAssetUrl
    // Format: asset://uuid.ext - no filename in URL, so rename doesn't affect references
    const oldRef = this.getAssetUrl(assetId, oldFilename);
    const newRef = this.getAssetUrl(assetId, newFilename);

    let updatedCount = 0;

    // Use a transaction to batch all updates
    bridge.documentManager.getDoc().transact(() => {
      // Helper function to process a component's htmlContent
      const processComponent = (compMap) => {
        if (!compMap || !(compMap instanceof Y.Map)) return;

        const htmlContent = compMap.get('htmlContent');
        if (!htmlContent) return;

        // Get current content as string
        let content = '';
        if (htmlContent instanceof Y.Text) {
          content = htmlContent.toString();
        } else if (typeof htmlContent === 'string') {
          content = htmlContent;
        }

        if (!content) return;

        // Check if this content contains the old reference
        if (!content.includes(oldRef)) {
          return;
        }

        // Replace all occurrences
        const newContent = content.split(oldRef).join(newRef);

        // Update the Y.Text
        if (htmlContent instanceof Y.Text) {
          htmlContent.delete(0, htmlContent.length);
          htmlContent.insert(0, newContent);
          updatedCount++;
          Logger.log(`[AssetManager] Updated asset reference in component`);
        }
      };

      // Helper to recursively process pages (including subpages)
      const processPage = (pageMap) => {
        if (!pageMap || !(pageMap instanceof Y.Map)) return;

        const blocks = pageMap.get('blocks');
        if (blocks instanceof Y.Array) {
          blocks.forEach((blockMap) => {
            if (!(blockMap instanceof Y.Map)) return;

            const components = blockMap.get('components');
            if (components instanceof Y.Array) {
              components.forEach((compMap) => {
                processComponent(compMap);
              });
            }
          });
        }

        // Process subpages if any
        const subpages = pageMap.get('subpages');
        if (subpages instanceof Y.Array) {
          subpages.forEach((subpageMap) => {
            processPage(subpageMap);
          });
        }
      };

      // Iterate over all pages in navigation
      navigation.forEach((pageMap) => {
        processPage(pageMap);
      });
    });

    if (updatedCount > 0) {
      Logger.log(`[AssetManager] Updated ${updatedCount} asset references in Y.Doc`);
    }

    return updatedCount;
  }

  // =========================================================================
  // HTML Asset Resolution (for iframe preview with relative URLs)
  // =========================================================================

  /**
   * Normalize a relative path against a base folder
   * Handles: ./path, ../path, and bare paths
   *
   * @param {string} baseFolder - Base folder path (e.g., "mywebsite")
   * @param {string} relativePath - Relative path (e.g., "./libs/jquery.min.js")
   * @returns {string} Normalized full path
   * @private
   */
  _normalizeRelativePath(baseFolder, relativePath) {
    // Skip absolute URLs and data URLs
    if (/^(https?:|data:|blob:|asset:|\/\/)/i.test(relativePath)) {
      return relativePath;
    }

    // Remove leading ./ if present
    let cleanPath = relativePath.replace(/^\.\//, '');

    // Combine with base folder
    let fullPath = baseFolder ? `${baseFolder}/${cleanPath}` : cleanPath;

    // Handle ../ by resolving path segments
    const segments = fullPath.split('/');
    const resolved = [];

    for (const segment of segments) {
      if (segment === '..') {
        // Go up one level (remove last segment)
        if (resolved.length > 0) {
          resolved.pop();
        }
      } else if (segment !== '.' && segment !== '') {
        resolved.push(segment);
      }
    }

    return resolved.join('/');
  }

  /**
   * Find asset by relative path within folder structure
   *
   * @param {string} baseFolder - Base folder path (e.g., "mywebsite")
   * @param {string} relativePath - Relative path (e.g., "./libs/jquery.min.js")
   * @returns {Object|null} Asset metadata with id, or null if not found
   */
  findAssetByRelativePath(baseFolder, relativePath) {
    // Skip absolute URLs and data URLs
    if (/^(https?:|data:|blob:|asset:|\/\/)/i.test(relativePath)) {
      return null;
    }

    const normalizedPath = this._normalizeRelativePath(baseFolder, relativePath);
    const assetsMap = this.getAssetsYMap();
    if (!assetsMap) return null;

    for (const [id, meta] of assetsMap.entries()) {
      // Build full path for comparison
      const assetFullPath = meta.folderPath
        ? `${meta.folderPath}/${meta.filename}`
        : meta.filename;

      if (assetFullPath === normalizedPath) {
        return { id, ...meta };
      }
    }

    return null;
  }

  /**
   * Check if a MIME type or filename indicates HTML content
   * @param {string} mimeType - MIME type
   * @param {string} filename - Filename
   * @returns {boolean} True if HTML
   * @private
   */
  _isHtmlAsset(mimeType, filename) {
    if (mimeType === 'text/html') return true;
    if (filename) {
      const ext = filename.toLowerCase().split('.').pop();
      return ext === 'html' || ext === 'htm';
    }
    return false;
  }

  /**
   * @private
   */
  static IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif', 'tiff', 'tif']);

  /**
   * Check if a MIME type or filename indicates an image
   * @param {string} mimeType - MIME type
   * @param {string} filename - Filename
   * @returns {boolean} True if image
   * @private
   */
  _isImageAsset(mimeType, filename) {
    if (mimeType && mimeType.startsWith('image/')) return true;
    if (filename) {
      const ext = filename.toLowerCase().split('.').pop();
      return AssetManager.IMAGE_EXTENSIONS.has(ext);
    }
    return false;
  }

  /**
   * Resolve an HTML asset for display in an editor iframe.
   *
   * This method:
   * 1. Fetches the HTML content from the asset
   * 2. Parses it and finds all relative URLs (src, href)
   * 3. Inlines each as a data URL
   * 4. Returns a blob URL of a page that hosts the result in an opaque-origin
   *    frame (see _opaqueFramePageURL)
   *
   * @param {string} assetId - HTML asset UUID
   * @returns {Promise<string>} Blob URL of the hosting page
   */
  async resolveHtmlWithAssets(assetId) {
    // 1. Get HTML asset metadata
    const metadata = this.getAssetMetadata(assetId);
    if (!metadata) {
      Logger.log(`[AssetManager] resolveHtmlWithAssets: Asset ${assetId} not found`);
      return null;
    }

    // 2. Fetch HTML blob and read as text
    const blob = await this.getBlob(assetId);
    if (!blob) {
      Logger.log(`[AssetManager] resolveHtmlWithAssets: No blob for ${assetId}`);
      return null;
    }

    const htmlText = await blob.text();
    const baseFolder = metadata.folderPath || '';

    // 3. Parse HTML and collect all relative URLs
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText, 'text/html');

    // Elements and attributes to process
    const urlAttributes = [
      { selector: '[src]', attr: 'src' },
      { selector: 'link[href]', attr: 'href' },
      { selector: 'a[href]', attr: 'href' },
    ];

    // Collect all relative URLs and their elements
    const urlsToResolve = [];

    for (const { selector, attr } of urlAttributes) {
      const elements = doc.querySelectorAll(selector);
      for (const el of elements) {
        const url = el.getAttribute(attr);
        if (url && !url.match(/^(https?:|data:|blob:|asset:|javascript:|#|\/\/)/i)) {
          urlsToResolve.push({ element: el, attr, url });
        }
      }
    }

    // Also handle inline style url() references
    const styleElements = doc.querySelectorAll('style');
    const inlineStyleElements = doc.querySelectorAll('[style]');

    // 4. Batch resolve all URLs
    const resolvedUrls = new Map();

    await Promise.all(
      urlsToResolve.map(async ({ url }) => {
        if (resolvedUrls.has(url)) return;

        const asset = this.findAssetByRelativePath(baseFolder, url);
        if (asset) {
          // data: rather than blob: — the opaque frame cannot load the editor's blob: URLs
          const dataUrl = await this._getAssetAsDataUrl(asset.id);
          if (dataUrl) {
            resolvedUrls.set(url, dataUrl);
          }
        }
      })
    );

    // 4.5 Process external CSS files BEFORE replacing URLs
    // This must happen BEFORE step 5 because once URLs are replaced with data:,
    // we can't resolve relative url() references inside the CSS files.
    // So we fetch them, resolve internal URLs, and convert to inline <style>
    const processedCssLinks = new Set();
    for (const { element, attr, url } of urlsToResolve) {
      // Only process <link rel="stylesheet"> elements
      if (element.tagName !== 'LINK' || attr !== 'href') continue;
      if (element.getAttribute('rel') !== 'stylesheet') continue;
      if (!url.match(/\.css$/i)) continue;

      const cssAsset = this.findAssetByRelativePath(baseFolder, url);
      if (!cssAsset) continue;

      try {
        // Get CSS content
        const cssBlob = await this.getBlob(cssAsset.id);
        if (!cssBlob) continue;

        const cssText = await cssBlob.text();

        // Calculate the CSS file's folder for resolving its internal relative URLs
        const cssFolder = cssAsset.folderPath || '';

        // Resolve url() references in the CSS content
        const resolvedCss = await this._resolveUrlsInCssAsDataUrls(cssText, cssFolder);

        // Replace <link> with <style> containing resolved CSS
        const styleEl = doc.createElement('style');
        styleEl.textContent = resolvedCss;
        // Copy media attribute if present
        const media = element.getAttribute('media');
        if (media) styleEl.setAttribute('media', media);
        element.parentNode.replaceChild(styleEl, element);
        processedCssLinks.add(element);
      } catch (e) {
        Logger.log(`[AssetManager] resolveHtmlWithAssets: Error processing CSS ${url}: ${e.message}`);
        // Keep original link on error - will be resolved to blob URL in step 5
      }
    }

    // 5. Replace URLs in the document (skip processed CSS links and HTML anchor links)
    for (const { element, attr, url } of urlsToResolve) {
      // Skip CSS links that were already converted to inline <style>
      if (processedCssLinks.has(element)) continue;

      // Skip <a href> links to HTML files - let the link handler manage navigation
      // This allows the injected script to intercept clicks and use postMessage
      if (element.tagName === 'A' && attr === 'href' && url.match(/\.html?$/i)) {
        continue;
      }

      const blobUrl = resolvedUrls.get(url);
      if (blobUrl) {
        element.setAttribute(attr, blobUrl);
      }
    }

    // 5.5 Add target="_blank" to external links
    const externalLinks = doc.querySelectorAll('a[href^="http://"], a[href^="https://"]');
    for (const link of externalLinks) {
      if (!link.getAttribute('target')) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
    }

    // Process inline styles with url() references
    for (const styleEl of styleElements) {
      styleEl.textContent = await this._resolveUrlsInCssAsDataUrls(styleEl.textContent, baseFolder);
    }

    for (const el of inlineStyleElements) {
      const style = el.getAttribute('style');
      if (style && style.includes('url(')) {
        el.setAttribute('style', await this._resolveUrlsInCssAsDataUrls(style, baseFolder));
      }
    }

    // 6. Inject link handler script for internal navigation
    const linkHandlerScript = this._generateLinkHandlerScript(assetId, baseFolder);
    const bodyEl = doc.body;
    if (bodyEl) {
      // Insert script before </body>
      const scriptContainer = doc.createElement('div');
      scriptContainer.innerHTML = linkHandlerScript;
      const scriptEl = scriptContainer.querySelector('script');
      if (scriptEl) {
        bodyEl.appendChild(scriptEl);
      }
    }

    // 7. Create new blob with resolved HTML (preserving DOCTYPE)
    // DOMParser loses the DOCTYPE when we get outerHTML, so we need to add it back
    let resolvedHtml = '';
    if (doc.doctype) {
      resolvedHtml = new XMLSerializer().serializeToString(doc.doctype) + '\n';
    } else {
      // Default to HTML5 DOCTYPE if original didn't have one
      resolvedHtml = '<!DOCTYPE html>\n';
    }
    resolvedHtml += doc.documentElement.outerHTML;
    const resolvedBlobUrl = this._opaqueFramePageURL(resolvedHtml, metadata.filename || '');

    Logger.log(`[AssetManager] resolveHtmlWithAssets: Resolved ${resolvedUrls.size} URLs for ${assetId}`);

    return resolvedBlobUrl;
  }

  /**
   * Sandbox tokens for author HTML shown in the editor; the same set as
   * PUBLIC_VIEW_SANDBOX (src/shared/security/publicViewSandbox.ts), which a
   * test in AssetManager.test.js keeps in step. Without
   * `allow-same-origin` the frame gets an opaque origin: no editor session,
   * storage or parent DOM.
   */
  static HTML_ASSET_SANDBOX = 'allow-scripts allow-popups allow-forms allow-downloads allow-popups-to-escape-sandbox';

  /**
   * Blob URL of a page that only hosts `html` in a sandboxed srcdoc frame. The
   * page itself is same-origin but carries no author code; it relays the
   * framed link handler's requests so the editor sees them coming from the
   * iframe it owns (see asset_url_resolver.js).
   * @param {string} html - Author HTML
   * @param {string} title - Accessible frame title
   * @returns {string} blob: URL
   * @private
   */
  _opaqueFramePageURL(html, title) {
    // Quoted-attribute escaping: & and " are all that can end or alter the value.
    const attr = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const page =
      '<!DOCTYPE html>\n<html><head><meta charset="utf-8">' +
      '<style>html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;border:0;width:100%;height:100%}</style>' +
      `</head><body><iframe sandbox="${AssetManager.HTML_ASSET_SANDBOX}" title="${attr(title)}" srcdoc="${attr(html)}"></iframe>` +
      "<script>var frame = document.querySelector('iframe');" +
      "addEventListener('message', function (event) {" +
      "if (event.source === frame.contentWindow && event.data && event.data.type === 'exe-resolve-html-link') parent.postMessage(event.data, '*');" +
      '});</script></body></html>';
    return URL.createObjectURL(new Blob([page], { type: 'text/html' }));
  }

  /**
   * Resolve HTML asset with all internal assets as DATA URLs (for standalone/export use).
   *
   * Similar to resolveHtmlWithAssets but returns HTML string with data URLs instead of blob URLs.
   * This is needed for standalone preview (open in new tab) where the page must work
   * independently without access to the parent window or IndexedDB.
   *
   * @param {string} assetId - HTML asset UUID
   * @param {Set<string>} [resolvedHtmlAssetsSet] - Set of already-resolved HTML asset IDs (for recursive calls to avoid infinite loops)
   * @returns {Promise<string|null>} Resolved HTML string with data URLs
   */
  async resolveHtmlWithAssetsAsDataUrls(assetId, resolvedHtmlAssetsSet) {
    // 1. Get HTML asset metadata
    const metadata = this.getAssetMetadata(assetId);
    if (!metadata) {
      Logger.log(`[AssetManager] resolveHtmlWithAssetsAsDataUrls: Asset ${assetId} not found`);
      return null;
    }

    // 2. Fetch HTML blob and read as text
    const blob = await this.getBlob(assetId);
    if (!blob) {
      Logger.log(`[AssetManager] resolveHtmlWithAssetsAsDataUrls: No blob for ${assetId}`);
      return null;
    }

    const htmlText = await blob.text();
    const baseFolder = metadata.folderPath || '';

    // 3. Parse HTML and collect all relative URLs
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText, 'text/html');

    // Elements and attributes to process
    const urlAttributes = [
      { selector: '[src]', attr: 'src' },
      { selector: 'link[href]', attr: 'href' },
      { selector: 'a[href]', attr: 'href' },
    ];

    // Collect all relative URLs and their elements
    const urlsToResolve = [];

    for (const { selector, attr } of urlAttributes) {
      const elements = doc.querySelectorAll(selector);
      for (const el of elements) {
        const url = el.getAttribute(attr);
        if (url && !url.match(/^(https?:|data:|blob:|asset:|javascript:|#|\/\/)/i)) {
          urlsToResolve.push({ element: el, attr, url });
        }
      }
    }

    // Also handle inline style url() references
    const styleElements = doc.querySelectorAll('style');
    const inlineStyleElements = doc.querySelectorAll('[style]');

    // 4. Batch resolve all URLs to DATA URLs (for non-HTML assets)
    // For HTML links, we store the resolved content in a map and inject a navigation handler
    // (to avoid Chrome's 2MB limit on data URLs in href attributes)
    //
    // Track resolved HTML assets to avoid infinite loops (for circular references)
    const resolvedHtmlAssets = resolvedHtmlAssetsSet || new Set();
    resolvedHtmlAssets.add(assetId); // Mark current asset as being processed

    const resolvedUrls = new Map();
    const resolvedHtmlPages = new Map(); // Map<relativeUrl, resolvedHtmlContent>

    await Promise.all(
      urlsToResolve.map(async ({ url }) => {
        if (resolvedUrls.has(url) || resolvedHtmlPages.has(url)) return;

        const asset = this.findAssetByRelativePath(baseFolder, url);
        if (asset) {
          // Check if this is an HTML file that needs recursive resolution
          const assetMeta = this.getAssetMetadata(asset.id);
          const isHtmlLink = assetMeta && this._isHtmlAsset(assetMeta.mime, assetMeta.filename);

          if (isHtmlLink && !resolvedHtmlAssets.has(asset.id)) {
            // Recursively resolve HTML with all its assets
            // Store as HTML content (not data URL) to avoid Chrome's 2MB limit
            const resolvedHtml = await this.resolveHtmlWithAssetsAsDataUrls(asset.id, resolvedHtmlAssets);
            if (resolvedHtml) {
              resolvedHtmlPages.set(url, resolvedHtml);
            }
          } else {
            // Non-HTML asset or already processed HTML - use simple data URL
            const dataUrl = await this._getAssetAsDataUrl(asset.id);
            if (dataUrl) {
              resolvedUrls.set(url, dataUrl);
            }
          }
        }
      })
    );

    // 4.5 Process external CSS files - convert to inline <style> with data URLs
    const processedCssLinks = new Set();
    for (const { element, attr, url } of urlsToResolve) {
      if (element.tagName !== 'LINK' || attr !== 'href') continue;
      if (element.getAttribute('rel') !== 'stylesheet') continue;
      if (!url.match(/\.css$/i)) continue;

      const cssAsset = this.findAssetByRelativePath(baseFolder, url);
      if (!cssAsset) continue;

      try {
        const cssBlob = await this.getBlob(cssAsset.id);
        if (!cssBlob) continue;

        const cssText = await cssBlob.text();
        const cssFolder = cssAsset.folderPath || '';

        // Resolve url() references using data URLs
        const resolvedCss = await this._resolveUrlsInCssAsDataUrls(cssText, cssFolder);

        const styleEl = doc.createElement('style');
        styleEl.textContent = resolvedCss;
        const media = element.getAttribute('media');
        if (media) styleEl.setAttribute('media', media);
        element.parentNode.replaceChild(styleEl, element);
        processedCssLinks.add(element);
      } catch (e) {
        Logger.log(`[AssetManager] resolveHtmlWithAssetsAsDataUrls: Error processing CSS ${url}: ${e.message}`);
      }
    }

    // 5. Replace URLs in the document
    // For HTML links, mark them with data-exe-nav attribute (will be handled by injected script)
    // For other assets, use data URLs directly
    const htmlNavPages = []; // Array of {index, url, content} for the navigation handler

    for (const { element, attr, url } of urlsToResolve) {
      if (processedCssLinks.has(element)) continue;

      // Check if this is an HTML link with pre-resolved content
      const htmlContent = resolvedHtmlPages.get(url);
      if (htmlContent && element.tagName === 'A' && attr === 'href') {
        // Store the page content and set up navigation marker
        const pageIndex = htmlNavPages.length;
        htmlNavPages.push({ index: pageIndex, url, content: htmlContent });

        // Set href to a special navigation marker
        element.setAttribute('href', `#exe-nav-${pageIndex}`);
        element.setAttribute('data-exe-nav', String(pageIndex));
        continue;
      }

      // For non-HTML assets, use data URLs directly
      const dataUrl = resolvedUrls.get(url);
      if (dataUrl) {
        element.setAttribute(attr, dataUrl);
      }
    }

    // 5.5 Add target="_blank" to external links
    const externalLinks = doc.querySelectorAll('a[href^="http://"], a[href^="https://"]');
    for (const link of externalLinks) {
      if (!link.getAttribute('target')) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
    }

    // Process inline styles with url() references (using data URLs)
    for (const styleEl of styleElements) {
      styleEl.textContent = await this._resolveUrlsInCssAsDataUrls(styleEl.textContent, baseFolder);
    }

    for (const el of inlineStyleElements) {
      const style = el.getAttribute('style');
      if (style && style.includes('url(')) {
        el.setAttribute('style', await this._resolveUrlsInCssAsDataUrls(style, baseFolder));
      }
    }

    // 6. Return resolved HTML string with DOCTYPE preserved
    // DOMParser loses the DOCTYPE when we get outerHTML, so we need to add it back
    let resolvedHtml = '';
    if (doc.doctype) {
      resolvedHtml = new XMLSerializer().serializeToString(doc.doctype) + '\n';
    } else {
      // Default to HTML5 DOCTYPE if original didn't have one
      resolvedHtml = '<!DOCTYPE html>\n';
    }
    resolvedHtml += doc.documentElement.outerHTML;

    // 7. Inject navigation handler script if there are HTML links
    // This script handles clicks on internal HTML links by replacing the document content
    // with the pre-resolved HTML (avoiding Chrome's 2MB data URL limit)
    if (htmlNavPages.length > 0) {
      resolvedHtml = this._injectStandaloneNavigationHandler(resolvedHtml, htmlNavPages);
    }

    Logger.log(`[AssetManager] resolveHtmlWithAssetsAsDataUrls: Resolved ${resolvedUrls.size} URLs, ${htmlNavPages.length} HTML pages for ${assetId}`);

    return resolvedHtml;
  }

  /**
   * Get an asset as a data URL
   * @param {string} assetId - Asset UUID
   * @returns {Promise<string|null>} Data URL or null
   * @private
   */
  async _getAssetAsDataUrl(assetId) {
    const blob = await this.getBlob(assetId);
    if (!blob) return null;

    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Resolve url() references in CSS content to data URLs (for standalone/export use)
   * @param {string} cssText - CSS text content
   * @param {string} baseFolder - Base folder for resolution
   * @returns {Promise<string>} CSS with resolved data URLs
   * @private
   */
  async _resolveUrlsInCssAsDataUrls(cssText, baseFolder) {
    const urlPattern = /url\(["']?([^"')]+)["']?\)/g;
    let result = cssText;
    let match;

    // Collect all matches first (to avoid issues with lastIndex during replacement)
    const matches = [];
    while ((match = urlPattern.exec(cssText)) !== null) {
      matches.push({ fullMatch: match[0], url: match[1] });
    }

    for (const { fullMatch, url } of matches) {
      // Skip absolute URLs, data URLs, etc.
      if (url.match(/^(https?:|data:|blob:|asset:|\/\/)/i)) continue;

      const asset = this.findAssetByRelativePath(baseFolder, url);
      if (asset) {
        const dataUrl = await this._getAssetAsDataUrl(asset.id);
        if (dataUrl) {
          result = result.replace(fullMatch, `url("${dataUrl}")`);
        }
      }
    }

    return result;
  }

  /**
   * Generate a link handler script for HTML iframes to enable internal navigation
   * @param {string} assetId - Current HTML asset ID
   * @param {string} baseFolder - Base folder path for relative URL resolution
   * @returns {string} Script tag to inject into HTML
   * @private
   */
  _generateLinkHandlerScript(assetId, baseFolder) {
    // Escape special characters for safe embedding in script
    const escapedAssetId = assetId.replace(/'/g, "\\'");
    const escapedBaseFolder = baseFolder.replace(/'/g, "\\'");

    return `
<script>
(function() {
  document.addEventListener('click', function(e) {
    var link = e.target.closest('a[href]');
    if (!link) return;
    var href = link.getAttribute('href');
    if (!href) return;

    // Skip external links, asset://, blob:// and data:// URLs
    if (/^(https?:|mailto:|javascript:|data:|asset:|blob:)/i.test(href)) return;

    // Handle anchor links within same page (scroll to element)
    if (href.charAt(0) === '#') {
      var target = document.querySelector(href);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }

    // Handle relative HTML links - request parent to resolve
    e.preventDefault();
    window.parent.postMessage({
      type: 'exe-resolve-html-link',
      href: href,
      assetId: '${escapedAssetId}',
      baseFolder: '${escapedBaseFolder}'
    }, '*');
  });
})();
</script>`;
  }

  /**
   * Inject a standalone navigation handler for HTML pages.
   * Used in standalone preview (new tab) where the page must work independently.
   *
   * This stores pre-resolved HTML pages in a JavaScript variable and handles
   * navigation by replacing the entire document content when internal links are clicked.
   * This avoids Chrome's 2MB limit on data URLs in href attributes.
   *
   * @param {string} html - HTML content to inject script into
   * @param {Array<{index: number, url: string, content: string}>} htmlPages - Pre-resolved HTML pages
   * @returns {string} HTML with injected navigation handler
   * @private
   */
  _injectStandaloneNavigationHandler(html, htmlPages) {
    // Serialize pages as JSON for embedding in script
    // Use base64 encoding to avoid issues with quotes/escaping in HTML content
    const pagesData = htmlPages.map(p => ({
      index: p.index,
      url: p.url,
      // Base64 encode the content to avoid escaping issues
      contentBase64: btoa(unescape(encodeURIComponent(p.content)))
    }));

    const pagesJson = JSON.stringify(pagesData);

    const navScript = `
<script>
(function() {
  // Pre-resolved HTML pages (base64 encoded to avoid escaping issues)
  var exeNavPages = ${pagesJson};

  // Decode base64 content
  function decodeContent(base64) {
    return decodeURIComponent(escape(atob(base64)));
  }

  // Navigate to a pre-resolved page by replacing document content
  function navigateToPage(pageIndex) {
    var page = exeNavPages.find(function(p) { return p.index === pageIndex; });
    if (!page) {
      console.warn('[StandaloneNav] Page not found:', pageIndex);
      return false;
    }

    var content = decodeContent(page.contentBase64);
    console.log('[StandaloneNav] Navigating to:', page.url);

    // Replace the entire document with the new content
    // Using document.open/write/close to completely replace the page
    document.open();
    document.write(content);
    document.close();

    return true;
  }

  // Handle clicks on internal navigation links
  document.addEventListener('click', function(e) {
    var link = e.target.closest('a[data-exe-nav]');
    if (!link) return;

    var pageIndex = parseInt(link.getAttribute('data-exe-nav'), 10);
    if (isNaN(pageIndex)) return;

    e.preventDefault();
    e.stopPropagation();

    navigateToPage(pageIndex);
  });

  // Handle hash-based navigation (for back button support)
  window.addEventListener('hashchange', function() {
    var hash = window.location.hash;
    var match = hash.match(/^#exe-nav-(\\d+)$/);
    if (match) {
      var pageIndex = parseInt(match[1], 10);
      navigateToPage(pageIndex);
    }
  });

  console.log('[StandaloneNav] Navigation handler initialized with', exeNavPages.length, 'pages');
})();
</script>`;

    // Inject before </body> or at the end
    if (html.includes('</body>')) {
      return html.replace('</body>', navScript + '</body>');
    }
    return html + navScript;
  }

  // =========================================================================
  // Hash and Deduplication
  // =========================================================================

  /**
   * Find asset by hash (for deduplication)
   * Uses Yjs metadata for fast lookup
   * @param {string} hash - SHA-256 hash
   * @returns {Promise<Object|null>}
   */
  async findByHash(hash) {
    // Search in Yjs metadata
    const assets = this.getAllAssetsMetadata();
    const match = assets.find(a => a.hash === hash);

    if (match) {
      // Get blob from memory if needed
      const blob = await this.getBlob(match.id);
      return {
        ...match,
        projectId: this.projectId,
        blob
      };
    }

    return null;
  }

  /**
   * Get assets pending upload with blobs loaded.
   * Loads blobs for ALL pending assets. For memory-efficient uploads,
   * prefer getPendingAssetsMetadata() + getPendingAssetsBatch().
   * @returns {Promise<Array>}
   */
  async getPendingAssets() {
    const pendingMetadata = this.getPendingAssetsMetadata();
    if (pendingMetadata.length === 0) return [];
    return this.getPendingAssetsBatch(pendingMetadata);
  }

  /**
   * Load blobs for a specific batch of asset IDs.
   * Used for memory-efficient streaming uploads — load blobs only when needed.
   * @param {Array<Object>} metadataList - Array of metadata objects (from getPendingAssetsMetadata)
   * @returns {Promise<Array>} Array of assets with blobs loaded
   */
  async getPendingAssetsBatch(metadataList, options = {}) {
    const { restoreToMemory = true } = options;
    const assets = [];
    for (const meta of metadataList) {
      const blob = await this.getBlob(meta.id, { restoreToMemory });
      if (blob) {
        assets.push({
          ...meta,
          projectId: this.projectId,
          blob
        });
      } else {
        Logger.log(`[AssetManager] Pending asset ${meta.id.substring(0, 8)}... has no local blob (batch)`);
      }
    }
    return assets;
  }

  /**
   * Mark asset as uploaded in Yjs metadata
   * @param {string} id - Asset UUID
   * @returns {Promise<void>}
   */
  async markAssetUploaded(id) {
    const metadata = this.getAssetMetadata(id);
    if (!metadata) {
      console.warn(`[AssetManager] Cannot mark asset ${id} as uploaded: not found in Yjs`);
      return;
    }

    // Update metadata in Yjs
    this.setAssetMetadata(id, {
      ...metadata,
      uploaded: true
    });
    this.locallySavedAssetIds.delete(id);

    // Evict from memory cache - blob is safely on server + Cache API
    this.releaseUploadedBlob(id);

    Logger.log(`[AssetManager] Marked ${id.substring(0, 8)}... as uploaded via Yjs`);
  }

  /**
   * Evict a blob from the in-memory cache.
   * The blob remains available via Cache API fallback in getBlob().
   * @param {string} id - Asset UUID
   */
  evictFromMemoryCache(id) {
    this.releaseUploadedBlob(id);
  }

  /**
   * Release a blob from the in-memory blobCache after successful upload.
   * Keeps blobURLCache intact so existing blob:// URLs in the editor remain valid.
   * Cache API entry is intentionally preserved — getBlob() needs it as fallback
   * for post-save operations (export, preview, re-rendering).
   * Cache API is cleaned up on project close via cleanup().
   * @param {string} id - Asset UUID
   */
  releaseUploadedBlob(id) {
    if (this.blobCache.has(id)) {
      this.blobCache.delete(id);
      Logger.log(`[AssetManager] Released blob from memory for ${id.substring(0, 8)}...`);
    }
  }

  /**
   * Get metadata-only for pending (not yet uploaded) assets.
   * Unlike getPendingAssets(), this does NOT load blobs into memory.
   * @returns {Array} Array of metadata objects (no blob property)
   */
  getPendingAssetsMetadata() {
    const allMetadata = this.getAllAssetsMetadata();
    return allMetadata
      .filter(a => a.uploaded === false)
      .map(meta => ({ ...meta, projectId: this.projectId }));
  }

  /**
   * Insert image file
   *
   * Flow:
   * 1. Read file as blob
   * 2. Calculate SHA-256 hash
   * 3. Generate deterministic ID from hash (content-addressable)
   * 4. Check if already exists (same content = same ID)
   * 5. Store in memory with uploaded=false
   * 6. Return asset:// URL
   *
   * @param {File} file - Image file
   * @param {Object} [options] - Optional settings
   * @param {string} [options.folderPath=''] - Folder path for organizing assets
   * @param {boolean} [options.forceNewId=false] - Force a new random ID (for duplicates)
   * @returns {Promise<string>} asset:// URL
   */
  async insertImage(file, options = {}) {
    const folderPath = options.folderPath || '';
    const forceNewId = options.forceNewId || false;
    Logger.log(`[AssetManager] Inserting image: ${file.name} (${file.size} bytes, ${file.type})${folderPath ? ` in folder: ${folderPath}` : ''}${forceNewId ? ' (forceNewId)' : ''}`);
    Logger.log(`[AssetManager] Current projectId: ${this.projectId}`);

    // 1. Create blob
    const blob = new Blob([await file.arrayBuffer()], { type: file.type });

    // 2. Calculate hash
    const hash = await this.calculateHash(blob);
    Logger.log(`[AssetManager] Hash: ${hash.substring(0, 16)}...`);

    // 3. Generate ID - random for duplicates, content-addressable otherwise
    const assetId = forceNewId ? crypto.randomUUID() : this.hashToUUID(hash);
    Logger.log(`[AssetManager] ${forceNewId ? 'Random' : 'Content-addressable'} ID: ${assetId}`);

    // 4. Check if already exists (same content = same ID) - skip for forceNewId
    const existing = forceNewId ? null : await this.getAsset(assetId);
    if (existing) {
      // Check if blob ACTUALLY belongs to current project (not just metadata)
      // getAsset() always returns projectId: this.projectId, so we need to check the raw record
      const blobRecord = await this.getBlobRecord(assetId);
      const blobIsForCurrentProject = blobRecord && blobRecord.projectId === this.projectId;

      if (blobIsForCurrentProject && existing.blob) {
        // Asset with blob exists for THIS project - safe to skip
        // Ensure blob URL is in cache for immediate availability
        if (!this.blobURLCache.has(assetId)) {
          const blobUrl = await this._displayBlobURLForAsset(existing);
          this.blobURLCache.set(assetId, blobUrl);
          this.reverseBlobCache.set(blobUrl, assetId);
          Logger.log(`[AssetManager] Cached existing blob URL for ${assetId}`);
        }
        // Update folder path if needed
        if (folderPath && existing.folderPath !== folderPath) {
          existing.folderPath = folderPath;
          await this.putAsset(existing);
          Logger.log(`[AssetManager] Updated folderPath for existing asset: ${assetId}`);
        }
        Logger.log(`[AssetManager] Asset already exists for this project: ${assetId}`);
        return this.getAssetUrl(assetId, existing.filename || file.name);
      }

      // Asset exists but blob is NOT for current project (or no blob at all)
      // Store blob for current project (putAsset will overwrite with new projectId)
      Logger.log(`[AssetManager] Storing blob for current project: ${assetId.substring(0, 8)}... (was: ${blobRecord?.projectId?.substring(0, 8) || 'none'})`);
      const newAsset = {
        id: assetId,
        projectId: this.projectId,
        blob: existing.blob || blob, // Use existing blob if available, else new blob
        mime: file.type || this.getMimeType(file.name),
        hash: hash,
        size: blob.size,
        uploaded: false,
        createdAt: new Date().toISOString(),
        filename: file.name,
        folderPath: folderPath || ''
      };
      await this.putAsset(newAsset);

      // Cache blob URL (subtitle-aware; see _displayBlobURLForAsset)
      const blobUrl = await this._displayBlobURLForAsset(newAsset);
      this.blobURLCache.set(assetId, blobUrl);
      this.reverseBlobCache.set(blobUrl, assetId);

      // Announce to peers
      this._scheduleAssetAvailabilityAnnouncement('insertImage:reused-asset');

      return this.getAssetUrl(assetId, file.name);
    }

    // 5. Create new asset
    const asset = {
      id: assetId,
      projectId: this.projectId,
      blob: blob,
      mime: file.type || this.getMimeType(file.name),
      hash: hash,
      size: blob.size,
      uploaded: false,
      createdAt: new Date().toISOString(),
      filename: file.name,
      folderPath: folderPath
    };

    await this.putAsset(asset);
    Logger.log(`[AssetManager] Stored new asset ${assetId}`);

    // 6. Add to blob URL cache immediately for instant availability
    //    (subtitle-aware; see _displayBlobURLForAsset)
    const blobUrl = await this._displayBlobURLForAsset(asset);
    this.blobURLCache.set(assetId, blobUrl);
    this.reverseBlobCache.set(blobUrl, assetId);
    Logger.log(`[AssetManager] Cached blob URL for ${assetId}`);

    // 7. Announce new asset to server so peers can request it
    // Use deferred call to keep insert flow responsive.
    this._scheduleAssetAvailabilityAnnouncement('insertImage:new-asset');

    // 8. Return asset:// URL with extension only (e.g., asset://uuid.jpg)
    return this.getAssetUrl(assetId, file.name);
  }

  /**
   * Extract asset ID from asset:// URL
   * Handles multiple formats:
   * - New format: asset://uuid.ext (e.g., asset://abc123.jpg)
   * - Legacy format: asset://uuid/path (e.g., asset://abc123/images/photo.jpg)
   * - Simple format: asset://uuid
   *
   * @param {string} assetUrl
   * @returns {string} Asset UUID
   */
  extractAssetId(assetUrl) {
    let path = assetUrl.replace('asset://', '');

    // Handle corrupted URLs like "asset//uuid/file.png" (double protocol, missing colon)
    // These can occur from buggy import code that double-prefixes asset URLs
    if (path.startsWith('asset//') || path.startsWith('asset/')) {
      // Extract UUID from corrupted path: skip the "asset/" or "asset//" prefix
      const match = path.match(/asset\/+([a-f0-9-]{36})/i);
      if (match) {
        console.warn(`[AssetManager] Sanitizing corrupted asset URL: asset://${path}`);
        return match[1];
      }
    }

    // Check for new format: uuid.ext (dot before slash means extension, not path)
    // UUID pattern: 36 chars with hyphens (e.g., abc12345-1234-1234-1234-123456789012)
    const uuidMatch = path.match(/^([a-f0-9-]{36})(?:\.[a-z0-9]+)?$/i);
    if (uuidMatch) {
      return uuidMatch[1];
    }

    // Legacy format: uuid/path - take first part before slash
    const slashIndex = path.indexOf('/');
    if (slashIndex > 0) {
      return path.substring(0, slashIndex);
    }

    // Simple format: just uuid (may include extension like uuid.jpg)
    const dotIndex = path.indexOf('.');
    return dotIndex > 0 ? path.substring(0, dotIndex) : path;
  }

  /**
   * Sanitize a potentially corrupted asset URL
   * Handles cases like "asset://asset//uuid/file.png" that occur from buggy imports
   * @param {string} assetUrl - Potentially corrupted asset URL
   * @returns {string} Sanitized asset URL or original if already valid
   */
  sanitizeAssetUrl(assetUrl) {
    if (!assetUrl || !assetUrl.startsWith('asset://')) {
      return assetUrl;
    }

    const path = assetUrl.replace('asset://', '');

    // Check for corrupted URLs with double protocol (asset://asset//...)
    if (path.startsWith('asset//') || path.startsWith('asset/')) {
      // Extract UUID and filename from corrupted path
      const match = path.match(/asset\/+([a-f0-9-]{36})(?:\/(.+))?/i);
      if (match) {
        const uuid = match[1];
        const filename = match[2] || '';
        // Use new simplified format: asset://uuid.ext
        const sanitized = this.getAssetUrl(uuid, filename);
        console.warn(`[AssetManager] Sanitized corrupted URL: ${assetUrl} -> ${sanitized}`);
        return sanitized;
      }
    }

    return assetUrl;
  }

  /**
   * Resolve asset:// URL to blob:// URL for display
   * @param {string} assetUrl - asset://uuid or asset://uuid/filename
   * @returns {Promise<string|null>} blob:// URL or null
   */
  async resolveAssetURL(assetUrl) {
    // Extract ID from asset://uuid or asset://uuid/filename
    const assetId = this.extractAssetId(assetUrl);
    if (!assetId) {
      console.warn('[AssetManager] Invalid asset URL:', assetUrl);
      return null;
    }

    // Check cache first (using synced method to ensure reverseBlobCache consistency)
    const cachedBlobUrl = this.getBlobURLSynced(assetId);
    if (cachedBlobUrl) {
      return cachedBlobUrl;
    }

    // Load from memory
    const asset = await this.getAsset(assetId);
    if (!asset) {
      console.warn(`[AssetManager] Asset not found: ${assetId}`);
      return null;
    }
    if (!asset.blob || typeof asset.blob.arrayBuffer !== 'function') {
      Logger.log(`[AssetManager] Asset ${assetId.substring(0, 8)}... has metadata but no local blob`);
      return null;
    }

    // Create blob URL (with fallback to data URL if blocked by extensions)
    const blobURL = await this._displayBlobURLForAsset(asset);

    // Cache both directions
    this.blobURLCache.set(assetId, blobURL);
    this.reverseBlobCache.set(blobURL, assetId);

    Logger.log(`[AssetManager] Resolved ${assetId.substring(0, 8)}... → blob URL`);
    return blobURL;
  }

  /**
   * Resolve asset:// URL synchronously (from cache only)
   * @param {string} assetUrl - asset://uuid or asset://uuid/filename
   * @returns {string|null} blob:// URL or null
   */
  resolveAssetURLSync(assetUrl) {
    const assetId = this.extractAssetId(assetUrl);
    return this.getBlobURLSynced(assetId) || null;
  }

  /**
   * Get blob URL from cache, ensuring reverseBlobCache is synced.
   * This is critical for convertBlobUrlsToAssetUrls to work correctly.
   * @param {string} assetId - Asset ID
   * @returns {string|undefined} Blob URL or undefined
   */
  getBlobURLSynced(assetId) {
    const blobUrl = this.blobURLCache.get(assetId);
    if (blobUrl && !this.reverseBlobCache.has(blobUrl)) {
      // Sync reverseBlobCache - ensures convertBlobUrlsToAssetUrls can find it
      this.reverseBlobCache.set(blobUrl, assetId);
      Logger.log(`[AssetManager] Synced reverseBlobCache for ${assetId.substring(0, 8)}...`);
    }
    return blobUrl;
  }

  /**
   * Cached display URL for an asset, created on the spot for synchronous UI
   * code. Goes through the same inert display copy as _displayBlobURLForAsset.
   * An SVG needs the async sanitizer: this returns undefined, so the caller
   * marks its element as loading (data-asset-id), and one sanitize pass per
   * asset then updates those elements through updateDomImagesForAsset.
   * @param {{id: string, mime?: string, blob?: Blob}} asset
   * @returns {string|undefined} URL, or undefined when it is not ready yet
   */
  getDisplayBlobURLSync(asset) {
    const cached = this.getBlobURLSynced(asset.id);
    if (cached || !asset.blob) return cached;
    const inert = this._inertDisplayBlobSync(asset.blob, asset.mime);
    if (!inert) {
      if (!this.pendingDisplayURLs.has(asset.id)) {
        this.pendingDisplayURLs.add(asset.id);
        this.updateDomImagesForAsset(asset.id)
          .catch(error => console.warn(`[AssetManager] Could not show sanitized SVG ${asset.id}:`, error))
          .finally(() => this.pendingDisplayURLs.delete(asset.id));
      }
      return undefined;
    }
    const blobUrl = this.createBlobURLSync(inert);
    if (blobUrl) {
      this.blobURLCache.set(asset.id, blobUrl);
      this.reverseBlobCache.set(blobUrl, asset.id);
    }
    return blobUrl;
  }

  /**
   * URL to open an asset on its own (new tab): HTML gets the opaque-frame page,
   * anything else its display URL.
   * @param {string} assetId
   * @returns {Promise<string|null>}
   */
  async resolveViewerURL(assetId) {
    const metadata = this.getAssetMetadata(assetId);
    if (metadata && this._isHtmlAsset(metadata.mime, metadata.filename)) {
      return this.resolveHtmlWithAssets(assetId);
    }
    return this.resolveAssetURL(`asset://${assetId}`);
  }

  /**
   * Resolve all asset:// URLs in HTML string
   * @param {string} html - HTML with asset:// references
   * @param {Object} options - Options
   * @param {AssetWebSocketHandler} options.wsHandler - WebSocket handler for fetching missing assets
   * @param {boolean} options.addTrackingAttrs - Add data-asset-id attributes for DOM updates
   * @returns {Promise<string>} HTML with blob:// URLs
   */
  async resolveHTMLAssets(html, options = {}) {
    if (!html) return html;

    const { wsHandler = null, addTrackingAttrs = false } = options;

    // Find all asset:// references
    // Supports formats:
    //   - asset://uuid (plain UUID)
    //   - asset://uuid.ext (new simplified format)
    //   - asset://uuid/path/file.ext (legacy format with path)
    //   - asset://asset//uuid/file (corrupted URLs from buggy imports)
    // NOTE: Filename part can contain spaces, so we match until quote character
    // Note: [^"'\\&] excludes quotes, backslash, AND ampersand to avoid matching:
    //   - JSON escape sequences (backslash)
    //   - HTML entities like &quot; in data-idevice-json-data attributes (ampersand)
    const assetRegex = /asset:\/\/(?:asset\/+)?([a-f0-9-]+)(?:\.[a-z0-9]+|\/[^"'\\&]+)?/gi;
    const matches = [...html.matchAll(assetRegex)];

    if (matches.length === 0) return html;

    Logger.log(`[AssetManager] Resolving ${matches.length} asset references`);

    // OPTIMIZATION: Resolve all assets IN PARALLEL instead of sequentially
    const resolutions = await Promise.all(
      matches.map(async (match) => {
        const assetUrl = match[0]; // Full URL: asset://uuid or asset://uuid/filename (possibly corrupted)
        const assetId = match[1];  // Just the UUID (extracted from possibly corrupted URL)
        const blobURL = await this.resolveAssetURL(assetUrl);
        return { assetUrl, assetId, blobURL };
      })
    );

    // Build replacement map and track missing assets
    const replacements = new Map();
    const placeholder = this.generatePlaceholder('Loading...', 'loading');
    const trackingAssetIds = new Set();

    for (const { assetUrl, assetId, blobURL } of resolutions) {
      if (blobURL) {
        replacements.set(assetUrl, blobURL);
      } else {
        // Asset not found - use loading placeholder
        replacements.set(assetUrl, placeholder);

        // Trigger background fetch if handler available
        if (wsHandler && !this.pendingFetches.has(assetId)) {
          this.pendingFetches.add(assetId);
          wsHandler.requestAsset(assetId).finally(() => {
            this.pendingFetches.delete(assetId);
          });
        }
      }

      // Collect asset IDs for tracking attributes
      if (addTrackingAttrs) {
        trackingAssetIds.add(assetId);
      }
    }

    // OPTIMIZATION: Single-pass replacement using regex instead of multiple split/join
    let resolvedHTML = html;
    if (replacements.size > 0) {
      const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(
        Array.from(replacements.keys()).map(escapeRegex).join('|'),
        'g'
      );
      resolvedHTML = resolvedHTML.replace(pattern, (match) => replacements.get(match) || match);
    }

    // Add tracking attributes for DOM updates (for img tags)
    if (addTrackingAttrs && trackingAssetIds.size > 0) {
      // Single regex to find all img tags and add data-asset-id if missing
      for (const assetId of trackingAssetIds) {
        const imgRegex = new RegExp(`<img([^>]*)(src=["'][^"']*${assetId}[^"']*["'])`, 'gi');
        resolvedHTML = resolvedHTML.replace(imgRegex, (fullMatch, before, srcAttr) => {
          // Check if already has data-asset-id
          if (before.includes('data-asset-id')) {
            return fullMatch;
          }
          return `<img${before}data-asset-id="${assetId}" ${srcAttr}`;
        });
      }
    }

    // Preserve data-asset-url for anchor elements linking to HTML assets
    // This allows the preview panel to detect HTML links and show a warning
    // Look for <a> tags with href pointing to blob:// URLs that were originally HTML assets
    for (const { assetUrl, blobURL } of resolutions) {
      if (!blobURL) continue;
      // Check if this was an HTML asset by looking at the original URL
      if (/\.html?$/i.test(assetUrl)) {
        // Find anchor elements with this blob URL and add data-asset-url if not present
        const escapedBlobUrl = blobURL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // Match: <a ... href="blob:..." ...> but NOT already having data-asset-url
        const anchorRegex = new RegExp(
          `(<a\\s[^>]*href=["'])${escapedBlobUrl}(["'][^>]*)(>)`,
          'gi'
        );
        resolvedHTML = resolvedHTML.replace(anchorRegex, (fullMatch, before, afterHref, closeTag) => {
          // Check if already has data-asset-url
          if (fullMatch.includes('data-asset-url')) {
            return fullMatch;
          }
          // Add data-asset-url attribute before closing >
          return `${before}${blobURL}${afterHref} data-asset-url="${assetUrl}"${closeTag}`;
        });
      }
    }

    return resolvedHTML;
  }

  /**
   * Track assets that need to be fetched from server
   * @type {Set<string>}
   */
  missingAssets = new Set();

  /**
   * Track failed asset downloads to prevent infinite retry loops
   * Maps assetId -> { count: number, lastAttempt: number, permanent: boolean }
   * @type {Map<string, {count: number, lastAttempt: number, permanent: boolean}>}
   */
  failedAssets = new Map();

  /**
   * Maximum retry attempts for failed downloads
   */
  static MAX_DOWNLOAD_RETRIES = 3;

  /**
   * Minimum time between retry attempts (ms)
   */
  static RETRY_COOLDOWN = 30000; // 30 seconds

  /**
   * Resolve all asset:// URLs synchronously (from cache only)
   * If asset is missing, uses a placeholder and marks it for download
   * @param {string} html
   * @param {Object} options
   * @param {boolean} options.usePlaceholder - Use placeholder for missing (default true)
   * @param {boolean} options.addTracking - Add data-asset-id for DOM updates (default true)
   * @returns {string}
   */
  resolveHTMLAssetsSync(html, options = {}) {
    if (!html) return html;

    const { usePlaceholder = true, addTracking = true } = options;

    let resolvedHTML = html;

    // Phase 1: Handle <img> tags with asset:// src specially (to add correct tracking per asset)
    // This regex captures: beforeSrc, quote, full assetUrl, assetId, afterSrc
    // Also handles corrupted URLs like asset://asset//uuid/filename
    // Supports both formats: asset://uuid.ext (new) and asset://uuid/path (legacy)
    // Note: [^"'&] excludes ampersand for HTML entities in JSON data attributes
    const imgAssetRegex = /(<img[^>]*?)src=(["'])(asset:\/\/(?:asset\/+)?([a-f0-9-]+)(?:\.[a-z0-9]+)?(?:\/[^"'&]+)?)\2([^>]*>)/gi;

    resolvedHTML = resolvedHTML.replace(imgAssetRegex, (fullMatch, beforeSrc, quote, assetUrl, assetId, afterSrc) => {
      const blobURL = this.getBlobURLSynced(assetId);

      if (blobURL) {
        // Asset available - just replace URL
        return `${beforeSrc}src=${quote}${blobURL}${quote}${afterSrc}`;
      }

      // Asset not in cache - mark as missing
      this.missingAssets.add(assetId);

      if (usePlaceholder) {
        const placeholder = this.generatePlaceholder('Loading...', 'loading');

        if (addTracking) {
          // Add tracking only if not already present
          const hasTracking = beforeSrc.includes('data-asset-id') || afterSrc.includes('data-asset-id');
          if (!hasTracking) {
            return `${beforeSrc}src=${quote}${placeholder}${quote} data-asset-id="${assetId}" data-asset-loading="true"${afterSrc}`;
          }
        }
        return `${beforeSrc}src=${quote}${placeholder}${quote}${afterSrc}`;
      }

      return fullMatch;
    });

    // Phase 1.5: Handle iframe HTML assets specially
    // HTML iframes need resolveHtmlWithAssets() to resolve internal CSS/JS/images.
    // Since this is a sync method and resolveHtmlWithAssets() is async, we mark them
    // with data-mce-html and keep the asset:// URL for MutationObserver to handle.
    // Pattern: <iframe ... src="asset://uuid.html" ...>
    const iframeHtmlRegex = /(<iframe[^>]*?)src=(["'])(asset:\/\/(?:asset\/+)?([a-f0-9-]+)(?:\.html?)(?:\/[^"'&]+)?)\2([^>]*>)/gi;

    resolvedHTML = resolvedHTML.replace(iframeHtmlRegex, (fullMatch, beforeSrc, quote, assetUrl, assetId, afterSrc) => {
      // Check if this is really an HTML asset
      const metadata = this.getAssetMetadata(assetId);
      const isHtml = metadata && this._isHtmlAsset(metadata.mime, metadata.filename);

      if (isHtml) {
        // Keep asset:// URL - MutationObserver in asset_url_resolver.js will handle it
        // Add data-mce-html attribute to signal it's an HTML iframe
        const hasHtmlAttr = beforeSrc.includes('data-mce-html') || afterSrc.includes('data-mce-html');
        if (!hasHtmlAttr) {
          return `${beforeSrc}src=${quote}${assetUrl}${quote} data-mce-html="true"${afterSrc}`;
        }
        return fullMatch; // Already marked, keep as-is
      }

      // Not HTML, let Phase 2 handle it
      return fullMatch;
    });

    // Phase 1.75: Handle <a> tags with asset:// hrefs
    // Add download="filename" for non-image files so the browser uses the original name.
    // Images are skipped to preserve lightbox behavior.
    // Pattern: <a ... href="asset://uuid/filename" ...>...</a>  (self-closing not valid for <a>)
    const anchorAssetRegex = /(<a\b[^>]*?)href=(["'])(asset:\/\/(?:asset\/+)?([a-f0-9-]+)(?:\.[a-z0-9]+)?(?:\/([^"'&]+))?)\2([^>]*>)([\s\S]*?)(<\/a>)/gi;

    resolvedHTML = resolvedHTML.replace(anchorAssetRegex, (fullMatch, beforeHref, quote, assetUrl, assetId, urlFilename, afterHref, content, closingTag) => {
      const blobURL = this.blobURLCache.get(assetId);
      const resolvedUrl = blobURL || (usePlaceholder ? this.generatePlaceholder('Loading...', 'loading') : assetUrl);

      if (!blobURL) {
        this.missingAssets.add(assetId);
      }

      // Determine filename: prefer metadata, fallback to URL path
      const metadata = this.getAssetMetadata(assetId);
      let filename = metadata?.filename;
      if (!filename && urlFilename) {
        try { filename = decodeURIComponent(urlFilename); } catch { filename = urlFilename; }
      }

      // Add download attribute for non-image files
      let downloadAttr = '';
      if (filename && !this._isImageAsset(metadata?.mime, filename)) {
        downloadAttr = ` download="${filename.replace(/"/g, '&quot;')}"`;
      }

      // Fix corrupted text content: if anchor text is an asset:// URL (no child HTML elements),
      // replace it with the filename. This recovers documents where blob URLs were saved as text.
      let resolvedContent = content;
      if (filename && !content.includes('<') && /^\s*asset:\/\//.test(content)) {
        resolvedContent = filename;
      }

      return `${beforeHref}href=${quote}${resolvedUrl}${quote}${downloadAttr}${afterHref}${resolvedContent}${closingTag}`;
    });

    // Phase 2: Handle any remaining asset:// URLs (video, audio, background-image, etc.)
    // These won't have img-specific tracking but will still be resolved
    // Also handles corrupted URLs like asset://asset//uuid/filename
    // Supports both formats: asset://uuid.ext (new) and asset://uuid/path (legacy)
    // Note: [^"'\\] excludes quotes AND backslash to avoid matching JSON escape sequences
    const assetRegex = /asset:\/\/(?:asset\/+)?([a-f0-9-]+)(?:\.[a-z0-9]+)?(\/[^"'\\]+)?/gi;

    resolvedHTML = resolvedHTML.replace(assetRegex, (fullMatch, assetId) => {
      // Skip if this URL was already handled in Phase 1.5 (HTML iframe)
      // Check if it's part of a preserved iframe src attribute
      const metadata = this.getAssetMetadata(assetId);
      if (metadata && this._isHtmlAsset(metadata.mime, metadata.filename)) {
        // This is an HTML asset - keep asset:// URL for MutationObserver
        return fullMatch;
      }

      const blobURL = this.blobURLCache.get(assetId);
      if (blobURL) {
        return blobURL;
      }

      // Mark as missing for download
      this.missingAssets.add(assetId);

      if (usePlaceholder) {
        return this.generatePlaceholder('Loading...', 'loading');
      }
      return fullMatch;
    });

    return resolvedHTML;
  }

  /**
   * Convert blob:// URLs back to asset:// references
   * Called before saving to Y.Doc
   *
   * Uses data-asset-id attribute as the primary source for asset ID.
   * Falls back to reverseBlobCache if data-asset-id is not present.
   *
   * @param {string} html
   * @returns {string}
   */
  convertBlobURLsToAssetRefs(html) {
    if (!html || typeof html !== 'string') return html;

    let convertedHTML = html;
    let conversions = 0;
    const logWarn = typeof Logger?.warn === 'function' ? Logger.warn.bind(Logger) : console.warn.bind(console);
    const getCanonicalAssetUrl = (rawAssetId) => {
      if (!rawAssetId) return '';

      let assetId = rawAssetId;
      if (assetId.startsWith('asset://')) {
        assetId = this.extractAssetId(assetId);
      }
      if (!assetId) return '';

      const metadata = this.getAssetMetadata?.(assetId);
      const filename = metadata?.filename || metadata?.name;
      if (typeof this.getAssetUrl === 'function') {
        return this.getAssetUrl(assetId, filename);
      }
      return `asset://${assetId}`;
    };

    // Strategy 1: Find img/video/audio tags with blob: src and data-asset-id attribute
    // This is the RELIABLE way - data-asset-id is set when inserting from MediaLibrary
    // Use \s+ after tag name and non-greedy ([^>]*?) to properly match attributes before src
    const tagRegex = /<(img|video|audio|source)\s+([^>]*?)src=(["'])(blob:[^"']+)\3([^>]*)>/gi;

    // Use arrow function to preserve 'this' context for reverseBlobCache access
    const replaceCallback = (match, tagName, before, quote, blobUrl, after) => {
      // Look for data-asset-id in the attributes
      const fullAttrs = before + after;
      const assetIdMatch = fullAttrs.match(/data-asset-id=(["'])([^"']+)\1/i);

      if (assetIdMatch) {
        const assetUrl = getCanonicalAssetUrl(assetIdMatch[2]);
        if (!assetUrl) {
          logWarn(`[AssetManager] Cannot recover blob URL from invalid data-asset-id, clearing: ${blobUrl.substring(0, 50)}...`);
          return match.replace(blobUrl, '');
        }
        conversions++;
        Logger.log(`[AssetManager] Converted blob→asset via data-asset-id: ${assetUrl.substring(8, 16)}...`);
        return `<${tagName}${before} src=${quote}${assetUrl}${quote}${after}>`;
      }

      // Strategy 2: Fall back to reverseBlobCache lookup
      const assetUrl = getCanonicalAssetUrl(this.reverseBlobCache.get(blobUrl));
      if (assetUrl) {
        conversions++;
        Logger.log(`[AssetManager] Converted blob→asset via cache: ${assetUrl.substring(8, 16)}...`);
        return match.replace(blobUrl, assetUrl);
      }

      // Could not convert - clear the invalid blob URL so it is not persisted
      logWarn(`[AssetManager] Cannot recover blob URL, clearing: ${blobUrl.substring(0, 50)}...`);
      return match.replace(blobUrl, '');
    };

    convertedHTML = convertedHTML.replace(tagRegex, replaceCallback);

    // Strategy 3: Handle any remaining blob URLs not in img/video/audio tags (e.g., in CSS or other attributes)
    // Use reverseBlobCache for these
    for (const [blobURL, assetId] of this.reverseBlobCache.entries()) {
      if (convertedHTML.includes(blobURL)) {
        const escapedBlobURL = blobURL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const assetUrl = getCanonicalAssetUrl(assetId);
        if (assetUrl) {
          convertedHTML = convertedHTML.replace(new RegExp(escapedBlobURL, 'g'), assetUrl);
          conversions++;
        }
      }
    }

    convertedHTML = convertedHTML.replace(/blob:https?:\/\/[^"'\s)]+/g, (blobUrl) => {
      logWarn(`[AssetManager] Cannot recover blob URL, clearing: ${blobUrl.substring(0, 50)}...`);
      return '';
    });

    if (conversions > 0) {
      Logger.log(`[AssetManager] convertBlobURLsToAssetRefs: ${conversions} conversion(s) made`);
    }

    return convertedHTML;
  }

  /**
   * Convert data-asset-url attributes to src
   * When assets are inserted via FileManager, they use:
   *   <img src="data:..." data-asset-url="asset://uuid">
   * This converts them to:
   *   <img src="asset://uuid">
   * @param {string} html
   * @returns {string}
   */
  convertDataAssetUrlToSrc(html) {
    if (!html) return html;

    // Match elements with data-asset-url attribute
    // Handles img, video, audio, a tags
    const regex = /(<(?:img|video|audio|source)[^>]*?)(?:src|href)=(["'])([^"']*)\2([^>]*?)data-asset-url=(["'])([^"']+)\5([^>]*>)/gi;

    let result = html.replace(regex, (match, beforeSrc, quote1, oldSrc, middle, quote2, assetUrl, afterAttr) => {
      // Replace src with asset URL and remove data-asset-url attribute
      return `${beforeSrc}src=${quote1}${assetUrl}${quote1}${middle}${afterAttr}`;
    });

    const assetSrcRegex = /(<(?:audio|video|iframe)[^>]*?)src=(["'])([^"']*)\2([^>]*?)data-asset-src=(["'])([^"']+)\5([^>]*>)/gi;

    result = result.replace(assetSrcRegex, (match, beforeSrc, quote1, oldSrc, middle, quote2, assetUrl, afterAttr) => {
      return `${beforeSrc}src=${quote1}${assetUrl}${quote1}${middle}${afterAttr}`;
    });

    return result;
  }

  /**
   * Prepare HTML content for syncing to Yjs
   * Converts blob:// URLs and data-asset-url attributes to asset:// references
   * @param {string} html - HTML with blob:// or data: URLs
   * @returns {string} HTML with asset:// references
   */
  prepareHtmlForSync(html) {
    if (!html) return html;

    // Step 1: Convert data-asset-url attributes to src
    let prepared = this.convertDataAssetUrlToSrc(html);

    // Step 2: Convert any remaining blob:// URLs to asset:// refs
    prepared = this.convertBlobURLsToAssetRefs(prepared);

    // Strip data-asset-src from img elements — runtime tracking attr set by
    // resolveAssetUrlsInEditor; if persisted, it blocks resolution on next edit.
    prepared = prepared.replace(/(<img\b[^>]*)\s+data-asset-src=(["'])[^"']*\2/gi, '$1');

    return prepared;
  }

  /**
   * Prepare JSON content for syncing to Yjs
   * Converts blob:// URLs to asset:// references in JSON strings (jsonProperties)
   *
   * This centralizes blob URL recovery that was previously done in individual iDevices
   * (e.g., image-gallery, map, quick-questions). When iDevices save their data,
   * blob:// URLs may be incorrectly stored instead of asset:// URLs. Since blob://
   * URLs are ephemeral (expire when page reloads), this method converts them back
   * to persistent asset:// URLs before saving to Yjs.
   *
   * @param {string} json - JSON string that may contain blob:// URLs
   * @returns {string} JSON with asset:// references
   */
  prepareJsonForSync(json) {
    if (!json || typeof json !== 'string') return json;
    if (!json.includes('blob:')) return json;

    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch {
      // A payload we cannot parse is one we cannot rewrite safely. Hand it back
      // untouched rather than guessing at its structure.
      Logger.warn('[AssetManager] JSON: payload is not valid JSON, leaving blob URLs untouched');
      return json;
    }

    return JSON.stringify(this.replaceBlobUrlsInValue(parsed));
  }

  /**
   * Replace every blob: URL found in the strings of a parsed jsonProperties tree.
   *
   * Walks the parsed value rather than rewriting the serialized JSON. A blob URL
   * inside an HTML attribute is serialized as src=\"blob:...\", so a textual
   * rewrite consumes the backslash that escapes the closing quote and silently
   * corrupts the payload — that is issue #2177.
   *
   * @param {*} value - Parsed JSON value (object, array, string or primitive)
   * @returns {*} The value with blob URLs replaced by asset:// references
   */
  replaceBlobUrlsInValue(value) {
    if (typeof value === 'string') {
      return value.replace(BLOB_URL_IN_TEXT, (blobUrl) => {
        // Try to recover asset ID from reverseBlobCache
        const assetId = this.reverseBlobCache.get(blobUrl);
        if (assetId) {
          Logger.log(`[AssetManager] JSON: Converted blob→asset: ${assetId.substring(0, 8)}...`);
          return `asset://${assetId}`;
        }

        // If we can't recover, clear it to avoid persisting a broken blob URL
        // This is safer than leaving a blob URL that will definitely break after reload
        Logger.warn(`[AssetManager] JSON: Cannot recover blob URL, clearing: ${blobUrl.substring(0, 50)}...`);
        return '';
      });
    }

    if (Array.isArray(value)) {
      return value.map((item) => this.replaceBlobUrlsInValue(item));
    }

    if (value && typeof value === 'object') {
      const replaced = {};
      for (const [key, item] of Object.entries(value)) {
        replaced[key] = this.replaceBlobUrlsInValue(item);
      }
      return replaced;
    }

    return value;
  }

  /**
   * Extract assets from ZIP file (for .elp/.elpx import)
   *
   * Supports two formats:
   * - Legacy .elp (contentv3.xml): Assets at root level (e.g., image.jpg)
   * - New .elpx (content.xml): Assets in content/resources/ folders
   *
   * @param {Object} zip - fflate extracted ZIP object {path: Uint8Array}
   * @param {Function} [onAssetProgress] - Optional callback for progress reporting (current, total, filename)
   * @returns {Promise<Map<string, string>>} Map of originalPath -> assetId
   */
  /**
   * Parse the optional ELPX asset-metadata sidecar from an extracted ZIP object.
   * Returns a plain object keyed by resource export path, or an empty object when
   * the sidecar is absent or malformed (tolerant by design for backward compatibility).
   * @param {Object} zip - Extracted ZIP files {path: Uint8Array}
   * @returns {Object<string, {description?: string, title?: string, license?: string, author?: string, authorUrl?: string, sourceUrl?: string}>}
   */
  _parseAssetMetadataSidecar(zip) {
    const SIDECAR_PATHS = ['content/asset-metadata.json', 'asset-metadata.json'];
    for (const sidecarPath of SIDECAR_PATHS) {
      const fileData = zip[sidecarPath];
      if (!fileData) continue;
      try {
        const text = new TextDecoder().decode(fileData);
        const parsed = JSON.parse(text);
        const assets = parsed && typeof parsed === 'object' ? parsed.assets : null;
        if (assets && typeof assets === 'object') {
          Logger.log(`[AssetManager] Loaded asset metadata sidecar (${Object.keys(assets).length} entries)`);
          return assets;
        }
      } catch (e) {
        Logger.warn(`[AssetManager] Failed to parse ${sidecarPath}: ${e?.message || e}`);
      }
    }
    return {};
  }

  /**
   * Resolve centralized metadata for an extracted asset path from the sidecar.
   * Tries the path with the content/resources/ (or resources/) prefix stripped,
   * then the raw path. Returns an object with only the known string fields; a legacy
   * `altText` key from older exports is ignored (alt text is now per-instance).
   * @param {Object} sidecar - Parsed sidecar (keyed by resource export path)
   * @param {string} path - The ZIP-relative path of the extracted asset
   * @returns {{description?: string, title?: string, license?: string, author?: string, authorUrl?: string, sourceUrl?: string}}
   */
  _lookupAssetMetadataForPath(sidecar, path) {
    if (!sidecar) return {};
    const candidates = [
      path.replace(/^content\/resources\//, '').replace(/^resources\//, ''),
      path,
    ];
    let entry = null;
    for (const key of candidates) {
      if (sidecar[key]) {
        entry = sidecar[key];
        break;
      }
    }
    if (!entry || typeof entry !== 'object') return {};

    const result = {};
    for (const field of AssetManager.CENTRALIZED_METADATA_FIELDS) {
      if (typeof entry[field] === 'string' && entry[field] !== '') {
        result[field] = entry[field];
      }
    }
    return result;
  }

  async extractAssetsFromZip(zip, onAssetProgress = null) {
    const assetMap = new Map();
    const assetFiles = [];
    let storedAssetsCount = 0;

    // Parse the optional centralized asset-metadata sidecar (written by ElpxExporter).
    // Keyed by the resource export path (the path under content/resources/). Absent or
    // malformed sidecars are tolerated so older packages import unchanged.
    const assetMetadataSidecar = this._parseAssetMetadataSidecar(zip);

    // Detect format: legacy .elp has contentv3.xml, new .elpx has content.xml
    const isLegacyFormat = Object.keys(zip).some(path => path === 'contentv3.xml' || path.endsWith('/contentv3.xml'));
    Logger.log(`[AssetManager] Detected format: ${isLegacyFormat ? 'legacy .elp (contentv3.xml)' : 'new .elpx (content.xml)'}`);

    // Find all asset files (zip is an object with path -> Uint8Array)
    for (const [relativePath, fileData] of Object.entries(zip)) {
      // Skip directories (they end with /)
      if (relativePath.endsWith('/')) continue;
      if (relativePath.startsWith('__MACOSX')) continue;
      if (relativePath.endsWith('.xml')) continue;
      if (relativePath.endsWith('.xsd')) continue;
      if (relativePath.endsWith('.data')) continue;

      // Skip system folders - these are bundled with the export, not user assets
      const isSystemFile = relativePath.startsWith('idevices/') ||
                          relativePath.startsWith('libs/') ||
                          relativePath.startsWith('theme/') ||
                          relativePath.startsWith('content/css/') ||
                          relativePath.startsWith('content/img/') ||
                          relativePath.startsWith('html/') ||
                          relativePath === 'index.html' ||
                          relativePath === 'base.css' ||
                          relativePath === 'common_i18n.js' ||
                          relativePath === 'common.js';

      if (isSystemFile) continue;

      let shouldInclude = false;

      // UUID pattern for detecting asset folders (standard UUID or custom IDs like block-xxx-xxx)
      const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
      const customIdPattern = /^(idevice|block|page)-[a-z0-9]+-[a-z0-9]+$/i;

      if (isLegacyFormat) {
        // Legacy format: Assets are at root level (e.g., "image.jpg", "document.pdf")
        // Include files that are NOT in any subfolder (no "/" in path)
        const isRootFile = !relativePath.includes('/');
        if (isRootFile) {
          shouldInclude = true;
        }
      } else {
        // New format: Assets are in resources/ folders
        // Patterns: "resources/file.jpg", "content/resources/uuid/file.jpg"
        const isResourceFile = relativePath.startsWith('resources/') ||
                              relativePath.startsWith('content/resources/') ||
                              relativePath.includes('/resources/');
        if (isResourceFile) {
          shouldInclude = true;
        }

        // Also detect UUID-style folder paths: "{uuid}/{filename}"
        // This handles component exports (.idevice/.block files) that store assets
        // in folders named by their asset UUID
        if (!shouldInclude) {
          const pathParts = relativePath.split('/');
          if (pathParts.length >= 2) {
            const firstFolder = pathParts[0];
            // Check if first folder looks like a UUID or custom ID
            const isUuidFolder = uuidPattern.test(firstFolder) || customIdPattern.test(firstFolder);
            if (isUuidFolder) {
              shouldInclude = true;
              Logger.log(`[AssetManager] Detected UUID-style asset path: ${relativePath}`);
            }
          }
        }

        // =====================================================================
        // FIX FOR v3.0 ELP BUG: custom/ folder asset detection
        //
        // In eXeLearning v3.0 (PHP/Symfony), the File Manager stored user-uploaded
        // assets in the custom/ folder. These files need to be detected during import.
        //
        // IMPORTANT: There's also a filename normalization bug where:
        // - Files in custom/ keep original names with SPACES (e.g., "11 A1.png")
        // - XML references use UNDERSCORES (e.g., "11_A1.png")
        // This is handled by adding normalized path mappings below.
        // =====================================================================
        if (!shouldInclude) {
          const isCustomFolderFile = relativePath.startsWith('custom/') &&
                                     !relativePath.endsWith('/');
          const customFilename = isCustomFolderFile ? relativePath.split('/').pop() : '';
          const isCustomPlaceholder = Boolean(customFilename) && customFilename.startsWith('.');
          if (isCustomFolderFile && !isCustomPlaceholder) {
            shouldInclude = true;
            Logger.log(`[AssetManager] Detected custom/ folder asset: ${relativePath}`);
          }
        }
      }

      if (shouldInclude) {
        assetFiles.push({ path: relativePath, fileData });
      }
    }

    Logger.log(`[AssetManager] Found ${assetFiles.length} assets in ZIP`);

    const totalAssets = assetFiles.length;
    let currentAsset = 0;

    // #1951: Self-contained HTML bundles (e.g. Tumult Hype exports) ship the SAME
    // byte-identical resource (HYPE-runtime.js, …) inside several bundle folders, each
    // referenced by a relative <script src> from its own folder. Content-addressed dedup
    // would collapse them onto one asset and overwrite its folderPath, breaking every
    // bundle but the first (404). Track hashes seen within THIS import: the first
    // occurrence keeps the content-addressed id (incl. cross-project blob reuse and the
    // same-project skip below); any subsequent occurrence of the SAME hash in the SAME
    // import gets a fresh random id so it is stored as a distinct asset with its own
    // folderPath. Safe because references resolve BY PATH (assetMap is Map<path,id>) and
    // bundle resources are linked only by relative paths inside the stored .html asset,
    // never by asset:// in content.xml — so a fresh id still resolves.
    const seenHashesThisImport = new Set();

    for (const { path, fileData } of assetFiles) {
      currentAsset++;

      // Report progress if callback provided
      if (onAssetProgress) {
        const filename = path.split('/').pop();
        onAssetProgress(currentAsset, totalAssets, filename);
      }

      try {
        // fileData is already a Uint8Array from fflate
        const arrayBuffer = fileData.buffer.slice(fileData.byteOffset, fileData.byteOffset + fileData.byteLength);
        const mime = this.getMimeType(path);
        const blob = new Blob([arrayBuffer], { type: mime });

        // Calculate hash
        const hash = await this.calculateHash(blob);

        // #1951: first occurrence of a hash within this import is content-addressed;
        // a subsequent occurrence of the same hash is forced to a new id so byte-identical
        // bundle files at different relative paths stay separate assets.
        const isIntraImportDuplicate = seenHashesThisImport.has(hash);
        seenHashesThisImport.add(hash);

        // Generate ID: deterministic from hash (content-addressable) for the first
        // occurrence, or a fresh random id for an intra-import duplicate (#1951).
        const assetId = isIntraImportDuplicate ? crypto.randomUUID() : this.hashToUUID(hash);

        // Extract filename and folderPath from the path
        // Path can be: "mywebsite/css/style.css", "content/resources/uuid/file.jpg", "uuid/file.jpg"
        const filename = path.split('/').pop();
        const folderPath = this._extractFolderPathFromImport(path, assetId);

        // Look up centralized metadata for this resource (if a sidecar was present)
        const importedMetadata = this._lookupAssetMetadataForPath(assetMetadataSidecar, path);

        // Check if already exists (same content = same ID). Skipped for intra-import
        // duplicates so they are always stored as a new asset (#1951).
        const existing = isIntraImportDuplicate ? null : await this.getAsset(assetId);
        if (existing) {
          // Check if asset belongs to current project
          if (existing.projectId === this.projectId) {
            assetMap.set(path, assetId);
            Logger.log(`[AssetManager] Asset already exists for this project ${path} → ${assetId.substring(0, 8)}...`);
            continue;
          }
          // Asset exists but for different project - reuse blob, create entry for this project
          Logger.log(`[AssetManager] Asset exists in other project, creating for ${this.projectId.substring(0, 8)}...`);
          const reusedAsset = {
            id: assetId,
            projectId: this.projectId,
            blob: existing.blob,
            mime: existing.mime,
            hash: existing.hash,
            size: existing.size,
            uploaded: false,
            createdAt: new Date().toISOString(),
            filename,
            originalPath: path,
            folderPath,
            ...importedMetadata
          };
          await this.putAsset(reusedAsset);
          storedAssetsCount++;
          assetMap.set(path, assetId);
          continue;
        }

        // Create new asset
        const asset = {
          id: assetId,
          projectId: this.projectId,
          blob: blob,
          mime: mime,
          hash: hash,
          size: blob.size,
          uploaded: false,
          createdAt: new Date().toISOString(),
          filename,
          originalPath: path,  // Store original path for {{context_path}} mapping
          folderPath,
          ...importedMetadata
        };

        await this.putAsset(asset);
        storedAssetsCount++;
        assetMap.set(path, assetId);

        // =====================================================================
        // FIX FOR v3.0 ELP BUG: Normalized filename mapping
        //
        // v3.0 had a bug where files uploaded via File Manager kept spaces in
        // filenames on disk (e.g., "11 A1.png") but XML references used
        // underscores (e.g., "11_A1.png"). We add BOTH mappings so lookups work.
        // =====================================================================
        if (path.startsWith('custom/') && path.includes(' ')) {
          const normalizedPath = path.replace(/ /g, '_');
          assetMap.set(normalizedPath, assetId);
          Logger.log(`[AssetManager] Added normalized mapping: ${normalizedPath} → ${assetId.substring(0, 8)}...`);
        }

        Logger.log(`[AssetManager] Extracted ${path} → ${assetId.substring(0, 8)}... (folder: ${folderPath || 'root'})`);
      } catch (e) {
        console.error(`[AssetManager] Failed to extract ${path}:`, e);
      }
    }

    // Announce once after batch import so peers can request newly available blobs.
    if (storedAssetsCount > 0) {
      await this._announceAssetAvailability('extractAssetsFromZip');
    }

    return assetMap;
  }

  /**
   * Convert {{context_path}} references in HTML to asset:// URLs
   * @param {string} html
   * @param {Map<string, string>} assetMap - Map of originalPath -> assetId
   * @returns {string}
   */
  convertContextPathToAssetRefs(html, assetMap) {
    if (!html) return html;

    let convertedHTML = html;

    // Helper function to find asset and return URL
    const findAssetUrl = (assetPath) => {
      // Clean up path - remove trailing backslash/special chars and normalize
      const cleanPath = assetPath.replace(/[\\\s]+$/, '').trim();

      // Try to find asset by exact path
      if (assetMap.has(cleanPath)) {
        const assetId = assetMap.get(cleanPath);
        return this.getAssetUrl(assetId, cleanPath.split('/').pop());
      }

      // Try with common prefixes (ZIP structure varies)
      const prefixes = ['', 'content/', 'content/resources/', 'resources/'];
      for (const prefix of prefixes) {
        const fullPath = prefix + cleanPath;
        if (assetMap.has(fullPath)) {
          return this.getAssetUrl(assetMap.get(fullPath), cleanPath.split('/').pop());
        }
      }

      // Try without leading directory (iDevices sometimes use just filename)
      const filename = cleanPath.split('/').pop();
      for (const [path, assetId] of assetMap.entries()) {
        if (path.endsWith('/' + filename) || path === filename) {
          return this.getAssetUrl(assetId, filename);
        }
      }

      // Try matching just the last part of the path (e.g., UUID/file.ext)
      const pathParts = cleanPath.split('/');
      if (pathParts.length >= 2) {
        const shortPath = pathParts.slice(-2).join('/');
        for (const [path, assetId] of assetMap.entries()) {
          if (path.endsWith(shortPath)) {
            return this.getAssetUrl(assetId, pathParts[pathParts.length - 1]);
          }
        }
      }

      // =====================================================================
      // FIX FOR v3.0 ELP BUG: Try custom/ folder lookup
      //
      // v3.0 XML references like "uuid/11_A1.png" may actually map to
      // "custom/11 A1.png" (with space). Try multiple lookup strategies.
      // =====================================================================

      // Strategy 1: Try with custom/ prefix
      const customPath = 'custom/' + filename;
      if (assetMap.has(customPath)) {
        return this.getAssetUrl(assetMap.get(customPath), filename);
      }

      // Strategy 2: Try denormalized (underscores → spaces) in custom/
      const denormalizedFilename = filename.replace(/_/g, ' ');
      if (denormalizedFilename !== filename) {
        const customDenormalized = 'custom/' + denormalizedFilename;
        if (assetMap.has(customDenormalized)) {
          return this.getAssetUrl(assetMap.get(customDenormalized), denormalizedFilename);
        }
      }

      // Strategy 3: Search custom/ folder for matching denormalized filename
      for (const [mapPath, assetId] of assetMap.entries()) {
        if (mapPath.startsWith('custom/')) {
          const mapFilename = mapPath.split('/').pop();
          if (mapFilename === denormalizedFilename || mapFilename === filename) {
            return this.getAssetUrl(assetId, mapFilename);
          }
        }
      }

      return null;
    };

    // Pattern 1: {{context_path}}/path/to/file.jpg
    const contextPathRegex = /\{\{context_path\}\}\/([^"'<>]+)/g;
    convertedHTML = convertedHTML.replace(contextPathRegex, (fullMatch, assetPath) => {
      const url = findAssetUrl(assetPath);
      if (url) return url;
      console.warn(`[AssetManager] Asset not found for path: ${assetPath}`);
      return fullMatch;
    });

    // Pattern 2: Direct resources/ paths (legacy ELP files)
    // Match: src="resources/file.jpg" or href="resources/file.jpg"
    const directResourcesRegex = /(src|href)=(["'])resources\/([^"']+)\2/gi;
    convertedHTML = convertedHTML.replace(directResourcesRegex, (fullMatch, attr, quote, assetPath) => {
      const url = findAssetUrl(`resources/${assetPath}`);
      if (url) return `${attr}=${quote}${url}${quote}`;
      // Also try without the resources/ prefix
      const urlWithoutPrefix = findAssetUrl(assetPath);
      if (urlWithoutPrefix) return `${attr}=${quote}${urlWithoutPrefix}${quote}`;
      console.warn(`[AssetManager] Asset not found for direct resources path: resources/${assetPath}`);
      return fullMatch;
    });

    return convertedHTML;
  }

  /**
   * Preload all project assets into memory (create blob URLs)
   * Call after import to have all URLs ready for sync resolution
   * @returns {Promise<number>} Number of assets preloaded
   */
  async preloadAllAssets() {
    const assets = await this.getProjectAssets();
    let count = 0;
    let skipped = 0;

    for (const asset of assets) {
      if (!this.blobURLCache.has(asset.id)) {
        // Check if asset has a valid blob
        if (!asset.blob || !(asset.blob instanceof Blob)) {
          Logger.warn(`[AssetManager] Asset ${asset.id} (${asset.filename}) has no valid blob, skipping`);
          skipped++;
          continue;
        }
        // Use createBlobURL with fallback for blocked extensions
        const blobURL = await this._displayBlobURLForAsset(asset);
        this.blobURLCache.set(asset.id, blobURL);
        this.reverseBlobCache.set(blobURL, asset.id);
        count++;
      }
    }

    Logger.log(`[AssetManager] Preloaded ${count} assets${skipped > 0 ? `, skipped ${skipped} without blob` : ''}`);
    return count;
  }

  /**
   * Upload pending assets to server
   * @param {string} apiBaseUrl
   * @param {string} token
   * @returns {Promise<{uploaded: number, failed: number, bytes: number}>}
   */
  async uploadPendingAssets(apiBaseUrl, token) {
    const pending = await this.getPendingAssets();

    if (pending.length === 0) {
      Logger.log('[AssetManager] No pending assets to upload');
      return { uploaded: 0, failed: 0, bytes: 0 };
    }

    Logger.log(`[AssetManager] Uploading ${pending.length} pending assets...`);

    const formData = new FormData();
    let totalBytes = 0;

    for (const asset of pending) {
      formData.append('assets', asset.blob, asset.id);
      formData.append(`${asset.id}_mime`, asset.mime);
      formData.append(`${asset.id}_hash`, asset.hash);
      formData.append(`${asset.id}_size`, asset.size.toString());
      if (asset.filename) {
        formData.append(`${asset.id}_filename`, asset.filename);
      }
      totalBytes += asset.size;
    }

    try {
      const response = await fetch(`${apiBaseUrl}/projects/${this.projectId}/assets`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });

      if (!response.ok) {
        throw new Error(`Upload failed: ${response.statusText}`);
      }

      const result = await response.json();

      // Mark as uploaded
      for (const asset of pending) {
        await this.markAssetUploaded(asset.id);
      }

      Logger.log(`[AssetManager] Uploaded ${result.uploaded} assets`);
      return { uploaded: result.uploaded, failed: 0, bytes: totalBytes };
    } catch (error) {
      console.error('[AssetManager] Upload failed:', error);
      return { uploaded: 0, failed: pending.length, bytes: 0 };
    }
  }

  /**
   * Download missing assets from server
   * @param {string} apiBaseUrl
   * @param {string} token
   * @returns {Promise<number>} Number of assets downloaded
   */
  async downloadMissingAssets(apiBaseUrl, token) {
    Logger.log('[AssetManager] Checking for missing assets...');

    try {
      // Get list from server
      const response = await fetch(`${apiBaseUrl}/projects/${this.projectId}/assets`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (!response.ok) {
        console.warn('[AssetManager] Failed to fetch asset list from server');
        return 0;
      }

      const responseData = await response.json();
      // API returns { success: true, data: [...] }
      const serverAssets = responseData.data || responseData.assets || responseData || [];
      Logger.log(`[AssetManager] Server has ${serverAssets.length} assets`);

      // Find missing locally
      // Note: server returns {id: numeric_db_id, clientId: uuid_hash, ...}
      // We use clientId as the asset identifier
      const missing = [];
      for (const serverAsset of serverAssets) {
        const assetId = serverAsset.clientId;
        if (!assetId) continue;
        const local = await this.getAsset(assetId);
        // Check blob too: metadata may exist in Yjs while the blob was evicted
        // from Cache API (fixes #1685)
        if (!local) {
          missing.push({ assetId, hasMetadata: false });
        } else if (!local.blob) {
          missing.push({ assetId, hasMetadata: true });
        }
      }

      if (missing.length === 0) {
        Logger.log('[AssetManager] All assets cached locally');
        return 0;
      }

      Logger.log(`[AssetManager] Downloading ${missing.length} missing assets...`);

      let downloaded = 0;
      for (const { assetId, hasMetadata } of missing) {
        try {
          const assetResponse = await fetch(
            `${apiBaseUrl}/projects/${this.projectId}/assets/${assetId}`,
            { headers: { 'Authorization': `Bearer ${token}` } }
          );

          if (!assetResponse.ok) continue;

          const blob = await assetResponse.blob();

          if (hasMetadata) {
            // Metadata already exists in Yjs — only restore the blob
            // to avoid overwriting correct filename/folderPath with
            // potentially incomplete server headers (#1685).
            await this.putBlob(assetId, blob);
          } else {
            const mime = assetResponse.headers.get('X-Original-Mime') || 'application/octet-stream';
            const hash = assetResponse.headers.get('X-Asset-Hash') || '';
            const size = parseInt(assetResponse.headers.get('X-Original-Size') || '0');
            const rawFilename = assetResponse.headers.get('X-Filename');
            let filename;
            try { filename = rawFilename ? decodeURIComponent(rawFilename) : undefined; }
            catch { filename = rawFilename || undefined; }

            const asset = {
              id: assetId,
              projectId: this.projectId,
              blob: blob,
              mime: mime,
              hash: hash,
              size: size,
              uploaded: true,
              createdAt: new Date().toISOString(),
              filename: filename,
              folderPath: '' // Downloaded assets go to root by default
            };

            await this.putAsset(asset);
          }
          downloaded++;
        } catch (e) {
          console.error(`[AssetManager] Failed to download ${assetId}:`, e);
        }
      }

      Logger.log(`[AssetManager] Downloaded ${downloaded}/${missing.length} assets`);
      return downloaded;
    } catch (error) {
      console.error('[AssetManager] Download check failed:', error);
      return 0;
    }
  }

  /**
   * Get MIME type from filename
   * @param {string} filename
   * @returns {string}
   */
  getMimeType(filename) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const mimeTypes = {
      // Images
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      svg: 'image/svg+xml',
      webp: 'image/webp',
      bmp: 'image/bmp',
      ico: 'image/x-icon',
      tif: 'image/tiff',
      tiff: 'image/tiff',
      // Video
      mp4: 'video/mp4',
      m4v: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime',
      avi: 'video/x-msvideo',
      mkv: 'video/x-matroska',
      ogg: 'video/ogg',
      // Audio
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      wav: 'audio/wav',
      aac: 'audio/aac',
      flac: 'audio/flac',
      // Documents
      pdf: 'application/pdf',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ppt: 'application/vnd.ms-powerpoint',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      // Archives
      zip: 'application/zip',
      gz: 'application/gzip',
      tgz: 'application/gzip',
      tar: 'application/x-tar',
      rar: 'application/vnd.rar',
      '7z': 'application/x-7z-compressed',
      // 3D Models
      gltf: 'model/gltf+json',
      glb: 'model/gltf-binary',
      stl: 'model/stl',
      // Molecular / structural formats
      pdb: 'chemical/x-pdb',
      sdf: 'chemical/x-mdl-sdfile',
      mol2: 'chemical/x-mol2',
      xyz: 'chemical/x-xyz',
      cif: 'chemical/x-cif',
      mmcif: 'chemical/x-cif',
      mmtf: 'application/vnd.mmtf',
      gro: 'chemical/x-gromacs',
      pqr: 'chemical/x-pqr',
      prmtop: 'chemical/x-amber-prmtop',
      vasp: 'model/x-poscar',
      cube: 'chemical/x-gaussian-cube',
      // Code
      css: 'text/css',
      js: 'application/javascript',
      // eXeLearning
      elp: 'application/zip',
      elpx: 'application/zip',
      // Text
      txt: 'text/plain',
      html: 'text/html',
      htm: 'text/html',
      json: 'application/json',
      csv: 'text/csv',
      rtf: 'application/rtf',
      // Subtitles
      srt: 'application/x-subrip',
      vtt: 'text/vtt',
      // Open Document
      odt: 'application/vnd.oasis.opendocument.text',
      ods: 'application/vnd.oasis.opendocument.spreadsheet',
      odp: 'application/vnd.oasis.opendocument.presentation',
      // eBooks
      epub: 'application/epub+zip',
      mobi: 'application/x-mobipocket-ebook'
    };
    return mimeTypes[ext] || 'application/octet-stream';
  }

  /**
   * Generate placeholder SVG data URL
   * @param {string} text
   * @param {string} type - 'loading' | 'error' | 'notfound'
   * @returns {string}
   */
  generatePlaceholder(text, type = 'notfound') {
    // For loading type, use animated spinner (matching app loading screen)
    if (type === 'loading') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">
        <rect width="300" height="200" fill="#f8f9fa"/>
        <g transform="translate(150, 100)">
          <circle cx="0" cy="0" r="24" fill="none" stroke="#26DDC7" stroke-width="3" stroke-linecap="round"
                  stroke-dasharray="1 200" stroke-dashoffset="0">
            <animate attributeName="stroke-dasharray"
                     values="1 200; 100 200; 1 200"
                     dur="1.5s"
                     repeatCount="indefinite"
                     keyTimes="0;0.5;1"
                     calcMode="spline"
                     keySplines="0.4 0 0.2 1; 0.4 0 0.2 1"/>
            <animate attributeName="stroke-dashoffset"
                     values="0; -45; -180"
                     dur="1.5s"
                     repeatCount="indefinite"
                     keyTimes="0;0.5;1"
                     calcMode="spline"
                     keySplines="0.4 0 0.2 1; 0.4 0 0.2 1"/>
          </circle>
          <animateTransform attributeName="transform"
                            attributeType="XML"
                            type="rotate"
                            from="0 0 0"
                            to="360 0 0"
                            dur="2s"
                            repeatCount="indefinite"
                            additive="sum"/>
        </g>
      </svg>`;
      return `data:image/svg+xml,${encodeURIComponent(svg)}`;
    }

    // For other types, use static placeholder with icon
    const colors = {
      error: { bg: '#ffebee', text: '#c62828', icon: '&#9888;' },   // Red, warning
      notfound: { bg: '#f0f0f0', text: '#999', icon: '&#128247;' }, // Gray, camera
    };

    const style = colors[type] || colors.notfound;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">
      <rect width="300" height="200" fill="${style.bg}"/>
      <text x="150" y="85" text-anchor="middle" fill="${style.text}" font-size="32">${style.icon}</text>
      <text x="150" y="120" text-anchor="middle" fill="${style.text}" font-size="14">${text}</text>
    </svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  /**
   * Generate a loading placeholder for an asset being fetched
   * @param {string} assetId - Asset UUID
   * @returns {string} Data URL for loading placeholder
   */
  generateLoadingPlaceholder(assetId) {
    return this.generatePlaceholder('Loading...', 'loading');
  }

  /**
   * Track assets that are currently being fetched
   * @type {Set<string>}
   */
  pendingFetches = new Set();

  /** Asset IDs whose SVG display copy is being sanitized (see getDisplayBlobURLSync) */
  pendingDisplayURLs = new Set();

  /**
   * Update all images in the DOM that reference a specific asset
   * Called when an asset becomes available (after peer fetch)
   * @param {string} assetId - Asset UUID
   * @returns {Promise<number>} Number of images updated
   */
  async updateDomImagesForAsset(assetId) {
    const assetUrl = `asset://${assetId}`;

    // Get the actual blob URL
    const blobUrl = await this.resolveAssetURL(assetUrl);
    if (!blobUrl) {
      console.warn(`[AssetManager] Cannot update DOM: asset ${assetId.substring(0, 8)}... not found`);
      return 0;
    }

    let count = 0;
    const updatedElements = new Set();
    const markUpdated = (element) => {
      if (!updatedElements.has(element)) {
        updatedElements.add(element);
        count++;
      }
    };
    const matchesAssetUrl = (value) => {
      return (
        typeof value === 'string' &&
        value.startsWith('asset://') &&
        this.extractAssetId(value) === assetId
      );
    };

    // Find all images with data-asset-id attribute matching this asset
    const images = document.querySelectorAll(`img[data-asset-id="${assetId}"]`);
    for (const img of images) {
      img.src = blobUrl;
      img.removeAttribute('data-asset-loading');
      markUpdated(img);
    }

    // Also check for background images in style attributes
    const elements = document.querySelectorAll(`[data-asset-id="${assetId}"]`);
    for (const el of elements) {
      if (el.style.backgroundImage && el.style.backgroundImage.includes('data:image')) {
        el.style.backgroundImage = `url(${blobUrl})`;
        el.removeAttribute('data-asset-loading');
        markUpdated(el);
      }
    }

    // Handle iframes that were waiting for this asset to download (guest users / late asset fetch)
    const iframes = document.querySelectorAll(`iframe[data-asset-id="${assetId}"][data-asset-loading="true"]`);
    if (iframes.length > 0) {
      const metadata = this.getAssetMetadata(assetId);
      let iframeUrl = blobUrl;

      // HTML iframes need resolveHtmlWithAssets() to fix internal relative URLs
      if (metadata && this._isHtmlAsset(metadata.mime, metadata.filename)) {
        const resolvedHtmlUrl = await this.resolveHtmlWithAssets(assetId);
        if (resolvedHtmlUrl) {
          iframeUrl = resolvedHtmlUrl;
        }
      }

      for (const iframe of iframes) {
        iframe.src = iframeUrl;
        iframe.removeAttribute('data-asset-loading');
        iframe.removeAttribute('data-asset-id');
        markUpdated(iframe);
      }
    }

    // Fallback matching for renderers that only preserve data-asset-url/data-asset-src.
    // This is common for async MutationObserver resolution when the blob is not local yet.
    const fallbackElements = document.querySelectorAll(
      `[data-asset-url*="${assetId}"],[data-asset-src*="${assetId}"],[data-asset-origin*="${assetId}"]`
    );
    for (const el of fallbackElements) {
      if (updatedElements.has(el)) {
        continue;
      }
      const assetUrlAttr = el.getAttribute?.('data-asset-url');
      const assetSrcAttr = el.getAttribute?.('data-asset-src');
      const assetOriginAttr = el.getAttribute?.('data-asset-origin');
      const matches =
        matchesAssetUrl(assetUrlAttr) ||
        matchesAssetUrl(assetSrcAttr) ||
        matchesAssetUrl(assetOriginAttr);
      if (!matches) continue;

      const tagName = (el.tagName || '').toUpperCase();
      let updated = false;

      if (matchesAssetUrl(assetOriginAttr)) {
        el.setAttribute('origin', blobUrl);
        updated = true;
      }

      if (tagName === 'A') {
        el.setAttribute('href', blobUrl);
        updated = true;
      } else if (['IMG', 'IFRAME', 'VIDEO', 'AUDIO', 'SOURCE'].includes(tagName)) {
        el.src = blobUrl;
        updated = true;

        if (tagName === 'VIDEO' || tagName === 'AUDIO') {
          if (typeof el.load === 'function') {
            el.load();
          }
        } else if (tagName === 'SOURCE') {
          const parent = el.parentElement;
          if (parent && (parent.tagName === 'VIDEO' || parent.tagName === 'AUDIO') && typeof parent.load === 'function') {
            parent.load();
          }
        }
      }

      if (updated) {
        el.removeAttribute('data-asset-loading');
        markUpdated(el);
      }
    }

    Logger.log(`[AssetManager] Updated ${count} DOM elements for asset ${assetId.substring(0, 8)}...`);
    return count;
  }

  /**
   * Resolve asset:// URL with loading placeholder support
   * If asset is missing but a WebSocket handler is available, returns a loading placeholder
   * and triggers background fetch
   * @param {string} assetUrl - asset://uuid
   * @param {Object} options - Options
   * @param {AssetWebSocketHandler} options.wsHandler - WebSocket handler for fetching
   * @param {boolean} options.returnPlaceholder - Return loading placeholder if missing
   * @returns {Promise<{url: string, isPlaceholder: boolean, assetId: string}>}
   */
  async resolveAssetURLWithPlaceholder(assetUrl, options = {}) {
    const assetId = this.extractAssetId(assetUrl);
    if (!assetId) {
      return {
        url: this.generatePlaceholder('Image not found', 'notfound'),
        isPlaceholder: true,
        assetId: '',
      };
    }
    const { wsHandler = null, returnPlaceholder = true } = options;

    // Check cache first
    if (this.blobURLCache.has(assetId)) {
      return {
        url: this.blobURLCache.get(assetId),
        isPlaceholder: false,
        assetId,
      };
    }

    // Try to load from memory
    const asset = await this.getAsset(assetId);
    if (asset?.blob && typeof asset.blob.arrayBuffer === 'function') {
      const blobURL = await this._displayBlobURLForAsset(asset);
      this.blobURLCache.set(assetId, blobURL);
      this.reverseBlobCache.set(blobURL, assetId);
      return {
        url: blobURL,
        isPlaceholder: false,
        assetId,
      };
    }

    // Asset not found locally
    if (returnPlaceholder) {
      // Trigger background fetch if handler available and not already fetching
      if (wsHandler && !this.pendingFetches.has(assetId)) {
        this.pendingFetches.add(assetId);
        wsHandler.requestAsset(assetId).finally(() => {
          this.pendingFetches.delete(assetId);
        });
      }

      return {
        url: this.generateLoadingPlaceholder(assetId),
        isPlaceholder: true,
        assetId,
      };
    }

    return {
      url: this.generatePlaceholder('Image not found', 'notfound'),
      isPlaceholder: true,
      assetId,
    };
  }

  /**
   * Resolve asset:// URL with priority queue integration
   * If asset is missing, marks it as CRITICAL priority and triggers fetch
   * @param {string} assetUrl - asset://uuid or asset://uuid/filename
   * @param {Object} options - Options
   * @param {string} options.pageId - Current page ID for priority context
   * @param {string} options.reason - Why this asset is needed ('render', 'navigation')
   * @returns {Promise<{url: string, isPlaceholder: boolean, assetId: string}>}
   */
  async resolveAssetURLWithPriority(assetUrl, options = {}) {
    const assetId = this.extractAssetId(assetUrl);
    if (!assetId) {
      return {
        url: this.generatePlaceholder('Image not found', 'notfound'),
        isPlaceholder: true,
        assetId: '',
      };
    }
    const { pageId = null, reason = 'render' } = options;

    // Check cache first
    if (this.blobURLCache.has(assetId)) {
      return {
        url: this.blobURLCache.get(assetId),
        isPlaceholder: false,
        assetId,
      };
    }

    // Try to load from memory
    const asset = await this.getAsset(assetId);
    if (asset?.blob && typeof asset.blob.arrayBuffer === 'function') {
      const blobURL = await this._displayBlobURLForAsset(asset);
      this.blobURLCache.set(assetId, blobURL);
      this.reverseBlobCache.set(blobURL, assetId);
      return {
        url: blobURL,
        isPlaceholder: false,
        assetId,
      };
    }

    // Asset not found locally - mark as high priority
    const priority =
      reason === 'render'
        ? (window.AssetPriorityQueue?.PRIORITY?.CRITICAL || 100)
        : (window.AssetPriorityQueue?.PRIORITY?.HIGH || 75);

    // Add to priority queue if available
    if (this.priorityQueue) {
      this.priorityQueue.enqueue(assetId, priority, {
        reason,
        pageId,
      });
      Logger.log(
        `[AssetManager] Asset ${assetId.substring(0, 8)}... missing, queued with priority=${priority}`
      );
    }

    // Send priority update via WebSocket
    if (this.wsHandler) {
      this.wsHandler.sendPriorityUpdate(assetId, priority, reason, pageId);

      // Also trigger fetch
      if (!this.pendingFetches.has(assetId)) {
        this.pendingFetches.add(assetId);
        this.wsHandler.requestAssetWithPriority(assetId, priority, reason).finally(() => {
          this.pendingFetches.delete(assetId);
        });
      }
    }

    return {
      url: this.generateLoadingPlaceholder(assetId),
      isPlaceholder: true,
      assetId,
    };
  }

  /**
   * Scan HTML content for asset references and boost their priority
   * Call this when navigating to a new page to prefetch needed assets
   * @param {string} html - HTML content to scan
   * @param {string} pageId - Page ID for context
   * @returns {Promise<string[]>} - Array of asset IDs that were prioritized
   */
  async boostAssetsInHTML(html, pageId) {
    if (!html) return [];

    // Find all asset:// references
    const assetRegex = /asset:\/\/([a-f0-9-]+)/gi;
    const matches = [...html.matchAll(assetRegex)];

    if (matches.length === 0) return [];

    const assetIds = [...new Set(matches.map((m) => m[1]))];
    const missingAssets = [];

    // Check which assets we don't have
    for (const assetId of assetIds) {
      if (!this.blobURLCache.has(assetId)) {
        const asset = await this.getAsset(assetId);
        if (!asset?.blob) {
          missingAssets.push(assetId);
        }
      }
    }

    if (missingAssets.length === 0) {
      return [];
    }

    Logger.log(
      `[AssetManager] Boosting priority for ${missingAssets.length} missing assets on page ${pageId?.substring(0, 8) || 'unknown'}...`
    );

    const priority = window.AssetPriorityQueue?.PRIORITY?.HIGH || 75;

    // Boost priority for missing assets
    for (const assetId of missingAssets) {
      if (this.priorityQueue) {
        this.priorityQueue.enqueue(assetId, priority, {
          reason: 'navigation',
          pageId,
        });
      }
    }

    // Send navigation hint via WebSocket
    if (this.wsHandler && missingAssets.length > 0) {
      this.wsHandler.sendNavigationHint(pageId, missingAssets);
    }

    return missingAssets;
  }

  /**
   * Get statistics - uses Yjs metadata for instant results
   * @returns {Promise<{total: number, pending: number, uploaded: number, totalSize: number}>}
   */
  async getStats() {
    // Use metadata-only for fast stats (no blob access needed)
    const all = this.getAllAssetsMetadata();
    const pending = all.filter(a => !a.uploaded);
    const uploaded = all.filter(a => a.uploaded);
    const totalSize = all.reduce((sum, a) => sum + (a.size || 0), 0);

    return {
      total: all.length,
      pending: pending.length,
      uploaded: uploaded.length,
      totalSize
    };
  }

  /**
   * Update asset filename in Yjs metadata
   * @param {string} id - Asset UUID
   * @param {string} newFilename - New filename
   * @returns {Promise<void>}
   */
  async updateAssetFilename(id, newFilename) {
    const metadata = this.getAssetMetadata(id);
    if (!metadata) {
      console.warn(`[AssetManager] Cannot update filename for ${id}: not found in Yjs`);
      return;
    }

    // Update metadata in Yjs
    this.setAssetMetadata(id, {
      ...metadata,
      filename: newFilename
    });

    Logger.log(`[AssetManager] Updated filename for ${id} to ${newFilename} via Yjs`);
  }

  /**
   * Get image dimensions (width, height)
   * @param {string} id - Asset UUID
   * @returns {Promise<{width: number, height: number}|null>}
   */
  async getImageDimensions(id) {
    const asset = await this.getAsset(id);
    if (!asset || !asset.blob) {
      return null;
    }

    // Only process images
    if (!asset.mime || !asset.mime.startsWith('image/')) {
      return null;
    }

    // Use createBlobURL with fallback for blocked extensions
    const blobURL = await this._displayBlobURLForAsset(asset);

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
        // Only revoke if it's a blob URL (not a data URL)
        if (blobURL.startsWith('blob:')) {
          URL.revokeObjectURL(img.src);
        }
      };
      img.onerror = () => {
        resolve(null);
        if (blobURL.startsWith('blob:')) {
          URL.revokeObjectURL(img.src);
        }
      };
      img.src = blobURL;
    });
  }

  /**
   * Check if asset is an image
   * @param {Object} asset
   * @returns {boolean}
   */
  isImage(asset) {
    if (!asset || !asset.mime) return false;
    return asset.mime.startsWith('image/');
  }

  /**
   * Check if asset is a video
   * @param {Object} asset
   * @returns {boolean}
   */
  isVideo(asset) {
    if (!asset || !asset.mime) return false;
    return asset.mime.startsWith('video/');
  }

  /**
   * Check if asset is audio
   * @param {Object} asset
   * @returns {boolean}
   */
  isAudio(asset) {
    if (!asset || !asset.mime) return false;
    return asset.mime.startsWith('audio/');
  }

  /**
   * Format file size to human readable
   * @param {number} bytes
   * @returns {string}
   */
  formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  /**
   * Delete asset - removes metadata from Yjs, blob from memory, and file from server
   * @param {string} id
   * @param {Object} options - Optional configuration
   * @param {boolean} options.skipServerDelete - If true, skip server deletion (used by bulk operations)
   * @returns {Promise<void>}
   */
  async deleteAsset(id, options = {}) {
    // 1. Delete metadata from Yjs (instant sync to other clients)
    this.deleteAssetMetadata(id);

    // 2. Revoke blob URL if exists
    const blobURL = this.blobURLCache.get(id);
    if (blobURL) {
      URL.revokeObjectURL(blobURL);
      this.blobURLCache.delete(id);
      this.reverseBlobCache.delete(blobURL);
    }

    // 3. Delete blob from memory
    this.blobCache.delete(id);

    // 4. Delete from Cache API (non-blocking)
    this._deleteFromCache(id).catch(() => {});

    Logger.log(`[AssetManager] Deleted asset ${id.substring(0, 8)}... from Yjs, memory, and cache`);

    // 5. Delete from server (fire-and-forget, don't block local deletion)
    if (!options.skipServerDelete) {
      this._deleteFromServer(id).catch(() => {}); // Errors are logged inside _deleteFromServer
    }
  }

  /**
   * Invalidate local blob/cache for an asset while keeping Yjs metadata.
   * Used when metadata hash changes remotely but assetId remains stable.
   *
   * @param {string} assetId
   * @param {Object} options
   * @param {boolean} options.markAsMissing - Mark asset as missing for re-fetch (default true)
   * @param {boolean} options.markDomAsLoading - Reset matching DOM elements to loading state (default false)
   * @param {string} options.reason - Debug reason
   * @returns {Promise<void>}
   */
  async invalidateLocalBlob(assetId, options = {}) {
    if (!assetId) return;

    const {
      markAsMissing = true,
      markDomAsLoading = false,
      reason = 'metadata-update',
    } = options;

    const existingBlobUrl = this.blobURLCache.get(assetId);
    if (existingBlobUrl && typeof existingBlobUrl === 'string' && existingBlobUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(existingBlobUrl);
      } catch (e) {
        console.warn(`[AssetManager] Failed to revoke stale blob URL for ${assetId.substring(0, 8)}...`, e);
      }
    }

    if (existingBlobUrl) {
      this.blobURLCache.delete(assetId);
      this.reverseBlobCache.delete(existingBlobUrl);
    }

    this.blobCache.delete(assetId);
    await this._deleteFromCache(assetId).catch(() => {});

    this.pendingFetches.delete(assetId);
    this.failedAssets.delete(assetId);

    if (markAsMissing) {
      this.missingAssets.add(assetId);
    }

    if (markDomAsLoading) {
      const placeholder = this.generatePlaceholder('Loading...', 'loading');
      const elements = document.querySelectorAll(
        `[data-asset-id="${assetId}"],[data-asset-url*="${assetId}"],[data-asset-src*="${assetId}"],[data-asset-origin*="${assetId}"]`
      );

      for (const el of elements) {
        const tagName = (el.tagName || '').toUpperCase();

        if (tagName === 'IMG') {
          el.src = placeholder;
        } else if (tagName === 'IFRAME') {
          el.src = 'about:blank';
        } else if (tagName === 'A') {
          const original = el.getAttribute('data-asset-url');
          if (original && original.startsWith('asset://')) {
            el.setAttribute('href', original);
          }
        } else if (tagName === 'VIDEO' || tagName === 'AUDIO' || tagName === 'SOURCE') {
          el.removeAttribute('src');
        }

        el.setAttribute('data-asset-id', assetId);
        el.setAttribute('data-asset-loading', 'true');
      }
    }

    Logger.log(
      `[AssetManager] Invalidated local blob for ${assetId.substring(0, 8)}... (reason: ${reason})`
    );
  }

  /**
   * Delete asset from server by clientId (UUID)
   * Non-blocking fire-and-forget operation - failure is logged but doesn't affect local deletion
   * @param {string} assetId - Client-side asset ID (UUID)
   * @private
   */
  async _deleteFromServer(assetId) {
    // Get API config
    const config = window.eXeLearning?.config || {};
    const apiBaseUrl = config.apiUrl || `${window.location.origin}/api`;
    const token = config.token || '';
    const projectUuid = this.projectId;

    if (!projectUuid || !token) {
      // Not in collaborative session, nothing to delete from server
      return;
    }

    try {
      const response = await fetch(
        `${apiBaseUrl}/projects/${projectUuid}/assets/by-client-id/${assetId}`,
        {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        }
      );

      if (response.ok) {
        Logger.log(`[AssetManager] Deleted asset ${assetId.substring(0, 8)}... from server`);
      } else {
        const result = await response.json().catch(() => ({}));
        console.warn(`[AssetManager] Server delete failed for ${assetId.substring(0, 8)}...:`, result.error || response.status);
      }
    } catch (error) {
      // Non-critical - log but don't fail the local deletion
      console.warn(`[AssetManager] Failed to delete ${assetId.substring(0, 8)}... from server:`, error.message);
    }
  }

  /**
   * Delete multiple assets from server by clientIds (UUIDs)
   * Used for efficient folder deletion - single HTTP request instead of N
   * Non-blocking fire-and-forget operation
   * @param {string[]} assetIds - Array of client-side asset IDs (UUIDs)
   * @private
   */
  async _deleteMultipleFromServer(assetIds) {
    if (!assetIds || assetIds.length === 0) {
      return;
    }

    // Get API config
    const config = window.eXeLearning?.config || {};
    const apiBaseUrl = config.apiUrl || `${window.location.origin}/api`;
    const token = config.token || '';
    const projectUuid = this.projectId;

    if (!projectUuid || !token) {
      // Not in collaborative session, nothing to delete from server
      return;
    }

    try {
      const response = await fetch(
        `${apiBaseUrl}/projects/${projectUuid}/assets/bulk`,
        {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ clientIds: assetIds }),
        }
      );

      if (response.ok) {
        const result = await response.json();
        Logger.log(`[AssetManager] Bulk deleted ${result.deleted} assets from server`);
      } else {
        const result = await response.json().catch(() => ({}));
        console.warn(`[AssetManager] Server bulk delete failed:`, result.error || response.status);
      }
    } catch (error) {
      // Non-critical - log but don't fail the local deletion
      console.warn(`[AssetManager] Failed to bulk delete from server:`, error.message);
    }
  }

  /**
   * Clear all assets for the project
   * @returns {Promise<void>}
   */
  async clearProjectAssets() {
    const assets = await this.getProjectAssets();

    for (const asset of assets) {
      await this.deleteAsset(asset.id);
    }

    Logger.log(`[AssetManager] Cleared ${assets.length} assets`);
  }

  // ===== Server Download Methods =====

  /**
   * Download missing assets from server by clientId
   * Uses the by-client-id endpoint to fetch assets that were uploaded by other clients
   * @param {string} apiBaseUrl - Base API URL (e.g., http://localhost:3001/api)
   * @param {string} token - JWT token
   * @param {string} projectUuid - Project UUID
   * @returns {Promise<{downloaded: number, failed: number}>}
   */
  async downloadMissingAssetsFromServer(apiBaseUrl, token, projectUuid) {
    if (this.missingAssets.size === 0) {
      Logger.log('[AssetManager] No missing assets to download');
      return { downloaded: 0, failed: 0 };
    }

    let assetIds = [...this.missingAssets];
    const now = Date.now();
    Logger.log(`[AssetManager] Checking ${assetIds.length} missing assets...`);

    let downloaded = 0;
    let failed = 0;
    let skipped = 0;

    // ===== STEP 1: Try P2P first if WebSocket is connected =====
    // This allows assets from other connected clients to be retrieved
    // without needing them to be saved to the server first
    if (this.wsHandler?.connected && assetIds.length > 0) {
      Logger.log(`[AssetManager] Attempting P2P retrieval for ${assetIds.length} assets...`);

      const p2pResults = await this._requestAssetsFromPeers(assetIds);

      if (p2pResults.received > 0) {
        Logger.log(`[AssetManager] P2P: ${p2pResults.received} assets retrieved from peers`);
        downloaded += p2pResults.received;
      }

      if (p2pResults.pending > 0) {
        Logger.log(`[AssetManager] P2P: ${p2pResults.pending} assets pending (peers are uploading)`);
      }

      // Update asset list - remove those that were successfully retrieved via P2P
      assetIds = [...this.missingAssets];
      Logger.log(`[AssetManager] ${assetIds.length} assets remaining after P2P attempt`);

      if (assetIds.length === 0) {
        return { downloaded, failed: 0, skipped: 0, p2p: p2pResults.received };
      }
    }

    // ===== STEP 2: Fall back to REST API for remaining assets =====
    for (const assetId of assetIds) {
      // Skip if already fetching
      if (this.pendingFetches.has(assetId)) {
        continue;
      }

      // Check if this asset has permanently failed (404 = doesn't exist)
      const failInfo = this.failedAssets.get(assetId);
      if (failInfo) {
        if (failInfo.permanent) {
          // Permanently failed (404) - remove from missing and skip
          this.missingAssets.delete(assetId);
          skipped++;
          continue;
        }
        // Check retry count and cooldown
        if (failInfo.count >= AssetManager.MAX_DOWNLOAD_RETRIES) {
          // Max retries reached - remove from missing
          this.missingAssets.delete(assetId);
          skipped++;
          continue;
        }
        if (now - failInfo.lastAttempt < AssetManager.RETRY_COOLDOWN) {
          // Still in cooldown period
          skipped++;
          continue;
        }
      }

      // Skip if already in cache (was loaded after being marked as missing)
      if (this.blobURLCache.has(assetId)) {
        this.missingAssets.delete(assetId);
        this.failedAssets.delete(assetId); // Clear failure tracking
        continue;
      }

      // Skip if already in memory (just not loaded to URL cache yet)
      const existingAsset = await this.getAsset(assetId);
      if (existingAsset?.blob) {
        // Load it to URL cache (subtitle-aware; see _displayBlobURLForAsset)
        const blobURL = await this._displayBlobURLForAsset(existingAsset);
        this.blobURLCache.set(assetId, blobURL);
        this.reverseBlobCache.set(blobURL, assetId);
        this.missingAssets.delete(assetId);
        this.failedAssets.delete(assetId); // Clear failure tracking
        // Update DOM
        await this.updateDomImagesForAsset(assetId);
        Logger.log(`[AssetManager] Found ${assetId.substring(0, 8)}... in memory, loaded to URL cache`);
        continue;
      }

      this.pendingFetches.add(assetId);

      try {
        const url = `${apiBaseUrl}/projects/${projectUuid}/assets/by-client-id/${assetId}`;
        Logger.log(`[AssetManager] Fetching from server: ${assetId.substring(0, 8)}...`);

        const response = await fetch(url, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          // Track failure
          const currentFail = this.failedAssets.get(assetId) || { count: 0, lastAttempt: 0, permanent: false };
          currentFail.count++;
          currentFail.lastAttempt = now;

          // 404 = asset doesn't exist on server - mark as permanent failure
          if (response.status === 404) {
            currentFail.permanent = true;
            console.warn(`[AssetManager] Asset ${assetId.substring(0, 8)}... not found on server (404) - will not retry`);
          } else {
            console.warn(`[AssetManager] Failed to fetch ${assetId.substring(0, 8)}...: ${response.status} (attempt ${currentFail.count}/${AssetManager.MAX_DOWNLOAD_RETRIES})`);
          }

          this.failedAssets.set(assetId, currentFail);

          // Remove from missing if max retries or permanent
          if (currentFail.permanent || currentFail.count >= AssetManager.MAX_DOWNLOAD_RETRIES) {
            this.missingAssets.delete(assetId);
          }

          failed++;
          continue;
        }

        const blob = await response.blob();
        const contentType = response.headers.get('Content-Type') || 'application/octet-stream';
        const contentDisposition = response.headers.get('Content-Disposition') || '';

        // Extract filename from Content-Disposition
        let filename = `asset-${assetId}`;
        const filenameMatch = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
        if (filenameMatch) {
          filename = decodeURIComponent(filenameMatch[1].replace(/['"]/g, ''));
        }

        // Calculate hash
        const hash = await this.calculateHash(blob);

        // Store in memory
        const asset = {
          id: assetId,
          projectId: this.projectId,
          blob: blob,
          mime: contentType,
          hash: hash,
          size: blob.size,
          uploaded: true, // Already on server
          createdAt: new Date().toISOString(),
          filename: filename,
          folderPath: '' // Downloaded assets go to root by default
        };

        await this.putAsset(asset);

        // Create blob URL and update cache (subtitle-aware; see _displayBlobURLForAsset)
        const blobURL = await this._displayBlobURLForAsset(asset);
        this.blobURLCache.set(assetId, blobURL);
        this.reverseBlobCache.set(blobURL, assetId);

        // Remove from missing set and clear any failure tracking
        this.missingAssets.delete(assetId);
        this.failedAssets.delete(assetId);

        // Update DOM images
        await this.updateDomImagesForAsset(assetId);

        Logger.log(`[AssetManager] Downloaded and cached: ${assetId.substring(0, 8)}...`);
        downloaded++;
      } catch (error) {
        console.error(`[AssetManager] Error downloading ${assetId}:`, error);

        // Track failure for network errors
        const currentFail = this.failedAssets.get(assetId) || { count: 0, lastAttempt: 0, permanent: false };
        currentFail.count++;
        currentFail.lastAttempt = Date.now();
        this.failedAssets.set(assetId, currentFail);

        if (currentFail.count >= AssetManager.MAX_DOWNLOAD_RETRIES) {
          this.missingAssets.delete(assetId);
          console.warn(`[AssetManager] Max retries reached for ${assetId.substring(0, 8)}... - giving up`);
        }

        failed++;
      } finally {
        this.pendingFetches.delete(assetId);
      }
    }

    if (skipped > 0) {
      Logger.log(`[AssetManager] Download complete: ${downloaded} downloaded, ${failed} failed, ${skipped} skipped (already failed)`);
    } else {
      Logger.log(`[AssetManager] Download complete: ${downloaded} downloaded, ${failed} failed`);
    }
    return { downloaded, failed, skipped };
  }

  /**
   * Get missing asset IDs that need to be downloaded
   * @returns {string[]}
   */
  getMissingAssetsList() {
    return [...this.missingAssets];
  }

  /**
   * Check if there are missing assets waiting to be downloaded
   * @returns {boolean}
   */
  hasMissingAssets() {
    return this.missingAssets.size > 0;
  }

  // ===== Peer Coordination Methods =====

  /**
   * Get all asset IDs for this project (from Yjs metadata)
   * Note: Returns all assets regardless of local blob availability
   * For announcing to peers, use getAllLocalBlobIds() instead
   * @returns {Promise<string[]>} Array of asset UUIDs
   */
  async getAllAssetIds() {
    const assets = await this.getProjectAssets();
    return assets.map(a => a.id);
  }

  /**
   * Get asset IDs that have local blobs in memory
   * Used to announce asset availability to peers - only announces assets we can actually serve
   * @returns {Promise<string[]>} Array of asset UUIDs with local blobs
   */
  async getAllLocalBlobIds() {
    const allAssets = await this.getProjectAssets();
    const localBlobIds = [];

    for (const asset of allAssets) {
      // Check if we have the blob locally in memory
      if (asset.blob) {
        localBlobIds.push(asset.id);
      } else {
        // Double-check memory directly
        const hasBlob = await this.hasLocalBlob(asset.id);
        if (hasBlob) {
          localBlobIds.push(asset.id);
        }
      }
    }

    return localBlobIds;
  }

  /**
   * Check if an asset exists locally (metadata or blob)
   * Note: Returns true if Yjs metadata exists, even without local blob
   * Use hasLocalBlob() to check for actual blob availability
   * @param {string} assetId - Asset UUID
   * @returns {Promise<boolean>}
   */
  async hasAsset(assetId) {
    const asset = await this.getAsset(assetId);
    return asset !== null;
  }

  /**
   * Check if asset blob exists in memory (not just metadata)
   * Unlike hasAsset(), this returns true only if the actual binary blob is available locally.
   * Used to determine if we need to fetch the blob from peers or server.
   * @param {string} assetId - Asset UUID
   * @returns {Promise<boolean>}
   */
  async hasLocalBlob(assetId) {
    const blob = await this.getBlob(assetId);
    return blob !== null && blob !== undefined;
  }

  /**
   * Get asset blob by ID (for uploading to server/sending to peer)
   * @param {string} assetId - Asset UUID
   * @returns {Promise<{blob: Blob, mime: string, hash: string, filename: string}|null>}
   */
  async getAssetForUpload(assetId) {
    const asset = await this.getAsset(assetId);
    if (!asset) return null;

    return {
      blob: asset.blob,
      mime: asset.mime,
      hash: asset.hash,
      filename: asset.filename || `asset-${assetId}`,
      size: asset.size,
    };
  }

  /**
   * Store asset received from server (after peer uploaded it)
   * @param {string} assetId - Asset UUID
   * @param {Blob} blob - Asset blob
   * @param {Object} metadata - Asset metadata
   * @returns {Promise<void>}
   */
  async storeAssetFromServer(assetId, blob, metadata = {}) {
    // Check if we already have it
    const existing = await this.getAsset(assetId);
    if (existing) {
      // Check if asset belongs to current project AND has blob
      if (existing.projectId === this.projectId && existing.blob) {
        Logger.log(`[AssetManager] Asset ${assetId.substring(0, 8)}... already exists with blob for this project`);
        return;
      }
      // Asset exists in current project but without blob - update with downloaded blob
      if (existing.projectId === this.projectId && !existing.blob) {
        Logger.log(`[AssetManager] Asset ${assetId.substring(0, 8)}... exists without blob, storing blob`);
        const updatedAsset = {
          ...existing,
          blob: blob,
          mime: metadata.mime || existing.mime || 'application/octet-stream',
          hash: metadata.hash || existing.hash,
          size: metadata.size || existing.size || blob.size,
          filename: metadata.filename || existing.filename,
          folderPath: metadata.folderPath !== undefined ? metadata.folderPath : (existing.folderPath || ''),
          uploaded: true
        };
        await this.putAsset(updatedAsset);
        await this._putToCache(assetId, blob);

        // Create blob URL and cache it (subtitle-aware; see _displayBlobURLForAsset)
        try {
          const blobUrl = await this._displayBlobURLForAsset(updatedAsset);
          this.blobURLCache.set(assetId, blobUrl);
          this.reverseBlobCache.set(blobUrl, assetId);
        } catch (e) {
          Logger.log(`[AssetManager] createObjectURL blocked, using data URL fallback`);
        }

        Logger.log(`[AssetManager] Stored blob for existing asset: ${assetId.substring(0, 8)}...`);
        return;
      }
      // Asset exists but for different project - create entry for this project reusing blob
      Logger.log(`[AssetManager] Asset exists in other project, creating for ${this.projectId.substring(0, 8)}...`);
      const reusedAsset = {
        id: assetId,
        projectId: this.projectId,
        blob: existing.blob,
        mime: metadata.mime || existing.mime,
        hash: metadata.hash || existing.hash,
        size: metadata.size || existing.size,
        uploaded: true,
        createdAt: new Date().toISOString(),
        filename: metadata.filename || existing.filename,
        folderPath: metadata.folderPath !== undefined ? metadata.folderPath : (existing.folderPath || '')
      };
      await this.putAsset(reusedAsset);
      await this._putToCache(assetId, blob);
      Logger.log(`[AssetManager] Stored asset from server (reused): ${assetId.substring(0, 8)}...`);
      return;
    }

    const hash = metadata.hash || await this.calculateHash(blob);

    const asset = {
      id: assetId,
      projectId: this.projectId,
      blob: blob,
      mime: metadata.mime || 'application/octet-stream',
      hash: hash,
      size: metadata.size || blob.size,
      uploaded: true, // Already on server
      createdAt: new Date().toISOString(),
      filename: metadata.filename,
      folderPath: metadata.folderPath || '' // Use folderPath from server, default to root
    };

    await this.putAsset(asset);
    await this._putToCache(assetId, blob);
    Logger.log(`[AssetManager] Stored asset from server: ${assetId.substring(0, 8)}...`);
  }

  /**
   * Get list of missing asset IDs
   * Compares given list against local assets
   * @param {string[]} assetIds - List of asset IDs to check
   * @returns {Promise<string[]>} List of missing asset IDs
   */
  async getMissingAssetIds(assetIds) {
    const missing = [];
    for (const assetId of assetIds) {
      const exists = await this.hasAsset(assetId);
      if (!exists) {
        missing.push(assetId);
      }
    }
    return missing;
  }

  /**
   * Request assets from peers via WebSocket P2P coordination
   * This is the primary method for getting assets before falling back to REST API
   *
   * @param {string[]} assetIds - Array of asset IDs to request
   * @param {Object} options - Request options
   * @param {number} options.timeout - Timeout per asset in ms (default 10000)
   * @param {number} options.concurrency - Max concurrent requests (default 5)
   * @returns {Promise<{received: number, failed: number, pending: number}>}
   * @private
   */
  async _requestAssetsFromPeers(assetIds, options = {}) {
    const timeout = options.timeout || 10000;
    const concurrency = options.concurrency || 5;

    const results = {
      received: 0,
      failed: 0,
      pending: 0,
    };

    if (!this.wsHandler?.connected || assetIds.length === 0) {
      results.failed = assetIds.length;
      return results;
    }

    // Filter out assets we already have or are already pending
    const toRequest = [];
    for (const assetId of assetIds) {
      // Skip if already in cache
      if (this.blobURLCache.has(assetId)) {
        this.missingAssets.delete(assetId);
        results.received++;
        continue;
      }

      // Skip if blob already exists in memory
      // Note: Use hasLocalBlob() not hasAsset() - the latter returns true for Yjs-only metadata
      const hasBlob = await this.hasLocalBlob(assetId);
      if (hasBlob) {
        // Load to cache
        const asset = await this.getAsset(assetId);
        if (asset && asset.blob) {
          const blobURL = await this._displayBlobURLForAsset(asset);
          this.blobURLCache.set(assetId, blobURL);
          this.reverseBlobCache.set(blobURL, assetId);
          this.missingAssets.delete(assetId);
          await this.updateDomImagesForAsset(assetId);
          results.received++;
          continue;
        }
      }

      toRequest.push(assetId);
    }

    if (toRequest.length === 0) {
      Logger.log('[AssetManager] All requested assets already available locally');
      return results;
    }

    Logger.log(`[AssetManager] Requesting ${toRequest.length} assets from peers via WebSocket...`);

    // Process in batches for concurrency control
    const batches = [];
    for (let i = 0; i < toRequest.length; i += concurrency) {
      batches.push(toRequest.slice(i, i + concurrency));
    }

    for (const batch of batches) {
      // Request all assets in batch concurrently
      const promises = batch.map(async (assetId) => {
        try {
          // wsHandler.requestAsset returns true if asset was retrieved
          const success = await this.wsHandler.requestAsset(assetId, timeout);

          if (success) {
            // Asset should now be in memory - load to URL cache
            const asset = await this.getAsset(assetId);
            if (asset && asset.blob) {
              const blobURL = await this._displayBlobURLForAsset(asset);
              this.blobURLCache.set(assetId, blobURL);
              this.reverseBlobCache.set(blobURL, assetId);
              this.missingAssets.delete(assetId);
              this.failedAssets.delete(assetId);
              await this.updateDomImagesForAsset(assetId);
              Logger.log(`[AssetManager] P2P: Retrieved ${assetId.substring(0, 8)}... from peer`);
              return { assetId, status: 'received' };
            }
          }

          // Request was sent but no asset received yet
          // The peer might be uploading - we'll count this as pending
          return { assetId, status: 'pending' };
        } catch (error) {
          console.warn(`[AssetManager] P2P request failed for ${assetId.substring(0, 8)}...:`, error.message);
          return { assetId, status: 'failed' };
        }
      });

      const batchResults = await Promise.all(promises);

      for (const result of batchResults) {
        if (result.status === 'received') {
          results.received++;
        } else if (result.status === 'pending') {
          results.pending++;
        } else {
          results.failed++;
        }
      }
    }

    Logger.log(
      `[AssetManager] P2P results: ${results.received} received, ${results.pending} pending, ${results.failed} failed`
    );

    return results;
  }

  /**
   * Get asset:// URL from a blob:// URL
   * Uses the reverseBlobCache to find the assetId, then constructs asset:// URL
   *
   * @param {string} blobUrl - Blob URL to look up
   * @returns {string|null} Asset URL (asset://assetId) or null if not found
   */
  getAssetUrlFromBlobUrl(blobUrl) {
    if (!blobUrl || !blobUrl.startsWith('blob:')) {
      return null;
    }
    const assetId = this.reverseBlobCache.get(blobUrl);
    if (assetId) {
      Logger.log(`[AssetManager] Recovered asset URL from blob: ${blobUrl.substring(0, 50)}... -> asset://${assetId}`);
      return `asset://${assetId}`;
    }
    return null;
  }

  /**
   * Cleanup blob URLs and clear memory
   * MUST be called when done
   */
  cleanup() {
    // Revoke all blob URLs
    for (const blobURL of this.blobURLCache.values()) {
      URL.revokeObjectURL(blobURL);
    }
    this.blobURLCache.clear();
    this.reverseBlobCache.clear();

    // Clear blob cache (releases memory)
    this.blobCache.clear();

    // Clear Cache API storage
    this.clearCache().catch(() => {});

    Logger.log('[AssetManager] Cleaned up');
  }

  /**
   * Check if there are unsaved assets (blobs in memory that haven't been uploaded)
   * Used by beforeunload handler to warn users
   * @returns {boolean} True if there are unsaved local blobs
   */
  hasUnsavedAssets() {
    // Check if any assets have not been uploaded to the server.
    // The uploaded flag in Yjs metadata is the source of truth —
    // blobs may have been evicted from blobCache to save memory.
    const allMetadata = this.getAllAssetsMetadata();
    for (const meta of allMetadata) {
      if (!meta.uploaded && !this.locallySavedAssetIds.has(meta.id)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Get count of unsaved assets (for UI display)
   * @returns {number} Number of assets not yet uploaded
   */
  getUnsavedAssetCount() {
    const allMetadata = this.getAllAssetsMetadata();
    let count = 0;
    for (const meta of allMetadata) {
      if (!meta.uploaded && !this.locallySavedAssetIds.has(meta.id)) {
        count++;
      }
    }
    return count;
  }

  /**
   * Record that every current asset was included in a completed local save.
   * This does not claim that assets were uploaded to a server.
   */
  markAssetsSavedLocally() {
    this.locallySavedAssetIds = new Set(
      this.getAllAssetsMetadata()
        .filter(meta => !meta.uploaded)
        .map(meta => meta.id)
    );
  }
}

// Export for use
if (typeof module !== 'undefined' && module.exports) {
  module.exports = AssetManager;
} else {
  window.AssetManager = AssetManager;
}

/**
 * Global helper to add MIME type attributes to media elements.
 * Must be called BEFORE resolving asset URLs (while extensions are still in URLs).
 * Handles elements with missing, empty, or invalid type attributes.
 *
 * @param {string} html - HTML content with asset:// URLs (containing filenames)
 * @returns {string} - HTML with type attributes added to source/video/audio elements
 */
window.addMediaTypes = function(html) {
  if (!html) return html;

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const mimeTypes = {
    // Video
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    ogg: 'video/ogg',
    ogv: 'video/ogg',
    mov: 'video/quicktime',
    avi: 'video/x-msvideo',
    mkv: 'video/x-matroska',
    // Audio
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    oga: 'audio/ogg',
    aac: 'audio/aac',
    flac: 'audio/flac',
    // WebM can be audio or video - determine by element tag
    webm: null, // Special handling below
  };

  // Special handling for webm - can be audio or video
  const getWebmType = (tagName) => {
    return tagName.toLowerCase() === 'audio' ? 'audio/webm' : 'video/webm';
  };

  // Extract file extension from URL
  const getExtension = (url) => {
    if (!url) return null;
    let path = url.split('?')[0]; // Remove query string
    const lastSlash = path.lastIndexOf('/');
    if (lastSlash !== -1) path = path.substring(lastSlash + 1);
    const dotIndex = path.lastIndexOf('.');
    return dotIndex !== -1 && dotIndex < path.length - 1
      ? path.substring(dotIndex + 1).toLowerCase()
      : null;
  };

  // Check if element needs a type attribute
  // Returns true if type is missing, empty, or invalid (doesn't contain /)
  const needsType = (el) => {
    const currentType = el.getAttribute('type') || '';
    return !currentType || !currentType.includes('/');
  };

  let modified = 0;

  // Process all source, video[src], audio[src] elements
  doc.querySelectorAll('source, video[src], audio[src]').forEach((el) => {
    if (!needsType(el)) return;

    const src = el.getAttribute('src') || '';
    const ext = getExtension(src);
    if (ext) {
      let mimeType;
      if (ext === 'webm') {
        // Determine parent element for webm - could be audio or video
        const parentTag = el.tagName === 'SOURCE'
          ? el.parentElement?.tagName || 'video'
          : el.tagName;
        mimeType = getWebmType(parentTag);
      } else {
        mimeType = mimeTypes[ext];
      }

      if (mimeType) {
        el.setAttribute('type', mimeType);
        modified++;
      }
    }
  });

  if (modified > 0) {
    Logger.log(`[addMediaTypes] Added MIME types to ${modified} media element(s)`);
  }

  // Check if input was a full document (has DOCTYPE or html/head tags)
  // If so, preserve the document structure. Otherwise, return body content only.
  const isFullDocument = html.trim().startsWith('<!DOCTYPE') ||
                         html.trim().startsWith('<html') ||
                         html.includes('<head>');
  if (isFullDocument) {
    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }

  // For fragments, return only the body content
  return doc.body.innerHTML;
};

/**
 * Browser twin of `src/shared/utils/srt-to-vtt.ts` `isWebVtt()`. AssetManager.js
 * is a classic <script> (see yjs-loader.js) and cannot `import` from `src/`, so
 * -- exactly like window.simplifyMediaElements / window.addMediaTypes -- the
 * converter is hand-mirrored here. Keep the two in sync (issue #2034).
 *
 * Detect whether `content` is already valid WebVTT (has a `WEBVTT` header),
 * tolerating a leading UTF-8 BOM.
 * @param {string} content
 * @returns {boolean}
 */
window.isWebVtt = function(content) {
  if (!content) return false;
  const BOM = '﻿';
  const stripped = content.startsWith(BOM) ? content.slice(1) : content;
  return /^WEBVTT(\s|$)/.test(stripped.trimStart());
};

/**
 * Browser twin of `src/shared/utils/srt-to-vtt.ts` `convertSrtToVtt()`.
 * Converts raw SRT subtitle text to WebVTT. Content that is already valid
 * WebVTT is passed through unchanged (`converted: false`). Never throws --
 * malformed, empty, or binary input yields an empty WebVTT document with
 * `error` set. Native `<video><track>` only understands WebVTT (issue #2034).
 * @param {string} content
 * @returns {{vtt: string, converted: boolean, error?: string}}
 */
window.convertSrtToVtt = function(content) {
  const BOM = '﻿';
  const CUE_TIMESTAMP_RE = /^(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})(.*)$/;
  const CUE_INDEX_RE = /^\d+$/;
  try {
    const raw = typeof content === 'string' ? content : '';
    const withoutBom = raw.startsWith(BOM) ? raw.slice(1) : raw;

    if (window.isWebVtt(withoutBom)) {
      return { vtt: withoutBom, converted: false };
    }

    const normalized = withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = normalized.split(/\n\s*\n/);
    const cues = [];

    for (const rawBlock of blocks) {
      const lines = rawBlock.split('\n').map((line) => line.trim());

      let timestampIndex = -1;
      for (let i = 0; i < lines.length; i++) {
        if (CUE_TIMESTAMP_RE.test(lines[i])) {
          timestampIndex = i;
          break;
        }
      }
      if (timestampIndex === -1) continue;

      const match = lines[timestampIndex].match(CUE_TIMESTAMP_RE);
      if (!match) continue;

      const start = match[1].replace(',', '.');
      const end = match[2].replace(',', '.');
      const settings = match[3] ? match[3].trim() : '';
      const timestampLine = settings ? `${start} --> ${end} ${settings}` : `${start} --> ${end}`;

      const indexLine = timestampIndex > 0 && CUE_INDEX_RE.test(lines[0]) ? lines[0] : null;
      const text = lines
        .slice(timestampIndex + 1)
        .join('\n')
        .trim();

      const cueParts = [indexLine, timestampLine, text].filter((part) => !!part);
      cues.push(cueParts.join('\n'));
    }

    if (cues.length === 0) {
      return { vtt: 'WEBVTT\n', converted: true, error: 'No subtitle cues could be parsed from the input' };
    }

    return { vtt: `WEBVTT\n\n${cues.join('\n\n')}\n`, converted: true };
  } catch (e) {
    return { vtt: 'WEBVTT\n', converted: true, error: e instanceof Error ? e.message : String(e) };
  }
};

/**
 * Global helper to simplify MediaElement.js video structures to native HTML5 video.
 * Converts complex <video class="mediaelement"><source src="..."></video> structures
 * to simple <video src="..." controls> that browsers handle natively.
 * This fixes playback issues with large videos and certain formats.
 *
 * @param {string} html - HTML content
 * @returns {string} - HTML with simplified video elements
 */
window.simplifyMediaElements = function(html) {
  if (!html) return html;

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  let modified = 0;

  // Mark video elements that have <source> children (avoids :has() which is unsupported in Chrome < 105)
  doc.querySelectorAll('video').forEach((video) => {
    if (video.querySelector('source')) {
      video.classList.add('exe-video-with-source');
    }
  });

  // Find all video elements with class "mediaelement" or with source children
  doc.querySelectorAll('video.mediaelement, video.exe-video-with-source').forEach((video) => {
    // Get the source URL - either from <source> child or from video.src
    let src = video.getAttribute('src') || '';
    const sourceEl = video.querySelector('source');
    if (sourceEl) {
      src = sourceEl.getAttribute('src') || src;
    }

    // Skip if no source found
    if (!src) return;

    // Get type from source if available
    const type = sourceEl?.getAttribute('type') || '';

    // Preserve important attributes
    const width = video.getAttribute('width') || '';
    const height = video.getAttribute('height') || '';
    const poster = video.getAttribute('poster') || '';
    const className = video.className.replace('mediaelement', '').replace('exe-video-with-source', '').trim();

    // Create simple video element
    const newVideo = doc.createElement('video');
    newVideo.setAttribute('src', src);
    newVideo.setAttribute('controls', '');

    if (type) newVideo.setAttribute('type', type);
    if (width) newVideo.setAttribute('width', width);
    if (height) newVideo.setAttribute('height', height);
    if (poster) newVideo.setAttribute('poster', poster);
    if (className) newVideo.className = className;

    // Style for responsive sizing
    newVideo.style.maxWidth = '100%';
    newVideo.style.height = 'auto';

    // Preserve <track> children (subtitles/captions) -- dropping them here
    // silently loses subtitles wherever this simplified markup is rendered
    // (issue #2034). Keep this symmetric with the isomorphic twin in
    // src/shared/utils/media-helpers.ts simplifyMediaElements().
    video.querySelectorAll('track').forEach((track) => {
      newVideo.appendChild(track.cloneNode(true));
    });

    // Replace the old video with the new simple one
    video.parentNode.replaceChild(newVideo, video);
    modified++;
  });

  // Also simplify audio elements with source children (avoids :has() which is unsupported in Chrome < 105)
  doc.querySelectorAll('audio').forEach((audio) => {
    if (audio.querySelector('source')) {
      audio.classList.add('exe-audio-with-source');
    }
  });

  doc.querySelectorAll('audio.exe-audio-with-source').forEach((audio) => {
    let src = audio.getAttribute('src') || '';
    const sourceEl = audio.querySelector('source');
    if (sourceEl) {
      src = sourceEl.getAttribute('src') || src;
    }

    if (!src) return;

    const type = sourceEl?.getAttribute('type') || '';
    const className = audio.className.replace('exe-audio-with-source', '').trim();

    const newAudio = doc.createElement('audio');
    newAudio.setAttribute('src', src);
    newAudio.setAttribute('controls', '');

    if (type) newAudio.setAttribute('type', type);
    if (className) newAudio.className = className;

    // Preserve <track> children (subtitles/captions), same as for video.
    audio.querySelectorAll('track').forEach((track) => {
      newAudio.appendChild(track.cloneNode(true));
    });

    audio.parentNode.replaceChild(newAudio, audio);
    modified++;
  });

  if (modified > 0) {
    Logger.log(`[simplifyMediaElements] Simplified ${modified} media element(s)`);
  }

  // Check if input was a full document (has DOCTYPE or html/head tags)
  // If so, preserve the document structure. Otherwise, return body content only.
  const isFullDocument = html.trim().startsWith('<!DOCTYPE') ||
                         html.trim().startsWith('<html') ||
                         html.includes('<head>');
  if (isFullDocument) {
    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }

  // For fragments, return only the body content
  return doc.body.innerHTML;
};

/**
 * Helper to unescape HTML entities
 * Used by escapePreCodeContent to avoid double-escaping
 *
 * @param {string} str - String with HTML entities
 * @returns {string} - Unescaped string
 */
function unescapeHtml(str) {
  if (!str) return '';
  const map = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#039;': "'",
    '&#39;': "'",
  };
  return String(str).replace(/&(amp|lt|gt|quot|#0?39);/gi, m => map[m.toLowerCase()] || m);
}

/**
 * Helper to escape HTML special characters
 *
 * @param {string} str - String to escape
 * @returns {string} - Escaped string
 */
function escapeHtml(str) {
  if (!str) return '';
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return String(str).replace(/[&<>"']/g, m => map[m]);
}

/**
 * Global helper to escape HTML entities inside <pre><code>...</code></pre> blocks.
 * This prevents script tags and other HTML from being executed
 * when shown as example code in the editor view.
 *
 * @param {string} html - HTML content
 * @returns {string} - HTML with escaped content inside pre>code blocks
 */
window.escapePreCodeContent = function(html) {
  if (!html) return html;

  // Match <pre><code>...</code></pre> blocks (with optional attributes/whitespace)
  const PRE_CODE_REGEX = /(<pre[^>]*>\s*<code[^>]*>)([\s\S]*?)(<\/code>\s*<\/pre>)/gi;

  return html.replace(PRE_CODE_REGEX, (match, openTags, innerContent, closeTags) => {
    if (!innerContent.trim()) return openTags + innerContent + closeTags;

    // First decode any existing entities to avoid double-escaping
    const decoded = unescapeHtml(innerContent);
    // Then escape properly
    const escaped = escapeHtml(decoded);
    return openTags + escaped + closeTags;
  });
};

/**
 * Global helper function to resolve asset:// URLs
 * Searches for active AssetManager and resolves
 *
 * @param {string} html - HTML content with asset:// URLs
 * @param {Object} options - Options
 * @param {boolean} options.fetchMissing - If true, triggers fetch for missing assets (default true)
 * @returns {string} - HTML with blob:// URLs (or placeholders for missing)
 */
window.resolveAssetUrls = function(html, options = {}) {
  if (!html) return html;

  const { fetchMissing = true } = options;

  // Try to find active AssetManager from YjsProjectBridge
  const bridge = window.eXeLearning?.app?.project?._yjsBridge;
  const assetManager = bridge?.assetManager;

  if (assetManager && typeof assetManager.resolveHTMLAssetsSync === 'function') {
    const resolved = assetManager.resolveHTMLAssetsSync(html);

    // Trigger async download of missing assets from server
    if (fetchMissing && assetManager.hasMissingAssets()) {
      // Get API config
      const config = window.eXeLearning?.config || {};
      const apiBaseUrl = config.apiUrl || `${window.location.origin}/api`;
      const token = window.eXeLearning?.config?.token || '';
      const projectUuid = bridge?.projectId || '';

      if (token && projectUuid) {
        // Trigger download in background (don't await)
        assetManager.downloadMissingAssetsFromServer(apiBaseUrl, token, projectUuid)
          .then(result => {
            if (result.downloaded > 0) {
              Logger.log(`[AssetManager] Downloaded ${result.downloaded} missing assets`);
            }
          })
          .catch(err => {
            console.warn('[resolveAssetUrls] Failed to download missing assets:', err);
          });
      } else {
        console.warn('[resolveAssetUrls] Missing token or projectUuid for asset download');
      }
    }

    return resolved;
  }

  // Legacy fallback: try AssetCacheManager
  const assetCache = bridge?.assetCache;
  if (assetCache && typeof assetCache.resolveHtmlAssetUrlsSync === 'function') {
    return assetCache.resolveHtmlAssetUrlsSync(html);
  }

  // No manager available - return original
  return html;
};

/**
 * Convert blob:// URL to data: URL for cross-window compatibility.
 * blob: URLs are specific to the window context where they were created,
 * so they don't work in popup/preview windows. data: URLs work everywhere.
 *
 * @param {string} blobUrl - blob:// URL
 * @returns {Promise<string>} - data: URL or original URL if conversion failed
 */
async function blobUrlToDataUrl(blobUrl) {
  try {
    const response = await fetch(blobUrl);
    if (!response.ok) {
      console.warn('[AssetManager] Failed to fetch blob URL:', blobUrl, response.status);
      return blobUrl;
    }
    const blob = await response.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => {
        console.warn('[AssetManager] FileReader error for blob:', blobUrl);
        // Return original URL on error instead of rejecting
        resolve(blobUrl);
      };
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.warn('[AssetManager] Failed to convert blob URL to data URL:', blobUrl, error);
    return blobUrl;
  }
}

/**
 * Global async helper function to resolve asset:// URLs
 * Waits for assets to be fetched if missing
 * Also converts blob:// URLs to data:// URLs for cross-window compatibility (preview popup)
 *
 * @param {string} html - HTML content with asset:// URLs
 * @param {Object} options - Options
 * @param {boolean} options.addTrackingAttrs - Add data-asset-id for DOM updates
 * @param {boolean} options.convertBlobUrls - Convert blob:// to data:// (default: true)
 * @returns {Promise<string>} - HTML with resolved URLs
 */
window.resolveAssetUrlsAsync = async function(html, options = {}) {
  if (!html) return html;

  const bridge = window.eXeLearning?.app?.project?._yjsBridge;
  const assetManager = bridge?.assetManager;
  const wsHandler = bridge?.assetWebSocketHandler;

  let result = html;
  let iframePlaceholders = [];

  // If skipIframeSrc is true, temporarily replace iframe asset:// URLs with placeholders
  // This allows PDFs to be handled separately in the preview (accessing AssetManager directly)
  if (options.skipIframeSrc) {
    const iframeAssetPattern = /(<iframe[^>]*\ssrc=["'])(asset:\/\/[^"']+)(["'][^>]*>)/gi;
    let placeholderIndex = 0;
    result = result.replace(iframeAssetPattern, (match, before, assetUrl, after) => {
      const placeholder = `__IFRAME_ASSET_PLACEHOLDER_${placeholderIndex}__`;
      iframePlaceholders.push({ placeholder, before, assetUrl, after });
      placeholderIndex++;
      return `${before}${placeholder}${after}`;
    });
  }

  // First: resolve asset:// URLs to blob:// URLs
  if (assetManager && typeof assetManager.resolveHTMLAssets === 'function') {
    result = await assetManager.resolveHTMLAssets(result, {
      wsHandler,
      addTrackingAttrs: options.addTrackingAttrs,
    });
  } else {
    // Legacy fallback
    const assetCache = bridge?.assetCache;
    if (assetCache && typeof assetCache.resolveHtmlAssetUrls === 'function') {
      result = await assetCache.resolveHtmlAssetUrls(result);
    }
  }

  // Restore iframe asset:// URLs from placeholders
  for (const { placeholder, before, assetUrl, after } of iframePlaceholders) {
    result = result.replace(`${before}${placeholder}${after}`, `${before}${assetUrl}${after}`);
  }

  // Second: Convert blob:// URLs to data:// URLs for cross-window compatibility
  // This is needed for preview popups where blob: URLs from the main window don't work
  const convertBlobUrls = options.convertBlobUrls !== false;
  const convertIframeBlobUrls = options.convertIframeBlobUrls !== false;

  if (convertBlobUrls) {
    // Find all blob: URLs in src and href attributes
    const blobUrlPattern = /(?:src|href)="(blob:[^"]+)"/g;
    const matches = [...result.matchAll(blobUrlPattern)];
    const blobUrls = matches.map(m => m[1]);
    const uniqueBlobUrls = [...new Set(blobUrls)];

    if (uniqueBlobUrls.length > 0) {
      // Convert all unique blob URLs to data URLs in parallel
      const conversions = await Promise.all(
        uniqueBlobUrls.map(async url => ({
          original: url,
          converted: await blobUrlToDataUrl(url),
        })),
      );

      // OPTIMIZATION: Single-pass replacement using regex instead of multiple split/join
      const blobReplacements = new Map(
        conversions.filter(c => c.original !== c.converted)
                   .map(c => [c.original, c.converted])
      );
      if (blobReplacements.size > 0) {
        const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(
          Array.from(blobReplacements.keys()).map(escapeRegex).join('|'),
          'g'
        );
        result = result.replace(pattern, (m) => blobReplacements.get(m) || m);
      }
    }
  } else if (convertIframeBlobUrls) {
    // When convertBlobUrls is false (to avoid memory issues with large videos),
    // we still need to convert iframe blob URLs to data URLs because:
    // - Nested blob:// URLs in iframes can't access the parent window's blob cache
    // - PDFs embedded as iframes will show ERR_BLOCKED_BY_CLIENT otherwise
    // - PDFs are typically smaller than videos, so data URLs are acceptable
    const iframeBlobPattern = /<iframe[^>]*\ssrc="(blob:[^"]+)"[^>]*>/gi;
    const matches = [...result.matchAll(iframeBlobPattern)];
    const blobUrls = matches.map(m => m[1]);
    const uniqueBlobUrls = [...new Set(blobUrls)];

    if (uniqueBlobUrls.length > 0) {
      // Convert all unique iframe blob URLs to data URLs in parallel
      const conversions = await Promise.all(
        uniqueBlobUrls.map(async url => ({
          original: url,
          converted: await blobUrlToDataUrl(url),
        })),
      );

      // Replace only in iframe elements
      const blobReplacements = new Map(
        conversions.filter(c => c.original !== c.converted)
                   .map(c => [c.original, c.converted])
      );
      if (blobReplacements.size > 0) {
        const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(
          Array.from(blobReplacements.keys()).map(escapeRegex).join('|'),
          'g'
        );
        result = result.replace(pattern, (m) => blobReplacements.get(m) || m);
      }
    }
  }

  return result;
};
