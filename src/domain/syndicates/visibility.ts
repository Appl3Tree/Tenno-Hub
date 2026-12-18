import { SY } from "../ids/syndicateIds";
import type { AffiliationObservation } from "../account/profileObservations";

/** A reported rank reveals only that affiliation, without unlocking the Tau quest. */
export function canShowTauSyndicate(id: string, questComplete: boolean, affiliations?: readonly AffiliationObservation[]): boolean {
    if (questComplete) return true;
    if (id !== SY.FORNAX_ALLIANCE && id !== SY.CLEAVING_GLAIVE) return false;
    return affiliations?.some(row => row.kind === "syndicate" && row.syndicateId === id && row.rank !== undefined) ?? false;
}
