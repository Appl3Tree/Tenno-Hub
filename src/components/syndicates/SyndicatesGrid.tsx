import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { spendableStandingRange } from "../../domain/account/standingReconciliation";
import { getSyndicateVendorEntry } from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import { PR } from "../../domain/ids/prereqIds";
import { SY } from "../../domain/ids/syndicateIds";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import { canShowTauSyndicate } from "../../domain/syndicates/visibility";
import type { SyndicateState } from "../../domain/types";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useTrackerStore } from "../../store/store";
import { WorkspaceCommandBar, WorkspaceEmptyState, WorkspacePillButton } from "../workspace/WorkspaceChrome";
import type { ModalTab } from "./SyndicateDetailsModal";

const SyndicateDetailsModal = lazy(() => import("./SyndicateDetailsModal"));
import { CANONICAL_SYNDICATES, syndicateIconUrl, type CanonicalSyndicate } from "./syndicateData";
import {
    clamp,
    computeDailyStandingCap,
    findCanonNameById,
    formatRange,
    hasRanksForSyndicate,
    nightcapRankFromMushrooms,
    parseIntSafeSigned,
    standingRangeForSyndicate,
} from "./syndicateGridHelpers";

const EMPTY_SYNDICATES: SyndicateState[] = [];
const EMPTY_BOOL_MAP: Record<string, boolean> = {};
const EMPTY_NUM_MAP: Record<string, number> = {};

type GroupFilter = "All" | "Relay Factions" | "Open World" | "Hubs & Vendors" | "Tau Syndicates" | "Misc";

const SECTION_ORDER: readonly Exclude<GroupFilter, "All">[] = [
    "Relay Factions",
    "Open World",
    "Hubs & Vendors",
    "Tau Syndicates",
    "Misc",
];

function groupLabel(canon: CanonicalSyndicate): Exclude<GroupFilter, "All"> {
    if (canon.tab === "primary") return "Relay Factions";
    if (canon.tab === "cetus" || canon.tab === "fortuna" || canon.tab === "necralisk") return "Open World";
    if (canon.tab === "chrysalith" || canon.tab === "1999") return "Hubs & Vendors";
    if (canon.tab === "tau") return "Tau Syndicates";
    return "Misc";
}

function progressPercent(canon: CanonicalSyndicate, rank: number, standing: number): number {
    const range = standingRangeForSyndicate(canon, rank);
    if (!range || range.max <= range.min) return canon.model === "no-standing" ? 0 : 100;
    return Math.round(clamp(((standing - range.min) / (range.max - range.min)) * 100, 0, 100));
}

function standingNeededBetweenRanks(
    syndicateId: string,
    fromRank: number,
    currentStanding: number | undefined,
    toRank: number,
): number {
    if (fromRank >= toRank) return 0;
    let total = 0;
    const currentRange = spendableStandingRange(syndicateId, fromRank);
    const effectiveStanding =
        typeof currentStanding === "number"
            ? currentStanding
            : fromRank < 0
              ? (currentRange?.min ?? 0)
              : 0;
    if (currentRange) {
        total += Math.max(0, currentRange.max - effectiveStanding);
    }
    for (let r = fromRank + 1; r < toRank; r++) {
        const rng = spendableStandingRange(syndicateId, r);
        if (!rng) continue;
        const start = r === 0 ? 0 : rng.min;
        total += Math.max(0, rng.max - start);
    }
    return Math.max(0, total);
}

