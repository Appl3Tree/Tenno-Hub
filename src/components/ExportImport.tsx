// ===== FILE: src/components/ExportImport.tsx =====
import { useEffect, useRef, useState } from "react";
import { useTrackerStore } from "../store/store";
import { ProgressPackSchemaV2 } from "../store/progressPack";
import {
    isConfigured,
    isConnected,
    connect,
    disconnect,
    saveToGoogleDrive,
    restoreFromGoogleDrive,
    getDriveBackupFileName,
    getLastSyncTime,
    getLastSyncLink,
    wasConnected,
} from "../lib/googleDrive";
import { WorkspaceConfirmModal, WorkspacePanel } from "./workspace/WorkspaceChrome";
import { InfoHint } from "../ui/components/InfoHint";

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

const MAX_IMPORT_FILE_BYTES = 25 * 1024 * 1024;

function errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}

function validateGoogleDriveUrl(raw: string | null | undefined): string | null {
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
// ── Google Drive section ──────────────────────────────────────────────────────

function GoogleDriveSection({ exportJson }: { exportJson: () => string }) {
    const restoreProgressPackJson = useTrackerStore((s) => s.restoreProgressPackJson);

    const configured = isConfigured();
    const [connected, setConnected]     = useState(isConnected);
    const [driveStatus, setDriveStatus] = useState<{ msg: string; ok: boolean } | null>(null);
    const [busy, setBusy]               = useState(false);
    const [lastSync, setLastSync]       = useState<string | null>(getLastSyncTime);
    const [lastSyncLink, setLastSyncLink] = useState<string | null>(() => validateGoogleDriveUrl(getLastSyncLink()));
    const [driveConfirm, setDriveConfirm] = useState<"restore" | "disconnect" | null>(null);
    // True when the user previously connected but the in-memory token has expired
    // (happens on every page reload — GIS token model is ephemeral by design).
    const previouslyConnected = !connected && wasConnected();

    // Refresh connected state whenever window regains focus (e.g. after OAuth popup)
    useEffect(() => {
        const onFocus = () => setConnected(isConnected());
        window.addEventListener("focus", onFocus);
        return () => window.removeEventListener("focus", onFocus);
    }, []);

    async function handleConnect() {
        setBusy(true);
        setDriveStatus(null);
        try {
            await connect();
            setConnected(true);
            setDriveStatus({ msg: "Connected to Google Drive.", ok: true });
        } catch (error: unknown) {
            setDriveStatus({ msg: errorMessage(error, "Connection failed."), ok: false });
        } finally {
            setBusy(false);
        }
    }

    async function handleSave() {
        setBusy(true);
        setDriveStatus(null);
        try {
            const json = exportJson();
            const result = await saveToGoogleDrive(json);
            setLastSync(result.modifiedTime);
            setLastSyncLink(validateGoogleDriveUrl(result.webViewLink));
            setDriveStatus({ msg: `Saved to Google Drive as ${getDriveBackupFileName()}.`, ok: true });
        } catch (error: unknown) {
            setDriveStatus({ msg: errorMessage(error, "Save failed."), ok: false });
        } finally {
            setBusy(false);
        }
    }

    async function executeRestore() {
        setDriveConfirm(null);
        setBusy(true);
        setDriveStatus(null);
        try {
            const json = await restoreFromGoogleDrive();
            const res  = restoreProgressPackJson(json);
            setDriveStatus({
                msg: res.ok ? "Progress restored from Google Drive." : (res.error ?? "Restore failed."),
                ok: res.ok,
            });
        } catch (error: unknown) {
            setDriveStatus({ msg: errorMessage(error, "Restore failed."), ok: false });
        } finally {
            setBusy(false);
        }
    }

    async function executeDisconnect() {
        setDriveConfirm(null);
        await disconnect();
        setConnected(false);
        setLastSync(null);
        setLastSyncLink(null);
        setDriveStatus(null);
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
                        Your progress is normally stored only in <span className="text-[color:var(--wf-text)]">this browser</span>.
                        If you clear your browser data, it's gone. Google Drive Backup saves a copy of your progress
                        to a file in <span className="text-[color:var(--wf-text)]">your own Google Drive</span> so you can
                        restore it anytime — or pick it up on another device.
                    </p>
                    <p>
                        <span className="font-medium text-[color:var(--wf-text-strong)]">Privacy: </span>
                        The app only gets permission to access the single file it creates
                        (<span className="font-mono text-xs text-[color:var(--wf-text)]">wf-tracker-progress.json</span>).
                        It cannot read, modify, or see anything else in your Drive.
                    </p>
                    <p className="text-xs text-[color:var(--wf-text-dim)]">
                        Saves are <span className="text-[color:var(--wf-text-muted)]">manual</span> — your Drive file only updates when you click
                        "Save to Drive". Nothing is sent automatically.
                        The Drive connection lasts for the current browser session only; you'll need to reconnect after a page reload.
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
                            {/* Previously connected — show reconnect prompt */}
                            {previouslyConnected && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-3 py-2.5 text-xs text-[color:var(--wf-warning)]">
                                    <span>
                                        <span className="font-semibold">Session expired.</span>{" "}
                                        Google Drive connections aren't saved between page loads — click to reconnect.
                                    </span>
                                    <button
                                        type="button"
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-warning)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                        onClick={handleConnect}
                                        disabled={busy}
                                    >
                                        {busy ? "Connecting…" : "Reconnect"}
                                    </button>
                                </div>
                            )}
                            <div className="flex flex-wrap items-center gap-3">
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-info)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                    onClick={handleConnect}
                                    disabled={busy}
                                >
                                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/></svg>
                                    {busy ? "Connecting…" : "Connect Google Drive"}
                                </button>
                                <span className="text-xs text-[color:var(--wf-text-dim)]">
                                    A Google sign-in window will open.
                                </span>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-success)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                    onClick={handleSave}
                                    disabled={busy}
                                >
                                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
                                    {busy ? "Saving…" : "Save to Drive"}
                                </button>
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                    onClick={() => setDriveConfirm("restore")}
                                    disabled={busy}
                                >
                                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="8 16 12 12 16 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
                                    {busy ? "Restoring…" : "Restore from Drive"}
                                </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-4 text-xs text-[color:var(--wf-text-dim)]">
                                {lastSync && (
                                    <span>
                                        Last saved: <span className="text-[color:var(--wf-text-muted)]">{formatRelativeTime(lastSync)}</span>
                                        <span className="ml-1 text-[color:var(--wf-text-dim)]">({new Date(lastSync).toLocaleString()})</span>
                                    </span>
                                )}
                                {(() => {
                                    const safeSyncLink = validateGoogleDriveUrl(lastSyncLink);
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
                                    className="text-[color:var(--wf-text-dim)] transition-colors hover:text-[color:var(--wf-danger)]"
                                    onClick={() => setDriveConfirm("disconnect")}
                                    disabled={busy}
                                >
                                    Disconnect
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
                message="This will overwrite your current local progress with the backup stored in Google Drive."
                confirmLabel="Restore from Drive"
                danger
                onConfirm={() => { void executeRestore(); }}
                onCancel={() => setDriveConfirm(null)}
            />
            <WorkspaceConfirmModal
                open={driveConfirm === "disconnect"}
                title="Disconnect from Google Drive?"
                message="This only removes the connection in this browser. Your backup file in Drive is not deleted."
                confirmLabel="Disconnect"
                onConfirm={() => { void executeDisconnect(); }}
                onCancel={() => setDriveConfirm(null)}
            />
        </WorkspacePanel>
    );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ExportImport() {
    const exportProgressPackJson = useTrackerStore((s) => s.exportProgressPackJson);
    const importProgressPackJson = useTrackerStore((s) => s.importProgressPackJson);
    const restoreProgressPackJson = useTrackerStore((s) => s.restoreProgressPackJson);

    const [text, setText] = useState("");
    const [status, setStatus] = useState<{ msg: string; ok: boolean } | null>(null);
    const [pendingRestore, setPendingRestore] = useState<string | null>(null);
    const fileModeRef = useRef<"merge" | "replace">("merge");
    const fileRef = useRef<HTMLInputElement | null>(null);
    const replaceButtonRef = useRef<HTMLButtonElement | null>(null);
    const replaceCancelRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        if (pendingRestore) replaceCancelRef.current?.focus();
    }, [pendingRestore]);

    function openFilePicker(mode: "merge" | "replace") {
        fileModeRef.current = mode;
        fileRef.current?.click();
    }

    function handleImportText() {
        if (!text.trim()) { setStatus({ msg: "Nothing to import — paste your progress pack first.", ok: false }); return; }
        const res = importProgressPackJson(text);
        setStatus({ msg: res.ok ? "Progress Pack merged successfully." : (res.error ?? "Merge failed."), ok: res.ok });
    }

    function handleImportFile(raw: string, mode: "merge" | "replace") {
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
            setPendingRestore(raw);
            setStatus(null);
            return;
        }

        const res = importProgressPackJson(raw);
        setStatus({ msg: res.ok ? "Progress Pack merged successfully." : (res.error ?? "Merge failed."), ok: res.ok });
    }

    function confirmReplaceFromFile() {
        if (!pendingRestore) return;
        const res = restoreProgressPackJson(pendingRestore);
        setStatus({
            msg: res.ok ? "Backup restored. Current local progress was replaced." : (res.error ?? "Restore failed."),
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
                    Export your entire local progress to JSON so you can back it up or move it to another device.
                    Merge another pack with this browser, or replace local progress from a backup file.
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                    <button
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
                        onClick={() => setText(exportProgressPackJson())}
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
                        onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const mode = fileModeRef.current;
                            fileModeRef.current = "merge";
                            if (file.size > MAX_IMPORT_FILE_BYTES) {
                                setStatus({ msg: "Backup file exceeds the 25 MiB size limit.", ok: false });
                                e.target.value = "";
                                return;
                            }
                            handleImportFile(await file.text(), mode);
                            e.target.value = "";
                        }}
                    />
                </div>

                {pendingRestore ? (
                    <div role="alertdialog" aria-modal="true" aria-labelledby="progress-pack-replace-title"
                        aria-describedby="progress-pack-replace-description"
                        onKeyDown={(event) => {
                            if (event.key === "Escape") {
                                event.preventDefault();
                                setPendingRestore(null);
                                replaceButtonRef.current?.focus();
                                return;
                            }
                            if (event.key === "Tab") {
                                const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
                                const first = buttons[0];
                                const last = buttons[buttons.length - 1];
                                if (event.shiftKey && document.activeElement === first) {
                                    event.preventDefault();
                                    last?.focus();
                                } else if (!event.shiftKey && document.activeElement === last) {
                                    event.preventDefault();
                                    first?.focus();
                                }
                            }
                        }}
                        className="mt-4 rounded-xl border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] p-4">
                        <h3 id="progress-pack-replace-title" className="font-semibold text-[color:var(--wf-warning)]">
                            Replace current local progress?
                        </h3>
                        <p id="progress-pack-replace-description" className="mt-1 text-sm text-[color:var(--wf-text)]">
                            This backup replaces Progress Pack data in this browser, including inventory and saved progress.
                            Download a backup first if you need to keep the current state.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <button ref={replaceCancelRef} type="button" className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                                onClick={() => {
                                    setPendingRestore(null);
                                    replaceButtonRef.current?.focus();
                                }}>
                                Cancel
                            </button>
                            <button type="button" className="rounded-lg bg-[color:var(--wf-warning)] px-4 py-2 text-sm font-semibold text-[#05080d] hover:opacity-90"
                                onClick={() => {
                                    confirmReplaceFromFile();
                                    replaceButtonRef.current?.focus();
                                }}>
                                Replace local progress
                            </button>
                        </div>
                    </div>
                ) : null}

                <textarea
                    className="mt-4 w-full min-h-[180px] rounded-xl bg-[color:var(--wf-surface-input)] border border-[color:var(--wf-border-input)] px-3 py-2 text-[color:var(--wf-text-strong)] font-mono text-xs resize-y focus:outline-none focus:border-[color:var(--wf-accent-border)]"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Paste a Progress Pack here to merge, or use 'Copy to Text Area' to export…"
                />

                <div className="mt-3 flex flex-wrap items-center gap-2">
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
            <GoogleDriveSection exportJson={exportProgressPackJson} />

            {/* Help */}
            <div className="flex items-center gap-2 text-sm text-[color:var(--wf-text-muted)]">
                <span>Backup and restore help</span>
                <InfoHint label="Backup and restore help">
                    <div className="space-y-2">
                        <p>Your progress is stored in this browser. Download a backup before replacing or merging data.</p>
                        <ol className="list-decimal list-inside space-y-1">
                            <li>Download Backup saves a JSON file.</li>
                            <li>Merge from File combines it with current progress; Replace from Backup File restores it exactly.</li>
                            <li>Copy to Text Area lets you move the JSON manually and Merge from Text imports it.</li>
                            <li>Google Drive Backup can preserve a copy across devices when enabled.</li>
                        </ol>
                    </div>
                </InfoHint>
            </div>
        </div>
    );
}
