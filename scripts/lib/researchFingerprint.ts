import { createHash } from "node:crypto";

function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => a.localeCompare(b, "en")).map(([key, child]) => [key, canonical(child)]),
    );
    return value;
}

/** Stable fingerprints detect changed facts after a reviewed source refresh. */
export function researchFingerprint(value: unknown): string {
    return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
