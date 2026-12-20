import type { ReactNode } from "react";

export function WorldStateTradersPanel({ children }: { children: ReactNode }) {
    return (
        <section aria-label="Traders and Bounties" className="min-w-0">
            {children}
        </section>
    );
}
