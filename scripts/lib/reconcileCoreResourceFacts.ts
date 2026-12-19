import { STAR_CHART_SOURCE_ID_TO_NODE_ID } from "../../src/domain/catalog/starChart/nodes";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import type { OfficialRow } from "./officialDropTables";
import { regionalResourceMissionGates } from "./starChartRegionGates";

const OXIUM_ID = "items:/Lotus/Types/Items/MiscItems/OxiumAlloy";
const CRYOTIC_ID = "items:/Lotus/Types/Items/MiscItems/Cryotic";
const KUVA_ID = "items:/Lotus/Types/Items/MiscItems/Kuva";
const UNRESOLVED_CACHES: Record<string, true> = { "uranus/prospero": true, "uranus/setebos": true };
const TAMU_SOURCE = "data:node/kuva-fortress/tamu";
const CONCLAVE_VARIANT_SOURCE = "data:node/saturn/variant-team-annihilation";

type NodeRow = { uniqueName: string; name: string; systemName: string };

function appendMissingEvidence(existing: readonly SourceEvidence[], additions: readonly SourceEvidence[]): SourceEvidence[] {
    const result = [...existing];
    for (const item of additions) {
        if (!result.some(e => e.source === item.source && e.dataset === item.dataset
            && (e.recordKey ?? "") === (item.recordKey ?? "")
            && (e.recordPath ?? "") === (item.recordPath ?? "")
            && (e.field ?? "") === (item.field ?? ""))) {
            result.push(item);
        }
    }
    return result;
}

/**
 * Reconcile genuinely provable primary-source facts for Oxium Uranus Caches,
 * Cryotic Conclave match rewards, and Kuva Fortress Tamu Disruption routes.
 * Unpublished enemy/container drop probabilities remain untouched.
 */
