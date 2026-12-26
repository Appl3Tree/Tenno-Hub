import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Dispatch, KeyboardEvent, MouseEvent, ReactNode, SetStateAction } from "react";
import { STAR_CHART_DATA } from "../../domain/catalog/starChart";
import { PLANET_ENTRY_NODE_IDS } from "../../domain/catalog/starChart/exportRegions";
import { deriveStarChartNodeLockState } from "../../domain/catalog/starChart/starChartTopology";
import { PR } from "../../domain/ids/prereqIds";
import { getUnlockedStarChartDestinationIds } from "../../domain/logic/starChartUnlocks";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import type { PlanetId, StarChartNode, StarChartPlanet } from "../../domain/models/starChart";
import { useTrackerStore } from "../../store/store";
import {
    EMPTY_NODE_COMPLETED,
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
import type { NodeGroup, NodeLayout, PlanetLayout, ViewBox } from "./starChartMapData";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const EMPTY_INTRINSICS: Record<string, number> = {};
const CONTROL = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] px-2.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]";
const BADGE = "inline-flex min-w-5 items-center justify-center rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-dialog)] px-1 text-[10px] leading-4 font-semibold tracking-normal text-[color:var(--wf-accent-text)] tabular-nums";
const NATAHGASA = "region:tau_natahgasa";
const ORIGIN_OVERVIEW: ViewBox = { x: -102, y: -104, w: 292, h: 292 };
const PROXIMA_OVERVIEW: ViewBox = { x: -95, y: -60, w: 301, h: 185 };
const TAU_OVERVIEW: ViewBox = { x: -91, y: 78, w: 264, h: 130 };

function subscribeReducedMotion(callback: () => void) {
    if (typeof window.matchMedia !== "function") return () => {};
    const media = window.matchMedia(REDUCED_MOTION);
    media.addEventListener("change", callback);
    return () => media.removeEventListener("change", callback);
}

function getReducedMotion() {
    return typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION).matches;
}

function isSelectable(planet: StarChartPlanet) {
    return planet.selectable !== false || planet.id === NATAHGASA;
}

function screenScale(size: { width: number; height: number }, view: ViewBox) {
    return Math.min(size.width / view.w, size.height / view.h);
}

function worldAtClient(rect: DOMRect, view: ViewBox, clientX: number, clientY: number) {
    const scale = screenScale(rect, view);
    return {
        x: view.x + (clientX - rect.left - (rect.width - view.w * scale) / 2) / scale,
        y: view.y + (clientY - rect.top - (rect.height - view.h * scale) / 2) / scale,
    };
}

