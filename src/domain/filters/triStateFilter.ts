export type TriStateFilterMode = "neutral" | "include" | "exclude";

export interface TriStateFilterGroup<T extends string> {
    include: readonly T[];
    exclude: readonly T[];
}

export interface NormalizedTriStateFilterGroup<T extends string> {
    include: T[];
    exclude: T[];
}

/**
 * Primary single-activation cycle:
 * Neutral -> Include -> Exclude -> Neutral
 */
export function cycleTriStateFilterMode(current: TriStateFilterMode): TriStateFilterMode {
    if (current === "neutral") return "include";
    if (current === "include") return "exclude";
    return "neutral";
}

/**
 * Direct-exclude shortcut (Shift+Click / right-click):
 * Neutral or Include -> Exclude; Exclude -> Neutral
 */
export function toggleDirectExcludeMode(current: TriStateFilterMode): TriStateFilterMode {
    return current === "exclude" ? "neutral" : "exclude";
}

/**
 * Explicit direct action (+ Include / - Exclude button):
 * Activating the active mode clears to Neutral; activating the opposite mode switches atomically.
 */
export function toggleExplicitTriStateMode(
    current: TriStateFilterMode,
    target: "include" | "exclude",
): TriStateFilterMode {
    return current === target ? "neutral" : target;
}

export function getTriStateValueMode<T extends string>(
    group: TriStateFilterGroup<T>,
    value: T,
): TriStateFilterMode {
    if (group.include.includes(value)) return "include";
    if (group.exclude.includes(value)) return "exclude";
    return "neutral";
}

export function normalizeTriStateLists<T extends string>(
    includeRaw: readonly T[],
    excludeRaw: readonly T[],
    orderedRegistry: readonly T[],
): NormalizedTriStateFilterGroup<T> {
    const incSet = new Set<T>(includeRaw);
    const excSet = new Set<T>();
    for (const v of excludeRaw) {
        if (!incSet.has(v)) excSet.add(v);
    }

    const orderIdx = new Map<T, number>();
    for (let i = 0; i < orderedRegistry.length; i += 1) {
        orderIdx.set(orderedRegistry[i]!, i);
    }
    const sortByOrder = (a: T, b: T) => {
        const ia = orderIdx.get(a) ?? Number.MAX_SAFE_INTEGER;
        const ib = orderIdx.get(b) ?? Number.MAX_SAFE_INTEGER;
        if (ia !== ib) return ia - ib;
        return a.localeCompare(b);
    };

    const include = [...incSet].filter((v) => orderIdx.has(v)).sort(sortByOrder);
    const exclude = [...excSet].filter((v) => orderIdx.has(v)).sort(sortByOrder);
    return { include, exclude };
}

export function setTriStateValueMode<T extends string>(
    group: TriStateFilterGroup<T>,
    value: T,
    nextMode: TriStateFilterMode,
    orderedRegistry: readonly T[],
): NormalizedTriStateFilterGroup<T> {
    const nextInclude = group.include.filter((v) => v !== value);
    const nextExclude = group.exclude.filter((v) => v !== value);
    if (nextMode === "include") nextInclude.push(value);
    else if (nextMode === "exclude") nextExclude.push(value);
    return normalizeTriStateLists(nextInclude, nextExclude, orderedRegistry);
}

/**
 * Exact set-algebra predicate:
 * passes = (includes is empty OR includes contains entryValue) AND excludes does not contain entryValue.
 *
 * Notice how an unresolved/unknown entryValue (null or outside known options):
 * - Fails any positive inclusion (requires confirmed membership)
 * - Survives any negative exclusion (never excluded unless the excluded condition is established)
 */
export function matchesTriStateFilter<T extends string>(
    entryValue: T | string | null | undefined,
    includeSet: ReadonlySet<T>,
    excludeSet: ReadonlySet<T>,
): boolean {
    if (entryValue && excludeSet.has(entryValue as T)) return false;
    if (includeSet.size > 0) {
        if (!entryValue) return false;
        return includeSet.has(entryValue as T);
    }
    return true;
}

export function buildTriStateAriaLabel(args: {
    label: string;
    groupName: string;
    mode: TriStateFilterMode;
    count: number | null;
}): string {
    const countPhrase = args.count !== null ? `, ${args.count.toLocaleString()} matches` : "";
    if (args.mode === "include") {
        return `+ ${args.label}, ${args.groupName}, included${countPhrase}. Activate to exclude.`;
    }
    if (args.mode === "exclude") {
        return `− ${args.label}, ${args.groupName}, excluded${countPhrase}. Activate to clear.`;
    }
    return `${args.label}, ${args.groupName}, neutral${countPhrase}. Activate to include.`;
}

export function parseTriStateParam<T extends string>(
    params: URLSearchParams,
    paramKey: string,
    validSet: ReadonlySet<T>,
): T[] {
    const values = params.getAll(paramKey);
    if (values.length === 0) return [];
    const seen = new Set<T>();
    for (const raw of values) {
        for (const part of raw.split(",")) {
            const trimmed = part.trim().toLowerCase() as T;
            if (trimmed && validSet.has(trimmed)) {
                seen.add(trimmed);
            }
        }
    }
    return [...seen];
}
