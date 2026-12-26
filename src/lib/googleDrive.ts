/**
 * Google Drive backup/restore for Warframe Tracker progress packs.
 *
 * HOW IT WORKS
 * ─────────────
 * This app uses Google's "token model" — no backend server, no redirect URLs.
 * A pop-up asks the user to sign in and grant permission once per session.
 * The access token is kept in memory only (never stored to disk).
 *
 * SCOPE & ISOLATION
 * ──────────────────
 * Uses `https://www.googleapis.com/auth/drive.file` (files created or opened by
 * this app). Each Tenno-Hub scope (local guest vs each signed-in Firebase UID)
 * uses an isolated localStorage namespace and an opaque per-scope Drive
 * `appProperties.thScope` identifier (SHA-256 derived, never plain UID). Legacy
 * unscoped backups (`wf-tracker-progress.json` without `thScope`) are never
 * silently reused or overwritten; recover them intentionally via manual download
 * from drive.google.com and reviewed file import.
 *
 * SETUP
 * ──────
 * Set VITE_GOOGLE_CLIENT_ID in your .env file.
 * See .env.example for instructions.
 */

import {
    getStorageScope,
    getStorageScopeEpoch,
    subscribeStorageScope,
} from "../store/scopedStorageCore";
import {
    MAX_IMPORT_BYTES,
    assertTextWithinImportLimit,
    readResponseTextWithLimit,
} from "./importBounds";

const FILE_ID_KEY        = "wft_gdrive_v2_file_id";
const FILE_NAME_KEY      = "wft_gdrive_v2_file_name";
const LAST_SYNC_KEY      = "wft_gdrive_v2_last_sync";
const LAST_LINK_KEY      = "wft_gdrive_v2_last_link";
const CONNECTED_FLAG_KEY = "wft_gdrive_v2_connected";

const GDRIVE_SCOPE     = "https://www.googleapis.com/auth/drive.file";
const GIS_SRC          = "https://accounts.google.com/gsi/client";
const DRIVE_API        = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";

const DRIVE_SCOPE_PROP_KEY  = "thScope";
const DRIVE_SCHEMA_PROP_KEY = "thSchema";
const DRIVE_SCHEMA_VERSION  = "2";
const GUEST_DRIVE_SCOPE_TAG = "guest_v1";
const SCOPE_HASH_DOMAIN     = "tenno-hub:gdrive-scope:v1:uid:";

const GUEST_BACKUP_FILE_NAME           = "wf-tracker-progress-guest.json";
const DEFAULT_PROFILE_BACKUP_FILE_NAME = "wf-tracker-progress-profile.json";
const DRIVE_METADATA_MAX_BYTES         = 64 * 1024;

function normalizeScope(uid: string | null | undefined): string | null {
    return typeof uid === "string" && uid.length > 0 ? uid : null;
}

/**
 * Per-scope localStorage key. Guest (`null`) uses an explicit `_guest` channel
 * so legacy unscoped keys (`wft_gdrive_*`) from unknown prior actors are never
 * silently read or reused, and `uid === "guest"` (`_user_guest`) cannot collide.
 */
function scopedKey(base: string, uid: string | null = getStorageScope()): string {
    const scope = normalizeScope(uid);
    return scope === null ? `${base}_guest` : `${base}_user_${encodeURIComponent(scope)}`;
}

function safeGetItem(key: string): string | null {
    try {
        return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    } catch {
        return null;
    }
}

function safeSetItem(key: string, value: string): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
    } catch {
        // Ignore storage quota/restriction failures; in-memory operation still completes.
    }
}

function safeRemoveItem(key: string): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.removeItem(key);
    } catch {
        // Ignore storage restriction failures.
    }
}

// ── Opaque per-scope Drive namespace (no plain UID) ───────────────────────────

const _scopeTagCache = new Map<string, string>();
const _utf8Encoder = new TextEncoder();

