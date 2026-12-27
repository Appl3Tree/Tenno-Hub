import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useShallow } from "zustand/react/shallow";
import IconCommon from "../assets/rarity/IconCommon.png";
import IconRare from "../assets/rarity/IconRare.png";
import IconUncommon from "../assets/rarity/IconUncommon.png";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { useTrackerStore } from "../store/store";
import { getAllRelics, scoreRelicsForItems, type RelicEntry, type RelicReward } from "../domain/catalog/relicCatalog";
import {
    formatRelicAvailabilityLabel,
    getObservedMarketQuoteFreshness,
    type RelicAvailabilityStatus,
} from "../domain/catalog/relicAvailability";
import { getRecordedOwnedStock } from "../domain/catalog/catalogIdentity";
import { getOwnedCountForCatalogId } from "../domain/goals/catalogGoals";
import { getReconciledRelicAvailabilityStatus } from "../domain/logic/acquisitionAvailability";
import { buildRelicGoalItemIds } from "../domain/logic/relicGoalExpansion";
import { isGoalActive, normalizeSharedCatalogGoals } from "../domain/logic/goalLeafPlan";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { getOwnedRelicCount, getRelicInventoryIds } from "../domain/items/relicInventory";
import {
    REFINEMENT_DEFINITIONS,
    calculateRelicEfficiency,
    expectedDucatsPerRelic,
    expectedPlatPerRelic,
    getRefinementDefinition,
    recommendRefinement,
    resolveRelicRewardDucats,
    type RefinementTier,
    type RelicRarity,
    type RelicRewardPriceLookup,
} from "../domain/logic/relicEfficiency";
import {
    formatMarketPriceTooltip,
    formatPlatPrice,
    lookupMarketPrice,
    useMarketPrices,
    type MarketPriceIndex,
} from "../lib/warframeMarket";
import { getSearchDetailRefForCatalogId } from "../domain/search/catalogDetailRef";
import { openSearchDetailFromWorkspace } from "../domain/search/searchDetailNavigation";
import { useVaultTraderData } from "../lib/useVaultTraderData";
import { getPendingRelicSearch } from "../store/starChartNav";
import { useWorldStateData, useWorldStateNow } from "../lib/useWorldStateData";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { isWorldStateEntryActive, type Fissure, type VaultTrader } from "../lib/worldStateCache";
import { RelicAcquisitionMethods } from "../components/acquisition/RelicAcquisitionMethods";
import { InfoHint } from "../ui/components/InfoHint";
import { hasOpenAccessibleDialogs } from "../ui/hooks/useAccessibleDialog";
import { RelicRewardLink } from "./relics/RelicRewardName";
import {
    WorkspaceCommandBar,
    WorkspaceEmptyState,
    WorkspaceHero,
    WorkspacePillButton,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";

const RelicFarming = lazy(() => import("./relics/RelicFarming"));
const VoidTraceCalc = lazy(() => import("./relics/VoidTraceCalc"));

const EMPTY_BOOLEAN_RECORD: Record<string, boolean> = {};
const EMPTY_NUMBER_RECORD: Record<string, number> = {};
const EMPTY_LIST: never[] = [];
const RELIC_NAME_COLLATOR = new Intl.Collator();
const RELIC_VISIBLE_PAGE_SIZE = 36;
const FOCUS_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]";

let cachedSortedAllRelics: RelicEntry[] | null = null;
function getSortedAllRelics(): RelicEntry[] {
    if (!cachedSortedAllRelics) {
        cachedSortedAllRelics = getAllRelics()
            .slice()
            .sort((a, b) => RELIC_NAME_COLLATOR.compare(a.displayName, b.displayName));
    }
    return cachedSortedAllRelics;
}

let cachedAvailabilityTraderRef: VaultTrader | null | undefined = undefined;
let cachedAvailabilityMap: Map<string, RelicAvailabilityStatus> | null = null;
function getCachedAvailabilityByKey(
    allRelics: RelicEntry[],
    vaultTrader: VaultTrader | null | undefined,
): Map<string, RelicAvailabilityStatus> {
    if (cachedAvailabilityMap && cachedAvailabilityTraderRef === vaultTrader) {
        return cachedAvailabilityMap;
    }
    cachedAvailabilityTraderRef = vaultTrader;
    cachedAvailabilityMap = new Map(
        allRelics.map((relic) => [relic.key, getReconciledRelicAvailabilityStatus(relic.key, vaultTrader)] as const),
    );
    return cachedAvailabilityMap;
}
const ERA_FILTERS = ["all", "lith", "meso", "neo", "axi", "requiem"] as const;
type EraFilter = typeof ERA_FILTERS[number];
type PlannerTab = "goals" | "farming" | "traces";
type FissureDifficultyFilter = "all" | "normal" | "steelPath";

type RelicFilters = {
    era: EraFilter;
    goalOnly: boolean;
    search: string;
    showVaulted: boolean;
    ownedOnly: boolean;
};

const BROWSE_ALL_FILTERS: RelicFilters = { era: "all", goalOnly: false, search: "", showVaulted: true, ownedOnly: false };

const RARITY_ICONS: Record<RelicRarity, string> = { Rare: IconRare, Uncommon: IconUncommon, Common: IconCommon };
const RARITY_RANK: Record<RelicRarity, number> = { Rare: 3, Uncommon: 2, Common: 1 };
const REFINEMENT_SUFFIXES = ["Bronze", "Silver", "Gold", "Platinum"] as const;

function tierClass(tier: string): string {
    const colors: Record<string, string> = {
        Lith: "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
        Meso: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
        Neo: "border-[color:var(--wf-accent-primary)]/40 bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
        Axi: "border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]",
        Requiem: "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
        Omnia: "border-[color:var(--wf-accent-teal)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-accent-teal)]",
    };
    return colors[tier] ?? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}

