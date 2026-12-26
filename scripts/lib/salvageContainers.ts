import { createHash } from "node:crypto";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { AcquisitionRouteSchema } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { regionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { PR } from "../../src/domain/ids/prereqIds";
import { SALVAGE_ID } from "./salvageRoutes";
import { indexOfficialResourceRows, isUnstagedResourceRow } from "./regionalResourceDropTables";
import { dataSourceId } from "./normalizedAcquisitionRoutes";
import type { DeOfficialDropRowObservation, OnlineAcquisitionCorpus, WikiLuaModuleObservation } from "./onlineAcquisitionCorpus";

// The published generic Corpus/Grineer container tables do not identify a Salvage payout.
const regions = [
    { name: "Mars", slug: "mars", gates: regionGates.mars!, selection: 0.7588,
        containers: ["Dusty Storage Container", "Dusty Storage Crate"] },
    { name: "Kuva Fortress", slug: "kuva-fortress", gates: [PR.WAR_WITHIN], selection: 0.7588,
        containers: ["Polished Storage Container", "Polished Storage Crate"] },
];

export function buildSalvageContainerRoutes(rows: readonly OfficialRow[], officialHash: string,
    catalog: Readonly<Record<string, unknown>>, sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[SALVAGE_ID]) throw new Error("Salvage identity changed.");
    const rowsBySource = indexOfficialResourceRows(rows);
    const gallery = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Storage Container",
        sourceUrl: "https://wiki.warframe.com/w/Storage_Container?oldid=2827721",
        field: "Container appearance and regional resource pickups", confidence: "verified" as const };
    const selection = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource",
        sourceUrl: "https://wiki.warframe.com/w/Region_Resource?oldid=2774735",
        field: "Regional resource quantities and calculated selection", confidence: "inferred" as const };
    const official = { source: "official" as const, dataset: "Digital Extremes published drop tables",
        sourceUrl: "https://www.warframe.com/droptables", recordKey: officialHash,
        field: "Container Region Resource trigger and table selection", confidence: "verified" as const };
    return regions.flatMap(region => region.containers.map(container => {
        const sourceId = dataSourceId(["resource-by-avatar", container]);
        const published = rowsBySource.get(sourceId)?.filter(r => r.label === "Region Resource");
        const slot = published?.[0]?.chance;
        if (!sources[sourceId] || !published || slot === undefined || !Number.isFinite(slot) || slot <= 0 || slot > 1
            || published.some(r => !isUnstagedResourceRow(r) || r.trigger !== 0.25 || r.chance !== slot)) {
            throw new Error("Review Salvage container source: " + sourceId);
        }
        return AcquisitionRouteSchema.parse({
            id: "route:salvage-container/" + region.slug + "/" + sourceId.split("/")[1], rewardItemId: SALVAGE_ID, sourceId, sourceKind: "enemy",
            rewardAlias: { value: "Salvage", scope: "exact-source", sourceDataset: selection.dataset,
                rationale: "The regional pool supplies Salvage when this container rolls a Region Resource.", evidence: selection },
            context: { enemyId: sourceId, locationLabel: region.name, stageLabel: "Break the storage container" },
            quantityMin: 75, quantityMax: 150,
            chance: { kind: "conditional", value: slot * region.selection, semantics: "table-slot",
                condition: "Container resource table selection followed by the regional resource selection",
                trigger: { kind: "known", value: 0.25, semantics: "independent-roll" } },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: region.gates.map(sourcePrerequisiteGate),
            availability: "available", evidence: [{ ...official, locator: `Resource Drops by Source :: ${container} :: row[0]` }, gallery,
                { ...selection, locator: "Region Resource#Calculated_Drop_Chances" }],
        });
    }));
}

const DROP_MODULE = "Module:DropTables/data";
const RESOURCE_MODULE = "Module:Resources/data";
const RESOURCE_SECTION = "Resource Drops by Source";

export function railjackStorageContainerTableId(variant: string, count: number, poolKey: string): string {
    const signature = createHash("sha256").update(poolKey).digest("hex").slice(0, 24);
    return `resourceByAvatar/${variant}/rolls-${count}/${signature}`;
}

