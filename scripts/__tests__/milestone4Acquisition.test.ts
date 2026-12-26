import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { PR } from "../../src/domain/ids/prereqIds";
import { SY } from "../../src/domain/ids/syndicateIds";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { evaluateRoutePlayerAccess } from "../../src/components/acquisition/acquisitionPresentation";
import { buildMilestone4AcquisitionRoutes, buildMilestone4IngredientRoutes } from "../lib/milestone4AcquisitionRoutes";
import { getVerifiedReauditDispositionOverride } from "../lib/verifiedReauditAcquisitionRoutes";
import { reconcileMilestone4B } from "../lib/reconcileMilestone4B";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

describe("Milestone 4A acquisition routes", () => {
    it("covers live Hound and Forma routes without reopening retired rewards", () => {
        const routes = buildMilestone4AcquisitionRoutes(FULL_CATALOG.recordsById);
        expect(routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrelBlueprint")).toHaveLength(0);
        // The Sacrifice awards the built, rank-30 Skiajati, not a Foundry blueprint.
        expect(routes.some(r => r.sourceId === "data:quest/the-sacrifice"
            && r.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/UmbraKatanaBlueprint")).toBe(false);
        const byItem = new Map<string, AcquisitionRoute[]>();
        for (const route of routes) {
            const list = byItem.get(route.rewardItemId) ?? [];
            list.push(route);
            byItem.set(route.rewardItemId, list);
        }

        const bhaira = byItem.get("items:/Lotus/Types/Recipes/ZanukaPetParts/ZanukaPetPartHeadABlueprint") ?? [];
        expect(bhaira.some(r => r.sourceId === "data:lich/tenet" && r.availability === "available" && r.quantityMin === 1)).toBe(true);

        const copernics = "items:/Lotus/Types/Items/RailjackMiscItems/CopernicsRailjackItem";
        expect(byItem.has(copernics)).toBe(false);
        expect(getVerifiedReauditDispositionOverride(copernics)).toMatchObject({ status: "retired", changedIn: "Update 29.10",
            evidenceLinks: [expect.objectContaining({ url: "https://wiki.warframe.com/w/Copernics?oldid=2679035" })] });

        // Teshin's pinned table is the producer of the actual offer. A generic
        // Nightwave rank grant awards built Umbra Forma, not its blueprint.
        expect(byItem.has("items:/Lotus/Types/Recipes/Components/UmbraFormaBlueprint")).toBe(false);

        const stance = byItem.get("items:/Lotus/Types/Recipes/Components/FormaStanceBlueprint") ?? [];
        expect(stance.some(r => r.sourceId === "data:vendor/steel-path/teshin" && r.costs[0]?.amount === 10 && r.availability === "available")).toBe(true);
    });

    it("retains the pinned historical False Profit blueprint offers separately from the individual charges", () => {
        const { acquisitionRoutes }: { acquisitionRoutes: AcquisitionRoute[] } = JSON.parse(
            gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"),
        );
        for (const [size, name, amount] of [["Small", "Humble", 1_000], ["Medium", "Faithful", 10_000], ["Large", "Passionate", 100_000]] as const) {
            const path = `/Lotus/Types/StoreItems/Consumables/Restoratives/CreditChip${size}Blueprint`;
            const blueprint = `items:${path}`;
            const charge = `items:/Lotus/Types/Restoratives/Consumable/CreditChip${size}`;
            const offerings = acquisitionRoutes.filter(r => r.rewardItemId === blueprint);
            expect(offerings).toHaveLength(1);
            const offering = offerings[0]!;
            expect(offering).toMatchObject({ sourceId: "data:market/credits", sourceKind: "market", availability: "retired",
                rewardAlias: { value: `${name} Void Offering Blueprint` }, repeatability: "event-limited", quantityMin: 1, quantityMax: 1,
                costs: [{ currencyId: "currency:credits", amount }], evidence: expect.arrayContaining([
                    expect.objectContaining({ source: "official", sourceUrl: "https://www.warframe.com/en/news/operation-false-profit-0",
                        locator: "OPERATION FALSE PROFIT#HERE'S WHAT YOU'LL NEED TO DO" }),
                    expect.objectContaining({ source: "warframe-wiki", locator: `${name} Void Offering#Acquisition`,
                        field: expect.stringContaining("reusable [[blueprints]], rather than individual charges") }),
                    expect.objectContaining({ source: "public-export", locator: `ExportRecipes.json#${path}.resultType` }),
                ]) });
            expect(classifyRouteAvailability(offering)).toBe("retired");
            expect(acquisitionRoutes.filter(r => r.rewardItemId === charge && r.sourceKind === "market")).toEqual([
                expect.objectContaining({ sourceId: "data:unobtainable/legacy", availability: "retired",
                    context: { stageLabel: "Purchase an individual charge during Operation: False Profit", isEvent: true } }),
            ]);
        }
    });

    it("does not infer a Nightwave blueprint payout from Eidolon Ephemera's cosmetic awards", () => {
        const blueprint = "items:/Lotus/Types/Recipes/WarframeSkins/FootstepsEidolonBlueprint";
        const cosmetic = "items:/Lotus/Upgrades/Skins/Effects/FootstepsEidolon";
        const routes = buildMilestone4AcquisitionRoutes({ [blueprint]: {}, [cosmetic]: {} });
        expect(routes.filter(route => route.sourceId === "data:nightwave/rank-reward" && route.rewardItemId === blueprint)).toEqual([]);
    });
});

describe("Milestone 4 ingredient routes", () => {
    const routes = buildMilestone4IngredientRoutes(FULL_CATALOG.recordsById);

    it("keeps nighttime Eidolon kill and capture payouts distinct, including unknown Flawless Core counts", () => {
        const payouts = routes.filter(route => route.sourceId === "data:eidolon/hunts" || route.sourceId === "data:eidolon/tridolon");
        const path = "items:/Lotus/Types/Gameplay/Eidolon/Resources/";
        const cases = [
            ["SentientShards/SentientShardCommonItem", "Eidolon Shard", "data:eidolon/hunts", "Defeat or capture the Eidolon", "1 Teralyst / 3 Gantulyst / 5 Hydrolyst", 1, 5, "Eidolon Shard#Acquisition"],
            ["SentientShards/SentientShardBrilliantItem", "Brilliant Eidolon Shard", "data:eidolon/hunts", "Capture the Eidolon with charged Lures", "1 Teralyst / 1 Gantulyst / 2 Hydrolyst", 1, 2, "Brilliant Eidolon Shard#Acquisition"],
            ["SentientShards/SentientShardBrilliantTierTwoItem", "Radiant Eidolon Shard", "data:eidolon/tridolon", "Capture Gantulyst or Hydrolyst with charged Lures", "1 Gantulyst / 2 Hydrolyst", 1, 2, "Radiant Eidolon Shard#Acquisition"],
            ["SentientSecretItem", "Riven Transmuter", "data:eidolon/tridolon", "Capture the Hydrolyst", undefined, 2, 2, "Riven Transmuter#Acquisition"],
            ["QuillsRareDogTag", "Flawless Sentient Core", "data:eidolon/tridolon", "Capture the Eidolon with charged Lures", undefined, null, null, "Sentient Core#Lead"],
        ] as const;
        expect(payouts.map(route => route.rewardItemId).sort()).toEqual(cases.map(([suffix]) => path + suffix).sort());
        for (const [suffix, name, sourceId, stageLabel, variant, quantityMin, quantityMax, locator] of cases) {
            const route = payouts.find(candidate => candidate.rewardItemId === path + suffix)!;
            expect(route, name).toMatchObject({ sourceId, rewardAlias: { value: name }, quantityMin, quantityMax,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                context: { locationLabel: "Plains of Eidolon", stageLabel, variant, availabilityWindow: "Nighttime on Plains of Eidolon" },
                prerequisites: [{ kind: "other", id: PR.HUB_CETUS }],
            });
            expect(classifyRouteAvailability(route), name).toBe("rotational");
            expect(route.evidence).toEqual(expect.arrayContaining([
                expect.objectContaining({ locator, sourceRevision: expect.stringMatching(/^revid:\d+$/) }),
                expect.objectContaining({ locator: "Eidolon Teralyst#Lead", field: expect.stringContaining("[[Plains of Eidolon]] at night") }),
            ]));
        }
    });

    it("models the nine exact Deepmines species as harvests rather than Nightcap purchases or bounty completion rewards", () => {
        const harvests = routes.filter(route => route.sourceId === "data:activity/souterrains/bounties");
        const path = "items:/Lotus/Types/Items/MushroomJournal/";
        const species = {
            Cold: "Winter Spear", Heat: "Blister Stalk", Impact: "Ironwood", Plain: "Dull Button", Puncture: "Thorn Tooth",
            Slash: "Devil's Cap", Tau: "Vomval Trumpet", Toxin: "Muck Bonnet", Void: "Nonono",
        };
        expect(harvests.map(route => route.rewardItemId).sort()).toEqual(Object.keys(species).map(kind => `${path}${kind}MushroomJournalItem`).sort());
        for (const [kind, name] of Object.entries(species)) {
            const route = harvests.find(candidate => candidate.rewardItemId === `${path}${kind}MushroomJournalItem`)!;
            expect(route, name).toMatchObject({ sourceKind: "other", rewardAlias: { value: name }, costs: [], costsDisposition: "none",
                context: { locationLabel: "Deepmines, Venus", stageLabel: "Harvest mushrooms" },
                prerequisites: [{ kind: "other", id: PR.HUB_FORTUNA }, { kind: "quest", id: PR.NEW_WAR }],
                quantityMin: null, quantityMax: null, chance: { kind: "unknown", reasonCode: "not-published" },
            });
            expect(classifyRouteAvailability(route), name).toBe("permanent");
            expect(route.evidence).toEqual(expect.arrayContaining([
                expect.objectContaining({ locator: `Module:Resources/data#Resources[${name}]`, recordPath: `${path.slice("items:".length)}${kind}MushroomJournalItem` }),
                expect.objectContaining({ locator: "Deepmines#Mushroom_Harvest", field: expect.stringContaining(`{{Resource|${name}}}`) }),
                expect.objectContaining({ locator: "Deepmines#Lead", field: expect.stringContaining("requires completion of [[The New War]]") }),
            ]));
        }
    });
});

describe("Milestone 4B Clan Lab and Syndicate vendor reconciliation", () => {
    it("reconciles Clan Lab replication cost and ExportSyndicates rank/cost while protecting Clan restore recipes", () => {
        const recipePath = "/Lotus/Weapons/ClanTech/Chemical/TestWeaponBlueprint";
        const clanRoute: AcquisitionRoute = {
            id: "route:test-clan",
            rewardItemId: "items:" + recipePath,
            sourceId: "data:dojo/chem-lab",
            sourceKind: "clan",
            context: {},
            quantityMin: null,
            quantityMax: null,
            chance: { kind: "unknown", reasonCode: "not-published" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "unknown",
            costs: [],
            prerequisitesDisposition: "unknown",
            prerequisites: [],
            availability: "unknown",
            evidence: [{ source: "alecaframe", dataset: "test", confidence: "verified" }],
        };
        const genericDuplicate: AcquisitionRoute = { ...clanRoute, id: "route:test-clan-dup", sourceId: "data:dojo/research" };
        const protectedRestore: AcquisitionRoute = {
            ...clanRoute,
            id: "route:protected-restore",
            rewardItemId: "items:/Lotus/Weapons/ClanTech/Chemical/ClanTeamAmmoBlueprint",
            costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 5000 }],
            evidence: [{ source: "public-export", dataset: "Warframe Public Export: Clan restore recipes", confidence: "verified" }],
        };
        const vendorRoute: AcquisitionRoute = {
            id: "route:test-vendor",
            rewardItemId: "items:/Lotus/Upgrades/Mods/TestMod",
            sourceId: "data:vendor/syndicate/steel-meridian",
            sourceKind: "vendor",
            context: { tableId: "syndicates/Steel Meridian/General/TestMod" },
            quantityMin: null,
            quantityMax: null,
            chance: { kind: "unknown", reasonCode: "not-published" },
            inputDisposition: "unknown",
            inputs: [],
            costsDisposition: "unknown",
            costs: [],
            prerequisitesDisposition: "unknown",
            prerequisites: [],
            availability: "unknown",
            evidence: [{ source: "wfcd", dataset: "external/warframe-drop-data/raw/syndicates.json", confidence: "verified" }],
        };
        const vendorDup: AcquisitionRoute = {
            ...vendorRoute,
            id: "route:test-vendor-dup",
            context: { tableId: "json/Mods.json" },
        };

        const result = reconcileMilestone4B([clanRoute, genericDuplicate, protectedRestore, vendorRoute, vendorDup], {
            recipeBytes: Buffer.from(JSON.stringify({
                [recipePath]: { excludeFromMarket: true, creditsCost: 15000, resultType: "/Lotus/Weapons/ClanTech/Chemical/TestWeapon" },
            })),
            syndicateBytes: Buffer.from(JSON.stringify({
                SteelMeridianSyndicate: {
                    favours: [{ storeItem: "/Lotus/StoreItems/Upgrades/Mods/TestMod", standingCost: 25000, creditsCost: 0, requiredLevel: 5 }],
                },
            })),
            allItemsBytes: Buffer.from("[]"),
            blueprintsDbText: "",
            protectedItems: new Set(),
        });

        expect(result.clanReconciled).toBe(1);
        expect(result.vendorReconciled).toBe(1);
        expect(result.duplicatesMerged).toBe(2);

        const outClan = result.routes.find(r => r.id === "route:test-clan")!;
        expect(outClan.costs).toEqual([{ currencyId: "currency:credits", amount: 15000 }]);
        expect(outClan.prerequisitesDisposition).toBe("known");
        expect(outClan.availability).toBe("available");

        const outRestore = result.routes.find(r => r.id === "route:protected-restore")!;
        expect(outRestore.costs).toEqual([{ currencyId: "currency:credits", amount: 5000 }]);

        const outVendor = result.routes.find(r => r.id === "route:test-vendor")!;
        expect(outVendor.costs).toEqual([{ currencyId: "currency:standing/steel-meridian", amount: 25000 }]);
        expect(outVendor.prerequisites).toContainEqual({ kind: "syndicate-rank", id: "syndicate_steel_meridian_rank5" });
        expect(outVendor.prerequisitesDisposition).toBe("known");
        expect(classifyRouteAvailability(outVendor)).toBe("permanent");
        expect(classifyRouteAvailability(outClan)).toBe("permanent");
    });

    it("does not classify rotational Nightwave or unmapped vendor ExportSyndicates routes as permanent", () => {
        const nightwaveExportRoute: AcquisitionRoute = {
            id: "route:test-nightwave-export",
            rewardItemId: "items:/Lotus/Upgrades/Skins/Sigils/LoginSigilA",
            rewardAlias: {
                value: "Login Sigil",
                scope: "exact-source",
                sourceDataset: "external/warframe-public-export-plus/raw/ExportSyndicates.json",
                rationale: "test fixture",
                evidence: {
                    source: "public-export",
                    dataset: "Warframe Public Export: ExportSyndicates.json",
                    recordKey: "RadioLegionIntermission16Syndicate",
                    confidence: "verified",
                },
            },
            sourceId: "data:nightwave/cred-offerings",
            sourceKind: "vendor",
            context: { vendorId: "data:nightwave/cred-offerings" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            evidence: [{
                source: "public-export",
                dataset: "Warframe Public Export: ExportSyndicates.json",
                recordKey: "RadioLegionIntermission16Syndicate",
                confidence: "verified",
            }],
        };
        expect(classifyRouteAvailability(nightwaveExportRoute)).not.toBe("permanent");
    });

    it("restores pinned ExportSyndicates rank gates for Conclave and Vox Solaris while preserving 0-cost promotion rewards", () => {
        const syndicateBytes = readFileSync("external/warframe-public-export-plus/raw/ExportSyndicates.json");
        const conclaveRoute: AcquisitionRoute = {
            id: "route:14e350044f8f785028ef273c",
            rewardItemId: "items:/Lotus/Upgrades/Skins/PvP/Melee/PvPKronen",
            rewardAlias: {
                value: "Kronen Conclave Skin",
                scope: "exact-source",
                sourceDataset: "external/warframe-drop-data/raw/syndicates.json",
                rationale: "Pinned Conclave Typhoon skin fixture",
                evidence: { source: "wfcd", dataset: "external/warframe-items/raw/All.json", confidence: "verified" },
            },
            sourceId: "data:vendor/syndicate/conclave",
            sourceKind: "vendor",
            context: { tableId: "syndicates/Conclave/Conclave, Typhoon", vendorId: "data:vendor/syndicate/conclave" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/conclave", amount: 50000 }],
            prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
            availability: "available",
            evidence: [{ source: "warframe-wiki", dataset: "external/warframe-drop-data/raw/syndicates.json", confidence: "verified" }],
        };
        const voxRoute: AcquisitionRoute = {
            id: "route:fee9d1df4b78c02e2812320f",
            rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/PacifistChassisBlueprint",
            rewardAlias: {
                value: "Baruuk Chassis Blueprint",
                scope: "exact-source",
                sourceDataset: "external/warframe-drop-data/raw/syndicates.json",
                rationale: "Pinned Vox Solaris Hand blueprint fixture",
                evidence: { source: "wfcd", dataset: "external/warframe-items/raw/All.json", confidence: "verified" },
            },
            sourceId: "data:vendor/syndicate/vox-solaris",
            sourceKind: "vendor",
            context: { tableId: "syndicates/Vox Solaris/Vox Solaris, Hand", vendorId: "data:vendor/syndicate/vox-solaris" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/vox-solaris", amount: 5000 }],
            prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "quest", id: PR.VOX_SOLARIS }, { kind: "other", id: PR.HUB_FORTUNA }],
            availability: "available",
            evidence: [{ source: "warframe-wiki", dataset: "external/warframe-drop-data/raw/syndicates.json", confidence: "verified" }],
        };
        const promotionControl: AcquisitionRoute = {
            id: "route:conclave-tempest-promotion/3d4cce9ceeafb761ee04a7dd",
            rewardItemId: "mods:/Lotus/Powersuits/Ranger/RangerQuiverPvPAugmentCard",
            rewardAlias: {
                value: "Power of Three",
                scope: "exact-source",
                sourceDataset: "external/warframe-drop-data/raw/syndicates.json",
                rationale: "Pinned Conclave Rank 3 promotion control",
                evidence: { source: "wfcd", dataset: "external/warframe-items/raw/Mods.json", confidence: "verified" },
            },
            sourceId: "data:conclave/tempest",
            sourceKind: "other",
            context: {
                stageLabel: "Rank 3 promotion",
                locationLabel: "Conclave",
                variant: "Choose one eligible Tempest-rank mod or sigil when promoted. Only one reward can be claimed.",
                availabilityWindow: "One-time promotion reward",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_CONCLAVE_RANK3 }],
            availability: "unknown",
            evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Conclave", field: "Tempest offers and one-time promotion choice", confidence: "verified" }],
        };

        const result = reconcileMilestone4B([conclaveRoute, voxRoute, promotionControl], {
            recipeBytes: Buffer.from("{}"),
            syndicateBytes,
            allItemsBytes: Buffer.from("[]"),
            blueprintsDbText: "",
            protectedItems: new Set(),
        });

        expect(result.vendorReconciled).toBe(2);

        const outConclave = result.routes.find(r => r.id === conclaveRoute.id)!;
        expect(outConclave.costs).toEqual([{ currencyId: "currency:standing/conclave", amount: 50000 }]);
        expect(outConclave.prerequisitesDisposition).toBe("known");
        expect(outConclave.prerequisites).toEqual([
            { kind: "other", id: PR.HUB_RELAY },
            { kind: "syndicate-rank", id: PR.SYNDICATE_CONCLAVE_RANK5 },
        ]);
        expect(outConclave.availability).toBe("available");
        expect(classifyRouteAvailability(outConclave)).toBe("permanent");

        const outVox = result.routes.find(r => r.id === voxRoute.id)!;
        expect(outVox.costs).toEqual([{ currencyId: "currency:standing/vox-solaris", amount: 5000 }]);
        expect(outVox.prerequisitesDisposition).toBe("known");
        expect(outVox.prerequisites).toEqual([
            { kind: "quest", id: PR.VOX_SOLARIS },
            { kind: "other", id: PR.HUB_FORTUNA },
            { kind: "syndicate-rank", id: PR.SYNDICATE_VOX_SOLARIS_RANK3 },
        ]);
        expect(outVox.availability).toBe("available");
        expect(classifyRouteAvailability(outVox)).toBe("permanent");

        const outPromotion = result.routes.find(r => r.id === promotionControl.id)!;
        expect(outPromotion).toEqual(promotionControl);

        // Verify runtime access readers consume the restored rank gates from syndicate rank state.
        const conclaveRank4 = deriveCompletedMap({ [PR.HUB_RELAY]: true }, [{ id: SY.CONCLAVE, name: "Conclave", rank: 4, standing: 0, pledged: false }]);
        const conclaveRank5 = deriveCompletedMap({ [PR.HUB_RELAY]: true }, [{ id: SY.CONCLAVE, name: "Conclave", rank: 5, standing: 0, pledged: false }]);
        expect(evaluateRoutePlayerAccess(outConclave, { hasAccountData: true, completedPrereqs: conclaveRank4, masteryRank: 10 }).status).not.toBe("accessible");
        expect(evaluateRoutePlayerAccess(outConclave, { hasAccountData: true, completedPrereqs: conclaveRank5, masteryRank: 10 }).status).toBe("accessible");

        const voxRank2 = deriveCompletedMap({ [PR.VOX_SOLARIS]: true, [PR.HUB_FORTUNA]: true }, [{ id: SY.VOX_SOLARIS, name: "Vox Solaris", rank: 2, standing: 0, pledged: false }]);
        const voxRank3 = deriveCompletedMap({ [PR.VOX_SOLARIS]: true, [PR.HUB_FORTUNA]: true }, [{ id: SY.VOX_SOLARIS, name: "Vox Solaris", rank: 3, standing: 0, pledged: false }]);
        expect(evaluateRoutePlayerAccess(outVox, { hasAccountData: true, completedPrereqs: voxRank2, masteryRank: 10 }).status).not.toBe("accessible");
        expect(evaluateRoutePlayerAccess(outVox, { hasAccountData: true, completedPrereqs: voxRank3, masteryRank: 10 }).status).toBe("accessible");
    });
});
