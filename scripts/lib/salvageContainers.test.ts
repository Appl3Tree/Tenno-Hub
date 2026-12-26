import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { buildSalvageContainerRoutes, reconcileRailjackStorageContainerRoutes } from "./salvageContainers";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { SALVAGE_ID } from "../lib/salvageRoutes";

const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
const build = () => buildSalvageContainerRoutes(official.rows, official.sha256, { [SALVAGE_ID]: {} }, SOURCE_INDEX_BASE);

it("corrects the paired Reinforced Grineer projections without combining their odds or stack sizes", () => {
    const sourceId = "data:resourcebyavatar/reinforced-grineer-storage-container";
    const tableId = "resourceByAvatar/Reinforced Grineer Storage Container/3905fc0b402d70c887ba998faf590d77";
    const source: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified",
        field: "Resource Drop Chance: 400.00% (multi-roll Empyrean container)" };
    const bases: AcquisitionRoute[] = [
        ["CubicsRailjackItem", "Cubic Diodes"], ["CarbidesRailjackItem", "Carbides"],
    ].map(([item, label]) => ({ id: `route:${item}`, sourceId, sourceKind: "enemy",
        rewardItemId: `items:/Lotus/Types/Items/RailjackMiscItems/${item}`, context: { enemyId: sourceId, tableId },
        rewardAlias: { value: label!, scope: "exact-source", sourceDataset: source.dataset, rationale: "Fixture", evidence: source },
        quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "Invalid multiplied odds" }, availability: "unknown",
        inputDisposition: "none", costsDisposition: "none", prerequisitesDisposition: "unknown", inputs: [], costs: [], prerequisites: [], evidence: [source] }));
    const corpus = loadOnlineAcquisitionCorpus();
    const [corpusRoute, grineerRoute] = reconcileRailjackStorageContainerRoutes(bases, corpus);
    expect(corpusRoute).toMatchObject({ id: bases[0]!.id, availability: "available", quantityMin: null, quantityMax: null,
        chance: { kind: "unknown" }, context: { variant: "Reinforced Grineer Storage Container", stageLabel: "4 resource rolls · 75.88% chance for this slot per roll" } });
    expect(grineerRoute).toMatchObject({ id: bases[1]!.id, context: { variant: "Reinforced Grineer Storage Container (2)" } });
    expect(corpusRoute?.context.tableId).not.toBe(grineerRoute?.context.tableId);
    expect(grineerRoute?.evidence).toContainEqual(expect.objectContaining({ source: "official", locator: "Resource Drops by Source :: Reinforced Grineer Storage Container :: row[0]",
        field: "Reinforced Grineer Storage Container | Resource Drop Chance: 400.00% | Carbides — Very Common (75.88%)" }));
    const forged = { ...bases[0]!, rewardAlias: { ...bases[0]!.rewardAlias, value: "Carbides" } };
    expect(() => reconcileRailjackStorageContainerRoutes([forged], corpus)).toThrow("Unexpected legacy Railjack container");
});

