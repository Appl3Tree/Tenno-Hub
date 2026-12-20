import { readProgressExtra, writeProgressExtra } from "../../store/progressExtras";
// SyndicateDetailsModal — rank tracker and offerings browser.
// Extracted from SyndicateDetailsModal.tsx as part of Phase 5 file decomposition.

import { useEffect, useMemo, useState } from "react";
import type {
    SyndicateCostLine,
    SyndicateOffering,
    SyndicateRankUpRequirement,
    SyndicateVendorEntry
} from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import {
    offeringKey as _offeringKey,
} from "../../domain/syndicates/ownedOfferings";
import { getOfferingOwnership } from "../../domain/syndicates/offeringOwnership";
import { getOfferingRankGate, type OfferingRankGate } from "../../domain/syndicates/offeringRankGate";
import { useTrackerStore } from "../../store/store";
import {
    sumCosts,
    mergeCostSums,
    countCostLineStanding,
    renderCostSummaryBlocks,
    rankChecklistStorageKey,
    safeJsonParse,
    canUseLocalStorage,
    checklistKeyForCost,
    checklistRowClass,
    chipClass,
    formatCostLine,
} from "./syndicateModalUtils";

type ModalTab = "ranks" | "offerings";

// OwnedMap is imported from ownedOfferings
type ChecklistMap = Record<string, boolean>;

type OfferSortKey = "rankAsc" | "rankDesc" | "nameAsc" | "nameDesc" | "standingAsc" | "standingDesc";

type OwnedFilter = "all" | "owned" | "unowned" | "unknown" | "available" | "rankLocked" | "repeatable";

type CategoryFilter = "all" | "mod" | "sigil" | "misc";

/**
 * Infer the display category of a syndicate offering from its name.
 *
 * Mods:   Name ends with a parenthesised Warframe/weapon entity —
 *         e.g. "Chromatic Blade (Excalibur)", "Avenging Truth (Silva & Aegis)".
 *         Detection: closing paren is the last char AND the content contains
 *         no digits or commas (rules out "Relic Pack (3 x …)", decorations
 *         with sizes like "Zariman Bench (Straight, Long)", etc.)
 *
 * Sigils: Name contains the word "Sigil" (case-insensitive).
 *
 * Misc:   Everything else — specters, blueprints, weapons, decorations, etc.
 */
function getOfferingCategory(name: string, notes?: string): "mod" | "sigil" | "misc" {
    if (/sigil/i.test(name)) return "sigil";
    if (/augment/i.test(notes ?? "")) return "mod";
    if (/\([^(),\d]+\)$/.test(name)) return "mod";
    return "misc";
}

type VendorOfferingGroup = {
    id: string;
    name: string;
    rankRequired?: number;
    offerings: SyndicateOffering[];
};

type VendorishEntry = SyndicateVendorEntry & {
    vendors?: VendorOfferingGroup[];
};

type OfferingWithVendor = SyndicateOffering & {
    vendorRankRequired?: number;
    vendorId: string;      // "zuud", "legs", etc. OR "main"
    vendorName: string;    // "Rude Zuud", etc. OR entry.name
};

function offeringSortCost(o: SyndicateOffering): number | null {
    const standing = countCostLineStanding(o.costs);
    if (standing) return standing;

    const nightwaveCred = o.costs.find((cost) => cost.kind === "item" && cost.name === "Nightwave Cred");
    return nightwaveCred?.kind === "item" ? nightwaveCred.qty : null;
}

function compareOfferingCost(a: SyndicateOffering, b: SyndicateOffering, direction: 1 | -1): number {
    const aCost = offeringSortCost(a);
    const bCost = offeringSortCost(b);
    if (aCost === null && bCost !== null) return 1;
    if (bCost === null && aCost !== null) return -1;
    if (aCost === null || bCost === null) return a.name.localeCompare(b.name);
    return direction * (aCost - bCost) || a.name.localeCompare(b.name);
}

function offeringKey(o: OfferingWithVendor): string {
    return _offeringKey(o.vendorId, o.name);
}

function PillButton(props: { active: boolean; label: string; onClick: () => void }) {
    return (
        <button
            className={[
                "rounded-full border px-3 py-1 text-xs font-semibold transition",
                props.active
                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
            ].join(" ")}
            onClick={props.onClick}
        >
            {props.label}
        </button>
    );
}

function EmptyState(props: { title: string; body: string }) {
    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{props.title}</div>
            <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{props.body}</div>
        </div>
    );
}

function inputClass(): string {
    return "w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus:ring-2 focus:ring-[color:var(--wf-focus-ring)]";
}

function selectClass(): string {
    return "w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:outline-none focus:ring-2 focus:ring-[color:var(--wf-focus-ring)]";
}

