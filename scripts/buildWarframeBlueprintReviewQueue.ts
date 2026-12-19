import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";

const dir = "scripts/data/acquisition-overhaul/";
const recipeBytes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
const frameBytes = readFileSync("external/warframe-public-export-plus/raw/ExportWarframes.json");
const recipes = JSON.parse(recipeBytes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
const frames = JSON.parse(frameBytes.toString("utf8")) as Record<string, { productCategory?: string; variantType?: string }>;
const catalog = JSON.parse(readFileSync("external/warframe-items/raw/All.json", "utf8")) as Array<{ uniqueName?: string; name?: string }>;
const names = new Map(catalog.filter(x => x.uniqueName && x.name).map(x => ["items:" + x.uniqueName, x.name]));
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8")).items as Array<{ itemId: string }>;
const verified = new Set(certificates.map(c => c.itemId));
const byItem = new Map<string, AcquisitionRoute[]>();
for (const route of routes) { const rows = byItem.get(route.rewardItemId) ?? []; rows.push(route); byItem.set(route.rewardItemId, rows); }
const entries = Object.entries(recipes).flatMap(([path, recipe]) => {
    const frame = recipe.resultType ? frames[recipe.resultType] : undefined;
    if (frame?.productCategory !== "Suits" || frame.variantType !== "VT_NORMAL") return [];
    const itemId = "items:" + path, methods = byItem.get(itemId) ?? [];
    return [{ itemId, name: names.get("items:" + recipe.resultType) ? names.get("items:" + recipe.resultType) + " Blueprint" : names.get(itemId) ?? null, result: recipe.resultType!,
        excludedFromMarket: recipe.excludeFromMarket === true, certified: verified.has(itemId),
        sourceIds: [...new Set(methods.map(r => r.sourceId))].sort(), routeCount: methods.length }];
}).sort((a,b) => (a.name ?? a.itemId).localeCompare(b.name ?? b.itemId, "en"));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const output = JSON.stringify({ schemaVersion: 1, recipeSha256: sha(recipeBytes), warframeSha256: sha(frameBytes),
    total: entries.length, certified: entries.filter(e => e.certified).length, entries }, null, 2) + "\n";
const file = dir + "warframe-blueprint-review-queue.v1.json";
if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8") !== output) throw new Error("Warframe blueprint queue is stale.");
} else writeFileSync(file, output);
