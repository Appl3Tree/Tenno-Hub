// StarChartModal — full-screen overlay modal wrapper for the star chart.
// Extracted from StarChart.tsx as part of Phase 5 file decomposition.

import { useId, useRef } from "react";
import type { ReactNode } from "react";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";


function StarChartModal(props: {
    isOpen: boolean;
    title: string;
    subtitle: string;
    onClose: () => void;
    headerControls?: ReactNode;
    children: ReactNode;
}) {
    const { isOpen, title, subtitle, onClose, headerControls, children } = props;
    const titleId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);

    useAccessibleDialog({
        isOpen,
        onClose,
        dialogRef,
        initialFocusRef: closeButtonRef,
    });

    if (!isOpen) return null;

    return (
        <div
            className="wf-star-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onMouseDown={onClose}
        >
            <div
                ref={dialogRef}
                tabIndex={-1}
                className="wf-star-modal focus:outline-none"
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="wf-star-modal-header">
                    <div className="wf-star-modal-title">
                        <div id={titleId} className="t1">{title}</div>
                        <div className="t2">{subtitle}</div>
                    </div>

                    <div className="wf-star-modal-actions">
                        {headerControls}
                        <button
                            ref={closeButtonRef}
                            type="button"
                            className="min-h-10 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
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
export { StarChartModal };