function smallLabelClass(): string {
    return "text-[11px] text-[color:var(--wf-text-muted)]";
}

function RankUpTransitionsList(props: {
    rows: SyndicateRankUpRequirement[];
    checklist: ChecklistMap;
    onToggleChecklist: (key: string) => void;
    onSetChecklistMany: (keys: string[], value: boolean) => void;
    playerRank: number;
}) {
    const [showCompleted, setShowCompleted] = useState(false);

    const rows = props.rows ?? [];
    if (rows.length === 0) {
        return (
            <EmptyState
                title="Rank-up costs not yet added"
                body="Rank-up sacrifice data hasn't been filled in for this syndicate yet. Check back after a catalog update."
            />
        );
    }

    const byRank = new Map<number, SyndicateRankUpRequirement>();
    for (const r of rows) {
        if (r && typeof r.rank === "number") byRank.set(r.rank, r);
    }

    const ranks = [...byRank.keys()].sort((a, b) => a - b);

    if (ranks.length < 2) {
        const only = byRank.get(ranks[0])!;
        return (
            <EmptyState
                title="Rank-up data incomplete"
                body={`Only Rank ${only.rank} has been entered so far. Additional rank data is needed to display the full transition list.`}
            />
        );
    }

    // A transition "Rank N-1 → N" is completed when the player is already at rank N or above.
    const pendingRanks = ranks.slice(1).filter((toRank) => toRank > props.playerRank);
    const completedRanks = ranks.slice(1).filter((toRank) => toRank <= props.playerRank);
    const visibleRanks = showCompleted ? ranks.slice(1) : pendingRanks;

    return (
        <div className="flex flex-col gap-3">
            {completedRanks.length > 0 && (
                <button
                    className="self-start rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text)]"
                    onClick={() => setShowCompleted((v) => !v)}
                >
                    {showCompleted
                        ? `Hide completed (${completedRanks.length})`
                        : `Show completed (${completedRanks.length})`}
                </button>
            )}
            {visibleRanks.length === 0 && pendingRanks.length === 0 && (
                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-sm text-[color:var(--wf-text-muted)]">
                    All rank-up transitions completed.
                </div>
            )}
            {visibleRanks.map((toRank) => {
                const completed = toRank <= props.playerRank;
                const to = byRank.get(toRank);
                if (!to) return null;

                const fromRank = toRank - 1;
                const from = byRank.get(fromRank);

                const costs = Array.isArray(to.costs) ? to.costs : [];
                const hasAnyCost = costs.length > 0;

                const keys = costs.map((c) => checklistKeyForCost(toRank, c));
                const checkedN = keys.reduce((acc, k) => acc + (props.checklist[k] ? 1 : 0), 0);

                return (
                    <div
                        key={`transition-${fromRank}-${toRank}`}
                        className={[
                            "rounded-2xl border p-4",
                            completed
                                ? "border-emerald-900/40 bg-emerald-950/10 opacity-60"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"
                        ].join(" ")}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                        Rank {fromRank} → Rank {toRank}
                                    </div>
                                    {completed && (
                                        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/30 px-2 py-0.5 text-[10px] text-emerald-400">
                                            Completed
                                        </span>
                                    )}
                                </div>

                                <div className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">
                                    Checklist:{" "}
                                    <span className="font-mono text-[color:var(--wf-text)]">{checkedN}</span>/
                                    <span className="font-mono text-[color:var(--wf-text)]">{keys.length}</span>
                                </div>
                            </div>

                            <div className="shrink-0 text-right">
                                <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                    {hasAnyCost ? (
                                        <span>
                                            {countCostLineStanding(costs).toLocaleString()} Standing
                                        </span>
                                    ) : (
                                        <span className="text-amber-300/90">Not populated</span>
                                    )}
                                </div>

                                {keys.length ? (
                                    <div className="mt-2 flex items-center justify-end gap-2">
                                        <button
                                            className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-[11px] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                            onClick={() => props.onSetChecklistMany(keys, true)}
                                            title="Mark all costs for this transition as owned"
                                        >
                                            Mark all
                                        </button>
                                        <button
                                            className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-[11px] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                            onClick={() => props.onSetChecklistMany(keys, false)}
                                            title="Clear all checkmarks for this transition"
                                        >
                                            Clear
                                        </button>
                                    </div>
                                ) : null}
                            </div>
                        </div>

                        {!from ? (
                            <div className="mt-2 text-xs text-amber-300/90">
                                Note: Rank {fromRank} data is incomplete — costs shown here are what was recorded for Rank {toRank}.
                            </div>
                        ) : null}

                        <div className="mt-3">
                            <div className="text-xs text-[color:var(--wf-text-muted)] mb-2">Rank Up Costs</div>

                            {hasAnyCost ? (
                                <div className="flex flex-col gap-2">
                                    {costs.map((c: SyndicateCostLine, i: number) => {
                                        const k = checklistKeyForCost(toRank, c);
                                        const checked = Boolean(props.checklist[k]);

                                        return (
                                            <button
                                                key={`${k}::${i}`}
                                                className={[
                                                    "w-full rounded-xl border px-3 py-2 text-left transition",
                                                    checklistRowClass(checked)
                                                ].join(" ")}
                                                onClick={() => props.onToggleChecklist(k)}
                                                title={checked ? "Marked owned" : "Click to mark owned"}
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0 flex items-start gap-3">
                                                        <div
                                                            className={[
                                                                "mt-0.5 h-5 w-5 rounded border flex items-center justify-center",
                                                                checked
                                                                    ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-200"
                                                                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                                                            ].join(" ")}
                                                            aria-label={checked ? "Owned" : "Unowned"}
                                                        >
                                                            {checked ? (
                                                                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                                    <path
                                                                        d="M20 6L9 17l-5-5"
                                                                        stroke="currentColor"
                                                                        strokeWidth="2"
                                                                        strokeLinecap="round"
                                                                        strokeLinejoin="round"
                                                                    />
                                                                </svg>
                                                            ) : null}
                                                        </div>

                                                        <div className="min-w-0">
                                                            <div className="text-xs font-semibold text-inherit break-words">
                                                                {formatCostLine(c)}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="shrink-0 text-[11px] opacity-80">
                                                        {checked ? "Owned" : "Missing"}
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="text-xs text-amber-300/90">
                                    Costs not yet recorded for this rank-up. Check the Warframe wiki for current requirements.
                                </div>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function OfferingRow(props: {
    offering: OfferingWithVendor;
    owned: boolean;
    onToggleOwned?: () => void;
    status: "owned" | "missing" | "unknown";
    quantity?: number;
    wallet?: "credits";
    rankProgress?: { required: number; highestKnown?: number; unknownCopies: number };
    previousAcquisition: boolean;
    manual: boolean;
    rankGate: OfferingRankGate;
}) {
    const o = props.offering;
    const standingCost = countCostLineStanding(o.costs);

    return (
        <div className="px-4 py-3">
            <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex items-start gap-3">
                    <button
                        disabled={!props.onToggleOwned}
                        className={[
                            "mt-0.5 h-5 w-5 rounded border transition flex items-center justify-center",
                            props.owned
                                ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-200"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"
                        ].join(" ")}
                        onClick={props.onToggleOwned}
                        title={props.onToggleOwned ? "Set manual ownership" : "Update this item in Inventory"}
                        aria-label={props.status}
                    >
                        {props.owned ? (
                            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path
                                    d="M20 6L9 17l-5-5"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                            </svg>
                        ) : null}
                    </button>

                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)] break-words">{o.name}</div>

                            {o.vendorId !== "main" ? (
                                <span className="text-[11px] rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text)]">
                                    {o.vendorName}
                                </span>
                            ) : null}

                            {props.owned ? (
                                <span className="text-[11px] rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-emerald-200">
                                    Owned
                                </span>
                            ) : null}
                            {props.status === "unknown" && !props.wallet && <span className="text-xs text-[color:var(--wf-text-muted)]">Unknown</span>}
                            {props.quantity !== undefined && <span className="text-xs text-[color:var(--wf-text-muted)]">{props.wallet ? "Credits balance" : "Quantity"} {props.quantity}</span>}
                            {props.rankProgress && <span className="text-xs text-[color:var(--wf-text-muted)]">
                                Rank {props.rankProgress.highestKnown ?? "unknown"} / {props.rankProgress.required} required
                            </span>}
                            {props.manual && <span className="text-xs text-[color:var(--wf-text-muted)]">Manual</span>}
                            {props.previousAcquisition && <span className="text-xs text-[color:var(--wf-text-muted)]">Previously marked acquired</span>}

                            {o.notes ? (
                                <span className="text-[11px] rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text)]">
                                    {o.notes}
                                </span>
                            ) : null}

                        </div>

                        <div className="mt-2 flex flex-wrap gap-2">
                            {o.costs.length ? o.costs.map((c, i) => (
                                <span key={i} className={chipClass()}>
                                    {formatCostLine(c)}
                                </span>
                            )) : <span className={chipClass()}>Price not listed</span>}
                        </div>
                    </div>
                </div>

                <div className="shrink-0 text-right">
                    <div className="text-xs text-[color:var(--wf-text-muted)]">
                        {props.rankGate.kind === "rank" ? (
                            <>Rank <span className="font-mono text-[color:var(--wf-text)]">{props.rankGate.rank}</span></>
                        ) : props.rankGate.kind === "none" ? (
                            <>Rank <span className="font-mono text-[color:var(--wf-text)]">none</span></>
                        ) : (
                            <span>Rank unverified</span>
                        )}
                    </div>
                    {o.vendorRankRequired !== undefined && <div className="text-xs text-[color:var(--wf-text-muted)]">
                        Vendor requires rank {o.vendorRankRequired}
                    </div>}
                    {standingCost > 0 ? (
                        <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                            Standing <span className="font-mono text-[color:var(--wf-text)]">{standingCost.toLocaleString()}</span>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}

function tipsBlock(entry: SyndicateVendorEntry | null) {
    if (!entry) return null;

    const tips = (entry as SyndicateVendorEntry & {
        standingGainTips?: Array<{ title: string; body: string; sources?: string[] }>
    }).standingGainTips;
    if (!Array.isArray(tips) || !tips.length) return null;

    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Optimal Standing Gain</div>
            <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                Notes are rendered from your syndicate catalog (community/wiki-derived).
            </div>

            <div className="mt-3 flex flex-col gap-3">
                {tips.map((t, idx) => (
                    <div key={`tip-${idx}`} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-xs font-semibold text-[color:var(--wf-text)]">{t.title}</div>
                        <div className="mt-1 text-xs text-[color:var(--wf-text-muted)] whitespace-pre-wrap">{t.body}</div>
                        {Array.isArray(t.sources) && t.sources.length ? (
                            <div className="mt-2 text-[11px] text-[color:var(--wf-text-dim)]">
                                Sources: {t.sources.join(" | ")}
                            </div>
                        ) : null}
                    </div>
                ))}
            </div>
        </div>
    );
}

export default function SyndicateDetailsModal(props: {
    open: boolean;
    onClose: () => void;

    title: string;
    entry: SyndicateVendorEntry | null;

    initialTab: ModalTab;

    // Open-context props: pre-configure the offerings view when opened from a specific context
    initialOwnedFilter?: OwnedFilter;
    initialSortKey?: OfferSortKey;
    initialQuery?: string;
    initialMaxRank?: number | null;
    initialVendorId?: string;

    /** Player's current rank — used to hide already-completed rank-up transitions. */
    playerRank?: number;
}) {
    const [tab, setTab] = useState<ModalTab>(props.initialTab);

    // Offerings controls
    const [query, setQuery] = useState<string>("");
    const [maxRank, setMaxRank] = useState<number | null>(null);
    const [ownedFilter, setOwnedFilter] = useState<OwnedFilter>("all");
    const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
    const [sortKey, setSortKey] = useState<OfferSortKey>("rankAsc");
    const [selectedVendorId, setSelectedVendorId] = useState<string>("all");

    const { open, onClose } = props;
    const syndicateId = props.entry?.id ?? "";
    const inventory = useTrackerStore(s => s.state.inventory);
    const evidence = useTrackerStore(s => s.state.vendorAcquisitionEvidence);
    const setVendorEvidence = useTrackerStore(s => s.setVendorEvidence);

    // Rank-up checklist map (persisted per syndicate)
    const [rankChecklist, setRankChecklist] = useState<ChecklistMap>({});

    useEffect(() => {
        if (props.open) {
            // Apply the requested tab when the modal context changes.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setTab(props.initialTab);
        }
    }, [props.open, props.initialTab]);

    // Reset controls when opening, applying any open-context props
    useEffect(() => {
        if (!props.open) return;
        // Hydrate controls from the modal context.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setQuery(props.initialQuery ?? "");
        setMaxRank(props.initialMaxRank !== undefined ? props.initialMaxRank : null);
        setOwnedFilter(props.initialOwnedFilter ?? "all");
        setSortKey(props.initialSortKey ?? "rankAsc");
        setSelectedVendorId(props.initialVendorId ?? "all");
    }, [props.open, props.initialQuery, props.initialMaxRank, props.initialOwnedFilter,
        props.initialSortKey, props.initialVendorId, syndicateId]);

    // ESC close
    useEffect(() => {
        if (!open) return;

        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }

        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [open, onClose]);

    // Load rank-up checklist on open / id change
    useEffect(() => {
        if (!props.open) return;
        if (!syndicateId) {
            // No syndicate means no persisted checklist to display.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setRankChecklist({});
            return;
        }
        if (!canUseLocalStorage()) {
            setRankChecklist({});
            return;
        }

        try {
            const raw = readProgressExtra(rankChecklistStorageKey(syndicateId));
            setRankChecklist(safeJsonParse<ChecklistMap>(raw, {}));
        } catch {
            setRankChecklist({});
        }
    }, [props.open, syndicateId]);

    // Persist rank-up checklist
    useEffect(() => {
        if (!props.open) return;
        if (!syndicateId) return;
        if (!canUseLocalStorage()) return;

        try {
            writeProgressExtra(rankChecklistStorageKey(syndicateId), JSON.stringify(rankChecklist));
        } catch {
            // ignore
        }
    }, [props.open, syndicateId, rankChecklist]);

    function toggleRankChecklist(key: string) {
        setRankChecklist((prev) => {
            const next = { ...prev };
            next[key] = !next[key];
            return next;
        });
    }

    function setRankChecklistMany(keys: string[], value: boolean) {
        setRankChecklist((prev) => {
            const next = { ...prev };
            for (const k of keys) next[k] = value;
            return next;
        });
    }

    const entry = props.entry;
    const rankUps = useMemo(() => entry?.rankUps ?? [], [entry]);

    const { vendorGroups, offerings } = useMemo(() => {
        const e = entry as VendorishEntry | null;

        const groups: VendorOfferingGroup[] = Array.isArray(e?.vendors) ? e!.vendors! : [];
        const hasGroups = groups.length > 0;

        if (!hasGroups) {
            const base: OfferingWithVendor[] = (e?.offerings ?? []).map((o) => ({
                ...o,
                vendorId: "main",
                vendorName: e?.name ?? "Vendor"
            }));
            return { vendorGroups: [] as VendorOfferingGroup[], offerings: base };
        }

        const all: OfferingWithVendor[] = groups.flatMap((g) =>
            (g.offerings ?? []).map((o) => ({
                ...o,
                vendorId: g.id,
                vendorName: g.name,
                vendorRankRequired: g.rankRequired
            }))
        );

        if (selectedVendorId === "all") {
            return { vendorGroups: groups, offerings: all };
        }

        return {
            vendorGroups: groups,
            offerings: all.filter((o) => o.vendorId === selectedVendorId)
        };
    }, [entry, selectedVendorId]);

    function offeringRankRequired(o: OfferingWithVendor): number {
        const gate = getOfferingRankGate(o, o.vendorId, syndicateId, o.vendorRankRequired);
        return gate.kind === "rank" ? gate.rank : gate.kind === "none" ? 0 : Number.POSITIVE_INFINITY;
    }

    const maxRankOptions = useMemo(() => {
        const ranks = new Set<number>();
        for (const o of offerings) {
            const rank = offeringRankRequired(o);
            if (Number.isFinite(rank)) ranks.add(rank);
        }
        return [...ranks].sort((a, b) => a - b);
        // The helper depends on the selected syndicate.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [offerings, syndicateId]);

    const ownership = useMemo(() => Object.fromEntries(offerings.map(o =>
        [offeringKey(o), getOfferingOwnership(o, o.vendorId, syndicateId, inventory, evidence)]
    )), [offerings, syndicateId, inventory, evidence]);
    const owned = useMemo(() => Object.fromEntries(Object.entries(ownership).map(([key, value]) =>
        [key, value.status === "owned"]
    )), [ownership]);

    // ---- Derived offerings view (filter + sort) ----
    const filteredOfferings = useMemo(() => {
        const rows = offerings ?? [];
        const q = query.trim().toLowerCase();

        const filtered = rows.filter((o) => {
            const isOwned = Boolean(owned[offeringKey(o)]);
            if (ownedFilter === "owned" && !isOwned) return false;
            const info = ownership[offeringKey(o)];
            if (ownedFilter === "unowned" && info.status !== "missing") return false;
            if (ownedFilter === "unknown" && info.status !== "unknown") return false;
            if (ownedFilter === "repeatable" && !info.repeatable) return false;
            if (ownedFilter === "available") {
                const gate = getOfferingRankGate(o, o.vendorId, syndicateId, o.vendorRankRequired);
                if (gate.kind !== "none" && (props.playerRank == null || offeringRankRequired(o) > props.playerRank)) return false;
            }
            if (ownedFilter === "rankLocked" &&
                (!Number.isFinite(offeringRankRequired(o)) || props.playerRank == null || offeringRankRequired(o) <= props.playerRank)) return false;

            if (maxRank !== null && offeringRankRequired(o) > maxRank) return false;

            if (categoryFilter !== "all" && getOfferingCategory(o.name, o.notes) !== categoryFilter) return false;
            if (!q) return true;
            const costText = o.costs.map(formatCostLine).join(" ");
            const hay = `${o.name} ${o.notes ?? ""} ${costText}`.toLowerCase();
            return hay.includes(q);
        });

        const sorted = [...filtered].sort((a, b) => {
            if (sortKey === "rankAsc") return offeringRankRequired(a) - offeringRankRequired(b) || a.name.localeCompare(b.name);
            if (sortKey === "rankDesc") return offeringRankRequired(b) - offeringRankRequired(a) || a.name.localeCompare(b.name);
            if (sortKey === "nameAsc") return a.name.localeCompare(b.name);
            if (sortKey === "nameDesc") return b.name.localeCompare(a.name);
            if (sortKey === "standingAsc") return compareOfferingCost(a, b, 1);
            if (sortKey === "standingDesc") return compareOfferingCost(a, b, -1);
            return 0;
        });

        return sorted;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [offerings, query, ownedFilter, categoryFilter, maxRank, sortKey, owned, ownership, props.playerRank, syndicateId]);

    const offerStats = useMemo(() => {
        const total = offerings.length;
        const shown = filteredOfferings.length;
        let ownedShown = 0;
        let unownedShown = 0;
        let unknownShown = 0;

        for (const o of filteredOfferings) {
            const status = ownership[offeringKey(o)]?.status;
            if (status === "owned") ownedShown++;
            else if (status === "missing") unownedShown++;
            else unknownShown++;
        }

        return { total, shown, ownedShown, unownedShown, unknownShown };
    }, [offerings.length, filteredOfferings, ownership]);

    const offerSumFiltered = useMemo(() => {
        return filteredOfferings.reduce((acc, o) => mergeCostSums(acc, sumCosts(o.costs)), sumCosts([]));
    }, [filteredOfferings]);

    const offerSumUnowned = useMemo(() => {
        return filteredOfferings.reduce((acc, o) => {
            if (ownership[offeringKey(o)]?.status !== "missing") return acc;
            return mergeCostSums(acc, sumCosts(o.costs));
        }, sumCosts([]));
    }, [filteredOfferings, ownership]);

    const { rankUpSum, rankUpIsComplete } = useMemo(() => {
        if (!rankUps.length) return { rankUpSum: sumCosts([]), rankUpIsComplete: false };

        const byRank = new Map<number, SyndicateRankUpRequirement>();
        for (const r of rankUps) {
            if (r && typeof r.rank === "number") byRank.set(r.rank, r);
        }

        const ranks = [...byRank.keys()].sort((a, b) => a - b);
        if (ranks.length < 2) return { rankUpSum: sumCosts([]), rankUpIsComplete: false };

        const currentRank = props.playerRank ?? 0;
        const maxRank = ranks[ranks.length - 1];
        const pendingRanks = ranks.slice(1).filter((toRank) => toRank > currentRank);

        if (pendingRanks.length === 0) {
            return { rankUpSum: sumCosts([]), rankUpIsComplete: true };
        }

        // Sum only unchecked costs in pending transitions
        const sum = pendingRanks.reduce((acc, toRank) => {
            const to = byRank.get(toRank);
            const costs = Array.isArray(to?.costs) ? to.costs : [];
            const unchecked = costs.filter((c) => !rankChecklist[checklistKeyForCost(toRank, c)]);
            return mergeCostSums(acc, sumCosts(unchecked));
        }, sumCosts([]));

        return { rankUpSum: sum, rankUpIsComplete: currentRank >= maxRank };
    }, [rankUps, props.playerRank, rankChecklist]);

    if (!props.open) return null;

    return (
        <div className="fixed inset-0 z-50">
            <div className="absolute inset-0 bg-black/60" onMouseDown={() => props.onClose()} />

            <div className="absolute inset-0 flex items-start justify-center p-4 sm:p-6">
                <div
                    className="w-full max-w-6xl rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)]"
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3 p-4 border-b border-[color:var(--wf-border-subtle)]">
                        <div className="min-w-0">
                            <div className="text-lg font-semibold text-[color:var(--wf-text-strong)] truncate">{props.title}</div>
                            <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                {entry ? "Ownership follows your inventory. Unmatched offerings can be tracked manually." : "No data available for this syndicate yet."}
                            </div>
                        </div>

                        <button
                            className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                            onClick={() => props.onClose()}
                        >
                            Close
                        </button>
                    </div>

                    {/* Tabs / toolbar */}
                    <div className="p-4 border-b border-[color:var(--wf-border-subtle)]">
                        <div className="flex flex-wrap items-center gap-2">
                            <PillButton active={tab === "ranks"} label="Ranks" onClick={() => setTab("ranks")} />
                            <PillButton active={tab === "offerings"} label="Offerings" onClick={() => setTab("offerings")} />
                        </div>

                        {tab === "offerings" ? (
                            <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-3">
                                <div className="lg:col-span-5">
                                    <div className={smallLabelClass()}>Search</div>
                                    <input
                                        className={inputClass()}
                                        value={query}
                                        onChange={(e) => setQuery(e.target.value)}
                                        placeholder="Name or notes..."
                                    />
                                </div>

                                {vendorGroups.length ? (
                                    <div className="lg:col-span-3">
                                        <div className={smallLabelClass()}>Vendor</div>
                                        <select
                                            className={selectClass()}
                                            value={selectedVendorId}
                                            onChange={(e) => setSelectedVendorId(e.target.value)}
                                        >
                                            <option key="vendor_all" value="all">All vendors</option>
                                            {vendorGroups.map((v) => (
                                                <option key={`vendor_${v.id}`} value={v.id}>
                                                    {v.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                ) : null}

                                <div className="lg:col-span-3">
                                    <div className={smallLabelClass()}>Max Rank</div>
                                    <select
                                        className={selectClass()}
                                        value={maxRank === null ? "all" : String(maxRank)}
                                        onChange={(e) => {
                                            const v = e.target.value;
                                            setMaxRank(v === "all" ? null : Number(v));
                                        }}
                                    >
                                        <option key="all" value="all">All ranks</option>
                                        {maxRankOptions.map((r) => (
                                            <option key={`rank_lte_${r}`} value={String(r)}>
                                                Rank ≤ {r}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="lg:col-span-2">
                                    <div className={smallLabelClass()}>Category</div>
                                    <select className={selectClass()} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}>
                                        <option value="all">All</option>
                                        <option value="mod">Mods</option>
                                        <option value="sigil">Sigils</option>
                                        <option value="misc">Miscellaneous</option>
                                    </select>
                                </div>

                                <div className="lg:col-span-2">
                                    <div className={smallLabelClass()}>Owned</div>
                                    <select className={selectClass()} value={ownedFilter} onChange={(e) => setOwnedFilter(e.target.value as OwnedFilter)}>
                                        <option value="all">All</option>
                                        <option value="unowned">Unowned only</option>
                                        <option value="owned">Owned only</option>
                                        <option value="unknown">Unknown ownership</option>
                                        <option value="available">Rank eligible</option>
                                        <option value="rankLocked">Rank locked</option>
                                        <option value="repeatable">Repeatable</option>
                                    </select>
                                </div>

                                <div className="lg:col-span-2">
                                    <div className={smallLabelClass()}>Sort</div>
                                    <select className={selectClass()} value={sortKey} onChange={(e) => setSortKey(e.target.value as OfferSortKey)}>
                                        <option value="rankAsc">Rank ↑</option>
                                        <option value="rankDesc">Rank ↓</option>
                                        <option value="nameAsc">Name A→Z</option>
                                        <option value="nameDesc">Name Z→A</option>
                                        <option value="standingAsc">Cost ↑</option>
                                        <option value="standingDesc">Cost ↓</option>
                                    </select>
                                </div>

                            </div>
                        ) : null}
                    </div>

                    {/* Content + summary */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
                        <div className="lg:col-span-8">
                            <div className="max-h-[70vh] overflow-auto pr-1">
                                {tab === "ranks" ? (
                                    entry ? (
                                        <>
                                            {tipsBlock(entry)}
                                            <div className={tipsBlock(entry) ? "mt-3" : ""}>
                                                {rankUps.length ? (
                                                    <RankUpTransitionsList
                                                        rows={rankUps}
                                                        checklist={rankChecklist}
                                                        onToggleChecklist={toggleRankChecklist}
                                                        onSetChecklistMany={setRankChecklistMany}
                                                        playerRank={props.playerRank ?? 0}
                                                    />
                                                ) : entry.rankInfo ? (
                                                    <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                                                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Ranks</div>
                                                        <div className="mt-2 text-xs text-[color:var(--wf-text-muted)] whitespace-pre-wrap">{entry.rankInfo}</div>
                                                    </div>
                                                ) : (
                                                    <EmptyState
                                                        title="No rank-up sacrifices"
                                                        body="This syndicate has no rank-up sacrifice requirements, or they haven't been recorded yet."
                                                    />
                                                )}
                                            </div>
                                        </>
                                    ) : (
                                        <EmptyState title="No data yet" body="Rank and offering data for this syndicate hasn't been added yet." />
                                    )
                                ) : entry ? (
                                    offerings.length ? (
                                        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] overflow-hidden">
                                            <div className="grid grid-cols-[1fr_auto] gap-2 px-4 py-3 border-b border-[color:var(--wf-border-subtle)] text-xs text-[color:var(--wf-text-muted)]">
                                                <div>Item</div>
                                                <div className="text-right">Unlock rank / Price</div>
                                            </div>

                                            <div className="divide-y divide-[color:var(--wf-border-subtle)]">
                                                {filteredOfferings.map((o) => (
                                                    <OfferingRow
                                                        key={offeringKey(o)}
                                                        offering={o}
                                                        owned={Boolean(owned[offeringKey(o)])}
                                                        status={ownership[offeringKey(o)].status}
                                                        quantity={ownership[offeringKey(o)].quantity}
                                                        wallet={ownership[offeringKey(o)].wallet}
                                                        rankProgress={ownership[offeringKey(o)].rankProgress}
                                                        manual={ownership[offeringKey(o)].manual}
                                                        rankGate={getOfferingRankGate(o, o.vendorId, syndicateId, o.vendorRankRequired)}
                                                        previousAcquisition={ownership[offeringKey(o)].previousAcquisition}
                                                        onToggleOwned={ownership[offeringKey(o)].catalogId || ownership[offeringKey(o)].wallet ? undefined : () =>
                                                            setVendorEvidence("manual::" + syndicateId + "::" + offeringKey(o), !owned[offeringKey(o)])}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <EmptyState
                                            title="No offerings recorded yet"
                                            body="Vendor offerings for this syndicate haven't been added yet. Check back after a catalog update."
                                        />
                                    )
                                ) : (
                                    <EmptyState title="No data yet" body="Offering data for this syndicate hasn't been added yet." />
                                )}
                            </div>
                        </div>

                        <div className="lg:col-span-4">
                            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                                <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Summary</div>

                                {tab === "offerings" ? (
                                    <>
                                        <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                                            Showing <span className="font-mono text-[color:var(--wf-text)]">{offerStats.shown.toLocaleString()}</span> of{" "}
                                            <span className="font-mono text-[color:var(--wf-text)]">{offerStats.total.toLocaleString()}</span> offerings.
                                            {offerStats.shown ? (
                                                <>
                                                    {" "}
                                                    (<span className="font-mono text-[color:var(--wf-text)]">{offerStats.unownedShown.toLocaleString()}</span> unowned,{" "}
                                                    <span className="font-mono text-[color:var(--wf-text)]">{offerStats.ownedShown.toLocaleString()}</span> owned, {" "}
                                                    <span className="font-mono text-[color:var(--wf-text)]">{offerStats.unknownShown.toLocaleString()}</span> unknown)
                                                </>
                                            ) : null}
                                        </div>

                                        <div className="mt-4">
                                            <div className="text-xs text-[color:var(--wf-text-muted)] mb-2">Total Cost (Filtered)</div>
                                            {renderCostSummaryBlocks(offerSumFiltered)}
                                        </div>

                                        <div className="mt-4">
                                            <div className="text-xs text-[color:var(--wf-text-muted)] mb-2">Total Cost (Filtered, Unowned Only)</div>
                                            {renderCostSummaryBlocks(offerSumUnowned)}
                                        </div>

                                        <div className="mt-4">
                                            <div className="text-xs text-[color:var(--wf-text-muted)] mb-2">Actions</div>
                                            <div className="flex flex-col gap-2">
                                                <button
                                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                                    onClick={() => {
                                                        setOwnedFilter("unowned");
                                                        setSortKey("standingAsc");
                                                    }}
                                                    title="Switch to a shopping-focused view"
                                                >
                                                    Plan Purchases (Unowned + lowest cost first)
                                                </button>

                                                <button
                                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                                    onClick={() => {
                                                        setQuery("");
                                                        setMaxRank(null);
                                                        setOwnedFilter("all");
                                                        setSortKey("rankAsc");
                                                    }}
                                                    title="Reset filters and sorting"
                                                >
                                                    Reset View
                                                </button>
                                            </div>
                                        </div>

                                        <div className="mt-4 text-[11px] text-[color:var(--wf-text-dim)]">
                                            Matched offerings use inventory ownership. Unmatched offerings can be tracked manually.
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="mt-3">
                                            <div className="text-xs text-[color:var(--wf-text-muted)] mb-2">
                                                {`Remaining Cost (Rank ${props.playerRank ?? 0} → Max)`}
                                            </div>
                                            {rankUpIsComplete ? (
                                                <div className="rounded-xl border border-emerald-900/40 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-400">
                                                    All rank-ups complete ✓
                                                </div>
                                            ) : (
                                                renderCostSummaryBlocks(rankUpSum)
                                            )}
                                        </div>


                                        <div className="mt-3 text-[11px] text-[color:var(--wf-text-dim)]">
                                            Checklist state is stored locally per syndicate.
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
