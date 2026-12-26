import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { hasOpenAccessibleDialogs } from "../hooks/useAccessibleDialog";

export function InfoHint({ label, children }: { label: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLSpanElement>(null);
    const popoverId = useId();

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented || hasOpenAccessibleDialogs()) return;
            setOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    return (
        <span ref={rootRef} className="relative inline-flex align-middle">
            <button
                type="button"
                aria-label={label}
                aria-expanded={open}
                aria-controls={popoverId}
                onClick={() => setOpen((value) => !value)}
                className="wf-touch-target inline-flex h-6 w-6 min-h-6 min-w-6 items-center justify-center rounded-full border border-[color:var(--wf-border-subtle)] text-[11px] font-semibold text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            >
                ?
            </button>
            {open ? (
                <div
                    id={popoverId}
                    role="tooltip"
                    className="wf-popover absolute left-0 top-full z-50 mt-2 w-max max-w-xs rounded-xl border px-3 py-2 text-left text-[11px] leading-relaxed sm:max-w-sm"
                >
                    {children}
                </div>
            ) : null}
        </span>
    );
}
