import { useState } from "react";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { AcquisitionCraftingMethods } from "./AcquisitionCraftingMethods";
import { AcquisitionRouteList } from "./AcquisitionRouteList";
import { loadItemAcquisitionMethodsData } from "./itemAcquisitionMethodsLoader";

export function ItemAcquisitionMethodsBody({ loading, error, routes, blueprintRoutes, recipes }: {
    loading: boolean;
    error: boolean;
    routes: readonly AcquisitionRoute[] | null;
    blueprintRoutes: readonly AcquisitionRoute[];
    recipes: readonly RequirementRecipe[];
}) {
    return <>
        {loading && <p className="text-xs">Loading acquisition methods…</p>}
        {error && <p role="alert" className="text-xs">Methods could not be loaded. Close and reopen to retry.</p>}
        {!loading && !error && routes?.length === 0 && recipes.length === 0 && blueprintRoutes.length === 0 && <p className="text-xs">No structured acquisition methods are recorded.</p>}
        <AcquisitionCraftingMethods recipes={recipes} />
        {routes && routes.length > 0 && <AcquisitionRouteList routes={routes} />}
        {routes?.length === 0 && blueprintRoutes.length > 0 && <section className="space-y-2">
            <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Crafted in Foundry — Blueprint acquisition:</h4>
            <AcquisitionRouteList routes={blueprintRoutes} />
        </section>}
    </>;
}

/** Load only the exact item's route bucket when details are requested. */
type Props = { catalogId: string; sourceIds?: readonly string[] };
export function ItemAcquisitionMethods(props: Props) {
    return <ItemAcquisitionMethodsContent key={JSON.stringify([props.catalogId, props.sourceIds ?? []])} {...props} />;
}

function ItemAcquisitionMethodsContent({ catalogId, sourceIds }: Props) {
    const inventoryId = getResourceRewardInventoryId(catalogId);
    const [expanded, setExpanded] = useState(false);
    const [routes, setRoutes] = useState<readonly AcquisitionRoute[] | null>(null);
    const [blueprintRoutes, setBlueprintRoutes] = useState<readonly AcquisitionRoute[]>([]);
    const [recipes, setRecipes] = useState<readonly RequirementRecipe[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    async function toggle() {
        setExpanded(!expanded);
        if (expanded || (routes && !error) || loading) return;
        setLoading(true); setError(false);
        try {
            const loaded = await loadItemAcquisitionMethodsData(catalogId, sourceIds);
            setRecipes(loaded.recipes);
            setRoutes(loaded.routes);
            setBlueprintRoutes(loaded.blueprintRoutes);
            setError(loaded.error);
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
        {expanded && <ItemAcquisitionMethodsBody loading={loading} error={error} routes={routes} blueprintRoutes={blueprintRoutes} recipes={recipes} />}
    </div>;
}
