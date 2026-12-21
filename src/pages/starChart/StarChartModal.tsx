// StarChartModal — full-screen overlay modal wrapper for the star chart.
// Extracted from StarChart.tsx as part of Phase 5 file decomposition.

import { useEffect } from "react";
import type { ReactNode } from "react";

function StarChartModalStyles() {
    return (
        <style>{`
.wf-star-overlay {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: var(--wf-backdrop);
    backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;

    padding:
        max(8px, env(safe-area-inset-top))
        max(8px, env(safe-area-inset-right))
        max(8px, env(safe-area-inset-bottom))
        max(8px, env(safe-area-inset-left));
}

.wf-star-modal {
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

.wf-star-modal-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--wf-border-subtle);
}

.wf-star-modal-title {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.wf-star-modal-title .t1 {
    font-size: 14px;
    font-weight: 700;
    color: var(--wf-text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.wf-star-modal-title .t2 {
    font-size: 12px;
    color: var(--wf-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.wf-star-modal-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.wf-star-modal-body {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    padding: 0;
}

/* SVG <g tabindex> gets a browser-generated focus oval in Chromium. Keep
   keyboard focus visible without allowing that outline to cover the map. */
.wf-star-map-focusable,
.wf-star-map-focusable:focus {
    outline: none;
}
.wf-star-map-focusable:focus-visible {
    filter: drop-shadow(0 0 2px rgba(255,255,255,0.95)) drop-shadow(0 0 4px rgba(96,165,250,0.9));
}
        `}</style>
    );
}

function StarChartModal(props: {
    isOpen: boolean;
    title: string;
    subtitle: string;
    onClose: () => void;
    headerControls?: ReactNode;
    children: ReactNode;
}) {
    const { isOpen, title, subtitle, onClose, headerControls, children } = props;

    useEffect(() => {
        if (!isOpen) return;

        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    return (
        <div className="wf-star-overlay" role="dialog" aria-modal="true" onMouseDown={onClose}>
            <div className="wf-star-modal" onMouseDown={(e) => e.stopPropagation()}>
                <div className="wf-star-modal-header">
                    <div className="wf-star-modal-title">
                        <div className="t1">{title}</div>
                        <div className="t2">{subtitle}</div>
                    </div>

                    <div className="wf-star-modal-actions">
                        {headerControls}
                        <button
                            className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                            onClick={onClose}
                        >
                            Close
                        </button>
                    </div>
                </div>

                <div className="wf-star-modal-body">{children}</div>
            </div>
        </div>
    );
}
export { StarChartModalStyles, StarChartModal };
