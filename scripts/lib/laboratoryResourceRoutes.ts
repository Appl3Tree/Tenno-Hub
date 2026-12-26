import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { loadOnlineAcquisitionCorpus, type OnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import type { PassBPrimarySourceRef } from "./passBRouteOpportunityBridge";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import pools from "../data/region-resource-pools.v1.json";

const missions = ["armatus", "cambire", "effervo", "persto", "nex", "munio"];
const resources = [["Nano", "Nano Spores"], ["Cell", "Orokin Cell"], ["Neurodes", "Neurodes"], ["Mutagen", "Mutagen Sample"]] as const;
const CORPUS_PATH = fileURLToPath(new URL("../../.cache/online-acquisition-corpus/", import.meta.url));
const MISSION_MODULE = "Module:Missions/data";
const REGION_PAGE = "Region Resource";
const LABS = "Albrecht's Laboratories";
export const LAB_EXIMUS_STAGE = "Defeat Eximus enemies for a possible Deimos regional resource";
export const LAB_EXIMUS_LOCATION = "Albrecht’s Laboratories, Deimos";

export function* readLaboratoryEximusPickups(corpus: Pick<OnlineAcquisitionCorpus, "getPageObservation" | "getLuaModule" | "getParsedLuaModule"> | null) {
    const region = corpus?.getPageObservation("warframe_wiki", REGION_PAGE);
    const module = corpus?.getLuaModule("warframe_wiki", MISSION_MODULE);
    if (!corpus || region?.resolvedTitle !== REGION_PAGE || region.revid !== 2774735 || !region.permanentUrl || !region.sha256
        || module?.resolvedTitle !== MISSION_MODULE || !module.revid || !module.permanentUrl || !module.sha256) return;
    const data = corpus.getParsedLuaModule<{
        MissionDetails?: readonly { Name: string; InternalName: string; Planet: string; Type: string; Tileset: string; Requirements: string }[];
        RegionResources?: Record<string, string[]>;
    }>("warframe_wiki", MISSION_MODULE);
    const names = data?.RegionResources?.Deimos;
    if (names?.length !== resources.length || !resources.every(([, label]) => names.includes(label))) return;
    const exception: PassBPrimarySourceRef = { url: region.permanentUrl, revision: region.revid, sha256: region.sha256,
        retrievedAtUtc: region.retrievedAtUtc, locator: `${REGION_PAGE}#Albrecht's_Laboratories`,
        excerpt: "Eximus enemies may still drop Deimos regional resources." };
    for (const slug of missions) {
        const armatus = slug === "armatus";
        const requirements = armatus ? "Must have [[The Deadlock Protocol]] and [[Whispers in the Walls]] completed to access"
            : "Must have [[Whispers in the Walls]] completed to access";
        const nodes = data?.MissionDetails?.filter(row => row.Name.toLowerCase() === slug && row.Planet === "Deimos" && row.Tileset === LABS
            && /^SolNode\d+$/.test(row.InternalName) && row.Requirements === requirements);
        if (nodes?.length !== 1) continue;
        const node = nodes[0]!;
        const mission: PassBPrimarySourceRef = { url: module.permanentUrl, revision: module.revid, sha256: module.sha256,
            retrievedAtUtc: module.retrievedAtUtc, locator: `${MISSION_MODULE}#MissionDetails[${node.InternalName}] / RegionResources.Deimos`,
            excerpt: JSON.stringify({ ...node, RegionResources: { Deimos: names } }) };
        for (const [key, name] of resources) yield {
            name, key, sourceId: `data:node/deimos/${slug}`, gameMode: node.Type,
            itemPath: `/Lotus/Types/${(pools.ids as Record<string, string>)[key]}`,
            prerequisiteIds: [...(armatus ? [PR.DEADLOCK_PROTOCOL] : []), PR.WHISPERS_WALL],
            primarySources: [exception, mission],
        };
    }
}

function projectsFormidoCache(route: AcquisitionRoute): boolean {
    return route.sourceKind === "mission" && missions.some(slug => route.sourceId === `data:node/deimos/${slug}`)
        && route.evidence.some(e => [e.locator, e.field, e.recordKey].some(text => text?.includes("Deimos/Formido (Caches)")));
}

/** Laboratory tiles use their own drops. Only the documented Eximus exception
 * supports a Deimos regional-resource opportunity there. */
export function reconcileLaboratoryResources(routes: AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    routes = routes.filter(route => !projectsFormidoCache(route));
    const facts = [...readLaboratoryEximusPickups(loadOnlineAcquisitionCorpus(CORPUS_PATH))];
    if (facts.length !== missions.length * resources.length) throw new Error("Missing pinned laboratory Eximus scope");
    const replacements = new Map<string, AcquisitionRoute>();
    const added: AcquisitionRoute[] = [];
    for (const { name, key, itemPath, sourceId, gameMode, prerequisiteIds, primarySources } of facts) {
        if (!sources[sourceId]) throw new Error("Missing laboratory mission: " + sourceId);
        const rewardItemId = `items:${itemPath}`;
        if (!catalog[rewardItemId]) throw new Error("Missing Deimos resource: " + key);
        const old = routes.filter(r => r.sourceId === sourceId && r.rewardItemId === rewardItemId
            && r.context.stageLabel === "Regional enemy and container pickups"
            && r.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource"));
        if (old.length > 1) throw new Error("Duplicate laboratory pickup: " + sourceId + " " + key);
        if (routes.some(r => r.sourceId === sourceId && r.rewardItemId === rewardItemId && r.context.stageLabel === LAB_EXIMUS_STAGE))
            throw new Error("Laboratory Eximus route already exists");
        const id = old[0]?.id ?? "route:lab-eximus-resource/" + createHash("sha256").update(sourceId + "|" + rewardItemId).digest("hex").slice(0, 24);
        const evidence = primarySources.map((ref, index) => ({ source: "warframe-wiki" as const, confidence: "verified" as const,
            dataset: index === 0 ? "Warframe Wiki: Region Resource exceptions" : `Warframe Wiki: ${MISSION_MODULE}`,
            sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, recordKey: ref.sha256, locator: ref.locator,
            retrievedAt: ref.retrievedAtUtc, field: ref.excerpt }));
        const route = AcquisitionRouteSchema.parse({ id, rewardItemId, sourceId, sourceKind: "mission",
            rewardAlias: { value: name, scope: "exact-source", sourceDataset: evidence[0]!.dataset,
                rationale: "Eximus enemies in the laboratories may drop Deimos regional resources.", evidence: evidence[0] },
            context: { nodeId: sourceId, gameMode, isEvent: false, locationLabel: LAB_EXIMUS_LOCATION, stageLabel: LAB_EXIMUS_STAGE },
            quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "The Eximus exception is documented. Its resource selection rate and yield are unverified." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: prerequisiteIds.map(sourcePrerequisiteGate), availability: "available", evidence,
        });
        if (old[0]) replacements.set(old[0].id, route); else added.push(route);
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
    if (routes.some(r => projectsFormidoCache(r) || missions.some(slug => r.sourceId === "data:node/deimos/" + slug)
        && r.context.stageLabel === "Regional enemy and container pickups" && r.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource")))
        throw new Error("Unsupported laboratory regional pickup remains");
}