function RelationshipSummaryPills(props: { canon: CanonicalSyndicate }) {
    const rel = props.canon.relationship;
    if (!rel) return null;

    const groups: Array<{ label: string; ids: string[]; cls: string }> = [
        {
            label: "Allied (+50%)",
            ids: rel.allied ?? [],
            cls: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
        },
        {
            label: "Opposed (-50%)",
            ids: rel.opposed ?? [],
            cls: "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
        },
        {
            label: "Enemy (-100%)",
            ids: rel.enemy ?? [],
            cls: "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
        },
    ].filter((g) => g.ids.length > 0);

    if (groups.length === 0) return null;

    return (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label={`${props.canon.name} faction relationships`}>
            {groups.map((g) =>
                g.ids.map((id) => (
                    <span
                        key={`${g.label}-${id}`}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${g.cls}`}
                    >
                        <span className="opacity-85">{g.label}:</span>
                        <span className="font-semibold">{findCanonNameById(id)}</span>
                    </span>
                )),
            )}
        </div>
    );
}

function SyndicateCard(props: {
    canon: CanonicalSyndicate;
    state: SyndicateState | undefined;
    selected: boolean;
    dailyCap: number;
    onOpenTab: (tab: ModalTab) => void;
    onPledge: (value: boolean) => void;
    onUpdate: (patch: Partial<SyndicateState>) => void;
}) {
    const { canon, state, selected, dailyCap, onOpenTab, onPledge, onUpdate } = props;
    const maxRank = canon.maxRank ?? 5;
    const rank = canon.isFaction
        ? clamp(state?.rank ?? 0, -2, 5)
        : clamp(state?.rank ?? 0, 0, maxRank);
    const standingKnown = state === undefined || state.standingKnown !== false;
    const standingValue = typeof state?.standing === "number" ? state.standing : 0;
    const range = standingRangeForSyndicate(canon, rank);
    const percent = progressPercent(canon, rank, standingValue);
    const pledged = Boolean(state?.pledged);
    const icon = syndicateIconUrl(canon.iconFile);

    const standingForEstimate = standingKnown && typeof state?.standing === "number" ? state.standing : undefined;
    const standingToMax =
        canon.model === "standing" && hasRanksForSyndicate(canon) && rank < maxRank
            ? standingNeededBetweenRanks(canon.id, rank, standingForEstimate, maxRank)
            : 0;
    const daysToMax = dailyCap > 0 && standingToMax > 0 ? Math.ceil(standingToMax / dailyCap) : 0;
    const standingToNeutral =
        canon.isFaction && rank < 0
            ? standingNeededBetweenRanks(canon.id, rank, standingForEstimate, 0)
            : 0;
    const daysToNeutral = dailyCap > 0 && standingToNeutral > 0 ? Math.ceil(standingToNeutral / dailyCap) : 0;

    return (
        <article
            aria-label={canon.name}
            className={`flex w-full min-w-0 flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition-colors ${
                selected
                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)]"
            }`}
        >
            <div>
                <div className="flex min-w-0 items-start justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => onOpenTab("offerings")}
                        className="group flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-xl text-left focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        {icon ? (
                            <img src={icon} alt="" className="h-11 w-11 shrink-0 object-contain" />
                        ) : (
                            <span
                                aria-hidden="true"
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-xs font-bold text-[color:var(--wf-text-muted)]"
                            >
                                {canon.name.slice(0, 2).toUpperCase()}
                            </span>
                        )}
                        <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold text-[color:var(--wf-text-strong)] group-hover:text-[color:var(--wf-accent-text)]">
                                {canon.name}
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-xs text-[color:var(--wf-text-muted)]">
                                {canon.detail}
                            </span>
                        </span>
                    </button>

                    {canon.isFaction ? (
                        <span
                            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                                pledged
                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                            }`}
                        >
                            {pledged ? "Pledged" : "Unpledged"}
                        </span>
                    ) : null}
                </div>

                <RelationshipSummaryPills canon={canon} />

                {hasRanksForSyndicate(canon) ? (
                    <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs text-[color:var(--wf-text-muted)]">
                            Rank <span className="font-mono font-semibold text-[color:var(--wf-text-strong)]">{rank}</span>
                            {range ? ` · ${formatRange(range.min, range.max)}` : ""}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <button
                                type="button"
                                aria-label={`Decrease ${canon.name} rank`}
                                className="min-h-11 min-w-11 sm:min-h-10 sm:min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-sm font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={() =>
                                    onUpdate({
                                        rank: canon.isFaction ? clamp(rank - 1, -2, 5) : clamp(rank - 1, 0, maxRank),
                                    })
                                }
                            >
                                −
                            </button>
                            <button
                                type="button"
                                aria-label={`Increase ${canon.name} rank`}
                                className="min-h-11 min-w-11 sm:min-h-10 sm:min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-sm font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={() =>
                                    onUpdate({
                                        rank: canon.isFaction ? clamp(rank + 1, -2, 5) : clamp(rank + 1, 0, maxRank),
                                    })
                                }
                            >
                                +
                            </button>
                        </span>
                    </div>
                ) : null}

                {canon.model === "standing" || canon.model === "event-standing" || canon.id === SY.NIGHTCAP ? (
                    <div className="mt-3">
                        <div className="mb-1 flex flex-wrap justify-between gap-1 text-[11px] text-[color:var(--wf-text-muted)]">
                            <span>{canon.id === SY.NIGHTCAP ? "Mushrooms analyzed" : "Standing"}</span>
                            <span>
                                {!standingKnown
                                    ? `Unset for Rank ${rank}${range ? ` (max ${range.max.toLocaleString()})` : ""}`
                                    : range
                                      ? `${standingValue.toLocaleString()} / ${range.max.toLocaleString()} (${percent}%)`
                                      : `${percent}%`}
                            </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]">
                            <div
                                className="h-full rounded-full bg-[color:var(--wf-progress-fill)]"
                                style={{ width: `${standingKnown ? percent : 0}%` }}
                            />
                        </div>
                        <input
                            aria-label={`${canon.name} standing`}
                            className="mt-2 min-h-10 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            type="number"
                            min={range?.min}
                            max={range?.max}
                            value={standingKnown ? standingValue : ""}
                            placeholder={!standingKnown ? `Enter Rank ${rank} standing…` : undefined}
                            onChange={(event) => {
                                const raw = event.target.value.trim();
                                if (raw === "") {
                                    onUpdate({ standing: undefined, standingKnown: false });
                                    return;
                                }
                                const parsed = parseIntSafeSigned(raw);
                                const bounded = range ? clamp(parsed, range.min, range.max) : parsed;
                                onUpdate({
                                    standing: bounded,
                                    standingKnown: true,
                                    standingSource: "manual",
                                });
                            }}
                        />
                    </div>
                ) : null}

                <div className="mt-2.5 text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                    {canon.isFaction && rank < 0 ? (
                        <span className="font-medium text-[color:var(--wf-warning)]">
                            Negative rank: {standingToNeutral.toLocaleString()} standing (~{daysToNeutral}d at cap) +
                            sacrifice to Neutral · {standingToMax.toLocaleString()} (~{daysToMax}d) to Rank {maxRank}
                        </span>
                    ) : canon.model === "standing" && hasRanksForSyndicate(canon) ? (
                        rank < maxRank ? (
                            <span>
                                To Rank {maxRank}:{" "}
                                <span className="font-mono text-[color:var(--wf-text)]">
                                    {standingToMax.toLocaleString()}
                                </span>{" "}
                                standing (~{daysToMax} {daysToMax === 1 ? "day" : "days"} at{" "}
                                {dailyCap.toLocaleString()}/d)
                            </span>
                        ) : (
                            <span className="font-medium text-[color:var(--wf-success)]">
                                Max Rank ({maxRank}) reached
                                {range && standingKnown
                                    ? ` · ${(range.max - standingValue).toLocaleString()} room in cap`
                                    : ""}
                            </span>
                        )
                    ) : canon.id === SY.CEPHALON_SIMARIS ? (
                        <span>
                            Rankless · 125,000 standing capacity · {dailyCap.toLocaleString()}/day cap
                        </span>
                    ) : canon.id === SY.NIGHTCAP ? (
                        <span>Rank up via Deepmines mushrooms (16 total for Rank 5 · no daily cap)</span>
                    ) : canon.id === SY.KAHLS_GARRISON ? (
                        <span>Advances via weekly Break Narmer missions · uses Stock (no daily cap)</span>
                    ) : canon.id === SY.NIGHTWAVE ? (
                        <span>10,000 Act standing per rank · Nora’s Cred offerings</span>
                    ) : (
                        <span>Event-active standing progression</span>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                    {canon.isFaction ? (
                        <button
                            type="button"
                            role="switch"
                            aria-checked={pledged}
                            className={[
                                "min-h-10 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                pledged
                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                            ].join(" ")}
                            onClick={() => onPledge(!pledged)}
                        >
                            {pledged ? "Pledge active" : "Switch pledge"}
                        </button>
                    ) : hasRanksForSyndicate(canon) ? (
                        <button
                            type="button"
                            className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => onOpenTab("ranks")}
                        >
                            Sacrifices
                        </button>
                    ) : canon.id === SY.CEPHALON_SIMARIS ? (
                        <button
                            type="button"
                            className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => onOpenTab("simaris")}
                        >
                            Synthesis Targets
                        </button>
                    ) : null}
                </div>

                <button
                    type="button"
                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    onClick={() => onOpenTab("offerings")}
                >
                    Offerings & Details →
                </button>
            </div>
        </article>
    );
}

