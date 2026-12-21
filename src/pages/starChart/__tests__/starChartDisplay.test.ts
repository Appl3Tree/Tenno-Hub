import { describe, expect, it } from "vitest";
import { STAR_CHART_DATA } from "../../../domain/catalog/starChart";
import {
    MANUAL_POS,
    PLANET_IMAGES,
    collapseIndexEnduranceNodes,
    groupPlanetNodesForDisplay,
    isIndexEnduranceRiskVariant,
    isStarChartDisplayNode,
} from "../starChartMapData";

describe("Star Chart display helpers", () => {
    it("collapses duplicate Index Endurance risk variants into one logical node across map and list helpers", () => {
        const neptuneNodes = STAR_CHART_DATA.nodes.filter((node) => node.planetId === "planet:neptune");
        const rawIndexVariants = neptuneNodes.filter((node) => node.id.includes("the-index-endurance"));
        expect(rawIndexVariants.length).toBe(4);

        const collapsed = collapseIndexEnduranceNodes(rawIndexVariants);
        expect(collapsed.map((node) => node.id)).toEqual(["node:mr/neptune/the-index-endurance"]);

        const displayNodes = neptuneNodes.filter((node) => isStarChartDisplayNode(node));
        expect(displayNodes.filter((node) => node.id.includes("the-index-endurance"))).toHaveLength(1);

        const groups = groupPlanetNodesForDisplay(neptuneNodes);
        expect(groups.filter((group) => group.displayName === "The Index: Endurance")).toHaveLength(1);

        expect(isIndexEnduranceRiskVariant({
            id: "node:mr/neptune/the-index-endurance-high-risk",
            name: "The Index: Endurance (High Risk)",
        })).toBe(true);
        expect(isIndexEnduranceRiskVariant({
            id: "node:mr/neptune/the-index-endurance",
            name: "The Index: Endurance",
        })).toBe(false);
    });

    it("provides Uranus Proxima image mapping, map position, and 3 visible nodes", () => {
        expect(PLANET_IMAGES["region:uranus_proxima"]).toBe("Uranus.webp");
        expect(MANUAL_POS["region:uranus_proxima"]).toBeDefined();

        const uranusProximaNodes = STAR_CHART_DATA.nodes.filter((node) => node.planetId === "region:uranus_proxima");
        const groups = groupPlanetNodesForDisplay(uranusProximaNodes);
        expect(groups.map((group) => group.baseNodeId)).toEqual([
            "node:hub/uranus-proxima/pontis-tower",
            "node:mr/uranus-proxima/scorias-angel",
            "node:mr/uranus-proxima/the-kuva-wytch",
        ]);
    });
});
