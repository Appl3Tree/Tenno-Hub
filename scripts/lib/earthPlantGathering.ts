import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

const plants = [
    { name: "Sunlight Threshcone", path: "CommonDayPlantItem", cycle: "Day", revision: 2805846 },
    { name: "Moonlight Threshcone", path: "CommonNightPlantItem", cycle: "Night", revision: 2805847 },
    { name: "Sunlight Dragonlily", path: "UnCommonDayPlantItem", cycle: "Day", revision: 2805844 },
    { name: "Moonlight Dragonlily", path: "UnCommonNightPlantItem", cycle: "Night", revision: 2805843 },
    { name: "Sunlight Jadeleaf", path: "RareDayPlantItem", cycle: "Day", revision: 2805848 },
    { name: "Moonlight Jadeleaf", path: "RareNightPlantItem", cycle: "Night", revision: 2805849 },
];
const prefix = "items:/Lotus/Types/Items/Plants/MiscItems/";
export const EARTH_PLANT_SOURCE = "data:plant/earth/grineer-forest";

export function buildEarthPlantGathering(resources: unknown, catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!Array.isArray(resources) || !sources[EARTH_PLANT_SOURCE]) throw new Error("Earth plant sources changed.");
    const interaction = { source: "official" as const, dataset: "Warframe Update 39: Isleweaver",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0", field: "Hold to collect plants and Botanist automatic collection",
        confidence: "verified" as const };
    const cycle = { source: "official" as const, dataset: "Warframe Update 38.5: Techrot Encore",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", field: "Grineer Forest uses the Cetus day and night cycle",
        confidence: "verified" as const };
    return plants.map(plant => {
        const id = prefix + plant.path;
        const row = resources.find(r => r && typeof r === "object" && r.uniqueName === id.slice(6));
        if (!catalog[id] || !row || row.name !== plant.name || !String(row.description).includes("gathering " + plant.name + " plants that grow on Earth"))
            throw new Error("Review Earth plant identity: " + plant.name);
        const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + plant.name,
            sourceUrl: "https://wiki.warframe.com/w/" + plant.name.replace(/ /g, "_") + "?oldid=" + plant.revision,
            field: "Earth Grineer Forest plant and " + plant.cycle.toLowerCase() + " availability", confidence: "verified" as const };
        const wfcd = { source: "wfcd" as const, dataset: "WFCD: Earth plant identities", recordPath: id.slice(6),
            sourceUrl: "https://github.com/WFCD/warframe-items/blob/master/data/json/Resources.json",
            field: "Gathering location and plant identity", confidence: "verified" as const };
        return AcquisitionRouteSchema.parse({
            id: "route:earth-plant/" + plant.path, rewardItemId: id, sourceId: EARTH_PLANT_SOURCE, sourceKind: "other",
            rewardAlias: { value: plant.name, scope: "exact-source", sourceDataset: wiki.dataset,
                rationale: "The Wiki and WFCD identify this plant in the Earth Grineer Forest.", evidence: wiki },
            context: { locationLabel: "Earth, Grineer Forest", stageLabel: "Hold to collect the plant. Oxylus with Botanist can collect automatically.",
                availabilityWindow: plant.cycle + "time in the Plains of Eidolon/Cetus cycle" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available",
            evidence: [wiki, wfcd, interaction, cycle],
        });
    });
}

export function buildEarthPlantReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === EARTH_PLANT_SOURCE).sort((a,b) => a.id.localeCompare(b.id)).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId, itemId: r.rewardItemId, sourceId: r.sourceId,
        routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "earth-plant-gathering", status: "in progress",
        nextAction: "Verify node access and alternative acquisitions before item certification.",
    }));
}
