import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/market-warframe-blueprints.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 32 * 1024 * 1024 }));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
for (const entry of snapshot.entries) {
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const market = selected.find(r => r.sourceId === "data:market/credits");
    const daily = selected.find(r => r.id.startsWith("route:daily-tribute-warframe-blueprint/"));
    const circuit = selected.find(r => r.id.startsWith("route:normal-circuit-warframe-blueprint/"));
    const key = entry.itemId + "|data:market/credits", review = ledger.reviews.find((r: { key: string }) => r.key === key);
    const old = previous.filter(r => r.rewardItemId === entry.itemId && r.sourceId === "data:market/credits");
    if (!market || !daily || !!circuit !== entry.circuit || selected.length !== (entry.circuit ? 3 : 2)
        || !review || review.fingerprint !== researchFingerprint(old) || review.status === "verified"
        || classifyRouteAvailability(market) !== "permanent" || (circuit && classifyRouteAvailability(circuit) !== "rotational")
        || certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId))
        throw new Error("Review Warframe blueprint: " + entry.itemId);
    const to = researchFingerprint([market]);
    migrations.push({ key, from: review.fingerprint, to, previousRoutes: old });
    review.fingerprint = to; review.status = "verified";
    review.disposition = "Market main blueprint for " + entry.price.toLocaleString("en-US") + " Credits";
    review.fields.scope = "Pinned acquisition page, official recipe, Daily Tribute and any weekly Circuit alternative checked.";
    const evidence = [{ url: "https://wiki.warframe.com/w/" + entry.page + "?oldid=" + entry.revision,
        scope: "Exact main blueprint Market acquisition and alternatives", version: "revision:" + entry.revision },
        { url: "https://wiki.warframe.com/w/Daily_Tribute?oldid=" + snapshot.dailyTributeRevision,
            scope: "Conditional random unmastered Market Warframe blueprint", version: "revision:" + snapshot.dailyTributeRevision },
        ...market.evidence.filter(e => e.source === "public-export").map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey }))];
    if (circuit) evidence.push({ url: "https://www.warframe.com/en/patch-notes/pc/33-0-0",
        scope: "Selected Normal Circuit Warframe main blueprint at Tier 10", version: "Update 33" });
    review.evidence.push(...evidence);
    review.nextAction = "Recheck the acquisition page and official exports when they change.";
    const keys = [key];
    for (const route of [daily, ...(circuit ? [circuit] : [])]) {
        const routeKey = entry.itemId + "|" + route.sourceId;
        if (ledger.reviews.some((r: { key: string }) => r.key === routeKey)) throw new Error("Duplicate review: " + routeKey);
        keys.push(routeKey);
        ledger.reviews.push({ key: routeKey, itemId: entry.itemId, sourceId: route.sourceId,
            scope: route === daily ? "daily-tribute-warframe-blueprint" : "normal-circuit-warframe-blueprint",
            status: "verified", disposition: route === daily ? "Conditional random Daily Tribute blueprint" : "Weekly selected Warframe Tier 10 reward",
            fields: { routeIds: JSON.stringify([route.id]), quantity: "1", chance: route === daily ? "Individual selection probability unpublished" : "Guaranteed after selection and Tier 10",
                availability: route === daily ? "Non-milestone login while Warframe is not fully mastered" : "Weekly Warframe choice after The Duviri Paradox" },
            evidence, nextAction: "Recheck eligibility when the source rules change.", reviewedAt: "2026-12-18", fingerprint: researchFingerprint([route]) });
    }
    certificates.items.push({ itemId: entry.itemId, reviewKeys: keys, scope: "All documented main blueprint acquisition methods",
        evidence, fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["warframe-blueprint-review-migrations.v1.json", { schemaVersion: 1, migrations }]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