async function computeDriveScopeTag(uid: string | null): Promise<string> {
    const scope = normalizeScope(uid);
    if (scope === null) return GUEST_DRIVE_SCOPE_TAG;

    const cached = _scopeTagCache.get(scope);
    if (cached) return cached;

    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
        throw new Error("A secure browser context (HTTPS or localhost) is required for Google Drive backup.");
    }
    const digest = await subtle.digest("SHA-256", _utf8Encoder.encode(`${SCOPE_HASH_DOMAIN}${scope}`));
    const bytes = new Uint8Array(digest, 0, 24); // 192 bits -> 48 hex chars (key+value = 57 bytes <= 124-byte Drive limit)
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i]!.toString(16).padStart(2, "0");
    }
    const tag = `u_${hex}`;
    _scopeTagCache.set(scope, tag);
    return tag;
}

function fileNameForScopeTag(scope: string | null, scopeTag: string): string {
    if (scope === null) return GUEST_BACKUP_FILE_NAME;
    return `wf-tracker-progress-${scopeTag.slice(2, 10)}.json`;
}

// ── In-memory token & epoch guards (GIS token model — never persisted) ────────

interface DriveSessionSnapshot {
    scope: string | null;
    storageEpoch: number;
    driveEpoch: number;
}

let _token: {
    access_token: string;
    expires_at: number;
    scopeUid: string | null;
    storageEpoch: number;
    driveEpoch: number;
} | null = null;
let _driveScopeEpoch = 0;

function captureDriveSession(): DriveSessionSnapshot {
    return {
        scope: normalizeScope(getStorageScope()),
        storageEpoch: getStorageScopeEpoch(),
        driveEpoch: _driveScopeEpoch,
    };
}

function isSessionCurrent(session: DriveSessionSnapshot): boolean {
    return (
        normalizeScope(getStorageScope()) === session.scope &&
        getStorageScopeEpoch() === session.storageEpoch &&
        _driveScopeEpoch === session.driveEpoch
    );
}

function assertDriveSession(session: DriveSessionSnapshot): void {
    if (!isSessionCurrent(session)) {
        throw new Error("Active Tenno-Hub account changed. Reconnect Google Drive for this profile.");
    }
}

/** Clear in-memory Drive OAuth state whenever the active Tenno-Hub profile/auth scope changes. */
export function resetDriveSessionForScopeSwitch(): void {
    _token = null;
    _driveScopeEpoch += 1;
}

subscribeStorageScope((uid) => {
    resetDriveSessionForScopeSwitch();
    const normalized = normalizeScope(uid);
    if (normalized) {
        void computeDriveScopeTag(normalized).catch(() => undefined);
    }
});

function tokenValid(): boolean {
    if (!_token) return false;
    if (Date.now() >= _token.expires_at - 60_000) {
        _token = null;
        return false;
    }
    return (
        _token.scopeUid === normalizeScope(getStorageScope()) &&
        _token.storageEpoch === getStorageScopeEpoch() &&
        _token.driveEpoch === _driveScopeEpoch
    );
}

function requireValidToken(session: DriveSessionSnapshot): string {
    assertDriveSession(session);
    if (!tokenValid() || !_token) {
        throw new Error("Google Drive session expired or is not connected. Connect Google Drive first.");
    }
    return _token.access_token;
}

// ── Config check & GIS types ──────────────────────────────────────────────────

interface GoogleTokenResponse {
    access_token: string;
    expires_in: number | string;
    error?: string;
    error_description?: string;
}

interface GoogleTokenError {
    type?: string;
    message?: string;
}

interface GoogleOAuth2 {
    initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (resp: GoogleTokenResponse) => void;
        error_callback: (err: GoogleTokenError) => void;
    }): {
        requestAccessToken(options: { prompt: "" | "consent" }): void;
    };
    revoke(token: string, done: () => void): void;
}

function getGoogleOAuth2(): GoogleOAuth2 | undefined {
    if (typeof window === "undefined") return undefined;
    const win = window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth2 } } };
    return win.google?.accounts?.oauth2;
}

export function getClientId(): string {
    // Static property access is replaced by Vite at build time; bracket lookup supports runtime test env stubs.
    const envObj: Record<string, unknown> | undefined = import.meta.env;
    const raw = import.meta.env?.VITE_GOOGLE_CLIENT_ID || envObj?.["VITE_GOOGLE_CLIENT_ID"];
    return typeof raw === "string" ? raw.trim() : "";
}

export function isConfigured(): boolean {
    return getClientId().length > 0;
}

export function isConnected(): boolean {
    return tokenValid();
}

// ── GIS script loader (lazy, singleton with failure recovery) ─────────────────

let _scriptPromise: Promise<void> | null = null;

