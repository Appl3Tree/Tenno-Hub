import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

const prefix = "items:/Lotus/Types/Gameplay/InfestedMicroplanet/Resources/";
export const DEIMOS_SURFACE_RESOURCES = [
    { name: "Ganglion", id: prefix + "InfMapricoFruitItem", source: "data:openworld/deimos/haptic-frond", method: "Haptic Frond" },
    { name: "Lucent Teroglobe", id: prefix + "OrbStoneItem", source: "data:openworld/deimos/vitrific-outcrop", method: "Vitrific Outcrop" },
    { name: "Pustulite", id: prefix + "InfGorgaricusSeedItem", source: "data:openworld/deimos/gravid-blastema", method: "Gravid Blastema" },
] as const;

const container = "data:container/deimos/cambion-drift";
const archive = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Cambion Drift resources",
    recordKey: "revision:2825349", sourceRevision: "2825349", authorityLabel: "Warframe Wiki",
    locator: "Cambion Drift > Resources",
    sourceUrl: "https://wiki.warframe.com/w/Cambion_Drift?oldid=2825349", field: "General resources and their surface sources",
    confidence: "verified" as const };
const fandomArchive = { source: "fandom-wiki" as const, dataset: "Fandom archive: Cambion Drift resources",
    recordKey: "revision:2641832", sourceRevision: "2641832", authorityLabel: "Fandom archive",
    locator: "Cambion Drift > Resources",
    sourceUrl: "https://warframe.fandom.com/wiki/Cambion_Drift?oldid=2641832", field: "General resources and their surface sources",
    confidence: "verified" as const };
const access = { source: "official" as const, dataset: "Warframe Update 29: Heart of Deimos",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/29-0-0", field: "Cambion Drift access after Heart of Deimos",
    confidence: "verified" as const };

export function buildDeimosSurfaceResourceRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    return DEIMOS_SURFACE_RESOURCES.flatMap(resource => {
        if (!catalog[resource.id]) return [];
        return [resource.source, container].map(sourceId => {
            const isContainer = sourceId === container;
            const official = resource.name === "Ganglion" && !isContainer ? [{
                source: "official" as const, dataset: "Warframe Update 29: Heart of Deimos",
                sourceUrl: access.sourceUrl, field: "Forbidden Fruit challenge identifies Ganglion from Haptic Fronds",
                confidence: "verified" as const,
            }] : [];
            const evidence = [...official, archive, fandomArchive, access];
            const key = resource.id + "|" + sourceId;
            return AcquisitionRouteSchema.parse({
                id: "route:deimos-surface/" + createHash("sha256").update(key).digest("hex").slice(0, 24),
                rewardItemId: resource.id, sourceId, sourceKind: "other",
                rewardAlias: { value: resource.name, scope: "exact-source", sourceDataset: evidence[0]!.dataset,
                    rationale: isContainer ? "The Deimos resource reference lists resource containers on the Drift."
                        : "The Deimos resource reference identifies the matching surface breakable.", evidence: evidence[0] },
                context: { locationLabel: "Cambion Drift, Deimos", stageLabel: isContainer ? "Open resource containers" : "Break " + resource.method },
                quantityMin: null, quantityMax: null,
                chance: { kind: "unknown", reason: "The reviewed sources do not specify a per-breakable yield or selection rate.", reasonCode: "unresolved" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
                availability: "available", evidence,
            });
        });
    });
}

/** These scoped reviews cover gathering only. Bounties and other alternatives
 * still require full item-level review. */
export function buildDeimosSurfaceResourceReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.dataset === archive.dataset))
        .sort((a, b) => a.id.localeCompare(b.id)).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|deimos-surface",
            itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id],
            fingerprint: researchFingerprint([r]), scope: "deimos-surface-resource", status: "in progress",
            nextAction: "Verify remaining acquisition alternatives, yields and bounty contexts for this exact resource.",
        }));
}

export function auditDeimosSurfaceResources(routes: readonly AcquisitionRoute[]) {
    const selected = routes.filter(r => r.evidence.some(e => e.dataset === archive.dataset));
    if (selected.length !== DEIMOS_SURFACE_RESOURCES.length * 2) throw new Error("Incomplete Deimos surface resources");
    for (const resource of DEIMOS_SURFACE_RESOURCES) for (const source of [resource.source, container]) {
        const matches = selected.filter(r => r.rewardItemId === resource.id && r.sourceId === source);
        const route = matches[0];
        if (matches.length !== 1 || !route || route.quantityMin !== null || route.chance.kind !== "unknown"
            || !route.prerequisites.some(p => p.id === PR.HEART_OF_DEIMOS)
            || !route.evidence.some(e => e.sourceUrl === archive.sourceUrl))
            throw new Error("Invalid Deimos surface resource: " + resource.name + "|" + source);
    }
}
