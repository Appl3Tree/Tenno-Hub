import { PREREQ_REGISTRY } from "../../src/catalog/prereqs/prereqRegistry";
import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/quest-warframe-blueprints.v1.json";
import { auditBlueprintRoutes, blueprintAuditCorpus, publishedBlueprintOffer, publishedQuestBlueprint, withBlueprintReceipt } from "./auditWarframeBlueprintRoutes";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";

const wiki = (dataset: string, page: string, revision: number, field: string): SourceEvidence => ({
    source: "warframe-wiki", dataset, field, recordKey: "revision:" + revision,
    sourceUrl: "https://wiki.warframe.com/w/" + encodeURIComponent(page) + "?oldid=" + revision, confidence: "verified"
});
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

/** Reconcile first completion, conditional Simaris repurchase and weekly Circuit choices. */
export function reconcileQuestWarframeBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const replacements: AcquisitionRoute[] = [];
    const ids = new Set(snapshot.entries.map(e => e.itemId));
    if (snapshot.schemaVersion !== 1 || ids.size !== 14) throw new Error("Review quest blueprint cohort.");
    for (const entry of snapshot.entries) {
        const recipe = exported[entry.itemId.slice("items:".length)];
        const questId = PR[entry.prerequisite as keyof typeof PR];
        const existing = routes.filter(r => r.rewardItemId === entry.itemId);
        if (recipe?.resultType !== entry.result || recipe.excludeFromMarket !== true || !questId
            || !existing.length || existing.some(r => !["data:vendor/syndicate/cephalon-simaris",
                "data:quest/" + entry.questSlug, "data:duviri/circuit/warframe-rewards", "data:node/duviri/the-circuit"].includes(r.sourceId)))
            throw new Error("Review quest blueprint sources: " + entry.itemId);
        const quest = wiki("Warframe Wiki: Warframe quest blueprint", entry.questPage, entry.questRevision, "First quest completion grants the main blueprint");
        const simaris = wiki("Warframe Wiki: Simaris Warframe blueprint", "Cephalon_Simaris", snapshot.simarisRevision,
            entry.name + " Blueprint costs 50,000 Standing after " + entry.questPage.replaceAll("_", " "));
        const definition = PREREQ_REGISTRY.find(d => d.id === questId);
        if (!definition) throw new Error("Missing quest unlock definition: " + questId);
        const gates: AcquisitionRoute["prerequisites"] = definition.prerequisites.map(id => ({
            kind: id.startsWith("quest_") ? "quest" : id.startsWith("syndicate_") ? "syndicate-rank" : "other", id
        }));
        for (const condition of definition.conditions ?? []) {
            if (condition.type !== "mastery_rank") throw new Error("Review quest condition: " + questId);
            gates.push({ kind: "mastery", id: "mastery_rank_" + condition.value, minimum: condition.value });
        }
        if (definition.anyPrerequisites?.length) {
            if (questId !== PR.CALL_TEMPESTARII) throw new Error("Review alternative quest gates: " + questId);
            gates.push({ kind: "other", id: PR.SYSTEM_RAILJACK_OWNED });
        }
        if (questId === PR.JORDAS_PRECEPT) gates.push({ kind: "other", id: PR.SYSTEM_ARCHWING_OWNED });
        const common = { rewardItemId: entry.itemId, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], prerequisitesDisposition: "known" as const, availability: "available" as const };
        const alias = { value: entry.name + " Blueprint", scope: "exact-source" as const,
            sourceDataset: quest.dataset, rationale: "The quest and Simaris listings identify this main blueprint.", evidence: quest };
        replacements.push(AcquisitionRouteSchema.parse({ ...common, rewardAlias: alias,
            id: "route:quest-warframe-blueprint/" + suffix(entry.itemId), sourceId: "data:quest/" + entry.questSlug,
            sourceKind: "quest", context: { locationLabel: entry.questPage.replaceAll("_", " "), isEvent: false,
                availabilityWindow: "First quest completion" }, costsDisposition: "none", costs: [],
            prerequisites: gates, evidence: [quest] }));
        replacements.push(AcquisitionRouteSchema.parse({ ...common, rewardAlias: alias,
            id: "route:simaris-warframe-blueprint/" + suffix(entry.itemId), sourceId: "data:vendor/syndicate/cephalon-simaris",
            sourceKind: "vendor", context: { vendorId: "data:vendor/syndicate/cephalon-simaris",
                locationLabel: "Cephalon Simaris, Relay", variant: "Replacement after quest completion" },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/cephalon-simaris", amount: 50000 }],
            prerequisites: [{ kind: "quest", id: questId }], evidence: [simaris, quest] }));
        if (entry.circuitWeek !== null) {
            const circuit = wiki("Warframe Wiki: Normal Circuit Warframe rotation", "The_Circuit", snapshot.circuitRevision,
                entry.name + " is a week " + entry.circuitWeek + " Normal Circuit choice at Tier 10");
            replacements.push(AcquisitionRouteSchema.parse({ ...common, rewardAlias: alias,
                id: "route:normal-circuit-warframe-blueprint/" + suffix(entry.itemId), sourceId: "data:node/duviri/the-circuit",
                sourceKind: "circuit", context: { locationLabel: "The Circuit (Normal), Tier 10", difficulty: "Normal",
                    rotation: "Week " + entry.circuitWeek, availabilityWindow: "Weekly Normal Circuit reward track",
                    variant: "Select this Warframe when offered" }, costsDisposition: "none", costs: [],
                prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }], evidence: [circuit, quest] }));
        }
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...replacements];
}

export function auditQuestWarframeBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const byId = new Map(snapshot.entries.map(entry => [entry.itemId, entry]));
    auditBlueprintRoutes("Quest blueprint", routes, byId.keys(), scoped => reconcileQuestWarframeBlueprints(scoped, recipes), (expected, shipped) => {
        const entry = byId.get(expected.rewardItemId)!;
        if (expected.sourceKind === "quest") {
            return publishedQuestBlueprint(expected, entry.questPage.replaceAll("_", " "), entry.questRevision);
        }
        if (expected.sourceKind !== "vendor") return expected;
        const offer = publishedBlueprintOffer(expected, shipped, "Cephalon Simaris", { Standing: "currency:standing/cephalon-simaris" });
        if (entry.prerequisite !== "OCTAVIA_ANTHEM") return offer;
        const proof = readPinnedRouteEvidence(blueprintAuditCorpus, "Cephalon Simaris", "Offerings", text =>
            /^\{\{SynOfferBox\|Octavia_Thumb\.png\|Octavia\|Octavia Blueprint\|50,000\|Complete Octavia's Anthem\|blueprint = t\}\}$/m.exec(text)?.[0]);
        if (!proof || proof.sourceRevision !== `revid:${snapshot.simarisRevision}`) throw new Error("Review pinned Simaris Octavia replacement.");
        return withBlueprintReceipt({ ...offer, prerequisites: [{ kind: "other", id: PR.HUB_RELAY }, ...offer.prerequisites] }, proof);
    });
}
