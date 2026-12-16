import type { SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

// The Wiki identifies the single resource by internal name. The separately named
// bundle shares its display name in the catalog and must never receive drop rows.
const identities: Record<string, { id: string; url: string }> = {
    "entrati lanthorn": {
        id: "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB",
        url: "https://wiki.warframe.com/w/Module:Resources/data",
    },
};

export function resolveVerifiedOfficialIdentity(name: string, row: OfficialRow, candidates: readonly string[]): { id: string; evidence: SourceEvidence } | null {
    if (row.section !== "Missions" && !row.section.endsWith("Bounty Rewards")) return null;
    const match = identities[name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()];
    if (!match || !candidates.includes(match.id)) return null;
    return { id: match.id, evidence: { source: "warframe-wiki", dataset: "Warframe Wiki: Module:Resources/data",
        recordPath: match.id.slice("items:".length), field: "InternalName", sourceUrl: match.url, confidence: "verified" } };
}
