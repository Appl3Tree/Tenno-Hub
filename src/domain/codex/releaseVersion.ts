export type CodexReleasePrecision =
    | "exact"
    | "family"
    | "interval"
    | "date_only"
    | "unverified";

export type CodexReleaseFilterMode =
    | "any"
    | "family"
    | "exact"
    | "since"
    | "before"
    | "after"
    | "between";

export type CodexReleaseTargetKind = "family" | "release";

export interface CodexReleaseEndpoint {
    kind: CodexReleaseTargetKind;
    /** Major family integer as string ("0".."45") when kind === "family", or canonical releaseId ("u42.0.6") when kind === "release". */
    value: string;
}

export interface CodexReleaseFilter {
    mode: CodexReleaseFilterMode;
    from?: CodexReleaseEndpoint;
    to?: CodexReleaseEndpoint;
}

export interface CodexReleaseRecord {
    /** Stable canonical ID, e.g. "u0.0", "u18.sotr.0", "u42.0.0", "u42.0.6", "u42.0.6.1", "u43.5.0". */
    id: string;
    /** Parsed numeric version tuple where numeric numbering applies (e.g. [42, 0, 6, 1]), or null for unnumbered named historical updates. */
    segments: readonly number[] | null;
    /** Major update cycle integer (0 for Vanilla / Closed Beta pre-1, 1..45 for Updates 1..45). */
    majorFamily: number;
    /** Strict monotonic chronological position across all supported Warframe PC releases (0..N-1). */
    chronologicalOrder: number;
    /** Concise version label, e.g. "Update 42.0", "Hotfix 42.0.6", "Hotfix 42.0.6.1", "Update 43.5", "Vanilla". */
    officialName: string;
    /** Official named update / expansion title when applicable, e.g. "The Shadowgrapher", "Amir's Shockwave", "Warframe: Tau". */
    updateTitle: string | null;
    /** Searchable official aliases, e.g. ["42", "U42", "42.0", "42.0.0", "Update 42", "The Shadowgrapher"]. */
    aliases: readonly string[];
    /** Verified PC release date (YYYY-MM-DD). */
    date: string;
    /** Platform availability note ("PC", "Cross-Platform", or documented console/platform track note). */
    platformScope: string;
    /** Canonical official Digital Extremes patch-notes or announcement URL when published. */
    patchNotesUrl: string | null;
    /** Canonical Warframe Wiki release / section URL. */
    wikiUrl: string | null;
    /** True for major cycle launches (e.g. 42.0.0, 43.0.0). */
    isMajorLaunch: boolean;
    /** True for named mid-cycle updates (e.g. 43.5 Amir's Shockwave, 38.5 Techrot Encore). */
    isNamedMidCycle: boolean;
    /** True for hotfixes (e.g. 42.0.6, 42.0.6.1, 42.0.10). */
    isHotfix: boolean;
    /** Number of collectible identities introduced in this exact release (may be 0 for fix-only hotfixes). */
    additionCount?: number;
}

export interface CodexMajorFamilySummary {
    majorFamily: number;
    label: string;
    shortCode: string;
    title: string | null;
    startDate: string;
    endDate: string;
    /** Inclusive chronologicalOrder of the first release in this major cycle. */
    minOrder: number;
    /** Inclusive chronologicalOrder of the last known release in this major cycle. */
    maxOrder: number;
    /** True when no higher major update family exists yet, keeping the upper bound open. */
    isLatestOpenFamily: boolean;
    releaseIds: readonly string[];
    additionCount: number;
    patchNotesUrl: string | null;
    wikiUrl: string | null;
}

export interface CodexEntityReleaseWindow {
    precision: CodexReleasePrecision;
    /** Set when precision === "exact". */
    releaseId: string | null;
    /** Set when precision === "exact" or "family". */
    majorFamily: number | null;
    /** Inclusive lower chronological bound when placed on timeline, else null. */
    minOrder: number | null;
    /** Inclusive upper chronological bound when placed on timeline, else null. */
    maxOrder: number | null;
    /** Supported calendar date (YYYY-MM-DD) when known, else null. */
    releaseDate: string | null;
}

