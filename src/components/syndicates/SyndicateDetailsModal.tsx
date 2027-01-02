import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getCatalogIdentityIds } from "../../domain/catalog/catalogIdentity";
import { getLoadedInventoryMeta, loadInventoryMeta } from "../../domain/catalog/inventoryMetaLoader";
import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import type {
    SyndicateCostLine,
    SyndicateOffering,
    SyndicateRankUpRequirement,
    SyndicateVendorEntry,
} from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import { standingNeededBetweenRanks } from "../../domain/account/standingReconciliation";
import {
    computePlatPer10kStanding,
    formatMarketPriceTooltip,
    formatPlatPrice,
    lookupMarketPrice,
    useMarketPrices,
} from "../../lib/warframeMarket";
import { getGoalCatalogKindForCatalogId } from "../../domain/goals/catalogGoals";
import { SY } from "../../domain/ids/syndicateIds";
import { openSearchDetailFromWorkspace } from "../../domain/search/searchDetailNavigation";
import { getOfferingOwnership, type OfferingOwnership } from "../../domain/syndicates/offeringOwnership";
import { getOfferingRankGate, type OfferingRankGate } from "../../domain/syndicates/offeringRankGate";
import { offeringKey as buildVendorOfferingKey } from "../../domain/syndicates/ownedOfferings";
import type { Inventory } from "../../domain/types";
import { readProgressExtra, writeProgressExtra } from "../../store/progressExtras";
import { useTrackerStore } from "../../store/store";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import { CatalogThumb } from "../media/CatalogThumb";
import { SynthesisTargetsPanel } from "./SimarisSynthesisModal";
import { CANONICAL_SYNDICATES, type CanonicalSyndicate } from "./syndicateData";
import {
    computeDailyStandingCap,
    computeNetRatesForPrimary,
    formatNet,
    hasRanksForSyndicate,
} from "./syndicateGridHelpers";
import {
    canUseLocalStorage,
    checklistKeyForCost,
    chipClass,
    countCostLineStanding,
    formatCostLine,
    mergeCostSums,
    rankChecklistStorageKey,
    renderCostSummaryBlocks,
    safeJsonParse,
    sumCosts,
} from "./syndicateModalUtils";

export type ModalTab = "ranks" | "offerings" | "conflict" | "simaris";
export type OfferSortKey = "rankAsc" | "rankDesc" | "nameAsc" | "nameDesc" | "standingAsc" | "standingDesc";
export type OwnedFilter = "all" | "available" | "rankLocked" | "unknown" | "owned" | "unowned" | "repeatable" | "goal";
export type CategoryFilter = "all" | "mod" | "sigil" | "misc";

type ChecklistMap = Record<string, boolean>;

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
    vendorId: string;
    vendorName: string;
};

export type SyndicateDetailsModalProps = {
    open: boolean;
    onClose: () => void;
    title: string;
    entry: SyndicateVendorEntry | null;
    canon?: CanonicalSyndicate | null;
    initialTab: ModalTab;
    initialOwnedFilter?: OwnedFilter;
    initialSortKey?: OfferSortKey;
    initialQuery?: string;
    initialMaxRank?: number | null;
    initialVendorId?: string;
    playerRank?: number;
    playerStanding?: number;
    rankMatchesImport?: boolean;
    masteryRank?: number | null;
    pledgedIds?: string[];
    onSetPledged?: (id: string, value: boolean) => void;
};


function getOfferingCategory(name: string, notes?: string): "mod" | "sigil" | "misc" {
    if (/sigil/i.test(name)) return "sigil";
    if (/augment/i.test(notes ?? "")) return "mod";
    if (/\([^(),\d]+\)$/.test(name)) return "mod";
    return "misc";
}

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
    return buildVendorOfferingKey(o.vendorId, o.name);
}