function loadGis(): Promise<void> {
    if (getGoogleOAuth2()) return Promise.resolve();
    if (_scriptPromise) return _scriptPromise;

    _scriptPromise = new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src   = GIS_SRC;
        el.async = true;
        el.onload = () => resolve();
        el.onerror = () => {
            _scriptPromise = null;
            reject(new Error("Failed to load Google Identity Services. Check your network connection."));
        };
        document.head.appendChild(el);
    });
    return _scriptPromise;
}

// ── Safe OAuth error mapping (never echo raw provider strings) ────────────────

function mapOAuthResponseError(code: string | undefined): string {
    switch (code) {
        case "access_denied":
            return "Google Drive authorization was declined.";
        case "invalid_client":
        case "unauthorized_client":
            return "Google Drive OAuth client is misconfigured for this deployment.";
        case "invalid_scope":
            return "Google Drive requested permission scope was rejected.";
        default:
            return "Google Drive authorization failed. Try connecting again.";
    }
}

function mapOAuthPopupError(type: string | undefined): string {
    switch (type) {
        case "popup_failed_to_open":
            return "Google sign-in popup was blocked by the browser. Allow popups for this site and try again.";
        case "popup_closed":
            return "Google sign-in window was closed before completing authorization.";
        default:
            return "Google Drive authorization was cancelled.";
    }
}

// ── Token acquisition (explicit user Connect only) ────────────────────────────

function acquireConsentToken(session: DriveSessionSnapshot): Promise<string> {
    return new Promise((resolve, reject) => {
        const g = getGoogleOAuth2();
        if (!g) {
            reject(new Error("Google Identity Services not loaded."));
            return;
        }

        const client = g.initTokenClient({
            client_id: getClientId(),
            scope: GDRIVE_SCOPE,
            callback: (resp) => {
                if (!isSessionCurrent(session)) {
                    if (resp.access_token) {
                        try {
                            g.revoke(resp.access_token, () => {});
                        } catch {
                            // Ignore best-effort revoke errors on stale callback tokens.
                        }
                    }
                    reject(new Error("Active Tenno-Hub account changed during Google Drive sign-in."));
                    return;
                }
                if (resp.error || !resp.access_token) {
                    reject(new Error(mapOAuthResponseError(resp.error)));
                    return;
                }
                const expiresSeconds = Number(resp.expires_in);
                if (!Number.isFinite(expiresSeconds) || expiresSeconds <= 0) {
                    reject(new Error("Google Drive returned an invalid session lifetime."));
                    return;
                }
                _token = {
                    access_token: resp.access_token,
                    expires_at: Date.now() + expiresSeconds * 1000,
                    scopeUid: session.scope,
                    storageEpoch: session.storageEpoch,
                    driveEpoch: session.driveEpoch,
                };
                resolve(resp.access_token);
            },
            error_callback: (err) => {
                if (!isSessionCurrent(session)) {
                    reject(new Error("Active Tenno-Hub account changed during Google Drive sign-in."));
                    return;
                }
                reject(new Error(mapOAuthPopupError(err?.type)));
            },
        });
        client.requestAccessToken({ prompt: "consent" });
    });
}

// ── Public auth actions ───────────────────────────────────────────────────────

/** Show the Google sign-in / consent popup. Call this from an explicit user gesture. */
export async function connect(): Promise<void> {
    const session = captureDriveSession();
    await loadGis();
    assertDriveSession(session);
    await acquireConsentToken(session);
    assertDriveSession(session);
    const scopeTag = await computeDriveScopeTag(session.scope);
    assertDriveSession(session);
    safeSetItem(scopedKey(CONNECTED_FLAG_KEY, session.scope), "1");
    safeSetItem(scopedKey(FILE_NAME_KEY, session.scope), fileNameForScopeTag(session.scope, scopeTag));
}

/**
 * Clear cached Drive connection metadata in this browser for the target profile
 * without revoking the user's Google account OAuth grant.
 */
