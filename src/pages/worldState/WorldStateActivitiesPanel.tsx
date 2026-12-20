import type { ReactNode } from "react";

export function WorldStateActivitiesPanel({ children }: { children: ReactNode }) {
    return (
        <section aria-label="Events, Invasions and Nightwave" className="min-w-0">
            {children}
        </section>
    );
}