export default function SyndicatesGrid() {
    const playerSyndicates = useTrackerStore((store) => store.state.syndicates) ?? EMPTY_SYNDICATES;
    const masteryRank = useTrackerStore((store) => store.state.player?.masteryRank ?? null);
    const baseCompleted = useTrackerStore((store) => store.state.prereqs?.completed ?? EMPTY_BOOL_MAP);
    const nodeCompleted = useTrackerStore((store) => store.state.missions?.nodeCompleted ?? EMPTY_BOOL_MAP);
    const steelPathCompleted = useTrackerStore((store) => store.state.missions?.steelPathNodeCompleted ?? EMPTY_BOOL_MAP);
    const inventoryCounts = useTrackerStore((store) => store.state.inventory?.counts ?? EMPTY_NUM_MAP);
    const railjackIntrinsics = useTrackerStore((store) => store.state.intrinsics?.railjack ?? EMPTY_NUM_MAP);
    const duviriIntrinsics = useTrackerStore((store) => store.state.intrinsics?.duviri ?? EMPTY_NUM_MAP);
    const masteredItems = useTrackerStore((store) => store.state.mastery?.mastered ?? EMPTY_BOOL_MAP);
    const accountObservations = useTrackerStore((store) => store.state.accountObservations);
    const affiliations = accountObservations?.affiliations;
    const upsertSyndicate = useTrackerStore((store) => store.upsertSyndicate);
    const { spoilerProtection } = useFarmingPlannerPreferences();

    const mergedPrereqs = useMemo(
        () =>
            deriveCompletedMap(
                baseCompleted,
                playerSyndicates,
                masteryRank,
                nodeCompleted,
                railjackIntrinsics,
                inventoryCounts,
                accountObservations,
                steelPathCompleted,
                duviriIntrinsics,
                masteredItems,
            ),
        [
            accountObservations,
            baseCompleted,
            duviriIntrinsics,
            inventoryCounts,
            masteredItems,
            masteryRank,
            nodeCompleted,
            playerSyndicates,
            railjackIntrinsics,
            steelPathCompleted,
        ],
    );

    const visible = useMemo(() => {
        return CANONICAL_SYNDICATES.filter((canon) => {
            if (canon.tab !== "tau" || !spoilerProtection) return true;
            return canShowTauSyndicate(canon.id, Boolean(mergedPrereqs[PR.TAU_QUEST]), affiliations);
        });
    }, [affiliations, mergedPrereqs, spoilerProtection]);

    const overlay = useMemo(() => new Map(playerSyndicates.map((item) => [item.id, item])), [playerSyndicates]);
    const dailyCapInfo = useMemo(() => computeDailyStandingCap(masteryRank), [masteryRank]);

    const [searchQuery, setSearchQuery] = useState("");
    const [activeGroupFilter, setActiveGroupFilter] = useState<GroupFilter>("All");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [initialModalTab, setInitialModalTab] = useState<ModalTab>("offerings");

    const hasTauVisible = useMemo(() => visible.some((item) => item.tab === "tau"), [visible]);
    const effectiveGroupFilter: GroupFilter =
        activeGroupFilter === "Tau Syndicates" && !hasTauVisible ? "All" : activeGroupFilter;

    const filterPills = useMemo<GroupFilter[]>(
        () => [
            "All",
            "Relay Factions",
            "Open World",
            "Hubs & Vendors",
            ...(hasTauVisible ? (["Tau Syndicates"] as const) : []),
            "Misc",
        ],
        [hasTauVisible],
    );

    const selectedCanon = visible.find((item) => item.id === selectedId) ?? null;
    const pledgedIds = useMemo(
        () => visible.filter((item) => item.isFaction && overlay.get(item.id)?.pledged).map((item) => item.id),
        [overlay, visible],
    );
    const activePledgeId = pledgedIds[0] ?? null;

    useEffect(() => {
        if (pledgedIds.length <= 1) return;
        const keep = pledgedIds[0];
        for (const id of pledgedIds.slice(1)) {
            upsertSyndicate({ id, name: visible.find((item) => item.id === id)?.name ?? id, pledged: false });
        }
        upsertSyndicate({ id: keep, name: visible.find((item) => item.id === keep)?.name ?? keep, pledged: true });
    }, [pledgedIds, upsertSyndicate, visible]);

    const setPledged = (id: string, value: boolean) => {
        if (!visible.some((item) => item.id === id && item.isFaction)) return;
        if (value) {
            for (const item of visible) {
                if (item.isFaction && item.id !== id && overlay.get(item.id)?.pledged) {
                    upsertSyndicate({ id: item.id, name: item.name, pledged: false });
                }
            }
        }
        upsertSyndicate({ id, name: visible.find((item) => item.id === id)?.name ?? id, pledged: value });
    };

    const effectiveState = (id: string): SyndicateState | undefined => {
        const state = overlay.get(id);
        if (!state || !state.pledged || id === activePledgeId) return state;
        return { ...state, pledged: false };
    };

    const filteredSyndicates = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return visible.filter((canon) => {
            const label = groupLabel(canon);
            if (effectiveGroupFilter !== "All" && label !== effectiveGroupFilter) return false;
            if (!q) return true;
            const entry = getSyndicateVendorEntry(canon.id);
            const vendorNames = (entry?.vendors ?? []).map((v) => v.name).join(" ");
            const relNames = [
                ...(canon.relationship?.allied ?? []),
                ...(canon.relationship?.opposed ?? []),
                ...(canon.relationship?.enemy ?? []),
            ]
                .map(findCanonNameById)
                .join(" ");
            const haystack = `${canon.name} ${canon.detail} ${label} ${vendorNames} ${relNames}`.toLowerCase();
            return haystack.includes(q);
        });
    }, [effectiveGroupFilter, searchQuery, visible]);

    const groups = useMemo(
        () =>
            SECTION_ORDER.map((label) => ({
                label,
                items: filteredSyndicates.filter((item) => groupLabel(item) === label),
            })).filter((group) => group.items.length > 0),
        [filteredSyndicates],
    );

    const selectedState = selectedCanon ? effectiveState(selectedCanon.id) : undefined;

    return (
        <div className="min-w-0">
            <WorkspaceCommandBar className="mb-4 p-3">
                <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                Syndicate network
                            </div>
                            <div className="text-xs text-[color:var(--wf-text-muted)]">
                                Open any syndicate for sorted vendor offerings, rank-up checklists, and pledge impact.
                            </div>
                        </div>
                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-text-muted)]">
                            {activePledgeId
                                ? `Active pledge: ${findCanonNameById(activePledgeId)}`
                                : "No active Relay pledge"}
                        </span>
                    </div>

                    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                        <input
                            type="search"
                            aria-label="Search syndicates"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search syndicates, hubs, or vendors…"
                            className="min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] lg:max-w-sm"
                        />

                        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter syndicates by category">
                            {filterPills.map((pill) => (
                                <WorkspacePillButton
                                    key={pill}
                                    label={pill}
                                    active={effectiveGroupFilter === pill}
                                    onClick={() => setActiveGroupFilter(pill)}
                                    className="min-h-10 text-xs font-medium focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                />
                            ))}
                        </div>
                    </div>
                </div>
            </WorkspaceCommandBar>

            {groups.length === 0 ? (
                <WorkspaceEmptyState
                    title="No syndicates match your filter"
                    description="Clear your search query or switch back to All syndicates."
                    actionLabel="Reset syndicate filter"
                    onAction={() => {
                        setSearchQuery("");
                        setActiveGroupFilter("All");
                    }}
                />
            ) : (
                groups.map((group) => (
                    <section key={group.label} className="mb-6">
                        <h2 className="mb-3 px-1 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                            {group.label}
                        </h2>
                        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                            {group.items.map((canon) => (
                                <SyndicateCard
                                    key={canon.id}
                                    canon={canon}
                                    state={effectiveState(canon.id)}
                                    selected={selectedId === canon.id}
                                    dailyCap={dailyCapInfo.cap}
                                    onOpenTab={(tab) => {
                                        setInitialModalTab(tab);
                                        setSelectedId(canon.id);
                                    }}
                                    onPledge={(value) => setPledged(canon.id, value)}
                                    onUpdate={(patch) => {
                                        const next = { ...patch };
                                        if (canon.id === SY.NIGHTCAP && typeof patch.standing === "number") {
                                            next.rank = nightcapRankFromMushrooms(patch.standing);
                                        }
                                        upsertSyndicate({ id: canon.id, name: canon.name, ...next });
                                    }}
                                />
                            ))}
                        </div>
                    </section>
                ))
            )}

            {selectedCanon !== null ? (
                <Suspense fallback={null}>
                    <SyndicateDetailsModal
                        open={selectedCanon !== null}
                        onClose={() => setSelectedId(null)}
                        title={selectedCanon.name}
                        entry={getSyndicateVendorEntry(selectedCanon.id)}
                        canon={selectedCanon}
                        initialTab={initialModalTab}
                        playerRank={selectedState?.rank ?? 0}
                        playerStanding={selectedState?.standing}
                        standingKnown={selectedState ? selectedState.standingKnown !== false : true}
                        masteryRank={masteryRank}
                        pledgedIds={pledgedIds}
                        onSetPledged={setPledged}
                    />
                </Suspense>
            ) : null}
        </div>
    );
}
