import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionDef } from "./acquisitionFromSources";
import { getRawLotusPath } from "./catalogRecordUtils";

const PROSPECTING_RECIPE_PREFIX = "/Lotus/Types/Recipes/DeimosRecipes/Prospecting/";

function safeString(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function deriveDeimosProspectingBlueprintAcquisitionByCatalogId(): Record<string, AcquisitionDef> {
    const out: Record<string, AcquisitionDef> = Object.create(null);
    const recordsById = FULL_CATALOG.recordsById;

    for (const [catalogId, rec] of Object.entries(recordsById)) {
        const path = safeString(rec?.path) ?? getRawLotusPath(rec.raw);
        if (!path?.startsWith(PROSPECTING_RECIPE_PREFIX)) continue;

        out[catalogId] = { sources: ["data:vendor/deimos/otak"] };
    }

    return out;
}
