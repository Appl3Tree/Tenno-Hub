import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditIcebind, buildIcebindReviews, ICEBIND_COMPLETION, ICEBIND_CRESTED, ICEBIND_FROZEN,
    normalizeIcebindRows, reconcileIcebind } from "../lib/icebindRewards";

const rows = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows as OfficialRow[];
const evidence = { source: "maintainer" as const, dataset: "test", confidence: "verified" as const };
const missing = new Set(["3 Day Affinity Booster", "3 Day Resource Drop Chance Booster", "3 Day Resource Booster",
    "3 Day Credit Booster", "Forma Bundle", "Archgun Riven Mod"]);
const templates: AcquisitionRoute[] = rows.filter(r => [ICEBIND_FROZEN, ICEBIND_CRESTED].includes(r.sourceId)
    && r.rotation === "A" && !missing.has(r.label)).map((r, i) => ({
    id: "route:test-" + i, rewardItemId: "items:/Lotus/Test/Item" + i,
    rewardAlias: { value: r.label, scope: "exact-source", sourceDataset: "test", rationale: "test", evidence },
    sourceId: r.sourceId, sourceKind: "other", context: {}, quantityMin: null, quantityMax: null,
    chance: { kind: "unknown", reason: "test" }, inputDisposition: "none", inputs: [],
    costsDisposition: "none", costs: [], prerequisitesDisposition: "unknown", prerequisites: [],
    availability: "unknown", evidence: [evidence],
}));
const catalog = Object.fromEntries([...templates.map(r => r.rewardItemId),
    "items:/Lotus/Types/Items/MiscItems/Kuva", "mods:/Lotus/Upgrades/Mods/Randomized/LotusArchgunRandomModRare",
    "items:/Lotus/Types/Items/MiscItems/RivenSplicer", "items:/Lotus/Upgrades/Skins/Liset/CryobellHoodOrnament",
    ...TIMED_BOOSTER_EFFECTS.map(effect => "items:" + effect.path)].map(id => [id, true]));

describe("Icebind chest rewards", () => {
    it("pins the published slots and handles only explicitly rebuilt rows", () => {
        expect(normalizeIcebindRows(rows).filter(r => r.handledCurated && [ICEBIND_FROZEN, ICEBIND_CRESTED].includes(r.sourceId))).toHaveLength(11);
        const changed = rows.map(r => r.sourceId === ICEBIND_FROZEN && r.label === "Forma" ? { ...r, chance: .17 } : r);
        expect(() => normalizeIcebindRows(changed)).toThrow();
    });
    it("separates guaranteed Kuva from additional rewards and preserves first-completion limits", () => {
        const result = reconcileIcebind(templates, rows, catalog);
        expect(() => auditIcebind(result.routes, rows, result.removed)).not.toThrow();
        expect(buildIcebindReviews(result.routes)).toHaveLength(33);
        const boosters = result.routes.filter(r => r.rewardDurationSeconds === 259200);
        expect(boosters).toHaveLength(4);
        expect(boosters.every(r => r.sourceId === ICEBIND_FROZEN && r.chance.kind === "known"
            && Math.abs(r.chance.value - .0563) < 1e-9)).toBe(true);
        const kuva = result.routes.filter(r => r.rewardItemId.endsWith("/Kuva"));
        expect(kuva).toHaveLength(6);
        expect(kuva.every(r => r.context.tableId?.endsWith("/kuva") && r.quantityMin === r.quantityMax)).toBe(true);
        expect(kuva.every(r => classifyRouteAvailability(r) === "rotational")).toBe(true);
        const first = result.routes.find(r => r.sourceId === ICEBIND_COMPLETION && r.context.stageLabel === "First completion")!;
        expect(classifyRouteAvailability(first)).toBe("unknown");
        expect(result.routes.find(r => r.sourceId === ICEBIND_FROZEN && r.rewardAlias.value === "200X Vosfor")?.quantityMin).toBe(200);
        expect(() => reconcileIcebind(templates, rows, {})).toThrow();
    });
});
