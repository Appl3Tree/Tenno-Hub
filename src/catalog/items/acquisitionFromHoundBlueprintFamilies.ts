import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionDef } from "./acquisitionFromSources";
import { getRawLotusPath } from "./catalogRecordUtils";

const HOUND_BLUEPRINT_PREFIX = "/Lotus/Types/Recipes/ZanukaPetParts/";
const HOUND_BLUEPRINT_SOURCES = ["data:lich/tenet"];

function safeString(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function deriveHoundBlueprintFamilyAcquisitionByCatalogId(): Record<string, AcquisitionDef> {
    const out: Record<string, AcquisitionDef> = Object.create(null);
    const recordsById = FULL_CATALOG.recordsById;

    for (const [catalogId, rec] of Object.entries(recordsById)) {
        const path = safeString(rec?.path) ?? getRawLotusPath(rec.raw);
        if (!path?.startsWith(HOUND_BLUEPRINT_PREFIX)) continue;

        out[catalogId] = { sources: HOUND_BLUEPRINT_SOURCES };
    }

    return out;
}
