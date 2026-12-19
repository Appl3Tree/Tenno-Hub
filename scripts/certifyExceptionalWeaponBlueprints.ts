import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/credit-blueprint-certifications.v1.json";
import daily from "./data/acquisition-overhaul/daily-tribute-weapon-blueprints.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = JSON.parse(readFileSync(dir + "credit-blueprint-review-migrations.v1.json", "utf8"));
for (const entry of snapshot.entries.filter(e => "exceptionReviewed" in e && e.exceptionReviewed)) {
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const market = selected.find(r => r.sourceId === "data:market/credits");
    const tribute = selected.find(r => r.id.startsWith("route:daily-tribute-weapon-blueprint/"));
    const key = entry.itemId + "|data:market/credits", dailyKey = entry.itemId + "|data:system/daily-tribute";
    const review = ledger.reviews.find((r: { key: string }) => r.key === key);
    const dailyReview = ledger.reviews.find((r: { key: string }) => r.key === dailyKey);
    if (certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId)) continue;
    const activeDailyReview = dailyReview ?? { key: dailyKey, itemId: entry.itemId, sourceId: "data:system/daily-tribute",
        scope: "daily-tribute-weapon-blueprint", status: "in progress", disposition: "Conditional random Daily Tribute blueprint",
        fields: { routeIds: JSON.stringify([tribute?.id]), quantity: "1", chance: "Individual selection probability unpublished",
            availability: "Non-milestone login while weapon is not fully mastered" },
        evidence: [{ url: "https://wiki.warframe.com/w/Daily_Tribute?oldid=" + daily.wikiRevision,
            scope: "Eligible unmastered standard Market weapon blueprints", version: "revision:" + daily.wikiRevision }],
        nextAction: "Recheck eligibility when the Daily Tribute rules change.", reviewedAt: "2026-12-18",
        fingerprint: researchFingerprint([tribute]) };
    if (!dailyReview) ledger.reviews.push(activeDailyReview);
    if (selected.length !== 2 || !market || !tribute || !review || review.status === "verified"
        || activeDailyReview.status !== "in progress" || !daily.entries.some(e => e.itemId === entry.itemId)
        || !market.evidence.some(e => e.recordKey === "revision:" + entry.revision)
        || market.costs[0]?.amount !== entry.price || tribute.chance.kind !== "unknown")
        throw new Error("Review exceptional blueprint: " + entry.itemId);
    const marketFingerprint = researchFingerprint([market]);
    if (migrations.migrations.some((m: { key: string }) => m.key === key)) throw new Error("Duplicate migration: " + key);
    migrations.migrations.push({ key, from: review.fingerprint, to: marketFingerprint });
    review.fingerprint = marketFingerprint;
    review.status = "verified";
    review.disposition = "Market weapon blueprint for " + entry.price.toLocaleString("en-US") + " Credits";
    review.fields.scope = "Pinned Wiki acquisition section and official recipe checked. Built starter weapons and separate component drops do not grant this blueprint.";
    review.fields.prerequisites = "Mastery Rank applies to crafting and trading. The Market purchase has no documented item-specific rank gate.";
    const evidence = [{ url: "https://wiki.warframe.com/w/" + entry.page + "?oldid=" + entry.revision,
        scope: "Exact weapon blueprint Market acquisition and separate component or starter grants", version: "revision:" + entry.revision },
        ...market.evidence.filter(e => e.source === "public-export").map(e => ({
            url: e.sourceUrl, scope: "Exact recipe, result and credit price", version: e.recordKey }))];
    review.evidence.push(...evidence);
    review.nextAction = "Recheck the exact acquisition page and official export when either changes.";
    activeDailyReview.status = "verified";
    certificates.items.push({ itemId: entry.itemId, reviewKeys: [key, dailyKey],
        scope: "All documented acquisition methods for this weapon blueprint",
        evidence: [...evidence, { url: "https://wiki.warframe.com/w/Daily_Tribute?oldid=" + daily.wikiRevision,
            scope: "Conditional random unmastered Market blueprint eligibility", version: "revision:" + daily.wikiRevision }],
        fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["credit-blueprint-review-migrations.v1.json", migrations]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
