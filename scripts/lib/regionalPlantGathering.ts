import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { regionGates } from "./starChartRegionGates";
import { researchFingerprint } from "./researchFingerprint";

const plants = [
    { name: "Ruk's Claw", path: "GftPlantRuksClawMaturePlantItem", revision: 2805231, tileset: "Grineer Settlement", source: "data:plant/grineer-settlement/ruks-claw", regions: ["mars"] },
    { name: "Vestan Moss", path: "MossGroundCoverAPlantItem", revision: 2805230, tileset: "Grineer Asteroid", source: "data:plant/grineer-asteroid/vestan-moss", regions: ["mercury", "saturn", "sedna"] },
    { name: "Frostleaf", path: "WildGingerBPlantItem", revision: 2805234, tileset: "Corpus Outpost", source: "data:plant/corpus-outpost/frostleaf", regions: ["venus", "neptune", "pluto"] },
    { name: "Dusklight Sarracenia", path: "ZenCobraLotusPlantItem", revision: 2805233, tileset: "Grineer Shipyard", source: "data:plant/grineer-shipyard/dusklight-sarracenia", regions: ["ceres"] },
    { name: "Lunar Pitcher", path: "ZenPitcherPlantItem", revision: 2805232, tileset: "Orokin Moon", source: "data:plant/orokin-moon/lunar-pitcher", regions: ["lua"] },
];
const prefix = "items:/Lotus/Types/Items/Plants/MiscItems/";
const regionName = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function buildRegionalPlantGathering(resources: unknown, catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!Array.isArray(resources)) throw new Error("Regional plant resources changed.");
    return plants.flatMap(plant => {
        const id = prefix + plant.path;
        const row = resources.find(r => r && typeof r === "object" && r.uniqueName === id.slice(6));
        if (!catalog[id] || !sources[plant.source] || !row || row.name !== plant.name
            || !String(row.description).includes("gathering " + plant.name + " plants"))
            throw new Error("Review regional plant identity: " + plant.name);
        const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + plant.name,
            sourceUrl: "https://wiki.warframe.com/w/" + plant.name.replace(/ /g, "_") + "?oldid=" + plant.revision,
            field: plant.tileset + " plant locations", confidence: "verified" as const };
        const wfcd = { source: "wfcd" as const, dataset: "WFCD: regional plant identities", recordPath: id.slice(6),
            sourceUrl: "https://github.com/WFCD/warframe-items/blob/master/data/json/Resources.json",
            field: "Gathering location and plant identity", confidence: "verified" as const };
        const interaction = { source: "official" as const, dataset: "Warframe Update 39: Isleweaver",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
            field: "Hold to collect plants and Botanist automatic collection", confidence: "verified" as const };
        return plant.regions.map(region => {
            const gates = regionGates[region];
            if (!gates) throw new Error("Review plant region access: " + region);
            return AcquisitionRouteSchema.parse({
                id: "route:regional-plant/" + plant.path + "/" + region, rewardItemId: id,
                sourceId: plant.source, sourceKind: "other",
                rewardAlias: { value: plant.name, scope: "exact-source", sourceDataset: wiki.dataset,
                    rationale: "The Wiki and WFCD identify this plant in the " + plant.tileset + ".", evidence: wiki },
                context: { locationLabel: regionName(region) + ", " + plant.tileset,
                    stageLabel: "Hold to collect the plant. Oxylus with Botanist can collect automatically." },
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: gates.map(sourcePrerequisiteGate),
                availability: "available", evidence: [wiki, wfcd, interaction],
            });
        });
    });
}

export function buildRegionalPlantReviews(routes: readonly AcquisitionRoute[]) {
    return plants.map(plant => {
        const matching = routes.filter(r => r.sourceId === plant.source).sort((a,b) => a.id.localeCompare(b.id));
        if (matching.length !== plant.regions.length) throw new Error("Review regional plant routes: " + plant.name);
        return { key: matching[0]!.rewardItemId + "|" + plant.source, itemId: matching[0]!.rewardItemId,
            sourceId: plant.source, routeIds: matching.map(r => r.id), fingerprint: researchFingerprint(matching),
            scope: "regional-plant-gathering", status: "in progress",
            nextAction: "Verify node access and alternative acquisitions before item certification." };
    });
}
