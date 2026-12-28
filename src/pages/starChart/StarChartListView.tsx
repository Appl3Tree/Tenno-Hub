import { useState } from "react";
import type { StarChartNode, StarChartPlanet } from "../../domain/models/starChart";
import type { NodeGroup } from "./starChartMapData";

export type StarChartNodeProgress = { done: boolean; tracked: boolean; lockReason?: string };

export interface StarChartListRegion {
    planet: StarChartPlanet;
    groups: readonly NodeGroup[];
    total: number;
    done: number;
}

export function StarChartListView({
    regions, nodesById, progress, nodeBadges, planetBadges, onInspectNode, onInspectPlanet, onToggle, onBulk,
}: {
    regions: readonly StarChartListRegion[];
    nodesById: ReadonlyMap<string, StarChartNode>;
    progress: ReadonlyMap<string, StarChartNodeProgress>;
    nodeBadges: ReadonlyMap<string, readonly string[]>;
    planetBadges: ReadonlyMap<string, readonly string[]>;
    onInspectNode: (id: string) => void;
    onInspectPlanet: (id: string) => void;
    onToggle: (id: string, done: boolean) => void;
    onBulk: (ids: string[], done: boolean) => void;
}) {
    const [closedRegions, setClosedRegions] = useState<ReadonlySet<string>>(() => new Set());
    if (!regions.length) return <p className="p-4 text-sm text-[color:var(--wf-text-muted)]">No matching locations. Clear a filter or try another search.</p>;

    return (
        <div className="space-y-3" data-star-chart-list="true">
            {regions.map(({ planet, groups, done, total }) => {
                const expanded = !closedRegions.has(planet.id);
                const available = groups.filter(({ baseNodeId }) => {
                    const status = progress.get(baseNodeId);
                    return status?.tracked && !status.lockReason;
                });
                const allComplete = available.every((group) => progress.get(group.baseNodeId)?.done);
                const rowsId = `chart-list-${planet.id}`;
                return (
                    <section key={planet.id} aria-label={planet.name} className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)]">
                        <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-1">
                            <h3 className="min-w-0 flex-1">
                                <button type="button" aria-expanded={expanded} aria-controls={rowsId}
                                    className="flex min-h-11 w-full items-center gap-2 rounded text-left font-semibold focus-visible:outline-offset-2"
                                    onClick={() => setClosedRegions((prev) => {
                                        const next = new Set(prev);
                                        if (expanded) next.add(planet.id);
                                        else next.delete(planet.id);
                                        return next;
                                    })}>
                                    <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
                                    <span className="break-words">{planet.name}</span>
                                    {total > 0 && <span className="text-xs font-normal text-[color:var(--wf-text-muted)]">{done}/{total} cleared</span>}
                                </button>
                            </h3>
                            <button type="button" className="min-h-11 rounded px-2 text-xs underline" onClick={() => onInspectPlanet(planet.id)}>
                                Region details<span className="sr-only"> for {planet.name}</span>
                            </button>
                            {expanded && available.length > 1 && (
                                <button type="button" className="min-h-11 rounded px-2 text-xs underline" onClick={() => onBulk(available.map((group) => group.baseNodeId), !allComplete)}>
                                    {allComplete ? "Unmark" : "Mark complete"} {available.length} shown
                                </button>
                            )}
                        </div>
                        {(planetBadges.get(planet.id)?.length ?? 0) > 0 && (
                            <p className="px-3 pb-2 text-xs text-[color:var(--wf-text-muted)]">{planetBadges.get(planet.id)?.join(" · ")}</p>
                        )}
                        <ul id={rowsId} hidden={!expanded} className="divide-y divide-[color:var(--wf-border-subtle)] border-t border-[color:var(--wf-border-subtle)]">
                            {groups.map((group) => {
                                const id = group.baseNodeId;
                                const node = nodesById.get(id);
                                const status = progress.get(id);
                                const badges = nodeBadges.get(id);
                                return (
                                    <li key={id} data-star-chart-list-node={id} className="flex min-w-0 items-center gap-1 px-2">
                                        {status?.tracked && (
                                            <label className="grid min-h-11 min-w-11 shrink-0 place-items-center">
                                                <input type="checkbox" checked={status.done} disabled={Boolean(status.lockReason) && !status.done}
                                                    onChange={(event) => onToggle(id, event.currentTarget.checked)} />
                                                <span className="sr-only">Mark {group.displayName} complete</span>
                                            </label>
                                        )}
                                        <button type="button" onClick={(event) => {
                                            event.currentTarget.focus({ preventScroll: true });
                                            onInspectNode(id);
                                        }} aria-label={`Inspect ${group.displayName} on ${planet.name}`}
                                            className="min-h-11 min-w-0 flex-1 rounded px-2 py-2 text-left hover:bg-[color:var(--wf-hover)] focus-visible:outline-offset-2">
                                            <span className="block break-words text-sm font-semibold text-[color:var(--wf-text-strong)]">{group.displayName}</span>
                                            <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                                {node?.missionType && <span>{node.tileset?.startsWith("Archwing") && !/\bArchwing\b/i.test(node.missionType) ? `${node.missionType} (Archwing)` : node.missionType}</span>}{node?.faction && <span>{node.faction}</span>}
                                                {status?.lockReason && <span>{status.lockReason}</span>}
                                                {badges?.map((badge) => <span key={badge}>{badge}</span>)}
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                );
            })}
        </div>
    );
}
