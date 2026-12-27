export type RelicRarity = "Common" | "Uncommon" | "Rare";
export type RefinementTier = "Intact" | "Exceptional" | "Flawless" | "Radiant";

export type RefinementDefinition = {
    tier: RefinementTier;
    traces: number;
    rates: Record<RelicRarity, number>;
};

export const REFINEMENT_DEFINITIONS: readonly RefinementDefinition[] = [
    { tier: "Intact", traces: 0, rates: { Rare: 0.02, Uncommon: 0.11, Common: 0.2533 } },
    { tier: "Exceptional", traces: 25, rates: { Rare: 0.04, Uncommon: 0.13, Common: 0.2333 } },
    { tier: "Flawless", traces: 50, rates: { Rare: 0.06, Uncommon: 0.17, Common: 0.2 } },
    { tier: "Radiant", traces: 100, rates: { Rare: 0.1, Uncommon: 0.2, Common: 0.1667 } },
];

export type RefinementRecommendation = {
    tier: RefinementTier;
    reason: string;
};

export type RelicEfficiencyResult = {
    tier: RefinementTier;
    rarity: RelicRarity;
    squadSize: number;
    perRunProbability: number;
    expectedRuns: number;
    expectedTracesPerPlayer: number;
};

export type RelicDucatReward = {
    rarity: RelicRarity;
    itemName?: string;
    catalogId?: string | null;
    ducats?: number | null;
};

export type RelicRewardPriceLookup = (reward: RelicDucatReward) => {
    avgPrice?: number | null;
    ducats?: number | null;
} | null | undefined;

const DEFAULT_DUCATS: Record<RelicRarity, number> = { Common: 15, Uncommon: 45, Rare: 100 };
const REFINEMENT_BY_TIER: Record<RefinementTier, RefinementDefinition> = Object.fromEntries(
    REFINEMENT_DEFINITIONS.map((definition) => [definition.tier, definition]),
) as Record<RefinementTier, RefinementDefinition>;

/** Exact standard Warframe relic slot odds, represented as fractions. */
export function getRefinementDefinition(tier: RefinementTier): RefinementDefinition {
    return REFINEMENT_BY_TIER[tier];
}

/** Chance that at least one player receives a target rarity in one Radshare run. */
export function squadHitProbability(tier: RefinementTier, rarity: RelicRarity, squadSize = 1): number {
    const definition = getRefinementDefinition(tier);
    const players = Math.max(1, Math.min(4, Math.floor(squadSize)));
    const p = definition.rates[rarity];
    return 1 - Math.pow(1 - p, players);
}

export function calculateRelicEfficiency(
    tier: RefinementTier,
    rarity: RelicRarity,
    squadSize = 1,
): RelicEfficiencyResult {
    const perRunProbability = squadHitProbability(tier, rarity, squadSize);
    const expectedRuns = 1 / perRunProbability;
    return {
        tier,
        rarity,
        squadSize: Math.max(1, Math.min(4, Math.floor(squadSize))),
        perRunProbability,
        expectedRuns,
        expectedTracesPerPlayer: getRefinementDefinition(tier).traces * expectedRuns,
    };
}

export function expectedRunsToTarget(tier: RefinementTier, rarity: RelicRarity, squadSize = 1): number {
    return calculateRelicEfficiency(tier, rarity, squadSize).expectedRuns;
}

export function recommendRefinement(rarity: RelicRarity): RefinementRecommendation {
    if (rarity === "Rare") return { tier: "Radiant", reason: "Rare parts benefit most from the 10% Radiant slot." };
    if (rarity === "Common") return { tier: "Intact", reason: "Common parts are most likely Intact; save traces for rarer targets." };
    return { tier: "Flawless", reason: "Flawless is the efficient Uncommon midpoint; Radiant trades more traces for higher odds." };
}

