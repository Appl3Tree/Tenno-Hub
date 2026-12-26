import { getPrimeAvailabilityStatus } from "../../domain/catalog/primeAvailability";
import { useWorldStateData } from "../../lib/useWorldStateData";

export default function SearchDetailPrimeStatus({ catalogId }: { catalogId: string }) {
    const worldState = useWorldStateData();
    const status = getPrimeAvailabilityStatus(catalogId, worldState);
    return status === "prime_resurgence" ? " · Prime Resurgence" : status === "vaulted" ? " · Vaulted" : status === "available" ? " · Unvaulted" : null;
}
