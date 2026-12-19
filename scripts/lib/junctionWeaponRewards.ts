import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";
import snapshot from "../data/acquisition-overhaul/junction-weapon-rewards.v1.json";

const evidence = { source: "official" as const, dataset: "Warframe Update 39: Junction completion rewards",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
    field: "Junction completion reward identity and one-time grant", confidence: "verified" as const };

/** The first three Junction rewards are built weapons; the remaining rewards are blueprints. */
export function buildJunctionWeaponRewards(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (snapshot.entries.length !== 13 || new Set(snapshot.entries.map(e => e.itemId)).size !== 13)
        throw new Error("Review Junction weapon rewards.");
    return snapshot.entries.map(entry => {
        const gate = PR[entry.gate as keyof typeof PR];
        if (!catalog[entry.itemId] || !gate) throw new Error("Review Junction reward identity: " + entry.name);
        return AcquisitionRouteSchema.parse({
            id: "route:junction-weapon-reward/" + entry.junction.toLowerCase(),
            rewardItemId: entry.itemId, sourceId: entry.sourceId, sourceKind: "other",
            rewardAlias: { value: entry.name, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The official Junction reward names this exact built weapon or blueprint.", evidence },
            context: { locationLabel: entry.junction + " Junction", isEvent: false, availabilityWindow: "One-time Junction completion" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [sourcePrerequisiteGate(gate)],
            availability: "available", evidence: [evidence],
        });
    });
}

export function buildBurstonQuestReward(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute {
    const itemId = "items:/Lotus/Types/Recipes/Weapons/BurstonRifleBlueprint";
    if (!catalog[itemId]) throw new Error("Review Burston Blueprint identity.");
    const evidence = { source: "official" as const, dataset: "Warframe Hotfix 36.0.5",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/36-0-5",
        field: "Vor's Prize completion inbox grants Burston Blueprint", confidence: "verified" as const };
    return AcquisitionRouteSchema.parse({
        id: "route:vors-prize/burston-blueprint", rewardItemId: itemId, sourceId: "data:quest/vors-prize", sourceKind: "quest",
        rewardAlias: { value: "Burston Blueprint", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The official quest completion inbox grants the blueprint.", evidence },
        context: { locationLabel: "Vor's Prize", isEvent: false, availabilityWindow: "One-time quest completion inbox" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.VORS_PRIZE }],
        availability: "available", evidence: [evidence],
    });
}

export function buildJunctionWeaponReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:junction-weapon-reward/") || r.id === "route:vors-prize/burston-blueprint")
        .map(r => ({ key: r.rewardItemId + "|" + r.sourceId, itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "official-one-time-weapon-reward",
            status: "in progress", nextAction: "Review the other acquisition methods for this identity." }));
}

export function auditJunctionWeaponRewards(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>) {
    for (const expected of [...buildJunctionWeaponRewards(catalog), buildBurstonQuestReward(catalog)]) {
        const matches = routes.filter(r => r.id === expected.id);
        if (matches.length !== 1 || JSON.stringify(matches[0]) !== JSON.stringify(expected))
            throw new Error("Junction weapon reward changed: " + expected.id);
    }
}
