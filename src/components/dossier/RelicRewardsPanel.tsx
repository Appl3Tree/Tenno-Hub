import { useMemo, useState } from "react";
import { evaluateCatalogRecordEligibility } from "../../domain/catalog/acquisitionEligibility";
import { getObservedMarketQuoteFreshness } from "../../domain/catalog/relicAvailability";
import {
    getRelicDossierData,
    type RelicDossierAvailabilityLabel,
    type RelicDossierData,
} from "../../domain/dossier/dossierCrossRefs";
import {
    expectedPlatPerRelic,
    REFINEMENT_DEFINITIONS,
    type RefinementTier,
    type RelicRewardPriceLookup,
} from "../../domain/logic/relicEfficiency";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import {
    formatMarketPriceTooltip,
    formatPlatPrice,
    lookupMarketPrice,
    useMarketPrices,
    type MarketPriceIndex,
} from "../../lib/warframeMarket";
import type { VaultTrader } from "../../lib/worldStateCache";
import { useTrackerStore } from "../../store/store";
import { CatalogThumb } from "../media/CatalogThumb";
import {
    DOSSIER_BUTTON,
    DOSSIER_CONTROL,
    DOSSIER_HAIRLINE,
    DOSSIER_ROWS,
    DossierCrossLink,
    DossierSection,
    DossierStatus,
    type DossierSectionProps,
} from "./ContextualCrossRefSections";

const AVAILABILITY_TONE: Record<RelicDossierAvailabilityLabel, string> = {
    "Evergreen (Perita)": "text-[color:var(--wf-success)]",
    Active: "text-[color:var(--wf-success)]",
    Vaulted: "text-[color:var(--wf-text-muted)]",
    "Prime Resurgence": "text-[color:var(--wf-info)]",
    "Available via Palladino": "text-[color:var(--wf-info)]",
    Baro: "text-[color:var(--wf-warning)]",
    Retired: "text-[color:var(--wf-text-muted)]",
    "Availability unverified": "text-[color:var(--wf-text-muted)]",
};
const RARITIES = ["Common", "Uncommon", "Rare"] as const;
const qty = new Intl.NumberFormat("en-US");
const chance = new Intl.NumberFormat("en-US", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });

function initialRefinement(catalogId: string): RefinementTier {
    if (/Silver$|\sExceptional$/i.test(catalogId)) return "Exceptional";
    if (/Gold$|\sFlawless$/i.test(catalogId)) return "Flawless";
    if (/Platinum$|\sRadiant$/i.test(catalogId)) return "Radiant";
    return "Intact";
}

export type RelicRewardsView = { refinement: RefinementTier; share: "solo" | "squad4" };

type RelicViewProps = {
    view?: RelicRewardsView;
    defaultView?: RelicRewardsView;
    onViewChange?: (next: RelicRewardsView) => void;
};

export function RelicRewardsPanel({ catalogId, userState, onNavigate, vaultTrader, marketIndex, ...viewProps }: DossierSectionProps & RelicViewProps & {
    vaultTrader?: VaultTrader | null;
    marketIndex?: MarketPriceIndex | null;
}) {
    const state = useTrackerStore((store) => userState === undefined ? store.state : userState);
    const liveMarketIndex = useMarketPrices();
    const effectiveMarketIndex = marketIndex === undefined ? liveMarketIndex : marketIndex;
    const preferences = useFarmingPlannerPreferences();
    const data = useMemo(
        () => evaluateCatalogRecordEligibility(catalogId).isPlayable
            ? getRelicDossierData(catalogId, state, vaultTrader, preferences) : null,
        [catalogId, state, vaultTrader, preferences],
    );
    return data
        ? <RelicRewards key={catalogId} data={data} catalogId={catalogId} onNavigate={onNavigate} marketIndex={effectiveMarketIndex} {...viewProps} />
        : null;
}

