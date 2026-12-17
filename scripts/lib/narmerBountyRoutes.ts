import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

const itemId = "items:/Lotus/Types/Items/MiscItems/NarmerBountyResource";
const tiers: Record<string, string> = {
    "data:bounty/cetus/level-50-70-cetus-bounty": "Level 50 - 70 Cetus Bounty",
    "data:bounty/solaris/level-50-70-orb-vallis-bounty": "Level 50 - 70 Orb Vallis Bounty",
};

/** Each quantity is a separate mutually exclusive slot in the published bounty table. */
export function buildNarmerBountyRoutes(rows: OfficialRow[]) {
    const routes: AcquisitionRoute[] = [];
    const coveredRowIndexes = new Set<number>();
    const seen = new Set<string>();
    for (const [index, row] of rows.entries()) {
        const tier = tiers[row.sourceId];
        const match = row.label.match(/^(?:(\d+)X\s+)?Narmer Isoplast$/i);
        if (!tier || !match || !row.stage || !row.rotation
            || !["Cetus Bounty Rewards", "Orb Vallis Bounty Rewards"].includes(row.section)) continue;
        const quantity = Number(match[1] ?? 1);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isFinite(row.chance) || row.chance < 0 || row.chance > 1)
            throw new Error("Invalid Narmer bounty reward at " + index);
        const key = JSON.stringify([row.sourceId, row.rotation, row.stage, quantity]);
        if (seen.has(key)) throw new Error("Duplicate Narmer bounty outcome: " + key);
        seen.add(key);
        const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables",
            recordKey: row.section, sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" as const };
        const gateEvidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Bounty",
            field: "Narmer Bounties require The New War", sourceUrl: "https://wiki.warframe.com/w/Bounty", confidence: "verified" as const };
        const stage = row.stage.match(/^Stage\s+(\d+)\b/i)?.[1];
        routes.push(AcquisitionRouteSchema.parse({
            id: "route:narmer-bounty/" + createHash("sha256").update(key).digest("hex").slice(0, 24),
            rewardItemId: itemId, rewardAlias: { value: "Narmer Isoplast", scope: "exact-source",
                sourceDataset: evidence.dataset, rationale: "Published quantity and stage for the Narmer bounty reward.", evidence },
            sourceId: row.sourceId, sourceKind: "mission",
            context: { bountyTier: tier, rotation: row.rotation, stageLabel: row.stage,
                ...(stage ? { bountyStage: Number(stage) } : {}) },
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: row.chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.NEW_WAR }],
            availability: "available", evidence: [evidence, gateEvidence],
        }));
        coveredRowIndexes.add(index);
    }
    return { routes, coveredRowIndexes };
}

export function reconcileNarmerBountyRoutes(routes: AcquisitionRoute[], replacements: AcquisitionRoute[]): AcquisitionRoute[] {
    if (!replacements.length) return routes;
    return [...routes.filter(route => !(route.rewardItemId === itemId && tiers[route.sourceId])), ...replacements];
}
