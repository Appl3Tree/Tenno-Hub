import type { AcquisitionRoute } from "./normalizedFarmingData";

/** Expected eligible rolls to the first success, assuming independent repeats. */
export function expectedEligibleRolls(chance: AcquisitionRoute["chance"]): number | null {
    if (chance.kind !== "known" || chance.value <= 0) return null;
    if (chance.semantics === "guaranteed") return chance.value === 1 ? 1 : null;
    return 1 / chance.value;
}
