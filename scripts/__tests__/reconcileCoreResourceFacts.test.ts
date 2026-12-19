import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditCoreResourceFacts, reconcileCoreResourceFacts } from "../lib/reconcileCoreResourceFacts";
import type { OfficialRow } from "../lib/officialDropTables";

const nodes = [
    { uniqueName: "SolNode98", name: "Desdemona", systemName: "Uranus" },
];
const official: OfficialRow[] = [
    { section: "Missions", sourceId: "data:node/uranus/desdemona-caches", label: "250X Oxium", chance: 0.1549, rotation: "C", gameMode: "Caches", isEvent: false },
    { section: "Missions", sourceId: "data:node/uranus/prospero-caches", label: "250X Oxium", chance: 0.1549, rotation: "C", gameMode: "Caches", isEvent: true },
    { section: "Missions", sourceId: "data:node/kuva-fortress/tamu", label: "100X Kuva", chance: 1, rotation: "A", gameMode: "Disruption", isEvent: false },
    { section: "Missions", sourceId: "data:node/kuva-fortress/tamu", label: "200X Kuva", chance: 1, rotation: "B", gameMode: "Disruption", isEvent: false },
    { section: "Missions", sourceId: "data:node/kuva-fortress/tamu", label: "350X Kuva", chance: 0.95, rotation: "C", gameMode: "Disruption", isEvent: false },
];

const baseEvidence = { source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: "Missions", confidence: "verified" as const };
const mkRoute = (overrides: Partial<AcquisitionRoute>): AcquisitionRoute => ({
    id: "route:test",
    rewardItemId: "items:/Lotus/Types/Items/MiscItems/OxiumAlloy",
    rewardAlias: { value: "Oxium", scope: "exact-source", sourceDataset: "test", rationale: "test", evidence: baseEvidence },
    sourceId: "data:node/uranus/desdemona-caches",
    sourceKind: "mission",
    context: { nodeId: "data:node/uranus/desdemona-caches", rotation: "C", gameMode: "Caches", isEvent: false },
    quantityMin: 250,
    quantityMax: 250,
    chance: { kind: "known", value: 0.1549, semantics: "table-slot" },
    inputDisposition: "unknown",
    inputs: [],
    costsDisposition: "unknown",
    costs: [],
    prerequisitesDisposition: "unknown",
    prerequisites: [],
    availability: "unknown",
    evidence: [baseEvidence],
    ...overrides,
});

describe("reconcileCoreResourceFacts", () => {
    it("reconciles Oxium caches, Cryotic Conclave, and Kuva Tamu deterministically", () => {
        const routes: AcquisitionRoute[] = [
            mkRoute({ id: "oxium:desdemona" }),
            mkRoute({ id: "oxium:prospero", sourceId: "data:node/uranus/prospero-caches", context: { nodeId: "data:node/uranus/prospero-caches", rotation: "C", gameMode: "Caches", isEvent: true } }),
            mkRoute({
                id: "cryotic:conclave",
                rewardItemId: "items:/Lotus/Types/Items/MiscItems/Cryotic",
                sourceId: "data:conclave",
                context: { gameMode: "Conclave", rotation: "B", tableId: "conclave/match-rewards" },
                quantityMin: 600,
                quantityMax: 600,
                chance: { kind: "known", value: 0.1265, semantics: "table-slot" },
                evidence: [baseEvidence, { source: "official", dataset: "Warframe Support: PvP and Duelling", confidence: "verified" }],
            }),
            mkRoute({
                id: "kuva:tamu:a",
                rewardItemId: "items:/Lotus/Types/Items/MiscItems/Kuva",
                sourceId: "data:node/kuva-fortress/tamu",
                context: { nodeId: "data:node/kuva-fortress/tamu", rotation: "A", gameMode: "Disruption", isEvent: false },
                quantityMin: 100,
                quantityMax: 100,
                chance: { kind: "known", value: 1, semantics: "table-slot" },
            }),
        ];

        const once = reconcileCoreResourceFacts(routes, official, "sha-test", nodes);
        const twice = reconcileCoreResourceFacts(once, official, "sha-test", nodes);
        expect(twice).toEqual(once);

        const desdemona = once.find(r => r.id === "oxium:desdemona")!;
        expect(classifyRouteAvailability(desdemona)).toBe("permanent");
        expect(desdemona.prerequisites).toEqual([{ kind: "node", id: "junction_saturn_uranus" }]);

        const prospero = once.find(r => r.id === "oxium:prospero")!;
        expect(prospero.availability).toBe("unknown");
        expect(prospero.prerequisitesDisposition).toBe("unknown");

        const cryotic = once.find(r => r.id === "cryotic:conclave")!;
        expect(classifyRouteAvailability(cryotic)).toBe("permanent");

        const kuva = once.find(r => r.id === "kuva:tamu:a")!;
        expect(classifyRouteAvailability(kuva)).toBe("permanent");
        expect(kuva.prerequisites.map(p => p.id)).toEqual(["junction_eris_kuva_fortress", "quest_the_war_within"]);

        expect(() => auditCoreResourceFacts(once, official, "sha-test", nodes)).not.toThrow();
    });
});
