export const MAX_ENCOUNTER_CACHE_ENTRIES = 2048;

export function serializeEncounterCacheValue(value: unknown): string {
    if (value === null) return "null";
    const t = typeof value;
    if (t === "undefined") return "undef";
    if (t === "boolean") return value ? "true" : "false";
    if (t === "number") {
        const n = value as number;
        if (Number.isNaN(n)) return "NaN";
        if (n === Infinity) return "Inf";
        if (n === -Infinity) return "-Inf";
        return n === 0 ? "0" : String(n);
    }
    if (t === "string") return JSON.stringify(value);
    if (value instanceof Set) {
        const items = [...value].map(serializeEncounterCacheValue).sort();
        return `Set[${items.join(",")}]`;
    }
    if (Array.isArray(value)) {
        const parts: string[] = new Array(value.length);
        for (let i = 0; i < value.length; i++) parts[i] = serializeEncounterCacheValue(value[i]);
        return `[${parts.join(",")}]`;
    }
    if (t === "object") {
        const rec = value as Record<string, unknown>;
        const keys = Object.keys(rec).sort();
        const parts: string[] = [];
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i]!;
            const v = rec[k];
            if (v === undefined) continue;
            if (k === "statusImmuneTypes" && v !== null && typeof v === "object" && Symbol.iterator in (v as object)) {
                const sorted = [...(v as Iterable<unknown>)].map(serializeEncounterCacheValue).sort();
                parts.push(`${JSON.stringify(k)}:Iter[${sorted.join(",")}]`);
            } else {
                parts.push(`${JSON.stringify(k)}:${serializeEncounterCacheValue(v)}`);
            }
        }
        return `{${parts.join(",")}}`;
    }
    return "";
}

export interface EncounterResultPoolShape {
    directDamageByPool: Record<string, number>;
    statusDamageByPool: Record<string, number>;
    statusApplicationsByType: Record<string, number>;
    blastCollateralDamageByPool: Record<string, number>;
    electricGasCollateralDamageByPool: Record<string, number>;
    remainingPools: Record<string, number>;
}

export function cloneEncounterResult<T extends EncounterResultPoolShape>(r: T): T {
    return {
        ...r,
        directDamageByPool: { ...r.directDamageByPool },
        statusDamageByPool: { ...r.statusDamageByPool },
        statusApplicationsByType: { ...r.statusApplicationsByType },
        blastCollateralDamageByPool: { ...r.blastCollateralDamageByPool },
        electricGasCollateralDamageByPool: { ...r.electricGasCollateralDamageByPool },
        remainingPools: { ...r.remainingPools },
    };
}
