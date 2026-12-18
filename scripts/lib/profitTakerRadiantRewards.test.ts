import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditProfitTakerRadiantRewards, reconcileProfitTakerRadiantRewards } from "./profitTakerRadiantRewards";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const routes = readGzip("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes as AcquisitionRoute[];
const rows = readGzip("scripts/data/official-drop-rows.v1.json.gz").rows;
const definitions = JSON.parse(readFileSync("external/warframe-items/raw/Relics.json", "utf8"));
const raw = JSON.parse(readFileSync("external/warframe-drop-data/raw/solarisBountyRewards.json", "utf8"));

describe("Profit-Taker Radiant rewards", () => {
    it("links all eight phase rewards to exact identities and published slots", () => {
        auditProfitTakerRadiantRewards(routes, rows, definitions, raw);
        const selected = routes.filter(r => r.evidence.some(e => e.dataset === "WFCD: Profit-Taker phase reward slots"));
        expect(selected).toHaveLength(8);
        expect(selected.every(r => r.context.refinement === "radiant" && r.inputs.length === 0)).toBe(true);
        expect(selected.filter(r => r.context.stageLabel === "Subsequent Completions")).toHaveLength(2);
    });
    it("rejects an incorrect phase identity or modified source chance", () => {
        const selected = routes.find(r => r.evidence.some(e => e.dataset === "WFCD: Profit-Taker phase reward slots"))!;
        expect(() => reconcileProfitTakerRadiantRewards(routes.map(r => r === selected
            ? { ...r, rewardItemId: "items:incorrect" } : r), rows, definitions, raw)).toThrow();
        const changed = structuredClone(raw);
        changed.solarisBountyRewards.find((x: { bountyLevel: string }) => x.bountyLevel.includes("PROFIT-TAKER - PHASE 1")).rewards.C
            .find((x: { itemName: string }) => x.itemName.endsWith("(Radiant)")).chance = 99;
        expect(() => reconcileProfitTakerRadiantRewards(routes, rows, definitions, changed)).toThrow();
    });
});