function availabilityClass(status: RelicAvailabilityStatus): string {
    if (status === "available") return "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]";
    if (status === "prime_resurgence") return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]";
    if (status === "baro") return "border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]";
    if (status === "vaulted" || status === "retired") return "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]";
    return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}

function formatCountdown(expiry: string | undefined, now: number): string | null {
    if (!expiry) return null;
    const ms = Date.parse(expiry) - now;
    if (!Number.isFinite(ms) || ms <= 0) return null;
    const hours = Math.floor(ms / 3_600_000);
    const minutes = Math.floor((ms % 3_600_000) / 60_000);
    return hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function highlight(text: string, query: string): ReactNode {
    const needle = query.trim();
    if (!needle) return text;
    const lower = text.toLowerCase();
    const q = needle.toLowerCase();
    const pieces: ReactNode[] = [];
    let start = 0;
    let index = lower.indexOf(q);
    while (index >= 0) {
        if (index > start) pieces.push(text.slice(start, index));
        pieces.push(
            <mark key={`${index}-${index + needle.length}`} className="rounded bg-[color:var(--wf-warning-soft)] px-0.5 text-[color:var(--wf-accent-gold)]">
                {text.slice(index, index + needle.length)}
            </mark>,
        );
        start = index + needle.length;
        index = lower.indexOf(q, start);
    }
    if (pieces.length === 0) return text;
    if (start < text.length) pieces.push(text.slice(start));
    return pieces;
}

function RewardRow({
    reward,
    refinement,
    goal,
    search,
    marketIndex,
    rewardLookup,
    ownedRewardCount,
    quoteIsStale,
}: {
    reward: RelicReward;
    refinement: RefinementTier;
    goal: boolean;
    search: string;
    marketIndex: MarketPriceIndex | null;
    rewardLookup: RelicRewardPriceLookup;
    ownedRewardCount: number;
    quoteIsStale: boolean;
}) {
    const rate = getRefinementDefinition(refinement).rates[reward.rarity] * 100;
    const isForma = /forma\s+blueprint/i.test(reward.itemName);
    const ducats = isForma ? 0 : resolveRelicRewardDucats(reward, rewardLookup);
    const marketPrice = !isForma && marketIndex
        ? lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName })
        : null;
    const price = marketPrice?.avgPrice;

    return (
        <div
            className={`flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-1 text-xs ${
                goal
                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                    : "border-transparent bg-[color:var(--wf-surface-soft)]/50"
            }`}
        >
            <img src={RARITY_ICONS[reward.rarity]} alt={`${reward.rarity} rarity`} className="h-4 w-4 shrink-0" />
            <CatalogThumb
                catalogId={reward.catalogId}
                name={reward.itemName}
                batchCount={reward.quantity}
                size="xs"
            />
            <div className="min-w-0 flex-1">
                <RelicRewardLink
                    reward={reward}
                    label={highlight(reward.itemName, search)}
                    className={`block w-full font-medium ${goal ? "text-[color:var(--wf-text-strong)]" : "text-[color:var(--wf-text)]"}`}
                />
            </div>
            <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                {ownedRewardCount > 0 ? (
                    <span
                        className="rounded border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-1 py-px text-[10px] font-semibold text-[color:var(--wf-success)]"
                        title={`You already own ${ownedRewardCount} cop${ownedRewardCount === 1 ? "y" : "ies"} of this reward item`}
                    >
                        Owned ×{ownedRewardCount}
                    </span>
                ) : null}
                {ducats > 0 ? (
                    <span className="text-[color:var(--wf-accent-gold)]" title={`Primary in-game value: ${ducats} Ducats`}>
                        {ducats}D
                    </span>
                ) : null}
                {marketPrice && price != null && price >= 0 ? (
                    <a
                        href={marketPrice.marketUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={`${quoteIsStale ? "Stale observed quote — " : "Observed quote — "}${formatMarketPriceTooltip(marketPrice, marketIndex?.generatedAtIso)}`}
                        className={`inline-flex min-h-11 items-center rounded border border-[color:var(--wf-accent-border)]/60 bg-[color:var(--wf-accent-soft)] px-1 text-[10px] font-semibold text-[color:var(--wf-accent-text)] hover:underline sm:min-h-6 ${FOCUS_CLASS}`}
                    >
                        ~{formatPlatPrice(price)}{quoteIsStale ? "*" : ""}
                    </a>
                ) : null}
                <span className="text-[color:var(--wf-text-muted)]" title={`Single-relic ${refinement} drop chance`}>
                    {rate.toFixed(2)}%
                </span>
            </div>
        </div>
    );
}

function getRefinementInventoryIds(relicKey: string): Array<{ tier: RefinementTier; id?: string }> {
    const [tier, name] = relicKey.toLowerCase().split(/\s+/);
    const ids = tier && name ? getRelicInventoryIds(`data:relic/${tier}/${name}`) : [];
    return REFINEMENT_DEFINITIONS.map((entry, index) => ({
        tier: entry.tier,
        id: ids.find((id) => id.endsWith(REFINEMENT_SUFFIXES[index]!)) ?? (index === 0 ? ids[0] : undefined),
    }));
}

