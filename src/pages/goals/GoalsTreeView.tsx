// GoalsTreeView — zoomable/pannable tree canvas, tree node renderer, and styles.
// Extracted from Goals.tsx (Phase 5 decomposition).

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import type { ReactNode } from "react";
import type { RequirementBlueprint, RequirementPlanNode } from "../../domain/logic/sharedRequirementEngine";
import { getWfcdRequirementRecipes } from "../../domain/logic/sharedRequirementCatalog";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import { type ZoomState, safeInt, fmtI, clamp } from "./goalsUtils";
import { useTrackerStore } from "../../store/store";
import { openSearchDetailFromWorkspace } from "../../domain/search/searchDetailNavigation";
import { getSearchDetailRefForCatalogId } from "../../domain/search/catalogDetailRef";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { ItemAcquisitionMethods } from "../../components/acquisition/ItemAcquisitionMethods";

export function ZoomableTreeViewport(props: { children: ReactNode }) {
    const outerRef = useRef<HTMLDivElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);

    const [z, setZ] = useState<ZoomState>({ scale: 1, panX: 0, panY: 0 });

    const isPanningRef = useRef(false);
    const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
    const pinchRef = useRef<{
        active: boolean;
        startDist: number;
        startScale: number;
        startPanX: number;
        startPanY: number;
        startCenterX: number;
        startCenterY: number;
        pointerA: { id: number; x: number; y: number } | null;
        pointerB: { id: number; x: number; y: number } | null;
    }>({
        active: false,
        startDist: 0,
        startScale: 1,
        startPanX: 0,
        startPanY: 0,
        startCenterX: 0,
        startCenterY: 0,
        pointerA: null,
        pointerB: null
    });

    const transform = useMemo(() => {
        return `translate(${z.panX}px, ${z.panY}px) scale(${z.scale})`;
    }, [z.panX, z.panY, z.scale]);

    // Center the tree on open/resize based on content bounding box
    const recenterToContent = useCallback((targetScale?: number) => {
        const outer = outerRef.current;
        const content = contentRef.current;
        if (!outer || !content) return;

        const o = outer.getBoundingClientRect();

        // We need content "natural" size. Since content is transformed, use scrollWidth/Height of inner wrapper.
        const naturalW = content.scrollWidth;
        const naturalH = content.scrollHeight;

        const scale = clamp(typeof targetScale === "number" ? targetScale : 1, 0.25, 2.75);

        const panX = (o.width - naturalW * scale) / 2;
        const panY = (o.height - naturalH * scale) / 2;

        setZ({ scale, panX, panY });
    }, []);

    useEffect(() => {
        recenterToContent(1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        function onResize() {
            // Keep current scale, just re-center to viewport
            setZ((prev) => {
                const outer = outerRef.current;
                const content = contentRef.current;
                if (!outer || !content) return prev;

                const o = outer.getBoundingClientRect();
                const naturalW = content.scrollWidth;
                const naturalH = content.scrollHeight;

                const panX = (o.width - naturalW * prev.scale) / 2;
                const panY = (o.height - naturalH * prev.scale) / 2;

                return { ...prev, panX, panY };
            });
        }

        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    useEffect(() => {
        const root = outerRef.current;
        if (!root) return;

        function onWheel(e: WheelEvent) {
            // local zoom. On trackpads, ctrl+wheel is common. Also allow metaKey as fallback.
            if (!(e.ctrlKey || e.metaKey)) return;

            const viewport = outerRef.current;
            if (!viewport) return;

            e.preventDefault();

            setZ((prev) => {
                const nextScale = clamp(prev.scale * (e.deltaY < 0 ? 1.1 : 0.9), 0.25, 2.75);

                const rect = viewport.getBoundingClientRect();
                const px = e.clientX - rect.left;
                const py = e.clientY - rect.top;

                const scaleRatio = nextScale / prev.scale;
                const nextPanX = px - (px - prev.panX) * scaleRatio;
                const nextPanY = py - (py - prev.panY) * scaleRatio;

                return { scale: nextScale, panX: nextPanX, panY: nextPanY };
            });
        }

        root.addEventListener("wheel", onWheel, { passive: false });
        return () => root.removeEventListener("wheel", onWheel as EventListener);
    }, []);

    useEffect(() => {
        const root = outerRef.current;
        if (!root) return;

        function setPointer(elm: Element, e: PointerEvent) {
            try {
                elm.setPointerCapture(e.pointerId);
            } catch {
                // ignore
            }
        }

        function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            return Math.sqrt(dx * dx + dy * dy);
        }

        function onPointerDown(e: PointerEvent) {
            const viewport = outerRef.current;
            if (!viewport) return;

            // Only pan/zoom when interacting with background/viewport, not buttons/inputs.
            // But we still allow starting on non-interactive parts of nodes.
            const target = e.target as HTMLElement | null;
            const isInteractive =
                !!target?.closest?.("button, a, input, textarea, select, [role='button']") ||
                target?.getAttribute?.("data-wf-no-pan") === "true";
            if (isInteractive) return;

            e.preventDefault();

            setPointer(viewport, e);

            // track pointers for pinch
            const p = pinchRef.current;

            if (!p.pointerA) {
                p.pointerA = { id: e.pointerId, x: e.clientX, y: e.clientY };
            } else if (!p.pointerB && p.pointerA.id !== e.pointerId) {
                p.pointerB = { id: e.pointerId, x: e.clientX, y: e.clientY };

                const d = distance(p.pointerA, p.pointerB);
                const cx = (p.pointerA.x + p.pointerB.x) / 2;
                const cy = (p.pointerA.y + p.pointerB.y) / 2;

                p.active = true;
                p.startDist = d;
                p.startScale = z.scale;
                p.startPanX = z.panX;
                p.startPanY = z.panY;
                p.startCenterX = cx;
                p.startCenterY = cy;

                isPanningRef.current = false;
                return;
            }

            // single-pointer pan
            isPanningRef.current = true;
            panStartRef.current = { x: e.clientX, y: e.clientY, panX: z.panX, panY: z.panY };
        }

        function onPointerMove(e: PointerEvent) {
            const p = pinchRef.current;

            if (p.pointerA && p.pointerA.id === e.pointerId) {
                p.pointerA = { ...p.pointerA, x: e.clientX, y: e.clientY };
            } else if (p.pointerB && p.pointerB.id === e.pointerId) {
                p.pointerB = { ...p.pointerB, x: e.clientX, y: e.clientY };
            }

            if (p.active && p.pointerA && p.pointerB) {
                e.preventDefault();

                const d = distance(p.pointerA, p.pointerB);
                const cx = (p.pointerA.x + p.pointerB.x) / 2;
                const cy = (p.pointerA.y + p.pointerB.y) / 2;

                const nextScale = clamp(p.startScale * (d / Math.max(1, p.startDist)), 0.25, 2.75);

                // zoom about the pinch center, but using the start state as base
                const outer = outerRef.current;
                if (!outer) return;

                const rect = outer.getBoundingClientRect();
                const px = cx - rect.left;
                const py = cy - rect.top;

                const scaleRatio = nextScale / p.startScale;
                const nextPanX = px - (px - p.startPanX) * scaleRatio;
                const nextPanY = py - (py - p.startPanY) * scaleRatio;

                setZ({ scale: nextScale, panX: nextPanX, panY: nextPanY });
                return;
            }

            if (!isPanningRef.current) return;

            e.preventDefault();

            const start = panStartRef.current;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;

            setZ((prev) => ({ ...prev, panX: start.panX + dx, panY: start.panY + dy }));
        }

        function onPointerUp(e: PointerEvent) {
            const p = pinchRef.current;

            if (p.pointerA && p.pointerA.id === e.pointerId) p.pointerA = null;
            if (p.pointerB && p.pointerB.id === e.pointerId) p.pointerB = null;

            if (!p.pointerA || !p.pointerB) {
                p.active = false;
            }

            isPanningRef.current = false;
        }

        root.addEventListener("pointerdown", onPointerDown);
        root.addEventListener("pointermove", onPointerMove);
        root.addEventListener("pointerup", onPointerUp);
        root.addEventListener("pointercancel", onPointerUp);

        return () => {
            root.removeEventListener("pointerdown", onPointerDown);
            root.removeEventListener("pointermove", onPointerMove);
            root.removeEventListener("pointerup", onPointerUp);
            root.removeEventListener("pointercancel", onPointerUp);
        };
    }, [z.panX, z.panY, z.scale]);

    return (
        <div className="relative h-full w-full overflow-hidden select-none" ref={outerRef} style={{ touchAction: "none" }}>
            <div className="absolute left-3 top-3 z-10 flex items-center gap-2">
                <button
                    className="min-h-9 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                    onClick={() =>
                        setZ((prev) => ({ ...prev, scale: clamp(prev.scale / 1.1, 0.25, 2.75) }))
                    }
                    aria-label="Zoom out"
                    data-wf-no-pan="true"
                >
                    −
                </button>

                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-muted)]">
                    {Math.round(z.scale * 100)}%
                </div>

                <button
                    className="min-h-9 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                    onClick={() =>
                        setZ((prev) => ({ ...prev, scale: clamp(prev.scale * 1.1, 0.25, 2.75) }))
                    }
                    aria-label="Zoom in"
                    data-wf-no-pan="true"
                >
                    +
                </button>

                <button
                    className="ml-2 min-h-9 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                    onClick={() => recenterToContent(1)}
                    data-wf-no-pan="true"
                >
                    Reset Zoom
                </button>

                <div className="ml-2 hidden sm:block text-[11px] text-[color:var(--wf-text-dim)]">
                    Drag to pan · Pinch to zoom · Ctrl+wheel to zoom
                </div>
            </div>

            <div
                className="absolute left-0 top-0"
                style={{
                    transform,
                    transformOrigin: "0 0"
                }}
            >
                <div ref={contentRef}>{props.children}</div>
            </div>
        </div>
    );
}

