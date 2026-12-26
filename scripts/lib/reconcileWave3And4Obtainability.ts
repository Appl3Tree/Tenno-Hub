import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const WIKI = "https://wiki.warframe.com/w/";
const FOUNDERS_SOURCE = "data:unobtainable/founders";
const CIRCUIT_SOURCE = "data:duviri/circuit/steel-path";

function wiki(page: string, field: string): SourceEvidence {
    return {
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${page.replace(/_/g, " ")}`,
        sourceUrl: `${WIKI}${page}`,
        field,
        confidence: "verified",
    };
}

function questStageGrantEvidence(recordPath: string, stageIndex: number): SourceEvidence {
    return {
        source: "public-export",
        dataset: "Warframe Public Export Plus: ExportKeys.json",
        sourceUrl: "https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/8ca032d0c3379476c8623d7361ad057a569d0ecc/ExportKeys.json",
        recordPath,
        field: `chainStages[${stageIndex}].itemsToGiveWhenTriggered`,
        confidence: "verified",
    };
}

function routeId(rewardItemId: string, sourceId: string, suffix = ""): string {
    return createHash("sha256").update(`${rewardItemId}|${sourceId}|${suffix}`).digest("hex").slice(0, 24);
}

function displayName(record: unknown, fallback: string): string {
    if (record && typeof record === "object" && !Array.isArray(record) && "displayName" in record
        && typeof record.displayName === "string" && record.displayName.length > 0) return record.displayName;
    return fallback;
}

function makeRoute(
    catalog: Readonly<Record<string, unknown>>,
    rewardItemId: string,
    sourceId: string,
    sourceKind: AcquisitionRoute["sourceKind"],
    alias: string,
    evidence: readonly SourceEvidence[],
    details: Partial<AcquisitionRoute> = {},
): AcquisitionRoute | null {
    if (!catalog[rewardItemId] || evidence.length === 0) return null;
    const primary = evidence[0]!;
    return AcquisitionRouteSchema.parse({
        id: `route:wave3-4/${routeId(rewardItemId, sourceId, details.context?.rotation ?? "")}`,
        rewardItemId,
        rewardAlias: {
            value: alias,
            scope: "exact-source",
            sourceDataset: primary.dataset,
            rationale: "The cited primary source identifies this exact catalog item.",
            evidence: primary,
        },
        sourceId,
        sourceKind,
        context: {},
        quantityMin: null,
        quantityMax: null,
        chance: { kind: "unknown", reason: "The primary source does not publish a single exact probability or quantity." },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: sourceKind === "vendor" || sourceKind === "nightwave" || sourceKind === "market" ? "unknown" : "none",
        costs: [],
        prerequisitesDisposition: "partially-known",
        prerequisites: [],
        availability: "available",
        evidence: [...evidence],
        ...details,
    });
}

/**
 * Wave 3/4 exact-identity reconciliation. This intentionally handles only
 * families whose player-facing acquisition is established by a primary page;
 * all other catalog records remain unresolved rather than receiving guessed
 * routes.
 */
export function reconcileWave3And4Obtainability(
    routes: readonly AcquisitionRoute[],
    catalog: Readonly<Record<string, unknown>>,
    protectedItems: ReadonlySet<string> = new Set(),
): AcquisitionRoute[] {
    const result = [...routes];
    const initiallyRouted = new Set(routes.map((route) => route.rewardItemId));
    const seen = new Set(result.map((route) => `${route.rewardItemId}|${route.sourceId}`));
    const add = (
        rewardItemId: string,
        sourceId: string,
        sourceKind: AcquisitionRoute["sourceKind"],
        alias: string,
        evidence: readonly SourceEvidence[],
        details: Partial<AcquisitionRoute> = {},
    ) => {
        if (protectedItems.has(rewardItemId) || initiallyRouted.has(rewardItemId)) return;
        const key = `${rewardItemId}|${sourceId}`;
        if (seen.has(key)) return;
        const route = makeRoute(catalog, rewardItemId, sourceId, sourceKind, alias, evidence, details);
        if (!route) return;
        result.push(route);
        seen.add(key);
    };

    // Seram Beetle Shell is cut from Glappid by Fisher Hai-Luk. It is not an
    // official drop-table quantity, so retain unknown quantity/chance semantics.
    add(
        "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/NightLegendaryFishAPartItem",
        "data:fishing/cetus/processing",
        "other",
        "Seram Beetle Shell",
        [
            wiki("Seram_Beetle_Shell", "Cut from Glappid by Fisher Hai-Luk"),
            wiki("Glappid", "Glappid source and fishing location"),
            wiki("Fisher_Hai-Luk", "Fish processing vendor"),
        ],
        { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_cetus" }] },
    );

    // Duviri fish are fed to the Golden Maw; each exact fish identity shares
    // the same documented activity but receives its own exact route identity.
    const duviriFish: Array<[string, string, string]> = [
        ["DuviriFishAItem", "Inaak", "Inaak"], ["DuviriFishBItem", "Xiran", "Xiran"],
        ["DuviriFishCItem", "Haav", "Haav"], ["DuviriFishDItem", "Namaes", "Namaes"],
        ["DuviriFishEItem", "Seonn", "Seonn"], ["GenericDuviriFishPartAItem", "Nacreous Pebble", "Nacreous_Pebble"],
    ];
    for (const [path, alias, page] of duviriFish) {
        const id = `items:/Lotus/Types/Gameplay/Duviri/Resource/Fish/${path}`;
        add(id, "data:openworld/duviri", "other", alias,
            [wiki(page, "Duviri fish identity"), wiki("Feeding_the_Maw", "Duviri Golden Maw feeding")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }] });
    }

    // Incarnon Genesis blueprints are weekly Steel Path Circuit offerings, not
    // permanent Foundry blueprints. The exact catalog path is authoritative.
    for (const [id, record] of Object.entries(catalog)) {
        if (!id.includes("/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/") || !id.endsWith("IncarnonBlueprint")) continue;
        const alias = displayName(record, "Incarnon Genesis Blueprint");
        add(id, CIRCUIT_SOURCE, "circuit", alias,
            [wiki("The_Circuit", "Steel Path Circuit weekly Incarnon Genesis rotation"), wiki("Incarnon", "Incarnon Genesis weekly offerings")],
            {
                context: { difficulty: "Steel Path", availabilityWindow: "Weekly Circuit rotation" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }, { kind: "steel-path", id: "activity_steel_path" }],
            });
    }

    // Founders exclusives are permanently retired. Keep an explicit exact page
    // plus the Founders overview as lineage, never an available route.
    const founders: Array<[string, string]> = [
        ["items:/Lotus/Weapons/Tenno/Pistol/LatoPrime", "Lato Prime"],
        ["items:/Lotus/Weapons/Tenno/Melee/LongSword/SkanaPrime", "Skana Prime"],
    ];
    for (const [id, alias] of founders) add(id, FOUNDERS_SOURCE, "other", alias,
        [wiki(alias.replace(/ /g, "_"), "Founders Program exclusive (retired)"), wiki("Founders", "Founders-exclusive unobtainable item")],
        { availability: "retired", chance: { kind: "unknown", reason: "Founders-exclusive item; retired and no longer obtainable." } });

    // Retired Void Offerings, retired Railjack resource blueprints, and retired event items.
    const retiredFalseProfit: Array<[string, string]> = [
        ["items:/Lotus/Types/Restoratives/Consumable/CreditChipSmall", "Humble Void Offering"],
        ["items:/Lotus/Types/Restoratives/Consumable/CreditChipMedium", "Faithful Void Offering"],
        ["items:/Lotus/Types/Restoratives/Consumable/CreditChipLarge", "Passionate Void Offering"],
    ];
    for (const [id, alias] of retiredFalseProfit) add(id, "data:unobtainable/legacy", "event", alias,
        [wiki("Operation:_False_Profit", "Operation: False Profit retired Void Offering consumable")],
        { context: { isEvent: true, availabilityWindow: "Operation: False Profit (retired)" }, availability: "retired",
            chance: { kind: "unknown", reason: "Operation: False Profit event consumable; retired." } });

    for (const rjResource of ["AucruxBlueprint", "CarbidesBlueprint", "CubicsBlueprint", "GallosBlueprint", "IsosBlueprint", "KommsBlueprint"]) {
        const id = `items:/Lotus/Types/Recipes/RailjackResourceRecipes/${rjResource}`;
        add(id, "data:legacy/railjack-resource/general", "other", displayName(catalog[id], rjResource),
            [wiki("Railjack/Main", "Legacy Empyrean resource blueprint retired in Update 29.10")],
            { availability: "retired", prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_rising_tide" }],
                chance: { kind: "unknown", reason: "Retired in Update 29.10 Railjack resource consolidation." } });
    }

    const retiredEventItems: Array<[string, string, string, string]> = [
        ["items:/Lotus/Types/Keys/CorpusCaptureKey", "data:events/arid-fear", "Corpus Void Key", "Corpus_Void_Key"],
        ["items:/Lotus/Types/Items/Research/CaptureKeyBlueprint", "data:events/arid-fear", "Corpus Void Key Blueprint", "Corpus_Void_Key"],
        ["items:/Lotus/Types/Items/Research/DataMassPlus", "data:events/arid-fear", "Corpus Datamass", "Corpus_Datamass"],
        ["items:/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval", "data:unobtainable/legacy", "Tethra Shield Cipher", "Tethra_Shield_Cipher"],
        ["items:/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint", "data:unobtainable/legacy", "Tethra Shield Cipher Blueprint", "Tethra_Shield_Cipher"],
        ["items:/Lotus/Types/Items/MiscItems/DataFragment", "data:unobtainable/legacy", "Tethra Data Fragments", "Tethra_Data_Fragments"],
        ["items:/Lotus/Types/Items/Events/OperationsCredits", "data:events/scarlet-spear", "Scarlet Credits", "Operation:_Scarlet_Spear"],
    ];
    for (const [id, sourceId, alias, page] of retiredEventItems) {
        add(id, sourceId, "event", alias, [wiki(page, "Retired historical event item")],
            { context: { isEvent: true }, availability: "retired",
                chance: { kind: "unknown", reason: "Retired event item; no longer obtainable." } });
    }

    // Verified permanent gameplay families.
    const amber = "items:/Lotus/Types/Recipes/Components/AmberStarBlueprint";
    add(amber, "data:vendor/arbitrations/galatea", "vendor", "Ayatan Amber Star Blueprint",
        [wiki("Ayatan_Amber_Star", "Blueprint sold by Arbitration Honors"), wiki("Arbitrations", "Arbitration Honors vendor")],
        { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_arbitrations" }] });

    const oneTimeGrant = {
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" }, repeatability: "one-time",
    } as const;
    // The prerequisite tracker knows quest entry gates, not progress within a quest.
    add("items:/Lotus/Types/Recipes/Components/VorBoltRemoverBlueprint", "data:quest/vors-prize", "quest", "Ascaris Negator Blueprint",
        [wiki("Vor%27s_Prize?oldid=2801664#Interlude_III:_The_Orbiter,_Earth_Orbit", "Darvo grants the blueprint after his rescue at Mariana"),
            questStageGrantEvidence("/Lotus/Types/Keys/VorsPrize/VorsPrizeQuestKeyChain", 2)],
        { ...oneTimeGrant, context: { stageLabel: "Interlude III: Darvo's reward after Familiar Faces (Mariana, Earth)" },
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_awakening" }] });
    for (const [letter, name, stageIndex, anchor, stageLabel] of [
        ["A", "Scorched Beacon", 6, "Paying_with_Synthesis:_Mars", "Return to Cephalon Simaris after synthesizing three Arid Lancer targets on Mars"],
        ["B", "Chroma Signal", 9, "Investigate_the_source_of_the_transmission:_Morax,_Europa", "Complete the quest mission at Morax, Europa"],
        ["C", "Chroma Mark", 12, "Revisit_the_Derelict:_Alator,_Mars", "Complete Revisit the Derelict at Alator, Mars"],
    ] as const) {
        add(`items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeacon${letter}Blueprint`, "data:quest/the-new-strange", "quest", `${name} Blueprint`,
            [wiki(`The_New_Strange?oldid=2834353#${anchor}`, `${name} Blueprint granted at this stage`),
                questStageGrantEvidence("/Lotus/Types/Keys/DragonQuest/DragonQuestKeyChain", stageIndex)],
            { ...oneTimeGrant, context: { stageLabel }, prerequisitesDisposition: "partially-known", prerequisites: [
                { kind: "quest", id: "quest_stolen_dreams" }, { kind: "other", id: "junction_jupiter_europa" },
            ] });
    }
    // The first copy is already built; the separately sold blueprint crafts replacements.
    add("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon", "data:operator/amp-starter", "other", "Mote Amp",
        [wiki("Mote_Amp?oldid=2798752", "The Quills grant a built Mote Amp on the first visit"),
            { source: "official", dataset: "Warframe Hotfix 40.0.2", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/40-0-2",
                field: "Mote Amp automatically equipped when received from Quill Onkko in Cetus", confidence: "verified" },
            { source: "official", dataset: "Warframe Update 39: Isleweaver", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
                field: "Saya's Vigil no longer required to visit Cetus or receive the Mote Amp from Onkko", confidence: "verified" }],
        { ...oneTimeGrant, context: { locationLabel: "Cetus", stageLabel: "First visit to Quill Onkko" },
            prerequisitesDisposition: "known", prerequisites: [
                { kind: "quest", id: "quest_the_war_within" }, { kind: "other", id: "hub_cetus" },
            ] });

    // Railjack quest & Sigma/Proxima armaments.
    add("items:/Lotus/Types/Game/CrewShip/Ships/RailJack", "data:quest/rising-tide", "quest", "Railjack",
        [wiki("Railjack", "Unlocked by completing Rising Tide"), wiki("Rising_Tide", "Quest completion")],
        { quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_rising_tide" }] });
    add("items:/Lotus/Types/Items/ShipFeatureItems/RailjackCephalonShipFeatureItem", "data:quest/rising-tide", "quest", "Railjack Cephalon",
        [wiki("Cephalon_Cy", "Blueprint granted in Rising Tide"), wiki("Rising_Tide", "Quest reward")],
        { quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_rising_tide" }] });
    for (const [id, record] of Object.entries(catalog)) {
        if (!id.startsWith("items:/Lotus/Weapons/CrewShip/")) continue;
        add(id, "data:railjack/armaments", "other", displayName(record, "Railjack Armament"),
            [wiki("Railjack/Armaments", "Dry Dock Sigma research and Proxima salvage"), wiki("Dry_Dock", "Clan Dojo Dry Dock")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_rising_tide" }] });
    }

    // Open-world vendor tool, bait, and curative blueprints.
    const vendorBlueprints: Array<[string, string, string, string, string]> = [
        ["items:/Lotus/Types/Restoratives/Consumable/CatbrowVampireDisinfectBlueprint", "data:vendor/cetus/teasonai", "Vasca Curative Blueprint", "Vasca_Virus", "Master_Teasonai"],
        ["items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserBlueprint", "data:vendor/cetus/suumbaat", "Nosam Cutter Blueprint", "Old_Man_Suumbaat", "Mining"],
        ["items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserBBlueprint", "data:vendor/cetus/suumbaat", "Focused Nosam Cutter Blueprint", "Old_Man_Suumbaat", "Mining"],
        ["items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserCBlueprint", "data:vendor/cetus/suumbaat", "Advanced Nosam Cutter Blueprint", "Old_Man_Suumbaat", "Mining"],
        ["items:/Lotus/Types/Recipes/SolarisRecipes/Prospecting/MiningLaserSolarisBlueprint", "data:vendor/fortuna/smokefinger", "Sunpoint Plasma Drill Blueprint", "Smokefinger", "Mining"],
        ["items:/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBlueprint", "data:vendor/cetus/hai-luk", "Lanzo Fishing Spear Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBBlueprint", "data:vendor/cetus/hai-luk", "Tulok Fishing Spear Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Restoratives/Consumable/SpearFishingSpearCBlueprint", "data:vendor/cetus/hai-luk", "Peram Fishing Spear Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Restoratives/Consumable/RobofishSpearBBlueprint", "data:vendor/fortuna/business", "Shockprod Fishing Spear Blueprint", "Shockprod_Fishing_Spear", "The_Business"],
        ["items:/Lotus/Types/Restoratives/Consumable/RobofishSpearCBlueprint", "data:vendor/fortuna/business", "Stunna Fishing Spear Blueprint", "Stunna_Fishing_Spear", "The_Business"],
        ["items:/Lotus/Types/Recipes/Fishing/FishBaits/GenericFishBaitBlueprint", "data:vendor/cetus/hai-luk", "Peppered Bait Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Recipes/Fishing/FishBaits/BothUncommonFishBaitBlueprint", "data:vendor/cetus/hai-luk", "Twilight Bait Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Recipes/Fishing/FishBaits/BothRareFishBaitABlueprint", "data:vendor/cetus/hai-luk", "Murkray Bait Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Recipes/Fishing/FishBaits/NightRareFishBaitABlueprint", "data:vendor/cetus/hai-luk", "Norg Bait Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Recipes/Fishing/FishBaits/NightRareFishBaitBBlueprint", "data:vendor/cetus/hai-luk", "Cuthol Bait Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Recipes/Fishing/FishBaits/NightLegendaryFishBaitBlueprint", "data:vendor/cetus/hai-luk", "Glappid Bait Blueprint", "Fisher_Hai-Luk", "Fishing"],
        ["items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitBBlueprint", "data:vendor/deimos/daughter", "Processed Fass Residue Blueprint", "Processed_Fass_Residue", "Daughter"],
        ["items:/Lotus/Types/Game/FishBait/Infested/OrokinFishBaitBBlueprint", "data:vendor/deimos/daughter", "Processed Vome Residue Blueprint", "Processed_Vome_Residue", "Daughter"],
    ];
    for (const [id, sourceId, alias, p1, p2] of vendorBlueprints) {
        add(id, sourceId, "vendor", alias, [wiki(p1, "Vendor blueprint offering"), wiki(p2, "Open-world vendor")]);
    }

    // Verified weapon & part blueprint families.
    for (const bp of ["TnDagathBladeWhipBlueprint", "TnDagathBladeWhipBladeBlueprint", "TnDagathBladeWhipHiltBlueprint", "TnDagathBladeWhipHookBlueprint", "TnDagathBladeWhipStringBlueprint"]) {
        const id = `items:/Lotus/Types/Recipes/Weapons/WeaponParts/${bp}`;
        add(id, "data:dojo/dagaths-hollow", "clan", displayName(catalog[id], bp),
            [wiki("Dorrclave", "Researched in Dagath's Hollow")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "clan-research", id: "clan_room_dagaths_hollow" }] });
    }
    const melicaBps = [
        ["DuelistBowGripBlueprint", "Nunchasa"], ["DuelistBowLowerLimbBlueprint", "Nunchasa"],
        ["DuelistBowStringBlueprint", "Nunchasa"], ["DuelistBowUpperLimbBlueprint", "Nunchasa"],
        ["DuelistPistolsBarrelBlueprint", "Aksondol"], ["DuelistPistolsLinkBlueprint", "Aksondol"],
        ["DuelistPistolsReceiverBlueprint", "Aksondol"],
    ];
    for (const [bp, page] of melicaBps) {
        const id = `items:/Lotus/Types/Recipes/Weapons/WeaponParts/${bp}`;
        add(id, "data:vendor/zariman/cephalon-melica", "vendor", displayName(catalog[id], bp),
            [wiki(page, "Blueprint sold by Cephalon Melica"), wiki("Cephalon_Melica", "Vendor offering")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_angels_of_the_zariman" }] });
    }
    const hexWeapons: Array<[string, string]> = [
        ["items:/Lotus/Types/Recipes/Weapons/LasGooAKPlayerWeaponBlueprint", "EFV-5_Jupiter"],
        ["items:/Lotus/Types/Recipes/Weapons/LasGooPistolPlayerWeaponBlueprint", "EFV-8_Mars"],
        ["items:/Lotus/Types/Recipes/Weapons/LasGooSicklesPlayerWeaponBlueprint", "Dual_Viciss"],
        ["items:/Lotus/Types/Recipes/Weapons/LasrianNoxPlayerWeaponBlueprint", "Purgator_1"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/LasrianNoxPlayerWeaponBarrelBlueprint", "Purgator_1"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/LasrianNoxPlayerWeaponReceiverBlueprint", "Purgator_1"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/LasrianNoxPlayerWeaponStockBlueprint", "Purgator_1"],
    ];
    for (const [id, page] of hexWeapons) {
        add(id, "data:vendor/hollvania/the-hex", "vendor", displayName(catalog[id], page),
            [wiki(page, "Blueprint sold by Minerva (The Hex)"), wiki("The_Hex_(Syndicate)", "The Hex vendor")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_hex" }] });
    }

    // Nightwave Cred Offerings blueprints and rotating cosmetics.
    const nightwaveCredBps: Array<[string, string]> = [
        ["items:/Lotus/Types/Recipes/WarframeRecipes/TrapperChassisBlueprint", "Vauban"],
        ["items:/Lotus/Types/Recipes/WarframeRecipes/TrapperHelmetBlueprint", "Vauban"],
        ["items:/Lotus/Types/Recipes/WarframeRecipes/TrapperSystemsBlueprint", "Vauban"],
        ["items:/Lotus/Types/Recipes/Weapons/HeatDaggerBlueprint", "Heat_Dagger"],
        ["items:/Lotus/Types/Recipes/Helmets/WukongAltBHelmetBlueprint", "Wukong_Macak_Helmet"],
    ];
    for (const [id, page] of nightwaveCredBps) {
        add(id, "data:nightwave/cred-offerings", "nightwave", displayName(catalog[id], page),
            [wiki("Nightwave/Offerings", "Nightwave Cred Offerings rotating blueprint"), wiki(page, "Blueprint acquisition")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_nightwave" }] });
    }
    for (const [id, record] of Object.entries(catalog)) {
        if (!id.startsWith("items:/Lotus/Types/Recipes/Weapons/Skins/")) continue;
        add(id, "data:nightwave/cred-offerings", "nightwave", displayName(record, "Weapon Skin Blueprint"),
            [wiki("Nightwave/Offerings", "Nightwave Cred Offerings rotating weapon skin blueprint")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_nightwave" }] });
    }
    const nightwaveCosmetics: Array<[string, string]> = [
        ["items:/Lotus/Types/Items/Emotes/DaybreakEmote", "Daybreak_Armor_Bundle"],
        ["items:/Lotus/Types/Items/Emotes/LegionSaluteEmote", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/Emotes/WolfRageEmote", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/Duviri/NightwaveDuviriHeroDisplay", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/LisetPropNoraNightShip", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/Nightwave/GlassmakerShipDeco", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/NoraNightBobbleHead", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/NoraSeasonFourOrnament", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/NoraSeasonThreeOrnament", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/NoraSeasonTwoOrnament", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/NoraWolfOrnament", "Nightwave/Offerings"],
        ["items:/Lotus/Types/Items/ShipDecos/WolfBobbleHead", "Nightwave/Offerings"],
        ["items:/Lotus/Types/StoreItems/AvatarImages/AvatarImageNightwaveAmirHijackGlyph", "Nightwave/Offerings"],
        ["items:/Lotus/Types/StoreItems/AvatarImages/ImageWolfBright", "Nightwave/Offerings"],
        ["items:/Lotus/Types/StoreItems/AvatarImages/ImageWolfDark", "Nightwave/Offerings"],
        ["items:/Lotus/Upgrades/Skins/Armor/Daybreak/DaybreakArmourA", "Daybreak_Armor_Bundle"],
        ["items:/Lotus/Upgrades/Skins/Armor/Daybreak/DaybreakArmourC", "Daybreak_Armor_Bundle"],
        ["items:/Lotus/Upgrades/Skins/Armor/Daybreak/DaybreakArmourL", "Daybreak_Armor_Bundle"],
        ["items:/Lotus/Upgrades/Skins/Armor/NWIIIBossArmor/NWIIIBossAArmor", "Frakta_Shoulder_Guard"],
        ["items:/Lotus/Upgrades/Skins/Armor/Wolf/TennoWolfAArmor", "Saturn_Six_Armor_Bundle"],
        ["items:/Lotus/Upgrades/Skins/Armor/Wolf/TennoWolfCArmor", "Saturn_Six_Armor_Bundle"],
        ["items:/Lotus/Upgrades/Skins/Armor/Wolf/TennoWolfLArmor", "Saturn_Six_Armor_Bundle"],
        ["items:/Lotus/Upgrades/Skins/Clan/GlassmakerEmblemItem", "Nightwave/Series_3"],
        ["items:/Lotus/Upgrades/Skins/Clan/NoraSeasonTwoBadgeItem", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Clan/RadioLegionBadgeItem", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Clan/WolfBadgeItem", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Hoverboard/HoverboardStickerWolf", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/MeleeDangles/CephalonSugatraDangle", "Nightwave/Series_3"],
        ["items:/Lotus/Upgrades/Skins/Nightwave/CephPolearmSkin", "Heuris_Polearm_Skin"],
        ["items:/Lotus/Upgrades/Skins/Nightwave/DayBreakGlaiveSkin", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Nightwave/DaybreakCedoSkin", "Cedo_Daybreak_Skin"],
        ["items:/Lotus/Upgrades/Skins/Nightwave/DaybreakNukorSkin", "Nightwave/Offerings"],
        ["items:/Lotus/Upgrades/Skins/Operator/Accessories/NoraEarpiece", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Operator/BodySuits/BodySuitAdultDrifterB", "Drifter_Keeler_Suit_Collection"],
        ["items:/Lotus/Upgrades/Skins/Operator/Hoods/HoodAdultDrifterB", "Drifter_Keeler_Suit_Collection"],
        ["items:/Lotus/Upgrades/Skins/Operator/Leggings/LeggingsAdultDrifterB", "Drifter_Keeler_Suit_Collection"],
        ["items:/Lotus/Upgrades/Skins/Operator/Sleeves/SleevesAdultDrifterB", "Drifter_Keeler_Suit_Collection"],
        ["items:/Lotus/Upgrades/Skins/Scarves/CephSyandana", "Boolean_Syandana"],
        ["items:/Lotus/Upgrades/Skins/Scarves/TennoWolfBackpack", "Saturn_Six_Armor_Bundle"],
        ["items:/Lotus/Upgrades/Skins/Sigils/GlassmakerSigil", "Nightwave/Series_3"],
        ["items:/Lotus/Upgrades/Skins/Sigils/NightwaveAmirSigil", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Sigils/NoraSeasonTwoSigil", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Sigils/RadioLegionSigil", "Nightwave"],
        ["items:/Lotus/Upgrades/Skins/Sigils/WolfSigil", "Nightwave"],
    ];
    for (const [id, page] of nightwaveCosmetics) {
        add(id, "data:nightwave/general", "nightwave", displayName(catalog[id], page),
            [wiki(page, "Nightwave reward or Cred Offering"), wiki("Nightwave/Offerings", "Nightwave store rotation")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_nightwave" }] });
    }

    // The Hex's KIM date scenes and Höllvania vendor decorations / Peely Pix.
    for (const [id, record] of Object.entries(catalog)) {
        if (id.includes("/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDate")) {
            add(id, "data:vendor/syndicate/the-hex", "vendor", displayName(record, "Hex Date Captura Scene"),
                [wiki("K.I.M", "Hex KIM romance date Captura scenes"), wiki("The_Hex_(Quest)", "The Hex Captura offerings")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_hex" }] });
        } else if (id.startsWith("items:/Lotus/Types/Items/ShipDecos/Hollvania/LASx")) {
            const isFlare = id.includes("LASxStadium");
            add(id, isFlare ? "data:vendor/hollvania/flare" : "data:vendor/hollvania/the-hex", "vendor", displayName(record, "Höllvania Decoration"),
                [wiki(isFlare ? "Flare" : "Velimir", "Höllvania Central Mall vendor decoration"), wiki("The_Hex_(Syndicate)", "The Hex vendor")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_hex" }] });
        } else if (id.startsWith("items:/Lotus/Upgrades/Stickers/") || id === "items:/Lotus/Types/Items/ShipDecos/StickerPictureFrame") {
            add(id, "data:vendor/hollvania/the-hex", "vendor", displayName(record, "Peely Pix"),
                [wiki("Temporal_Archimedea", "Temporal Archimedea / Kaya Velasco Peely Pix offerings"), wiki("Pix_Chip", "Kaya Velasco Peely Pak and Display exchange")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_hex" }] });
        }
    }
    add("items:/Lotus/Types/Items/ShipDecos/1999FlareBandPoster", "data:vendor/hollvania/flare", "vendor", "Temple And The Rippers Tour Poster",
        [wiki("Flare", "Sold by Flare Varleon in Höllvania Central Mall"), wiki("The_Hex_(Syndicate)", "The Hex vendor")],
        { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_hex" }] });

    // Glyph Prism is a gear consumable, sold as a Market gear item; the two
    // charge variants are separate catalog identities.
    for (const id of [
        "items:/Lotus/Types/Restoratives/Consumable/GlyphConsumable",
        "items:/Lotus/Types/Restoratives/Consumable/GlyphConsumableNoCharges",
    ]) add(id, "data:market/platinum", "market", "Glyph Prism",
        [wiki("Glyph_Prism", "Market gear item")],
        { quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" }, costsDisposition: "unknown" });

    // Conservation tags, wounded Deimos companions, and syndicate medallions.
    const medallionSourceByPrefix: Array<[string, string]> = [
        ["Arbiters", "data:syndicate/arbiters-medallions"],
        ["Cephalon", "data:syndicate/cephalon-suda-medallions"],
        ["NewLoka", "data:syndicate/new-loka-medallions"],
        ["Perrin", "data:syndicate/perrin-sequence-medallions"],
        ["RedVeil", "data:syndicate/red-veil-medallions"],
        ["SteelMeridian", "data:syndicate/steel-meridian-medallions"],
    ];
    for (const [id, record] of Object.entries(catalog)) {
        if (id.includes("/Types/Items/Eidolon/AnimalTag")) {
            add(id, "data:activity/cetus/conservation", "other", displayName(record, "Conservation Tag"),
                [wiki("Conservation", "Plains of Eidolon conservation capture tag")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_cetus" }] });
        } else if (id.includes("/Types/Items/Solaris/AnimalTag")) {
            add(id, "data:activity/fortuna/conservation", "other", displayName(record, "Conservation Tag"),
                [wiki("Conservation", "Orb Vallis conservation capture tag")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_fortuna" }] });
        } else if (id.includes("/Types/Items/Deimos/AnimalTag")) {
            add(id, "data:activity/deimos/conservation", "other", displayName(record, "Conservation Tag"),
                [wiki("Conservation", "Cambion Drift conservation capture tag")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_necralisk" }] });
        } else if (id.startsWith("items:/Lotus/Types/Items/Deimos/WoundedInfested")) {
            const page = id.includes("Critter") ? "Vulpaphyla" : "Predasite";
            add(id, "data:activity/deimos/conservation", "other", displayName(record, page),
                [wiki(page, "Captured weakened companion in Cambion Drift"), wiki("Conservation", "Cambion Drift conservation")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_necralisk" }] });
        } else if (id.startsWith("items:/Lotus/Types/Items/SyndicateDogTags/") && /(?:Uncommon|Rare)DogTag$/.test(id)) {
            const match = medallionSourceByPrefix.find(([prefix]) => id.includes(`/${prefix}`));
            if (!match) continue;
            add(id, match[1], "other", displayName(record, "Syndicate Medallion"),
                [wiki("Syndicate_Medallions", "Found in Syndicate alert missions")],
                { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_relay" }] });
        }
    }

    // Exact gameplay identities whose primary pages document the activity but
    // do not publish a single roll probability or quantity.
    const addWikiActivity = (id: string, sourceId: string, sourceKind: AcquisitionRoute["sourceKind"], alias: string, pages: readonly string[], prerequisites: AcquisitionRoute["prerequisites"] = []) =>
        add(id, sourceId, sourceKind, alias, pages.map((page) => wiki(page, "Exact item acquisition and activity identity")),
            { prerequisitesDisposition: prerequisites.length ? "known" : "none", prerequisites });
    addWikiActivity("items:/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/SentientShardBrilliantTierTwoItem", "data:eidolon/tridolon", "other", "Radiant Eidolon Shard", ["Radiant_Eidolon_Shard", "Eidolon_Hunt"], [{ kind: "other", id: "hub_cetus" }]);
    addWikiActivity("items:/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/LephantisShardItem", "data:events/plague-star", "event", "Hemocyte Cystolith", ["Hemocyte_Cystolith", "Operation:_Plague_Star"], [{ kind: "other", id: "hub_cetus" }]);
    for (const id of ["items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystal", "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalMythic"]) {
        addWikiActivity(id, "data:activity/archon-hunt", "mission", "Archon Shard", ["Archon_Shard", "Archon_Hunt"], [{ kind: "other", id: "activity_archon_hunt" }]);
    }
    addWikiActivity("items:/Lotus/Types/Items/MiscItems/1999ConquestBucks", "data:transient/temporal-archimedea-gold-rewards", "mission", "Pix Chip", ["Temporal_Archimedea", "Pix_Chip"], [{ kind: "quest", id: "quest_the_hex" }]);
    for (const [id, alias] of [
        ["items:/Lotus/Types/Recipes/Lens/AttackLensOstronConvertBlueprint", "Eidolon Madurai Lens Blueprint"],
        ["items:/Lotus/Types/Recipes/Lens/DefenseLensOstronConvertBlueprint", "Eidolon Vazarin Lens Blueprint"],
        ["items:/Lotus/Types/Recipes/Lens/PowerLensOstronConvertBlueprint", "Eidolon Zenurik Lens Blueprint"],
        ["items:/Lotus/Types/Recipes/Lens/TacticLensOstronConvertBlueprint", "Eidolon Naramon Lens Blueprint"],
        ["items:/Lotus/Types/Recipes/Lens/WardLensOstronConvertBlueprint", "Eidolon Unairu Lens Blueprint"],
    ] as const) addWikiActivity(id, "data:eidolon/tridolon", "other", alias, ["Eidolon_Lens", "Eidolon_Hunt"], [{ kind: "other", id: "hub_cetus" }]);
    addWikiActivity("items:/Lotus/Types/Game/KubrowPet/KubrowPetCollarItem", "data:pets/kubrow", "other", "Nai-Zhen Kubrow Collar", ["Howl_of_the_Kubrow", "Kubrow"], [{ kind: "quest", id: "quest_howl_of_the_kubrow" }]);
    addWikiActivity("items:/Lotus/Types/Keys/MummyQuest/MummyArtifact01GearItem", "data:quest/sands-of-inaros", "quest", "Sacred Vessel", ["Sands_of_Inaros"], [{ kind: "quest", id: "quest_sands_of_inaros" }]);
    addWikiActivity("items:/Lotus/Types/Keys/Nightwave/GlassmakerBossFightKey", "data:key/enter-nihils-oubliette", "mission", "Enter Nihil's Oubliette", ["Nihil", "Nightwave"], [{ kind: "other", id: "activity_nightwave" }]);
    addWikiActivity("items:/Lotus/Types/Restoratives/Consumable/Synthetics/FlareDemo", "data:vendor/cetus/nakak/synthicator-blueprints", "vendor", "Fosfor Rahd", ["Fosfor", "Fosfor_Rahd"], [{ kind: "other", id: "hub_cetus" }]);
    addWikiActivity("items:/Lotus/Types/Restoratives/Consumable/CameraConsumable", "data:market/credits", "market", "Remote Observer", ["Remote_Observer"]);
    addWikiActivity("items:/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint", "data:clan/tenno-lab", "clan", "Air Support Charges x100 Blueprint", ["Air_Support_Charges"], [{ kind: "clan-research", id: "clan_room_tenno_lab" }]);
    const dojoBlueprints: Array<[string, string]> = [
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/DamageDebuffKeyBlueprint", "Extinguished Dragon Key Blueprint"],
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/HealthDebuffKeyBlueprint", "Bleeding Dragon Key Blueprint"],
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/ShieldDebuffKeyBlueprint", "Decaying Dragon Key Blueprint"],
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/SpeedDebuffKeyBlueprint", "Hobbled Dragon Key Blueprint"],
    ];
    for (const [id, alias] of dojoBlueprints) addWikiActivity(id, "data:dojo/orokin-lab", "clan", alias, ["Research", "Clan"], [{ kind: "clan-research", id: "clan_room_orokin_lab" }]);
    for (const [id, alias] of [
        ["items:/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadABlueprint", "Hound Blueprint"],
        ["items:/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadBBlueprint", "Hound Blueprint"],
        ["items:/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadCBlueprint", "Hound Blueprint"],
    ] as const) addWikiActivity(id, "data:lich/tenet", "other", alias, ["Hound_(Companion)", "Sister_of_Parvos"], [{ kind: "other", id: "activity_sister_of_parvos" }]);
    add(
        "items:/Lotus/Types/Items/FusionTreasures/OroFusexH",
        "data:vendor/arbitrations/galatea",
        "vendor",
        "Ayatan Zambuka Sculpture",
        [wiki("Ayatan_Treasures", "Sold exclusively by Arbitration Honors for 50 Vitus Essence")],
        {
            context: { vendorId: "data:vendor/arbitrations/galatea", locationLabel: "Arbitration Honors, Relay" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            costsDisposition: "known",
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/Elitium", amount: 50 }],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity_arbitrations" }],
        },
    );
    add(
        "items:/Lotus/Types/Items/FusionTreasures/OroFusexJ",
        "data:nightwave/rank-reward",
        "nightwave",
        "Ayatan Hemakara Sculpture",
        [wiki("Ayatan_Treasures", "Operation: Orphix Venom (1,000 points) and Nightwave Intermission III Rank 22 reward")],
        {
            context: { locationLabel: "Nightwave", availabilityWindow: "Operation: Orphix Venom / Nightwave Intermission III Rank 22" },
            costsDisposition: "none",
            costs: [],
            availability: "temporarily-unavailable",
        },
    );
    for (const [id, alias] of Object.entries(catalog)) {
        if (id.startsWith("items:/Lotus/Types/Gameplay/1999Wf/Gifts/")) addWikiActivity(id, "data:1999/resources", "other", displayName(catalog[id], alias), ["Kinemantik_Instant_Messenger"]);
        else if (id.startsWith("items:/Lotus/Types/Items/SongItems/")) addWikiActivity(id, "data:system/daily-tribute", "other", displayName(catalog[id], alias), ["Somachord", "Daily_Tribute"]);
        else if (id.startsWith("items:/Lotus/Types/PickUps/LoreCards/LoreCardItem/")) addWikiActivity(id, "data:vendor/syndicate/cephalon-simaris", "vendor", displayName(catalog[id], alias), ["Prex", "Cephalon_Simaris"]);
    }
    add("items:/Lotus/Types/Recipes/Components/BrandRemovalBlueprint", "data:inbox/grustrag-bolt", "other", "Grustrag Bolt Release Blueprint",
        [wiki("The_Grustrag_Three?oldid=2797414#Defeat", "The Lotus mails the blueprint to the player whose Warframe was captured and bolted"),
            { source: "official", dataset: "Warframe Hotfix 32.2.9", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-2-9",
                field: "Crafting the Grustrag Bolt Release removes the bolt", confidence: "verified" }],
        {
            context: { stageLabel: "Lotus inbox on return to the Orbiter" },
            quantityMin: 1, quantityMax: 1,
            chance: {
                kind: "conditional", value: 1, semantics: "table-slot",
                condition: "The Grustrag Three capture you and attach a Grustrag Bolt to your Warframe",
                trigger: { kind: "unknown", reason: "Only marked players can be captured; capture is not an enemy drop roll." },
            },
        });
    addWikiActivity("items:/Lotus/Types/Ship/LandscapeTrapLight", "data:extractor/earth", "other", "Titan Extractor", ["Extractor"]);
    addWikiActivity("items:/Lotus/Types/Ship/VoidTraderResourceDrone", "data:baro/void-trader", "vendor", "Prisma Niroda Extractor", ["Baro_Ki%27Teer", "Extractor"]);

    const retired: Array<[string, string, string]> = [
        ["items:/Lotus/Types/Restoratives/Consumable/AlphaCorruptor", "Alpha Corruptor", "Operation_Sling-Stone"],
        ["items:/Lotus/Types/Restoratives/Consumable/BetaCorruptor", "Beta Corruptor", "Operation_Sling-Stone"],
        ["items:/Lotus/Types/Keys/ColonistRescueBonusKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
        ["items:/Lotus/Types/Keys/ColonistRescueEasyKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
        ["items:/Lotus/Types/Keys/ColonistRescueHardKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
        ["items:/Lotus/Types/Keys/ColonistRescueMediumKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
        ["items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiEventCurseItemA", "Curse Of Knowing", "Operation:_Gargoyle%27s_Cry"],
        ["items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiEventCurseItemB", "Curse Of Hearing", "Operation:_Gargoyle%27s_Cry"],
        ["items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiEventCurseItemC", "Curse Of Seeing", "Operation:_Gargoyle%27s_Cry"],
        ["items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiEventOctopedeItem", "Grotesque Splinter", "Operation:_Gargoyle%27s_Cry"],
        ["items:/Lotus/Types/Items/RelayRebuild/PhaseOneFireElement", "Pyrus Essence", "The_Pyrus_Project"],
        ["items:/Lotus/Types/Items/RelayRebuild/PhaseOneClanItemBlueprint", "Relay Strut Component Blueprint", "The_Pyrus_Project"],
        ["items:/Lotus/Types/Items/SyndicateDogTags/KelaEventDogTag", "Rathuum Prisoner Coordinates", "Operation:_Rathuum"],
        ["items:/Lotus/Types/Game/KubrowPet/KubrowPetFood", "DNA Stabilizers", "DNA_Stabilizer"],
        ["items:/Lotus/Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint", "Arcane Scorpion Helmet Blueprint", "Arcane_Helmet"],
    ];
    for (const [id, alias, page] of retired) add(id, "data:unobtainable/legacy", "other", alias, [wiki(page, "Retired or historical item; no current acquisition")], { availability: "retired", chance: { kind: "unknown", reason: "Retired item; no current acquisition route." } });
    for (const [id, record] of Object.entries(catalog)) if (id.startsWith("items:/Lotus/Types/Game/SpectreArmies/")) add(id, "data:unobtainable/legacy", "other", displayName(record, "Spectre Regiment"), [wiki("Solar_Rail", "Retired Solar Rail regiment item")], { availability: "retired", chance: { kind: "unknown", reason: "Solar Rail regiment item retired with Solar Rails." } });

    return result;
}
