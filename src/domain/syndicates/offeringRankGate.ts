import type { SyndicateOffering } from "../catalog/syndicates/syndicateVendorCatalog";
import evidence from "../../data/_generated/syndicate-export-evidence.auto.json";
import { SY } from "../ids/syndicateIds";
import { accountExportUrl } from "../account/publicExportProvenance";

export type OfferingRankGate =
    | { kind: "rank"; rank: number; source: "catalog" | "public-export"; sourceUrl?: string }
    | { kind: "none"; sourceUrl: string }
    | { kind: "unknown" };

// The vendor's item-level Prereq is explicit in the Wiki module and wares table.
// The public export reports zero for this item, so retain the reviewed source here.
const reviewedRankConflicts: Record<string, { rank: number; sourceUrl: string }> = {
    "syndicate_solaris_united::biz::Virmink Pheromone Synthesizer": {
        rank: 1, sourceUrl: "https://wiki.warframe.com/w/Module%3AVendors/data"
    }
};

/** An omitted requirement is unknown. Rank zero must be explicitly established. */
export function getOfferingRankGate(
    offering: Pick<SyndicateOffering, "name" | "rankRequired">,
    vendorId: string, syndicateId: string, vendorRank?: number
): OfferingRankGate {
    const exported = (evidence.gates as Record<string, { rank: number; tag: string }>)[
        `${syndicateId}::${vendorId}::${offering.name}`
    ];
    // Conflicting item-level sources require verification before declaring
    // the offering available at a particular rank.
    const reviewed = reviewedRankConflicts[`${syndicateId}::${vendorId}::${offering.name}`];
    if (reviewed && offering.rankRequired === reviewed.rank) {
        return { kind: "rank", rank: Math.max(reviewed.rank, vendorRank ?? reviewed.rank),
            source: "catalog", sourceUrl: reviewed.sourceUrl };
    }
    if (offering.rankRequired !== undefined && exported && offering.rankRequired !== exported.rank) {
        return { kind: "unknown" };
    }
    const rank = offering.rankRequired ?? exported?.rank;
    // Simaris has no ranks. Quest and availability restrictions remain separate.
    if (rank === undefined && vendorRank === undefined && syndicateId === SY.CEPHALON_SIMARIS) return {
        kind: "none",
        sourceUrl: "https://wiki.warframe.com/w/Cephalon_Simaris"
    };
    if (rank === undefined || !Number.isSafeInteger(rank)) return { kind: "unknown" };
    return {
        kind: "rank", rank: Math.max(rank, vendorRank ?? rank),
        source: offering.rankRequired !== undefined ? "catalog" : "public-export",
        sourceUrl: offering.rankRequired === undefined && exported
            ? accountExportUrl("ExportSyndicates.json") : undefined
    };
}
