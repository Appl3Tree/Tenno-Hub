import type { ReactNode } from "react";

/**
 * The always-visible operational context column.  Content stays owned by the
 * world-state page so this shell can be reused while preserving live-feed
 * behavior and completion actions.
 */
export function WorldStatePulseRail({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
    return (
        <aside
            aria-label="Live pulse rail"
            className={[
                "min-w-0 space-y-2.5",
                compact
                    ? "overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    : "lg:sticky lg:top-3 lg:max-h-[calc(100dvh-96px)] lg:overflow-y-auto lg:pr-1 [scrollbar-width:thin]",
            ].join(" ")}
        >
            {children}
        </aside>
    );
}
