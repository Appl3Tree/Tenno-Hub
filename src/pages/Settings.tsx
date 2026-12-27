// src/pages/Settings.tsx
import { lazy, Suspense, useId, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useTrackerStore } from "../store/store";
import { clearAllTennoHubDeviceStorage, scopedBackupKey } from "../store/scopedStorageCore";
import { cloudSync } from "../cloud/cloudSync";
import { WorkspacePanel, WorkspaceSegmented, WorkspaceSegmentedButton } from "../components/workspace/WorkspaceChrome";
import {
    getCompactRows,
    getStoredTimezone,
    setCompactRows,
    setStoredTimezone,
    setAppTheme,
    useAppTheme,
    type AppTheme,
} from "../lib/settingsPreferences";
import {
    setFarmingPlannerPreferences,
    useFarmingPlannerPreferences,
} from "../lib/farmingPlannerPreferences";
import { InfoHint } from "../ui/components/InfoHint";
import { useAccessibleDialog } from "../ui/hooks/useAccessibleDialog";
import { assertTextWithinImportLimit } from "../lib/importBounds";

const Diagnostics = lazy(() => import("./Diagnostics"));
const EMPTY_HIDDEN_CATEGORIES: readonly string[] = [];
const MAX_TROUBLESHOOTING_BYTES = 16 * 1024;

// Common timezone options
const TIMEZONE_OPTIONS = [
    { value: "UTC",                    label: "UTC" },
    { value: "America/New_York",       label: "Eastern (ET)" },
    { value: "America/Chicago",        label: "Central (CT)" },
    { value: "America/Denver",         label: "Mountain (MT)" },
    { value: "America/Los_Angeles",    label: "Pacific (PT)" },
    { value: "America/Anchorage",      label: "Alaska (AKT)" },
    { value: "Pacific/Honolulu",       label: "Hawaii (HT)" },
    { value: "Europe/London",          label: "London (GMT/BST)" },
    { value: "Europe/Paris",           label: "Central Europe (CET)" },
    { value: "Europe/Helsinki",        label: "Eastern Europe (EET)" },
    { value: "Europe/Moscow",          label: "Moscow (MSK)" },
    { value: "Asia/Dubai",             label: "Dubai (GST)" },
    { value: "Asia/Kolkata",           label: "India (IST)" },
    { value: "Asia/Bangkok",           label: "SE Asia (ICT)" },
    { value: "Asia/Shanghai",          label: "China (CST)" },
    { value: "Asia/Tokyo",             label: "Japan (JST)" },
    { value: "Asia/Seoul",             label: "Korea (KST)" },
    { value: "Australia/Sydney",       label: "Sydney (AEST)" },
    { value: "Pacific/Auckland",       label: "New Zealand (NZST)" },
];

// ── Sub-components ────────────────────────────────────────────────────────────

function SettingsSection(props: { title: string; description?: string; children: React.ReactNode }) {
    const titleId = useId();
    return (
        <section aria-labelledby={titleId} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
            <h2 id={titleId} className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{props.title}</h2>
            {props.description && (
                <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">{props.description}</div>
            )}
            <div className="mt-3">{props.children}</div>
        </section>
    );
}

function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
    const descId = useId();
    return (
        <div className="flex items-center justify-between gap-3">
            <div
                onClick={() => props.onChange(!props.checked)}
                className="min-w-0 flex-1 cursor-pointer select-none"
            >
                <div className="text-sm text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)] transition-colors">{props.label}</div>
                {props.description ? <div id={descId} className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">{props.description}</div> : null}
            </div>
            <button
                type="button"
                role="switch"
                aria-checked={props.checked}
                aria-label={props.label}
                aria-describedby={props.description ? descId : undefined}
                onClick={() => props.onChange(!props.checked)}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wf-surface-1)]"
            >
                <span
                    aria-hidden="true"
                    className={[
                        "relative inline-flex h-6 w-11 items-center rounded-full border transition-colors",
                        props.checked ? "border-transparent bg-[color:var(--wf-accent-primary)]" : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)]",
                    ].join(" ")}
                >
                    <span
                        className={[
                            "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
                            props.checked ? "translate-x-6" : "translate-x-1",
                        ].join(" ")}
                    />
                </span>
            </button>
        </div>
    );
}