export function forgetDriveBrowserConnection(uid: string | null = getStorageScope()): void {
    const scope = normalizeScope(uid);
    if (_token && _token.scopeUid === scope) {
        _token = null;
    }
    if (scope === normalizeScope(getStorageScope())) {
        _driveScopeEpoch += 1;
    }
    safeRemoveItem(scopedKey(FILE_ID_KEY, scope));
    safeRemoveItem(scopedKey(FILE_NAME_KEY, scope));
    safeRemoveItem(scopedKey(LAST_SYNC_KEY, scope));
    safeRemoveItem(scopedKey(LAST_LINK_KEY, scope));
    safeRemoveItem(scopedKey(CONNECTED_FLAG_KEY, scope));
}

/** Revoke the active profile's in-memory OAuth token and clear stored browser references. */
export async function disconnect(): Promise<void> {
    const scope = normalizeScope(getStorageScope());
    const activeToken = _token && _token.scopeUid === scope ? _token.access_token : null;
    forgetDriveBrowserConnection(scope);
    if (!activeToken) return;

    const g = getGoogleOAuth2();
    if (!g) return;
    await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
        };
        try {
            g.revoke(activeToken, finish);
        } catch {
            finish();
        }
    });
}

/** True if the target profile has previously connected in this browser (excluding legacy unscoped state). */
export function wasConnected(uid: string | null = getStorageScope()): boolean {
    return safeGetItem(scopedKey(CONNECTED_FLAG_KEY, uid)) === "1";
}

/**
 * Check whether there is already a valid in-memory token for the active scope
 * without loading GIS or triggering any OAuth request.
 */
export async function tryAutoConnect(): Promise<boolean> {
    return tokenValid();
}

// ── Drive HTTP & per-scope metadata helpers ───────────────────────────────────

interface DriveFileMetadata {
    id: string;
    name?: string;
    modifiedTime?: string;
    webViewLink?: string;
    trashed?: boolean;
    appProperties?: Record<string, string>;
}

export function sanitizeGoogleDriveLink(raw: string | null | undefined): string | null {
    if (typeof raw !== "string" || !raw.trim()) return null;
    try {
        const parsed = new URL(raw);
        if (
            parsed.protocol !== "https:" ||
            (parsed.hostname !== "drive.google.com" && parsed.hostname !== "docs.google.com")
        ) {
            return null;
        }
        return parsed.toString();
    } catch {
        return null;
    }
}

function discardResponseBody(response: Response): void {
    void response.body?.cancel().catch(() => undefined);
}

function throwSafeDriveHttpError(
    response: Response,
    action: "lookup" | "upload" | "download",
    session: DriveSessionSnapshot,
): never {
    discardResponseBody(response);
    if (response.status === 401 && isSessionCurrent(session)) {
        _token = null;
    }
    switch (response.status) {
        case 401:
            throw new Error("Google Drive session expired or was revoked. Reconnect Google Drive and try again.");
        case 403:
            throw new Error("Google Drive denied access to the backup file. Reconnect Google Drive and try again.");
        case 404:
            throw new Error("Backup file was not found in Google Drive.");
        case 413:
            throw new Error("Google Drive rejected the backup because it exceeds upload size limits.");
        case 429:
            throw new Error("Google Drive rate limit reached. Wait a moment and try again.");
        default:
            throw new Error(`Google Drive ${action} failed (HTTP ${response.status}).`);
    }
}

async function readDriveMetadataJson<T>(response: Response): Promise<T> {
    const raw = await readResponseTextWithLimit(response, "Google Drive metadata", DRIVE_METADATA_MAX_BYTES);
    try {
        return JSON.parse(raw) as T;
    } catch {
        throw new Error("Received an unreadable metadata response from Google Drive.");
    }
}

function matchesScopeTag(file: DriveFileMetadata | null | undefined, scopeTag: string): file is DriveFileMetadata {
    return Boolean(
        file &&
        typeof file.id === "string" &&
        file.id.length > 0 &&
        file.trashed !== true &&
        file.appProperties?.[DRIVE_SCOPE_PROP_KEY] === scopeTag,
    );
}