export function TreeStyles() {
    return (
        <style>{`
/* Container */
.wf-tree-overlay {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(0, 0, 0, 0.72);
    backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;

    /* Use safe-area + small margin so it feels "full screen" but still not edge-to-edge harsh */
    padding:
        max(8px, env(safe-area-inset-top))
        max(8px, env(safe-area-inset-right))
        max(8px, env(safe-area-inset-bottom))
        max(8px, env(safe-area-inset-left));
}

/* Nearly full-screen, fully responsive to viewport size */
.wf-tree-modal {
    width: 100%;
    height: 100%;

    border: 1px solid var(--wf-border-strong);
    background: var(--wf-surface-dialog);
    border-radius: 16px;
    box-shadow: var(--wf-shadow-overlay);
    overflow: hidden;

    display: flex;
    flex-direction: column;
}

.wf-tree-modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--wf-border-subtle);
}
.wf-tree-modal-title {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.wf-tree-modal-title .t1 {
    font-size: 14px;
    font-weight: 700;
    color: var(--wf-text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.wf-tree-modal-title .t2 {
    font-size: 12px;
    color: var(--wf-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.wf-tree-modal-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}
.wf-tree-modal-body {
    flex: 1;
    overflow: hidden; /* IMPORTANT: viewport handles overflow */
    padding: 0;
}

/* Tree layout */
.wf-tree-root {
    padding: 18px;
    --wf-gap-x: 26px;   /* sibling spacing */
    --wf-gap-y: 22px;   /* vertical spacing between levels */
    --wf-line: var(--wf-border-strong);
}

/* Each UL lays out children as a row */
.wf-tree-ul {
    display: flex;
    align-items: flex-start;
    justify-content: center;
    gap: var(--wf-gap-x);
    position: relative;
    margin: 0;
    padding: 0;
}

/* For child rows: add space above for the row connector + child stems */
.wf-tree-ul.wf-tree-ul-children {
    margin-top: var(--wf-gap-y);
    padding-top: var(--wf-gap-y);
}

/* Horizontal connector across the child row */
.wf-tree-ul.wf-tree-ul-children::before {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    border-top: 1px solid var(--wf-line);
}

/* LI is a column: node then its children */
.wf-tree-li {
    list-style: none;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
}

/* Vertical stem from the child-row horizontal line down to the child node */
.wf-tree-ul.wf-tree-ul-children > .wf-tree-li {
    padding-top: var(--wf-gap-y);
}
.wf-tree-ul.wf-tree-ul-children > .wf-tree-li::before {
    content: "";
    position: absolute;
    top: 0;
    left: 50%;
    height: var(--wf-gap-y);
    border-left: 1px solid var(--wf-line);
    transform: translateX(-50%);
}

/* Vertical stem from a parent node down to its child-row horizontal line (only when open) */
.wf-tree-li.wf-tree-li-has-children > .wf-tree-node::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: calc(var(--wf-gap-y) * -1);
    height: var(--wf-gap-y);
    border-left: 1px solid var(--wf-line);
    transform: translateX(-50%);
}

/* Node bubble */
.wf-tree-node {
    position: relative;
    border: 1px solid var(--wf-border-subtle);
    background: var(--wf-surface-1);
    border-radius: 16px;
    padding: 12px 14px;
    min-width: 260px;
    max-width: min(360px, 78vw);
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    gap: 12px;
    align-items: start;
    user-select: none;
    box-shadow: var(--wf-shadow-panel);
}
.wf-tree-node-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--wf-text-strong);
    line-height: 1.3;
}
.wf-tree-node-main {
    min-width: 0;
}
.wf-tree-node-subtitle {
    margin-top: 4px;
    font-size: 11px;
    color: var(--wf-text-muted);
}
.wf-tree-node-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
}
.wf-tree-node-stat {
    min-width: 72px;
    border-radius: 12px;
    border: 1px solid var(--wf-border-subtle);
    background: var(--wf-surface-soft);
    padding: 8px 10px;
}
.wf-tree-node-stat-label {
    display: block;
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--wf-text-dim);
}
.wf-tree-node-stat-value {
    display: block;
    margin-top: 4px;
    font-size: 15px;
    font-weight: 700;
    line-height: 1;
    color: var(--wf-text-strong);
}
.wf-tree-node-stat-need {
    border-color: var(--wf-border-strong);
}
.wf-tree-node-stat-have {
    border-color: var(--wf-success);
    background: var(--wf-success-soft);
}
.wf-tree-node-stat-rem {
    border-color: var(--wf-warning);
    background: var(--wf-warning-soft);
}
.wf-tree-node-stat-rem.is-clear {
    border-color: var(--wf-success);
    background: var(--wf-success-soft);
}
.wf-tree-node-stat-rem .wf-tree-node-stat-value {
    color: var(--wf-warning);
}
.wf-tree-node-stat-rem.is-clear .wf-tree-node-stat-value {
    color: var(--wf-success);
}
.wf-tree-node-btn {
    height: 32px;
    width: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 10px;
    border: 1px solid var(--wf-border-strong);
    background: var(--wf-surface-input);
    color: var(--wf-text);
    user-select: none;
}
.wf-tree-node-btn:hover {
    background: var(--wf-hover);
}

/* On very small screens, shrink nodes a bit */
@media (max-width: 520px) {
    .wf-tree-node {
        min-width: 200px;
        max-width: 86vw;
        grid-template-columns: 32px minmax(0, 1fr);
    }
}
        `}</style>
    );
}

