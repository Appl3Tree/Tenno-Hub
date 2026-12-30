import { useEffect, useMemo, useRef, useState } from "react";
import { useTrackerStore } from "../../store/store";
import { CloudAccountControl } from "../../cloud/CloudAccount";
import { getWarframeStatProfileUrl } from "../../lib/warframeStatProfile";
import {
    PROFILE_EXTENSION_VERSION,
    PROFILE_EXTENSION_ZIP_FILENAME,
    detectAccountIdViaExtension,
    formatProfileExtensionError,
    getProfileExtensionZipUrl,
    setExtensionAutoSyncEnabled,
    startExtensionAutoSyncScheduler,
    useExtensionAutoSyncEnabled,
    useProfileExtensionInstalled,
    useProfileExtensionOutdated,
    useProfileExtensionVersion,
} from "../../lib/profileExtension";
import { formatMasteryRankLabel } from "../../domain/logic/masteryEngine";
import { formatSyncAge } from "../../utils/profileImportDiff";
import { getStorageScope, getStorageScopeEpoch, subscribeStorageScope } from "../../store/scopedStorageCore";
import { assertFileSizeWithinImportLimit, assertTextWithinImportLimit } from "../../lib/importBounds";
import CatalogSearchPalette from "../../components/search/CatalogSearchPalette";
import { useBelowXlViewport } from "../../lib/useIsMobileViewport";
import { getHandbookReturnPage, saveHandbookReturnPage } from "../../pages/handbook/handbookTypes";
import { setAppTheme, useAppTheme } from "../../lib/settingsPreferences";
import { hasOpenAccessibleDialogs } from "../../ui/hooks/useAccessibleDialog";
import NotificationBell from "./NotificationBell";
import TopNavMenus from "./TopNavMenus";

type PlatformKey = "pc" | "ps" | "xb" | "swi" | "mob" | "and";

type PlatformOption = {
    key: PlatformKey;
    label: string;
    baseUrl: string;
};

const PLATFORM_OPTIONS: PlatformOption[] = [
    { key: "pc",  label: "PC",          baseUrl: "https://api.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "ps",  label: "PlayStation", baseUrl: "https://api-ps4.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "xb",  label: "Xbox",        baseUrl: "https://api-xb1.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "swi", label: "Switch",      baseUrl: "https://api-swi.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "mob", label: "Mobile",      baseUrl: "https://api-mob.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "and", label: "Android",     baseUrl: "https://api-and.warframe.com/cdn/getProfileViewingData.php?playerId=" },
];

function clampInt(value: unknown, fallback: number): number {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.floor(n));
}

function formatProfileSyncSource(source: string | undefined): string {
    if (source === "warframe-profile") return "Official API";
    if (source === "warframestat") return "WarframeStatus";
    return "Imported";
}

function normalizePlatformKey(raw: unknown): PlatformKey {
    const s = String(raw ?? "").trim().toLowerCase();
    if (s === "pc") return "pc";
    if (s === "ps" || s === "playstation" || s === "ps4" || s === "ps5") return "ps";
    if (s === "xb" || s === "xbox" || s === "xb1" || s === "xbsx") return "xb";
    if (s === "swi" || s === "switch") return "swi";
    if (s === "mob" || s === "mobile") return "mob";
    if (s === "and" || s === "android") return "and";
    return "pc";
}

function platformLabel(key: PlatformKey): "PC" | "PlayStation" | "Xbox" | "Switch" | "Mobile" | "Android" {
    const label = PLATFORM_OPTIONS.find((p) => p.key === key)?.label ?? "PC";
    if (label === "PlayStation") return "PlayStation";
    if (label === "Xbox") return "Xbox";
    if (label === "Switch") return "Switch";
    if (label === "Mobile") return "Mobile";
    if (label === "Android") return "Android";
    return "PC";
}


