import { useEffect, useMemo, useRef, useState } from "react";
import { useTrackerStore } from "../store/store";
import type { StatisticRow } from "../domain/account/profileObservations";
import { FOCUS_SCHOOLS } from "../domain/account/profileObservations";
import {
    formatAccountStatisticName,
    formatDeathMarkLabel,
    formatEquipmentPathName,
    formatNightwaveSeasonName,
    formatPlatformName,
    formatTitleTypeLabel,
} from "../domain/account/accountProfileFormatters";
import { getCodexScanProgress, getCodexScanRequirement } from "../domain/account/codexRequirements";
import {
    WorkspaceAction,
    WorkspaceCommandBar,
    WorkspaceEmptyState,
    WorkspaceHero,
    WorkspacePanel,
    WorkspacePillButton,
    WorkspaceSection,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";
import DailyAllowanceSummary from "../components/account/DailyAllowanceSummary";
import { getDailyAllowanceProgress } from "../domain/account/dailyAllowances";
import { normalizeProfileStanding } from "../domain/account/profileObservations";
import { spendableStandingRange } from "../domain/account/standingReconciliation";
import { PR } from "../domain/ids/prereqIds";
import { SY, getSyndicateDisplayName } from "../domain/ids/syndicateIds";
import { getNightwaveProgress } from "../domain/account/nightwaveProgress";
import { fetchWorldState } from "../lib/worldStateCache";
import { useWorldStateData } from "../lib/useWorldStateData";
import { computeProfileImportDiff, formatSyncAge, type ProfileImportDiff } from "../utils/profileImportDiff";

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

function statisticName(type: string, section: Section): string {
    return formatAccountStatisticName(type, section);
}

export default function AccountProfile() {
    const setActivePage = useTrackerStore(s => s.setActivePage);
    const snapshot = useTrackerStore(s => s.state.accountObservations);
    const accountState = useTrackerStore(s => s.state);
    const rank = useTrackerStore(s => s.state.player.masteryRank);
    const displayName = useTrackerStore(s => s.state.player.displayName);
    const clanName = useTrackerStore(s => s.state.player.clanName);
    const clanTier = useTrackerStore(s => s.state.player.clanTier);
    const clanClass = useTrackerStore(s => s.state.player.clanClass);
    const clanXp = useTrackerStore(s => s.state.player.clanXp);
    const tauUnlocked = useTrackerStore(s => s.state.prereqs.completed[PR.TAU_QUEST] === true);
    const world = useWorldStateData();
    useEffect(() => { void fetchWorldState().catch(() => {}); }, []);
    const nightwave = getNightwaveProgress(snapshot?.affiliations, world?.nightwave);
    const [section, setSection] = useState<Section>("progress");
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState("");
    const [limit, setLimit] = useState(50);
    const previousStateRef = useRef(accountState);
    const [importDiff, setImportDiff] = useState<ProfileImportDiff | null>(null);

    useEffect(() => {
        const previous = previousStateRef.current;
        if (previous !== accountState && previous.meta.updatedAtIso !== accountState.meta.updatedAtIso) {
            setImportDiff(computeProfileImportDiff(previous, accountState));
        }
        previousStateRef.current = accountState;
    }, [accountState]);

    const rows = useMemo((): StatisticRow[] => {
        if (!snapshot?.statistics || section === "progress") return [];
        if (section === "totals") return Object.entries(snapshot.statistics.totals)
            .map(([type, value]) => ({ type, values: { value } }));
        return snapshot.statistics[section];
    }, [snapshot, section]);

    const fields = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r.values)))].sort(), [rows]);

    const filtered = useMemo(() => rows.filter(r =>
        (r.type + " " + statisticName(r.type, section)).toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => sort ? (b.values[sort] ?? -Infinity) - (a.values[sort] ?? -Infinity)
            : statisticName(a.type, section).localeCompare(statisticName(b.type, section))),
    [rows, query, sort, section]);

    const visibleAffiliations = useMemo(() =>
        (snapshot?.affiliations ?? []).filter(a => tauUnlocked ||
            (a.syndicateId !== SY.FORNAX_ALLIANCE && a.syndicateId !== SY.CLEAVING_GLAIVE)),
    [snapshot?.affiliations, tauUnlocked]);

    const dailyAllowanceRows = useMemo(
        () => getDailyAllowanceProgress(snapshot, rank).filter(row =>
            tauUnlocked || !["DailyAffiliationGlaive", "DailyAffiliationTaufornax"].includes(row.key)),
        [snapshot, rank, tauUnlocked]
    );
    const mappedAllowanceKeys = useMemo(
        () => new Set(dailyAllowanceRows.map(r => r.key)),
        [dailyAllowanceRows]
    );
    const unmappedAllowances = useMemo(
        () => Object.entries(snapshot?.dailyAllowances ?? {}).filter(([key]) =>
            !mappedAllowanceKeys.has(key) &&
            (tauUnlocked || !["DailyAffiliationGlaive", "DailyAffiliationTaufornax"].includes(key))),
        [snapshot?.dailyAllowances, mappedAllowanceKeys, tauUnlocked]
    );

    const activeFocusLabel = snapshot?.focusSchool
        ? (FOCUS_SCHOOLS[snapshot.focusSchool] ?? snapshot.focusSchool)
        : "None";
    const resolvedClanName = clanName || snapshot?.metadata?.statisticsGuildName || "";
    const clanHintParts: string[] = [];
    if (clanTier !== undefined) clanHintParts.push(`Tier ${clanTier}`);
    if (clanClass !== undefined) clanHintParts.push(`Class ${clanClass}`);
    if (clanXp !== undefined) clanHintParts.push(`${clanXp.toLocaleString()} XP`);
    const clanHint = clanHintParts.length > 0 ? clanHintParts.join(" · ") : (resolvedClanName ? "Imported clan" : "No clan recorded");

    const alignmentLabel = snapshot?.metadata && (snapshot.metadata.unlockedAlignment || snapshot.metadata.alignmentValue !== undefined || snapshot.metadata.wisdom !== undefined)
        ? (snapshot.metadata.alignmentValue !== undefined
            ? (Math.abs(snapshot.metadata.alignmentValue) < 0.05 ? "Neutral" : snapshot.metadata.alignmentValue > 0 ? "Sun" : "Moon")
            : (snapshot.metadata.unlockedAlignment ? "Unlocked" : "Unknown"))
        : null;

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
                            value={rank !== null ? `MR ${rank}` : "—"}
                            hint={displayName || "Imported Tenno"}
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
                    <button type="button" className="text-xs underline underline-offset-2" onClick={() => setImportDiff(null)}>
                        Dismiss
                    </button>
                </div>
            ) : null}

            {!snapshot ? (
                <WorkspacePanel className="p-6">
                    <WorkspaceEmptyState
                        title="No Warframe profile snapshot imported"
                        description="Import your profile from WarframeStatus API, official Profile JSON, or AlecaFrame on the Imports & Backups page to inspect syndicate standing, daily caps, and activity logs."
                        actionLabel="Open Imports & Backups"
                        onAction={() => setActivePage("imports")}
                    />
                </WorkspacePanel>
            ) : (
                <>
                    {/* Operator / Alignment / Death Marks & Snapshot metadata */}
                    <WorkspacePanel className="p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2">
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
                                {alignmentLabel !== null && (
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-accent-text)]">
                                        Alignment · {alignmentLabel}
                                        {snapshot.metadata?.wisdom !== undefined && ` · Wisdom ${snapshot.metadata.wisdom.toLocaleString()}`}
                                    </span>
                                )}
                                {(snapshot.metadata?.deathMarks || snapshot.metadata?.deathSquadable !== undefined) && (
                                    <>
                                        {snapshot.metadata.deathMarks?.length ? (
                                            snapshot.metadata.deathMarks.map((mark) => (
                                                <span
                                                    key={mark}
                                                    title={mark}
                                                    className="inline-flex items-center rounded-full border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-danger)]"
                                                >
                                                    Marked by {formatDeathMarkLabel(mark)}
                                                </span>
                                            ))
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
                                    </span>
                                )}
                            </div>
                            <span className="text-xs text-[color:var(--wf-text-dim)]">
                                Imported {new Date(snapshot.importedAt).toLocaleString()} · {snapshot.source}
                            </span>
                        </div>

                        <details className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm">
                            <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">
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
                                {snapshot.metadata?.titleType && <div>Equipped title: {formatTitleTypeLabel(snapshot.metadata.titleType)}</div>}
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
                                {snapshot.provenance ? <div>Imported source metadata available for troubleshooting.</div> : null}
                            </div>
                        </details>
                    </WorkspacePanel>

                    {/* Section selector */}
                    <WorkspaceCommandBar>
                        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Account profile sections">
                            {sections.map(s => (
                                <WorkspacePillButton
                                    key={s}
                                    label={SECTION_LABELS[s]}
                                    active={s === section}
                                    onClick={() => { setSection(s); setSort(""); setQuery(""); setLimit(50); }}
                                />
                            ))}
                        </div>
                    </WorkspaceCommandBar>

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
                                            const range = a.syndicateId && a.rank !== undefined
                                                ? spendableStandingRange(a.syndicateId, a.rank)
                                                : undefined;
                                            const standing = a.syndicateId && a.rank !== undefined
                                                ? normalizeProfileStanding(a.syndicateId, a.rank, a.rawStanding)
                                                : undefined;
                                            const isNegative = (a.rank ?? 0) < 0 || (standing !== undefined && standing < 0);
                                            const span = range ? Math.abs(range.max - range.min) : 0;
                                            const pct = range && standing !== undefined && span > 0
                                                ? Math.min(100, Math.max(0, Math.round((Math.abs(standing) / span) * 100)))
                                                : null;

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
                                                            {a.rank === undefined ? "Rank ?" : `Rank ${a.rank}`}
                                                        </span>
                                                    </div>

                                                    {pct !== null && standing !== undefined && range ? (
                                                        <div className="mt-2.5 space-y-1.5">
                                                            <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                                                                <span className="font-mono font-medium text-[color:var(--wf-text-strong)]">
                                                                    {standing.toLocaleString()}
                                                                </span>
                                                                <span className="text-[color:var(--wf-text-dim)]">
                                                                    {(isNegative ? range.min : range.max).toLocaleString()} cap
                                                                </span>
                                                            </div>
                                                            <div
                                                                role="progressbar"
                                                                aria-label={`${title} standing`}
                                                                aria-valuenow={Math.abs(standing)}
                                                                aria-valuemin={0}
                                                                aria-valuemax={span}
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
                                                        </div>
                                                    ) : (
                                                        <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                                                            {a.kind === "unknown" ? "Unresolved" : label(a.kind)}
                                                            {a.rawStanding !== undefined ? ` · Coordinate ${a.rawStanding.toLocaleString()}` : ""}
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
                                    {dailyAllowanceRows.length > 0 && <DailyAllowanceSummary embedded />}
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
                            {snapshot.equipped && snapshot.equipped.length > 0 && (
                                <WorkspaceSection
                                    title="Preset Equipment"
                                    subtitle="Matched to the imported preset by item instance. These records do not change owned quantities."
                                >
                                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                        {snapshot.equipped.map(row => {
                                            const name = formatEquipmentPathName(row.itemType);
                                            return (
                                                <div
                                                    key={row.slot}
                                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-accent-text)]">
                                                            {row.slot}
                                                        </span>
                                                        {row.configurationIndex !== undefined && (
                                                            <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 text-[10px] font-mono text-[color:var(--wf-text-muted)]">
                                                                Config {["A", "B", "C"][row.configurationIndex]}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="mt-1 font-medium text-sm text-[color:var(--wf-text-strong)] break-words">
                                                        {name}
                                                    </div>
                                                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[color:var(--wf-text-muted)] tabular-nums">
                                                        {row.xp !== undefined && <span>XP {row.xp.toLocaleString()}</span>}
                                                        {row.polarized !== undefined && <span>Polarizations {row.polarized}</span>}
                                                        {row.focusLens && (
                                                            <span>
                                                                Lens {formatEquipmentPathName(row.focusLens)}
                                                            </span>
                                                        )}
                                                    </div>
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
                                            className="w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none sm:w-64"
                                        />
                                        <select
                                            aria-label="Sort statistics"
                                            value={sort}
                                            onChange={e => setSort(e.target.value)}
                                            className="w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none sm:w-auto"
                                        >
                                            <option value="">Sort: Name</option>
                                            {fields.map(f => <option key={f} value={f}>{label(f)}</option>)}
                                        </select>
                                    </div>

                                    {filtered.length === 0 ? (
                                        <WorkspaceEmptyState
                                            title="No matching statistics"
                                            description="Try clearing or broadening your search filter."
                                            actionLabel={query ? "Clear search" : undefined}
                                            onAction={query ? () => setQuery("") : undefined}
                                        />
                                    ) : (
                                        <>
                                            {/* Desktop responsive table */}
                                            <div className="hidden overflow-x-auto rounded-xl border border-[color:var(--wf-border-subtle)] md:block">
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
                                                        {filtered.slice(0, limit).map((row, i) => (
                                                            <tr key={row.type + i} className="hover:bg-[color:var(--wf-hover)]">
                                                                <td className="px-3 py-2.5 font-medium text-[color:var(--wf-text-strong)] break-words">
                                                                    {statisticName(row.type, section)}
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
                                                                                    className="text-[color:var(--wf-accent-text)] underline underline-offset-2"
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
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>

                                            {/* Mobile card fallback (< md) */}
                                            <div className="space-y-2 md:hidden">
                                                {filtered.slice(0, limit).map((row, i) => (
                                                    <div
                                                        key={row.type + i}
                                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm"
                                                    >
                                                        <div className="break-words font-semibold text-[color:var(--wf-text-strong)]">
                                                            {statisticName(row.type, section)}
                                                        </div>
                                                        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                                                            {Object.entries(row.values).map(([k, v]) => (
                                                                <div key={k} className="flex justify-between gap-2 tabular-nums">
                                                                    <span className="text-[color:var(--wf-text-muted)]">{label(k)}</span>
                                                                    <span className="font-mono font-medium text-[color:var(--wf-text-strong)]">{formatStatCellValue(k, v, section === "totals" ? row.type : undefined)}</span>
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
                                                                            className="text-[color:var(--wf-accent-text)] underline underline-offset-2"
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
                                                ))}
                                            </div>
                                        </>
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
                </>
            )}
        </div>
    );
}
