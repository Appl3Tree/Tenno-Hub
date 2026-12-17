import { useState } from "react";
import { getAcquisitionRoutesByCatalogId } from "../../catalog/items/itemAcquisition";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { RelicAvailabilityStatus } from "../../domain/catalog/relicAvailability";
import { getRelicInventoryIds } from "../../domain/items/relicInventory";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { AcquisitionRouteList } from "./AcquisitionRouteList";

const statusText: Record<RelicAvailabilityStatus, string> = {
    available: "Mission methods are listed below when recorded.",
    prime_resurgence: "Currently offered by Varzia through Prime Resurgence.",
    baro: "Offered on Baro Ki’Teer’s rotation.",
    vaulted: "Vaulted from normal drops. Owned copies can still be opened.",
    retired: "Retired from drop tables. Owned copies can still be opened.",
    unknown: "Current farming availability is unverified.",
};

/** Load acquisition routes for every exact refinement identity of this relic. */
export function RelicAcquisitionMethods({ relicKey, availability }: { relicKey: string; availability: RelicAvailabilityStatus }) {
    const [expanded, setExpanded] = useState(false);
    const [routes, setRoutes] = useState<readonly AcquisitionRoute[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const [tier, name] = relicKey.toLowerCase().split(/\s+/);
    async function toggle() {
        setExpanded(!expanded);
        if (expanded || (routes && !error) || loading) return;
        setLoading(true);
        setError(false);
        try {
            const ids = tier && name ? getRelicInventoryIds(`data:relic/${tier}/${name}`) : [];
            const lists = await Promise.all(ids.map(id => getAcquisitionRoutesByCatalogId(id as CatalogId)));
            setRoutes([...new Map(lists.flat().map(route => [route.id, route])).values()]);
        } catch {
            setError(true);
        } finally {
            setLoading(false);
        }
    }
    const missionStatus = availability === "available" ? "available" : availability === "unknown" ? "unknown" : "unavailable";
    return <div className="space-y-2">
        <p className="text-xs text-[color:var(--wf-text-muted)]">{statusText[availability]}</p>
        <button type="button" aria-expanded={expanded} onClick={toggle} className="text-xs underline text-[color:var(--wf-text-strong)]">
            {expanded ? "Hide relic acquisition methods" : "Show relic acquisition methods"}
        </button>
        {expanded && <>
            {loading && <p className="text-xs">Loading acquisition methods…</p>}
            {error && <p role="alert" className="text-xs">Methods could not be loaded. Close and reopen to retry.</p>}
            {routes?.length === 0 && <p className="text-xs">No structured acquisition methods are recorded.</p>}
            {routes && routes.length > 0 && <AcquisitionRouteList routes={routes} relicMissionStatus={missionStatus} />}
        </>}
    </div>;
}
