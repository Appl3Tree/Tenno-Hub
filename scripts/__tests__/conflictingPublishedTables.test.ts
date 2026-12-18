import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { annotateConflictingTables, auditConflictingTables, buildConflictingTableReviews } from "../lib/conflictingPublishedTables";
import type { OfficialRow } from "../lib/officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { describeAcquisitionChance } from "../../src/components/acquisition/acquisitionPresentation";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rawResources = JSON.parse(readFileSync("external/warframe-drop-data/raw/resourceByAvatar.json", "utf8"));
const rows = (readGzip("scripts/data/official-drop-rows.v1.json.gz") as { rows: OfficialRow[] }).rows;
const routes = (readGzip("public/data/acquisition-routes.v2.auto.json.gz") as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;

describe("conflicting published drop tables", () => {
    it("preserves the published resource rolls and unresolved variant access", () => {
        auditConflictingTables(routes, rows, rawResources);
        const reviews = buildConflictingTableReviews(routes);
        expect(reviews).toHaveLength(23);
        const juggernaut = routes.find(r => r.sourceId === "data:enemydrop/deimos-juggernaut" && r.rewardAlias.value === "Pherliac Pods Blueprint")!;
        expect(describeAcquisitionChance(juggernaut.chance)).toContain("intended chance");
        expect(juggernaut.evidence.some(e => e.dataset === "Warframe Hotfix 29.0.7")).toBe(true);
        const exo = routes.filter(r => r.sourceId === "data:resourcebyavatar/exo-butcher" && r.rewardAlias.value === "Tellurium");
        expect(exo.map(r => r.chance.kind === "conditional" && r.chance.trigger.kind === "known" ? r.chance.trigger.value : null).sort()).toEqual([.01, .07]);
        expect(exo.every(r => r.availability === "unknown" && r.context.variant?.includes("unconfirmed"))).toBe(true);
        const containers = routes.filter(r => r.sourceId === "data:resourcebyavatar/common-corpus-storage-container" && r.rewardAlias.value === "Nav Coordinate");
        expect(containers.map(r => r.chance.kind === "conditional" ? r.chance.value : null).sort()).toEqual([.2211, .2256]);
        expect(containers.every(r => r.availability === "unknown")).toBe(true);
    });
    it("rejects changed source data and duplicate routes", () => {
        const changed = rows.filter(r => !(r.sourceId === "data:enemydrop/deimos-juggernaut" && r.trigger === .05 && r.label === "Pherliac Pods Blueprint"));
        expect(() => annotateConflictingTables(routes, changed, rawResources)).toThrow();
        const exo = routes.find(r => r.sourceId === "data:resourcebyavatar/exo-butcher" && r.rewardAlias.value === "Tellurium")!;
        expect(() => annotateConflictingTables([...routes, exo], rows, rawResources)).toThrow();
    });
});
