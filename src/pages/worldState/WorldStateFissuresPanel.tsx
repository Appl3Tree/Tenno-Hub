import type { ReactNode } from "react";

export function WorldStateFissuresPanel({ children }: { children: ReactNode }) {
    return (
        <section aria-label="Fissures and Void Storms" className="min-w-0">
            {children}
        </section>
    );
}
