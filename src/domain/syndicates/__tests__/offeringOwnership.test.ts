import { afterEach, describe, expect, it, vi } from "vitest";
import type { Inventory } from "../../types";
import { getOfferingOwnership, readLegacyVendorEvidence } from "../offeringOwnership";
import { SYNDICATE_VENDOR_CATALOG } from "../../catalog/syndicates/syndicateVendorCatalog";
import { FULL_CATALOG } from "../../catalog/loadFullCatalog";
import { exactAlecaFrameCatalogMatch } from "../../../utils/alecaFrameCatalogMatch";
import { parseAlecaFrameInventory } from "../../../utils/alecaFrameImport";
import { reconcileAlecaFrameInventory } from "../../../utils/alecaFrameReconcile";
import { parseProfileImportText } from "../../../utils/profileImport";

const arcanePath = "/Lotus/Upgrades/CosmeticEnhancers/Offensive/HealthRegenOnAbilitySlash";
const arcaneId = "mods:" + arcanePath;
const modPath = "/Lotus/Upgrades/Mods/Necromech/NecromechEnergyToOvershieldsMod";
const inventory = (): Inventory => ({ credits: 0, platinum: 0, counts: {} });

afterEach(() => vi.unstubAllGlobals());

describe("inventory-derived vendor ownership", () => {
    it("tracks the Quills Mote Amp recipe independently of the crafted amp", async () => {
        const path = "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint";
        const output = "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon";
        const snapshot = await parseAlecaFrameInventory({ Recipes: [{ ItemType: path, ItemCount: 2 }] },
            exactAlecaFrameCatalogMatch, async () => { throw new Error("Unexpected Riven"); });
        const inv = reconcileAlecaFrameInventory(inventory(), snapshot, "merge");
        expect(getOfferingOwnership({ name: "Mote Amp Blueprint" }, "main", "syndicate_quills", inv))
            .toMatchObject({ catalogId: "items:" + path, status: "owned", quantity: 2 });
        expect(inv.counts["items:" + output]).toBeUndefined();
    });
    it("tracks the veiled companion Riven stack without counting personalized Rivens", async () => {
        const path = "/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod";
        const id = "rivens:" + path;
        const snapshot = await parseAlecaFrameInventory({ RawUpgrades: [{ ItemType: path, ItemCount: 2 }] },
            exactAlecaFrameCatalogMatch, async () => { throw new Error("Unexpected Riven"); });
        const inv = reconcileAlecaFrameInventory(inventory(), snapshot, "merge");
        const offering = { name: "Companion Weapon Riven Mod", repeatable: true };
        expect(getOfferingOwnership(offering, "main", "syndicate_cephalon_simaris", inv))
            .toMatchObject({ catalogId: id, status: "owned", quantity: 2, repeatable: true });
        expect(parseProfileImportText(JSON.stringify({ Results: [{ Mods: [{ ItemType: path, ItemCount: 3 }] }] })).modCounts)
            .toEqual({ [id]: 3 });
        delete inv.counts[id];
        expect(getOfferingOwnership(offering, "main", "syndicate_cephalon_simaris", inv).quantity).toBe(0);
    });
    it("shows a repeatable credit reward against the wallet without marking it collected", () => {
        const inv = { ...inventory(), credits: 12345 };
        expect(getOfferingOwnership({ name: "100,000 Credits" }, "loid", "syndicate_cavia", inv))
            .toMatchObject({ wallet: "credits", quantity: 12345, repeatable: true, status: "unknown" });
    });

    it("imports newly cataloged vendor components and keeps crafted blueprints distinct", async () => {
        const path = "/Lotus/Types/Recipes/Weapons/WeaponParts/ArchHookSwordGuard";
        const snapshot = await parseAlecaFrameInventory({
            Recipes: [{ ItemType: path, ItemCount: 2 }]
        }, exactAlecaFrameCatalogMatch, async () => { throw new Error("Unexpected Riven"); });
        const inv = reconcileAlecaFrameInventory(inventory(), snapshot, "merge");
        expect(getOfferingOwnership({ name: "Agkuza Guard" }, "main", "syndicate_steel_meridian", inv))
            .toMatchObject({ catalogId: "items:" + path, quantity: 2, status: "owned" });
    });

    it("requires a vendor identity and keeps Duviri blueprints separate from combat weapons", () => {
        const inv = inventory();
        const blueprint = "items:/Lotus/Types/Recipes/Weapons/DaxDuviriPolearmBlueprint";
        inv.counts["items:/Lotus/Weapons/Tenno/Melee/Polearms/DaxDuviriPolearm/DaxDuviriPolearmWeapon"] = 1;
        expect(getOfferingOwnership({ name: "Edun Blueprint" }, "main", "syndicate_cephalon_simaris", inv))
            .toMatchObject({ catalogId: blueprint, status: "missing", quantity: 0 });
        inv.counts[blueprint] = 2;
        expect(getOfferingOwnership({ name: "Edun Blueprint" }, "main", "syndicate_cephalon_simaris", inv))
            .toMatchObject({ catalogId: blueprint, status: "owned", quantity: 2 });
        expect(getOfferingOwnership({ name: "Corrosive Projection" }, "unknown", "unknown", inv).catalogId).toBeUndefined();
    });

    it("resolves reviewed trophies and Chroma components to their purchased identities", async () => {
        const cases = [
            ["syndicate_ostron", "main", "Boot Trophy Blueprint", "/Lotus/Types/Items/Fish/Eidolon/TrophyBlueprints/BothRareBootTrophyBlueprint"],
            ["syndicate_cephalon_simaris", "main", "Chroma Neuroptics Blueprint", "/Lotus/Types/Recipes/WarframeRecipes/ChromaHelmetComponent"],
        ] as const;
        const snapshot = await parseAlecaFrameInventory({
            Recipes: cases.map(([, , , path]) => ({ ItemType: path, ItemCount: 1 }))
        }, exactAlecaFrameCatalogMatch, async () => { throw new Error("Unexpected Riven"); });
        const inv = reconcileAlecaFrameInventory(inventory(), snapshot, "merge");
        for (const [syndicate, vendor, name, path] of cases)
            expect(getOfferingOwnership({ name }, vendor, syndicate, inv))
                .toMatchObject({ catalogId: "items:" + path, status: "owned", quantity: 1 });
    });

    it("tracks repeatable named relics without counting refined copies as intact", () => {
        const syndicate = SYNDICATE_VENDOR_CATALOG.find(entry => entry.name === "Cleaving Glaive")!;
        const vendor = syndicate.vendors!.find(entry => entry.name === "Catulast")!;
        const offering = vendor.offerings.find(entry => entry.name === "Axi A27 Relic")!;
        const inv = inventory();
        const intact = "items:/Lotus/Types/Game/Projections/T4VoidProjectionAkjagaraPrimeABronze";
        const radiant = "items:/Lotus/Types/Game/Projections/T4VoidProjectionAkjagaraPrimeAPlatinum";
        inv.counts[radiant] = 3;
        expect(getOfferingOwnership(offering, vendor.id, syndicate.id, inv))
            .toMatchObject({ catalogId: intact, repeatable: true, status: "missing", quantity: 0 });
        inv.counts[intact] = 2;
        expect(getOfferingOwnership(offering, vendor.id, syndicate.id, inv))
            .toMatchObject({ catalogId: intact, repeatable: true, status: "owned", quantity: 2 });
    });

    it("imports component and cosmetic blueprints by their recipe paths", async () => {
        const cases = [
            ["syndicate_fornax_alliance", "takkatamma", "Brysko Chassis Blueprint", "/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoChassisComponent"],
            ["syndicate_nightwave", "main", "Atlas Shikoro Helmet Blueprint", "/Lotus/Types/Recipes/Helmets/BrawlerAltTwoHelmetBlueprint"],
            ["syndicate_operational_supply", "main", "Ghoulsaw Blade Blueprint", "/Lotus/Types/Recipes/Weapons/WeaponParts/GrnGhoulSawBladeBlueprint"],
        ] as const;
        const snapshot = await parseAlecaFrameInventory({
            Recipes: cases.map(([, , , path]) => ({ ItemType: path, ItemCount: 2 })),
        }, exactAlecaFrameCatalogMatch, async () => { throw new Error("Unexpected Riven"); });
        const inv = reconcileAlecaFrameInventory(inventory(), snapshot, "merge");
        for (const [syndicateId, vendorId, name, path] of cases) {
            expect(getOfferingOwnership({ name }, vendorId, syndicateId, inv))
                .toMatchObject({ catalogId: "items:" + path, status: "owned", quantity: 2 });
        }
    });

    it("keeps vendor blueprints separate from their crafted outputs", async () => {
        const blueprint = "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMonkBodyBlueprint";
        const crafted = "/Lotus/Upgrades/Skins/Operator/Armour/Monk/MonkArmourBody";
        const snapshot = await parseAlecaFrameInventory({
            Recipes: [{ ItemType: blueprint, ItemCount: 2 }],
        }, exactAlecaFrameCatalogMatch, async () => { throw new Error("Unexpected Riven"); });
        const inv = reconcileAlecaFrameInventory(inventory(), snapshot, "merge");
        const syndicate = SYNDICATE_VENDOR_CATALOG.find(entry => entry.name === "The Quills")!;
        const vendors = syndicate.vendors?.length ? syndicate.vendors : [{ id: "main", offerings: syndicate.offerings ?? [] }];
        const matches = vendors.flatMap(vendor => vendor.offerings
            .filter(offering => offering.name === "Ceno Cuirass Blueprint")
            .map(offering => getOfferingOwnership(offering, vendor.id, syndicate.id, inv)));
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({ catalogId: "items:" + blueprint, status: "owned", quantity: 2 });
        expect(inv.counts["items:" + crafted]).toBeUndefined();
    });

    it("shows inventory quantities for repeatable vendor purchases", () => {
        const inv = inventory();
        const id = "items:/Lotus/Types/Restoratives/Consumable/LibraryScanner";
        inv.counts[id] = 7;
        const syndicate = SYNDICATE_VENDOR_CATALOG.find(entry => entry.name === "Cephalon Simaris")!;
        const offering = syndicate.offerings!.find(entry => entry.name === "Synthesis Scanner x 25")!;
        expect(getOfferingOwnership(offering, "main", syndicate.id, inv))
            .toMatchObject({ catalogId: id, quantity: 7, status: "owned", repeatable: true });
    });

    it("imports exported syndicate decorations and skins into shared inventory", async () => {
        const decoration = "/Lotus/Types/Items/ShipDecos/ArbitersHexisSyndicateOrnament";
        const tauDecoration = "/Lotus/Types/Items/ShipDecos/TauFornax/PlayingCardAceBloom";
        const skin = "/Lotus/Upgrades/Skins/PvP/Melee/PvPAckBrunt";
        for (const path of [decoration, tauDecoration, skin]) expect(FULL_CATALOG.inventoryItemIds).toContain("items:" + path);
        const snapshot = await parseAlecaFrameInventory({
            ShipDecorations: [{ ItemType: decoration, ItemCount: 2 }, { ItemType: tauDecoration, ItemCount: 1 }],
            WeaponSkins: [{ ItemType: skin, ItemId: "synthetic-skin" }],
        }, exactAlecaFrameCatalogMatch, async () => { throw new Error("Unexpected Riven"); });
        const inv = reconcileAlecaFrameInventory(inventory(), snapshot, "merge");
        expect(getOfferingOwnership({ name: "Medallion Sculpture" }, "main", "syndicate_arbiters_of_hexis", inv))
            .toMatchObject({ catalogId: "items:" + decoration, status: "owned", quantity: 2 });
        expect(getOfferingOwnership({ name: "Ack & Brunt Conclave Skin" }, "main", "syndicate_conclave", inv))
            .toMatchObject({ catalogId: "items:" + skin, status: "owned", quantity: 1 });
        expect(getOfferingOwnership({ name: "Ace Of Blooms Decoration" }, "helamek", "syndicate_fornax_alliance", inv))
            .toMatchObject({ catalogId: "items:" + tauDecoration, status: "owned", quantity: 1 });
    });
    it("resolves Hex songs and the Simaris mod to their exported identities", () => {
        const expected = new Map([
            ["Crash Course", "items:/Lotus/Types/Items/SongItems/CrashCourseSongItem"],
            ["Party Of Your Lifetime", "items:/Lotus/Types/Items/SongItems/OnlynePartyOfYourLifetimeSongItem"],
            ["Health Conversion", "mods:/Lotus/Upgrades/Mods/Warframe/HealthPickupGivesArmourMod"]
        ]);
        let matched = 0;
        for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
            const vendors = syndicate.vendors?.length ? syndicate.vendors : [{ id: "main", offerings: syndicate.offerings ?? [] }];
            for (const vendor of vendors) for (const offering of vendor.offerings) {
                const id = expected.get(offering.name);
                if (!id || !["The Hex", "Cephalon Simaris"].includes(syndicate.name)) continue;
                const inv = inventory();
                inv.counts[id] = 2;
                expect(getOfferingOwnership(offering, vendor.id, syndicate.id, inv))
                    .toMatchObject({ catalogId: id, status: "owned", quantity: 2 });
                matched++;
            }
        }
        expect(matched).toBe(3);
    });
    it("uses the syndicate 10x restore blueprint instead of the Dojo 100x blueprint", () => {
        const suffixes: Record<string, string> = { Ammo: "Ammo", Energy: "Energy", Health: "Heal", Shield: "Shield" };
        let matches = 0;
        for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
            const vendors = syndicate.vendors?.length ? syndicate.vendors : [{ id: "main", offerings: syndicate.offerings ?? [] }];
            for (const vendor of vendors) for (const offering of vendor.offerings) {
                const match = /^Squad (Ammo|Energy|Health|Shield) Restore \(Large\) Blueprint$/.exec(offering.name);
                if (!match) continue;
                const ownership = getOfferingOwnership(offering, vendor.id, syndicate.id, inventory());
                expect(ownership.catalogId).toContain(`/SyndicateTeam${suffixes[match[1]]}TenPackBlueprint`);
                matches++;
            }
        }
        expect(matches).toBe(6);
    });
    it("excludes explicit currency and consumable bundles from collection totals", () => {
        for (const name of ["100,000 Credits", "10 Aya bundle", "5x Roller Specter", "Vosfor Cache (200)"]) {
            expect(getOfferingOwnership({ name }, "a", "one", inventory()).repeatable).toBe(true);
        }
        expect(getOfferingOwnership({ name: "Handful Of Bits Decoration" }, "a", "one", inventory()).repeatable).toBe(false);
    });
    it("shares an identity across vendors and reacts to quantity changes", () => {
        const inv = inventory();
        const offering = { name: "Arcane Excision", catalogId: arcaneId };
        expect(getOfferingOwnership(offering, "a", "one", inv)).toMatchObject({ status: "missing", quantity: 0 });
        inv.counts[arcaneId] = 2;
        expect(getOfferingOwnership(offering, "a", "one", inv).status).toBe("owned");
        expect(getOfferingOwnership(offering, "b", "two", inv).quantity).toBe(2);
        inv.counts[arcaneId] = 0;
        expect(getOfferingOwnership(offering, "b", "two", inv).status).toBe("missing");
    });
    it("distinguishes ranked arcanes from unranked copies", () => {
        const inv = inventory();
        inv.counts[arcaneId] = 3;
        inv.arcaneRankCounts = { [arcanePath]: { "0": 2, "1": 1 } };
        const offering = { name: "Arcane Excision", catalogId: arcaneId, collectionRank: 2 };
        expect(getOfferingOwnership(offering, "a", "one", inv)).toMatchObject({
            status: "missing", rankProgress: { highestKnown: 1, unknownCopies: 0 }
        });
        inv.arcaneUnknownRankCounts = { [arcanePath]: 1 };
        expect(getOfferingOwnership(offering, "a", "one", inv).status).toBe("unknown");
        inv.arcaneRankCounts[arcanePath]["2"] = 1;
        expect(getOfferingOwnership(offering, "a", "one", inv).status).toBe("owned");
    });
    it("uses the mod rank distribution for a rank-specific goal", () => {
        const inv = inventory();
        const id = "mods:" + modPath;
        inv.counts[id] = 5;
        inv.modRankCounts = { [modPath]: { "0": 4, "3": 1 } };
        expect(getOfferingOwnership({ name: "Necramech Augur", catalogId: id, collectionRank: 5 },
            "a", "one", inv)).toMatchObject({ status: "missing", rankProgress: { highestKnown: 3 } });
        expect(getOfferingOwnership({ name: "Necramech Augur", catalogId: id, collectionRank: 3 },
            "a", "one", inv).status).toBe("owned");
    });
    it("keeps unresolved manual evidence separate from inventory", () => {
        const inv = inventory();
        const offering = { name: "Unresolved synthetic offering" };
        const key = "one::a::" + offering.name;
        expect(getOfferingOwnership(offering, "a", "one", inv, { [key]: true }).status).toBe("unknown");
        expect(getOfferingOwnership(offering, "a", "one", inv, { ["manual::" + key]: true }))
            .toMatchObject({ status: "owned", manual: true });
        expect(inv.counts).toEqual({});
    });
    it("migrates legacy checks as historical evidence only", () => {
        vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ "a::Example": true, "a::Other": false }) });
        expect(readLegacyVendorEvidence(["one"])).toEqual({ "one::a::Example": true });
    });
});
