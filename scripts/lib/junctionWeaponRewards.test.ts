import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { acquisitionRouteGroup } from "../../src/components/acquisition/acquisitionPresentation";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditJunctionWeaponRewards, buildBurstonQuestReward, buildJunctionWeaponRewards } from "./junctionWeaponRewards";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const catalog = new Proxy({}, { get: () => true });
describe("Junction and quest weapon rewards", () => {
    it("distinguishes built weapons from blueprint grants and preserves one-time access", () => {
        auditJunctionWeaponRewards(routes, catalog);
        const expected = buildJunctionWeaponRewards(catalog);
        expect(expected).toHaveLength(13);
        expect(expected.slice(0, 3).map(r => r.rewardAlias.value)).toEqual(["Furis", "Boltor", "Fragor"]);
        expect(expected.slice(3).every(r => r.rewardAlias.value.endsWith(" Blueprint"))).toBe(true);
        expect(expected.every(r => acquisitionRouteGroup(r) === "limited")).toBe(true);
        expect(buildBurstonQuestReward(catalog).prerequisites).toEqual([{ kind: "quest", id: PR.VORS_PRIZE }]);
    });
    it("rejects a duplicate or missing grant", () => {
        const grant = buildJunctionWeaponRewards(catalog)[0]!;
        expect(() => auditJunctionWeaponRewards([...routes, grant], catalog)).toThrow();
        expect(() => auditJunctionWeaponRewards(routes.filter(r => r.id !== grant.id), catalog)).toThrow();
    });
});
