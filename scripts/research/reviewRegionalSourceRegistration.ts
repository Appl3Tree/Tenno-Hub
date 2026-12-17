import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { regionalResourceSourceId } from "../lib/regionResourceMission";
import { researchFingerprint } from "../lib/researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const base = "scripts/data/acquisition-overhaul/";
const coveragePath = base + "item-source-coverage.v1.json";
const reviewsPath = base + "research-reviews.v1.json";
const migrationPath = base + "regional-source-registration-review.v1.json";
const itemId = "items:/Lotus/Types/Items/MiscItems/Salvage";
const expected = ["data:node/mars/ares", "data:node/mars/tharsis", "data:node/mars/vallis",
    "data:node/mars/gradivus", "data:node/jupiter/adrastea", "data:node/sedna/rusalka",
    "data:node/jupiter/carme", "data:node/jupiter/thebe", "data:node/sedna/charybdis",
    "data:node/sedna/marid", "data:node/kuva-fortress/koro", "data:node/kuva-fortress/rotuma"];
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const save = async (path: string, data: unknown) => writeFile(path, JSON.stringify(data, null, 2) + "\n");
const snapshot = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString()) as { acquisitionRoutes: AcquisitionRoute[] };
const facts = snapshot.acquisitionRoutes.filter(r => r.rewardItemId === itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const coverage = await readJson(coveragePath);
const reviews = await readJson(reviewsPath);
const item = coverage.items.find((x: { itemId: string }) => x.itemId === itemId);
if (!item) throw new Error("Missing Salvage coverage");
const previousSources = new Set<string>(item.sources.map((s: { sourceId: string }) => s.sourceId));
const added = [...new Set(facts.map(r => r.sourceId))].filter(s => !previousSources.has(s)).sort();
if (!added.length && item.routeFingerprint === researchFingerprint(facts)) {
    console.log("Regional source review already recorded.");
    process.exit(0);
}
// The current Wiki identifies Naga as Rescue. Preserve route IDs and review
// lineage while checking that no other facts changed for its four resources.
const nagaId = "data:node/sedna/naga";
const previousSnapshot = JSON.parse(gunzipSync(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"],
    { maxBuffer: 64 * 1024 * 1024 })).toString()) as { acquisitionRoutes: AcquisitionRoute[] };
const oldNaga = previousSnapshot.acquisitionRoutes.filter(r => r.sourceId === nagaId);
const newNaga = snapshot.acquisitionRoutes.filter(r => r.sourceId === nagaId);
if (oldNaga.length !== 7 || newNaga.length !== 7) throw new Error("Unexpected Naga route inventory");
const nagaMigrations: Array<{ key: string; from: string; to: string; reason: string }> = [];
for (const old of oldNaga) {
    const updated = newNaga.find(r => r.id === old.id);
    if (updated && researchFingerprint(updated) === researchFingerprint(old)) continue;
    if (!updated || old.context.gameMode !== "Assassination" || updated.context.gameMode !== "Rescue"
        || researchFingerprint({ ...old, context: { ...old.context, gameMode: "Rescue" } }) !== researchFingerprint(updated))
        throw new Error("Unexpected Naga route change: " + old.id);
    const key = old.rewardItemId + "|" + nagaId;
    const review = reviews.reviews.find((r: { key: string }) => r.key === key);
    if (!review) continue;
    if (review.fingerprint !== researchFingerprint([old])) throw new Error("Stale Naga review " + key);
    const migration = { key, from: review.fingerprint, to: researchFingerprint([updated]),
        reason: "Wiki Module:Missions/data revision 2833077 identifies Naga as Rescue." };
    review.fingerprint = migration.to;
    review.evidence.push({ url: "https://wiki.warframe.com/w/index.php?title=Module:Missions/data&oldid=2833077",
        scope: "SolNode189 mission type", version: "Revision 2833077" });
    nagaMigrations.push(migration);
}
if (nagaMigrations.length !== 4) throw new Error("Unexpected Naga review inventory");
if (JSON.stringify(added) !== JSON.stringify([...expected].sort())
    || [...previousSources].some(s => !facts.some(r => r.sourceId === s)))
    throw new Error("Unexpected Salvage source changes");
const rawNodeBytes = await readFile("external/warframe-items/raw/Node.json");
const nodeHash = createHash("sha256").update(rawNodeBytes).digest("hex");
const rawNodes = JSON.parse(rawNodeBytes.toString("utf8")) as Array<{ uniqueName: string; name: string }>;
for (const sourceId of added) {
    const rows = facts.filter(r => r.sourceId === sourceId);
    const node = STAR_CHART_NODES.find(n => regionalResourceSourceId(n) === sourceId && n.sourceUniqueName);
    const upstream = rawNodes.find(n => n.uniqueName === node?.sourceUniqueName);
    if (rows.length !== 1 || !node || !upstream || upstream.name !== node.name
        || rows[0]!.quantityMin !== 75 || rows[0]!.quantityMax !== 150
        || rows[0]!.chance.kind !== "conditional" || rows[0]!.prerequisitesDisposition !== "partially-known")
        throw new Error("Unverified regional node " + sourceId);
    const region = sourceId.split("/")[1];
    const template = reviews.reviews.find((r: { itemId: string; sourceId: string; scope: string }) =>
        r.itemId === itemId && r.sourceId.split("/")[1] === region && r.scope === "regional-resource-mission");
    if (!template) throw new Error("Missing regional review template " + region);
    const route = rows[0]!;
    const fields = { ...template.fields,
        quantity: JSON.stringify([[route.quantityMin, route.quantityMax]]),
        chance: JSON.stringify([route.chance]),
        prerequisites: JSON.stringify([{ disposition: route.prerequisitesDisposition, gates: route.prerequisites }]),
        costs: JSON.stringify([{ disposition: route.costsDisposition, costs: route.costs }]) };
    const key = itemId + "|" + sourceId;
    reviews.reviews.push({ ...template, key, sourceId, fields,
        evidence: [...template.evidence, { url: "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/Node.json",
            scope: "Current Star Chart node " + upstream.uniqueName + " (" + upstream.name + ")",
            version: "Node.json SHA-256 " + nodeHash },
            { url: "https://wiki.warframe.com/w/index.php?title=Module:Missions/data&oldid=2833077",
                scope: "Star Chart mission metadata for " + upstream.uniqueName, version: "Revision 2833077" }],
        fingerprint: researchFingerprint(rows), reviewedAt: "2026-12-17" });
    item.sources.push({ sourceId, reviewKey: key });
}
item.sources.sort((a: { sourceId: string }, b: { sourceId: string }) => a.sourceId.localeCompare(b.sourceId, "en"));
const oldFingerprint = item.routeFingerprint;
item.routeFingerprint = researchFingerprint(facts);
await save(migrationPath, { schemaVersion: 1, itemId, previousFingerprint: oldFingerprint,
    currentFingerprint: item.routeFingerprint, addedSources: added, reviewMigrations: nagaMigrations,
    reason: "Current unique Star Chart nodes were absent from the mission reward source catalog. Regional pickup routes retain unknown initial rolls and partial access." });
await save(reviewsPath, reviews);
await save(coveragePath, coverage);
console.log("Recorded " + added.length + " regional source reviews.");
