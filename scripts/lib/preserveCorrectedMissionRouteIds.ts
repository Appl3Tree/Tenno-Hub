import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

// Preserve published route IDs when correcting Naga from Assassination to Rescue.
const ids: Record<string, [string, string]> = {
    "items:/Lotus/Types/Items/Research/ChemFragment": ["route:ecf2b34662c8776962746173", "route:1e36f57264dd34aead7ca6c8"],
    "items:/Lotus/Types/Items/MiscItems/Rubedo": ["route:e518f9b0b7efdbe701767dff", "route:3b62eb60450a470e19325386"],
    "items:/Lotus/Types/Items/MiscItems/AlloyPlate": ["route:37fa8caec2f94fc4e3cb3fac", "route:41df225d59c5bc628fc0ed23"],
    "items:/Lotus/Types/Items/MiscItems/Salvage": ["route:b0479ecf71dd63d4c341b25b", "route:ce59c4f28e0d402d58d9409d"],
};

export function preserveCorrectedMissionRouteIds(routes: AcquisitionRoute[]): AcquisitionRoute[] {
    const seen = new Set<string>();
    const result = routes.map(route => {
        if (route.sourceId !== "data:node/sedna/naga" || !ids[route.rewardItemId]) return route;
        const [current, previous] = ids[route.rewardItemId]!;
        if (route.id !== current || route.context.gameMode !== "Rescue" || seen.has(previous))
            throw new Error("Review corrected Naga route: " + route.id);
        seen.add(previous);
        return { ...route, id: previous };
    });
    if (seen.size !== Object.keys(ids).length) throw new Error("Missing corrected Naga routes");
    return result;
}
