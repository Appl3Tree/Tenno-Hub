import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const ITEM = "items:/Lotus/Types/Items/MiscItems/SteelEssence";
const steel = { kind: "steel-path" as const, id: "activity_steel_path" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Steel Essence",
    field: "Acquisition", sourceUrl: "https://wiki.warframe.com/w/Steel_Essence", confidence: "verified" };
const patch = (version: string, field: string): SourceEvidence => ({ source: "official",
    dataset: "Warframe Update " + version, field, sourceUrl: "https://www.warframe.com/en/patch-notes/pc/" + version,
    confidence: "verified" });

/** Enrich the published drop rows and add distinct, documented completion rewards. */
export function reconcileSteelEssence(routes: AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[ITEM]) return routes;
    const acolytes = new Set(["angst", "malice", "mania", "misery", "torment", "violence"]);
    const hokra = new Set(["hokrasten", "hokravekk", "hokraruuv", "hokrazef", "hokraskoth"]);
    const enriched = routes.map((route): AcquisitionRoute => {
        if (route.rewardItemId !== ITEM) return route;
        const token = route.sourceId.replace(/^data:resourcebyavatar\//, "");
        const enemy = acolytes.has(token) || hokra.has(token)
            || ["sentient-eidolons-steel-path", "sister-of-parvos-ascension-mode-steel-path"].includes(token)
            || route.sourceId === "data:enemydrop/h09-apex";
        if (enemy) {
            const quantity = acolytes.has(token) || hokra.has(token) || token === "sister-of-parvos-ascension-mode-steel-path" ? 2 : 1;
            const evidence: SourceEvidence = hokra.has(token) ? patch("45-0-0", "Tau Steel Path Rewards")
                : token === "sister-of-parvos-ascension-mode-steel-path"
                    ? { source: "warframe-wiki", dataset: "Warframe Wiki: Ascension and Steel Path",
                        field: "Steel Path Sister reward quantity", sourceUrl: "https://wiki.warframe.com/w/Ascension", confidence: "verified" }
                    : route.sourceId === "data:enemydrop/h09-apex"
                        ? { source: "warframe-wiki", dataset: "Warframe Wiki: H-09 Efervon Tank",
                            field: "Apex reward", sourceUrl: "https://warframe.fandom.com/wiki/H-09_Efervon_Tank", confidence: "inferred" } : wiki;
            return AcquisitionRouteSchema.parse({ ...route, quantityMin: quantity, quantityMax: quantity,
                context: { ...route.context, difficulty: "Steel Path" },
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [steel, ...(hokra.has(token) ? [{ kind: "quest" as const, id: "quest_tau" }] : [])],
                availability: "available", evidence: [...route.evidence, evidence] });
        }
        if (route.sourceId === "data:transient/the-descendia-steel-essence-rewards-steel-path") {
            return AcquisitionRouteSchema.parse({ ...route,
                context: { ...route.context, locationLabel: "The Descendia", difficulty: "Steel Path",
                    stageLabel: "Clear Infernum 18", availabilityWindow: "Weekly reward" },
                quantityMin: 25, quantityMax: 25, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [steel, { kind: "quest", id: "quest_the_old_peace" }],
                availability: "available", evidence: [...route.evidence, patch("41-0-0", "Steel Essence Rewards")] });
        }
        if (route.sourceId === "data:node/duviri/endless-tier-9") {
            return AcquisitionRouteSchema.parse({ ...route,
                context: { ...route.context, locationLabel: "The Circuit", gameMode: "The Circuit", difficulty: "Steel Path", stageLabel: "Tier 9" },
                quantityMin: 25, quantityMax: 25, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_circuit_steel_path" }],
                availability: "available", evidence: [...route.evidence, wiki] });
        }
        return route;
    });
    const methods: Array<{ key: string; label: string; quantity: number; stage: string; kind: AcquisitionRoute["sourceKind"];
        prerequisites: AcquisitionRoute["prerequisites"]; evidence: SourceEvidence; window?: string }> = [
        { key: "incursions", label: "Steel Path Incursions", quantity: 5, stage: "Complete an active Incursion", kind: "alert", prerequisites: [steel], evidence: wiki, window: "Daily Incursions" },
        { key: "planet-completion", label: "Steel Path planet completion", quantity: 25, stage: "First completion of all eligible nodes on a planet", kind: "other", prerequisites: [steel], evidence: wiki },
        { key: "void-fissures", label: "Steel Path Void Fissures", quantity: 1, stage: "Open a Void Relic", kind: "mission", prerequisites: [steel], evidence: patch("32-0-0", "Steel Path Void Fissures") },
        { key: "orowyrm", label: "Steel Path Orowyrm", quantity: 5, stage: "Defeat the Orowyrm and open its chest", kind: "mission", prerequisites: [{ kind: "steel-path", id: "activity_duviri_steel_path" }], evidence: wiki },
        { key: "undercroft", label: "Steel Path Duviri Undercroft portals", quantity: 2, stage: "Complete an extra Undercroft portal, up to three per run", kind: "mission", prerequisites: [{ kind: "steel-path", id: "activity_duviri_steel_path" }], evidence: wiki },
        { key: "abyssal-zone", label: "Steel Path Abyssal Zone", quantity: 1, stage: "Complete the Abyssal Zone", kind: "mission", prerequisites: [steel, { kind: "other", id: "activity_abyssal_zone" }], evidence: wiki },
        { key: "fragmented-one", label: "The Fragmented One", quantity: 1, stage: "Defeat the Steel Path hardmode boss", kind: "enemy", prerequisites: [steel], evidence: wiki },
        { key: "deepmines", label: "Steel Path Deepmines bounties", quantity: 1, stage: "Complete a Deepmines bounty", kind: "mission", prerequisites: [steel], evidence: patch("40-0-2", "Deepmines bounty rewards") },
        { key: "perita-completion", label: "Steel Path Perita Rebellion", quantity: 3, stage: "Complete a Perita Rebellion mission", kind: "mission", prerequisites: [steel, { kind: "quest", id: "quest_the_old_peace" }], evidence: patch("41-0-0", "The Perita Rebellion rewards") },
        { key: "perita-commandeered", label: "Commandeered Prime Warframes", quantity: 1, stage: "Defeat a non-boss Commandeered Prime in Steel Path Perita", kind: "enemy", prerequisites: [steel, { kind: "quest", id: "quest_the_old_peace" }], evidence: patch("41-0-0", "Commandeered Prime rewards") },
        { key: "railjack", label: "Steel Path Railjack missions", quantity: 2, stage: "Complete a Steel Path Railjack mission", kind: "mission", prerequisites: [steel, { kind: "quest", id: "quest_rising_tide" }], evidence: patch("43-0-6", "Steel Essence Acquisition in Steel Path Railjack") },
        { key: "fornax-bounties", label: "Steel Path Fornax bounties", quantity: 1, stage: "Complete a Steel Path Fornax bounty", kind: "mission", prerequisites: [steel, { kind: "quest", id: "quest_tau" }], evidence: patch("45-0-0", "Tau Steel Path Bounty Rewards") },
    ];
    for (const method of methods) {
        const sourceId = "data:activity/steel-path/" + method.key;
        if (enriched.some(route => route.rewardItemId === ITEM && route.sourceId === sourceId)) continue;
        enriched.push(AcquisitionRouteSchema.parse({ id: "route:steel-essence/" + method.key,
            rewardItemId: ITEM, rewardAlias: { value: "Steel Essence", scope: "exact-source", sourceDataset: method.evidence.dataset,
                rationale: "Documented Steel Path completion reward for the specified activity.", evidence: method.evidence },
            sourceId, sourceKind: method.kind, context: { locationLabel: method.label, difficulty: "Steel Path",
                stageLabel: method.stage, ...(method.window ? { availabilityWindow: method.window } : {}) },
            quantityMin: method.quantity, quantityMax: method.quantity, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: method.key === "void-fissures" || method.key === "abyssal-zone" ? "partially-known" : "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: method.prerequisites,
            availability: "available", evidence: [method.evidence] }));
    }
    return enriched;
}