type BlueprintConsumption = RequirementBlueprint["consumption"];

function getPlannedRecipe(node: RequirementPlanNode) {
    return node.recipeId
        ? getWfcdRequirementRecipes()[node.itemId]?.find((recipe) => recipe.id === node.recipeId)
        : undefined;
}

function getTreeStatusLabel(node: RequirementPlanNode): string {
    switch (node.status) {
        case "complete": return "Owned";
        case "craftable-now": return node.action === "craft" ? "Ready to craft" : "Covered by plan";
        case "pending": return node.action === "none" ? "Pending craft" : "Waiting on inputs";
        case "missing-inputs": return node.action === "acquire" && node.children.length === 0 ? "To acquire" : "Inputs not ready";
        case "acquisition-unknown": return "Requirements unconfirmed";
        case "progression-locked": return "Progression locked";
        case "unavailable": return "Unavailable";
        case "internal": return "Internal record";
        case "cycle": return "Recipe cycle";
        case "work-limit": return "Plan limit reached";
    }
}

const BLUEPRINT_LABELS: Record<BlueprintConsumption, string> = {
    consumed: "Blueprint · Consumed",
    reusable: "Blueprint · Reusable",
    unknown: "Blueprint · Consumption unknown",
};

function InspectorTreeNode({ node, depth = 0 }: { node: RequirementPlanNode; depth?: number }) {
    const [expanded, setExpanded] = useState(depth < 1);
    const hasChildren = node.children.length > 0;
    const statusLabel = getTreeStatusLabel(node);
    return (
        <li className="list-none">
            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                <div className="flex min-w-0 items-start gap-2">
                    {hasChildren ? (
                        <button type="button" className="min-h-8 min-w-8 shrink-0 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text)]" aria-expanded={expanded} aria-label={`${expanded ? "Collapse" : "Expand"} ${node.name}`} onClick={() => setExpanded((value) => !value)}>{expanded ? "▾" : "▸"}</button>
                    ) : <span className="min-w-8" aria-hidden="true" />}
                    <CatalogThumb catalogId={node.itemId} name={node.name} size={depth === 0 ? "sm" : "xs"} className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{node.name}</div>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5 text-[color:var(--wf-text-muted)]">{statusLabel}</span>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5 font-mono tabular-nums text-[color:var(--wf-text-dim)]">
                                Need {fmtI(node.requested)} · Have {fmtI(node.owned)}{node.pending > 0 ? ` · In Foundry ${fmtI(node.pending)}` : ""} · Left {fmtI(node.remaining - node.pending)}
                            </span>
                        </div>
                    </div>
                </div>
            </div>
            {expanded && hasChildren ? <ul className="ml-4 mt-2 space-y-2 border-l border-[color:var(--wf-border-subtle)] pl-3">{node.children.map((child, index) => <InspectorTreeNode key={`${child.itemId}:${index}`} node={child} depth={depth + 1} />)}</ul> : null}
        </li>
    );
}