function RelicCard({
    relic,
    headingRef,
    goalItems,
    availability,
    ownedCount,
    stockRecorded,
    inventoryCounts,
    inventoryState,
    search,
    showAllByDefault,
    farming,
    onFarm,
    setCount,
    vaultTrader,
    now,
    marketIndex,
    rewardLookup,
}: {
    relic: RelicEntry;
    headingRef?: Ref<HTMLHeadingElement>;
    goalItems: Set<string>;
    availability: RelicAvailabilityStatus;
    ownedCount: number;
    stockRecorded: boolean;
    inventoryCounts: Record<string, number>;
    inventoryState: { counts: Record<string, number> };
    search: string;
    showAllByDefault: boolean;
    farming: boolean;
    onFarm: () => void;
    setCount: (id: string, count: number) => void;
    vaultTrader: VaultTrader | null;
    now: number;
    marketIndex: MarketPriceIndex | null;
    rewardLookup: RelicRewardPriceLookup;
}) {
    const [trackedGlobalExpand, setTrackedGlobalExpand] = useState(showAllByDefault);
    const [localExpanded, setLocalExpanded] = useState<boolean | null>(null);
    if (showAllByDefault !== trackedGlobalExpand) {
        setTrackedGlobalExpand(showAllByDefault);
        setLocalExpanded(null);
    }
    const expanded = localExpanded ?? showAllByDefault;
    const headingId = useId();
    const recommendationId = useId();
    const otherRewardsId = useId();
    const rewardTriggerRef = useRef<HTMLButtonElement>(null);

    const [refinement, setRefinement] = useState<RefinementTier>("Intact");
    const refinementIds = getRefinementInventoryIds(relic.key);
    const activeId = refinementIds.find((entry) => entry.tier === refinement)?.id ?? refinementIds.find((entry) => entry.id)?.id;
    const [relicTier, relicCode] = relic.key.trim().toLowerCase().split(/\s+/);
    const fallbackRelicId = relicTier && relicCode ? `data:relic/${relicTier}/${relicCode}` : relic.key;
    const decrementTarget = (() => {
        if (activeId && Math.max(0, Math.floor(Number(inventoryCounts[activeId] ?? 0))) > 0) return activeId;
        return refinementIds.find((entry) => entry.id && Math.max(0, Math.floor(Number(inventoryCounts[entry.id] ?? 0))) > 0)?.id;
    })();
    const decrementCount = decrementTarget ? Math.max(0, Math.floor(Number(inventoryCounts[decrementTarget] ?? 0))) : 0;
    const activeOwned = activeId ? Math.max(0, Math.floor(Number(inventoryCounts[activeId] ?? 0))) : 0;

    const goalRewards = relic.rewards.filter((reward) => reward.catalogId !== null && goalItems.has(reward.catalogId));
    const otherRewards = relic.rewards.filter((reward) => !goalRewards.includes(reward));

    const targetPool = goalRewards.length > 0 ? goalRewards : relic.rewards;
    const rarestTarget = targetPool
        .slice()
        .sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity])[0];
    const recommendation = rarestTarget ? recommendRefinement(rarestTarget.rarity) : null;
    const soloEff = rarestTarget ? calculateRelicEfficiency(refinement, rarestTarget.rarity, 1) : null;
    const squadEff = rarestTarget ? calculateRelicEfficiency(refinement, rarestTarget.rarity, 4) : null;
    const expectedDucats = expectedDucatsPerRelic(relic.rewards, refinement, rewardLookup);
    const intactDucats = refinement === "Intact" ? expectedDucats : expectedDucatsPerRelic(relic.rewards, "Intact", rewardLookup);
    const expectedPlat = marketIndex ? expectedPlatPerRelic(relic.rewards, refinement, rewardLookup) : null;
    const intactPlat = marketIndex && refinement !== "Intact" ? expectedPlatPerRelic(relic.rewards, "Intact", rewardLookup) : null;
    const relicMarketPrice = marketIndex
        ? lookupMarketPrice(marketIndex, { name: `${relic.displayName} ${refinement}` })
          ?? lookupMarketPrice(marketIndex, { name: `${relic.displayName} Intact` })
        : null;
    const quotedRelicPrice = relicMarketPrice?.avgPrice;
    const { isStale: quoteIsStale, snapshotLabel } = getObservedMarketQuoteFreshness(marketIndex, now);

    const resurgenceCountdown = formatCountdown(vaultTrader?.expiry, now);
    const resurgenceOffer = availability === "prime_resurgence" && vaultTrader && isWorldStateEntryActive(vaultTrader, now)
        ? vaultTrader.inventory.find((item) => new RegExp(`\\b${relic.tier}\\s+${relic.relicName}\\b`, "i").test(item.item ?? item.uniqueName ?? ""))
        : null;
    const ayaCostLabel = resurgenceOffer?.credits && resurgenceOffer.credits > 0 ? `${resurgenceOffer.credits} Aya` : "1 Aya";
    const statusText = availability === "baro"
        ? "Baro Rotation"
        : formatRelicAvailabilityLabel(availability, relic.key);
    const heldWhileNotFarmable = (availability === "vaulted" || availability === "retired") && stockRecorded && ownedCount > 0;

    return (
        <article
            aria-labelledby={headingId}
            className={`flex min-w-0 flex-col rounded-2xl border p-4 shadow-[var(--wf-shadow-panel)] ${
                availability === "vaulted" || availability === "retired"
                    ? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"
                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)]"
            }`}
        >
            <header className="flex min-w-0 flex-wrap items-center gap-2">
                <CatalogThumb
                    catalogId={activeId ?? fallbackRelicId}
                    name={relic.displayName}
                    refinement={refinement}
                    size="sm"
                />
                <span className={`shrink-0 rounded-md border px-2 py-1 text-[10px] font-bold uppercase ${tierClass(relic.tier)}`}>
                    {relic.tier}
                </span>
                <h3 id={headingId} ref={headingRef} tabIndex={-1} className={`min-w-0 flex-1 truncate rounded text-sm font-semibold text-[color:var(--wf-text-strong)] ${FOCUS_CLASS}`}>
                    {highlight(relic.displayName, search)}
                </h3>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${availabilityClass(availability)}`}>
                    {statusText}
                </span>
                {availability === "prime_resurgence" && resurgenceCountdown ? (
                    <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--wf-accent-text)]">
                        {ayaCostLabel} · {resurgenceCountdown}
                    </span>
                ) : null}
                {(farming || (availability !== "vaulted" && availability !== "retired" && (availability === "available" || relic.missions.length > 0))) ? (
                    <button
                        type="button"
                        aria-pressed={farming}
                        onClick={onFarm}
                        className={`min-h-10 shrink-0 rounded-full border px-3 text-xs font-semibold transition-colors ${
                            farming
                                ? "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                        }`}
                    >
                        {farming ? "✓ Farming" : "+ Farm"}
                    </button>
                ) : null}
            </header>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-[color:var(--wf-border-subtle)] pb-3">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Stock</span>
                <button
                    type="button"
                    aria-label={`Decrease owned ${relic.displayName}`}
                    disabled={!decrementTarget || ownedCount <= 0}
                    onClick={() => decrementTarget && setCount(decrementTarget, Math.max(0, decrementCount - 1))}
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-base font-medium text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                    −
                </button>
                <span
                    className="min-w-8 text-center font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]"
                    title={stockRecorded
                        ? `${activeOwned} ${refinement} · ${ownedCount} total across all refinements`
                        : "Relic stock unrecorded — use + to record owned copies"}
                >
                    {stockRecorded ? ownedCount : "Unrecorded"}
                </span>
                <button
                    type="button"
                    aria-label={`Increase owned ${relic.displayName}`}
                    disabled={!activeId}
                    onClick={() => activeId && setCount(activeId, activeOwned + 1)}
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-base font-medium text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                    +
                </button>
                {stockRecorded && ownedCount > activeOwned ? (
                    <span className="text-[11px] text-[color:var(--wf-text-dim)]">({activeOwned} {refinement})</span>
                ) : null}
                {heldWhileNotFarmable ? (
                    <span
                        className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)]"
                        title="Owned copies can still be opened in Void Fissures, even though this relic is not currently farmable."
                    >
                        Held · not farmable
                    </span>
                ) : null}
                <div className="ml-auto flex flex-wrap items-center justify-end gap-2 font-mono text-[11px] tabular-nums">
                    <span
                        className="text-[color:var(--wf-accent-gold)]"
                        title={`Primary in-game value: expected Ducats per ${refinement} relic (exact per-part Ducats)`}
                    >
                        ~{expectedDucats.toFixed(1)}D
                        {refinement !== "Intact" ? (
                            <span className="ml-1 text-[color:var(--wf-text-dim)]">(Intact ~{intactDucats.toFixed(1)}D)</span>
                        ) : null}
                    </span>
                    {expectedPlat ? (
                        <span
                            className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-accent-text)]"
                            title={`${quoteIsStale ? "Stale observed quote" : "Observed quote"} from warframe.market (${expectedPlat.pricedSlots}/${expectedPlat.tradableSlots} tradable drops quoted${snapshotLabel ? ` · ${snapshotLabel}` : ""})`}
                        >
                            {quoteIsStale ? "Stale" : "Observed"} ~{formatPlatPrice(expectedPlat.expectedPlat)}/run
                            {refinement !== "Intact" && intactPlat ? (
                                <span className="ml-1 font-normal text-[color:var(--wf-text-muted)]">
                                    (Intact ~{formatPlatPrice(intactPlat.expectedPlat)})
                                </span>
                            ) : null}
                        </span>
                    ) : (
                        <span className="text-[color:var(--wf-text-dim)]" title="No recent observed warframe.market quote for this relic's tradable drops">
                            No recent quote
                        </span>
                    )}
                    {relicMarketPrice && quotedRelicPrice != null && quotedRelicPrice >= 0 ? (
                        <a
                            href={relicMarketPrice.marketUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={`Observed unopened relic quote — ${formatMarketPriceTooltip(relicMarketPrice, marketIndex?.generatedAtIso)}`}
                            className="text-[color:var(--wf-text-muted)] underline-offset-2 hover:text-[color:var(--wf-accent-text)] hover:underline"
                        >
                            Relic ~{formatPlatPrice(quotedRelicPrice)}{quoteIsStale ? "*" : ""}
                        </a>
                    ) : null}
                </div>
            </div>

            <div role="group" aria-label={`Refinement for ${relic.displayName}`} className="mt-3 flex flex-wrap items-center gap-1.5">
                <span aria-hidden="true" className="mr-0.5 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Refinement</span>
                {REFINEMENT_DEFINITIONS.map((entry) => (
                    <button
                        key={entry.tier}
                        type="button"
                        aria-pressed={refinement === entry.tier}
                        aria-describedby={recommendation?.tier === entry.tier ? recommendationId : undefined}
                        onClick={() => setRefinement(entry.tier)}
                        className={`min-h-11 rounded-full border px-2.5 text-xs transition-colors ${FOCUS_CLASS} ${
                            refinement === entry.tier
                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] font-semibold text-[color:var(--wf-selection-text)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                        }`}
                    >
                        {entry.tier}
                    </button>
                ))}
                {recommendation ? (
                    <span id={recommendationId} title={recommendation.reason} className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)]">
                        Recommended: {recommendation.tier}<span className="sr-only">. {recommendation.reason}</span>
                    </span>
                ) : null}
            </div>

            {rarestTarget && soloEff && squadEff ? (
                <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                    <span className="font-semibold text-[color:var(--wf-text-strong)]">{rarestTarget.rarity} target ({refinement}):</span>{" "}
                    Solo {(soloEff.perRunProbability * 100).toFixed(1)}%/run (~{soloEff.expectedRuns.toFixed(1)} runs, {Math.round(soloEff.expectedTracesPerPlayer).toLocaleString()} Void Traces) ·{" "}
                    4-player {refinement === "Radiant" ? "Radshare" : `${refinement} share`} (independent, 4× {refinement}): {(squadEff.perRunProbability * 100).toFixed(1)}%/run (~{squadEff.expectedRuns.toFixed(1)} runs, {Math.round(squadEff.expectedTracesPerPlayer).toLocaleString()} Void Traces/player)
                </div>
            ) : null}

            <div className="mt-3 space-y-1">
                <div className="flex items-center justify-between gap-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">
                    <span>Possible drops (not owned)</span>
                    <span>Single-relic odds</span>
                </div>
                {goalRewards.map((reward, index) => (
                    <RewardRow
                        key={`goal-${reward.itemName}-${index}`}
                        reward={reward}
                        refinement={refinement}
                        goal
                        search={search}
                        marketIndex={marketIndex}
                        rewardLookup={rewardLookup}
                        ownedRewardCount={reward.catalogId ? getOwnedCountForCatalogId(reward.catalogId, inventoryState) : 0}
                        quoteIsStale={quoteIsStale}
                    />
                ))}
                {goalRewards.length === 0 ? (
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                        No goal rewards in this relic
                    </div>
                ) : null}
                {otherRewards.length > 0 ? (
                    <div onKeyDown={(event) => {
                        if (!expanded || event.key !== "Escape" || event.defaultPrevented || hasOpenAccessibleDialogs()) return;
                        event.preventDefault();
                        setLocalExpanded(false);
                        rewardTriggerRef.current?.focus();
                    }}>
                        <button
                            ref={rewardTriggerRef}
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={otherRewardsId}
                            onClick={() => setLocalExpanded((value) => !(value ?? showAllByDefault))}
                            className={`min-h-11 rounded px-1 text-xs font-medium text-[color:var(--wf-text-muted)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)] ${FOCUS_CLASS}`}
                        >
                            {expanded ? "Hide other possible rewards" : `Show ${otherRewards.length} other possible rewards`}
                        </button>
                        <div id={otherRewardsId} hidden={!expanded} className="space-y-1">
                            {expanded && otherRewards.map((reward, index) => (
                                <RewardRow
                                    key={`other-${reward.itemName}-${index}`}
                                    reward={reward}
                                    refinement={refinement}
                                    goal={false}
                                    search={search}
                                    marketIndex={marketIndex}
                                    rewardLookup={rewardLookup}
                                    ownedRewardCount={reward.catalogId ? getOwnedCountForCatalogId(reward.catalogId, inventoryState) : 0}
                                    quoteIsStale={quoteIsStale}
                                />
                            ))}
                        </div>
                    </div>
                ) : null}
            </div>

            <details className="mt-auto border-t border-[color:var(--wf-border-subtle)] pt-3">
                <summary className={`flex min-h-11 cursor-pointer items-center rounded text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)] ${FOCUS_CLASS}`}>
                    Where to farm
                </summary>
                <div className="mt-2">
                    <RelicAcquisitionMethods relicKey={relic.key} availability={availability} />
                </div>
            </details>
        </article>
    );
}