function PlatformIcon(props: { platform: PlatformKey; className?: string }) {
    const cls = props.className ?? "h-4 w-4";
    const common = { className: cls, viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg" };

    switch (props.platform) {
        case "pc":
            return (
                <svg {...common}>
                    <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16h-11A2.5 2.5 0 0 1 4 13.5v-7Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M9 20h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M12 16v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            );
        case "ps":
            return (
                <svg {...common}>
                    <path d="M7 17.5c0-3.5 0-8 5-8s5 4.5 5 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M9 8.5h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M12 6v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M9 18h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            );
        case "xb":
            return (
                <svg {...common}>
                    <path d="M7.2 7.2c1.4-1.3 2.9-2.2 4.8-2.2s3.4.9 4.8 2.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M6 9.5c2.2 1.2 4 3.4 6 6 2-2.6 3.8-4.8 6-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z" stroke="currentColor" strokeWidth="1.6" />
                </svg>
            );
        case "swi":
            return (
                <svg {...common}>
                    <path d="M7 5h3.5a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 10.5 19H7A2 2 0 0 1 5 17V7a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M13.5 5H17a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3.5A1.5 1.5 0 0 1 12 17.5v-11A1.5 1.5 0 0 1 13.5 5Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M8 9h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                    <path d="M16 15h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
            );
        case "mob":
        case "and":
            return (
                <svg {...common}>
                    <path d="M9 4h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M11 17h2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            );
    }
}

type ActiveField = "mr" | "credits" | "platinum" | "accountId" | null;

function InlineStat({
    label,
    display,
    draft,
    isEditing,
    onActivate,
    onChange,
    onCommit,
    onCancel,
    inputType = "number",
    placeholder,
}: {
    label: string;
    display: string;
    draft: string;
    isEditing: boolean;
    onActivate: () => void;
    onChange: (v: string) => void;
    onCommit: () => void;
    onCancel: () => void;
    inputType?: "number" | "text";
    placeholder?: string;
}) {
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isEditing) {
            inputRef.current?.focus();
            inputRef.current?.select();
        }
    }, [isEditing]);

    return (
        <div
            className={[
                "wf-inline-stat min-w-0 rounded-lg border px-3 py-2.5 transition-colors",
                isEditing
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-2)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] cursor-text hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
            ].join(" ")}
        >
            <div className="flex items-center justify-between">
                <span className="text-xs text-[color:var(--wf-text-muted)]">{label}</span>
                {!isEditing && (
                    <span aria-hidden="true" className="text-xs text-[color:var(--wf-text-dim)] select-none">
                        ✎
                    </span>
                )}
            </div>
            {isEditing ? (
                <input
                    ref={inputRef}
                    type={inputType}
                    min={inputType === "number" ? 0 : undefined}
                    aria-label={label}
                    className="mt-0.5 w-full rounded-sm bg-transparent font-mono text-sm text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    value={draft}
                    placeholder={placeholder}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter")  { e.preventDefault(); onCommit(); }
                        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); }
                    }}
                    onBlur={onCommit}
                />
            ) : (
                <button
                    type="button"
                    onClick={onActivate}
                    aria-label={`Edit ${label}`}
                    title={`Edit ${label}`}
                    className={["mt-1 block w-full rounded-sm text-left font-mono text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]", inputType === "text" ? "break-all text-sm" : "break-words text-base font-semibold"].join(" ")}
                >
                    {display}
                </button>
            )}
        </div>
    );
}

