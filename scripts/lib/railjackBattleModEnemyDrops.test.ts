import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildRailjackBattleEnemyReviews, matchesReviewedRailjackBattleModPool, reconcileRailjackBattleEnemyDrops, reconcileScopedOrmBasiliskSupportMods } from "./railjackBattleModEnemyDrops";
import { scopedCannonBatteryModTableId } from "./officialModTableCrosswalk";

const snapshot = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const crosswalk = snapshot("scripts/data/acquisition-overhaul/railjack-battle-enemy-crosswalk.v1.auto.json.gz");
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz");
const wiki = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/railjack-battle-mod-wiki-tables.v1.json", "utf8"));
const current = snapshot("public/data/acquisition-routes.v2.auto.json.gz");

describe("Railjack Battle mod enemy drops", () => {
    it("keeps independent triggers and separates corroborated sources from ambiguous variants", () => {
        const result = reconcileRailjackBattleEnemyDrops(crosswalk.previous, official.rows, wiki, official.sha256);
        expect(result.supported).toBe(45);
        expect(result.routes.every(r => r.quantityMin === 1 && r.quantityMax === 1
            && r.chance.kind === "conditional" && r.chance.trigger.kind === "known" && r.chance.trigger.value === .15)).toBe(true);
        expect(result.routes.filter(r => classifyRouteAvailability(r) === "permanent")).toHaveLength(45);
        expect(buildRailjackBattleEnemyReviews(current.acquisitionRoutes)).toHaveLength(110);
    });
    it("corroborates the Wiki-pinned pool without confirming its same-named sibling", () => {
        const { routes } = reconcileRailjackBattleEnemyDrops(crosswalk.previous, official.rows, wiki, official.sha256);
        for (const route of routes) AcquisitionRouteSchema.parse(route);
        for (const [source, mod, tableId, slot, chance, sibling] of [
            ["Elite Exo Flak", "Shatter Burst", "3d8f5fba1479f19ae32b13a541cde179", 0, .3455, "f8dc81bf693ec69b41c49562883fa155"],
            ["Elite Exo Flak", "Particle Ram", "3d8f5fba1479f19ae32b13a541cde179", 5, .0137, "f8dc81bf693ec69b41c49562883fa155"],
            ["Corpus Ramsled", "Shatter Burst", "fdf517284be5c465bed4268ee6116a7f", 0, .3553, "38bc0c5d34d2f6aaf7618da8e192ba46"],
        ] as const) {
            const exact = routes.find(r => r.rewardAlias.value === mod && r.context.tableId === `enemyModTables/${source}/${tableId}`);
            const unresolved = routes.find(r => r.rewardAlias.value === mod && r.context.tableId === `enemyModTables/${source}/${sibling}`);
            expect(exact).toMatchObject({ availability: "available", quantityMin: 1, quantityMax: 1,
                chance: { value: chance, trigger: { value: .15 } } });
            expect(exact?.evidence).toContainEqual(expect.objectContaining({ source: "official", sourceRevision: `sha256:${official.sha256}`,
                recordKey: tableId, locator: `Mod Drops by Source :: ${source} :: row[${slot}]` }));
            expect(unresolved).toMatchObject({ availability: "unknown" });
        }
    });
    it("adds the verified Orm Basilisk support pool and retains the same-rate alternate as unknown", () => {
        const sourceId = "data:enemymod/orm-basilisk";
        const template = crosswalk.previous.find((r: { sourceId: string }) => r.sourceId === sourceId);
        const raw = { ...template, id: "route:orm-basilisk/flow-burn", rewardAlias: { ...template.rewardAlias, value: "Flow Burn" },
            rewardItemId: "mods:/Lotus/Upgrades/Mods/Railjack/Tactical/CrewShipAfterBurnersAbilityCard", availability: "unknown",
            context: { ...template.context, tableId: "enemyModTables/Orm Basilisk/2e00dbf5da87f8b283c07b1c4e895d59" },
            chance: { ...template.chance, value: .1106 },
        };
        const [retained, exact] = reconcileScopedOrmBasiliskSupportMods([raw], official.rows, official.sha256).map(route => AcquisitionRouteSchema.parse(route));
        expect(retained).toMatchObject({ id: raw.id, availability: "unknown", quantityMin: 1, quantityMax: 1,
            context: { tableId: raw.context.tableId }, chance: { value: .1106, trigger: { value: .15 } } });
        expect(retained?.evidence).toContainEqual(expect.objectContaining({ source: "official",
            recordKey: "2e00dbf5da87f8b283c07b1c4e895d59", locator: "Mod Drops by Source :: Orm Basilisk :: row[4]" }));
        expect(exact).toMatchObject({ availability: "available", quantityMin: 1, quantityMax: 1,
            context: { tableId: "enemyModTables/Orm Basilisk/35338277b83c37b9e4cd892ba6bdb3da" },
            chance: { value: .1106, trigger: { value: .15 } } });
        expect(exact?.id).not.toBe(raw.id);
        expect(classifyRouteAvailability(retained!)).toBe("unknown");
        expect(classifyRouteAvailability(exact!)).toBe("permanent");
        expect(exact?.evidence).toContainEqual(expect.objectContaining({ source: "official", sourceRevision: `sha256:${official.sha256}`,
            recordKey: "35338277b83c37b9e4cd892ba6bdb3da",
            locator: "Mod Drops by Source :: Orm Basilisk :: row[4]" }));
    });
    it("retains distinct Cannon Battery pool references and rejects a stale row", () => {
        const sourceId = "data:enemymod/cannon-battery";
        const template = (crosswalk.previous as AcquisitionRoute[])
            .find(r => r.sourceId === sourceId && r.rewardAlias.value === "Shatter Burst")!;
        const first = scopedCannonBatteryModTableId(official.rows[36530].tableFingerprint);
        const second = scopedCannonBatteryModTableId(official.rows[36537].tableFingerprint);
        const restored = [first, second].map(table => ({ ...template, id: `route:${table}`,
            context: { ...template.context, tableId: `enemyModTables/Cannon Battery/${table}` } }));
        const { routes } = reconcileRailjackBattleEnemyDrops(restored, official.rows, wiki, official.sha256);
        expect(routes.map(r => [r.context.tableId, r.availability, r.evidence.at(-1)?.recordKey])).toEqual([
            [`enemyModTables/Cannon Battery/${first}`, "unknown", first], [`enemyModTables/Cannon Battery/${second}`, "unknown", second],
        ]);
        const corrupt = official.rows.slice();
        corrupt[36542] = { ...corrupt[36542], label: "Defensive Fire" };
        expect(() => reconcileRailjackBattleEnemyDrops(restored, corrupt, wiki, official.sha256)).toThrow("Review Railjack enemy pool");
    });
    it.each([
        [36531, "Tactical/BreachRepair", "Breach Quanta", .2529],
        [36533, "Engineering/LavanEngineerMatrix", "Orgone Tuning Matrix", .1106],
        [36534, "Tactical/CrewShipAfterBurnersAbilityCard", "Flow Burn", .1106],
        [36536, "Gunnery/ZektiFreeSuperWeaponAmmo", "Artillery Cheap Shot", .0101],
        [36537, "Abilities/CrewShipThumperAbilityCard", "Shatter Burst", .2529],
        [36539, "Tactical/FireExtinguish", "Fire Suppression", .2529],
    ] as const)("retains Cannon Battery DE row %s as distinct from its equal-rate sibling", (missing, leaf, label, value) => {
        const sourceId = "data:enemymod/cannon-battery";
        const rewardItemId = `mods:/Lotus/Upgrades/Mods/Railjack/${leaf}`;
        const template = (crosswalk.previous as AcquisitionRoute[]).find(r => r.sourceId === sourceId && r.rewardAlias.value === "Shatter Burst")!;
        const other = missing < 36537 ? missing + 7 : missing - 7;
        const existingTable = scopedCannonBatteryModTableId(official.rows[other].tableFingerprint);
        const shipped = { ...template, rewardItemId, rewardAlias: { ...template.rewardAlias, value: label },
            context: { ...template.context, tableId: `enemyModTables/Cannon Battery/${existingTable}` },
            chance: { kind: "conditional", semantics: "table-slot", value, condition: "Source mod drop roll",
                trigger: { kind: "known", semantics: "independent-roll", value: .15 } } } as const;
        const { routes } = reconcileRailjackBattleEnemyDrops([shipped], official.rows, wiki, official.sha256);
        const fingerprint = official.rows[missing].tableFingerprint;
        const expectedTable = scopedCannonBatteryModTableId(fingerprint);
        const added = routes.find(r => r.context.tableId === `enemyModTables/Cannon Battery/${expectedTable}`);
        expect(added).toMatchObject({ availability: "unknown", quantityMin: 1, quantityMax: 1,
            chance: { kind: "conditional", value, trigger: { value: .15 } } });
        expect(added?.id).not.toBe(shipped.id);
        const occ = { sourceId, canonicalId: rewardItemId, rawReward: label, rowIndex: missing, sourceTableId: expectedTable,
            tableFingerprint: fingerprint };
        expect(matchesReviewedRailjackBattleModPool(occ, added!)).toBe(true);
        expect(matchesReviewedRailjackBattleModPool(occ, routes.find(r => r.id === shipped.id)!)).toBe(false);
    });
    it("rejects a changed official trigger", () => {
        const first = crosswalk.previous[0];
        const altered = official.rows.map((r: { sourceId: string; label: string }) =>
            r.sourceId === first.sourceId && r.label === first.rewardAlias.value ? { ...r, trigger: .5 } : r);
        expect(() => reconcileRailjackBattleEnemyDrops(crosswalk.previous, altered, wiki, official.sha256)).toThrow();
    });
});
