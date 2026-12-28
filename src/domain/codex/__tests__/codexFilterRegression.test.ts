import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import timelineRaw from "../../../data/_generated/codex-release-timeline.v1.auto.json";
import metaRaw from "../../../data/_generated/codex-index.v1.meta.json";
import { useTrackerStore } from "../../../store/store";
import { getPrimeAvailabilityStatus, isItemPrime } from "../../catalog/primeAvailability";
import { getEquipmentMasteryScale } from "../../catalog/masteryEquipment";
import {
    executeCodexQuery,
    prepareCodexDataset,
    type CodexWorkerPlayerOverlay,
    type PreparedCodexDataset,
} from "../codexEngine";
import { buildCodexPlayerSignals } from "../codexOwnership";
import {
    parseCodexUrlParams,
    serializeCodexUrlParams,
    type CodexIndexEntry,
} from "../codexTypes";
import type { CodexReleaseRecord } from "../releaseVersion";

const CLEAN_OVERLAY: CodexWorkerPlayerOverlay = {
    hasEquipmentOrStockData: false,
    hasStockInventorySnapshot: false,
    hasModOrArcaneData: false,
    ownedCounts: {},
    ownedModPaths: [],
    ownedArcanePaths: [],
    masteredCids: [],
    activeGoalCids: [],
    completedPrereqIds: [],
    spoilerProtection: false,
};

let realDataset: PreparedCodexDataset;

beforeAll(() => {
    if (typeof globalThis.localStorage === "undefined") {
        const mem = new Map<string, string>();
        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            value: {
                getItem: (k: string) => mem.get(k) ?? null,
                setItem: (k: string, v: string) => {
                    mem.set(k, String(v));
                },
                removeItem: (k: string) => {
                    mem.delete(k);
                },
                clear: () => {
                    mem.clear();
                },
                key: (i: number) => [...mem.keys()][i] ?? null,
                get length() {
                    return mem.size;
                },
            },
        });
    }
    const gzPath = path.resolve(process.cwd(), "public/data/codex-index.v1.auto.json.gz");
    const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8")) as {
        entries: CodexIndexEntry[];
    };
    const timeline = timelineRaw as unknown as CodexReleaseRecord[];
    const familyCounts = (metaRaw as { familyOnlyCountsByMajor?: Record<number, number> }).familyOnlyCountsByMajor;
    realDataset = prepareCodexDataset(timeline, parsed.entries, familyCounts);
});