async function resolveScopedDriveFile(
    token: string,
    session: DriveSessionSnapshot,
    scopeTag: string,
): Promise<{ id: string; name?: string } | null> {
    const cachedFileId = safeGetItem(scopedKey(FILE_ID_KEY, session.scope));
    if (cachedFileId) {
        const verifyRes = await fetch(
            `${DRIVE_API}/files/${encodeURIComponent(cachedFileId)}?fields=id,name,trashed,appProperties`,
            { headers: { Authorization: `Bearer ${token}` } },
        );
        assertDriveSession(session);
        if (verifyRes.status === 404 || verifyRes.status === 403) {
            // 404 (deleted) or 403 (e.g., same Hub UID reconnected to a different Google account under drive.file)
            // evicts the stale cached fileId and falls through to files.list (which still fails if token lacks Drive access).
            discardResponseBody(verifyRes);
            safeRemoveItem(scopedKey(FILE_ID_KEY, session.scope));
        } else if (!verifyRes.ok) {
            throwSafeDriveHttpError(verifyRes, "lookup", session);
        } else {
            const meta = await readDriveMetadataJson<DriveFileMetadata>(verifyRes);
            assertDriveSession(session);
            if (matchesScopeTag(meta, scopeTag)) {
                return { id: meta.id, name: meta.name };
            }
            safeRemoveItem(scopedKey(FILE_ID_KEY, session.scope));
        }
    }

    const query = encodeURIComponent(
        `appProperties has { key='${DRIVE_SCOPE_PROP_KEY}' and value='${scopeTag}' } and trashed = false`,
    );
    const listRes = await fetch(
        `${DRIVE_API}/files?q=${query}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=5&fields=files(id,name,modifiedTime,trashed,appProperties)`,
        { headers: { Authorization: `Bearer ${token}` } },
    );
    assertDriveSession(session);
    if (!listRes.ok) {
        throwSafeDriveHttpError(listRes, "lookup", session);
    }
    const data = await readDriveMetadataJson<{ files?: DriveFileMetadata[] }>(listRes);
    assertDriveSession(session);
    const match = data.files?.find((candidate) => matchesScopeTag(candidate, scopeTag));
    return match ? { id: match.id, name: match.name } : null;
}

function makeMultipart(json: string, fileName: string, scopeTag: string, includeParents: boolean): FormData {
    const metadata: Record<string, unknown> = {
        name: fileName,
        mimeType: "application/json",
        appProperties: {
            [DRIVE_SCOPE_PROP_KEY]: scopeTag,
            [DRIVE_SCHEMA_PROP_KEY]: DRIVE_SCHEMA_VERSION,
        },
    };
    if (includeParents) {
        metadata.parents = ["root"];
    }
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("file", new Blob([json], { type: "application/json" }));
    return form;
}

function persistSyncMetadata(
    scope: string | null,
    fileId: string,
    fileName: string,
    modifiedTime: string,
    webViewLink: string | undefined,
): string | null {
    safeSetItem(scopedKey(FILE_ID_KEY, scope), fileId);
    safeSetItem(scopedKey(FILE_NAME_KEY, scope), fileName);
    safeSetItem(scopedKey(LAST_SYNC_KEY, scope), modifiedTime);
    const safeLink = sanitizeGoogleDriveLink(webViewLink);
    if (safeLink) safeSetItem(scopedKey(LAST_LINK_KEY, scope), safeLink);
    else safeRemoveItem(scopedKey(LAST_LINK_KEY, scope));
    return safeLink;
}

// ── Public Drive actions ──────────────────────────────────────────────────────

export type SaveResult = { id: string; name: string; modifiedTime: string; webViewLink?: string };

/**
 * Save the progress pack JSON to Google Drive under the active profile's opaque
 * scope namespace. Never triggers implicit OAuth when disconnected/expired.
 */
