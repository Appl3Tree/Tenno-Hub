import { useEffect, useMemo, useRef, useState } from "react";
import { useTrackerStore } from "../../store/store";
import { CloudAccountControl } from "../../cloud/CloudAccount";
import { getWarframeStatProfileUrl } from "../../lib/warframeStatProfile";
import {
    PROFILE_EXTENSION_DOCS_URL,
    detectAccountIdViaExtension,
    setExtensionAutoSyncEnabled,
    startExtensionAutoSyncScheduler,
    useExtensionAutoSyncEnabled,
    useProfileExtensionInstalled,
} from "../../lib/profileExtension";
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

function formatInt(n: number | null): string {
    if (n === null) return "—";
    return Number(n).toLocaleString();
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
    const [profileStatus, setProfileStatus] = useState("");
    const [showPastePanel, setShowPastePanel] = useState(false);
    const [pasteText, setPasteText] = useState("");
    const [apiImporting, setApiImporting] = useState(false);
    const [extensionImporting, setExtensionImporting] = useState(false);
    const extensionInstalled = useProfileExtensionInstalled();
    const extensionAutoSyncEnabled = useExtensionAutoSyncEnabled();
    const [lastImportedAt, setLastImportedAt] = useState<string | null>(
        () => localStorage.getItem("wft_last_profile_import") ?? null
    );
    const [pendingImport, setPendingImport] = useState<{ label: string; execute: () => Promise<void> } | null>(null);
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
            setProfileStatus("");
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
                if (!setAccountId(accountDraft.trim())) setProfileStatus("Use a separate profile or replace the full backup to change accounts.");
                break;
        }
        setActiveField(null);
    }

    function cancel() { setActiveField(null); }

    useEffect(() => {
        function onStorage(event: StorageEvent) {
            if (event.key === "wft_last_profile_import" && event.newValue) {
                setLastImportedAt(event.newValue);
            }
        }
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);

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
                setLastImportedAt(ts);
                setProfileStatus(`Auto-synced official profile via extension at ${ts}`);
            },
            onError: (message) => {
                if (!mountedRef.current) return;
                setProfileStatus(`Extension auto-sync failed (next attempt in 15 min): ${message}`);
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
                setProfileStatus("Detecting Warframe Account ID via extension...");
                const detectedId = await detectAccountIdViaExtension();
                if (!isCurrent()) return;
                if (!detectedId.ok) {
                    setProfileStatus(detectedId.error);
                    return;
                }
                id = detectedId.playerId;
            }
            setProfileStatus(`Fetching official ${selectedPlatformOption.label} profile via extension...`);
            // Lazy-loaded so profileImport and catalog data stay off the initial Topbar bundle.
            const { fetchOfficialProfileViaExtension } = await import("../../lib/profileApi");
            if (!isCurrent()) return;
            const official = await fetchOfficialProfileViaExtension(platform, id, { trigger: "manual" });
            if (!isCurrent()) return;
            setProfileStatus("");
            setPendingImport({
                label: `Official Warframe profile (${selectedPlatformOption.label}) - ${official.displayName} (MR ${official.masteryRank})`,
                execute: () => handleImportResult(importProfileViewingDataJson(official.raw, { expectedAccountId: id, isCurrent })),
            });
        } catch (e: unknown) {
            if (!isCurrent()) return;
            const message = e instanceof Error ? e.message : String(e);
            setProfileStatus(`Extension fetch failed: ${message}. Check the extension’s permission or paste official JSON instead.`);
        } finally {
            if (mountedRef.current) setExtensionImporting(false);
        }
    }

    async function handleApiImport() {
        const id = accountId.trim();
        if (!id) { setProfileStatus("Set Account ID first."); return; }
        const epoch = getStorageScopeEpoch();
        const isCurrent = () => mountedRef.current && getStorageScopeEpoch() === epoch;
        setApiImporting(true);
        setProfileStatus("Fetching profile from warframestat.us...");
        try {
            const { fetchWarframeStatProfile } = await import("../../lib/warframeStatProfile");
            if (!isCurrent()) return;
            const profile = await fetchWarframeStatProfile(id);
            if (!isCurrent()) return;
            setProfileStatus("");
            setPendingImport({
                label: `WarframeStatus profile - ${profile.displayName}`,
                execute: () => handleImportResult(importProfileFromWarframeStatApi(profile, { expectedAccountId: id, isCurrent })),
            });
        } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            if (isCurrent()) setProfileStatus(`WarframeStatus fetch failed: ${message}. Try opening the official profile page and pasting its JSON.`);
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
            setProfileStatus(res.error ?? "Import failed.");
        } else {
            const ts = new Date().toLocaleString();
            localStorage.setItem("wft_last_profile_import", ts);
            setLastImportedAt(ts);
            setProfileStatus(`Profile imported at ${ts}`);
            setShowPastePanel(false);
            setPasteText("");
        }
    }

    function choosePlatform(next: PlatformKey) {
        setPlatform(platformLabel(next));
        setProfileStatus("");
    }

    function handleOpenWarframeStatProfilePage() {
        if (!getWarframeStatProfileUrl(accountId)) {
            setProfileStatus("Enter your Account ID above before opening the profile data page.");
            activate("accountId");
            return;
        }
        window.open(getWarframeStatProfileUrl(accountId), "_blank", "noopener,noreferrer");
        setProfileStatus("");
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
                            <span className="text-xs font-mono">
                                MR <span className="text-[color:var(--wf-text-strong)] font-semibold">{masteryRank ?? "—"}</span>
                            </span>
                            <span className="hidden 2xl:inline text-[color:var(--wf-text-dim)]">·</span>
                            <span className="hidden 2xl:inline text-xs font-mono">
                                <span className="text-yellow-400">₢</span>{" "}
                                <span className="text-[color:var(--wf-text)]">{Number(credits ?? 0).toLocaleString()}</span>
                            </span>
                            <span className="hidden 2xl:inline text-[color:var(--wf-text-dim)]">·</span>
                            <span className="hidden 2xl:inline text-xs font-mono">
                                <span className="text-cyan-400">◈</span>{" "}
                                <span className="text-[color:var(--wf-text)]">{Number(platinum ?? 0).toLocaleString()}</span>
                            </span>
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
                    <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-5 py-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                                <circle cx="12" cy="8" r="3.2" />
                                <path d="M5.5 19c.6-3.4 2.9-5.4 6.5-5.4s5.9 2 6.5 5.4" />
                            </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-[color:var(--wf-text-muted)]">Warframe profile</div>
                            <div className="truncate text-lg font-semibold leading-tight text-[color:var(--wf-text-strong)]">{displayName || "Unnamed profile"}</div>
                            {clanName && <div className="mt-0.5 truncate text-xs text-[color:var(--wf-text-muted)]" title={clanName}>{clanName}</div>}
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

                    <div className="space-y-5 px-5 py-4">
                        <section aria-label="Profile details" className="space-y-3">
                            <div className="grid grid-cols-3 gap-2">
                                <InlineStat label="MR" display={formatInt(masteryRank)} draft={mrDraft}
                                    isEditing={activeField === "mr"} onActivate={() => activate("mr")}
                                    onChange={setMrDraft} onCommit={() => commit("mr")} onCancel={cancel} />
                                <InlineStat label="Credits" display={Number(credits ?? 0).toLocaleString()} draft={creditsDraft}
                                    isEditing={activeField === "credits"} onActivate={() => activate("credits")}
                                    onChange={setCreditsDraft} onCommit={() => commit("credits")} onCancel={cancel} />
                                <InlineStat label="Platinum" display={Number(platinum ?? 0).toLocaleString()} draft={platDraft}
                                    isEditing={activeField === "platinum"} onActivate={() => activate("platinum")}
                                    onChange={setPlatDraft} onCommit={() => commit("platinum")} onCancel={cancel} />
                            </div>
                            <div className="space-y-2">
                                <InlineStat label="Account ID" display={accountId || "Set account ID"} draft={accountDraft}
                                    isEditing={activeField === "accountId"} onActivate={() => activate("accountId")}
                                    onChange={setAccountDraft} onCommit={() => commit("accountId")} onCancel={cancel}
                                    inputType="text" placeholder="Enter your Warframe Account ID" />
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
                            </div>
                        </section>

                        <section aria-label="Import profile" className="space-y-3 border-t border-[color:var(--wf-border-subtle)] pt-4">
                            <div>
                                <h2 className="text-base font-semibold text-[color:var(--wf-text-strong)]">Import profile</h2>
                                <p className="mt-0.5 text-sm text-[color:var(--wf-text-muted)]">Update your progress from Warframe.</p>
                            </div>
                            {extensionInstalled && (
                                <div className="space-y-2">
                                    <button
                                        type="button"
                                        onClick={handleExtensionOfficialImport}
                                        disabled={extensionImporting || apiImporting}
                                        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[color:var(--wf-accent-primary)] px-4 py-2.5 text-sm font-semibold text-[#101326] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
                                        {extensionImporting ? "Syncing official profile…" : "Sync Official Profile (Extension)"}
                                    </button>
                                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                                        <span>{accountId.trim() ? "Auto-sync this profile via extension (every 15 min)" : "Import or set an Account ID before enabling auto-sync"}</span>
                                        <input
                                            type="checkbox"
                                            disabled={!accountId.trim()}
                                            checked={Boolean(accountId.trim()) && extensionAutoSyncEnabled}
                                            onChange={(e) => setExtensionAutoSyncEnabled(e.target.checked)}
                                            className="h-4 w-4 accent-[color:var(--wf-accent-primary)]"
                                        />
                                    </label>
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={handleApiImport}
                                disabled={!String(accountId ?? "").trim() || apiImporting || extensionImporting}
                                className={extensionInstalled
                                    ? "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[color:var(--wf-border-strong)] px-4 py-2.5 text-sm font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    : "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[color:var(--wf-accent-primary)] px-4 py-2.5 text-sm font-semibold text-[#101326] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                            >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
                                {apiImporting ? "Syncing…" : "Sync via WarframeStatus"}
                            </button>
                            <div className="grid grid-cols-2 gap-2">
                                <button type="button" onClick={() => setShowPastePanel(v => !v)} aria-expanded={showPastePanel}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                    {showPastePanel ? "Hide paste" : "Paste JSON"}
                                </button>
                                <button type="button" onClick={() => fileRef.current?.click()}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                    Import file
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
                                        setProfileStatus(err instanceof Error ? err.message : "Import file exceeds the size limit.");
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
                                                    setProfileStatus(err instanceof Error ? err.message : "Pasted JSON exceeds the size limit.");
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
                            {(profileStatus || lastImportedAt) && (
                                <p role="status" className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                    {profileStatus || "Last imported: " + lastImportedAt}
                                </p>
                            )}
                        </section>

                        <details className="group border-t border-[color:var(--wf-border-subtle)] pt-3">
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg py-1 text-sm font-medium text-[color:var(--wf-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] [&::-webkit-details-marker]:hidden">
                                <span>Import help and Account ID</span>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 text-[color:var(--wf-text-muted)] transition-transform group-open:rotate-180" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                            </summary>
                            <div className="space-y-3 pt-3 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                                <p>Sync via WarframeStatus for a quick update, or paste official profile data for the fullest import.</p>
                                <p className="flex flex-wrap items-center gap-1">Need your Account ID? <button type="button" className="rounded-sm text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" onClick={() => { setActivePage("diagnostics"); setOpen(false); }}>Open Settings → Troubleshooting</button> for the short DevTools cookie guide.</p>
                                <div className="flex flex-wrap gap-2">
                                    <a href="https://www.warframe.com/api/user-data" target="_blank" rel="noopener noreferrer"
                                        className="inline-flex min-h-11 sm:min-h-9 items-center rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Find Account ID (warframe.com) ↗</a>
                                    <button type="button" onClick={handleOpenWarframeStatProfilePage} disabled={!getWarframeStatProfileUrl(accountId)}
                                        className="min-h-11 sm:min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">WarframeStatus data ↗</button>
                                    <button type="button" onClick={() => profileViewingDataUrl && window.open(profileViewingDataUrl, "_blank", "noopener,noreferrer")} disabled={!profileViewingDataUrl}
                                        className="min-h-11 sm:min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Official profile JSON ↗</button>
                                    {!extensionInstalled && (
                                        <a href={PROFILE_EXTENSION_DOCS_URL} target="_blank" rel="noopener noreferrer"
                                            className="inline-flex min-h-11 sm:min-h-9 items-center rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Optional 1-click extension ↗</a>
                                    )}
                                </div>
                            </div>
                        </details>
                    </div>
                </div>
            )}
        </div>
    );
}
