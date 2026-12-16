import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import { PRODUCTION_CRAFTING_RECIPES } from "../src/domain/items/productionFarmingRecipes";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";
import { auditFarmingObtainability } from "./lib/farmingObtainability";

const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const coverage = await readJson("src/data/_generated/farming-acquisition-gaps.v1.auto.json") as {
    gaps: Array<{ id: string; cause: string }>;
};
const routes = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as NormalizedAcquisitionRouteDataset;
const relics = await readJson("src/data/_generated/farming-relics.v1.auto.json") as Array<{ key: string; baseRelicId: string }>;
const vault = await readJson("src/data/_generated/relic-vault-status.v1.auto.json") as { vaulted: string[] };
const vaultedKeys = new Set(vault.vaulted);
const gaps = coverage.gaps;
const report = auditFarmingObtainability({
    ids: FULL_CATALOG.displayableInventoryItemIds, items: FULL_CATALOG.recordsById,
    recipes: PRODUCTION_CRAFTING_RECIPES, routes: routes.acquisitionRoutes,
    internal: new Set(gaps.filter((row) => row.cause === "internal").map((row) => row.id)),
    inherent: new Set(gaps.filter((row) => row.cause === "inherent").map((row) => row.id)),
    unavailable: new Set(gaps.filter((row) => row.cause === "unavailable").map((row) => row.id)),
    vaultedRelics: new Set(relics.filter((r) => vaultedKeys.has(r.key)).map((r) => r.baseRelicId)),
});
await writeFile("src/data/_generated/farming-obtainability-audit.v1.auto.json", JSON.stringify(report) + "\n");
console.log(JSON.stringify({ total: report.total, supported: report.supported, byStatus: report.byStatus, byCategory: report.byCategory,
    topBlockers: report.blockersByImpact.slice(0, 15).map(({ id, name, affected }) => ({ id, name, affected })) }, null, 2));
