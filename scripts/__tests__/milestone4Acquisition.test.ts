import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { buildMilestone4AcquisitionRoutes } from "../lib/milestone4AcquisitionRoutes";
import { reconcileMilestone4B } from "../lib/reconcileMilestone4B";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

describe("Milestone 4A acquisition routes", () => {
    it("covers Sisters of Parvos Hounds, Railjack resources, Forma variants, and leaves Trembera Essence inaccessible", () => {
        const routes = buildMilestone4AcquisitionRoutes(FULL_CATALOG.recordsById, []);
        const byItem = new Map<string, AcquisitionRoute[]>();
        for (const route of routes) {
            const list = byItem.get(route.rewardItemId) ?? [];
            list.push(route);
            byItem.set(route.rewardItemId, list);
        }

        const bhaira = byItem.get("items:/Lotus/Types/Recipes/ZanukaPetParts/ZanukaPetPartHeadABlueprint") ?? [];
        expect(bhaira.some(r => r.sourceId === "data:lich/tenet" && r.availability === "available" && r.quantityMin === 1)).toBe(true);

        const copernics = byItem.get("items:/Lotus/Types/Items/RailjackMiscItems/CopernicsRailjackItem") ?? [];
        expect(copernics.some(r => r.sourceKind === "mission" && r.sourceId === "data:railjack/proxima" && r.availability === "available")).toBe(true);

        const umbra = byItem.get("items:/Lotus/Types/Recipes/Components/UmbraFormaBlueprint") ?? [];
        expect(umbra.some(r => r.sourceId === "data:vendor/steel-path/teshin" && r.costs[0]?.amount === 150 && Boolean(r.context.availabilityWindow))).toBe(true);

        const stance = byItem.get("items:/Lotus/Types/Recipes/Components/FormaStanceBlueprint") ?? [];
        expect(stance.some(r => r.sourceId === "data:vendor/steel-path/teshin" && r.costs[0]?.amount === 10 && r.availability === "available")).toBe(true);

        const voidOffering = byItem.get("items:/Lotus/Types/StoreItems/Consumables/Restoratives/CreditChipLargeBlueprint") ?? [];
        expect(voidOffering.some(r => classifyRouteAvailability(r) === "retired")).toBe(true);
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
});
