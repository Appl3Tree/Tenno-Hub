import { describe, expect, it } from "vitest";
import { FACTION_INITIATIONS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { normalizeSyndicatePatch, upsertSyndicateIntoList } from "../../src/store/syndicateSlice";
import routeAccess from "../../src/data/_generated/farming-route-access.v2.auto.json";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../../src/domain/items/compactFarmingRouteAccess";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import { evaluateFarmingRouteAccess } from "../../src/domain/logic/sourcePrerequisiteAccess";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditInitialFactionSigils, reconcileInitialFactionSigils } from "../lib/reconcileInitialFactionSigils";

const stems = ["SteelMeridian", "ArbitersOfHexis", "CephalonSuda", "PerrinSequence", "RedVeil", "NewLoka"];
const labels = ["Steel Meridian Sigil", "Arbiter Of Hexis Sigil", "Cephalon Suda Sigil", "Perrin Sequence Sigil", "Red Veil Sigil", "New Loka Sigil"];
const resources = ["Salvage", "AlloyPlate", "Circuits", "PolymerBundle", "Ferrite"];
const items = [...FACTION_INITIATIONS.map((f, i) => ({
    uniqueName: "/Lotus/Upgrades/Skins/Sigils/SyndicateSigil" + stems[i] + "A",
    name: f.name + " Sigil",
})), ...resources.map(name => ({ uniqueName: "/Lotus/Types/Items/MiscItems/" + name, name }))];
const data = { syndicates: Object.fromEntries(FACTION_INITIATIONS.map((f, i) => [f.name,
    [{ _id: String(i), item: labels[i]!, place: f.name + ", Rank 1", standing: 1000, chance: 100 }]])) };

describe("initial faction Sigils", () => {
    it("separates the first grant and the subsequent purchase", () => {
        const { routes } = reconcileInitialFactionSigils([], data, items, new Set(), "drops", "items");
        expect(routes).toHaveLength(12);
        const grant = routes.find(r => r.id === "route:first-faction-sigil/steel-meridian")!;
        const purchase = routes.find(r => r.id === "route:initial-faction-sigil/steel-meridian")!;
        expect(grant).toMatchObject({ inputs: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Salvage", count: 1000 }],
            costs: [{ currencyId: "currency:credits", amount: 10000 }],
            prerequisites: [{ kind: "other", id: "syndicate_steel_meridian_first_initiation" }] });
        expect(purchase).toMatchObject({ costs: [{ currencyId: "currency:standing/steel-meridian", amount: 1000 }],
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_steel_meridian_initiated" }] });
        expect(classifyRouteAvailability(grant)).toBe("permanent");
        expect(classifyRouteAvailability(purchase)).toBe("permanent");
        expect(() => auditInitialFactionSigils(routes, data, items, "drops", "items")).not.toThrow();
        expect(() => auditInitialFactionSigils(routes, data, items, "changed", "items")).toThrow();
    });
    it("keeps unrecorded rank zero unknown and distinguishes initiation from current pledge", () => {
        const faction = FACTION_INITIATIONS[0]!;
        const base = { id: faction.syndicateId, name: faction.name, rank: 0, standing: 0 };
        const derive = (state: typeof base & { initiated?: boolean; pledged?: boolean }) => deriveCompletedMap({}, [state]);
        expect(derive(base)[faction.initiationId]).toBeUndefined();
        expect(derive({ ...base, initiated: false })[faction.firstInitiationId]).toBe(true);
        expect(derive({ ...base, initiated: true })[faction.initiationId]).toBe(true);
        expect(derive({ ...base, initiated: true })[faction.firstInitiationId]).toBe(false);
        expect(derive({ ...base, rank: 2 })[faction.initiationId]).toBe(true);
        expect(derive({ ...base, rank: -1, initiated: false })[faction.firstInitiationId]).toBe(false);
    });
    it("uses distinct registered sources and gates in the production access index", () => {
        const faction = FACTION_INITIATIONS[0]!;
        const itemId = "items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridianA";
        const tracked = new Set(["hub_relay", faction.initiationId, faction.firstInitiationId]);
        const access = routeAccess as unknown as CompactFarmingRouteAccess;
        for (const [source, gate] of [
            ["data:vendor/syndicate/steel-meridian", faction.initiationId],
            ["data:syndicate/first-initiation/steel-meridian", faction.firstInitiationId],
        ]) {
            const rows = getCompactFarmingRouteAccess(access, itemId, source);
            const registered = SOURCE_INDEX[source as keyof typeof SOURCE_INDEX];
            expect(registered).toBeDefined();
            expect(rows).toHaveLength(1);
            expect(rows[0]?.prerequisites.map(p => p.id)).toContain(gate);
            expect(evaluateFarmingRouteAccess(registered?.prereqIds ?? [], rows, { hub_relay: true, [gate!]: false }, tracked).state)
                .toBe("progression-locked");
            expect(evaluateFarmingRouteAccess(registered?.prereqIds ?? [], rows, { hub_relay: true, [gate!]: true }, tracked).state)
                .toBe("available");
        }
    });
    it("persists and clears the optional initiation record", () => {
        const list: import("../../src/domain/types").SyndicateState[] = [];
        upsertSyndicateIntoList(list, normalizeSyndicatePatch({ id: "test", initiated: false }));
        expect(list[0]?.initiated).toBe(false);
        upsertSyndicateIntoList(list, normalizeSyndicatePatch({ id: "test", initiated: null }));
        expect(list[0]?.initiated).toBeNull();
        upsertSyndicateIntoList(list, { id: "test", rank: 1 });
        upsertSyndicateIntoList(list, { id: "test", rank: 0 });
        expect(list[0]?.initiated).toBe(true);
    });
});
