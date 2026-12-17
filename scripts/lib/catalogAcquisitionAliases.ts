export const FORMA_STORE_ID = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
export const FORMA_CANONICAL_ID = "items:/Lotus/Types/Items/MiscItems/Forma";

export function hasVerifiedFormaStoreAlias(records: Readonly<Record<string, { displayName?: string | null; raw?: unknown }>>) {
    const base = records[FORMA_CANONICAL_ID], store = records[FORMA_STORE_ID];
    const raw = base?.raw as { rawLotus?: { storeItemType?: string; storeData?: { DisplayRecipe?: string } } } | undefined;
    return base?.displayName === "Forma" && store?.displayName === "Forma"
        && raw?.rawLotus?.storeItemType === FORMA_STORE_ID.slice("items:".length)
        && raw.rawLotus.storeData?.DisplayRecipe === "/Lotus/Types/Recipes/Components/FormaBlueprint";
}

/** A shared Lotus path and display name identify the same game record across
 * catalog namespaces. Keep old IDs as lookup aliases for profiles and UI.
 */
export function buildCatalogAcquisitionAliases(records: Readonly<Record<string, { displayName?: string | null; raw?: unknown }>>) {
    const aliases: Record<string, string> = {};
    for (const [id, record] of Object.entries(records)) {
        const separator = id.indexOf(":");
        if (separator < 0 || !["items", "modsets", "rivens"].includes(id.slice(0, separator))) continue;
        const path = id.slice(separator + 1);
        const canonicalId = "mods:" + path;
        const canonical = records[canonicalId];
        if (!canonical?.displayName || !record.displayName
            || canonical.displayName.trim().toLowerCase() !== record.displayName.trim().toLowerCase()) continue;
        aliases[id] = canonicalId;
    }
    if (hasVerifiedFormaStoreAlias(records)) aliases[FORMA_STORE_ID] = FORMA_CANONICAL_ID;
    return aliases;
}

export function canonicalizeAcquisitionRewards<T extends { rewardItemId: string }>(routes: readonly T[], aliases: Readonly<Record<string, string>>): T[] {
    return routes.map(route => aliases[route.rewardItemId]
        ? { ...route, rewardItemId: aliases[route.rewardItemId]! } : route);
}
