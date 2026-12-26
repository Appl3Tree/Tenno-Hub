import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import pools from "../data/region-resource-pools.v1.json";
import { auditRegionalEnemyResourceRoutes, buildRegionalEnemyResourceRoutes } from "../lib/regionalEnemyResourceRoutes";
import type { OfficialRow } from "../lib/officialDropTables";

const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString()) as {
    rows: OfficialRow[]; sha256: string };
const catalog = Object.fromEntries(Object.values(pools.ids).map(path => ["items:/Lotus/Types/" + path, {}]));

describe("regional enemy resource rolls", () => {
    it("uses the exact enemy roll and regional selection separately", () => {
        const routes = buildRegionalEnemyResourceRoutes(official.rows, catalog, SOURCE_INDEX_BASE, official.sha256);
        const machinist = routes.find(r => r.sourceId === "data:resourcebyavatar/machinist" && r.rewardItemId.endsWith("/ConcentratedGas"));
        expect(machinist).toMatchObject({ quantityMin: 5, quantityMax: 10, context: { locationLabel: "Jupiter" },
            chance: { kind: "conditional", trigger: { kind: "known", value: 0.07 } } });
        expect(machinist?.chance.kind === "conditional" ? machinist.chance.value : 0).toBeCloseTo(0.1106);
        const drekar = routes.find(r => r.sourceId === "data:resourcebyavatar/drekar-lancer" && r.rewardItemId.endsWith("/PolymerBundle"));
        const kuva = routes.find(r => r.sourceId === "data:resourcebyavatar/kuva-heavy-gunner" && r.rewardItemId.endsWith("/Salvage"));
        expect(drekar?.context.locationLabel).toBe("Uranus");
        expect(kuva?.context.locationLabel).toBe("Kuva Fortress");
        expect(drekar?.chance.kind === "conditional" ? drekar.chance.value : 0).toBeCloseTo(0.3794);
        expect(kuva?.chance.kind === "conditional" ? kuva.chance.value : 0).toBeCloseTo(0.7588);
        const nullifier = routes.find(r => r.sourceId === "data:resourcebyavatar/corrupted-nullifier");
        expect(nullifier?.context.stageLabel).toContain("level 30+");
        expect(nullifier?.prerequisites).toContainEqual({ kind: "node", id: "junction_earth_mars" });
        const ranger = routes.find(r => r.sourceId === "data:resourcebyavatar/vapos-tech-ranger" && r.rewardItemId.endsWith("/Salvage"));
        expect(ranger?.chance).toMatchObject({ kind: "conditional", trigger: { kind: "known", value: 0.15 } });
        const ballista = routes.filter(r => r.sourceId === "data:resourcebyavatar/ballista" && r.rewardItemId.endsWith("/Salvage"));
        expect(ballista.map(r => r.context.locationLabel).sort()).toEqual(["Mars", "Sedna"]);
        const frontier = routes.find(r => r.sourceId === "data:resourcebyavatar/frontier-lancer" && r.rewardItemId.endsWith("/Neurode"));
        expect(frontier).toMatchObject({ quantityMin: 1, quantityMax: 1, context: { locationLabel: "Earth" },
            chance: { kind: "conditional", trigger: { kind: "known", value: 0.07 } } });
        expect(frontier?.chance.kind === "conditional" ? frontier.chance.value : 0).toBeCloseTo(0.0201);
        expect(frontier?.evidence).toContainEqual(expect.objectContaining({ sourceUrl: "https://wiki.warframe.com/w/Lancer" }));
        expect(routes.filter(r => r.sourceId === "data:resourcebyavatar/frontier-bailiff")).toHaveLength(4);
        const tusk = routes.find(r => r.sourceId === "data:resourcebyavatar/tusk-lancer" && r.rewardItemId.endsWith("/Ferrite"));
        expect(tusk).toMatchObject({ quantityMin: 50, quantityMax: 100, context: { locationLabel: "Plains of Eidolon" },
            chance: { kind: "conditional", trigger: { kind: "known", value: 0.07 } } });
        expect(tusk?.evidence).toContainEqual(expect.objectContaining({ sourceUrl: "https://wiki.warframe.com/w/Lancer" }));
        const hellion = routes.filter(r => r.sourceId === "data:resourcebyavatar/tusk-hellion");
        expect(hellion).toHaveLength(4);
        expect(hellion.map(classifyRouteAvailability)).toEqual(Array(4).fill("permanent"));
        expect(hellion[0]?.evidence[0]?.field).toContain("identical published rows consolidated");
        expect(new Set(routes.map(r => r.id)).size).toBe(routes.length);
        expect(routes.filter(r => r.sourceId === "data:resourcebyavatar/butcher" && r.rewardItemId.endsWith("/Salvage")))
            .toHaveLength(1);
        expect(routes.filter(r => r.sourceId === "data:resourcebyavatar/butcher" && r.rewardItemId.endsWith("/PolymerBundle"))
            .map(r => r.context.locationLabel).sort()).toEqual(["Mercury", "Uranus"]);
        const butcher = routes.find(r => r.sourceId === "data:resourcebyavatar/butcher" && r.rewardItemId.endsWith("/Salvage"));
        expect(butcher).toMatchObject({ quantityMin: 75, quantityMax: 150,
            context: { locationLabel: "Sedna", enemyId: "data:resourcebyavatar/butcher" },
            chance: { kind: "conditional", value: 0.3872, trigger: { kind: "known", value: 0.07 } } });
        expect(classifyRouteAvailability(butcher!)).toBe("permanent");
        expect(butcher?.context.stageLabel).toContain("non-Survival");
        auditRegionalEnemyResourceRoutes(routes, official.rows, catalog, SOURCE_INDEX_BASE, official.sha256);
        expect(() => auditRegionalEnemyResourceRoutes(routes.slice(1), official.rows, catalog, SOURCE_INDEX_BASE, official.sha256)).toThrow();
    });
    it.each([
        ["tusk-elite-lancer", "Defeat the enemy where it spawns"],
        ["tusk-mortar-bombard", "Defeat the enemy where it spawns"],
        ["tusk-predator", "Defeat the enemy where it spawns"],
        ["tusk-roller", "Defeat the enemy where it spawns"],
        ["tusk-shield-dargyn", "Defeat the enemy where it spawns"],
        ["tusk-dargyn", "Defeat the enemy during the day"],
    ])("requires the exact Plains encounter for %s", (enemy, stageLabel) => {
        const routes = buildRegionalEnemyResourceRoutes(official.rows, catalog, SOURCE_INDEX_BASE, official.sha256)
            .filter(r => r.sourceId === `data:resourcebyavatar/${enemy}`);
        expect(routes.map(r => r.rewardItemId).sort()).toEqual([
            "items:/Lotus/Types/Items/MiscItems/Ferrite", "items:/Lotus/Types/Items/MiscItems/Neurode",
            "items:/Lotus/Types/Items/MiscItems/Rubedo", "items:/Lotus/Types/Items/Research/ChemFragment",
        ]);
        const ferrite = routes.find(r => r.rewardItemId.endsWith("/Ferrite"));
        expect(ferrite).toMatchObject({ quantityMin: 50, quantityMax: 100,
            context: { locationLabel: "Plains of Eidolon", stageLabel }, chance: { kind: "conditional",
                trigger: { kind: "known", value: .07 } } });
        expect(ferrite?.chance.kind === "conditional" && ferrite.chance.value).toBeCloseTo(.3794, 12);
    });
    it("rejects a refreshed official snapshot until the native lists are reviewed", () => {
        expect(() => buildRegionalEnemyResourceRoutes(official.rows, catalog, SOURCE_INDEX_BASE, "changed")).toThrow();
    });
    it("rejects changed official enemy rolls", () => {
        const changed = official.rows.map(r => r.sourceId === "data:resourcebyavatar/butcher"
            && r.section === "Resource Drops by Source" ? { ...r, trigger: 0.08 } : r);
        expect(() => buildRegionalEnemyResourceRoutes(changed, catalog, SOURCE_INDEX_BASE, official.sha256)).toThrow();
        const missingDuplicate = official.rows.filter((r, i, all) => r.sourceId !== "data:resourcebyavatar/tusk-hellion"
            || all.findIndex(x => x.sourceId === r.sourceId && x.section === r.section) === i);
        expect(() => buildRegionalEnemyResourceRoutes(missingDuplicate, catalog, SOURCE_INDEX_BASE, official.sha256)).toThrow();
        const changedRanger = official.rows.map(r => r.sourceId === "data:resourcebyavatar/vapos-tech-ranger"
            && r.section === "Resource Drops by Source" ? { ...r, trigger: 0.07 } : r);
        expect(() => buildRegionalEnemyResourceRoutes(changedRanger, catalog, SOURCE_INDEX_BASE, official.sha256)).toThrow();
        const differentTable = [...official.rows, {
            section: "Resource Drops by Source", sourceId: "data:resourcebyavatar/butcher",
            label: "Orokin Cell", chance: .0258, trigger: .07,
        }];
        expect(() => buildRegionalEnemyResourceRoutes(differentTable, catalog, SOURCE_INDEX_BASE, official.sha256))
            .toThrow("Review regional enemy table: data:resourcebyavatar/butcher");
    });
});