function resolveOfferingThumbProps(
    offering: OfferingWithVendor,
    catalogId?: string,
): { catalogId?: string; name: string } {
    const resolvedId = catalogId ?? offering.catalogId;
    if (resolvedId) {
        return { catalogId: resolvedId, name: offering.name };
    }

    const trimmed = offering.name.trim();
    if (/^Trade-in:\s*/i.test(trimmed)) {
        return { name: trimmed.replace(/^Trade-in:\s*/i, "").trim() };
    }
    if (/^3 Day Affinity Booster$/i.test(trimmed)) {
        return { catalogId: "items:/Lotus/Types/Boosters/AffinityBooster", name: offering.name };
    }
    if (/^3 Day Credit Booster$/i.test(trimmed)) {
        return { catalogId: "items:/Lotus/Types/Boosters/CreditBooster", name: offering.name };
    }
    if (/^3 Day Mod Drop Chance Booster$/i.test(trimmed)) {
        return { catalogId: "items:/Lotus/Types/Boosters/ModDropChanceBooster", name: offering.name };
    }
    if (/^\d+\s+Aya\s+bundle$/i.test(trimmed)) {
        return { name: "Aya" };
    }
    if (/^[\d,]+\s+Kuva$/i.test(trimmed) || /^Kuva\s*\(/i.test(trimmed)) {
        return { name: "Kuva" };
    }

    const strippedParens = trimmed.replace(/\s*\([^()]+\)\s*$/, "").trim();
    if (strippedParens && strippedParens !== trimmed) {
        return { name: strippedParens };
    }

    return { name: offering.name };
}

function resolveCurrencyCatalogId(currencyName: string): string | undefined {
    const norm = currencyName.trim().toLowerCase();
    if (norm === "credits" || norm === "credit") return "currency:credits";
    if (norm === "standing") return "currency:standing";
    if (norm === "endo") return "currency:endo";
    if (norm === "platinum") return "currency:platinum";
    if (norm === "regal aya") return "currency:regal-aya";
    if (norm.includes("nightwave") && norm.includes("cred")) return "currency:nightwave-cred";
    if (norm === "judgement points") return "currency:judgement-points";
    return undefined;
}

function loadInitialRankChecklist(syndicateId: string): ChecklistMap {
    if (!syndicateId || !canUseLocalStorage()) return {};
    try {
        const raw = readProgressExtra(rankChecklistStorageKey(syndicateId));
        return safeJsonParse<ChecklistMap>(raw, {});
    } catch {
        return {};
    }
}

function extractTransitionRanks(rows: readonly SyndicateRankUpRequirement[]): {
    byRank: Map<number, SyndicateRankUpRequirement>;
    transitionRanks: number[];
} {
    const byRank = new Map<number, SyndicateRankUpRequirement>();
    for (const r of rows) {
        if (r && typeof r.rank === "number") byRank.set(r.rank, r);
    }
    const sorted = [...byRank.keys()].sort((a, b) => a - b);
    const hasNegative = sorted.some((r) => r < 0);
    const transitionRanks = sorted.filter((r) => {
        if (r === 0 && !hasNegative) {
            const def = byRank.get(0);
            return Boolean(def?.costs && def.costs.length > 0);
        }
        return true;
    });
    return { byRank, transitionRanks };
}

function PillButton(props: { active: boolean; label: string; onClick: () => void }) {
    return (
        <button
            type="button"
            aria-pressed={props.active}
            className={[
                "min-h-10 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                props.active
                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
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

const INPUT_CLASS =
    "min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]";

const SELECT_CLASS =
    "min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]";

const SMALL_LABEL_CLASS = "mb-1 block text-[11px] font-medium text-[color:var(--wf-text-muted)]";

function lookupOwnedItemQty(itemName: string, inventory: Inventory): number {
    const ids = [
        ...getCatalogIdentityIds(itemName),
        ...(FULL_CATALOG.nameIndex[itemName.toLowerCase()] ?? []),
    ];
    if (ids.length === 0) return 0;
    return Math.max(...ids.map((id) => inventory.counts?.[id] ?? 0), 0);
}

function RankUpTransitionsList(props: {
    rows: SyndicateRankUpRequirement[];
    checklist: ChecklistMap;
    onToggleChecklist: (key: string) => void;
    onSetChecklistMany: (keys: string[], value: boolean) => void;
    playerRank?: number;
    inventory: Inventory;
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

    const { byRank, transitionRanks } = extractTransitionRanks(rows);

    if (transitionRanks.length === 0) {
        return (
            <EmptyState
                title="No rank-up sacrifices"
                body="This syndicate has no rank-up sacrifice transitions recorded."
            />
        );
    }

    const { playerRank } = props;
    const pendingRanks = playerRank === undefined ? transitionRanks : transitionRanks.filter((toRank) => toRank > playerRank);
    const completedRanks = playerRank === undefined ? [] : transitionRanks.filter((toRank) => toRank <= playerRank);
    const visibleRanks = showCompleted ? transitionRanks : pendingRanks;

    return (
        <div className="flex flex-col gap-3">
            {completedRanks.length > 0 ? (
                <button
                    type="button"
                    aria-expanded={showCompleted}
                    className="min-h-10 self-start rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    onClick={() => setShowCompleted((v) => !v)}
                >
                    {showCompleted
                        ? `Hide completed transitions (${completedRanks.length})`
                        : `Show completed transitions (${completedRanks.length})`}
                </button>
            ) : null}

            {visibleRanks.length === 0 && pendingRanks.length === 0 ? (
                <div className="rounded-2xl border border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] p-4 text-sm text-[color:var(--wf-success)]">
                    No further rank-up transitions for the tracked rank ({playerRank}).
                </div>
            ) : null}

            {visibleRanks.map((toRank) => {
                const completed = playerRank !== undefined && toRank <= playerRank;
                const to = byRank.get(toRank);
                if (!to) return null;

                const fromRank = toRank - 1;
                const costs = Array.isArray(to.costs) ? to.costs : [];
                const hasAnyCost = costs.length > 0;
                const keys = costs.map((c) => checklistKeyForCost(toRank, c));
                const checkedN = keys.reduce((acc, k) => acc + (props.checklist[k] ? 1 : 0), 0);
                const standingAmount = countCostLineStanding(costs);

                return (
                    <div
                        key={`transition-${fromRank}-${toRank}`}
                        className={[
                            "rounded-2xl border p-4",
                            completed
                                ? "border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] opacity-80"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                        ].join(" ")}
                    >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                        Rank {fromRank} → Rank {toRank}
                                    </div>
                                    {toRank <= 0 ? (
                                        <span className="rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-warning)]">
                                            Negative recovery
                                        </span>
                                    ) : null}
                                    {completed ? (
                                        <span className="rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-success)]">
                                            Completed
                                        </span>
                                    ) : null}
                                </div>

                                <div className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">
                                    Sacrifice checklist:{" "}
                                    <span className="font-mono text-[color:var(--wf-text)]">{checkedN}</span>/
                                    <span className="font-mono text-[color:var(--wf-text)]">{keys.length}</span>
                                </div>
                            </div>

                            <div className="shrink-0 text-right">
                                <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                    {hasAnyCost ? (
                                        standingAmount > 0 ? (
                                            <span>{standingAmount.toLocaleString()} Standing threshold</span>
                                        ) : (
                                            <span>Tribute sacrifice</span>
                                        )
                                    ) : (
                                        <span className="text-[color:var(--wf-warning)]">Not populated</span>
                                    )}
                                </div>

                                {keys.length > 0 ? (
                                    <div className="mt-2 flex items-center justify-end gap-2">
                                        <button
                                            type="button"
                                            className="min-h-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            onClick={() => props.onSetChecklistMany(keys, true)}
                                        >
                                            Mark all
                                        </button>
                                        <button
                                            type="button"
                                            className="min-h-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            onClick={() => props.onSetChecklistMany(keys, false)}
                                        >
                                            Clear
                                        </button>
                                    </div>
                                ) : null}
                            </div>
                        </div>

                        <div className="mt-3">
                            <div className="mb-2 text-xs text-[color:var(--wf-text-muted)]">Rank-Up Sacrifices</div>

                            {hasAnyCost ? (
                                <div className="flex flex-col gap-2">
                                    {costs.map((c: SyndicateCostLine, i: number) => {
                                        const k = checklistKeyForCost(toRank, c);
                                        const checked = Boolean(props.checklist[k]);
                                        const invOwned = c.kind === "item" ? lookupOwnedItemQty(c.name, props.inventory) : undefined;
                                        const costCatalogId =
                                            c.kind === "credits"
                                                ? "currency:credits"
                                                : c.kind === "standing"
                                                  ? "currency:standing"
                                                  : c.kind === "currency"
                                                    ? resolveCurrencyCatalogId(c.name)
                                                    : c.kind === "item"
                                                      ? FULL_CATALOG.nameIndex[c.name.toLowerCase()]?.[0]
                                                      : undefined;
                                        const costThumbName =
                                            c.kind === "credits"
                                                ? "Credits"
                                                : c.kind === "standing"
                                                  ? "Standing"
                                                  : c.kind === "item" || c.kind === "currency"
                                                    ? c.name
                                                    : null;

                                        return (
                                            <button
                                                key={`${k}::${i}`}
                                                type="button"
                                                aria-pressed={checked}
                                                className={[
                                                    "min-h-11 w-full rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                    checked
                                                        ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-text-strong)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                                ].join(" ")}
                                                onClick={() => props.onToggleChecklist(k)}
                                            >
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="flex min-w-0 items-center gap-2.5">
                                                        <span
                                                            aria-hidden="true"
                                                            className={[
                                                                "flex h-5 w-5 shrink-0 items-center justify-center rounded border",
                                                                checked
                                                                    ? "border-[color:var(--wf-success)] bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
                                                            ].join(" ")}
                                                        >
                                                            {checked ? "✓" : ""}
                                                        </span>
                                                        {costThumbName ? (
                                                            <CatalogThumb
                                                                catalogId={costCatalogId}
                                                                name={costThumbName}
                                                                size="xs"
                                                            />
                                                        ) : null}
                                                        <span className="min-w-0 break-words text-xs font-semibold">
                                                            {formatCostLine(c)}
                                                        </span>
                                                    </div>

                                                    <div className="flex shrink-0 items-center gap-2 text-[11px]">
                                                        {c.kind === "item" && invOwned !== undefined ? (
                                                            <span
                                                                className={
                                                                    invOwned >= c.qty
                                                                        ? "font-semibold text-[color:var(--wf-success)]"
                                                                        : "text-[color:var(--wf-text-muted)]"
                                                                }
                                                            >
                                                                Inv {invOwned.toLocaleString()}/{c.qty.toLocaleString()}
                                                            </span>
                                                        ) : null}
                                                        <span className="font-medium text-[color:var(--wf-text-muted)]">
                                                            {checked ? "Checked" : "Unchecked"}
                                                        </span>
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="text-xs text-[color:var(--wf-warning)]">
                                    Costs not yet recorded for this rank-up. Check the Warframe Wiki for current requirements.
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
    ownershipInfo: OfferingOwnership;
    rankGate: OfferingRankGate;
    playerRank?: number;
    isGoal: boolean;
    onPinGoal?: () => void;
    onInspectDossier?: () => void;
    onAdjustCatalogQty?: (nextQty: number) => void;
    onOpenInventoryWallet?: () => void;
    onToggleManualOwned?: () => void;
}) {
    const o = props.offering;
    const info = props.ownershipInfo;
    const owned = info.status === "owned";
    const standingCost = countCostLineStanding(o.costs);
    const marketIndex = useMarketPrices();
    const marketPrice = lookupMarketPrice(marketIndex, {
        catalogId: info.catalogId ?? o.catalogId,
        name: o.name,
    });
    const platPer10kStanding = computePlatPer10kStanding(marketPrice?.avgPrice, standingCost);
    const thumb = resolveOfferingThumbProps(o, info.catalogId);
    const currentQty = info.quantity ?? 0;
    const isRankLocked =
        props.rankGate.kind === "rank" &&
        props.playerRank !== undefined &&
        props.rankGate.rank > props.playerRank;

    return (
        <div className="px-3.5 py-3 sm:px-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                    <CatalogThumb
                        catalogId={thumb.catalogId}
                        name={thumb.name}
                        size="md"
                        className="mt-0.5"
                    />

                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {props.onInspectDossier ? (
                                <button
                                    type="button"
                                    className="text-left text-sm font-semibold text-[color:var(--wf-text-strong)] underline-offset-2 hover:text-[color:var(--wf-accent-text)] hover:underline focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] rounded"
                                    onClick={props.onInspectDossier}
                                >
                                    {o.name}
                                </button>
                            ) : (
                                <span className="break-words text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                    {o.name}
                                </span>
                            )}

                            {o.vendorId !== "main" ? (
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text)]">
                                    {o.vendorName}
                                </span>
                            ) : null}

                            {owned ? (
                                <span className="rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-success)]">
                                    Owned{info.quantity !== undefined && info.quantity > 0 ? ` ×${info.quantity.toLocaleString()}` : ""}
                                </span>
                            ) : null}

                            {marketPrice && marketPrice.avgPrice !== null ? (
                                <a
                                    href={marketPrice.marketUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={formatMarketPriceTooltip(marketPrice, marketIndex?.generatedAtIso)}
                                    className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                                >
                                    ~{formatPlatPrice(marketPrice.avgPrice)}
                                    {platPer10kStanding !== null ? (
                                        <span className="font-normal text-[color:var(--wf-text-muted)]">
                                            ({formatPlatPrice(platPer10kStanding)}/10k)
                                        </span>
                                    ) : null}
                                </a>
                            ) : null}

                            {props.isGoal ? (
                                <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                    Active Goal
                                </span>
                            ) : null}

                            {info.repeatable ? (
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                    Repeatable
                                </span>
                            ) : null}

                            {info.status === "unknown" && !info.wallet ? (
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                    Ownership untracked
                                </span>
                            ) : null}

                            {info.wallet === "credits" && info.quantity !== undefined ? (
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                    Wallet: {info.quantity.toLocaleString()} Credits
                                </span>
                            ) : null}

                            {info.rankProgress ? (
                                <span className="text-xs text-[color:var(--wf-text-muted)]">
                                    Rank {info.rankProgress.highestKnown ?? "unknown"} / {info.rankProgress.required} required
                                </span>
                            ) : null}

                            {info.manual ? (
                                <span className="text-[11px] text-[color:var(--wf-text-muted)]">Manual</span>
                            ) : null}

                            {info.previousAcquisition ? (
                                <span className="text-[11px] text-[color:var(--wf-text-muted)]">Previously marked acquired</span>
                            ) : null}
                        </div>

                        {o.notes ? (
                            <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{o.notes}</p>
                        ) : null}

                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {o.costs.length ? (
                                o.costs.map((c, i) => (
                                    <span key={i} className={chipClass()}>
                                        {formatCostLine(c)}
                                    </span>
                                ))
                            ) : (
                                <span className={chipClass()}>Price not listed</span>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
                    <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                        {props.rankGate.kind === "rank" ? (
                            <span
                                className={[
                                    "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                                    isRankLocked
                                        ? "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)]",
                                ].join(" ")}
                            >
                                Rank <span className="font-mono">{props.rankGate.rank}</span>
                                {isRankLocked ? " · Locked" : props.playerRank === undefined ? " · Your rank unknown" : ""}
                            </span>
                        ) : props.rankGate.kind === "none" ? (
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                No rank gate
                            </span>
                        ) : (
                            <span className="rounded-full border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-warning)]">
                                Rank requirement unverified
                            </span>
                        )}

                        {standingCost > 0 ? (
                            <span className="text-[11px] text-[color:var(--wf-text-muted)]">
                                <span className="font-mono text-[color:var(--wf-text)]">{standingCost.toLocaleString()}</span> Standing
                            </span>
                        ) : null}
                    </div>

                    {o.vendorRankRequired !== undefined ? (
                        <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                            Vendor requires Rank {o.vendorRankRequired}
                        </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {props.onInspectDossier ? (
                            <button
                                type="button"
                                className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={props.onInspectDossier}
                            >
                                Inspect
                            </button>
                        ) : null}

                        {props.onPinGoal ? (
                            <button
                                type="button"
                                disabled={props.isGoal}
                                className={[
                                    "min-h-10 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                    props.isGoal
                                        ? "cursor-default border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                                onClick={props.onPinGoal}
                            >
                                {props.isGoal ? "Goal added" : "Pin Goal"}
                            </button>
                        ) : null}

                        {props.onAdjustCatalogQty ? (
                            <div className="inline-flex items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                                <button
                                    type="button"
                                    disabled={currentQty <= 0}
                                    aria-label={`Decrease owned ${o.name}`}
                                    className="min-h-10 min-w-10 rounded-l-xl text-sm font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    onClick={() => props.onAdjustCatalogQty!(Math.max(0, currentQty - 1))}
                                >
                                    −
                                </button>
                                <span className="px-2 font-mono text-xs text-[color:var(--wf-text-strong)]" aria-label={`${o.name} owned count`}>
                                    {currentQty}
                                </span>
                                <button
                                    type="button"
                                    aria-label={`Increase owned ${o.name}`}
                                    className="min-h-10 min-w-10 rounded-r-xl text-sm font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    onClick={() => props.onAdjustCatalogQty!(currentQty + 1)}
                                >
                                    +
                                </button>
                            </div>
                        ) : props.onOpenInventoryWallet ? (
                            <button
                                type="button"
                                className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={props.onOpenInventoryWallet}
                            >
                                Open Inventory
                            </button>
                        ) : props.onToggleManualOwned ? (
                            <button
                                type="button"
                                aria-pressed={owned}
                                className={[
                                    "min-h-10 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                    owned
                                        ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                                onClick={props.onToggleManualOwned}
                            >
                                {owned ? "Owned (Manual)" : "Mark Owned"}
                            </button>
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}

function renderStandingGainTips(entry: SyndicateVendorEntry | null) {
    if (!entry) return null;
    const tips = (
        entry as SyndicateVendorEntry & {
            standingGainTips?: Array<{ title: string; body: string; sources?: string[] }>;
        }
    ).standingGainTips;
    if (!Array.isArray(tips) || !tips.length) return null;

    return (
        <div className="mb-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Optimal Standing Gain</div>
            <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                Standing acquisition guidance from the syndicate reference catalog.
            </div>
            <div className="mt-3 flex flex-col gap-2.5">
                {tips.map((t, idx) => (
                    <div
                        key={`tip-${idx}`}
                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3"
                    >
                        <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">{t.title}</div>
                        <div className="mt-1 whitespace-pre-wrap text-xs text-[color:var(--wf-text-muted)]">{t.body}</div>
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

function RelayConflictPanel(props: {
    canonName: string;
    pledgedIds: string[];
    onSetPledged?: (id: string, value: boolean) => void;
    dailyCap: number;
}) {
    const primary = useMemo(() => CANONICAL_SYNDICATES.filter((item) => item.tab === "primary"), []);
    const currentNet = useMemo(() => computeNetRatesForPrimary(primary, props.pledgedIds), [primary, props.pledgedIds]);

    return (
        <div className="space-y-4">
            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Pledge Conflict Simulator</div>
                <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                    Select an active Relay pledge to inspect its +100% / +50% / -50% / -100% impact alongside {props.canonName}.
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {primary.map((item) => {
                        const checked = props.pledgedIds.includes(item.id);
                        return (
                            <label
                                key={item.id}
                                className={[
                                    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors",
                                    checked
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                            >
                                <input
                                    type="radio"
                                    name="modal-active-relay-pledge"
                                    className="h-4 w-4 accent-[var(--wf-accent-primary)]"
                                    checked={checked}
                                    disabled={!props.onSetPledged}
                                    onChange={() => props.onSetPledged?.(item.id, true)}
                                />
                                <span>{item.name}</span>
                            </label>
                        );
                    })}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-[color:var(--wf-text-muted)]">
                        Warframe permits 1 active Relay pledge at a time; selecting another switches your pledge.
                    </span>
                    {props.pledgedIds.length > 0 && props.onSetPledged ? (
                        <button
                            type="button"
                            className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => props.onSetPledged?.(props.pledgedIds[0], false)}
                        >
                            Clear active pledge
                        </button>
                    ) : null}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {currentNet.map((row) => {
                        const dailyDelta = Math.round(row.net * props.dailyCap);
                        const toneCls =
                            row.net > 0
                                ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                : row.net < 0
                                  ? "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                  : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)]";
                        return (
                            <div
                                key={row.id}
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${toneCls}`}
                            >
                                <span className="font-semibold">{row.name}</span>
                                <span className="font-mono">
                                    {formatNet(row.net)} ({dailyDelta > 0 ? `+${dailyDelta.toLocaleString()}` : dailyDelta.toLocaleString()}/d)
                                </span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

function SyndicateDetailsDialog(props: SyndicateDetailsModalProps) {
    const {
        onClose,
        title,
        entry,
        canon: propCanon,
        initialTab,
        initialQuery,
        initialMaxRank,
        initialOwnedFilter,
        initialSortKey,
        initialVendorId,
        playerRank,
        playerStanding,
        rankMatchesImport,
        masteryRank: propMasteryRank,
        pledgedIds,
        onSetPledged,
    } = props;

    const titleId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);

    const syndicateId = entry?.id ?? propCanon?.id ?? "";
    const canon = useMemo(
        () => propCanon ?? CANONICAL_SYNDICATES.find((c) => c.id === syndicateId) ?? null,
        [propCanon, syndicateId],
    );

    useEffect(() => {
        if (!getLoadedInventoryMeta()) {
            void loadInventoryMeta();
        }
    }, []);

    const [tab, setTab] = useState<ModalTab>(initialTab);
    const [query, setQuery] = useState<string>(initialQuery ?? "");
    const [maxRank, setMaxRank] = useState<number | null>(
        initialMaxRank !== undefined ? initialMaxRank : null,
    );
    const [ownedFilter, setOwnedFilter] = useState<OwnedFilter>(initialOwnedFilter ?? "all");
    const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
    const [sortKey, setSortKey] = useState<OfferSortKey>(initialSortKey ?? "rankAsc");
    const [selectedVendorId, setSelectedVendorId] = useState<string>(initialVendorId ?? "all");
    const [rankChecklist, setRankChecklist] = useState<ChecklistMap>(() => loadInitialRankChecklist(syndicateId));

    const inventory = useTrackerStore((s) => s.state.inventory);
    const evidence = useTrackerStore((s) => s.state.vendorAcquisitionEvidence);
    const goals = useTrackerStore((s) => s.state.goals ?? []);
    const storeMasteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const setVendorEvidence = useTrackerStore((s) => s.setVendorEvidence);
    const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
    const setCount = useTrackerStore((s) => s.setCount);
    const setModCount = useTrackerStore((s) => s.setModCount);
    const setArcaneRankCount = useTrackerStore((s) => s.setArcaneRankCount);
    const setActivePage = useTrackerStore((s) => s.setActivePage);

    const effectiveMasteryRank = propMasteryRank !== undefined ? propMasteryRank : storeMasteryRank;
    const dailyCapInfo = useMemo(() => computeDailyStandingCap(effectiveMasteryRank), [effectiveMasteryRank]);

    useAccessibleDialog({
        isOpen: props.open,
        onClose,
        dialogRef,
        initialFocusRef: searchInputRef,
    });

    useEffect(() => {
        if (!syndicateId || !canUseLocalStorage()) return;
        try {
            writeProgressExtra(rankChecklistStorageKey(syndicateId), JSON.stringify(rankChecklist));
        } catch {
            // Storage quota / private browsing fallback
        }
    }, [rankChecklist, syndicateId]);
    const rankUps = useMemo(() => entry?.rankUps ?? [], [entry]);
    const activeGoalIds = useMemo(
        () => new Set(goals.filter((g) => g.isActive).map((g) => g.catalogId)),
        [goals],
    );

    const { vendorGroups, allVendorOfferings, offerings } = useMemo(() => {
        const e = entry as VendorishEntry | null;
        const groups: VendorOfferingGroup[] = Array.isArray(e?.vendors) ? e.vendors : [];
        if (groups.length === 0) {
            const base: OfferingWithVendor[] = (e?.offerings ?? []).map((o) => ({
                ...o,
                vendorId: "main",
                vendorName: e?.name ?? "Vendor",
            }));
            return { vendorGroups: [] as VendorOfferingGroup[], allVendorOfferings: base, offerings: base };
        }
        const all: OfferingWithVendor[] = groups.flatMap((g) =>
            (g.offerings ?? []).map((o) => ({
                ...o,
                vendorId: g.id,
                vendorName: g.name,
                vendorRankRequired: g.rankRequired,
            })),
        );
        if (selectedVendorId === "all") {
            return { vendorGroups: groups, allVendorOfferings: all, offerings: all };
        }
        return {
            vendorGroups: groups,
            allVendorOfferings: all,
            offerings: all.filter((o) => o.vendorId === selectedVendorId),
        };
    }, [entry, selectedVendorId]);

    const rankGatesByKey = useMemo(
        () =>
            Object.fromEntries(
                offerings.map((o) => [
                    offeringKey(o),
                    getOfferingRankGate(o, o.vendorId, syndicateId, o.vendorRankRequired),
                ]),
            ),
        [offerings, syndicateId],
    );

    const maxRankOptions = useMemo(() => {
        const ranks = new Set<number>();
        for (const o of offerings) {
            const gate = rankGatesByKey[offeringKey(o)];
            if (gate?.kind === "rank") ranks.add(gate.rank);
            else if (gate?.kind === "none") ranks.add(0);
        }
        return [...ranks].sort((a, b) => a - b);
    }, [offerings, rankGatesByKey]);

    const ownership = useMemo(
        () =>
            Object.fromEntries(
                offerings.map((o) => [
                    offeringKey(o),
                    getOfferingOwnership(o, o.vendorId, syndicateId, inventory, evidence),
                ]),
            ),
        [evidence, inventory, offerings, syndicateId],
    );

    const filteredOfferings = useMemo(() => {
        const q = query.trim().toLowerCase();
        const rankValueForSort = (o: OfferingWithVendor): number => {
            const gate = rankGatesByKey[offeringKey(o)];
            if (!gate) return Number.POSITIVE_INFINITY;
            return gate.kind === "rank" ? gate.rank : gate.kind === "none" ? 0 : Number.POSITIVE_INFINITY;
        };

        const filtered = offerings.filter((o) => {
            const key = offeringKey(o);
            const info = ownership[key];
            const gate = rankGatesByKey[key];
            const isOwned = info?.status === "owned";
            const isGoal = Boolean(info?.catalogId && activeGoalIds.has(info.catalogId));

            if (ownedFilter === "owned" && !isOwned) return false;
            if (ownedFilter === "unowned" && info?.status !== "missing") return false;
            if (ownedFilter === "unknown" && info?.status !== "unknown" && gate?.kind !== "unknown" && !(gate?.kind === "rank" && playerRank === undefined)) return false;
            if (ownedFilter === "repeatable" && !info?.repeatable) return false;
            if (ownedFilter === "goal" && !isGoal) return false;
            if (ownedFilter === "available") {
                if (!gate || gate.kind === "unknown") return false;
                if (gate.kind === "rank" && (playerRank == null || gate.rank > playerRank)) return false;
            }
            if (ownedFilter === "rankLocked") {
                if (!gate || gate.kind !== "rank" || playerRank == null || gate.rank <= playerRank) {
                    return false;
                }
            }

            if (maxRank !== null && rankValueForSort(o) > maxRank) return false;
            if (categoryFilter !== "all" && getOfferingCategory(o.name, o.notes) !== categoryFilter) return false;

            if (!q) return true;
            const costStr = o.costs.map(formatCostLine).join(" ");
            return `${o.name} ${o.vendorName} ${o.notes ?? ""} ${costStr}`.toLowerCase().includes(q);
        });

        return [...filtered].sort((a, b) => {
            if (sortKey === "rankAsc") return rankValueForSort(a) - rankValueForSort(b) || a.name.localeCompare(b.name);
            if (sortKey === "rankDesc") return rankValueForSort(b) - rankValueForSort(a) || a.name.localeCompare(b.name);
            if (sortKey === "nameAsc") return a.name.localeCompare(b.name);
            if (sortKey === "nameDesc") return b.name.localeCompare(a.name);
            if (sortKey === "standingAsc") return compareOfferingCost(a, b, 1);
            if (sortKey === "standingDesc") return compareOfferingCost(a, b, -1);
            return 0;
        });
    }, [
        activeGoalIds,
        categoryFilter,
        maxRank,
        offerings,
        ownedFilter,
        ownership,
        playerRank,
        query,
        rankGatesByKey,
        sortKey,
    ]);

    const offerStats = useMemo(() => {
        const total = offerings.length;
        const shown = filteredOfferings.length;
        let ownedShown = 0;
        let unownedShown = 0;
        let unknownShown = 0;
        let unverifiedRankShown = 0;

        for (const o of filteredOfferings) {
            const key = offeringKey(o);
            const status = ownership[key]?.status;
            if (status === "owned") ownedShown++;
            else if (status === "missing") unownedShown++;
            else unknownShown++;
            if (rankGatesByKey[key]?.kind === "unknown") unverifiedRankShown++;
        }

        return { total, shown, ownedShown, unownedShown, unknownShown, unverifiedRankShown };
    }, [filteredOfferings, offerings.length, ownership, rankGatesByKey]);

    const offerSumFiltered = useMemo(
        () => filteredOfferings.reduce((acc, o) => mergeCostSums(acc, sumCosts(o.costs)), sumCosts([])),
        [filteredOfferings],
    );

    const offerSumUnowned = useMemo(
        () =>
            filteredOfferings.reduce((acc, o) => {
                if (ownership[offeringKey(o)]?.status !== "missing") return acc;
                return mergeCostSums(acc, sumCosts(o.costs));
            }, sumCosts([])),
        [filteredOfferings, ownership],
    );

    const maxAchievable = canon?.maxRank ?? 5;
    const showStandingEstimate = canon && (canon.model === "standing" || canon.model === "event-standing") && hasRanksForSyndicate(canon)
        && (playerRank === undefined || playerRank < maxAchievable);
    const standingToMaxEstimate = showStandingEstimate && playerRank !== undefined
        ? standingNeededBetweenRanks(canon.id, playerRank, playerStanding, maxAchievable) : undefined;

    const { rankUpSum, rankUpIsComplete } = useMemo(() => {
        if (playerRank === undefined) return { rankUpSum: undefined, rankUpIsComplete: false };
        const { byRank, transitionRanks } = extractTransitionRanks(rankUps);
        const pendingRanks = transitionRanks.filter((toRank) => toRank > playerRank);
        const sum = pendingRanks.reduce((acc, toRank) => {
            const costs = byRank.get(toRank)?.costs ?? [];
            const unchecked = costs.filter((c) => !rankChecklist[checklistKeyForCost(toRank, c)]);
            return mergeCostSums(acc, sumCosts(unchecked));
        }, sumCosts([]));
        return { rankUpSum: sum, rankUpIsComplete: transitionRanks.length > 0 && pendingRanks.length === 0 };
    }, [playerRank, rankChecklist, rankUps]);

    function adjustCatalogOfferingCount(catalogId: string, collectionRank: number | undefined, nextQty: number) {
        const safeQty = Math.max(0, Math.floor(nextQty));
        const kind = getGoalCatalogKindForCatalogId(catalogId);
        if (catalogId.startsWith("mods:")) {
            const path = catalogId.slice("mods:".length);
            if (kind === "arcane") {
                setArcaneRankCount(path, collectionRank ?? 0, safeQty);
                return;
            }
            setModCount(path, safeQty, collectionRank ?? 0);
            return;
        }
        setCount(catalogId, safeQty);
    }

    const estimatedDaysToMax =
        dailyCapInfo.cap > 0 && standingToMaxEstimate !== undefined
            ? Math.ceil(standingToMaxEstimate / dailyCapInfo.cap)
            : 0;

    return (
        <div
            className="fixed inset-0 z-[65] flex items-center justify-center bg-[color:var(--wf-backdrop)] p-2 backdrop-blur-sm sm:p-4 lg:p-6"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className="flex max-h-[90dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)] outline-none"
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="shrink-0 border-b border-[color:var(--wf-border-subtle)] p-4 sm:px-5">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                            {canon ? (
                                <CatalogThumb
                                    catalogId={`syndicate:${canon.id}`}
                                    entityKind="syndicate"
                                    name={canon.name}
                                    spoilerRevealed
                                    size="lg"
                                />
                            ) : null}
                            <div className="min-w-0">
                                <h2
                                    id={titleId}
                                    className="truncate text-lg font-semibold text-[color:var(--wf-text-strong)] sm:text-xl"
                                >
                                    {title}
                                </h2>
                                <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                    {canon?.detail ??
                                        (entry
                                            ? "Ownership follows your inventory; unmatched vendor wares can be tracked manually."
                                            : "No catalog data available for this syndicate yet.")}
                                </p>
                                {canon && hasRanksForSyndicate(canon) && (
                                    <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                        {playerRank === undefined ? "Your rank is not recorded. Rank-gated eligibility is unknown."
                                            : `Rank ${playerRank} · ${rankMatchesImport ? "Matches imported rank" : "Tracked rank (unverified)"}`}
                                    </p>
                                )}
                            </div>
                        </div>

                        <button
                            ref={closeButtonRef}
                            type="button"
                            className="min-h-11 shrink-0 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={onClose}
                        >
                            Close
                        </button>
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        <PillButton
                            active={tab === "offerings"}
                            label={`Offerings (${allVendorOfferings.length.toLocaleString()})`}
                            onClick={() => setTab("offerings")}
                        />
                        <PillButton
                            active={tab === "ranks"}
                            label="Rank-Up Sacrifices"
                            onClick={() => setTab("ranks")}
                        />
                        {canon?.isFaction ? (
                            <PillButton
                                active={tab === "conflict"}
                                label="Pledge Simulator"
                                onClick={() => setTab("conflict")}
                            />
                        ) : null}
                        {syndicateId === SY.CEPHALON_SIMARIS ? (
                            <PillButton
                                active={tab === "simaris"}
                                label="Synthesis Targets"
                                onClick={() => setTab("simaris")}
                            />
                        ) : null}
                    </div>

                    {tab === "offerings" ? (
                        <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
                            <div className={vendorGroups.length ? "sm:col-span-2 lg:col-span-3" : "sm:col-span-2 lg:col-span-4"}>
                                <label htmlFor={`${titleId}-search`} className={SMALL_LABEL_CLASS}>
                                    Search
                                </label>
                                <input
                                    id={`${titleId}-search`}
                                    ref={searchInputRef}
                                    className={INPUT_CLASS}
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder="Offering, vendor, or cost…"
                                />
                            </div>

                            {vendorGroups.length ? (
                                <div className="lg:col-span-2">
                                    <label htmlFor={`${titleId}-vendor`} className={SMALL_LABEL_CLASS}>
                                        Vendor
                                    </label>
                                    <select
                                        id={`${titleId}-vendor`}
                                        className={SELECT_CLASS}
                                        value={selectedVendorId}
                                        onChange={(e) => setSelectedVendorId(e.target.value)}
                                    >
                                        <option value="all">All vendors ({allVendorOfferings.length})</option>
                                        {vendorGroups.map((v) => (
                                            <option key={`vendor_${v.id}`} value={v.id}>
                                                {v.name} ({v.offerings.length})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            ) : null}

                            <div className="lg:col-span-2">
                                <label htmlFor={`${titleId}-maxrank`} className={SMALL_LABEL_CLASS}>
                                    Max Rank
                                </label>
                                <select
                                    id={`${titleId}-maxrank`}
                                    className={SELECT_CLASS}
                                    value={maxRank === null ? "all" : String(maxRank)}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        setMaxRank(v === "all" ? null : Number(v));
                                    }}
                                >
                                    <option value="all">All ranks</option>
                                    {maxRankOptions.map((r) => (
                                        <option key={`rank_lte_${r}`} value={String(r)}>
                                            Rank ≤ {r}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="lg:col-span-2">
                                <label htmlFor={`${titleId}-category`} className={SMALL_LABEL_CLASS}>
                                    Category
                                </label>
                                <select
                                    id={`${titleId}-category`}
                                    className={SELECT_CLASS}
                                    value={categoryFilter}
                                    onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
                                >
                                    <option value="all">All categories</option>
                                    <option value="mod">Mods & Augments</option>
                                    <option value="sigil">Sigils</option>
                                    <option value="misc">Miscellaneous</option>
                                </select>
                            </div>

                            <div className={vendorGroups.length ? "lg:col-span-2" : "lg:col-span-2"}>
                                <label htmlFor={`${titleId}-access`} className={SMALL_LABEL_CLASS}>
                                    Ownership / Access
                                </label>
                                <select
                                    id={`${titleId}-access`}
                                    className={SELECT_CLASS}
                                    value={ownedFilter}
                                    onChange={(e) => setOwnedFilter(e.target.value as OwnedFilter)}
                                >
                                    <option value="all">All offerings</option>
                                    <option value="available">Rank eligible</option>
                                    <option value="rankLocked">Rank locked</option>
                                    <option value="unknown">Unknown / unverified</option>
                                    <option value="unowned">Unowned only</option>
                                    <option value="owned">Owned only</option>
                                    <option value="repeatable">Repeatable</option>
                                    <option value="goal">Active goals</option>
                                </select>
                            </div>

                            <div className={vendorGroups.length ? "lg:col-span-1" : "lg:col-span-2"}>
                                <label htmlFor={`${titleId}-sort`} className={SMALL_LABEL_CLASS}>
                                    Sort
                                </label>
                                <select
                                    id={`${titleId}-sort`}
                                    className={SELECT_CLASS}
                                    value={sortKey}
                                    onChange={(e) => setSortKey(e.target.value as OfferSortKey)}
                                >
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

                <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
                    {tab === "conflict" ? (
                        <RelayConflictPanel
                            canonName={title}
                            pledgedIds={pledgedIds ?? []}
                            onSetPledged={onSetPledged}
                            dailyCap={dailyCapInfo.cap}
                        />
                    ) : tab === "simaris" ? (
                        <SynthesisTargetsPanel />
                    ) : (
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                            <div className="lg:col-span-8">
                                {tab === "ranks" ? (
                                    entry ? (
                                        <>
                                            {renderStandingGainTips(entry)}
                                            {entry.rankInfo ? (
                                                <div className="mb-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                                    <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                                        Progression Notes
                                                    </div>
                                                    <div className="mt-1 whitespace-pre-wrap">{entry.rankInfo}</div>
                                                </div>
                                            ) : null}
                                            {rankUps.length ? (
                                                <RankUpTransitionsList
                                                    rows={rankUps}
                                                    checklist={rankChecklist}
                                                    onToggleChecklist={(key) =>
                                                        setRankChecklist((prev) => ({ ...prev, [key]: !prev[key] }))
                                                    }
                                                    onSetChecklistMany={(keys, value) =>
                                                        setRankChecklist((prev) => {
                                                            const next = { ...prev };
                                                            for (const k of keys) next[k] = value;
                                                            return next;
                                                        })
                                                    }
                                                    playerRank={playerRank}
                                                    inventory={inventory}
                                                />
                                            ) : !entry.rankInfo ? (
                                                <EmptyState
                                                    title="No rank-up sacrifices"
                                                    body="This syndicate has no rank-up sacrifice requirements."
                                                />
                                            ) : null}
                                        </>
                                    ) : (
                                        <EmptyState
                                            title="No data yet"
                                            body="Rank and offering data for this syndicate hasn't been added yet."
                                        />
                                    )
                                ) : entry ? (
                                    offerings.length === 0 ? (
                                        <EmptyState
                                            title="No offerings recorded for this vendor"
                                            body="Select another vendor or check back after a catalog update."
                                        />
                                    ) : filteredOfferings.length === 0 ? (
                                        <EmptyState
                                            title="No offerings match your filters"
                                            body="Adjust search, vendor, rank, category, or ownership filters to view more wares."
                                        />
                                    ) : (
                                        <div className="overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                                            <div className="flex items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] px-4 py-2.5 text-xs text-[color:var(--wf-text-muted)]">
                                                <span>Offering & Costs</span>
                                                <span>Rank Gate & Actions</span>
                                            </div>

                                            <div className="divide-y divide-[color:var(--wf-border-subtle)]">
                                                {filteredOfferings.map((o) => {
                                                    const key = offeringKey(o);
                                                    const info = ownership[key];
                                                    const gate = rankGatesByKey[key];
                                                    const catalogId = info.catalogId;
                                                    const goalKind = catalogId
                                                        ? getGoalCatalogKindForCatalogId(catalogId)
                                                        : undefined;

                                                    return (
                                                        <OfferingRow
                                                            key={key}
                                                            offering={o}
                                                            ownershipInfo={info}
                                                            rankGate={gate}
                                                            playerRank={playerRank}
                                                            isGoal={Boolean(catalogId && activeGoalIds.has(catalogId))}
                                                            onInspectDossier={
                                                                catalogId && goalKind
                                                                    ? () => {
                                                                          openSearchDetailFromWorkspace({
                                                                              kind: goalKind,
                                                                              id: catalogId,
                                                                          });
                                                                      }
                                                                    : undefined
                                                            }
                                                            onPinGoal={
                                                                catalogId && goalKind
                                                                    ? () => addGoalCatalog(catalogId, 1, goalKind)
                                                                    : undefined
                                                            }
                                                            onAdjustCatalogQty={
                                                                catalogId
                                                                    ? (nextQty) =>
                                                                          adjustCatalogOfferingCount(
                                                                              catalogId,
                                                                              o.collectionRank,
                                                                              nextQty,
                                                                          )
                                                                    : undefined
                                                            }
                                                            onOpenInventoryWallet={
                                                                info.wallet === "credits"
                                                                    ? () => {
                                                                          setActivePage("inventory");
                                                                          onClose();
                                                                      }
                                                                    : undefined
                                                            }
                                                            onToggleManualOwned={
                                                                !catalogId && !info.wallet
                                                                    ? () =>
                                                                          setVendorEvidence(
                                                                              `manual::${syndicateId}::${key}`,
                                                                              info.status !== "owned",
                                                                          )
                                                                    : undefined
                                                            }
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )
                                ) : (
                                    <EmptyState
                                        title="No data yet"
                                        body="Offering data for this syndicate hasn't been added yet."
                                    />
                                )}
                            </div>

                            <div className="lg:col-span-4">
                                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Summary</div>

                                    {tab === "offerings" ? (
                                        <>
                                            <div className="mt-2 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                                Showing{" "}
                                                <span className="font-mono text-[color:var(--wf-text)]">
                                                    {offerStats.shown.toLocaleString()}
                                                </span>{" "}
                                                of{" "}
                                                <span className="font-mono text-[color:var(--wf-text)]">
                                                    {offerStats.total.toLocaleString()}
                                                </span>{" "}
                                                offerings
                                                {offerStats.shown ? (
                                                    <>
                                                        {" "}
                                                        (
                                                        <span className="font-mono text-[color:var(--wf-text)]">
                                                            {offerStats.unownedShown.toLocaleString()}
                                                        </span>{" "}
                                                        unowned,{" "}
                                                        <span className="font-mono text-[color:var(--wf-text)]">
                                                            {offerStats.ownedShown.toLocaleString()}
                                                        </span>{" "}
                                                        owned,{" "}
                                                        <span className="font-mono text-[color:var(--wf-text)]">
                                                            {offerStats.unknownShown.toLocaleString()}
                                                        </span>{" "}
                                                        untracked)
                                                    </>
                                                ) : null}
                                                .
                                            </div>

                                            {offerStats.unverifiedRankShown > 0 ? (
                                                <div className="mt-3 rounded-xl border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-3 py-2 text-xs text-[color:var(--wf-warning)]">
                                                    {offerStats.unverifiedRankShown.toLocaleString()} offering
                                                    {offerStats.unverifiedRankShown === 1 ? "" : "s"} in view have{" "}
                                                    <strong>Rank requirement unverified</strong> and are excluded from{" "}
                                                    <em>Rank eligible</em> until verified.
                                                </div>
                                            ) : null}

                                            <div className="mt-4">
                                                <div className="mb-2 text-xs font-medium text-[color:var(--wf-text-muted)]">
                                                    Total Cost (Filtered)
                                                </div>
                                                {renderCostSummaryBlocks(offerSumFiltered)}
                                            </div>

                                            <div className="mt-4">
                                                <div className="mb-2 text-xs font-medium text-[color:var(--wf-text-muted)]">
                                                    Total Cost (Filtered, Unowned Only)
                                                </div>
                                                {renderCostSummaryBlocks(offerSumUnowned)}
                                            </div>

                                            <div className="mt-4">
                                                <div className="mb-2 text-xs font-medium text-[color:var(--wf-text-muted)]">
                                                    Quick Presets
                                                </div>
                                                <div className="flex flex-col gap-2">
                                                    <button
                                                        type="button"
                                                        className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-left text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                        onClick={() => {
                                                            setOwnedFilter("unowned");
                                                            setSortKey("standingAsc");
                                                        }}
                                                    >
                                                        Plan Purchases (Unowned + lowest cost first)
                                                    </button>

                                                    <button
                                                        type="button"
                                                        className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-left text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                        onClick={() => {
                                                            setQuery("");
                                                            setMaxRank(null);
                                                            setCategoryFilter("all");
                                                            setSelectedVendorId("all");
                                                            setOwnedFilter("all");
                                                            setSortKey("rankAsc");
                                                        }}
                                                    >
                                                        Reset Filters & Sort
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="mt-4 text-[11px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                                Catalog-matched offerings sync directly with Inventory, Mods, Arcanes, and
                                                Codex Dossiers. Unmatched decorations/honoria can be toggled manually.
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            {showStandingEstimate && (
                                                <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 text-xs text-[color:var(--wf-text)]">
                                                    <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                                        Estimated standing remaining to Rank {maxAchievable}
                                                    </div>
                                                    <div className="mt-1 text-[color:var(--wf-text-muted)]">
                                                        {standingToMaxEstimate === undefined ? "Unknown until rank and balance are recorded."
                                                            : `${standingToMaxEstimate.toLocaleString()} standing${estimatedDaysToMax > 0 ? ` (~${estimatedDaysToMax}d at ${dailyCapInfo.cap.toLocaleString()}/day cap)` : ""}`}
                                                    </div>
                                                </div>
                                            )}

                                            <div className="mt-3">
                                                <div className="mb-2 text-xs font-medium text-[color:var(--wf-text-muted)]">
                                                    {playerRank === undefined ? "Unchecked sacrifices" : `Unchecked Sacrifice Rollup (Rank ${playerRank} → Max)`}
                                                </div>
                                                {rankUpIsComplete ? (
                                                    <div className="rounded-xl border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-success)]">
                                                        No sacrifices remaining for the tracked rank.
                                                    </div>
                                                ) : rankUpSum ? (
                                                    renderCostSummaryBlocks(rankUpSum)
                                                ) : (
                                                    <p className="text-xs text-[color:var(--wf-text-muted)]">Record your rank to calculate remaining sacrifices.</p>
                                                )}
                                            </div>

                                            <div className="mt-3 text-[11px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                                Sacrifice checkmarks persist locally per syndicate alongside live inventory
                                                counts.
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default function SyndicateDetailsModal(props: SyndicateDetailsModalProps) {
    if (!props.open) return null;

    const sessionKey = [
        props.entry?.id ?? props.canon?.id ?? props.title,
        props.initialTab,
        props.initialVendorId ?? "all",
        props.initialOwnedFilter ?? "all",
        props.initialSortKey ?? "rankAsc",
        props.initialMaxRank ?? "all",
        props.initialQuery ?? "",
    ].join("::");

    return <SyndicateDetailsDialog key={sessionKey} {...props} />;
}
