import { Suspense, lazy, useEffect, useId, useMemo, useState } from "react";
import {
    formatStandingBalanceSource,
    getTrackedStanding,
    manualSyndicateRankPatch,
    parseStandingInput,
    spendableStandingRange,
    standingNeededBetweenRanks,
} from "../../domain/account/standingReconciliation";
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
import { CatalogThumb } from "../media/CatalogThumb";

const SyndicateDetailsModal = lazy(() => import("./SyndicateDetailsModal"));
import { CANONICAL_SYNDICATES, type CanonicalSyndicate } from "./syndicateData";
import {
    clamp,
    computeDailyStandingCap,
    findCanonNameById,
    formatRange,
    hasRanksForSyndicate,
    nightcapRankFromMushrooms,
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
    importedRank: number | undefined;
    selected: boolean;
    dailyCap: number;
    onOpenTab: (tab: ModalTab) => void;
    onPledge: (value: boolean) => void;
    onUpdate: (patch: Partial<SyndicateState>) => void;
}) {
    const { canon, state, importedRank, selected, dailyCap, onOpenTab, onPledge, onUpdate } = props;
    const minRank = canon.isFaction ? -2 : 0;
    const maxRank = canon.maxRank ?? 5;
    const rank = clamp(state?.rank ?? 0, minRank, maxRank);
    const hasRanks = hasRanksForSyndicate(canon);
    const isStandingModel = canon.model === "standing" || canon.model === "event-standing";
    const range = spendableStandingRange(canon.id, rank);
    const standing = getTrackedStanding(state);
    const remaining = range && standing !== undefined ? range.max - standing : undefined;
    const progress = range && standing !== undefined && range.max > range.min
        ? (standing - range.min) / (range.max - range.min) * 100 : undefined;
    const pledged = Boolean(state?.pledged);
    const standingInputHelp = useId();
    const [standingDraft, setStandingDraft] = useState<string | null>(null);
    const parsedDraft = standingDraft === null ? undefined : parseStandingInput(standingDraft, range ?? null);
    const invalidDraft = Boolean(standingDraft?.trim()) && parsedDraft === undefined;

    const standingToMax = isStandingModel && hasRanks && rank < maxRank
        ? standingNeededBetweenRanks(canon.id, rank, standing, maxRank) : undefined;
    const standingToNeutral = canon.isFaction && rank < 0
        ? standingNeededBetweenRanks(canon.id, rank, standing, 0) : undefined;

    function updateRank(nextRank: number) {
        setStandingDraft(null);
        onUpdate(manualSyndicateRankPatch(canon.id, state, nextRank));
    }

    function commitStanding() {
        if (standingDraft === null || invalidDraft) return;
        if (parsedDraft !== standing) {
            onUpdate(parsedDraft === undefined
                ? { standingKnown: false }
                : { standing: parsedDraft, standingSource: "manual" });
        }
        setStandingDraft(null);
    }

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
                        <CatalogThumb
                            catalogId={`syndicate:${canon.id}`}
                            entityKind="syndicate"
                            name={canon.name}
                            spoilerRevealed
                            size="lg"
                        />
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

                {hasRanks ? (
                    <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs text-[color:var(--wf-text-muted)]">
                            {state ? (
                                <>
                                    Rank <span className="font-mono font-semibold text-[color:var(--wf-text-strong)]">{rank}</span>
                                    {rank === importedRank ? " · Matches imported rank" : " · Tracked rank (unverified)"}
                                </>
                            ) : "Rank not recorded"}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <button
                                type="button"
                                aria-label={`Decrease ${canon.name} rank`}
                                className="min-h-11 min-w-11 sm:min-h-10 sm:min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-sm font-semibold text-[color:var(--wf-text)] enabled:hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] disabled:opacity-50"
                                disabled={rank === minRank}
                                onClick={() => updateRank(rank - 1)}
                            >
                                −
                            </button>
                            <button
                                type="button"
                                aria-label={`Increase ${canon.name} rank`}
                                className="min-h-11 min-w-11 sm:min-h-10 sm:min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-sm font-semibold text-[color:var(--wf-text)] enabled:hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] disabled:opacity-50"
                                disabled={rank === maxRank}
                                onClick={() => updateRank(rank + 1)}
                            >
                                +
                            </button>
                        </span>
                    </div>
                ) : null}

                {range ? (
                    <div className="mt-3">
                        <div className="mb-1 flex flex-wrap justify-between gap-1 text-[11px] text-[color:var(--wf-text-muted)]">
                            <span>{canon.id === SY.NIGHTCAP ? "Mushrooms analyzed" : "Standing balance"}</span>
                            <span className="tabular-nums">{standing?.toLocaleString() ?? "Unknown"}</span>
                        </div>
                        {progress !== undefined && standing !== undefined && (
                            <div
                                role="progressbar"
                                aria-label={`${canon.name} balance within its range`}
                                aria-valuenow={standing}
                                aria-valuemin={range.min}
                                aria-valuemax={range.max}
                                className="h-2 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]"
                            >
                                <div className="h-full rounded-full bg-[color:var(--wf-progress-fill)]" style={{ width: `${progress}%` }} />
                            </div>
                        )}
                        {standing !== undefined ? (
                            <p className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">{formatStandingBalanceSource(state?.standingSource)}</p>
                        ) : state?.rawStanding !== undefined ? (
                            <p className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">Imported coordinate {state.rawStanding.toLocaleString()} is not a confirmed balance for this rank.</p>
                        ) : null}
                        <input
                            aria-label={`${canon.name} ${canon.id === SY.NIGHTCAP ? "mushrooms analyzed" : "standing"}`}
                            aria-describedby={standingInputHelp}
                            aria-invalid={invalidDraft || undefined}
                            className="mt-2 min-h-10 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            type="text"
                            inputMode={range.min < 0 ? "text" : "numeric"}
                            value={standingDraft ?? standing ?? ""}
                            placeholder="Not recorded"
                            onChange={(event) => setStandingDraft(event.target.value)}
                            onBlur={commitStanding}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") event.currentTarget.blur();
                                if (event.key === "Escape") setStandingDraft(null);
                            }}
                        />
                        <p id={standingInputHelp} className={`mt-1 text-[11px] ${invalidDraft ? "text-[color:var(--wf-danger)]" : "text-[color:var(--wf-text-dim)]"}`}>
                            {invalidDraft ? "Enter a whole number from " : "Allowed balance: "}{formatRange(range.min, range.max)}.
                        </p>
                    </div>
                ) : null}

                <div className="mt-2.5 text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                    {isStandingModel && hasRanks ? (
                        rank < maxRank ? (
                            <>
                                <div>{remaining === undefined ? "Standing to next rank unknown" : `${remaining.toLocaleString()} standing remaining to Rank ${rank + 1}`}</div>
                                {standingToNeutral !== undefined && <div className="text-[color:var(--wf-warning)]">{standingToNeutral.toLocaleString()} standing plus sacrifices to return to Neutral.</div>}
                                {standingToMax !== undefined && rank + 1 < maxRank && (
                                    <div>Est. to Rank {maxRank}: {standingToMax.toLocaleString()} standing{dailyCap > 0 ? ` (~${Math.ceil(standingToMax / dailyCap)}d at cap)` : ""}</div>
                                )}
                            </>
                        ) : (
                            <span>Max rank{remaining !== undefined ? ` · ${remaining.toLocaleString()} room in cap` : ""}</span>
                        )
                    ) : canon.id === SY.CEPHALON_SIMARIS ? (
                        <span>
                            Rankless · {range?.max.toLocaleString()} standing capacity · {dailyCap.toLocaleString()}/day cap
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
    const importedRanks = useMemo(() => {
        const ranks = new Map<string, number>();
        for (const affiliation of affiliations ?? []) {
            if (affiliation.syndicateId && affiliation.rank !== undefined) ranks.set(affiliation.syndicateId, affiliation.rank);
        }
        return ranks;
    }, [affiliations]);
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
                                    importedRank={importedRanks.get(canon.id)}
                                    selected={selectedId === canon.id}
                                    dailyCap={dailyCapInfo.cap}
                                    onOpenTab={(tab) => {
                                        setInitialModalTab(tab);
                                        setSelectedId(canon.id);
                                    }}
                                    onPledge={(value) => setPledged(canon.id, value)}
                                    onUpdate={(patch) => {
                                        const rank = canon.id === SY.NIGHTCAP && patch.rank === undefined && patch.standing !== undefined
                                            ? nightcapRankFromMushrooms(patch.standing) : patch.rank;
                                        upsertSyndicate({ id: canon.id, name: canon.name, ...patch, rank });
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
                        playerRank={selectedState?.rank}
                        playerStanding={getTrackedStanding(selectedState)}
                        rankMatchesImport={selectedState !== undefined && selectedState.rank === importedRanks.get(selectedCanon.id)}
                        masteryRank={masteryRank}
                        pledgedIds={pledgedIds}
                        onSetPledged={setPledged}
                    />
                </Suspense>
            ) : null}
        </div>
    );
}
