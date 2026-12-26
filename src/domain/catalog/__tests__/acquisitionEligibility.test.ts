import { describe, expect, it } from "vitest";
import { isAuthoritativeAcquisitionEvidenceUrl } from "../../../components/acquisition/acquisitionPresentation";
import type { ItemAcquisitionDisposition } from "../../items/itemAcquisitionDispositions";
import { getCatalogSearchEntries } from "../../search/globalSearch";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../adversaryBlueprintWrappers";
import { getCanonicalCatalogId } from "../catalogIdentity";
import { clearInventoryMetaCache, seedInventoryMeta } from "../inventoryMetaLoader";
import { FULL_CATALOG } from "../loadFullCatalog";
import {
    getNonPlayableRecordInfo,
    isDeclaredQuarantinedHoldPath,
    isNonPlayableCatalogRecord,
    isRecordUnresolvedReleaseHold,
    NON_PLAYABLE_CATALOG_RECORDS_BY_PATH,
    resolveVerifiedTradability,
    UNRESOLVED_RELEASE_HOLDS,
} from "../unreleasedCatalogRecords";
import {
    enforceAcquisitionDispositionPolicy,
    evaluateCatalogRecordEligibility,
    formatPlayerAuthoritativeDisposition,
    isRecordGoalEligible,
    isRecordOwnable,
    isRecordPlannerEligible,
    isRecordRecipeOutputEligible,
} from "../acquisitionEligibility";

const primedBlunderbuss = "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";
const standardBlunderbuss = "/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod";
const flawedBlunderbuss = "/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner";
const ironWakeDisposition: ItemAcquisitionDisposition = {
    status: "auto-granted",
    label: "Flawed Mod Variant",
    reason: "Sold at Iron Wake.",
    wikiUrl: "https://wiki.warframe.com/w/Iron_Wake",
    originalRoute: "Steel Meridian Surplus",
    evidenceLinks: [{ label: "Warframe Wiki (Iron Wake)", url: "https://wiki.warframe.com/w/Iron_Wake" }],
};

const displayAndAcquisitionBlocked = {
    isPlayable: false,
    canOwn: false,
    canPinGoal: false,
    canOpenInPlanner: false,
    canShowAcquisitionRoutes: false,
    tradability: { tradable: false, verifiedTradable: false },
};

const playable = {
    isPlayable: true,
    canOwn: true,
    canPinGoal: true,
    canOpenInPlanner: true,
    canShowAcquisitionRoutes: true,
    nonPlayableInfo: null,
    authoritativeDisposition: null,
};

