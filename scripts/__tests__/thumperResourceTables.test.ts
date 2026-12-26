import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { isRouteFarmableNow } from "../../src/components/acquisition/acquisitionPresentation";
import { PR } from "../../src/domain/ids/prereqIds";
import { buildCatalogSharedRequirementPlan } from "../../src/domain/logic/sharedRequirementCatalog";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildThumperResourceReviews, reconcileThumperResourceTables } from "../lib/thumperResourceTables";

const fixture = (): AcquisitionRoute => ({
    id: "route:test", rewardItemId: "items:/Lotus/Test/Pyrol",
    rewardAlias: { value: "Pyrol", scope: "exact-source", sourceDataset: "fixture", rationale: "fixture",
        evidence: { source: "wfcd", dataset: "fixture", confidence: "verified" } },
    sourceId: "data:resourcebyavatar/tusk-thumper", sourceKind: "enemy",
    context: { locationLabel: "Tusk Thumper" }, quantityMin: null, quantityMax: null,
    chance: { kind: "known", value: 0.1668, semantics: "independent-roll" },
    inputDisposition: "unknown", inputs: [], costsDisposition: "none", costs: [],
    prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown",
    evidence: [{ source: "wfcd", dataset: "fixture", confidence: "verified" }],
});

describe("Thumper resource table reconciliation", () => {
    it("preserves original values and records uncertain per-defeat probability", () => {
        const original = fixture();
        const { routes, crosswalk } = reconcileThumperResourceTables([original]);
        expect(routes[0]?.chance).toMatchObject({ kind: "unknown", reasonCode: "unresolved" });
        expect(crosswalk[0]?.beforeChance).toEqual(original.chance);
        expect(crosswalk[0]?.beforeFingerprint).toMatch(/^[a-f0-9]{64}$/);
        expect(original.chance.kind).toBe("known");
        expect(buildThumperResourceReviews(routes)).toHaveLength(1);
    });
    it("retains uncertainty and records the Narmer counterpart evidence", () => {
        const original = { ...fixture(), sourceId: "data:resourcebyavatar/narmer-thumper-bull",
            chance: { kind: "unknown" as const, reason: "Unresolved source" } };
        const { routes } = reconcileThumperResourceTables([original]);
        expect(routes[0]?.evidence.some(e => e.dataset === "Warframe Update 31.1: Echoes of War")).toBe(true);
        expect(routes[0]?.availability).toBe("unknown");
    });
    it("classifies supported resource tiers and preserves the Narmer story gate", () => {
        const original = { ...fixture(), rewardItemId: "items:/Lotus/Types/Items/Gems/Eidolon/CommonOreAItem" };
        const tusk = reconcileThumperResourceTables([original]).routes[0]!;
        expect(classifyRouteAvailability(tusk)).toBe("rotational");
        const narmer = reconcileThumperResourceTables([{ ...original, sourceId: "data:resourcebyavatar/narmer-thumper" }]).routes[0]!;
        expect(classifyRouteAvailability(narmer)).toBe("rotational");
        expect(Object.values(SOURCE_INDEX_BASE).find(s => s.id === narmer.sourceId)?.prereqIds).toEqual([PR.HUB_CETUS, PR.NEW_WAR]);
        expect(classifyRouteAvailability({ ...narmer, rewardItemId: "items:/Lotus/Unrelated" })).toBe("unknown");
        const rare = { ...original, rewardItemId: "items:/Lotus/Types/Items/Gems/Eidolon/RareOreAItem" };
        expect(reconcileThumperResourceTables([rare]).routes[0]?.availability).toBe("unknown");
        const doma = reconcileThumperResourceTables([{ ...rare, sourceId: "data:resourcebyavatar/tusk-thumper-doma",
            chance: { kind: "known", value: 0.3336, semantics: "independent-roll" } }]).routes[0]!;
        expect(doma.availability).toBe("available");
        expect(doma.prerequisitesDisposition).toBe("partially-known");
    });
    it("offers Pyrol mining after Cetus access but only recommends Tusk Thumpers in verified daylight", () => {
        const itemId = "items:/Lotus/Types/Items/Gems/Eidolon/CommonOreAItem";
        const source = "data:resourcebyavatar/tusk-thumper";
        const plan = (cetus: boolean) => buildCatalogSharedRequirementPlan({
            goals: [{ id: "g", type: "item", catalogId: itemId, qty: 1, isActive: true }],
            inventory: {}, completedPrereqs: { [PR.HUB_CETUS]: cetus, [PR.NEW_WAR]: false }, spoilerProtection: false,
        }).goals[0]!.root;
        expect(plan(false).sources.find(s => s.sourceId === source))
            .toMatchObject({ state: "progression-locked", availability: "rotational", missingPrereqs: [PR.HUB_CETUS] });
        const accessible = plan(true);
        expect(accessible.action).toBe("acquire");
        expect(accessible.sources).toEqual([
            expect.objectContaining({ sourceId: "data:openworld/cetus/mining", state: "available", availability: "permanent" }),
        ]);

        const { acquisitionRoutes }: { acquisitionRoutes: AcquisitionRoute[] } = JSON.parse(
            gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"),
        );
        const tusk = acquisitionRoutes.find(r => r.sourceId === source && r.rewardItemId === itemId)!;
        expect(tusk).toMatchObject({ context: { availabilityWindow: "Daytime on the Plains of Eidolon" },
            chance: { kind: "unknown", reasonCode: "unresolved" }, evidence: expect.arrayContaining([
                expect.objectContaining({ source: "warframe-wiki", sourceRevision: "revid:2815864", locator: "Tusk Thumper#Lead" }),
                expect.objectContaining({ source: "official", locator: "Resource Drops by Source :: Tusk Thumper :: row[7]" }),
            ]) });
        expect(isRouteFarmableNow(tusk)).toBe(false);
        expect(isRouteFarmableNow(tusk, true)).toBe(true);
    });
    it("rejects changed known rates and leaves unrelated tables alone", () => {
        const original = fixture();
        expect(() => reconcileThumperResourceTables([{ ...original,
            chance: { kind: "known", value: 0.5, semantics: "independent-roll" } }])).toThrow();
        const unrelated = { ...original, sourceId: "data:resourcebyavatar/other" };
        expect(reconcileThumperResourceTables([unrelated]).routes).toEqual([unrelated]);
    });
});
