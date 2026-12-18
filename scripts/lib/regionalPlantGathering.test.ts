import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildRegionalPlantGathering } from "./regionalPlantGathering";

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const resources = readJson("external/warframe-items/raw/Resources.json");
const build = () => buildRegionalPlantGathering(resources, FULL_CATALOG.recordsById, SOURCE_INDEX_BASE);

describe("regional plant gathering", () => {
    it("records distinct regional access and collection conditions", () => {
        const routes = build();
        expect(routes).toHaveLength(9);
        expect(new Set(routes.map(r => r.rewardItemId)).size).toBe(5);
        expect(routes.every(r => r.quantityMin === 1 && r.chance.kind === "known" && r.chance.value === 1
            && r.prerequisites.length > 0 && classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(routes.filter(r => r.rewardAlias.value === "Frostleaf").map(r => r.context.locationLabel).sort())
            .toEqual(["Neptune, Corpus Outpost", "Pluto, Corpus Outpost", "Venus, Corpus Outpost"]);
        expect(routes.find(r => r.rewardAlias.value === "Lunar Pitcher")?.prerequisites)
            .toContainEqual({ kind: "quest", id: "quest_the_second_dream" });
    });
    it("rejects changes to the source identity", () => {
        expect(() => buildRegionalPlantGathering(resources.filter((r: {name: string}) => r.name !== "Frostleaf"),
            FULL_CATALOG.recordsById, SOURCE_INDEX_BASE)).toThrow("Review regional plant identity: Frostleaf");
    });
    it("preserves the documented Apothic and Ephemera ingredient quantities", () => {
        const deps = readJson("src/data/_generated/farming-crafting-dependencies.v1.auto.json");
        const base = "items:/Lotus/Types/Items/Plants/MiscItems/";
        const apothic = "items:/Lotus/Types/Restoratives/TitaniaQuest/";
        const tox = "items:/Lotus/Types/Restoratives/Consumable/Toxins/";
        const expected: Record<string, [string, number][]> = {
            UnCommonNightPlantItem: [[tox + "NightUnCommonAntitoxin", 2], [tox + "RareAntitoxin", 1], [tox + "SoloRareAntitoxin", 4], [apothic + "SpecterSummonKnaveLoki", 6]],
            GftPlantRuksClawMaturePlantItem: [[apothic + "SpecterSummonOrphidSaryn", 6]],
            MossGroundCoverAPlantItem: [[apothic + "SpecterSummonFeyarchOberon", 12]],
            WildGingerBPlantItem: [[apothic + "SpecterSummonFeyarchOberon", 8]],
            ZenCobraLotusPlantItem: [[apothic + "SpecterSummonKnaveLoki", 2]],
            ZenPitcherPlantItem: [[apothic + "SpecterSummonOrphidSaryn", 6], ["items:/Lotus/Upgrades/Skins/Effects/FootstepsPetals", 50]],
        };
        for (const [plant, uses] of Object.entries(expected)) {
            expect(deps[base + plant].map((d: {outputItemId: string; count: number}) => [d.outputItemId, d.count]).sort())
                .toEqual(uses.sort());
        }
    });
});
