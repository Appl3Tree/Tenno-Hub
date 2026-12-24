import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

const wiki = (page: string, field: string): SourceEvidence => ({
    source: "warframe-wiki", dataset: `Warframe Wiki: ${page}`, sourceUrl: `https://wiki.warframe.com/w/${page}`,
    field, confidence: "verified",
});
const official = (dataset: string, field: string, sourceUrl = "https://www.warframe.com/droptables"): SourceEvidence => ({
    source: "official", dataset, sourceUrl, field, confidence: "verified",
});
const routeId = (key: string) => `route:milestone4/${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;

type Catalog = Readonly<Record<string, unknown>>;
type Extra = Partial<Pick<AcquisitionRoute, "context" | "prerequisitesDisposition" | "prerequisites" | "availability" | "quantityMin" | "quantityMax" | "chance" | "inputs" | "inputDisposition" | "costs" | "costsDisposition">>;

function make(catalog: Catalog, rewardItemId: string, sourceId: string, sourceKind: AcquisitionRoute["sourceKind"],
    alias: string, evidence: SourceEvidence[], extra: Extra = {}): AcquisitionRoute | null {
    if (!catalog[rewardItemId]) return null;
    const chance = extra.chance ?? { kind: "unknown" as const, reason: "The checked-in source identifies the acquisition but does not publish a per-roll probability." };
    const quantityMin = extra.quantityMin ?? null;
    const quantityMax = extra.quantityMax ?? quantityMin;
    return AcquisitionRouteSchema.parse({
        id: routeId(`${rewardItemId}|${sourceId}|${JSON.stringify(extra.context ?? {})}`), rewardItemId, sourceId, sourceKind,
        rewardAlias: { value: alias, scope: "exact-source", sourceDataset: evidence[0]!.dataset,
            rationale: "The checked-in primary source identifies this exact reward and source.", evidence: evidence[0]! },
        context: extra.context ?? {}, quantityMin, quantityMax, chance,
        inputDisposition: extra.inputDisposition ?? "none", inputs: extra.inputs ?? [],
        costsDisposition: extra.costsDisposition ?? "none", costs: extra.costs ?? [],
        prerequisitesDisposition: extra.prerequisitesDisposition ?? "known", prerequisites: extra.prerequisites ?? [],
        availability: extra.availability ?? "available", evidence,
    });
}

const item = (path: string) => `items:${path}`;
const DUCATS_ID = item("/Lotus/Types/Items/MiscItems/PrimeBucks");
const STEEL_ESSENCE_ID = item("/Lotus/Types/Items/MiscItems/SteelEssence");
const MOTHER_TOKEN_ID = item("/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB");

const houndBlueprints = [
    ["BodyA", "Adlet Core"], ["BodyB", "Garmr Core"], ["BodyC", "Raiju Core"],
    ["HeadA", "Dorma Hound"], ["HeadB", "Bhaira Hound"], ["HeadC", "Hec Hound"],
    ["LegsA", "Cela Bracket"], ["LegsB", "Urga Bracket"], ["LegsC", "Zubb Bracket"],
    ["TailA", "Wanz Stabilizer"], ["TailB", "Hinta Stabilizer"], ["TailC", "Frak Stabilizer"],
] as const;

type Spec = {
    path: string;
    alias: string;
    sourceId: string;
    sourceKind: AcquisitionRoute["sourceKind"];
    evidence: SourceEvidence[];
    extra?: Extra;
};

export function buildMilestone4AcquisitionRoutes(catalog: Catalog, officialRows: readonly OfficialRow[]): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const add = (spec: Spec) => {
        const route = make(catalog, item(spec.path), spec.sourceId, spec.sourceKind, spec.alias, spec.evidence, spec.extra);
        if (route) routes.push(route);
    };

    // 1. Sister of Parvos Hound component blueprints (12)
    const sisterEvidence = [
        official("Warframe Update 30.5: Sisters of Parvos", "Vanquishing or converting a Sister awards a Hound and a Hound component blueprint", "https://www.warframe.com/en/patch-notes/pc/30-5-0"),
        wiki("Hound_%28Companion%29", "Random Hound component blueprint on Sister vanquish or conversion"),
    ];
    for (const [suffix, name] of houndBlueprints) {
        add({
            path: `/Lotus/Types/Recipes/ZanukaPetParts/ZanukaPetPart${suffix}Blueprint`,
            alias: `${name} Blueprint`,
            sourceId: "data:lich/tenet",
            sourceKind: "other",
            evidence: sisterEvidence,
            extra: {
                context: { locationLabel: "Sisters of Parvos", variant: "Hound component blueprint on vanquish or conversion" },
                prerequisites: [{ kind: "other", id: PR.ACTIVITY_SISTER_PARVOS }],
                quantityMin: 1, quantityMax: 1,
                chance: { kind: "unknown", reason: "Vanquishing or converting a Sister of Parvos guarantees one random Hound part blueprint; per-part probabilities are unpublished.", reasonCode: "not-published" },
            },
        });
    }

    // 2. Railjack Proxima direct resource drops (6)
    const railjackEvidence = [wiki("Empyrean", "Railjack Proxima mission, asteroid and enemy resource pickups")];
    for (const name of ["Bracoid", "Copernics", "Fresnels", "Kesslers", "Pustrels", "Trachons"] as const) {
        add({
            path: `/Lotus/Types/Items/RailjackMiscItems/${name}RailjackItem`,
            alias: name,
            sourceId: "data:railjack/proxima",
            sourceKind: "mission",
            evidence: railjackEvidence,
            extra: {
                context: { locationLabel: "Railjack Proxima", stageLabel: "Mission, asteroid and enemy pickups" },
                prerequisites: [{ kind: "other", id: PR.SYSTEM_RAILJACK_OWNED }],
            },
        });
    }

    // 3. Forma variants (Stance Forma & Umbra Forma)
    add({
        path: "/Lotus/Types/Recipes/Components/FormaStanceBlueprint",
        alias: "Stance Forma Blueprint",
        sourceId: "data:vendor/steel-path/teshin",
        sourceKind: "vendor",
        evidence: [wiki("Stance_Forma", "Teshin Steel Path Honors permanent offering for 10 Steel Essence")],
        extra: {
            context: { vendorId: "data:vendor/steel-path/teshin", locationLabel: "Teshin, Relay", rotation: "Steel Path Honors" },
            costsDisposition: "known", costs: [{ currencyId: STEEL_ESSENCE_ID, amount: 10 }],
            prerequisites: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH_HONORS }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Components/UmbraFormaBlueprint",
        alias: "Umbra Forma Blueprint",
        sourceId: "data:vendor/steel-path/teshin",
        sourceKind: "vendor",
        evidence: [wiki("Umbra_Forma", "Teshin Steel Path Honors 8-week rotating offering for 150 Steel Essence")],
        extra: {
            context: { vendorId: "data:vendor/steel-path/teshin", locationLabel: "Teshin, Relay", rotation: "Steel Path Honors",
                availabilityWindow: "Once during the Umbra Forma week of the 8-week rotation" },
            costsDisposition: "known", costs: [{ currencyId: STEEL_ESSENCE_ID, amount: 150 }],
            prerequisites: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH_HONORS }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Components/UmbraFormaBlueprint",
        alias: "Umbra Forma Blueprint",
        sourceId: "data:nightwave/rank-reward",
        sourceKind: "nightwave",
        evidence: [wiki("Nightwave", "Nightwave seasonal rank reward")],
        extra: {
            context: { locationLabel: "Nightwave", availabilityWindow: "Seasonal Nightwave rank milestone" },
            prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });

    // 4. Duviri Cinta Bow parts (4)
    const enigmaEvidence = [wiki("Enigma_Puzzles", "Cinta component blueprints from Enigma Gyrum puzzles in Duviri")];
    for (const [part, name] of [
        ["DaxDuviriAsymmetricalLongBowGripBlueprint", "Cinta Grip Blueprint"],
        ["DaxDuviriAsymmetricalLongBowLowerLimbBlueprint", "Cinta Lower Limb Blueprint"],
        ["DaxDuviriAsymmetricalLongBowStringBlueprint", "Cinta String Blueprint"],
        ["DaxDuviriAsymmetricalLongBowUpperLimbBlueprint", "Cinta Upper Limb Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/Recipes/Weapons/WeaponParts/${part}`,
            alias: name,
            sourceId: "data:duviri/enigma",
            sourceKind: "other",
            evidence: enigmaEvidence,
            extra: {
                context: { locationLabel: "Duviri", stageLabel: "Solve an Enigma Gyrum puzzle" },
                prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
                quantityMin: 1, quantityMax: 1,
            },
        });
    }

    // 5. 1999 / Scaldra weapon component blueprints (8) — Minerva Hendricks (The Hex Rank 5, 5,000 Standing)
    const minervaEvidence = [
        official("Warframe Update 38.5: Techrot Encore", "Minerva Hendricks wares in Höllvania Central Mall", "https://www.warframe.com/patch-notes/pc/38-5-0"),
        wiki("Minerva", "Scaldra weapon component blueprints at Rank 5 (Pizza Party) for 5,000 Standing"),
    ];
    for (const [part, name] of [
        ["LasGooAKPlayerWeaponBarrelBlueprint", "EFV-5 Jupiter Barrel Blueprint"],
        ["LasGooAKPlayerWeaponReceiverBlueprint", "EFV-5 Jupiter Receiver Blueprint"],
        ["LasGooAKPlayerWeaponStockBlueprint", "EFV-5 Jupiter Stock Blueprint"],
        ["LasGooPistolPlayerWeaponBarrelBlueprint", "EFV-8 Mars Barrel Blueprint"],
        ["LasGooPistolPlayerWeaponReceiverBlueprint", "EFV-8 Mars Receiver Blueprint"],
        ["LasGooPistolPlayerWeaponStockBlueprint", "EFV-8 Mars Stock Blueprint"],
        ["LasGooSicklesPlayerWeaponBladeBlueprint", "Dual Viciss Blade Blueprint"],
        ["LasGooSicklesPlayerWeaponHiltBlueprint", "Dual Viciss Hilt Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/Recipes/Weapons/WeaponParts/${part}`,
            alias: name,
            sourceId: "data:vendor/hollvania/the-hex",
            sourceKind: "vendor",
            evidence: minervaEvidence,
            extra: {
                context: { vendorId: "minerva", locationLabel: "Minerva Hendricks, Höllvania Central Mall" },
                costsDisposition: "known", costs: [{ currencyId: "currency:standing/the-hex", amount: 5000 }],
                prerequisites: [{ kind: "quest", id: PR.THE_HEX }, { kind: "syndicate-rank", id: PR.SYNDICATE_HEX_RANK5 }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }

    // 6. Infested K-Drive Feverspine parts (4) — Cambion Drift K-Drive Races
    const feverspineEvidence = [wiki("Feverspine", "Cambion Drift K-Drive race rewards for Feverspine, Gristlebuck, Nodulite and Steeba blueprints")];
    for (const [part, name] of [
        ["HoverboardInfestedBDeckBlueprint", "Feverspine Blueprint"],
        ["HoverboardInfestedBEngineBlueprint", "Gristlebuck Blueprint"],
        ["HoverboardInfestedBFrontBlueprint", "Nodulite Blueprint"],
        ["HoverboardInfestedBJetBlueprint", "Steeba Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardInfestedB/${part}`,
            alias: name,
            sourceId: "data:activity/deimos/k-drive-races",
            sourceKind: "mission",
            evidence: feverspineEvidence,
            extra: {
                context: { locationLabel: "Cambion Drift, Deimos", stageLabel: "Complete Cambion Drift K-Drive races" },
                prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }

    // 7. Quest / Nightwave / Vendor / Invasion Weapons (12)
    const nightwaveWeaponEvidence = [wiki("Nightwave/Offerings", "Always-available melee weapon blueprints for 50 Nightwave Cred")];
    for (const [part, name] of [
        ["CeramicDaggerBlueprint", "Ceramic Dagger Blueprint"],
        ["HeatSwordBlueprint", "Heat Sword Blueprint"],
        ["JawBlueprint", "Jaw Sword Blueprint"],
        ["PangolinSwordBlueprint", "Pangolin Sword Blueprint"],
        ["PlasmaSwordBlueprint", "Plasma Sword Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/Recipes/Weapons/${part}`,
            alias: name,
            sourceId: "data:nightwave/cred-offerings",
            sourceKind: "nightwave",
            evidence: nightwaveWeaponEvidence,
            extra: {
                context: { vendorId: "data:nightwave/cred-offerings", locationLabel: "Nightwave Cred Offerings", variant: "Always available weapon blueprint" },
                costsDisposition: "known", costs: [{ currencyId: "currency:nightwave-cred", amount: 50 }],
                prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }
    add({
        path: "/Lotus/Types/Recipes/Weapons/UmbraKatanaBlueprint",
        alias: "Skiajati Blueprint",
        sourceId: "data:quest/the-sacrifice",
        sourceKind: "quest",
        evidence: [wiki("Skiajati", "The Sacrifice quest completion reward")],
        extra: {
            context: { locationLabel: "The Sacrifice", availabilityWindow: "One-time quest completion" },
            prerequisites: [{ kind: "quest", id: PR.SACRIFICE }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Weapons/GrimoireBlueprint",
        alias: "Grimoire Blueprint",
        sourceId: "data:quest/whispers-in-the-walls",
        sourceKind: "quest",
        evidence: [wiki("Grimoire", "Whispers in the Walls quest reward and Cavia Bird 3 offering")],
        extra: {
            context: { locationLabel: "Whispers in the Walls", availabilityWindow: "One-time quest completion" },
            prerequisites: [{ kind: "quest", id: PR.WHISPERS_WALL }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Weapons/GrimoireBlueprint",
        alias: "Grimoire Blueprint",
        sourceId: "data:vendor/syndicate/cavia",
        sourceKind: "vendor",
        evidence: [wiki("Bird_3", "Bird 3 (Cavia Rank 4 Scholar) offering for 50,000 Cavia Standing")],
        extra: {
            context: { vendorId: "data:vendor/syndicate/cavia", locationLabel: "Bird 3, Sanctum Anatomica" },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/cavia", amount: 50000 }],
            prerequisites: [{ kind: "quest", id: PR.WHISPERS_WALL }, { kind: "syndicate-rank", id: "syndicate_cavia_rank4" }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Weapons/SentRifleNewWarGunBlueprint",
        alias: "Basmu Blueprint",
        sourceId: "data:vendor/deimos/daughter",
        sourceKind: "vendor",
        evidence: [wiki("Basmu", "Sold by Daughter during Nights of Naberus for 125 Mother Tokens")],
        extra: {
            context: { vendorId: "daughter", locationLabel: "Daughter, Necralisk", isEvent: true, availabilityWindow: "Nights of Naberus" },
            costsDisposition: "known", costs: [{ currencyId: MOTHER_TOKEN_ID, amount: 125 }],
            prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Weapons/TC2024AK47Blueprint",
        alias: "AX-52 Blueprint",
        sourceId: "data:vendor/hollvania/the-hex",
        sourceKind: "vendor",
        evidence: [wiki("AX-52", "Sold by Amir Beckett in Höllvania Central Mall at Rank 4 for 30,000 Standing")],
        extra: {
            context: { vendorId: "amir", locationLabel: "Amir Beckett, Höllvania Central Mall" },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/the-hex", amount: 30000 }],
            prerequisites: [{ kind: "quest", id: PR.THE_HEX }, { kind: "syndicate-rank", id: PR.SYNDICATE_HEX_RANK4 }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Weapons/SnipetronBlueprint",
        alias: "Snipetron Blueprint",
        sourceId: "data:vendor/cetus/nakak/operational-supply",
        sourceKind: "vendor",
        evidence: [wiki("Operational_Supply", "Snipetron Blueprint at Rank 1 (Collaborator) for 3,000 Standing and 5,000 Credits")],
        extra: {
            context: { vendorId: "data:vendor/cetus/nakak/operational-supply", locationLabel: "Nakak, Cetus", isEvent: true, availabilityWindow: "Operation: Plague Star" },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/operational-supply", amount: 3000 }, { currencyId: "currency:credits", amount: 5000 }],
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_operational_supply_rank1" }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint",
        alias: "Snipetron Vandal Blueprint",
        sourceId: "data:invasion/rewards",
        sourceKind: "invasion",
        evidence: [wiki("Snipetron_Vandal", "Rotating Corpus/Grineer Invasion battle pay reward")],
        extra: {
            context: { locationLabel: "Invasion", availabilityWindow: "Active Invasion rotation" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Weapons/ZarimanHeavyScytheIncarnonBlueprint",
        alias: "Thalys Blueprint",
        sourceId: "data:vendor/duviri/acrithis",
        sourceKind: "vendor",
        evidence: [
            official("Warframe Update 39: Isleweaver", "Acrithis offers Thalys Blueprint for Scuttler Husks", "https://www.warframe.com/en/patch-notes/pc/39-0-0"),
            wiki("Thalys", "Purchased from Acrithis or Dominus Thrax"),
        ],
        extra: {
            context: { vendorId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis, Dormizone" },
            costsDisposition: "unknown",
            prerequisites: [{ kind: "quest", id: PR.THE_HEX }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });

    // 8. Limbo Theorem Keys (3)
    const limboEvidence = [wiki("The_Limbo_Theorem", "Quest stage blueprint rewards for Chassis, Neuroptics and Systems Theorems")];
    for (const [part, name] of [
        ["LimboChassisKeyBlueprint", "Limbo Chassis Theorem Blueprint"],
        ["LimboHelmetKeyBlueprint", "Limbo Neuroptics Theorem Blueprint"],
        ["LimboSystemsKeyBlueprint", "Limbo Systems Theorem Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/Keys/LimboQuest/${part}`,
            alias: name,
            sourceId: "data:quest/the-limbo-theorem",
            sourceKind: "quest",
            evidence: limboEvidence,
            extra: {
                context: { locationLabel: "The Limbo Theorem", availabilityWindow: "Quest progression" },
                prerequisites: [{ kind: "quest", id: PR.LIMBO_THEOREM }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }

    // 9. Gear / Stims / Fosfor / Apothics / Void Offerings / Antiserum / Potent Pherliac (16)
    add({
        path: "/Lotus/Types/Recipes/Components/CorruptedBombardBallBlueprint",
        alias: "Corrupted Bombard Specter Blueprint",
        sourceId: "data:baro/void-trader",
        sourceKind: "vendor",
        evidence: [wiki("Specter", "Corrupted Bombard Specter Blueprint sold by Baro Ki'Teer")],
        extra: {
            context: { vendorId: "data:baro/void-trader", locationLabel: "Baro Ki’Teer, Relay", availabilityWindow: "When stocked by Baro Ki’Teer" },
            costsDisposition: "unknown",
            prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Components/StalkerBallBlueprint",
        alias: "Stalker Specter Blueprint",
        sourceId: "data:nightwave/rank-reward",
        sourceKind: "nightwave",
        evidence: [wiki("Specter", "Stalker Specter Blueprint from Nightwave rank rewards")],
        extra: {
            context: { locationLabel: "Nightwave", availabilityWindow: "Rotating Nightwave rank reward" },
            prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    const falseProfitEvidence = [wiki("Passionate_Void_Offering", "Operation: False Profit retired event blueprint")];
    for (const [part, name] of [
        ["CreditChipLargeBlueprint", "Passionate Void Offering Blueprint"],
        ["CreditChipMediumBlueprint", "Faithful Void Offering Blueprint"],
        ["CreditChipSmallBlueprint", "Humble Void Offering Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/StoreItems/Consumables/Restoratives/${part}`,
            alias: name,
            sourceId: "data:unobtainable/legacy",
            sourceKind: "event",
            evidence: falseProfitEvidence,
            extra: {
                context: { isEvent: true, availabilityWindow: "Operation: False Profit (retired)" },
                availability: "retired",
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }
    add({
        path: "/Lotus/Types/Recipes/Components/InfestedIrradiatedBaitBallBlueprint",
        alias: "Potent Pherliac Pods Blueprint",
        sourceId: "data:quest/the-jordas-precept",
        sourceKind: "quest",
        evidence: [wiki("Potent_Pherliac_Pods", "The Jordas Precept quest inbox reward")],
        extra: {
            context: { locationLabel: "The Jordas Precept", availabilityWindow: "Quest progression" },
            prerequisites: [{ kind: "quest", id: PR.JORDAS_PRECEPT }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/StoreItems/Consumables/Restoratives/InfestedSyringeBlueprint",
        alias: "Antiserum Injector Blueprint",
        sourceId: "data:dojo/energy-lab",
        sourceKind: "clan",
        evidence: [wiki("Antiserum_Injector", "Researched in Clan Dojo Energy Lab; replicated for 30,000 Credits")],
        extra: {
            context: { locationLabel: "Energy Lab, Clan Dojo", variant: "Replicate after clan research" },
            costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 30000 }],
            prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    const stimEvidence: SourceEvidence[] = [{
        source: "warframe-wiki",
        dataset: "Warframe Wiki: Module:Research/data",
        sourceUrl: "https://wiki.warframe.com/w/Module:Research/data?oldid=2707762",
        recordKey: "revision:2707762",
        locator: "Module:Research/data#Tenno_Lab",
        field: "Researched in Clan Dojo Tenno Lab; replicated for 500 Credits",
        confidence: "verified",
    }];
    for (const [part, name] of [
        ["ArmorBuffSpeedDebuffBlueprint", "Calcifin Stim Blueprint"],
        ["CloakingBuffBlueprint", "Refract Stim Blueprint"],
        ["ReviveBuffBlueprint", "Clotra Stim Blueprint"],
        ["SpeedBuffArmorDebuffBlueprint", "Adrenal Stim Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/StoreItems/Consumables/Restoratives/NpcBuffs/${part}`,
            alias: name,
            sourceId: "data:clan/tenno-lab",
            sourceKind: "clan",
            evidence: stimEvidence,
            extra: {
                context: { locationLabel: "Tenno Lab, Clan Dojo", variant: "Replicate after clan research" },
                costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 500 }],
                prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }
    const fosforEvidence = [wiki("Fosfor", "Sold by Nakak in Cetus")];
    for (const [part, name] of [["FlareBlueBlueprint", "Fosfor Blau Blueprint"], ["FlareRedBlueprint", "Fosfor Rahd Blueprint"]] as const) {
        add({
            path: `/Lotus/Types/Recipes/SynthicatorRecipes/${part}`,
            alias: name,
            sourceId: "data:vendor/cetus/nakak/synthicator-blueprints",
            sourceKind: "vendor",
            evidence: fosforEvidence,
            extra: {
                context: { vendorId: "data:vendor/cetus/nakak", locationLabel: "Nakak, Cetus" },
                costsDisposition: "unknown",
                prerequisites: [{ kind: "other", id: PR.HUB_CETUS }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }
    const apothicEvidence = [wiki("The_Silver_Grove", "The Silver Grove quest grants Sunrise, Nightfall and Twilight Apothic blueprints")];
    for (const [part, name] of [
        ["SpecterSummonFeyarchOberonBlueprint", "Sunrise Apothic Blueprint"],
        ["SpecterSummonKnaveLokiBlueprint", "Nightfall Apothic Blueprint"],
        ["SpecterSummonOrphidSarynBlueprint", "Twilight Apothic Blueprint"],
    ] as const) {
        add({
            path: `/Lotus/Types/StoreItems/Consumables/Restoratives/TitaniaQuest/${part}`,
            alias: name,
            sourceId: "data:quest/the-silver-grove",
            sourceKind: "quest",
            evidence: apothicEvidence,
            extra: {
                context: { locationLabel: "The Silver Grove", availabilityWindow: "Quest progression" },
                prerequisites: [{ kind: "quest", id: PR.SILVER_GROVE }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }

    // 10. Remaining Blueprints: Jahu Gargoyle, Tau Cosmetics (Chief Neressh), Eidolon Ephemera, Relay Strut Component, Sagek Prime Barrel
    add({
        path: "/Lotus/Types/Gameplay/EntratiLab/Quest/GargoyleRecipeItem",
        alias: "Jahu Gargoyle Blueprint",
        sourceId: "data:openworld/deimos/entrati-lab",
        sourceKind: "quest",
        evidence: [wiki("Jahu_Gargoyle", "Granted via inbox during Whispers in the Walls / Operation: Gargoyle's Cry")],
        extra: {
            context: { locationLabel: "Sanctum Anatomica, Deimos" },
            prerequisites: [{ kind: "quest", id: PR.WHISPERS_WALL }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    const neresshEvidence = [
        official("Warframe Update 45: Tau", "Chief Neressh wares in Cleaving Glaive", "https://www.warframe.com/en/patch-notes/pc/45-0-0"),
        wiki("Chief_Neressh", "Standing cost and rank requirement in Cleaving Glaive"),
    ];
    for (const [path, name, cost, rank] of [
        ["/Lotus/Types/Recipes/ArmourAttachments/SumpShawlBlueprint", "Sump Shawl Syandana Blueprint", 25000, 2],
        ["/Lotus/Types/Recipes/Signas/SumpDaxSignaBlueprint", "Sump Signa Blueprint", 50000, 4],
        ["/Lotus/Types/Recipes/Signas/KigahSignaBlueprint", "Kigah Signa Blueprint", 75000, 5],
        ["/Lotus/Types/Recipes/Syandanas/SumpDoubleWarbannerSyandanaBlueprint", "Sump Warbanner Syandana Blueprint", 75000, 5],
        ["/Lotus/Types/Recipes/ScleraTinterBlueprint", "Sclera Tint Eyedrops Blueprint", 100000, 5],
        ["/Lotus/Types/Recipes/LandingCraftRecipes/GrineerShip/SkautPrimeBlueprint", "Skaut Prime Skin Blueprint", 100000, 5],
    ] as const) {
        add({
            path, alias: name, sourceId: "data:vendor/tau/chief-neressh", sourceKind: "vendor",
            evidence: neresshEvidence,
            extra: {
                context: { vendorId: "chief_neressh", locationLabel: "Chief Neressh, Cleaving Glaive" },
                costsDisposition: "known", costs: [{ currencyId: "currency:standing/cleaving-glaive", amount: cost }],
                prerequisites: [{ kind: "quest", id: PR.TAU_QUEST }, { kind: "syndicate-rank", id: `syndicate_cleaving_glaive_rank${rank}` }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }
    add({
        path: "/Lotus/Types/Recipes/WarframeSkins/FootstepsEidolonBlueprint",
        alias: "Eidolon Ephemera Blueprint",
        sourceId: "data:nightwave/rank-reward",
        sourceKind: "nightwave",
        evidence: [wiki("Eidolon_Ephemera", "Nightwave rank reward (Intermission I/II Rank 15, Nora's Mix Vol. 5 Rank 17)")],
        extra: {
            context: { locationLabel: "Nightwave", availabilityWindow: "Nightwave rank reward (Intermission I/II Rank 15, Nora's Mix Vol. 5 Rank 17)" },
            costsDisposition: "none", costs: [],
            prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
            availability: "temporarily-unavailable",
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    add({
        path: "/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint",
        alias: "Relay Strut Component Blueprint",
        sourceId: "data:events/pyrus-project",
        sourceKind: "event",
        evidence: [wiki("Relay_Strut_Component", "Crafted during The Pyrus Project relay reconstruction event (currently inactive)")],
        extra: {
            context: { locationLabel: "The Pyrus Project", isEvent: true, availabilityWindow: "The Pyrus Project (currently inactive)" },
            availability: "temporarily-unavailable",
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        },
    });
    for (const row of officialRows.filter(r => r.label === "Sagek Prime Barrel Blueprint")) {
        add({
            path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrelBlueprint",
            alias: "Sagek Prime Barrel Blueprint",
            sourceId: row.sourceId,
            sourceKind: "mission",
            evidence: [
                official("Digital Extremes published drop tables", "Sagek Prime Barrel Blueprint mission reward"),
                wiki("Sagek_Prime", "Sagek Prime Barrel Blueprint from The Perita Rebellion"),
            ],
            extra: {
                context: { nodeId: row.sourceId, rotation: row.rotation, gameMode: row.gameMode, isEvent: row.isEvent },
                prerequisites: [{ kind: "quest", id: PR.TAU_QUEST }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: row.chance, semantics: "table-slot" },
            },
        });
    }

    // 11. Baro Ki'Teer exclusive Void Relics (Axi A2 = 50 Ducats / 45,000 Credits; Axi A5/M5/V8 & Neo O1 = 125 Ducats / 55,000 Credits per Module:Baro/data)
    for (const [path, name, ducats, credits] of [
        ["/Lotus/Types/Game/Projections/T3VoidProjectionVoltOdonataPrimeBronze", "Neo O1 Intact", 125, 55000],
        ["/Lotus/Types/Game/Projections/T4VoidProjectionPBronze", "Axi A2 Intact", 50, 45000],
        ["/Lotus/Types/Game/Projections/T4VoidProjectionBaroAkmagnusPrimeBronze", "Axi M5 Intact", 125, 55000],
        ["/Lotus/Types/Game/Projections/T4VoidProjectionMagNovaVaultBBronze", "Axi A5 Intact", 125, 55000],
        ["/Lotus/Types/Game/Projections/T4VoidProjectionVoltOdonataPrimeBronze", "Axi V8 Intact", 125, 55000],
    ] as const) {
        add({
            path, alias: name, sourceId: "data:baro/void-trader", sourceKind: "vendor",
            evidence: [wiki("Baro_Ki%27Teer", `Baro Ki'Teer rotating Void Relic offering for ${ducats} Ducats and ${credits.toLocaleString("en-US")} Credits`)],
            extra: {
                context: { vendorId: "data:baro/void-trader", locationLabel: "Baro Ki’Teer, Relay", availabilityWindow: "When stocked by Baro Ki’Teer" },
                costsDisposition: "known", costs: [{ currencyId: DUCATS_ID, amount: ducats }, { currencyId: "currency:credits", amount: credits }],
                prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            },
        });
    }

    return routes;
}

export function buildMilestone4IngredientRoutes(catalog: Catalog): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const add = (reward: string, source: string, kind: AcquisitionRoute["sourceKind"], alias: string, ev: SourceEvidence[], extra: Extra = {}) => {
        const route = make(catalog, reward, source, kind, alias, ev, extra);
        if (route) routes.push(route);
    };

    const tokenEvidence = [wiki("Entrati", "Entrati family tokens are traded at their Necralisk vendors")];
    for (const [suffix, source, name] of [
        ["CommonA", "data:vendor/deimos/otak", "Otak Token"],
        ["CommonB", "data:vendor/deimos/son", "Son Token"],
        ["CommonC", "data:vendor/deimos/daughter", "Daughter Token"],
        ["UncommonA", "data:vendor/deimos/father", "Father Token"],
    ] as const) {
        add(item(`/Lotus/Types/Items/Deimos/EntratiFragment${suffix}`), source, "vendor", name, tokenEvidence, {
            context: { vendorId: source, locationLabel: "Necralisk, Deimos" },
            costsDisposition: "unknown",
            prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        });
    }

    const fishId = item("/Lotus/Types/Items/Fish/Deimos/InfestedCommonEFishItem");
    add(fishId, "data:fishing/deimos/surface", "other", "Lobotriscid", [wiki("Lobotriscid", "Cambion Drift surface fishing during Vome")], {
        context: { locationLabel: "Cambion Drift, Deimos", variant: "Vome" },
        prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
        quantityMin: 1, quantityMax: 1,
    });
    add(item("/Lotus/Types/Items/Fish/Deimos/FishParts/DeimosInfestedFishGPartItem"), "data:fishing/deimos/processing", "other", "Parasitic Tethermaw",
        [wiki("Parasitic_Tethermaw", "Cut from Lobotriscid fish via Daughter in the Necralisk")], {
            context: { stageLabel: "Process Lobotriscid with Daughter", locationLabel: "Necralisk, Deimos" },
            prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: fishId, count: 1 }],
        });

    const conservationEvidence = [wiki("Conservation", "Deimos conservation captures award species tags")];
    add(item("/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveCommon"), "data:activity/deimos/conservation", "other", "Purple Velocipod Tag", conservationEvidence, {
        context: { locationLabel: "Cambion Drift, Deimos", stageLabel: "Capture a Purple Velocipod" },
        prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
    });
    add(item("/Lotus/Types/Items/Deimos/AnimalTagInfestedPredatorCommon"), "data:activity/deimos/conservation", "other", "Vizier Predasite Tag", conservationEvidence, {
        context: { locationLabel: "Cambion Drift, Deimos", stageLabel: "Capture a Vizier Predasite" },
        prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
    });

    const fomorianEvidence = [wiki("Omega_Isotope", "Drops from enemies on planets threatened by a Balor Fomorian")];
    add(item("/Lotus/Types/Items/MiscItems/OmegaIsotope"), "data:events/fomorian-sabotage", "event", "Omega Isotope", fomorianEvidence, {
        context: { locationLabel: "Balor Fomorian threatened planet", isEvent: true, availabilityWindow: "Active Balor Fomorian event" },
        prerequisites: [],
    });

    const eidolonEvidence = [wiki("Eidolon_Shard", "Guaranteed drop from capturing or killing an Eidolon on the Plains of Eidolon at night")];
    add(item("/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/SentientShardBrilliantItem"), "data:eidolon/hunts", "other", "Brilliant Eidolon Shard", eidolonEvidence, {
        context: { locationLabel: "Plains of Eidolon", stageLabel: "Teralyst, Gantulyst or Hydrolyst hunt", availabilityWindow: "Nighttime on Plains of Eidolon" },
        prerequisites: [{ kind: "other", id: PR.HUB_CETUS }],
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
    });
    add(item("/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/SentientShardCommonItem"), "data:eidolon/hunts", "other", "Eidolon Shard", eidolonEvidence, {
        context: { locationLabel: "Plains of Eidolon", stageLabel: "Teralyst, Gantulyst or Hydrolyst hunt", availabilityWindow: "Nighttime on Plains of Eidolon" },
        prerequisites: [{ kind: "other", id: PR.HUB_CETUS }],
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
    });

    const duviriFishEvidence = [wiki("Maw_Feeding", "Maw Feeding in The Duviri Experience yields Ariette Scale and Maw Fang")];
    for (const [path, name] of [
        ["/Lotus/Types/Gameplay/Duviri/Resource/Fish/GenericDuviriFishPartBItem", "Ariette Scale"],
        ["/Lotus/Types/Gameplay/Duviri/Resource/Fish/GenericDuviriFishPartCItem", "Maw Fang"],
    ] as const) {
        add(item(path), "data:openworld/duviri", "other", name, duviriFishEvidence, {
            context: { locationLabel: "Duviri Experience", stageLabel: "Maw Feeding" },
            prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Maw Feeding yield selection is not published.", reasonCode: "not-published" },
        });
    }
    add(item("/Lotus/Types/Items/Fish/Deimos/FishParts/DeimosInfestedFishFPartItem"), "data:fishing/deimos/processing", "other", "Ocular Stem-Root", [wiki("Ocular_Stem-Root", "Cut from Flagellocanth fish via Daughter in the Necralisk")], {
        context: { locationLabel: "Necralisk, Deimos", stageLabel: "Process Flagellocanth with Daughter" },
        prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
    });

    return routes;
}
