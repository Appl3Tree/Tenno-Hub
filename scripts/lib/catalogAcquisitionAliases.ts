import { TAU_COLEOPTERA_ID, TAU_SPECIMEN_BASE_ID } from "../../src/domain/items/tauSpecimenIdentity";
import { LITH_G12_PAIRS } from "../../src/domain/items/lithG12Identity";
/** The pinned relic definitions are checked by reconcileLithG12Views and
 * buildRelicRefinementRoutes before these aliases are published. */
export function hasLithG12Alias(alias: string, canonical: string, records: Readonly<Record<string, { displayName?: string | null }>>) {
    return LITH_G12_PAIRS.some(pair => pair.alternate === alias && pair.primary === canonical)
        && Boolean(records[alias]?.displayName) && records[alias]?.displayName === records[canonical]?.displayName;
}

export const FORMA_STORE_ID = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
export const FORMA_CANONICAL_ID = "items:/Lotus/Types/Items/MiscItems/Forma";

export function hasVerifiedFormaStoreAlias(records: Readonly<Record<string, { displayName?: string | null; raw?: unknown }>>) {
    const base = records[FORMA_CANONICAL_ID], store = records[FORMA_STORE_ID];
    const raw = base?.raw as { rawLotus?: { storeItemType?: string; storeData?: { DisplayRecipe?: string } } } | undefined;
    return base?.displayName === "Forma" && store?.displayName === "Forma"
        && raw?.rawLotus?.storeItemType === FORMA_STORE_ID.slice("items:".length)
        && raw.rawLotus.storeData?.DisplayRecipe === "/Lotus/Types/Recipes/Components/FormaBlueprint";
}

/** These two StoreItems paths are blueprint projections of the matching
 * RecipeItem paths. Check the recipe's actual result as well as the names. */
export const OROKIN_BLUEPRINT_STORE_ALIASES = ["Catalyst", "Reactor"].map(kind => ({
    alias: "items:/Lotus/StoreItems/Types/Recipes/Components/Orokin" + kind + "Blueprint",
    canonical: "items:/Lotus/Types/Recipes/Components/Orokin" + kind + "Blueprint",
    result: "/Lotus/Types/Items/MiscItems/Orokin" + kind,
}));

export function hasVerifiedOrokinBlueprintAlias(alias: string, canonical: string,
    records: Readonly<Record<string, { displayName?: string | null; raw?: unknown }>>) {
    const spec = OROKIN_BLUEPRINT_STORE_ALIASES.find(s => s.alias === alias && s.canonical === canonical);
    if (!spec) return false;
    const base = records[canonical], store = records[alias];
    const raw = base?.raw as { rawLotus?: { data?: { resultItemType?: string } } } | undefined;
    const normalize = (name: string | null | undefined) => name?.replace(/\s+/g, "").toLowerCase();
    return Boolean(base?.displayName && store?.displayName && normalize(base.displayName) === normalize(store.displayName)
        && raw?.rawLotus?.data?.resultItemType === spec.result);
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
    if (records[TAU_SPECIMEN_BASE_ID] || records[TAU_COLEOPTERA_ID]) {
        if (records[TAU_SPECIMEN_BASE_ID]?.displayName !== "Coleoptera Lashalus"
            || records[TAU_COLEOPTERA_ID]?.displayName !== "Coleoptera Lashalus")
            throw new Error("Tau specimen catalog identities changed.");
        aliases[TAU_SPECIMEN_BASE_ID] = TAU_COLEOPTERA_ID;
    }
    if (hasVerifiedFormaStoreAlias(records)) aliases[FORMA_STORE_ID] = FORMA_CANONICAL_ID;
    for (const { alias, canonical } of OROKIN_BLUEPRINT_STORE_ALIASES) {
        if (!records[alias] && !records[canonical]) continue;
        if (!hasVerifiedOrokinBlueprintAlias(alias, canonical, records)) throw new Error("Orokin blueprint alias changed: " + alias);
        aliases[alias] = canonical;
    }
    for (const pair of LITH_G12_PAIRS) {
        if (!records[pair.primary] && !records[pair.alternate]) continue;
        if (!hasLithG12Alias(pair.alternate, pair.primary, records)) throw new Error("Lith G12 catalog identities changed.");
        aliases[pair.alternate] = pair.primary;
    }
    return aliases;
}

export function canonicalizeAcquisitionRewards<T extends { rewardItemId: string }>(routes: readonly T[], aliases: Readonly<Record<string, string>>): T[] {
    return routes.map(route => aliases[route.rewardItemId]
        ? { ...route, rewardItemId: aliases[route.rewardItemId]! } : route);
}
