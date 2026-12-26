import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import type { PRODUCTION_CRAFTING_RECIPES } from "../src/domain/items/productionFarmingRecipes";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";
import { auditFarmingObtainability, VERIFIED_HISTORICAL_CRAFTING } from "./lib/farmingObtainability";
import { CANDIDATE_RECIPE_SNAPSHOT_PATH } from "./lib/acquisitionCandidateSnapshot";
import { sha256SourceText } from "./lib/sourceTextHash";

const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const coverage = await readJson("src/data/_generated/farming-acquisition-gaps.v1.auto.json") as {
    gaps: Array<{ id: string; cause: string }>;
};
const routesUncompressed = gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz"));
const routeSnapshotSha256 = createHash("sha256").update(routesUncompressed).digest("hex");
const routes = JSON.parse(routesUncompressed.toString("utf8")) as NormalizedAcquisitionRouteDataset;
const relics = await readJson("src/data/_generated/farming-relics.v1.auto.json") as Array<{ key: string; baseRelicId: string }>;
const vault = await readJson("src/data/_generated/relic-vault-status.v1.auto.json") as { vaulted: string[] };
const vaultedKeys = new Set(vault.vaulted);
const gaps = coverage.gaps;
const recipeBytes = await readFile(CANDIDATE_RECIPE_SNAPSHOT_PATH);
const report = auditFarmingObtainability({
    ids: FULL_CATALOG.displayableInventoryItemIds, items: FULL_CATALOG.recordsById,
    recipes: JSON.parse(recipeBytes.toString("utf8")) as typeof PRODUCTION_CRAFTING_RECIPES, routes: routes.acquisitionRoutes,
    internal: new Set(gaps.filter((row) => row.cause === "internal").map((row) => row.id)),
    inherent: new Set(gaps.filter((row) => row.cause === "inherent").map((row) => row.id)),
    unavailable: new Set(gaps.filter((row) => row.cause === "unavailable").map((row) => row.id)),
    vaultedRelics: new Set(relics.filter((r) => vaultedKeys.has(r.key)).map((r) => r.baseRelicId)),
    historicalCrafting: VERIFIED_HISTORICAL_CRAFTING,
});
const recipeSnapshotSha256 = sha256SourceText(recipeBytes);
await writeFile("src/data/_generated/farming-obtainability-audit.v1.auto.json",
    JSON.stringify({ ...report, routeSnapshotSha256, recipeSnapshotSha256 }) + "\n");
console.log(JSON.stringify({ total: report.total, supported: report.supported, byStatus: report.byStatus, byCategory: report.byCategory,
    topBlockers: report.blockersByImpact.slice(0, 15).map(({ id, name, affected }) => ({ id, name, affected })) }, null, 2));
