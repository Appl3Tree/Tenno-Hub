import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { RequirementComponent, RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";

export type ExportRecipe = {
    resultType: string;
    num: number;
    buildPrice: number;
    buildTime: number;
    consumeOnUse: boolean;
    ingredients: readonly { ItemType: string; ItemCount: number }[];
};

type ExportPin = { manifestAsset: string; sourceUrl: string; retrievedAtUtc: string; sha256: string; recipeCount: number };

export const exportRecipePath = new URL("../../external/warframe-public-export/raw/ExportRecipes_en.json", import.meta.url);
const exportPinPath = new URL(".last-sync.json", exportRecipePath);
const plusRecipePath = new URL("../../external/warframe-public-export-plus/raw/ExportRecipes.json", import.meta.url);

/** Both exports are evidence inputs. A newer matching pair takes precedence over the client-derived mirror. */
export function loadFoundryRecipeExports() {
    const pin = JSON.parse(readFileSync(exportPinPath, "utf8")) as ExportPin;
    const bytes = readFileSync(exportRecipePath);
    if (createHash("sha256").update(bytes).digest("hex") !== pin.sha256) {
        throw new Error("Official ExportRecipes bytes do not match the pinned manifest digest.");
    }
    const { ExportRecipes: rows } = JSON.parse(bytes.toString("utf8")) as { ExportRecipes: (ExportRecipe & { uniqueName: string })[] };
    const official = new Map(rows.map((row) => [row.uniqueName, row]));
    if (rows.length !== pin.recipeCount || official.size !== rows.length) throw new Error("Official ExportRecipes row count or blueprint identity changed.");
    const plus = JSON.parse(readFileSync(plusRecipePath, "utf8")) as Record<string, ExportRecipe>;
    const lookup = (blueprintId: string, outputItemId: string) => {
        const path = blueprintId.replace(/^items:/, "");
        const output = outputItemId.replace(/^items:/, "");
        const primary = official.get(path);
        if (primary) return primary.resultType === output ? primary : undefined;
        return plus[path]?.resultType === output ? plus[path] : undefined;
    };
    return { pin, official, plus, lookup };
}

export function sumExportIngredients(parts: ExportRecipe["ingredients"]): RequirementComponent[] {
    const counts = new Map<string, number>();
    for (const { ItemType, ItemCount } of parts) {
        const itemId = `items:${ItemType}`;
        counts.set(itemId, (counts.get(itemId) ?? 0) + ItemCount);
    }
    return Array.from(counts, ([itemId, count]) => ({ itemId, count })).sort((a, b) => a.itemId.localeCompare(b.itemId));
}

export function projectExportRecipe(id: string, blueprintId: string, row: ExportRecipe): RequirementRecipe {
    if (typeof row.consumeOnUse !== "boolean") throw new Error(`Missing consumption flag for ${blueprintId}.`);
    return {
        id,
        outputItemId: `items:${row.resultType}`,
        outputQuantity: row.num,
        ingredients: sumExportIngredients(row.ingredients),
        blueprints: [{ itemId: blueprintId, count: 1, consumption: row.consumeOnUse ? "consumed" : "reusable" }],
        buildCredits: row.buildPrice,
        buildTimeSeconds: row.buildTime,
    };
}