export async function saveToGoogleDrive(json: string): Promise<SaveResult> {
    assertTextWithinImportLimit(json, "Google Drive backup", MAX_IMPORT_BYTES);
    const session = captureDriveSession();
    const token = requireValidToken(session);
    const scopeTag = await computeDriveScopeTag(session.scope);
    assertDriveSession(session);

    const fileName = fileNameForScopeTag(session.scope, scopeTag);
    const existing = await resolveScopedDriveFile(token, session, scopeTag);
    assertDriveSession(session);

    if (existing) {
        const patchRes = await fetch(
            `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existing.id)}?uploadType=multipart&fields=id,name,modifiedTime,webViewLink,appProperties`,
            {
                method: "PATCH",
                headers: { Authorization: `Bearer ${token}` },
                body: makeMultipart(json, fileName, scopeTag, false),
            },
        );
        assertDriveSession(session);
        if (patchRes.ok) {
            const updated = await readDriveMetadataJson<DriveFileMetadata>(patchRes);
            assertDriveSession(session);
            const resolvedName = updated.name || fileName;
            const modifiedTime = updated.modifiedTime || new Date().toISOString();
            const safeLink = persistSyncMetadata(session.scope, updated.id, resolvedName, modifiedTime, updated.webViewLink);
            return {
                id: updated.id,
                name: resolvedName,
                modifiedTime,
                webViewLink: safeLink ?? undefined,
            };
        }
        if (patchRes.status !== 404) {
            throwSafeDriveHttpError(patchRes, "upload", session);
        }
        discardResponseBody(patchRes);
        safeRemoveItem(scopedKey(FILE_ID_KEY, session.scope));
    }

    const createRes = await fetch(
        `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime,webViewLink,appProperties`,
        {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: makeMultipart(json, fileName, scopeTag, true),
        },
    );
    assertDriveSession(session);
    if (!createRes.ok) {
        throwSafeDriveHttpError(createRes, "upload", session);
    }
    const created = await readDriveMetadataJson<DriveFileMetadata>(createRes);
    assertDriveSession(session);
    const resolvedName = created.name || fileName;
    const modifiedTime = created.modifiedTime || new Date().toISOString();
    const safeLink = persistSyncMetadata(session.scope, created.id, resolvedName, modifiedTime, created.webViewLink);
    return {
        id: created.id,
        name: resolvedName,
        modifiedTime,
        webViewLink: safeLink ?? undefined,
    };
}

/**
 * Download the progress pack JSON for the active Tenno-Hub profile from Google Drive.
 * Enforces streaming byte limits and refuses unscoped legacy or cross-profile files.
 */
export async function restoreFromGoogleDrive(): Promise<string> {
    const session = captureDriveSession();
    const token = requireValidToken(session);
    const scopeTag = await computeDriveScopeTag(session.scope);
    assertDriveSession(session);

    const existing = await resolveScopedDriveFile(token, session, scopeTag);
    assertDriveSession(session);
    if (!existing) {
        throw new Error(
            "No Google Drive backup was found for this Tenno-Hub profile. Older unscoped wf-tracker-progress.json backups are not restored automatically — download the file from drive.google.com and use Replace from Backup File or Merge from File.",
        );
    }
    safeSetItem(scopedKey(FILE_ID_KEY, session.scope), existing.id);
    if (existing.name) {
        safeSetItem(scopedKey(FILE_NAME_KEY, session.scope), existing.name);
    }

    const downloadRes = await fetch(`${DRIVE_API}/files/${encodeURIComponent(existing.id)}?alt=media`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assertDriveSession(session);
    if (!downloadRes.ok) {
        throwSafeDriveHttpError(downloadRes, "download", session);
    }
    const text = await readResponseTextWithLimit(downloadRes, "Google Drive backup", MAX_IMPORT_BYTES);
    assertTextWithinImportLimit(text, "Google Drive backup", MAX_IMPORT_BYTES);
    assertDriveSession(session);
    return text;
}

/** ISO string of the last successful save for the active profile, or null. */
export function getLastSyncTime(uid: string | null = getStorageScope()): string | null {
    return safeGetItem(scopedKey(LAST_SYNC_KEY, uid));
}

export function getLastSyncLink(uid: string | null = getStorageScope()): string | null {
    return sanitizeGoogleDriveLink(safeGetItem(scopedKey(LAST_LINK_KEY, uid)));
}

export function getDriveBackupFileName(uid: string | null = getStorageScope()): string {
    const scope = normalizeScope(uid);
    if (scope === null) return GUEST_BACKUP_FILE_NAME;
    const cachedTag = _scopeTagCache.get(scope);
    if (cachedTag) return fileNameForScopeTag(scope, cachedTag);
    const storedName = safeGetItem(scopedKey(FILE_NAME_KEY, scope));
    if (storedName) return storedName;
    void computeDriveScopeTag(scope).catch(() => undefined);
    return DEFAULT_PROFILE_BACKUP_FILE_NAME;
}

export async function resolveDriveBackupFileName(uid: string | null = getStorageScope()): Promise<string> {
    const scope = normalizeScope(uid);
    const scopeTag = await computeDriveScopeTag(scope);
    return fileNameForScopeTag(scope, scopeTag);
}
