import { describe, expect, it } from "vitest";
import identities from "../../src/data/_generated/syndicate-offering-identities.auto.json";
import { FULL_CATALOG, type CatalogId } from "../../src/domain/catalog/loadFullCatalog";

describe("account vendor metadata integrity", () => {
    it("keeps reviewed vendor identities in the production catalog", () => {
        const entries = Object.entries(identities);
        expect(entries.length).toBeGreaterThan(0);
        for (const [key, id] of entries) expect(FULL_CATALOG.recordsById[id as CatalogId], key).toBeDefined();
    });
    it("retains identities for the reviewed Tau parts and Nightwave helmets", () => {
        expect(identities["syndicate_fornax_alliance::vyathan::Dabormu Blade Blueprint"])
            .toBe("items:/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntTonfaBladeBlueprint");
        expect(identities["syndicate_nightwave::main::Ash Scorpion Helmet Blueprint"])
            .toBe("items:/Lotus/Types/Recipes/Helmets/StatlessAshAltHelmetBlueprint");
        expect(identities["syndicate_cephalon_suda::main::Resonating Quake (Banshee)"])
            .toBe("mods:/Lotus/Powersuits/Banshee/EarthQuakeAugmentCard");
    });
});
