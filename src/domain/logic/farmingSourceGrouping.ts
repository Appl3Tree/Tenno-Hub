import type { FarmingItemLine, FarmingSourceGroup } from "./requirementEngine";

export type FarmingMethodFamily = "relic" | "direct" | "vendor" | "bounty";

export const FARMING_METHOD_FAMILY_LABELS: Record<FarmingMethodFamily, string> = {
    relic: "Void Relics",
    direct: "Direct Missions & Puzzles",
    vendor: "Vendors / Market / Events",
    bounty: "Bounties & Caches",
};

export function getFarmingMethodFamily(sourceId: string, sourceLabel: string): FarmingMethodFamily {
    const id = sourceId.toLowerCase();
    const label = sourceLabel.toLowerCase();
    if (id.includes("relic") || label.includes("relic") || label.includes("void fissure")) return "relic";
    if (id.includes("bounty") || id.includes("cache") || label.includes("bounty") || label.includes("cache")) return "bounty";
    if (id.includes("vendor") || id.includes("market") || id.includes("store") || id.includes("quest")
        || /vendor|market|store|baro|varzia|quest|syndicate|event/.test(label)) return "vendor";
    return "direct";
}

export type RelicOverlapItem = {
    key: string;
    name: string;
    remaining: number;
    goalIds?: string[];
};

export type RelicOverlapSource = {
    sourceId: string;
    sourceLabel: string;
    progressionLocked?: boolean;
    missingPrereqs?: string[];
    availability?: string;
};

export type RelicOverlapSummaryGroup = {
    signature: string;
    items: RelicOverlapItem[];
    sources: RelicOverlapSource[];
};

/**
 * Groups Void Relic routes from targeted farming lines by the exact set of
 * goal items each relic advances so repetitive relic lists (e.g. 47 relics
 * that all advance Forma Blueprint) collapse into one summary card.
 */
export function groupRelicOverlapByExactItemSet(
    lines: readonly FarmingItemLine[],
): RelicOverlapSummaryGroup[] {
    const bySourceId = new Map<string, {
        source: RelicOverlapSource;
        items: Map<string, RelicOverlapItem>;
    }>();

    for (const line of lines) {
        const itemKey = String(line.key);
        for (const source of line.sources ?? []) {
            const sourceId = String(source.sourceId);
            if (getFarmingMethodFamily(sourceId, source.sourceLabel) !== "relic") continue;
            const entry = bySourceId.get(sourceId) ?? {
                source: {
                    sourceId,
                    sourceLabel: source.sourceLabel,
                    progressionLocked: source.progressionLocked,
                    missingPrereqs: source.missingPrereqs,
                    availability: source.availability,
                },
                items: new Map(),
            };
            entry.items.set(itemKey, {
                key: itemKey,
                name: line.name,
                remaining: line.remaining,
                goalIds: line.goalIds,
            });
            bySourceId.set(sourceId, entry);
        }
    }

    const byItemSet = new Map<string, {
        items: Map<string, RelicOverlapItem>;
        sources: Map<string, RelicOverlapSource>;
    }>();

    for (const entry of bySourceId.values()) {
        const signature = Array.from(entry.items.keys()).sort().join("|");
        if (!signature) continue;
        const group = byItemSet.get(signature) ?? {
            items: new Map(),
            sources: new Map(),
        };
        for (const [itemKey, item] of entry.items) {
            group.items.set(itemKey, item);
        }
        group.sources.set(entry.source.sourceId, entry.source);
        byItemSet.set(signature, group);
    }

    return Array.from(byItemSet.entries())
        .map(([signature, group]) => ({
            signature,
            items: Array.from(group.items.values()).sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name)),
            sources: Array.from(group.sources.values()).sort((a, b) => a.sourceLabel.localeCompare(b.sourceLabel)),
        }))
        .filter((group) => group.sources.length >= 2)
        .sort((a, b) => {
            if (a.items.length !== b.items.length) return b.items.length - a.items.length;
            if (a.sources.length !== b.sources.length) return b.sources.length - a.sources.length;
            return a.signature.localeCompare(b.signature);
        });
}

