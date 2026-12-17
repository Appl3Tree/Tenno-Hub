import { AcquisitionCraftingMethods } from "./AcquisitionCraftingMethods";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { useState } from "react";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import { getAcquisitionRoutesByCatalogId } from "../../catalog/items/itemAcquisition";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { AcquisitionRouteList } from "./AcquisitionRouteList";

/** Load only the exact item's route bucket when details are requested. */
type Props = { catalogId: string; sourceIds?: readonly string[] };
export function ItemAcquisitionMethods(props: Props) {
    return <ItemAcquisitionMethodsContent key={JSON.stringify([props.catalogId, props.sourceIds ?? []])} {...props} />;
}

function ItemAcquisitionMethodsContent({ catalogId, sourceIds }: Props) {
    const inventoryId = getResourceRewardInventoryId(catalogId);
    const [expanded, setExpanded] = useState(false);
    const [routes, setRoutes] = useState<readonly AcquisitionRoute[] | null>(null);
    const [recipes, setRecipes] = useState<readonly RequirementRecipe[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    async function toggle() {
        setExpanded(!expanded);
        if (expanded || (routes && !error) || loading) return;
        setLoading(true); setError(false);
        try {
            const exactId = getCanonicalCatalogId(inventoryId ?? catalogId);
            const filter = sourceIds ? new Set(sourceIds) : null;
            const [routeResult, recipeResult] = await Promise.allSettled([
                getAcquisitionRoutesByCatalogId(exactId as CatalogId),
                filter && !filter.has("data:crafting") ? Promise.resolve([])
                    : import("../../domain/items/productionFarmingRecipes").then(mod => mod.PRODUCTION_CRAFTING_RECIPES[exactId] ?? []),
            ]);
            if (recipeResult.status === "fulfilled") setRecipes(recipeResult.value);
            if (routeResult.status === "rejected" || recipeResult.status === "rejected") setError(true);
            if (routeResult.status === "fulfilled") {
                const rows = routeResult.value;
                setRoutes(filter ? rows.filter(row => filter.has(row.sourceId)) : rows);
            }
        } catch {
            setError(true);
        } finally {
            setLoading(false);
        }
    }
    return <div className="space-y-2">
        {inventoryId && <p className="text-xs">This reward record grants the shared inventory resource. Methods below are for that resource.</p>}
        <button type="button" aria-expanded={expanded} onClick={toggle}
            className="text-sm text-[color:var(--wf-text-strong)] underline">
            {expanded ? "Hide acquisition methods" : "Show acquisition methods"}
        </button>
        {expanded && <>
            {loading && <p className="text-xs">Loading acquisition methods…</p>}
            {error && <p role="alert" className="text-xs">Methods could not be loaded. Close and reopen to retry.</p>}
            {!loading && !error && routes?.length === 0 && recipes.length === 0 && <p className="text-xs">No structured acquisition methods are recorded.</p>}
            <AcquisitionCraftingMethods recipes={recipes} />
            {routes && routes.length > 0 && <AcquisitionRouteList routes={routes} />}
        </>}
    </div>;
}