export interface ResolvedReleaseRange {
    valid: boolean;
    mode: CodexReleaseFilterMode;
    /** Inclusive minimum chronologicalOrder. */
    minOrder: number;
    /** Inclusive maximum chronologicalOrder (Number.POSITIVE_INFINITY when open-ended). */
    maxOrder: number;
    /** If true, requires precision === "exact" and exact releaseId match. */
    exactReleaseId: string | null;
    chipLabel: string;
    plainLanguageScope: string;
    errorReason?: "missing_endpoint" | "unknown_endpoint" | "inverted_range";
    errorMessage?: string;
    swappedFilter?: CodexReleaseFilter;
}

export interface CodexReleaseRegistry {
    releases: readonly CodexReleaseRecord[];
    byId: ReadonlyMap<string, CodexReleaseRecord>;
    families: readonly CodexMajorFamilySummary[];
    familyByMajor: ReadonlyMap<number, CodexMajorFamilySummary>;
    latestMajorFamily: number;
}

/** Compare two arbitrary-length integer version segment arrays (e.g. [42,0,10] > [42,0,9] and [42,0,6,1] > [42,0,6]). */
export function compareVersionSegments(a: readonly number[], b: readonly number[]): number {
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i += 1) {
        const left = a[i] ?? 0;
        const right = b[i] ?? 0;
        if (left !== right) return left - right;
    }
    return a.length - b.length;
}

/** Parse a numeric version string like "Update 42.0.10" or "42.0.6.1" into integer segments, or null if non-numeric. */
export function parseNumericVersionSegments(raw: string): number[] | null {
    const cleaned = raw
        .trim()
        .replace(/^(?:update|hotfix|patch|u)\s*/i, "")
        .trim();
    if (!/^\d+(?:\.\d+)*$/.test(cleaned)) return null;
    const parts = cleaned.split(".").map((part) => Number.parseInt(part, 10));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
    return parts;
}

export function buildCodexReleaseRegistry(
    releasesInput: readonly CodexReleaseRecord[],
    additionCountsByReleaseId?: Readonly<Record<string, number>>,
    familyOnlyCountsByMajor?: Readonly<Record<number, number>>,
): CodexReleaseRegistry {
    const sorted = [...releasesInput]
        .sort((a, b) => a.chronologicalOrder - b.chronologicalOrder)
        .map((r, index) => ({
            ...r,
            chronologicalOrder: index,
            additionCount: additionCountsByReleaseId?.[r.id] ?? r.additionCount ?? 0,
        }));

    const byId = new Map<string, CodexReleaseRecord>();
    const byMajor = new Map<number, CodexReleaseRecord[]>();
    let latestMajor = 0;

    for (const rel of sorted) {
        byId.set(rel.id, rel);
        if (rel.majorFamily > latestMajor) latestMajor = rel.majorFamily;
        const group = byMajor.get(rel.majorFamily);
        if (group) group.push(rel);
        else byMajor.set(rel.majorFamily, [rel]);
    }

    const families: CodexMajorFamilySummary[] = [...byMajor.entries()]
        .sort(([a], [b]) => b - a)
        .map(([major, rels]) => {
            const first = rels[0]!;
            const last = rels[rels.length - 1]!;
            const launch = rels.find((r) => r.isMajorLaunch) ?? first;
            const exactSum = rels.reduce((acc, r) => acc + (r.additionCount ?? 0), 0);
            const famExtra = familyOnlyCountsByMajor?.[major] ?? 0;
            const label = major === 0 ? "Vanilla & Closed Beta" : `Update ${major}`;
            const shortCode = major === 0 ? "Vanilla" : `U${major}`;
            return {
                majorFamily: major,
                label,
                shortCode,
                title: launch.updateTitle,
                startDate: first.date,
                endDate: last.date,
                minOrder: first.chronologicalOrder,
                maxOrder: last.chronologicalOrder,
                isLatestOpenFamily: major === latestMajor,
                releaseIds: rels.map((r) => r.id),
                additionCount: exactSum + famExtra,
                patchNotesUrl: launch.patchNotesUrl,
                wikiUrl: launch.wikiUrl,
            };
        });

    const familyByMajor = new Map<number, CodexMajorFamilySummary>(
        families.map((f) => [f.majorFamily, f]),
    );

    return {
        releases: sorted,
        byId,
        families,
        familyByMajor,
        latestMajorFamily: latestMajor,
    };
}

