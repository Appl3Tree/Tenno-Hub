import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/wiki-conclave-tempest.v1.json";
import { researchFingerprint } from "./researchFingerprint";

const originalSource = "data:conclave/tempest";
const vendorSource = "data:vendor/syndicate/conclave";
const promotionSource = "data:conclave/tempest";
const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Conclave",
    sourceUrl: "https://wiki.warframe.com/w/Conclave?oldid=" + snapshot.revision,
    field: "Tempest offers and one-time promotion choice", confidence: "verified" };
const idFor = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);

export function reconcileConclaveTempest(routes: readonly AcquisitionRoute[]) {
    const originals = routes.filter(r => r.sourceId === originalSource && r.id.startsWith("local-route:"));
    if (originals.length !== 29) throw new Error("Review Conclave Tempest projections.");
    const removed: Array<{ original: AcquisitionRoute; targetId: string; fingerprint: string }> = [];
    const replacements = new Map<string, AcquisitionRoute>();
    const promotions: AcquisitionRoute[] = [];
    for (const original of originals) {
        const offer = snapshot.offers.filter(o => o.name === original.rewardAlias.value);
        const vendors = routes.filter(r => r.rewardItemId === original.rewardItemId && r.sourceId === vendorSource);
        const vendor = vendors[0];
        if (offer.length !== 1 || vendors.length !== 1 || !vendor || original.sourceKind !== "vendor"
            || original.context.locationLabel !== "Conclave, Tempest" || original.costs.length || original.inputs.length
            || vendor.costs.length !== 1 || vendor.costs[0]?.currencyId !== "currency:standing/conclave"
            || vendor.costs[0]?.amount !== offer[0]!.standing || vendor.context.tableId !== "syndicates/Conclave/Conclave, Tempest"
            || routes.some(r => r.rewardItemId === original.rewardItemId && r.id.startsWith("route:conclave-tempest-promotion/")))
            throw new Error("Review Conclave offer: " + original.rewardAlias.value);
        const target: AcquisitionRoute = { ...vendor, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
            costsDisposition: "known", prerequisitesDisposition: "known",
            prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_CONCLAVE_RANK3 }],
            availability: "available", evidence: [...vendor.evidence, evidence] };
        replacements.set(vendor.id, target);
        removed.push({ original, targetId: vendor.id, fingerprint: researchFingerprint(original) });
        const selectable = original.rewardItemId.startsWith("mods:/Lotus/Powersuits/")
            || original.rewardItemId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilConclave");
        if (selectable) promotions.push(AcquisitionRouteSchema.parse({ ...target,
            id: "route:conclave-tempest-promotion/" + idFor(original.rewardItemId), sourceId: promotionSource, sourceKind: "other",
            context: { locationLabel: "Conclave", stageLabel: "Rank 3 promotion", availabilityWindow: "One-time promotion reward",
                variant: "Choose one eligible Tempest-rank mod or sigil when promoted. Only one reward can be claimed." },
            costsDisposition: "none", costs: [], availability: "unknown", evidence: [evidence],
        }));
    }
    const removedIds = new Set(removed.map(r => r.original.id));
    return { routes: [...routes.filter(r => !removedIds.has(r.id)).map(r => replacements.get(r.id) ?? r), ...promotions],
        removed: removed.sort((a, b) => a.original.id.localeCompare(b.original.id, "en")) };
}

export function buildConclaveTempestReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:conclave-tempest-promotion/")
        || r.sourceId === vendorSource && r.evidence.some(e => e.field === evidence.field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|conclave-tempest", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "conclave-tempest", status: "in progress",
            nextAction: "Verify item-level alternatives and whether the one-time promotion reward was claimed.",
        }));
}

export function auditConclaveTempest(routes: readonly AcquisitionRoute[], removed: ReturnType<typeof reconcileConclaveTempest>["removed"]) {
    if (removed.length !== 29 || routes.some(r => r.sourceId === originalSource && r.id.startsWith("local-route:"))) throw new Error("Stale Conclave crosswalk.");
    for (const entry of removed) {
        const target = routes.find(r => r.id === entry.targetId);
        const offer = snapshot.offers.find(o => o.name === entry.original.rewardAlias.value);
        const promotion = routes.filter(r => r.rewardItemId === entry.original.rewardItemId && r.sourceId === promotionSource);
        const selectable = entry.original.rewardItemId.startsWith("mods:/Lotus/Powersuits/")
            || entry.original.rewardItemId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilConclave");
        if (!target || !offer || target.rewardItemId !== entry.original.rewardItemId || target.sourceId !== vendorSource
            || target.costs[0]?.amount !== offer.standing || !target.prerequisites.some(p => p.id === PR.SYNDICATE_CONCLAVE_RANK3)
            || researchFingerprint(entry.original) !== entry.fingerprint || promotion.length !== (selectable ? 1 : 0)
            || promotion.some(p => p.costs.length || p.availability !== "unknown"))
            throw new Error("Invalid Conclave crosswalk: " + entry.original.rewardAlias.value);
    }
}
