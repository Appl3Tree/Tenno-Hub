// StarChartTauView — the Tau system's two playable regions.

import { useEffect, useMemo, useState } from "react";
import { STAR_CHART_DATA } from "../../domain/catalog/starChart";
import type { PlanetId, StarChartNode, StarChartPlanet } from "../../domain/models/starChart";
import {
    DEFAULT_NODE_GROUP_TAB,
    groupPlanetNodesForDisplay,
    buildTabSpecRaw,
    applyExclusiveAssignment,
    normalizeMissionRewardItemsForDisplay,
    viewBoxToScale,
    MANUAL_POS,
    mapScalePos,
    isInTauMap,
} from "./starChartMapData";
import type { ViewBox, NodeGroupKind, NodeGroup, TabSpec } from "./starChartMapData";
import { buildSourceToItemsIndex } from "./starChartUtils";
import { buildDropMetaLookup, type DropMetaLookup } from "./dropMetaLookup";
import StarChartMap from "./StarChartMap";

const TAU_INITIAL_VB: ViewBox = { x: -91, y: 63, w: 264, h: 130 };

function StarChartTauView({
    onBack,
    steelPathMode,
    isUnlocked,
    pendingNodeId,
    onPendingNodeHandled,
    isInModal = false,
    dropMetaLookup,
}: {
    onBack: () => void;
    steelPathMode: boolean;
    isUnlocked: boolean;
    pendingNodeId: string | null;
    onPendingNodeHandled: () => void;
    isInModal?: boolean;
    dropMetaLookup?: DropMetaLookup;
}) {
    const [selectedPlanetId, setSelectedPlanetId] = useState<PlanetId | null>(null);
    const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
    const [selectedTab, setSelectedTab] = useState<NodeGroupKind>(DEFAULT_NODE_GROUP_TAB);
    const [vb, setVb] = useState<ViewBox>(TAU_INITIAL_VB);
    const sourceToItemsIndex = useMemo(() => buildSourceToItemsIndex(), []);
    const resolvedDropMetaLookup = useMemo<DropMetaLookup>(
        () => dropMetaLookup ?? buildDropMetaLookup(),
        [dropMetaLookup],
    );

    const planetsById = useMemo(() => {
        const m = new Map<string, StarChartPlanet>();
        for (const p of STAR_CHART_DATA.planets) m.set(p.id, p);
        return m;
    }, []);

    const groupedByPlanet = useMemo(() => {
        const out = new Map<string, NodeGroup[]>();
        const byPlanet = new Map<string, StarChartNode[]>();
        for (const n of STAR_CHART_DATA.nodes) {
            const arr = byPlanet.get(n.planetId) ?? [];
            arr.push(n);
            byPlanet.set(n.planetId, arr);
        }
        for (const [planetId, nodes] of byPlanet) {
            out.set(planetId, groupPlanetNodesForDisplay(nodes));
        }
        return out;
    }, []);

    const focusedPlanet = useMemo(
        () => (selectedPlanetId ? planetsById.get(selectedPlanetId) ?? null : null),
        [selectedPlanetId, planetsById],
    );
    const focusedPlanetGroups = useMemo(
        () => (selectedPlanetId ? groupedByPlanet.get(selectedPlanetId) ?? [] : []),
        [selectedPlanetId, groupedByPlanet],
    );
    const selectedGroup = useMemo(
        () => (selectedGroupKey ? focusedPlanetGroups.find((g) => g.key === selectedGroupKey) ?? null : null),
        [selectedGroupKey, focusedPlanetGroups],
    );

    useEffect(() => {
        if (!isUnlocked || !pendingNodeId) return;
        const node = STAR_CHART_DATA.nodes.find((candidate) => candidate.id === pendingNodeId);
        if (!node) return;
        const planet = planetsById.get(node.planetId);
        if (!planet || !isInTauMap(planet)) return;
        const group = (groupedByPlanet.get(node.planetId) ?? []).find((candidate) =>
            Object.values(candidate.kinds).some((ids) => ids?.includes(node.id))
        );
        if (!group) return;

        queueMicrotask(() => {
            setSelectedPlanetId(node.planetId);
            setSelectedGroupKey(group.key);
            setSelectedTab(DEFAULT_NODE_GROUP_TAB);
            const manual = MANUAL_POS[node.planetId];
            if (manual) {
                const center = mapScalePos(manual);
                setVb({ x: center.x - 10, y: center.y - 10, w: 20, h: 20 });
            }
            onPendingNodeHandled();
        });
    }, [isUnlocked, pendingNodeId, planetsById, groupedByPlanet, onPendingNodeHandled]);

    const tabsForPanel = useMemo(() => {
        if (!selectedGroup) return [] as TabSpec[];
        const rawKinds: NodeGroupKind[] = ["all", "base", "mission_rewards", "caches", "extra"];
        const raw = rawKinds.map((kind) => buildTabSpecRaw({
            group: selectedGroup,
            kind,
            sourceToItemsIndex,
            steelPathMode,
        }));
        const keep = raw.filter((tab) => tab.kind === "all" || tab.dropSources.length > 0);
        return applyExclusiveAssignment(keep)
            .filter((tab) => tab.kind === "all" || tab.items.length > 0 || tab.dropSources.length > 0)
            .map((tab) => ({ ...tab, items: normalizeMissionRewardItemsForDisplay(tab.items) }));
    }, [selectedGroup, sourceToItemsIndex, steelPathMode]);

    const activeTab = useMemo(() => {
        if (!selectedGroup) return null;
        return tabsForPanel.find((tab) => tab.kind === selectedTab) ?? tabsForPanel[0] ?? null;
    }, [selectedGroup, tabsForPanel, selectedTab]);

    const effectiveSelectedTab = tabsForPanel.some((tab) => tab.kind === selectedTab)
        ? selectedTab
        : (tabsForPanel[0]?.kind ?? DEFAULT_NODE_GROUP_TAB);

    const scale = useMemo(() => viewBoxToScale(vb), [vb]);
    const focusedTitle = scale > 1.15 && focusedPlanet ? `Selected: ${focusedPlanet.name}` : null;
    const junctionNode = useMemo<StarChartNode | null>(() => {
        if (!selectedGroup) return null;
        const node = STAR_CHART_DATA.nodes.find((candidate) => candidate.id === selectedGroup.baseNodeId) ?? null;
        return node?.nodeType === "junction" ? node : null;
    }, [selectedGroup]);
    const selectedMissionNode = useMemo<StarChartNode | null>(() => {
        if (!selectedGroup) return null;
        const node = STAR_CHART_DATA.nodes.find((candidate) => candidate.id === selectedGroup.baseNodeId) ?? null;
        return node?.nodeType === "mission" ? node : null;
    }, [selectedGroup]);

    if (!isUnlocked) return null;

    return (
        <div className="flex h-full flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b border-[color:var(--wf-border-subtle)] px-4 py-3 flex-shrink-0">
                <button
                    className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                    onClick={onBack}
                >← Back to Star Chart</button>
                <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Tau System</div>
                    <div className="text-xs text-[color:var(--wf-text-muted)]">Natahgasa · Perita · Fornax</div>

                </div>
                <button
                    className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                    onClick={() => {
                        setSelectedGroupKey(null);
                        setSelectedTab(DEFAULT_NODE_GROUP_TAB);
                        setSelectedPlanetId(null);
                        setVb(TAU_INITIAL_VB);
                    }}
                >Reset View</button>
            </div>
            <div className="flex-1 min-h-0">
                <StarChartMap
                    isInModal={isInModal}
                    vb={vb} setVb={setVb}
                    selectedPlanetId={selectedPlanetId} setSelectedPlanetId={setSelectedPlanetId}
                    selectedPlanetName={focusedPlanet?.name ?? null}
                    selectedGroupKey={selectedGroupKey} setSelectedGroupKey={setSelectedGroupKey}
                    selectedTab={effectiveSelectedTab} setSelectedTab={setSelectedTab}
                    selectedGroupDisplayName={selectedGroup?.displayName ?? null}
                    tabsForPanel={tabsForPanel} activeTab={activeTab}
                    focusedTitle={focusedTitle}
                    showDropsPanel={Boolean(selectedGroupKey)}
                    junctionNode={junctionNode}
                    selectedMissionNode={selectedMissionNode}
                    selectedGroupBaseNodeId={selectedGroup?.baseNodeId ?? null}
                    steelPathMode={steelPathMode}
                    setMainMapMode={() => {}}
                    dropMetaLookup={resolvedDropMetaLookup}
                    hideAlternateMaps={true}
                    tauVisuals={true}
                    planetFilter={isInTauMap}
                />
            </div>
        </div>
    );
}

export { StarChartTauView };
