import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import pools from "../data/region-resource-pools.v1.json";
import { regionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";

const itemId = "items:/Lotus/Types/Items/MiscItems/Salvage";
const regions = [
    { slug: "mars", label: "Mars", gates: regionGates.mars!, observed: 67, range: "616–1197", pool: "planet:mars" },
    { slug: "jupiter", label: "Jupiter", gates: regionGates.jupiter!, observed: 52, range: "654–1173", pool: "planet:jupiter" },
    { slug: "sedna", label: "Sedna", gates: regionGates.sedna!, observed: 34, range: "614–1196", pool: "planet:sedna" },
    { slug: "kuva-fortress", label: "Kuva Fortress", gates: [PR.WAR_WITHIN], observed: 60, range: "602–1187", pool: "region:kuva_fortress" },
];
const equipment = [
    { name: "Titan Extractor", hours: 4, id: "items:/Lotus/Types/Ship/BasicResourceDrone" },
    { name: "Distilling Extractor", hours: 8, id: "items:/Lotus/Types/Ship/BasicUcResourceDrone" },
];
const deployment: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Extractor",
    sourceUrl: "https://wiki.warframe.com/w/Extractor?oldid=2834359",
    field: "Regional extraction and reusable extractor deployment", confidence: "verified" };
const samples: SourceEvidence = { ...deployment, field: "Observed Titan extraction sample, not an exact rate or guaranteed range", confidence: "inferred" };
const support: SourceEvidence = { source: "official", dataset: "Warframe Support: Extractors",
    sourceUrl: "https://support.warframe.com/hc/en-us/articles/200492204-Extractors",
    field: "Deployment requirements and extractor duration", confidence: "verified" };

export function reconcileSalvageExtractors(routes: readonly AcquisitionRoute[]) {
    const changed = new Map<string, AcquisitionRoute>();
    for (const region of regions) {
        const pool = (pools.pools as Record<string, Array<string | [string, number, number, number]>>)[region.pool];
        if (!pool?.some(row => Array.isArray(row) && row[0] === "Salvage"))
            throw new Error("Salvage extraction pool changed: " + region.slug);
        for (const tool of equipment) {
            const matches = routes.filter(r => r.rewardItemId === itemId && r.sourceId === "data:extractor/" + region.slug
                && r.context.variant === tool.name && r.sourceKind === "other");
            const r = matches[0];
            if (matches.length !== 1 || !r || r.chance.kind !== "unknown" || r.quantityMin !== null || r.quantityMax !== null)
                throw new Error("Review Salvage extractor projection: " + region.slug + "/" + tool.name);
            const reason = tool.hours === 4
                ? "The Wiki reports " + region.observed + " successes in 100 Titan deployments and observed yields of " + region.range
                    + ". Exact probability and guaranteed yield bounds are unpublished."
                : "The cited sources do not publish the Salvage-specific Distilling selection probability or yield bounds.";
            changed.set(r.id, { ...r, context: { ...r.context, locationLabel: region.label,
                variant: tool.name, availabilityWindow: tool.hours + "-hour deployment",
                stageLabel: "Unlock the region's mission nodes, build an extractor and deploy it" },
                chance: { kind: "unknown", reasonCode: "not-published", reason },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known",
                prerequisites: [...region.gates.map(sourcePrerequisiteGate), { kind: "other", id: tool.id }],
                availability: "available", evidence: [...r.evidence.filter(e => e.dataset !== deployment.dataset),
                    deployment, ...(tool.hours === 4 ? [samples] : []), support,
                    { source: "warframe-wiki", dataset: "Warframe Wiki: Extractor regional pool", sourceUrl: pools.sourceUrl,
                        field: "Salvage in the regional extraction pool", confidence: "verified" }] });
        }
    }
    return routes.map(r => changed.get(r.id) ?? r);
}

export function buildSalvageExtractorReviews(routes: readonly AcquisitionRoute[]) {
    const matches = routes.filter(r => r.rewardItemId === itemId && r.sourceId.startsWith("data:extractor/")
        && r.evidence.some(e => e.field === deployment.field));
    if (matches.length !== 8) throw new Error("Salvage extractor review count changed.");
    return matches.sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId + "|salvage-extractor|" + r.id, itemId: r.rewardItemId, sourceId: r.sourceId,
        routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "salvage-extractor", status: "in progress",
        nextAction: "Review all other Salvage methods and source-specific fields before certifying the item.",
    }));
}

export function auditSalvageExtractors(routes: readonly AcquisitionRoute[]) {
    const reviews = buildSalvageExtractorReviews(routes);
    for (const review of reviews) {
        const r = routes.find(row => row.id === review.routeIds[0])!;
        if (r.chance.kind !== "unknown" || r.chance.reasonCode !== "not-published" || r.quantityMin !== null
            || !r.prerequisites.some(p => p.id.includes("ResourceDrone")) || r.availability !== "available")
            throw new Error("Invalid Salvage extractor: " + r.id);
    }
}
