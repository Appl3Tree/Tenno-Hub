import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ABYSSAL_SOURCE, auditAbyssalVainthorn, buildAbyssalReviews, normalizeAbyssalRows, VAINTHORN } from "../lib/abyssalVainthorn";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rows: OfficialRow[] = readGzip("scripts/data/official-drop-rows.v1.json.gz").rows;
const directory = "public/data/acquisition-buckets/v1/";
const routes: AcquisitionRoute[] = readdirSync(directory).filter(f => f.endsWith(".gz"))
    .flatMap(f => readGzip(directory + f).routes)
    .filter((r: AcquisitionRoute) => r.sourceId === ABYSSAL_SOURCE && r.rewardItemId === VAINTHORN);

describe("Abyssal Zone Vainthorn", () => {
    it("keeps Normal and Steel Path outcomes separate", () => {
        expect(() => auditAbyssalVainthorn(routes, rows)).not.toThrow();
        expect(buildAbyssalReviews(routes)).toHaveLength(6);
        expect(routes.filter(r => r.context.difficulty === "Normal").map(r => r.quantityMin).sort((a,b) => a! - b!)).toEqual([6,7,8]);
        const steel = routes.filter(r => r.context.difficulty === "Steel Path");
        expect(steel.map(r => r.quantityMin).sort((a,b) => a! - b!)).toEqual([8,11,12]);
        expect(steel.every(r => r.chance.kind === "unknown" && classifyRouteAvailability(r) === "permanent")).toBe(true);
    });
    it("rejects changes to the published Normal distribution", () => {
        const changed = rows.map(r => r.sourceId === ABYSSAL_SOURCE && r.label === "7X Vainthorn" ? { ...r, chance: .5 } : r);
        expect(() => normalizeAbyssalRows(changed)).toThrow("Abyssal Zone Vainthorn table changed");
    });
    it("does not treat Scaldra Gas Cans as inventory rewards", () => {
        const reviews = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/source-gap-reviews.v1.json", "utf8")).reviews;
        const gas = reviews.filter((r: {evidence: Array<{scope: string}>}) => r.evidence.some(e => e.scope === "Scaldra gas carrier guarantees a Gas Can"));
        expect(gas).toHaveLength(2);
        expect(gas.every((r: {status: string; disposition: string}) => r.status === "verified" && r.disposition === "mission-local pickup")).toBe(true);
    });
});
