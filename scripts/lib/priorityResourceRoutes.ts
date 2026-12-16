import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

/** Documented fish processing and Shrine Defense rewards for high-impact inputs. */
export function buildPriorityResourceRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const add = (route: Omit<AcquisitionRoute, "id">) => {
        if (!catalog[route.rewardItemId] || route.inputs.some((input) => !catalog[input.itemId])) return;
        const key = JSON.stringify([route.rewardItemId, route.sourceId, route.context, route.inputs]);
        routes.push(AcquisitionRouteSchema.parse({ ...route,
            id: `route:priority-resource/${createHash("sha256").update(key).digest("hex").slice(0, 24)}` }));
    };
    const fishing = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Fishing",
        sourceUrl: "https://wiki.warframe.com/w/Fishing", field: "Species locations and processing yields", confidence: "verified" as const };
    const alias = (value: string) => ({ value, scope: "exact-source" as const, sourceDataset: fishing.dataset,
        rationale: "The fishing table identifies the species and its processing product.", evidence: fishing });
    const species = [
        { name: "Chondricord", prefix: "items:/Lotus/Types/Items/Fish/Deimos/", fish: "OrokinUncommonAFishItem",
            suffixes: ["", "Medium", "Large"], product: "FishParts/DeimosOrokinFishBPartItem", count: 2,
            catchSource: "data:fishing/deimos/caves", processSource: "data:fishing/deimos/processing",
            location: "Cambion Drift cave hotspots", processor: "Daughter" },
        { name: "Vitreospina", prefix: "items:/Lotus/Types/Items/Fish/Deimos/", fish: "HybridUncommonBFishItem",
            suffixes: ["", "Medium", "Large"], product: "FishParts/DeimosOrokinFishBPartItem", count: 1,
            catchSource: "data:fishing/deimos/caves", processSource: "data:fishing/deimos/processing",
            location: "Cambion Drift caves", processor: "Daughter" },
        { name: "Brickie", prefix: "items:/Lotus/Types/Items/Fish/Solaris/", fish: "CorpusWarmCommonFishB",
            suffixes: ["Item", "MediumItem", "LargeItem"], product: "FishParts/CorpusFishMuonBatteryItem", count: 1,
            catchSource: "data:fishing/fortuna/warm-ponds", processSource: "data:fishing/fortuna/processing",
            location: "Orb Vallis ponds and rivers", processor: "The Business", window: "Warm weather" },
        { name: "Tink", prefix: "items:/Lotus/Types/Items/Fish/Solaris/", fish: "SolarisCoolCommonFishA",
            suffixes: ["Item", "MediumItem", "LargeItem"], product: "FishParts/SolarisFishDissipatorCoilItem", count: 1,
            catchSource: "data:fishing/fortuna/cold-ponds", processSource: "data:fishing/fortuna/processing",
            location: "Orb Vallis ponds and rivers", processor: "The Business", window: "Cold weather" },
    ];
    for (const entry of species) for (const suffix of entry.suffixes) {
        const fish = entry.prefix + entry.fish + suffix;
        add({ rewardItemId: fish, rewardAlias: alias(entry.name), sourceId: entry.catchSource, sourceKind: "other",
            context: { locationLabel: entry.location, variant: suffix || "Basic",
                ...("window" in entry ? { availabilityWindow: entry.window } : {}) },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawn and catch rates vary." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available", evidence: [fishing] });
        const productName = entry.name === "Brickie" ? "Brickie Muon Battery" : entry.name === "Tink" ? "Tink Dissipator Coil" : "Spinal Core Section";
        add({ rewardItemId: entry.prefix + entry.product, rewardAlias: alias(productName),
            sourceId: entry.processSource, sourceKind: "other",
            context: { variant: entry.name + (suffix || "Basic"), stageLabel: `Process ${entry.name} with ${entry.processor}` },
            quantityMin: entry.count, quantityMax: entry.count, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: fish, count: 1 }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fishing] });
        const extras = entry.name === "Vitreospina" ? [
            { product: "FishParts/DeimosInfestedFishBPartItem", name: "Dendrite Blastoma", yields: [1, 1, 1] },
            { product: "FishParts/DeimosGenericOrokinFishPartItem", name: "Tubercular Gill System", yields: [2, 3, 4] },
            { product: "FishParts/DeimosGenericInfestedFishPartItem", name: "Ferment Bladder", yields: [2, 3, 4] },
        ] : entry.name === "Chondricord" ? [
            { product: "FishParts/DeimosGenericOrokinFishPartItem", name: "Tubercular Gill System", yields: [2, 3, 5] },
        ] : [];
        for (const extra of extras) {
            const quantity = extra.yields[entry.suffixes.indexOf(suffix)]!;
            add({ rewardItemId: entry.prefix + extra.product, rewardAlias: alias(extra.name),
                sourceId: entry.processSource, sourceKind: "other",
                context: { variant: entry.name + (suffix || "Basic"), stageLabel: `Process ${entry.name} with ${entry.processor}` },
                quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "known", inputs: [{ itemId: fish, count: 1 }], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fishing] });
        }
    }
    const official = { source: "official" as const, dataset: "Warframe Update 37",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/37-0-0", field: "Shrine Defense rewards and access", confidence: "verified" as const };
    add({ rewardItemId: "items:/Lotus/Types/Items/MiscItems/ShrineFragment",
        rewardAlias: { value: "Fate Pearl", scope: "exact-source", sourceDataset: official.dataset,
            rationale: "Normal Shrine Defense awards 14–18 Fate Pearls.", evidence: official },
        sourceId: "data:activity/cetus/shrine-defense", sourceKind: "mission", context: { locationLabel: "Saya’s Visions", gameMode: "Shrine Defense" },
        quantityMin: 14, quantityMax: 18, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: [
            { kind: "quest", id: "quest_once_awake" }, { kind: "quest", id: "quest_sayas_vigil" },
        ], availability: "available", evidence: [official] });
    // The Wiki identifies the fishing-bait inventory ID explicitly. Keep it
    // separate from the similarly named Wyrm Blood identity.
    const residue = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Resources/data",
        sourceUrl: "https://wiki.warframe.com/w/Module:Resources/data", field: "Fass Residue InternalName and acquisition",
        confidence: "verified" as const };
    add({ rewardItemId: "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA",
        rewardAlias: { value: "Fass Residue", scope: "exact-source", sourceDataset: residue.dataset,
            rationale: "The resource module identifies this exact inventory path as Fass Residue.", evidence: residue },
        sourceId: "data:openworld/deimos/fass-residue", sourceKind: "other",
        context: { locationLabel: "Cambion Drift", availabilityWindow: "Vome cycle", stageLabel: "Collect residue after Vome defeats Fass" },
        quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "Pickup yield is not specified." },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available",
        evidence: [residue, { source: "official", dataset: "Warframe Update 29",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/29-0-0", field: "Wyrm residue collection", confidence: "verified" }] });
    return routes;
}
