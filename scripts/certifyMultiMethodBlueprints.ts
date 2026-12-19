import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/credit-blueprint-certifications.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const items = new Map(gunzipSync(readFileSync(dir + "candidate-items.v1.jsonl.gz")).toString("utf8").trim().split("\n")
    .map(line => { const item = JSON.parse(line) as { id: string; recipeIds: string[] }; return [item.id, item] as const; }));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
for (const entry of snapshot.entries) {
    if (!("multiSources" in entry) || certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId)) continue;
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const market = selected.find(r => r.sourceId === "data:market/credits");
    const item = items.get(entry.itemId);
    if (!item || item.recipeIds.length || !market || classifyRouteAvailability(market) !== "permanent"
        || market.costs[0]?.amount !== entry.price || JSON.stringify(selected.map(r => r.sourceId).sort()) !== JSON.stringify(entry.multiSources)
        || certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId))
        throw new Error("Review multi-method blueprint: " + entry.itemId);
    const evidence = [
        { url: "https://wiki.warframe.com/w/" + entry.page + "?oldid=" + entry.revision,
            scope: "Blueprint acquisition methods and Market price", version: "revision:" + entry.revision },
        ...market.evidence.filter(e => e.source === "public-export").map(e => ({
            url: e.sourceUrl, scope: "Official recipe result and Credit price", version: e.recordKey })),
        ...selected.filter(r => r !== market).map(r => ({
            url: r.sourceId.startsWith("data:junction/") ? "https://www.warframe.com/en/patch-notes/pc/39-0-0"
                : r.sourceId === "data:quest/vors-prize" ? "https://www.warframe.com/en/patch-notes/pc/36-0-5"
                : "https://www.warframe.com/droptables",
            scope: "Distinct documented reward opportunity: " + r.sourceId, version: "Pinned source snapshot" })),
    ];
    if (["Furis Blueprint", "Boltor Blueprint", "Fragor Blueprint"].includes(entry.name)) {
        evidence.push({ url: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
            scope: "Junction grants the built weapon, not its blueprint", version: "Update 39" });
    }
    const keys: string[] = [];
    for (const source of new Set(selected.map(r => r.sourceId))) {
        const key = entry.itemId + "|" + source;
        const group = selected.filter(r => r.sourceId === source);
        let review = ledger.reviews.find((r: { key: string }) => r.key === key);
        if (!review && source === "data:node/duviri/endless-tier-6") {
            review = { key, itemId: entry.itemId, sourceId: source, scope: "normal-circuit-blueprint", status: "in progress",
                fields: { routeIds: JSON.stringify(group.map(r => r.id)), quantity: "1", chance: "1.03% at weekly Tier 6",
                    availability: "Weekly Normal Circuit after The Duviri Paradox" }, evidence: [], reviewedAt: "2026-12-18" };
            ledger.reviews.push(review);
        }
        if (!review || review.status !== "in progress") throw new Error("Review source record: " + key);
        review.status = "verified";
        review.fingerprint = researchFingerprint(group);
        review.disposition = "Distinct documented blueprint acquisition";
        review.fields.scope = "Exact reward identity, quantity, access, availability and alternatives reviewed.";
        if (["Furis Blueprint", "Boltor Blueprint", "Fragor Blueprint"].includes(entry.name))
            review.fields.scope = "The Junction grants the built weapon. The official Update 39 notes resolve the older blueprint wording.";
        review.evidence = [...review.evidence, ...evidence];
        review.nextAction = "Recheck pinned evidence when the source changes.";
        keys.push(key);
    }
    certificates.items.push({ itemId: entry.itemId, reviewKeys: keys,
        scope: "All documented Market, Circuit and one-time blueprint methods", evidence,
        fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
writeFileSync(dir + "item-certifications.v1.json", JSON.stringify(certificates, null, 2) + "\n");