function downloadProgressBackupJson(json: string, prefix: string): void {
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

// ── Compact row preview ───────────────────────────────────────────────────────

function CompactPreview({ compact }: { compact: boolean }) {
    const rows = ["Nano Spores", "Ferrite", "Rubedo"];
    return (
        <div className="mt-3 rounded-lg border border-[color:var(--wf-border-strong)] overflow-hidden">
            <div className="px-3 py-1.5 bg-[color:var(--wf-surface-2)] text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)] font-semibold">
                Preview — {compact ? "Compact" : "Normal"}
            </div>
            {rows.map((name, i) => (
                <div
                    key={name}
                    className={[
                        "flex items-center justify-between border-t border-[color:var(--wf-border-subtle)]/60 px-3",
                        compact ? "py-1" : "py-2.5",
                        i % 2 === 0 ? "bg-[color:var(--wf-surface-soft)]" : ""
                    ].join(" ")}
                >
                    <span className={compact ? "text-xs text-[color:var(--wf-text)]" : "text-sm text-[color:var(--wf-text)]"}>{name}</span>
                    <span className={compact ? "text-[10px] text-[color:var(--wf-text-dim)] font-mono" : "text-xs text-[color:var(--wf-text-muted)] font-mono"}>
                        {(i + 1) * 1200} / {(i + 1) * 2000}
                    </span>
                </div>
            ))}
        </div>
    );
}

// ── Main component ────────────────────────────────────────────────────────────

const WORLD_STATE_CATEGORIES: Array<{ key: string; label: string; description: string }> = [
    { key: "baro",      label: "Baro Ki'Teer",     description: "Void Trader visits and inventory" },
    { key: "varzia",    label: "Varzia",            description: "Prime Resurgence vault trader" },
    { key: "sentient",  label: "Sentient Outpost",  description: "Roaming sentient outpost alerts" },
    { key: "alerts",    label: "Alert missions",    description: "Limited-time global mission rewards" },
    { key: "invasions", label: "Invasions",         description: "Active invasion missions" },
    { key: "nightwave", label: "Nightwave",         description: "Season challenges and rep rewards" },
    { key: "events",    label: "Events",            description: "Timed in-game events" },
];

type TroubleshootingExport = { kind: "copied" } | { kind: "fallback"; json: string } | { kind: "error"; message: string };

function SupportDiagnostics({ openDiagnostics }: { openDiagnostics: () => void }) {
    const counts = useTrackerStore((s) => s.state.inventory.counts);
    const goalCount = useTrackerStore((s) => s.state.goals.length);
    const profileSaved = useTrackerStore((s) => Boolean(s.state.player.accountId || s.state.player.displayName));
    const platform = useTrackerStore((s) => s.state.player.platform);
    const [result, setResult] = useState<TroubleshootingExport | null>(null);
    const [copying, setCopying] = useState(false);
    const [downloadFailed, setDownloadFailed] = useState(false);
    const buildId = typeof document !== "undefined"
        ? document.querySelector<HTMLMetaElement>('meta[name="wfpt-build-id"]')?.content ?? "unknown"
        : "unknown";
    const inventoryCount = Object.keys(counts).length;

    async function copyTroubleshootingInfo() {
        setDownloadFailed(false);
        let json: string;
        try {
            // Only support metadata and aggregates; no names, Account IDs, token data, or individual progress entries.
            assertTextWithinImportLimit(buildId, "Build ID", MAX_TROUBLESHOOTING_BYTES);
            json = JSON.stringify({ build: buildId, profile: profileSaved ? "saved" : "not set", goals: goalCount, inventory: inventoryCount, platform }, null, 2);
            assertTextWithinImportLimit(json, "Troubleshooting info", MAX_TROUBLESHOOTING_BYTES);
        } catch {
            setResult({ kind: "error", message: "Troubleshooting info exceeds 16 KiB. Reload and try again, or share only the build and profile status shown above." });
            return;
        }
        setCopying(true);
        try {
            await navigator.clipboard.writeText(json);
            setResult({ kind: "copied" });
        } catch {
            setResult({ kind: "fallback", json });
        } finally {
            setCopying(false);
        }
    }

    return (
        <SettingsSection title="App & Save Diagnostics" description="A quick health check you can share when asking for help.">
            <div className="grid gap-3 sm:grid-cols-4">
                <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="text-xs text-[color:var(--wf-text-muted)]">Build</div><div className="mt-1 truncate font-mono text-sm text-[color:var(--wf-text-strong)]">{buildId}</div></div>
                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="text-xs text-[color:var(--wf-text-muted)]">Profile</div><div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">{profileSaved ? "Saved" : "Not set"}</div></div>
                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="text-xs text-[color:var(--wf-text-muted)]">Goals</div><div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">{goalCount}</div></div>
                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="text-xs text-[color:var(--wf-text-muted)]">Inventory entries</div><div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">{inventoryCount}</div></div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void copyTroubleshootingInfo()} disabled={copying} className="min-h-11 rounded-lg bg-[color:var(--wf-accent-primary)] px-3 py-2 text-sm font-semibold text-[color:var(--wf-selection-text)] hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Copy Troubleshooting Info</button>
                <button type="button" onClick={openDiagnostics} className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Open Catalog &amp; Data Diagnostics</button>
                {result?.kind === "copied" ? <span role="status" className="text-xs text-[color:var(--wf-text-muted)]">Copied</span> : null}
            </div>
            {result?.kind === "error" ? <p role="alert" className="mt-3 text-sm text-[color:var(--wf-danger)]">{result.message}</p> : null}
            {result?.kind === "fallback" ? (
                <div className="mt-3 space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                    <p role="status" className="text-sm text-[color:var(--wf-text-muted)]">Clipboard unavailable. Select and copy the redacted info below, or download it as JSON.</p>
                    <label className="block text-sm font-medium text-[color:var(--wf-text)]">
                        Redacted troubleshooting info
                        <textarea
                            readOnly
                            rows={7}
                            value={result.json}
                            onFocus={(event) => event.currentTarget.select()}
                            className="mt-1 block w-full resize-y rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] p-2 font-mono text-xs text-[color:var(--wf-text-strong)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
                        />
                    </label>
                    <button
                        type="button"
                        className="min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
                        onClick={() => {
                            try {
                                downloadProgressBackupJson(result.json, "tenno-hub-troubleshooting");
                                setDownloadFailed(false);
                            } catch {
                                setDownloadFailed(true);
                            }
                        }}
                    >
                        Download Troubleshooting Info
                    </button>
                    {downloadFailed ? <p role="alert" className="text-sm text-[color:var(--wf-danger)]">Could not start the download. Select the redacted text above to copy it manually.</p> : null}
                </div>
            ) : null}
        </SettingsSection>
    );
}

function TroubleshootingTab({ initialView = "support" }: { initialView?: "support" | "diagnostics" }) {
    const [view, setView] = useState(initialView);

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <WorkspaceSegmented className="w-full sm:w-fit">
                    <WorkspaceSegmentedButton
                        active={view === "support"}
                        onClick={() => setView("support")}
                        className="min-h-11 flex-1 sm:flex-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        Support &amp; Save Health
                    </WorkspaceSegmentedButton>
                    <WorkspaceSegmentedButton
                        active={view === "diagnostics"}
                        onClick={() => setView("diagnostics")}
                        className="min-h-11 flex-1 sm:flex-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        Catalog &amp; Data Diagnostics
                    </WorkspaceSegmentedButton>
                </WorkspaceSegmented>
            </div>

            {view === "support" ? (
                <>
                    <SupportDiagnostics openDiagnostics={() => setView("diagnostics")} />

                    <SettingsSection title="Account ID help" description="If support asks for your Warframe Account ID, copy the gid cookie from warframe.com.">
                        <ol className="ml-5 list-decimal space-y-1 text-sm text-[color:var(--wf-text-muted)]">
                            <li>Sign in at <a className="text-[color:var(--wf-accent-text)] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" href="https://www.warframe.com/" target="_blank" rel="noreferrer">warframe.com</a>.</li>
                            <li>Open browser DevTools → Application/Storage → Cookies → warframe.com.</li>
                            <li>Copy the <code className="font-mono text-[color:var(--wf-text)]">gid</code> value into Account ID in the profile menu.</li>
                        </ol>
                    </SettingsSection>
                </>
            ) : (
                <section aria-label="Catalog and Data Diagnostics" className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                    <Suspense fallback={<div role="status" className="text-sm text-[color:var(--wf-text-muted)]">Loading diagnostics…</div>}>
                        <Diagnostics />
                    </Suspense>
                </section>
            )}
        </div>
    );
}

