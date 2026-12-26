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
const poolEvidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Extractor regional pool",
    sourceUrl: pools.sourceUrl, field: "Salvage in the regional extraction pool", confidence: "verified" };
const sameEvidence = (row: SourceEvidence, expected: SourceEvidence) => row.source === expected.source
    && row.dataset === expected.dataset && row.field === expected.field && row.sourceUrl === expected.sourceUrl
    && row.confidence === expected.confidence;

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
                    deployment, ...(tool.hours === 4 ? [samples] : []), support, poolEvidence] });
        }
    }
    return routes.map(r => changed.get(r.id) ?? r);
}

function reviewedSalvageExtractors(routes: readonly AcquisitionRoute[]) {
    const matches = routes.filter(r => r.rewardItemId === itemId && r.sourceId.startsWith("data:extractor/"));
    if (matches.length !== regions.length * equipment.length || matches.some(r => !r.evidence.some(e => sameEvidence(e, deployment))))
        throw new Error("Salvage extractor review coverage changed.");
    return matches;
}

export function buildSalvageExtractorReviews(routes: readonly AcquisitionRoute[]) {
    return reviewedSalvageExtractors(routes).sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId + "|salvage-extractor|" + r.id, itemId: r.rewardItemId, sourceId: r.sourceId,
        routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "salvage-extractor", status: "in progress",
        nextAction: "Review all other Salvage methods and source-specific fields before certifying the item.",
    }));
}

export function auditSalvageExtractors(routes: readonly AcquisitionRoute[]) {
    const reviewed = reviewedSalvageExtractors(routes);
    for (const region of regions) {
        const sourceId = "data:extractor/" + region.slug;
        const gates = region.gates.map(sourcePrerequisiteGate);
        for (const tool of equipment) {
            const rows = reviewed.filter(r => r.sourceId === sourceId && r.context.variant === tool.name);
            const route = rows[0];
            const observations = route?.evidence.filter(e => e.field === samples.field) ?? [];
            if (rows.length !== 1 || !route || route.sourceKind !== "other" || route.availability !== "available"
                || route.context.locationLabel !== region.label || route.context.availabilityWindow !== `${tool.hours}-hour deployment`
                || route.quantityMin !== null || route.quantityMax !== null
                || route.chance.kind !== "unknown" || route.chance.reasonCode !== "not-published"
                || route.costsDisposition !== "none" || route.costs.length || route.inputDisposition !== "none" || route.inputs.length
                || route.prerequisitesDisposition !== "partially-known" || route.prerequisites.length !== gates.length + 1
                || !route.prerequisites.some(p => p.kind === "other" && p.id === tool.id && p.minimum === undefined)
                || !gates.every(g => route.prerequisites.some(p => p.kind === g.kind && p.id === g.id && p.minimum === g.minimum))
                || !route.evidence.some(e => sameEvidence(e, support)) || !route.evidence.some(e => sameEvidence(e, poolEvidence))
                || observations.length !== (tool.hours === 4 ? 1 : 0)
                || observations.some(e => !sameEvidence(e, samples)))
                throw new Error("Invalid Salvage extractor: " + region.slug + "/" + tool.name);
        }
    }
}
