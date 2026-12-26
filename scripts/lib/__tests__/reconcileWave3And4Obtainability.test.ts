import { describe, expect, it } from "vitest";
import { isInherentFarmingRecord, isInternalFarmingRecord } from "../../../src/domain/items/internalFarmingRecord";

import { reconcileWave3And4Obtainability } from "../reconcileWave3And4Obtainability";
import { buildFishProcessingRoutes } from "../fishProcessingRoutes";
import { buildMaintainerSourceRoutes } from "../normalizedAcquisitionRoutes";
import { getVerifiedReauditDispositionOverride } from "../verifiedReauditAcquisitionRoutes";

const seram = "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/NightLegendaryFishAPartItem";
const amber = "items:/Lotus/Types/Recipes/Components/AmberStarBlueprint";
const lato = "items:/Lotus/Weapons/Tenno/Pistol/LatoPrime";
const skana = "items:/Lotus/Weapons/Tenno/Melee/LongSword/SkanaPrime";
const storeWrapper = "items:/Lotus/StoreItems/Types/Items/MiscItems/Kuva";

function catalog(ids: readonly string[]): Record<string, unknown> {
    return Object.fromEntries(ids.map((id) => [id, { displayName: id.split("/").at(-1) }]));
}

describe("reconcileWave3And4Obtainability", () => {
    it("keeps the exact Glappid fillet instead of an inputless Seram Beetle Shell fallback", () => {
        const fish = "items:/Lotus/Types/Items/Fish/Eidolon/NightLegendaryFishAItemLarge";
        const records = catalog([seram, fish]);
        const routes = reconcileWave3And4Obtainability(buildFishProcessingRoutes(records), records);
        expect(routes.filter(route => route.rewardItemId === seram)).toEqual([expect.objectContaining({
            sourceId: "data:fishing/cetus/processing", quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputs: [{ itemId: fish, count: 1 }],
            evidence: [expect.objectContaining({ recordKey: "Glappid (L) — Seram Beetle Shell" })],
        })]);
        expect(reconcileWave3And4Obtainability([], catalog([seram]))).toEqual([]);
    });

    it("does not publish the internal Incarnon blueprint as a second weekly Circuit reward", () => {
        const id = "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/BratonIncarnonBlueprint";
        expect(reconcileWave3And4Obtainability([], catalog([id]))).toEqual([]);
    });

    it("publishes the exact species and unboosted tag quantity from the pinned Conservation data", () => {
        const sly = "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedCritterCommon";
        const fake = "items:/Lotus/Types/Items/Deimos/AnimalTagUnlistedFixture";
        const routes = reconcileWave3And4Obtainability([], catalog([sly, fake]));
        expect(routes).toEqual([expect.objectContaining({ rewardItemId: sly, sourceId: "data:activity/deimos/conservation",
            context: { stageLabel: "Capture a Sly Vulpaphyla", locationLabel: "Cambion Drift" }, quantityMin: 1, quantityMax: 3,
            chance: { kind: "known", semantics: "guaranteed", value: 1 },
            evidence: expect.arrayContaining([expect.objectContaining({ locator: "Module:Conservation/data#Animals[Sly Vulpaphyla].Origin" })]),
        })]);
    });

    it("rejects quest payouts for a crafted Warframe but keeps the exact Waverider blueprint", () => {
        const source = "data:quest/the-waverider";
        const frame = "items:/Lotus/Powersuits/Yareli/Yareli";
        const blueprint = "items:/Lotus/Types/Recipes/WarframeRecipes/YareliBlueprint";
        const records = catalog([frame, blueprint]);
        const original = buildMaintainerSourceRoutes({ [frame]: [source], [blueprint]: [source] }, { [source]: { label: "The Waverider" } }, records);
        expect(reconcileWave3And4Obtainability(original, records).map(route => route.rewardItemId)).toEqual([blueprint]);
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

    it("keeps the Nightwave skin blueprint offer without inventing a storefront for a KIM date scene", () => {
        const skinBp = "items:/Lotus/Types/Recipes/Weapons/Skins/ArcaPlasmorSolsticeSkinBlueprint";
        const captura = "items:/Lotus/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOrbitArcade";
        const routes = reconcileWave3And4Obtainability([], catalog([skinBp, captura]));
        expect(routes).toEqual([expect.objectContaining({
            rewardItemId: skinBp, sourceKind: "nightwave", sourceId: "data:nightwave/cred-offerings",
        })]);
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
            "items:/Lotus/Types/Recipes/Weapons/BratonBlueprint",
            "items:/Lotus/Types/Restoratives/LisetAmmoDrop",
            "items:/Lotus/Types/Game/Nemesis/KuvaLich/CapturedGrineerLichToken",
            "items:/Lotus/Types/Items/ShipFeatureItems/AlchemyRoomFeatureItem",
        ]) {
            expect(isInternalFarmingRecord(internalId)).toBe(true);
        }
        expect(isInternalFarmingRecord("items:/Lotus/Types/Restoratives/LisetAirSupport")).toBe(false);
    });

    it("models the Bolt Release blueprint as a capture-triggered inbox grant, not a Vem Tabook drop", () => {
        const blueprint = "items:/Lotus/Types/Recipes/Components/BrandRemovalBlueprint";
        const release = "items:/Lotus/Types/Recipes/Components/BrandRemovalFakeItem";
        const routes = reconcileWave3And4Obtainability([], catalog([blueprint, release]));
        expect(routes).toEqual([expect.objectContaining({
            rewardItemId: blueprint, sourceId: "data:inbox/grustrag-bolt", sourceKind: "other",
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            context: { stageLabel: expect.stringContaining("after the Grustrag Three attach a Grustrag Bolt") },
            evidence: expect.arrayContaining([expect.objectContaining({ locator: "The Grustrag Three#Defeat",
                sourceRevision: "revid:2797414", field: expect.stringContaining("Attached is a bolt release blueprint") })]),
        })]);
        expect(isInternalFarmingRecord(release)).toBe(false);
    });

    it("grants only blueprints during Vor's Prize and The New Strange, before quest completion", () => {
        const vor = "items:/Lotus/Types/Recipes/Components/VorBoltRemover";
        const beacon = "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeacon";
        const stageGrants = [
            [`${vor}Blueprint`, "Darvo's reward after Familiar Faces", ["quest_awakening"]],
            [`${beacon}ABlueprint`, "after synthesizing three Arid Lancer targets", ["quest_stolen_dreams", "junction_jupiter_europa"]],
            [`${beacon}BBlueprint`, "Morax", ["quest_stolen_dreams", "junction_jupiter_europa"]],
            [`${beacon}CBlueprint`, "Alator", ["quest_stolen_dreams", "junction_jupiter_europa"]],
        ] as const;
        const routes = reconcileWave3And4Obtainability([], catalog([
            ...stageGrants.map(([id]) => id), `${vor}FakeItem`, ...["A", "B", "C"].map(letter => `${beacon}${letter}Component`),
        ]));
        expect(routes.map(route => route.rewardItemId).sort()).toEqual(stageGrants.map(([id]) => id).sort());
        for (const [id, stage, prerequisites] of stageGrants) {
            const route = routes.find(candidate => candidate.rewardItemId === id);
            expect(route).toMatchObject({ sourceKind: "quest", repeatability: "one-time",
                context: { stageLabel: expect.stringContaining(stage) } });
            expect(route?.prerequisites.map(gate => gate.id)).toEqual(prerequisites);
        }
    });

    it("keeps the one-time built Mote Amp grant distinct from the sold blueprint", () => {
        const mote = "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/";
        const routes = reconcileWave3And4Obtainability([], catalog([
            `${mote}OperatorTrainingAmpWeapon`, `${mote}OperatorTrainingAmpBlueprint`, `${mote}SentAmpTrainingBarrel`,
        ]));
        expect(routes).toEqual([expect.objectContaining({
            rewardItemId: `${mote}OperatorTrainingAmpWeapon`, sourceId: "data:operator/amp-starter", repeatability: "one-time",
            prerequisites: [{ kind: "quest", id: "quest_the_war_within" }, { kind: "other", id: "hub_cetus" }],
        })]);
    });

    it("keeps the pinned Pyrus award and operation window but drops a false shelved recipe", () => {
        const pyrus = "items:/Lotus/Types/Items/RelayRebuild/PhaseOneClanItemBlueprint";
        const shelved = "items:/Lotus/Types/Recipes/Components/UmbraEchoesBlueprint";
        const [prior] = reconcileWave3And4Obtainability([], catalog([lato]));
        const manual = { ...prior!, id: "route:shelved", rewardItemId: shelved, sourceId: "data:unobtainable/shelved",
            rewardAlias: { ...prior!.rewardAlias, sourceDataset: "src/catalog/items/manualAcquisitionByCatalogId.ts" } };
        const routes = reconcileWave3And4Obtainability([manual], catalog([pyrus, shelved]));
        expect(routes).toEqual([expect.objectContaining({ rewardItemId: pyrus, availability: "retired", evidence: [
            expect.objectContaining({ locator: "Relay Strut Component#Acquisition", field: expect.stringContaining("attached in a message from Cressa Tal") }),
            expect.objectContaining({ locator: "The Pyrus Project#Lead", field: expect.stringContaining("active until September 13th, 2018") }),
        ] })]);
    });

    it("moves only retired Railjack and fishing blueprints from generic routes to pinned history", () => {
        const items = {
            "items:/Lotus/Types/Items/RailjackMiscItems/BracoidRailjackItem": ["data:legacy/railjack-resource/general", "Bracoid?oldid=2679031", "Update 29.10"],
            "items:/Lotus/Types/Items/RailjackMiscItems/CopernicsRailjackItem": ["data:legacy/railjack-resource/copernics", "Copernics?oldid=2679035", "Update 29.10"],
            "items:/Lotus/Types/Items/RailjackMiscItems/FresnelsRailjackItem": ["data:legacy/railjack-resource/general", "Fresnels?oldid=2679036", "Update 29.10"],
            "items:/Lotus/Types/Items/RailjackMiscItems/KesslersRailjackItem": ["data:legacy/railjack-resource/general", "Kesslers?oldid=2679034", "Update 29.10"],
            "items:/Lotus/Types/Items/RailjackMiscItems/PustrelsRailjackItem": ["data:legacy/railjack-resource/pustrels", "Pustrels?oldid=2679033", "Update 29.10"],
            "items:/Lotus/Types/Items/RailjackMiscItems/TrachonsRailjackItem": ["data:legacy/railjack-resource/general", "Trachons?oldid=2679030", "Update 29.10"],
            "items:/Lotus/Types/Items/Fish/Eidolon/Boosters/AnglerVisionBlueprint": ["data:unobtainable/legacy", "Luminous_Dye?oldid=2723778", "Update 24.6"],
            "items:/Lotus/Types/Items/Fish/Eidolon/Boosters/SoftTouchBlueprint": ["data:unobtainable/legacy", "Pharoma?oldid=2723779", "Update 24.6"],
        };
        const records = catalog(Object.keys(items));
        const legacy = Object.entries(items).flatMap(([id, [source]]) => buildMaintainerSourceRoutes({ [id]: [source!] },
            { [source!]: { label: "Legacy acquisition" } }, records).map(route => ({ ...route, availability: "retired" as const })));
        expect(reconcileWave3And4Obtainability(legacy, records)).toEqual([]);
        for (const [id, [, article, changedIn]] of Object.entries(items)) {
            expect(getVerifiedReauditDispositionOverride(id), id).toMatchObject({ status: "retired", changedIn,
                evidenceLinks: expect.arrayContaining([expect.objectContaining({ url: `https://wiki.warframe.com/w/${article}` })]) });
        }
    });

    it("shows retirement for Solar Rail research and quest unlock recipes without retiring the quests", () => {
        for (const material of ["Bronze", "Silver", "Gold", "Platinum"]) {
            expect(getVerifiedReauditDispositionOverride(`items:/Lotus/Types/Game/SpectreArmies/${material}SpectreArmy`)).toMatchObject({
                status: "retired", changedIn: "Update 29.10", wikiUrl: "https://wiki.warframe.com/w/Research/Orokin_Lab?oldid=2724945",
            });
        }
        for (const name of ["LimboQuestKeyBlueprint", "MirageQuestKeyBlueprint", "PatientZeroKeyBlueprint"]) {
            expect(getVerifiedReauditDispositionOverride(`items:/Lotus/Types/Keys/${name}`)).toMatchObject({
                status: "retired", changedIn: "Update 22", wikiUrl: "https://wiki.warframe.com/w/Update_22?oldid=2824047",
            });
        }
        expect(getVerifiedReauditDispositionOverride("items:/Lotus/Types/Keys/GolemQuestKeyBlueprint")).toMatchObject({
            status: "retired", originalRoute: "Eris Junction reward", wikiUrl: "https://wiki.warframe.com/w/Junction?oldid=2824150",
        });
        expect(getVerifiedReauditDispositionOverride("items:/Lotus/Types/Keys/GolemQuest/GolemQuestKeyChainItem")).toBeNull();
    });

    it("preserves genuine event methods but does not turn clan regiments into inventory grants", () => {
        const radiant = "items:/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/SentientShardBrilliantTierTwoItem";
        const cystolith = "items:/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/LephantisShardItem";
        const archon = "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystal";
        const corruptor = "items:/Lotus/Types/Restoratives/Consumable/AlphaCorruptor";
        const regiment = "items:/Lotus/Types/Game/SpectreArmies/BronzeSpectreArmy";
        const routes = reconcileWave3And4Obtainability([], catalog([radiant, cystolith, archon, corruptor, regiment]));
        expect(routes.find((r) => r.rewardItemId === radiant)?.sourceId).toBe("data:eidolon/tridolon");
        expect(routes.find((r) => r.rewardItemId === cystolith)).toMatchObject({ sourceId: "data:events/plague-star", sourceKind: "event", quantityMin: 1,
            context: { stageLabel: "Defeat a Hemocyte during Operation: Plague Star", isEvent: true }, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        });
        expect(routes.find((r) => r.rewardItemId === archon)?.sourceId).toBe("data:activity/archon-hunt");
        expect(routes.find((r) => r.rewardItemId === corruptor)).toMatchObject({ availability: "retired", sourceId: "data:unobtainable/legacy" });
        expect(routes.some((r) => r.rewardItemId === regiment)).toBe(false);
    });

    it("puts the five Update 36 Prex cards in Kronia Relay rather than Simaris's shop", () => {
        const ids = ["Ember", "Garuda", "Protea", "Titania", "Vauban"].map(frame => `items:/Lotus/Types/PickUps/LoreCards/LoreCardItem/LoreCard${frame}Item`);
        const gear = ["GlyphConsumable", "GlyphConsumableNoCharges"].map(name => `items:/Lotus/Types/Restoratives/Consumable/${name}`);
        const routes = reconcileWave3And4Obtainability([], catalog([...ids, ...gear]));
        expect(routes.map(route => route.rewardItemId).sort()).toEqual(ids.sort());
        for (const route of routes) expect(route).toMatchObject({ sourceId: "data:relay/kronia", sourceKind: "other", repeatability: "one-time",
            context: { locationLabel: "Kronia Relay, Saturn" }, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            evidence: [expect.objectContaining({ locator: "Decorations#Patch_History", field: expect.stringContaining(`${route.rewardAlias.value} Card`) })],
        });
    });

    it("keeps the three Enigma decks separate instead of treating equal slot weights as drop odds", () => {
        const grip = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DaxDuviriAsymmetricalLongBowGripBlueprint";
        const source = "data:duviri/enigma";
        const records = catalog([grip]);
        const legacy = buildMaintainerSourceRoutes({ [grip]: [source] }, { [source]: { label: "Duviri Enigma" } }, records);
        const routes = reconcileWave3And4Obtainability(legacy, records);
        expect(routes.map(route => route.context.variant).sort()).toEqual([
            "Duviri Enigma (Archarbor)", "Duviri Enigma (Multiplayer)", "Duviri Enigma (Single Player)",
        ]);
        for (const route of routes) expect(route).toMatchObject({ rewardItemId: grip, quantityMin: 1, chance: { kind: "conditional", value: .2,
            trigger: { kind: "known", value: route.context.variant?.includes("Single Player") ? .2 : .3 },
        } });
    });

    it("does not present random Kavat incubation as an automatic grant or a Kubrow egg exchange", () => {
        const kavat = "items:/Lotus/Types/Game/CatbrowPet/CheshireCatbrowPetPowerSuit";
        const routes = reconcileWave3And4Obtainability([], catalog([kavat]));
        expect(routes).toEqual([expect.objectContaining({ sourceId: "data:pets/kavat", rewardItemId: kavat,
            quantityMin: 1, quantityMax: 1, chance: expect.objectContaining({ kind: "unknown" }), context: { stageLabel: "Random Kavat incubation", locationLabel: "Orbiter Incubator" },
            inputs: [
                { itemId: "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature", count: 10 },
                { itemId: "items:/Lotus/Types/Game/KubrowPet/EggHatcher", count: 1 },
            ],
        })]);
        const vasca = "items:/Lotus/Types/Game/CatbrowPet/VampireCatbrowPetPowerSuit";
        const vascaCatalog = catalog([vasca]);
        const vascaSource = "data:openworld/cetus/vasca";
        const vascaStub = buildMaintainerSourceRoutes({ [vasca]: [vascaSource] }, { [vascaSource]: { label: "Vasca imprints" } }, vascaCatalog);
        const vascaRoutes = reconcileWave3And4Obtainability(vascaStub, vascaCatalog);
        expect(vascaRoutes.some(route => route.sourceId === vascaSource)).toBe(false);
        expect(new Set(vascaRoutes.map((route) => route.id)).size).toBe(2);
        expect(vascaRoutes).toEqual(expect.arrayContaining([
            expect.objectContaining({ rewardItemId: vasca, sourceId: "data:pets/kavat", context: { stageLabel: "Incubate with 1 Vasca Imprint", locationLabel: "Orbiter Incubator" }, chance: { kind: "known", value: 0.5, semantics: "table-slot" } }),
            expect.objectContaining({ rewardItemId: vasca, sourceId: "data:pets/kavat", context: { stageLabel: "Incubate with 2 Vasca Imprints", locationLabel: "Orbiter Incubator" }, chance: { kind: "known", value: 1, semantics: "guaranteed" } }),
        ]));
    });

    it("keeps retired charges and quest blueprints distinct from unearned clan and crafted items", () => {
        const offerings = "items:/Lotus/Types/Restoratives/Consumable/CreditChipSmall";
        const blueprint = "items:/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint";
        const crafted = "items:/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval";
        const coordinates = "items:/Lotus/Types/Items/SyndicateDogTags/KelaEventDogTag";
        const routes = reconcileWave3And4Obtainability([], catalog([offerings, blueprint, crafted, coordinates]));
        expect(routes.map(route => route.rewardItemId).sort()).toEqual([offerings, blueprint, coordinates].sort());
        expect(routes.find(route => route.rewardItemId === coordinates)).toMatchObject({ availability: "retired", quantityMin: 1,
            context: { stageLabel: "Defeat Kela De Thaym for the first time during Operation: Rathuum" },
            evidence: expect.arrayContaining([expect.objectContaining({ field: expect.stringContaining("awards players with the coordinates") })]),
        });
        expect(routes.find(route => route.rewardItemId === offerings)).toMatchObject({ sourceKind: "market", availability: "retired",
            costs: [{ currencyId: "currency:credits", amount: 1000 }] });
        expect(routes.find(route => route.rewardItemId === blueprint)).toMatchObject({ availability: "retired", quantityMin: 1,
            evidence: expect.arrayContaining([expect.objectContaining({ field: expect.stringContaining("Blueprint I have sent you") })]) });
    });

    it("does not use planetary resource selectors as proof of an Archwing Rare drop or a boss arena pickup", () => {
        const module = "items:/Lotus/Types/Items/MiscItems/ControlModule";
        const alloy = "items:/Lotus/Types/Items/MiscItems/AlloyPlate";
        const salacia = "data:node/neptune/salacia";
        const ropalolyst = "data:node/jupiter/the-ropalolyst";
        const records = catalog([module, alloy]);
        const prior = buildMaintainerSourceRoutes({ [module]: [salacia], [alloy]: [ropalolyst] }, {
            [salacia]: { label: "Salacia" }, [ropalolyst]: { label: "The Ropalolyst" },
        }, records).map(route => ({ ...route, sourceKind: "mission" as const,
            context: { nodeId: route.sourceId, stageLabel: "Regional enemy and container pickups" },
            rewardAlias: { ...route.rewardAlias, sourceDataset: "Warframe Wiki: Region Resource" },
        }));
        const exactOfficialSlot = { ...prior[1]!, id: "route:documented-ropalolyst-extra",
            context: { nodeId: ropalolyst, tableId: "Jupiter/The Ropalolyst (Assassination) Extra" },
            rewardAlias: { ...prior[1]!.rewardAlias, sourceDataset: "Digital Extremes published drop tables" },
        };
        expect(reconcileWave3And4Obtainability([...prior, exactOfficialSlot], records)).toEqual([exactOfficialSlot]);
    });

    it("keeps the generic Eidolon Lens Blueprint while rejecting Cetus and Tridolon claims for school recipes", () => {
        const stem = "items:/Lotus/Types/Recipes/Lens/";
        const generic = `${stem}GenericLensOstronBlueprint`;
        const schools = ["Attack", "Defense", "Power", "Tactic", "Ward"];
        const schoolRecipes = schools.map(school => `${stem}${school}LensOstronBlueprint`);
        const convertRecipes = schools.map(school => `${stem}${school}LensOstronConvertBlueprint`);
        const cetus = "data:bounty/cetus/level-40-60-cetus-bounty";
        const persto = "data:node/deimos/persto";
        const records = catalog([generic, ...schoolRecipes, ...convertRecipes]);
        const upstream = buildMaintainerSourceRoutes({
            [generic]: [cetus, persto], ...Object.fromEntries(schoolRecipes.map(id => [id, [cetus]])),
        }, { [cetus]: { label: "Cetus Bounty" }, [persto]: { label: "Persto" } }, records);
        expect(reconcileWave3And4Obtainability(upstream, records)).toEqual(upstream.filter(route => route.rewardItemId === generic));
    });

    it("keeps the six Helminth Secretions without advertising Sentient Appetite as a reward", () => {
        const source = "data:system/helminth";
        const stem = "items:/Lotus/Types/Items/InfestedFoundry/Helminth";
        const appetite = `${stem}AppetiteCooldownReducer`;
        const ids = [appetite, ...["Bile", "Biotics", "Calx", "Oxides", "Pheromones", "Synthetics"].map(name => `${stem}${name}`)];
        const records = catalog(ids);
        const upstream = buildMaintainerSourceRoutes(Object.fromEntries(ids.map(id => [id, [source]])),
            { [source]: { label: "Helminth", prereqIds: ["segment_helminth"] } }, records);
        expect(reconcileWave3And4Obtainability(upstream, records)).toEqual(upstream.filter(route => route.rewardItemId !== appetite));
    });

    it("does not advertise built vendor gear as blueprints or present historic Cetus bait blueprints as current offers", () => {
        const builtOnlyBlueprints = [
            "items:/Lotus/Types/Restoratives/Consumable/CatbrowVampireDisinfectBlueprint",
            "items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserBlueprint",
            "items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserBBlueprint",
            "items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserCBlueprint",
            "items:/Lotus/Types/Recipes/SolarisRecipes/Prospecting/MiningLaserSolarisBlueprint",
            "items:/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBlueprint",
            "items:/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBBlueprint",
            "items:/Lotus/Types/Restoratives/Consumable/SpearFishingSpearCBlueprint",
            "items:/Lotus/Types/Restoratives/Consumable/RobofishSpearBBlueprint",
            "items:/Lotus/Types/Restoratives/Consumable/RobofishSpearCBlueprint",
            "items:/Lotus/Types/Restoratives/Consumable/Synthetics/FlareDemo",
        ];
        const baits = [
            ["GenericFishBait", "Peppered Bait"], ["BothUncommonFishBait", "Twilight Bait"],
            ["BothRareFishBaitA", "Murkray Bait"], ["NightRareFishBaitA", "Norg Bait"],
            ["NightRareFishBaitB", "Cuthol Bait"], ["NightLegendaryFishBait", "Glappid Bait"],
        ] as const;
        const ids = baits.map(([suffix]) => `items:/Lotus/Types/Recipes/Fishing/FishBaits/${suffix}Blueprint`);
        const routes = reconcileWave3And4Obtainability([], catalog([...builtOnlyBlueprints, ...ids]));
        expect(routes).toEqual(baits.map(([, name], index) => expect.objectContaining({
            rewardItemId: ids[index], sourceId: "data:vendor/cetus/hai-luk", availability: "retired",
            rewardAlias: expect.objectContaining({ value: `${name} Blueprint` }),
            costsDisposition: "unknown", costs: [],
            evidence: [expect.objectContaining({ source: "official", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/24-6-0" })],
        })));
    });

    it("does not advertise Small Restores at the Orokin Lab or complete Hound wrappers as Sister rewards", () => {
        const restoratives = "items:/Lotus/Types/StoreItems/Consumables/Restoratives/";
        const smallRestores = ["Ammo", "Energy", "Heal", "Shield"].map(kind => `${restoratives}HundredTeam${kind}TotemBlueprint`);
        const houndWrappers = ["A", "B", "C"].map(model => `items:/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHead${model}Blueprint`);
        const dragonKey = `${restoratives}DamageDebuffKeyBlueprint`;
        expect(reconcileWave3And4Obtainability([], catalog([...smallRestores, ...houndWrappers, dragonKey])))
            .toEqual([expect.objectContaining({ rewardItemId: dragonKey, sourceId: "data:dojo/orokin-lab" })]);
    });
});
