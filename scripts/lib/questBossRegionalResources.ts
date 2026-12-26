import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { appendBossRegionalPayouts, type IndependentOpportunityOccurrence } from "../buildIndependentSourcesToItemsInventory";
import pools from "../data/region-resource-pools.v1.json";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import type { OfficialRow } from "./officialDropTables";
import { loadRetainedRegionalTables, regionalPayoutEvidence, regionalPayoutPathResolver } from "./regionalEnemyResourceRoutes";

const ORO = "data:resourcebyavatar/councilor-vay-hek";
const regions: Readonly<Record<string, { pool: "planet:earth" | "planet:eris"; page: string; tag: string }>> = {
    [ORO]: { pool: "planet:earth", page: "Councilor_Vay_Hek", tag: "SolNode24" },
    "data:resourcebyavatar/jordas-golem": { pool: "planet:eris", page: "Jordas_Golem", tag: "SolNode701" },
    "data:resourcebyavatar/mutalist-alad-v": { pool: "planet:eris", page: "Mutalist_Alad_V", tag: "SolNode705" },
};

/** The encounter's exported access and pinned Wiki gates establish the slot;
 * a legacy direct Cell annotation is not authority for the entry gate. */
export function buildQuestBossRegionalResources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    for (const [sourceId, region] of Object.entries(regions)) {
        const published = rows.filter(r => r.sourceId === sourceId && r.section === "Resource Drops by Source");
        if (!published.some(r => r.label === "Region Resource") || !published.some(r => r.label === "Orokin Cell")
            || published.some(r => r.trigger !== 1 || (r.label === "Region Resource" ? Math.abs(r.chance - .9742) > 1e-10
                : r.label === "Orokin Cell" ? Math.abs(r.chance - .0258) > 1e-10 : true)))
            throw new Error("Review quest boss resource table: " + sourceId);
        const cells = routes.filter(r => r.sourceId === sourceId && r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell");
        if (cells.length !== 1 || cells[0]!.availability !== "available"
            || !cells[0]!.evidence.some(e => e.sourceUrl === "https://wiki.warframe.com/w/" + region.page))
            throw new Error("Missing verified quest boss access: " + sourceId);
    }
    const tables = loadRetainedRegionalTables();
    if (!tables) throw new Error("Missing pinned quest boss regional resource sources.");
    const exportDir = new URL("../../external/warframe-public-export-plus/raw/", import.meta.url);
    const exportRegions: Parameters<typeof appendBossRegionalPayouts>[1]["exportRegions"] = JSON.parse(readFileSync(new URL("ExportRegions.json", exportDir), "utf8"));
    const dict: Record<string, string> = JSON.parse(readFileSync(new URL("dict.en.json", exportDir), "utf8"));
    const rowsByBoss: IndependentOpportunityOccurrence[] = [];
    appendBossRegionalPayouts(rowsByBoss, { ...tables, exportRegions, dict, resolver: regionalPayoutPathResolver(catalog), specialized: [] });
    const byBoss = Map.groupBy(rowsByBoss.filter(occ => occ.section === "RegionalQuestBossResourceSlots" && Object.hasOwn(regions, occ.sourceId)), occ => occ.sourceId);
    return Object.entries(regions).flatMap(([sourceId, { pool, tag }]) => {
        const slots = byBoss.get(sourceId);
        const expected = pools.pools[pool].length - 1;
        if (slots?.length !== expected || new Set(slots.map(occ => occ.canonicalId)).size !== expected) {
            throw new Error("Missing exact quest boss regional resource slots: " + sourceId);
        }
        if (sourceId === ORO && (exportRegions[tag]?.masteryReq !== 5 || exportRegions[tag].questReq || exportRegions[tag].questReqs?.length)) {
            throw new Error("Review the exported Oro access gate.");
        }
        return slots.map(occ => {
            const { regionalResourceEvidence: proof, canonicalId: rewardItemId, sourceNodeId, chance, triggerChance, entryFee } = occ;
            if (!proof || !rewardItemId || !sourceNodeId || chance === null || triggerChance == null || !proof.mission
                || sourceId === ORO && (proof.prerequisiteIds.length !== 1 || proof.prerequisiteIds[0] !== PR.MR_5)) {
                throw new Error("Missing exact quest boss encounter proof: " + sourceId);
            }
            const evidence = regionalPayoutEvidence(proof);
            evidence.push({ ...evidence[1]!, field: "Quest boss regional resource slot and outer roll" });
            if (sourceId === ORO) evidence.push({ source: "public-export", confidence: "verified", dataset: "Warframe Public Export: ExportRegions.json",
                locator: `ExportRegions.json#${tag}.masteryReq`, recordKey: tag, field: "Oro, Earth: Mastery Rank 5" });
            const selection = evidence[0]!;
            const hash = createHash("sha256").update(`${sourceId}|${rewardItemId}`).digest("hex").slice(0, 24);
            const inputs = entryFee?.consumed && entryFee.canonicalItemId ? [{ itemId: entryFee.canonicalItemId, count: entryFee.count }] : [];
            return AcquisitionRouteSchema.parse({
                id: `route:quest-boss-regional-resource/${hash}`, rewardItemId, sourceId, sourceKind: "enemy",
                rewardAlias: { value: occ.rawReward, scope: "exact-source", sourceDataset: selection.dataset,
                    rationale: "The published boss resource roll selects this documented regional payout.", evidence: selection },
                context: { nodeId: sourceNodeId, enemyId: sourceId, locationLabel: proof.locationLabel, tableId: proof.outerRoll.locator,
                    stageLabel: sourceId === ORO ? "Defeat Councilor Vay Hek on Oro" : occ.stage, availabilityWindow: occ.availabilityWindow },
                quantityMin: occ.parsed.quantity, quantityMax: occ.parsed.quantityMax ?? occ.parsed.quantity,
                chance: { kind: "conditional", value: chance, semantics: "table-slot", condition: "Regional selection after the boss resource roll",
                    trigger: { kind: "known", value: triggerChance, semantics: "independent-roll" } },
                inputs, inputDisposition: inputs.length ? "known" : "none", costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: proof.prerequisiteIds.map(sourcePrerequisiteGate),
                availability: "available", evidence,
            });
        });
    });
}
export function auditQuestBossRegionalResources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const expected = buildQuestBossRegionalResources(routes, rows, catalog);
    const actual = new Map(routes.filter(r => r.id.startsWith("route:quest-boss-regional-resource/")).map(r => [r.id, r]));
    if (actual.size !== expected.length || expected.some(r => JSON.stringify(actual.get(r.id)) !== JSON.stringify(r)))
        throw new Error("Quest boss regional resource routes changed.");
}
