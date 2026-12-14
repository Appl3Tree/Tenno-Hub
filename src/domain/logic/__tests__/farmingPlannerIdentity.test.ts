import { describe, expect, it } from "vitest";
import { resolveItemRequirementGraph } from "../../../catalog/items/itemRequirements";
import { FULL_CATALOG } from "../../../domain/catalog/loadFullCatalog";
import {
    buildRelicGoalItemNames,
} from "../relicGoalExpansion";
import {
    expandRelicGoalItemNames,
    scoreRelicsForItems,
} from "../../../domain/catalog/relicCatalog";

const FRAME_ID = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
const FRAME_BLUEPRINT_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeBlueprint";

const PRIME_PARTS = [
    {
        outputId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetComponent",
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint",
        relicRewardName: "Rhino Prime Neuroptics Blueprint",
    },
    {
        outputId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisComponent",
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisBlueprint",
        relicRewardName: "Rhino Prime Chassis Blueprint",
    },
    {
        outputId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeSystemsComponent",
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeSystemsBlueprint",
        relicRewardName: "Rhino Prime Systems Blueprint",
    },
] as const;

describe("Rhino Prime planner identity baseline", () => {
    it("reproduces the missing nested blueprint edges and relic targets", () => {
        const frameEdges = resolveItemRequirementGraph(FRAME_ID as never).edges;
        expect(frameEdges.some((edge) => edge.catalogId === FRAME_BLUEPRINT_ID)).toBe(true);

        for (const part of PRIME_PARTS) {
            const outputEdges = resolveItemRequirementGraph(part.outputId as never).edges;
            const blueprintRecord = FULL_CATALOG.recordsById[part.blueprintId as never];

            expect(blueprintRecord).toBeDefined();
            expect(blueprintRecord?.displayName).toBe(part.blueprintId.slice("items:".length));
            expect(outputEdges.some((edge) => edge.catalogId === part.blueprintId)).toBe(false);
        }

        const itemNames = buildRelicGoalItemNames({
            goals: [{
                id: "fixture-rhino-prime",
                type: "item",
                catalogId: FRAME_ID,
                qty: 1,
                isActive: true,
            }],
            inventory: { counts: {} },
        });
        expect(itemNames.has("Rhino Prime Blueprint")).toBe(true);
        for (const part of PRIME_PARTS) {
            expect(itemNames.has(part.relicRewardName)).toBe(false);
        }

        const scored = scoreRelicsForItems(expandRelicGoalItemNames(itemNames));
        const matchedNames = new Set(scored.flatMap((row) => row.matchedItems.map((item) => item.itemName)));
        expect(matchedNames.has("Rhino Prime Blueprint")).toBe(true);
        for (const part of PRIME_PARTS) {
            expect(matchedNames.has(part.relicRewardName)).toBe(false);
        }
    });
});
