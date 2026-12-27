import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTrackerStore } from "../store/store";
import type { StatisticRow } from "../domain/account/profileObservations";
import { FOCUS_SCHOOLS, normalizeProfileStanding } from "../domain/account/profileObservations";
import {
    decodeEquipmentFeatures,
    type EquippedHeavyObservation,
    type EquippedObservation,
} from "../domain/account/equippedObservations";
import {
    formatAccountStatisticName,
    formatConfigurationIndex,
    formatDeathMarkLabel,
    formatEquipmentPathName,
    formatFocusLensDetails,
    formatNightwaveSeasonName,
    formatPlatformName,
    formatTitleTypeLabel,
    isInternalWeaponTriggerPath,
} from "../domain/account/accountProfileFormatters";
import { getCodexScanProgress, getCodexScanRequirement } from "../domain/account/codexRequirements";
import {
    WorkspaceAction,
    WorkspaceCommandBar,
    WorkspaceEmptyState,
    WorkspaceHero,
    WorkspacePanel,
    WorkspaceSection,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";
import { getDailyAllowanceProgress } from "../domain/account/dailyAllowances";
import { spendableStandingRange, validSyndicateRank } from "../domain/account/standingReconciliation";
import { formatMasteryRankLabel } from "../domain/logic/masteryEngine";
import { resolveProfileSyndicate } from "../domain/syndicates/accountRegistry";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { PR } from "../domain/ids/prereqIds";
import { SY, getSyndicateDisplayName } from "../domain/ids/syndicateIds";
import { getNightwaveProgress } from "../domain/account/nightwaveProgress";
import { fetchWorldState } from "../lib/worldStateCache";
import { useWorldStateData } from "../lib/useWorldStateData";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useIsMobileViewport } from "../lib/useIsMobileViewport";
import { computeProfileImportDiff, formatSyncAge, type ProfileImportDiff } from "../utils/profileImportDiff";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { VeteranProgressionOverlay } from "../components/VeteranProgressionOverlay";

type Section = "progress" | "totals" | "equipment" | "enemies" | "scans" | "abilities" | "missions" | "pvp" | "races";
const sections: Section[] = ["progress", "totals", "equipment", "enemies", "scans", "abilities", "missions", "pvp", "races"];

const SECTION_LABELS: Record<Section, string> = {
    progress: "Progression",
    totals: "Totals",
    equipment: "Equipment",
    enemies: "Enemies",
    scans: "Scans",
    abilities: "Abilities",
    missions: "Missions",
    pvp: "Conclave",
    races: "Races",
};

const label = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

const DAILY_ALLOWANCE_NAMES: Record<string, string> = {
    DailyFocus: "Daily Focus Cap",
    DailyAffiliation: "Syndicate Standing",
    DailyAffiliationCetus: "Ostron Standing",
    DailyAffiliationQuills: "The Quills Standing",
    DailyAffiliationSolaris: "Solaris United Standing",
    DailyAffiliationVentkids: "Ventkids Standing",
    DailyAffiliationVox: "Vox Solaris Standing",
    DailyAffiliationEntrati: "Entrati Standing",
    DailyAffiliationNecraloid: "Necraloid Standing",
    DailyAffiliationZariman: "Holdfasts Standing",
    DailyAffiliationCavia: "Cavia Standing",
    DailyAffiliationHex: "Hex Standing",
    DailyAffiliationPvp: "Conclave Standing",
    DailyAffiliationKahl: "Kahl Stock Allowance",
    DailyAffiliationLibrary: "Simaris Standing",
    DailyAffiliationGlaive: "Cleaving Glaive Standing",
    DailyAffiliationTaufornax: "Fornax Alliance Standing",
};