function resolveEndpointBounds(
    registry: CodexReleaseRegistry,
    endpoint: CodexReleaseEndpoint | undefined,
): { minOrder: number; maxOrder: number; label: string; isLatestOpenFamily: boolean; release?: CodexReleaseRecord; family?: CodexMajorFamilySummary } | null {
    if (!endpoint || !endpoint.value.trim()) return null;
    const raw = endpoint.value.trim();

    if (endpoint.kind === "family") {
        const major = /^\d+$/.test(raw)
            ? Number.parseInt(raw, 10)
            : /^u(\d+)$/i.test(raw)
                ? Number.parseInt(raw.slice(1), 10)
                : Number.NaN;
        if (!Number.isFinite(major)) return null;
        const fam = registry.familyByMajor.get(major);
        if (!fam) return null;
        const nextFam = registry.familyByMajor.get(major + 1);
        const upperExclusiveMinusOne = fam.isLatestOpenFamily
            ? Number.POSITIVE_INFINITY
            : nextFam
                ? nextFam.minOrder - 1
                : fam.maxOrder;
        return {
            minOrder: fam.minOrder,
            maxOrder: upperExclusiveMinusOne,
            label: fam.title ? `${fam.label}: ${fam.title}` : fam.label,
            isLatestOpenFamily: fam.isLatestOpenFamily,
            family: fam,
        };
    }

    const rel = registry.byId.get(raw);
    if (!rel) return null;
    return {
        minOrder: rel.chronologicalOrder,
        maxOrder: rel.chronologicalOrder,
        label: rel.officialName,
        isLatestOpenFamily: false,
        release: rel,
    };
}

