import { describe, expect, it } from "vitest";
import type { CatalogId } from "../../catalog/loadFullCatalog";
import type { SourceId } from "../../ids/sourceIds";
import type { FarmingItemLine, FarmingSourceGroup } from "../requirementEngine";
import {
    getFarmingMethodFamily,
    groupRelicOverlapByExactItemSet,
    partitionSingleItemOverlapTails,
    partitionUnverifiedRelicGroups,
    type UnverifiedSourceGroupEntry,
} from "../farmingSourceGrouping";

function makeItemId(suffix: string): CatalogId {
    return `items:/Lotus/Types/Test/${suffix}` as CatalogId;
}

function makeSourceId(id: string): SourceId {
    return id as SourceId;
}

describe("farmingSourceGrouping", () => {
    it("classifies source IDs and labels into farming method families", () => {
        expect(getFarmingMethodFamily("data:relic/lith/a1", "Lith A1 Relic")).toBe("relic");
        expect(getFarmingMethodFamily("data:node/void/hepit", "Void · Hepit")).toBe("direct");
        expect(getFarmingMethodFamily("data:bounty/cetus/tier1", "Ostron Bounty")).toBe("bounty");
        expect(getFarmingMethodFamily("data:node/lua/plato-cache", "Lua · Plato Resource Caches")).toBe("bounty");
        expect(getFarmingMethodFamily("data:vendor/baro", "Baro Ki'Teer")).toBe("vendor");
        expect(getFarmingMethodFamily("data:quest/vor", "Vor's Prize")).toBe("vendor");
    });

    it("groups repetitive Void Relics advancing the exact same goal item set", () => {
        const formaId = makeItemId("FormaBlueprint");
        const bratonId = makeItemId("BratonPrimeReceiver");

        const formaRelics = Array.from({ length: 47 }, (_, index) => ({
            sourceId: makeSourceId(`data:relic/lith/f${index + 1}`),
            sourceLabel: `Lith F${index + 1} Relic`,
        }));
        const sharedRelics = [
            { sourceId: makeSourceId("data:relic/meso/b1"), sourceLabel: "Meso B1 Relic" },
            { sourceId: makeSourceId("data:relic/neo/b2"), sourceLabel: "Neo B2 Relic" },
        ];

        const lines: FarmingItemLine[] = [
            {
                key: formaId,
                name: "Forma Blueprint",
                remaining: 3,
                sources: [
                    ...formaRelics,
                    ...sharedRelics,
                    { sourceId: makeSourceId("data:node/lua/music"), sourceLabel: "Lua · Octavia's Anthem" },
                ],
                goalIds: ["goal-forma"],
            },
            {
                key: bratonId,
                name: "Braton Prime Receiver",
                remaining: 1,
                sources: [
                    ...sharedRelics,
                    { sourceId: makeSourceId("data:relic/axi/b9"), sourceLabel: "Axi B9 Relic" },
                ],
                goalIds: ["goal-braton"],
            },
        ];

        const groups = groupRelicOverlapByExactItemSet(lines);
        expect(groups).toHaveLength(2);

        // Multi-item overlap group ranks first (2 items, 2 relics)
        expect(groups[0]?.items.map((item) => item.name)).toEqual(["Forma Blueprint", "Braton Prime Receiver"]);
        expect(groups[0]?.sources).toHaveLength(2);

        // Single-item Forma group collapses all 47 Forma-only relics into 1 card
        expect(groups[1]?.items.map((item) => item.name)).toEqual(["Forma Blueprint"]);
        expect(groups[1]?.sources).toHaveLength(47);
    });

    it("partitions single-item overlap tails beyond 8 routes while keeping top 3 and multi-item routes", () => {
        const formaId = makeItemId("FormaBlueprint");
        const argonId = makeItemId("ArgonCrystal");

        const groups: FarmingSourceGroup[] = [
            {
                sourceId: "data:node/void/mot",
                sourceLabel: "Void · Mot",
                items: [
                    { key: formaId, name: "Forma Blueprint", remaining: 2 },
                    { key: argonId, name: "Argon Crystal", remaining: 1 },
                ],
                itemCount: 2,
                totalRemaining: 3,
                accessibleItemCount: 2,
                lockedItemCount: 0,
                goalCount: 1,
            },
            ...Array.from({ length: 12 }, (_, index) => ({
                sourceId: `data:node/mission/${index + 1}`,
                sourceLabel: `Mission ${index + 1}`,
                items: [{ key: formaId, name: "Forma Blueprint", remaining: 2 }],
                itemCount: 1,
                totalRemaining: 2,
                accessibleItemCount: 1,
                lockedItemCount: 0,
                goalCount: 1,
            })),
            {
                sourceId: "data:node/void/ani",
                sourceLabel: "Void · Ani",
                items: [{ key: argonId, name: "Argon Crystal", remaining: 1 }],
                itemCount: 1,
                totalRemaining: 1,
                accessibleItemCount: 1,
                lockedItemCount: 0,
                goalCount: 1,
            },
        ];

        const partition = partitionSingleItemOverlapTails(groups);
        expect(partition.hiddenSourceIds.size).toBe(9);
        expect(partition.hiddenSourceIds.has("data:node/mission/1")).toBe(false);
        expect(partition.hiddenSourceIds.has("data:node/mission/3")).toBe(false);
        expect(partition.hiddenSourceIds.has("data:node/mission/4")).toBe(true);
        expect(partition.hiddenSourceIds.has("data:node/void/mot")).toBe(false);
        expect(partition.hiddenSourceIds.has("data:node/void/ani")).toBe(false);

        const anchorTail = partition.tailsByAnchorSourceId.get("data:node/mission/3");
        expect(anchorTail?.itemName).toBe("Forma Blueprint");
        expect(anchorTail?.groups).toHaveLength(9);
    });

    it("collapses unverified relic rows advancing the same item set while keeping non-relic sources", () => {
        const itemsMap = new Map([["items:/FormaBlueprint", { name: "Forma Blueprint", remaining: 1 }]]);
        const entries: UnverifiedSourceGroupEntry[] = [
            ...Array.from({ length: 10 }, (_, idx): UnverifiedSourceGroupEntry => [
                `data:relic/lith/f${idx + 1}`,
                { label: `Lith F${idx + 1} Relic`, goalIds: new Set(["g1"]), items: itemsMap },
            ]),
            [
                "data:node/lua/music",
                { label: "Lua · Octavia's Anthem", goalIds: new Set(["g1"]), items: itemsMap },
            ],
        ];

        const { relicSummaries, otherGroups } = partitionUnverifiedRelicGroups(entries);
        expect(relicSummaries).toHaveLength(1);
        expect(relicSummaries[0]?.relics).toHaveLength(10);
        expect(otherGroups).toHaveLength(1);
        expect(otherGroups[0]?.[0]).toBe("data:node/lua/music");
    });
});
