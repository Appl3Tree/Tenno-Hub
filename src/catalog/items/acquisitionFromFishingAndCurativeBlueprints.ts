import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionDef } from "./acquisitionFromSources";
import { getRawLotusPath } from "./catalogRecordUtils";

const SOURCE_BY_PATH: ReadonlyArray<readonly [path: string, sourceId: string]> = [
    ["/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBlueprint", "data:vendor/cetus/hai-luk"],
    ["/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBBlueprint", "data:vendor/cetus/hai-luk"],
    ["/Lotus/Types/Restoratives/Consumable/SpearFishingSpearCBlueprint", "data:vendor/cetus/hai-luk"],
    ["/Lotus/Types/Restoratives/Consumable/RobofishSpearBBlueprint", "data:vendor/fortuna/business"],
    ["/Lotus/Types/Restoratives/Consumable/RobofishSpearCBlueprint", "data:vendor/fortuna/business"],
    ["/Lotus/Types/Restoratives/Consumable/CatbrowVampireDisinfectBlueprint", "data:vendor/cetus/teasonai"]
] as const;

function safeString(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function deriveFishingAndCurativeBlueprintAcquisitionByCatalogId(): Record<string, AcquisitionDef> {
    const out: Record<string, AcquisitionDef> = Object.create(null);
    const recordsById = FULL_CATALOG.recordsById;

    for (const [catalogId, rec] of Object.entries(recordsById)) {
        const path = safeString(rec?.path) ?? getRawLotusPath(rec.raw);
        if (!path) continue;

        const match = SOURCE_BY_PATH.find(([candidate]) => candidate === path);
        if (!match) continue;

        out[catalogId] = { sources: [match[1]] };
    }

    return out;
}