function RelicRewards({ data, catalogId, onNavigate, marketIndex, view, defaultView, onViewChange }: RelicViewProps & {
    data: RelicDossierData;
    catalogId: string;
    onNavigate: DossierSectionProps["onNavigate"];
    marketIndex: MarketPriceIndex | null;
}) {
    const [ownView, setOwnView] = useState<RelicRewardsView>(() => defaultView ?? { refinement: initialRefinement(catalogId), share: "solo" });
    const { refinement: selectedRefinement, share } = view ?? ownView;
    const refinement: RefinementTier = data.isRefinable ? selectedRefinement : "Intact";
    const updateView = (next: RelicRewardsView) => {
        if (!view) setOwnView(next);
        onViewChange?.(next);
    };
    const rewardLookup = useMemo<RelicRewardPriceLookup>(
        () => (reward) => lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName }),
        [marketIndex],
    );
    const expectedPlat = useMemo(
        () => marketIndex ? expectedPlatPerRelic(data.rewards, refinement, rewardLookup) : null,
        [data.rewards, marketIndex, refinement, rewardLookup],
    );
    const [nowMs] = useState(() => Date.now());
    const hasObservedPlat = Boolean(expectedPlat && expectedPlat.expectedPlat > 0);
    const { isStale, snapshotLabel } = getObservedMarketQuoteFreshness(marketIndex, nowMs);
    const heldWhileNotFarmable = (data.rawAvailabilityStatus === "vaulted" || data.rawAvailabilityStatus === "retired")
        && data.stockRecorded
        && data.ownedRelicCount > 0;
    const traceCost = REFINEMENT_DEFINITIONS.find((entry) => entry.tier === refinement)?.traces ?? 0;

    return (
        <DossierSection title="Relic Rewards">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                        <span className={`rounded-sm border px-1.5 py-0.5 text-xs font-medium ${DOSSIER_HAIRLINE} ${AVAILABILITY_TONE[data.availability]}`}>{data.availability}</span>
                        {!data.isRefinable && <span className={`rounded-sm border px-1.5 py-0.5 text-xs font-medium ${DOSSIER_HAIRLINE} text-[color:var(--wf-text-muted)]`}>Unrefinable</span>}
                        <span className="tabular-nums">{data.stockRecorded ? `Owned Relics: ${qty.format(data.ownedRelicCount)}` : "Relic stock unrecorded"}</span>
                    </div>
                    {heldWhileNotFarmable && (
                        <p className="text-xs text-[color:var(--wf-text-muted)]">Not currently farmable — owned copies can still be opened in Void Fissures.</p>
                    )}
                    {data.isRefinable && data.ownedRelicCount > 0 && (
                        <ul aria-label="Owned relics by refinement" className="flex flex-wrap gap-x-3 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                            {REFINEMENT_DEFINITIONS.map(({ tier }) => data.ownedByRefinement[tier] > 0 && (
                                <li key={tier}>{tier} ×{qty.format(data.ownedByRefinement[tier])}</li>
                            ))}
                        </ul>
                    )}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                    {data.isRefinable && (
                        <label className="grid gap-1 text-xs text-[color:var(--wf-text-muted)]">Refinement
                            <select className={DOSSIER_CONTROL} value={refinement} onChange={(event) => updateView({ refinement: event.target.value as RefinementTier, share })}>
                                {REFINEMENT_DEFINITIONS.map(({ tier }) => <option key={tier} value={tier}>{tier}</option>)}
                            </select>
                        </label>
                    )}
                    <div role="group" aria-label="Relic share size" className="flex gap-1">
                        <button type="button" className={DOSSIER_BUTTON} aria-pressed={share === "solo"} onClick={() => updateView({ refinement, share: "solo" })}>Solo</button>
                        <button type="button" className={DOSSIER_BUTTON} aria-pressed={share === "squad4"} onClick={() => updateView({ refinement, share: "squad4" })}>4-Player Share</button>
                    </div>
                </div>
            </div>
            <p className="text-xs text-[color:var(--wf-text-muted)]">
                {share === "squad4"
                    ? "Possible rewards from opening this relic (not items you own). 4-Player Share uses independent squad odds 1 − (1 − p)⁴ assuming all four players run the same relic and refinement."
                    : "Possible rewards from opening this relic (not items you own). Owned badges reflect copies already in your inventory; Solo drop chance is per single relic opened."}
            </p>
            <table className={`w-full border-y ${DOSSIER_HAIRLINE}`}>
                <caption className="sr-only">Drop Table · {refinement} · {share === "solo" ? "Solo" : "4-Player Share"}</caption>
                <thead className={`border-b ${DOSSIER_HAIRLINE} text-xs text-[color:var(--wf-text-muted)]`}>
                    <tr>
                        <th scope="col" className="py-2 text-left font-medium">Possible Reward</th>
                        <th scope="col" className="pl-2 text-right font-medium">Primary Value</th>
                        <th scope="col" className="pl-2 text-right font-medium">Drop Chance <span className="block sm:inline">/ run</span></th>
                    </tr>
                </thead>
                <tbody className={DOSSIER_ROWS}>
                    {RARITIES.flatMap((rarity) => data.rewardsByRarity[rarity].map((reward, index) => {
                        const parent = reward.parentPrime;
                        const isForma = /forma\s+blueprint/i.test(reward.itemName);
                        const price = !isForma && marketIndex
                            ? lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName })
                            : null;
                        const validQuote = price && price.avgPrice !== null && price.avgPrice > 0 ? price : null;
                        return (
                            <tr key={`${rarity}:${index}`}>
                                <th scope="row" className="py-1.5 text-left font-normal">
                                    <div className="flex items-start gap-2">
                                        <CatalogThumb name={reward.itemName} catalogId={reward.catalogId} entityKind={reward.ref?.kind} size="xs" alt="" className="mt-1 shrink-0" />
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-baseline gap-x-1.5">
                                                <DossierCrossLink detailRef={reward.ref} onNavigate={onNavigate}>{reward.itemName}</DossierCrossLink>
                                                {reward.quantity > 1 && <span className="text-xs font-medium tabular-nums text-[color:var(--wf-text-muted)]">×{qty.format(reward.quantity)}</span>}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-x-2 text-xs text-[color:var(--wf-text-muted)]">
                                                <span>{rarity}</span>
                                                {parent && parent.catalogId !== reward.catalogId && <DossierCrossLink detailRef={parent.ref} onNavigate={onNavigate}>{parent.name}</DossierCrossLink>}
                                                {!isForma && marketIndex ? (
                                                    validQuote ? (
                                                        <span
                                                            className="tabular-nums text-[color:var(--wf-accent-text)]"
                                                            title={formatMarketPriceTooltip(validQuote, marketIndex.generatedAtIso)}
                                                        >
                                                            Observed quote ~{formatPlatPrice(validQuote.avgPrice!)}{isStale ? " (stale)" : ""}
                                                        </span>
                                                    ) : (
                                                        <span>No recent quote</span>
                                                    )
                                                ) : null}
                                            </div>
                                            <DossierStatus owned={reward.partOwnedCount} mastered={parent?.mastered} activeGoal={reward.partInActiveGoals || parent?.inActiveGoals} />
                                        </div>
                                    </div>
                                </th>
                                <td className="whitespace-nowrap pl-2 text-right text-xs tabular-nums sm:text-sm">{qty.format(reward.ducats)} Ducats</td>
                                <td className="whitespace-nowrap pl-2 text-right text-xs font-semibold tabular-nums text-[color:var(--wf-text-strong)] sm:text-sm">{chance.format(reward.oddsByRefinement[refinement][share])}</td>
                            </tr>
                        );
                    }))}
                </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                <span>
                    Primary value ({refinement}{data.isRefinable ? ` · ${traceCost} Void Traces` : ""}): ~{data.expectedDucatsByRefinement[refinement].toFixed(1)} Ducats / relic
                </span>
                <span>
                    {hasObservedPlat && expectedPlat ? (
                        <>
                            {isStale ? "Stale observed quote" : "Observed quote"} (warframe.market): ~{formatPlatPrice(expectedPlat.expectedPlat)}/relic
                            {" "}({expectedPlat.pricedSlots}/{expectedPlat.tradableSlots} tradable drops{snapshotLabel ? ` · ${snapshotLabel}` : ""})
                        </>
                    ) : (
                        "Observed quote (warframe.market): No recent quote"
                    )}
                </span>
            </div>
        </DossierSection>
    );
}
