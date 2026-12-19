import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { macheteBlueprintId } from "./lib/macheteBlueprint";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const old = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 32 * 1024 * 1024 }));
const current = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
if (certificates.items.some((c: { itemId: string }) => c.itemId === macheteBlueprintId)) throw new Error("Machete is already certified.");
const selected = current.filter(r => r.rewardItemId === macheteBlueprintId).sort((a,b) => a.id.localeCompare(b.id));
const migrations = selected.map(route => {
    const key = macheteBlueprintId + "|" + route.sourceId;
    const review = ledger.reviews.find((r: { key: string }) => r.key === key);
    const previousRoutes = old.filter(r => r.rewardItemId === macheteBlueprintId && r.sourceId === route.sourceId);
    const from = researchFingerprint(previousRoutes), to = researchFingerprint([route]);
    if (!review || review.fingerprint !== from || from === to) throw new Error("Review Machete migration: " + key);
    review.fingerprint = to;
    review.status = "verified";
    review.disposition = route.availability === "retired" ? "Historical Market sale, May 25–June 1, 2017"
        : route.sourceId === "data:vendor/simaris" ? "100,000 Standing after first acquisition" : "Random Daily Tribute blueprint";
    review.fields.availability = route.availability;
    review.fields.chance = route.chance.kind === "unknown" ? "Individual selection probability unpublished" : "Guaranteed purchase";
    review.evidence.push(...route.evidence.filter(e => e.recordKey?.startsWith("revision:") || e.source === "official")
        .map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "Update 29.5" })));
    review.nextAction = "Recheck the pinned Wiki and official patch when acquisition rules change.";
    return { key, from, to, previousRoutes };
});
if (migrations.length !== 3) throw new Error("Review Machete routes.");
certificates.items.push({ itemId: macheteBlueprintId, reviewKeys: migrations.map(m => m.key),
    scope: "Current conditional acquisition and retired Market sale",
    evidence: [{ url: "https://wiki.warframe.com/w/Machete?oldid=2826172", scope: "Daily Tribute and historical sale", version: "revision:2826172" },
        { url: "https://wiki.warframe.com/w/Cephalon_Simaris?oldid=2827805", scope: "Simaris price and unlock", version: "revision:2827805" }],
    fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["machete-review-migration.v1.json", { schemaVersion: 1, migrations }]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
