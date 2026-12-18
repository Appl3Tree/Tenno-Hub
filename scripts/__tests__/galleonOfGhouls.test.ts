import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditGalleon, buildGalleonReviews, GALLEON, normalizeGalleonRows, reconcileGalleon } from "../lib/galleonOfGhouls";

const rows = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows as OfficialRow[];
const items = [
    "GrnChainSawTonfaBlade", "GrnChainSawTonfaHandle", "MortiforShieldAndSwordBlade",
    "MortiforShieldAndSwordGuard", "MortiforShieldAndSwordHandle",
].map(x => "items:/Lotus/Types/Recipes/Weapons/WeaponParts/" + x);
const evidence = { source: "maintainer" as const, dataset: "test", confidence: "verified" as const };
const routes: AcquisitionRoute[] = items.map((rewardItemId, i) => ({
    id: "route:old-" + i, rewardItemId, sourceId: GALLEON, sourceKind: "mission",
    rewardAlias: { value: "test", scope: "exact-source", rationale: "test", evidence },
    context: {}, quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "test" },
    inputDisposition: "unknown", inputs: [], costsDisposition: "none", costs: [],
    prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown", evidence: [evidence],
}));
const catalog = Object.fromEntries([
    "items:/Lotus/Types/Recipes/Weapons/GrnChainSawTonfaBlueprint",
    "items:/Lotus/Types/Recipes/Weapons/MortiforShieldAndSwordBlueprint",
    "items:/Lotus/Types/Items/MiscItems/OrokinCatalyst", "items:/Lotus/Types/Items/MiscItems/OrokinReactor",
    "items:/Lotus/Upgrades/Skins/Clan/BountyHunterBadgeItem", "items:/Lotus/Upgrades/Skins/Events/OgrisOldSchool",
].map(id => [id, {}]));

describe("Galleon of Ghouls historical alerts", () => {
    it("checks every official slot and preserves indexes", () => {
        const normalized = normalizeGalleonRows(rows);
        expect(normalized).toHaveLength(rows.length);
        expect(normalized.filter(r => r.handledCurated)).toHaveLength(10);
        expect(() => normalizeGalleonRows(rows.filter(r => !(r.sourceId === GALLEON && r.chance === .5)))).toThrow();
    });
    it("separates weekly repeat tables from first-completion inbox grants", () => {
        const result = reconcileGalleon(routes, rows, catalog);
        expect(result).toHaveLength(16);
        expect(buildGalleonReviews(result)).toHaveLength(11);
        expect(result.filter(r => r.context.variant === "Repeat completion")).toHaveLength(10);
        expect(result.filter(r => r.context.variant === "First completion, inbox")).toHaveLength(4);
        expect(result.every(r => r.context.isEvent && r.sourceKind === "event")).toBe(true);
        expect(() => auditGalleon(result, rows, catalog)).not.toThrow();
        expect(() => reconcileGalleon(routes.slice(1), rows, catalog)).toThrow();
    });
});
