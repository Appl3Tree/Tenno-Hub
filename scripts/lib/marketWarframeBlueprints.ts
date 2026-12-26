import { createHash } from "node:crypto";
import { sha256SourceText } from "./sourceTextHash";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/market-warframe-blueprints.v1.json";
import circuitSchedule from "../data/wiki-normal-circuit-augments.v1.json";

type Recipe = { resultType?: string; creditsCost?: number; excludeFromMarket?: boolean };
type Warframe = { productCategory?: string; variantType?: string };
const officialCircuit: SourceEvidence = { source: "official", dataset: "Warframe Update 33: Circuit",
    field: "Normal Circuit selected Warframe main blueprint at Tier 10",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/33-0-0", confidence: "verified" };

/** Reconcile exact Market purchases and add the documented conditional alternatives. */
export function reconcileMarketWarframeBlueprints(routes: readonly AcquisitionRoute[], recipeBytes: Buffer, warframeBytes: Buffer) {
    const recipes = JSON.parse(recipeBytes.toString("utf8")) as Record<string, Recipe>;
    const frames = JSON.parse(warframeBytes.toString("utf8")) as Record<string, Warframe>;
    const recipeSha = sha256SourceText(recipeBytes);
    const frameSha = sha256SourceText(warframeBytes);
    if (snapshot.schemaVersion !== 1 || snapshot.entries.length !== 25 || snapshot.entries.filter(e => e.circuit).length !== 21
        || circuitSchedule.revision !== snapshot.circuitRevision)
        throw new Error("Review Market Warframe blueprint cohort.");
    const updates = new Map<string, AcquisitionRoute>(), additions: AcquisitionRoute[] = [];
    for (const entry of snapshot.entries) {
        const path = entry.itemId.slice("items:".length), recipe = recipes[path], frame = frames[entry.result];
        const matches = routes.filter(r => r.rewardItemId === entry.itemId);
        const market = matches.find(r => r.sourceId === "data:market/credits");
        if (!market || recipe?.resultType !== entry.result || recipe.creditsCost !== entry.price || recipe.excludeFromMarket
            || frame?.productCategory !== "Suits" || frame.variantType !== "VT_NORMAL"
            || market.costs.length !== 1 || market.costs[0]?.amount !== entry.price || market.availability !== "available"
            || !market.evidence.some(e => e.source === "public-export" && e.recordPath === path && e.recordKey === recipeSha)
            || matches.some(r => r !== market && !r.id.startsWith("route:daily-tribute-warframe-blueprint/")
                && !r.id.startsWith("route:normal-circuit-warframe-blueprint/")))
            throw new Error("Review Warframe blueprint sources: " + entry.itemId);
        const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Market Warframe blueprint acquisition",
            recordKey: "revision:" + entry.revision, field: "Main blueprint Market acquisition and alternative methods",
            sourceUrl: "https://wiki.warframe.com/w/" + entry.page + "?oldid=" + entry.revision, confidence: "verified" };
        const frameEvidence: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export: Warframe blueprint identity",
            recordPath: entry.result, recordKey: frameSha, field: "Normal Warframe identity", confidence: "verified" };
        updates.set(market.id, { ...market, prerequisitesDisposition: "known", prerequisites: [],
            evidence: [...market.evidence.filter(e => e.dataset !== wiki.dataset && e.dataset !== frameEvidence.dataset), wiki, frameEvidence] });
        const common = { rewardItemId: entry.itemId, rewardAlias: { value: entry.name, scope: "exact-source" as const,
            sourceDataset: wiki.dataset, rationale: "The pinned Warframe acquisition section identifies the main blueprint.", evidence: wiki },
            quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, inputs: [],
            costsDisposition: "none" as const, costs: [], availability: "available" as const };
        const dailyWiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Daily Tribute Warframe blueprints",
            recordKey: "revision:" + snapshot.dailyTributeRevision, field: "Unmastered Market Warframe blueprint eligibility",
            sourceUrl: "https://wiki.warframe.com/w/Daily_Tribute?oldid=" + snapshot.dailyTributeRevision, confidence: "verified" };
        const suffix = createHash("sha256").update(entry.itemId).digest("hex").slice(0, 24);
        additions.push(AcquisitionRouteSchema.parse({ ...common, id: "route:daily-tribute-warframe-blueprint/" + suffix,
            sourceId: "data:system/daily-tribute", sourceKind: "other",
            context: { locationLabel: "Daily Tribute", availabilityWindow: "Random non-milestone login",
                variant: "Warframe not fully mastered; selected from eligible Market blueprints" },
            chance: { kind: "unknown", reason: "Individual blueprint selection probability is unpublished.", reasonCode: "not-published" },
            prerequisitesDisposition: "known", prerequisites: [], evidence: [dailyWiki, wiki, frameEvidence] }));
        if (entry.circuit) {
            const tracks = circuitSchedule.rewards.filter(({ warframe }) => `${warframe} Blueprint` === entry.name);
            if (tracks.length !== 1 || !Number.isSafeInteger(tracks[0]!.week) || tracks[0]!.week < 1)
                throw new Error("Review Normal Circuit Warframe track: " + entry.name);
            const rotation = `Week ${tracks[0]!.week}`;
            const scheduleEvidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Normal Circuit Warframe rotation",
                sourceRevision: `revid:${circuitSchedule.revision}`, sourceUrl: `https://wiki.warframe.com/w/The_Circuit?oldid=${circuitSchedule.revision}`,
                locator: "The Circuit#Tiers_and_Weekly_Rewards", field: `${rotation}: ${entry.name} at Tier 10`, confidence: "verified" };
            additions.push(AcquisitionRouteSchema.parse({ ...common,
                id: "route:normal-circuit-warframe-blueprint/" + suffix, sourceId: "data:node/duviri/the-circuit", sourceKind: "circuit",
                context: { locationLabel: "The Circuit (Normal), Tier 10", difficulty: "Normal", gameMode: "The Circuit",
                    rotation, stageLabel: "Tier 10", availabilityWindow: "Once per weekly Normal Circuit reward track",
                    variant: "Select this Warframe when offered" },
                chance: { kind: "known", value: 1, semantics: "guaranteed" }, prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }], evidence: [officialCircuit, scheduleEvidence, wiki, frameEvidence] }));
        }
    }
    const ids = new Set(additions.map(r => r.id));
    return [...routes.filter(r => !ids.has(r.id)).map(r => updates.get(r.id) ?? r), ...additions];
}

export function auditMarketWarframeBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, frames: Buffer) {
    const expected = reconcileMarketWarframeBlueprints(routes, recipes, frames);
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of expected) if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id)))
        throw new Error("Warframe blueprint acquisition changed: " + route.rewardItemId);
}
