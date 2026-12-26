import { useMemo, type ReactNode } from "react";
import { WorkspaceAction, WorkspaceSection } from "../../components/workspace/WorkspaceChrome";
import { FORNAX_HUBS, FORNAX_ROUTE_LIST, getFornaxRotation } from "../../domain/catalog/starChart/fornaxRotation";
import { PERITA_GARNET_PRECEDING_NODES } from "../../domain/catalog/starChart/peritaAccess";
import type { PlanetId, StarChartNode } from "../../domain/models/starChart";
import type { StarChartRealmViewProps } from "./StarChartHollvaniaView";

const FORNAX = "region:tau_fornax";
const PERITA = "region:tau_perita";
const OASIS_ID = "node:hub/perita/world-seeder-oasis";
const NATAHGASA_ID = "node:hub/tau/natahgasa";
const PERITA_SEQUENCE = [...PERITA_GARNET_PRECEDING_NODES, "node:mr/perita/garnet"];
const FORNAX_BOARDS = Object.values(FORNAX_HUBS).map((hub) => ({ hub, routes: FORNAX_ROUTE_LIST.filter((route) => route.fromHubId === hub.id) }));
const UTC_TIME = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const SOURCE_LINK = "inline-flex min-h-11 items-center rounded px-1 text-xs font-medium text-[color:var(--wf-accent-text)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const INSPECT = "flex h-full min-h-11 w-full flex-col justify-center gap-0.5 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2.5 text-left hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";

type StarChartTauViewProps = StarChartRealmViewProps & {
    children: ReactNode;
    selectedPlanetId?: PlanetId | null;
};

