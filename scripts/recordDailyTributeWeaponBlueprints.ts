import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/daily-tribute-weapon-blueprints.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
for (const entry of snapshot.entries) {
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const tribute = selected.find(r => r.id.startsWith("route:daily-tribute-weapon-blueprint/"));
    const key = entry.itemId + "|data:system/daily-tribute";
    if (!tribute || tribute.chance.kind !== "unknown" || tribute.chance.reasonCode !== "not-published"
        || ledger.reviews.some((r: { key: string }) => r.key === key))
        throw new Error("Review Daily Tribute entry: " + entry.itemId);
    const certificate = certificates.items.find((c: { itemId: string }) => c.itemId === entry.itemId);
    if (certificate) {
        const previous = selected.filter(r => r !== tribute);
        if (researchFingerprint({ routes: previous, recipes: [] }) !== certificate.fingerprint)
            throw new Error("Stale previous certificate: " + entry.itemId);
        certificate.reviewKeys.push(key);
        certificate.fingerprint = researchFingerprint({ routes: selected, recipes: [] });
        certificate.evidence.push({ url: "https://wiki.warframe.com/w/Daily_Tribute?oldid=" + snapshot.wikiRevision,
            scope: "Conditional random unmastered Market blueprint eligibility", version: "revision:" + snapshot.wikiRevision });
    }
    ledger.reviews.push({ key, itemId: entry.itemId, sourceId: tribute.sourceId, scope: "daily-tribute-weapon-blueprint",
        status: certificate ? "verified" : "in progress", disposition: "Conditional random Daily Tribute blueprint",
        fields: { routeIds: JSON.stringify([tribute.id]), quantity: "1", chance: "Individual selection probability unpublished",
            availability: "Non-milestone login while weapon is not fully mastered" },
        evidence: [{ url: "https://wiki.warframe.com/w/Daily_Tribute?oldid=" + snapshot.wikiRevision,
            scope: "Eligible unmastered standard Market weapon blueprints", version: "revision:" + snapshot.wikiRevision }],
        nextAction: "Recheck eligibility when the Daily Tribute rules change.", reviewedAt: "2026-12-18",
        fingerprint: researchFingerprint([tribute]) });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
writeFileSync(dir + "item-certifications.v1.json", JSON.stringify(certificates, null, 2) + "\n");
