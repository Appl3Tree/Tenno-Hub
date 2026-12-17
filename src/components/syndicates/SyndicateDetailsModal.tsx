// SyndicateDetailsModal — rank tracker and offerings browser.
// Extracted from SyndicateDetailsModal.tsx as part of Phase 5 file decomposition.

import { readProgressExtra, writeProgressExtra } from "../../store/progressExtras";
import { useEffect, useMemo, useState } from "react";
import type {
    SyndicateCostLine,
    SyndicateOffering,
    SyndicateRankUpRequirement,
    SyndicateVendorEntry
} from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import {
    offeringKey as _offeringKey,
    readOwnedMap,
    writeOwnedMap,
    type OwnedMap
} from "../../domain/syndicates/ownedOfferings";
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

type OwnedFilter = "all" | "owned" | "unowned";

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
function getOfferingCategory(name: string): "mod" | "sigil" | "misc" {
    if (/sigil/i.test(name)) return "sigil";
    if (/\([^(),\d]+\)$/.test(name)) return "mod";
    return "misc";
}

type VendorOfferingGroup = {
    id: string;
    name: string;
    offerings: SyndicateOffering[];
};

type VendorishEntry = SyndicateVendorEntry & {
    vendors?: VendorOfferingGroup[];
};

type OfferingWithVendor = SyndicateOffering & {
    vendorId: string;      // "zuud", "legs", etc. OR "main"
    vendorName: string;    // "Rude Zuud", etc. OR entry.name
};

function offeringRankRequired(o: { rankRequired?: number }): number {
    return typeof o.rankRequired === "number" ? o.rankRequired : 0;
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
                    ? "bg-slate-100 text-slate-900 border-slate-100"
                    : "bg-slate-950/30 text-slate-200 border-slate-700 hover:bg-slate-900"
            ].join(" ")}
            onClick={props.onClick}
        >
            {props.label}
        </button>
    );
}

function EmptyState(props: { title: string; body: string }) {
    return (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4">
            <div className="text-sm font-semibold text-slate-100">{props.title}</div>
            <div className="mt-1 text-xs text-slate-400">{props.body}</div>
        </div>
    );
}

function inputClass(): string {
    return "w-full rounded-xl border border-slate-700 bg-slate-950/30 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-500/40";
}

function selectClass(): string {
    return "w-full rounded-xl border border-slate-700 bg-slate-950/30 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-500/40";
}

