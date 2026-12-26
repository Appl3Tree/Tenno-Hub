import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { researchFingerprint } from "./researchFingerprint";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";

const prefix = "items:/Lotus/Types/Gameplay/InfestedMicroplanet/Resources/";
export const DEIMOS_SURFACE_RESOURCES = [
    { name: "Ganglion", id: prefix + "InfMapricoFruitItem", method: "Haptic Frond", quote: "They are found on Haptic Fronds" },
    { name: "Lucent Teroglobe", id: prefix + "OrbStoneItem", method: "Vitrific Outcrop", quote: "They can be retrieved from Vitrific Outcrops" },
    { name: "Pustulite", id: prefix + "InfGorgaricusSeedItem", method: "Gravid Blastema", quote: "It is found in Gravid Blastemas" },
] as const;

const container = "data:container/deimos/cambion-drift";
const gatheringDataset = "Warframe Wiki: Cambion Drift resources";
const access = { source: "official" as const, dataset: "Warframe Update 29: Heart of Deimos",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/29-0-0", field: "Cambion Drift access after Heart of Deimos",
    confidence: "verified" as const };

export function buildDeimosSurfaceResourceRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const selected = DEIMOS_SURFACE_RESOURCES.filter(resource => catalog[resource.id]);
    if (!selected.length) return [];
    const corpus = loadOnlineAcquisitionCorpus();
    return selected.map(({ id, name, method, quote }) => {
        const proof = readPinnedRouteEvidence(corpus, name, "Lead", text => text.split("\n").find(line =>
            line.includes("[[Cambion Drift]]") && line.includes(quote)));
        if (!proof) throw new Error(`No pinned Cambion Drift pickup for ${name}.`);
        const evidence = { ...proof, dataset: gatheringDataset };
        return AcquisitionRouteSchema.parse({
            id: "route:deimos-surface/" + createHash("sha256").update(`${id}|${container}`).digest("hex").slice(0, 24),
            rewardItemId: id, sourceId: container, sourceKind: "other",
            rewardAlias: { value: name, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The item article names the specific breakable that yields this resource.", evidence },
            context: { locationLabel: "Cambion Drift, Deimos", stageLabel: `Break a ${method}` },
            quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "The reviewed sources do not specify a per-breakable yield or selection rate.", reasonCode: "not-published" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
            availability: "available", evidence: [evidence, access],
        });
    });
}

/** These scoped reviews cover gathering only. Bounties and other alternatives
 * still require full item-level review. */
export function buildDeimosSurfaceResourceReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.dataset === gatheringDataset))
        .sort((a, b) => a.id.localeCompare(b.id)).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|deimos-surface",
            itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id],
            fingerprint: researchFingerprint([r]), scope: "deimos-surface-resource", status: "in progress",
            nextAction: "Verify remaining acquisition alternatives, yields and bounty contexts for this exact resource.",
        }));
}

export function auditDeimosSurfaceResources(routes: readonly AcquisitionRoute[]) {
    const selected = routes.filter(r => r.evidence.some(e => e.dataset === gatheringDataset));
    if (selected.length !== DEIMOS_SURFACE_RESOURCES.length) throw new Error("Incomplete Deimos surface resources");
    for (const resource of DEIMOS_SURFACE_RESOURCES) {
        const matches = selected.filter(r => r.rewardItemId === resource.id && r.sourceId === container);
        const route = matches[0];
        if (matches.length !== 1 || !route || route.quantityMin !== null || route.quantityMax !== null || route.chance.kind !== "unknown"
            || route.context.stageLabel !== `Break a ${resource.method}` || !route.prerequisites.some(p => p.id === PR.HEART_OF_DEIMOS)
            || !route.evidence.some(e => e.locator === `${resource.name}#Lead` && e.sourceRevision?.startsWith("revid:")
                && !!e.recordKey && e.field?.includes(resource.quote)))
            throw new Error("Invalid Deimos surface resource: " + resource.name);
    }
}