function ResetConfirmModal(props: {
    mode: "defaults" | "all" | "device" | null;
    returnFocusRef?: RefObject<HTMLElement | null>;
    onDownloadBackup: () => void;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    const titleId = useId();
    const descId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const cancelRef = useRef<HTMLButtonElement | null>(null);
    const [backupResult, setBackupResult] = useState<{ ok: boolean; message: string } | null>(null);
    const { mode, onCancel } = props;

    useAccessibleDialog({
        isOpen: Boolean(mode),
        onClose: onCancel,
        dialogRef,
        initialFocusRef: cancelRef,
        returnFocusRef: props.returnFocusRef,
    });

    if (!mode) return null;

    const isAll = mode === "all";
    const isDevice = mode === "device";

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm" aria-hidden="true" onClick={onCancel} />
            <div
                ref={dialogRef}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descId}
                tabIndex={-1}
                className="wf-dialog relative w-full max-w-lg rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] p-5 shadow-[var(--wf-shadow-overlay)] focus:outline-none"
            >
                <h2 id={titleId} className="text-base font-semibold text-[color:var(--wf-text-strong)]">
                    {isDevice
                        ? "Clear All Tenno-Hub Data on This Device?"
                        : isAll
                            ? "Reset Active Profile Data?"
                            : "Reset Progress to Defaults?"}
                </h2>
                <div id={descId} className="mt-2 space-y-2 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                    <p>
                        {isDevice
                            ? "This removes Tenno-Hub’s saved profiles, local recovery backups, and preferences from this browser. It cannot be undone without a downloaded backup."
                            : isAll
                                ? "This deletes your active profile's saved progress, local pre-reset/pre-migration recovery backups, and planner preferences back to factory defaults. This action cannot be undone without a backup."
                                : "This replaces your tracked inventory, goals, mastery, and syndicate progress in this browser with starter defaults while keeping your theme, timezone, and display preferences. An automatic pre-reset snapshot is saved locally for this profile before resetting."}
                    </p>
                    <p className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text)]">
                        <strong className="font-semibold text-[color:var(--wf-text-strong)]">Local vs. Cloud Sync:</strong>{" "}
                        {isDevice
                            ? "Cloud and Google Drive backups are not deleted. This action is available only while signed out."
                            : "If you are signed out, only this browser is affected. If you are signed in to Cloud Sync, the reset state will also sync to and overwrite your cloud profile."}
                    </p>
                </div>
                {backupResult ? (
                    <p role={backupResult.ok ? "status" : "alert"} className={backupResult.ok
                        ? "mt-3 text-sm text-[color:var(--wf-success)]"
                        : "mt-3 text-sm text-[color:var(--wf-danger)]"}>
                        {backupResult.message}
                    </p>
                ) : null}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            try {
                                props.onDownloadBackup();
                                setBackupResult({ ok: true, message: "Progress Pack JSON backup downloaded." });
                            } catch (error) {
                                setBackupResult({ ok: false, message: `${error instanceof Error ? error.message : "Could not download the backup."} Cancel this reset to keep your progress and reduce the size of your save before trying again.` });
                            }
                        }}
                        className="min-h-11 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        Download Backup First
                    </button>
                    <div className="flex flex-wrap justify-end gap-2">
                        <button
                            ref={cancelRef}
                            type="button"
                            onClick={onCancel}
                            className="min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={props.onConfirm}
                            className={[
                                "min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                isAll || isDevice
                                    ? "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)] hover:brightness-110"
                                    : "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]",
                            ].join(" ")}
                        >
                            {isDevice ? "Clear All Device Data" : isAll ? "Reset Active Profile" : "Reset to Defaults"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function Settings(props: { initialTab?: "preferences" | "troubleshooting" } = {}) {
    const resetToDefaults  = useTrackerStore((s) => s.resetToDefaults);
    const { phase: cloudPhase } = useSyncExternalStore(cloudSync.subscribe, cloudSync.getSnapshot);
    const canClearDevice = cloudPhase === "guest" || cloudPhase === "disabled";
    const resetAllLocalData = useTrackerStore((s) => s.resetAllLocalData);
    const exportProgressPackJson = useTrackerStore((s) => s.exportProgressPackJson);
    const toggleWorldStateCategoryHidden = useTrackerStore((s) => s.toggleWorldStateCategoryHidden);
    const hiddenCategories = useTrackerStore(
        (s) => s.state.ui.hiddenWorldStateCategories ?? EMPTY_HIDDEN_CATEGORIES,
    );

    const theme = useAppTheme();
    const farmingPreferences = useFarmingPlannerPreferences();
    const [compact, setCompact]     = useState(getCompactRows);
    const [timezone, setTimezone]   = useState(getStoredTimezone);
    const [tab, setTab] = useState<"preferences" | "troubleshooting">(props.initialTab ?? "preferences");
    const [confirmResetMode, setConfirmResetMode] = useState<"defaults" | "all" | "device" | null>(null);
    const [statusMessage, setStatusMessage] = useState<string | null>(null);
    const resetDefaultsButtonRef = useRef<HTMLButtonElement | null>(null);
    const resetAllButtonRef = useRef<HTMLButtonElement | null>(null);
    const resetDeviceButtonRef = useRef<HTMLButtonElement | null>(null);
    const lastResetTriggerRef = useRef<HTMLElement | null>(null);

    function handleTheme(t: AppTheme) {
        setAppTheme(t);
    }

    function handleCompact(v: boolean) {
        setCompact(v);
        setCompactRows(v);
    }

    function handleTimezone(tz: string) {
        setTimezone(tz);
        setStoredTimezone(tz);
    }

    return (
        <div className="space-y-4">
            {/* Header */}
            <WorkspacePanel className="p-4" aria-labelledby="settings-page-title">
                <h1 id="settings-page-title" className="text-lg font-semibold text-[color:var(--wf-text-strong)]">Settings</h1>
                <div className="text-sm text-[color:var(--wf-text-muted)] mt-1">Customize appearance, list density, world-state alerts, and time display.</div>
            </WorkspacePanel>

            <WorkspaceSegmented className="w-full sm:w-fit">
                <WorkspaceSegmentedButton active={tab === "preferences"} onClick={() => setTab("preferences")} className="min-h-11 flex-1 sm:flex-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Preferences</WorkspaceSegmentedButton>
                <WorkspaceSegmentedButton active={tab === "troubleshooting"} onClick={() => setTab("troubleshooting")} className="min-h-11 flex-1 sm:flex-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Troubleshooting</WorkspaceSegmentedButton>
            </WorkspaceSegmented>

            {statusMessage ? (
                <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--wf-border-accent)] bg-[color:var(--wf-success-soft)] px-4 py-3 text-sm text-[color:var(--wf-text-strong)]"
                >
                    <span>{statusMessage}</span>
                    <button
                        type="button"
                        onClick={() => setStatusMessage(null)}
                        className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                    >
                        Dismiss
                    </button>
                </div>
            ) : null}

            {tab === "troubleshooting" ? (
                <TroubleshootingTab initialView={props.initialTab === "troubleshooting" ? "diagnostics" : "support"} />
            ) : null}
            {tab === "preferences" ? <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">

                {/* Left column: Appearance + Farming Planner */}
                <div className="space-y-4">

                    {/* Appearance */}
                    <SettingsSection title="Appearance">
                        <div className="space-y-4">
                            {/* Theme toggle */}
                            <div>
                                <div className="text-xs text-[color:var(--wf-text-muted)] mb-2">Theme</div>
                                <WorkspaceSegmented className="gap-2 bg-transparent border-transparent shadow-none p-0">
                                    {(["dark", "light"] as AppTheme[]).map(t => (
                                        <WorkspaceSegmentedButton
                                            key={t}
                                            onClick={() => handleTheme(t)}
                                            active={theme === t}
                                            aria-pressed={theme === t}
                                            className={[
                                                "flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors",
                                                theme === t
                                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"
                                            ].join(" ")}
                                        >
                                            {t === "dark"
                                                ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>
                                                : <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" /></svg>
                                            }
                                            {t.charAt(0).toUpperCase() + t.slice(1)}
                                            {theme === t && <svg className="w-3.5 h-3.5 text-[color:var(--wf-accent-text)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                                        </WorkspaceSegmentedButton>
                                    ))}
                                </WorkspaceSegmented>
                            </div>

                            {/* Compact list rows toggle + live preview */}
                            <div>
                                <Toggle
                                    checked={compact}
                                    onChange={handleCompact}
                                    label="Compact list rows"
                                    description="Reduce row height in item lists for a denser view."
                                />
                                <CompactPreview compact={compact} />
                            </div>
                        </div>
                    </SettingsSection>

                    <SettingsSection
                        title="Farming Planner"
                        description="Control how farming recommendations handle progression locks and spoiler-sensitive regions."
                    >
                        <div className="space-y-4">
                            <div>
                                <label htmlFor="farming-accessibility-mode" className="text-sm text-[color:var(--wf-text)]">
                                    Progression access
                                </label>
                                <select
                                    id="farming-accessibility-mode"
                                    value={farmingPreferences.accessibilityMode}
                                    onChange={(event) => setFarmingPlannerPreferences({ accessibilityMode: event.target.value as typeof farmingPreferences.accessibilityMode })}
                                    className="mt-1.5 min-h-11 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    <option value="accessible-only">Accessible only</option>
                                    <option value="prioritize-accessible">Prioritize accessible</option>
                                    <option value="ignore-prerequisites">Ignore prerequisites</option>
                                </select>
                                <div className="mt-1.5 flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                                    <InfoHint label="About progression access">Accessible only hides locked routes. Prioritize accessible shows them after routes you can use now. Ignore prerequisites includes known locked routes and labels their gates.</InfoHint>
                                    <span>Choose how locked farming routes appear.</span>
                                </div>
                            </div>
                            <Toggle
                                checked={farmingPreferences.spoilerProtection}
                                onChange={(spoilerProtection) => setFarmingPlannerPreferences({ spoilerProtection })}
                                label="Spoiler protection"
                                description="Hide spoiler-sensitive routes until their quest gates are complete."
                            />
                        </div>
                    </SettingsSection>

                </div>

                {/* Right column: Time & Timezone + About */}
                <div className="space-y-4">

                    {/* Time & Timezone */}
                    <SettingsSection title="Time & Timezone" description="Controls how reset times and event times are displayed across the app.">
                        <div className="space-y-3">
                            <div>
                                <label htmlFor="settings-timezone" className="text-xs text-[color:var(--wf-text-muted)] block mb-1.5">Display timezone</label>
                                <select
                                    id="settings-timezone"
                                    value={timezone}
                                    onChange={e => handleTimezone(e.target.value)}
                                    className="min-h-11 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {TIMEZONE_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </select>
                                <div className="mt-1.5 flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                                    <InfoHint label="About display timezone">The UTC/Local toggle controls which format is shown. This timezone is used when Local is selected.</InfoHint>
                                    <span>Used for Local times across the app.</span>
                                </div>
                            </div>
                        </div>
                    </SettingsSection>

                    {/* World Events */}
                    <SettingsSection title="World Events" description="Choose which categories appear in the notification popup, Dashboard, and World State page.">
                        <div className="space-y-2">
                            {WORLD_STATE_CATEGORIES.map(cat => {
                                const hidden = hiddenCategories.includes(cat.key);
                                return (
                                    <div key={cat.key} className="flex items-center justify-between gap-3">
                                        <div
                                            onClick={() => toggleWorldStateCategoryHidden(cat.key)}
                                            className="min-w-0 flex-1 cursor-pointer select-none"
                                        >
                                            <div className="text-sm text-[color:var(--wf-text)]">{cat.label}</div>
                                            <div className="text-xs text-[color:var(--wf-text-dim)]">{cat.description}</div>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={!hidden}
                                            aria-label={`Show ${cat.label} in World Events`}
                                            onClick={() => toggleWorldStateCategoryHidden(cat.key)}
                                            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wf-surface-1)]"
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={[
                                                    "relative inline-flex h-6 w-11 items-center rounded-full border transition-colors",
                                                    hidden
                                                        ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)]"
                                                        : "border-transparent bg-[color:var(--wf-accent-primary)]",
                                                ].join(" ")}
                                            >
                                                <span
                                                    className={[
                                                        "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
                                                        hidden ? "translate-x-1" : "translate-x-6",
                                                    ].join(" ")}
                                                />
                                            </span>
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    </SettingsSection>

                    {/* About */}
                    <SettingsSection title="About">
                        <div className="space-y-3 text-sm text-[color:var(--wf-text-muted)]">
                            <p>Tenno Hub is a fan-made progression tool. Not affiliated with Digital Extremes.</p>
                            <div className="flex flex-wrap gap-3">
                                <a href="https://ko-fi.com/appl3tree" target="_blank" rel="noopener noreferrer"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-accent-gold)] hover:brightness-110 transition-colors">
                                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M23.881 8.948c-.773-4.085-4.859-4.593-4.859-4.593H.723c-.604 0-.679.798-.679.798s-.082 7.324-.022 11.822c.164 2.424 2.586 2.672 2.586 2.672s8.267-.023 11.966-.049c2.438-.426 2.683-2.566 2.658-3.734 4.352.24 7.422-2.831 6.649-6.916zm-11.062 3.511c-1.246 1.453-4.011 3.976-4.011 3.976s-.121.119-.31.023c-.076-.057-.108-.09-.108-.09-.443-.441-3.368-3.049-4.034-3.954-.709-.965-1.041-2.7-.091-3.71.951-1.01 3.005-1.086 4.363.407 0 0 1.565-1.782 3.468-.963 1.904.82 1.832 3.011.723 4.311zm6.173.478c-.928.116-1.682.028-1.682.028V7.284h1.77s1.971.551 1.971 2.638c0 1.913-.985 2.667-2.059 3.015z"/></svg>
                                    Support on Ko-fi
                                </a>
                                <a href="https://github.com/Appl3Tree/Tenno-Hub" target="_blank" rel="noopener noreferrer"
                                    className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-2)] transition-colors">
                                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>
                                    View on GitHub
                                </a>
                            </div>
                        </div>
                    </SettingsSection>

                </div>
            </div>

            <section
                aria-labelledby="settings-danger-zone-title"
                className="rounded-xl border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] p-4"
            >
                <h2 id="settings-danger-zone-title" className="text-sm font-semibold text-[color:var(--wf-danger)]">Danger Zone</h2>
                <p className="mt-1 text-sm text-[color:var(--wf-text-muted)]">
                    Reset actions overwrite your active progress in this browser and, when signed in to Cloud Sync, also overwrite your synced cloud profile. Download a backup JSON before resetting if you want a recovery copy.
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Reset to Defaults</div>
                        <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">Replaces tracked inventory, goals, mastery, and syndicate progress with starter defaults while keeping theme, timezone, and display preferences. If signed in, this also syncs to Cloud Sync.</div>
                        <div className="mt-3">
                            <button
                                ref={resetDefaultsButtonRef}
                                type="button"
                                className="min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm font-medium text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={() => {
                                    lastResetTriggerRef.current = resetDefaultsButtonRef.current;
                                    setConfirmResetMode("defaults");
                                }}
                            >
                                Reset to Defaults
                            </button>
                        </div>
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-surface-1)] p-3">
                        <div className="text-sm font-semibold text-[color:var(--wf-danger)]">Reset Active Profile</div>
                        <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">Clears your active profile's saved progress, scoped recovery backups, and planner preferences. If signed in, this also overwrites your Cloud Sync profile.</div>
                        <div className="mt-3">
                            <button
                                ref={resetAllButtonRef}
                                type="button"
                                className="min-h-11 rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-danger)] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={() => {
                                    lastResetTriggerRef.current = resetAllButtonRef.current;
                                    setConfirmResetMode("all");
                                }}
                            >
                                Reset Active Profile
                            </button>
                        </div>
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-surface-1)] p-3">
                        <div className="text-sm font-semibold text-[color:var(--wf-danger)]">Clear All Data on This Device</div>
                        <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">Removes saved Tenno-Hub profiles, local recovery backups, and app preferences from this browser. {canClearDevice ? "Cloud backups are kept." : "Sign out of Cloud Sync first."}</div>
                        <div className="mt-3">
                            <button
                                ref={resetDeviceButtonRef}
                                type="button"
                                disabled={!canClearDevice}
                                className="min-h-11 rounded-lg border border-[color:var(--wf-danger)]/60 bg-[color:var(--wf-danger-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--wf-danger)] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={() => {
                                    lastResetTriggerRef.current = resetDeviceButtonRef.current;
                                    setConfirmResetMode("device");
                                }}
                            >
                                Clear All Device Data
                            </button>
                        </div>
                    </div>
                </div>
            </section>
            </div> : null}

            <ResetConfirmModal
                key={confirmResetMode ?? "closed"}
                mode={confirmResetMode}
                returnFocusRef={lastResetTriggerRef}
                onDownloadBackup={() => {
                    const json = exportProgressPackJson();
                    assertTextWithinImportLimit(json, "Progress Pack backup");
                    downloadProgressBackupJson(json, "tenno-hub-pre-reset-backup");
                }}
                onCancel={() => setConfirmResetMode(null)}
                onConfirm={() => {
                    const mode = confirmResetMode;
                    setConfirmResetMode(null);
                    if (mode === "device") {
                        const phase = cloudSync.getSnapshot().phase;
                        if (phase !== "guest" && phase !== "disabled") {
                            setStatusMessage("Sign out of Cloud Sync before clearing this browser.");
                            return;
                        }
                        if (clearAllTennoHubDeviceStorage()) {
                            window.location.reload();
                        } else {
                            setStatusMessage("Browser storage could not be cleared. Use your browser’s site settings.");
                        }
                    } else if (mode === "all") {
                        resetAllLocalData();
                        setStatusMessage("Active profile progress and local recovery backups have been reset.");
                    } else if (mode === "defaults") {
                        try {
                            localStorage.setItem(
                                scopedBackupKey("wfpt_pre_reset_backup_v2"),
                                JSON.stringify({
                                    backedUpAtIso: new Date().toISOString(),
                                    progressPackJson: exportProgressPackJson(),
                                }),
                            );
                        } catch {
                            /* storage quota or private browsing */
                        }
                        resetToDefaults();
                        setStatusMessage("Progress reset to defaults. Theme and display preferences were kept.");
                    }
                }}
            />
        </div>
    );
}
