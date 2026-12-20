import { describe, expect, it } from "vitest";
import { isInherentFarmingRecord, isInternalFarmingRecord } from "../../../src/domain/items/internalFarmingRecord";
import { reconcileWave3And4Obtainability } from "../reconcileWave3And4Obtainability";

const seram = "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/NightLegendaryFishAPartItem";
const amber = "items:/Lotus/Types/Recipes/Components/AmberStarBlueprint";
const lato = "items:/Lotus/Weapons/Tenno/Pistol/LatoPrime";
const skana = "items:/Lotus/Weapons/Tenno/Melee/LongSword/SkanaPrime";
const storeWrapper = "items:/Lotus/StoreItems/Types/Items/MiscItems/Kuva";

function catalog(ids: readonly string[]): Record<string, unknown> {
    return Object.fromEntries(ids.map((id) => [id, { displayName: id.split("/").at(-1) }]));
}

describe("reconcileWave3And4Obtainability", () => {
    it("adds Seram Beetle Shell with exact Glappid and Hai-Luk evidence and honest unknown roll semantics", () => {
        const routes = reconcileWave3And4Obtainability([], catalog([seram]));
        const route = routes.find((candidate) => candidate.rewardItemId === seram);
        expect(route?.sourceId).toBe("data:fishing/cetus/processing");
        expect(route?.quantityMin).toBeNull();
        expect(route?.quantityMax).toBeNull();
        expect(route?.chance.kind).toBe("unknown");
        expect(route?.evidence.map((evidence) => evidence.sourceUrl)).toContain("https://wiki.warframe.com/w/Glappid");
        expect(route?.evidence.map((evidence) => evidence.sourceUrl)).toContain("https://wiki.warframe.com/w/Fisher_Hai-Luk");
    });

    it("marks Incarnon Genesis blueprints as guaranteed weekly Steel Path Circuit offerings", () => {
        const id = "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/BratonIncarnonBlueprint";
        const route = reconcileWave3And4Obtainability([], catalog([id]))[0];
        expect(route?.sourceKind).toBe("circuit");
        expect(route?.context.difficulty).toBe("Steel Path");
        expect(route?.context.availabilityWindow).toBe("Weekly Circuit rotation");
        expect(route?.quantityMin).toBe(1);
        expect(route?.quantityMax).toBe(1);
        expect(route?.chance).toMatchObject({ kind: "known", value: 1, semantics: "guaranteed" });
        expect(route?.prerequisites.map((prerequisite) => prerequisite.id)).toEqual([
            "quest_the_duviri_paradox", "activity_steel_path",
        ]);
    });

    it("keeps Founders Lato Prime and Skana Prime retired", () => {
        const routes = reconcileWave3And4Obtainability([], catalog([lato, skana]));
        expect(routes).toHaveLength(2);
        expect(routes.every((route) => route.availability === "retired")).toBe(true);
        expect(routes.every((route) => route.sourceId === "data:unobtainable/founders")).toBe(true);
        expect(routes.flatMap((route) => route.evidence.map((evidence) => evidence.sourceUrl))).toContain("https://wiki.warframe.com/w/Founders");
    });

    it("adds the Arbitration Honors Ayatan Amber Star blueprint route", () => {
        const route = reconcileWave3And4Obtainability([], catalog([amber]))[0];
        expect(route?.sourceId).toBe("data:vendor/arbitrations/galatea");
        expect(route?.sourceKind).toBe("vendor");
        expect(route?.evidence.map((evidence) => evidence.sourceUrl)).toContain("https://wiki.warframe.com/w/Arbitrations");
        expect(route?.chance.kind).toBe("unknown");
    });

    it("does not fabricate acquisition routes for internal StoreItems wrappers", () => {
        expect(isInternalFarmingRecord(storeWrapper)).toBe(true);
        expect(reconcileWave3And4Obtainability([], catalog([storeWrapper]))).toEqual([]);
    });

    it("emits Nightwave Cred Offerings routes for weapon skin blueprints and Hex vendor routes for Captura date scenes", () => {
        const skinBp = "items:/Lotus/Types/Recipes/Weapons/Skins/ArcaPlasmorSolsticeSkinBlueprint";
        const captura = "items:/Lotus/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOrbitArcade";
        const routes = reconcileWave3And4Obtainability([], catalog([skinBp, captura]));
        const skinRoute = routes.find((route) => route.rewardItemId === skinBp);
        const capturaRoute = routes.find((route) => route.rewardItemId === captura);
        expect(skinRoute?.sourceKind).toBe("nightwave");
        expect(skinRoute?.sourceId).toBe("data:nightwave/cred-offerings");
        expect(capturaRoute?.sourceKind).toBe("vendor");
        expect(capturaRoute?.sourceId).toBe("data:vendor/syndicate/the-hex");
    });

    it("never emits a bare Warframe Wiki URL or fabricates routes for untranslated DogTag stubs", () => {
        const stub = "items:/Lotus/Types/Gameplay/1999Wf/Resources/HexSyndicateDogTag";
        expect(isInternalFarmingRecord(stub)).toBe(true);
        const ids = [seram, amber, lato, skana, stub,
            "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/BratonIncarnonBlueprint"];
        const routes = reconcileWave3And4Obtainability([], catalog(ids));
        expect(routes.some((route) => route.rewardItemId === stub)).toBe(false);
        expect(routes.flatMap((route) => route.evidence)
            .filter((evidence) => evidence.sourceUrl?.replace(/\/$/, "") === "https://wiki.warframe.com")).toHaveLength(0);
    });

    it("classifies starter inherent items and internal quest/test/air-support stubs without fabricating routes", () => {
        expect(isInherentFarmingRecord("items:/Lotus/Types/Items/Ships/DefaultShip")).toBe(true);
        expect(isInherentFarmingRecord("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingChassis")).toBe(true);
        expect(isInherentFarmingRecord("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingGrip")).toBe(true);
        for (const internalId of [
            "items:/Lotus/Types/Keys/KelaKeys/GalleonArena",
            "items:/Lotus/Types/Keys/KahlMissions/KahlCrewshipEarthKey",
            "items:/Lotus/Types/Keys/1999PlayableDemo/1999PlayableDemoMallKey",
            "items:/Lotus/Types/Keys/VorsPrize/MissionOne",
            "items:/Lotus/Types/Items/UnlockArbitrationKeyItem",
            "items:/Lotus/Types/Recipes/Components/BrandRemovalFakeItem",
            "items:/Lotus/Types/Recipes/Weapons/BratonBlueprint",
            "items:/Lotus/Types/Restoratives/LisetAmmoDrop",
            "items:/Lotus/Types/Game/Nemesis/KuvaLich/CapturedGrineerLichToken",
            "items:/Lotus/Types/Items/ShipFeatureItems/AlchemyRoomFeatureItem",
        ]) {
            expect(isInternalFarmingRecord(internalId)).toBe(true);
        }
        expect(isInternalFarmingRecord("items:/Lotus/Types/Restoratives/LisetAirSupport")).toBe(false);
    });

    it("emits exact primary-source gameplay and retired routes for Wave 3/4 expansion families", () => {
        const radiant = "items:/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/SentientShardBrilliantTierTwoItem";
        const cystolith = "items:/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/LephantisShardItem";
        const archon = "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystal";
        const corruptor = "items:/Lotus/Types/Restoratives/Consumable/AlphaCorruptor";
        const regiment = "items:/Lotus/Types/Game/SpectreArmies/BronzeSpectreArmy";
        const routes = reconcileWave3And4Obtainability([], catalog([radiant, cystolith, archon, corruptor, regiment]));
        expect(routes.find((r) => r.rewardItemId === radiant)?.sourceId).toBe("data:eidolon/tridolon");
        expect(routes.find((r) => r.rewardItemId === cystolith)?.sourceId).toBe("data:events/plague-star");
        expect(routes.find((r) => r.rewardItemId === archon)?.sourceId).toBe("data:activity/archon-hunt");
        expect(routes.find((r) => r.rewardItemId === corruptor)).toMatchObject({ availability: "retired", sourceId: "data:unobtainable/legacy" });
        expect(routes.find((r) => r.rewardItemId === regiment)).toMatchObject({ availability: "retired", sourceId: "data:unobtainable/legacy" });
    });
});
