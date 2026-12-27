import { getPrimeAvailabilityStatus } from "../../domain/catalog/primeAvailability";
import { useWorldStateData } from "../../lib/useWorldStateData";

const PRIME_PILL_BASE = "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none";

function renderPrimeStatusPill(status: "prime_resurgence" | "vaulted" | "available" | null) {
    if (status === "prime_resurgence") {
        return <span className={`${PRIME_PILL_BASE} border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]`}>Prime Resurgence</span>;
    }
    if (status === "vaulted") {
        return <span className={`${PRIME_PILL_BASE} border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]`}>Vaulted</span>;
    }
    if (status === "available") {
        return <span className={`${PRIME_PILL_BASE} border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]`}>Unvaulted</span>;
    }
    return null;
}

export default function SearchDetailPrimeStatus({ catalogId }: { catalogId: string }) {
    const worldState = useWorldStateData();
    const status = getPrimeAvailabilityStatus(catalogId, worldState);
    return renderPrimeStatusPill(status === "prime_resurgence" || status === "vaulted" || status === "available" ? status : null);
}
