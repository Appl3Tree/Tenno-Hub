// ===== FILE: src/components/ExportImport.tsx =====
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useTrackerStore } from "../store/store";
import { ProgressPackSchemaV2 } from "../store/progressPack";
import {
    isConfigured,
    isConnected,
    connect,
    disconnect,
    forgetDriveBrowserConnection,
    saveToGoogleDrive,
    restoreFromGoogleDrive,
    getDriveBackupFileName,
    resolveDriveBackupFileName,
    getLastSyncTime,
    getLastSyncLink,
    sanitizeGoogleDriveLink,
    wasConnected,
} from "../lib/googleDrive";
import {
    MAX_IMPORT_BYTES,
    assertFileSizeWithinImportLimit,
    assertTextWithinImportLimit,
    readResponseTextWithLimit,
} from "../lib/importBounds";
import {
    getStorageScope,
    getStorageScopeEpoch,
    subscribeStorageScope,
} from "../store/scopedStorageCore";
import { WorkspaceConfirmModal, WorkspacePanel } from "./workspace/WorkspaceChrome";
import { InfoHint } from "../ui/components/InfoHint";
import { useAccessibleDialog } from "../ui/hooks/useAccessibleDialog";
import { createImportReceipt, type ImportReceiptHandler } from "../utils/profileImportDiff";

function downloadText(filename: string, text: string, mimeType = "application/json;charset=utf-8"): void {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function formatRelativeTime(iso: string): string {
    const diff = Date.now() - new Date(iso).getTime();
    const s = Math.floor(diff / 1000);
    if (s < 60)  return "just now";
    const m = Math.floor(s / 60);
    if (m < 60)  return `${m} minute${m === 1 ? "" : "s"} ago`;
    const h = Math.floor(m / 60);
    if (h < 24)  return `${h} hour${h === 1 ? "" : "s"} ago`;
    const d = Math.floor(h / 24);
    return `${d} day${d === 1 ? "" : "s"} ago`;
}

function errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}

type BackupInputFile = Pick<File, "name" | "size"> & {
    stream?: () => ReadableStream<Uint8Array>;
    text: () => Promise<string>;
};

async function readBackupFileWithinLimit(file: BackupInputFile): Promise<string> {
    assertFileSizeWithinImportLimit(file, MAX_IMPORT_BYTES);
    const raw = typeof file.stream === "function"
        ? await readResponseTextWithLimit(new Response(file.stream()), "Backup file", MAX_IMPORT_BYTES)
        : await file.text();
    assertTextWithinImportLimit(raw, "Backup file", MAX_IMPORT_BYTES);
    return raw;
}

type DriveBusyAction = "connect" | "save" | "restore" | "disconnect" | null;

interface ScopedUiOperation {
    opId: number;
    scope: string | null;
    storageEpoch: number;
}

function applyProgressPack(
    action: (json: string) => { ok: boolean; error?: string },
    json: string,
    source: string,
    onImportResult?: ImportReceiptHandler,
) {
    const before = useTrackerStore.getState().state;
    const result = action(json);
    if (result.ok) onImportResult?.(createImportReceipt(source, before, useTrackerStore.getState().state));
    return result;
}

// ── Google Drive section ──────────────────────────────────────────────────────

