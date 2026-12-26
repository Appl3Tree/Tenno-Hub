import { isDeepStrictEqual } from "node:util";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { blueprintAuditCorpus } from "./auditWarframeBlueprintRoutes";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";
import snapshot from "../data/acquisition-overhaul/junction-weapon-rewards.v1.json";

const BURSTON_ROUTE_ID = "route:vors-prize/burston-blueprint";
const VORS_PRIZE_TITLE = "Vor's Prize";
const BURSTON_EPILOGUE = "Epilogue I: The Orbiter, Earth Orbit";

const evidence = { source: "official" as const, dataset: "Warframe Update 39: Junction completion rewards",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
    field: "Junction completion reward identity and one-time grant", confidence: "verified" as const };

/** The first three Junction rewards are built weapons; the remaining rewards are blueprints. */
export function buildJunctionWeaponRewards(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (snapshot.entries.length !== 13 || new Set(snapshot.entries.map(e => e.itemId)).size !== 13)
        throw new Error("Review Junction weapon rewards.");
    return snapshot.entries.map(entry => {
        const gate = PR[entry.gate as keyof typeof PR];
        if (!catalog[entry.itemId] || !gate) throw new Error("Review Junction reward identity: " + entry.name);
        return AcquisitionRouteSchema.parse({
            id: "route:junction-weapon-reward/" + entry.junction.toLowerCase(),
            rewardItemId: entry.itemId, sourceId: entry.sourceId, sourceKind: "other",
            rewardAlias: { value: entry.name, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The official Junction reward names this exact built weapon or blueprint.", evidence },
            context: { locationLabel: entry.junction + " Junction", isEvent: false, availabilityWindow: "One-time Junction completion" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [sourcePrerequisiteGate(gate)],
            availability: "available", evidence: [evidence],
        });
    });
}

export function buildBurstonQuestReward(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute {
    const itemId = "items:/Lotus/Types/Recipes/Weapons/BurstonRifleBlueprint";
    if (!catalog[itemId]) throw new Error("Review Burston Blueprint identity.");
    const evidence = { source: "official" as const, dataset: "Warframe Hotfix 36.0.5",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/36-0-5",
        field: "Vor's Prize completion inbox grants Burston Blueprint", confidence: "verified" as const };
    return AcquisitionRouteSchema.parse({
        id: BURSTON_ROUTE_ID, rewardItemId: itemId, sourceId: "data:quest/vors-prize", sourceKind: "quest",
        rewardAlias: { value: "Burston Blueprint", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The official quest completion inbox grants the blueprint.", evidence },
        context: { locationLabel: VORS_PRIZE_TITLE, isEvent: false, availabilityWindow: "One-time quest completion inbox" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.VORS_PRIZE }],
        availability: "available", evidence: [evidence],
    });
}

function publishedBurstonReward(route: AcquisitionRoute): AcquisitionRoute {
    const proof = readPinnedRouteEvidence(blueprintAuditCorpus, VORS_PRIZE_TITLE, `Walkthrough > ${BURSTON_EPILOGUE}`, text =>
        /^Darvo will also send the blueprint for the \{\{Weapon\|Burston\}\} burst-fire rifle[^\n]+$/m.exec(text)?.[0]);
    if (!proof || proof.sourceRevision !== "revid:2801664") throw new Error("Review pinned Vor's Prize Burston attachment.");
    return { ...route, repeatability: "one-time",
        context: { isEvent: false, locationLabel: `Quest: ${VORS_PRIZE_TITLE}`, stageLabel: BURSTON_EPILOGUE, availabilityWindow: "First playthrough" },
        rewardAlias: { ...route.rewardAlias, sourceDataset: proof.dataset, evidence: proof },
        evidence: [...route.evidence, proof, {
            source: "public-export", dataset: "Warframe Public Export: ExportKeys.json", recordPath: route.rewardItemId.slice("items:".length),
            field: "Burston Blueprint", authorityLabel: "DE Public Export", confidence: "verified",
            locator: "ExportKeys.json#/Lotus/Types/Keys/VorsPrize/VorsPrizeQuestKeyChain.chainStages[6].messageToSendWhenTriggered.countedAttachments[0]",
        }],
    };
}

export function buildJunctionWeaponReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:junction-weapon-reward/") || r.id === BURSTON_ROUTE_ID)
        .map(r => ({ key: r.rewardItemId + "|" + r.sourceId, itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "official-one-time-weapon-reward",
            status: "in progress", nextAction: "Review the other acquisition methods for this identity." }));
}

export function auditJunctionWeaponRewards(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>) {
    for (const expected of [...buildJunctionWeaponRewards(catalog), publishedBurstonReward(buildBurstonQuestReward(catalog))]) {
        const matches = routes.filter(r => r.id === expected.id
            || r.rewardItemId === expected.rewardItemId && r.sourceId === expected.sourceId);
        const route = matches[0];
        if (matches.length !== 1 || !route || route.id !== expected.id || route.rewardItemId !== expected.rewardItemId
            || route.sourceId !== expected.sourceId || route.sourceKind !== expected.sourceKind
            || !isDeepStrictEqual(route.rewardAlias, expected.rewardAlias)
            || route.quantityMin !== 1 || route.quantityMax !== 1 || route.chance.kind !== "known"
            || route.chance.value !== 1 || route.chance.semantics !== "guaranteed"
            || route.inputDisposition !== "none" || route.inputs.length || route.costsDisposition !== "none" || route.costs.length
            || route.prerequisitesDisposition !== "known" || !isDeepStrictEqual(route.prerequisites, expected.prerequisites)
            || route.availability !== "available" || !isDeepStrictEqual(route.context, expected.context)
            // Junctions already encode the one-time completion window; the inbox also requires an explicit cadence.
            || (route.repeatability !== expected.repeatability && (expected.repeatability !== undefined || route.repeatability !== "one-time"))
            || !expected.evidence.every(proof => route.evidence.some(e => isDeepStrictEqual(e, proof))))
            throw new Error("Junction weapon reward changed: " + expected.id);
    }
}