export function resolveCodexReleaseFilter(
    registry: CodexReleaseRegistry,
    filter: CodexReleaseFilter,
): ResolvedReleaseRange {
    if (filter.mode === "any") {
        return {
            valid: true,
            mode: "any",
            minOrder: Number.NEGATIVE_INFINITY,
            maxOrder: Number.POSITIVE_INFINITY,
            exactReleaseId: null,
            chipLabel: "Any update",
            plainLanguageScope: "Showing collectibles from all Warframe updates, including unverified historical entries.",
        };
    }

    if (filter.mode === "family") {
        const ep = resolveEndpointBounds(registry, filter.from ? { kind: "family", value: filter.from.value } : undefined);
        if (!ep || !ep.family) {
            return {
                valid: false,
                mode: "family",
                minOrder: 1,
                maxOrder: 0,
                exactReleaseId: null,
                chipLabel: "Invalid update",
                plainLanguageScope: "Select a valid major Warframe update cycle.",
                errorReason: filter.from ? "unknown_endpoint" : "missing_endpoint",
                errorMessage: filter.from ? `Unknown update family "${filter.from.value}".` : "Choose an update cycle.",
            };
        }
        const fam = ep.family;
        const chipLabel =
            fam.majorFamily === 0
                ? "Vanilla · 0.x"
                : `Update ${fam.majorFamily} · all ${fam.majorFamily}.x`;
        const nextStop = fam.isLatestOpenFamily
            ? "through the latest live hotfix"
            : `stopping immediately before Update ${fam.majorFamily + 1}`;
        return {
            valid: true,
            mode: "family",
            minOrder: ep.minOrder,
            maxOrder: ep.maxOrder,
            exactReleaseId: null,
            chipLabel,
            plainLanguageScope: `Includes everything first introduced across ${fam.label}${fam.title ? ` (${fam.title})` : ""} and all ${fam.majorFamily}.x updates/hotfixes, ${nextStop}.`,
        };
    }

    if (filter.mode === "exact") {
        const ep = resolveEndpointBounds(registry, filter.from ? { kind: "release", value: filter.from.value } : undefined);
        if (!ep || !ep.release) {
            return {
                valid: false,
                mode: "exact",
                minOrder: 1,
                maxOrder: 0,
                exactReleaseId: null,
                chipLabel: "Invalid patch",
                plainLanguageScope: "Select a specific Warframe release or hotfix.",
                errorReason: filter.from ? "unknown_endpoint" : "missing_endpoint",
                errorMessage: filter.from ? `Unknown patch "${filter.from.value}".` : "Choose an exact patch.",
            };
        }
        return {
            valid: true,
            mode: "exact",
            minOrder: ep.release.chronologicalOrder,
            maxOrder: ep.release.chronologicalOrder,
            exactReleaseId: ep.release.id,
            chipLabel: `Exact · ${ep.release.officialName}`,
            plainLanguageScope: `Includes only collectibles proven to have launched in ${ep.release.officialName} (${ep.release.date}), excluding earlier and later hotfixes.`,
        };
    }

    if (filter.mode === "since") {
        const ep = resolveEndpointBounds(registry, filter.from);
        if (!ep) {
            return {
                valid: false,
                mode: "since",
                minOrder: 1,
                maxOrder: 0,
                exactReleaseId: null,
                chipLabel: "Invalid range",
                plainLanguageScope: "Select a valid starting update or patch.",
                errorReason: filter.from ? "unknown_endpoint" : "missing_endpoint",
                errorMessage: "Choose a valid starting update or patch.",
            };
        }
        const shortName = ep.family ? ep.family.label : ep.release!.officialName;
        return {
            valid: true,
            mode: "since",
            minOrder: ep.minOrder,
            maxOrder: Number.POSITIVE_INFINITY,
            exactReleaseId: null,
            chipLabel: `Since ${shortName}`,
            plainLanguageScope: `Includes everything introduced from the start of ${shortName} through the latest supported release, inclusive.`,
        };
    }

    if (filter.mode === "before") {
        const ep = resolveEndpointBounds(registry, filter.from);
        if (!ep) {
            return {
                valid: false,
                mode: "before",
                minOrder: 1,
                maxOrder: 0,
                exactReleaseId: null,
                chipLabel: "Invalid range",
                plainLanguageScope: "Select a valid cutoff update or patch.",
                errorReason: filter.from ? "unknown_endpoint" : "missing_endpoint",
                errorMessage: "Choose a valid cutoff update or patch.",
            };
        }
        const shortName = ep.family ? ep.family.label : ep.release!.officialName;
        return {
            valid: true,
            mode: "before",
            minOrder: 0,
            maxOrder: ep.minOrder - 1,
            exactReleaseId: null,
            chipLabel: `Before ${shortName}`,
            plainLanguageScope: `Includes everything proven to have launched strictly before ${shortName} began.`,
        };
    }

    if (filter.mode === "after") {
        const ep = resolveEndpointBounds(registry, filter.from);
        if (!ep) {
            return {
                valid: false,
                mode: "after",
                minOrder: 1,
                maxOrder: 0,
                exactReleaseId: null,
                chipLabel: "Invalid range",
                plainLanguageScope: "Select a valid starting cutoff update or patch.",
                errorReason: filter.from ? "unknown_endpoint" : "missing_endpoint",
                errorMessage: "Choose a valid update or patch.",
            };
        }
        const shortName = ep.family ? ep.family.label : ep.release!.officialName;
        // For a major family (e.g. After 42), start strictly after the entire 42.x cycle (i.e. at 43.0.0).
        // If it is the latest open family, nothing exists after it yet (minOrder > maxOrder -> 0 matches, valid empty range).
        const minOrder = Number.isFinite(ep.maxOrder) ? ep.maxOrder + 1 : Number.MAX_SAFE_INTEGER;
        const maxOrder = Number.isFinite(ep.maxOrder) ? Number.POSITIVE_INFINITY : Number.MAX_SAFE_INTEGER - 1;
        const scopeNote = ep.family
            ? ep.family.isLatestOpenFamily
                ? `No major update after ${shortName} has launched yet.`
                : `Includes everything introduced strictly after the entire ${shortName} cycle, starting at Update ${ep.family.majorFamily + 1}.`
            : `Includes everything introduced strictly after ${shortName} in chronological release order.`;
        return {
            valid: true,
            mode: "after",
            minOrder,
            maxOrder,
            exactReleaseId: null,
            chipLabel: `After ${shortName}`,
            plainLanguageScope: scopeNote,
        };
    }

    // mode === "between"
    const left = resolveEndpointBounds(registry, filter.from);
    const right = resolveEndpointBounds(registry, filter.to);
    if (!left || !right) {
        return {
            valid: false,
            mode: "between",
            minOrder: 1,
            maxOrder: 0,
            exactReleaseId: null,
            chipLabel: "Incomplete range",
            plainLanguageScope: "Choose both a start and end update or patch.",
            errorReason: !filter.from || !filter.to ? "missing_endpoint" : "unknown_endpoint",
            errorMessage: !filter.from || !filter.to
                ? "Select both start and end releases."
                : "One or both selected releases could not be resolved.",
        };
    }

    if (left.minOrder > right.maxOrder) {
        const leftName = left.family ? left.family.label : left.release!.officialName;
        const rightName = right.family ? right.family.label : right.release!.officialName;
        return {
            valid: false,
            mode: "between",
            minOrder: 1,
            maxOrder: 0,
            exactReleaseId: null,
            chipLabel: `${leftName} → ${rightName} (inverted)`,
            plainLanguageScope: `${leftName} launched after ${rightName}. Swap the range endpoints to view additions from ${rightName} through ${leftName}.`,
            errorReason: "inverted_range",
            errorMessage: `${leftName} came after ${rightName}. Swap the endpoints to search ${rightName} → ${leftName}.`,
            swappedFilter: {
                mode: "between",
                from: filter.to,
                to: filter.from,
            },
        };
    }

    const leftName = left.family ? left.family.label : left.release!.officialName;
    const rightName = right.family ? right.family.label : right.release!.officialName;
    const rightStop = right.family
        ? right.family.isLatestOpenFamily
            ? `through the latest ${rightName} hotfix`
            : `including all ${right.family.majorFamily}.x releases and stopping before Update ${right.family.majorFamily + 1}`
        : `through ${rightName}, inclusive`;

    return {
        valid: true,
        mode: "between",
        minOrder: left.minOrder,
        maxOrder: right.maxOrder,
        exactReleaseId: null,
        chipLabel: `${leftName} – ${rightName}`,
        plainLanguageScope: `Includes everything introduced from ${leftName} ${rightStop}.`,
    };
}