function GoogleDriveSection({ exportJson, onImportResult }: {
    exportJson: () => string;
    onImportResult?: ImportReceiptHandler;
}) {
    const restoreProgressPackJson = useTrackerStore((s) => s.restoreProgressPackJson);

    const configured = isConfigured();
    const [connected, setConnected] = useState(isConnected);
    const [previouslyConnectedFlag, setPreviouslyConnectedFlag] = useState(() => wasConnected());
    const [activeUid, setActiveUid] = useState<string | null>(() => getStorageScope());
    const [backupFileName, setBackupFileName] = useState<string>(() => getDriveBackupFileName());
    const [driveStatus, setDriveStatus] = useState<{ msg: string; ok: boolean } | null>(null);
    const [busyAction, setBusyAction] = useState<DriveBusyAction>(null);
    const [lastSync, setLastSync] = useState<string | null>(getLastSyncTime);
    const [lastSyncLink, setLastSyncLink] = useState<string | null>(() => sanitizeGoogleDriveLink(getLastSyncLink()));
    const [driveConfirm, setDriveConfirm] = useState<"restore" | "disconnect" | "forget" | null>(null);

    const uiOpEpochRef = useRef(0);
    const busy = busyAction !== null;
    const previouslyConnected = !connected && previouslyConnectedFlag;

    function beginDriveOperation(action: Exclude<DriveBusyAction, null>): ScopedUiOperation {
        const opId = ++uiOpEpochRef.current;
        setBusyAction(action);
        setDriveStatus(null);
        return {
            opId,
            scope: getStorageScope(),
            storageEpoch: getStorageScopeEpoch(),
        };
    }

    function isOperationCurrent(op: ScopedUiOperation): boolean {
        return (
            uiOpEpochRef.current === op.opId &&
            getStorageScope() === op.scope &&
            getStorageScopeEpoch() === op.storageEpoch
        );
    }

    // Refresh connected state on focus and clear all transient UI/in-flight state on scope switch (including ABA).
    useEffect(() => {
        const refreshFileName = (scope: string | null, epochSnapshot: number) => {
            setBackupFileName(getDriveBackupFileName(scope));
            void resolveDriveBackupFileName(scope)
                .then((resolved) => {
                    if (getStorageScope() === scope && getStorageScopeEpoch() === epochSnapshot) {
                        setBackupFileName(resolved);
                    }
                })
                .catch(() => undefined);
        };

        const syncFromScope = () => {
            const currentScope = getStorageScope();
            const currentEpoch = getStorageScopeEpoch();
            setActiveUid(currentScope);
            setConnected(isConnected());
            setPreviouslyConnectedFlag(wasConnected(currentScope));
            setLastSync(getLastSyncTime(currentScope));
            setLastSyncLink(sanitizeGoogleDriveLink(getLastSyncLink(currentScope)));
            refreshFileName(currentScope, currentEpoch);
        };

        syncFromScope();
        window.addEventListener("focus", syncFromScope);
        const unsubScope = subscribeStorageScope(() => {
            uiOpEpochRef.current += 1;
            setBusyAction(null);
            setDriveStatus(null);
            setDriveConfirm(null);
            syncFromScope();
        });
        return () => {
            uiOpEpochRef.current += 1;
            window.removeEventListener("focus", syncFromScope);
            unsubScope();
        };
    }, []);

    async function handleConnect() {
        const op = beginDriveOperation("connect");
        try {
            await connect();
            if (!isOperationCurrent(op)) return;
            setConnected(isConnected());
            setPreviouslyConnectedFlag(wasConnected(op.scope));
            setLastSync(getLastSyncTime(op.scope));
            setLastSyncLink(sanitizeGoogleDriveLink(getLastSyncLink(op.scope)));
            setBackupFileName(getDriveBackupFileName(op.scope));
            setDriveStatus({ msg: "Connected to Google Drive.", ok: true });
        } catch (error: unknown) {
            if (!isOperationCurrent(op)) return;
            setConnected(isConnected());
            setPreviouslyConnectedFlag(wasConnected(op.scope));
            setDriveStatus({ msg: errorMessage(error, "Connection failed."), ok: false });
        } finally {
            if (uiOpEpochRef.current === op.opId) {
                setBusyAction(null);
            }
        }
    }

    async function handleSave() {
        const op = beginDriveOperation("save");
        try {
            const json = exportJson();
            assertTextWithinImportLimit(json, "Google Drive backup", MAX_IMPORT_BYTES);
            const result = await saveToGoogleDrive(json);
            if (!isOperationCurrent(op)) return;
            setConnected(isConnected());
            setPreviouslyConnectedFlag(wasConnected(op.scope));
            setBackupFileName(result.name);
            setLastSync(result.modifiedTime);
            setLastSyncLink(sanitizeGoogleDriveLink(result.webViewLink));
            setDriveStatus({ msg: `Saved to Google Drive as ${result.name}.`, ok: true });
        } catch (error: unknown) {
            if (!isOperationCurrent(op)) return;
            setConnected(isConnected());
            setPreviouslyConnectedFlag(wasConnected(op.scope));
            setDriveStatus({ msg: errorMessage(error, "Save failed."), ok: false });
        } finally {
            if (uiOpEpochRef.current === op.opId) {
                setBusyAction(null);
            }
        }
    }

    async function executeRestore() {
        setDriveConfirm(null);
        const op = beginDriveOperation("restore");
        try {
            const json = await restoreFromGoogleDrive();
            if (!isOperationCurrent(op)) return;
            assertTextWithinImportLimit(json, "Google Drive backup", MAX_IMPORT_BYTES);
            if (!isOperationCurrent(op)) return;
            const res = applyProgressPack(restoreProgressPackJson, json, "Google Drive backup (restore)", onImportResult);
            // A confirmed restore may itself change the account ID and invalidate the active preview.
            if (op.scope !== getStorageScope()) return;
            setConnected(isConnected());
            setPreviouslyConnectedFlag(wasConnected(op.scope));
            setDriveStatus({
                msg: res.ok ? "Progress restored from Google Drive." : (res.error ?? "Restore failed."),
                ok: res.ok,
            });
        } catch (error: unknown) {
            if (!isOperationCurrent(op)) return;
            setConnected(isConnected());
            setPreviouslyConnectedFlag(wasConnected(op.scope));
            setDriveStatus({ msg: errorMessage(error, "Restore failed."), ok: false });
        } finally {
            if (uiOpEpochRef.current === op.opId) {
                setBusyAction(null);
            }
        }
    }

    async function executeDisconnect() {
        setDriveConfirm(null);
        const op = beginDriveOperation("disconnect");
        try {
            await disconnect();
            if (!isOperationCurrent(op)) return;
            setConnected(false);
            setPreviouslyConnectedFlag(false);
            setLastSync(null);
            setLastSyncLink(null);
            setDriveStatus({ msg: "Disconnected from Google Drive and cleared this browser's Drive reference.", ok: true });
        } catch (error: unknown) {
            if (!isOperationCurrent(op)) return;
            setDriveStatus({ msg: errorMessage(error, "Disconnect failed."), ok: false });
        } finally {
            if (uiOpEpochRef.current === op.opId) {
                setBusyAction(null);
            }
        }
    }

    function executeForgetBrowser() {
        setDriveConfirm(null);
        uiOpEpochRef.current += 1;
        setBusyAction(null);
        forgetDriveBrowserConnection(activeUid);
        setConnected(false);
        setPreviouslyConnectedFlag(false);
        setLastSync(null);
        setLastSyncLink(null);
        setDriveStatus({
            msg: "Cleared saved Google Drive reference in this browser (your Google account authorization is unchanged).",
            ok: true,
        });
    }

    return (
        <WorkspacePanel className="space-y-4 p-4">
            {/* Header */}
            <div>
                <div className="flex items-center gap-2">
                    {/* Google Drive color icon */}
                    <svg className="w-5 h-5 shrink-0" viewBox="0 0 87.3 78" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0a15.92 15.92 0 0 0 2.1 8z" fill="#0066da"/>
                        <path d="M43.65 25L29.9 1.2A15.35 15.35 0 0 0 26.6 4.5L3.1 45.5A15.8 15.8 0 0 0 1 53h27.55z" fill="#00ac47"/>
                        <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25A15.8 15.8 0 0 0 88.3 50H60.7L73.55 76.8z" fill="#ea4335"/>
                        <path d="M43.65 25L57.4 1.2C56.05.45 54.5 0 52.85 0H34.45c-1.65 0-3.2.45-4.55 1.2z" fill="#00832d"/>
                        <path d="M60.7 53H27.55L13.8 76.8c1.35.75 2.9 1.2 4.55 1.2h50.6c1.65 0 3.2-.45 4.55-1.2z" fill="#2684fc"/>
                        <path d="M73.4 26.5l-23.5-40.65A15.35 15.35 0 0 0 46.55 25H88.3a15.8 15.8 0 0 0-2.1-7.5L73.4 26.5z" fill="#ffba00"/>
                    </svg>
                    <div className="text-lg font-semibold text-[color:var(--wf-text-strong)]">Google Drive Backup</div>
                    {connected && (
                        <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-xs text-[color:var(--wf-success)]">
                            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[color:var(--wf-success)]" />
                            Connected
                        </span>
                    )}
                </div>

                {/* Plain-language explanation */}
                <div className="mt-2 space-y-1.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-text-muted)]">
                    <p>
                        <span className="font-medium text-[color:var(--wf-text-strong)]">What this does: </span>
                        Google Drive Backup saves an explicit JSON snapshot of the{" "}
                        <span className="text-[color:var(--wf-text)]">
                            {activeUid ? "active signed-in Tenno-Hub profile" : "local guest profile"}
                        </span>{" "}
                        to <span className="text-[color:var(--wf-text)]">your own Google Drive</span> so you can keep an independent
                        backup or restore that same profile on another device.
                    </p>
                    <p>
                        <span className="font-medium text-[color:var(--wf-text-strong)]">Privacy &amp; isolation: </span>
                        Uses Google’s <span className="font-mono text-xs text-[color:var(--wf-text)]">drive.file</span> scope,
                        which grants access only to Drive files created or explicitly opened by this app
                        (such as <span className="font-mono text-xs text-[color:var(--wf-text)]">{backupFileName}</span>),
                        not the rest of your Drive. Backup namespaces and browser references are isolated per Tenno-Hub profile
                        without storing plain account UIDs, and sessions reset whenever you switch accounts.
                    </p>
                    <p className="text-xs text-[color:var(--wf-text-dim)]">
                        Saves and connections are <span className="text-[color:var(--wf-text-muted)]">manual</span> — OAuth never runs
                        in the background, and older unscoped <span className="font-mono">wf-tracker-progress.json</span> files are
                        never reused silently (download from Drive and use <span className="text-[color:var(--wf-text-muted)]">Replace from Backup File</span> or{" "}
                        <span className="text-[color:var(--wf-text-muted)]">Merge from File</span> to import one intentionally).
                    </p>
                </div>
            </div>

            {/* Not configured — show setup instructions */}
            {!configured && (
                <p className="text-xs text-[color:var(--wf-text-dim)]">Google Drive backup is not enabled on this deployment.</p>
            )}

            {/* Configured — show connect/action buttons */}
            {configured && (
                <div className="space-y-3">
                    {!connected ? (
                        <div className="space-y-3">
                            {/* Previously connected — show reconnect prompt + forget option */}
                            {previouslyConnected && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-3 py-2.5 text-xs text-[color:var(--wf-warning)]">
                                    <span>
                                        <span className="font-semibold">Session expired.</span>{" "}
                                        Google Drive tokens stay in memory only — click Reconnect to authorize again, or clear this browser's saved reference.
                                    </span>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-warning)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                            onClick={() => { void handleConnect(); }}
                                            disabled={busy}
                                        >
                                            {busyAction === "connect" ? "Connecting…" : "Reconnect"}
                                        </button>
                                        <button
                                            type="button"
                                            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-danger)] disabled:opacity-50"
                                            onClick={(event) => {
                                                event.currentTarget.focus();
                                                setDriveConfirm("forget");
                                            }}
                                            disabled={busy}
                                        >
                                            Forget this browser
                                        </button>
                                    </div>
                                </div>
                            )}
                            <div className="flex flex-wrap items-center gap-3">
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-info)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                    onClick={() => { void handleConnect(); }}
                                    disabled={busy}
                                >
                                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/></svg>
                                    {busyAction === "connect" ? "Connecting…" : "Connect Google Drive"}
                                </button>
                                <span className="text-xs text-[color:var(--wf-text-dim)]">
                                    A Google sign-in window will open for the {activeUid ? "signed-in Tenno-Hub profile" : "local guest profile"}.
                                </span>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-success)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                    onClick={() => { void handleSave(); }}
                                    disabled={busy}
                                >
                                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
                                    {busyAction === "save" ? "Saving…" : "Save to Drive"}
                                </button>
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                    onClick={(event) => {
                                        event.currentTarget.focus();
                                        onImportResult?.(null);
                                        setDriveConfirm("restore");
                                    }}
                                    disabled={busy}
                                >
                                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="8 16 12 12 16 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
                                    {busyAction === "restore" ? "Restoring…" : "Restore from Drive"}
                                </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-4 text-xs text-[color:var(--wf-text-dim)]">
                                <span>
                                    Target: <span className="text-[color:var(--wf-text-muted)]">{activeUid ? "Signed-in Cloud Sync profile" : "Local guest profile"}</span>
                                </span>
                                {lastSync && (
                                    <span>
                                        Last saved: <span className="text-[color:var(--wf-text-muted)]">{formatRelativeTime(lastSync)}</span>
                                        <span className="ml-1 text-[color:var(--wf-text-dim)]">({new Date(lastSync).toLocaleString()})</span>
                                    </span>
                                )}
                                {(() => {
                                    const safeSyncLink = sanitizeGoogleDriveLink(lastSyncLink);
                                    return safeSyncLink ? (
                                        <a
                                            href={safeSyncLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:opacity-80"
                                        >
                                            Open in Drive
                                        </a>
                                    ) : null;
                                })()}
                                <button
                                    type="button"
                                    className="text-[color:var(--wf-text-dim)] transition-colors hover:text-[color:var(--wf-text-strong)] disabled:opacity-50"
                                    onClick={(event) => {
                                        event.currentTarget.focus();
                                        setDriveConfirm("forget");
                                    }}
                                    disabled={busy}
                                >
                                    Forget this browser
                                </button>
                                <button
                                    type="button"
                                    className="text-[color:var(--wf-text-dim)] transition-colors hover:text-[color:var(--wf-danger)] disabled:opacity-50"
                                    onClick={(event) => {
                                        event.currentTarget.focus();
                                        setDriveConfirm("disconnect");
                                    }}
                                    disabled={busy}
                                >
                                    {busyAction === "disconnect" ? "Disconnecting…" : "Disconnect"}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Status message */}
            {driveStatus && (
                <p role="status" className={["text-sm font-medium", driveStatus.ok ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-danger)]"].join(" ")}>
                    {driveStatus.ok ? "✓" : "✗"} {driveStatus.msg}
                </p>
            )}

            <WorkspaceConfirmModal
                open={driveConfirm === "restore"}
                title="Restore from Google Drive?"
                message={activeUid
                    ? `Source: Google Drive (${backupFileName}). Destination: this browser and your signed-in Firebase Cloud Sync profile. Restoring overwrites your active progress and syncs the restored state to Firebase Cloud Sync.`
                    : `Source: Google Drive (${backupFileName}). Destination: this browser's local guest profile. Restoring overwrites your active local progress in this browser.`}
                confirmLabel="Restore from Drive"
                danger
                onConfirm={() => { void executeRestore(); }}
                onCancel={() => setDriveConfirm(null)}
            />
            <WorkspaceConfirmModal
                open={driveConfirm === "disconnect"}
                title="Disconnect from Google Drive?"
                message="Revokes this session's Google OAuth token and clears the saved Drive file reference for this profile in this browser. Your backup file in Google Drive is not deleted."
                confirmLabel="Disconnect"
                onConfirm={() => { void executeDisconnect(); }}
                onCancel={() => setDriveConfirm(null)}
            />
            <WorkspaceConfirmModal
                open={driveConfirm === "forget"}
                title="Forget Google Drive on this browser?"
                message="Clears this profile's cached Google Drive file reference, sync timestamp, and active session from this browser without revoking Google account OAuth permissions or deleting your Drive file."
                confirmLabel="Forget this browser"
                onConfirm={executeForgetBrowser}
                onCancel={() => setDriveConfirm(null)}
            />
        </WorkspacePanel>
    );
}

