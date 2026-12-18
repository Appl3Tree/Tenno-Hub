import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditSortie, buildSortieReviews, reconcileSortie } from "../lib/sortieRewards";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rows: OfficialRow[] = readGzip("scripts/data/official-drop-rows.v1.json.gz").rows;
const directory = "public/data/acquisition-buckets/v1/";
const routes: AcquisitionRoute[] = readdirSync(directory).filter(f => f.endsWith(".gz"))
    .flatMap(f => readGzip(directory + f).routes)
    .filter((r: AcquisitionRoute) => r.sourceId === "data:sortie");

describe("Sortie published rewards", () => {
    it("reconciles every catalog reward and keeps quantities and access consistent", () => {
        expect(routes).toHaveLength(16);
        expect(() => auditSortie(routes, rows)).not.toThrow();
        expect(buildSortieReviews(routes)).toHaveLength(16);
        expect(routes.find(r => r.rewardAlias.value === "Legendary Core")).toMatchObject({
            rewardItemId: "items:/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser",
            chance: { kind: "known", value: .0019 }
        });
        expect(routes.filter(r => r.rewardDurationSeconds === 259200)).toHaveLength(3);
        expect(routes.filter(r => r.rewardDurationSeconds === 259200).every(r =>
            r.chance.kind === "known" && r.chance.value === .0327)).toBe(true);
        for (const route of routes) {
            expect(classifyRouteAvailability(route)).toBe("rotational");
            expect(route.prerequisites.map(p => p.id)).toEqual(["quest_the_war_within", "mastery_rank_5"]);
            expect(route.quantityMin).toBe(route.rewardAlias.value === "6000X Kuva" ? 6000 : 1);
        }
    });
    it("rejects changed published rates and missing identities", () => {
        const changed = rows.map(row => row.sourceId === "data:sortie" && row.label === "Forma" ? { ...row, chance: .05 } : row);
        expect(() => reconcileSortie(routes, changed)).toThrow("Sortie reward table changed");
        expect(() => reconcileSortie(routes.slice(1), rows)).toThrow("Sortie item routes changed");
    });
    it("keeps the published Endo payout separate from item identities", () => {
        const buckets = readdirSync("public/data/currency-rewards/v1").filter(f => f.endsWith(".gz"));
        const rewards = buckets.flatMap(f => readGzip("public/data/currency-rewards/v1/" + f)["data:sortie"] ?? []);
        expect(rewards).toHaveLength(1);
        expect(rewards[0]).toMatchObject({ currencyId: "currency:endo", unitsPerBundle: 4000, availability: "rotational",
            chance: { kind: "known", value: .12 }, context: { availabilityWindow: "Daily reward" } });
    });
});