function formatDuration(value: number): string {
    const seconds = Math.max(0, Math.floor(value));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatAllowanceValue(key: string, value: number): string {
    return /seconds?|duration/i.test(key) ? formatDuration(value) : value.toLocaleString();
}

function formatStatCellValue(field: string, value: number, rowType?: string): string {
    if (field === "equipTime" || /time|sec$/i.test(field) || (rowType && /time|sec$/i.test(rowType))) {
        return formatDuration(value);
    }
    return Math.round(value) === value
        ? value.toLocaleString()
        : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

const IMPORTED_WEAPON_HANDOFF_STORAGE_KEY = "tenno_imported_weapon_handoff_v1";
const HIDDEN_PRIMARY_TOTAL_KEYS: Record<string, true> = {
    PvpGamesPendingMask: true,
    PvpPveGamesPendingMask: true,
};
const HELMINTH_CYST_MATURE_MS = 7 * 24 * 60 * 60 * 1000;

function statisticName(type: string, section: Section): string {
    return formatAccountStatisticName(type, section);
}

function hasNonZeroImportDiff(diff: ProfileImportDiff): boolean {
    const mrChanged =
        diff.masteryRankBefore !== null &&
        diff.masteryRankAfter !== null &&
        diff.masteryRankAfter !== diff.masteryRankBefore;
    return (
        mrChanged ||
        diff.newlyMasteredCount > 0 ||
        diff.newModsCount > 0 ||
        diff.newOwnedItemsCount > 0 ||
        diff.newArcanesCount > 0 ||
        diff.creditsDelta !== 0 ||
        diff.platinumDelta !== 0
    );
}

function formatAccountAge(createdAtIso: string, now = new Date()): string {
    const createdMs = Date.parse(createdAtIso);
    if (!Number.isFinite(createdMs)) return "Unknown";
    const diffDays = Math.max(0, Math.floor((now.getTime() - createdMs) / 86_400_000));
    const years = Math.floor(diffDays / 365);
    const months = Math.floor((diffDays % 365) / 30);
    if (years > 0) return months > 0 ? `${years}y ${months}m` : `${years}y`;
    if (months > 0) return `${months}m`;
    return `${diffDays}d`;
}

function formatHelminthCystStatus(infestationDateIso: string, now = new Date()): { label: string; mature: boolean } | null {
    const infectedMs = Date.parse(infestationDateIso);
    if (!Number.isFinite(infectedMs)) return null;
    const elapsed = Math.max(0, now.getTime() - infectedMs);
    if (elapsed >= HELMINTH_CYST_MATURE_MS) {
        return { label: "Helminth Cyst · Mature", mature: true };
    }
    const daysLeft = Math.max(1, Math.ceil((HELMINTH_CYST_MATURE_MS - elapsed) / 86_400_000));
    return { label: `Helminth Cyst · Maturing (${daysLeft}d left)`, mature: false };
}

type PresetCardRow = EquippedObservation | EquippedHeavyObservation;

export default function AccountProfile() {
    const {
        setActivePage,
        snapshot,
        rank,
        displayName,
        clanName,
        clanTier,
        clanClass,
        clanXp,
        prereqsCompleted,
        syndicates,
        nodeCompleted,
        steelPathNodeCompleted,
        railjackIntrinsics,
        duviriIntrinsics,
        inventoryCounts,
        mastered,
    } = useTrackerStore(
        useShallow((s) => ({
            setActivePage: s.setActivePage,
            snapshot: s.state.accountObservations,
            rank: s.state.player.masteryRank,
            displayName: s.state.player.displayName,
            clanName: s.state.player.clanName,
            clanTier: s.state.player.clanTier,
            clanClass: s.state.player.clanClass,
            clanXp: s.state.player.clanXp,
            prereqsCompleted: s.state.prereqs.completed,
            syndicates: s.state.syndicates,
            nodeCompleted: s.state.missions.nodeCompleted,
            steelPathNodeCompleted: s.state.missions.steelPathNodeCompleted,
            railjackIntrinsics: s.state.intrinsics?.railjack,
            duviriIntrinsics: s.state.intrinsics?.duviri,
            inventoryCounts: s.state.inventory.counts,
            mastered: s.state.mastery.mastered,
        })),
    );
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const isMobileViewport = useIsMobileViewport();
    const world = useWorldStateData();
    useEffect(() => { void fetchWorldState().catch(() => {}); }, []);
    const nightwave = getNightwaveProgress(snapshot?.affiliations, world?.nightwave);
    const [section, setSection] = useState<Section>("progress");
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState("");
    const [limit, setLimit] = useState(50);
    const [showInternalTriggers, setShowInternalTriggers] = useState(false);
    const [importDiff, setImportDiff] = useState<ProfileImportDiff | null>(null);
    const tabRefs = useRef<Partial<Record<Section, HTMLButtonElement | null>>>({});

    useEffect(() => {
        return useTrackerStore.subscribe((next, prev) => {
            const nextImportedAt = next.state.accountObservations?.importedAt;
            const prevImportedAt = prev.state.accountObservations?.importedAt;
            if (nextImportedAt && nextImportedAt !== prevImportedAt) {
                const diff = computeProfileImportDiff(prev.state, next.state);
                setImportDiff(hasNonZeroImportDiff(diff) ? diff : null);
            }
        });
    }, []);

    const derivedCompleted = useMemo(
        () =>
            deriveCompletedMap(
                prereqsCompleted,
                syndicates,
                rank,
                nodeCompleted ?? {},
                railjackIntrinsics ?? {},
                inventoryCounts,
                snapshot,
                steelPathNodeCompleted ?? {},
                duviriIntrinsics ?? {},
                mastered,
            ),
        [
            prereqsCompleted,
            syndicates,
            rank,
            nodeCompleted,
            railjackIntrinsics,
            inventoryCounts,
            snapshot,
            steelPathNodeCompleted,
            duviriIntrinsics,
            mastered,
        ],
    );

    const hasTauAffiliationInSnapshot = useMemo(
        () =>
            (snapshot?.affiliations ?? []).some(
                a =>
                    a.syndicateId === SY.FORNAX_ALLIANCE ||
                    a.syndicateId === SY.CLEAVING_GLAIVE ||
                    a.tag === "TauFornaxSyndicate" ||
                    a.tag === "HighMoonSyndicate",
            ),
        [snapshot],
    );

    const tauVisible =
        !spoilerProtection ||
        derivedCompleted[PR.TAU_QUEST] === true ||
        hasTauAffiliationInSnapshot;

    const internalTriggerCount = useMemo(() => {
        const equipmentRows = snapshot?.statistics?.equipment;
        if (!equipmentRows) return 0;
        return equipmentRows.filter(r => isInternalWeaponTriggerPath(r.type)).length;
    }, [snapshot]);

    const rows = useMemo((): StatisticRow[] => {
        if (!snapshot?.statistics || section === "progress") return [];
        if (section === "totals") {
            return Object.entries(snapshot.statistics.totals)
                .filter(([type]) => HIDDEN_PRIMARY_TOTAL_KEYS[type] !== true)
                .map(([type, value]) => ({ type, values: { value } }));
        }
        if (section === "equipment" && !showInternalTriggers) {
            return snapshot.statistics.equipment.filter(r => !isInternalWeaponTriggerPath(r.type));
        }
        return snapshot.statistics[section];
    }, [snapshot, section, showInternalTriggers]);

    const fields = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r.values)))].sort(), [rows]);

    const isEntitySection =
        section === "equipment" || section === "enemies" || section === "scans" || section === "abilities";
    const sectionEntityKind =
        section === "enemies"
            ? "enemy"
            : section === "scans"
              ? "scan"
              : section === "abilities"
                ? "ability"
                : undefined;

    const filtered = useMemo(() => rows.filter(r =>
        (r.type + " " + statisticName(r.type, section)).toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => sort ? (b.values[sort] ?? -Infinity) - (a.values[sort] ?? -Infinity)
            : statisticName(a.type, section).localeCompare(statisticName(b.type, section))),
    [rows, query, sort, section]);

    const visibleAffiliations = useMemo(() =>
        (snapshot?.affiliations ?? []).filter(a => tauVisible ||
            (a.syndicateId !== SY.FORNAX_ALLIANCE && a.syndicateId !== SY.CLEAVING_GLAIVE)),
    [snapshot, tauVisible]);

    const dailyAllowanceRows = useMemo(
        () => getDailyAllowanceProgress(snapshot, rank).filter(row =>
            tauVisible || !["DailyAffiliationGlaive", "DailyAffiliationTaufornax"].includes(row.key)),
        [snapshot, rank, tauVisible]
    );
    const mappedAllowanceKeys = useMemo(
        () => new Set(dailyAllowanceRows.map(r => r.key)),
        [dailyAllowanceRows]
    );
    const unmappedAllowances = useMemo(
        () => Object.entries(snapshot?.dailyAllowances ?? {}).filter(([key]) =>
            !mappedAllowanceKeys.has(key) &&
            (tauVisible || !["DailyAffiliationGlaive", "DailyAffiliationTaufornax"].includes(key))),
        [snapshot, mappedAllowanceKeys, tauVisible]
    );

    const presetEquipmentRows = useMemo((): PresetCardRow[] => {
        const equippedList = snapshot?.equipped ?? [];
        const heavyItem = snapshot?.heavyEquipped;
        return heavyItem ? [...equippedList, heavyItem] : [...equippedList];
    }, [snapshot]);

    const activeFocusLabel = snapshot?.focusSchool
        ? (FOCUS_SCHOOLS[snapshot.focusSchool] ?? snapshot.focusSchool)
        : "None";
    const resolvedClanName = clanName || snapshot?.metadata?.statisticsGuildName || "";
    const clanHintParts: string[] = [];
    if (clanTier !== undefined) clanHintParts.push(`Tier ${clanTier}`);
    if (clanClass !== undefined) clanHintParts.push(`Class ${clanClass}`);
    if (clanXp !== undefined) clanHintParts.push(`${clanXp.toLocaleString()} XP`);
    const clanHint = clanHintParts.length > 0 ? clanHintParts.join(" · ") : (resolvedClanName ? "Imported clan" : "No clan recorded");

    const honoriaTitle = snapshot?.metadata?.titleType
        ? formatTitleTypeLabel(snapshot.metadata.titleType)
        : null;
    const accountAgeText = snapshot?.metadata?.createdAt
        ? formatAccountAge(snapshot.metadata.createdAt)
        : null;

    const alignmentLabel = snapshot?.metadata && (snapshot.metadata.unlockedAlignment || snapshot.metadata.alignmentValue !== undefined || snapshot.metadata.wisdom !== undefined)
        ? (snapshot.metadata.alignmentValue !== undefined
            ? (Math.abs(snapshot.metadata.alignmentValue) < 0.05 ? "Neutral" : snapshot.metadata.alignmentValue > 0 ? "Sun" : "Moon")
            : (snapshot.metadata.unlockedAlignment ? "Unlocked" : "Unknown"))
        : null;

    const alignmentDialPct = useMemo(() => {
        const val = snapshot?.metadata?.alignmentValue;
        if (val === undefined) return 50;
        const wisdom = snapshot?.metadata?.wisdom;
        const ratio = wisdom && wisdom > 0
            ? Math.max(-1, Math.min(1, val / wisdom))
            : Math.max(-1, Math.min(1, val));
        return Math.round((ratio + 1) * 50);
    }, [snapshot]);

    function selectSection(next: Section) {
        setSection(next);
        setSort("");
        setQuery("");
        setLimit(50);
    }

    function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        let nextIndex: number | null = null;
        if (event.key === "ArrowRight") nextIndex = (index + 1) % sections.length;
        else if (event.key === "ArrowLeft") nextIndex = (index - 1 + sections.length) % sections.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = sections.length - 1;
        if (nextIndex === null) return;
        event.preventDefault();
        const target = sections[nextIndex]!;
        selectSection(target);
        tabRefs.current[target]?.focus();
    }

    function handleOpenInBuildPlanner(row: PresetCardRow) {
        if (row.slot !== "primary" && row.slot !== "secondary" && row.slot !== "melee") return;
        try {
            if (typeof sessionStorage !== "undefined") {
                sessionStorage.setItem(
                    IMPORTED_WEAPON_HANDOFF_STORAGE_KEY,
                    JSON.stringify({
                        weaponPath: row.itemType,
                        slotPolarities: row.slotPolarities ?? [],
                        polarized: row.polarized ?? 0,
                        features: row.features,
                    }),
                );
            }
        } catch {
            // Storage may be unavailable in restricted contexts; continue navigation.
        }
        setActivePage("build_planner");
    }

    return (
        <div className="flex flex-col gap-4">
            <WorkspaceHero
                eyebrow="Progression"
                title="Account profile"
                description="Review imported activity, syndicate standing, daily cap gauges, and combat records."
                actions={
                    <WorkspaceAction variant="primary" onClick={() => setActivePage("imports")}>
                        Import / Sync Profile
                    </WorkspaceAction>
                }
                stats={
                    <>
                        <WorkspaceStat
                            label="Mastery Rank"
                            value={rank !== null ? formatMasteryRankLabel(rank) : "—"}
                            hint={[displayName || "Imported Tenno", honoriaTitle ? `Honoria: ${honoriaTitle}` : ""].filter(Boolean).join(" · ")}
                        />
                        <WorkspaceStat
                            label="Active Focus School"
                            value={activeFocusLabel}
                            hint={snapshot?.metadata?.unlockedOperator !== undefined
                                ? (snapshot.metadata.unlockedOperator ? "Operator / Drifter unlocked" : "Operator locked")
                                : "Focus discipline"}
                        />
                        <WorkspaceStat
                            label="Clan"
                            value={resolvedClanName || "No clan"}
                            hint={clanHint}
                        />
                        <WorkspaceStat
                            label="Account Age"
                            value={accountAgeText ?? "—"}
                            hint={snapshot?.metadata?.createdAt
                                ? `Created ${new Date(snapshot.metadata.createdAt).toLocaleDateString()}`
                                : "Creation date not recorded"}
                        />
                        <WorkspaceStat
                            label="Last Sync"
                            value={snapshot?.importedAt ? formatSyncAge(snapshot.importedAt) : "Not synced"}
                            hint={snapshot ? `${new Date(snapshot.importedAt).toLocaleDateString()} · ${snapshot.source}` : "No snapshot imported"}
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
                        +{importDiff.newlyMasteredCount} mastered · +{importDiff.newModsCount} mods · +{importDiff.newOwnedItemsCount} items
                        {importDiff.newArcanesCount ? ` · +${importDiff.newArcanesCount} arcanes` : ""}
                    </span>
                    <button
                        type="button"
                        className="min-h-11 rounded-lg px-2 text-xs underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                        onClick={() => setImportDiff(null)}
                    >
                        Dismiss
                    </button>
                </div>
            ) : null}

            {!snapshot ? (
                <>
                    <WorkspacePanel className="p-6">
                        <WorkspaceEmptyState
                            title="No Warframe profile snapshot imported"
                            description="Import your profile from WarframeStatus API, official Profile JSON, or AlecaFrame on the Imports & Backups page to inspect syndicate standing, daily caps, and activity logs."
                            actionLabel="Open Imports & Backups"
                            onAction={() => setActivePage("imports")}
                        />
                    </WorkspacePanel>
                    <VeteranProgressionOverlay />
                </>
            ) : (
                <>
                    {/* Profile Overview: Honoria, Operator, Alignment Dial, Account Age & Death Marks */}
                    <WorkspacePanel className="p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2">
                                {honoriaTitle && (
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-accent-gold)]/50 bg-[color:var(--wf-warning-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                        <CatalogThumb
                                            catalogId={snapshot.metadata?.titleType}
                                            name={honoriaTitle}
                                            size="xs"
                                        />
                                        <span>Honoria · {honoriaTitle}</span>
                                    </span>
                                )}
                                {snapshot.focusSchool && (
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-strong)]">
                                        <CatalogThumb
                                            catalogId={`focus:${snapshot.focusSchool}`}
                                            name={activeFocusLabel}
                                            size="xs"
                                        />
                                        <span>Focus · {activeFocusLabel}</span>
                                    </span>
                                )}
                                {snapshot.metadata?.unlockedOperator !== undefined && (
                                    <span
                                        className={[
                                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                                            snapshot.metadata.unlockedOperator
                                                ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
                                        ].join(" ")}
                                    >
                                        Operator / Drifter · {snapshot.metadata.unlockedOperator ? "Unlocked" : "Locked"}
                                    </span>
                                )}
                                {(snapshot.metadata?.deathMarks || snapshot.metadata?.deathSquadable !== undefined) && (
                                    <>
                                        {snapshot.metadata.deathMarks?.length ? (
                                            snapshot.metadata.deathMarks.map((mark) => {
                                                const deathMarkLabel = formatDeathMarkLabel(mark);
                                                const deathMarkEnemyId = /grustrag/i.test(deathMarkLabel)
                                                    ? "enemy:/Lotus/Types/Enemies/Grineer/DeathSquad/Avatars/DeathSquadAvatarA"
                                                    : undefined;
                                                return (
                                                    <span
                                                        key={mark}
                                                        title={mark}
                                                        className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-danger)]"
                                                    >
                                                        <CatalogThumb
                                                            catalogId={deathMarkEnemyId}
                                                            entityKind="enemy"
                                                            name={deathMarkLabel}
                                                            size="xs"
                                                        />
                                                        <span>Marked by {deathMarkLabel}</span>
                                                    </span>
                                                );
                                            })
                                        ) : (
                                            <span className="inline-flex items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs text-[color:var(--wf-text-muted)]">
                                                Assassin Marks · None
                                            </span>
                                        )}
                                        {snapshot.metadata.deathSquadable !== undefined && (
                                            <span
                                                className={[
                                                    "inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium",
                                                    snapshot.metadata.deathSquadable
                                                        ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
                                                ].join(" ")}
                                            >
                                                Death Squad · {snapshot.metadata.deathSquadable ? "Eligible" : "Inactive"}
                                            </span>
                                        )}
                                    </>
                                )}
                                {snapshot.metadata?.createdAt && (
                                    <span className="inline-flex items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs text-[color:var(--wf-text-muted)]">
                                        Created {new Date(snapshot.metadata.createdAt).toLocaleDateString()}
                                        {accountAgeText ? ` · ${accountAgeText} old` : ""}
                                    </span>
                                )}
                            </div>
                            <span className="text-xs text-[color:var(--wf-text-dim)]">
                                Imported {new Date(snapshot.importedAt).toLocaleString()} · {snapshot.source}
                            </span>
                        </div>

                        {alignmentLabel !== null && (
                            <div
                                className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5"
                                role="group"
                                aria-label={`Alignment dial: ${alignmentLabel}${snapshot.metadata?.wisdom !== undefined ? `, ${snapshot.metadata.wisdom} Wisdom choices` : ""}`}
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                        Alignment · {alignmentLabel}
                                    </span>
                                    <span className="text-[color:var(--wf-text-muted)] tabular-nums">
                                        {snapshot.metadata?.wisdom !== undefined
                                            ? `${snapshot.metadata.wisdom.toLocaleString()} Wisdom choices`
                                            : "Quest alignment unlocked"}
                                    </span>
                                </div>
                                <div className="mt-2 flex items-center gap-2.5 text-[11px] font-medium text-[color:var(--wf-text-dim)]">
                                    <span>Moon</span>
                                    <div className="relative h-2.5 flex-1 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)]">
                                        <div
                                            aria-hidden="true"
                                            className="absolute top-0 bottom-0 left-1/2 w-px bg-[color:var(--wf-border-accent)]"
                                        />
                                        <div
                                            aria-hidden="true"
                                            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[color:var(--wf-surface-1)] bg-[color:var(--wf-accent-primary)]"
                                            style={{ left: `${alignmentDialPct}%` }}
                                        />
                                    </div>
                                    <span>Sun</span>
                                </div>
                            </div>
                        )}

                        <details className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm">
                            <summary className="cursor-pointer rounded-lg font-medium text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                Snapshot Troubleshooting Details
                            </summary>
                            <div className="mt-2 space-y-1 text-xs text-[color:var(--wf-text-muted)]">
                                {snapshot.metadata?.allianceId !== undefined && (
                                    <div title={snapshot.provenance?.["metadata.allianceId"]?.source ?? "Source unknown"}>
                                        Alliance ID: {snapshot.metadata.allianceId || "none"}
                                    </div>
                                )}
                                {snapshot.metadata?.guildId && !clanName && <div>Guild ID present</div>}
                                {snapshot.metadata?.platformNames && (
                                    <div>Platform names: {[...new Set(snapshot.metadata.platformNames.map(formatPlatformName))].join(", ") || "None"}</div>
                                )}
                                {honoriaTitle && <div>Equipped Honoria title: {honoriaTitle}</div>}
                                {snapshot.metadata?.presetName && <div>Active preset name: {snapshot.metadata.presetName}</div>}
                                {snapshot.metadata?.xpCacheExpiryDate && (
                                    <div>XP cache expiry: {new Date(snapshot.metadata.xpCacheExpiryDate).toLocaleString()}</div>
                                )}
                                {snapshot.metadata?.deathMarks && (
                                    <div>Assassin Marks: {snapshot.metadata.deathMarks.map(formatDeathMarkLabel).join(", ") || "None"}</div>
                                )}
                                {snapshot.metadata?.deathSquadable !== undefined && (
                                    <div>Death squad eligible: {snapshot.metadata.deathSquadable ? "Yes" : "No"}</div>
                                )}
                                {snapshot.metadata?.harvestable !== undefined && (
                                    <div>Harvestable: {snapshot.metadata.harvestable ? "Yes" : "No"}</div>
                                )}
                                {snapshot.metadata?.statisticsGuildName && !clanName && (
                                    <div>Clan: {snapshot.metadata.statisticsGuildName}</div>
                                )}
                                {snapshot.statistics?.totals.PvpGamesPendingMask !== undefined && (
                                    <div className="tabular-nums">
                                        Conclave pending mask: {snapshot.statistics.totals.PvpGamesPendingMask}
                                    </div>
                                )}
                                {snapshot.statistics?.totals.PvpPveGamesPendingMask !== undefined && (
                                    <div className="tabular-nums">
                                        Faceoff pending mask: {snapshot.statistics.totals.PvpPveGamesPendingMask}
                                    </div>
                                )}
                                {snapshot.provenance ? <div>Imported source metadata available for troubleshooting.</div> : null}
                            </div>
                        </details>
                    </WorkspacePanel>

                    {/* Section selector */}
                    <WorkspaceCommandBar>
                        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Account profile sections">
                            {sections.map((s, idx) => {
                                const isActive = s === section;
                                return (
                                    <button
                                        key={s}
                                        ref={el => { tabRefs.current[s] = el; }}
                                        id={`account-tab-${s}`}
                                        type="button"
                                        role="tab"
                                        aria-selected={isActive}
                                        aria-controls="account-profile-tabpanel"
                                        tabIndex={isActive ? 0 : -1}
                                        onClick={() => selectSection(s)}
                                        onKeyDown={e => handleTabKeyDown(e, idx)}
                                        className={[
                                            "min-h-11 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9",
                                            isActive
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                                        ].join(" ")}
                                    >
                                        {SECTION_LABELS[s]}
                                    </button>
                                );
                            })}
                        </div>
                    </WorkspaceCommandBar>

                    <VeteranProgressionOverlay />

                    <div
                        id="account-profile-tabpanel"
                        role="tabpanel"
                        aria-labelledby={`account-tab-${section}`}
                        tabIndex={0}
                        className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                    {section === "progress" ? (
                        <div className="space-y-4">
                            {/* Syndicate Standing progress-bar grid */}
                            <WorkspaceSection
                                title="Syndicate Standings"
                                subtitle={visibleAffiliations.length > 0
                                    ? `${visibleAffiliations.length} imported syndicate & Nightwave affiliations`
                                    : "No syndicate affiliations recorded in this snapshot."}
                            >
                                {visibleAffiliations.length > 0 ? (
                                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                        {visibleAffiliations.map((a, i) => {
                                            const title = a.syndicateId
                                                ? getSyndicateDisplayName(a.syndicateId)
                                                : a.kind === "nightwave"
                                                    ? formatNightwaveSeasonName(
                                                        a.tag,
                                                        nightwave.active?.tag === a.tag ? world?.nightwave?.season : undefined,
                                                    )
                                                    : formatAccountStatisticName(a.tag, "progress");
                                            const definition = a.syndicateId ? resolveProfileSyndicate(a.syndicateId) : undefined;
                                            const rankless = definition?.model === "rankless";
                                            const range = a.syndicateId && a.rank !== undefined
                                                ? spendableStandingRange(a.syndicateId, a.rank)
                                                : undefined;
                                            const standing = a.syndicateId && a.rank !== undefined
                                                ? normalizeProfileStanding(a.syndicateId, a.rank, a.rawStanding)
                                                : undefined;
                                            const isNegative = (a.rank ?? 0) < 0 || (standing !== undefined && standing < 0);
                                            const pct = range && standing !== undefined && range.max > range.min
                                                ? Math.round((standing - range.min) / (range.max - range.min) * 100)
                                                : null;
                                            const nextRank = !rankless && definition && a.rank !== undefined && a.rank < definition.maxRank
                                                ? a.rank + 1 : undefined;
                                            const rankLabel = rankless ? "Rankless" : a.rank === undefined ? "Rank not recorded"
                                                : definition && !validSyndicateRank(definition.id, a.rank) ? `Reported rank ${a.rank} (unverified)`
                                                : `Imported rank ${a.rank}`;

                                            return (
                                                <div
                                                    key={`${a.tag}-${i}`}
                                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0 font-semibold text-sm text-[color:var(--wf-text-strong)] truncate">
                                                            {title}
                                                        </div>
                                                        <span
                                                            className={[
                                                                "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums",
                                                                isNegative
                                                                    ? "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                                                    : "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
                                                            ].join(" ")}
                                                        >
                                                            {rankLabel}
                                                        </span>
                                                    </div>

                                                    {pct !== null && standing !== undefined && range ? (
                                                        <div className="mt-2.5 space-y-1.5">
                                                            <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                                                                <span className="text-[color:var(--wf-text-muted)]">Imported standing balance</span>
                                                                <span className="font-mono font-medium text-[color:var(--wf-text-strong)]">{standing.toLocaleString()}</span>
                                                            </div>
                                                            <div
                                                                role="progressbar"
                                                                aria-label={`${title} balance within its range`}
                                                                aria-valuenow={standing}
                                                                aria-valuemin={range.min}
                                                                aria-valuemax={range.max}
                                                                className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]"
                                                            >
                                                                <div
                                                                    className={[
                                                                        "h-full rounded-full transition-all",
                                                                        isNegative
                                                                            ? "bg-[color:var(--wf-danger)]"
                                                                            : "bg-[color:var(--wf-accent-primary)]",
                                                                    ].join(" ")}
                                                                    style={{ width: `${pct}%` }}
                                                                />
                                                            </div>
                                                            <div className="text-xs text-[color:var(--wf-text-muted)]">
                                                                {(range.max - standing).toLocaleString()} {nextRank !== undefined ? `standing remaining to Rank ${nextRank}` : "room in cap"}
                                                            </div>
                                                            {a.rawStanding !== undefined && a.rawStanding !== standing && (
                                                                <div className="text-xs text-[color:var(--wf-text-dim)]">Converted from imported coordinate {a.rawStanding.toLocaleString()}.</div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                                                            {a.kind === "nightwave" ? "Nightwave balance unavailable here" : "Standing balance unknown"}
                                                            {a.rawStanding !== undefined ? ` · Imported coordinate ${a.rawStanding.toLocaleString()}` : ""}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="text-sm text-[color:var(--wf-text-muted)]">No affiliations recorded in this snapshot.</p>
                                )}
                            </WorkspaceSection>

                            {/* Daily Cap Gauge Cards */}
                            {(dailyAllowanceRows.length > 0 || unmappedAllowances.length > 0) && (
                                <WorkspaceSection
                                    title="Daily Caps & Allowances"
                                    subtitle="Remaining daily standing and Focus allowances from your imported profile snapshot."
                                >
                                    {dailyAllowanceRows.length > 0 && (
                                        <div>
                                            <p className="text-xs text-[color:var(--wf-text-muted)]">
                                                Imported {new Date(snapshot.importedAt).toLocaleString()}. Capture time is unverified. Estimates use reported values as remaining allowance.
                                            </p>
                                            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                                {dailyAllowanceRows.map(row => {
                                                    const pct = row.cap !== null && row.earned !== null && row.cap > 0
                                                        ? Math.min(100, Math.max(0, Math.round((row.earned / row.cap) * 100)))
                                                        : null;
                                                    return (
                                                        <div
                                                            key={row.key}
                                                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs"
                                                        >
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="font-semibold text-[color:var(--wf-text-strong)]">{row.label}</div>
                                                                <span
                                                                    className={[
                                                                        "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                                                        row.stale
                                                                            ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                                            : "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
                                                                    ].join(" ")}
                                                                >
                                                                    {row.stale ? "Previous reset" : "Estimated reset"}
                                                                </span>
                                                            </div>

                                                            {row.cap !== null && row.earned !== null && pct !== null ? (
                                                                <div className="mt-2 space-y-1.5">
                                                                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                                                                        <span className="font-mono font-medium text-[color:var(--wf-text-strong)]">
                                                                            {row.earned.toLocaleString()} / {row.cap.toLocaleString()}
                                                                        </span>
                                                                        <span className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                                            {row.remaining.toLocaleString()} left
                                                                        </span>
                                                                    </div>
                                                                    <div
                                                                        role="progressbar"
                                                                        aria-label={`${row.label} daily cap`}
                                                                        aria-valuenow={row.earned}
                                                                        aria-valuemin={0}
                                                                        aria-valuemax={row.cap}
                                                                        className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]"
                                                                    >
                                                                        <div
                                                                            className={[
                                                                                "h-full rounded-full transition-all",
                                                                                row.stale
                                                                                    ? "bg-[color:var(--wf-warning)]"
                                                                                    : "bg-[color:var(--wf-accent-primary)]",
                                                                            ].join(" ")}
                                                                            style={{ width: `${pct}%` }}
                                                                        />
                                                                    </div>
                                                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                                        {pct}% of daily cap earned
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <div className="mt-2 text-[color:var(--wf-text-muted)]">
                                                                    {row.key === "DailyAffiliationKahl" ? (
                                                                        <>
                                                                            Reported value <span className="font-mono text-[color:var(--wf-text-strong)]">{row.remaining.toLocaleString()}</span> · weekly Stock (no daily MR cap)
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            Reported value <span className="font-mono text-[color:var(--wf-text-strong)]">{row.remaining.toLocaleString()}</span> · cap unverified
                                                                        </>
                                                                    )}
                                                                </div>
                                                            )}

                                                            <div className="mt-2 space-y-0.5 border-t border-[color:var(--wf-border-subtle)] pt-2 text-[11px] text-[color:var(--wf-text-dim)]">
                                                                <div>Resets {new Date(row.resetsAt).toLocaleString()}</div>
                                                                <div>
                                                                    Imported {new Date(row.importedAt).toLocaleString()} · {snapshot.provenance?.[`dailyAllowances.${row.key}`]?.source ?? "source unknown"}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                    {unmappedAllowances.length > 0 && (
                                        <div className={[dailyAllowanceRows.length > 0 ? "mt-3" : "", "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"].filter(Boolean).join(" ")}>
                                            {unmappedAllowances.map(([key, value]) => {
                                                const focusCap = key === "DailyFocus" && rank !== null ? 250_000 + 5_000 * rank : null;
                                                const earned = focusCap !== null ? Math.max(0, focusCap - value) : null;
                                                const pct = focusCap && earned !== null ? Math.min(100, Math.round((earned / focusCap) * 100)) : null;
                                                return (
                                                    <div key={key} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs">
                                                        <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                                            {DAILY_ALLOWANCE_NAMES[key] ?? label(key)}
                                                        </div>
                                                        {pct !== null && focusCap !== null && earned !== null ? (
                                                            <div className="mt-2 space-y-1.5">
                                                                <div className="flex justify-between gap-2 tabular-nums">
                                                                    <span className="font-mono text-[color:var(--wf-text-strong)]">
                                                                        {earned.toLocaleString()} / {focusCap.toLocaleString()}
                                                                    </span>
                                                                    <span className="text-[color:var(--wf-text-muted)]">{value.toLocaleString()} left</span>
                                                                </div>
                                                                <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]">
                                                                    <div className="h-full rounded-full bg-[color:var(--wf-accent-primary)]" style={{ width: `${pct}%` }} />
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="mt-2 font-mono text-sm text-[color:var(--wf-text-strong)] tabular-nums">
                                                                {formatAllowanceValue(key, value)}
                                                                {focusCap !== null ? ` / ${focusCap.toLocaleString()}` : ""}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </WorkspaceSection>
                            )}

                            {/* Nightwave & Intrinsic Point Pools */}
                            <WorkspaceSection
                                title="Nightwave & Intrinsics"
                                subtitle="Active Nightwave standing and Railjack / Drifter intrinsic pools."
                            >
                                <div className="grid gap-3 md:grid-cols-3">
                                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 md:col-span-2">
                                        <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                                            Nightwave Season
                                        </div>
                                        <p className="mt-1 text-sm text-[color:var(--wf-text)]">
                                            {nightwave.active
                                                ? `${formatNightwaveSeasonName(nightwave.active.tag, world?.nightwave?.season)} · Rank ${nightwave.active.rank ?? "unknown"}`
                                                : "Active Nightwave season is unknown until a matching current World State tag is available."}
                                        </p>
                                        {nightwave.active?.rank !== undefined && (
                                            <p className="mt-1 text-xs text-[color:var(--wf-text-muted)] tabular-nums">
                                                {nightwave.active.rank > 30 ? `Prestige rank ${nightwave.active.rank - 30}` : "Standard rank"}
                                                {" · Standing coordinate "}{nightwave.active.rawStanding?.toLocaleString() ?? "unknown"}
                                            </p>
                                        )}
                                    </div>
                                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                        <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                                            Intrinsic Pools
                                        </div>
                                        {Object.keys(snapshot.intrinsicPools ?? {}).length > 0 ? (
                                            <div className="mt-1.5 space-y-1 text-sm">
                                                {Object.entries(snapshot.intrinsicPools ?? {}).map(([key, value]) => (
                                                    <div key={key} className="flex justify-between gap-2 tabular-nums">
                                                        <span className="text-[color:var(--wf-text-muted)]">{key === "LPP_SPACE" ? "Railjack" : "Drifter"}</span>
                                                        <span className="font-mono font-semibold text-[color:var(--wf-text-strong)]">{value.toLocaleString()}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">No intrinsic pools recorded.</p>
                                        )}
                                    </div>
                                </div>
                            </WorkspaceSection>

                            {/* Preset Equipment */}
                            {presetEquipmentRows.length > 0 && (
                                <WorkspaceSection
                                    title="Preset Equipment"
                                    subtitle={snapshot.metadata?.presetName
                                        ? `Active Preset "${snapshot.metadata.presetName}" · Matched by item instance without altering owned quantities.`
                                        : "Matched to the imported preset by item instance. These records do not change owned quantities."}
                                >
                                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                        {presetEquipmentRows.map(row => {
                                            const name = formatEquipmentPathName(row.itemType);
                                            const lens = row.focusLens ? formatFocusLensDetails(row.focusLens) : null;
                                            const featureFlags = decodeEquipmentFeatures(row.features);
                                            const cystStatus = row.slot === "suit" && row.infestationDate
                                                ? formatHelminthCystStatus(row.infestationDate)
                                                : null;
                                            const isPlannerWeapon =
                                                row.slot === "primary" || row.slot === "secondary" || row.slot === "melee";
                                            const sortedPolarities = row.slotPolarities
                                                ? [...row.slotPolarities].sort((a, b) => a.slot - b.slot)
                                                : [];
                                            return (
                                                <div
                                                    key={row.slot}
                                                    className="flex flex-col justify-between rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"
                                                >
                                                    <div>
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-accent-text)]">
                                                                {row.slot === "heavy" ? "Heavy Weapon" : row.slot}
                                                            </span>
                                                            <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                                                {formatConfigurationIndex(row.configurationIndex)}
                                                            </span>
                                                        </div>
                                                        <div className="mt-1.5 flex items-center gap-2.5">
                                                            <CatalogThumb
                                                                catalogId={row.itemType}
                                                                name={name}
                                                                size="sm"
                                                            />
                                                            <div className="min-w-0 font-medium text-sm text-[color:var(--wf-text-strong)] break-words">
                                                                {name}
                                                            </div>
                                                        </div>
                                                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[color:var(--wf-text-muted)] tabular-nums">
                                                            {row.xp !== undefined && <span>XP {row.xp.toLocaleString()}</span>}
                                                            {row.polarized !== undefined && <span>Polarizations {row.polarized}</span>}
                                                            {lens && (
                                                                <span>
                                                                    {lens.label}
                                                                    {lens.conversionPct !== null ? ` (${lens.conversionPct}% Focus)` : ""}
                                                                </span>
                                                            )}
                                                        </div>

                                                        {(featureFlags.hasCatalystOrReactor ||
                                                            featureFlags.hasExilusAdapter ||
                                                            featureFlags.hasArcaneAdapter ||
                                                            row.skillTree ||
                                                            cystStatus) && (
                                                            <div className="mt-2 flex flex-wrap gap-1.5">
                                                                {featureFlags.hasCatalystOrReactor && (
                                                                    <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-accent-text)]">
                                                                        {row.slot === "suit" ? "Orokin Reactor" : "Orokin Catalyst"}
                                                                    </span>
                                                                )}
                                                                {featureFlags.hasExilusAdapter && (
                                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text)]">
                                                                        Exilus Adapter
                                                                    </span>
                                                                )}
                                                                {featureFlags.hasArcaneAdapter && (
                                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text)]">
                                                                        Arcane Adapter
                                                                    </span>
                                                                )}
                                                                {row.skillTree && (
                                                                    <span className="rounded-full border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-info)]">
                                                                        Incarnon Active
                                                                    </span>
                                                                )}
                                                                {cystStatus && (
                                                                    <span
                                                                        className={[
                                                                            "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                                                            cystStatus.mature
                                                                                ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)]",
                                                                        ].join(" ")}
                                                                    >
                                                                        {cystStatus.label}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}

                                                        {sortedPolarities.length > 0 && (
                                                            <div className="mt-2 flex flex-wrap gap-1" aria-label={`${name} slot polarities`}>
                                                                {sortedPolarities.map(pol => {
                                                                    const polarityLabel = pol.polarity.charAt(0).toUpperCase() + pol.polarity.slice(1);
                                                                    return (
                                                                        <span
                                                                            key={pol.slot}
                                                                            title={`Slot ${pol.slot + 1}: ${polarityLabel} polarity`}
                                                                            className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text)] tabular-nums"
                                                                        >
                                                                            S{pol.slot + 1} {polarityLabel}
                                                                        </span>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {isPlannerWeapon && (
                                                        <div className="mt-3 pt-2 border-t border-[color:var(--wf-border-subtle)]">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenInBuildPlanner(row)}
                                                                className="min-h-11 w-full rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9"
                                                            >
                                                                Open in Build Planner
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </WorkspaceSection>
                            )}
                        </div>
                    ) : (
                        <WorkspaceSection
                            title={`${SECTION_LABELS[section]} Statistics`}
                            subtitle={`${filtered.length.toLocaleString()} records`}
                        >
                            {!snapshot.statistics ? (
                                <p className="text-sm text-[color:var(--wf-text-muted)]">Statistics were unavailable in this import.</p>
                            ) : (
                                <>
                                    <div className="mb-4 flex flex-wrap items-center gap-2">
                                        <input
                                            aria-label="Search statistics"
                                            placeholder="Search records…"
                                            value={query}
                                            onChange={e => { setQuery(e.target.value); setLimit(50); }}
                                            className="min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-10 sm:w-64"
                                        />
                                        <select
                                            aria-label="Sort statistics"
                                            value={sort}
                                            onChange={e => setSort(e.target.value)}
                                            className="min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-10 sm:w-auto"
                                        >
                                            <option value="">Sort: Name</option>
                                            {fields.map(f => <option key={f} value={f}>{label(f)}</option>)}
                                        </select>
                                        {section === "equipment" && internalTriggerCount > 0 && (
                                            <button
                                                type="button"
                                                aria-pressed={showInternalTriggers}
                                                onClick={() => { setShowInternalTriggers(v => !v); setLimit(50); }}
                                                className={[
                                                    "min-h-11 rounded-xl border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-10",
                                                    showInternalTriggers
                                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                                                ].join(" ")}
                                            >
                                                {showInternalTriggers
                                                    ? `Hide internal triggers & environment kills (${internalTriggerCount})`
                                                    : `Show internal triggers & environment kills (${internalTriggerCount})`}
                                            </button>
                                        )}
                                    </div>

                                    {filtered.length === 0 ? (
                                        <WorkspaceEmptyState
                                            title="No matching statistics"
                                            description="Try clearing or broadening your search filter."
                                            actionLabel={query ? "Clear search" : undefined}
                                            onAction={query ? () => setQuery("") : undefined}
                                        />
                                    ) : isMobileViewport ? (
                                        <div className="space-y-2">
                                            {filtered.slice(0, limit).map((row, i) => {
                                                const friendlyLabel = statisticName(row.type, section);
                                                return (
                                                <div
                                                    key={row.type + i}
                                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm"
                                                >
                                                    <div className="flex items-center gap-2.5">
                                                        {isEntitySection ? (
                                                            <CatalogThumb
                                                                catalogId={row.type}
                                                                entityKind={sectionEntityKind}
                                                                name={friendlyLabel}
                                                                size="sm"
                                                            />
                                                        ) : null}
                                                        <div className="min-w-0 break-words font-semibold text-[color:var(--wf-text-strong)]">
                                                            {friendlyLabel}
                                                        </div>
                                                    </div>
                                                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                                                        {Object.entries(row.values).map(([k, v]) => (
                                                            <div key={k} className="flex justify-between gap-2 tabular-nums">
                                                                <span className="text-[color:var(--wf-text-muted)]">{label(k)}</span>
                                                                <span className="font-mono font-medium text-[color:var(--wf-text-strong)]">
                                                                    {formatStatCellValue(k, v, section === "totals" ? row.type : undefined)}
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                    {section === "scans" && (() => {
                                                        const requirement = getCodexScanRequirement(row.type);
                                                        const progress = getCodexScanProgress(row.type, row.values.scans);
                                                        return (
                                                            <div className="mt-2 border-t border-[color:var(--wf-border-subtle)] pt-1.5 text-xs">
                                                                {requirement ? (
                                                                    <a
                                                                        className="rounded text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                                        href={requirement.sourceUrl}
                                                                        target="_blank"
                                                                        rel="noreferrer"
                                                                    >
                                                                        {requirement.scans} scans
                                                                        {requirement.match === "verified-alias" ? " · linked avatar" : ""}
                                                                        {progress !== "unknown" ? ` · Recorded scans ${progress === "complete" ? "meet requirement" : "below requirement"}` : ""}
                                                                    </a>
                                                                ) : (
                                                                    <span className="text-[color:var(--wf-text-dim)]">Scan requirement unavailable</span>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="overflow-x-auto rounded-xl border border-[color:var(--wf-border-subtle)]">
                                            <table className="w-full border-collapse text-left text-sm">
                                                <thead className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-xs uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                                                    <tr>
                                                        <th className="px-3 py-2.5 font-semibold">Record</th>
                                                        {fields.map(f => (
                                                            <th key={f} className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                                                                {label(f)}
                                                            </th>
                                                        ))}
                                                        {section === "scans" && (
                                                            <th className="px-3 py-2.5 font-semibold">Codex Requirement</th>
                                                        )}
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-[color:var(--wf-border-subtle)]">
                                                    {filtered.slice(0, limit).map((row, i) => {
                                                        const friendlyLabel = statisticName(row.type, section);
                                                        return (
                                                        <tr key={row.type + i} className="hover:bg-[color:var(--wf-hover)]">
                                                            <td className="px-3 py-2.5 font-medium text-[color:var(--wf-text-strong)] break-words">
                                                                <div className="flex items-center gap-2">
                                                                    {isEntitySection ? (
                                                                        <CatalogThumb
                                                                            catalogId={row.type}
                                                                            entityKind={sectionEntityKind}
                                                                            name={friendlyLabel}
                                                                            size="xs"
                                                                        />
                                                                    ) : null}
                                                                    <span className="min-w-0">{friendlyLabel}</span>
                                                                </div>
                                                            </td>
                                                            {fields.map(f => (
                                                                <td key={f} className="px-3 py-2.5 text-right font-mono text-xs text-[color:var(--wf-text)] tabular-nums whitespace-nowrap">
                                                                    {row.values[f] !== undefined ? formatStatCellValue(f, row.values[f], section === "totals" ? row.type : undefined) : "—"}
                                                                </td>
                                                            ))}
                                                            {section === "scans" && (() => {
                                                                const requirement = getCodexScanRequirement(row.type);
                                                                const progress = getCodexScanProgress(row.type, row.values.scans);
                                                                return (
                                                                    <td className="px-3 py-2.5 text-xs">
                                                                        {requirement ? (
                                                                            <a
                                                                                className="rounded text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                                                href={requirement.sourceUrl}
                                                                                target="_blank"
                                                                                rel="noreferrer"
                                                                            >
                                                                                {requirement.scans} scans
                                                                                {requirement.match === "verified-alias" ? " · linked avatar" : ""}
                                                                                {progress !== "unknown" ? ` · ${progress === "complete" ? "Complete" : "Below"}` : ""}
                                                                            </a>
                                                                        ) : (
                                                                            <span className="text-[color:var(--wf-text-dim)]">Unavailable</span>
                                                                        )}
                                                                    </td>
                                                                );
                                                            })()}
                                                        </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}

                                    {limit < filtered.length && (
                                        <div className="mt-4">
                                            <WorkspaceAction onClick={() => setLimit(n => n + 50)}>
                                                Show more ({(filtered.length - limit).toLocaleString()} remaining)
                                            </WorkspaceAction>
                                        </div>
                                    )}
                                </>
                            )}
                        </WorkspaceSection>
                    )}
                    </div>
                </>
            )}
        </div>
    );
}