/**
 * Evaluate whether a collectible's proven introduction window satisfies a resolved release range.
 * - Unverified entries NEVER satisfy a non-"any" release filter.
 * - Exact-patch mode requires precision === "exact" and releaseId === exactReleaseId.
 * - Range modes require the entity's entire supported interval [minOrder, maxOrder] to lie inside [range.minOrder, range.maxOrder].
 */
export function matchesResolvedReleaseRange(
    entity: CodexEntityReleaseWindow,
    range: ResolvedReleaseRange,
): boolean {
    if (!range.valid) return false;
    if (range.mode === "any") return true;
    if (entity.precision === "unverified" || entity.minOrder === null || entity.maxOrder === null) {
        return false;
    }
    if (range.exactReleaseId !== null) {
        return entity.precision === "exact" && entity.releaseId === range.exactReleaseId;
    }
    return entity.minOrder >= range.minOrder && entity.maxOrder <= range.maxOrder;
}

function normalizeReleaseQuery(raw: string): string {
    return raw
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9.]+/g, " ")
        .trim();
}

/**
 * Search major update families and individual patches without numeric substring false positives
 * (e.g. "4" matches Update 4 / 4.x, NEVER Update 14, 24, 34, or 40..49).
 */
export function searchCodexMajorFamilies(
    registry: CodexReleaseRegistry,
    query: string,
): CodexMajorFamilySummary[] {
    const q = normalizeReleaseQuery(query);
    if (!q) return [...registry.families];

    const strippedNumMatch = q.match(/^(?:update\s+|u\s*)?(\d+)(?:\.x|\.)?$/);
    if (strippedNumMatch) {
        const major = Number.parseInt(strippedNumMatch[1]!, 10);
        const exactFam = registry.familyByMajor.get(major);
        return exactFam ? [exactFam] : [];
    }

    const versionTuple = parseNumericVersionSegments(q);
    if (versionTuple && versionTuple.length >= 1) {
        const exactFam = registry.familyByMajor.get(versionTuple[0]!);
        return exactFam ? [exactFam] : [];
    }

    const qTokens = q.split(/\s+/).filter(Boolean);
    return registry.families.filter((fam) => {
        const titleNorm = normalizeReleaseQuery(fam.title ?? "");
        const labelNorm = normalizeReleaseQuery(fam.label);
        const relAliases = fam.releaseIds
            .flatMap((id) => registry.byId.get(id)?.aliases ?? [])
            .map(normalizeReleaseQuery);
        const haystacks = [titleNorm, labelNorm, ...relAliases].filter(Boolean);
        return qTokens.every((tok) => {
            if (/^\d+$/.test(tok)) {
                return String(fam.majorFamily) === tok;
            }
            return haystacks.some((h) => h.split(/[\s.]+/).some((w) => w.startsWith(tok)) || h.includes(tok));
        });
    });
}