type ShoppingEntry = {
    itemId: string;
    name: string;
    required: number;
    owned: number;
    pending: number;
    missing: number;
    sourceHint?: string;
};

function collectShoppingList(root: RequirementPlanNode): ShoppingEntry[] {
    const byId = new Map<string, ShoppingEntry>();
    const reusableById = new Map<string, ShoppingEntry>();
    const visit = (parent: RequirementPlanNode) => {
        const recipe = getPlannedRecipe(parent);
        parent.children.forEach((node, index) => {
            // Recipe children begin with the selected recipe's exact blueprint nodes.
            const blueprint = recipe?.blueprints[index];
            const consumption = blueprint?.itemId === node.itemId ? blueprint.consumption : undefined;
            if (consumption || (node.children.length === 0 && node.action !== "craft")) {
                const reusable = consumption === "reusable";
                const entries = reusable ? reusableById : byId;
                let entry = entries.get(node.itemId);
                if (!entry) {
                    entry = { itemId: node.itemId, name: node.name, required: 0, owned: 0, pending: 0, missing: 0 };
                    entries.set(node.itemId, entry);
                }
                entry.required = reusable ? Math.max(entry.required, node.requested) : entry.required + node.requested;
                entry.owned = reusable ? Math.max(entry.owned, node.owned) : entry.owned + node.owned;
                entry.pending = reusable ? Math.max(entry.pending, node.pending) : entry.pending + node.pending;
                entry.missing = reusable ? Math.max(entry.missing, node.remainingToPlan) : entry.missing + node.remainingToPlan;
                entry.sourceHint ??= node.sources[0]?.label;
            }
            if (node.children.length > 0) visit(node);
        });
    };
    visit(root);
    for (const entry of reusableById.values()) {
        const consumed = byId.get(entry.itemId);
        if (!consumed) {
            byId.set(entry.itemId, entry);
        } else {
            consumed.required += entry.required;
            consumed.owned += entry.owned;
            consumed.pending += entry.pending;
            consumed.missing += entry.missing;
            consumed.sourceHint ??= entry.sourceHint;
        }
    }
    return Array.from(byId.values()).sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name));
}

