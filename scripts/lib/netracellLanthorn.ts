import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { researchFingerprint } from "./researchFingerprint";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";

const sourceId = "data:additionalitembyavatar/entrati-netracell-coffer";
const itemId = "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB";
const COFFER_TITLE = "Entrati Netracell Coffer";
const COFFER_TRIGGER = "Additional Item Drop Chance: 100.00%";
const WIKI_PROOF = "*Guaranteed drop from [[Netracells|Netracell]] runs. Will still drop after the limit of 5 weekly runs is completed.";

let pinnedCoffer: readonly [SourceEvidence, SourceEvidence] | undefined;
function cofferEvidence(): readonly [SourceEvidence, SourceEvidence] {
    if (pinnedCoffer) return pinnedCoffer;
    const corpus = loadOnlineAcquisitionCorpus();
    const snapshot = corpus.getDeManifest()?.dropTables;
    const payouts = corpus.getDeDropRows().filter(row => row.sourceHeader === COFFER_TITLE
        && row.section === "Additional Item Drops by Source" && row.rawItemCell === "Entrati Lanthorn");
    const payout = payouts[0];
    const wiki = readPinnedRouteEvidence(corpus, "Entrati Lanthorn", "Acquisition", text => text.split("\n").find(line => line === WIKI_PROOF));
    if (payouts.length !== 1 || !payout || payout.sourceDropChanceText !== COFFER_TRIGGER || payout.quantity !== 1
        || payout.chanceFraction !== 1 || snapshot?.status !== "ok" || !snapshot.sha256 || !wiki) {
        throw new Error("The pinned Netracell coffer payout changed.");
    }
    return pinnedCoffer = [wiki, { source: "official", dataset: "Digital Extremes published drop tables",
        sourceUrl: "https://www.warframe.com/droptables", sourceRevision: `sha256:${snapshot.sha256}`, recordKey: snapshot.sha256,
        locator: payout.locator, field: `${payout.sourceHeader} | ${payout.sourceDropChanceText} | ${payout.rawItemCell} — ${payout.rarityAndChanceCell}`,
        authorityLabel: "DE Official Drop Tables", confidence: "verified" }];
}

export function buildNetracellLanthorn(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>) {
    const matches = rows.map((row, index) => ({ row, index })).filter(({ row }) =>
        row.sourceId === sourceId && row.section === "Additional Item Drops by Source" && row.label === "Entrati Lanthorn");
    const match = matches[0];
    if (matches.length !== 1 || !match || match.row.chance !== 1 || match.row.trigger !== 1
        || !catalog[itemId] || !sources[sourceId]) throw new Error("Review the Netracell Lanthorn source.");
    const evidence = cofferEvidence();
    const route = AcquisitionRouteSchema.parse({
        id: "route:netracell-lanthorn/coffer", rewardItemId: itemId,
        rewardAlias: { value: "Entrati Lanthorn", scope: "exact-source", sourceDataset: evidence[0].dataset,
            rationale: "The coffer pays the single resource, not the bundled resource or weekly reward cache.", evidence: evidence[0] },
        sourceId, sourceKind: "other",
        context: { locationLabel: "Netracells, Sanctum Anatomica", stageLabel: "Open the Netracell coffer",
            availabilityWindow: "Lanthorn also drops after the weekly reward cap" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.WHISPERS_WALL }],
        availability: "available", evidence,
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
    const route = matches[0];
    if (matches.length !== 1 || !route || route.rewardItemId !== itemId || route.sourceId !== sourceId || route.sourceKind !== "other"
        || route.context.stageLabel !== expected.context.stageLabel || route.context.isEvent || route.context.rotation
        || route.quantityMin !== expected.quantityMin || route.quantityMax !== expected.quantityMax
        || route.chance.kind !== "known" || route.chance.value !== 1 || route.chance.semantics !== "guaranteed"
        || route.inputs.length || route.costs.length || route.prerequisites.length !== 1
        || route.prerequisites[0]?.kind !== "quest" || route.prerequisites[0].id !== PR.WHISPERS_WALL
        || route.availability !== "available" || !expected.evidence.every(proof => route.evidence.some(actual => actual.confidence === "verified"
            && actual.source === proof.source && actual.sourceUrl === proof.sourceUrl && actual.sourceRevision === proof.sourceRevision
            && actual.recordKey === proof.recordKey && actual.locator === proof.locator && actual.field === proof.field))) {
        throw new Error("Invalid Netracell Lanthorn route.");
    }
}