function badgeWidth(count: number) {
    return count ? Math.max(20, String(count).length * 7 + 10) + 5 : 0;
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

function estimateNodeLabelSize(text: string, compact = false): { w: number; h: number } {
    let w = compact ? 8 : 12;
    const scale = compact ? 0.76 : 1;
    const upper = text.toUpperCase();
    for (let i = 0; i < upper.length; i++) {
        const ch = upper[i];
        if (ch === " ") w += 6.5 * scale;
        else if (ch === "I" || ch === "1" || ch === "." || ch === "'") w += 7.0 * scale;
        else if (ch === "M" || ch === "W") w += 12.6 * scale;
        else w += 10.6 * scale;
    }
    return { w: Math.ceil(w), h: compact ? 17 : 20 };
}

function boxOverlapArea(a: ScreenBox, b: ScreenBox, pad = 0): number {
    const ox = Math.min(a.right + pad, b.right) - Math.max(a.left - pad, b.left);
    if (ox <= 0) return 0;
    const oy = Math.min(a.bottom + pad, b.bottom) - Math.max(a.top - pad, b.top);
    return oy > 0 ? ox * oy : 0;
}

export default function StarChartMap({
    isInModal,
    vb,
    setVb,
    selectedPlanetId,
    setSelectedPlanetId,
    selectedGroupKey,
    setSelectedGroupKey,
    steelPathMode,
    tauVisuals = false,
    planetFilter = isInMainMap,
    matchingNodeIds,
    nodeBadges,
    planetBadges,
    nodeProgress,
    onInspectPlanet,
}: {
    isInModal: boolean;
    vb: ViewBox;
    setVb: Dispatch<SetStateAction<ViewBox>>;
    selectedPlanetId: PlanetId | null;
    setSelectedPlanetId: Dispatch<SetStateAction<PlanetId | null>>;
    selectedGroupKey: string | null;
    setSelectedGroupKey: Dispatch<SetStateAction<string | null>>;
    steelPathMode: boolean;
    tauVisuals?: boolean;
    planetFilter?: (planet: StarChartPlanet) => boolean;
    matchingNodeIds?: ReadonlySet<string>;
    nodeBadges?: ReadonlyMap<string, readonly string[]>;
    planetBadges?: ReadonlyMap<string, readonly string[]>;
    nodeProgress?: ReadonlyMap<string, { done: boolean; lockReason?: string }>;
    onInspectPlanet?: (id: string) => void;
}) {
    const hasNodeProgress = nodeProgress !== undefined;
    const nodeCompletedMap = useTrackerStore((s) => hasNodeProgress ? EMPTY_NODE_COMPLETED : s.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETED);
    const spNodeCompletedMap = useTrackerStore((s) => hasNodeProgress ? EMPTY_NODE_COMPLETED : s.state.missions?.steelPathNodeCompleted ?? EMPTY_NODE_COMPLETED);
    const baseCompletedPrereqs = useTrackerStore((s) => hasNodeProgress ? EMPTY_NODE_COMPLETED : s.state.prereqs?.completed ?? EMPTY_NODE_COMPLETED);
    const railjackIntrinsics = useTrackerStore((s) => hasNodeProgress ? EMPTY_INTRINSICS : s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS);
    const inventoryCounts = useTrackerStore((s) => hasNodeProgress ? EMPTY_INTRINSICS : s.state.inventory?.counts ?? EMPTY_INTRINSICS);
    const masteryRank = useTrackerStore((s) => hasNodeProgress ? null : s.state.player?.masteryRank ?? null);
    const completedPrereqs = useMemo(
        () => hasNodeProgress ? EMPTY_NODE_COMPLETED : deriveCompletedMap(baseCompletedPrereqs, [], masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts),
        [hasNodeProgress, baseCompletedPrereqs, masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts],
    );
    // Merge prereq-derived completions with manually tracked ones.
    // Manual entries always win (so a user can un-check a derived node if desired).
    // In Steel Path mode there are no prereq derivations — everything is manual.
    const effectiveNodeCompletedMap = useMemo(() => {
        if (hasNodeProgress) return EMPTY_NODE_COMPLETED;
        if (steelPathMode) return spNodeCompletedMap;
        const derived: Record<string, boolean> = completedPrereqs[PR.VORS_PRIZE]
            ? { ...VORS_PRIZE_IMPLIES_COMPLETED }
            : {};
        for (const node of STAR_CHART_DATA.nodes) {
            if (node.nodeType === "junction" && completedPrereqs[node.id.replace(/^node:/, "")] === true) {
                derived[node.id] = true;
            }
        }
        return { ...derived, ...nodeCompletedMap };
    }, [hasNodeProgress, steelPathMode, completedPrereqs, nodeCompletedMap, spNodeCompletedMap]);

    // Derive which planets are unlocked from completed junctions.
    // Earth is the starting planet; Venus and Mercury have separate junctions.
    const unlockedPlanetIds = useMemo(
        () => hasNodeProgress ? undefined : getUnlockedStarChartDestinationIds(completedPrereqs, nodeCompletedMap),
        [hasNodeProgress, completedPrereqs, nodeCompletedMap],
    );

    const prefersReducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);
    const chartId = useId();
    const paintId = (id: string) => `${chartId}-${id}`;
    const paint = (id: string) => `url(#${paintId(id)})`;
    const quickJumpId = `${chartId}-jump`;
    const svgRef = useRef<SVGSVGElement | null>(null);
    const vbRef = useRef<ViewBox>(vb);
    useEffect(() => {
        vbRef.current = vb;
    }, [vb]);

    // Smooth zoom animation: lerp current vb toward a target vb.
    const zoomAnimTargetRef = useRef<ViewBox | null>(null);
    const zoomAnimRafRef = useRef<number | null>(null);

    const cancelZoomAnim = useCallback(() => {
        if (zoomAnimRafRef.current !== null) {
            cancelAnimationFrame(zoomAnimRafRef.current);
            zoomAnimRafRef.current = null;
        }
        zoomAnimTargetRef.current = null;
    }, []);

    useEffect(() => cancelZoomAnim, [cancelZoomAnim]);
    useEffect(() => {
        const target = zoomAnimTargetRef.current;
        if (!prefersReducedMotion || !target) return;
        cancelZoomAnim();
        setVb(target);
    }, [prefersReducedMotion, cancelZoomAnim, setVb]);

    function animateToVb(target: ViewBox) {
        if (prefersReducedMotion) {
            cancelZoomAnim();
            setVb(target);
            return;
        }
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
            if (Math.abs(nw - tgt.w) < 0.3 && Math.abs(nh - tgt.h) < 0.3 && Math.abs(nx - tgt.x) < 0.3 && Math.abs(ny - tgt.y) < 0.3) {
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

    const [svgSize, setSvgSize] = useState<{ w: number; h: number } | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [showLegend, setShowLegend] = useState(false);
    const [focusedTargetKey, setFocusedTargetKey] = useState<string | null>(null);
    const [quickJumpValue, setQuickJumpValue] = useState("");

    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
                setSvgSize((previous) => previous?.w === width && previous.h === height ? previous : { w: width, h: height });
            }
        });
        observer.observe(svg);
        return () => observer.disconnect();
    }, []);

    const scale = viewBoxToScale(vb);
    const reveal = smoothstep01(nodeRevealAlpha(scale));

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

    const nodesById = useMemo(() => new Map(STAR_CHART_DATA.nodes.map((node) => [node.id, node])), []);
    const visiblePlanets = useMemo(() => STAR_CHART_DATA.planets.filter(planetFilter).sort((a, b) => a.sortOrder - b.sortOrder), [planetFilter]);

    const nodeLockStateByPlanet = useMemo(() => {
        const out = new Map<string, Record<string, boolean>>();
        if (hasNodeProgress) return out;
        for (const { id } of visiblePlanets) {
            const groups = groupedByPlanet.get(id);
            if (!groups?.length) continue;
            const nodes = groups.flatMap((group) => nodesById.get(group.baseNodeId) ?? []);
            out.set(id, deriveStarChartNodeLockState(nodes, effectiveNodeCompletedMap, PLANET_ENTRY_NODE_IDS[id]));
        }
        return out;
    }, [hasNodeProgress, visiblePlanets, groupedByPlanet, nodesById, effectiveNodeCompletedMap]);

    const matchingGroups = useMemo(() => {
        if (!matchingNodeIds) return undefined;
        const matches = new Set<string>();
        for (const groups of groupedByPlanet.values()) {
            for (const group of groups) {
                if (matchingNodeIds.has(group.baseNodeId) || Object.values(group.kinds).some((ids) => ids?.some((id) => matchingNodeIds.has(id)))) {
                    matches.add(group.key);
                }
            }
        }
        return matches;
    }, [matchingNodeIds, groupedByPlanet]);

    // Computing a full frame for the Fortress's 50-hour orbit wastes work while idle.
    const [kuvaPhase, setKuvaPhase] = useState(() => (Date.now() % KUVA_PERIOD_MS) * KUVA_RAD_PER_MS);
    const hasKuvaFortress = visiblePlanets.some(({ id }) => id === "region:kuva_fortress");
    useEffect(() => {
        if (!hasKuvaFortress || prefersReducedMotion) return;
        const timer = window.setInterval(() => setKuvaPhase((Date.now() % KUVA_PERIOD_MS) * KUVA_RAD_PER_MS), 30_000);
        return () => window.clearInterval(timer);
    }, [hasKuvaFortress, prefersReducedMotion]);

    const overviewPlanets = useMemo((): PlanetLayout[] => {
        const out: PlanetLayout[] = [];

        for (const p of visiblePlanets) {
            const manual = MANUAL_POS[p.id];
            const angle = manual ? 0 : hashToUnitFloat(p.id) * Math.PI * 2;
            const radius = p.kind === "planet" ? 34 : 41;
            let x0 = manual?.x ?? 50 + Math.cos(angle) * radius;
            let y0 = manual?.y ?? 50 + Math.sin(angle) * radius;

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
    }, [visiblePlanets, kuvaPhase]);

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

    const overviewVbRef = useRef(scale <= 1.10 ? vb : tauVisuals ? TAU_OVERVIEW : visiblePlanets[0]?.id.endsWith("_proxima") ? PROXIMA_OVERVIEW : ORIGIN_OVERVIEW);
    useEffect(() => {
        if (!selectedPlanetId && scale <= 1.10 && !zoomAnimTargetRef.current) overviewVbRef.current = vb;
    }, [selectedPlanetId, scale, vb]);

    // The SVG owns gestures only within its bounds; the Quick Jump and workspace scroll normally.
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        const points = new Map<number, { x: number; y: number }>();
        let start: { x: number; y: number; view: ViewBox; distance: number; rect: DOMRect } | null = null;
        let pending: ViewBox | null = null;
        let frame: number | null = null;
        let dragging = false;

        function flush() {
            frame = null;
            if (!pending) return;
            vbRef.current = pending;
            setVb(pending);
            pending = null;
        }

        function schedule(view: ViewBox) {
            pending = view;
            frame ??= requestAnimationFrame(flush);
        }

        const begin = (event: PointerEvent) => {
            if (event.button !== 0 || points.size >= 2) return;
            const point = { x: event.clientX, y: event.clientY };
            const previous = points.values().next().value;
            points.set(event.pointerId, point);
            const view = pending ?? vbRef.current;
            const rect = svg.getBoundingClientRect();
            if (!previous) {
                suppressClickRef.current = false;
                start = { ...point, view, rect, distance: 0 };
                return;
            }
            cancelZoomAnim();
            suppressClickRef.current = true;
            dragging = true;
            setIsDragging(true);
            for (const id of points.keys()) svg.setPointerCapture(id);
            start = {
                x: (point.x + previous.x) / 2,
                y: (point.y + previous.y) / 2,
                distance: Math.max(1, Math.hypot(point.x - previous.x, point.y - previous.y)),
                view,
                rect,
            };
        };

        const move = (event: PointerEvent) => {
            if (!start || !points.has(event.pointerId)) return;
            const point = { x: event.clientX, y: event.clientY };
            points.set(event.pointerId, point);
            if (points.size === 2) {
                const iter = points.values();
                const a = iter.next().value!;
                const b = iter.next().value!;
                const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
                const anchor = worldAtClient(start.rect, start.view, start.x, start.y);
                const zoomed = vbZoomAt(start.view, anchor, start.distance / distance);
                const px = screenScale(start.rect, zoomed);
                schedule(clampViewBox({
                    ...zoomed,
                    x: zoomed.x - ((a.x + b.x) / 2 - start.x) / px,
                    y: zoomed.y - ((a.y + b.y) / 2 - start.y) / px,
                }));
                return;
            }
            const dx = point.x - start.x;
            const dy = point.y - start.y;
            if (!dragging) {
                if (dx * dx + dy * dy < 16) return;
                cancelZoomAnim();
                start.view = vbRef.current;
                suppressClickRef.current = true;
                dragging = true;
                setIsDragging(true);
                svg.setPointerCapture(event.pointerId);
            }
            const px = screenScale(start.rect, start.view);
            schedule(clampViewBox({ ...start.view, x: start.view.x - dx / px, y: start.view.y - dy / px }));
        };

        const end = (event: PointerEvent) => {
            if (event.type === "lostpointercapture" && event.target !== svg) return;
            if (!points.delete(event.pointerId)) return;
            const remaining = points.values().next().value;
            if (remaining) {
                start = { ...remaining, view: pending ?? vbRef.current, rect: svg.getBoundingClientRect(), distance: 0 };
                return;
            }
            start = null;
            dragging = false;
            setIsDragging(false);
            if (frame !== null) cancelAnimationFrame(frame);
            flush();
        };

        const wheel = (event: WheelEvent) => {
            if (!event.deltaY) return;
            event.preventDefault();
            cancelZoomAnim();
            const view = vbRef.current;
            const target = vbZoomAt(view, worldAtClient(svg.getBoundingClientRect(), view, event.clientX, event.clientY), event.deltaY < 0 ? 1 / 1.18 : 1.18);
            vbRef.current = target;
            setVb(target);
        };

        svg.addEventListener("pointerdown", begin);
        svg.addEventListener("pointermove", move);
        svg.addEventListener("pointerup", end);
        svg.addEventListener("pointercancel", end);
        svg.addEventListener("pointerleave", end);
        svg.addEventListener("lostpointercapture", end);
        svg.addEventListener("wheel", wheel, { passive: false });
        return () => {
            if (frame !== null) cancelAnimationFrame(frame);
            svg.removeEventListener("pointerdown", begin);
            svg.removeEventListener("pointermove", move);
            svg.removeEventListener("pointerup", end);
            svg.removeEventListener("pointercancel", end);
            svg.removeEventListener("pointerleave", end);
            svg.removeEventListener("lostpointercapture", end);
            svg.removeEventListener("wheel", wheel);
        };
    }, [cancelZoomAnim, setVb]);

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
        if (reveal <= 0.01) return [];
        return overviewPlanets.filter(({ planet }) => isSelectable(planet)).map((pl) => {
            const diskR = expandedRadiusByPlanetId.get(pl.planet.id) ?? pl.r;
            const data = planetNodeLayouts.get(pl.planet.id);
            return {
                planet: pl.planet,
                cx: pl.x,
                cy: pl.y,
                grownR: lerp(pl.r, diskR, reveal),
                layouts: data?.layouts ?? [],
                links: data?.links ?? [],
            };
        });
    }, [overviewPlanets, planetNodeLayouts, expandedRadiusByPlanetId, reveal]);

    const canInteractPlanetNodes = reveal > 0.18;

    function getTargetZoomDiskRadius(pid: PlanetId): number {
        const planet = visiblePlanets.find((candidate) => candidate.id === pid);
        if (tauVisuals && planet && isInTauMap(planet)) {
            return pid === NATAHGASA ? 6.2 : 6.4;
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
        setSelectedGroupKey(null);
        setSelectedPlanetId(null);
        animateToVb(overviewVbRef.current);
    }

    function inspectPlanet(id: PlanetId) {
        setSelectedPlanetId(id);
        setSelectedGroupKey(null);
        if (groupedByPlanet.get(id)?.length) zoomIntoPlanet(id);
        onInspectPlanet?.(id);
    }

    function inspectGroup(group: NodeGroup, jump = false) {
        setSelectedPlanetId(group.planetId);
        setSelectedGroupKey(group.key);
        if (jump) zoomIntoPlanet(group.planetId);
    }

    function activateTarget(event: MouseEvent<SVGGElement>, activate: () => void) {
        if (event.detail > 0 && suppressClickRef.current) return;
        event.currentTarget.focus({ preventScroll: true });
        activate();
    }

    function onTargetKeyDown(event: KeyboardEvent<SVGGElement>, activate: () => void) {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!event.repeat) activate();
            return;
        }
        const next = event.key === "ArrowRight" || event.key === "ArrowDown";
        const previous = event.key === "ArrowLeft" || event.key === "ArrowUp";
        if (!next && !previous && event.key !== "Home" && event.key !== "End") return;
        const svg = event.currentTarget.ownerSVGElement;
        if (!svg) return;
        const targets = Array.from(svg.querySelectorAll<SVGGElement>("[data-starchart-target]:not([aria-hidden='true'])"));
        const index = targets.indexOf(event.currentTarget);
        if (index < 0) return;
        event.preventDefault();
        const targetIndex = event.key === "Home" ? 0 : event.key === "End" ? targets.length - 1 : (index + (next ? 1 : -1) + targets.length) % targets.length;
        targets[targetIndex]?.focus({ preventScroll: true });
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

    const zoomedById = useMemo(() => new Map(zoomedPlanetLayers.map((layer) => [layer.planet.id, layer])), [zoomedPlanetLayers]);
    const visibleTargetKeys = useMemo(() => {
        const visible = new Set<string>();
        const inViewport = (x: number, y: number) => {
            if (!svgSize) return true;
            const p = projectWorldToOverlayPx({ x, y }, vb, svgSize);
            return p !== null && p.x >= 0 && p.y >= 0 && p.x <= svgSize.w && p.y <= svgSize.h;
        };
        for (const { planet, x, y } of overviewPlanets) {
            if (isSelectable(planet) && (!isFocusMode || selectedPlanetId === planet.id) && inViewport(x, y)) visible.add(planet.id);
        }
        if (canInteractPlanetNodes) {
            for (const layer of zoomedPlanetLayers) {
                if (isFocusMode && layer.planet.id !== selectedPlanetId) continue;
                for (const { group, ncx, ncy } of layer.layouts) {
                    if ((!matchingGroups || matchingGroups.has(group.key)) && inViewport(layer.cx + ncx * layer.grownR, layer.cy + ncy * layer.grownR)) visible.add(group.key);
                }
            }
        }
        return visible;
    }, [svgSize, vb, overviewPlanets, zoomedPlanetLayers, canInteractPlanetNodes, isFocusMode, selectedPlanetId, matchingGroups]);

    const tabbableKey = focusedTargetKey && visibleTargetKeys.has(focusedTargetKey)
        ? focusedTargetKey
        : selectedGroupKey && visibleTargetKeys.has(selectedGroupKey)
            ? selectedGroupKey
            : selectedPlanetId && visibleTargetKeys.has(selectedPlanetId)
                ? selectedPlanetId
                : visibleTargetKeys.values().next().value;

    const jumpTargets = useMemo(() => {
        const groups = new Map<string, NodeGroup>();
        for (const planet of visiblePlanets) {
            if (!isSelectable(planet)) continue;
            for (const group of groupedByPlanet.get(planet.id) ?? []) {
                if (!matchingGroups || matchingGroups.has(group.key)) groups.set(group.key, group);
            }
        }
        return groups;
    }, [visiblePlanets, groupedByPlanet, matchingGroups]);
    const jumpOptions = useMemo(() => visiblePlanets.filter(isSelectable).map((planet) => {
        const count = planetBadges?.get(planet.id)?.length ?? 0;
        return (
            <optgroup key={planet.id} label={planet.name}>
                <option value={planet.id}>{planet.name} overview{count ? ` (${count} live)` : ""}</option>
                {(groupedByPlanet.get(planet.id) ?? []).filter((group) => jumpTargets.has(group.key)).map((group) => {
                    const live = nodeBadges?.get(group.baseNodeId)?.length ?? 0;
                    return <option key={group.key} value={group.key}>{group.displayName} on {planet.name}{live ? ` (${live} live)` : ""}</option>;
                })}
            </optgroup>
        );
    }), [visiblePlanets, groupedByPlanet, jumpTargets, nodeBadges, planetBadges]);
    const availableJumpValue = jumpTargets.has(quickJumpValue) || visiblePlanets.some((planet) => planet.id === quickJumpValue && isSelectable(planet))
        ? quickJumpValue : "";
    const pixelsPerWorld = svgSize ? Math.min(svgSize.w / vb.w, svgSize.h / vb.h) : 1;

    const overviewPlanetLabelScreens = useMemo(() => {
        if (canInteractPlanetNodes || !svgSize) return [];
        const out: Array<{ id: string; x: number; y: number; text: string; opacity: number }> = [];
        const padPx = 10;
        const compact = svgSize.w < 520;
        const scalePx = Math.min(svgSize.w / vb.w, svgSize.h / vb.h);
        const diskBoxes: Array<{ id: string; box: ScreenBox; cx: number; cy: number; rPx: number }> = [];

        for (const pl of overviewPlanets) {
            const center = projectWorldToOverlayPx({ x: pl.x, y: pl.y }, vb, svgSize);
            if (!center) continue;
            const rPx = Math.max(6, pl.r * scalePx);
            if (center.x + rPx < 0 || center.x - rPx > svgSize.w || center.y + rPx < 0 || center.y - rPx > svgSize.h) continue;
            diskBoxes.push({
                id: pl.planet.id,
                cx: center.x,
                cy: center.y,
                rPx,
                box: { left: center.x - rPx, top: center.y - rPx, right: center.x + rPx, bottom: center.y + rPx },
            });
        }

        const diskById = new Map(diskBoxes.map((entry) => [entry.id, entry]));
        const placedBoxes: ScreenBox[] = [];
        const minX = 6;
        const maxX = Math.max(minX + 40, svgSize.w - 6);
        const minY = 14;
        const maxY = Math.max(minY + 30, svgSize.h - 14);

        // Place fixed planets first (top-to-bottom), then moving Kuva Fortress so it routes cleanly around neighbors.
        const ordered = [...overviewPlanets].sort((a, b) => {
            const aKuva = a.planet.id === "region:kuva_fortress" ? 1 : 0;
            const bKuva = b.planet.id === "region:kuva_fortress" ? 1 : 0;
            const da = diskById.get(a.planet.id);
            const db = diskById.get(b.planet.id);
            return (aKuva - bKuva) || ((da?.cy ?? 0) - (db?.cy ?? 0)) || ((da?.cx ?? 0) - (db?.cx ?? 0));
        });

        for (const pl of ordered) {
            const disk = diskById.get(pl.planet.id);
            if (!disk) continue;
            const count = planetBadges?.get(pl.planet.id)?.length ?? 0;
            const { w: textW, h } = estimateNodeLabelSize(pl.planet.name, compact);
            const totalW = textW + badgeWidth(count);
            const halfW = totalW / 2;
            const halfH = h / 2;
            const candidates: Array<{ x: number; y: number; bias: number }> = [
                { x: disk.cx, y: disk.cy - disk.rPx - padPx, bias: 0 },
                { x: disk.cx, y: disk.cy + disk.rPx + padPx + 2, bias: 1.5 },
                { x: disk.cx - disk.rPx - halfW - 6, y: disk.cy, bias: 2.5 },
                { x: disk.cx + disk.rPx + halfW + 6, y: disk.cy, bias: 2.5 },
                { x: disk.cx - halfW * 0.45, y: disk.cy - disk.rPx - padPx - 12, bias: 4 },
                { x: disk.cx + halfW * 0.45, y: disk.cy - disk.rPx - padPx - 12, bias: 4 },
                { x: disk.cx - halfW * 0.45, y: disk.cy + disk.rPx + padPx + 14, bias: 4.5 },
                { x: disk.cx + halfW * 0.45, y: disk.cy + disk.rPx + padPx + 14, bias: 4.5 },
                { x: disk.cx, y: disk.cy - disk.rPx - padPx - 20, bias: 6 },
                { x: disk.cx, y: disk.cy + disk.rPx + padPx + 22, bias: 6.5 },
            ];

            let best = candidates[0];
            let bestBox: ScreenBox = { left: best.x - halfW, top: best.y - halfH, right: best.x + halfW, bottom: best.y + halfH };
            let bestScore = Infinity;

            for (const cand of candidates) {
                const cx = clamp(cand.x, minX + halfW, Math.max(minX + halfW, maxX - halfW));
                const cy = clamp(cand.y, minY + halfH, Math.max(minY + halfH, maxY - halfH));
                const box: ScreenBox = { left: cx - halfW, top: cy - halfH, right: cx + halfW, bottom: cy + halfH };
                let score = cand.bias + Math.abs(cx - cand.x) * 0.05 + Math.abs(cy - cand.y) * 0.05;
                for (const other of diskBoxes) {
                    const ov = boxOverlapArea(box, other.box, 2);
                    if (ov > 0) score += 8_000 + ov * 10;
                }
                for (const placed of placedBoxes) {
                    const ov = boxOverlapArea(box, placed, 4);
                    if (ov > 0) score += 12_000 + ov * 12;
                }
                if (score < bestScore) {
                    bestScore = score;
                    best = { x: cx, y: cy, bias: cand.bias };
                    bestBox = box;
                    if (score < 0.5) break;
                }
            }

            placedBoxes.push(bestBox);
            out.push({
                id: pl.planet.id,
                x: best.x,
                y: best.y,
                text: pl.planet.name,
                opacity: 0.95 * overviewLayerOpacity,
            });
        }

        return out;
    }, [overviewPlanets, canInteractPlanetNodes, overviewLayerOpacity, planetBadges, vb, svgSize]);

    const isCompactPlanetMap = (svgSize?.w ?? Number.POSITIVE_INFINITY) < 520;

    const zoomedPlanetLabelScreens = useMemo(() => {
        if (!canInteractPlanetNodes) return [];
        const out: Array<{ id: string; x: number; y: number; text: string; opacity: number }> = [];
        const padPx = 12;

        for (const zl of zoomedPlanetLayers) {
            const isSelected = zl.planet.id === selectedPlanetId;
            if (isFocusMode && !isSelected) continue;
            const topPx = projectWorldToOverlayPx({ x: zl.cx, y: zl.cy - zl.grownR }, vb, svgSize);
            if (!topPx) continue;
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
    }, [zoomedPlanetLayers, canInteractPlanetNodes, isFocusMode, reveal, selectedPlanetId, unfocusedOpacity, vb, svgSize]);

    const nodeLabelScreens = useMemo(() => {
        if (!canInteractPlanetNodes || !svgSize || isDragging) return [];

        const out: Array<{
            key: string;
            planetId: string;
            nodeKey: string;
            x: number;
            y: number;
            text: string;
            placement: LabelPlacement;
            box: ScreenBox;
            badgeCount: number;
        }> = [];

        const scalePx = Math.min(svgSize.w / vb.w, svgSize.h / vb.h);
        const iconR = clamp(nodeDotR * scalePx * 1.45, 8, 18);
        const gap = iconR + 6;
        const titleByPlanetId = new Map(zoomedPlanetLabelScreens.map((t) => [t.id, t]));

        const visibleLayers = isFocusMode
            ? zoomedPlanetLayers.filter((zl) => zl.planet.id === selectedPlanetId)
            : zoomedPlanetLayers;

        for (const zl of visibleLayers) {
            if (!zl.layouts.length) continue;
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
                if (!px || px.x < -iconR || px.y < -iconR || px.x > svgSize.w + iconR || px.y > svgSize.h + iconR) continue;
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

            // Active node claims its label slot first; remaining nodes sort deterministically.
            nodeScreens.sort((a, b) => {
                const aActive = a.nd.group.key === selectedGroupKey ? 0 : 1;
                const bActive = b.nd.group.key === selectedGroupKey ? 0 : 1;
                return (aActive - bActive) || (a.px.y - b.px.y) || (a.px.x - b.px.x) || a.nd.group.key.localeCompare(b.nd.group.key);
            });

            const iconBoxes = nodeScreens.map((n) => n.iconBox);
            const placedBoxes: ScreenBox[] = [];
            const titleLabel = titleByPlanetId.get(zl.planet.id);
            const titleBox: ScreenBox | null = titleLabel
                ? (() => {
                    const halfW = (titleLabel.text.length * 11 + 16 + badgeWidth(planetBadges?.get(zl.planet.id)?.length ?? 0)) / 2;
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
                if (matchingGroups && !matchingGroups.has(nd.group.key)) continue;
                const text = nd.group.displayName;
                const badgeCount = nodeBadges?.get(nd.group.baseNodeId)?.length ?? 0;
                const { w: textWidth, h } = estimateNodeLabelSize(text, isCompactPlanetMap);
                const w = textWidth + badgeWidth(badgeCount);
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
                let bestLabelOverlap = false;
                let bestClipped = false;

                for (const cand of candidates) {
                    let score = cand.bias;
                    let labelOverlap = false;

                    for (const ib of iconBoxes) {
                        const ov = boxOverlapArea(cand.box, ib, 3);
                        if (ov > 0) score += 10_000 + ov * 10;
                    }
                    for (const pb of placedBoxes) {
                        const ov = boxOverlapArea(cand.box, pb, 4);
                        if (ov > 0) {
                            labelOverlap = true;
                            score += 10_000 + ov * 10;
                        }
                    }
                    if (titleBox) {
                        const ov = boxOverlapArea(cand.box, titleBox, 6);
                        if (ov > 0) {
                            labelOverlap = true;
                            score += 10_000 + ov * 10;
                        }
                    }
                    const clipped = cand.box.left < minBoundX || cand.box.right > maxBoundX || cand.box.top < minBoundY || cand.box.bottom > maxBoundY;
                    if (cand.box.left < minBoundX) score += 2_000 + (minBoundX - cand.box.left) * 20;
                    if (cand.box.right > maxBoundX) score += 2_000 + (cand.box.right - maxBoundX) * 20;
                    if (cand.box.top < minBoundY) score += 2_000 + (minBoundY - cand.box.top) * 20;
                    if (cand.box.bottom > maxBoundY) score += 2_000 + (cand.box.bottom - maxBoundY) * 20;

                    if (score < bestScore) {
                        bestScore = score;
                        best = cand;
                        bestLabelOverlap = labelOverlap;
                        bestClipped = clipped;
                        if (score < 1.0) break;
                    }
                }

                // Never render overlapping or clipped labels; every node stays selectable on canvas and in Quick Jump.
                if (bestLabelOverlap || (bestClipped && (isCompactPlanetMap || badgeCount > 0))) continue;
                if (badgeCount && bestScore >= 2_000) continue;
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
                    badgeCount,
                });
            }
        }

        return out;
    }, [zoomedPlanetLayers, zoomedPlanetLabelScreens, canInteractPlanetNodes, isCompactPlanetMap, isDragging, isFocusMode, selectedGroupKey, selectedPlanetId, vb, svgSize, nodeDotR, matchingGroups, nodeBadges, planetBadges]);

    return (
        <div
            data-starchart-canvas-root=""
            className={`flex w-full min-w-0 flex-col gap-2 ${isInModal ? "h-[clamp(24rem,68dvh,46rem)] min-h-[24rem]" : "h-[calc(100dvh-215px)] min-h-[540px]"}`}
        >
            <form className="flex min-w-0 flex-wrap items-center gap-2" onSubmit={(event) => {
                event.preventDefault();
                if (!availableJumpValue) return;
                const group = jumpTargets.get(availableJumpValue);
                if (group) inspectGroup(group, true);
                else inspectPlanet(availableJumpValue);
            }}>
                <label htmlFor={quickJumpId} className="text-xs font-semibold text-[color:var(--wf-text-strong)]">Quick Jump</label>
                <select
                    id={quickJumpId}
                    className="min-h-11 min-w-0 max-w-full flex-1 basis-36 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-sm text-[color:var(--wf-text-strong)]"
                    value={availableJumpValue}
                    onChange={(event) => setQuickJumpValue(event.target.value)}
                >
                    <option value="">Choose a destination or node</option>
                    {jumpOptions}
                </select>
                <button type="submit" className={`${CONTROL} disabled:opacity-50`} disabled={!availableJumpValue} onClick={(event) => event.currentTarget.focus({ preventScroll: true })}>Go</button>
            </form>
            <div className="wf-preserve-dark relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[#010412] select-none">
                <svg
                    ref={svgRef}
                    className="absolute inset-0 z-10 h-full w-full cursor-grab active:cursor-grabbing"
                    style={{ touchAction: "none" }}
                    viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
                    preserveAspectRatio="xMidYMid meet"
                    role="group"
                    aria-label="Star Chart map"
                    aria-describedby={`${chartId}-controls`}
                    onClick={(event) => {
                        if (event.target instanceof Element && event.target.closest('[data-clickable="true"]')) return;
                        if (event.detail > 0 && suppressClickRef.current) return;
                        setSelectedGroupKey(null);
                    }}
                >
                    <desc id={`${chartId}-controls`}>Arrow keys move between visible targets. Press Enter to inspect. Quick Jump reaches destinations and nodes outside the current view. Drag to pan or pinch and scroll to zoom.</desc>
                    <defs>
                        {/* Nebula background gradients */}
                        <radialGradient id={paintId("bg0")} cx="50%" cy="50%" r="70%">
                            <stop offset="0%" stopColor="rgba(20,40,110,0.24)" />
                            <stop offset="60%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>
                        <radialGradient id={paintId("bg1")} cx="20%" cy="38%" r="56%">
                            <stop offset="0%" stopColor="rgba(50,20,150,0.18)" />
                            <stop offset="52%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>
                        <radialGradient id={paintId("bg2")} cx="78%" cy="28%" r="54%">
                            <stop offset="0%" stopColor="rgba(20,60,170,0.16)" />
                            <stop offset="48%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>
                        <radialGradient id={paintId("bg3")} cx="60%" cy="74%" r="46%">
                            <stop offset="0%" stopColor="rgba(90,20,130,0.13)" />
                            <stop offset="44%" stopColor="rgba(2,6,23,0.0)" />
                        </radialGradient>

                        {/* Sun glow at chart centre */}
                        <radialGradient id={paintId("sunGlow")} cx="50%" cy="50%" r="50%">
                            <stop offset="0%"   stopColor="rgba(255,248,190,0.98)" />
                            <stop offset="30%"  stopColor="rgba(255,210,90,0.60)" />
                            <stop offset="65%"  stopColor="rgba(255,150,30,0.22)" />
                            <stop offset="100%" stopColor="rgba(255,100,0,0)" />
                        </radialGradient>

                        {/* Per-planet sphere gradients — highlight upper-left like a lit sphere */}
                        {visiblePlanets.map((p) => {
                            const col = PLANET_COLORS[p.id] ?? DEFAULT_PLANET_COLOR;
                            const gId = planetGradId(p.id);
                            return (
                                <radialGradient key={gId} id={paintId(gId)} cx="30%" cy="25%" r="72%">
                                    <stop offset="0%"   stopColor={col.light} stopOpacity={0.95} />
                                    <stop offset="48%"  stopColor={col.base}  stopOpacity={0.95} />
                                    <stop offset="100%" stopColor={col.dark}  stopOpacity={0.95} />
                                </radialGradient>
                            );
                        })}

                        {/* Soft circular vignette mask reused by all planet images.
                             maskContentUnits="objectBoundingBox" means x/y/w/h=0..1
                             maps to the exact bounding box of whatever element uses it,
                             so one mask definition works for every planet size. */}
                        <radialGradient id={paintId("sphereVignette")} cx="50%" cy="50%" r="50%" gradientUnits="objectBoundingBox">
                            <stop offset="68%" stopColor="white" stopOpacity="1" />
                            <stop offset="100%" stopColor="white" stopOpacity="0" />
                        </radialGradient>
                        <mask id={paintId("sphereVignetteMask")} maskContentUnits="objectBoundingBox">
                            <rect x="0" y="0" width="1" height="1" fill={paint("sphereVignette")} />
                        </mask>

                    </defs>

                    {/* ── Deep-space background ──────────────────────────────────── */}
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill="rgba(1,4,18,1)" />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill={paint("bg0")} />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill={paint("bg1")} />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill={paint("bg2")} />
                    <rect x={WORLD_MIN - 80} y={WORLD_MIN - 80} width={WORLD_MAX - WORLD_MIN + 160} height={WORLD_MAX - WORLD_MIN + 160} fill={paint("bg3")} />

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
                        <circle cx={MAP_CENTER.x} cy={MAP_CENTER.y} r={10} fill={paint("sunGlow")} />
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
                    <g aria-hidden="true" pointerEvents="none" opacity={overviewLayerOpacity}>
                        {overviewPlanets.map((pl) => {
                            const p = pl.planet;
                            const isSelected = p.id === selectedPlanetId;
                            const gId = planetGradId(p.id);
                            const imgUrl = planetImgUrl(p.id);
                            return (
                                <g key={p.id}>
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
                                            mask={imgUrl.endsWith(".svg") ? undefined : paint("sphereVignetteMask")}
                                        />
                                    ) : (
                                        <circle cx={pl.x} cy={pl.y} r={pl.r} fill={paint(gId)} stroke="rgba(180,200,230,0.55)" strokeWidth={circleStroke} />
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

                    {/* One stable target per destination, so focus returns after a mobile inspection. */}
                    {overviewPlanets.filter(({ planet }) => isSelectable(planet)).map((pl) => {
                        const { id, name } = pl.planet;
                        const visible = visibleTargetKeys.has(id);
                        const radius = zoomedById.get(id)?.grownR ?? pl.r;
                        const isSelected = selectedPlanetId === id;
                        return (
                            <g
                                key={`target-${id}`}
                                className="wf-star-map-focusable group cursor-pointer"
                                data-clickable="true"
                                data-starchart-target={id}
                                role="button"
                                tabIndex={tabbableKey === id ? 0 : -1}
                                aria-hidden={!visible || undefined}
                                aria-label={`Select ${name}`}
                                aria-description={planetBadges?.get(id)?.join("; ")}
                                aria-pressed={isSelected}
                                onFocus={() => setFocusedTargetKey(id)}
                                onClick={(event) => activateTarget(event, () => inspectPlanet(id))}
                                onKeyDown={(event) => onTargetKeyDown(event, () => inspectPlanet(id))}
                                pointerEvents={visible ? "auto" : "none"}
                            >
                                <circle cx={pl.x} cy={pl.y} r={Math.max(radius, Math.min(22 / pixelsPerWorld, radius * 1.65))} fill="transparent" />
                                <circle cx={pl.x} cy={pl.y} r={radius * 1.15} fill="none" stroke="var(--wf-focus-ring)" strokeWidth="2" vectorEffect="non-scaling-stroke" className="opacity-0 group-focus-visible:opacity-100" pointerEvents="none" />
                            </g>
                        );
                    })}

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
                                        <g aria-hidden="true" pointerEvents="none">
                                            {/* Planet image grows with grownR — gradient fallback for unmapped planets */}
                                            {(() => {
                                                const imgUrl = planetImgUrl(pid);
                                                return imgUrl ? (
                                                    <image
                                                        href={imgUrl}
                                                        x={zl.cx - zl.grownR} y={zl.cy - zl.grownR}
                                                        width={zl.grownR * 2} height={zl.grownR * 2}
                                                        preserveAspectRatio="xMidYMid meet"
                                                        mask={imgUrl.endsWith(".svg") ? undefined : paint("sphereVignetteMask")}
                                                    />
                                                ) : (
                                                    <circle cx={zl.cx} cy={zl.cy} r={zl.grownR} fill={paint(zGId)} />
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
                                            <g aria-hidden="true" opacity={0.90} pointerEvents="none">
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
                                                const progress = nodeProgress?.get(nd.group.baseNodeId);
                                                const isCompleted = progress?.done ?? Boolean(effectiveNodeCompletedMap[nd.group.baseNodeId]);
                                                const isTauMission = tauVisuals && isInTauMap(zl.planet);
                                                const topologyLocked = nodeLockStateByPlanet.get(pid)?.[nd.group.baseNodeId] === true;
                                                const planetLocked = !isTauMission && unlockedPlanetIds !== undefined && !unlockedPlanetIds.has(pid);
                                                const isLocked = !isCompleted && (progress ? Boolean(progress.lockReason) : topologyLocked || planetLocked);
                                                const isAvailable = !isCompleted && !isLocked;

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
                                                const visible = visibleTargetKeys.has(nd.group.key);
                                                const matches = !matchingGroups || matchingGroups.has(nd.group.key);
                                                const status = isCompleted ? "Completed" : isLocked ? progress?.lockReason ?? "Locked; details are available" : "Available";
                                                const activityLabels = nodeBadges?.get(nd.group.baseNodeId);

                                                // Keep Tau mission art for available nodes and use the same padlock wherever a node is locked.
                                                let shape: ReactNode;
                                                if (tauVisuals && isTauMission && !isLocked) {
                                                    const tauGlyph = tauMissionGlyph(nodesById.get(nd.group.baseNodeId)?.missionType ?? nd.group.displayName);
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
                                                        className="wf-star-map-focusable group cursor-pointer"
                                                        data-clickable="true"
                                                        data-starchart-target={nd.group.key}
                                                        role="button"
                                                        tabIndex={tabbableKey === nd.group.key ? 0 : -1}
                                                        aria-hidden={!visible || undefined}
                                                        aria-label={`${nd.group.displayName} on ${zl.planet.name}`}
                                                        aria-description={activityLabels?.length ? `${status}; ${activityLabels.join("; ")}` : status}
                                                        aria-pressed={isActive}
                                                        opacity={matches ? undefined : 0.19}
                                                        pointerEvents={visible ? "auto" : "none"}
                                                        onFocus={() => setFocusedTargetKey(nd.group.key)}
                                                        onClick={(event) => activateTarget(event, () => inspectGroup(nd.group))}
                                                        onKeyDown={(event) => onTargetKeyDown(event, () => inspectGroup(nd.group))}
                                                    >
                                                        {tauVisuals && <title>{nd.group.displayName}</title>}
                                                        <circle cx={acx} cy={acy} r={Math.max(r * 2, Math.min(22 / pixelsPerWorld, r * 2.5))} fill="transparent" />
                                                        <circle cx={acx} cy={acy} r={r * 1.55} fill="none" stroke="var(--wf-focus-ring)" strokeWidth="2" vectorEffect="non-scaling-stroke" className="opacity-0 group-focus-visible:opacity-100" pointerEvents="none" />
                                                        {shape}
                                                        {isCompleted && <path
                                                            d={`M${acx - r * 0.48},${acy}l${r * 0.33},${r * 0.37}l${r * 0.64},${-r * 0.76}`}
                                                            fill="none" stroke="var(--wf-text-strong)" strokeWidth={nodeStroke} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none"
                                                        />}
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

                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20">
                    {(canInteractPlanetNodes ? zoomedPlanetLabelScreens : overviewPlanetLabelScreens)
                        .filter((p) => !isCompactPlanetMap || overviewPlanets.length <= 7 || p.id === selectedPlanetId || planetBadges?.get(p.id)?.length)
                        .map((p) => {
                            const count = planetBadges?.get(p.id)?.length ?? 0;
                            const compactBadge = isCompactPlanetMap && overviewPlanets.length > 7 && p.id !== selectedPlanetId;
                            const textWidth = compactBadge ? 0 : estimateNodeLabelSize(p.text, isCompactPlanetMap).w;
                            const countWidth = badgeWidth(count);
                            const half = (textWidth + countWidth) / 2;
                            const x = svgSize ? clamp(p.x, half + 2, Math.max(half + 2, svgSize.w - half - 2)) : p.x;
                            const badgeBox = { left: x + half - countWidth, right: x + half, top: p.y - 10, bottom: p.y + 10 };
                            const canShowBadge = count > 0 && !overviewPlanets.some((other) => {
                                const center = projectWorldToOverlayPx(other, vb, svgSize);
                                if (!center) return false;
                                const r = (zoomedById.get(other.planet.id)?.grownR ?? other.r) * pixelsPerWorld;
                                return boxOverlapArea(badgeBox, { left: center.x - r, right: center.x + r, top: center.y - r, bottom: center.y + r }) > 0;
                            });
                            if (compactBadge && !canShowBadge) return null;
                            const badgeOpacity = p.id === selectedPlanetId ? 1 : p.opacity;
                            return (
                                <div
                                    key={p.id}
                                    className="absolute flex -translate-1/2 items-center gap-1 whitespace-nowrap"
                                    style={{
                                        left: x,
                                        top: p.y,
                                        transition: "none",
                                    }}
                                >
                                    {!compactBadge && <span
                                        data-label-kind="planet"
                                        data-planet-id={p.id}
                                        className={`wf-starchart-label uppercase [text-shadow:0_1px_3px_black,0_0_7px_black] ${isCompactPlanetMap ? "text-[10px] tracking-[0.14em]" : canInteractPlanetNodes ? "text-xs font-semibold tracking-[0.35em]" : "text-[11px] tracking-[0.35em]"}`}
                                        style={{ opacity: badgeOpacity, transition: "none" }}
                                    >{p.text}</span>}
                                    {canShowBadge && <span className={BADGE} style={{ opacity: badgeOpacity, transition: "none" }}>{count}</span>}
                                </div>
                            );
                        })}

                    {nodeLabelScreens.map((l) => {
                        const transform = l.placement === "left"
                            ? "translate(-100%, -50%)"
                            : l.placement === "above"
                                ? "translate(-50%, -100%)"
                                : l.placement === "below"
                                    ? "translate(-50%, 0%)"
                                    : "translate(0%, -50%)";
                        return (
                            <div key={l.key} className="absolute flex items-center gap-1 whitespace-nowrap" style={{ left: l.x, top: l.y, transform, transition: "none" }}>
                                <span
                                    data-label-kind="node"
                                    data-planet-id={l.planetId}
                                    data-node-key={l.nodeKey}
                                    data-placement={l.placement}
                                    data-label-box={`${Math.round(l.box.left)},${Math.round(l.box.top)},${Math.round(l.box.right)},${Math.round(l.box.bottom)}`}
                                    className={`wf-starchart-label uppercase [text-shadow:0_1px_3px_black,0_0_7px_black] ${isCompactPlanetMap ? "text-[10px] tracking-[0.08em]" : "text-[11px] tracking-[0.22em]"}`}
                                    style={{ opacity: clamp(reveal * 3.0, 0, 1), transition: "none" }}
                                >{l.text}</span>
                                {l.badgeCount > 0 && <span className={BADGE}>{l.badgeCount}</span>}
                            </div>
                        );
                    })}
                </div>

                {/* ── Bottom-right controls: Legend ──────────────────────────── */}
                <div className="absolute right-3 bottom-3 z-30 flex max-w-[calc(100%_-_1.5rem)] items-end gap-2">
                    {/* Collapsible legend panel */}
                    <div className="flex flex-col items-end gap-2">
                        {showLegend && (
                            <div id={`${chartId}-legend`} className="max-h-[45dvh] overflow-y-auto rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] px-4 py-3 text-xs text-[color:var(--wf-text)] backdrop-blur-sm">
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
                            type="button"
                            className={CONTROL}
                            aria-expanded={showLegend}
                            aria-controls={showLegend ? `${chartId}-legend` : undefined}
                            onClick={() => setShowLegend((v) => !v)}
                        >
                            {showLegend ? "Hide Legend" : "Legend"}
                        </button>
                    </div>

                </div>

                <div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-inspector)] px-2 py-1.5 text-xs text-[color:var(--wf-text)] tabular-nums">
                        {Math.round(scale * 100)}%
                    </span>
                    {([[-1, "+", "Zoom In"], [1, "−", "Zoom Out"]] as const).map(([direction, glyph, label]) => (
                        <button
                            key={label}
                            type="button"
                            className={`${CONTROL} pointer-events-auto text-base`}
                            onClick={() => {
                                cancelZoomAnim();
                                setVb((view) => vbZoomAt(view, { x: view.x + view.w / 2, y: view.y + view.h / 2 }, 1.18 ** direction));
                            }}
                            aria-label={label}
                            title={label}
                        >{glyph}</button>
                    ))}
                    {(selectedPlanetId !== null || scale > 1.15) && (
                        <button type="button" className={`${CONTROL} pointer-events-auto gap-1`} onClick={backToSystem} title="Return to system overview">
                            <span aria-hidden="true">←</span> Back to System
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