function MatchingFissuresBanner({
    fissures,
    now,
    difficulty,
    onChangeDifficulty,
}: {
    fissures: Fissure[];
    now: number;
    difficulty: FissureDifficultyFilter;
    onChangeDifficulty: (next: FissureDifficultyFilter) => void;
}) {
    if (fissures.length === 0) return null;
    const filtered = fissures.filter((entry) =>
        difficulty === "all" ? true : difficulty === "steelPath" ? entry.isHard : !entry.isHard,
    );

    return (
        <section className="min-w-0 rounded-2xl border border-[color:var(--wf-info)]/35 bg-[color:var(--wf-info-soft)] p-3.5 shadow-[var(--wf-shadow-panel)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--wf-info)]">
                        Live Matching Void Fissures ({filtered.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                        Active fissures matching your visible/goal relic eras (Omnia fissures accept Lith, Meso, Neo, and Axi — never Requiem).
                    </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                    <WorkspacePillButton label="All" active={difficulty === "all"} onClick={() => onChangeDifficulty("all")} className="min-h-10 text-xs" />
                    <WorkspacePillButton label="Normal" active={difficulty === "normal"} onClick={() => onChangeDifficulty("normal")} className="min-h-10 text-xs" />
                    <WorkspacePillButton label="Steel Path" active={difficulty === "steelPath"} onClick={() => onChangeDifficulty("steelPath")} className="min-h-10 text-xs" />
                </div>
            </div>
            {filtered.length > 0 ? (
                <div className="mt-3 flex max-w-full gap-2.5 overflow-x-auto pb-1">
                    {filtered.map((fissure) => {
                        const countdown = formatCountdown(fissure.expiry, now) ?? fissure.eta;
                        return (
                            <div
                                key={fissure.id}
                                className="w-[225px] shrink-0 rounded-xl border border-[color:var(--wf-info)]/30 bg-[color:var(--wf-surface-1)] px-3 py-2.5 text-xs"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${tierClass(fissure.tier)}`}>
                                        {fissure.tier}{fissure.isStorm ? " Storm" : ""}
                                    </span>
                                    <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                            fissure.isHard
                                                ? "bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                                : "bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        }`}
                                    >
                                        {fissure.isHard ? "Steel Path" : "Normal"}
                                    </span>
                                </div>
                                <div className="mt-1.5 truncate font-semibold text-[color:var(--wf-text-strong)]">{fissure.node}</div>
                                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[color:var(--wf-text-muted)]">
                                    <span className="truncate">{fissure.missionType}</span>
                                    <span className="shrink-0 font-mono tabular-nums text-[color:var(--wf-text-strong)]">{countdown}</span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5 text-xs text-[color:var(--wf-text-muted)]">
                    No active fissures match this difficulty filter right now.
                </div>
            )}
        </section>
    );
}

export default function RelicPlanner() {
    const vaultTrader = useVaultTraderData();
    const worldState = useWorldStateData();
    const marketIndex = useMarketPrices();
    const rewardLookup = useMemo<RelicRewardPriceLookup>(
        () => (reward) => lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName }),
        [marketIndex],
    );
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const now = useWorldStateNow(30_000);

    const { goals, inventory, completedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, setCount } = useTrackerStore(
        useShallow((state) => ({
            goals: state.state.goals ?? EMPTY_LIST,
            inventory: state.state.inventory,
            completedPrereqs: state.state.prereqs?.completed ?? EMPTY_BOOLEAN_RECORD,
            syndicates: state.state.syndicates ?? EMPTY_LIST,
            masteryRank: state.state.player?.masteryRank ?? null,
            nodeCompleted: state.state.missions?.nodeCompleted ?? EMPTY_BOOLEAN_RECORD,
            railjackIntrinsics: state.state.intrinsics?.railjack ?? EMPTY_NUMBER_RECORD,
            setCount: state.setCount,
        })),
    );

    const effectiveCompletedPrereqs = useMemo(
        () => deriveCompletedMap(completedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, inventory.counts ?? EMPTY_NUMBER_RECORD),
        [completedPrereqs, inventory.counts, masteryRank, nodeCompleted, railjackIntrinsics, syndicates],
    );

    const activePlanGoals = useMemo(
        () => normalizeSharedCatalogGoals(goals, completedPrereqs, spoilerProtection).filter(isGoalActive),
        [goals, completedPrereqs, spoilerProtection],
    );
    const goalItemIds = useMemo(
        () => buildRelicGoalItemIds({
            goals: activePlanGoals,
            inventory,
            completedPrereqs: effectiveCompletedPrereqs,
            explicitCompletedPrereqs: completedPrereqs,
            spoilerProtection,
        }),
        [effectiveCompletedPrereqs, completedPrereqs, spoilerProtection, activePlanGoals, inventory],
    );

    const allRelics = useMemo(() => getSortedAllRelics(), []);
    const scoredByKey = useMemo(
        () => new Map(scoreRelicsForItems(goalItemIds).map((entry) => [entry.relic.key, entry] as const)),
        [goalItemIds],
    );
    const goalKeys = useMemo(() => new Set(scoredByKey.keys()), [scoredByKey]);
    const availabilityByKey = useMemo(
        () => getCachedAvailabilityByKey(allRelics, vaultTrader),
        [allRelics, vaultTrader],
    );
    const ownedByKey = useMemo(
        () => new Map(allRelics.map((relic) => [relic.key, getOwnedRelicCount(relic.key, inventory.counts ?? EMPTY_NUMBER_RECORD)] as const)),
        [allRelics, inventory.counts],
    );
    const stockRecordedByKey = useMemo(() => {
        const hasSnapshot = "hasInventorySnapshot" in inventory && inventory.hasInventorySnapshot === true;
        return new Map(allRelics.map((relic) => {
            if (hasSnapshot) return [relic.key, true] as const;
            const [tier, name] = relic.key.toLowerCase().split(/\s+/);
            const ids = tier && name ? getRelicInventoryIds(`data:relic/${tier}/${name}`) : [];
            const recorded = ids.some((id) => getRecordedOwnedStock(id, inventory) !== null);
            return [relic.key, recorded] as const;
        }));
    }, [allRelics, inventory]);
    const hasAnyRelicStockRecorded = useMemo(
        () => [...stockRecordedByKey.values()].some(Boolean),
        [stockRecordedByKey],
    );
    const [tab, setTab] = useState<PlannerTab>("goals");
    const [farmingSelectedKeys, setFarmingSelectedKeys] = useState<Set<string>>(new Set());
    const [{ era, search, goalOnly, showVaulted, ownedOnly, visibleLimit }, setBrowsing] = useState(() => ({
        ...BROWSE_ALL_FILTERS,
        goalOnly: goalKeys.size > 0,
        showVaulted: false,
        visibleLimit: RELIC_VISIBLE_PAGE_SIZE,
    }));
    const searchRef = useRef<HTMLInputElement>(null);
    const firstNewRelicHeading = useRef<HTMLHeadingElement>(null);
    const firstNewRelicIndex = visibleLimit > RELIC_VISIBLE_PAGE_SIZE ? visibleLimit - RELIC_VISIBLE_PAGE_SIZE : -1;

    function changeFilters(patch: Partial<RelicFilters>) {
        setBrowsing((current) => ({ ...current, ...patch, visibleLimit: RELIC_VISIBLE_PAGE_SIZE }));
    }

    useEffect(() => {
        const query = getPendingRelicSearch();
        if (!query) return;
        queueMicrotask(() => {
            setTab("goals");
            setBrowsing({ ...BROWSE_ALL_FILTERS, search: query, visibleLimit: RELIC_VISIBLE_PAGE_SIZE });
        });
    }, []);
    useLayoutEffect(() => {
        if (firstNewRelicIndex !== -1) firstNewRelicHeading.current?.focus();
    }, [firstNewRelicIndex]);
    const [expandAllRewards, setExpandAllRewards] = useState(false);
    const [fissureDifficulty, setFissureDifficulty] = useState<FissureDifficultyFilter>("all");

    const orderedRelics = useMemo(() => {
        if (scoredByKey.size === 0) return allRelics;
        return allRelics
            .slice()
            .sort(
                (a, b) =>
                    (scoredByKey.get(b.key)?.score ?? 0) - (scoredByKey.get(a.key)?.score ?? 0) ||
                    RELIC_NAME_COLLATOR.compare(a.displayName, b.displayName),
            );
    }, [allRelics, scoredByKey]);

    const filteredRelics = useMemo(() => {
        const query = search.trim().toLowerCase();
        return orderedRelics.filter((relic) => {
            const status = availabilityByKey.get(relic.key) ?? "unknown";
            const owned = ownedByKey.get(relic.key) ?? 0;
            if (goalOnly && !goalKeys.has(relic.key)) return false;
            if (ownedOnly && owned <= 0) return false;
            if (!showVaulted && (status === "vaulted" || status === "retired") && owned <= 0) return false;
            if (era !== "all" && relic.tier.toLowerCase() !== era) return false;
            if (!query) return true;
            return relic.displayName.toLowerCase().includes(query)
                || relic.relicName.toLowerCase().includes(query)
                || relic.rewards.some((reward) => reward.itemName.toLowerCase().includes(query));
        });
    }, [availabilityByKey, era, goalKeys, goalOnly, orderedRelics, ownedByKey, ownedOnly, search, showVaulted]);

    const visibleGoalParts = useMemo(() => {
        const parts = new Map<string, string>();
        for (const relic of filteredRelics) {
            for (const reward of relic.rewards) {
                if (reward.catalogId && goalItemIds.has(reward.catalogId)) {
                    parts.set(reward.catalogId, reward.itemName);
                }
            }
        }
        return [...parts.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [filteredRelics, goalItemIds]);

    const matchingFissures = useMemo(() => {
        const explicitEraTier = era === "all" ? null : `${era[0]!.toUpperCase()}${era.slice(1)}`;
        const tiers = explicitEraTier
            ? new Set([explicitEraTier])
            : new Set(
                  filteredRelics.length > 0
                      ? filteredRelics.map((relic) => relic.tier)
                      : [...goalKeys]
                            .map((key) => allRelics.find((relic) => relic.key === key)?.tier)
                            .filter((tier): tier is string => Boolean(tier)),
              );
        const hasOmniaCompatibleTier =
            explicitEraTier === "Requiem"
                ? false
                : tiers.size === 0 || [...tiers].some((tier) => tier !== "Requiem");
        return (worldState?.fissures ?? [])
            .filter((entry) => isWorldStateEntryActive(entry, now))
            .filter((entry) => (entry.tier === "Omnia" && hasOmniaCompatibleTier) || tiers.size === 0 || tiers.has(entry.tier))
            .sort((a, b) => a.tierNum - b.tierNum || Date.parse(a.expiry) - Date.parse(b.expiry));
    }, [allRelics, era, filteredRelics, goalKeys, now, worldState]);

    const activeGoalsCount = activePlanGoals.length;
    const ownedTotal = [...ownedByKey.values()].reduce((sum, value) => sum + value, 0);
    const hiddenVaultedGoalCount = goalOnly
        ? [...goalKeys].filter((key) => {
            const status = availabilityByKey.get(key) ?? "unknown";
            return (status === "vaulted" || status === "retired") && (ownedByKey.get(key) ?? 0) === 0;
        }).length
        : 0;

    return (
        <div className="mx-auto w-full min-w-0 space-y-4">
            <WorkspaceHero
                eyebrow="Orbital Command · Void Relics"
                title="Relic Planner"
                description="Track goal parts, farm the best nodes, and refine relics with Radshare-aware trace planning."
                stats={
                    <>
                        <WorkspaceStat label="Active goals" value={activeGoalsCount} />
                        <WorkspaceStat label="Target parts" value={goalItemIds.size} />
                        <WorkspaceStat label="Goal relics" value={goalKeys.size} />
                        <WorkspaceStat label="Owned relics" value={hasAnyRelicStockRecorded ? ownedTotal.toLocaleString() : "Unrecorded"} />
                        <WorkspaceStat label="Active matching fissures" value={matchingFissures.length} />
                    </>
                }
            />

            <MatchingFissuresBanner
                fissures={matchingFissures}
                now={now}
                difficulty={fissureDifficulty}
                onChangeDifficulty={setFissureDifficulty}
            />

            <WorkspaceSegmented className="w-full max-w-full overflow-x-auto">
                <WorkspaceSegmentedButton active={tab === "goals"} onClick={() => setTab("goals")} className={`min-h-11 flex-1 whitespace-nowrap text-sm ${FOCUS_CLASS}`}>
                    Goal Tracker
                </WorkspaceSegmentedButton>
                <WorkspaceSegmentedButton active={tab === "farming"} onClick={() => setTab("farming")} className={`min-h-11 flex-1 whitespace-nowrap text-sm ${FOCUS_CLASS}`}>
                    Relic Farming{farmingSelectedKeys.size > 0 ? ` (${farmingSelectedKeys.size})` : ""}
                </WorkspaceSegmentedButton>
                <WorkspaceSegmentedButton active={tab === "traces"} onClick={() => setTab("traces")} className={`min-h-11 flex-1 whitespace-nowrap text-sm ${FOCUS_CLASS}`}>
                    Void Trace Calc
                </WorkspaceSegmentedButton>
            </WorkspaceSegmented>

            {tab === "goals" ? (
                <div className="space-y-4">
                    <WorkspaceCommandBar className="p-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <div className="flex items-center gap-1.5">
                                <WorkspacePillButton label="Goal Relics" active={goalOnly} onClick={() => { if (!goalOnly) changeFilters({ goalOnly: true }); }} className="min-h-11 text-xs" />
                                <WorkspacePillButton label="All Relics" active={!goalOnly} onClick={() => { if (goalOnly) changeFilters({ goalOnly: false }); }} className="min-h-11 text-xs" />
                                <InfoHint label="Goal vs All relics">
                                    Goal Relics filters to relics containing rewards from your active goals. All Relics browses the entire relic catalog.
                                </InfoHint>
                            </div>

                            <div className="hidden h-5 w-px bg-[color:var(--wf-border-subtle)] sm:block" />

                            <div className="flex flex-wrap gap-1">
                                {ERA_FILTERS.map((value) => (
                                    <WorkspacePillButton
                                        key={value}
                                        label={value === "all" ? "All" : value[0]!.toUpperCase() + value.slice(1)}
                                        active={era === value}
                                        onClick={() => { if (era !== value) changeFilters({ era: value }); }}
                                        className="min-h-11 px-2.5 text-xs"
                                    />
                                ))}
                            </div>

                            <input
                                ref={searchRef}
                                type="search"
                                value={search}
                                onChange={(event) => changeFilters({ search: event.target.value })}
                                placeholder="Search relics or reward items…"
                                aria-label="Search relics or reward items"
                                className={`min-h-11 min-w-0 flex-1 basis-44 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] ${FOCUS_CLASS}`}
                            />

                            <WorkspacePillButton
                                label={showVaulted ? "Hide Vaulted" : "Show Vaulted"}
                                active={showVaulted}
                                onClick={() => changeFilters({ showVaulted: !showVaulted })}
                                className="min-h-11 text-xs"
                            />
                            <WorkspacePillButton
                                label="Owned Only"
                                active={ownedOnly}
                                onClick={() => changeFilters({ ownedOnly: !ownedOnly })}
                                className="min-h-11 text-xs"
                            />
                            <WorkspacePillButton
                                label={expandAllRewards ? "Collapse Rewards" : "Expand All Rewards"}
                                active={expandAllRewards}
                                onClick={() => setExpandAllRewards((value) => !value)}
                                className="min-h-11 text-xs"
                            />
                        </div>
                    </WorkspaceCommandBar>

                    {activeGoalsCount > 0 ? (
                        <details open className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3.5">
                            <summary className="flex min-h-8 cursor-pointer items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)]">
                                <span>Target Prime Parts Needed ({visibleGoalParts.length})</span>
                            </summary>
                            {visibleGoalParts.length > 0 ? (
                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                    {visibleGoalParts.map(([catalogId, name]) => {
                                        const ref = getSearchDetailRefForCatalogId(catalogId as Parameters<typeof getSearchDetailRefForCatalogId>[0]);
                                        return ref ? (
                                            <button
                                                key={catalogId}
                                                type="button"
                                                onClick={() => openSearchDetailFromWorkspace(ref)}
                                                className="min-h-9 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                                            >
                                                {name}
                                            </button>
                                        ) : (
                                            <span
                                                key={catalogId}
                                                className="inline-flex min-h-9 items-center rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1 text-xs text-[color:var(--wf-accent-text)]"
                                            >
                                                {name}
                                            </span>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                                    No currently visible relics match your goal parts.
                                </p>
                            )}
                        </details>
                    ) : null}

                    {filteredRelics.length === 0 ? (
                        <WorkspaceEmptyState
                            title={goalOnly && activeGoalsCount === 0 ? "No active goals set" : goalOnly && goalKeys.size === 0 ? "No relic-farmable items in active goals" : "No relics match"}
                            description={goalOnly && activeGoalsCount === 0
                                ? "Add goals in the Goals page or switch to All Relics to browse the full catalog."
                                : "Adjust the era, vaulted, owned, or search filters to view matching relics."}
                            actionLabel="Browse All Relics"
                            onAction={() => {
                                searchRef.current?.focus({ preventScroll: true });
                                changeFilters(BROWSE_ALL_FILTERS);
                            }}
                        />
                    ) : (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                                <span role="status">
                                    Showing {Math.min(visibleLimit, filteredRelics.length).toLocaleString()} of {filteredRelics.length.toLocaleString()} relic{filteredRelics.length === 1 ? "" : "s"}
                                    {goalKeys.size > 0 ? " · Goal matches prioritized" : " · Sorted alphabetically"}
                                </span>
                                {!showVaulted && hiddenVaultedGoalCount > 0 ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            searchRef.current?.focus({ preventScroll: true });
                                            changeFilters({ showVaulted: true });
                                        }}
                                        className={`min-h-11 rounded font-medium text-[color:var(--wf-danger)] underline ${FOCUS_CLASS}`}
                                    >
                                        {hiddenVaultedGoalCount} vaulted goal relic{hiddenVaultedGoalCount === 1 ? "" : "s"} hidden (Show)
                                    </button>
                                ) : null}
                            </div>
                            <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                                {filteredRelics.slice(0, visibleLimit).map((relic, index) => (
                                    <RelicCard
                                        key={relic.key}
                                        relic={relic}
                                        headingRef={index === firstNewRelicIndex ? firstNewRelicHeading : undefined}
                                        goalItems={goalItemIds}
                                        availability={availabilityByKey.get(relic.key) ?? "unknown"}
                                        ownedCount={ownedByKey.get(relic.key) ?? 0}
                                        stockRecorded={stockRecordedByKey.get(relic.key) ?? false}
                                        inventoryCounts={inventory.counts ?? EMPTY_NUMBER_RECORD}
                                        inventoryState={inventory}
                                        search={search}
                                        showAllByDefault={expandAllRewards}
                                        farming={farmingSelectedKeys.has(relic.key)}
                                        onFarm={() => setFarmingSelectedKeys((current) => {
                                            const next = new Set(current);
                                            if (next.has(relic.key)) next.delete(relic.key);
                                            else next.add(relic.key);
                                            return next;
                                        })}
                                        setCount={setCount}
                                        vaultTrader={vaultTrader}
                                        now={now}
                                        marketIndex={marketIndex}
                                        rewardLookup={rewardLookup}
                                    />
                                ))}
                            </div>
                            {filteredRelics.length > visibleLimit ? (
                                <div className="flex justify-center pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setBrowsing((current) => ({ ...current, visibleLimit: current.visibleLimit + RELIC_VISIBLE_PAGE_SIZE }))}
                                        className={`min-h-11 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] ${FOCUS_CLASS}`}
                                    >
                                        Show more relics ({Math.min(visibleLimit, filteredRelics.length)} of {filteredRelics.length} shown)
                                    </button>
                                </div>
                            ) : null}
                        </div>
                    )}
                </div>
            ) : null}

            {tab === "farming" ? (
                <Suspense fallback={<WorkspaceEmptyState title="Loading Relic Farming…" />}>
                    <RelicFarming selectedKeys={farmingSelectedKeys} setSelectedKeys={setFarmingSelectedKeys} goalKeys={goalKeys} />
                </Suspense>
            ) : null}

            {tab === "traces" ? (
                <Suspense fallback={<WorkspaceEmptyState title="Loading Void Trace Calc…" />}>
                    <VoidTraceCalc />
                </Suspense>
            ) : null}
        </div>
    );
}
