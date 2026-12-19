import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionDef } from "./acquisitionFromSources";
import { getRawLotusPath } from "./catalogRecordUtils";

const SOURCE_BY_PATH: ReadonlyArray<readonly [path: string, sources: string[]]> = [
    ["/Lotus/Types/Recipes/Drones/BasicResourceDroneBlueprint", ["data:market/credits"]],
    ["/Lotus/Types/Recipes/Drones/BasicUcResourceDroneBlueprint", ["data:market/credits"]],
    ["/Lotus/Types/Recipes/Components/CorruptedBombardBallBlueprint", ["data:baro/void-trader"]],
    ["/Lotus/Types/Recipes/Components/CorruptedLancerBallBlueprint", ["data:vendor/syndicate/arbiters-of-hexis"]],
    ["/Lotus/Types/Recipes/Components/EliteAlertShipDecoBlueprint", ["data:vendor/arbitrations/galatea"]],
    ["/Lotus/Types/Recipes/Components/FormaStanceBlueprint", ["data:vendor/steel-path/teshin"]],
    ["/Lotus/Types/Recipes/Components/InfestedIrradiatedBaitBallBlueprint", ["data:quest/the-jordas-precept"]],
    ["/Lotus/Types/Recipes/Components/MoaBallBlueprint", ["data:vendor/syndicate/the-perrin-sequence"]],
    ["/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint", ["data:events/pyrus-project"]],
    ["/Lotus/Types/Recipes/Components/RollerBallBlueprint", ["data:vendor/syndicate/steel-meridian"]],
    ["/Lotus/Types/Recipes/Components/ShieldDroneBallBlueprint", ["data:vendor/syndicate/cephalon-suda"]],
    ["/Lotus/Types/Recipes/Components/StalkerBallBlueprint", ["data:nightwave/rank-reward"]],
    ["/Lotus/Types/Recipes/Components/UmbraFormaBlueprint", ["data:vendor/steel-path/teshin", "data:nightwave/rank-reward"]]
] as const;

function safeString(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function deriveDroneAndComponentBlueprintAcquisitionByCatalogId(): Record<string, AcquisitionDef> {
    const out: Record<string, AcquisitionDef> = Object.create(null);
    const recordsById = FULL_CATALOG.recordsById;

    for (const [catalogId, rec] of Object.entries(recordsById)) {
        const path = safeString(rec?.path) ?? getRawLotusPath(rec.raw);
        if (!path) continue;

        const match = SOURCE_BY_PATH.find(([candidate]) => candidate === path);
        if (!match) continue;

        out[catalogId] = { sources: match[1] };
    }

    return out;
}
