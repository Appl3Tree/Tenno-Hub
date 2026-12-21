// Star Chart page — shell component.
// The heavy rendering logic lives in ./starChart/ subdirectory:
//   starChartUtils.ts     — item deduplication and source-to-items index
//   starChartMapData.ts   — map constants, visual data, and node-grouping logic
//   StarChartMap.tsx      — interactive SVG canvas (~1800 lines)
//   StarChartListView.tsx — flat node list with completion checkboxes
//   StarChartProximaView.tsx — Railjack/Proxima map
//   StarChartDuviriView.tsx  — Duviri experience panels
//   StarChartModal.tsx    — full-screen overlay modal wrapper

import { useEffect, useMemo, useState, useCallback } from "react";
import type { ReactNode } from "react";
import type { PlanetId, StarChartNode, StarChartPlanet } from "../domain/models/starChart";
import { STAR_CHART_DATA } from "../domain/catalog/starChart";
import { useTrackerStore } from "../store/store";
import {
    EMPTY_NODE_COMPLETED,
    DEFAULT_NODE_GROUP_TAB,
    viewBoxToScale,
    buildTabSpecRaw,
    applyExclusiveAssignment,
    normalizeMissionRewardItemsForDisplay,
    groupPlanetNodesForDisplay,
    isInTauMap,
    isStarChartDisplayNode,
} from "./starChart/starChartMapData";
import type { ViewBox, NodeGroupKind, NodeGroup, TabSpec } from "./starChart/starChartMapData";
import { buildSourceToItemsIndex } from "./starChart/starChartUtils";
import { getPendingStarChartNodeId } from "../store/starChartNav";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { buildDropMetaLookup } from "./starChart/dropMetaLookup";
import type { DropMetaLookup } from "./starChart/dropMetaLookup";
import { canAccessDuviriStarChart, canAccessTauStarChart } from "./starChart/starChartAccess";
import StarChartMap from "./starChart/StarChartMap";
import { StarChartListView } from "./starChart/StarChartListView";
import { StarChartProximaView } from "./starChart/StarChartProximaView";
import { StarChartTauView } from "./starChart/StarChartTauView";
import { StarChartDuviriView } from "./starChart/StarChartDuviriView";
import { StarChartModalStyles, StarChartModal } from "./starChart/StarChartModal";
import { WorkspaceAction, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton } from "../components/workspace/WorkspaceChrome";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";

function Section(props: { title: string; subtitle?: string; children: ReactNode; actions?: ReactNode }) {
    return <WorkspaceSection title={props.title} subtitle={props.subtitle} actions={props.actions} wrapActions>{props.children}</WorkspaceSection>;
}