describe("Salvage container opportunities", () => {
    it("keeps container variants and regional access separate from mission rewards", () => {
        const routes = build();
        expect(routes.map(r => r.sourceId)).toEqual([
            "data:resourcebyavatar/dusty-storage-container", "data:resourcebyavatar/dusty-storage-crate",
            "data:resourcebyavatar/polished-storage-container", "data:resourcebyavatar/polished-storage-crate",
        ]);
        expect(routes.every(r => r.sourceKind === "enemy" && !r.context.nodeId && r.availability === "available"
            && r.quantityMin === 75 && r.quantityMax === 150)).toBe(true);
        expect(routes.find(r => r.context.locationLabel === "Kuva Fortress")?.prerequisites.length).toBeGreaterThan(0);
    });
    it.each([
        ["dusty-storage-container", "Mars", .7744, .7588],
        ["dusty-storage-crate", "Mars", .7588, .7588],
        ["polished-storage-container", "Kuva Fortress", .7744, .7588],
        ["polished-storage-crate", "Kuva Fortress", .7588, .7588],
    ] as const)("keeps the DE outer roll and compounds the two inner slots for %s", (container, locationLabel, tableSlot, regionalSlot) => {
        const route = build().find(r => r.sourceId === `data:resourcebyavatar/${container}`)!;
        expect(route).toMatchObject({ context: { locationLabel }, quantityMin: 75, quantityMax: 150,
            chance: { kind: "conditional", semantics: "table-slot",
                trigger: { kind: "known", value: .25, semantics: "independent-roll" } } });
        if (route.chance.kind !== "conditional" || route.chance.trigger.kind !== "known") throw new Error("Expected a measured roll");
        expect(route.chance.value).toBeCloseTo(tableSlot * regionalSlot, 12);
        expect(route.chance.value * route.chance.trigger.value).toBeCloseTo(.25 * tableSlot * regionalSlot, 12);
    });
    it("rejects competing published slots for the same named Salvage container", () => {
        const source = (official.rows as OfficialRow[]).find(row => row.sourceId === "data:resourcebyavatar/dusty-storage-container" && row.label === "Region Resource")!;
        expect(() => buildSalvageContainerRoutes([...official.rows, { ...source, chance: 0.5 }],
            official.sha256, { [SALVAGE_ID]: {} }, SOURCE_INDEX_BASE)).toThrow("Review Salvage container source");
    });
    it("rejects a changed official trigger", () => {
        const rows = official.rows.map((r: {sourceId: string; label: string; trigger?: number}) =>
            r.sourceId === "data:resourcebyavatar/dusty-storage-container" && r.label === "Region Resource"
                ? { ...r, trigger: 0.5 } : r);
        expect(() => buildSalvageContainerRoutes(rows, official.sha256, { [SALVAGE_ID]: {} }, SOURCE_INDEX_BASE))
            .toThrow("Review Salvage container source");
    });
    it("classifies reconciled Railjack container payouts as permanent only with intact pinned proof", () => {
        const sourceId = "data:resourcebyavatar/reinforced-grineer-storage-container";
        const tableId = "resourceByAvatar/Reinforced Grineer Storage Container/3905fc0b402d70c887ba998faf590d77";
        const source: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified",
            field: "Reinforced Grineer Storage Container — Cubic Diodes (multi-roll Empyrean container)" };
        const base: AcquisitionRoute = {
            id: "route:legacy/rj-avail-check", rewardItemId: "items:/Lotus/Types/Items/RailjackMiscItems/CubicsRailjackItem",
            sourceId, sourceKind: "enemy",
            rewardAlias: { value: "Cubic Diodes", scope: "exact-source", sourceDataset: source.dataset, rationale: "legacy", evidence: source },
            context: { enemyId: sourceId, tableId }, quantityMin: 1, quantityMax: 1,
            chance: { kind: "unknown", reason: "legacy" }, inputDisposition: "none", inputs: [],
            costsDisposition: "none", costs: [], prerequisitesDisposition: "unknown", prerequisites: [],
            availability: "available", evidence: [source],
        };
        const [reconciled] = reconcileRailjackStorageContainerRoutes([base], loadOnlineAcquisitionCorpus());
        expect(classifyRouteAvailability(reconciled!)).toBe("permanent");
        const tamperedPath: AcquisitionRoute = {
            ...reconciled!,
            evidence: reconciled!.evidence.map(e => e.dataset === "Module:Resources/data" ? { ...e, recordPath: "/Lotus/Fake" } : e),
        };
        expect(classifyRouteAvailability(tamperedPath)).toBe("unknown");
        const tamperedRev: AcquisitionRoute = {
            ...reconciled!,
            evidence: reconciled!.evidence.map(e => e.dataset === "Module:DropTables/data" ? { ...e, sourceRevision: "revid:0" } : e),
        };
        expect(classifyRouteAvailability(tamperedRev)).toBe("unknown");
    });
});
