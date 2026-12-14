import { describe, expect, it } from "vitest";
import { resolveItemRequirementGraph } from "../../../catalog/items/itemRequirements";
import { FULL_CATALOG } from "../../../domain/catalog/loadFullCatalog";
import { buildRelicGoalItemNames } from "../relicGoalExpansion";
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

describe("Rhino Prime exact component blueprint identities", () => {
    it("keeps each component output, blueprint recipe and relic reward target distinct", () => {
        const frameEdges = resolveItemRequirementGraph(FRAME_ID as never).edges;
        expect(frameEdges.some((edge) => edge.catalogId === FRAME_BLUEPRINT_ID)).toBe(true);

        for (const part of PRIME_PARTS) {
            const outputEdges = resolveItemRequirementGraph(part.outputId as never).edges;
            const blueprintRecord = FULL_CATALOG.recordsById[part.blueprintId as never];
            const blueprintEdges = resolveItemRequirementGraph(part.blueprintId as never).edges;

            expect(blueprintRecord).toBeDefined();
            expect(blueprintRecord?.displayName).toBe(part.relicRewardName);
            expect(outputEdges).toContainEqual({
                catalogId: part.blueprintId,
                count: 1,
                provenance: "derived-output-blueprint",
            });
            expect(blueprintEdges.length).toBeGreaterThan(0);
            expect(blueprintEdges.every((edge) => edge.catalogId !== part.blueprintId)).toBe(true);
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
            expect(itemNames.has(part.relicRewardName)).toBe(true);
        }

        const scored = scoreRelicsForItems(expandRelicGoalItemNames(itemNames));
        const matchedNames = new Set(scored.flatMap((row) => row.matchedItems.map((item) => item.itemName)));
        for (const part of PRIME_PARTS) {
            expect(matchedNames.has(part.relicRewardName)).toBe(true);
        }
    });

    it("uses exact Lotus result links for WeaponParts blueprints instead of path prefixes", () => {
        const relatedBlueprint = (FULL_CATALOG.itemIds ?? []).find((catalogId) => {
            const record = FULL_CATALOG.recordsById[catalogId];
            if (!record?.path.startsWith("/Lotus/Types/Recipes/Weapons/WeaponParts/")) return false;
            const raw = record.raw as { rawLotus?: Record<string, unknown>; rawWfcd?: Record<string, unknown> };
            const source = raw.rawLotus ?? raw.rawWfcd ?? raw as unknown as Record<string, unknown>;
            const data = source.data as Record<string, unknown> | undefined;
            const isRecipe = source.parent === "/Lotus/Types/Game/RecipeItem" || data?.ProductCategory === "Recipes";
            const outputPath = data?.resultItemType ?? data?.ResultItem;
            return isRecipe && typeof outputPath === "string" && outputPath.startsWith("/Lotus/") && outputPath !== record.path;
        });

        expect(relatedBlueprint).toBeDefined();
        expect(FULL_CATALOG.recordsById[relatedBlueprint!].displayName).toMatch(/\bBlueprint$/i);
    });
});