// ── Main component ────────────────────────────────────────────────────────────

interface PendingFileRestore {
    raw: string;
    scope: string | null;
    storageEpoch: number;
}

type PackFilePicker = ScopedUiOperation & { mode: "merge" | "replace" };

export default function ExportImport({ onImportResult }: { onImportResult?: ImportReceiptHandler } = {}) {
    const exportProgressPackJson = useTrackerStore((s) => s.exportProgressPackJson);
    const importProgressPackJson = useTrackerStore((s) => s.importProgressPackJson);
    const restoreProgressPackJson = useTrackerStore((s) => s.restoreProgressPackJson);

    const [activeScopeUid, setActiveScopeUid] = useState<string | null>(() => getStorageScope());
    const [text, setText] = useState("");
    const [status, setStatus] = useState<{ msg: string; ok: boolean } | null>(null);
    const [pendingRestore, setPendingRestore] = useState<PendingFileRestore | null>(null);
    const filePickerRef = useRef<PackFilePicker | null>(null);
    const packOpEpochRef = useRef(0);
    const fileRef = useRef<HTMLInputElement | null>(null);
    const replaceButtonRef = useRef<HTMLButtonElement | null>(null);
    const replaceCancelRef = useRef<HTMLButtonElement | null>(null);
    const replaceDialogRef = useRef<HTMLDivElement | null>(null);

    useAccessibleDialog({
        isOpen: pendingRestore !== null,
        onClose: () => setPendingRestore(null),
        dialogRef: replaceDialogRef,
        initialFocusRef: replaceCancelRef,
        returnFocusRef: replaceButtonRef,
    });

    useEffect(() => {
        const unsubScope = subscribeStorageScope(() => {
            packOpEpochRef.current += 1;
            filePickerRef.current = null;
            if (fileRef.current) {
                fileRef.current.value = "";
            }
            setActiveScopeUid(getStorageScope());
            setText("");
            setStatus(null);
            setPendingRestore(null);
        });
        const input = fileRef.current;
        const clearCanceledPicker = () => { filePickerRef.current = null; };
        input?.addEventListener("cancel", clearCanceledPicker);
        return () => {
            input?.removeEventListener("cancel", clearCanceledPicker);
            packOpEpochRef.current += 1;
            unsubScope();
        };
    }, []);

    function openFilePicker(mode: PackFilePicker["mode"]) {
        const input = fileRef.current;
        if (!input) return;
        onImportResult?.(null);
        filePickerRef.current = { mode, opId: ++packOpEpochRef.current, scope: getStorageScope(), storageEpoch: getStorageScopeEpoch() };
        input.click();
    }

    async function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
        const input = event.currentTarget;
        const file = input.files?.[0];
        const picker = filePickerRef.current;
        filePickerRef.current = null;
        input.value = "";
        if (!file || !picker) return;
        const isCurrent = () => packOpEpochRef.current === picker.opId &&
            getStorageScope() === picker.scope && getStorageScopeEpoch() === picker.storageEpoch;
        if (!isCurrent()) return;
        try {
            const raw = await readBackupFileWithinLimit(file);
            if (isCurrent()) handleImportFile(raw, picker);
        } catch (error: unknown) {
            if (isCurrent()) setStatus({ msg: errorMessage(error, "Could not read the Progress Pack file."), ok: false });
        }
    }

    function handleTextChange(nextValue: string) {
        try {
            assertTextWithinImportLimit(nextValue, "Progress Pack", MAX_IMPORT_BYTES);
            setText(nextValue);
        } catch (error: unknown) {
            setStatus({ msg: errorMessage(error, "Progress Pack exceeds the 25 MiB size limit."), ok: false });
        }
    }

    function handleImportText() {
        onImportResult?.(null);
        if (!text.trim()) {
            setStatus({ msg: "Nothing to import — paste your progress pack first.", ok: false });
            return;
        }
        try {
            assertTextWithinImportLimit(text, "Progress Pack", MAX_IMPORT_BYTES);
        } catch (error: unknown) {
            setStatus({ msg: errorMessage(error, "Progress Pack exceeds the 25 MiB size limit."), ok: false });
            return;
        }
        mergePack(text);
    }

    function mergePack(raw: string) {
        const res = applyProgressPack(importProgressPackJson, raw, "Progress Pack (merge)", onImportResult);
        setStatus({ msg: res.ok ? "Progress Pack merged successfully." : (res.error ?? "Merge failed."), ok: res.ok });
    }

    function handleImportFile(raw: string, { mode, scope, storageEpoch }: PackFilePicker) {
        if (mode === "replace") {
            let parsed: unknown;
            try {
                parsed = JSON.parse(raw);
            } catch {
                setStatus({ msg: "Invalid JSON.", ok: false });
                return;
            }
            const validated = ProgressPackSchemaV2.safeParse(parsed);
            if (!validated.success) {
                setStatus({ msg: "Incompatible or outdated backup file.", ok: false });
                return;
            }
            setPendingRestore({ raw, scope, storageEpoch });
            setStatus(null);
            return;
        }

        mergePack(raw);
    }

    function confirmReplaceFromFile() {
        if (!pendingRestore) return;
        if (
            getStorageScope() !== pendingRestore.scope ||
            getStorageScopeEpoch() !== pendingRestore.storageEpoch
        ) {
            setPendingRestore(null);
            return;
        }
        try {
            assertTextWithinImportLimit(pendingRestore.raw, "Backup file", MAX_IMPORT_BYTES);
        } catch (error: unknown) {
            setPendingRestore(null);
            setStatus({ msg: errorMessage(error, "Backup file exceeds the 25 MiB size limit."), ok: false });
            return;
        }
        const res = applyProgressPack(restoreProgressPackJson, pendingRestore.raw, "Progress Pack (replace)", onImportResult);
        setStatus({
            msg: res.ok
                ? (pendingRestore.scope
                    ? "Backup restored to this browser and queued for Firebase Cloud Sync."
                    : "Backup restored to this browser's local guest profile.")
                : (res.error ?? "Restore failed."),
            ok: res.ok,
        });
        setPendingRestore(null);
    }

    return (
        <div className="space-y-4">
            {/* Progress Pack */}
            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <div className="text-lg font-semibold">Progress Pack</div>
                <div className="text-sm text-[color:var(--wf-text-muted)] mt-1">
                    Export your active profile progress to JSON so you can back it up or move it to another device.
                    Merge another pack into the active profile, or replace active progress from a verified backup file.
                </div>

                <div className="mt-4 flex flex-wrap gap-2 [&>button]:min-h-11 [&>button]:focus-visible:outline-2 [&>button]:focus-visible:outline-offset-2 [&>button]:focus-visible:outline-[color:var(--wf-focus-ring)]">
                    <button
                        type="button"
                        className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-primary)] px-4 py-2 text-white text-sm font-semibold hover:opacity-90 transition-opacity"
                        onClick={() => {
                            const json = exportProgressPackJson();
                            const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
                            downloadText(`wf-progress-pack-${stamp}.json`, json);
                        }}
                    >
                        Download Backup
                    </button>
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-[color:var(--wf-text-strong)] text-sm hover:bg-[color:var(--wf-hover)] transition-colors"
                        onClick={() => handleTextChange(exportProgressPackJson())}
                    >
                        Copy to Text Area
                    </button>
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-[color:var(--wf-text-strong)] text-sm hover:bg-[color:var(--wf-hover)] transition-colors"
                        onClick={() => openFilePicker("merge")}
                    >
                        Merge from File
                    </button>
                    <button
                        ref={replaceButtonRef}
                        className="rounded-lg border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] px-4 py-2 text-sm font-medium text-[color:var(--wf-warning)] transition-colors hover:bg-[color:var(--wf-hover)]"
                        onClick={() => openFilePicker("replace")}
                    >
                        Replace from Backup File
                    </button>
                    <input
                        ref={fileRef}
                        type="file"
                        accept="application/json,.json"
                        aria-label="Select Progress Pack file"
                        className="hidden"
                        onChange={(event) => { void handleFileSelection(event); }}
                    />
                </div>

                {pendingRestore ? (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <div className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm" aria-hidden="true" onClick={() => setPendingRestore(null)} />
                        <div
                            ref={replaceDialogRef}
                            role="alertdialog"
                            aria-modal="true"
                            aria-labelledby="progress-pack-replace-title"
                            aria-describedby="progress-pack-replace-description"
                            tabIndex={-1}
                            className="wf-dialog relative w-full max-w-lg rounded-2xl border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-surface-dialog)] p-5 shadow-[var(--wf-shadow-overlay)]"
                        >
                            <h3 id="progress-pack-replace-title" className="font-semibold text-[color:var(--wf-warning)]">
                                Replace active profile progress?
                            </h3>
                            <p id="progress-pack-replace-description" className="mt-1 text-sm text-[color:var(--wf-text)]">
                                {activeScopeUid
                                    ? "Source: selected backup file. Destination: this browser and your signed-in Firebase Cloud Sync profile. Replacing overwrites your active progress and queues a Firebase Cloud Sync upload. Download a backup first if you need to keep the current state."
                                    : "Source: selected backup file. Destination: this browser's local guest profile. Replacing overwrites your active local progress in this browser. Download a backup first if you need to keep the current state."}
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2 [&>button]:min-h-11 [&>button]:focus-visible:outline-2 [&>button]:focus-visible:outline-offset-2 [&>button]:focus-visible:outline-[color:var(--wf-focus-ring)]">
                                <button ref={replaceCancelRef} type="button" className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                                    onClick={() => setPendingRestore(null)}>
                                    Cancel
                                </button>
                                <button type="button" className="rounded-lg bg-[color:var(--wf-warning)] px-4 py-2 text-sm font-semibold text-[#05080d] hover:opacity-90"
                                    onClick={confirmReplaceFromFile}>
                                    Replace progress
                                </button>
                            </div>
                        </div>
                    </div>
                ) : null}

                <label className="mt-4 block text-sm text-[color:var(--wf-text-muted)]">
                    Progress Pack JSON
                    <textarea
                        className="mt-1.5 w-full min-h-[180px] rounded-xl bg-[color:var(--wf-surface-input)] border border-[color:var(--wf-border-input)] px-3 py-2 text-[color:var(--wf-text-strong)] font-mono text-xs resize-y focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
                        value={text}
                        onChange={(e) => handleTextChange(e.target.value)}
                        placeholder="Paste a Progress Pack here to merge, or use 'Copy to Text Area' to export…"
                    />
                </label>

                <div className="mt-3 flex flex-wrap items-center gap-2 [&>button]:min-h-11 [&>button]:focus-visible:outline-2 [&>button]:focus-visible:outline-offset-2 [&>button]:focus-visible:outline-[color:var(--wf-focus-ring)]">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-[color:var(--wf-text-strong)] text-sm hover:bg-[color:var(--wf-hover)] transition-colors"
                        onClick={handleImportText}
                    >
                        Merge from Text
                    </button>
                    {text && (
                        <button
                            className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)]"
                            onClick={() => { setText(""); setStatus(null); }}
                        >
                            Clear
                        </button>
                    )}
                    {status && (
                        <span role="status" aria-live="polite" className={["text-sm font-medium", status.ok ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-danger)]"].join(" ")}>
                            {status.ok ? "✓" : "✗"} {status.msg}
                        </span>
                    )}
                </div>
            </div>

            {/* Google Drive */}
            <GoogleDriveSection exportJson={exportProgressPackJson} onImportResult={onImportResult} />

            {/* Help */}
            <div className="flex items-center gap-2 text-sm text-[color:var(--wf-text-muted)]">
                <span>Backup and restore help</span>
                <InfoHint label="Backup and restore help">
                    <div className="space-y-2">
                        <p>Download a backup before replacing or merging data.</p>
                        <ol className="list-decimal list-inside space-y-1">
                            <li>Download Backup saves a JSON file of the active profile.</li>
                            <li>Merge from File combines it with active progress; Replace from Backup File restores it after confirmation.</li>
                            <li>Copy to Text Area lets you move the JSON manually and Merge from Text imports it (up to 25 MiB).</li>
                            <li>Google Drive Backup stores a per-profile snapshot in your Drive; download older unscoped files from drive.google.com to import manually.</li>
                        </ol>
                    </div>
                </InfoHint>
            </div>
        </div>
    );
}