function collectTreePaths(root: RequirementPlanNode): string[] {
    const paths: string[] = [];
    const visit = (node: RequirementPlanNode, path: string) => {
        if (node.children.length > 0) paths.push(path);
        node.children.forEach((child, index) => visit(child, `${path}.${index}`));
    };
    visit(root, "0");
    return paths;
}

function openCatalogDetail(itemId: string): void {
    const ref = getSearchDetailRefForCatalogId(itemId as CatalogId);
    if (ref) openSearchDetailFromWorkspace(ref);
}

function CraftingTreeRow(props: {
    node: RequirementPlanNode;
    blueprintConsumption?: BlueprintConsumption;
    path: string;
    depth: number;
    expandedPaths: Set<string>;
    onToggle: (path: string) => void;
}) {
    const { node, blueprintConsumption, path, depth, expandedPaths, onToggle } = props;
    const expanded = expandedPaths.has(path);
    const completion = node.requested > 0 ? Math.round((node.owned / node.requested) * 100) : 100;
    const complete = node.status === "complete";
    const ready = complete || node.status === "craftable-now";
    const waiting = node.status === "pending";
    const blocked = !ready && !waiting && node.status !== "missing-inputs";
    const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(node.itemId as CatalogId));
    const recipe = getPlannedRecipe(node);
    const context = blueprintConsumption ? BLUEPRINT_LABELS[blueprintConsumption]
        : recipe?.outputQuantity != null ? `Recipe · ${fmtI(recipe.outputQuantity)} per craft`
            : node.action === "acquire" ? "Acquisition" : undefined;

    return (
        <>
            <article
                aria-label={node.name}
                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-3 sm:px-4"
                style={{ marginLeft: `${Math.min(depth, 5) * 1.1}rem` }}
            >
                <div className="flex min-w-0 items-start gap-2.5">
                    {node.children.length > 0 ? (
                        <button
                            type="button"
                            onClick={() => onToggle(path)}
                            aria-expanded={expanded}
                            aria-label={`${expanded ? "Collapse" : "Expand"} ${node.name}`}
                            className="min-h-10 min-w-10 shrink-0 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        >
                            {expanded ? "▾" : "▸"}
                        </button>
                    ) : (
                        <span className="min-w-10 shrink-0" aria-hidden="true" />
                    )}
                    <CatalogThumb catalogId={node.itemId} name={node.name} size={depth === 0 ? "sm" : "xs"} className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            {canOpenDetail ? (
                                <button
                                    type="button"
                                    onClick={() => openCatalogDetail(node.itemId)}
                                    className="max-w-full truncate text-left text-sm font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                                >
                                    {node.name}
                                </button>
                            ) : (
                                <div className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{node.name}</div>
                            )}
                            <span
                                className={[
                                    "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                    ready ? "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : waiting ? "border-[color:var(--wf-info)]/50 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                                            : blocked ? "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                                : "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
                                ].join(" ")}
                            >
                                {getTreeStatusLabel(node)}
                            </span>
                        </div>
                        {context ? <div className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">{context}</div> : null}
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                            <span>Need {fmtI(node.requested)}</span>
                            <span>Have {fmtI(node.owned)}</span>
                            {node.pending > 0 ? <span>In Foundry {fmtI(node.pending)}</span> : null}
                            <span title="Not yet owned or in Foundry" className={node.remaining > node.pending ? "text-[color:var(--wf-warning)]" : undefined}>
                                Left {fmtI(node.remaining - node.pending)}
                            </span>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]">
                            <div
                                className={complete ? "h-full rounded-full bg-[color:var(--wf-success)] transition-[width]" : "h-full rounded-full bg-[color:var(--wf-progress-fill)] transition-[width]"}
                                style={{ width: `${completion}%` }}
                            />
                        </div>
                        {node.uncertainties.map((note) => (
                            <div key={note} className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">{note}</div>
                        ))}
                    </div>
                </div>
            </article>
            {expanded && node.children.length > 0 ? (
                <div className="mt-2 space-y-2">
                    {node.children.map((child, index) => {
                        const blueprint = recipe?.blueprints[index];
                        return <CraftingTreeRow
                            key={`${child.itemId}:${index}`}
                            node={child}
                            blueprintConsumption={blueprint?.itemId === child.itemId ? blueprint.consumption : undefined}
                            path={`${path}.${index}`}
                            depth={depth + 1}
                            expandedPaths={expandedPaths}
                            onToggle={onToggle}
                        />;
                    })}
                </div>
            ) : null}
        </>
    );
}