function smallLabelClass(): string {
    return "text-[11px] text-slate-400";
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
                    className="self-start rounded-lg border border-slate-700 bg-slate-950/30 px-2.5 py-1 text-[11px] text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                    onClick={() => setShowCompleted((v) => !v)}
                >
                    {showCompleted
                        ? `Hide completed (${completedRanks.length})`
                        : `Show completed (${completedRanks.length})`}
                </button>
            )}
            {visibleRanks.length === 0 && pendingRanks.length === 0 && (
                <div className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4 text-sm text-slate-400">
                    All rank-up transitions completed.
                </div>
            )}
            {visibleRanks.map((toRank) => {
                const completed = toRank <= props.playerRank;
                const to = byRank.get(toRank);
                if (!to) return null;

                const fromRank = toRank - 1;
                const from = byRank.get(fromRank);

                const costs = Array.isArray((to as any).costs) ? ((to as any).costs as SyndicateCostLine[]) : [];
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
                                : "border-slate-800 bg-slate-950/30"
                        ].join(" ")}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <div className="text-sm font-semibold text-slate-100">
                                        Rank {fromRank} → Rank {toRank}
                                    </div>
                                    {completed && (
                                        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/30 px-2 py-0.5 text-[10px] text-emerald-400">
                                            Completed
                                        </span>
                                    )}
                                </div>

                                <div className="mt-1 text-[11px] text-slate-400">
                                    Checklist:{" "}
                                    <span className="font-mono text-slate-200">{checkedN}</span>/
                                    <span className="font-mono text-slate-200">{keys.length}</span>
                                </div>
                            </div>

                            <div className="shrink-0 text-right">
                                <div className="text-[11px] text-slate-400">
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
                                            className="rounded-lg border border-slate-700 bg-slate-950/30 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-900"
                                            onClick={() => props.onSetChecklistMany(keys, true)}
                                            title="Mark all costs for this transition as owned"
                                        >
                                            Mark all
                                        </button>
                                        <button
                                            className="rounded-lg border border-slate-700 bg-slate-950/30 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-900"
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
                            <div className="text-xs text-slate-400 mb-2">Rank Up Costs</div>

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
                                                                    : "border-slate-600 bg-slate-950/30 text-slate-400"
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
                                                            <div className="mt-0.5 text-[11px] opacity-80">
                                                                Click to toggle.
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
    onToggleOwned: () => void;
}) {
    const o = props.offering;
    const standingCost = countCostLineStanding(o.costs);

    return (
        <div className="px-4 py-3">
            <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex items-start gap-3">
                    <button
                        className={[
                            "mt-0.5 h-5 w-5 rounded border transition flex items-center justify-center",
                            props.owned
                                ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-200"
                                : "border-slate-700 bg-slate-950/30 text-slate-400 hover:bg-slate-900"
                        ].join(" ")}
                        onClick={props.onToggleOwned}
                        title={props.owned ? "Mark as unowned" : "Mark as owned"}
                        aria-label={props.owned ? "Owned" : "Unowned"}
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
                            <div className="text-sm font-semibold text-slate-100 break-words">{o.name}</div>

                            {o.vendorId !== "main" ? (
                                <span className="text-[11px] rounded-full border border-slate-700 bg-slate-950/30 px-2 py-0.5 text-slate-300">
                                    {o.vendorName}
                                </span>
                            ) : null}

                            {props.owned ? (
                                <span className="text-[11px] rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-emerald-200">
                                    Owned
                                </span>
                            ) : null}

                            {o.notes ? (
                                <span className="text-[11px] rounded-full border border-slate-700 bg-slate-950/30 px-2 py-0.5 text-slate-300">
                                    {o.notes}
                                </span>
                            ) : null}
                        </div>

                        <div className="mt-2 flex flex-wrap gap-2">
                            {o.costs.map((c, i) => (
                                <span key={i} className={chipClass()}>
                                    {formatCostLine(c)}
                                </span>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="shrink-0 text-right">
                    <div className="text-xs text-slate-400">
                        Rank <span className="font-mono text-slate-200">{o.rankRequired}</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                        Standing <span className="font-mono text-slate-200">{standingCost.toLocaleString()}</span>
                    </div>
                </div>
            </div>
        </div>
    );
}

function tipsBlock(entry: SyndicateVendorEntry | null) {
    if (!entry) return null;

    const tips = (entry as any)?.standingGainTips as Array<{ title: string; body: string; sources?: string[] }> | undefined;
    if (!Array.isArray(tips) || !tips.length) return null;

    return (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4">
            <div className="text-sm font-semibold text-slate-100">Optimal Standing Gain</div>
            <div className="mt-1 text-xs text-slate-400">
                Notes are rendered from your syndicate catalog (community/wiki-derived).
            </div>

            <div className="mt-3 flex flex-col gap-3">
                {tips.map((t, idx) => (
                    <div key={`tip-${idx}`} className="rounded-xl border border-slate-800 bg-slate-950/20 p-3">
                        <div className="text-xs font-semibold text-slate-200">{t.title}</div>
                        <div className="mt-1 text-xs text-slate-400 whitespace-pre-wrap">{t.body}</div>
                        {Array.isArray(t.sources) && t.sources.length ? (
                            <div className="mt-2 text-[11px] text-slate-500">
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

    // Owned toggle map (persisted per syndicate)
    const syndicateId = props.entry?.id ?? "";
    const [owned, setOwned] = useState<OwnedMap>({});

    // Rank-up checklist map (persisted per syndicate)
    const [rankChecklist, setRankChecklist] = useState<ChecklistMap>({});

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (props.open) setTab(props.initialTab);
    }, [props.open, props.initialTab]);

    // Reset controls when opening, applying any open-context props
    useEffect(() => {
        if (!props.open) return;
        /* eslint-disable react-hooks/set-state-in-effect */
        setQuery(props.initialQuery ?? "");
        setMaxRank(props.initialMaxRank !== undefined ? props.initialMaxRank : null);
        setOwnedFilter(props.initialOwnedFilter ?? "all");
        setSortKey(props.initialSortKey ?? "rankAsc");
        setSelectedVendorId(props.initialVendorId ?? "all");
        /* eslint-enable react-hooks/set-state-in-effect */
    }, [props.open, syndicateId]); // eslint-disable-line react-hooks/exhaustive-deps

    // ESC close
    useEffect(() => {
        if (!props.open) return;

        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") props.onClose();
        }

        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [props.open, props.onClose]);

    // Load owned map for this syndicate on open / id change
    useEffect(() => {
        if (!props.open) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setOwned(readOwnedMap(syndicateId));
    }, [props.open, syndicateId]);

    // Persist owned map whenever it changes
    useEffect(() => {
        if (!props.open) return;
        if (!syndicateId) return;
        writeOwnedMap(syndicateId, owned);
    }, [props.open, syndicateId, owned]);

    // Load rank-up checklist on open / id change
    useEffect(() => {
        if (!props.open) return;
        if (!syndicateId) {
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

    function toggleOwned(key: string) {
        setOwned((prev) => {
            const next = { ...prev };
            next[key] = !next[key];
            return next;
        });
    }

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
                vendorName: g.name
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

    const maxRankOptions = useMemo(() => {
        const ranks = new Set<number>();
        for (const o of offerings) ranks.add(offeringRankRequired(o));
        return [...ranks].sort((a, b) => a - b);
    }, [offerings]);

    // ---- Derived offerings view (filter + sort) ----
    const filteredOfferings = useMemo(() => {
        const rows = offerings ?? [];
        const q = query.trim().toLowerCase();

        const filtered = rows.filter((o) => {
            const isOwned = Boolean(owned[offeringKey(o)]);
            if (ownedFilter === "owned" && !isOwned) return false;
            if (ownedFilter === "unowned" && isOwned) return false;

            if (maxRank !== null && offeringRankRequired(o) > maxRank) return false;

            if (categoryFilter !== "all" && getOfferingCategory(o.name) !== categoryFilter) return false;

            if (!q) return true;
            const hay = `${o.name} ${o.notes ?? ""}`.toLowerCase();
            return hay.includes(q);
        });

        const sorted = [...filtered].sort((a, b) => {
            if (sortKey === "rankAsc") return offeringRankRequired(a) - offeringRankRequired(b) || a.name.localeCompare(b.name);
            if (sortKey === "rankDesc") return offeringRankRequired(b) - offeringRankRequired(a) || a.name.localeCompare(b.name);
            if (sortKey === "nameAsc") return a.name.localeCompare(b.name);
            if (sortKey === "nameDesc") return b.name.localeCompare(a.name);
            if (sortKey === "standingAsc")
                return countCostLineStanding(a.costs) - countCostLineStanding(b.costs) || a.name.localeCompare(b.name);
            if (sortKey === "standingDesc")
                return countCostLineStanding(b.costs) - countCostLineStanding(a.costs) || a.name.localeCompare(b.name);
            return 0;
        });

        return sorted;
    }, [offerings, query, ownedFilter, categoryFilter, maxRank, sortKey, owned]);

    const offerStats = useMemo(() => {
        const total = offerings.length;
        const shown = filteredOfferings.length;
        let ownedShown = 0;
        let unownedShown = 0;

        for (const o of filteredOfferings) {
            if (owned[offeringKey(o)]) ownedShown++;
            else unownedShown++;
        }

        return { total, shown, ownedShown, unownedShown };
    }, [offerings.length, filteredOfferings, owned]);

    const offerSumFiltered = useMemo(() => {
        return filteredOfferings.reduce((acc, o) => mergeCostSums(acc, sumCosts(o.costs)), sumCosts([]));
    }, [filteredOfferings]);

    const offerSumUnowned = useMemo(() => {
        return filteredOfferings.reduce((acc, o) => {
            if (owned[offeringKey(o)]) return acc;
            return mergeCostSums(acc, sumCosts(o.costs));
        }, sumCosts([]));
    }, [filteredOfferings, owned]);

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
            const costs = Array.isArray((to as any)?.costs) ? ((to as any).costs as SyndicateCostLine[]) : [];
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
                    className="w-full max-w-6xl rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl"
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800">
                        <div className="min-w-0">
                            <div className="text-lg font-semibold text-slate-100 truncate">{props.title}</div>
                            <div className="mt-1 text-xs text-slate-400">
                                {entry ? "Mark offerings as owned to track your collection and see what you still need." : "No data available for this syndicate yet."}
                            </div>
                        </div>

                        <button
                            className="rounded-lg border border-slate-700 bg-slate-950/30 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-900"
                            onClick={() => props.onClose()}
                        >
                            Close
                        </button>
                    </div>

                    {/* Tabs / toolbar */}
                    <div className="p-4 border-b border-slate-800">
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
                                    </select>
                                </div>

                                <div className="lg:col-span-2">
                                    <div className={smallLabelClass()}>Sort</div>
                                    <select className={selectClass()} value={sortKey} onChange={(e) => setSortKey(e.target.value as OfferSortKey)}>
                                        <option value="rankAsc">Rank ↑</option>
                                        <option value="rankDesc">Rank ↓</option>
                                        <option value="nameAsc">Name A→Z</option>
                                        <option value="nameDesc">Name Z→A</option>
                                        <option value="standingAsc">Standing ↑</option>
                                        <option value="standingDesc">Standing ↓</option>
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
                                                    <div className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4">
                                                        <div className="text-sm font-semibold text-slate-100">Ranks</div>
                                                        <div className="mt-2 text-xs text-slate-400 whitespace-pre-wrap">{entry.rankInfo}</div>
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
                                        <div className="rounded-2xl border border-slate-800 bg-slate-950/30 overflow-hidden">
                                            <div className="grid grid-cols-[1fr_auto] gap-2 px-4 py-3 border-b border-slate-800 text-xs text-slate-400">
                                                <div>Item</div>
                                                <div className="text-right">Rank / Cost</div>
                                            </div>

                                            <div className="divide-y divide-slate-800">
                                                {filteredOfferings.map((o) => (
                                                    <OfferingRow
                                                        key={offeringKey(o)}
                                                        offering={o}
                                                        owned={Boolean(owned[offeringKey(o)])}
                                                        onToggleOwned={() => toggleOwned(offeringKey(o))}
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
                            <div className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4">
                                <div className="text-sm font-semibold text-slate-100">Summary</div>

                                {tab === "offerings" ? (
                                    <>
                                        <div className="mt-2 text-xs text-slate-400">
                                            Showing <span className="font-mono text-slate-200">{offerStats.shown.toLocaleString()}</span> of{" "}
                                            <span className="font-mono text-slate-200">{offerStats.total.toLocaleString()}</span> offerings.
                                            {offerStats.shown ? (
                                                <>
                                                    {" "}
                                                    (<span className="font-mono text-slate-200">{offerStats.unownedShown.toLocaleString()}</span> unowned,{" "}
                                                    <span className="font-mono text-slate-200">{offerStats.ownedShown.toLocaleString()}</span> owned)
                                                </>
                                            ) : null}
                                        </div>

                                        <div className="mt-4">
                                            <div className="text-xs text-slate-400 mb-2">Total Cost (Filtered)</div>
                                            {renderCostSummaryBlocks(offerSumFiltered)}
                                        </div>

                                        <div className="mt-4">
                                            <div className="text-xs text-slate-400 mb-2">Total Cost (Filtered, Unowned Only)</div>
                                            {renderCostSummaryBlocks(offerSumUnowned)}
                                        </div>

                                        <div className="mt-4">
                                            <div className="text-xs text-slate-400 mb-2">Actions</div>
                                            <div className="flex flex-col gap-2">
                                                <button
                                                    className="rounded-xl border border-slate-700 bg-slate-950/30 px-3 py-2 text-xs text-slate-200 hover:bg-slate-900"
                                                    onClick={() => {
                                                        setOwnedFilter("unowned");
                                                        setSortKey("standingAsc");
                                                    }}
                                                    title="Switch to a shopping-focused view"
                                                >
                                                    Plan Purchases (Unowned + lowest standing first)
                                                </button>

                                                <button
                                                    className="rounded-xl border border-slate-700 bg-slate-950/30 px-3 py-2 text-xs text-slate-200 hover:bg-slate-900"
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

                                        <div className="mt-4 text-[11px] text-slate-500">
                                            Owned state is stored locally per syndicate (browser localStorage).
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="mt-3">
                                            <div className="text-xs text-slate-400 mb-2">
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

                                        {!rankUpIsComplete && (
                                            <div className="mt-3 text-[11px] text-slate-500">
                                                Costs decrease as you check off items in the list.
                                            </div>
                                        )}

                                        <div className="mt-3 text-[11px] text-slate-500">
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
