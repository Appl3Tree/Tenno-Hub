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
    // These products share the same catch/process mechanism, but their source
    // windows and yields differ. Keep the fish identities and sizes distinct.
    const processing = [
        { fish: "InfestedCommonDFishItem", name: "Amniophysi", product: "DeimosInfestedFishDPartItem",
            productName: "Waxen Sebum Deposit", yields: [3, 3, 3], source: "data:fishing/deimos/caves", window: "Fass or Vome" },
        { fish: "InfestedUncommonAFishItem", name: "Glutinox", product: "DeimosInfestedFishEPartItem",
            productName: "Sporulate Sac", yields: [1, 1, 1], source: "data:fishing/deimos/surface", window: "Vome" },
        { fish: "InfestedCommonAFishItem", name: "Cryptosuctus", product: "DeimosInfestedFishAPartItem",
            productName: "Pustulent Cognitive Nodule", yields: [1, 1, 1], source: "data:fishing/deimos/surface", window: "Fass" },
        { fish: "HybridRareAFishItem", name: "Aquapulmo", product: "DeimosInfestedFishAPartItem",
            productName: "Pustulent Cognitive Nodule", yields: [1, 1, 2], source: "data:fishing/deimos/surface", window: "Vome" },
    ];
    for (const entry of processing) for (const [index, suffix] of ["", "Medium", "Large"].entries()) {
        const prefix = "items:/Lotus/Types/Items/Fish/Deimos/";
        const fish = prefix + entry.fish + suffix;
        add({ rewardItemId: fish, rewardAlias: alias(entry.name), sourceId: entry.source, sourceKind: "other",
            context: { variant: suffix || "Basic", availabilityWindow: entry.window, stageLabel: "Catch " + entry.name },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawn and catch rates vary." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available", evidence: [fishing] });
        add({ rewardItemId: prefix + "FishParts/" + entry.product, rewardAlias: alias(entry.productName),
            sourceId: "data:fishing/deimos/processing", sourceKind: "other",
            context: { variant: entry.name + (suffix || "Basic"), stageLabel: "Process " + entry.name + " with Daughter" },
            quantityMin: entry.yields[index]!, quantityMax: entry.yields[index]!, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: fish, count: 1 }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fishing] });
    }
    for (const suffix of ["Item", "MediumItem", "LargeItem"]) {
        const prefix = "items:/Lotus/Types/Items/Fish/Solaris/";
        const fish = prefix + "SolarisCoolUncommonFishA" + suffix;
        add({ rewardItemId: fish, rewardAlias: alias("Recaster"), sourceId: "data:fishing/fortuna/cold-ponds", sourceKind: "other",
            context: { variant: suffix, availabilityWindow: "Cold weather", stageLabel: "Pond hotspot; Narrow-Spectrum Bait recommended" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawn and catch rates vary." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available", evidence: [fishing] });
        add({ rewardItemId: prefix + "FishParts/SolarisFishNeuralRelayItem", rewardAlias: alias("Recaster Neural Relay"),
            sourceId: "data:fishing/fortuna/processing", sourceKind: "other",
            context: { variant: "Recaster" + suffix, stageLabel: "Process Recaster with The Business" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: fish, count: 1 }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fishing] });
    }
    for (const suffix of ["Item", "MediumItem", "LargeItem"]) {
        const prefix = "items:/Lotus/Types/Items/Fish/Solaris/";
        const fish = prefix + "CorpusCoolCommonFishA" + suffix;
        add({ rewardItemId: fish, rewardAlias: alias("Sapcaddy"), sourceId: "data:fishing/fortuna/cold-lakes", sourceKind: "other",
            context: { variant: suffix, availabilityWindow: "Cold weather", stageLabel: "Lake; Broad-Spectrum Bait recommended" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawn and catch rates vary." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available", evidence: [fishing] });
        add({ rewardItemId: prefix + "FishParts/CorpusFishVenedoCaseItem", rewardAlias: alias("Sapcaddy Venedo Case"),
            sourceId: "data:fishing/fortuna/processing", sourceKind: "other",
            context: { variant: "Sapcaddy" + suffix, stageLabel: "Process Sapcaddy with The Business" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: fish, count: 1 }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fishing] });
    }
    for (const suffix of ["", "Medium", "Large"]) {
        const prefix = "items:/Lotus/Types/Items/Fish/Deimos/";
        const fish = prefix + "OrokinLegendaryAFishItem" + suffix;
        const fishEvidence = { ...fishing, sourceUrl: "https://wiki.warframe.com/w/Myxostomata" };
        add({ rewardItemId: fish, rewardAlias: alias("Myxostomata"), sourceId: "data:fishing/deimos/caves", sourceKind: "other",
            context: { variant: suffix || "Basic", availabilityWindow: "Vome", stageLabel: "Cave hotspot; Processed Vome Residue required" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawn and catch rates vary." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "syndicate-rank", id: "syndicate_entrati_rank4" }],
            availability: "available", evidence: [fishEvidence] });
        add({ rewardItemId: prefix + "FishParts/DeimosOrokinFishCPartItem", rewardAlias: alias("Cranial Foremount"),
            sourceId: "data:fishing/deimos/processing", sourceKind: "other",
            context: { variant: "Myxostomata" + (suffix || "Basic"), stageLabel: "Process Myxostomata with Daughter" },
            quantityMin: 2, quantityMax: 2, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: fish, count: 1 }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fishEvidence] });
    }
    const gem = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Star Crimzian",
        sourceUrl: "https://wiki.warframe.com/w/Star_Crimzian", field: "Reusable blueprint vendor and rank", confidence: "verified" as const };
    add({ rewardItemId: "items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/RareGemACutABlueprint",
        rewardAlias: { value: "Star Crimzian Blueprint", scope: "exact-source", sourceDataset: gem.dataset,
            rationale: "The reusable blueprint is sold by Old Man Suumbaat at Trusted.", evidence: gem },
        sourceId: "data:vendor/cetus/suumbaat", sourceKind: "vendor", context: { vendorId: "data:vendor/cetus/suumbaat" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: "currency:standing/ostron", amount: 7500 }],
        prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "syndicate-rank", id: "syndicate_ostron_rank3" }],
        availability: "available", evidence: [gem] });
    const pinion = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Voidplume Pinion",
        sourceUrl: "https://wiki.warframe.com/w/Voidplume_Pinion", field: "Dormant Void Angel drop", confidence: "verified" as const };
    add({ rewardItemId: "items:/Lotus/Types/Gameplay/Zariman/Resources/VoidAngelItem",
        rewardAlias: { value: "Voidplume Pinion", scope: "exact-source", sourceDataset: pinion.dataset,
            rationale: "A defeated Dormant Void Angel drops a Pinion pickup.", evidence: pinion },
        sourceId: "data:zariman/dormant-void-angel", sourceKind: "other", context: { stageLabel: "Collect the pickup after defeating a Dormant Void Angel" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available", evidence: [pinion] });
    for (const entry of [
        { name: "Silphsela", path: "DuviriPlantItemE", source: "data:duviri/sun-silph",
            stage: "Collect from Sun Silph on Duviri hills" },
        { name: "Tasoma Extract", path: "DuviriMushroomItem", source: "data:duviri/tasoma-caves",
            stage: "Collect Tasoma plants inside Duviri caves" },
    ]) {
        const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + entry.name,
            sourceUrl: "https://wiki.warframe.com/w/" + entry.name.replaceAll(" ", "_"),
            field: "Open world pickup location", confidence: "verified" as const };
        add({ rewardItemId: "items:/Lotus/Types/Gameplay/Duviri/Resource/" + entry.path,
            rewardAlias: { value: entry.name, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The resource is collected from the documented Duviri plant.", evidence },
            sourceId: entry.source, sourceKind: "other", context: { stageLabel: entry.stage },
            quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "Pickup locations and yields vary." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available", evidence: [evidence] });
    }
    const thermia = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Thermia Fractures",
        sourceUrl: "https://wiki.warframe.com/w/Thermia_Fractures", field: "Full coolant canister reward",
        confidence: "verified" as const };
    add({ rewardItemId: "items:/Lotus/Types/Items/MiscItems/Fissureum",
        rewardAlias: { value: "Diluted Thermia", scope: "exact-source", sourceDataset: thermia.dataset,
            rationale: "Four coolant contributions fill a canister and award one Diluted Thermia.", evidence: thermia },
        sourceId: "data:events/thermia-fractures", sourceKind: "event",
        context: { locationLabel: "Orb Vallis", availabilityWindow: "Recurring Thermia Fractures event",
            stageLabel: "Fill a coolant canister with four contributions across fractures" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available", evidence: [thermia] });
    const exploiter = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Exploiter Orb",
        sourceUrl: "https://wiki.warframe.com/w/Exploiter_Orb", field: "Guaranteed resource and Deck 12 summon",
        confidence: "verified" as const };
    add({ rewardItemId: "items:/Lotus/Types/Gameplay/Venus/Resources/ArachnoidCamperTerraItem",
        rewardAlias: { value: "Lazulite Toroid", scope: "exact-source", sourceDataset: exploiter.dataset,
            rationale: "The Exploiter Orb drops a Lazulite Toroid.", evidence: exploiter },
        sourceId: "data:orb-vallis/exploiter-deck-12", sourceKind: "enemy",
        context: { stageLabel: "Insert Diluted Thermia at Deck 12; one summon can serve the squad" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "known", inputs: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Fissureum", count: 1 }],
        costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known", prerequisites: [],
        availability: "available", evidence: [exploiter] });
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
