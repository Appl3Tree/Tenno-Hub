export type ModFusionCostInput = {
    rarity: string;
    fusionLimit: number;
    fromRank: number;
    toRank: number;
    isAntique?: boolean;
};

export type ModFusionCost = {
    endo: number;
    credits: number;
    fromRank: number;
    toRank: number;
    maxRank: number;
    steps: Array<{ rank: number; endoFromPrev: number; creditsFromPrev: number; endoTotal: number; creditsTotal: number }>;
};

function rarityMultiplier(rarity: string): number {
    switch (rarity) {
        case "common": return 1;
        case "uncommon": case "peculiar": return 2;
        case "rare": case "amalgam": case "riven": case "galvanized": return 3;
        case "legendary": return 4;
        default: throw new RangeError(`Unsupported mod fusion rarity: ${rarity}`);
    }
}

/** https://wiki.warframe.com/w/Fusion — each successive rank doubles both costs. */
export function calculateModFusionCost(input: ModFusionCostInput): ModFusionCost {
    const maxRank = Math.max(0, Math.floor(input.fusionLimit));
    const fromRank = Math.min(maxRank, Math.max(0, Math.floor(input.fromRank)));
    const toRank = Math.max(fromRank, Math.min(maxRank, Math.floor(input.toRank)));
    const steps: ModFusionCost["steps"] = [];
    let endo = 0;
    let credits = 0;
    if (toRank > fromRank) {
        const rarity = input.rarity.trim().toLowerCase();
        const antique = input.isAntique || /\bantique\b/.test(rarity);
        const multiplier = rarityMultiplier(rarity.replace(/\bantique\b/, "").trim());
        if (antique && multiplier === 4) throw new RangeError("Antique mods have no Legendary fusion tier");
        let endoFromPrev = (antique ? 160 : 10) * multiplier * 2 ** fromRank;
        let creditsFromPrev = (antique ? 5000 : 483) * multiplier * 2 ** fromRank;
        for (let rank = fromRank + 1; rank <= toRank; rank++) {
            endo += endoFromPrev;
            credits += creditsFromPrev;
            steps.push({ rank, endoFromPrev, creditsFromPrev, endoTotal: endo, creditsTotal: credits });
            endoFromPrev *= 2;
            creditsFromPrev *= 2;
        }
    }
    return { endo, credits, fromRank, toRank, maxRank, steps };
}
