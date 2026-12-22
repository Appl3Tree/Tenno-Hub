import { currencyRewardDisplayName } from "../../domain/items/currencyRewardData";
// StarChartMap — the main interactive SVG star chart canvas.
// Extracted from StarChart.tsx as part of Phase 5 file decomposition.

import { useEffect, useMemo, useRef, useState } from "react";
import { InfoHint } from "../../ui/components/InfoHint";
import { getCurrencyRewardsForSource } from "../../catalog/items/currencyRewards";
import { currencySourceForStarChartNode, type CurrencyReward } from "../../domain/items/currencyRewardData";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { STAR_CHART_DATA } from "../../domain/catalog/starChart";
import type { NodeId, PlanetId, StarChartNode, StarChartPlanet } from "../../domain/models/starChart";
import { getRegionResourcesForPlanet } from "../../domain/catalog/starChart/regionResources";
import { describePrereqCondition, PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import { PR } from "../../domain/ids/prereqIds";
import { canAccessDuviriStarChart, canAccessTauStarChart } from "./starChartAccess";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { getUnlockedStarChartDestinationIds } from "../../domain/logic/starChartUnlocks";
import { deriveStarChartNodeLockState } from "../../domain/catalog/starChart/starChartTopology";
import { getExportRegionJunctionMeta, PLANET_ENTRY_NODE_IDS } from "../../domain/catalog/starChart/exportRegions";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { useTrackerStore } from "../../store/store";
import { getDropSourcesForStarChartNode } from "../../domain/catalog/starChart/nodeDropSourceMap";
import { getAcquisitionByCatalogId } from "../../catalog/items/itemAcquisition";
import { getGoalCatalogKind, getOwnedCountForGoal } from "../../domain/goals/catalogGoals";
import {
    EMPTY_NODE_COMPLETED,
    DEFAULT_NODE_GROUP_TAB,
    VORS_PRIZE_IMPLIES_COMPLETED,
    clamp,
    lerp,
    smoothstep01,
    hashToUnitFloat,
    planetImgUrl,
    MANUAL_POS,
    isInTauMap,
    isInMainMap,
    WORLD_MIN,
    WORLD_MAX,
    KUVA_PERIOD_MS,
    KUVA_RAD_PER_MS,
    MAP_POS_SCALE,
    MAP_CENTER,
    mapScalePos,
    PLANET_COLORS,
    DEFAULT_PLANET_COLOR,
    planetGradId,
    STARFIELD,
    clampViewBox,
    vbZoomAt,
    viewBoxToScale,
    nodeRevealAlpha,
    getPlanetRadius,
    groupPlanetNodesForDisplay,
} from "./starChartMapData";
import type { ItemRow } from "./starChartUtils";
import { dedupeItemsByName, itemNameKey } from "./starChartUtils";
import { buildDropMetaLookup, type DropMeta, type DropMetaLookup } from "./dropMetaLookup";
import type {
    ViewBox,
    NodeGroupKind,
    NodeGroup,
    NodeLayout,
    PlanetLayout,
    TabSpec,
} from "./starChartMapData";

// ── Drop-meta helpers ────────────────────────────────────────────────────────

/** Strip leading quantity from a drop table item name: "400X Circuits" → "Circuits", "2X Orokin Cell" → "Orokin Cell" */
function stripQtyPrefix(name: string): string {
    return name.replace(/^\s*[\d,]+\s*[xX]\s+/i, "").replace(/^\s*\d[\d,]*\s+/, "").trim();
}

type RotationItem = {
    key: string;
    displayName: string;
    baseName: string;
    catalogId: CatalogId | null;
    meta: DropMeta;
};

function normItemKey(s: string): string {
    return String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

const BARE_COMPONENT_DISPLAY_NAME_RE =
    /^(?:(?:left|right|upper|lower|main)\s+)?(?:blueprint|barrel|blade|handle|hilt|receiver|stock|gauntlet|chassis|neuroptics|systems|limb|string|grip|link|pouch|stars|disc|ornament|head|motor|heatsink|carapace|cerebrum|harness|wings|fuselage|engines|engine|avionics|cortex|pod|weapon\s+pod|buckle|band|collar|boot|guard|rivet|casing|core|shell|frame|tube|chamber|trigger|slide|bolt|plate|fin|claw|chain|blade\s+guard)(?:\s+blueprint)?$/i;

function resolveObtainableItemDisplayName(catalogId: string | null | undefined, fallbackName: string): string {
    const trimmedFallback = String(fallbackName ?? "").trim();
    if (!catalogId || catalogId.startsWith("region_resource:")) return trimmedFallback;

    const record = FULL_CATALOG.recordsById[catalogId as CatalogId];
    const catalogDisplay = record?.displayName?.trim() ?? "";

    const isBare = (value: string) => BARE_COMPONENT_DISPLAY_NAME_RE.test(value.trim());

    if (catalogDisplay && !isBare(catalogDisplay)) {
        if (!trimmedFallback || isBare(trimmedFallback)) {
            return catalogDisplay;
        }
        const strippedFallback = stripQtyPrefix(trimmedFallback);
        if (
            strippedFallback === trimmedFallback
            && catalogDisplay.length > trimmedFallback.length
            && catalogDisplay.toLowerCase().endsWith(trimmedFallback.toLowerCase())
            && !/^(?:lith|meso|neo|axi|requiem)\s+[a-z0-9]+$/i.test(trimmedFallback)
        ) {
            return catalogDisplay;
        }
    }

    const candidate = catalogDisplay || trimmedFallback;
    if (isBare(candidate) && catalogId.endsWith("Blueprint")) {
        const resultCatalogId = catalogId.slice(0, -"Blueprint".length) as CatalogId;
        const resultDisplay = FULL_CATALOG.recordsById[resultCatalogId]?.displayName?.trim() ?? "";
        if (resultDisplay && !isBare(resultDisplay)) {
            return /\bblueprint$/i.test(resultDisplay) ? resultDisplay : `${resultDisplay} Blueprint`;
        }
    }

    return trimmedFallback || catalogDisplay;
}

function disambiguateItemRows(items: readonly ItemRow[]): ItemRow[] {
    return items.map((it) => {
        const resolved = resolveObtainableItemDisplayName(it.catalogId, it.name);
        return resolved === it.name ? it : { ...it, name: resolved };
    });
}

type DisplayCurrencyReward = {
    key: string;
    reward: CurrencyReward;
    slotCount: number;
    combinedChanceValue: number | null;
};

const ROTATION_SORT_ORDER: Record<string, number> = { A: 0, B: 1, C: 2 };
const INDEX_RISK_SORT_ORDER: Record<string, number> = { Low: 0, Medium: 1, High: 2 };

function combineAndSortCurrencyRewards(rewards: readonly CurrencyReward[]): DisplayCurrencyReward[] {
    const groups = new Map<string, DisplayCurrencyReward>();

    for (const reward of rewards) {
        const totalUnits = reward.bundleCount * reward.unitsPerBundle;
        const displayCurrency = currencyRewardDisplayName(reward);
        const rotation = reward.indexWager ? "" : (reward.context.rotation ?? "");
        const canCombineSlots =
            !reward.indexWager
            && reward.chance.kind !== "unknown"
            && reward.chance.semantics === "table-slot";
        const triggerKey = reward.chance.kind === "conditional"
            ? (reward.chance.trigger.kind === "known"
                ? `known:${reward.chance.trigger.value}:${reward.chance.trigger.semantics}`
                : `unknown:${reward.chance.trigger.reason}`)
            : "";

        const groupKey = canCombineSlots
            ? [
                reward.sourceId,
                reward.context.tableId ?? "",
                reward.context.gameMode ?? "",
                reward.context.stageLabel ?? "",
                rotation,
                reward.context.isEvent ? "1" : "0",
                reward.currencyId,
                displayCurrency,
                String(totalUnits),
                reward.chance.kind,
                triggerKey,
            ].join("|")
            : reward.id;

        const chanceVal = reward.chance.kind === "unknown" ? null : reward.chance.value;
        const existing = groups.get(groupKey);
        if (!existing) {
            groups.set(groupKey, {
                key: groupKey,
                reward,
                slotCount: 1,
                combinedChanceValue: chanceVal,
            });
        } else {
            existing.slotCount += 1;
            if (existing.combinedChanceValue !== null && chanceVal !== null) {
                existing.combinedChanceValue = Math.min(1, existing.combinedChanceValue + chanceVal);
            }
        }
    }

    return Array.from(groups.values()).sort((a, b) => {
        const riskA = a.reward.indexWager ? (INDEX_RISK_SORT_ORDER[a.reward.indexWager.risk] ?? 3) : -1;
        const riskB = b.reward.indexWager ? (INDEX_RISK_SORT_ORDER[b.reward.indexWager.risk] ?? 3) : -1;
        if (riskA !== riskB) return riskA - riskB;

        const rotA = a.reward.context.rotation ? (ROTATION_SORT_ORDER[a.reward.context.rotation.toUpperCase()] ?? 3) : 4;
        const rotB = b.reward.context.rotation ? (ROTATION_SORT_ORDER[b.reward.context.rotation.toUpperCase()] ?? 3) : 4;
        if (rotA !== rotB) return rotA - rotB;

        const chanceA = a.combinedChanceValue ?? -1;
        const chanceB = b.combinedChanceValue ?? -1;
        if (Math.abs(chanceB - chanceA) > 1e-9) return chanceB - chanceA;

        const unitsA = a.reward.bundleCount * a.reward.unitsPerBundle;
        const unitsB = b.reward.bundleCount * b.reward.unitsPerBundle;
        if (unitsB !== unitsA) return unitsB - unitsA;

        return currencyRewardDisplayName(a.reward).localeCompare(currencyRewardDisplayName(b.reward))
            || a.key.localeCompare(b.key);
    });
}

function findCatalogIdForRewardName(name: string, catalogNameMap: Map<string, string>): CatalogId | null {
    const trimmed = String(name ?? "").trim();
    if (!trimmed) return null;

    const normalized = normItemKey(trimmed);
    const withoutBlueprint = normalized.replace(/\s+blueprint$/, "").trim();
    const candidates = [normalized, withoutBlueprint].filter(Boolean);

    for (const candidate of candidates) {
        const direct = catalogNameMap.get(candidate);
        if (direct) return direct as CatalogId;

        const hits = (FULL_CATALOG.nameIndex[candidate] ?? []).filter((id) => String(id).startsWith("items:"));
        if (hits.length === 1) return hits[0] as CatalogId;
    }

    return null;
}

function resolveDropMeta(it: ItemRow, dropSources: string[], lookup: DropMetaLookup): DropMeta | null {
    const key = normItemKey(it.name);
    for (const sid of dropSources) {
        const entry = lookup[sid]?.[key];
        if (entry) return entry;
    }
    return null;
}

function formatChance(chance: number): string {
    if (chance >= 10) return `${chance.toFixed(2)}%`;
    if (chance >= 1) return `${chance.toFixed(2)}%`;
    return `${chance.toFixed(2)}%`;
}

const RARITY_CLASSES: Record<string, string> = {
    common: "text-[color:var(--wf-text)]",
    uncommon: "text-[color:var(--wf-success)]",
    rare: "text-[color:var(--wf-info)]",
    legendary: "text-[color:var(--wf-warning)]",
};

function rarityClass(rarity: string): string {
    return RARITY_CLASSES[rarity.toLowerCase()] ?? "text-[color:var(--wf-text-muted)]";
}

function tauMissionGlyph(missionType: string): ReactNode {
    switch (missionType.toLowerCase()) {
        case "spy":
            return <><path d="M2 12s3.4-6.2 10-6.2S22 12 22 12s-3.4 6.2-10 6.2S2 12 2 12Z" /><circle cx="12" cy="12" r="3.1" /></>;
        case "assassination":
            return <><circle cx="12" cy="12" r="6.7" /><path d="M12 1.8v4M12 18.2v4M1.8 12h4m12.4 0h4M8.5 8.5l7 7m0-7-7 7" /></>;
        case "mayhem":
            return <path d="m12 2 2.3 6.2 6.2-2.3-2.3 6.1 5 3.7-6.5.3-.7 6.5-4-5.1-5.4 3.5 1.8-6.3L2 12l6.2-2.1L6 3.8l6 3Z" />;
        case "racket":
            return <><path d="M7 3v18m10-18v18M4 8h16M4 16h16" /><circle cx="12" cy="12" r="2.1" /></>;
        case "survival":
        case "sandstorm survival":
            return <><path d="M12 2.5c4 2.6 6 5.6 6 9.5s-2 7-6 9.5c-4-2.5-6-5.6-6-9.5s2-6.9 6-9.5Z" /><path d="M12 6v12M8.8 9.4l3.2 2.6 3.2-2.6" /></>;
        case "void cascade":
            return <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5.7" /><circle cx="12" cy="12" r="2.3" /><path d="M12 1v3m11 8h-3M12 23v-3M1 12h3" /></>;
        case "harvest":
            return <><path d="M12 21V10m0 5c-5 0-8-3-8-8 5 0 8 3 8 8Zm0-3c0-5 3-8 8-8 0 5-3 8-8 8Z" /><path d="M7 21h10" /></>;
        case "engineer defense":
            return <><path d="M4 20V9l8-5 8 5v11M8 20v-6h8v6M2 20h20" /><circle cx="12" cy="9" r="1.3" /></>;
        case "convoy":
            return <><path d="M3 8h12l3 4h3v5H3zM15 8v4h6" /><circle cx="7" cy="18" r="1.8" /><circle cx="18" cy="18" r="1.8" /></>;
        case "exterminate":
            return <><path d="M12 2 14 8l6-3-3 6 6 2-6 2 3 6-6-3-2 6-2-6-6 3 3-6-6-2 6-2-3-6 6 3Z" /><circle cx="12" cy="12" r="2" /></>;
        default:
            return <><path d="M12 2 21 7v10l-9 5-9-5V7z" /><circle cx="12" cy="12" r="3" /></>;
    }
}

// ─────────────────────────────────────────────────────────────────────────────

const EMPTY_INTRINSICS: Record<string, number> = {};

// Authoritative DE inter-planet rail graph for the overview chart.
const INTERPLANETARY_RAIL_LINKS: ReadonlyArray<readonly [string, string]> = [
    ["planet:earth", "planet:venus"],
    ["planet:venus", "planet:mercury"],
    ["planet:earth", "planet:mars"],
    ["planet:earth", "region:lua"],
    ["planet:mars", "planet:phobos"],
    ["planet:mars", "planet:ceres"],
    ["planet:mars", "planet:deimos"],
    ["planet:deimos", "planet:jupiter"],
    ["planet:jupiter", "planet:europa"],
    ["planet:jupiter", "planet:saturn"],
    ["planet:saturn", "planet:uranus"],
    ["planet:uranus", "planet:neptune"],
    ["planet:neptune", "planet:pluto"],
    ["planet:pluto", "planet:eris"],
    ["planet:eris", "planet:sedna"],
    ["planet:phobos", "region:void"],
    ["planet:europa", "region:void"],
    ["planet:neptune", "region:void"],
    ["planet:sedna", "region:void"],
    ["planet:sedna", "region:zariman"],
];

type LabelPlacement = "right" | "left" | "above" | "below";
type ScreenBox = { left: number; top: number; right: number; bottom: number };

function projectWorldToOverlayPx(
    world: { x: number; y: number },
    vb: ViewBox,
    svgSize: { w: number; h: number } | null,
): { x: number; y: number } | null {
    if (!svgSize) return null;
    const scalePx = Math.min(svgSize.w / vb.w, svgSize.h / vb.h);
    const padX = (svgSize.w - vb.w * scalePx) / 2;
    const padY = (svgSize.h - vb.h * scalePx) / 2;
    const x = padX + (world.x - vb.x) * scalePx;
    const y = padY + (world.y - vb.y) * scalePx;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
}

function estimateNodeLabelSize(text: string): { w: number; h: number } {
    let w = 12;
    const upper = text.toUpperCase();
    for (let i = 0; i < upper.length; i++) {
        const ch = upper[i];
        if (ch === " ") w += 6.5;
        else if (ch === "I" || ch === "1" || ch === "." || ch === "'") w += 7.0;
        else if (ch === "M" || ch === "W") w += 12.6;
        else w += 10.6;
    }
    return { w: Math.ceil(w), h: 20 };
}

function boxOverlapArea(a: ScreenBox, b: ScreenBox, pad = 0): number {
    const ox = Math.min(a.right + pad, b.right) - Math.max(a.left - pad, b.left);
    if (ox <= 0) return 0;
    const oy = Math.min(a.bottom + pad, b.bottom) - Math.max(a.top - pad, b.top);
    return oy > 0 ? ox * oy : 0;
}

function describeHubRole(node: StarChartNode): string {
    const id = String(node.id).toLowerCase();
    const name = String(node.name ?? "").toLowerCase();
    if (id.includes("maroos-bazaar") || name.includes("maroo")) {
        return "Trading Hub — Ayatan Sculpture hunts and player-to-player trading.";
    }
    if (id.includes("iron-wake") || name.includes("iron wake")) {
        return "Steel Meridian Outpost — Palladino and weekly Riven Sliver exchange.";
    }
    if (id.includes("dormizone") || name.includes("dormizone")) {
        return "Personal Quarters — Zariman Dormizone and Acrithis vendor access.";
    }
    if (id.includes("cetus") || name.includes("cetus")) {
        return "Open-World Hub — Ostrons, The Quills, and Plains of Eidolon access.";
    }
    if (id.includes("fortuna") || name.includes("fortuna")) {
        return "Open-World Hub — Solaris United, Vox Solaris, Ventkids, and Orb Vallis access.";
    }
    if (id.includes("necralisk") || name.includes("necralisk")) {
        return "Open-World Hub — Entrati, Necraloid, and Cambion Drift access.";
    }
    if (id.includes("chrysalith") || name.includes("chrysalith")) {
        return "Syndicate Hub — The Holdfasts and Zariman Ten Zero bounties.";
    }
    if (id.includes("sanctum-anatomica") || name.includes("sanctum anatomica")) {
        return "Syndicate Hub — Cavia, Deep Archimedea, and Albrecht's Laboratories.";
    }
    if (id.includes("central-mall") || name.includes("höllvania central mall") || name.includes("hollvania central mall")) {
        return "Syndicate Hub — The Hex, 1999 bounties, and POM-2 access.";
    }
    if (id.includes("pontis-tower") || name.includes("pontis tower")) {
        return "Railjack Hub — Uranus Proxima outpost.";
    }
    if (name.includes("relay")) {
        return "Tenno Relay — Syndicate rooms, Cephalon Simaris, Darvo's Market, and Baro Ki'Teer visits.";
    }
    return "Social Hub / Relay";
}

export default function StarChartMap(props: {
    isInModal: boolean;
    vb: ViewBox;
    setVb: Dispatch<SetStateAction<ViewBox>>;
    selectedPlanetId: PlanetId | null;
    setSelectedPlanetId: Dispatch<SetStateAction<PlanetId | null>>;
    selectedPlanetName: string | null;
    selectedGroupKey: string | null;
    setSelectedGroupKey: Dispatch<SetStateAction<string | null>>;
    selectedTab: NodeGroupKind;
    setSelectedTab: Dispatch<SetStateAction<NodeGroupKind>>;
    selectedGroupDisplayName: string | null;
    tabsForPanel: TabSpec[];
    activeTab: TabSpec | null;
    focusedTitle: string | null;
    showDropsPanel: boolean;
    /** 6.5: Junction inspector — populated when the selected node is a junction */
    junctionNode: StarChartNode | null;
    /** Mission node metadata — populated when the selected node is a mission node */
    selectedMissionNode?: StarChartNode | null;
    /** 4.4: Base node ID for the selected group (for node completion tracking) */
    selectedGroupBaseNodeId: NodeId | null;
    /** Whether we're tracking Steel Path completions instead of normal ones */
    steelPathMode: boolean;
    /** Toggle completion mode from the in-canvas Navigation rail. */
    setSteelPathMode?: (mode: boolean) => void;
    /** Navigate to a different system or alternate map view. */
    setMainMapMode: (mode: "normal" | "proxima" | "duviri" | "tau") => void;
    /** Drop metadata lookup for rotation/chance/rarity display */
    dropMetaLookup?: DropMetaLookup;
    /** Hide the Proxima / Duviri nav buttons — true when already inside a sub-map */
    hideAlternateMaps?: boolean;
    /** Use the in-game Tau planet and mission marker treatment. */
    tauVisuals?: boolean;
    /** Optional filter controlling which planets appear — defaults to isInMainMap */
    planetFilter?: (p: StarChartPlanet) => boolean;
}) {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const {
        isInModal,
        vb,
        setVb,
        selectedPlanetId,
        setSelectedPlanetId,
        selectedPlanetName,
        selectedGroupKey,
        setSelectedGroupKey,
        selectedTab,
        setSelectedTab,
        selectedGroupDisplayName,
        tabsForPanel,
        activeTab,
        focusedTitle,
        showDropsPanel,
        junctionNode,
        selectedMissionNode,
        selectedGroupBaseNodeId,
        steelPathMode,
        setSteelPathMode,
        setMainMapMode,
        dropMetaLookup: dropMetaLookupProp,
        hideAlternateMaps = false,
        tauVisuals = false,
        planetFilter = isInMainMap,
    } = props;

    const dropMetaLookup = useMemo<DropMetaLookup>(
        () => dropMetaLookupProp ?? buildDropMetaLookup(),
        [dropMetaLookupProp],
    );

    // 6.5: Build prereq label index for junction inspector
    const prereqLabelIndex = useMemo(() => {
        const m: Record<string, string> = {};
        for (const d of PREREQ_REGISTRY) {
            m[d.id] = d.label;
        }
        return m;
    }, []);

    const junctionPrereqDef = useMemo(() => {
        if (!junctionNode) return undefined;
        const prereqId = junctionNode.id.replace(/^node:/, "");
        return PREREQ_REGISTRY.find((def) => def.id === prereqId);
    }, [junctionNode]);

    const selectedBaseNode = useMemo(
        () => selectedGroupBaseNodeId
            ? STAR_CHART_DATA.nodes.find((node) => node.id === selectedGroupBaseNodeId) ?? null
            : null,
        [selectedGroupBaseNodeId],
    );

    // 6.5: Derive unlocked planet name for junction node
    const planetsById = useMemo(() => {
        const m = new Map<string, StarChartPlanet>();
        for (const p of STAR_CHART_DATA.planets) m.set(p.id, p);
        return m;
    }, []);

    // Inventory ownership — used to decorate loot panel items
    const inventory = useTrackerStore((s) => s.state.inventory);
    const goals = useTrackerStore((s) => s.state.goals ?? []);
    const setCount = useTrackerStore((s) => s.setCount);

    // 4.4: Per-node completion tracking
    const setNodeCompleted        = useTrackerStore((s) => s.setNodeCompleted);
    const setBulkNodesCompleted   = useTrackerStore((s) => s.setBulkNodesCompleted);
    const setSteelPathNodeCompleted      = useTrackerStore((s) => s.setSteelPathNodeCompleted);
    const setBulkSteelPathNodesCompleted = useTrackerStore((s) => s.setBulkSteelPathNodesCompleted);
    const nodeCompletedMap       = useTrackerStore((s) => s.state.missions?.nodeCompleted       ?? EMPTY_NODE_COMPLETED);
    const spNodeCompletedMap     = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted ?? EMPTY_NODE_COMPLETED);
    const baseCompletedPrereqs  = useTrackerStore((s) => s.state.prereqs?.completed            ?? EMPTY_NODE_COMPLETED);
    const accountObservations    = useTrackerStore((s) => s.state.accountObservations);
    const railjackIntrinsics    = useTrackerStore((s) => s.state.intrinsics?.railjack          ?? EMPTY_INTRINSICS);
    const inventoryCounts       = useTrackerStore((s) => s.state.inventory?.counts             ?? EMPTY_INTRINSICS);
    const masteryRank           = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const completedPrereqs      = useMemo(
        () => deriveCompletedMap(baseCompletedPrereqs, [], masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts),
        [baseCompletedPrereqs, masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts],
    );
    // Spoiler-gated maps require their explicit quest marks. Progress derived
    // from other profile data must not reveal a chart the user has not marked.
    const canViewDuviriMap = canAccessDuviriStarChart(completedPrereqs, spoilerProtection);
    const canViewTauMap = canAccessTauStarChart(completedPrereqs, spoilerProtection);

    // When in Steel Path mode, setters and raw map point to the SP tracking store.
    const activeSetNodeCompleted      = steelPathMode ? setSteelPathNodeCompleted      : setNodeCompleted;
    const activeSetBulkNodesCompleted = steelPathMode ? setBulkSteelPathNodesCompleted : setBulkNodesCompleted;
    const activeRawNodeMap            = steelPathMode ? spNodeCompletedMap             : nodeCompletedMap;

    // Merge prereq-derived completions with manually tracked ones.
    // Manual entries always win (so a user can un-check a derived node if desired).
    // In Steel Path mode there are no prereq derivations — everything is manual.
    const effectiveNodeCompletedMap = useMemo(() => {
        if (steelPathMode) return activeRawNodeMap;
        const derived: Record<string, boolean> = completedPrereqs[PR.VORS_PRIZE]
            ? { ...VORS_PRIZE_IMPLIES_COMPLETED }
            : {};
        for (const node of STAR_CHART_DATA.nodes) {
            if (node.nodeType === "junction" && completedPrereqs[node.id.replace(/^node:/, "")] === true) {
                derived[node.id] = true;
            }
        }
        return { ...derived, ...nodeCompletedMap };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [steelPathMode, completedPrereqs, nodeCompletedMap, spNodeCompletedMap]);

    // Derive which planets are unlocked from completed junctions.
    // Earth is the starting planet; Venus and Mercury have separate junctions.
    const unlockedPlanetIds = useMemo(
        () => getUnlockedStarChartDestinationIds(completedPrereqs, nodeCompletedMap),
        [completedPrereqs, nodeCompletedMap],
    );

    const svgRef = useRef<SVGSVGElement | null>(null);
    const vbRef = useRef<ViewBox>(vb);
    useEffect(() => {
        vbRef.current = vb;
    }, [vb]);

    // Smooth zoom animation: lerp current vb toward a target vb.
    const zoomAnimTargetRef = useRef<ViewBox | null>(null);
    const zoomAnimRafRef = useRef<number | null>(null);

    function cancelZoomAnim() {
        if (zoomAnimRafRef.current !== null) {
            cancelAnimationFrame(zoomAnimRafRef.current);
            zoomAnimRafRef.current = null;
        }
        zoomAnimTargetRef.current = null;
    }

    function animateToVb(target: ViewBox) {
        zoomAnimTargetRef.current = target;
        if (zoomAnimRafRef.current !== null) return; // loop already running

        const SPRING = 0.011; // exponential decay rate — higher = snappier
        let lastT = 0;

        const step = (t: number) => {
            zoomAnimRafRef.current = null;
            const dt = lastT ? Math.min(t - lastT, 64) : 16;
            lastT = t;

            const tgt = zoomAnimTargetRef.current;
            if (!tgt) return;

            const cur = vbRef.current;
            const alpha = 1 - Math.exp(-SPRING * dt);

            const nx = lerp(cur.x, tgt.x, alpha);
            const ny = lerp(cur.y, tgt.y, alpha);
            const nw = lerp(cur.w, tgt.w, alpha);
            const nh = lerp(cur.h, tgt.h, alpha);

            // Stop animating once within 0.3 world-units of target
            if (Math.abs(nw - tgt.w) < 0.3 && Math.abs(nx - tgt.x) < 0.3 && Math.abs(ny - tgt.y) < 0.3) {
                setVb(tgt);
                zoomAnimTargetRef.current = null;
                return;
            }

            setVb(clampViewBox({ x: nx, y: ny, w: nw, h: nh }));
            zoomAnimRafRef.current = requestAnimationFrame(step);
        };

        zoomAnimRafRef.current = requestAnimationFrame(step);
    }

    // If the pointer moved enough to be considered a drag, suppress all click handlers for this gesture.
    const suppressClickRef = useRef<boolean>(false);

    const [boundsTick, setBoundsTick] = useState(0);

    // cache pixel size of the SVG
    const [svgSize, setSvgSize] = useState<{ w: number; h: number } | null>(null);

    // hide heavy HTML labels while dragging
    const [isDragging, setIsDragging] = useState(false);

    // Panel UX state (end-user friendly), scoped to the active node/tab selection
    const [showLegend, setShowLegend] = useState(false);
    const panelSelectionKey = `${selectedGroupKey ?? ""}:${selectedTab}`;
    const [panelUxState, setPanelUxState] = useState<{
        key: string;
        showDebugSources: boolean;
        itemFilter: string;
        rotationFilter: "A" | "B" | "C" | null;
    }>({
        key: panelSelectionKey,
        showDebugSources: false,
        itemFilter: "",
        rotationFilter: null,
    });
    const showDebugSources = panelUxState.key === panelSelectionKey ? panelUxState.showDebugSources : false;
    const itemFilter = panelUxState.key === panelSelectionKey ? panelUxState.itemFilter : "";
    const rotationFilter = panelUxState.key === panelSelectionKey ? panelUxState.rotationFilter : null;
    const setShowDebugSources = (next: boolean | ((prev: boolean) => boolean)) => {
        setPanelUxState((prev) => {
            const current = prev.key === panelSelectionKey ? prev.showDebugSources : false;
            return {
                key: panelSelectionKey,
                showDebugSources: typeof next === "function" ? next(current) : next,
                itemFilter: prev.key === panelSelectionKey ? prev.itemFilter : "",
                rotationFilter: prev.key === panelSelectionKey ? prev.rotationFilter : null,
            };
        });
    };
    const setItemFilter = (next: string) => {
        setPanelUxState((prev) => ({
            key: panelSelectionKey,
            showDebugSources: prev.key === panelSelectionKey ? prev.showDebugSources : false,
            itemFilter: next,
            rotationFilter: prev.key === panelSelectionKey ? prev.rotationFilter : null,
        }));
    };
    const setRotationFilter = (next: "A" | "B" | "C" | null) => {
        setPanelUxState((prev) => ({
            key: panelSelectionKey,
            showDebugSources: prev.key === panelSelectionKey ? prev.showDebugSources : false,
            itemFilter: prev.key === panelSelectionKey ? prev.itemFilter : "",
            rotationFilter: next,
        }));
    };

    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;

        const update = () => {
            setBoundsTick((x) => x + 1);
            const r = svg.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) setSvgSize({ w: r.width, h: r.height });
        };

        update();

        const ro = new ResizeObserver(() => update());
        ro.observe(svg);
        return () => ro.disconnect();
    }, []);

    const scale = useMemo(() => viewBoxToScale(vb), [vb]);
    const revealRaw = useMemo(() => nodeRevealAlpha(scale), [scale]);
    const reveal = useMemo(() => smoothstep01(revealRaw), [revealRaw]);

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

    const nodeLockStateByPlanet = useMemo(() => {
        const out = new Map<string, Record<string, boolean>>();
        for (const [planetId, groups] of groupedByPlanet) {
            const baseIds = new Set(groups.map((group) => String(group.baseNodeId)));
            const nodes = STAR_CHART_DATA.nodes.filter((node) => node.planetId === planetId && baseIds.has(String(node.id)));
            out.set(planetId, deriveStarChartNodeLockState(nodes, effectiveNodeCompletedMap, PLANET_ENTRY_NODE_IDS[planetId]));
        }
        return out;
    }, [groupedByPlanet, effectiveNodeCompletedMap]);

    const sortedPlanets = useMemo(() => {
        const arr = [...STAR_CHART_DATA.planets];
        arr.sort((a, b) => a.sortOrder - b.sortOrder);
        return arr;
    }, []);

    // Kuva Fortress: initialise phase from real time so it's at an approximate
    // position on first render, then animate at the correct 50-hour rate.
    const [kuvaPhase, setKuvaPhase] = useState<number>(
        () => ((Date.now() % KUVA_PERIOD_MS) / KUVA_PERIOD_MS) * Math.PI * 2
    );
    useEffect(() => {
        let raf: number | null = null;
        let last = 0;
        const step = (t: number) => {
            if (!last) last = t;
            const dt = Math.min(64, t - last);
            last = t;
            setKuvaPhase((prev) => prev + dt * KUVA_RAD_PER_MS);
            raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => {
            if (raf) cancelAnimationFrame(raf);
        };
    }, []);

    const overviewPlanets = useMemo((): PlanetLayout[] => {
        const filtered = sortedPlanets.filter((p) => planetFilter(p));
        const out: PlanetLayout[] = [];

        for (const p of filtered) {
            const manual = MANUAL_POS[p.id];

            const fallbackAngle = hashToUnitFloat(p.id) * Math.PI * 2;
            const fallbackRadius = p.kind === "planet" ? 34 : 41;
            const fx = 50 + Math.cos(fallbackAngle) * fallbackRadius;
            const fy = 50 + Math.sin(fallbackAngle) * fallbackRadius;

            let x0 = manual?.x ?? fx;
            let y0 = manual?.y ?? fy;

            if (p.id === "region:kuva_fortress") {
                // Kuva Fortress orbits the chart centre.  At MAP_POS_SCALE=3.5
                // orbitR=9.8 manual → 34.3 world, safely between Mercury (24.8)
                // and Venus (45.5) — minimum clearance ~9.5 world > 8.4 sum of
                // base radii, so disks never overlap at any phase.
                const orbitR = 9.8;
                x0 = MAP_CENTER.x + Math.cos(kuvaPhase) * orbitR;
                y0 = MAP_CENTER.y + Math.sin(kuvaPhase) * orbitR;
            }

            const scaled = mapScalePos({ x: x0, y: y0 });
            out.push({ planet: p, x: scaled.x, y: scaled.y, r: getPlanetRadius(p) });
        }

        return out;
    }, [sortedPlanets, kuvaPhase, planetFilter]);

    // Fast lookup for click-to-zoom
    const planetCenterById = useMemo(() => {
        const m = new Map<string, { x: number; y: number; r: number }>();
        for (const pl of overviewPlanets) {
            m.set(pl.planet.id, { x: pl.x, y: pl.y, r: pl.r });
        }
        return m;
    }, [overviewPlanets]);

    // Authoritative inter-planet rail graph matching DE ExportRegions progression.
    const junctionEdges = useMemo(() => {
        const out: Array<{ from: { x: number; y: number }; to: { x: number; y: number } }> = [];
        const seen = new Set<string>();
        for (const [aId, bId] of INTERPLANETARY_RAIL_LINKS) {
            const key = aId < bId ? `${aId}|${bId}` : `${bId}|${aId}`;
            if (seen.has(key)) continue;
            const from = planetCenterById.get(aId);
            const to = planetCenterById.get(bId);
            if (!from || !to) continue;
            seen.add(key);
            out.push({ from, to });
        }
        return out;
    }, [planetCenterById]);

    function svgPointFromClient(e: { clientX: number; clientY: number }): { x: number; y: number } | null {
        const svg = svgRef.current;
        if (!svg) return null;

        const pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;

        const ctm = svg.getScreenCTM();
        if (!ctm) return null;

        const inv = ctm.inverse();
        const out = pt.matrixTransform(inv);
        return { x: out.x, y: out.y };
    }

    const overviewVbRef = useRef<ViewBox>(
        tauVisuals
            ? { x: -91, y: 63, w: 264, h: 130 }
            : { x: -102, y: -104, w: 292, h: 292 },
    );

    // Pan + pinch-to-zoom (pointer events handle both mouse and touch/stylus)
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;

        // Track all active pointers so we can detect two-finger pinch
        const activePointers = new Map<number, { x: number; y: number }>();

        // Single-pointer pan state
        let startClient: { x: number; y: number } | null = null;
        let startVb: ViewBox | null = null;
        let didStartDragging = false;

        // Two-pointer pinch state
        let pinchStartDist = 0;
        let pinchStartVb: ViewBox | null = null;
        let pinchStartMid: { x: number; y: number } | null = null;

        let rafId: number | null = null;
        let pendingVb: ViewBox | null = null;

        function flush() {
            rafId = null;
            if (!pendingVb) return;
            setVb(pendingVb);
            pendingVb = null;
        }

        function scheduleFlush(next: ViewBox) {
            pendingVb = next;
            if (rafId == null) rafId = requestAnimationFrame(flush);
        }

        function ptDist(a: { x: number; y: number }, b: { x: number; y: number }) {
            const dx = a.x - b.x; const dy = a.y - b.y;
            return Math.sqrt(dx * dx + dy * dy);
        }

        function ptMid(a: { x: number; y: number }, b: { x: number; y: number }) {
            return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        }

        /** Convert a client-space point to SVG world coordinates. */
        function clientToWorld(cx: number, cy: number): { x: number; y: number } | null {
            if (!svg) return null;
            const rect = svg.getBoundingClientRect();
            const vb   = vbRef.current;
            const scalePx = Math.min(rect.width / vb.w, rect.height / vb.h);
            const padX    = (rect.width  - vb.w * scalePx) / 2;
            const padY    = (rect.height - vb.h * scalePx) / 2;
            const wx = vb.x + (cx - rect.left - padX) / scalePx;
            const wy = vb.y + (cy - rect.top  - padY) / scalePx;
            if (!Number.isFinite(wx) || !Number.isFinite(wy)) return null;
            return { x: wx, y: wy };
        }

        const DRAG_START_PX = 4;

        const onPointerDown = (e: PointerEvent) => {
            // Mouse: only left button; touch/pen: all pointers
            if (e.pointerType === "mouse" && e.button !== 0) return;

            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (activePointers.size === 1) {
                // First pointer — start potential pan
                startClient = { x: e.clientX, y: e.clientY };
                startVb     = vbRef.current;
                didStartDragging     = false;
                suppressClickRef.current = false;
            } else if (activePointers.size === 2) {
                // Second pointer arrived — cancel pan, begin pinch
                if (didStartDragging) { setIsDragging(false); didStartDragging = false; }
                suppressClickRef.current = true;
                cancelZoomAnim();
                const pts       = Array.from(activePointers.values());
                pinchStartDist  = ptDist(pts[0], pts[1]);
                pinchStartMid   = ptMid(pts[0], pts[1]);
                pinchStartVb    = vbRef.current;
                startClient     = null; // disable pan path while pinching
            }
        };

        const onPointerMove = (e: PointerEvent) => {
            if (!activePointers.has(e.pointerId)) return;
            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (activePointers.size >= 2) {
                // ── Two-finger pinch zoom ──
                if (!pinchStartVb || !pinchStartMid || pinchStartDist < 1) return;
                const pts     = Array.from(activePointers.values());
                const curDist = ptDist(pts[0], pts[1]);
                if (curDist < 1) return;
                const factor   = pinchStartDist / curDist; // <1 = zoom in, >1 = zoom out
                const worldMid = clientToWorld(pinchStartMid.x, pinchStartMid.y);
                if (!worldMid) return;
                scheduleFlush(clampViewBox(vbZoomAt(pinchStartVb, worldMid, factor)));
                return;
            }

            // ── Single-pointer pan ──
            if (!startClient || !startVb) return;
            const dxPx = e.clientX - startClient.x;
            const dyPx = e.clientY - startClient.y;

            if (!didStartDragging) {
                if (Math.sqrt(dxPx * dxPx + dyPx * dyPx) < DRAG_START_PX) return;
                didStartDragging = true;
                suppressClickRef.current = true;
                cancelZoomAnim();
                setIsDragging(true);
                try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            }

            const rect = svg.getBoundingClientRect();
            scheduleFlush(clampViewBox({
                ...startVb,
                x: startVb.x - (dxPx / rect.width)  * startVb.w,
                y: startVb.y - (dyPx / rect.height) * startVb.h,
            }));
        };

        const endPointer = (e: PointerEvent) => {
            activePointers.delete(e.pointerId);

            if (activePointers.size < 2) {
                // Pinch ended — clear pinch state
                pinchStartDist = 0;
                pinchStartVb   = null;
                pinchStartMid  = null;
            }

            if (activePointers.size === 0) {
                if (didStartDragging) {
                    setIsDragging(false);
                    try { svg.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                }
                startClient      = null;
                startVb          = null;
                didStartDragging = false;
                if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
                if (pendingVb)     { setVb(pendingVb); pendingVb = null; }
            } else if (activePointers.size === 1) {
                // One finger lifted — resume pan from the remaining pointer's position
                const [, pt] = Array.from(activePointers.entries())[0];
                startClient      = { x: pt.x, y: pt.y };
                startVb          = vbRef.current;
                didStartDragging = false;
            }
        };

        svg.addEventListener("pointerdown",   onPointerDown);
        svg.addEventListener("pointermove",   onPointerMove);
        svg.addEventListener("pointerup",     endPointer);
        svg.addEventListener("pointercancel", endPointer);
        svg.addEventListener("pointerleave",  endPointer);

        return () => {
            if (rafId != null) cancelAnimationFrame(rafId);
            svg.removeEventListener("pointerdown",   onPointerDown);
            svg.removeEventListener("pointermove",   onPointerMove);
            svg.removeEventListener("pointerup",     endPointer);
            svg.removeEventListener("pointercancel", endPointer);
            svg.removeEventListener("pointerleave",  endPointer);
        };
    }, [setVb]);

    // Wheel zoom
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;

        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const p = svgPointFromClient(e);
            if (!p) return;

            // Cancel any smooth click-zoom so scroll feels immediate.
            cancelZoomAnim();

            const delta = clamp(e.deltaY, -180, 180);
            const factor = delta < 0 ? 1 / 1.18 : 1.18;

            setVb((prev) => vbZoomAt(prev, p, factor));
        };

        svg.addEventListener("wheel", onWheel, { passive: false });
        return () => svg.removeEventListener("wheel", onWheel);
    }, [setVb]);

    // Track overview ViewBox and clear selection when zoomed out (unless animating into a selected planet).
    useEffect(() => {
        if (scale <= 1.10) {
            const animTarget = zoomAnimTargetRef.current;
            const zoomingIn = animTarget !== null && viewBoxToScale(animTarget) > 1.10;
            if (!zoomingIn) {
                overviewVbRef.current = vb;
                if (selectedPlanetId) {
                    setSelectedPlanetId(null);
                    setSelectedGroupKey(null);
                }
            }
        }
    }, [scale, vb, selectedPlanetId, setSelectedPlanetId, setSelectedGroupKey]);

    // Keep nodes/lines from getting “noisy” as you zoom further in.
    const nodeDotR = useMemo(() => {
        if (tauVisuals) return clamp(2.0 / scale, 0.32, 0.44);
        const r = 1.1 / scale;
        return clamp(r, 0.22, 0.48);
    }, [scale, tauVisuals]);

    const lineStroke = useMemo(() => {
        // Keep lines thin as scale increases (but never disappear).
        return clamp(0.20 / scale, 0.06, 0.14);
    }, [scale]);

    const lineStrokeHi = useMemo(() => {
        return clamp(0.28 / scale, 0.08, 0.18);
    }, [scale]);

    const circleStroke = useMemo(() => {
        return clamp(0.42 / scale, 0.12, 0.28);
    }, [scale]);

    const nodeStroke = useMemo(() => {
        return clamp(0.30 / scale, 0.10, 0.20);
    }, [scale]);

    const edgesById = useMemo(() => {
        const m = new Map<string, string[]>();
        for (const n of STAR_CHART_DATA.nodes) {
            const id = String(n.id);
            const edges = Array.isArray(n.edges) ? n.edges.map(String) : [];
            m.set(id, edges);
        }
        return m;
    }, []);

    const nodesById = useMemo(() => {
        const m = new Map<NodeId, StarChartNode>();
        for (const n of STAR_CHART_DATA.nodes) m.set(n.id, n);
        return m;
    }, []);

    const expandedRadiusByPlanetId = useMemo(() => {
        const out = new Map<string, number>();

        // Cap min desired at 8.5 so 2.65 * diskR = 22.525 <= 24.69 (scale >= 4.05, reveal === 1.0).
        const desired = clamp(vb.w * 0.28, 8.5, 26.0);

        for (let i = 0; i < overviewPlanets.length; i++) {
            const a = overviewPlanets[i];

            if (tauVisuals && isInTauMap(a.planet)) {
                // Tau's in-game node maps fill most of the screen, with the
                // body framed behind the nodes instead of growing to the edge.
                out.set(a.planet.id, a.planet.id === "region:tau_natahgasa" ? 6.2 : 6.4);
                continue;
            }

            let minDist = Infinity;
            for (let j = 0; j < overviewPlanets.length; j++) {
                if (i === j) continue;
                const b = overviewPlanets[j];
                const dx = a.x - b.x;
                const dy = a.y - b.y;
                const d = Math.sqrt(dx * dx + dy * dy);
                if (d < minDist) minDist = d;
            }

            const padBetween = 4.0;
            const neighborCap = Number.isFinite(minDist) ? Math.max(a.r, minDist / 2 - padBetween) : desired;

            out.set(a.planet.id, Math.min(desired, neighborCap));
        }

        return out;
    }, [overviewPlanets, vb.w, tauVisuals]);

    // Stable layout: only recomputes when planet groupings or topology edges change.
    const planetNodeLayouts = useMemo(() => {
        const LAYOUT_NODE_R = 0.035;
        const out = new Map<string, { layouts: NodeLayout[]; links: Array<{ a: NodeLayout; b: NodeLayout }> }>();

        for (const [planetId, groups] of groupedByPlanet) {
            if (!groups.length) {
                out.set(planetId, { layouts: [], links: [] });
                continue;
            }

            const clusterR = 0.92;
            const pts: Array<{
                group: NodeGroup;
                x: number;
                y: number;
                hasManual: boolean;
            }> = [];

            for (let i = 0; i < groups.length; i++) {
                const g = groups[i];
                const base = nodesById.get(g.baseNodeId) ?? null;
                const p = base?.pos;
                const px = p ? (typeof p.x === "number" ? p.x : Number(p.x)) : NaN;
                const py = p ? (typeof p.y === "number" ? p.y : Number(p.y)) : NaN;

                if (Number.isFinite(px) && Number.isFinite(py)) {
                    pts.push({
                        group: g,
                        x: clamp(px, -0.98, 0.98),
                        y: clamp(py, -0.98, 0.98),
                        hasManual: true,
                    });
                    continue;
                }

                const a = (i / Math.max(1, groups.length)) * Math.PI * 2;
                const r0 = clusterR * (0.48 + 0.48 * hashToUnitFloat(g.key + ":r"));
                pts.push({
                    group: g,
                    x: Math.cos(a) * r0,
                    y: Math.sin(a) * r0,
                    hasManual: false,
                });
            }

            const steps = 70;
            const padding = LAYOUT_NODE_R * 3.1;
            const pull = 0.008;

            for (let s = 0; s < steps; s++) {
                for (let i = 0; i < pts.length; i++) {
                    const a = pts[i];
                    if (a.hasManual) continue;

                    a.x -= a.x * pull;
                    a.y -= a.y * pull;

                    for (let j = 0; j < pts.length; j++) {
                        if (i === j) continue;
                        const b = pts[j];

                        const dx = a.x - b.x;
                        const dy = a.y - b.y;
                        const d = Math.sqrt(dx * dx + dy * dy) || 0.0001;
                        const minD = LAYOUT_NODE_R * 2 + padding;

                        if (d < minD) {
                            const push = (minD - d) * 0.42;
                            const ux = dx / d;
                            const uy = dy / d;

                            const wA = b.hasManual ? 1.0 : 0.5;
                            const wB = b.hasManual ? 0.0 : 0.5;

                            a.x += ux * push * wA;
                            a.y += uy * push * wA;

                            b.x -= ux * push * wB;
                            b.y -= uy * push * wB;
                        }
                    }
                }
            }

            const labelDist = LAYOUT_NODE_R * 3.1;
            const layouts: NodeLayout[] = pts.map((p) => {
                const ang = Math.atan2(p.y, p.x);
                const preferRight = Math.cos(ang) >= 0;
                return {
                    group: p.group,
                    ncx: p.x,
                    ncy: p.y,
                    nlx: p.x + (preferRight ? labelDist : -labelDist),
                    nly: p.y,
                    lAnchor: preferRight ? "start" : "end",
                };
            });

            const groupByBaseNodeId = new Map<string, NodeGroup>();
            for (const g of groups) groupByBaseNodeId.set(String(g.baseNodeId), g);

            const byKey = new Map<string, NodeLayout>();
            for (const l of layouts) byKey.set(l.group.key, l);

            const outLinks: Array<{ a: NodeLayout; b: NodeLayout }> = [];
            for (const l of layouts) {
                const aBaseId = String(l.group.baseNodeId);
                const edges = edgesById.get(aBaseId) ?? [];
                for (const toId of edges) {
                    const toGroup = groupByBaseNodeId.get(String(toId));
                    if (!toGroup) continue;
                    const b = byKey.get(toGroup.key);
                    if (!b) continue;
                    outLinks.push({ a: l, b });
                }
            }

            const seen = new Set<string>();
            const uniq: Array<{ a: NodeLayout; b: NodeLayout }> = [];
            for (const e of outLinks) {
                const k1 = `${e.a.group.key}=>${e.b.group.key}`;
                const k2 = `${e.b.group.key}=>${e.a.group.key}`;
                if (seen.has(k1) || seen.has(k2)) continue;
                seen.add(k1);
                uniq.push(e);
            }

            out.set(planetId, { layouts, links: uniq });
        }

        return out;
    }, [groupedByPlanet, edgesById, nodesById]);

    const zoomedPlanetLayers = useMemo(() => {
        if (reveal <= 0.01) {
            return [] as Array<{
                planet: StarChartPlanet;
                cx: number;
                cy: number;
                baseR: number;
                diskR: number;
                grownR: number;
                clipId: string;
                layouts: NodeLayout[];
                links: Array<{ a: NodeLayout; b: NodeLayout }>;
            }>;
        }

        const out: Array<{
            planet: StarChartPlanet;
            cx: number;
            cy: number;
            baseR: number;
            diskR: number;
            grownR: number;
            clipId: string;
            layouts: NodeLayout[];
            links: Array<{ a: NodeLayout; b: NodeLayout }>;
        }> = [];

        for (const pl of overviewPlanets) {
            const pid = pl.planet.id as PlanetId;
            if (pl.planet.selectable === false) continue;
            const diskR = expandedRadiusByPlanetId.get(pid) ?? 18;
            const grownR = lerp(pl.r, diskR, reveal);
            const clipBase = String(pid).replace(/[^a-z0-9_:-]/gi, "_");
            const clipId = `clip_${clipBase}`;
            const { layouts, links } = planetNodeLayouts.get(String(pid)) ?? { layouts: [], links: [] };

            out.push({
                planet: pl.planet,
                cx: pl.x,
                cy: pl.y,
                baseR: pl.r,
                diskR,
                grownR,
                clipId,
                layouts,
                links
            });
        }

        return out;
    }, [overviewPlanets, planetNodeLayouts, expandedRadiusByPlanetId, reveal]);

    const canInteractPlanetNodes = reveal > 0.18;

    function getTargetZoomDiskRadius(pid: PlanetId): number {
        const planet = planetsById.get(pid);
        if (tauVisuals && planet && isInTauMap(planet)) {
            return pid === "region:tau_natahgasa" ? 6.2 : 6.4;
        }
        const baseDesired = 8.5;
        const idx = overviewPlanets.findIndex((x) => x.planet.id === pid);
        if (idx < 0) return baseDesired;
        const a = overviewPlanets[idx];
        let minDist = Infinity;
        for (let j = 0; j < overviewPlanets.length; j++) {
            if (j === idx) continue;
            const b = overviewPlanets[j];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (d < minDist) minDist = d;
        }
        const neighborCap = Number.isFinite(minDist) ? Math.max(a.r, minDist / 2 - 4.0) : baseDesired;
        return Math.min(baseDesired, neighborCap);
    }

    function zoomIntoPlanet(pid: PlanetId) {
        const c = planetCenterById.get(pid);
        if (!c) return;

        // Fit 2.65 * diskR vertically, centered slightly upward (0.08 * diskR) so
        // the planet title always has comfortable headroom below the top HUD.
        const diskR = getTargetZoomDiskRadius(pid);
        const zoomH = 2.65 * diskR;
        const zoomW = zoomH;
        const centerY = c.y - 0.08 * diskR;
        animateToVb(clampViewBox({
            x: c.x - zoomW / 2,
            y: centerY - zoomH / 2,
            w: zoomW,
            h: zoomH,
        }));
    }

    function backToSystem() {
        cancelZoomAnim();
        setSelectedGroupKey(null);
        setSelectedTab(DEFAULT_NODE_GROUP_TAB);
        setSelectedPlanetId(null);
        animateToVb(overviewVbRef.current);
    }

    function onClickPlanet(pid: PlanetId) {
        if (suppressClickRef.current) return;
        if (planetsById.get(pid)?.selectable === false) return;

        setSelectedPlanetId(pid);
        setSelectedGroupKey(null);
        setSelectedTab(DEFAULT_NODE_GROUP_TAB);
        zoomIntoPlanet(pid);
    }

    function onClickGroup(pid: PlanetId, g: NodeGroup) {
        if (suppressClickRef.current) return;

        setSelectedPlanetId(pid);
        if (selectedGroupKey === g.key) {
            setSelectedGroupKey(null);
            setSelectedTab(DEFAULT_NODE_GROUP_TAB);
            return;
        }
        setSelectedGroupKey(g.key);
        setSelectedTab(DEFAULT_NODE_GROUP_TAB);
    }

    function onMapBackgroundClick() {
        if (suppressClickRef.current) return;

        setSelectedGroupKey(null);
        setSelectedTab(DEFAULT_NODE_GROUP_TAB);
    }

    // Global orbit rings (world-space radii from MAP_CENTER).
    // Five evenly-spaced rings from inner planets out to the edge — matches
    // the faint concentric circles visible in the in-game star chart.
    const orbitRings = useMemo(() => {
        const base = [8, 16, 24, 32, 40]; // × 5.0 = 40, 80, 120, 160, 200 world units
        return base.map((r) => r * MAP_POS_SCALE);
    }, []);

    // Radial sector spokes emanating from MAP_CENTER — the faint "pie-slice"
    // lines visible in the in-game star chart (12 spokes = every 30°).
    const sectorSpokes = useMemo(() => {
        const spokeLen = 200; // world units — long enough to reach map edges
        return Array.from({ length: 12 }, (_, i) => {
            const angle = (i * Math.PI * 2) / 12;
            return {
                x2: MAP_CENTER.x + Math.cos(angle) * spokeLen,
                y2: MAP_CENTER.y + Math.sin(angle) * spokeLen
            };
        });
    }, []);

    const overviewLayerOpacity = useMemo(() => clamp(1 - reveal * 1.15, 0, 1), [reveal]);
    const isFocusMode = selectedPlanetId !== null && reveal > 0.35;
    const focusFade = selectedPlanetId !== null ? smoothstep01((reveal - 0.20) / 0.15) : 0;
    const unfocusedOpacity = lerp(1, 0.08, focusFade);

    const overviewPlanetLabelScreens = useMemo(() => {
        if (canInteractPlanetNodes) return [];
        void boundsTick;
        const out: Array<{ id: string; x: number; y: number; text: string; opacity: number }> = [];
        const padPx = 10;

        for (const pl of overviewPlanets) {
            const topPx = projectWorldToOverlayPx({ x: pl.x, y: pl.y - pl.r }, vb, svgSize);
            if (!topPx) continue;
            out.push({
                id: pl.planet.id,
                x: topPx.x,
                y: topPx.y - padPx,
                text: pl.planet.name,
                opacity: 0.95 * overviewLayerOpacity,
            });
        }

        return out;
    }, [overviewPlanets, canInteractPlanetNodes, boundsTick, overviewLayerOpacity, vb, svgSize]);

    const isCompactPlanetMap = (svgSize?.w ?? Number.POSITIVE_INFINITY) < 520;

    const zoomedPlanetLabelScreens = useMemo(() => {
        if (!canInteractPlanetNodes) return [];
        void boundsTick;
        const out: Array<{ id: string; x: number; y: number; text: string; opacity: number }> = [];
        const padPx = 12;

        for (const zl of zoomedPlanetLayers) {
            const topPx = projectWorldToOverlayPx({ x: zl.cx, y: zl.cy - zl.grownR }, vb, svgSize);
            if (!topPx) continue;
            const isSelected = zl.planet.id === selectedPlanetId;
            const opacity = selectedPlanetId !== null
                ? (isSelected ? 1 : unfocusedOpacity)
                : reveal;
            out.push({
                id: zl.planet.id,
                x: topPx.x,
                y: topPx.y - padPx,
                text: zl.planet.name,
                opacity,
            });
        }

        return out;
    }, [zoomedPlanetLayers, canInteractPlanetNodes, reveal, selectedPlanetId, unfocusedOpacity, boundsTick, vb, svgSize]);

    const nodeLabelScreens = useMemo(() => {
        if (!canInteractPlanetNodes || !svgSize) return [];
        void boundsTick;

        const out: Array<{
            key: string;
            planetId: string;
            nodeKey: string;
            x: number;
            y: number;
            text: string;
            placement: LabelPlacement;
            box: ScreenBox;
        }> = [];

        const scalePx = Math.min(svgSize.w / vb.w, svgSize.h / vb.h);
        const iconR = clamp(nodeDotR * scalePx * 1.45, 8, 18);
        const gap = iconR + 6;
        const titleByPlanetId = new Map(zoomedPlanetLabelScreens.map((t) => [t.id, t]));

        const visibleLayers = isFocusMode
            ? zoomedPlanetLayers.filter((zl) => zl.planet.id === selectedPlanetId)
            : zoomedPlanetLayers;

        for (const zl of visibleLayers) {
            if (zl.planet.id === "region:tau_natahgasa" || zl.planet.selectable === false) continue;
            const nodeScreens: Array<{
                nd: NodeLayout;
                px: { x: number; y: number };
                iconBox: ScreenBox;
            }> = [];

            for (const nd of zl.layouts) {
                const px = projectWorldToOverlayPx(
                    { x: zl.cx + nd.ncx * zl.grownR, y: zl.cy + nd.ncy * zl.grownR },
                    vb,
                    svgSize,
                );
                if (!px) continue;
                nodeScreens.push({
                    nd,
                    px,
                    iconBox: {
                        left: px.x - iconR,
                        top: px.y - iconR,
                        right: px.x + iconR,
                        bottom: px.y + iconR,
                    },
                });
            }

            // Deterministic top-to-bottom, left-to-right placement order.
            nodeScreens.sort((a, b) => (a.px.y - b.px.y) || (a.px.x - b.px.x) || a.nd.group.key.localeCompare(b.nd.group.key));

            const iconBoxes = nodeScreens.map((n) => n.iconBox);
            const placedBoxes: ScreenBox[] = [];
            const titleLabel = titleByPlanetId.get(zl.planet.id);
            const titleBox: ScreenBox | null = titleLabel
                ? (() => {
                    const halfW = (titleLabel.text.length * 11 + 16) / 2;
                    return {
                        left: titleLabel.x - halfW,
                        top: titleLabel.y - 10,
                        right: titleLabel.x + halfW,
                        bottom: titleLabel.y + 10,
                    };
                })()
                : null;

            const minBoundX = 8;
            const maxBoundX = Math.max(minBoundX + 40, svgSize.w - 8);
            const minBoundY = 58;
            const maxBoundY = Math.max(minBoundY + 40, svgSize.h - 10);

            for (const item of nodeScreens) {
                const { nd, px } = item;
                const text = nd.group.displayName;
                const { w, h } = estimateNodeLabelSize(text);
                const preferRight = nd.ncx >= -0.05;

                type Candidate = {
                    x: number;
                    y: number;
                    placement: LabelPlacement;
                    box: ScreenBox;
                    bias: number;
                };

                const makeCandidate = (placement: LabelPlacement, dx: number, dy: number, bias: number): Candidate => {
                    switch (placement) {
                        case "right": {
                            const x = px.x + gap + dx;
                            const y = px.y + dy;
                            return {
                                x,
                                y,
                                placement,
                                box: { left: x, top: y - h / 2, right: x + w, bottom: y + h / 2 },
                                bias,
                            };
                        }
                        case "left": {
                            const x = px.x - gap + dx;
                            const y = px.y + dy;
                            return {
                                x,
                                y,
                                placement,
                                box: { left: x - w, top: y - h / 2, right: x, bottom: y + h / 2 },
                                bias,
                            };
                        }
                        case "above": {
                            const x = px.x + dx;
                            const y = px.y - gap + dy;
                            return {
                                x,
                                y,
                                placement,
                                box: { left: x - w / 2, top: y - h, right: x + w / 2, bottom: y },
                                bias,
                            };
                        }
                        case "below": {
                            const x = px.x + dx;
                            const y = px.y + gap + dy;
                            return {
                                x,
                                y,
                                placement,
                                box: { left: x - w / 2, top: y, right: x + w / 2, bottom: y + h },
                                bias,
                            };
                        }
                    }
                };

                const candidates: Candidate[] = [];
                if (preferRight) {
                    candidates.push(makeCandidate("right", 0, 0, 0));
                    candidates.push(makeCandidate("left", 0, 0, 0.6));
                } else {
                    candidates.push(makeCandidate("left", 0, 0, 0));
                    candidates.push(makeCandidate("right", 0, 0, 0.6));
                }
                candidates.push(makeCandidate("above", 0, 0, 1.2));
                candidates.push(makeCandidate("below", 0, 0, 1.4));

                for (const dy of [-14, 14, -26, 26, -38, 38, -52, 52]) {
                    const dyPenalty = 4 + Math.abs(dy) * 0.15;
                    if (preferRight) {
                        candidates.push(makeCandidate("right", 0, dy, dyPenalty));
                        candidates.push(makeCandidate("left", 0, dy, dyPenalty + 0.5));
                    } else {
                        candidates.push(makeCandidate("left", 0, dy, dyPenalty));
                        candidates.push(makeCandidate("right", 0, dy, dyPenalty + 0.5));
                    }
                }
                for (const dx of [-28, 28, -56, 56]) {
                    const dxPenalty = 6 + Math.abs(dx) * 0.12;
                    candidates.push(makeCandidate("above", dx, 0, dxPenalty));
                    candidates.push(makeCandidate("below", dx, 0, dxPenalty + 0.5));
                }

                let best = candidates[0];
                let bestScore = Infinity;

                for (const cand of candidates) {
                    let score = cand.bias;

                    for (const ib of iconBoxes) {
                        const ov = boxOverlapArea(cand.box, ib, 3);
                        if (ov > 0) score += 10_000 + ov * 10;
                    }
                    for (const pb of placedBoxes) {
                        const ov = boxOverlapArea(cand.box, pb, 4);
                        if (ov > 0) score += 10_000 + ov * 10;
                    }
                    if (titleBox) {
                        const ov = boxOverlapArea(cand.box, titleBox, 6);
                        if (ov > 0) score += 10_000 + ov * 10;
                    }
                    if (cand.box.left < minBoundX) score += 2_000 + (minBoundX - cand.box.left) * 20;
                    if (cand.box.right > maxBoundX) score += 2_000 + (cand.box.right - maxBoundX) * 20;
                    if (cand.box.top < minBoundY) score += 2_000 + (minBoundY - cand.box.top) * 20;
                    if (cand.box.bottom > maxBoundY) score += 2_000 + (cand.box.bottom - maxBoundY) * 20;

                    if (score < bestScore) {
                        bestScore = score;
                        best = cand;
                        if (score < 1.0) break;
                    }
                }

                placedBoxes.push(best.box);
                out.push({
                    key: `${zl.planet.id}::${nd.group.key}`,
                    planetId: String(zl.planet.id),
                    nodeKey: nd.group.key,
                    x: best.x,
                    y: best.y,
                    text,
                    placement: best.placement,
                    box: best.box,
                });
            }
        }

        return out;
    }, [zoomedPlanetLayers, zoomedPlanetLabelScreens, canInteractPlanetNodes, isFocusMode, selectedPlanetId, boundsTick, vb, svgSize, nodeDotR]);

    // Region resources are merged into Drops (base tab) for the selected planet.
    const regionResources = useMemo(() => {
        if (!selectedPlanetId || !selectedPlanetName) return [];
        return getRegionResourcesForPlanet(selectedPlanetId, selectedPlanetName);
    }, [selectedPlanetId, selectedPlanetName]);

    const missionRewardNameKeys = useMemo(() => {
        const keys = new Set<string>();
        const missionRewardsTab = tabsForPanel.find((tab) => tab.kind === "mission_rewards") ?? null;
        const missionRewardSources = new Set<string>();

        if (missionRewardsTab) {
            for (const item of missionRewardsTab.items) {
                keys.add(itemNameKey(item.name));
            }
            for (const sid of missionRewardsTab.dropSources) {
                missionRewardSources.add(sid);
            }
        }

        if (selectedGroupBaseNodeId) {
            for (const sid of getDropSourcesForStarChartNode(selectedGroupBaseNodeId)) {
                if (/^data:missionreward\//.test(sid)) missionRewardSources.add(sid);
            }
        }

        const rotSources = [...missionRewardSources].filter((s) => /\/rotation[abc]$/.test(s));
        for (const sid of rotSources) {
            const entries = dropMetaLookup[sid];
            if (!entries) continue;
            for (const [normKey, meta] of Object.entries(entries)) {
                const normDisplay = normItemKey(meta.displayName);
                if (normDisplay !== normKey) continue;
                keys.add(itemNameKey(stripQtyPrefix(meta.displayName)));
            }
        }

        return keys;
    }, [tabsForPanel, dropMetaLookup, selectedGroupBaseNodeId]);

    const regionResourceRows = useMemo<ItemRow[]>(() => (
        regionResources.map((r) => ({
            catalogId: `region_resource:${String(selectedPlanetId)}:${r.name}`,
            name: r.name,
        }))
    ), [regionResources, selectedPlanetId]);

    const mergedAllItems = useMemo<ItemRow[]>(() => {
        const combined: ItemRow[] = [...regionResourceRows];
        for (const tab of tabsForPanel) {
            combined.push(...disambiguateItemRows(tab.items));
        }
        return dedupeItemsByName(combined);
    }, [regionResourceRows, tabsForPanel]);

    const mergedItemsByTabKind = useMemo(() => {
        const map = new Map<NodeGroupKind, ItemRow[]>();
        for (const tab of tabsForPanel) {
            if (tab.kind === "all") {
                map.set(tab.kind, mergedAllItems);
                continue;
            }
            if (tab.kind === "base") {
                const merged = dedupeItemsByName([...regionResourceRows, ...disambiguateItemRows(tab.items)])
                    .filter((item) => !missionRewardNameKeys.has(itemNameKey(item.name)));
                map.set(tab.kind, merged);
                continue;
            }
            map.set(tab.kind, dedupeItemsByName(disambiguateItemRows(tab.items)));
        }
        return map;
    }, [tabsForPanel, mergedAllItems, regionResourceRows, missionRewardNameKeys]);

    const mergedActiveItems = useMemo(() => {
        if (!activeTab) return [];
        return mergedItemsByTabKind.get(activeTab.kind) ?? dedupeItemsByName(disambiguateItemRows(activeTab.items));
    }, [activeTab, mergedItemsByTabKind]);

    const filteredActiveItems = useMemo(() => {
        const q = itemFilter.trim().toLowerCase();
        if (!activeTab) return [];
        if (!q) return mergedActiveItems;

        return mergedActiveItems.filter((it) => it.name.toLowerCase().includes(q) || it.catalogId.toLowerCase().includes(q));
    }, [activeTab, itemFilter, mergedActiveItems]);

    const wantedGoalsBySource = useMemo(() => {
        const map = new Map<string, Array<{ key: string; name: string; type: "mod" | "arcane"; remaining: number }>>();

        for (const goal of goals ?? []) {
            if (!goal || goal.isActive === false) continue;
            const goalKind = getGoalCatalogKind(goal);
            if (goalKind === "item") continue;

            const qty = Math.max(1, Number(goal.qty ?? 1) || 1);
            const have = getOwnedCountForGoal(goal, inventory);
            const remaining = Math.max(0, qty - have);
            if (remaining <= 0) continue;

            const cid = String(goal.catalogId);
            const name = FULL_CATALOG.recordsById[cid as CatalogId]?.displayName ?? cid;
            for (const sourceId of getAcquisitionByCatalogId(cid as CatalogId)?.sources ?? []) {
                const key = String(sourceId);
                const rows = map.get(key) ?? [];
                rows.push({ key: cid, name, type: goalKind, remaining });
                map.set(key, rows);
            }
        }

        for (const [sourceId, rows] of map.entries()) {
            const deduped = new Map<string, { key: string; name: string; type: "mod" | "arcane"; remaining: number }>();
            for (const row of rows) deduped.set(row.key, row);
            map.set(
                sourceId,
                Array.from(deduped.values()).sort((a, b) => {
                    if (a.type !== b.type) return a.type.localeCompare(b.type);
                    if (a.remaining !== b.remaining) return b.remaining - a.remaining;
                    return a.name.localeCompare(b.name);
                }),
            );
        }

        return map;
    }, [goals, inventory]);

    const wantedActiveItems = useMemo(() => {
        if (!activeTab) return [];
        const seen = new Map<string, { key: string; name: string; type: "mod" | "arcane"; remaining: number }>();
        for (const sourceId of activeTab.dropSources ?? []) {
            for (const row of wantedGoalsBySource.get(String(sourceId)) ?? []) {
                seen.set(row.key, row);
            }
        }
        return Array.from(seen.values()).sort((a, b) => {
            if (a.type !== b.type) return a.type.localeCompare(b.type);
            if (a.remaining !== b.remaining) return b.remaining - a.remaining;
            return a.name.localeCompare(b.name);
        });
    }, [activeTab, wantedGoalsBySource]);

    const catalogNameMap = useMemo(() => {
        const m = new Map<string, string>();
        for (const it of mergedAllItems) {
            m.set(it.name.toLowerCase().trim(), it.catalogId);
        }
        return m;
    }, [mergedAllItems]);

    const currencySourceIdsByTab = useMemo(() => {
        const map = new Map<NodeGroupKind, string[]>();
        const extraNodeId = tabsForPanel.find((tab) => tab.kind === "extra")?.nodeId ?? null;
        const cachesNodeId = tabsForPanel.find((tab) => tab.kind === "caches")?.nodeId ?? null;
        for (const tab of tabsForPanel) {
            if (!["all", "base", "mission_rewards", "caches"].includes(tab.kind)) {
                map.set(tab.kind, []);
                continue;
            }
            const nodeId = tab.kind === "caches"
                ? tab.nodeId
                : steelPathMode
                    ? extraNodeId
                    : tab.nodeId;
            const ids = [currencySourceForStarChartNode(nodeId)];
            if (tab.kind === "all" && !steelPathMode) {
                ids.push(currencySourceForStarChartNode(cachesNodeId));
            }
            map.set(tab.kind, [...new Set(ids.filter((id): id is string => Boolean(id)))]);
        }
        return map;
    }, [tabsForPanel, steelPathMode]);

    const allCurrencySourceIds = useMemo(() => {
        const ids = new Set<string>();
        for (const list of currencySourceIdsByTab.values()) {
            for (const id of list) ids.add(id);
        }
        return Array.from(ids).sort();
    }, [currencySourceIdsByTab]);

    const currencySourceKey = JSON.stringify(allCurrencySourceIds);
    const [currencyState, setCurrencyState] = useState<{
        sourceKey: string;
        rewardsBySource: Record<string, CurrencyReward[]>;
        error?: boolean;
    } | null>(null);

    useEffect(() => {
        const sourceIds: string[] = JSON.parse(currencySourceKey);
        if (!sourceIds.length) return;
        let cancelled = false;
        Promise.all(sourceIds.map(async (sid) => [sid, await getCurrencyRewardsForSource(sid)] as const))
            .then((entries) => {
                if (!cancelled) {
                    setCurrencyState({
                        sourceKey: currencySourceKey,
                        rewardsBySource: Object.fromEntries(entries),
                    });
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setCurrencyState({
                        sourceKey: currencySourceKey,
                        rewardsBySource: {},
                        error: true,
                    });
                }
            });
        return () => { cancelled = true; };
    }, [currencySourceKey]);

    const currencyRewardsByTab = useMemo(() => {
        const map = new Map<NodeGroupKind, CurrencyReward[]>();
        const rewardsBySource = currencyState?.sourceKey === currencySourceKey ? currencyState.rewardsBySource : {};
        for (const [kind, sourceIds] of currencySourceIdsByTab.entries()) {
            map.set(kind, sourceIds.flatMap((sid) => rewardsBySource[sid] ?? []));
        }
        return map;
    }, [currencyState, currencySourceKey, currencySourceIdsByTab]);

    const currencyRewards = useMemo(
        () => (activeTab ? (currencyRewardsByTab.get(activeTab.kind) ?? []) : []),
        [activeTab, currencyRewardsByTab],
    );

    const rotationItemsByTab = useMemo(() => {
        const map = new Map<NodeGroupKind, RotationItem[]>();

        for (const tab of tabsForPanel) {
            const rotSources = tab.dropSources.filter((s) => /\/rotation[abc]$/.test(s));
            if (rotSources.length === 0) {
                map.set(tab.kind, []);
                continue;
            }

            const tabCurrencyRewards = currencyRewardsByTab.get(tab.kind) ?? [];
            const tabIndexWagers = tabCurrencyRewards.some((reward) => Boolean(reward.indexWager));
            const tabCurrencyLabels = new Set(tabCurrencyRewards.map((reward) =>
                JSON.stringify([reward.sourceLabel.toLowerCase(), reward.indexWager ? "" : (reward.context.rotation ?? "")]),
            ));

            const items: RotationItem[] = [];
            for (const sid of rotSources) {
                const entries = dropMetaLookup[sid];
                if (!entries) continue;
                for (const [normKey, meta] of Object.entries(entries)) {
                    const normDisplay = normItemKey(meta.displayName);
                    if (normDisplay !== normKey) continue;

                    if (tabIndexWagers && /^Return:/i.test(meta.displayName)) continue;
                    if (
                        tabCurrencyLabels.has(JSON.stringify([meta.displayName.toLowerCase(), meta.rotation ?? ""]))
                        || tabCurrencyLabels.has(JSON.stringify([meta.displayName.toLowerCase(), ""]))
                    ) continue;

                    const baseName = stripQtyPrefix(meta.displayName);
                    const catalogId = findCatalogIdForRewardName(baseName, catalogNameMap);
                    const displayName = resolveObtainableItemDisplayName(catalogId, meta.displayName);
                    items.push({
                        key: `${sid}:${normKey}`,
                        displayName,
                        baseName,
                        catalogId,
                        meta,
                    });
                }
            }

            items.sort((a, b) => {
                const rd = (ROTATION_SORT_ORDER[a.meta.rotation] ?? 3) - (ROTATION_SORT_ORDER[b.meta.rotation] ?? 3);
                if (rd !== 0) return rd;
                return b.meta.chance - a.meta.chance || a.displayName.localeCompare(b.displayName);
            });
            map.set(tab.kind, items);
        }

        return map;
    }, [tabsForPanel, dropMetaLookup, catalogNameMap, currencyRewardsByTab]);

    const rotationItems = useMemo(
        () => (activeTab ? (rotationItemsByTab.get(activeTab.kind) ?? []) : []),
        [activeTab, rotationItemsByTab],
    );

    const visibleCurrencyRewards = useMemo(() => {
        const q = itemFilter.trim().toLowerCase();
        const filtered = currencyRewards.filter((reward) =>
            (reward.indexWager ? !rotationFilter : !rotationFilter || reward.context.rotation === rotationFilter)
            && (!q || reward.sourceLabel.toLowerCase().includes(q) || currencyRewardDisplayName(reward).toLowerCase().includes(q)),
        );
        return combineAndSortCurrencyRewards(filtered);
    }, [currencyRewards, rotationFilter, itemFilter]);

    const filteredRotationItems = useMemo(() => {
        const q = itemFilter.trim().toLowerCase();
        let items = rotationFilter ? rotationItems.filter((it) => it.meta.rotation === rotationFilter) : rotationItems;
        if (q) items = items.filter((it) => it.displayName.toLowerCase().includes(q));
        return items;
    }, [rotationItems, rotationFilter, itemFilter]);

    const useRotationView = rotationItems.length > 0;

    const tabVisibleCounts = useMemo(() => {
        const counts = new Map<NodeGroupKind, number>();

        for (const tab of tabsForPanel) {
            const tabRotationItems = rotationItemsByTab.get(tab.kind) ?? [];
            if (tabRotationItems.length > 0) {
                counts.set(tab.kind, tabRotationItems.length);
                continue;
            }
            counts.set(tab.kind, (mergedItemsByTabKind.get(tab.kind) ?? []).length);
        }

        return counts;
    }, [tabsForPanel, rotationItemsByTab, mergedItemsByTabKind]);

    return (
        <div
            data-starchart-canvas-root=""
            className={["relative w-full", isInModal ? "h-full" : "h-[calc(100dvh-215px)] min-h-[540px]"].join(" ")}
        >
            {showDropsPanel && (
                <div className="fixed inset-x-0 bottom-0 z-40 flex max-h-[calc(100dvh-4rem)] flex-col pointer-events-none lg:absolute lg:top-4 lg:bottom-4 lg:left-auto lg:right-4 lg:w-[520px] lg:max-w-[42vw] lg:max-h-none">
                    <div className="pointer-events-auto flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-t-3xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-inspector)] shadow-[var(--wf-shadow-overlay)] backdrop-blur-sm lg:h-full lg:rounded-2xl">
                        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                        {selectedGroupKey
                                            ? selectedGroupDisplayName
                                                ? `Node · ${selectedGroupDisplayName}`
                                                : "Node Drops / Rewards"
                                            : selectedPlanetName
                                               ? `Drops · ${selectedPlanetName}`
                                                : "Drops"}
                                    </div>
                                    <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">Click the selected node again to unselect.</div>
                                </div>

                                <div className="flex items-center gap-2 flex-shrink-0">
                                    <button
                                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                                        onClick={() => {
                                            setSelectedGroupKey(null);
                                            setSelectedTab(DEFAULT_NODE_GROUP_TAB);
                                            setSelectedPlanetId(null);
                                        }}
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>

                            {/* Mission metadata — Tau levels include Steel Path's +100 range. */}
                            {selectedMissionNode && (selectedMissionNode.missionType || selectedMissionNode.faction || selectedMissionNode.targetLabel || selectedMissionNode.minEnemyLevel !== undefined) && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {selectedMissionNode.faction && (
                                        <span className="text-[11px] px-2 py-0.5 rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)]">
                                            {selectedMissionNode.faction}
                                        </span>
                                    )}
                                    {selectedMissionNode.missionType && (
                                        <span className="text-[11px] px-2 py-0.5 rounded-full border border-blue-800/60 bg-blue-950/30 text-blue-300">
                                            {selectedMissionNode.missionType}
                                        </span>
                                    )}
                                    {selectedMissionNode.minEnemyLevel !== undefined && selectedMissionNode.maxEnemyLevel !== undefined && (
                                        <span className="text-[11px] px-2 py-0.5 rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text)]">
                                            {selectedMissionNode.minEnemyLevel + (steelPathMode ? 100 : 0)}–{selectedMissionNode.maxEnemyLevel + (steelPathMode ? 100 : 0)}
                                        </span>
                                    )}
                                    {steelPathMode && selectedMissionNode.minEnemyLevel !== undefined && (
                                        <span className="text-[11px] px-2 py-0.5 rounded-full border border-amber-800/60 bg-amber-950/30 text-amber-300">
                                            Steel Path
                                        </span>
                                    )}
                                    {selectedMissionNode.targetLabel && (
                                        <span className="text-[11px] px-2 py-0.5 rounded-full border border-rose-800/60 bg-rose-950/30 text-rose-300">
                                            Target: {selectedMissionNode.targetLabel}
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* 6.5 Junction Inspector */}
                            {junctionNode && junctionNode.nodeType === "junction" && (() => {
                                const junctionTag = junctionNode.junctionTag ?? null;
                                const junctionMeta = getExportRegionJunctionMeta(junctionTag);
                                const isJunctionCompleted = Boolean(effectiveNodeCompletedMap[junctionNode.id]);
                                const observedChallenges = accountObservations?.challenges ?? [];
                                const isTaskDone = (task: { challengeId: string; label: string }): boolean => {
                                    if (isJunctionCompleted) return true;
                                    const matchedChallenge = observedChallenges.some((c) => {
                                        const idMatch =
                                            c.name === task.challengeId
                                            || c.name.endsWith(`/${task.challengeId}`)
                                            || (c.id ? c.id.endsWith(`/${task.challengeId}`) : false);
                                        if (!idMatch) return false;
                                        return c.completed === true || (c.progress !== undefined && c.progress > 0);
                                    });
                                    if (matchedChallenge) return true;

                                    const questMatch = /^Complete Quest:\s*(.+)$/i.exec(task.label);
                                    if (questMatch) {
                                        const qName = questMatch[1].trim().toLowerCase();
                                        const def = PREREQ_REGISTRY.find(
                                            (d) => (d.category === "Quests" || d.category === "SideQuests") && d.label.toLowerCase() === qName,
                                        );
                                        if (def && completedPrereqs[def.id] === true) return true;
                                    }

                                    const lowerLabel = task.label.toLowerCase();
                                    for (const cond of junctionPrereqDef?.conditions ?? []) {
                                        if (cond.type === "node_complete" && effectiveNodeCompletedMap[cond.nodeId] === true) {
                                            const condNodeName = nodesById.get(cond.nodeId)?.name.toLowerCase();
                                            if (condNodeName && lowerLabel.includes(condNodeName)) return true;
                                        }
                                    }
                                    return false;
                                };

                                return (
                                    <div className="mt-3 rounded-xl border border-cyan-900/50 bg-cyan-950/20 p-3 space-y-3">
                                        <div className="text-xs font-semibold uppercase tracking-wide text-cyan-300">Junction</div>

                                        {junctionNode.unlocksPlanetId && (
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)] mb-1">Connection</div>
                                                <div className="text-sm text-[color:var(--wf-text-strong)] font-semibold">
                                                    {planetsById.get(junctionNode.planetId)?.name ?? junctionMeta?.planetName ?? junctionNode.planetId}
                                                    <span className="mx-1.5 text-cyan-300" aria-hidden="true">→</span>
                                                    {planetsById.get(junctionNode.unlocksPlanetId)?.name ?? junctionNode.unlocksPlanetId}
                                                </div>
                                                {junctionMeta && junctionMeta.nextNodeNames.length > 0 && (
                                                    <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                                        Opens: <span className="text-[color:var(--wf-text)]">{junctionMeta.nextNodeNames.join(", ")}</span>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {junctionMeta && junctionMeta.tasks.length > 0 ? (
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)] mb-1">Junction Tasks</div>
                                                <ul className="space-y-1">
                                                    {junctionMeta.tasks.map((task) => {
                                                        const done = isTaskDone(task);
                                                        return (
                                                            <li key={task.challengeId} className="text-xs text-[color:var(--wf-text)] flex items-start gap-1.5">
                                                                <span className={done ? "text-emerald-400 font-bold" : "text-cyan-500"} aria-hidden="true">
                                                                    {done ? "✓" : "○"}
                                                                </span>
                                                                <span className={done ? "text-[color:var(--wf-text-muted)]" : ""}>{task.label}</span>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            </div>
                                        ) : junctionPrereqDef ? (
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)] mb-1">Requirements</div>
                                                {(junctionPrereqDef.prerequisites.length > 0
                                                    || (junctionPrereqDef.anyPrerequisites?.length ?? 0) > 0
                                                    || (junctionPrereqDef.conditions?.length ?? 0) > 0) && (
                                                    <ul className="space-y-1">
                                                        {junctionPrereqDef.prerequisites.map((pid) => (
                                                            <li key={pid} className="text-xs text-[color:var(--wf-text)] flex items-center gap-1">
                                                                <span className="text-cyan-500">—</span>
                                                                {prereqLabelIndex[pid] ?? pid}
                                                            </li>
                                                        ))}
                                                        {!!junctionPrereqDef.anyPrerequisites?.length && (
                                                            <li key="any" className="text-xs text-[color:var(--wf-text)] flex items-center gap-1">
                                                                <span className="text-cyan-500">—</span>
                                                                Either {junctionPrereqDef.anyPrerequisites.map((pid) => prereqLabelIndex[pid] ?? pid).join(" or ")}
                                                            </li>
                                                        )}
                                                        {(junctionPrereqDef.conditions ?? []).map((condition, index) => {
                                                            const label = condition.type === "node_complete"
                                                                ? `Complete ${STAR_CHART_DATA.nodes.find((node) => node.id === condition.nodeId)?.name ?? condition.nodeId}`
                                                                : describePrereqCondition(condition, (id) => prereqLabelIndex[id] ?? id);
                                                            return (
                                                                <li key={`condition-${index}`} className="text-xs text-[color:var(--wf-text)] flex items-center gap-1">
                                                                    <span className="text-cyan-500">—</span>
                                                                    {label}
                                                                </li>
                                                            );
                                                        })}
                                                    </ul>
                                                )}
                                                {/\b(?:award|reward|unlock)/i.test(junctionPrereqDef.description) ? (
                                                    <div className="mt-2 rounded-lg border border-cyan-900/40 bg-cyan-950/20 px-2 py-1.5">
                                                        <div className="text-[10px] uppercase tracking-wide text-cyan-300">Recorded completion outcome</div>
                                                        <div className="mt-0.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{junctionPrereqDef.description}</div>
                                                    </div>
                                                ) : (
                                                    <p className="mt-2 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{junctionPrereqDef.description}</p>
                                                )}
                                            </div>
                                        ) : null}

                                        {junctionMeta && (junctionMeta.credits > 0 || junctionMeta.masteryExp > 0 || junctionMeta.rewardItems.length > 0) && (
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)] mb-1">Completion Rewards</div>
                                                <ul className="space-y-1.5">
                                                    {junctionMeta.credits > 0 && (
                                                        <li className="text-xs text-[color:var(--wf-text)] flex items-center gap-2">
                                                            <CatalogThumb
                                                                catalogId="currency:credits"
                                                                name="Credits"
                                                                size="xs"
                                                            />
                                                            <span>{junctionMeta.credits.toLocaleString()} Credits</span>
                                                        </li>
                                                    )}
                                                    {junctionMeta.masteryExp > 0 && (
                                                        <li className="text-xs text-[color:var(--wf-text)] flex items-center gap-1.5">
                                                            <span className="text-cyan-300">•</span>
                                                            <span>{junctionMeta.masteryExp.toLocaleString()} Mastery XP</span>
                                                        </li>
                                                    )}
                                                    {junctionMeta.rewardItems.map((reward) => {
                                                        const isQuestReward = /^Quest:\s*/i.test(reward);
                                                        const rewardName = reward.replace(/^Quest:\s*/i, "");
                                                        return (
                                                            <li key={reward} className="text-xs text-[color:var(--wf-text)] flex items-center gap-2">
                                                                <CatalogThumb
                                                                    entityKind={isQuestReward ? "quest" : undefined}
                                                                    name={rewardName}
                                                                    size="xs"
                                                                />
                                                                <span>{reward}</span>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            </div>
                                        )}

                                        <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                            Completing this junction unlocks access to the next planet and its mission nodes.
                                        </div>
                                    </div>
                                );
                            })()}

                            {selectedBaseNode?.nodeType === "hub" && (() => {
                                const planetName = planetsById.get(selectedBaseNode.planetId)?.name ?? selectedBaseNode.planetId.replace(/^planet:|^region:/, "");
                                const incomingNames = STAR_CHART_DATA.nodes
                                    .filter((node) => node.planetId === selectedBaseNode.planetId && node.edges.includes(selectedBaseNode.id))
                                    .map((node) => node.name);
                                const outgoingNames = selectedBaseNode.edges
                                    .map((edge) => nodesById.get(edge)?.name ?? edge);
                                return (
                                    <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 space-y-1.5">
                                        <div className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)]">Relay / Hub</div>
                                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{planetName}</div>
                                        <div className="text-xs text-[color:var(--wf-text-muted)]">{describeHubRole(selectedBaseNode)}</div>
                                        {incomingNames.length > 0 && (
                                            <div className="text-xs text-[color:var(--wf-text-muted)]">
                                                From: <span className="text-[color:var(--wf-text)]">{incomingNames.join(", ")}</span>
                                            </div>
                                        )}
                                        {outgoingNames.length > 0 && (
                                            <div className="text-xs text-[color:var(--wf-text-muted)]">
                                                To: <span className="text-[color:var(--wf-text)]">{outgoingNames.join(", ")}</span>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* Node completion status */}
                            {selectedGroupBaseNodeId && (() => {
                                const isCompleted = Boolean(effectiveNodeCompletedMap[selectedGroupBaseNodeId]);
                                if (isCompleted) {
                                    return (
                                        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-emerald-800/50 bg-emerald-950/30 px-3 py-2">
                                            <div className="flex items-center gap-2 text-xs text-emerald-300 font-medium">
                                                <span className="text-emerald-400 text-sm">✓</span>
                                                {steelPathMode ? "Steel Path node completed" : "Node completed"}
                                            </div>
                                            <button
                                                className="text-[10px] text-emerald-600 hover:text-emerald-400 transition-colors"
                                                onClick={() => activeSetNodeCompleted(selectedGroupBaseNodeId, false)}
                                            >
                                                Unmark
                                            </button>
                                        </div>
                                    );
                                }

                                const selPlanet = selectedPlanetId ? planetsById.get(selectedPlanetId) : null;
                                const isTauSel = Boolean(selPlanet && tauVisuals && isInTauMap(selPlanet));
                                const planetUnlocked = !selectedPlanetId || isTauSel || unlockedPlanetIds.has(String(selectedPlanetId));
                                const topologyLocked = selectedPlanetId
                                    ? nodeLockStateByPlanet.get(String(selectedPlanetId))?.[String(selectedGroupBaseNodeId)] === true
                                    : false;
                                const isLocked = !planetUnlocked || topologyLocked;

                                let lockReasonText: string | null = null;
                                if (!planetUnlocked && selectedPlanetId) {
                                    const unlockingJunction = STAR_CHART_DATA.nodes.find(
                                        (n) => n.nodeType === "junction" && n.unlocksPlanetId === selectedPlanetId,
                                    );
                                    if (unlockingJunction) {
                                        const label = unlockingJunction.name.includes("→")
                                            ? `${selectedPlanetName ?? "target"} Junction`
                                            : unlockingJunction.name;
                                        lockReasonText = `Locked — complete the ${label} first`;
                                    } else if (selectedPlanetId === "planet:deimos") {
                                        lockReasonText = "Locked — complete War on Mars first";
                                    } else if (selectedPlanetId === "region:lua") {
                                        lockReasonText = "Locked — complete The Second Dream first";
                                    } else if (selectedPlanetId === "region:kuva_fortress") {
                                        lockReasonText = "Locked — complete The War Within first";
                                    } else {
                                        lockReasonText = `Locked — complete the ${selectedPlanetName ?? "preceding"} Junction first`;
                                    }
                                } else if (topologyLocked) {
                                    lockReasonText = "Locked — complete an adjacent node first";
                                }

                                return (
                                    <div className="mt-3 space-y-1.5">
                                        {isLocked && lockReasonText && (
                                            <div className="rounded-lg border border-amber-800/50 bg-amber-950/25 px-3 py-1.5 text-xs text-amber-200">
                                                {lockReasonText}
                                            </div>
                                        )}
                                        <label className="flex items-center gap-2 cursor-pointer text-xs text-[color:var(--wf-text)] select-none">
                                            <input
                                                type="checkbox"
                                                checked={false}
                                                onChange={(e) => activeSetNodeCompleted(selectedGroupBaseNodeId, e.target.checked)}
                                            />
                                            <span>{isLocked ? "Mark complete out of order" : "Mark node as completed"}</span>
                                        </label>
                                    </div>
                                );
                            })()}

                            {selectedGroupKey && (
                                <>
                                    {tabsForPanel.length > 0 && (
                                        <div className="mt-3 flex flex-wrap items-center gap-2">
                                            {tabsForPanel.map((t) => {
                                                const active = t.kind === selectedTab;
                                                const count = tabVisibleCounts.get(t.kind) ?? 0;

                                                return (
                                                    <button
                                                        key={`tab-${t.kind}`}
                                                        className={[
                                                            "rounded-full px-3 py-1 text-xs border",
                                                            active
                                                                ? "bg-[color:var(--wf-text-strong)] text-[color:var(--wf-bg-app)] border-[color:var(--wf-text-strong)]"
                                                                : "bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-strong)] border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                                        ].join(" ")}
                                                        onClick={() => setSelectedTab(t.kind)}
                                                    >
                                                        {t.label}
                                                        <span className="ml-2 text-[10px] opacity-70">({count})</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}

                                    <div className="mt-3 flex flex-wrap items-center gap-2">
                                        <input
                                            className="w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-muted)] focus:outline-none focus:ring-2 focus:ring-[color:var(--wf-accent-border)]"
                                            placeholder="Filter items by name or id…"
                                            value={itemFilter}
                                            onChange={(e) => setItemFilter(e.target.value)}
                                        />

                                        {/* Rotation sub-filter — shown when drop table rotation data is available */}
                                        {useRotationView && (
                                            <div className="flex rounded-lg border border-[color:var(--wf-border-strong)] overflow-hidden text-xs font-semibold w-full">
                                                {([null, "A", "B", "C"] as const).map((r) => {
                                                    const label = r === null ? "All" : `Rotation ${r}`;
                                                    const count = r === null ? rotationItems.length : rotationItems.filter((it) => it.meta.rotation === r).length;
                                                    const active = rotationFilter === r;
                                                    return (
                                                        <button
                                                            key={label}
                                                            className={[
                                                                "flex-1 px-2 py-1.5 transition-colors border-r border-[color:var(--wf-border-strong)] last:border-r-0",
                                                                active ? "bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text-strong)]" : "bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-surface-soft)]",
                                                                count === 0 ? "opacity-40 cursor-default" : ""
                                                            ].join(" ")}
                                                            onClick={() => setRotationFilter(r)}
                                                            disabled={count === 0}
                                                        >
                                                            {label} <span className="opacity-60">({count})</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        <div className="flex w-full items-center justify-between">
                                            <button className="text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]" onClick={() => setShowDebugSources((v) => !v)}>
                                                {showDebugSources ? "Hide drop tables" : "Show drop tables"}
                                            </button>
                                            {activeTab && (
                                                <div className="text-xs text-[color:var(--wf-text-muted)]">
                                                    {useRotationView
                                                        ? `Showing ${filteredRotationItems.length} of ${rotationItems.length}`
                                                        : `Showing ${filteredActiveItems.length} of ${mergedActiveItems.length}`
                                                    }
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="mt-3 space-y-3">
                                        {showDebugSources && (
                                            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                                <div className="mb-2 text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">Drop tables for this tab</div>
                                                {!activeTab || activeTab.dropSourceDetails.length === 0 ? (
                                                    <div className="text-sm text-[color:var(--wf-text-muted)]">No sources mapped for this tab.</div>
                                                ) : (
                                                    <ul className="space-y-1">
                                                        {activeTab.dropSourceDetails.map((d) => (
                                                            <li key={d.sid} className="break-words text-xs text-[color:var(--wf-text-strong)]">
                                                                <span className="font-mono">{d.sid}</span>
                                                                <span className="text-[color:var(--wf-text-muted)]"> — {d.label}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </div>
                                        )}

                                        <div>
                                            <div className="mb-3">
                                                <div className="mb-2 text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">Wanted Here</div>
                                                {!activeTab ? (
                                                    <div className="text-sm text-[color:var(--wf-text-muted)]">No tab selected.</div>
                                                ) : wantedActiveItems.length === 0 ? (
                                                    <div className="text-sm text-[color:var(--wf-text-muted)]">No active mod or arcane goals overlap this node.</div>
                                                ) : (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {wantedActiveItems.map((goal) => (
                                                            <span
                                                                key={goal.key}
                                                                className={[
                                                                    "text-[10px] rounded-full border px-2 py-0.5",
                                                                    goal.type === "arcane"
                                                                        ? "border-amber-700/50 bg-amber-950/20 text-amber-300"
                                                                        : "border-cyan-700/50 bg-cyan-950/20 text-cyan-300",
                                                                ].join(" ")}
                                                            >
                                                                {goal.name} · {goal.remaining} left
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {currencyState?.sourceKey === currencySourceKey && currencyState?.error && (
                                                <p className="mb-3 text-xs text-amber-400">Currency reward data could not be loaded.</p>
                                            )}
                                            {visibleCurrencyRewards.length > 0 && (
                                                <section className="mb-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2">
                                                    <div className="mb-1 text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">Published currency rewards</div>
                                                    <ul className="space-y-1 text-xs text-[color:var(--wf-text)]">
                                                        {visibleCurrencyRewards.map(({ key, reward, slotCount, combinedChanceValue }) => {
                                                            const modeLabel = (reward.context.gameMode === "Caches" ? reward.context.stageLabel : undefined)
                                                                ?? (reward.context.gameMode === "Caches" && reward.context.rotation
                                                                    ? `Find ${({ A: 1, B: 2, C: 3 } as Record<string, number>)[reward.context.rotation] ?? "?"} caches`
                                                                    : reward.context.gameMode);
                                                            const slotLabel = slotCount > 1
                                                                ? `${slotCount} slots`
                                                                : reward.matchingSlot && reward.context.gameMode !== "Caches"
                                                                    ? `Slot ${reward.matchingSlot}`
                                                                    : null;
                                                            const chancePercent = combinedChanceValue !== null ? formatChance(combinedChanceValue * 100) : null;
                                                            const chanceText = reward.chance.kind === "known" && chancePercent
                                                                ? chancePercent
                                                                : reward.chance.kind === "conditional" && chancePercent
                                                                    ? `${chancePercent} when the table rolls${reward.chance.trigger.kind === "known" ? ` (${formatChance(reward.chance.trigger.value * 100)} trigger)` : ""}`
                                                                    : "Chance not published";
                                                            return (
                                                                <li key={key} className="flex flex-wrap gap-x-2">
                                                                    <span className="font-semibold">
                                                                        {reward.bundleCount > 1 ? `${reward.bundleCount} × ` : ""}
                                                                        {reward.unitsPerBundle.toLocaleString()} {currencyRewardDisplayName(reward)}
                                                                    </span>
                                                                    <span>
                                                                        {[
                                                                            modeLabel,
                                                                            reward.context.rotation ? `Rotation ${reward.context.rotation}` : null,
                                                                            slotLabel,
                                                                            reward.context.isEvent ? "Event table · current availability unconfirmed" : null,
                                                                        ].filter(Boolean).join(" · ")}
                                                                    </span>
                                                                    {reward.indexWager && (
                                                                        <span>
                                                                            {reward.indexWager.risk} risk · {reward.indexWager.entryCredits.toLocaleString()} Credits wager per match · {reward.indexWager.pointTarget} points for full return
                                                                        </span>
                                                                    )}
                                                                    <span>{chanceText}</span>
                                                                    {reward.indexWager && <a className="underline" href="https://wiki.warframe.com/w/The_Index" target="_blank" rel="noreferrer">Wager details</a>}
                                                                    <a className="underline" href="https://www.warframe.com/droptables" target="_blank" rel="noreferrer">Source</a>
                                                                </li>
                                                            );
                                                        })}
                                                    </ul>
                                                </section>
                                            )}
                                            <div className="mb-2 text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">Obtainable here</div>

                                            {!activeTab ? (
                                                <div className="text-sm text-[color:var(--wf-text-muted)]">No tab selected.</div>
                                            ) : useRotationView ? (
                                                filteredRotationItems.length === 0 ? (
                                                    <div className="text-sm text-[color:var(--wf-text-muted)]">No items for this rotation.</div>
                                                ) : (
                                                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2">
                                                        <ul className="space-y-1 text-sm text-[color:var(--wf-text-strong)]">
                                                            {filteredRotationItems.map((it) => {
                                                                const owned = it.catalogId ? Number(inventoryCounts[it.catalogId] ?? 0) > 0 : false;
                                                                return (
                                                                    <li key={it.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[color:var(--wf-border-subtle)] py-1 last:border-0">
                                                                        <CatalogThumb
                                                                            catalogId={it.catalogId}
                                                                            name={it.baseName || it.displayName}
                                                                            size="xs"
                                                                        />
                                                                        <span className={owned ? "text-[color:var(--wf-text-muted)] line-through" : "font-semibold"}>
                                                                            {it.displayName}
                                                                            {owned && <span className="ml-1.5 text-[11px] text-emerald-500">✓</span>}
                                                                        </span>
                                                                        <span className="flex items-center gap-1 text-[11px]">
                                                                            <span className="rounded px-1 py-px bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text)] font-mono font-bold">{it.meta.rotation}</span>
                                                                            <span className="text-[color:var(--wf-text-muted)]">{formatChance(it.meta.chance)}</span>
                                                                            <span className={rarityClass(it.meta.rarity)}>{it.meta.rarity}</span>
                                                                        </span>
                                                                        {it.catalogId && (
                                                                            <button
                                                                                type="button"
                                                                                className={[
                                                                                    "ml-auto rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                                                    owned
                                                                                        ? "border-emerald-700/70 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-900/40"
                                                                                        : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-input)] hover:text-[color:var(--wf-text-strong)]",
                                                                                ].join(" ")}
                                                                                onClick={() => setCount(it.catalogId as CatalogId, owned ? 0 : 1)}
                                                                                title={owned ? "Mark as unowned" : "Mark as owned in Inventory"}
                                                                            >
                                                                                {owned ? "Owned" : "Mark owned"}
                                                                            </button>
                                                                        )}
                                                                    </li>
                                                                );
                                                            })}
                                                        </ul>
                                                    </div>
                                                )
                                            ) : filteredActiveItems.length === 0 ? (
                                                <div className="text-sm text-[color:var(--wf-text-muted)]">No items resolve for this tab in the current catalog mapping.</div>
                                            ) : (
                                                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2">
                                                    <ul className="space-y-1 text-sm text-[color:var(--wf-text-strong)]">
                                                        {filteredActiveItems.slice(0, 600).map((it) => {
                                                            const owned = Number(inventoryCounts[it.catalogId] ?? 0) > 0;
                                                            const dropMeta = resolveDropMeta(it, activeTab?.dropSources ?? [], dropMetaLookup);
                                                            const isRegionResource = String(it.catalogId).startsWith("region_resource:");
                                                            return (
                                                                <li key={it.catalogId} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[color:var(--wf-border-subtle)] py-1 last:border-0">
                                                                    <CatalogThumb
                                                                        catalogId={isRegionResource ? undefined : it.catalogId}
                                                                        name={it.name}
                                                                        size="xs"
                                                                    />
                                                                    <span className={owned ? "text-[color:var(--wf-text-muted)] line-through" : "font-semibold"}>
                                                                        {it.name}
                                                                        {owned && <span className="ml-1.5 text-[11px] text-emerald-500">✓</span>}
                                                                    </span>
                                                                    {dropMeta && (
                                                                        <span className="flex items-center gap-1 text-[11px]">
                                                                            <span className="rounded px-1 py-px bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text)] font-mono font-bold">{dropMeta.rotation}</span>
                                                                            <span className="text-[color:var(--wf-text-muted)]">{formatChance(dropMeta.chance)}</span>
                                                                            <span className={rarityClass(dropMeta.rarity)}>{dropMeta.rarity}</span>
                                                                        </span>
                                                                    )}
                                                                    {!isRegionResource && (
                                                                        <button
                                                                            type="button"
                                                                            className={[
                                                                                "ml-auto rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                                                owned
                                                                                    ? "border-emerald-700/70 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-900/40"
                                                                                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-input)] hover:text-[color:var(--wf-text-strong)]",
                                                                            ].join(" ")}
                                                                            onClick={() => setCount(it.catalogId as CatalogId, owned ? 0 : 1)}
                                                                            title={owned ? "Mark as unowned" : "Mark as owned in Inventory"}
                                                                        >
                                                                            {owned ? "Owned" : "Mark owned"}
                                                                        </button>
                                                                    )}
                                                                </li>
                                                            );
                                                        })}
                                                    </ul>
                                                    {filteredActiveItems.length > 600 && (
                                                        <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">Rendering capped at 600 items.</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <div className="wf-preserve-dark absolute inset-0 overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-bg-app)] select-none">
                <svg
                    ref={svgRef}
                    className="absolute inset-0 z-10 h-full w-full cursor-grab active:cursor-grabbing"
                    style={{ touchAction: "none" }}
                    viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
                    preserveAspectRatio="xMidYMid meet"
                    onClick={(e) => {
                        const t = e.target as HTMLElement | null;
                        if (t?.closest?.('[data-clickable="true"]')) return;
                        onMapBackgroundClick();
                    }}
                >
                    <defs>
                        {/* Nebula background gradients */}
                        <radialGradient id="bg0" cx="50%" cy="50%" r="70%">
                            <stop offset="0%" stopColor="rgba(20,40,110,0.24)" />
                            <stop offset="60%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>
                        <radialGradient id="bg1" cx="20%" cy="38%" r="56%">
                            <stop offset="0%" stopColor="rgba(50,20,150,0.18)" />
                            <stop offset="52%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>
                        <radialGradient id="bg2" cx="78%" cy="28%" r="54%">
                            <stop offset="0%" stopColor="rgba(20,60,170,0.16)" />
                            <stop offset="48%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>
                        <radialGradient id="bg3" cx="60%" cy="74%" r="46%">
                            <stop offset="0%" stopColor="rgba(90,20,130,0.13)" />
                            <stop offset="44%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>

                        {/* Sun glow at chart centre */}
                        <radialGradient id="sunGlow" cx="50%" cy="50%" r="50%">
                            <stop offset="0%"   stopColor="rgba(255,248,190,0.98)" />
                            <stop offset="30%"  stopColor="rgba(255,210,90,0.60)" />
                            <stop offset="65%"  stopColor="rgba(255,150,30,0.22)" />
                            <stop offset="100%" stopColor="rgba(255,100,0,0)" />
                        </radialGradient>

                        {/* Per-planet sphere gradients — highlight upper-left like a lit sphere */}
                        {STAR_CHART_DATA.planets.map((p) => {
                            const col = PLANET_COLORS[p.id] ?? DEFAULT_PLANET_COLOR;
                            const gId = planetGradId(p.id);
                            return (
                                <radialGradient key={gId} id={gId} cx="30%" cy="25%" r="72%">
                                    <stop offset="0%"   stopColor={col.light} stopOpacity={0.95} />
                                    <stop offset="48%"  stopColor={col.base}  stopOpacity={0.95} />
                                    <stop offset="100%" stopColor={col.dark}  stopOpacity={0.95} />
                                </radialGradient>
                            );
                        })}

                        {/* ClipPaths for zoomed planet disks (node clipping) */}
                        {zoomedPlanetLayers.map((zl) => (
                            <clipPath key={`clipdef-${zl.clipId}`} id={zl.clipId}>
                                <circle cx={zl.cx} cy={zl.cy} r={zl.diskR} />
                            </clipPath>
                        ))}

                        {/* Soft circular vignette mask reused by all planet images.
                             maskContentUnits="objectBoundingBox" means x/y/w/h=0..1
                             maps to the exact bounding box of whatever element uses it,
                             so one mask definition works for every planet size. */}
                        <radialGradient id="sphereVignette" cx="50%" cy="50%" r="50%" gradientUnits="objectBoundingBox">
                            <stop offset="68%" stopColor="white" stopOpacity="1" />
                            <stop offset="100%" stopColor="white" stopOpacity="0" />
                        </radialGradient>
                        <mask id="sphereVignetteMask" maskContentUnits="objectBoundingBox">
                            <rect x="0" y="0" width="1" height="1" fill="url(#sphereVignette)" />
                        </mask>

                    </defs>

                    {/* ── Deep-space background ──────────────────────────────────── */}
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill="rgba(1,4,18,1)" />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill="url(#bg0)" />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill="url(#bg1)" />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill="url(#bg2)" />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill="url(#bg3)" />

                    {/* ── Star field ─────────────────────────────────────────────── */}
                    <g pointerEvents="none">
                        {STARFIELD.map((s, i) => (
                            <circle key={`star-${i}`} cx={s.x} cy={s.y} r={s.r} fill="white" fillOpacity={s.o} />
                        ))}
                    </g>

                    {/* ── Radial sector spokes (very faint, match in-game chart) ──── */}
                    <g opacity={overviewLayerOpacity * 0.35} pointerEvents="none">
                        {sectorSpokes.map((s, idx) => (
                            <line
                                key={`spoke-${idx}`}
                                x1={MAP_CENTER.x}
                                y1={MAP_CENTER.y}
                                x2={s.x2}
                                y2={s.y2}
                                stroke="rgba(100,160,240,0.22)"
                                strokeWidth={lineStroke * 0.6}
                                strokeDasharray="1.2 2.4"
                            />
                        ))}
                    </g>

                    {/* ── Elliptical orbital rings (tilted Navigation rings, fade with zoom) ── */}
                    <g opacity={overviewLayerOpacity * 0.52} pointerEvents="none">
                        {orbitRings.map((r, idx) => (
                            <ellipse
                                key={`ring-${idx}`}
                                cx={MAP_CENTER.x}
                                cy={MAP_CENTER.y}
                                rx={r}
                                ry={r * 0.62}
                                fill="none"
                                stroke="rgba(90,145,235,0.22)"
                                strokeWidth={lineStroke * 0.72}
                                strokeDasharray="0.9 1.8"
                            />
                        ))}
                    </g>

                    {/* ── Sun at chart centre ─────────────────────────────────────── */}
                    <g pointerEvents="none" opacity={overviewLayerOpacity}>
                        <circle cx={MAP_CENTER.x} cy={MAP_CENTER.y} r={10} fill="url(#sunGlow)" />
                        <circle cx={MAP_CENTER.x} cy={MAP_CENTER.y} r={2.0} fill="rgba(255,252,200,0.98)" />
                    </g>

                    {/* ── Overview: junction connection lines between planets ──────── */}
                    <g opacity={overviewLayerOpacity * 0.55} pointerEvents="none">
                        {junctionEdges.map((e, i) => (
                            <line
                                key={`jline-${i}`}
                                x1={e.from.x} y1={e.from.y}
                                x2={e.to.x}   y2={e.to.y}
                                stroke="rgba(100,160,230,0.55)"
                                strokeWidth={lineStroke * 0.75}
                                strokeDasharray="0.7 1.4"
                            />
                        ))}
                    </g>

                    {/* ── Overview: planet spheres ─────────────────────────────────── */}
                    <g opacity={overviewLayerOpacity}>
                        {overviewPlanets.map((pl) => {
                            const p = pl.planet;
                            const isSelected = p.id === selectedPlanetId;
                            const isSelectable = p.selectable !== false;
                            const gId = planetGradId(p.id);

                            const imgUrl = planetImgUrl(p.id);
                            return (
                                <g
                                    key={p.id}
                                    className="wf-star-map-focusable"
                                    data-clickable="true"
                                    role={isSelectable ? "button" : "img"}
                                    tabIndex={isSelectable ? 0 : -1}
                                    aria-label={isSelectable ? `Select ${p.name}` : p.name}
                                    aria-pressed={isSelectable ? isSelected : undefined}
                                    onClick={isSelectable ? () => onClickPlanet(p.id) : undefined}
                                    onKeyDown={isSelectable ? (event) => {
                                        if (event.key === "Enter" || event.key === " ") {
                                            event.preventDefault();
                                            onClickPlanet(p.id);
                                        }
                                    } : undefined}
                                    style={{ cursor: isSelectable ? "pointer" : "default", outline: "none" }}
                                >
                                    {!isSelectable && <title>Mission map details are pending</title>}
                                    {tauVisuals && p.id === "region:tau_fornax" && (
                                        <g pointerEvents="none" transform={`rotate(-18 ${pl.x} ${pl.y})`}>
                                            <ellipse cx={pl.x} cy={pl.y} rx={pl.r * 1.78} ry={pl.r * 0.58} fill="none" stroke="#9db9bd" strokeOpacity="0.62" strokeWidth={circleStroke * 1.8} />
                                            <ellipse cx={pl.x} cy={pl.y} rx={pl.r * 1.63} ry={pl.r * 0.49} fill="none" stroke="#ee4738" strokeOpacity="0.9" strokeWidth={circleStroke * 1.3} strokeDasharray={`${pl.r * 1.45} ${pl.r * 0.3} ${pl.r * 1.7} ${pl.r * 0.48}`} />
                                        </g>
                                    )}
                                    {/* Selection ring — neutral white, no color fill */}
                                    {isSelected && (
                                        <circle cx={pl.x} cy={pl.y} r={pl.r * 1.45} fill="none" stroke="rgba(226,232,240,0.90)" strokeWidth={circleStroke * 1.1} />
                                    )}
                                    {/* Sphere — planet image if available, gradient fallback */}
                                    {imgUrl ? (
                                        <image
                                            href={imgUrl}
                                            x={pl.x - pl.r} y={pl.y - pl.r}
                                            width={pl.r * 2} height={pl.r * 2}
                                            preserveAspectRatio="xMidYMid meet"
                                            mask={imgUrl.endsWith(".svg") ? undefined : "url(#sphereVignetteMask)"}
                                        />
                                    ) : (
                                        <circle cx={pl.x} cy={pl.y} r={pl.r} fill={`url(#${gId})`} stroke="rgba(180,200,230,0.55)" strokeWidth={circleStroke} />
                                    )}
                                    {tauVisuals && p.id === "region:tau_natahgasa" && (
                                        <g pointerEvents="none" fill="#e8a45a" stroke="#ff6b38" strokeWidth={circleStroke * 0.7}>
                                            <path d={`M ${pl.x - pl.r * 0.92} ${pl.y - pl.r * 0.25} l ${-pl.r * 0.52} ${-pl.r * 0.34} l ${pl.r * 0.62} ${pl.r * 0.02} Z`} />
                                            <path d={`M ${pl.x + pl.r * 0.83} ${pl.y - pl.r * 0.12} l ${pl.r * 0.62} ${-pl.r * 0.48} l ${-pl.r * 0.22} ${pl.r * 0.66} Z`} />
                                            <path d={`M ${pl.x + pl.r * 0.36} ${pl.y + pl.r * 0.85} l ${pl.r * 0.56} ${pl.r * 0.48} l ${-pl.r * 0.73} ${-pl.r * 0.15} Z`} />
                                        </g>
                                    )}
                                </g>
                            );
                        })}
                    </g>

                    {/* Zoomed-in layer: all planets expanded + nodes inside each */}
                    {reveal > 0.01 && (
                        <g>
                            {zoomedPlanetLayers.map((zl) => {
                                const pid = zl.planet.id as PlanetId;
                                const isPlanetSelected = selectedPlanetId === pid;
                                const isDimmedNeighbor = selectedPlanetId !== null && !isPlanetSelected;
                                const layerOpacity = isDimmedNeighbor ? unfocusedOpacity : 1;
                                const layerPointerEvents = isFocusMode && isDimmedNeighbor ? "none" : undefined;

                                const zGId = planetGradId(pid);
                                // Dark overlay fades in as you zoom in so mission nodes stay readable.
                                const diskAlpha = clamp(reveal * 1.6, 0, 1);
                                return (
                                    <g key={`zl-${zl.planet.id}`} opacity={layerOpacity} pointerEvents={layerPointerEvents}>
                                        <g
                                            className="wf-star-map-focusable"
                                            data-clickable={!isFocusMode || isPlanetSelected ? "true" : undefined}
                                            role="button"
                                            tabIndex={isFocusMode && isDimmedNeighbor ? -1 : 0}
                                            aria-label={`Select ${zl.planet.name}`}
                                            aria-pressed={isPlanetSelected}
                                            onClick={() => onClickPlanet(pid)}
                                            onKeyDown={(event) => {
                                                if (event.key === "Enter" || event.key === " ") {
                                                    event.preventDefault();
                                                    onClickPlanet(pid);
                                                }
                                            }}
                                            style={{ cursor: isFocusMode && isDimmedNeighbor ? "default" : "pointer", outline: "none" }}
                                        >
                                            {/* Planet image grows with grownR — gradient fallback for unmapped planets */}
                                            {(() => {
                                                const imgUrl = planetImgUrl(pid);
                                                return imgUrl ? (
                                                    <image
                                                        href={imgUrl}
                                                        x={zl.cx - zl.grownR} y={zl.cy - zl.grownR}
                                                        width={zl.grownR * 2} height={zl.grownR * 2}
                                                        preserveAspectRatio="xMidYMid meet"
                                                        mask={imgUrl.endsWith(".svg") ? undefined : "url(#sphereVignetteMask)"}
                                                    />
                                                ) : (
                                                    <circle cx={zl.cx} cy={zl.cy} r={zl.grownR} fill={`url(#${zGId})`} />
                                                );
                                            })()}
                                            {/* Very subtle dark tint — just enough to lift node text without hiding the image */}
                                            <circle cx={zl.cx} cy={zl.cy} r={zl.grownR} fill="rgba(1,4,18,0.28)" fillOpacity={diskAlpha} />
                                            {tauVisuals && pid === "region:tau_fornax" && (
                                                <g pointerEvents="none" transform={`rotate(-18 ${zl.cx} ${zl.cy})`}>
                                                    <ellipse cx={zl.cx} cy={zl.cy} rx={zl.grownR * 1.82} ry={zl.grownR * 0.58} fill="none" stroke="#9db9bd" strokeOpacity="0.72" strokeWidth={circleStroke * 2.2} />
                                                    <ellipse cx={zl.cx} cy={zl.cy} rx={zl.grownR * 1.69} ry={zl.grownR * 0.49} fill="none" stroke="#ee4738" strokeOpacity="0.92" strokeWidth={circleStroke * 1.8} strokeDasharray={`${zl.grownR * 1.45} ${zl.grownR * 0.28} ${zl.grownR * 1.6} ${zl.grownR * 0.38}`} />
                                                </g>
                                            )}
                                        </g>

                                        <g
                                            pointerEvents={canInteractPlanetNodes && !(isFocusMode && isDimmedNeighbor) ? "auto" : "none"}
                                            opacity={isFocusMode && isDimmedNeighbor ? 0 : clamp(reveal * 3.0, 0, 1)}
                                        >
                                            <g opacity={0.90}>
                                                {zl.links.map((l, idx) => {
                                                    const isSelectedA = selectedGroupKey === l.a.group.key && selectedPlanetId === pid;
                                                    const isSelectedB = selectedGroupKey === l.b.group.key && selectedPlanetId === pid;
                                                    const hi = isSelectedA || isSelectedB;

                                                    // Expand normalized coords to world space
                                                    const ax1 = zl.cx + l.a.ncx * zl.grownR;
                                                    const ay1 = zl.cy + l.a.ncy * zl.grownR;
                                                    const ax2 = zl.cx + l.b.ncx * zl.grownR;
                                                    const ay2 = zl.cy + l.b.ncy * zl.grownR;
                                                    return (
                                                        <line
                                                            key={`ln-${zl.planet.id}-${idx}`}
                                                            x1={ax1} y1={ay1}
                                                            x2={ax2} y2={ay2}
                                                            stroke={hi ? "rgba(255,255,255,0.75)" : "rgba(200,215,235,0.38)"}
                                                            strokeWidth={hi ? lineStrokeHi : lineStroke}
                                                        />
                                                    );
                                                })}
                                            </g>

                                            {zl.layouts.map((nd) => {
                                                const isActive = selectedPlanetId === pid && selectedGroupKey === nd.group.key;
                                                const isCompleted = Boolean(effectiveNodeCompletedMap[nd.group.baseNodeId]);
                                                const isTauMission = tauVisuals && isInTauMap(zl.planet);
                                                const topologyLocked = nodeLockStateByPlanet.get(String(pid))?.[String(nd.group.baseNodeId)] === true;
                                                const isAvailable = !isCompleted && (isTauMission || (unlockedPlanetIds.has(String(pid)) && !topologyLocked));
                                                const isLocked = !isCompleted && (topologyLocked || (!isTauMission && !unlockedPlanetIds.has(String(pid))));

                                                // 3-state: active > completed (grey) > available (blue) > locked
                                                const nodeFill = isActive
                                                    ? "rgba(255,255,255,0.18)"
                                                    : isCompleted
                                                        ? "rgba(51,65,85,0.50)"
                                                        : isAvailable
                                                            ? "rgba(59,130,246,0.10)"
                                                            : "rgba(1,4,18,0.35)";
                                                const nodeStrokeCol = isActive
                                                    ? "rgba(255,255,255,0.95)"
                                                    : isCompleted
                                                        ? "rgba(148,163,184,0.70)"
                                                        : isAvailable
                                                            ? "rgba(147,197,253,0.85)"
                                                            : "rgba(100,116,139,0.45)";

                                                // Expand normalized coords to world space
                                                const acx = zl.cx + nd.ncx * zl.grownR;
                                                const acy = zl.cy + nd.ncy * zl.grownR;
                                                const r = nodeDotR;
                                                const isFornaxNode = pid === "region:tau_fornax";
                                                const missionType = nodesById.get(nd.group.baseNodeId)?.missionType ?? nd.group.displayName;
                                                const tauGlyph = tauMissionGlyph(missionType);

                                                // Shape by nodeType (locked nodes always show padlock)
                                                let shape: ReactNode;
                                                if (tauVisuals && isTauMission) {
                                                    if (isFornaxNode) {
                                                        shape = (
                                                            <g>
                                                                {isActive && <rect x={acx - r * 1.0} y={acy - r * 1.34} width={r * 2.0} height={r * 2.68} rx={r * 0.2} fill="#4bd9f4" fillOpacity="0.18" />}
                                                                <rect x={acx - r * 0.78} y={acy - r * 1.12} width={r * 1.56} height={r * 2.24} rx={r * 0.13} fill="#06111d" fillOpacity="0.95" stroke="#55dff3" strokeWidth={nodeStroke * 1.8} />
                                                                <rect x={acx - r * 0.64} y={acy - r * 0.97} width={r * 1.28} height={r * 1.94} rx={r * 0.1} fill="none" stroke="#e54851" strokeOpacity="0.9" strokeWidth={nodeStroke * 1.05} />
                                                                <svg x={acx - r * 0.57} y={acy - r * 0.57} width={r * 1.14} height={r * 1.14} viewBox="0 0 24 24" overflow="visible">
                                                                    <g fill="none" stroke="#54e5ff" strokeOpacity="0.55" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">{tauGlyph}</g>
                                                                    <g fill="none" stroke="#ff526d" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{tauGlyph}</g>
                                                                </svg>
                                                            </g>
                                                        );
                                                    } else {
                                                        const badge = `${acx},${acy - r * 1.25} ${acx + r * 0.94},${acy - r * 0.38} ${acx + r * 0.78},${acy + r * 0.82} ${acx},${acy + r * 1.18} ${acx - r * 0.78},${acy + r * 0.82} ${acx - r * 0.94},${acy - r * 0.38}`;
                                                        shape = (
                                                            <g>
                                                                {isActive && <circle cx={acx} cy={acy} r={r * 1.55} fill="#f3be48" fillOpacity="0.2" />}
                                                                <polygon points={badge} fill="#102b63" stroke="#193b78" strokeWidth={nodeStroke * 2.1} />
                                                                <svg x={acx - r * 0.69} y={acy - r * 0.69} width={r * 1.38} height={r * 1.38} viewBox="0 0 24 24" overflow="visible">
                                                                    <g fill="none" stroke="#193a75" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round">{tauGlyph}</g>
                                                                    <g fill="none" stroke="#f2bd49" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">{tauGlyph}</g>
                                                                </svg>
                                                            </g>
                                                        );
                                                    }
                                                } else if (isLocked) {
                                                    const lk = r * 1.05;
                                                    shape = (
                                                        <g>
                                                            <path
                                                                d={`M ${acx - lk*0.45},${acy - lk*0.05} L ${acx - lk*0.45},${acy - lk*0.62} A ${lk*0.45},${lk*0.45} 0 0,1 ${acx + lk*0.45},${acy - lk*0.62} L ${acx + lk*0.45},${acy - lk*0.05}`}
                                                                fill="none" stroke={nodeStrokeCol} strokeWidth={nodeStroke * 1.1} strokeLinecap="round"
                                                            />
                                                            <rect x={acx - lk*0.65} y={acy - lk*0.12} width={lk*1.3} height={lk*1.05} rx={lk*0.18}
                                                                fill={nodeFill} stroke={nodeStrokeCol} strokeWidth={nodeStroke} />
                                                            <circle cx={acx} cy={acy + lk*0.25} r={lk*0.18} fill={nodeStrokeCol} />
                                                        </g>
                                                    );
                                                } else {
                                                    switch (nd.group.nodeType) {
                                                        case "junction": {
                                                            // Diamond outline + right-pointing arrow (matches in-game icon)
                                                            const jd = r * 1.35;
                                                            const arrowPts = `${acx - r*0.42},${acy - r*0.60} ${acx + r*0.68},${acy} ${acx - r*0.42},${acy + r*0.60}`;
                                                            shape = (
                                                                <g>
                                                                    <polygon points={`${acx},${acy-jd} ${acx+jd},${acy} ${acx},${acy+jd} ${acx-jd},${acy}`}
                                                                        fill="rgba(8,16,36,0.75)" stroke={nodeStrokeCol} strokeWidth={nodeStroke} />
                                                                    <polygon points={arrowPts} fill={nodeStrokeCol} />
                                                                </g>
                                                            );
                                                            break;
                                                        }
                                                        case "boss": {
                                                            // 5-pointed star — assassination/boss encounter
                                                            const bPts = Array.from({length: 10}, (_, i) => {
                                                                const a = (i * Math.PI / 5) - Math.PI / 2;
                                                                const rr = i % 2 === 0 ? r * 1.2 : r * 0.5;
                                                                return `${acx + Math.cos(a) * rr},${acy + Math.sin(a) * rr}`;
                                                            }).join(" ");
                                                            shape = <polygon points={bPts} fill={nodeFill} stroke={nodeStrokeCol} strokeWidth={nodeStroke} />;
                                                            break;
                                                        }
                                                        case "quest": {
                                                            // Upward triangle — story/quest mission
                                                            const qPts = `${acx},${acy - r*1.2} ${acx + r*1.1},${acy + r*0.75} ${acx - r*1.1},${acy + r*0.75}`;
                                                            shape = <polygon points={qPts} fill={nodeFill} stroke={nodeStrokeCol} strokeWidth={nodeStroke} />;
                                                            break;
                                                        }
                                                        case "hub": {
                                                            // Two circles — relay/social hub
                                                            shape = (
                                                                <g>
                                                                    <circle cx={acx - r*0.38} cy={acy - r*0.1} r={r*0.42} fill={nodeFill} stroke={nodeStrokeCol} strokeWidth={nodeStroke * 0.9} />
                                                                    <circle cx={acx + r*0.38} cy={acy - r*0.1} r={r*0.42} fill={nodeFill} stroke={nodeStrokeCol} strokeWidth={nodeStroke * 0.9} />
                                                                </g>
                                                            );
                                                            break;
                                                        }
                                                        case "special": {
                                                            // Octagon — one-off unique node
                                                            const oPts = Array.from({length: 8}, (_, i) => {
                                                                const a = (i * Math.PI / 4) - Math.PI / 8;
                                                                return `${acx + Math.cos(a) * r*1.05},${acy + Math.sin(a) * r*1.05}`;
                                                            }).join(" ");
                                                            shape = <polygon points={oPts} fill={nodeFill} stroke={nodeStrokeCol} strokeWidth={nodeStroke} />;
                                                            break;
                                                        }
                                                        default: {
                                                            // Diamond — standard mission
                                                            const dPts = `${acx},${acy - r} ${acx + r},${acy} ${acx},${acy + r} ${acx - r},${acy}`;
                                                            shape = <polygon points={dPts} fill={nodeFill} stroke={nodeStrokeCol} strokeWidth={nodeStroke} />;
                                                        }
                                                    }
                                                }

                                                return (
                                                    <g
                                                        key={`nd-${zl.planet.id}-${nd.group.key}`}
                                                        className="wf-star-map-focusable"
                                                        data-clickable="true"
                                                        role="button"
                                                        tabIndex={canInteractPlanetNodes ? 0 : -1}
                                                        aria-label={`${isLocked ? "Locked: " : ""}${nd.group.displayName} on ${zl.planet.name}`}
                                                        aria-pressed={selectedGroupKey === nd.group.key && selectedPlanetId === pid}
                                                        onClick={() => onClickGroup(pid, nd.group)}
                                                        onKeyDown={(event) => {
                                                            if (event.key === "Enter" || event.key === " ") {
                                                                event.preventDefault();
                                                                onClickGroup(pid, nd.group);
                                                            }
                                                        }}
                                                        style={{ cursor: "pointer", outline: "none" }}
                                                    >
                                                        {tauVisuals && <title>{nd.group.displayName}</title>}
                                                        <circle cx={acx} cy={acy} r={nodeDotR * 2} fill="transparent" />
                                                        {shape}
                                                    </g>
                                                );
                                            })}
                                        </g>
                                    </g>
                                );
                            })}
                        </g>
                    )}
                </svg>

                <div className="pointer-events-none absolute inset-0 z-30">
                    {overviewPlanetLabelScreens.filter((p) => !isCompactPlanetMap || p.id === selectedPlanetId).map((p) => (
                        <div
                            key={`pllbl-${p.id}`}
                            data-label-kind="planet"
                            data-planet-id={p.id}
                            className={[
                                "wf-starchart-label absolute uppercase",
                                isCompactPlanetMap ? "text-[9px] tracking-[0.12em]" : "text-[11px] tracking-[0.35em]",
                            ].join(" ")}
                            style={{
                                left: p.x,
                                top: p.y,
                                opacity: p.id === selectedPlanetId ? 1 : p.opacity,
                                transform: "translate(-50%, -50%)",
                                textShadow: "-1px -1px 0 rgba(0,0,0,0.95), 1px -1px 0 rgba(0,0,0,0.95), -1px 1px 0 rgba(0,0,0,0.95), 1px 1px 0 rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.8)",
                                whiteSpace: "nowrap"
                            }}
                        >
                            {p.text}
                        </div>
                    ))}

                    {zoomedPlanetLabelScreens.filter((p) => !isCompactPlanetMap || p.id === selectedPlanetId).map((p) => (
                        <div
                            key={`zpl-${p.id}`}
                            data-label-kind="planet"
                            data-planet-id={p.id}
                            className={[
                                "wf-starchart-label absolute font-semibold uppercase",
                                isCompactPlanetMap ? "text-[10px] tracking-[0.14em]" : "text-[12px] tracking-[0.35em]",
                            ].join(" ")}
                            style={{
                                left: p.x,
                                top: p.y,
                                opacity: p.id === selectedPlanetId ? 1 : p.opacity,
                                transform: "translate(-50%, -50%)",
                                textShadow: "-1px -1px 0 rgba(0,0,0,0.95), 1px -1px 0 rgba(0,0,0,0.95), -1px 1px 0 rgba(0,0,0,0.95), 1px 1px 0 rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.8)",
                                whiteSpace: "nowrap"
                            }}
                        >
                            {p.text}
                        </div>
                    ))}

                    {canInteractPlanetNodes &&
                        !isDragging &&
                        nodeLabelScreens.map((l) => {
                            const transform = l.placement === "left"
                                ? "translate(-100%, -50%)"
                                : l.placement === "above"
                                    ? "translate(-50%, -100%)"
                                    : l.placement === "below"
                                        ? "translate(-50%, 0%)"
                                        : "translate(0%, -50%)";
                            return (
                                <div
                                    key={`lbl-${l.key}`}
                                    data-label-kind="node"
                                    data-planet-id={l.planetId}
                                    data-node-key={l.nodeKey}
                                    data-placement={l.placement}
                                    data-label-box={`${Math.round(l.box.left)},${Math.round(l.box.top)},${Math.round(l.box.right)},${Math.round(l.box.bottom)}`}
                                    className="wf-starchart-label absolute text-[11px] uppercase tracking-[0.22em]"
                                    style={{
                                        left: l.x,
                                        top: l.y,
                                        opacity: clamp(reveal * 3.0, 0, 1),
                                        transform,
                                        textShadow: "-1px -1px 0 rgba(0,0,0,0.95), 1px -1px 0 rgba(0,0,0,0.95), -1px 1px 0 rgba(0,0,0,0.95), 1px 1px 0 rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.8)",
                                        whiteSpace: "nowrap"
                                    }}
                                >
                                    {l.text}
                                </div>
                            );
                        })}
                </div>

                {/* ── Bottom-right controls: Legend + Help ────────────────────── */}
                <div className="absolute bottom-3 right-3 z-30 flex items-end gap-2">
                    {/* Collapsible legend panel */}
                    <div className="flex flex-col items-end gap-2">
                        {showLegend && (
                            <div className="rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] px-4 py-3 text-xs text-[color:var(--wf-text)] backdrop-blur-sm">
                                <div className="mb-2 text-[10px] uppercase tracking-widest text-[color:var(--wf-text-muted)]">Node Types</div>
                                {([
                                    { label: "Mission",  desc: "Standard mission",           shape: "diamond"  },
                                    { label: "Junction", desc: "Unlocks next planet",        shape: "junction" },
                                    { label: "Boss",     desc: "Assassination encounter",    shape: "boss"     },
                                    { label: "Quest",    desc: "Story mission",              shape: "quest"    },
                                    { label: "Hub",      desc: "Relay / social hub",         shape: "hub"      },
                                    { label: "Special",  desc: "Unique one-off node",        shape: "special"  },
                                ] as const).map(({ label, desc, shape }) => (
                                    <div key={label} className="flex items-center gap-2.5 py-0.5">
                                        <svg width="18" height="18" viewBox="-9 -9 18 18" className="shrink-0">
                                            {shape === "diamond"  && <polygon points="0,-6 6,0 0,6 -6,0" fill="rgba(147,197,253,0.10)" stroke="rgba(147,197,253,0.85)" strokeWidth="1.2" />}
                                            {shape === "junction" && <>
                                                <polygon points="0,-6.5 6.5,0 0,6.5 -6.5,0" fill="rgba(10,20,50,0.75)" stroke="rgba(147,197,253,0.85)" strokeWidth="1.2" />
                                                <polygon points="-2.8,-3.5 4,0 -2.8,3.5" fill="rgba(147,197,253,0.85)" />
                                            </>}
                                            {shape === "boss"     && (() => {
                                                const pts = Array.from({length:10},(_,i)=>{const a=(i*Math.PI/5)-Math.PI/2,rr=i%2===0?7:3;return `${Math.cos(a)*rr},${Math.sin(a)*rr}`;}).join(" ");
                                                return <polygon points={pts} fill="rgba(147,197,253,0.10)" stroke="rgba(147,197,253,0.85)" strokeWidth="1.2" />;
                                            })()}
                                            {shape === "quest"    && <polygon points="0,-7 6.5,4.5 -6.5,4.5" fill="rgba(147,197,253,0.10)" stroke="rgba(147,197,253,0.85)" strokeWidth="1.2" />}
                                            {shape === "hub"      && <>
                                                <circle cx="-2.5" cy="-0.5" r="3" fill="rgba(147,197,253,0.10)" stroke="rgba(147,197,253,0.85)" strokeWidth="1.1" />
                                                <circle cx="2.5"  cy="-0.5" r="3" fill="rgba(147,197,253,0.10)" stroke="rgba(147,197,253,0.85)" strokeWidth="1.1" />
                                            </>}
                                            {shape === "special"  && (() => {
                                                const pts = Array.from({length:8},(_,i)=>{const a=(i*Math.PI/4)-Math.PI/8;return `${Math.cos(a)*6},${Math.sin(a)*6}`;}).join(" ");
                                                return <polygon points={pts} fill="rgba(147,197,253,0.10)" stroke="rgba(147,197,253,0.85)" strokeWidth="1.2" />;
                                            })()}
                                        </svg>
                                        <div>
                                            <span className="font-semibold text-[color:var(--wf-text-strong)]">{label}</span>
                                            <span className="ml-1.5 text-[color:var(--wf-text-muted)]">{desc}</span>
                                        </div>
                                    </div>
                                ))}
                                <div className="mt-2 border-t border-[color:var(--wf-border-subtle)] pt-2">
                                    <div className="mb-1.5 text-[10px] uppercase tracking-widest text-[color:var(--wf-text-muted)]">Completion</div>
                                    {([
                                        { label: "Available",  stroke: "rgba(147,197,253,0.85)", fill: "rgba(59,130,246,0.10)"  },
                                        { label: "Completed",  stroke: "rgba(148,163,184,0.70)", fill: "rgba(51,65,85,0.50)"    },
                                        { label: "Locked",     stroke: "rgba(100,116,139,0.45)", fill: "rgba(1,4,18,0.35)"      },
                                    ] as const).map(({ label, stroke, fill }) => (
                                        <div key={label} className="flex items-center gap-2.5 py-0.5">
                                            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border" style={{ borderColor: stroke, background: fill }} />
                                            <span className="text-[color:var(--wf-text)]">{label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        <button
                            className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] backdrop-blur-sm hover:bg-[color:var(--wf-hover)] transition-colors"
                            onClick={() => setShowLegend((v) => !v)}
                        >
                            {showLegend ? "Hide Legend" : "Legend"}
                        </button>
                    </div>

                </div>

                <div className="absolute left-3 top-3 z-30 flex items-center gap-2">
                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-inspector)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] backdrop-blur-sm">
                        {Math.round(scale * 100)}%
                    </div>
                    <InfoHint label="Map controls">
                        Drag to pan, scroll to zoom, click a planet to expand it, and click a node to view drops.
                    </InfoHint>

                    <button
                        className="flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => {
                            const center = { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
                            setVb((prev) => vbZoomAt(prev, center, 1 / 1.10));
                        }}
                        title="Zoom In"
                        aria-label="Zoom In"
                    >
                        +
                    </button>

                    <button
                        className="flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => {
                            const center = { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
                            setVb((prev) => vbZoomAt(prev, center, 1.10));
                        }}
                        title="Zoom Out"
                        aria-label="Zoom Out"
                    >
                        −
                    </button>

                    {(selectedPlanetId !== null || scale > 1.15) && (
                        <button
                            type="button"
                            className="flex min-h-10 items-center gap-1.5 rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-inspector)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] backdrop-blur-sm hover:bg-[color:var(--wf-hover)] transition-colors"
                            onClick={backToSystem}
                            title="Return to system overview"
                        >
                            <span aria-hidden="true">←</span>
                            <span>Back to System</span>
                        </button>
                    )}

                    {focusedTitle && (
                        <div className="ml-2 hidden items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-inspector)] px-2.5 py-1 backdrop-blur-sm sm:flex">
                            <div className="text-xs text-[color:var(--wf-text-muted)]">{focusedTitle}</div>
                            {selectedPlanetId && (() => {
                                const selPlanet = planetsById.get(selectedPlanetId);
                                const isTauPlanet = Boolean(selPlanet && tauVisuals && isInTauMap(selPlanet));
                                const isPlanetUnlocked = steelPathMode || isTauPlanet || unlockedPlanetIds.has(String(selectedPlanetId));
                                if (!isPlanetUnlocked) return null;
                                const ids = (groupedByPlanet.get(selectedPlanetId) ?? []).map((g) => g.baseNodeId);
                                if (ids.length === 0) return null;
                                const allDone = ids.every((id) => effectiveNodeCompletedMap[id]);
                                return (
                                    <button
                                        type="button"
                                        className="rounded border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] transition-colors"
                                        title={allDone ? "Unmark all nodes on this planet" : "Mark remaining incomplete nodes on this planet as completed"}
                                        onClick={() => activeSetBulkNodesCompleted(ids, !allDone)}
                                    >
                                        {allDone ? "Unmark all" : "Mark remaining complete"}
                                    </button>
                                );
                            })()}
                        </div>
                    )}
                </div>

                {/* ── Alternative map buttons (top-right) ─────────────────── */}
                {!hideAlternateMaps && <div className="absolute right-3 top-3 z-30 flex flex-col gap-2">
                    {/* Tau System stays hidden until its quest prerequisite is marked complete. */}
                    {canViewTauMap && <>
                    <button
                        className="group flex min-h-11 min-w-11 h-14 w-14 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] backdrop-blur-sm hover:border-teal-500/60 hover:bg-[color:var(--wf-hover)] transition-colors"
                        title="Open the Tau System map"
                        onClick={() => setMainMapMode("tau")}
                    >
                        <svg width="28" height="22" viewBox="0 0 28 22" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-[color:var(--wf-text)] group-hover:text-teal-300 transition-colors">
                            <circle cx="8" cy="11" r="4.2" stroke="currentColor" strokeWidth="1.2" fill="rgba(70,220,190,0.12)" />
                            <circle cx="20" cy="11" r="2.8" stroke="currentColor" strokeWidth="1.1" fill="rgba(70,220,190,0.08)" />
                            <ellipse cx="14" cy="11" rx="12" ry="7.5" stroke="currentColor" strokeWidth="0.8" opacity="0.55" />
                        </svg>
                        <span className="text-[9px] font-semibold uppercase tracking-widest text-[color:var(--wf-text-muted)] group-hover:text-teal-300 transition-colors">Tau</span>
                    </button>
                    </>}

                    {/* Railjack / Proxima */}
                    <button
                        className="group flex min-h-11 min-w-11 h-14 w-14 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] backdrop-blur-sm hover:border-cyan-500/60 hover:bg-[color:var(--wf-hover)] transition-colors"
                        title="Open Railjack / Proxima map"
                        onClick={() => setMainMapMode("proxima")}
                    >
                        {/* Railjack silhouette */}
                        <svg width="32" height="20" viewBox="0 0 32 20" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-[color:var(--wf-text)] group-hover:text-cyan-300 transition-colors">
                            <path d="M16 2 L30 11 L24 12 L22 18 L16 13 L10 18 L8 12 L2 11 Z" stroke="currentColor" strokeWidth="1.2" fill="rgba(100,180,255,0.08)"/>
                            <line x1="16" y1="2" x2="16" y2="13" stroke="currentColor" strokeWidth="0.8" opacity="0.5"/>
                        </svg>
                        <span className="text-[9px] font-semibold uppercase tracking-widest text-[color:var(--wf-text-muted)] group-hover:text-cyan-300 transition-colors">Proxima</span>
                    </button>

                    {/* Duviri stays hidden until its quest prerequisite is marked complete. */}
                    {canViewDuviriMap && <>
                    <button
                        className="group flex min-h-11 min-w-11 h-14 w-14 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] backdrop-blur-sm hover:border-purple-500/60 hover:bg-[color:var(--wf-hover)] transition-colors"
                        title="Open Duviri map"
                        onClick={() => setMainMapMode("duviri")}
                    >
                        {/* Duviri mask silhouette */}
                        <svg width="22" height="24" viewBox="0 0 22 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-[color:var(--wf-text)] group-hover:text-purple-300 transition-colors">
                            <path d="M11 2 C6 2 2 6 2 11 C2 16 5 20 9 21 L9 23 L13 23 L13 21 C17 20 20 16 20 11 C20 6 16 2 11 2 Z" stroke="currentColor" strokeWidth="1.2" fill="rgba(180,100,255,0.08)"/>
                            <path d="M7 10 C7 9 8 8.5 9 9" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>
                            <path d="M15 10 C15 9 14 8.5 13 9" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>
                            <path d="M8 13 Q11 15.5 14 13" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" fill="none"/>
                            <line x1="4"  y1="8"  x2="2"  y2="6"  stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
                            <line x1="18" y1="8"  x2="20" y2="6"  stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
                        </svg>
                        <span className="text-[9px] font-semibold uppercase tracking-widest text-[color:var(--wf-text-muted)] group-hover:text-purple-300 transition-colors">Duviri</span>
                    </button>
                    </>}

                    {/* Navigation's Teshin-style mode switch sits directly beneath realm buttons. */}
                    {setSteelPathMode && (
                        <div className="flex flex-col gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-1 backdrop-blur-sm" aria-label="Star Chart path mode">
                            <button
                                type="button"
                                className={[
                                    "min-h-11 min-w-11 rounded-lg px-2 py-1 text-[10px] font-semibold uppercase tracking-wide transition-colors",
                                    !steelPathMode
                                        ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                                aria-pressed={!steelPathMode}
                                onClick={() => setSteelPathMode(false)}
                            >
                                Normal
                            </button>
                            <button
                                type="button"
                                className={[
                                    "min-h-11 min-w-11 rounded-lg px-2 py-1 text-[10px] font-semibold uppercase tracking-wide transition-colors",
                                    steelPathMode
                                        ? "bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                        : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                                aria-pressed={steelPathMode}
                                onClick={() => setSteelPathMode(true)}
                            >
                                Steel Path
                            </button>
                        </div>
                    )}
                </div>}
            </div>
        </div>
    );
}
