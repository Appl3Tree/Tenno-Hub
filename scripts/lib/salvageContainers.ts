import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { AcquisitionRouteSchema } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { regionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { PR } from "../../src/domain/ids/prereqIds";
import { SALVAGE_ID } from "./salvageRoutes";

// These container appearances are documented by the Storage Container gallery.
// An official source name can contain multiple indistinguishable table rows.
const regions = [
    { name: "Mars", slug: "mars", gates: regionGates.mars!, selection: 0.7588,
        containers: ["dusty-storage-container", "dusty-storage-crate"] },
    { name: "Jupiter", slug: "jupiter", gates: regionGates.jupiter!, selection: 0.7588,
        containers: ["common-corpus-storage-container", "uncommon-corpus-storage-container"] },
    { name: "Sedna", slug: "sedna", gates: regionGates.sedna!, selection: 0.3872,
        containers: ["common-grineer-storage-container", "uncommon-grineer-storage-container"] },
    { name: "Kuva Fortress", slug: "kuva-fortress", gates: [PR.WAR_WITHIN], selection: 0.7588,
        containers: ["polished-storage-container", "polished-storage-crate"] },
];

export function buildSalvageContainerRoutes(rows: readonly OfficialRow[], officialHash: string,
    catalog: Readonly<Record<string, unknown>>, sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[SALVAGE_ID]) throw new Error("Salvage identity changed.");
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
        const sourceId = "data:resourcebyavatar/" + container;
        const published = rows.filter(r => r.section === "Resource Drops by Source" && r.sourceId === sourceId
            && r.label === "Region Resource");
        if (!sources[sourceId] || !published.length || published.some(r => r.trigger !== 0.25))
            throw new Error("Review Salvage container source: " + sourceId);
        const slots = [...new Set(published.map(r => r.chance))];
        if (slots.some(n => !Number.isFinite(n) || n <= 0 || n > 1))
            throw new Error("Invalid container table: " + sourceId);
        const chance = slots.length === 1
            ? { kind: "conditional" as const, value: region.selection, semantics: "table-slot" as const,
                condition: "Regional selection after the container's Region Resource roll",
                trigger: { kind: "known" as const, value: 0.25 * slots[0]!, semantics: "independent-roll" as const } }
            : { kind: "unknown" as const, reasonCode: "unresolved" as const,
                reason: "The published container name has multiple Region Resource slot values. The exact variant is unresolved." };
        return AcquisitionRouteSchema.parse({
            id: "route:salvage-container/" + region.slug + "/" + container, rewardItemId: SALVAGE_ID, sourceId, sourceKind: "enemy",
            rewardAlias: { value: "Salvage", scope: "exact-source", sourceDataset: selection.dataset,
                rationale: "The regional pool supplies Salvage when this container rolls a Region Resource.", evidence: selection },
            context: { enemyId: sourceId, locationLabel: region.name, stageLabel: "Break the storage container" },
            quantityMin: 75, quantityMax: 150, chance,
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: region.gates.map(sourcePrerequisiteGate),
            availability: "available", evidence: [official, gallery, selection],
        });
    }));
}
