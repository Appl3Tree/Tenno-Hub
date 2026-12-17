import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildRetiredRelicOpeningRoutes, MESO_V20_ID } from "../lib/retiredRelicOpeningRoutes";

const rows = JSON.parse(readFileSync("external/warframe-items/raw/Relics.json", "utf8")) as Array<{
    name: string; uniqueName: string; rewards: Array<{ item: { uniqueName: string } }>;
}>;
const selected = rows.filter(row => /^Meso V20 (Intact|Exceptional|Flawless|Radiant)$/.test(row.name));
const catalog = Object.fromEntries(selected.flatMap(row => [row.uniqueName, ...row.rewards.map(reward => reward.item.uniqueName)])
    .map(path => ["items:" + path, {}]));

describe("retired Meso V20 opening tables", () => {
    it("preserves four owned-relic tables and their distinct reward quantities", () => {
        const routes = buildRetiredRelicOpeningRoutes(rows, catalog);
        expect(routes).toHaveLength(24);
        expect(routes.every(route => route.context.baseRelicId === MESO_V20_ID && route.sourceId === "data:relic/meso/v20")).toBe(true);
        expect(routes.filter(route => route.quantityMin === 2)).toHaveLength(4);
        expect(routes.filter(route => route.rewardAlias.value === "Vadarya Prime Blueprint")).toHaveLength(4);
        expect(routes.every(route => route.inputs.length === 1 && route.evidence.some(e => e.source === "official"))).toBe(true);
        for (const refinement of ["intact", "exceptional", "flawless", "radiant"]) {
            const chance = routes.filter(route => route.context.refinement === refinement)
                .reduce((sum, route) => sum + (route.chance.kind === "known" ? route.chance.value : 0), 0);
            expect(chance).toBeCloseTo(1, 3);
        }
    });
    it("requires renewed research when the pinned source or identities change", () => {
        expect(() => buildRetiredRelicOpeningRoutes([], catalog)).toThrow("snapshot changed");
        expect(() => buildRetiredRelicOpeningRoutes(rows, {})).toThrow("snapshot changed");
    });
});
