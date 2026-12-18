import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WfcdCraftingProductsSchema } from "../../src/domain/items/normalizedFarmingData";
import {
    buildWfcdCraftingProducts,
    readWarframeItemsFiles,
    writeFileAtomically,
} from "../lib/warframeItemsData";
import {
    applyFarmingPlannerOverrides,
    FarmingPlannerOverrideSetSchema,
} from "../lib/farmingPlannerOverrides";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../..");
const RAW_DIR = path.join(ROOT, "external/warframe-items/raw");
const OUTPUT = path.join(ROOT, "src/data/_generated/wfcd-crafting-products.v1.auto.json");
const OVERRIDES = path.join(ROOT, "scripts/data/farmingPlannerOverrides.v1.json");
const OBSERVED_DATE = "2026-12-13";
const SOURCE_URL = "https://github.com/WFCD/warframe-items";

async function sourceSnapshotSha256(): Promise<string> {
    const files = (await readdir(RAW_DIR))
        .filter((file) => file.endsWith(".json") && file !== "All.json" && file !== "i18n.json")
        .sort((a, b) => a.localeCompare(b));
    const hash = createHash("sha256");
    for (const file of files) {
        hash.update(file, "utf8");
        hash.update("\0", "utf8");
        hash.update(await readFile(path.join(RAW_DIR, file)));
        hash.update("\0", "utf8");
    }
    return hash.digest("hex");
}

async function main(): Promise<void> {
    const files = await readWarframeItemsFiles(RAW_DIR);
    const overrideSet = FarmingPlannerOverrideSetSchema.parse(JSON.parse(await readFile(OVERRIDES, "utf8")));
    const wfcdOverrides = { ...overrideSet, overrides: overrideSet.overrides.filter(
        entry => entry.entity === "recipe" && entry.targetKey.startsWith("wfcd:"),
    ) };
    const baseRecipes = buildWfcdCraftingProducts(files);
    const overrideResult = applyFarmingPlannerOverrides({
        recipe: Object.fromEntries(baseRecipes.map((recipe) => [recipe.id, recipe])),
    }, wfcdOverrides, { onlyEntities: ["recipe"] });
    const staleOverrides = overrideResult.diagnostics.filter((entry) => entry.status === "stale");
    if (staleOverrides.length > 0) {
        for (const diagnostic of staleOverrides) {
            console.error(`Stale Farming Planner override ${diagnostic.id}: ${diagnostic.message}`);
        }
        throw new Error(`${staleOverrides.length} recipe override(s) are stale; review the versioned override file before regenerating recipes.`);
    }
    const raw = {
        schemaVersion: 1 as const,
        source: "wfcd" as const,
        dataset: "external/warframe-items/raw/All.json" as const,
        observedDate: OBSERVED_DATE,
        sha256: await sourceSnapshotSha256(),
        sourceUrl: SOURCE_URL,
        maintainerOverrideRevision: overrideSet.revision,
        appliedOverrideCount: overrideResult.diagnostics.filter((entry) => entry.status === "applied").length,
        recipes: Object.values(overrideResult.collections.recipe ?? {})
            .sort((a, b) => String((a as Record<string, unknown>).id).localeCompare(String((b as Record<string, unknown>).id))),
    };
    const parsed = WfcdCraftingProductsSchema.parse(raw);
    const json = JSON.stringify(parsed, null, 2);
    await writeFileAtomically(OUTPUT, json);
    console.log(`WFCD crafting products: ${parsed.recipes.length} exact-output recipes written.`);
    console.log(`Snapshot SHA-256: ${parsed.sha256}; artifact ${Buffer.byteLength(json)} bytes.`);
    console.log(`Written to ${OUTPUT}`);
}

main().catch((error) => {
    console.error((error as Error).message);
    process.exitCode = 1;
});
