import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { isRouteFarmableNow } from "../../src/components/acquisition/acquisitionPresentation";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditProfitTakerPhase3, profitTakerPhase3Rows, PROFIT_TAKER_PHASE3 } from "../lib/profitTakerPhase3";

const read = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rows = (read("scripts/data/official-drop-rows.v1.json.gz") as { rows: OfficialRow[] }).rows;
const routes = (read("public/data/acquisition-routes.v2.auto.json.gz") as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;

describe("Profit-Taker Phase 3", () => {
    it("checks all first and subsequent completion slots and direct radiant rewards", () => {
        expect(profitTakerPhase3Rows(rows, FULL_CATALOG.recordsById).size).toBe(10);
        auditProfitTakerPhase3(routes, rows, FULL_CATALOG.recordsById);
        const phase = routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3);
        const radiant = phase.filter(r => r.context.refinement === "radiant");
        expect(radiant.map(r => r.rewardItemId).sort()).toEqual([
            "items:/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeDPlatinum",
            "items:/Lotus/Types/Game/Projections/T3VoidProjectionGyrePrimeCPlatinum",
        ]);
        expect(radiant.every(r => !r.inputs.length && !r.context.baseRelicId && r.costsDisposition === "none")).toBe(true);
        for (const itemId of ["items:/Lotus/Types/Restoratives/HeavyWeaponSummon", "items:/Lotus/Types/Items/MiscItems/HeavyWeaponCatalyst"]) {
            const firstCompletion = phase.find(r => r.rewardItemId === itemId)!;
            expect(firstCompletion.repeatability).toBe("one-time");
            expect(isRouteFarmableNow(firstCompletion)).toBe(false);
        }
    });
    it("rejects changed official chances and fabricated relic inputs", () => {
        const changed = rows.map(r => r.sourceId === "data:bounty/solaris/first-completion" ? { ...r, chance: .5 } : r);
        expect(() => profitTakerPhase3Rows(changed, FULL_CATALOG.recordsById)).toThrow(/Review Profit-Taker reward: Gravimag/);
        const altered = routes.map(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.context.refinement === "radiant"
            ? { ...r, inputs: [{ itemId: r.rewardItemId, count: 1 }] } : r);
        expect(() => auditProfitTakerPhase3(altered, rows, FULL_CATALOG.recordsById)).toThrow(/Invalid Profit-Taker Phase 3 reward: Meso V18 Relic/);
        const noInboxProof = routes.map(r => r.rewardItemId === "items:/Lotus/Types/Restoratives/HeavyWeaponSummon"
            ? { ...r, evidence: r.evidence.filter(e => e.locator !== "Archgun Deployer#Acquisition") } : r);
        expect(() => auditProfitTakerPhase3(noInboxProof, rows, FULL_CATALOG.recordsById)).toThrow(/Invalid Profit-Taker Phase 3 inbox reward/);
    });
    it("rejects swapped DE slots for rewards with identical quantities and chances", () => {
        const phase = routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3);
        const relic = phase.find(r => r.rewardItemId === "items:/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeDPlatinum")!;
        const mod = phase.find(r => r.rewardItemId === "mods:/Lotus/Upgrades/Mods/Archwing/Rifle/ArchwingRifleStatusChanceAimingMod")!;
        const locator = "Orb Vallis Bounty Rewards :: Level 40 - 60 PROFIT-TAKER - PHASE 3 :: Final Stage :: row";
        const relicProof = relic.evidence.find(e => e.source === "official" && e.locator === `${locator}[1]`)!;
        const modProof = mod.evidence.find(e => e.source === "official" && e.locator === `${locator}[2]`)!;
        expect(relicProof.field).toContain("Meso V18 Relic (Radiant)");
        expect(modProof.field).toContain("Marked Target");
        const swapped = routes.map(r => {
            const [original, replacement] = r === relic ? [relicProof, modProof] : [modProof, relicProof];
            return r !== relic && r !== mod ? r : {
                ...r,
                context: { ...r.context, tableId: replacement.locator },
                evidence: r.evidence.map(e => e === original ? replacement : e),
            };
        });
        expect(() => auditProfitTakerPhase3(swapped, rows, FULL_CATALOG.recordsById))
            .toThrow(/Missing exact DE Profit-Taker Phase 3 row evidence: .*Meso V18 Relic \(Radiant\), Marked Target/);
    });
});
