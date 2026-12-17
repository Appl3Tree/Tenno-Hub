import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const sourceId = "data:additionalitembyavatar/entrati-netracell-coffer";
const itemId = "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB";
const field = "Netracell coffer guaranteed Lanthorn";
const official = { source: "official" as const, dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field, confidence: "verified" as const };
const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Entrati Lanthorn",
    sourceUrl: "https://wiki.warframe.com/w/Entrati_Lanthorn", field: "Guaranteed Netracell drop after weekly cap",
    confidence: "verified" as const };

export function buildNetracellLanthorn(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>) {
    const matches = rows.map((row, index) => ({ row, index })).filter(({ row }) =>
        row.sourceId === sourceId && row.section === "Additional Item Drops by Source" && row.label === "Entrati Lanthorn");
    const match = matches[0];
    if (matches.length !== 1 || !match || match.row.chance !== 1 || match.row.trigger !== 1
        || !catalog[itemId] || !sources[sourceId]) throw new Error("Review the Netracell Lanthorn source.");
    const route = AcquisitionRouteSchema.parse({
        id: "route:netracell-lanthorn/coffer", rewardItemId: itemId,
        rewardAlias: { value: "Entrati Lanthorn", scope: "exact-source", sourceDataset: wiki.dataset,
            rationale: "The Wiki internal name identifies the single resource, distinct from the separately named bundle.", evidence: wiki },
        sourceId, sourceKind: "other",
        context: { locationLabel: "Netracells, Sanctum Anatomica", stageLabel: "Open the Netracell coffer and extract",
            availabilityWindow: "Lanthorn is reported after the weekly reward cap" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.WHISPERS_WALL }],
        availability: "available", evidence: [official, wiki, { source: "official",
            dataset: "Warframe Update 35: Whispers in the Walls", field: "Netracell access and weekly main reward limit",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/35-0-0", confidence: "verified" }],
    });
    return { route, coveredRowIndex: match.index };
}

export function buildNetracellLanthornReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id === "route:netracell-lanthorn/coffer").map(r => ({
        key: r.rewardItemId + "|" + sourceId + "|netracell-lanthorn", itemId: r.rewardItemId,
        sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "netracell-lanthorn",
        status: "in progress", nextAction: "Verify remaining Lanthorn acquisition methods.",
    }));
}

export function auditNetracellLanthorn(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, unknown>>, sources: Readonly<Record<string, unknown>>) {
    const expected = buildNetracellLanthorn(rows, catalog, sources).route;
    const matches = routes.filter(r => r.id === expected.id || (r.sourceId === sourceId && r.rewardItemId === itemId));
    if (matches.length !== 1 || researchFingerprint(matches[0]) !== researchFingerprint(expected)
        || classifyRouteAvailability(matches[0]!) !== "permanent") throw new Error("Invalid Netracell Lanthorn route.");
}
