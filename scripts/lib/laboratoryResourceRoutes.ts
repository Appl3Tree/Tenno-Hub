import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { regionalResourceSourceId } from "./regionResourceMission";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import pools from "../data/region-resource-pools.v1.json";

const missions = ["armatus", "cambire", "effervo", "persto", "nex", "munio"];
const resources = [["Nano", "Nano Spores"], ["Cell", "Orokin Cell"], ["Neurodes", "Neurodes"], ["Mutagen", "Mutagen Sample"]] as const;
const evidence = [
    { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Albrecht’s Laboratories", sourceUrl: "https://wiki.warframe.com/w/Albrecht%27s_Laboratories", field: "Laboratory access and resource region", confidence: "verified" as const },
    { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource exceptions", sourceUrl: "https://wiki.warframe.com/w/Region_Resource#Albrecht's_Laboratories", field: "Eximus may drop Deimos regional resources", confidence: "verified" as const },
];

/** Laboratory tiles use their own drops. Only the documented Eximus exception
 * supports a Deimos regional-resource opportunity there. */
export function reconcileLaboratoryResources(routes: AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const replacements = new Map<string, AcquisitionRoute>();
    const added: AcquisitionRoute[] = [];
    for (const slug of missions) {
        const sourceId = "data:node/deimos/" + slug;
        const node = STAR_CHART_NODES.find(n => n.id === "node:mr/deimos/" + slug);
        if (!node || !sources[sourceId]) throw new Error("Missing laboratory mission: " + sourceId);
        for (const [key, name] of resources) {
            const path = (pools.ids as Record<string, string>)[key];
            const rewardItemId = "items:/Lotus/Types/" + path;
            if (!path || !catalog[rewardItemId]) throw new Error("Missing Deimos resource: " + key);
            const old = routes.filter(r => r.sourceId === sourceId && r.rewardItemId === rewardItemId
                && r.context.stageLabel === "Regional enemy and container pickups"
                && r.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource"));
            if (old.length > 1) throw new Error("Duplicate laboratory pickup: " + sourceId + " " + key);
            if (routes.some(r => r.sourceId === sourceId && r.rewardItemId === rewardItemId
                && r.context.stageLabel === "Defeat Eximus enemies for a possible Deimos regional resource"))
                throw new Error("Laboratory Eximus route already exists");
            const id = old[0]?.id ?? "route:lab-eximus-resource/" + createHash("sha256").update(sourceId + "|" + rewardItemId).digest("hex").slice(0, 24);
            const route = AcquisitionRouteSchema.parse({ id, rewardItemId, sourceId, sourceKind: "mission",
                rewardAlias: { value: name, scope: "exact-source", sourceDataset: evidence[1]!.dataset,
                    rationale: "Eximus enemies in the laboratories may drop Deimos regional resources.", evidence: evidence[1] },
                context: { nodeId: regionalResourceSourceId(node), gameMode: node.missionType, isEvent: false,
                    locationLabel: "Albrecht’s Laboratories, Deimos", stageLabel: "Defeat Eximus enemies for a possible Deimos regional resource" },
                quantityMin: null, quantityMax: null,
                chance: { kind: "unknown", reason: "The Eximus exception is documented. Its resource selection rate and yield are unverified." },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [
                    ...(slug === "armatus" ? [PR.DEADLOCK_PROTOCOL] : []), PR.WHISPERS_WALL,
                ].map(sourcePrerequisiteGate), availability: "available", evidence,
            });
            if (old[0]) replacements.set(old[0].id, route); else added.push(route);
        }
    }
    return [...routes.map(r => replacements.get(r.id) ?? r), ...added];
}

export function auditLaboratoryResources(routes: readonly AcquisitionRoute[]): void {
    const lab = routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource exceptions"));
    if (lab.length !== missions.length * resources.length) throw new Error("Incomplete laboratory resource exceptions");
    for (const slug of missions) for (const [key] of resources) {
        const id = "items:/Lotus/Types/" + (pools.ids as Record<string, string>)[key];
        const matches = lab.filter(r => r.sourceId === "data:node/deimos/" + slug && r.rewardItemId === id);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.chance.kind !== "unknown" || r.quantityMin !== null || r.quantityMax !== null
            || !r.prerequisites.some(g => g.id === PR.WHISPERS_WALL)
            || slug === "armatus" && !r.prerequisites.some(g => g.id === PR.DEADLOCK_PROTOCOL))
            throw new Error("Invalid laboratory resource exception: " + slug + " " + key);
    }
    if (routes.some(r => missions.some(slug => r.sourceId === "data:node/deimos/" + slug)
        && r.context.stageLabel === "Regional enemy and container pickups" && r.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource")))
        throw new Error("Unsupported laboratory regional pickup remains");
}