export function resolveRelicRewardDucats(
    reward: RelicDucatReward,
    lookup?: RelicRewardPriceLookup,
): number {
    if (/forma\s+blueprint/i.test(reward.itemName ?? "")) return 0;
    if (typeof reward.ducats === "number" && Number.isFinite(reward.ducats) && reward.ducats >= 0) {
        return reward.ducats;
    }
    const lookedUp = lookup?.(reward)?.ducats;
    if (typeof lookedUp === "number" && Number.isFinite(lookedUp) && lookedUp >= 0) {
        return lookedUp;
    }
    return DEFAULT_DUCATS[reward.rarity];
}

/** Expected Ducats from one reward selection using the relic's six-slot table. */
export function expectedDucatsPerRelic(
    rewards: ReadonlyArray<RelicDucatReward>,
    tier: RefinementTier = "Intact",
    lookup?: RelicRewardPriceLookup,
): number {
    const definition = getRefinementDefinition(tier);
    return rewards.reduce((total, reward) => total + definition.rates[reward.rarity] * resolveRelicRewardDucats(reward, lookup), 0);
}

export function compareDucatValue(
    rewards: ReadonlyArray<RelicDucatReward>,
    lookup?: RelicRewardPriceLookup,
): { intact: number; radiant: number; best: RefinementTier } {
    const intact = expectedDucatsPerRelic(rewards, "Intact", lookup);
    const radiant = expectedDucatsPerRelic(rewards, "Radiant", lookup);
    return { intact, radiant, best: radiant > intact ? "Radiant" : "Intact" };
}

/**
 * Expected Platinum return from opening one relic at the specified refinement tier,
 * using warframe.market average sales prices for each reward slot (Forma Blueprint = 0p).
 * Returns null if none of the non-Forma slots have a known market price.
 */
export function expectedPlatPerRelic(
    rewards: ReadonlyArray<RelicDucatReward>,
    tier: RefinementTier,
    lookup: RelicRewardPriceLookup,
): { expectedPlat: number; pricedSlots: number; tradableSlots: number } | null {
    const definition = getRefinementDefinition(tier);
    let total = 0;
    let pricedSlots = 0;
    let tradableSlots = 0;

    for (const reward of rewards) {
        if (/forma\s+blueprint/i.test(reward.itemName ?? "")) continue;
        tradableSlots += 1;
        const price = lookup(reward)?.avgPrice;
        if (typeof price === "number" && Number.isFinite(price) && price >= 0) {
            total += definition.rates[reward.rarity] * price;
            pricedSlots += 1;
        }
    }

    if (pricedSlots === 0) return null;
    return {
        expectedPlat: Math.round(total * 10) / 10,
        pricedSlots,
        tradableSlots,
    };
}

export function comparePlatValue(
    rewards: ReadonlyArray<RelicDucatReward>,
    lookup: RelicRewardPriceLookup,
): {
    intact: number;
    radiant: number;
    best: RefinementTier;
    pricedSlots: number;
    tradableSlots: number;
} | null {
    const intactRes = expectedPlatPerRelic(rewards, "Intact", lookup);
    const radiantRes = expectedPlatPerRelic(rewards, "Radiant", lookup);
    if (!intactRes || !radiantRes) return null;
    return {
        intact: intactRes.expectedPlat,
        radiant: radiantRes.expectedPlat,
        best: radiantRes.expectedPlat > intactRes.expectedPlat ? "Radiant" : "Intact",
        pricedSlots: intactRes.pricedSlots,
        tradableSlots: intactRes.tradableSlots,
    };
}

export function getVoidTraceCapacity(masteryRank: number | null | undefined): { capacity: number; isDefaultMr0: boolean } {
    const hasKnownMr = typeof masteryRank === "number" && Number.isFinite(masteryRank) && masteryRank >= 0;
    return {
        capacity: hasKnownMr ? 100 + 50 * Math.floor(masteryRank) : 100,
        isDefaultMr0: !hasKnownMr,
    };
}