describe("Baseline regression checks for Codex inclusion/exclusion, Not Mastered N/A retention & Prime parity", () => {
    it("retains Mods, Arcanes, Blueprints, and all unmastered items on a clean profile under broad Not mastered (hide_mastered)", () => {
        const parsed = parseCodexUrlParams(new URLSearchParams("mr_state=hide_mastered"));
        expect(parsed.mastery).toBe("hide_mastered");

        const baselineAll = executeCodexQuery(realDataset, {
            q: "",
            releaseFilter: { mode: "any" },
            includeCategories: [],
            excludeCategories: [],
            includeAvailability: [],
            excludeAvailability: [],
            ownership: "all",
            goalsOnly: false,
            mastery: "all",
            groupRelated: false,
            releaseStatus: "all",
            sort: "auto",
            overlay: CLEAN_OVERLAY,
        });

        const hideMastered = executeCodexQuery(realDataset, {
            q: "",
            releaseFilter: { mode: "any" },
            includeCategories: [],
            excludeCategories: [],
            includeAvailability: [],
            excludeAvailability: [],
            ownership: "all",
            goalsOnly: false,
            mastery: "hide_mastered",
            groupRelated: false,
            releaseStatus: "all",
            sort: "auto",
            overlay: CLEAN_OVERLAY,
        });

        expect(hideMastered.totalMatchingCount).toBe(baselineAll.totalMatchingCount);
        expect(hideMastered.rows.map((r) => r.entry.cid)).toEqual(baselineAll.rows.map((r) => r.entry.cid));
        expect(hideMastered.categoryCounts.mods.matchedCount).toBe(baselineAll.categoryCounts.mods.matchedCount);
        expect(hideMastered.categoryCounts.arcanes.matchedCount).toBe(baselineAll.categoryCounts.arcanes.matchedCount);
    });

    it("supports xavail=prime_vaulted and multi-value avail=prime_available,prime_vaulted URL round-trips", () => {
        const exVaulted = parseCodexUrlParams(new URLSearchParams("xavail=prime_vaulted"));
        expect(exVaulted.excludeAvailability).toEqual(["prime_vaulted"]);
        expect(serializeCodexUrlParams(exVaulted).xavail).toBe("prime_vaulted");

        const bothPrimes = parseCodexUrlParams(new URLSearchParams("avail=prime_available,prime_vaulted"));
        expect(bothPrimes.includeAvailability).toEqual(["prime_available", "prime_vaulted"]);
        expect(serializeCodexUrlParams(bothPrimes).avail).toBe("prime_available,prime_vaulted");
    });

    it("classifies Primed Mods, Ascaris Prime, and Noggles as Non-Prime, and Protea Prime + Protea Prime Blueprint as Vaulted Prime", () => {
        const primedContinuity = realDataset.byCid.get(
            "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert",
        )!;
        const primedRegen = realDataset.byCid.get("mods:/Lotus/Types/Sentinels/SentinelPrecepts/PrimedRegen")!;
        const ascarisPrime = realDataset.byCid.get(
            "items:/Lotus/Types/Gameplay/Tau/Resources/TwelveBossResourcePrimesItem",
        )!;
        const ashPrimeNoggle = realDataset.byCid.get("items:/Lotus/Types/Items/ShipDecos/AshPrimeBobbleHead")!;
        const proteaPrimeBp = realDataset.byCid.get(
            "items:/Lotus/Types/Recipes/WarframeRecipes/ProteaPrimeBlueprint",
        )!;

        expect(primedContinuity.primeState).toBe(0);
        expect(isItemPrime(primedContinuity.cid)).toBe(false);
        expect(primedRegen.primeState).toBe(0);
        expect(isItemPrime(primedRegen.cid)).toBe(false);
        expect(ascarisPrime.primeState).toBe(0);
        expect(ashPrimeNoggle.primeState).toBe(0);
        expect(proteaPrimeBp.primeState).toBe(2);
        expect(getPrimeAvailabilityStatus("/Lotus/Powersuits/Odalisk/ProteaPrime", null)).toBe("vaulted");
    });

    it("recognizes standalone overLevelMastered Rank-40 weapons and K-Drive Boards / Kitgun Chambers / Zaw Strikes as mastery-eligible", () => {
        const state = structuredClone(useTrackerStore.getState().state);
        const kuvaBrammaCid = "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/KuvaBow/KuvaBowPlayerWep";
        state.mastery.overLevelMastered[kuvaBrammaCid] = true;
        const signals = buildCodexPlayerSignals(state, {}, false);
        expect(signals.masteredCids.has(kuvaBrammaCid)).toBe(true);

        expect(
            getEquipmentMasteryScale(
                "/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeck",
            ),
        ).toBeDefined();
        expect(
            getEquipmentMasteryScale(
                "/Lotus/Weapons/SolarisUnited/Secondary/SUModularSecondarySet1/Barrel/SUModularSecondaryBarrelAPart",
            ),
        ).toBeDefined();
        expect(getEquipmentMasteryScale("/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOne")).toBeDefined();
    });

    it("places representative conservation tags, vehicles, modular parts, fish bait, Prex cards, and mod subcategories in their canonical Codex categories", () => {
        const expectEntry = (
            cid: string,
            expected: { cat: string; subcat?: string; ownMode?: string },
        ) => {
            const entry = realDataset.byCid.get(cid);
            expect(entry, `Missing expected Codex entry ${cid}`).toBeDefined();
            expect(entry!.cat, `${cid} category`).toBe(expected.cat);
            if (expected.subcat !== undefined) {
                expect(entry!.subcat, `${cid} subcategory`).toBe(expected.subcat);
            }
            if (expected.ownMode !== undefined) {
                expect(entry!.ownMode, `${cid} ownership mode`).toBe(expected.ownMode);
            }
        };

        // Conservation tags must be Resources / Conservation Tag (never Vehicles)
        expectEntry("items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveCommon", {
            cat: "resources",
            subcat: "Conservation Tag",
        });
        expectEntry("items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveRare", {
            cat: "resources",
            subcat: "Conservation Tag",
        });

        // K-Drive Decks are masterable vehicles; generic Bondi K-Drive and exalted Merulina Prime are non-masterable vehicles; non-Deck parts are components
        expectEntry(
            "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeck",
            { cat: "vehicles", subcat: "K-Drive", ownMode: "equipment_mastery" },
        );
        expectEntry("items:/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit", {
            cat: "vehicles",
            subcat: "K-Drive",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Powersuits/Yareli/BoardPrimeSuit", {
            cat: "vehicles",
            subcat: "Exalted K-Drive",
            ownMode: "stock_balance",
        });
        expectEntry(
            "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusAEngine",
            { cat: "components", ownMode: "stock_balance" },
        );

        // Exalted Prime shadow belongs with Warframes alongside non-Prime Sevagoth's Shadow
        expectEntry("items:/Lotus/Powersuits/Wraith/SevagothShadowPrime", {
            cat: "warframes",
            subcat: "Warframe",
            ownMode: "stock_balance",
        });

        // Modular companion non-head parts and Deimos antigens/mutagens belong in Components, not Companions
        expectEntry("items:/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePetParts/Deimos/InfestedCritterAntigenA", {
            cat: "components",
            subcat: "Companion Part",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Types/Friendly/Pets/MoaPets/MoaPetParts/MoaPetEngineArcotek", {
            cat: "components",
            subcat: "Companion Part",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/ZanukaPetPartLegsA", {
            cat: "components",
            subcat: "Companion Part",
            ownMode: "stock_balance",
        });

        // Zaw Links/Grips belong in Components; Zaw Strikes stay masterable Weapons
        expectEntry("items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Balance/BalanceDamageI", {
            cat: "components",
            subcat: "Zaw Part",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Handle/HandleOne", {
            cat: "components",
            subcat: "Zaw Part",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Handles/InfestedHandleOne", {
            cat: "components",
            subcat: "Zaw Part",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOne", {
            cat: "weapons",
            ownMode: "equipment_mastery",
        });

        // Amp Prisms, Sirocco, and Mote Amp belong in Weapons / Amp; Scaffolds and Braces belong in Components
        expectEntry("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Barrel/SentAmpSet1BarrelPartA", {
            cat: "weapons",
            subcat: "Amp",
            ownMode: "equipment_mastery",
        });
        expectEntry("items:/Lotus/Weapons/Operator/Pistols/DrifterPistol/DrifterPistolPlayerWeapon", {
            cat: "weapons",
            subcat: "Amp",
            ownMode: "equipment_mastery",
        });
        expectEntry("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon", {
            cat: "weapons",
            subcat: "Amp",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Chassis/SentAmpSet1ChassisPartA", {
            cat: "components",
            ownMode: "stock_balance",
        });
        expectEntry("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Grip/SentAmpSet1GripPartA", {
            cat: "components",
            ownMode: "stock_balance",
        });

        // Fish Bait belongs in Gear / Fish Bait (never Gear / Fish)
        expectEntry("items:/Lotus/Types/Game/FishBait/BothRareFishBaitAItem", {
            cat: "gear",
            subcat: "Fish Bait",
        });
        expectEntry("items:/Lotus/Types/Game/FishBait/Venus/CaveContaminantTierA", {
            cat: "gear",
            subcat: "Fish Bait",
        });

        // LoreCard Prex cards belong in Decorations (never Components)
        expectEntry("items:/Lotus/Types/PickUps/LoreCards/LoreCardItem/LoreCardProteaItem", {
            cat: "decorations",
            subcat: "Decoration",
            ownMode: "cosmetic_untracked",
        });
        expectEntry("items:/Lotus/Types/PickUps/LoreCards/LoreCardItem/LoreCardEmberItem", {
            cat: "decorations",
            subcat: "Decoration",
            ownMode: "cosmetic_untracked",
        });

        // Mod subcategories normalize Aura, Warframe, and newer Augment / DisablePassiveMod labels
        expectEntry("mods:/Lotus/Upgrades/Mods/Sets/Mecha/WarframeAuraMechaEmpowerMod", {
            cat: "mods",
            subcat: "Aura Mod",
        });
        expectEntry("mods:/Lotus/Upgrades/Mods/Sets/Umbra/WarframeUmbraModC", {
            cat: "mods",
            subcat: "Warframe Mod",
        });
        expectEntry("mods:/Lotus/Powersuits/Dragon/DragonScalesAugmentTwoCard", {
            cat: "mods",
            subcat: "Augment Mod",
        });
        expectEntry("mods:/Lotus/Powersuits/Fairy/FairyDisablePassiveMod", {
            cat: "mods",
            subcat: "Augment Mod",
        });
        expectEntry("mods:/Lotus/Powersuits/Pagemaster/PagemasterBookAugment1Card", {
            cat: "mods",
            subcat: "Augment Mod",
        });

        // Consumer-visible query: unmastered mastery-eligible vehicles include K-Drive Decks but exclude exalted Merulina Prime
        const unmasteredVehicles = executeCodexQuery(realDataset, {
            q: "",
            releaseFilter: { mode: "any" },
            includeCategories: ["vehicles"],
            excludeCategories: [],
            includeAvailability: [],
            excludeAvailability: [],
            ownership: "all",
            goalsOnly: false,
            mastery: "unmastered",
            groupRelated: false,
            releaseStatus: "all",
            sort: "auto",
            overlay: CLEAN_OVERLAY,
        });
        const unmasteredVehicleCids = new Set(unmasteredVehicles.rows.map((r) => r.entry.cid));
        expect(
            unmasteredVehicleCids.has(
                "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeck",
            ),
        ).toBe(true);
        expect(unmasteredVehicleCids.has("items:/Lotus/Powersuits/Yareli/BoardPrimeSuit")).toBe(false);
        expect(unmasteredVehicleCids.has("items:/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit")).toBe(false);
        expect(unmasteredVehicleCids.has("items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveCommon")).toBe(false);
    });
});