export type SingleOverlapTailPartition = {
    hiddenSourceIds: Set<string>;
    tailsByAnchorSourceId: Map<string, { itemKey: string; itemName: string; groups: FarmingSourceGroup[] }>;
};

export function partitionSingleItemOverlapTails(
    groups: readonly FarmingSourceGroup[],
    threshold = 8,
    visibleCount = 3,
): SingleOverlapTailPartition {
    const byItem = new Map<string, FarmingSourceGroup[]>();
    for (const group of groups) {
        if (group.itemCount !== 1) continue;
        const itemKey = String(group.items[0]?.key ?? "");
        if (!itemKey) continue;
        const list = byItem.get(itemKey) ?? [];
        list.push(group);
        byItem.set(itemKey, list);
    }

    const hiddenSourceIds = new Set<string>();
    const tailsByAnchorSourceId = new Map<string, { itemKey: string; itemName: string; groups: FarmingSourceGroup[] }>();

    for (const [itemKey, itemGroups] of byItem.entries()) {
        if (itemGroups.length <= threshold) continue;
        const anchor = itemGroups[visibleCount - 1];
        const tailGroups = itemGroups.slice(visibleCount);
        if (!anchor || tailGroups.length === 0) continue;
        for (const tail of tailGroups) {
            hiddenSourceIds.add(String(tail.sourceId));
        }
        tailsByAnchorSourceId.set(String(anchor.sourceId), {
            itemKey,
            itemName: anchor.items[0]?.name ?? "item",
            groups: tailGroups,
        });
    }

    return { hiddenSourceIds, tailsByAnchorSourceId };
}

export type UnverifiedSourceGroupEntry = [
    string,
    { label: string; goalIds: Set<string>; items: Map<string, { name: string; remaining: number }> },
];

export type UnverifiedRelicSummary = {
    signature: string;
    goalCount: number;
    items: Array<{ key: string; name: string; remaining: number }>;
    relics: Array<{ sourceId: string; label: string }>;
};

export function partitionUnverifiedRelicGroups(
    entries: readonly UnverifiedSourceGroupEntry[],
): { relicSummaries: UnverifiedRelicSummary[]; otherGroups: UnverifiedSourceGroupEntry[] } {
    const otherGroups: UnverifiedSourceGroupEntry[] = [];
    const byItemSet = new Map<string, {
        goalIds: Set<string>;
        items: Map<string, { name: string; remaining: number }>;
        relics: Array<{ sourceId: string; label: string }>;
    }>();

    for (const entry of entries) {
        const [sourceId, group] = entry;
        if (!sourceId.startsWith("data:relic/")) {
            otherGroups.push(entry);
            continue;
        }
        const signature = Array.from(group.items.keys()).sort().join("|");
        if (!signature) {
            otherGroups.push(entry);
            continue;
        }
        const bucket = byItemSet.get(signature) ?? {
            goalIds: new Set<string>(),
            items: new Map<string, { name: string; remaining: number }>(),
            relics: [],
        };
        for (const goalId of group.goalIds) bucket.goalIds.add(goalId);
        for (const [id, item] of group.items) bucket.items.set(id, item);
        bucket.relics.push({ sourceId, label: group.label });
        byItemSet.set(signature, bucket);
    }

    const relicSummaries: UnverifiedRelicSummary[] = [];
    for (const [signature, bucket] of byItemSet.entries()) {
        if (bucket.relics.length < 2) {
            for (const relic of bucket.relics) {
                otherGroups.push([relic.sourceId, { label: relic.label, goalIds: bucket.goalIds, items: bucket.items }]);
            }
            continue;
        }
        relicSummaries.push({
            signature,
            goalCount: bucket.goalIds.size,
            items: Array.from(bucket.items.entries()).map(([key, item]) => ({ key, name: item.name, remaining: item.remaining })),
            relics: bucket.relics.sort((a, b) => a.label.localeCompare(b.label)),
        });
    }

    relicSummaries.sort((a, b) => b.items.length - a.items.length || b.relics.length - a.relics.length);
    return { relicSummaries, otherGroups };
}
