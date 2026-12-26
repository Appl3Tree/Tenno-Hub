import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { acquisitionRouteGroup } from "../../src/components/acquisition/acquisitionPresentation";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditJunctionWeaponRewards } from "./junctionWeaponRewards";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const catalog = FULL_CATALOG.recordsById;
const junctions = routes.filter(r => r.id.startsWith("route:junction-weapon-reward/"));
const burston = routes.find(r => r.id === "route:vors-prize/burston-blueprint")!;

describe("Junction and quest weapon rewards", () => {
    it("distinguishes built weapons from blueprint grants and preserves one-time access", () => {
        auditJunctionWeaponRewards(routes, catalog);
        expect(junctions).toHaveLength(13);
        expect(junctions.filter(r => !r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/")).map(r => r.rewardAlias.value).sort())
            .toEqual(["Boltor", "Fragor", "Furis"]);
        expect(junctions.every(r => acquisitionRouteGroup(r) === "limited")).toBe(true);
        expect(burston).toMatchObject({ repeatability: "one-time", prerequisites: [{ kind: "quest", id: PR.VORS_PRIZE }] });
        expect(acquisitionRouteGroup(burston)).toBe("limited");
    });
    it("requires the first-playthrough epilogue and its exported blueprint attachment", () => {
        const wrongStage = routes.map(r => r === burston ? { ...r, context: { ...r.context, stageLabel: "First Earth mission" } } : r);
        expect(() => auditJunctionWeaponRewards(wrongStage, catalog)).toThrow("Junction weapon reward changed: route:vors-prize/burston-blueprint");
        const withoutAttachment = routes.map(r => r === burston ? { ...r, evidence: r.evidence.filter(e => e.source !== "public-export") } : r);
        expect(() => auditJunctionWeaponRewards(withoutAttachment, catalog)).toThrow("Junction weapon reward changed: route:vors-prize/burston-blueprint");
    });
    it("rejects duplicate grants, missing grants and replay-farmable quest rewards", () => {
        const grant = junctions.find(r => r.id === "route:junction-weapon-reward/venus")!;
        expect(() => auditJunctionWeaponRewards([...routes, { ...grant, id: "duplicate-venus-grant" }], catalog)).toThrow();
        expect(() => auditJunctionWeaponRewards(routes.filter(r => r.id !== grant.id), catalog)).toThrow();
        expect(() => auditJunctionWeaponRewards(routes.map(r => r === burston ? { ...r, repeatability: "repeatable" } : r), catalog))
            .toThrow("Junction weapon reward changed: route:vors-prize/burston-blueprint");
    });
});
