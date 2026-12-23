import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

// Exact WFCD identities whose descriptions explicitly list Orb Vallis resource
// containers as well as red or blue mining veins.
export const FORTUNA_VEIN_CONTAINER_RESOURCES = [
    ["Axidite", "SolarisCommonOreBItem", "Red"], ["Travoride", "SolarisCommonOreAItem", "Red"],
    ["Venerol", "SolarisUncommonOreItem", "Red"], ["Hesperon", "SolarisRareOreAItem", "Red"],
    ["Phasmin", "SolarisCommonGemAItem", "Blue"], ["Noctrul", "SolarisCommonGemBItem", "Blue"],
    ["Amarast", "SolarisRareGemAItem", "Blue"],
] as const;

export const CETUS_VEIN_RESOURCES = [
    ["Pyrol", "CommonOreAItem", "Red"], ["Coprun", "CommonOreBItem", "Red"],
    ["Ferros", "UncommonOreAItem", "Red"], ["Auron", "RareOreAItem", "Red"],
    ["Azurite", "CommonGemAItem", "Blue"], ["Devar", "CommonGemBItem", "Blue"],
    ["Veridos", "UncommonGemAItem", "Blue"], ["Crimzian", "RareGemAItem", "Blue"],
    ["Sentirum", "EidolonGemAItem", "Blue"], ["Nyth", "EidolonGemBItem", "Blue"],
] as const;

const regions = [
    { label: "Plains of Eidolon", source: "data:openworld/cetus/mining" },
    { label: "Orb Vallis", source: "data:openworld/fortuna/mining" },
    { label: "Cambion Drift", source: "data:openworld/deimos/mining" },
] as const;

