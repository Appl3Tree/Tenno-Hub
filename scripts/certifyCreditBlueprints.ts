import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/credit-blueprint-certifications.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const items = new Map(gunzipSync(readFileSync(dir + "candidate-items.v1.jsonl.gz")).toString("utf8").trim().split("\n")
    .map(line => { const item = JSON.parse(line) as { id: string; recipeIds: string[] }; return [item.id, item] as const; }));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
for (const entry of snapshot.entries.filter(e => "consumed" in e && e.consumed && !certificates.items.some((c: { itemId: string }) => c.itemId === e.itemId))) {
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const route = selected[0], item = items.get(entry.itemId), key = entry.itemId + "|data:market/credits";
    const review = ledger.reviews.find((r: { key: string }) => r.key === key);
    if (!item || item.recipeIds.length || selected.length !== 1 || !route || route.sourceId !== "data:market/credits"
        || classifyRouteAvailability(route) !== "permanent" || route.costs[0]?.amount !== entry.price
        || route.prerequisitesDisposition !== "known" || !route.evidence.some(e => e.recordKey === "revision:" + entry.revision)
        || !review || review.status !== "in progress" || certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId))
        throw new Error("Review credit blueprint certification: " + entry.itemId);
    const evidence = [
        { url: "https://wiki.warframe.com/w/" + entry.page + "?oldid=" + entry.revision,
            scope: "Exact reusable blueprint, Market purchase and price", version: "revision:" + entry.revision },
        ...route.evidence.filter(e => e.source === "public-export").map(e => ({
            url: e.sourceUrl, scope: "Exact recipe, result and credit price", version: e.recordKey })),
    ];
    review.status = "verified";
    review.fingerprint = researchFingerprint(selected);
    review.disposition = "Market weapon blueprint for " + entry.price.toLocaleString("en-US") + " Credits";
    review.fields.scope = "Exact Wiki acquisition section, official recipe and price checked. No other documented acquisition or blueprint recipe.";
    review.fields.prerequisites = "Mastery Rank applies to crafting the weapon; the Market blueprint purchase has no documented item-specific rank gate.";
    review.evidence = [...review.evidence, ...evidence];
    review.nextAction = "Recheck the exact acquisition page and official export when either changes.";
    certificates.items.push({ itemId: entry.itemId, reviewKeys: [key],
        scope: "All documented acquisition methods for this weapon blueprint", evidence,
        fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
writeFileSync(dir + "item-certifications.v1.json", JSON.stringify(certificates, null, 2) + "\n");