export function CraftingTreeModal({ title, inactivePreview, root, onClose }: {
    title: string;
    inactivePreview: boolean;
    root: RequirementPlanNode;
    onClose: () => void;
}) {
    const setCount = useTrackerStore((state) => state.setCount);
    const inventoryCounts = useTrackerStore((state) => state.state.inventory.counts);
    const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(["0"]));
    const shopping = useMemo(() => collectShoppingList(root), [root]);
    const missingCount = useMemo(() => shopping.reduce((count, entry) => count + Number(entry.missing > 0), 0), [shopping]);
    const allPaths = useMemo(() => collectTreePaths(root), [root]);
    const canOpenRootDetail = Boolean(getSearchDetailRefForCatalogId(root.itemId as CatalogId));

    useEffect(() => {
        const previousOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = "hidden";
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.documentElement.style.overflow = previousOverflow;
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [onClose]);

    const togglePath = useCallback((path: string) => setExpandedPaths((previous) => {
        const next = new Set(previous);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
    }), []);
    const openAll = useCallback(() => setExpandedPaths(new Set(allPaths)), [allPaths]);
    const closeAll = useCallback(() => setExpandedPaths(new Set()), []);

    return (
        <>
        <TreeStyles />
        <div
            className="fixed inset-0 z-[65] flex items-center justify-center p-2 sm:p-4 lg:p-6"
            role="presentation"
            onClick={onClose}
        >
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
            <section
                role="dialog"
                aria-modal="true"
                aria-label={`${title} crafting tree`}
                className="relative z-10 flex max-h-[88dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)]"
                onClick={(event) => event.stopPropagation()}
            >
                <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] px-4 py-3 sm:px-5">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                        <CatalogThumb catalogId={root.itemId} name={title} size="md" />
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate text-base font-semibold text-[color:var(--wf-text-strong)]">{title} · Crafting Tree</h2>
                            <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                {inactivePreview ? "Inactive goal preview · standalone stock" : "Stock allocated across active goals"}
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {canOpenRootDetail ? (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    openCatalogDetail(root.itemId);
                                }}
                                className="min-h-10 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:brightness-105"
                            >
                                Open in Codex Dossier
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={onClose}
                            className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        >
                            Close
                        </button>
                    </div>
                </header>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-5">
                    <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 sm:p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">Still Needed</div>
                                <div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                    {missingCount > 0
                                        ? `${fmtI(missingCount)} item${missingCount === 1 ? "" : "s"} still needed`
                                        : getTreeStatusLabel(root)}
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={openAll}
                                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                >
                                    Expand All
                                </button>
                                <button
                                    type="button"
                                    onClick={closeAll}
                                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                >
                                    Collapse All
                                </button>
                            </div>
                        </div>

                        {shopping.length > 0 ? (
                            <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {shopping.map((entry) => {
                                    const actualOwned = safeInt(inventoryCounts?.[entry.itemId] ?? 0, 0);
                                    const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(entry.itemId as CatalogId));
                                    return (
                                        <article key={entry.itemId} aria-label={`${entry.name} inventory`} className="min-w-0 max-w-full overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <CatalogThumb catalogId={entry.itemId} name={entry.name} size="sm" />
                                                    {canOpenDetail ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => openCatalogDetail(entry.itemId)}
                                                            className="min-w-0 truncate text-left text-xs font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                                                        >
                                                            {entry.name}
                                                        </button>
                                                    ) : (
                                                        <span className="min-w-0 truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">{entry.name}</span>
                                                    )}
                                                </div>
                                                <span className={entry.missing > 0 ? "shrink-0 text-xs font-semibold text-[color:var(--wf-warning)]" : "shrink-0 text-xs font-semibold text-[color:var(--wf-success)]"}>
                                                    {entry.missing > 0 ? `${fmtI(entry.missing)} needed` : "Covered"}
                                                </span>
                                            </div>
                                            <div className="mt-1 text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                                Owned {fmtI(entry.owned)} / {fmtI(entry.required)}
                                                {entry.pending > 0 ? ` · Pending ${fmtI(entry.pending)}` : ""}
                                            </div>
                                            {entry.sourceHint ? (
                                                <div className="mt-1 truncate text-[10px] text-[color:var(--wf-text-dim)]">Source: {entry.sourceHint}</div>
                                            ) : null}
                                            <div className="mt-2 flex items-center justify-end gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => setCount(entry.itemId, Math.max(0, actualOwned - 1))}
                                                    disabled={actualOwned <= 0}
                                                    aria-label={`Decrease owned ${entry.name}`}
                                                    className="min-h-10 min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40"
                                                >
                                                    −
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setCount(entry.itemId, actualOwned + 1)}
                                                    aria-label={`Increase owned ${entry.name}`}
                                                    className="min-h-10 min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                                >
                                                    +
                                                </button>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        ) : null}
                    </section>

                    <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 sm:p-4">
                        <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">Component Tree</div>
                        <div className="space-y-2">
                            <CraftingTreeRow
                                node={root}
                                path="0"
                                depth={0}
                                expandedPaths={expandedPaths}
                                onToggle={togglePath}
                            />
                        </div>
                    </section>

                    <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 sm:p-4">
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">Acquisition Routes</div>
                        <ItemAcquisitionMethods catalogId={root.itemId as CatalogId} defaultExpanded />
                    </section>
                </div>
            </section>
        </div>
        </>
    );
}
export function GoalTreeInspector({ root }: { root: RequirementPlanNode }) {
    const shared = useMemo(() => {
        const byId = new Map<string, { itemId: string; name: string; remaining: number }>();
        const visit = (node: RequirementPlanNode, isRoot: boolean) => {
            if (!isRoot && node.remaining > 0) {
                const current = byId.get(node.itemId);
                byId.set(node.itemId, { itemId: node.itemId, name: node.name, remaining: (current?.remaining ?? 0) + node.remaining });
            }
            node.children.forEach((child) => visit(child, false));
        };
        visit(root, true);
        return Array.from(byId.values()).sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name)).slice(0, 12);
    }, [root]);

    return <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4">
        <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-accent-primary)]">Dependency tree</div>
            <div className="mt-1.5 flex items-center gap-2.5">
                <CatalogThumb catalogId={root.itemId} name={root.name} size="sm" />
                <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{root.name}</div>
                    <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">{fmtI(root.remaining)} remaining · {root.status === "complete" ? "complete" : "expand branches to inspect inputs"}</div>
                </div>
            </div>
        </section>
        <div className="h-[min(48vh,460px)] min-h-[260px] overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]"><ZoomableTreeViewport><div className="min-w-[270px] p-4"><ul className="space-y-2"><InspectorTreeNode node={root} /></ul></div></ZoomableTreeViewport></div>
        <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3"><h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Shared ingredient pressure</h3>{shared.length > 0 ? <div className="mt-2 space-y-1.5">{shared.map((entry) => <div key={entry.itemId} className="flex items-center justify-between gap-2 rounded-lg bg-[color:var(--wf-surface-soft)] px-2.5 py-2 text-xs"><span className="flex min-w-0 items-center gap-2"><CatalogThumb catalogId={entry.itemId} name={entry.name} size="xs" /><span className="min-w-0 truncate text-[color:var(--wf-text)]">{entry.name}</span></span><span className="shrink-0 font-mono tabular-nums text-[color:var(--wf-warning)]">{fmtI(entry.remaining)} left</span></div>)}</div> : <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">All tracked inputs are covered by inventory or pending work.</p>}</section>
    </div>;
}

