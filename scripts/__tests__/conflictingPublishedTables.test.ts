import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { annotateConflictingTables, auditConflictingTables, buildConflictingTableReviews } from "../lib/conflictingPublishedTables";
import type { OfficialRow } from "../lib/officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { describeAcquisitionChance } from "../../src/components/acquisition/acquisitionPresentation";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rows = (readGzip("scripts/data/official-drop-rows.v1.json.gz") as { rows: OfficialRow[] }).rows;
const routes = (readGzip("public/data/acquisition-routes.v2.auto.json.gz") as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;

describe("conflicting published drop tables", () => {
    it("keeps the twelve rates unresolved and exposes their published alternatives", () => {
        auditConflictingTables(routes, rows);
        const reviews = buildConflictingTableReviews(routes);
        expect(reviews).toHaveLength(12);
        const juggernaut = routes.find(r => r.sourceId === "data:enemydrop/deimos-juggernaut" && r.rewardAlias.value === "Pherliac Pods Blueprint")!;
        expect(describeAcquisitionChance(juggernaut.chance)).toContain("intended chance");
        expect(juggernaut.evidence.some(e => e.dataset === "Warframe Hotfix 29.0.7")).toBe(true);
        const exo = routes.find(r => r.sourceId === "data:resourcebyavatar/exo-butcher" && r.rewardAlias.value === "Tellurium")!;
        expect(describeAcquisitionChance(exo.chance)).toContain("7% and 1%");
        expect(exo.availability).toBe("unknown");
    });
    it("rejects changed source data and duplicate routes", () => {
        const changed = rows.filter(r => !(r.sourceId === "data:enemydrop/deimos-juggernaut" && r.trigger === .05 && r.label === "Pherliac Pods Blueprint"));
        expect(() => annotateConflictingTables(routes, changed)).toThrow();
        const exo = routes.find(r => r.sourceId === "data:resourcebyavatar/exo-butcher" && r.rewardAlias.value === "Tellurium")!;
        expect(() => annotateConflictingTables([...routes, exo], rows)).toThrow();
    });
});