export function searchCodexReleases(
    registry: CodexReleaseRegistry,
    query: string,
    majorFamilyFilter?: number | null,
): CodexReleaseRecord[] {
    const base = majorFamilyFilter != null
        ? registry.releases.filter((r) => r.majorFamily === majorFamilyFilter)
        : registry.releases;
    const newestFirst = [...base].sort((a, b) => b.chronologicalOrder - a.chronologicalOrder);
    const q = normalizeReleaseQuery(query);
    if (!q) return newestFirst;

    const strippedMajor = q.match(/^(?:update\s+|u\s*)?(\d+)\.?$/);
    if (strippedMajor) {
        const major = Number.parseInt(strippedMajor[1]!, 10);
        return newestFirst.filter((r) => r.majorFamily === major);
    }

    const querySegments = parseNumericVersionSegments(q);
    if (querySegments) {
        return newestFirst.filter((r) => {
            if (!r.segments) return false;
            if (querySegments.length > r.segments.length) return false;
            return querySegments.every((seg, idx) => r.segments![idx] === seg);
        });
    }

    const qTokens = q.split(/\s+/).filter(Boolean);
    return newestFirst.filter((r) => {
        const haystacks = [
            normalizeReleaseQuery(r.officialName),
            normalizeReleaseQuery(r.updateTitle ?? ""),
            ...r.aliases.map(normalizeReleaseQuery),
            r.date,
        ].filter(Boolean);
        return qTokens.every((tok) => {
            if (/^\d+$/.test(tok)) {
                return String(r.majorFamily) === tok || (r.segments?.some((s) => String(s) === tok) ?? false);
            }
            return haystacks.some((h) => h.split(/[\s.]+/).some((w) => w.startsWith(tok)) || h.includes(tok));
        });
    });
}
