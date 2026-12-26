import {
    auditRegionalResourceFacts,
    loadIndependentRegionalMissionPickups,
} from "../lib/auditRegionalResourceFacts";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG_BASE } from "../../src/domain/catalog/loadFullCatalog";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { IndependentOpportunityOccurrence } from "../buildIndependentSourcesToItemsInventory";
import { sourcePrerequisiteGate } from "../lib/inheritFarmingSourcePrerequisites";
import { buildPlanetaryResourceRoutes } from "../lib/planetaryResourceRoutes";
import { isRegionalResourceMission, regionalResourceSourceId } from "../lib/regionResourceMission";

function projectRegionalPickupRoute(occ: IndependentOpportunityOccurrence): AcquisitionRoute {
    const regional = occ.regionalMissionEvidence!;
    const wikiEvidence = (ref: { url: string; revision: string; sha256: string; locator: string; excerpt?: string; retrievedAtUtc?: string }): SourceEvidence => ({
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${ref.locator.split("#", 1)[0]!}`,
        recordKey: ref.sha256,
        field: ref.excerpt ?? occ.rawReward,
        sourceUrl: ref.url,
        sourceRevision: `revid:${ref.revision}`,
        ...(ref.retrievedAtUtc ? { retrievedAt: ref.retrievedAtUtc } : {}),
        locator: ref.locator,
        authorityLabel: "Warframe Wiki",
        confidence: "verified",
    });
    const evidence: SourceEvidence[] = [
        ...(occ.primarySources ?? []).map(wikiEvidence),
        ...[regional.selection, regional.membership, regional.access].map(ref => wikiEvidence({ ...ref, url: ref.permanentUrl })),
        ...(occ.exportLocator ? [{
            source: "public-export" as const,
            dataset: `Warframe Public Export: ${occ.exportLocator.split("#", 1)[0]!}`,
            locator: occ.exportLocator,
            field: occ.rawReward,
            authorityLabel: "DE Public Export",
            confidence: "verified" as const,
        }] : []),
    ];
    return AcquisitionRouteSchema.parse({
        id: `route:verified-primary-payout/${occ.occurrenceId.replace(/[^a-z0-9]/gi, "").slice(0, 24)}`,
        rewardItemId: occ.canonicalId!,
        rewardAlias: {
            value: occ.rawReward,
            scope: "exact-source",
            sourceDataset: evidence[0]!.dataset,
            rationale: "Verified against online acquisition corpus and canonical game export.",
            evidence: evidence[0]!,
        },
        sourceId: occ.sourceId,
        sourceKind: "mission",
        context: {
            nodeId: occ.sourceId,
            stageLabel: occ.stage,
            gameMode: occ.gameMode,
            isEvent: false,
            locationLabel: regional.locationLabel,
        },
        quantityMin: occ.parsed.quantity,
        quantityMax: occ.parsed.quantityMax ?? occ.parsed.quantity,
        chance: {
            kind: "conditional",
            value: occ.chance!,
            semantics: "table-slot",
            condition: "Selection after an enemy or container rolls a regional pickup",
            trigger: { kind: "unknown", reason: "The enemy or container's initial pickup roll is not published." },
        },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "partially-known",
        prerequisites: regional.prerequisiteIds.map(sourcePrerequisiteGate),
        availability: "unknown",
        evidence,
    });
}

describe("regional resource table", () => {
    it("expands documented resources across ordinary nodes without treating table rates as per-kill rates", () => {
        const routes = buildPlanetaryResourceRoutes(FULL_CATALOG_BASE.recordsById, SOURCE_INDEX_BASE);
        expect(() => auditRegionalResourceFacts(routes)).not.toThrow();
        expect(() => auditRegionalResourceFacts([...routes, routes[0]!])).toThrow("Duplicate regional pickup");
        const venus = routes.filter(row => row.context.locationLabel === "Venus");
        expect(venus.length).toBeGreaterThan(0);
        expect(venus.every(row => row.chance.kind === "unknown")).toBe(true);
        const ferrite = routes.filter(row => row.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Ferrite");
        expect(new Set(ferrite.map(row => row.context.locationLabel))).toEqual(
            new Set(["Mercury", "Earth", "Lua", "Neptune", "Void", "Zariman"]));
        const nano = routes.filter(row => row.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Nanospores");
        expect(new Set(nano.map(row => row.context.locationLabel))).toEqual(new Set(["Deimos", "Saturn", "Neptune", "Eris"]));
        expect(nano.every(row => row.quantityMin === 150 && row.quantityMax === 200 && row.chance.kind === "conditional")).toBe(true);
        const chance = nano.find(row => row.context.locationLabel === "Neptune")?.chance;
        expect(chance).toMatchObject({ kind: "conditional", trigger: { kind: "unknown" } });
        if (chance?.kind === "conditional") expect(chance.value).toBeCloseTo(0.2211);
        expect(new Set(routes.map(row => row.id)).size).toBe(routes.length);
    });

    it("recognizes exact source-based projected RegionalMissionPickups and fails closed on substituted rows or missing proofs", () => {
        const independentPickups = loadIndependentRegionalMissionPickups();
        expect(independentPickups.length).toBeGreaterThan(0);
        const legacyNodeIds = new Set(STAR_CHART_NODES.filter(isRegionalResourceMission).map(regionalResourceSourceId));

        const venusOcc = independentPickups.find(occ =>
            occ.sourceId === "data:node/venus/fossa" && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/PolymerBundle");
        const nonLegacyOcc = independentPickups.find(occ =>
            !legacyNodeIds.has(occ.sourceId) && Boolean(occ.regionalMissionEvidence));
        expect(venusOcc).toBeDefined();
        expect(nonLegacyOcc).toBeDefined();

        const venusRoute = projectRegionalPickupRoute(venusOcc!);
        const nonLegacyRoute = projectRegionalPickupRoute(nonLegacyOcc!);

        // Exact source-based projected form (conditional Venus slot + non-legacy mission) passes with independent proofs.
        expect(() => auditRegionalResourceFacts([venusRoute, nonLegacyRoute], { independentPickups })).not.toThrow();

        // Fail closed when source-based proofs are required but unavailable.
        expect(() => auditRegionalResourceFacts([venusRoute])).toThrow("Missing independent regional mission pickup proofs");
        expect(() => auditRegionalResourceFacts([nonLegacyRoute], { independentPickups: [] })).toThrow(
            "Missing independent regional mission pickup proofs",
        );

        // Reject substituted region/row (e.g., substituting Mars Salvage's region/rate onto Venus Fossa).
        const marsOcc = independentPickups.find(occ =>
            occ.regionalMissionEvidence?.locationLabel === "Mars" && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/Salvage")!;
        expect(marsOcc).toBeDefined();
        const substitutedRegionRow: AcquisitionRoute = {
            ...venusRoute,
            context: { ...venusRoute.context, locationLabel: "Mars" },
            chance: { ...venusRoute.chance, kind: "conditional", value: marsOcc.chance!, semantics: "table-slot", condition: "Selection after an enemy or container rolls a regional pickup", trigger: { kind: "unknown", reason: "Unknown outer trigger" } },
        };
        expect(() => auditRegionalResourceFacts([substitutedRegionRow], { independentPickups })).toThrow(
            "Regional pickup context disagrees with independent proof",
        );

        // Reject wrong-node slot (unproven reward on that node).
        const wrongNodeSlot: AcquisitionRoute = {
            ...venusRoute,
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/Salvage",
        };
        expect(() => auditRegionalResourceFacts([wrongNodeSlot], { independentPickups })).toThrow(
            "Unproven regional mission pickup",
        );

        // Reject missing pinned membership proof.
        const missingMembershipProof: AcquisitionRoute = {
            ...nonLegacyRoute,
            evidence: nonLegacyRoute.evidence.filter(e => !e.locator?.startsWith("Module:Missions/data :: MissionDetails (")),
        };
        expect(() => auditRegionalResourceFacts([missingMembershipProof], { independentPickups })).toThrow(
            "Regional pickup missing pinned membership proof",
        );

        // Reject guessed whole-roll probability (known chance or known trigger).
        const guessedWholeRoll: AcquisitionRoute = {
            ...venusRoute,
            chance: { kind: "known", value: venusOcc!.chance! },
        };
        expect(() => auditRegionalResourceFacts([guessedWholeRoll], { independentPickups })).toThrow(
            "Regional pickup chance disagrees with independent proof",
        );

        // Reject generic verified tag on a legacy route without pinned proofs.
        const legacyRoutes = buildPlanetaryResourceRoutes(FULL_CATALOG_BASE.recordsById, SOURCE_INDEX_BASE);
        const nonVenusLegacy = legacyRoutes.find(r => r.context.locationLabel !== "Venus")!;
        const genericVerifiedStub: AcquisitionRoute = {
            ...nonVenusLegacy,
            evidence: nonVenusLegacy.evidence.map(e =>
                e.dataset === "Warframe Wiki: Region Resource" ? { ...e, confidence: "verified" as const } : e),
        };
        expect(() => auditRegionalResourceFacts([genericVerifiedStub], { independentPickups })).toThrow(
            /Regional pickup missing pinned|Unproven regional mission pickup/,
        );
    });
});
