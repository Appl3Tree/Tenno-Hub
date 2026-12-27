import { useState } from "react";
import { getActiveAcquisitionManifest } from "../../domain/items/acquisitionAssetManifest";
import type { RelicAvailabilityStatus } from "../../domain/catalog/relicAvailability";
import { getRelicInventoryIds } from "../../domain/items/relicInventory";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { loadDossierRoutes } from "../dossier/dossierPrebuiltProjection";
import { filterRelicFarmingRoutes } from "./acquisitionPresentation";
import { AcquisitionWorkbench } from "./ItemAcquisitionMethods";

const statusText: Record<RelicAvailabilityStatus, string> = {
    available: "Mission methods are listed below when recorded.",
    prime_resurgence: "Currently offered by Varzia through Prime Resurgence.",
    baro: "Offered on Baro Ki’Teer’s rotation.",
    vaulted: "Vaulted from normal drops. Owned copies can still be opened.",
    retired: "Retired from drop tables. Owned copies can still be opened.",
    unknown: "Current farming availability is unverified.",
};

type RelicAcquisitionProps = { relicKey: string; availability: RelicAvailabilityStatus };

/** Load acquisition routes for every exact refinement identity of this relic. */
export function RelicAcquisitionMethods(props: RelicAcquisitionProps) {
    return <RelicAcquisitionMethodsContent key={props.relicKey} {...props} />;
}

function RelicAcquisitionMethodsContent({ relicKey, availability }: RelicAcquisitionProps) {
    const [expanded, setExpanded] = useState(false);
    const [routes, setRoutes] = useState<readonly AcquisitionRoute[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    async function toggle() {
        setExpanded(!expanded);
        if (expanded || (routes && !error) || loading) return;
        setLoading(true);
        setError(false);
        try {
            const [tier, name] = relicKey.toLowerCase().split(/\s+/);
            const ids = tier && name ? getRelicInventoryIds(`data:relic/${tier}/${name}`) : [];
            const manifest = getActiveAcquisitionManifest();
            const lists = await Promise.all(ids.map(id => loadDossierRoutes(id, manifest)));
            setRoutes(filterRelicFarmingRoutes(lists.flat()));
        } catch {
            setError(true);
        } finally {
            setLoading(false);
        }
    }
    const missionStatus = availability === "available" ? "available" : availability === "unknown" ? "unknown" : "unavailable";
    return <div className="space-y-2">
        <p className="text-xs text-[color:var(--wf-text-muted)]">{statusText[availability]}</p>
        <button type="button" aria-expanded={expanded} onClick={toggle} className="inline-flex min-h-11 items-center text-xs underline text-[color:var(--wf-text-strong)] sm:min-h-8">
            {expanded ? "Hide relic acquisition methods" : "Show relic acquisition methods"}
        </button>
        {expanded && <>
            {loading && <p className="text-xs">Loading acquisition methods…</p>}
            {error && <p role="alert" className="text-xs">Methods could not be loaded. Close and reopen to retry.</p>}
            {routes?.length === 0 && (
                <p className="text-xs text-[color:var(--wf-text-muted)]">
                    {availability === "vaulted" || availability === "retired"
                        ? "No active mission or vendor farming methods — owned copies can still be opened and refined."
                        : "No structured acquisition methods are recorded."}
                </p>
            )}
            {routes && routes.length > 0 && <AcquisitionWorkbench routes={routes} relicMissionStatus={missionStatus} />}
        </>}
    </div>;
}
