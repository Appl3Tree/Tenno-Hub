import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import {
    auditConclaveVariantSlotCrosswalk, buildConclaveVariantSlotCrosswalk, normalizeResolvedConclaveVariantSlots,
    type ConclaveVariantSlotCrosswalkEntry,
} from "../lib/conclaveResourceRewards";
import { researchFingerprint } from "../lib/researchFingerprint";

const { rows, sha256 }: { rows: OfficialRow[]; sha256: string } =
    JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
const { acquisitionRoutes: routes }: { acquisitionRoutes: AcquisitionRoute[] } =
    JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"));
const { entries, officialSha256 }: { entries: ConclaveVariantSlotCrosswalkEntry[]; officialSha256: string } =
    JSON.parse(readFileSync("scripts/data/acquisition-overhaul/conclave-variant-slot-crosswalk.v1.auto.json", "utf8"));
const { nodeCoverageCrosswalk }: { nodeCoverageCrosswalk: Record<string, { previousRoutes: AcquisitionRoute[] }> } =
    JSON.parse(readFileSync("scripts/data/acquisition-overhaul/dec22-three-source-reconcile-migration.v1.json", "utf8"));
const variantSource = "data:node/saturn/variant-team-annihilation";
const stagedAlloy = nodeCoverageCrosswalk["items:/Lotus/Types/Items/MiscItems/AlloyPlate"]!.previousRoutes
    .find(r => r.sourceId === variantSource && r.context.rotation === "B")!;

describe("Conclave variant slot crosswalk", () => {
    it("keeps the three approved B slots as forensic evidence, not playable variants", () => {
        expect(officialSha256).toBe(sha256);
        auditConclaveVariantSlotCrosswalk(routes, rows, entries);
        const handled = normalizeResolvedConclaveVariantSlots(rows).filter(r => r.handledCurated
            && r.sourceId === variantSource && r.rotation === "B");
        expect(handled.map(r => [r.label, r.chance]).sort()).toEqual([
            ["10X Alloy Plate", 0.0316], ["10X Cryotic", 0.0316], ["10X Rubedo", 0.0316],
        ]);
    });
    it("binds the retained Alloy Plate route and requires all exact bundles before publication", () => {
        expect(entries.find(e => e.label === "10X Alloy Plate")).toMatchObject({
            routeId: stagedAlloy.id, routeFingerprint: researchFingerprint(stagedAlloy),
        });
        expect(() => buildConclaveVariantSlotCrosswalk([stagedAlloy], rows)).toThrow("Missing Conclave variant B route: 10X Cryotic");
        expect(() => buildConclaveVariantSlotCrosswalk([{ ...stagedAlloy, quantityMin: 1 }], rows))
            .toThrow("Missing Conclave variant B route: 10X Alloy Plate");
    });
    it("rejects changed published facts and leaked archived routes in the active catalog", () => {
        const amended = entries.map(e => e.label === "10X Alloy Plate" ? { ...e, chance: 0.03 } : e);
        expect(() => auditConclaveVariantSlotCrosswalk(routes, rows, amended)).toThrow("Invalid Conclave variant slot crosswalk: 10X Alloy Plate");
        expect(() => auditConclaveVariantSlotCrosswalk([...routes, stagedAlloy], rows, entries))
            .toThrow("Leaked Conclave variant PvP non-mod route");
        const unlistedVariant = { ...stagedAlloy, id: "route:unlisted-variant-alloy", sourceId: variantSource + "-extra" };
        expect(() => auditConclaveVariantSlotCrosswalk([...routes, unlistedVariant], rows, entries))
            .toThrow("Leaked Conclave variant PvP non-mod route");
    });
});
