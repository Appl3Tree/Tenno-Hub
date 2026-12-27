import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { buildRouteHash, parseRouteHash } from "../app/routeHash";
import ExportImport from "../components/ExportImport";
import { useTrackerStore } from "../store/store";
import { computeProfileImportDiff, formatSyncAge, type ProfileImportDiff } from "../utils/profileImportDiff";

const AlecaFrameImport = lazy(() => import("../components/AlecaFrameImport"));
import {
    WorkspaceAction,
    WorkspaceCommandBar,
    WorkspaceHero,
    WorkspacePanel,
    WorkspaceSection,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";
import { fetchWarframeStatProfile, getWarframeStatProfileUrl, type WarframeStatProfile } from "../lib/warframeStatProfile";
import { fetchOfficialProfileViaExtension } from "../lib/profileApi";
import {
    PROFILE_EXTENSION_DOCS_URL,
    detectAccountIdViaExtension,
    useProfileExtensionInstalled,
} from "../lib/profileExtension";
import { getStorageScope, getStorageScopeEpoch, subscribeStorageScope } from "../store/scopedStorageCore";
import { assertFileSizeWithinImportLimit, assertTextWithinImportLimit } from "../lib/importBounds";
import type { UserStateV2 } from "../domain/models/userState";
import { parseProfileImportText, parseWarframeStatApiProfile, type ProfileImportResult } from "../utils/profileImport";

type ImportSourceTab = "warframestat" | "profile-json" | "alecaframe" | "backup";
type PlatformOptionValue = "PC" | "PlayStation" | "Xbox" | "Switch" | "Mobile" | "Android";

interface ParsedImportPreviewSummary {
    displayName: string;
    masteryRank: number | null;
    newlyMastered: number;
    newNodes: number;
    newMods: number;
    totalMasteredInSnapshot: number;
    syndicatesCount: number;
    nodesCount: number;
}

const PLATFORM_ENDPOINTS: Array<{ value: PlatformOptionValue; label: string; baseUrl: string }> = [
    { value: "PC", label: "PC", baseUrl: "https://api.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { value: "PlayStation", label: "PlayStation", baseUrl: "https://api-ps4.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { value: "Xbox", label: "Xbox", baseUrl: "https://api-xb1.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { value: "Switch", label: "Switch", baseUrl: "https://api-swi.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { value: "Mobile", label: "Mobile", baseUrl: "https://api-mob.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { value: "Android", label: "Android", baseUrl: "https://api-and.warframe.com/cdn/getProfileViewingData.php?playerId=" },
];

const SOURCE_CARDS: Array<{
    id: ImportSourceTab;
    label: string;
    badge: string;
    summary: string;
}> = [
    {
        id: "warframestat",
        label: "WarframeStatus API",
        badge: "Quick Import",
        summary: "Import public mastery, star chart nodes, syndicates, and stats by Account ID.",
    },
    {
        id: "profile-json",
        label: "Profile JSON",
        badge: "Official Data",
        summary: "Upload or paste official Warframe getProfileViewingData JSON (includes Mods).",
    },
    {
        id: "alecaframe",
        label: "AlecaFrame",
        badge: "Full Inventory",
        summary: "Decrypt local lastData.dat in-browser for full inventory, ranks, and Rivens.",
    },
    {
        id: "backup",
        label: "Tenno-Hub Backup",
        badge: "Local & Drive",
        summary: "Import or export local Progress Packs, or connect Google Drive for manual file backup.",
    },
];

function downloadBackupSnapshot(json: string, prefix: string): void {
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function summarizeParsedPreview(
    parsed: ProfileImportResult,
    accountState: UserStateV2,
): ParsedImportPreviewSummary {
    const existingMastered = accountState.mastery.mastered;
    const newlyMastered = Object.entries(parsed.mastery.mastered).filter(
        ([k, v]) => v === true && existingMastered[k] !== true,
    ).length;

    const existingNodes = accountState.missions?.nodeCompleted ?? {};
    const newNodes = parsed.completedNodeIds.filter((id) => existingNodes[id] !== true).length;

    const existingCounts = accountState.inventory.counts;
    const newMods = Object.entries(parsed.modCounts ?? {}).filter(
        ([k, count]) => count > 0 && (existingCounts[k] ?? 0) === 0,
    ).length;

    return {
        displayName: parsed.displayName,
        masteryRank: parsed.masteryRank,
        newlyMastered,
        newNodes,
        newMods,
        totalMasteredInSnapshot: Object.values(parsed.mastery.mastered).filter(Boolean).length,
        syndicatesCount: parsed.syndicates.length,
        nodesCount: parsed.completedNodeIds.length,
    };
}

function isFromDashboardHash(): boolean {
    if (typeof window === "undefined") return false;
    return parseRouteHash(window.location.hash)?.params.get("from") === "dashboard";
}

export default function Imports() {
    const accountState = useTrackerStore((state) => state.state);
    const [fromDashboard, setFromDashboard] = useState<boolean>(isFromDashboardHash);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const onHashChange = () => setFromDashboard(isFromDashboardHash());
        window.addEventListener("hashchange", onHashChange);
        return () => window.removeEventListener("hashchange", onHashChange);
    }, []);
    const storedAccountId = useTrackerStore((state) => state.state.player.accountId ?? "");
    const storedPlatform = useTrackerStore((state) => state.state.player.platform ?? "PC");
    const setPlatform = useTrackerStore((state) => state.setPlatform);
    const exportProgressPackJson = useTrackerStore((state) => state.exportProgressPackJson);
    const importProfileViewingDataJson = useTrackerStore((state) => state.importProfileViewingDataJson);
    const importProfileFromWarframeStatApi = useTrackerStore((state) => state.importProfileFromWarframeStatApi);

    const importedAt = accountState.accountObservations?.importedAt;
    const previousStateRef = useRef(accountState);
    const [importDiff, setImportDiff] = useState<ProfileImportDiff | null>(null);
    const [activeSource, setActiveSource] = useState<ImportSourceTab>("warframestat");

    // Shared Account ID & Platform draft for WarframeStatus API / Profile JSON
    const [accountIdOverride, setAccountIdOverride] = useState<string | null>(null);
    const accountIdDraft = accountIdOverride ?? storedAccountId;

    // WarframeStatus API state
    const [apiBusy, setApiBusy] = useState(false);
    const [apiError, setApiError] = useState<string | null>(null);
    const [apiStatus, setApiStatus] = useState<string | null>(null);
    const [fetchedApiProfile, setFetchedApiProfile] = useState<{
        profile: WarframeStatProfile;
        summary: ParsedImportPreviewSummary;
        isCurrent: () => boolean;
    } | null>(null);
    const [apiBackupBeforeImport, setApiBackupBeforeImport] = useState(false);

    // Profile JSON state
    const extensionInstalled = useProfileExtensionInstalled();
    const jsonFileRef = useRef<HTMLInputElement | null>(null);
    const [jsonText, setJsonText] = useState("");
    const [jsonBusy, setJsonBusy] = useState(false);
    const [jsonError, setJsonError] = useState<string | null>(null);
    const [jsonStatus, setJsonStatus] = useState<string | null>(null);
    const [pendingJsonPreview, setPendingJsonPreview] = useState<{
        raw: string;
        sourceLabel: string;
        summary: ParsedImportPreviewSummary;
        candidateAccountId?: string;
        isCurrent: () => boolean;
    } | null>(null);
    const [jsonBackupBeforeImport, setJsonBackupBeforeImport] = useState(false);
    const previewGeneration = useRef(0);

    useEffect(() => {
        const generationRef = previewGeneration;
        const unsubscribe = subscribeStorageScope(() => {
            generationRef.current++;
            setPendingJsonPreview(null);
            setFetchedApiProfile(null);
            setAccountIdOverride(null);
            setJsonText("");
            setJsonError(null);
            setJsonStatus(null);
            setApiError(null);
            setApiStatus(null);
            setJsonBusy(false);
            setApiBusy(false);
        });
        return () => {
            generationRef.current++;
            unsubscribe();
        };
    }, []);

    function capturePreview() {
        const generation = ++previewGeneration.current;
        const epoch = getStorageScopeEpoch();
        return () => previewGeneration.current === generation && getStorageScopeEpoch() === epoch;
    }

    function clearActivePreviews() {
        previewGeneration.current++;
        setPendingJsonPreview(null);
        setFetchedApiProfile(null);
        setJsonBusy(false);
        setApiBusy(false);
    }

    function changeAccountDraft(value: string) {
        clearActivePreviews();
        setAccountIdOverride(value);
    }

    function changeSource(source: ImportSourceTab) {
        if (source === activeSource) return;
        clearActivePreviews();
        setActiveSource(source);
    }

    useEffect(() => {
        const previous = previousStateRef.current;
        if (previous !== accountState && previous.meta.updatedAtIso !== accountState.meta.updatedAtIso) {
            setImportDiff(computeProfileImportDiff(previous, accountState));
        }
        previousStateRef.current = accountState;
    }, [accountState]);

    const selectedEndpoint = useMemo(
        () => PLATFORM_ENDPOINTS.find((p) => p.value === storedPlatform) ?? PLATFORM_ENDPOINTS[0],
        [storedPlatform],
    );
    const officialProfileUrl = useMemo(() => {
        const id = accountIdDraft.trim();
        return id ? `${selectedEndpoint.baseUrl}${encodeURIComponent(id)}` : "";
    }, [accountIdDraft, selectedEndpoint]);

    async function handleFetchWarframeStat() {
        const id = accountIdDraft.trim();
        if (!id) {
            setApiError("Enter your Warframe Account ID first.");
            return;
        }
        const isCurrent = capturePreview();
        setApiBusy(true);
        setApiError(null);
        setApiStatus(null);
        setFetchedApiProfile(null);
        try {
            const profile = await fetchWarframeStatProfile(id);
            if (!isCurrent()) return;
            const parsed = parseWarframeStatApiProfile(profile);
            setFetchedApiProfile({ profile, summary: summarizeParsedPreview(parsed, accountState), isCurrent });
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            if (isCurrent()) setApiError(`WarframeStatus fetch failed: ${msg}. Try the Profile JSON source if the public API is unavailable.`);
        } finally {
            if (isCurrent()) setApiBusy(false);
        }
    }

    async function handleConfirmWarframeStatImport() {
        if (!fetchedApiProfile?.isCurrent()) return;
        const scope = getStorageScope();
        setApiBusy(true);
        setApiError(null);
        try {
            if (apiBackupBeforeImport) {
                downloadBackupSnapshot(exportProgressPackJson(), "tenno-hub-before-warframestat");
            }
            const res = await importProfileFromWarframeStatApi(fetchedApiProfile.profile, { isCurrent: fetchedApiProfile.isCurrent });
            if (scope !== getStorageScope()) return;
            if (!res.ok) {
                setApiError(res.error ?? "Import failed.");
            } else {
                const ts = new Date().toLocaleString();
                localStorage.setItem("wft_last_profile_import", ts);
                setApiStatus(`Imported ${fetchedApiProfile.summary.displayName || "profile"} at ${ts}.`);
                setFetchedApiProfile(null);
            }
        } finally {
            setApiBusy(false);
        }
    }

    async function handleFetchOfficialProfileViaExtension() {
        const isCurrent = capturePreview();
        setJsonBusy(true);
        setPendingJsonPreview(null);
        setJsonError(null);
        setJsonStatus(null);
        try {
            let id = accountIdDraft.trim();
            if (!id) {
                const detectedId = await detectAccountIdViaExtension();
                if (!isCurrent()) return;
                if (!detectedId.ok) {
                    setJsonError(detectedId.error);
                    return;
                }
                id = detectedId.playerId;
            }
            const official = await fetchOfficialProfileViaExtension(storedPlatform, id, { trigger: "manual" });
            if (!isCurrent()) return;
            const parsed = parseProfileImportText(official.raw);
            setPendingJsonPreview({
                raw: official.raw,
                sourceLabel: `Official Warframe API (${selectedEndpoint.label}, via extension)`,
                summary: summarizeParsedPreview(parsed, accountState),
                candidateAccountId: id,
                isCurrent,
            });
        } catch (err: unknown) {
            if (isCurrent()) setJsonError(err instanceof Error ? err.message : "Could not fetch official profile via extension.");
        } finally {
            if (isCurrent()) setJsonBusy(false);
        }
    }

    function previewProfileJson(raw: string, sourceLabel: string, isCurrent = capturePreview()) {
        if (!isCurrent()) return;
        if (!raw.trim()) {
            setJsonError("Paste official profile JSON or select a saved file first.");
            return;
        }
        setJsonBusy(true);
        setJsonError(null);
        setJsonStatus(null);
        try {
            assertTextWithinImportLimit(raw, sourceLabel);
            const parsed = parseProfileImportText(raw);
            setPendingJsonPreview({
                raw,
                sourceLabel,
                summary: summarizeParsedPreview(parsed, accountState),
                isCurrent,
            });
        } catch (err: unknown) {
            setPendingJsonPreview(null);
            setJsonError(err instanceof Error ? err.message : "Could not parse profile JSON.");
        } finally {
            setJsonBusy(false);
        }
    }

    async function handleConfirmProfileJsonImport() {
        if (!pendingJsonPreview) return;
        if (!pendingJsonPreview.isCurrent()) {
            setPendingJsonPreview(null);
            setJsonError("Active profile changed before import was confirmed. Please preview again.");
            return;
        }
        const scope = getStorageScope();
        setJsonBusy(true);
        setJsonError(null);
        try {
            if (jsonBackupBeforeImport) {
                downloadBackupSnapshot(exportProgressPackJson(), "tenno-hub-before-profile-json");
            }
            const res = await importProfileViewingDataJson(pendingJsonPreview.raw, {
                expectedAccountId: pendingJsonPreview.candidateAccountId,
                isCurrent: pendingJsonPreview.isCurrent,
            });
            if (scope !== getStorageScope()) return;
            if (!res.ok) {
                setJsonError(res.error ?? "Profile JSON import failed.");
            } else {
                const ts = new Date().toLocaleString();
                localStorage.setItem("wft_last_profile_import", ts);
                setJsonStatus(`Imported ${pendingJsonPreview.summary.displayName || "profile"} (${pendingJsonPreview.sourceLabel}) at ${ts}.`);
                setPendingJsonPreview(null);
                setJsonText("");
            }
        } finally {
            setJsonBusy(false);
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <WorkspaceHero
                eyebrow="System Workspace"
                title="Imports & Backups"
                description="Import local profile data, AlecaFrame snapshots, or Progress Pack backups into browser storage without signing in. Optional cloud sync account sign-in is available separately in the top bar."
                actions={
                    fromDashboard ? (
                        <a
                            href={buildRouteHash("dashboard")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-sm font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                        >
                            ← Back to Dashboard
                        </a>
                    ) : undefined
                }
                stats={
                    <>
                        <WorkspaceStat
                            label="Storage"
                            value={getStorageScope() ? "Local + Cloud Sync" : "Local-first"}
                            hint={getStorageScope()
                                ? "Accepted imports update this browser and sync to your signed-in Tenno-Hub account."
                                : "No sign-in is needed to import locally. Sign in only if you want to use Cloud Sync."}
                        />
                        <WorkspaceStat label="Backups" value="Reversible backups" hint="Download a backup before replacing or merging data." />
                        <WorkspaceStat
                            label="Last Profile Import"
                            value={importedAt ? formatSyncAge(importedAt) : "Not imported"}
                            hint={importedAt ? new Date(importedAt).toLocaleString() : "No profile imported yet"}
                        />
                    </>
                }
            />

            {importDiff ? (
                <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm text-[color:var(--wf-accent-text)] tabular-nums"
                >
                    <span>
                        Applied import diff: +{importDiff.newlyMasteredCount} mastered (XP claimed) · +{importDiff.newModsCount} owned mods · +{importDiff.newOwnedItemsCount} owned items
                        {importDiff.newArcanesCount ? ` · +${importDiff.newArcanesCount} owned arcanes` : ""}
                    </span>
                    <button type="button" className="text-xs underline underline-offset-2" onClick={() => setImportDiff(null)}>
                        Dismiss
                    </button>
                </div>
            ) : null}

            {/* Unified Import Source Selector */}
            <WorkspaceCommandBar className="space-y-3 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                        Import Source Selector
                    </div>
                    <WorkspaceSegmented className="hidden flex-wrap md:flex">
                        {SOURCE_CARDS.map((src) => (
                            <WorkspaceSegmentedButton
                                key={src.id}
                                active={activeSource === src.id}
                                onClick={() => changeSource(src.id)}
                            >
                                {src.label}
                            </WorkspaceSegmentedButton>
                        ))}
                    </WorkspaceSegmented>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="tablist" aria-label="Import sources">
                    {SOURCE_CARDS.map((src) => {
                        const active = activeSource === src.id;
                        return (
                            <button
                                key={src.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => changeSource(src.id)}
                                className={[
                                    "flex flex-col items-start rounded-xl border p-3 text-left transition-colors",
                                    active
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                            >
                                <div className="flex w-full items-center justify-between gap-2">
                                    <span className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{src.label}</span>
                                    <span
                                        className={[
                                            "rounded-full border px-2 py-0.5 text-[10px] font-medium",
                                            active
                                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-dim)]",
                                        ].join(" ")}
                                    >
                                        {src.badge}
                                    </span>
                                </div>
                                <span className="mt-1.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                    {src.summary}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </WorkspaceCommandBar>

            {/* Active workflow panel */}
            <div role="tabpanel" aria-label={SOURCE_CARDS.find((s) => s.id === activeSource)?.label}>
                {activeSource === "warframestat" && (
                    <WorkspaceSection
                        title="WarframeStatus API Import"
                        subtitle="Step 1: Confirm your Account ID. Step 2: Fetch & review before/after changes. Step 3: Apply."
                    >
                        <div className="space-y-4">
                            <div className="grid gap-3 sm:grid-cols-2">
                                <label className="block text-xs font-medium text-[color:var(--wf-text-muted)]">
                                    Warframe Account ID
                                    <input
                                        type="text"
                                        value={accountIdDraft}
                                        onChange={(e) => changeAccountDraft(e.target.value)}
                                        placeholder="Enter your 24-character Account ID"
                                        className="mt-1.5 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                                    />
                                </label>
                                <label className="block text-xs font-medium text-[color:var(--wf-text-muted)]">
                                    Platform
                                    <select
                                        value={storedPlatform}
                                        onChange={(e) => setPlatform(e.target.value as PlatformOptionValue)}
                                        className="mt-1.5 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                                    >
                                        {PLATFORM_ENDPOINTS.map((p) => (
                                            <option key={p.value} value={p.value}>{p.label}</option>
                                        ))}
                                    </select>
                                </label>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <WorkspaceAction
                                    variant="primary"
                                    disabled={!accountIdDraft.trim() || apiBusy}
                                    onClick={() => { void handleFetchWarframeStat(); }}
                                >
                                    {apiBusy ? "Fetching profile…" : "Fetch & Preview Profile"}
                                </WorkspaceAction>
                                {accountIdDraft.trim() ? (
                                    <a
                                        href={getWarframeStatProfileUrl(accountIdDraft)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)]"
                                    >
                                        Open API Endpoint
                                    </a>
                                ) : null}
                            </div>

                            {apiError ? (
                                <div role="alert" className="rounded-xl border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-danger)]">
                                    {apiError}
                                </div>
                            ) : null}

                            {apiStatus ? (
                                <div role="status" className="rounded-xl border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-success)]">
                                    ✓ {apiStatus}
                                </div>
                            ) : null}

                            {fetchedApiProfile ? (
                                <WorkspacePanel className="space-y-3 border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-soft)] p-4">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div>
                                            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                Preview: {fetchedApiProfile.summary.displayName || "Imported profile"}
                                            </div>
                                            <div className="text-xs text-[color:var(--wf-text-muted)]">
                                                Mastery Rank {accountState.player.masteryRank ?? "—"} → {fetchedApiProfile.summary.masteryRank ?? "—"}
                                            </div>
                                        </div>
                                        <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--wf-accent-text)]">
                                            Ready to apply
                                        </span>
                                    </div>

                                    <div className="grid gap-2 sm:grid-cols-3">
                                        <WorkspaceStat
                                            label="Mastered Diff"
                                            value={`+${fetchedApiProfile.summary.newlyMastered.toLocaleString()}`}
                                            hint={`${fetchedApiProfile.summary.totalMasteredInSnapshot.toLocaleString()} total mastered (XP claimed) in snapshot`}
                                        />
                                        <WorkspaceStat
                                            label="Star Chart Nodes"
                                            value={`+${fetchedApiProfile.summary.newNodes.toLocaleString()}`}
                                            hint={`${fetchedApiProfile.summary.nodesCount.toLocaleString()} completed in snapshot`}
                                        />
                                        <WorkspaceStat
                                            label="Syndicates"
                                            value={fetchedApiProfile.summary.syndicatesCount.toLocaleString()}
                                            hint="Affiliations detected"
                                        />
                                    </div>

                                    <label className="flex items-center gap-2 text-sm text-[color:var(--wf-text)]">
                                        <input
                                            type="checkbox"
                                            checked={apiBackupBeforeImport}
                                            onChange={(e) => setApiBackupBeforeImport(e.target.checked)}
                                        />
                                        Download a Progress Pack backup before applying
                                    </label>

                                    <div className="flex flex-wrap gap-2">
                                        <WorkspaceAction
                                            variant="primary"
                                            disabled={apiBusy}
                                            onClick={() => { void handleConfirmWarframeStatImport(); }}
                                        >
                                            {apiBackupBeforeImport ? "Download backup & Apply Import" : "Confirm & Apply Import"}
                                        </WorkspaceAction>
                                        <WorkspaceAction onClick={clearActivePreviews} disabled={apiBusy}>
                                            Cancel
                                        </WorkspaceAction>
                                    </div>
                                </WorkspacePanel>
                            ) : null}
                        </div>
                    </WorkspaceSection>
                )}

                {activeSource === "profile-json" && (
                    <WorkspaceSection
                        title="Official Profile JSON Import"
                        subtitle="Step 1: Open your platform's getProfileViewingData endpoint. Step 2: Upload or paste JSON to review diffs. Step 3: Apply."
                    >
                        <div className="space-y-4">
                            <div className="grid gap-3 sm:grid-cols-2">
                                <label className="block text-xs font-medium text-[color:var(--wf-text-muted)]">
                                    Warframe Account ID
                                    <input
                                        type="text"
                                        value={accountIdDraft}
                                        onChange={(e) => changeAccountDraft(e.target.value)}
                                        placeholder="Enter your Account ID"
                                        className="mt-1.5 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                                    />
                                </label>
                                <label className="block text-xs font-medium text-[color:var(--wf-text-muted)]">
                                    Platform
                                    <select
                                        value={storedPlatform}
                                        onChange={(e) => setPlatform(e.target.value as PlatformOptionValue)}
                                        className="mt-1.5 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                                    >
                                        {PLATFORM_ENDPOINTS.map((p) => (
                                            <option key={p.value} value={p.value}>{p.label}</option>
                                        ))}
                                    </select>
                                </label>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {extensionInstalled ? (
                                    <WorkspaceAction
                                        variant="primary"
                                        disabled={jsonBusy}
                                        onClick={() => { void handleFetchOfficialProfileViaExtension(); }}
                                    >
                                        {jsonBusy ? "Fetching official profile…" : `Fetch Official Profile (${selectedEndpoint.label})`}
                                    </WorkspaceAction>
                                ) : null}
                                <a
                                    href="https://www.warframe.com/api/user-data"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)]"
                                >
                                    Find Account ID (warframe.com) ↗
                                </a>
                                {officialProfileUrl ? (
                                    <a
                                        href={officialProfileUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                                    >
                                        Open Official Profile JSON ({selectedEndpoint.label})
                                    </a>
                                ) : (
                                    <span className="text-xs text-[color:var(--wf-text-dim)]">
                                        Sign in to warframe.com only to copy your Warframe user_id for import (no Tenno-Hub sign-in needed), or upload/paste a file directly below.
                                    </span>
                                )}
                                <WorkspaceAction onClick={() => jsonFileRef.current?.click()} disabled={jsonBusy}>
                                    Upload Profile File (.json / .html)
                                </WorkspaceAction>
                                {!extensionInstalled ? (
                                    <a
                                        href={PROFILE_EXTENSION_DOCS_URL}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                    >
                                        Optional 1-click browser extension ↗
                                    </a>
                                ) : null}
                                <input
                                    ref={jsonFileRef}
                                    type="file"
                                    accept="application/json,.json,text/html,.htm,.html"
                                    aria-label="Select official profile JSON file"
                                    className="hidden"
                                    onChange={async (e) => {
                                        const input = e.currentTarget;
                                        const file = input.files?.[0];
                                        if (!file) return;
                                        const isCurrent = capturePreview();
                                        setPendingJsonPreview(null);
                                        try {
                                            assertFileSizeWithinImportLimit(file);
                                            const raw = await file.text();
                                            if (isCurrent()) previewProfileJson(raw, file.name, isCurrent);
                                        } catch (error) {
                                            if (isCurrent()) setJsonError(error instanceof Error ? error.message : "Unable to read profile file.");
                                        } finally {
                                            input.value = "";
                                        }
                                    }}
                                />
                            </div>

                            <label className="block text-xs font-medium text-[color:var(--wf-text-muted)]">
                                Paste Official Profile JSON
                                <textarea
                                    value={jsonText}
                                    onChange={(e) => {
                                        previewGeneration.current++;
                                        setPendingJsonPreview(null);
                                        setJsonBusy(false);
                                        setJsonText(e.target.value);
                                    }}
                                    placeholder='{"Results":[{"DisplayName":"...","PlayerLevel":...}]}'
                                    className="mt-1.5 min-h-[140px] w-full resize-y rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 font-mono text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                                />
                            </label>

                            <div className="flex flex-wrap items-center gap-2">
                                <WorkspaceAction
                                    variant="primary"
                                    disabled={!jsonText.trim() || jsonBusy}
                                    onClick={() => { void previewProfileJson(jsonText, "pasted JSON"); }}
                                >
                                    {jsonBusy ? "Analyzing JSON…" : "Review & Preview Changes"}
                                </WorkspaceAction>
                                {jsonText ? (
                                    <WorkspaceAction
                                        onClick={() => {
                                            previewGeneration.current++;
                                            setJsonBusy(false);
                                            setJsonText("");
                                            setPendingJsonPreview(null);
                                            setJsonError(null);
                                        }}
                                    >
                                        Clear
                                    </WorkspaceAction>
                                ) : null}
                            </div>

                            {jsonError ? (
                                <div role="alert" className="rounded-xl border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-danger)]">
                                    {jsonError}
                                </div>
                            ) : null}

                            {jsonStatus ? (
                                <div role="status" className="rounded-xl border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-success)]">
                                    ✓ {jsonStatus}
                                </div>
                            ) : null}

                            {pendingJsonPreview ? (
                                <WorkspacePanel className="space-y-3 border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-soft)] p-4">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div>
                                            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                Preview: {pendingJsonPreview.summary.displayName || "Imported profile"} ({pendingJsonPreview.sourceLabel})
                                            </div>
                                            <div className="text-xs text-[color:var(--wf-text-muted)]">
                                                Mastery Rank {accountState.player.masteryRank ?? "—"} → {pendingJsonPreview.summary.masteryRank ?? "—"}
                                            </div>
                                        </div>
                                        <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--wf-accent-text)]">
                                            Ready to apply
                                        </span>
                                    </div>

                                    <div className="grid gap-2 sm:grid-cols-3">
                                        <WorkspaceStat
                                            label="Mastered Diff"
                                            value={`+${pendingJsonPreview.summary.newlyMastered.toLocaleString()}`}
                                            hint={`${pendingJsonPreview.summary.totalMasteredInSnapshot.toLocaleString()} total mastered (XP claimed)`}
                                        />
                                        <WorkspaceStat
                                            label="Newly Owned Mods"
                                            value={`+${pendingJsonPreview.summary.newMods.toLocaleString()}`}
                                            hint="Owned mods added to inventory"
                                        />
                                        <WorkspaceStat
                                            label="Star Chart Nodes"
                                            value={`+${pendingJsonPreview.summary.newNodes.toLocaleString()}`}
                                            hint={`${pendingJsonPreview.summary.nodesCount.toLocaleString()} completed in snapshot`}
                                        />
                                    </div>

                                    <label className="flex items-center gap-2 text-sm text-[color:var(--wf-text)]">
                                        <input
                                            type="checkbox"
                                            checked={jsonBackupBeforeImport}
                                            onChange={(e) => setJsonBackupBeforeImport(e.target.checked)}
                                        />
                                        Download a Progress Pack backup before applying
                                    </label>

                                    <div className="flex flex-wrap gap-2">
                                        <WorkspaceAction
                                            variant="primary"
                                            disabled={jsonBusy}
                                            onClick={() => { void handleConfirmProfileJsonImport(); }}
                                        >
                                            {jsonBackupBeforeImport ? "Download backup & Apply Import" : "Confirm & Apply Import"}
                                        </WorkspaceAction>
                                        <WorkspaceAction onClick={clearActivePreviews} disabled={jsonBusy}>
                                            Cancel
                                        </WorkspaceAction>
                                    </div>
                                </WorkspacePanel>
                            ) : null}
                        </div>
                    </WorkspaceSection>
                )}

                {activeSource === "alecaframe" && (
                    <Suspense
                        fallback={
                            <WorkspacePanel className="p-6 text-sm text-[color:var(--wf-text-muted)]">
                                Loading AlecaFrame importer…
                            </WorkspacePanel>
                        }
                    >
                        <AlecaFrameImport />
                    </Suspense>
                )}

                {activeSource === "backup" && <ExportImport />}
            </div>
        </div>
    );
}
