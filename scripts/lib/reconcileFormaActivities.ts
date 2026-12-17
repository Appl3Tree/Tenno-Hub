import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { FORMA_ID } from "./reconcileFormaMarket";

export const BARO_FORMA_SOURCE = "data:vendor/baro-ki-teer/void-surplus";
export const ARCHON_FORMA_SOURCE = "data:activity/archon-hunt";
const officialUrl = "https://www.warframe.com/droptables";
const wiki = (page: string, field: string) => ({ source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + page,
    sourceUrl: "https://wiki.warframe.com/w/" + page, field, confidence: "verified" as const });

/** Reconcile the named activity rewards and the purchased Void Surplus roll. */
export function reconcileFormaActivities(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[], sha256: string): AcquisitionRoute[] {
    const specs = [
        { source: "data:additionalitembyavatar/void-surplus", label: "2X Forma", section: "Additional Item Drops by Source", chance: 0.1 },
        { source: "data:node/earth/cervantes-caches", label: "Forma", section: "Missions", chance: 0.005 },
        { source: "data:sortie", label: "Forma", section: "Sorties", chance: 0.025 },
        { source: "data:transient/the-icebind-frozen-chests", label: "Forma", section: "Dynamic Location Rewards", chance: 0.1688 },
    ];
    const replacements = new Map<string, AcquisitionRoute>();
    for (const spec of specs) {
        const matches = routes.filter(r => r.rewardItemId === FORMA_ID && r.sourceId === spec.source);
        const rows = official.filter(r => r.sourceId === spec.source && r.section === spec.section && r.label === spec.label);
        if (matches.length !== 1 || rows.length !== 1 || Math.abs(rows[0]!.chance - spec.chance) > 1e-9)
            throw new Error("Forma activity source changed: " + spec.source);
        const original = matches[0]!;
        if (original.chance.kind === "unknown" || Math.abs(original.chance.value - spec.chance) > 1e-9
            || original.quantityMin !== null && spec.label !== "2X Forma")
            throw new Error("Forma activity route changed: " + spec.source);
        const officialEvidence = { source: "official" as const, dataset: "Official Forma activity rewards", recordKey: sha256,
            sourceUrl: officialUrl, field: spec.section + " reward chance", confidence: "verified" as const };
        let route: AcquisitionRoute = { ...original, quantityMin: 1, quantityMax: 1,
            availability: "available", evidence: [...original.evidence, officialEvidence] };
        if (spec.source === "data:additionalitembyavatar/void-surplus") {
            if (original.quantityMin !== 2 || original.quantityMax !== 2 || routes.some(r => r.sourceId === BARO_FORMA_SOURCE && r.rewardItemId === FORMA_ID))
                throw new Error("Void Surplus identity changed.");
            route = { ...route, sourceId: BARO_FORMA_SOURCE, sourceKind: "vendor",
                context: { vendorId: BARO_FORMA_SOURCE, locationLabel: "Baro Ki’Teer, Relay", availabilityWindow: "Once per Baro visit" },
                quantityMin: 2, quantityMax: 2, costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 50000 }],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_relay" }],
                chance: { kind: "known", value: 0.1, semantics: "table-slot" },
                evidence: [...route.evidence, { source: "official", dataset: "Warframe Update 39: Void Surplus",
                    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0", field: "Price, visit limit and reward chance",
                    confidence: "verified" }] };
        } else if (spec.source === "data:node/earth/cervantes-caches") {
            if (rows[0]?.rotation !== "C") throw new Error("Cervantes cache rotation changed.");
            route = { ...route, context: { ...route.context, locationLabel: "Cervantes, Earth", variant: "Find all three caches" },
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_vors_prize" }],
                evidence: [...route.evidence, wiki("Resource_Cache", "Three-cache reward and rotation")] };
        } else if (spec.source === "data:sortie") {
            route = { ...route, context: { ...route.context, locationLabel: "Sortie", availabilityWindow: "Daily reward", variant: "Rank 30 Warframe or eligible polarized frame at MR 30" },
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_the_war_within" },
                    { kind: "mastery", id: "mastery_rank_5" }, { kind: "node", id: "node:mr/earth/oro" }],
                evidence: [...route.evidence, wiki("Sortie", "Daily completion and access requirements")] };
        } else {
            route = { ...route, sourceKind: "other", context: { ...route.context, locationLabel: "Yuvan Peak, Earth",
                variant: "Frozen Key from a side objective; requires Elite Deep or Temporal Archimedea access", availabilityWindow: "Weekly Cryobells" },
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_angels_of_the_zariman" },
                    { kind: "quest", id: "quest_whispers_in_the_walls" }],
                evidence: [...route.evidence, wiki("The_Icebind", "Frozen Chest reward and Elite Archimedea access")] };
        }
        replacements.set(original.id, route);
    }
    if (routes.some(r => r.rewardItemId === FORMA_ID && r.sourceId === ARCHON_FORMA_SOURCE))
        throw new Error("Archon Hunt Forma route already exists.");
    const archonEvidence = wiki("Archon_Hunt", "Weekly reward table: three Forma at 2.5%");
    const template = routes.find(r => r.rewardItemId === FORMA_ID && r.sourceId === "data:sortie")!;
    const archon: AcquisitionRoute = { ...template, id: "route:forma/archon-hunt", sourceId: ARCHON_FORMA_SOURCE,
        rewardAlias: { value: "3 Forma", scope: "exact-source", sourceDataset: archonEvidence.dataset,
            rationale: "The weekly Archon Hunt reward is three built Forma.", evidence: archonEvidence },
        context: { locationLabel: "Archon Hunt", availabilityWindow: "Weekly reward", variant: "Rank 30 Warframe or eligible polarized frame at MR 30" }, quantityMin: 3, quantityMax: 3,
        chance: { kind: "known", value: 0.025, semantics: "table-slot" }, prerequisitesDisposition: "partially-known",
        prerequisites: [{ kind: "quest", id: "quest_veilbreaker" }], availability: "available",
        evidence: [archonEvidence, { source: "official", dataset: "Warframe Update 32: Archon Hunts",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-0-0", field: "Three Forma in weekly reward pool",
            confidence: "verified" }] };
    return routes.map(r => replacements.get(r.id) ?? r).concat(archon);
}
