import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FACTION_INITIATIONS, FACTION_SIGIL_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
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
    it("keeps the initiation sacrifice separate from the Standing purchase", () => {
        const { routes } = reconcileInitialFactionSigils([], data, items, new Set(), "drops", "items");
        expect(routes).toHaveLength(12);
        const grant = routes.find(r => r.id === "route:first-faction-sigil/steel-meridian")!;
        const purchase = routes.find(r => r.id === "route:initial-faction-sigil/steel-meridian")!;
        expect(grant).toMatchObject({ inputs: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Salvage", count: 1000 }],
            costs: [{ currencyId: "currency:credits", amount: 10000 }],
            prerequisites: [{ kind: "other", id: "syndicate_steel_meridian_first_initiation" }] });
        expect(purchase).toMatchObject({ costs: [{ currencyId: "currency:standing/steel-meridian", amount: 1000 }], inputs: [] });
        expect(classifyRouteAvailability(grant)).toBe("permanent");
        expect(classifyRouteAvailability(purchase)).toBe("permanent");
    });
    it("publishes the exact Rank 1 offers and preserves the corroborated first grants", () => {
        const { acquisitionRoutes: routes }: { acquisitionRoutes: AcquisitionRoute[] } =
            JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"));
        const parse = (file: string) => JSON.parse(readFileSync(file, "utf8"));
        const dropDir = "external/warframe-drop-data/raw/";
        const itemDir = "external/warframe-items/raw/";
        const pinnedDrops = parse(dropDir + "syndicates.json");
        const pinnedItems = parse(itemDir + "All.json");
        const dropCommit = parse(dropDir + ".last-sync.json").sourceCommitSha;
        const itemCommit = parse(itemDir + ".last-sync.json").sourceCommitSha;
        auditInitialFactionSigils(routes, pinnedDrops, pinnedItems, dropCommit, itemCommit);
        expect(() => auditInitialFactionSigils(routes, pinnedDrops, pinnedItems, "changed", itemCommit)).toThrow();
        const wrongSyndicate = routes.map(r => r.id === "route:initial-faction-sigil/steel-meridian"
            ? { ...r, prerequisites: r.prerequisites.map(p => p.kind === "syndicate-rank"
                ? { ...p, id: "syndicate_red_veil" } : p) } : r);
        expect(() => auditInitialFactionSigils(wrongSyndicate, pinnedDrops, pinnedItems, dropCommit, itemCommit))
            .toThrow("Invalid initial faction Sigil route: route:initial-faction-sigil/steel-meridian");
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
    for (const [index, faction] of FACTION_INITIATIONS.entries()) {
        it(`unlocks ${faction.name}'s first grant and Rank 1 purchase at distinct progression stages`, () => {
            const access = routeAccess as unknown as CompactFarmingRouteAccess;
            const itemId = "items:" + items[index]!.uniqueName;
            const purchaseSource = `data:vendor/syndicate/${faction.slug}`;
            const grantSource = `data:syndicate/first-initiation/${faction.slug}`;
            const purchase = getCompactFarmingRouteAccess(access, itemId, purchaseSource);
            const grant = getCompactFarmingRouteAccess(access, itemId, grantSource);
            const rankOne = FACTION_SIGIL_RANKS.find(f => f.syndicateId === faction.syndicateId && f.rank === 1)!.rankId;
            const tracked = new Set([PR.HUB_RELAY, rankOne, faction.firstInitiationId]);
            expect(purchase).toMatchObject([{ prerequisites: expect.arrayContaining([
                { kind: "other", id: PR.HUB_RELAY }, { kind: "syndicate-rank", id: faction.syndicateId, minimum: 1 },
            ]) }]);
            expect(grant).toMatchObject([{ prerequisites: [{ kind: "syndicate-rank", id: faction.firstInitiationId }] }]);

            const stateAt = (source: string, rows: typeof purchase, rank: number, initiated?: boolean, relay = true) => {
                const registered = SOURCE_INDEX[source as keyof typeof SOURCE_INDEX];
                expect(registered).toBeDefined();
                const completed = deriveCompletedMap({ [PR.HUB_RELAY]: relay }, [{ id: faction.syndicateId, name: faction.name, rank, initiated }]);
                return evaluateFarmingRouteAccess(registered?.prereqIds ?? [], rows, completed, tracked);
            };
            expect(stateAt(grantSource, grant, 0, false).state).toBe("available");
            expect(stateAt(grantSource, grant, 0)).toMatchObject({ state: "unknown", unconfirmed: [faction.firstInitiationId] });
            expect(stateAt(grantSource, grant, 0, true)).toMatchObject({ state: "progression-locked", missing: [faction.firstInitiationId] });
            expect(stateAt(purchaseSource, purchase, 0, true)).toMatchObject({ state: "progression-locked", missing: [rankOne] });
            expect(stateAt(purchaseSource, purchase, 1, true, false)).toMatchObject({ state: "progression-locked", missing: [PR.HUB_RELAY] });
            expect(stateAt(purchaseSource, purchase, 1, true).state).toBe("available");
        });
    }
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
