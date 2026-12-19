import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/tenno-lab-warframe-blueprints.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 32 * 1024 * 1024 }));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
for (const entry of snapshot.entries) {
    const oldKey = entry.itemId + "|data:dojo/research", key = entry.itemId + "|data:clan/tenno-lab";
    const review = ledger.reviews.find((r: { key: string }) => r.key === oldKey);
    const old = previous.filter(r => r.rewardItemId === entry.itemId && r.sourceId === "data:dojo/research");
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const lab = selected.find(r => r.sourceId === "data:clan/tenno-lab");
    const historical = selected.find(r => r.id === "route:nezha-legacy-market-blueprint");
    if (review || old.length !== 1 || !lab || classifyRouteAvailability(lab) !== "permanent"
        || selected.length !== (entry.name === "Nezha Blueprint" ? 2 : 1)
        || certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId))
        throw new Error("Review Tenno Lab certification: " + entry.itemId);
    const from = researchFingerprint(old), to = researchFingerprint([lab]);
    migrations.push({ oldKey, key, from, to, previousRoutes: old });
    const newReview = { key, itemId: entry.itemId, sourceId: lab.sourceId, scope: "tenno-lab-warframe-blueprint",
        status: "verified", disposition: "Tenno Lab replication for 35,000 Credits after clan research",
        fields: { routeIds: JSON.stringify([lab.id]), quantity: "1", scope: "Exact blueprint, Tenno Lab research and individual replication price checked.",
            chance: "Guaranteed purchase after research", cost: "35,000 Credits per blueprint",
            prerequisites: "Clan Dojo access and completed research for this blueprint", availability: "Permanent after clan research" },
        evidence: [] as Array<{url: string; scope: string; version: string}>, nextAction: "Recheck research and replication prices when sources change.",
        reviewedAt: "2026-12-18", fingerprint: to };
    ledger.reviews.push(newReview);
    const evidence = lab.evidence.filter(e => e.dataset === "Warframe Wiki: Tenno Lab Warframe blueprint"
        || e.dataset === "Warplan Tool: Tenno Lab replication" || e.dataset === "Warframe Wiki: Research"
        || e.dataset === "Warframe Wiki: Nezha" || e.source === "official")
        .map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18" }));
    newReview.evidence.push(...evidence);
    const keys = [key];
    if (historical) {
        const historicalKey = entry.itemId + "|data:market/credits"; keys.push(historicalKey);
        if (ledger.reviews.some((r: {key: string}) => r.key === historicalKey)) throw new Error("Duplicate historical review.");
        ledger.reviews.push({ key: historicalKey, itemId: entry.itemId, sourceId: historical.sourceId, scope: "historical-market-blueprint",
            status: "verified", disposition: "Retired Market sale before Update 19", fields: { routeIds: JSON.stringify([historical.id]),
                quantity: "1", chance: "Guaranteed purchase", cost: "100,000 Credits", availability: "Retired before Update 19.0" },
            evidence, nextAction: "Retain historical evidence and exclude this sale from recommendations.", reviewedAt: "2026-12-18",
            fingerprint: researchFingerprint([historical]) });
    }
    certificates.items.push({ itemId: entry.itemId, reviewKeys: keys, scope: "All documented main blueprint acquisition methods",
        evidence, fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["tenno-lab-review-migrations.v1.json", { schemaVersion: 1, migrations }]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
