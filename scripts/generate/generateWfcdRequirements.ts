/**
 * Generate canonical crafting requirement edges from WFCD category refs and
 * the resolved Components catalog.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileAtomically } from "../lib/warframeItemsData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../..");
const CANONICAL_RECIPES = path.join(ROOT, "src/data/_generated/farming-crafting-recipes.v1.auto.json");
const OUTPUT = path.join(ROOT, "src/data/_generated/wfcd-requirements.byCatalogId.auto.json");

async function main(): Promise<void> {
    const canonical = JSON.parse(await readFile(CANONICAL_RECIPES, "utf8")) as Record<string, RequirementRecipe[]>;
    const requirements: Record<string, { outputCatalogId: string; components: Array<{ catalogId: string; count: number }> }> = {};
    for (const outputId of Object.keys(canonical).sort((a, b) => a.localeCompare(b))) {
        const recipes = canonical[outputId];
        if (!recipes || recipes.length === 0) continue;
        // Prefer the smallest outputQuantity active blueprint for single-unit requirement projection
        const primary = [...recipes].sort((a, b) => (a.outputQuantity - b.outputQuantity) || a.id.localeCompare(b.id))[0]!;
        const byComp = new Map<string, number>();
        for (const bp of primary.blueprints) {
            byComp.set(bp.itemId, (byComp.get(bp.itemId) ?? 0) + bp.count);
        }
        for (const ing of primary.ingredients) {
            byComp.set(ing.itemId, (byComp.get(ing.itemId) ?? 0) + ing.count);
        }
        requirements[outputId] = {
            outputCatalogId: outputId,
            components: Array.from(byComp.entries())
                .map(([catalogId, count]) => ({ catalogId, count }))
                .sort((a, b) => a.catalogId.localeCompare(b.catalogId)),
        };
    }
    const json = JSON.stringify(requirements, null, 2);
    await writeFileAtomically(OUTPUT, json);
    console.log(`Canonical requirements projection: ${Object.keys(requirements).length} outputs written to ${OUTPUT}`);
}

main().catch((error) => { console.error((error as Error).message); process.exitCode = 1; });
