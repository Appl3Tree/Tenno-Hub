import { useMemo, useState, type ReactNode } from "react";
import { IntrinsicsPanel } from "../../components/intrinsics/IntrinsicsDetails";
import { WorkspaceAction, WorkspaceSection } from "../../components/workspace/WorkspaceChrome";
import type { PlanetId, StarChartNode } from "../../domain/models/starChart";
import { isWorldStateEntryActive } from "../../lib/worldStateCache";
import type { StarChartRealmViewProps } from "./StarChartHollvaniaView";

const URANUS_PROXIMA = "region:uranus_proxima";
const URANUS_STOPS = ["node:hub/uranus-proxima/pontis-tower", "node:mr/uranus-proxima/scorias-angel", "node:mr/uranus-proxima/the-kuva-wytch"];
const SOURCE_LINK = "inline-flex min-h-11 items-center rounded px-1 text-xs font-medium text-[color:var(--wf-accent-text)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const UTC_TIME = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });

type StarChartProximaViewProps = StarChartRealmViewProps & {
    children: ReactNode;
    selectedPlanetId?: PlanetId | null;
};

export function StarChartProximaView({ children, nodes, onInspectNode, steelPathMode, data, now, selectedPlanetId, matchingNodeIds }: StarChartProximaViewProps) {
    const [showIntrinsics, setShowIntrinsics] = useState(false);
    const visibleNodes = useMemo(() => {
        const result = new Map<string, StarChartNode>();
        for (const node of nodes) {
            if (node.planetId.endsWith("_proxima") && (!matchingNodeIds || matchingNodeIds.has(node.id))) result.set(node.id, node);
        }
        return result;
    }, [nodes, matchingNodeIds]);
    const uranusStops = !selectedPlanetId || selectedPlanetId === URANUS_PROXIMA || matchingNodeIds
        ? URANUS_STOPS.flatMap((id) => {
            const node = visibleNodes.get(id);
            return node ? [node] : [];
        })
        : [];
    const freeFlight = selectedPlanetId && selectedPlanetId !== "region:earth_proxima" && !matchingNodeIds
        ? undefined
        : visibleNodes.get("node:mr/earth/free-flight");
    const outpost = data?.sentientOutposts;
    const outpostExpiry = Date.parse(outpost?.expiry ?? "");
    const currentOutpost = outpost && now < outpostExpiry && isWorldStateEntryActive(outpost, now) ? outpost : null;
    const anomalyLocation = currentOutpost?.mission?.node;
    const anomalyName = anomalyLocation?.replace(/\s+\(Veil(?: Proxima)?\)$/i, "");
    const anomalyNode = anomalyName ? nodes.find((node) => visibleNodes.has(node.id)
        && node.planetId === "region:veil_proxima" && (node.sourceUniqueName === anomalyName || node.name === anomalyName)) : undefined;
    const stormCount = data?.fissures.reduce((count, fissure) => count + Number(
        fissure.isStorm && fissure.isHard === steelPathMode && now < Date.parse(fissure.expiry) && isWorldStateEntryActive(fissure, now),
    ), 0);

    return (
        <div className="min-w-0 space-y-4">
            {showIntrinsics && <IntrinsicsPanel mode="proxima" onClose={() => setShowIntrinsics(false)} />}
            <WorkspaceSection title="Proxima / Railjack" subtitle={`${steelPathMode ? "Steel Path" : "Normal Path"} · Empyrean Navigation`} wrapActions
                actions={<WorkspaceAction variant="primary" className="min-h-11" onClick={() => setShowIntrinsics(true)}>Railjack Intrinsics</WorkspaceAction>}>
                <p className="text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                    {steelPathMode
                        ? "Unlock Origin Steel Path and clear a Railjack node on Normal to open its Steel Path version. Railjack adds 50 enemy levels and more fighters and crewships, without the Steel Path mod drop bonus."
                        : "Complete The Archwing to join a Railjack squad. Build a Railjack via Rising Tide or acquire one to pilot your own ship. Saturn and Neptune require an Intrinsic at Rank 3, Pluto Rank 5, and the Veil Rank 7."}
                </p>
            </WorkspaceSection>
            {children}
            <WorkspaceSection title="Railjack region guide">
                <div className="space-y-3">
                    <section aria-label="Current Proxima activity" className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Current Proxima activity</h3>
                        {data ? (
                            <div className="mt-1 space-y-1.5 text-sm text-[color:var(--wf-text-muted)]">
                                <p>{stormCount ? `${stormCount} active Void ${stormCount === 1 ? "Storm" : "Storms"} on ${steelPathMode ? "Steel Path" : "Normal Path"}.` : "No active Void Storms reported on this path."}</p>
                                {currentOutpost ? (
                                    <p className="wrap-anywhere">Veil Sentient Anomaly{anomalyNode || anomalyLocation ? ` · ${anomalyNode?.name ?? anomalyLocation}` : ""} · until <time dateTime={currentOutpost.expiry}>{UTC_TIME.format(outpostExpiry)} UTC</time></p>
                                ) : <p>No current Sentient Anomaly reported.</p>}
                                {anomalyNode && <WorkspaceAction className="min-h-11 text-left" onClick={() => onInspectNode(anomalyNode.id)}>Inspect {anomalyNode.name}</WorkspaceAction>}
                            </div>
                        ) : <p className="mt-1 text-sm text-[color:var(--wf-text-muted)]">No fresh World State activity available. Railjack navigation and the region guide remain available.</p>}
                    </section>
                    {freeFlight && <WorkspaceAction className="min-h-11 text-left" onClick={() => onInspectNode(freeFlight.id)}>Inspect Free Flight · Earth Proxima</WorkspaceAction>}
                    {uranusStops.length > 0 && (
                        <section aria-label="Uranus Proxima" className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                            <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Uranus Proxima</h3>
                            <p className="mt-1 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">After Jade Shadows: Constellations, use the assigned mission Railjack for these Skirmish-to-Assassination missions. Set matchmaking to Solo before entering Pontis Tower to launch from the dock in your own ship.</p>
                            <div className="mt-2 flex flex-wrap gap-2">
                                {uranusStops.map((node) => <WorkspaceAction key={node.id} className="min-h-11 text-left wrap-anywhere" onClick={() => onInspectNode(node.id)}>{node.name}</WorkspaceAction>)}
                            </div>
                        </section>
                    )}
                </div>
                <div aria-label="Proxima sources" className="mt-2 flex flex-wrap gap-x-3">
                    <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/Empyrean" target="_blank" rel="noreferrer">Empyrean · Warframe Wiki</a>
                    <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/43-0-0" target="_blank" rel="noreferrer">Railjack Steel Path · Digital Extremes</a>
                </div>
            </WorkspaceSection>
        </div>
    );
}
