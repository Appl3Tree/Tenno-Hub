import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { type AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/wiki-normal-circuit-augments.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const read = (name: string) => JSON.parse(readFileSync(dir + name, "utf8"));
const reviews = read("research-reviews.v1.json");
const certificates = read("item-certifications.v1.json");
const routes: AcquisitionRoute[] = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes;
const names = new Map(snapshot.rewards.map(r => [r.augment, r]));
// Mesa's Waltz has two unresolved Conclave projections and is excluded until reconciled.
for (const circuit of routes.filter(r => r.id.startsWith("route:normal-circuit-augment/") && r.rewardAlias.value !== "Mesa's Waltz")) {
    const reward = names.get(circuit.rewardAlias.value);
    if (!reward) throw new Error("Missing pinned augment: " + circuit.rewardAlias.value);
    const all = routes.filter(r => r.rewardItemId === circuit.rewardItemId).sort((a, b) => a.id.localeCompare(b.id));
    if (all.length !== 3 || all.filter(r => classifyRouteAvailability(r) === "permanent").length !== 2
        || classifyRouteAvailability(circuit) !== "rotational" || all.some(r => r.chance.kind !== "known"
            || r.chance.value !== 1 || r.quantityMin !== 1 || r.quantityMax !== 1
            || !["known", "none"].includes(r.prerequisitesDisposition) || !["known", "none"].includes(r.costsDisposition)))
        throw new Error("Incomplete augment: " + reward.augment);
    const evidence = [{ url: "https://wiki.warframe.com/w/" + encodeURIComponent(reward.wikiTitle.replace(/ /g, "_")) + "?oldid=" + reward.wikiRevision,
        scope: "All acquisition bullets, faction rank and Standing, and periodic Circuit selection", version: "Wiki revision " + reward.wikiRevision },
        { url: "https://wiki.warframe.com/w/The_Circuit?oldid=" + snapshot.revision, scope: "Weekly frame and augment selection", version: "Wiki revision " + snapshot.revision }];
    const existing = certificates.items.find((c: { itemId: string }) => c.itemId === circuit.rewardItemId);
    if (existing) {
        if (existing.fingerprint !== researchFingerprint({ routes: all, recipes: [] })) throw new Error("Stale certificate.");
        continue;
    }
    const keys: string[] = [];
    for (const route of all) {
        const key = route.rewardItemId + "|" + route.sourceId;
        if (reviews.reviews.some((r: { key: string }) => r.key === key)) throw new Error("Existing review: " + key);
        keys.push(key);
        reviews.reviews.push({ key, itemId: route.rewardItemId, sourceId: route.sourceId, scope: "route", status: "verified",
            reviewedAt: "2026-12-18", fingerprint: researchFingerprint([route]), disposition: route.sourceKind === "circuit"
                ? "Weekly selection, guaranteed on reaching tier 7" : "Permanent faction purchase",
            fields: { identity: reward.augment, quantity: "1 mod", chance: "Guaranteed on purchase or selected tier",
                cost: route.sourceKind === "circuit" ? "None" : "25,000 faction Standing",
                availability: route.sourceKind === "circuit" ? "Week " + reward.week : "Permanent",
                prerequisites: route.sourceKind === "circuit" ? "The Duviri Paradox and selected " + reward.warframe : route.prerequisites[0]!.id },
            evidence, nextAction: "Recheck the item page and Normal Circuit rotation after reward changes." });
    }
    if (certificates.items.some((c: { itemId: string }) => c.itemId === circuit.rewardItemId)) throw new Error("Existing certificate.");
    certificates.items.push({ itemId: circuit.rewardItemId, reviewKeys: keys, scope: "All current in-game augment acquisitions, including weekly Circuit selection",
        evidence, fingerprint: researchFingerprint({ routes: all, recipes: [] }) });
}
if (certificates.items.length < 69) throw new Error("Unexpected certificate count.");
for (const [file, value] of [["research-reviews.v1.json", reviews], ["item-certifications.v1.json", certificates]] as const)
    writeFileSync(dir + file, JSON.stringify(value, null, 2) + "\n");