/** Project explicit mining locations from WFCD resource descriptions onto exact IDs. */
export function buildOpenWorldMiningRoutes(resources: unknown, catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!Array.isArray(resources)) return [];
    const routes: AcquisitionRoute[] = [];
    for (const entry of resources) {
        if (!entry || typeof entry !== "object" || typeof entry.uniqueName !== "string" || typeof entry.description !== "string") continue;
        const id = `items:${entry.uniqueName}`;
        if (!catalog[id]) continue;
        const location = entry.description.match(/Location:\s*([^\n]+)/i)?.[1];
        if (!location) continue;
        const region = regions.find((r) => location.toLowerCase().includes(r.label.toLowerCase()));
        if (!region) continue;
        const miningType = region.label === "Cambion Drift"
            ? /\b(?:Yellow|Blue) Mining Lesions\b/i
            : /\b(?:Red|Blue) Mining Veins\b/i;
        if (!miningType.test(location)) continue;
        const evidence = { source: "wfcd" as const, dataset: "warframe-items Resources.json", recordPath: entry.uniqueName,
            field: "description: mining location", sourceUrl: "https://github.com/WFCD/warframe-items", confidence: "verified" as const };
        const fortuna = FORTUNA_VEIN_CONTAINER_RESOURCES.find(([name, suffix]) =>
            entry.name === name && entry.uniqueName === "/Lotus/Types/Items/Gems/Solaris/" + suffix);
        if (fortuna && (region.source !== "data:openworld/fortuna/mining"
            || !location.includes(fortuna[2] + " Mining Veins") || !location.includes("Resource Containers")))
            throw new Error("Review Fortuna resource location: " + entry.name);
        const cetus = CETUS_VEIN_RESOURCES.find(([name, suffix]) =>
            entry.name === name && entry.uniqueName === "/Lotus/Types/Items/Gems/Eidolon/" + suffix);
        if (cetus && (region.source !== "data:openworld/cetus/mining" || !location.includes(cetus[2] + " Mining Veins")))
            throw new Error("Review Plains resource location: " + entry.name);
        const cetusEvidence = cetus ? { source: "wfcd" as const, dataset: "WFCD: Plains resource gathering",
            recordPath: entry.uniqueName, field: "Mining vein color",
            sourceUrl: "https://github.com/WFCD/warframe-items/blob/master/data/json/Resources.json", confidence: "verified" as const } : null;
        const rareCetusGem = cetus?.[0] === "Sentirum" || cetus?.[0] === "Nyth";
        const cetusAccess = { source: "official" as const, dataset: "Warframe Update 36: Jade Shadows",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/36-0-0", field: "Rare gems require Advanced Nosam Cutter or Sunpoint Plasma Drill",
            confidence: "verified" as const };
        const officialMining = { source: "official" as const, dataset: "Warframe Update 24: Fortuna",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/24-0-0", field: "Orb Vallis mining resource list",
            confidence: "verified" as const };
        const fortunaEvidence = fortuna ? { source: "wfcd" as const, dataset: "WFCD: Orb Vallis resource gathering",
            recordPath: entry.uniqueName, field: "Mining vein color and resource containers",
            sourceUrl: "https://github.com/WFCD/warframe-items/blob/master/data/json/Resources.json", confidence: "verified" as const } : null;
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:mining/${createHash("sha256").update(id).digest("hex").slice(0, 24)}`, rewardItemId: id,
            rewardAlias: { value: typeof entry.name === "string" ? entry.name : entry.uniqueName, scope: "exact-source",
                sourceDataset: evidence.dataset, rationale: "The resource record names this mining region.", evidence },
            sourceId: region.source, sourceKind: "other", context: { locationLabel: region.label,
                stageLabel: cetus ? "Mine " + cetus[2] + " veins" + (rareCetusGem ? " with Advanced Nosam Cutter or Sunpoint Plasma Drill" : "") : location },
            quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "Mining yield depends on the vein and mining results." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: (cetus && !rareCetusGem) || fortuna ? "known" : "partially-known", prerequisites: [],
            availability: cetus || fortuna ? "available" : "unknown",
            evidence: cetusEvidence ? [evidence, cetusEvidence, ...(rareCetusGem ? [cetusAccess] : [])]
                : fortunaEvidence ? [evidence, fortunaEvidence, officialMining] : [evidence],
        }));
        if (fortuna && fortunaEvidence) {
            routes.push(AcquisitionRouteSchema.parse({
                id: "route:fortuna-container/" + createHash("sha256").update(id).digest("hex").slice(0, 24),
                rewardItemId: id, rewardAlias: { value: fortuna[0], scope: "exact-source",
                    sourceDataset: fortunaEvidence.dataset, rationale: "The exact resource description lists Orb Vallis containers.", evidence: fortunaEvidence },
                sourceId: "data:container/fortuna/resource-containers", sourceKind: "other",
                context: { locationLabel: "Orb Vallis", stageLabel: "Open resource containers" },
                quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "The container yield and selection rate are unverified.", reasonCode: "unresolved" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fortunaEvidence],
            }));
        }
    }
    return routes.sort((a, b) => a.id.localeCompare(b.id));
}

/** Review only the documented vein and container methods, leaving other routes open. */
export function buildFortunaGatheringReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.dataset === "WFCD: Orb Vallis resource gathering"))
        .sort((a, b) => a.id.localeCompare(b.id)).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|fortuna-gathering", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "fortuna-gathering", status: "in progress",
            nextAction: "Check remaining methods and unverified mining or container yields for this exact resource.",
        }));
}

export function auditFortunaGathering(routes: readonly AcquisitionRoute[]) {
    const selected = routes.filter(r => r.evidence.some(e => e.dataset === "WFCD: Orb Vallis resource gathering"));
    if (selected.length !== FORTUNA_VEIN_CONTAINER_RESOURCES.length * 2) throw new Error("Incomplete Fortuna gathering");
    for (const [, suffix] of FORTUNA_VEIN_CONTAINER_RESOURCES) {
        const id = "items:/Lotus/Types/Items/Gems/Solaris/" + suffix;
        for (const source of ["data:openworld/fortuna/mining", "data:container/fortuna/resource-containers"]) {
            const matches = selected.filter(r => r.rewardItemId === id && r.sourceId === source);
            const route = matches[0];
            if (matches.length !== 1 || !route || route.availability !== "available" || route.quantityMin !== null
                || route.chance.kind !== "unknown" || !route.evidence.some(e => e.recordPath === id.slice(6)))
                throw new Error("Invalid Fortuna gathering: " + id + "|" + source);
        }
    }
}

/** Fish processing yields from the Wiki's size table. Keep each fish identity as an input. */
export function buildCetusFishProcessingRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const prefix = "items:/Lotus/Types/Items/Fish/Eidolon/";
    const fish = ["BothCommonFishAItem", "BothCommonFishAItemMedium", "BothCommonFishAItemLarge"];
    const products = [{ id: "FishParts/EidolonFishMeatItem", yields: [3, 3, 5] }, { id: "FishParts/EidolonFishOilItem", yields: [1, 2, 3] }];
    const routes: AcquisitionRoute[] = [];
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Fishing", recordKey: "Plains of Eidolon Fish Products",
        field: "Charc Eel location and processing yields", sourceUrl: "https://wiki.warframe.com/w/Fishing", confidence: "verified" as const };
    const alias = (value: string) => ({ value, scope: "exact-source" as const, sourceDataset: evidence.dataset,
        rationale: "Exact fish and product identities match the documented processing table.", evidence });
    const routeId = (value: string) => `route:fish/${createHash("sha256").update(value).digest("hex").slice(0, 24)}`;
    for (const [index, leaf] of fish.entries()) {
        const fishId = prefix + leaf;
        if (!catalog[fishId]) continue;
        routes.push(AcquisitionRouteSchema.parse({ id: routeId(fishId), rewardItemId: fishId, rewardAlias: alias("Charc Eel"),
            sourceId: "data:fishing/cetus/charc-eel", sourceKind: "other", context: { locationLabel: "Gara Toht Lake", variant: leaf },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawning and catch probability are not specified." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known",
            prerequisites: [], availability: "available", evidence: [evidence] }));
        for (const product of products) {
            const itemId = prefix + product.id;
            if (!catalog[itemId]) continue;
            const quantity = product.yields[index]!;
            routes.push(AcquisitionRouteSchema.parse({ id: routeId(`${fishId}/${itemId}`), rewardItemId: itemId,
                rewardAlias: alias(product.id.includes("Meat") ? "Fish Meat" : "Fish Oil"), sourceId: "data:fishing/cetus/processing",
                sourceKind: "other", context: { variant: leaf, stageLabel: "Process Charc Eel with Hai-Luk" },
                quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "known", inputs: [{ itemId: fishId, count: 1 }], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence] }));
        }
    }
    return routes;
}

/** Documented servofish provide Scrap and species parts at The Business. */
export function buildFortunaFishProcessingRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const prefix = "items:/Lotus/Types/Items/Fish/Solaris/";
    const species = [
        { name: "Scrubber", fish: "SolarisBothCommonFishA", part: "FishParts/CorpusFishExaBrainItem", scrap: [1, 2, 3], source: "data:fishing/fortuna/caves", weather: null as "Warm weather" | "Cold weather" | null },
        { name: "Mirewinder", fish: "CorpusBothUncommonFishA", part: "FishParts/CorpusFishParralelBiodeItem", scrap: [4, 5, 6], source: "data:fishing/fortuna/caves", weather: null as "Warm weather" | "Cold weather" | null },
        { name: "Echowinder", fish: "CorpusWarmCommonFishA", part: "FishParts/CorpusFishAnoscopicSensorItem", scrap: [2, 3, 4], source: "data:fishing/fortuna/warm-lakes", weather: "Warm weather" as "Warm weather" | "Cold weather" | null },
        { name: "Eye-Eye", fish: "CorpusCoolUncommonFishA", part: "FishParts/CorpusFishRotobladeItem", scrap: [3, 4, 5], source: "data:fishing/fortuna/warm-ponds", weather: "Warm weather" as "Warm weather" | "Cold weather" | null },
        { name: "Kriller", fish: "CorpusWarmUncommonFishA", part: "FishParts/CorpusFishThermalLaserItem", scrap: [1, 2, 3], source: "data:fishing/fortuna/warm-lakes", weather: "Warm weather" as "Warm weather" | "Cold weather" | null },
        { name: "Charamote", fish: "OrokinBothRareFishA", part: "FishParts/OrokinFishSaganModuleItem", scrap: [4, 5, 6], source: "data:fishing/fortuna/caves", weather: null as "Warm weather" | "Cold weather" | null },
        { name: "Synathid", fish: "OrokinBothLegendaryFishA", part: "FishParts/OrokinFishEcosynthAnalyzerItem", scrap: [6, 7, 8], source: "data:fishing/fortuna/caves", weather: null as "Warm weather" | "Cold weather" | null },
        { name: "Tromyzon", fish: "OrokinCoolRareFishA", part: "FishParts/OrokinFishEntroplasmaItem", scrap: [4, 5, 6], source: "data:fishing/fortuna/cold-ponds", weather: "Cold weather" as "Warm weather" | "Cold weather" | null },
        { name: "Longwinder", fish: "SolarisWarmRareFishA", part: "FishParts/SolarisFishLatheCoogulantItem", scrap: [4, 5, 6], source: "data:fishing/fortuna/warm-lakes", weather: "Warm weather" as "Warm weather" | "Cold weather" | null },
    ];
    const routes: AcquisitionRoute[] = [];
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Fishing", recordKey: "Orb Vallis fish products",
        field: "Orb Vallis locations and The Business dismantling yields", sourceUrl: "https://wiki.warframe.com/w/Fishing?oldid=2822651",
        sourceRevision: "revid:2822651", retrievedAt: "2026-12-22T23:43:04.759Z", locator: "Fishing#Orb_Vallis_Fish", authorityLabel: "Warframe Wiki", confidence: "verified" as const };
    const fandomEvidence = { source: "fandom-wiki" as const, dataset: "Warframe Fandom Wiki: Fishing", recordKey: "Orb Vallis fish products",
        field: "Orb Vallis locations and The Business dismantling yields", sourceUrl: "https://warframe.fandom.com/wiki/Fishing?oldid=2660887",
        sourceRevision: "revid:2660887", retrievedAt: "2026-12-22T23:44:56.643Z", locator: "Fishing#Orb_Vallis_Fish", authorityLabel: "Fandom archive", confidence: "verified" as const };
    const alias = (value: string) => ({ value, scope: "exact-source" as const, sourceDataset: evidence.dataset,
        rationale: "Exact fish and product identities match the documented processing table.", evidence });
    const routeId = (value: string) => `route:fortuna-fish/${createHash("sha256").update(value).digest("hex").slice(0, 24)}`;
    for (const entry of species) for (const [index, suffix] of ["Item", "MediumItem", "LargeItem"].entries()) {
        const fishId = prefix + entry.fish + suffix;
        if (!catalog[fishId]) continue;
        routes.push(AcquisitionRouteSchema.parse({ id: routeId(fishId), rewardItemId: fishId, rewardAlias: alias(entry.name),
            sourceId: entry.source, sourceKind: "other", context: { locationLabel: entry.weather ? "Orb Vallis" : "Orb Vallis cave pools", variant: suffix,
                ...(entry.weather ? { availabilityWindow: entry.weather } : {}) },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawning and catch probability are not specified." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
            prerequisites: [], availability: "available", evidence: [evidence, fandomEvidence] }));
        for (const [product, quantity, label] of [["FishParts/GenericFishScrapItem", entry.scrap[index]!, "Scrap"], [entry.part, 1, `${entry.name} part`]] as const) {
            const itemId = prefix + product;
            if (!catalog[itemId]) continue;
            routes.push(AcquisitionRouteSchema.parse({ id: routeId(`${fishId}/${itemId}`), rewardItemId: itemId, rewardAlias: alias(label),
                sourceId: "data:fishing/fortuna/processing", sourceKind: "other", context: { variant: suffix, stageLabel: `Process ${entry.name} with The Business` },
                quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "known", inputs: [{ itemId: fishId, count: 1 }], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence, fandomEvidence] }));
        }
    }
    return routes;
}

export function buildCetusGatheringReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.dataset === "WFCD: Plains resource gathering"))
        .sort((a, b) => a.id.localeCompare(b.id)).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|cetus-gathering", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "cetus-gathering", status: "in progress",
            nextAction: "Verify alternative methods, mining yields, and tool access for this exact resource.",
        }));
}

export function auditCetusGathering(routes: readonly AcquisitionRoute[]) {
    const selected = routes.filter(r => r.evidence.some(e => e.dataset === "WFCD: Plains resource gathering"));
    if (selected.length !== CETUS_VEIN_RESOURCES.length) throw new Error("Incomplete Plains gathering");
    for (const [name, suffix] of CETUS_VEIN_RESOURCES) {
        const id = "items:/Lotus/Types/Items/Gems/Eidolon/" + suffix;
        const matches = selected.filter(r => r.rewardItemId === id && r.sourceId === "data:openworld/cetus/mining");
        const r = matches[0];
        if (matches.length !== 1 || !r || r.availability !== "available" || r.chance.kind !== "unknown"
            || ((name === "Sentirum" || name === "Nyth") && (r.prerequisitesDisposition !== "partially-known"
                || !r.evidence.some(e => e.dataset === "Warframe Update 36: Jade Shadows"))))
            throw new Error("Invalid Plains gathering: " + name);
    }
}
