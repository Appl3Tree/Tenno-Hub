import { PR } from "../../src/domain/ids/prereqIds";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const tracks = [
    { sourceId: "data:node/duviri/endless-tier-6-hard", section: "Missions", tier: 6, chance: .08, circuit: true },
    { sourceId: "data:node/duviri/endless-tier-7", section: "Missions", tier: 7, chance: .08, circuit: true },
    { sourceId: "data:transient/the-descendia-uncommon-rewards-steel-path",
        section: "Dynamic Location Rewards", tier: 0, chance: .0714, circuit: false },
] as const;
const circuitRows: Readonly<Record<string, number>> = {"Affinity Booster": 0, "Resource Drop Chance Booster": 1, "Mod Drop Chance Booster": 2};
const effects = TIMED_BOOSTER_EFFECTS.filter(e => Object.hasOwn(circuitRows, e.label));
const circuitWiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: The Circuit",
    sourceUrl: "https://wiki.warframe.com/w/The_Circuit?oldid=2832575", sourceRevision: "revid:2832575",
    recordKey: "b47c7b97a9ba3c1e7440878937672f09af66dceefc54126323270e6183866745", confidence: "verified"};
const circuitBooster: SourceEvidence = {...circuitWiki, locator: "The Circuit#The_Steel_Path_Circuit", field: "*3-day Booster"};
const circuitCadence: SourceEvidence = {...circuitWiki, locator: "The Circuit#Tiers_and_Weekly_Rewards",
    field: "Tier rewards can only be claimed once per week. Weekly reward pools [[reset]] on Monday 0:00 UTC."};
const circuitSnapshot = "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb";
const isTrackBooster = (r: OfficialRow) => tracks.some(t => t.sourceId === r.sourceId)
    && effects.some(e => r.label === "3 Day " + e.label);

export function normalizeWeeklyTrackBoosters(rows: OfficialRow[]) {
    return rows.map(r => isTrackBooster(r) ? { ...r, handledCurated: true as const } : r);
}

/** The official chances describe weekly reward slots, not an independent roll per mission. */
export function buildWeeklyTrackBoosters(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const result: AcquisitionRoute[] = [];
    for (const track of tracks) for (const effect of effects) {
        const label = "3 Day " + effect.label;
        const matches = rows.filter(r => r.sourceId === track.sourceId && r.label === label);
        if (matches.length !== 1 || matches[0]?.section !== track.section
            || Math.abs(matches[0].chance - track.chance) > 1e-9 || !catalog["items:" + effect.path]
            || (track.circuit && matches[0].gameMode !== "Hard"))
            throw new Error("Review weekly booster table: " + track.sourceId + "/" + label);
        const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
            sourceUrl: "https://www.warframe.com/droptables", field: "Three-day booster weekly reward slot", confidence: "verified" };
        const patch: SourceEvidence = track.circuit
            ? { source: "official", dataset: "Warframe Update 33: The Duviri Paradox",
                sourceUrl: "https://www.warframe.com/en/patch-notes/xbox/33-0-0",
                field: "Duviri Endless Hard denotes Steel Path Circuit weekly reward tiers", confidence: "verified" }
            : { source: "official", dataset: "Warframe Update 41: The Old Peace",
                sourceUrl: "https://www.warframe.com/en/patch-notes/pc/41-0-0",
                field: "Steel Path uncommon rewards at Infernums 4 and 11, once per week", confidence: "verified" };
        const header = `Duviri/Endless: Tier ${track.tier} (Hard)`;
        const printed = track.circuit ? {...official, recordKey: circuitSnapshot,
            locator: `Missions :: ${header} :: row[${circuitRows[effect.label]}]`, field: `${header} | ${label} — Rare (8.00%)`} : undefined;
        result.push(AcquisitionRouteSchema.parse({
            id: "route:weekly-track-booster/" + (track.circuit ? "circuit-" + track.tier : "descendia")
                + "/" + effect.path.split("/").at(-1)!.toLowerCase(),
            rewardItemId: "items:" + effect.path,
            rewardAlias: { value: label, scope: "exact-source", sourceDataset: official.dataset,
                rationale: "The published reward specifies a three-day applied booster.", evidence: official },
            sourceId: track.sourceId, sourceKind: track.circuit ? "mission" : "other",
            context: track.circuit
                ? { nodeId: track.sourceId, gameMode: "Hard", isEvent: false, difficulty: "Steel Path", locationLabel: "Steel Path Circuit",
                    stageLabel: "Weekly reward tier " + track.tier, variant: "Weekly reward track" }
                : { tableId: "descendia/steel-path/uncommon", gameMode: "Hard", locationLabel: "The Descendia",
                    stageLabel: "Infernums 4 and 11", variant: "Steel Path weekly uncommon rewards" },
            quantityMin: 1, quantityMax: 1, rewardDurationSeconds: 259200,
            chance: { kind: "known", value: track.chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: track.circuit
                ? [{ kind: "quest", id: PR.DUVIRI_PARADOX }, { kind: "steel-path", id: PR.ACTIVITY_CIRCUIT_STEEL_PATH }]
                : [{ kind: "quest", id: "quest_the_old_peace" }, { kind: "other", id: "activity_steel_path" }],
            ...(track.circuit ? { repeatability: "weekly" } : {}),
            availability: "available", evidence: printed ? [printed, circuitBooster, circuitCadence, official, patch] : [official, patch],
        }));
    }
    return result;
}
export function buildWeeklyTrackBoosterReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.field === "Three-day booster weekly reward slot"))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|weekly-track-booster", routeIds: [r.id],
            itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint([r]),
            scope: "weekly-track-booster", status: "in progress",
            nextAction: "Verify other acquisition methods for this booster effect.",
        }));
}
