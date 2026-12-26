import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditIdentifiedModRewards, buildIdentifiedModReviews } from "../lib/identifiedModRewards";
import { resolveVerifiedOfficialIdentity, resolveVerifiedStandardModIdentity } from "../lib/officialRewardIdentityOverrides";
import { isActionableAcquisitionSource } from "../../src/domain/logic/sharedRequirementEngine";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rows: OfficialRow[] = readGzip("scripts/data/official-drop-rows.v1.json.gz").rows;
const dir = "public/data/acquisition-buckets/v1/";
const routes: AcquisitionRoute[] = [];
const fragments: AcquisitionRoute[] = [];
for (const file of readdirSync(dir).filter(f => f.endsWith(".gz"))) {
    for (const r of readGzip(dir + file).routes as AcquisitionRoute[]) {
        if (r.id.startsWith("route:tyana-fragment/")) fragments.push(r);
        else if (["data:vendor/deimos/otak", "data:node/sedna/tikoloshe", "data:node/mars/tyana-pass",
            "data:node/duviri/endless-tier-4", "data:node/duviri/endless-tier-6"].includes(r.sourceId)
            && ["Scorch", "Arcane Steadfast", "Seeker", "Retribution"].includes(r.rewardAlias.value)) routes.push(r);
    }
}

describe("identified mod reward contexts", () => {
    it("uses exact standard mod paths and excludes unrelated variants", () => {
        const standard = "mods:/Lotus/Upgrades/Mods/Pistol/WeaponPunctureDepthMod";
        expect(resolveVerifiedStandardModIdentity("Seeker", [standard])?.id).toBe(standard);
        expect(resolveVerifiedStandardModIdentity("Seeker", [standard + "Expert"])).toBeNull();
        const arcane = "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast";
        const row = rows.find(r => r.sourceId === "data:node/mars/tyana-pass" && r.label === "Arcane Steadfast")!;
        expect(resolveVerifiedOfficialIdentity("Arcane Steadfast", row, [arcane])?.id).toBe(arcane);
        expect(resolveVerifiedOfficialIdentity("Arcane Steadfast", { ...row, sourceId: "data:other" }, [arcane])).toBeNull();
    });
    it("preserves weekly, Mirror Defense and event contexts", () => {
        expect(routes).toHaveLength(7);
        expect(fragments).toHaveLength(8);
        auditIdentifiedModRewards([...routes, ...fragments], rows);
        expect(buildIdentifiedModReviews([...routes, ...fragments])).toHaveLength(15);
        expect(fragments.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(
            fragments
                .filter(r => r.context.difficulty === "Steel Path")
                .map(r => r.quantityMin)
                .sort((a, b) => a - b),
        ).toEqual([7, 7, 15, 15]);
        expect(routes.filter(r => r.sourceKind === "circuit").every(r => classifyRouteAvailability(r) === "rotational")).toBe(true);
        expect(routes.find(r => r.rewardAlias.value === "Arcane Steadfast")?.context.gameMode).toBe("Mirror Defense");
        const exchange = routes.find(r => r.sourceId === "data:vendor/deimos/otak")!;
        expect(exchange.inputs.map(i => i.count)).toEqual([60, 60]);
        expect(classifyRouteAvailability(exchange)).toBe("permanent");
        const scorch = routes.find(r => r.rewardAlias.value === "Scorch")!;
        expect(classifyRouteAvailability(scorch)).toBe("event-limited");
        expect(isActionableAcquisitionSource({ sourceId: scorch.sourceId, label: "Scorch", state: "available",
            availability: "event-limited" }, true)).toBe(false);
    });
    it("rejects a per-item guarantee detached from its alternating Remnant milestone", () => {
        const altered = fragments.map(r => r.context.stageLabel === "Citrine's Remnants"
            ? { ...r, context: { ...r.context, variant: "Collect 50 Citrine's Remnants to earn both fragments." } }
            : r);
        expect(() => auditIdentifiedModRewards([...routes, ...altered], rows)).toThrow(/Invalid Tyana Normal Citrine's Remnants fragment route/);
    });
});