function FornaxBoards({ byId, now, onInspectNode }: { byId: ReadonlyMap<string, StarChartNode>; now: number; onInspectNode(id: string): void }) {
    const { activeSet, nextAt } = getFornaxRotation(now);
    const minutes = Math.ceil((nextAt - now) / 60_000);
    const countdown = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
    return (
        <WorkspaceSection title="Fornax Route Boards" subtitle="Twelve directed routes. Speak to Laika by a hub exit to start any of that hub’s four routes, even when it is not in the current Orbiter set.">
            <div className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-accent-text)]">
                <p><strong>Orbiter set {activeSet}</strong> · switches to {activeSet === "A" ? "B" : "A"} at <time className="font-mono tabular-nums" dateTime={new Date(nextAt).toISOString()}>{UTC_TIME.format(nextAt)} UTC</time> (in {countdown}).</p>
                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">The Orbiter switches sets every two hours on even UTC hours. Only set A routes grant first-clear Mastery, whether started from the Orbiter or from a hub.</p>
            </div>
            <p className="mt-2 text-sm text-[color:var(--wf-text-muted)]">
                <strong>Flashing lights:</strong> In PC Hotfix 45.0.5.1, setting Visual Effects Intensity to its lowest value (displayed as 10) temporarily disables some flashing effects in Tau. Skybox flashes in parts of the quest remain. <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/45-0-5" target="_blank" rel="noreferrer">Photosensitivity details · Digital Extremes</a>
            </p>
            <div className="mt-3 grid items-start gap-3 lg:grid-cols-3">
                {FORNAX_BOARDS.map(({ hub, routes }) => {
                    const canInspectHub = byId.has(hub.id);
                    const visibleRoutes = routes.filter((route) => byId.has(route.id));
                    if (!canInspectHub && !visibleRoutes.length) return null;
                    return (
                        <section key={hub.id} aria-label={`Routes from ${hub.name}`} className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <h3 className="wrap-anywhere font-semibold text-[color:var(--wf-text-strong)]">{hub.name}</h3>
                                {canInspectHub && <WorkspaceAction className="min-h-11 text-left text-xs" onClick={() => onInspectNode(hub.id)}>Inspect {hub.name}</WorkspaceAction>}
                            </div>
                            {visibleRoutes.length > 0 ? (
                                <ul className="grid gap-2">
                                    {visibleRoutes.map((route) => {
                                        const onOrbiter = route.set === activeSet;
                                        return (
                                            <li key={route.id} className="min-w-0">
                                                <button type="button" onClick={() => onInspectNode(route.id)} className={INSPECT}>
                                                    <span className="wrap-anywhere text-sm font-semibold text-[color:var(--wf-text-strong)]">{route.missionType} to {route.toHubName}</span>
                                                    <span className={`text-xs ${onOrbiter ? "text-[color:var(--wf-accent-text)]" : "text-[color:var(--wf-text-muted)]"}`}>Set {route.set} · {onOrbiter ? "Orbiter + Laika" : "Via Laika at this hub"}</span>
                                                    <span className="text-xs text-[color:var(--wf-text-muted)]">{route.masteryExp ? `${route.masteryExp} first-clear Mastery` : "No Mastery"}</span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            ) : <p className="text-xs text-[color:var(--wf-text-muted)]">No routes from this hub match the current filters.</p>}
                        </section>
                    );
                })}
            </div>
            <div aria-label="Fornax sources" className="mt-2 flex flex-wrap gap-x-3">
                <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/Fornax#Star_Chart_availability_and_Mastery" target="_blank" rel="noreferrer">Routes and Mastery · Warframe Wiki</a>
                <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/45-0-0" target="_blank" rel="noreferrer">Fornax guide · Digital Extremes</a>
            </div>
        </WorkspaceSection>
    );
}

function PeritaSequence({ byId, onInspectNode }: { byId: ReadonlyMap<string, StarChartNode>; onInspectNode(id: string): void }) {
    const oasis = byId.get(OASIS_ID);
    return (
        <WorkspaceSection title="Perita Mission Sequence" subtitle="Present-day Perita · Opened by the Tau quest, not the Perita Rebellion in the Dark Refractory.">
            <p className="mb-3 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">Start with Olivine. Clearing it opens both Ooid and the World-Seeder Oasis; no hub visit is required. Clear the next missions in order: Garnet requires all five prior clears. Steel Path respects the same order.</p>
            <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {PERITA_SEQUENCE.map((id, index) => {
                    const node = byId.get(id);
                    return node && (
                        <li key={id} value={index + 1} className="min-w-0">
                            <button type="button" onClick={() => onInspectNode(id)} className={INSPECT}>
                                <span className="wrap-anywhere text-sm font-semibold text-[color:var(--wf-text-strong)]">{index + 1}. {node.name}</span>
                                <span className="wrap-anywhere text-xs text-[color:var(--wf-text-muted)]">{node.missionType}{node.targetLabel ? ` · ${node.targetLabel}` : ""}</span>
                            </button>
                        </li>
                    );
                })}
            </ol>
            {oasis && (
                <div className="mt-3 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                    <WorkspaceAction className="min-h-11 text-left" onClick={() => onInspectNode(oasis.id)}>{oasis.name}</WorkspaceAction>
                    <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">Cleaving Glaive outpost and Perita Navigation. Opens after Olivine.</p>
                </div>
            )}
            <div className="mt-2 flex flex-wrap gap-x-3">
                <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/45-0-0" target="_blank" rel="noreferrer">Perita unlock order · Digital Extremes</a>
                <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/45-0-2" target="_blank" rel="noreferrer">Ooid unlock hotfix · Digital Extremes</a>
            </div>
        </WorkspaceSection>
    );
}

export function StarChartTauView({ children, nodes, now, steelPathMode, onInspectNode, selectedPlanetId, matchingNodeIds }: StarChartTauViewProps) {
    const { byId, regions } = useMemo(() => {
        const byId = new Map<string, StarChartNode>();
        const regions = new Set<string>();
        for (const node of nodes) {
            if (matchingNodeIds ? !matchingNodeIds.has(node.id) : selectedPlanetId && node.planetId !== selectedPlanetId) continue;
            byId.set(node.id, node);
            regions.add(node.planetId);
        }
        return { byId, regions };
    }, [nodes, matchingNodeIds, selectedPlanetId]);
    const showFornax = regions.has(FORNAX);
    const showPerita = regions.has(PERITA);
    const natahgasa = byId.get(NATAHGASA_ID);

    return (
        <div className="min-w-0 space-y-4">
            <WorkspaceSection title="Tau System" subtitle={`${steelPathMode ? "Steel Path" : "Normal Path"} · Fornax and present-day Perita`}>
                <p className="text-sm text-[color:var(--wf-text-muted)]">
                    {steelPathMode ? "Tau Steel Path opens once Origin Steel Path is unlocked. The Hokra Brothers hunt in place of Acolytes." : "Complete the Tau quest to unlock Tau Navigation from your Base of Operations or the Dark Refractory."}
                </p>
            </WorkspaceSection>
            {children}
            {showFornax && <FornaxBoards byId={byId} onInspectNode={onInspectNode} now={now} />}
            {showPerita && <PeritaSequence byId={byId} onInspectNode={onInspectNode} />}
            {natahgasa && (
                <WorkspaceSection title="Natahgasa" subtitle="Tau relay and vendor · Requires Fornax Alliance Rank 5 (Blockbuster) to visit in-game">
                    <p className="text-sm leading-relaxed text-[color:var(--wf-text-muted)]">Trade resources from Fornax and Perita. Kuva and Vosfor are regular offerings; rotating stock can include Forma, boosters, adapters, and Archon Shards. Prices and rotating stock change at the Monday 00:00 UTC reset.</p>
                    <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">Current stock and costs are not available from World State; check the vendor in-game.</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3">
                        <WorkspaceAction variant="primary" className="min-h-11" onClick={() => onInspectNode(natahgasa.id)}>Inspect Natahgasa</WorkspaceAction>
                        <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/Natahgasa#Offerings" target="_blank" rel="noreferrer">Vendor guide · Warframe Wiki</a>
                    </div>
                </WorkspaceSection>
            )}
            {matchingNodeIds && !showFornax && !showPerita && !natahgasa && <p className="text-sm text-[color:var(--wf-text-muted)]">No Tau locations match the current filters.</p>}
        </div>
    );
}
