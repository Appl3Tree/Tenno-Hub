// TreeModal — full-screen goal tree overlay.
// Extracted from Goals.tsx (Phase 5 decomposition).

import { useEffect, useRef, useState } from "react";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { InfoHint } from "../../ui/components/InfoHint";
import type { RequirementPlanNode } from "../../domain/logic/sharedRequirementEngine";
import { ZoomableTreeViewport } from "./GoalsTreeView";

export function PlannedTreeNode({ node, depth = 0 }: { node: RequirementPlanNode; depth?: number }) {
    const [expanded, setExpanded] = useState(depth === 0);
    return (
        <li className={`wf-tree-li ${expanded && node.children.length ? "wf-tree-li-has-children" : ""}`}>
            <div className="wf-tree-node">
                {node.children.length ? <button className="wf-tree-node-btn" data-wf-no-pan="true"
                    aria-label={`${expanded ? "Collapse" : "Expand"} ${node.name} requirements`}
                    aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "▾" : "▸"}</button>
                    : <div className="h-7 w-7" />}
                <div className="wf-tree-node-main">
                    <div className="wf-tree-node-title flex items-center gap-2">
                        <CatalogThumb catalogId={node.itemId} name={node.name} size={depth === 0 ? "sm" : "xs"} />
                        <span className="min-w-0 break-words">{node.name}</span>
                    </div>
                    <div className="wf-tree-node-subtitle">
                        {node.status === "complete"
                            ? "Ready"
                            : node.status === "craftable-now"
                              ? (node.action === "craft" ? "Ready to craft" : "Covered by plan")
                              : node.status === "pending"
                                ? (node.action === "none" ? "Pending craft" : "Waiting on inputs")
                                : node.status === "progression-locked" || node.status === "unavailable" || node.status === "cycle" || node.status === "work-limit"
                                  ? "Blocked"
                                  : "Needs materials"}
                    </div>
                    <div className="wf-tree-node-metrics">
                        {[
                            ["Need", node.requested],
                            ["Have", node.owned],
                            ...(node.pending > 0 ? [["Pending", node.pending] as const] : []),
                            ["Left", node.remaining],
                        ].map(([label, value]) => (
                            <div key={label} className={`wf-tree-node-stat ${label === "Left" && value === 0 ? "is-clear" : ""}`}>
                                <span className="wf-tree-node-stat-label">{label}</span>
                                <span className="wf-tree-node-stat-value">{Number(value).toLocaleString()}</span>
                            </div>
                        ))}
                    </div>
                    {node.uncertainties.map((note, index) => <div key={index} className="wf-tree-node-subtitle">{note}</div>)}
                </div>
            </div>
            {expanded && node.children.length > 0 && <ul className="wf-tree-ul wf-tree-ul-children">
                {node.children.map((child, index) => <PlannedTreeNode key={`${child.itemId}:${index}`} node={child} depth={depth + 1} />)}
            </ul>}
        </li>
    );
}

export function TreeModal(props: {
    isOpen: boolean;
    title: string;
    subtitle: string;
    onClose: () => void;
    root: RequirementPlanNode;
}) {
    const { isOpen, title, subtitle, onClose, root } =
        props;
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!isOpen) return;

        const previouslyFocused = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const previousOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = "hidden";
        closeButtonRef.current?.focus();

        function onKeyDown(e: KeyboardEvent) {
            const dialog = dialogRef.current;
            if (!dialog) return;

            const activeModal = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]')).at(-1);
            if (activeModal !== dialog) return;

            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onCloseRef.current();
                return;
            }
            if (e.key !== "Tab") return;

            const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
                'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            ));
            if (focusable.length === 0) {
                e.preventDefault();
                dialog.focus();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
                e.preventDefault();
                last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first?.focus();
            } else if (!dialog.contains(document.activeElement)) {
                e.preventDefault();
                first?.focus();
            }
        }

        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            document.documentElement.style.overflow = previousOverflow;
            if (previouslyFocused?.isConnected) previouslyFocused.focus();
        };
    }, [isOpen]);

    if (!isOpen) return null;

    return (
        <div className="wf-tree-overlay" onMouseDown={onClose}>
            <div ref={dialogRef} className="wf-tree-modal" role="dialog" aria-modal="true" aria-labelledby="goal-tree-title" aria-describedby="goal-tree-subtitle" tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
                <div className="wf-tree-modal-header">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <CatalogThumb catalogId={root.itemId} name={title} size="sm" />
                        <div className="wf-tree-modal-title">
                            <h2 id="goal-tree-title" className="t1">{title}</h2>
                            <p id="goal-tree-subtitle" className="t2">{subtitle}</p>
                        </div>
                    </div>

                    <div className="wf-tree-modal-actions">
                        <InfoHint label="How to navigate the requirements tree">
                            Drag to pan; use the wheel or pinch gesture to zoom.
                        </InfoHint>
                        <button
                            ref={closeButtonRef}
                            className="min-h-9 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                            onClick={onClose}
                            data-wf-no-pan="true"
                        >
                            Close
                        </button>
                    </div>
                </div>

                <div className="wf-tree-modal-body">
                    <ZoomableTreeViewport>
                        <div className="wf-tree-root">
                            <ul className="wf-tree-ul">
                                <PlannedTreeNode node={root} />
                            </ul>
                        </div>
                    </ZoomableTreeViewport>
                </div>
            </div>
        </div>
    );
}

/* ========================================================================================= */

/**
 * Self-contained goal card. Receives only a stable `goalId` string from the parent.
 *
 * All goal data + relevant inventory counts are fetched in a single useShallow selector
 * so only the card whose data actually changed re-renders.
 *
 * Crafting status (blueprint / resources / built) is derived automatically from inventory
 * counts rather than manual checkboxes — this keeps it accurate regardless of whether
 * the blueprint is tracked as a separate goal.
 *
 * content-visibility:auto on the outer div lets the browser skip off-screen rendering,
 * giving virtualization-like perf without any JS scrolling logic.
 */