export default function Topbar() {
    const theme = useAppTheme();
    const isDark = theme === "dark";
    const isBelowXl = useBelowXlViewport();
    const activePage    = useTrackerStore((s) => s.state.ui.activePage);
    const masteryRank   = useTrackerStore((s) => s.state.player.masteryRank);
    const displayName   = useTrackerStore((s) => s.state.player.displayName);
    const clanName      = useTrackerStore((s) => s.state.player.clanName);
    const accountId     = useTrackerStore((s) => s.state.player.accountId ?? "");
    const platformRaw   = useTrackerStore((s) => s.state.player.platform);
    const platform      = normalizePlatformKey(platformRaw);
    const credits       = useTrackerStore((s) => s.state.inventory.credits);
    const platinum      = useTrackerStore((s) => s.state.inventory.platinum);
    const profileImportedAt = useTrackerStore((s) => s.state.accountObservations?.importedAt ?? null);
    const profileImportSource = useTrackerStore((s) => s.state.accountObservations?.source);

    const setActivePage                = useTrackerStore((s) => s.setActivePage);
    const setMasteryRank               = useTrackerStore((s) => s.setMasteryRank);
    const setCredits                   = useTrackerStore((s) => s.setCredits);
    const setPlatinum                  = useTrackerStore((s) => s.setPlatinum);
    const setAccountId                 = useTrackerStore((s) => s.setAccountId);
    const setPlatform                  = useTrackerStore((s) => s.setPlatform);
    const importProfileViewingDataJson = useTrackerStore((s) => s.importProfileViewingDataJson);
    const importProfileFromWarframeStatApi = useTrackerStore((s) => s.importProfileFromWarframeStatApi);

    const [open,         setOpen]         = useState(false);
    const [activeField,  setActiveField]  = useState<ActiveField>(null);
    const [mrDraft,      setMrDraft]      = useState("");
    const [creditsDraft, setCreditsDraft] = useState("");
    const [platDraft,    setPlatDraft]    = useState("");
    const [accountDraft, setAccountDraft] = useState("");
    const [profileStatus, setProfileStatus] = useState<{ text: string; tone: "neutral" | "error"; suggestReload?: boolean } | null>(null);
    const [showPastePanel, setShowPastePanel] = useState(false);
    const [pasteText, setPasteText] = useState("");
    const [apiImporting, setApiImporting] = useState(false);
    const [extensionImporting, setExtensionImporting] = useState(false);
    const extensionInstalled = useProfileExtensionInstalled();
    const extensionVersion = useProfileExtensionVersion();
    const extensionOutdated = useProfileExtensionOutdated();
    const extensionAutoSyncEnabled = useExtensionAutoSyncEnabled();
    const extensionZipUrl = useMemo(() => getProfileExtensionZipUrl(), []);
    const [pendingImport, setPendingImport] = useState<{ label: string; execute: () => Promise<void> } | null>(null);
    const isPcPlatform = platform === "pc";
    const masteryLabel = masteryRank !== null ? formatMasteryRankLabel(masteryRank) : "MR —";
    const hasSavedBalances = (credits ?? 0) > 0 || (platinum ?? 0) > 0;
    const selectedPlatformOption = useMemo(
        () => PLATFORM_OPTIONS.find((opt) => opt.key === platform) ?? PLATFORM_OPTIONS[0],
        [platform]
    );
    const profileViewingDataUrl = useMemo(() => {
        const id = String(accountId ?? "").trim();
        if (!id) return "";
        return `${selectedPlatformOption.baseUrl}${encodeURIComponent(id)}`;
    }, [accountId, selectedPlatformOption]);

    const fileRef         = useRef<HTMLInputElement | null>(null);
    const panelRef        = useRef<HTMLDivElement | null>(null);
    const popoverRef      = useRef<HTMLDivElement | null>(null);
    const popoverCloseRef = useRef<HTMLButtonElement | null>(null);
    const profileToggleRef = useRef<HTMLButtonElement | null>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);
    const mountedRef = useRef(true);
    const isHandbookActive = activePage === "handbook";

    useEffect(() => {
        mountedRef.current = true;
        const unsubscribe = subscribeStorageScope(() => {
            setPendingImport(null);
            setPasteText("");
            setProfileStatus(null);
        });
        return () => {
            mountedRef.current = false;
            unsubscribe();
        };
    }, []);

    useEffect(() => {
        if (activePage !== "handbook") {
            saveHandbookReturnPage(activePage);
        }
    }, [activePage]);

    function handleToggleHandbook() {
        if (activePage === "handbook") {
            setActivePage(getHandbookReturnPage("dashboard"));
        } else {
            saveHandbookReturnPage(activePage);
            setActivePage("handbook");
        }
    }

    function restoreProfilePopoverFocus() {
        const previous = previousFocusRef.current;
        if (previous && previous.isConnected) {
            previous.focus();
            return;
        }
        profileToggleRef.current?.focus();
    }

    useEffect(() => {
        if (!open) return;
        previousFocusRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : profileToggleRef.current;
        popoverCloseRef.current?.focus();

        function onMouseDown(e: MouseEvent) {
            const target = e.target instanceof Node ? e.target : null;
            if (!target) return;
            if (popoverRef.current?.contains(target) || profileToggleRef.current?.contains(target)) {
                return;
            }
            setOpen(false);
            setActiveField(null);
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== "Escape" || e.defaultPrevented || hasOpenAccessibleDialogs()) return;
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            setActiveField(null);
            restoreProfilePopoverFocus();
        }
        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    function activate(field: ActiveField) {
        switch (field) {
            case "mr":        setMrDraft(masteryRank === null ? "" : String(masteryRank)); break;
            case "credits":   setCreditsDraft(String(credits ?? 0)); break;
            case "platinum":  setPlatDraft(String(platinum ?? 0)); break;
            case "accountId": setAccountDraft(String(accountId ?? "")); break;
        }
        setActiveField(field);
    }

    function commit(field: ActiveField) {
        if (activeField !== field) return; // stale blur, ignore
        switch (field) {
            case "mr":        setMasteryRank(mrDraft.trim() === "" ? null : clampInt(mrDraft, 0)); break;
            case "credits":   setCredits(clampInt(creditsDraft, 0)); break;
            case "platinum":  setPlatinum(clampInt(platDraft, 0)); break;
            case "accountId":
                if (!setAccountId(accountDraft.trim())) {
                    setProfileStatus({
                        text: "Use a separate profile or replace the full backup to change accounts.",
                        tone: "error",
                    });
                }
                break;
        }
        setActiveField(null);
    }

    function cancel() { setActiveField(null); }

    useEffect(() => {
        if (!extensionInstalled || !extensionAutoSyncEnabled || !accountId.trim()) return;
        return startExtensionAutoSyncScheduler(() => ({
            accountId,
            platform,
            fetchOfficialProfile: async (targetPlatform, targetId, isCurrent) => {
                // Avoid loading profile parsers and the catalog on shell startup.
                const { fetchOfficialProfileViaExtension } = await import("../../lib/profileApi");
                if (!isCurrent()) throw new Error("The active profile changed before sync.");
                return fetchOfficialProfileViaExtension(targetPlatform, targetId, { trigger: "auto" });
            },
            importProfile: importProfileViewingDataJson,
            onSynced: (ts) => {
                if (!mountedRef.current) return;
                setProfileStatus({ text: `Auto-synced official profile at ${ts}.`, tone: "neutral" });
            },
            onError: (message) => {
                if (!mountedRef.current) return;
                const formatted = formatProfileExtensionError(message);
                const suggestReload = /refresh this tenno hub tab|refresh this page/i.test(formatted);
                setProfileStatus({ text: `${formatted} Next auto-sync attempt in 15 min.`, tone: "error", suggestReload });
            },
        }));
    }, [accountId, extensionAutoSyncEnabled, extensionInstalled, importProfileViewingDataJson, platform]);

    async function handleExtensionOfficialImport() {
        const epoch = getStorageScopeEpoch();
        const isCurrent = () => mountedRef.current && getStorageScopeEpoch() === epoch;
        setExtensionImporting(true);
        try {
            let id = accountId.trim();
            if (!id) {
                setProfileStatus({ text: "Detecting Warframe Account ID via extension…", tone: "neutral" });
                const detectedId = await detectAccountIdViaExtension();
                if (!isCurrent()) return;
                if (!detectedId.ok) {
                    const formatted = formatProfileExtensionError(detectedId.error);
                    setProfileStatus({
                        text: formatted,
                        tone: "error",
                        suggestReload: /refresh this tenno hub tab|refresh this page/i.test(formatted),
                    });
                    return;
                }
                id = detectedId.playerId;
            }
            setProfileStatus({ text: `Fetching official ${selectedPlatformOption.label} profile via extension…`, tone: "neutral" });
            // Lazy-loaded so profileImport and catalog data stay off the initial Topbar bundle.
            const { fetchOfficialProfileViaExtension } = await import("../../lib/profileApi");
            if (!isCurrent()) return;
            const official = await fetchOfficialProfileViaExtension(platform, id, { trigger: "manual" });
            if (!isCurrent()) return;
            setProfileStatus(null);
            setPendingImport({
                label: `Official Warframe profile (${selectedPlatformOption.label}) — ${official.displayName} (${formatMasteryRankLabel(official.masteryRank)})`,
                execute: () => handleImportResult(importProfileViewingDataJson(official.raw, { expectedAccountId: id, isCurrent })),
            });
        } catch (e: unknown) {
            if (!isCurrent()) return;
            const formatted = formatProfileExtensionError(e);
            setProfileStatus({
                text: formatted,
                tone: "error",
                suggestReload: /refresh this tenno hub tab|refresh this page/i.test(formatted),
            });
        } finally {
            if (mountedRef.current) setExtensionImporting(false);
        }
    }

    async function handleApiImport() {
        if (!isPcPlatform) {
            setProfileStatus({
                text: `WarframeStatus only supports PC accounts. Use the extension or Official Profile JSON for ${selectedPlatformOption.label}.`,
                tone: "error",
            });
            return;
        }
        const id = accountId.trim();
        if (!id) { setProfileStatus({ text: "Enter your Account ID first.", tone: "error" }); return; }
        const epoch = getStorageScopeEpoch();
        const isCurrent = () => mountedRef.current && getStorageScopeEpoch() === epoch;
        setApiImporting(true);
        setProfileStatus({ text: "Fetching PC profile from warframestat.us…", tone: "neutral" });
        try {
            const { fetchWarframeStatProfile } = await import("../../lib/warframeStatProfile");
            if (!isCurrent()) return;
            const profile = await fetchWarframeStatProfile(id);
            if (!isCurrent()) return;
            setProfileStatus(null);
            setPendingImport({
                label: `WarframeStatus PC profile — ${profile.displayName}`,
                execute: () => handleImportResult(importProfileFromWarframeStatApi(profile, { expectedAccountId: id, isCurrent })),
            });
        } catch (e: unknown) {
            const message = (e instanceof Error ? e.message : String(e)).trim().replace(/\.+$/, "");
            if (isCurrent()) {
                setProfileStatus({
                    text: `WarframeStatus fetch failed: ${message}. Try the extension or Official Profile JSON instead.`,
                    tone: "error",
                });
            }
        } finally {
            setApiImporting(false);
        }
    }
    async function handleImportResult(
        result: Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string }
    ) {
        const startingScope = getStorageScope();
        const res = await result;
        if (!mountedRef.current || startingScope !== getStorageScope()) return;
        if (!res.ok) {
            setProfileStatus({ text: res.error ?? "Import failed.", tone: "error" });
        } else {
            setProfileStatus({ text: `Profile imported at ${new Date().toLocaleTimeString()}.`, tone: "neutral" });
            setShowPastePanel(false);
            setPasteText("");
        }
    }

    function choosePlatform(next: PlatformKey) {
        setPlatform(platformLabel(next));
        setProfileStatus(null);
    }

    function handleOpenWarframeStatProfilePage() {
        if (!isPcPlatform) {
            setProfileStatus({ text: "WarframeStatus profile endpoints only support PC accounts.", tone: "error" });
            return;
        }
        if (!getWarframeStatProfileUrl(accountId)) {
            setProfileStatus({ text: "Enter your Account ID above before opening the profile data page.", tone: "error" });
            activate("accountId");
            return;
        }
        window.open(getWarframeStatProfileUrl(accountId), "_blank", "noopener,noreferrer");
        setProfileStatus(null);
    }

    return (
        <div className="relative z-50" ref={panelRef}>
            <div className="wf-topbar border-b backdrop-blur-sm">
                <div className="flex min-h-12 items-center gap-2 lg:gap-3 px-3 py-1.5 md:px-4">
                    <div className="flex shrink-0 items-center gap-2.5">
                        <button
                            type="button"
                            onClick={() => setActivePage("dashboard")}
                            className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-1.5 py-1 text-left transition-opacity hover:opacity-90 sm:min-h-9 sm:min-w-0 sm:justify-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            title="Go to Dashboard"
                        >
                            <img src={`${import.meta.env.BASE_URL}favicon-rounded-512x512.png`} alt="Tenno Hub" className="h-6 w-6 shrink-0" />
                            <span className="hidden sm:inline truncate text-sm font-semibold text-[color:var(--wf-text-strong)] tracking-wide">Tenno Hub</span>
                        </button>
                        <TopNavMenus activePage={activePage} onSelectPage={setActivePage} />
                    </div>

                    {!isBelowXl && (
                        <div className="flex min-w-[220px] flex-1 justify-center px-2">
                            <div className="w-full max-w-[420px]">
                                <CatalogSearchPalette compactOnCodex={activePage === "codex"} />
                            </div>
                        </div>
                    )}

                    <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
                        <button
                            type="button"
                            onClick={() => setAppTheme(isDark ? "light" : "dark")}
                            aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
                            title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
                            className="hidden sm:flex sm:h-9 sm:w-9 sm:min-h-9 sm:min-w-9 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            {isDark ? (
                                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <circle cx="12" cy="12" r="4" />
                                    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                                </svg>
                            ) : (
                                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                                </svg>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={handleToggleHandbook}
                            aria-label="Open Tenno's Handbook"
                            aria-pressed={isHandbookActive}
                            title="Tenno's Handbook — Mechanics, FAQs & Obscure Facts"
                            className={[
                                "relative flex min-h-11 min-w-11 sm:h-9 sm:w-9 sm:min-h-9 sm:min-w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                isHandbookActive
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                            ].join(" ")}
                        >
                            <svg
                                className="h-4 w-4"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                            </svg>
                        </button>
                        <NotificationBell onNavigatePage={setActivePage} />
                        <CloudAccountControl />

                        <button
                            ref={profileToggleRef}
                            type="button"
                            onClick={() => { setOpen((v) => !v); if (open) setActiveField(null); }}
                            className={[
                                "flex min-h-11 sm:min-h-9 shrink-0 items-center gap-2.5 rounded-lg border px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                open
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-text-strong)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                            ].join(" ")}
                            aria-expanded={open}
                            aria-controls="profile-popover"
                            aria-label={`Open profile settings${displayName ? ` for ${displayName}` : ""}`}
                        >
                            <PlatformIcon platform={platform} className="h-3.5 w-3.5 text-[color:var(--wf-text-muted)]" />
                            <span className="text-xs font-mono text-[color:var(--wf-text-strong)] font-semibold">
                                {masteryLabel}
                            </span>
                            {hasSavedBalances && (
                                <>
                                    <span className="hidden 2xl:inline text-[color:var(--wf-text-dim)]">·</span>
                                    <span className="hidden 2xl:inline text-xs font-mono" title="Saved Credits (AlecaFrame or manual)">
                                        <span className="text-yellow-400">₢</span>{" "}
                                        <span className="text-[color:var(--wf-text)]">{Number(credits ?? 0).toLocaleString()}</span>
                                    </span>
                                    <span className="hidden 2xl:inline text-[color:var(--wf-text-dim)]">·</span>
                                    <span className="hidden 2xl:inline text-xs font-mono" title="Saved Platinum (AlecaFrame or manual)">
                                        <span className="text-cyan-400">◈</span>{" "}
                                        <span className="text-[color:var(--wf-text)]">{Number(platinum ?? 0).toLocaleString()}</span>
                                    </span>
                                </>
                            )}
                            {displayName && (
                                <>
                                    <span className="hidden xl:inline text-[color:var(--wf-text-dim)]">·</span>
                                    <span className="hidden xl:inline max-w-[120px] truncate text-xs text-[color:var(--wf-text)]">{displayName}</span>
                                </>
                            )}
                            <svg
                                className={["h-3.5 w-3.5 text-[color:var(--wf-text-dim)] transition-transform", open ? "rotate-180" : ""].join(" ")}
                                viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                            >
                                <path d="M6 9l6 6 6-6" />
                            </svg>
                        </button>
                    </div>
                </div>

                {isBelowXl && activePage !== "codex" && (
                    <div className="border-t border-[color:var(--wf-border-subtle)] px-3 py-2 md:px-4">
                        <CatalogSearchPalette />
                    </div>
                )}
                {isBelowXl && activePage === "codex" && (
                    <CatalogSearchPalette compactOnCodex hiddenInlineTrigger />
                )}
            </div>

            {open && (
                <div
                    ref={popoverRef}
                    id="profile-popover"
                    role="region"
                    aria-label="Profile settings"
                    className="wf-popover absolute right-4 top-full z-50 mt-1 max-h-[calc(100dvh-8rem)] w-[440px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border lg:max-h-[calc(100dvh-5rem)]"
                >
                    <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-4 py-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                                <circle cx="12" cy="8" r="3.2" />
                                <path d="M5.5 19c.6-3.4 2.9-5.4 6.5-5.4s5.9 2 6.5 5.4" />
                            </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-xs font-medium text-[color:var(--wf-text-muted)]">
                                <span>Warframe profile</span>
                                <span aria-hidden="true">·</span>
                                <button
                                    type="button"
                                    onClick={() => { setActivePage("account_profile"); setOpen(false); }}
                                    className="rounded-sm text-[color:var(--wf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Full profile →
                                </button>
                            </div>
                            <div className="truncate text-lg font-semibold leading-tight text-[color:var(--wf-text-strong)]">{displayName || "Unnamed profile"}</div>
                            {clanName && (
                                <div className="mt-0.5 truncate text-xs text-[color:var(--wf-text-muted)]" title={`Clan: ${clanName}`}>
                                    Clan: {clanName}
                                </div>
                            )}
                        </div>
                        <button
                            ref={popoverCloseRef}
                            type="button"
                            aria-label="Close profile settings"
                            onClick={() => { setOpen(false); setActiveField(null); restoreProfilePopoverFocus(); }}
                            className="flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 items-center justify-center self-start rounded-lg p-2 text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-4 w-4" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                        </button>
                    </div>

                    <div className="space-y-3 px-4 py-3">
                        <section aria-label="Profile details" className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                                <InlineStat
                                    label="Mastery Rank"
                                    display={masteryRank !== null ? formatMasteryRankLabel(masteryRank) : "—"}
                                    draft={mrDraft}
                                    isEditing={activeField === "mr"}
                                    onActivate={() => activate("mr")}
                                    onChange={setMrDraft}
                                    onCommit={() => commit("mr")}
                                    onCancel={cancel}
                                    placeholder="0–35 (31+ = LR)"
                                />
                                <div
                                    className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2"
                                    title={profileImportedAt ? new Date(profileImportedAt).toLocaleString() : "No profile synced for this profile yet"}
                                >
                                    <div className="text-xs text-[color:var(--wf-text-muted)]">Last profile sync</div>
                                    <div className="mt-0.5 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                        {profileImportedAt ? formatSyncAge(profileImportedAt) : "Not synced"}
                                    </div>
                                    {profileImportedAt && (
                                        <div className="truncate text-[11px] text-[color:var(--wf-text-dim)]">
                                            {formatProfileSyncSource(profileImportSource)}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <InlineStat
                                label="Account ID"
                                display={accountId || "Set account ID"}
                                draft={accountDraft}
                                isEditing={activeField === "accountId"}
                                onActivate={() => activate("accountId")}
                                onChange={setAccountDraft}
                                onCommit={() => commit("accountId")}
                                onCancel={cancel}
                                inputType="text"
                                placeholder="Enter your Warframe Account ID"
                            />

                            <label className="flex items-center justify-between gap-3 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                                <span className="text-sm text-[color:var(--wf-text-muted)]">Platform</span>
                                <span className="flex items-center gap-2 text-[color:var(--wf-text-strong)]">
                                    <PlatformIcon platform={platform} className="h-4 w-4" />
                                    <select
                                        aria-label="Warframe platform"
                                        value={platform}
                                        onChange={event => choosePlatform(normalizePlatformKey(event.target.value))}
                                        className="rounded bg-[color:var(--wf-surface-dialog)] px-1 py-1 text-sm text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        {PLATFORM_OPTIONS.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
                                    </select>
                                </span>
                            </label>

                            <div className="space-y-1.5 pt-1">
                                <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-xs font-medium text-[color:var(--wf-text-muted)]">Saved balances</span>
                                    <span className="text-[11px] text-[color:var(--wf-text-dim)]">AlecaFrame or manual</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <InlineStat label="Credits" display={Number(credits ?? 0).toLocaleString()} draft={creditsDraft}
                                        isEditing={activeField === "credits"} onActivate={() => activate("credits")}
                                        onChange={setCreditsDraft} onCommit={() => commit("credits")} onCancel={cancel} />
                                    <InlineStat label="Platinum" display={Number(platinum ?? 0).toLocaleString()} draft={platDraft}
                                        isEditing={activeField === "platinum"} onActivate={() => activate("platinum")}
                                        onChange={setPlatDraft} onCommit={() => commit("platinum")} onCancel={cancel} />
                                </div>
                            </div>
                        </section>

                        <section aria-label="Import profile" className="space-y-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Sync &amp; import</h2>
                                    <p className="text-xs text-[color:var(--wf-text-muted)]">
                                        {extensionInstalled
                                            ? `Profile Sync extension${extensionVersion ? ` v${extensionVersion}` : ""} detected.`
                                            : "Install the optional extension for 1-click official profile sync."}
                                    </p>
                                </div>
                            </div>

                            {extensionInstalled ? (
                                <div className="space-y-2">
                                    <button
                                        type="button"
                                        onClick={handleExtensionOfficialImport}
                                        disabled={extensionImporting || apiImporting}
                                        className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
                                        {extensionImporting ? "Syncing official profile…" : "Sync Official Profile (Extension)"}
                                    </button>
                                    {extensionOutdated && (
                                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text)]">
                                            <span>Extension update available (v{PROFILE_EXTENSION_VERSION}).</span>
                                            <a
                                                href={extensionZipUrl}
                                                download={PROFILE_EXTENSION_ZIP_FILENAME}
                                                className="font-semibold text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                Download .zip
                                            </a>
                                        </div>
                                    )}
                                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-muted)]">
                                        <span>{accountId.trim() ? "Auto-sync while Tenno Hub is open (15 min cooldown)" : "Set an Account ID to enable auto-sync"}</span>
                                        <input
                                            type="checkbox"
                                            disabled={!accountId.trim()}
                                            checked={Boolean(accountId.trim()) && extensionAutoSyncEnabled}
                                            onChange={(e) => setExtensionAutoSyncEnabled(e.target.checked)}
                                            className="h-4 w-4 accent-[color:var(--wf-accent-primary)]"
                                        />
                                    </label>
                                </div>
                            ) : (
                                <div className="space-y-2 rounded-lg border border-[color:var(--wf-accent-border)]/60 bg-[color:var(--wf-accent-soft)] p-2.5">
                                    <a
                                        href={extensionZipUrl}
                                        download={PROFILE_EXTENSION_ZIP_FILENAME}
                                        className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
                                        <span>Download Profile Sync Extension (v{PROFILE_EXTENSION_VERSION} .zip)</span>
                                    </a>
                                    <p className="text-[11px] leading-snug text-[color:var(--wf-text-muted)]">
                                        Unzip, load unpacked in Chrome/Edge/Brave (or Load Temporary Add-on in Firefox), reload Tenno Hub, then click <strong className="font-medium text-[color:var(--wf-text-strong)]">Allow profile sync</strong> in the extension popup.
                                    </p>
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={handleApiImport}
                                disabled={!String(accountId ?? "").trim() || !isPcPlatform || apiImporting || extensionImporting}
                                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
                                {apiImporting ? "Syncing…" : isPcPlatform ? "Sync via WarframeStatus (PC only)" : "WarframeStatus (PC only)"}
                            </button>

                            <div className="grid grid-cols-3 gap-1.5">
                                <button type="button" onClick={() => setShowPastePanel(v => !v)} aria-expanded={showPastePanel}
                                    className="min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)] px-2 py-1.5 text-xs font-medium text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                    {showPastePanel ? "Hide paste" : "Paste JSON"}
                                </button>
                                <button type="button" onClick={() => fileRef.current?.click()}
                                    className="min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)] px-2 py-1.5 text-xs font-medium text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                    Import file
                                </button>
                                <button type="button" onClick={() => { setActivePage("imports"); setOpen(false); }}
                                    className="min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)] px-2 py-1.5 text-xs font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                    All imports →
                                </button>
                            </div>
                            <input
                                ref={fileRef}
                                type="file"
                                accept="application/json,.json,text/html,.htm,.html"
                                className="hidden"
                                onChange={async (event) => {
                                    const input = event.currentTarget;
                                    const file = input.files?.[0];
                                    if (!file) return;
                                    try {
                                        assertFileSizeWithinImportLimit(file);
                                        const epoch = getStorageScopeEpoch();
                                        const isCurrent = () => mountedRef.current && getStorageScopeEpoch() === epoch;
                                        const raw = await file.text();
                                        if (isCurrent()) {
                                            setPendingImport({
                                                label: "File: " + file.name,
                                                execute: () => handleImportResult(importProfileViewingDataJson(raw, { isCurrent })),
                                            });
                                        }
                                    } catch (err: unknown) {
                                        setProfileStatus({
                                            text: err instanceof Error ? err.message : "Import file exceeds the size limit.",
                                            tone: "error",
                                        });
                                    }
                                    input.value = "";
                                }}
                            />
                            {showPastePanel && (
                                <div className="space-y-2">
                                    <label className="block text-sm text-[color:var(--wf-text-muted)]" htmlFor="profile-json">Official Profile Data (JSON)</label>
                                    <textarea id="profile-json" value={pasteText} onChange={event => setPasteText(event.target.value)}
                                        placeholder='{"Results":[…]}'
                                        className="h-28 w-full resize-y rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-2 font-mono text-xs text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" />
                                    <div className="flex gap-2">
                                        <button type="button" disabled={!pasteText.trim()}
                                            onClick={() => {
                                                try {
                                                    assertTextWithinImportLimit(pasteText, "Pasted profile JSON");
                                                    const epoch = getStorageScopeEpoch();
                                                    setPendingImport({
                                                        label: "Pasted JSON",
                                                        execute: () => handleImportResult(importProfileViewingDataJson(pasteText, { isCurrent: () => getStorageScopeEpoch() === epoch })),
                                                    });
                                                } catch (err: unknown) {
                                                    setProfileStatus({
                                                        text: err instanceof Error ? err.message : "Pasted JSON exceeds the size limit.",
                                                        tone: "error",
                                                    });
                                                }
                                            }}
                                            className="min-h-11 sm:min-h-9 rounded-lg bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm font-medium text-[color:var(--wf-accent-text)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                            Import JSON
                                        </button>
                                        <button type="button" onClick={() => { setPasteText(""); setShowPastePanel(false); }}
                                            className="min-h-11 sm:min-h-9 rounded-lg px-3 py-2 text-sm text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Cancel</button>
                                    </div>
                                </div>
                            )}
                            {pendingImport && (
                                <div className="space-y-2 rounded-lg border border-[color:var(--wf-warning)] bg-[color:var(--wf-warning-soft)] p-3">
                                    <div className="text-sm font-semibold text-[color:var(--wf-warning)]">Confirm import</div>
                                    <p className="break-words text-sm text-[color:var(--wf-text)]">{pendingImport.label} will overwrite matching items in your current profile.</p>
                                    <div className="flex gap-2">
                                        <button type="button" onClick={async () => { await pendingImport.execute(); setPendingImport(null); }}
                                            className="min-h-11 sm:min-h-9 rounded-lg bg-amber-600 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Confirm import</button>
                                        <button type="button" onClick={() => setPendingImport(null)}
                                            className="min-h-11 sm:min-h-9 rounded-lg px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Cancel</button>
                                    </div>
                                </div>
                            )}
                            {profileStatus && (
                                <div
                                    role={profileStatus.tone === "error" ? "alert" : "status"}
                                    className={[
                                        "rounded-lg border px-3 py-2 text-xs leading-relaxed",
                                        profileStatus.tone === "error"
                                            ? "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
                                    ].join(" ")}
                                >
                                    <p>{profileStatus.text}</p>
                                    {profileStatus.suggestReload && (
                                        <div className="mt-2 flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                onClick={() => window.location.reload()}
                                                className="min-h-9 rounded-md border border-current/40 px-2.5 py-1 text-xs font-semibold hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                Reload page
                                            </button>
                                            <a
                                                href={extensionZipUrl}
                                                download={PROFILE_EXTENSION_ZIP_FILENAME}
                                                className="inline-flex min-h-9 items-center rounded-md border border-current/40 px-2.5 py-1 text-xs font-semibold hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                Download v{PROFILE_EXTENSION_VERSION} .zip
                                            </a>
                                        </div>
                                    )}
                                </div>
                            )}
                        </section>

                        <details className="group border-t border-[color:var(--wf-border-subtle)] pt-3">
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg py-1 text-sm font-medium text-[color:var(--wf-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] [&::-webkit-details-marker]:hidden">
                                <span>Import help, extension &amp; Account ID</span>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 text-[color:var(--wf-text-muted)] transition-transform group-open:rotate-180" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                            </summary>
                            <div className="space-y-3 pt-3 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                <ul className="space-y-1">
                                    <li><strong className="font-medium text-[color:var(--wf-text)]">Official Profile (Extension or JSON):</strong> Mastery, Star Chart, Syndicates, Mods, and Stats across all platforms.</li>
                                    <li><strong className="font-medium text-[color:var(--wf-text)]">WarframeStatus API:</strong> Quick PC-only public snapshot (no Mod counts or console/mobile support).</li>
                                    <li><strong className="font-medium text-[color:var(--wf-text)]">AlecaFrame (<code className="font-mono">lastData.dat</code>):</strong> Full inventory, Foundry, mod/arcane ranks, Rivens, Credits &amp; Platinum on <button type="button" className="rounded-sm text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" onClick={() => { setActivePage("imports"); setOpen(false); }}>Imports &amp; Backups</button>.</li>
                                </ul>
                                <p className="flex flex-wrap items-center gap-1">
                                    Need your Account ID?
                                    <button
                                        type="button"
                                        className="rounded-sm text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        onClick={() => { setActivePage("diagnostics"); setOpen(false); }}
                                    >
                                        Open Settings → Troubleshooting
                                    </button>
                                    for the <code className="font-mono text-[color:var(--wf-text)]">gid</code> cookie guide.
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <a
                                        href={extensionZipUrl}
                                        download={PROFILE_EXTENSION_ZIP_FILENAME}
                                        className="inline-flex min-h-11 sm:min-h-9 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-xs font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        Download extension v{PROFILE_EXTENSION_VERSION} (.zip)
                                    </a>
                                    <a href="https://www.warframe.com/api/user-data" target="_blank" rel="noopener noreferrer"
                                        className="inline-flex min-h-11 sm:min-h-9 items-center rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Find Account ID (warframe.com) ↗</a>
                                    <button type="button" onClick={() => profileViewingDataUrl && window.open(profileViewingDataUrl, "_blank", "noopener,noreferrer")} disabled={!profileViewingDataUrl}
                                        className="min-h-11 sm:min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Official profile JSON ↗</button>
                                    <button type="button" onClick={handleOpenWarframeStatProfilePage} disabled={!isPcPlatform || !getWarframeStatProfileUrl(accountId)}
                                        className="min-h-11 sm:min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">WarframeStatus data (PC) ↗</button>
                                </div>
                            </div>
                        </details>
                    </div>
                </div>
            )}
        </div>
    );
}