export function railjackStorageContainerRollsLabel(count: number, slotChance: number): string {
    return `${count} resource rolls · ${Number((100 * slotChance).toFixed(8))}% chance for this slot per roll`;
}

function moduleSource(page: WikiLuaModuleObservation, locator: string, field?: string, recordPath?: string): SourceEvidence {
    return { source: "warframe-wiki", confidence: "verified", dataset: page.resolvedTitle,
        sourceUrl: page.permanentUrl!, sourceRevision: `revid:${page.revid}`, recordKey: page.sha256!, locator, field,
        ...(recordPath ? { recordPath } : {}) };
}

type RailjackContainerCorpus = Pick<OnlineAcquisitionCorpus, "getDeManifest" | "getDeDropRows" | "getLuaModule" | "getParsedLuaModule">;
type WikiContainer = { Name?: string; Link?: string; ResourceChance?: number; Resources?: ReadonlyArray<readonly [string, string, ...unknown[]]> };
type WikiResource = { Name?: string; Type?: string; InternalName?: string };

/** Recover the roll count and the slot odds without interpreting count × odds as a probability. */
export function reconcileRailjackStorageContainerRoutes(routes: AcquisitionRoute[], corpus: RailjackContainerCorpus): AcquisitionRoute[] {
    const manifest = corpus.getDeManifest()?.dropTables;
    const dropModule = corpus.getLuaModule("warframe_wiki", DROP_MODULE);
    const resourceModule = corpus.getLuaModule("warframe_wiki", RESOURCE_MODULE);
    const pinnedModule = (page: WikiLuaModuleObservation | null, title: string): page is WikiLuaModuleObservation =>
        page?.resolvedTitle === title && !!page.permanentUrl && !!page.revid && !!page.sha256;
    if (manifest?.status !== "ok" || !manifest.sha256 || !pinnedModule(dropModule, DROP_MODULE) || !pinnedModule(resourceModule, RESOURCE_MODULE))
        throw new Error("Railjack storage container pools require pinned DE and Wiki tables.");
    const containers = corpus.getParsedLuaModule<{ Containers?: Record<string, WikiContainer> }>("warframe_wiki", DROP_MODULE)?.Containers;
    const resources = corpus.getParsedLuaModule<{ Resources?: Record<string, WikiResource> }>("warframe_wiki", RESOURCE_MODULE)?.Resources;
    if (!containers || !resources) throw new Error("Missing Railjack storage container source or resource identities.");

    const variants = Map.groupBy(Object.entries(containers).filter(([name, pool]) => name === pool.Name && pool.Link === "Storage Container"
        && /^(?:Uncommon|Rare|Reinforced) (?:Corpus|Grineer) Storage Container(?: \(\d+\))?$/.test(name)
        && (pool.ResourceChance ?? 0) > 100), ([name]) => name.replace(/ \(\d+\)$/, ""));
    const tables: DeOfficialDropRowObservation[][] = [];
    let active: DeOfficialDropRowObservation[] | undefined;
    for (const row of corpus.getDeDropRows()) {
        if (row.rowIndex === 0 || row.section !== RESOURCE_SECTION || row.sourceHeader !== active?.[0]?.sourceHeader) active = undefined;
        if (row.rowIndex === 0 && row.section === RESOURCE_SECTION && variants.has(row.sourceHeader)
            && /^Resource Drop Chance: [2-9]\d*00\.00%$/.test(row.sourceDropChanceText ?? "")) {
            active = [];
            tables.push(active);
        }
        active?.push(row);
    }
    const exact = new Map<string, { variant: string; count: number; chance: number; tableId: string; label: string; evidence: SourceEvidence[] }>();
    for (const table of tables) {
        const head = table[0]!;
        const percent = Number(head.sourceDropChanceText!.slice("Resource Drop Chance: ".length, -1));
        const count = percent / 100;
        if (table.some((row, i) => row.rowIndex !== i || row.sourceDropChanceText !== head.sourceDropChanceText
            || row.chanceFraction == null || row.chanceFraction <= 0 || row.chanceFraction > 1)
            || Math.abs(table.reduce((sum, row) => sum + row.chanceFraction!, 0) - 1) > table.length * .00005001)
            throw new Error("Invalid Railjack container block: " + head.sourceHeader);
        const labels = new Set(table.map(row => row.rawItemCell));
        const matches = variants.get(head.sourceHeader)!.filter(([, pool]) => pool.ResourceChance === percent
            && labels.size === table.length && pool.Resources?.length === labels.size
            && new Set(pool.Resources.filter(([, type]) => type === "Resource").map(([name]) => name)).size === labels.size
            && pool.Resources.every(([name]) => labels.has(name)));
        if (matches.length !== 1) throw new Error("Ambiguous Railjack container variant: " + head.sourceHeader);
        const [variant, pool] = matches[0]!;
        const sourceId = dataSourceId(["resource-by-avatar", head.sourceHeader]);
        const poolKey = JSON.stringify([RESOURCE_SECTION, variant, count, table.map(row => [row.rawItemCell, row.chancePercent])]);
        const tableId = railjackStorageContainerTableId(variant, count, poolKey);
        const poolEvidence = moduleSource(dropModule, `${DROP_MODULE}#Containers[${variant}].Resources`, JSON.stringify(pool.Resources));
        for (const row of table) {
            const resource = resources[row.rawItemCell];
            if (resource?.Name !== row.rawItemCell || resource.Type !== "Resource" || !resource.InternalName?.startsWith("/Lotus/"))
                throw new Error("Unresolved Railjack container resource: " + row.rawItemCell);
            const key = `${sourceId}|items:${resource.InternalName}`;
            const field = `${row.sourceHeader} | ${row.sourceDropChanceText} | ${row.rawItemCell} — ${row.rarityAndChanceCell}`;
            const prior = exact.get(key);
            if (prior) {
                if (prior.tableId !== tableId || prior.evidence[0]!.field !== field)
                    throw new Error("Competing Railjack container payouts: " + key);
                continue;
            }
            exact.set(key, { variant, count, chance: row.chanceFraction!, tableId, label: row.rawItemCell, evidence: [
                { source: "official", confidence: "verified", dataset: "Digital Extremes published drop tables", sourceUrl: manifest.requestedUrl,
                    sourceRevision: `sha256:${manifest.sha256}`, recordKey: manifest.sha256, locator: row.locator, field },
                poolEvidence, moduleSource(resourceModule, `${RESOURCE_MODULE}#Resources[${row.rawItemCell}].InternalName`, undefined, resource.InternalName),
            ] });
        }
    }
    return routes.map(route => {
        const payout = exact.get(`${route.sourceId}|${route.rewardItemId}`);
        if (!payout || route.sourceKind !== "enemy" || route.context.enemyId !== route.sourceId) return route;
        if (route.context.rotation || route.context.nodeId || route.context.isEvent || route.inputs.length || route.costs.length
            || route.rewardAlias.value !== payout.label
            || (route.context.tableId !== payout.tableId
                && !(route.context.tableId?.startsWith(`resourceByAvatar/${payout.variant.replace(/ \(\d+\)$/, "")}/`) && route.evidence.some(e =>
                    e.source === "official" && e.confidence === "verified" && e.field?.endsWith("(multi-roll Empyrean container)")))))
            throw new Error("Unexpected legacy Railjack container projection: " + route.id);
        return { ...route, context: { ...route.context, variant: payout.variant,
            tableId: payout.tableId,
            stageLabel: railjackStorageContainerRollsLabel(payout.count, payout.chance) },
            quantityMin: null, quantityMax: null, availability: "available", inputDisposition: "none", costsDisposition: "none",
            chance: { kind: "unknown", reason: "The table publishes a roll count and per-roll selection, not an overall award probability." },
            prerequisitesDisposition: "partially-known", prerequisites: [sourcePrerequisiteGate(PR.SYSTEM_PROXIMA_ACCESS)],
            evidence: [...route.evidence.filter(e => !payout.evidence.some(proof => proof.locator === e.locator)), ...payout.evidence] };
    });
}
