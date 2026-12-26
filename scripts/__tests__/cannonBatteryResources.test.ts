import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditCannonBatteryResources, normalizeCannonBatteryResourceRows, reconcileCannonBatteryResources, reconcileScopedTicorPlate } from "../lib/cannonBatteryResources";
import { TICOR_ITEM, TICOR_SOURCES } from "../../src/domain/items/railjackTicorPlateScope";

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
    it("rejects a swap between same-odds slots in separate printed pools", () => {
        const corrupted = official.slice();
        const corpusIsos = corrupted.findIndex(r => r.sourceId === cannon && r.label === "Isos" && r.trigger === .75);
        const grineerGallos = corrupted.findIndex(r => r.sourceId === cannon && r.label === "Gallos Rods");
        [corrupted[corpusIsos], corrupted[grineerGallos]] = [corrupted[grineerGallos]!, corrupted[corpusIsos]!];
        expect(() => normalizeCannonBatteryResourceRows(corrupted)).toThrow("resource table identities changed");
    });
    it("retains both Ticor pools but grants access only to the verified Corpus pool", () => {
        const snapshot = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
        const raw = JSON.parse(readFileSync("external/warframe-drop-data/raw/resourceByAvatar.json", "utf8"));
        const bases = Object.keys(TICOR_SOURCES).map(sourceId => ({ ...route(sourceId, "Ticor Plate"), rewardItemId: TICOR_ITEM,
            context: { tableId: "json/Resources.json", enemyId: sourceId }, chance: { kind: "conditional" as const,
                value: .3794, condition: "Source drop roll", semantics: "table-slot" as const,
                trigger: { kind: "known" as const, value: .75, semantics: "independent-roll" as const } } }));
        const split = reconcileScopedTicorPlate(bases, snapshot.rows, snapshot.sha256, raw);
        for (const [sourceId, source] of Object.entries(TICOR_SOURCES)) {
            const matching = split.filter(r => r.sourceId === sourceId);
            expect(matching.map(r => [r.context.tableId?.split("/").at(-1), r.availability, r.quantityMin, r.quantityMax])).toEqual([
                [`table:${source!.corpus}`, "available", null, null], [`table:${source!.other}`, "unknown", null, null],
            ]);
        }
        const altered = snapshot.rows.slice();
        altered[43534] = { ...altered[43534], label: "Cubic Diodes" };
        expect(() => reconcileScopedTicorPlate(bases, altered, snapshot.sha256, raw)).toThrow("resource identity");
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
