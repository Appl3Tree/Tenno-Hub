import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditCannonBatteryResources, normalizeCannonBatteryResourceRows, reconcileCannonBatteryResources } from "../lib/cannonBatteryResources";

const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows as OfficialRow[];
const cannon = "data:resourcebyavatar/cannon-battery";
const bladeswarm = "data:resourcebyavatar/bladeswarm-cannon-battery";
const dreg = "data:resourcebyavatar/dreg";

function route(sourceId: string, label: string): AcquisitionRoute {
    const id = sourceId + "/" + label;
    const evidence = { source: "wfcd" as const, dataset: "test", confidence: "verified" as const };
    return { id, sourceId, rewardItemId: "items:/Lotus/Test/" + label, sourceKind: "enemy",
        context: { enemyId: sourceId, tableId: "test/" + sourceId },
        rewardAlias: { value: label, scope: "exact-source", sourceDataset: "test", rationale: "test", evidence },
        quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "test" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown", evidence: [evidence] };
}

describe("Cannon Battery resource variants", () => {
    it("keeps only the distinct official table under Cannon Battery without shifting indexes", () => {
        const rows = normalizeCannonBatteryResourceRows(official);
        expect(rows).toHaveLength(official.length);
        const active = rows.filter(r => r.sourceId === cannon && r.section === "Resource Drops by Source" && !r.suppressedDuplicate);
        expect(active.map(r => r.label).sort()).toEqual(["Aucrux Capacitors", "Carbides", "Isos", "Ticor Plate"]);
        expect(active.every(r => r.trigger === .8)).toBe(true);
        expect(() => normalizeCannonBatteryResourceRows(official.filter(r => !(r.sourceId === dreg && r.label === "Komms")))).toThrow();
    });
    it("removes misattributed resources and preserves the canonical target identities", () => {
        const routes = [
            ...["Cubic Diodes", "Gallos Rods", "Komms", "Carbides", "Ticor Plate", "Aucrux Capacitors"].map(label => route(cannon, label)),
            route(bladeswarm, "Cubic Diodes"), route(dreg, "Gallos Rods"), route(dreg, "Komms"),
        ];
        const catalog = { "items:/Lotus/Types/Items/RailjackMiscItems/IsosRailjackItem": { displayName: "Isos" } };
        const result = reconcileCannonBatteryResources(routes, catalog);
        expect(result.removed).toHaveLength(3);
        expect(() => auditCannonBatteryResources(result.routes, official, result.removed)).not.toThrow();
        expect(() => reconcileCannonBatteryResources(routes.slice(1), catalog)).toThrow();
    });
});