export default function StarChart() {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const nodeCompleted = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETED);
    const steelPathNodeCompleted = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted ?? EMPTY_NODE_COMPLETED);
    const baseCompletedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_NODE_COMPLETED);
    const completedPrereqs = useMemo(
        () => deriveCompletedMap(baseCompletedPrereqs, [], null, nodeCompleted),
        [baseCompletedPrereqs, nodeCompleted],
    );
    const canViewDuviri = canAccessDuviriStarChart(completedPrereqs, spoilerProtection);
    const canViewTau = canAccessTauStarChart(completedPrereqs, spoilerProtection);

    const [selectedPlanetId, setSelectedPlanetId] = useState<PlanetId | null>(null);
    const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
    const [selectedTab, setSelectedTab] = useState<NodeGroupKind>(DEFAULT_NODE_GROUP_TAB);
    const [mainMapMode, setMainMapMode] = useState<"normal" | "proxima" | "duviri" | "tau">("normal");
    const [pendingTauNodeId, setPendingTauNodeId] = useState<string | null>(null);
    const visibleMapMode =
        (mainMapMode === "duviri" && !canViewDuviri) || (mainMapMode === "tau" && !canViewTau)
            ? "normal"
            : mainMapMode;

    // Steel Path tracking toggle — declared early so tabsForPanel can read it.
    const [steelPathMode, setSteelPathMode] = useState(false);

    // Fitted ViewBox showing Sedna through Uranus and Zariman/Void through Pluto on 1080p.
    const INITIAL_VB: ViewBox = { x: -102, y: -104, w: 292, h: 292 };
    const [vb, setVb] = useState<ViewBox>(INITIAL_VB);

    const sourceToItemsIndex = useMemo(() => buildSourceToItemsIndex(), []);
    const dropMetaLookup = useMemo<DropMetaLookup>(() => buildDropMetaLookup(), []);

    const planetsById = useMemo(() => {
        const m = new Map<string, StarChartPlanet>();
        for (const p of STAR_CHART_DATA.planets) m.set(p.id, p);
        return m;
    }, []);

    const groupedByPlanet = useMemo(() => {
        const out = new Map<string, NodeGroup[]>();
        const byPlanet = new Map<string, StarChartNode[]>();

        for (const n of STAR_CHART_DATA.nodes) {
            const pid = String(n.planetId);
            const arr = byPlanet.get(pid) ?? [];
            arr.push(n);
            byPlanet.set(pid, arr);
        }

        for (const [pid, nodes] of byPlanet.entries()) {
            out.set(pid, groupPlanetNodesForDisplay(nodes));
        }

        return out;
    }, []);

    const scale = useMemo(() => viewBoxToScale(vb), [vb]);
    const focusedPlanet = useMemo(() => {
        if (!selectedPlanetId) return null;
        const planet = planetsById.get(selectedPlanetId) ?? null;
        if (!planet) return null;
        if (planet.id === "region:duviri" && !canViewDuviri) return null;
        if (isInTauMap(planet) && !canViewTau) return null;
        return planet;
    }, [selectedPlanetId, planetsById, canViewDuviri, canViewTau]);

    const focusedPlanetGroups = useMemo(() => {
        if (!focusedPlanet) return [] as NodeGroup[];
        return groupedByPlanet.get(focusedPlanet.id) ?? [];
    }, [focusedPlanet, groupedByPlanet]);

    const selectedGroup = useMemo(() => {
        if (!selectedGroupKey) return null;
        return focusedPlanetGroups.find((g) => g.key === selectedGroupKey) ?? null;
    }, [selectedGroupKey, focusedPlanetGroups]);

    const tabsForPanel = useMemo(() => {
        if (!selectedGroup) return [] as TabSpec[];

        // Build the raw tabs first.
        const rawKinds: NodeGroupKind[] = ["all", "base", "mission_rewards", "caches"];
        const raw = rawKinds.map((k) => buildTabSpecRaw({ group: selectedGroup, kind: k, sourceToItemsIndex, steelPathMode }));

        // Keep tabs based on whether they have ANY sources, except All which is always shown.
        const keep = raw.filter((s) => s.kind === "all" || s.dropSources.length > 0);

        // Apply exclusive assignment so "Drops" does NOT include items that belong to the other pills.
        const exclusive = applyExclusiveAssignment(keep);

        // Hide empty non-All tabs (after exclusivity), but keep All even if empty (debug).
        const finalTabs = exclusive.filter((t) => t.kind === "all" || t.items.length > 0 || t.dropSources.length > 0);

        return finalTabs.map((t) => (
            t.kind === "mission_rewards" || t.kind === "all"
                ? { ...t, items: normalizeMissionRewardItemsForDisplay(t.items) }
                : t
        ));
    }, [selectedGroup, sourceToItemsIndex, steelPathMode]);

    const activeTab = useMemo(() => {
        if (!selectedGroup) return null;
        const t = tabsForPanel.find((x) => x.kind === selectedTab) ?? null;
        return t ?? (tabsForPanel[0] ?? null);
    }, [selectedGroup, tabsForPanel, selectedTab]);

    // activeTab above already falls back to tabsForPanel[0] when selectedTab is not present for the group.

    // Consume a pending deep-link node set by Requirements page.
    // Runs once groupedByPlanet is stable (after mount).
    const navigateToPendingNode = useCallback(() => {
        const nodeId = getPendingStarChartNodeId();
        if (!nodeId) return;

        const node = STAR_CHART_DATA.nodes.find((n) => n.id === nodeId);
        if (!node) return;

        const planet = planetsById.get(String(node.planetId));
        if (planet && isInTauMap(planet)) {
            if (!canViewTau) return;
            setPendingTauNodeId(nodeId);
            setMainMapMode("tau");
            return;
        }
        if (planet?.id === "region:duviri") {
            if (!canViewDuviri) return;
            setMainMapMode("duviri");
            return;
        }

        const planetGroups = groupedByPlanet.get(String(node.planetId)) ?? [];
        const group = planetGroups.find((g) =>
            Object.values(g.kinds).some((ids) => ids?.includes(node.id))
        );
        if (!group) return;

        setSelectedPlanetId(node.planetId);
        setSelectedGroupKey(group.key);
        setSelectedTab(DEFAULT_NODE_GROUP_TAB);
    }, [groupedByPlanet, planetsById, canViewDuviri, canViewTau]);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            navigateToPendingNode();
        }, 0);
        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [modalMapMode, setModalMapMode] = useState<"normal" | "proxima" | "duviri" | "tau">("normal");

    // View mode: "map" shows the SVG star chart, "list" shows the flat node list.
    const [viewMode, setViewMode] = useState<"map" | "list">("map");

    function resetView() {
        setSelectedGroupKey(null);
        setSelectedTab(DEFAULT_NODE_GROUP_TAB);
        setSelectedPlanetId(null);
        setVb(INITIAL_VB);
    }

    const focusedTitle = useMemo(() => {
        if (scale <= 1.15) return null;
        if (!focusedPlanet) return null;
        return `Selected: ${focusedPlanet.name}`;
    }, [scale, focusedPlanet]);

    const showDropsPanel = Boolean(selectedGroup);

    // 6.5: Resolve junction node for the selected group
    const junctionNode = useMemo<StarChartNode | null>(() => {
        if (!selectedGroup) return null;
        const baseId = selectedGroup.baseNodeId;
        const node = STAR_CHART_DATA.nodes.find((n) => n.id === baseId) ?? null;
        return node?.nodeType === "junction" ? node : null;
    }, [selectedGroup]);

    // Also expose the selected mission node (for missionType/faction display)
    const selectedMissionNode = useMemo<StarChartNode | null>(() => {
        if (!selectedGroup) return null;
        const baseId = selectedGroup.baseNodeId;
        const node = STAR_CHART_DATA.nodes.find((n) => n.id === baseId) ?? null;
        return node?.nodeType === "mission" ? node : null;
    }, [selectedGroup]);

    const sharedMapProps = {
        vb, setVb,
        selectedPlanetId: focusedPlanet?.id ?? null, setSelectedPlanetId,
        selectedPlanetName: focusedPlanet?.name ?? null,
        selectedGroupKey: selectedGroup ? selectedGroupKey : null, setSelectedGroupKey,
        selectedTab, setSelectedTab,
        selectedGroupDisplayName: selectedGroup?.displayName ?? null,
        tabsForPanel, activeTab, focusedTitle,
        showDropsPanel, junctionNode,
        selectedMissionNode,
        selectedGroupBaseNodeId: selectedGroup?.baseNodeId ?? null,
        steelPathMode,
        setSteelPathMode,
        setMainMapMode,
        dropMetaLookup,
    };

    const sectionSubtitle =
        viewMode === "list"
            ? "Check off completed nodes."
            : visibleMapMode === "proxima"
            ? "Railjack mission regions."
            : visibleMapMode === "duviri"
            ? "The Duviri Paradox."
            : visibleMapMode === "tau"
            ? "Tau System missions on Fornax and Perita."
            : "Origin System nodes and mission rewards.";

    const visibleNodeCatalog = STAR_CHART_DATA.nodes.filter((node) =>
        isStarChartDisplayNode(node) &&
        node.isTrackedForCompletion === true &&
        !/\s+\((?:caches|extra)\)$/i.test(node.name) &&
        (node.planetId !== "region:duviri" || canViewDuviri) &&
        (!String(node.planetId).startsWith("region:tau_") || canViewTau)
    );
    const visibleNodeIds = new Set(visibleNodeCatalog.map((node) => node.id));
    const activeCompletedNodeMap = steelPathMode ? steelPathNodeCompleted : nodeCompleted;
    const completedNodeCount = Object.entries(activeCompletedNodeMap).filter(([id, complete]) => complete && visibleNodeIds.has(id)).length;
    const totalNodeCount = visibleNodeCatalog.length;
    const earnedStarChartXp = visibleNodeCatalog.reduce(
        (sum, node) => sum + (activeCompletedNodeMap[node.id] ? (node.masteryExp ?? 0) : 0),
        0,
    );
    const totalStarChartXp = visibleNodeCatalog.reduce((sum, node) => sum + (node.masteryExp ?? 0), 0);

    return (
        <div className="space-y-3">
            <StarChartModalStyles />

            <Section
                title="Star Chart"
                subtitle={`${completedNodeCount.toLocaleString()}/${totalNodeCount.toLocaleString()} ${steelPathMode ? "Steel Path" : "Normal"} nodes · ${earnedStarChartXp.toLocaleString()}/${totalStarChartXp.toLocaleString()} XP · ${sectionSubtitle}`}
                actions={
                    <>
                        {/* Map / List toggle */}
                        <WorkspaceSegmented>
                            <WorkspaceSegmentedButton
                                active={viewMode === "map"}
                                onClick={() => setViewMode("map")}
                                className="px-3 py-2 text-sm font-semibold"
                            >
                                Map
                            </WorkspaceSegmentedButton>
                            <WorkspaceSegmentedButton
                                active={viewMode === "list"}
                                onClick={() => setViewMode("list")}
                                className="px-3 py-2 text-sm font-semibold"
                            >
                                List
                            </WorkspaceSegmentedButton>
                        </WorkspaceSegmented>

                        {!canViewTau && visibleMapMode === "normal" && (
                            <span className="max-w-xs text-xs text-[color:var(--wf-text-muted)]">
                                Tau System is locked until its prologue is complete. <a className="underline underline-offset-2 hover:text-[color:var(--wf-text-strong)]" href="#/prereqs">View Prerequisites</a>
                            </span>
                        )}

                        {/* Map controls live on the canvas, matching Navigation. Keep a compact mode toggle for List view. */}
                        {viewMode === "list" && (
                            <WorkspaceSegmented>
                                <WorkspaceSegmentedButton active={!steelPathMode} onClick={() => setSteelPathMode(false)}>Normal</WorkspaceSegmentedButton>
                                <WorkspaceSegmentedButton active={steelPathMode} onClick={() => setSteelPathMode(true)}>Steel Path</WorkspaceSegmentedButton>
                            </WorkspaceSegmented>
                        )}

                        {viewMode === "map" && visibleMapMode === "normal" && (
                            <>
                                <WorkspaceAction variant="primary" onClick={() => { setModalMapMode("normal"); setIsOpen(true); }}>
                                    Open Map
                                </WorkspaceAction>
                                <WorkspaceAction onClick={resetView}>
                                    Reset View
                                </WorkspaceAction>
                            </>
                        )}
                    </>
                }
            >
                {viewMode === "list" ? (
                    <StarChartListView steelPathMode={steelPathMode} mapMode={visibleMapMode} />
                ) : visibleMapMode === "proxima" ? (
                    <StarChartProximaView onBack={() => setMainMapMode("normal")} dropMetaLookup={dropMetaLookup} />
                ) : visibleMapMode === "duviri" && canViewDuviri ? (
                    <StarChartDuviriView onBack={() => setMainMapMode("normal")} isUnlocked={canViewDuviri} />
                ) : visibleMapMode === "tau" && canViewTau ? (
                    <StarChartTauView
                        onBack={() => setMainMapMode("normal")}
                        steelPathMode={steelPathMode}
                        isUnlocked={canViewTau}
                        pendingNodeId={pendingTauNodeId}
                        onPendingNodeHandled={() => setPendingTauNodeId(null)}
                        dropMetaLookup={dropMetaLookup}
                    />
                ) : (
                    <StarChartMap isInModal={false} {...sharedMapProps} />
                )}
            </Section>

            <StarChartModal
                isOpen={isOpen}
                title="Star Chart"
                subtitle={`${steelPathMode ? "Steel Path · " : ""}${
                    modalMapMode === "proxima"
                        ? "Proxima / Railjack"
                        : modalMapMode === "duviri"
                        ? "Duviri"
                        : modalMapMode === "tau"
                        ? "Tau System"
                        : "Origin System"
                }`}
                onClose={() => setIsOpen(false)}
                headerControls={(
                    <div className="flex items-center gap-1 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-1" aria-label="Star Chart realm">
                        {(["normal", "proxima", "duviri", "tau"] as const).map((mode) => {
                            const gated = mode === "duviri" ? !canViewDuviri : mode === "tau" ? !canViewTau : false;
                            const label = mode === "normal" ? "Origin" : mode[0].toUpperCase() + mode.slice(1);
                            return (
                                <button
                                    key={mode}
                                    type="button"
                                    disabled={gated}
                                    aria-pressed={modalMapMode === mode}
                                    title={gated ? `${label} is locked` : `Show ${label} map`}
                                    className={[
                                        "min-h-10 rounded-md px-2.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                        modalMapMode === mode
                                            ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                            : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]",
                                        gated ? "cursor-not-allowed opacity-40" : "",
                                    ].join(" ")}
                                    onClick={() => setModalMapMode(mode)}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                )}
            >
                {modalMapMode === "proxima" ? (
                    <StarChartProximaView isInModal onBack={() => setModalMapMode("normal")} dropMetaLookup={dropMetaLookup} />
                ) : modalMapMode === "duviri" && canViewDuviri ? (
                    <StarChartDuviriView isInModal isUnlocked={canViewDuviri} onBack={() => setModalMapMode("normal")} />
                ) : modalMapMode === "tau" && canViewTau ? (
                    <StarChartTauView isInModal onBack={() => setModalMapMode("normal")} steelPathMode={steelPathMode} isUnlocked={canViewTau} pendingNodeId={null} onPendingNodeHandled={() => {}} dropMetaLookup={dropMetaLookup} />
                ) : (
                    <StarChartMap isInModal {...sharedMapProps} setMainMapMode={setModalMapMode} />
                )}
            </StarChartModal>
        </div>
    );
}