export function reconcileCoreResourceFacts(
    routes: readonly AcquisitionRoute[],
    official: readonly OfficialRow[],
    officialSha256: string,
    rawNodes: unknown,
): AcquisitionRoute[] {
    if (!Array.isArray(rawNodes)) throw new Error("Expected Node.json array for core resource reconciliation.");
    const nodes = rawNodes as NodeRow[];
    const cacheWiki: SourceEvidence = {
        source: "warframe-wiki",
        dataset: "Warframe Wiki: Resource Cache",
        sourceUrl: "https://wiki.warframe.com/w/Resource_Cache?oldid=2787973",
        field: "Three caches award rotation C",
        confidence: "verified",
    };
    const officialSnapshotEvidence: SourceEvidence = {
        source: "official",
        dataset: "Digital Extremes published drop tables",
        recordKey: "Missions",
        sourceUrl: "https://www.warframe.com/droptables",
        field: "Resource cache slot, snapshot " + officialSha256,
        confidence: "verified",
    };
    const cryoticConclaveWiki: SourceEvidence = {
        source: "warframe-wiki",
        dataset: "Warframe Wiki: Conclave/Rewards",
        recordPath: "/Lotus/Types/Items/MiscItems/Cryotic",
        field: "Conclave resource reward",
        sourceUrl: "https://wiki.warframe.com/w/Conclave/Rewards",
        confidence: "verified",
    };
    const conclaveSupport: SourceEvidence = {
        source: "official",
        dataset: "Warframe Support: PvP and Duelling",
        sourceUrl: "https://support.warframe.com/hc/en-us/articles/200419864-PvP-and-Duelling",
        field: "Conclave access through the Orbiter console",
        confidence: "verified",
    };
    const kuvaOfficialEvidence: SourceEvidence = {
        source: "official",
        dataset: "Digital Extremes published drop tables",
        recordKey: "Missions",
        sourceUrl: "https://www.warframe.com/droptables",
        field: "Kuva Fortress Disruption reward, snapshot " + officialSha256,
        confidence: "verified",
    };

    const oxiumCacheRows = official.filter(row =>
        row.section === "Missions" && row.gameMode === "Caches" && row.label === "250X Oxium");
    const tamuKuvaRows = official.filter(row =>
        row.section === "Missions" && row.sourceId === TAMU_SOURCE && /^\d+X Kuva$/i.test(row.label));
    if (tamuKuvaRows.length !== 3) throw new Error("Expected 3 official Kuva Disruption slots on Tamu.");

    return routes.map(route => {
        if (route.rewardItemId === OXIUM_ID && route.context.gameMode === "Caches") {
            const name = route.sourceId.match(/^data:node\/(.+)-caches$/)?.[1];
            const row = oxiumCacheRows.find(r => r.sourceId === route.sourceId && r.rotation === route.context.rotation);
            if (!name || !row || route.chance.kind !== "known"
                || Math.abs(route.chance.value - row.chance) > 1e-9
                || route.quantityMin !== 250 || route.quantityMax !== 250) {
                throw new Error("Oxium cache route disagrees with official table: " + route.id);
            }
            const [region, node] = name.split("/");
            const matches = nodes.filter(n =>
                n.systemName.toLowerCase().replace(/ /g, "-") === region
                && n.name.toLowerCase().replace(/ /g, "-") === node);
            const sourceNode = matches.length === 1 ? matches[0] : undefined;
            const nodeId = sourceNode && STAR_CHART_SOURCE_ID_TO_NODE_ID[sourceNode.uniqueName];
            const gates = regionalResourceMissionGates(route.sourceId.replace(/-caches$/, ""));
            const evidence = appendMissingEvidence(route.evidence, [officialSnapshotEvidence, cacheWiki]);
            if (!nodeId || !gates) {
                if (!UNRESOLVED_CACHES[name] || row.isEvent !== true)
                    throw new Error("Review Oxium cache access: " + name);
                const { nodeId: _nodeId, ...context } = route.context;
                void _nodeId;
                return {
                    ...route,
                    context: { ...context, stageLabel: "Published cache reward; current node access unconfirmed." },
                    inputDisposition: "none" as const, inputs: [],
                    costsDisposition: "none" as const, costs: [],
                    prerequisitesDisposition: "unknown" as const, prerequisites: [],
                    availability: "unknown" as const,
                    evidence,
                };
            }
            if (UNRESOLVED_CACHES[name] || row.isEvent === true)
                throw new Error("Review recovered Oxium cache access: " + name);
            return {
                ...route,
                context: { ...route.context, nodeId, isEvent: false, stageLabel: "Open 3 Resource Cache(s)" },
                inputDisposition: "none" as const, inputs: [],
                costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "partially-known" as const,
                prerequisites: gates.map(sourcePrerequisiteGate),
                availability: "available" as const,
                evidence,
            };
        }

        if (route.rewardItemId === CRYOTIC_ID && route.sourceKind === "mission" && route.context.gameMode === "Conclave"
            && (route.sourceId === "data:conclave" || route.sourceId === CONCLAVE_VARIANT_SOURCE)) {
            const additions = route.sourceId === CONCLAVE_VARIANT_SOURCE
                ? [cryoticConclaveWiki, conclaveSupport]
                : [cryoticConclaveWiki];
            return {
                ...route,
                availability: "available" as const,
                inputDisposition: "none" as const, inputs: [],
                costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "partially-known" as const,
                evidence: appendMissingEvidence(route.evidence, additions),
            };
        }

        if (route.rewardItemId === KUVA_ID && route.sourceKind === "mission" && route.sourceId === TAMU_SOURCE) {
            const row = tamuKuvaRows.find(r => r.rotation === route.context.rotation);
            const expectedQty = Number(row?.label.match(/^(\d+)X /i)?.[1] ?? 0);
            if (!row || !expectedQty || route.quantityMin !== expectedQty || route.quantityMax !== expectedQty
                || route.chance.kind !== "known" || Math.abs(route.chance.value - row.chance) > 1e-9
                || row.isEvent !== false) {
                throw new Error("Kuva Tamu route disagrees with official table: " + route.id);
            }
            const gates = [PR.WAR_WITHIN, PR.KUVA_FORTRESS_ACCESS].map(sourcePrerequisiteGate)
                .sort((a, b) => a.id.localeCompare(b.id));
            return {
                ...route,
                context: { ...route.context, nodeId: TAMU_SOURCE, isEvent: false, stageLabel: "Complete a Disruption conduit rotation" },
                inputDisposition: "none" as const, inputs: [],
                costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "partially-known" as const,
                prerequisites: gates,
                availability: "available" as const,
                evidence: appendMissingEvidence(route.evidence, [kuvaOfficialEvidence]),
            };
        }

        return route;
    });
}

export function auditCoreResourceFacts(
    routes: readonly AcquisitionRoute[],
    official: readonly OfficialRow[],
    officialSha256: string,
    rawNodes: unknown,
): void {
    const reconciled = reconcileCoreResourceFacts(routes, official, officialSha256, rawNodes);
    if (reconciled.some((route, index) => route !== routes[index] && JSON.stringify(route) !== JSON.stringify(routes[index])))
        throw new Error("Core resource facts disagree with pinned primary sources.");
}