describe("exact catalog acquisition eligibility", () => {
    it.each([primedBlunderbuss, `items:${primedBlunderbuss}`, `mods:${primedBlunderbuss}`])(
        "rejects stale Iron Wake acquisition and trade for %s",
        (id) => {
            const decision = evaluateCatalogRecordEligibility(id, { rawTradable: true, rawName: "Blunderbuss (Flawed)" });
            expect(decision).toMatchObject({
                canonicalId: `mods:${primedBlunderbuss}`,
                rawPath: primedBlunderbuss,
                releaseStatus: "unresolved_release",
                nonPlayableInfo: null,
                ...displayAndAcquisitionBlocked,
            });
            expect(isRecordOwnable(id)).toBe(false);
            expect(isRecordGoalEligible(id)).toBe(false);
            expect(isRecordPlannerEligible(id)).toBe(false);

            expect(decision.authoritativeDisposition).toMatchObject({ status: "unresolved", wikiUrl: "" });
            expect(decision.authoritativeDisposition?.evidenceLinks).toBeUndefined();
            expect(enforceAcquisitionDispositionPolicy(id, ironWakeDisposition)).toEqual(decision.authoritativeDisposition);
            expect(enforceAcquisitionDispositionPolicy(id, null)).toEqual(decision.authoritativeDisposition);
        },
    );

    it.each([
        ["Standard Blunderbuss", standardBlunderbuss, "mods", true],
        ["Flawed Blunderbuss", flawedBlunderbuss, "mods", false],
        ["Primed Fury", "/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert", "mods", false],
        ["Adarza Claws", "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon", "items", false],
        ["Requiem I", "/Lotus/Types/Game/Projections/T5VoidProjectionImmortalABronze", "items", true],
        ["Requiem Eterna", "/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA", "items", true],
    ] as const)("keeps %s on its own playable record", (_name, path, prefix, tradable) => {
        const decision = evaluateCatalogRecordEligibility(path, { rawTradable: true });
        expect(decision).toMatchObject({
            canonicalId: `${prefix}:${path}`,
            rawPath: path,
            releaseStatus: "playable",
            tradability: { tradable },
            ...playable,
        });
        expect(isRecordOwnable(path)).toBe(true);
        expect(isRecordGoalEligible(path)).toBe(true);
        expect(isRecordPlannerEligible(path)).toBe(true);
    });

    it.each([
        ["/Lotus/Types/Items/MiscItems/PolymerBundle240TutorialQuest", "/Lotus/Types/Items/MiscItems/PolymerBundle", "Internal Resource Delivery Key"],
        ["/Lotus/Types/Items/MiscItems/Salvage500JunctionReward", "/Lotus/Types/Items/MiscItems/Salvage", "Internal Resource Delivery Key"],
        ["/Lotus/Types/Items/ShipFeatureItems/EarthNavigationFeatureItem", "/Lotus/Types/Items/ShipFeatureItems/MercuryNavigationFeatureItem", "Internal Earth Navigation Flag"],
        ["/Lotus/Types/Restoratives/Consumable/Synthetics/FlareDemo", "/Lotus/Types/Restoratives/Consumable/Synthetics/FlareRed", "Internal Fosfor Demonstration Gear"],
        ["/Lotus/Types/Ship/LandscapeTrapLight", "/Lotus/Types/Ship/BasicResourceDrone", "Internal Extractor Template"],
        ["/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadABlueprint", "/Lotus/Types/Recipes/ZanukaPetParts/ZanukaPetPartBodyABlueprint", "Internal Built Hound Record"],
    ])("hides only the internal record %s, keeping its player-facing sibling eligible", (path, sibling, label) => {
        const id = `items:${path}`;
        expect(evaluateCatalogRecordEligibility(id, { rawTradable: true })).toMatchObject({
            ...displayAndAcquisitionBlocked,
            releaseStatus: "internal_sub_item", authoritativeDisposition: { status: "unreleased", label },
        });
        expect(isRecordOwnable(sibling)).toBe(true);
        expect(isRecordGoalEligible(sibling)).toBe(true);
    });

    it("keeps Bolt Release as a Foundry action without treating the applied effect as inventory", () => {
        const effect = "/Lotus/Types/Recipes/Components/BrandRemovalFakeItem";
        for (const id of [effect, `items:${effect}`]) {
            expect(evaluateCatalogRecordEligibility(id, { rawTradable: true })).toMatchObject({
                isPlayable: true, canShowAcquisitionRoutes: true, canOwn: false, canPinGoal: false,
                canOpenInPlanner: false, tradability: { tradable: false, verifiedTradable: false },
            });
            expect(isRecordRecipeOutputEligible(id)).toBe(true);
            expect(isRecordPlannerEligible(id)).toBe(false);
            expect(isRecordGoalEligible(id)).toBe(false);
        }
        expect(isRecordOwnable("items:/Lotus/Types/Recipes/Components/BrandRemovalBlueprint")).toBe(true);
    });

    it("keeps the secret War Prime weapon playable", () => {
        const id = "items:/Lotus/Weapons/Tenno/Melee/Swords/PrimeWar/PrimeWarWeapon";
        expect(evaluateCatalogRecordEligibility(id)).toMatchObject({ ...playable, canonicalId: id, releaseStatus: "playable" });
    });
    it("allows the Iron Wake disposition for the actual Flawed variant", () => {
        expect(enforceAcquisitionDispositionPolicy(`items:${flawedBlunderbuss}`, ironWakeDisposition)).toBe(ironWakeDisposition);
    });

    it.each([
        ["mods:/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth", false],
        ["items:/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentA", true],
        ["mods:/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponAmmoMaxModBeginner", false],
    ] as const)("retains legitimately owned retired records for %s", (id, tradable) => {
        const decision = evaluateCatalogRecordEligibility(id);
        expect(decision).toMatchObject({
            ...playable,
            releaseStatus: "retired_legacy_owned",
            tradability: { tradable, verifiedTradable: tradable },
        });
        expect(isRecordOwnable(id)).toBe(true);
    });

    it.each([
        ["/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceAbility1Listener", "internal_sub_item", "Internal Arcane Sub-Listener"],
        ["items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortal", "internal_sub_item", "Internal Relic Template"],
        ["/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmni", "internal_sub_item", "Internal Relic Template"],
        ["/Lotus/Upgrades/Mods/Pistol/ProjectileExplosionChanceMod", "retired_unobtainable", "Retrieved / Unobtainable"],
        ["scan:/Lotus/Types/Enemies/Acolytes/BaseAcolyteAgent", "internal_sub_item", "Internal Acolyte Base Template"],
        ["scan:/Lotus/Types/Enemies/Corpus/Vip/Hyena/HyenaPack", "internal_sub_item", "Internal Mission Boss Hook"],
        ["scan:/Lotus/Types/Enemies/Grineer/Narmer/NarmerThumperKahlAgent", "internal_sub_item", "Internal Break Narmer Boss Variant"],
        ["scan:/Lotus/Types/Enemies/CorpusChampions/TeamA/CCTeamASentinelAvatar", "internal_sub_item", "Internal Companion Sentinel Sub-Avatar"],
        ["items:/Lotus/Weapons/Tenno/Grimoire/TnDoppelgangerGrimoire", "internal_sub_item", "Internal Enemy Grimoire"],
    ])("blocks %s without treating it as legitimate legacy stock", (path, releaseStatus, label) => {
        expect(evaluateCatalogRecordEligibility(path)).toMatchObject({
            releaseStatus,
            ...displayAndAcquisitionBlocked,
            authoritativeDisposition: { status: "unreleased", label },
        });
    });

    it.each([
        "items:/Lotus/Types/Recipes/Weapons/BratonPrimeBlueprint",
        "items:/Lotus/Weapons/Tenno/Rifle/BratonPrime",
        "items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaHekBlueprint",
        "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma",
        "items:/Lotus/Types/BoosterPacks/TransmutePack",
    ])("keeps the exact blueprint, wrapper, bundle, or equipment ID %s", (id) => {
        expect(evaluateCatalogRecordEligibility(id).canonicalId).toBe(id);
    });

    it.each([...ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.values()])("allows the $weaponName delivery lookup without owning the recipe key", ({ wrapperId, parentWeaponId }) => {
        const rawPath = wrapperId.slice("items:".length);
        for (const id of [wrapperId, rawPath, `mods:${rawPath}`]) {
            const decision = evaluateCatalogRecordEligibility(id, { rawTradable: true });
            expect(decision).toMatchObject({
                canonicalId: wrapperId,
                rawPath,
                ...displayAndAcquisitionBlocked,
                canShowAcquisitionRoutes: true,
                nonPlayableInfo: null,
                releaseStatus: "redirected_wrapper",
                authoritativeDisposition: { status: "wrapper-redirect", redirectTargetId: parentWeaponId },
            });
            expect(isRecordOwnable(id)).toBe(false);
            expect(isRecordGoalEligible(id)).toBe(false);
            expect(isRecordPlannerEligible(id)).toBe(false);
            expect(enforceAcquisitionDispositionPolicy(id, ironWakeDisposition)).toEqual(decision.authoritativeDisposition);
        }
        expect(evaluateCatalogRecordEligibility(parentWeaponId)).toMatchObject({ ...playable, canonicalId: parentWeaponId, releaseStatus: "playable" });
    });

    it.each([
        ["items:/Lotus/StoreItems/Types/Items/FusionTreasures/OroFusexF", "items:/Lotus/Types/Items/FusionTreasures/OroFusexF"],
        ["items:/Lotus/StoreItems/Types/Recipes/Components/OrokinReactorBlueprint", "items:/Lotus/Types/Recipes/Components/OrokinReactorBlueprint"],
        ["items:/Lotus/StoreItems/Upgrades/Mods/FusionBundles/RareFusionBundle", "currency:endo"],
        ["items:/Lotus/Upgrades/Mods/FusionBundles/RareFusionBundle", "currency:endo"],
    ])("blocks ownership and routes on delivery record %s, preserving the exact redirect", (wrapper, target) => {
        const path = wrapper.slice("items:".length);
        for (const id of [wrapper, path, `mods:${path}`]) {
            const result = evaluateCatalogRecordEligibility(id, { rawTradable: true });
            expect(result).toMatchObject({
                ...displayAndAcquisitionBlocked,
                canonicalId: wrapper,
                releaseStatus: "redirected_wrapper",
                nonPlayableInfo: null,
                authoritativeDisposition: { status: "wrapper-redirect", redirectTargetId: target },
            });
            expect(enforceAcquisitionDispositionPolicy(id, ironWakeDisposition)).toBe(result.authoritativeDisposition);
            expect(isAuthoritativeAcquisitionEvidenceUrl(result.authoritativeDisposition!.wikiUrl)).toBe(true);
            expect(isRecordOwnable(id)).toBe(false);
            expect(isRecordGoalEligible(id)).toBe(false);
            expect(isRecordPlannerEligible(id)).toBe(false);
        }
        expect(evaluateCatalogRecordEligibility(target)).toMatchObject(playable);
    });

    it.each([
        "NarmerThumperAgent", "Avatars/NarmerThumperAvatar", "NarmerThumperMedAgent", "Avatars/NarmerThumperMedAvatar",
    ])("does not call the impossible Narmer scan %s retrieved stock", (leaf) => {
        const result = evaluateCatalogRecordEligibility(`scan:/Lotus/Types/Enemies/Grineer/Narmer/${leaf}`);
        expect(result).toMatchObject({ ...displayAndAcquisitionBlocked, releaseStatus: "unreleased_unverified" });
        expect(formatPlayerAuthoritativeDisposition(result)).toMatchObject({
            label: "Removed Impossible Codex Entry", tradableNote: "Not a publicly obtainable or tradable item.",
        });
    });

    it.each([
        "Quests/PriestQuest/PossessedRedVeilMeleeAgent",
        "Quests/PriestQuest/PossessedRedVeilMeleeAgentB",
        "Quests/PriestQuest/PossessedRedVeilRangedAgent",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAgentCorruptedBow",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAgentCorruptedDagger",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorruptedBow",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorruptedDagger",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorruptedSword",
    ])("excludes the exact unscannable Red Veil Fanatic %s", (leaf) => {
        expect(evaluateCatalogRecordEligibility(`scan:/Lotus/Types/Enemies/${leaf}`)).toMatchObject({
            ...displayAndAcquisitionBlocked,
            releaseStatus: "internal_sub_item",
            nonPlayableInfo: { status: "internal_engine_record", evidenceUrl: "https://wiki.warframe.com/w/Chains_of_Harrow?oldid=2833531#Notes" },
        });
    });

    it.each([
        ...["Brood", ""].flatMap((variant) => ["Agent", "Avatar"].map((kind) =>
            `scan:/Lotus/Types/Enemies/Corpus/Vip/Arachnoid/ArachnoidCamper${variant}Turret${kind}`)),
        ...["Agent", "Avatar"].map((kind) =>
            `scan:/Lotus/Types/Enemies/Tau/Grineer/Dropship/TauEmpireGrineerDropshipTurret${kind}`),
        "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitBBlueprint",
        "items:/Lotus/Types/Game/FishBait/Infested/OrokinFishBaitBBlueprint",
        "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceRare",
        "items:/Lotus/Types/Recipes/Components/EliteAlertShipDecoBlueprint",
        "items:/Lotus/Types/Recipes/Helmets/BryskoAltHelmetBlueprint",
        "items:/Lotus/Types/Recipes/Helmets/DuelistAltHelmetBlueprint",
        "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeBlueprint",
        "items:/Lotus/Types/Ship/VoidTraderResourceDrone",
    ])("holds %s without claiming a verified exclusion", (id) => {
        expect(evaluateCatalogRecordEligibility(id)).toMatchObject({
            ...displayAndAcquisitionBlocked, releaseStatus: "unresolved_release", nonPlayableInfo: null,
            authoritativeDisposition: { status: "unresolved" },
        });
    });

    it("blocks StoreItems aliases without lending holds a verified exclusion", () => {
        const primedStreamline = "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityEfficiencyModExpert";
        const heldBlueprint = "/Lotus/Types/Recipes/Helmets/BryskoAltHelmetBlueprint";
        for (const path of [primedBlunderbuss, heldBlueprint, primedStreamline]) {
            const id = `items:/Lotus/StoreItems/${path.slice("/Lotus/".length)}`;
            const verified = path === primedStreamline;
            expect(evaluateCatalogRecordEligibility(id, { rawTradable: true }), id).toMatchObject({
                ...displayAndAcquisitionBlocked,
                canonicalId: id,
                releaseStatus: verified ? "unreleased_unverified" : "unresolved_release",
                authoritativeDisposition: { status: verified ? "unreleased" : "unresolved" },
            });
            expect(isRecordGoalEligible(id), id).toBe(false);
        }
    });

    it("keeps hold policy separate from verified non-playable evidence", () => {
        for (const path of UNRESOLVED_RELEASE_HOLDS) {
            const id = `items:${path}`;
            expect(isRecordUnresolvedReleaseHold(id)).toBe(true);
            expect(getNonPlayableRecordInfo(id), path).toBeNull();
            expect(isNonPlayableCatalogRecord(id)).toBe(false);
            const result = evaluateCatalogRecordEligibility(id, { rawTradable: true });
            expect(result, path).toMatchObject({ ...displayAndAcquisitionBlocked, releaseStatus: "unresolved_release", nonPlayableInfo: null });
            expect(isRecordOwnable(id)).toBe(false);
            expect(isRecordGoalEligible(id)).toBe(false);
            expect(isRecordPlannerEligible(id)).toBe(false);
            expect(resolveVerifiedTradability(id, true)).toBe(false);
            const disposition = formatPlayerAuthoritativeDisposition(result);
            expect(disposition).toMatchObject({
                status: "unresolved",
                reason: "Release status not yet verified in primary sources; held out of playable catalog until confirmed.",
            });
            expect(disposition?.evidenceLinks).toBeUndefined();
            expect(enforceAcquisitionDispositionPolicy(id, ironWakeDisposition)).toEqual(disposition);
        }
    });

    it.each([
        "items:/Lotus/Upgrades/Skins/Koumei/KoumeiDeluxeAux",
        "items:/Lotus/Types/Items/Titles/TennoGenTitle",
        "items:/Lotus/Types/Items/ShipDecos/EntratiLabs/ORKxLabChairA",
        "items:/Lotus/Types/Recipes/Helmets/MonkeyKingAltBHelmetBlueprint",
        "items:/Lotus/Weapons/Tenno/Grimoire/TnGrimoire",
        "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint",
    ])("keeps the published item or exact sibling playable: %s", (id) => {
        expect(evaluateCatalogRecordEligibility(id)).toMatchObject({ ...playable, releaseStatus: "playable" });
        expect(isRecordUnresolvedReleaseHold(id)).toBe(false);
    });

    it("omits held results and delivery rows from the actual search index", () => {
        const hold = "/Lotus/Types/Recipes/Helmets/BryskoAltHelmetBlueprint";
        const delivery = "/Lotus/Upgrades/Mods/FusionBundles/RareFusionBundle";
        const live = "/Lotus/Upgrades/Skins/Koumei/KoumeiDeluxeAux";
        seedInventoryMeta([
            { uniqueName: hold, name: "Brysko Quarryhunter Helmet Blueprint", category: "Misc" },
            { uniqueName: delivery, name: "Endo", category: "Misc" },
            { uniqueName: live, name: "Koumei Enshoujo Fringes", category: "Skins" },
        ]);
        try {
            const searchIds = new Set(getCatalogSearchEntries().map(({ id }) => id));
            expect(searchIds.has(hold)).toBe(false);
            expect(searchIds.has(delivery)).toBe(false);
            expect(searchIds.has(live)).toBe(true);
        } finally {
            clearInventoryMetaCache();
        }
    });

    it("publishes exclusively recognized, pinned citations for known exclusions", () => {
        for (const [path, { evidenceUrl }] of NON_PLAYABLE_CATALOG_RECORDS_BY_PATH) {
            const disposition = enforceAcquisitionDispositionPolicy(path, null);
            if (isDeclaredQuarantinedHoldPath(path)) {
                expect(disposition, path).toMatchObject({ status: "unresolved", wikiUrl: "" });
                expect(disposition?.evidenceLinks, path).toBeUndefined();
                continue;
            }
            expect(isAuthoritativeAcquisitionEvidenceUrl(evidenceUrl), path).toBe(true);
            const url = new URL(evidenceUrl);
            expect(url.hostname).not.toMatch(/(?:^|\.)githubusercontent\.com$/i);
            if (url.hostname === "wiki.warframe.com" || url.hostname === "warframe.fandom.com") {
                expect(url.searchParams.get("oldid"), path).toMatch(/^\d+$/);
            }
            expect(disposition?.evidenceLinks).toContainEqual(expect.objectContaining({ url: evidenceUrl }));
        }
    });

    it("still follows a verified stock alias for the same relic refinement", () => {
        const primary = "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeDBronze";
        const alternatePath = "/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeEBronze";
        expect(evaluateCatalogRecordEligibility(alternatePath)).toMatchObject({
            rawPath: alternatePath,
            canonicalId: primary,
        });
    });

    it("resolves exact mod vs item canonical prefixes identically to FULL_CATALOG across all catalog paths", () => {
        const upgradePath = /^\/Lotus\/Upgrades\/(?:Mods|CosmeticEnhancers)\//;
        const mismatches: string[] = [];
        for (const id of Object.keys(FULL_CATALOG.recordsById)) {
            const path = id.slice(id.indexOf(":") + 1);
            if (!path.startsWith("/Lotus/")) continue;
            const modId = `mods:${path}` as keyof typeof FULL_CATALOG.recordsById;
            const itemId = `items:${path}` as keyof typeof FULL_CATALOG.recordsById;
            const rawExact = FULL_CATALOG.recordsById[modId]
                || (!FULL_CATALOG.recordsById[itemId] && upgradePath.test(path))
                ? modId
                : itemId;
            const expected = path.startsWith("/Lotus/StoreItems/") ? rawExact : getCanonicalCatalogId(rawExact);
            const actual = evaluateCatalogRecordEligibility(path).canonicalId;
            if (actual !== expected) {
                mismatches.push(`${path}: expected ${expected}, got ${actual}`);
            }
        }
        expect(mismatches).toEqual([]);
    });
});
