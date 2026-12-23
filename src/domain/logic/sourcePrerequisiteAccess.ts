import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { QUEST_BLUEPRINT_REWARDS } from "../items/questWarframeBlueprintRewards";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import type { SourceId } from "../ids/sourceIds";
import type { FarmingRouteAccess } from "../items/routeAvailabilityClassification";

export const JUDGEMENT_POINTS_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";

export type FarmingInventoryAccessOptions = {
    inventoryCounts?: Readonly<Record<string, number>>;
    inventoryRecorded?: ReadonlySet<string>;
    hasInventorySnapshot?: boolean;
};

export function formatItemBalanceGateId(itemId: string, minimum: number): string {
    const canonicalItemId = itemId === "currency:judgement-points" ? JUDGEMENT_POINTS_ITEM_ID : getCanonicalCatalogId(itemId);
    return `item-balance:${canonicalItemId}:${minimum}`;
}

export function parseItemBalanceGateId(gateId: string): { itemId: string; minimum: number } | null {
    const match = gateId.match(/^item-balance:(.+):(\d+(?:\.\d+)?)$/);
    if (!match) return null;
    const minimum = Number(match[2]);
    if (!Number.isFinite(minimum) || minimum < 0) return null;
    return { itemId: match[1]!, minimum };
}

export function describeItemBalanceGate(minimum: number, balance: number): string {
    return `Requires at least ${minimum} held (you have ${balance}; not consumed)`;
}

export function resolveItemBalanceGate(
    gate: { kind: string; id: string; minimum?: number | null },
): { itemId: string; minimum: number } | null {
    if (gate.kind === "item-balance" && gate.minimum != null && Number.isFinite(gate.minimum) && gate.minimum >= 0) {
        const itemId = gate.id === "currency:judgement-points" ? JUDGEMENT_POINTS_ITEM_ID : getCanonicalCatalogId(gate.id);
        return { itemId, minimum: gate.minimum };
    }
    if (gate.kind === "other" && gate.id === "currency:judgement-points" && gate.minimum != null && Number.isFinite(gate.minimum) && gate.minimum > 0) {
        return { itemId: JUDGEMENT_POINTS_ITEM_ID, minimum: gate.minimum };
    }
    return null;
}

export function isTrackedFarmingGate(gate: FarmingRouteAccess["prerequisites"][number], tracked: ReadonlySet<string>): boolean {
    if (gate.kind === "item-balance") {
        return gate.minimum != null && Number.isFinite(gate.minimum) && gate.minimum >= 0;
    }
    if (gate.kind === "other" && gate.id === "currency:judgement-points") {
        return gate.minimum != null && Number.isFinite(gate.minimum) && gate.minimum > 0;
    }
    return tracked.has(gate.id) && (gate.minimum == null || gate.minimum <= 1
        || (gate.kind === "mastery" && gate.id === `mastery_rank_${gate.minimum}`));
}

export interface SourcePrerequisiteAccess {
    known: boolean;
    accessible: boolean;
    missingPrereqs: string[];
}

/**
 * Evaluate the prerequisite metadata attached to one acquisition route.
 * A registered drop route can carry explicit region/activity gates just like
 * a vendor route; its `data:drop:` identifier does not make those gates
 * optional. Unregistered synthetic routes are handled by their callers.
 */
export function evaluateSourcePrerequisiteAccess(
    sourceId: SourceId,
    completedPrereqs: Record<string, boolean>,
): SourcePrerequisiteAccess {
    const source = SOURCE_INDEX[sourceId];
    if (!source) return { known: false, accessible: false, missingPrereqs: [] };

    const missingPrereqs = (source.prereqIds ?? [])
        .filter((prereqId) => completedPrereqs[prereqId] !== true);

    return {
        known: true,
        accessible: missingPrereqs.length === 0,
        missingPrereqs,
    };
}

function normalizeInventoryAccessArgs(
    inventoryCountsOrOptions?: Readonly<Record<string, number>> | FarmingInventoryAccessOptions,
    inventoryRecordedOrSnapshot?: ReadonlySet<string> | boolean,
    hasInventorySnapshotParam?: boolean,
): FarmingInventoryAccessOptions {
    if (
        inventoryCountsOrOptions
        && ("inventoryCounts" in inventoryCountsOrOptions
            || "inventoryRecorded" in inventoryCountsOrOptions
            || "hasInventorySnapshot" in inventoryCountsOrOptions)
    ) {
        const opts = inventoryCountsOrOptions as FarmingInventoryAccessOptions;
        return {
            inventoryCounts: opts.inventoryCounts,
            inventoryRecorded: opts.inventoryRecorded,
            hasInventorySnapshot: Boolean(opts.hasInventorySnapshot),
        };
    }
    const inventoryCounts = inventoryCountsOrOptions as Readonly<Record<string, number>> | undefined;
    const inventoryRecorded = inventoryRecordedOrSnapshot instanceof Set ? inventoryRecordedOrSnapshot : undefined;
    const hasInventorySnapshot = typeof inventoryRecordedOrSnapshot === "boolean"
        ? inventoryRecordedOrSnapshot
        : Boolean(hasInventorySnapshotParam);
    return { inventoryCounts, inventoryRecorded, hasInventorySnapshot };
}

function evaluateSingleSupportedGate(
    gate: FarmingRouteAccess["prerequisites"][number],
    completed: Record<string, boolean>,
    inventory: FarmingInventoryAccessOptions,
): { status: "satisfied" | "missing" | "unconfirmed"; gateId: string; explanation?: string } {
    const balanceGate = resolveItemBalanceGate(gate);
    if (balanceGate !== null) {
        const { itemId, minimum } = balanceGate;
        const gateId = formatItemBalanceGateId(itemId, minimum);
        if (minimum <= 0) {
            return { status: "satisfied", gateId };
        }
        const counts = inventory.inventoryCounts;
        const hasExplicitCount = counts !== undefined && (
            Object.prototype.hasOwnProperty.call(counts, itemId)
            || (itemId === JUDGEMENT_POINTS_ITEM_ID && Object.prototype.hasOwnProperty.call(counts, "currency:judgement-points"))
        );
        const isRecorded = hasExplicitCount
            || inventory.inventoryRecorded?.has(itemId) === true
            || inventory.hasInventorySnapshot === true;
        if (!isRecorded) {
            return { status: "unconfirmed", gateId };
        }
        const rawValue = counts !== undefined && Object.prototype.hasOwnProperty.call(counts, itemId)
            ? counts[itemId]
            : itemId === JUDGEMENT_POINTS_ITEM_ID && counts !== undefined && Object.prototype.hasOwnProperty.call(counts, "currency:judgement-points")
                ? counts["currency:judgement-points"]
                : 0;
        const balance = typeof rawValue === "number" && Number.isFinite(rawValue) ? Math.max(0, Math.floor(rawValue)) : 0;
        if (balance >= minimum) {
            return { status: "satisfied", gateId };
        }
        return {
            status: "missing",
            gateId,
            explanation: describeItemBalanceGate(minimum, balance),
        };
    }
    const flag = completed[gate.id];
    if (flag === true) return { status: "satisfied", gateId: gate.id };
    if (flag === false) return { status: "missing", gateId: gate.id };
    return { status: "unconfirmed", gateId: gate.id };
}

function commonMissingGates(missingSets: readonly string[][]): string[] {
    if (!missingSets.length) return [];
    const exactCommon = missingSets[0]!.filter((id) => missingSets.every((set) => set.includes(id)));
    if (exactCommon.length > 0 || missingSets.length === 1) return exactCommon;
    const firstBalances = missingSets[0]!.map(parseItemBalanceGateId).filter((g): g is { itemId: string; minimum: number } => g !== null);
    const sharedBalanceGates: string[] = [];
    for (const first of firstBalances) {
        let minAcrossAll = first.minimum;
        let presentInAll = true;
        for (let i = 1; i < missingSets.length; i += 1) {
            const match = missingSets[i]!
                .map(parseItemBalanceGateId)
                .filter((g): g is { itemId: string; minimum: number } => g !== null && g.itemId === first.itemId);
            if (!match.length) {
                presentInAll = false;
                break;
            }
            for (const m of match) {
                if (m.minimum < minAcrossAll) minAcrossAll = m.minimum;
            }
        }
        if (presentInAll) {
            const gateId = formatItemBalanceGateId(first.itemId, minAcrossAll);
            if (!sharedBalanceGates.includes(gateId)) sharedBalanceGates.push(gateId);
        }
    }
    return sharedBalanceGates;
}

/** Route alternatives are OR choices; gates within each route are AND requirements. */
export function evaluateScopedFarmingPrerequisites(
    rows: FarmingRouteAccess[],
    completed: Record<string, boolean>,
    tracked: ReadonlySet<string>,
    inventoryCountsOrOptions?: Readonly<Record<string, number>> | FarmingInventoryAccessOptions,
    inventoryRecordedOrSnapshot?: ReadonlySet<string> | boolean,
    hasInventorySnapshotParam?: boolean,
): { locked: boolean; missing: string[]; completeAccessible: boolean; supportedAccessible: boolean } {
    const inventory = normalizeInventoryAccessArgs(inventoryCountsOrOptions, inventoryRecordedOrSnapshot, hasInventorySnapshotParam);
    const alternatives = rows.map((row) => {
        const supported = row.prerequisites.filter((gate) => isTrackedFarmingGate(gate, tracked));
        const evaluated = supported.map((gate) => evaluateSingleSupportedGate(gate, completed, inventory));
        const missing = evaluated.filter((entry) => entry.status !== "satisfied").map((entry) => entry.gateId);
        return {
            missing: new Set(missing),
            supported: supported.length === row.prerequisites.length,
            complete: row.prerequisitesDisposition === "known" || row.prerequisitesDisposition === "none",
        };
    });
    const locked = alternatives.length > 0 && alternatives.every((row) => row.missing.size > 0);
    // Only common missing gates are mandatory across all alternatives.
    const missing = locked ? [...alternatives[0]!.missing].filter((id) => alternatives.every((row) => row.missing.has(id))) : [];
    return {
        locked,
        missing,
        completeAccessible: alternatives.some((row) => row.complete && row.supported && row.missing.size === 0),
        supportedAccessible: alternatives.some((row) => row.supported && row.missing.size === 0),
    };
}

/** Evaluate recorded progression without interpreting an absent checkbox as false. */
export function evaluateFarmingRouteAccess(
    sourceGates: readonly string[] | undefined,
    rows: FarmingRouteAccess[],
    completed: Record<string, boolean>,
    tracked: ReadonlySet<string>,
    inventoryCountsOrOptions?: Readonly<Record<string, number>> | FarmingInventoryAccessOptions,
    inventoryRecordedOrSnapshot?: ReadonlySet<string> | boolean,
    hasInventorySnapshotParam?: boolean,
): {
    state: "available" | "progression-locked" | "unknown";
    missing: string[];
    unconfirmed?: string[];
    explanations?: Record<string, string>;
} {
    const sourceMissing = (sourceGates ?? []).filter((id) => completed[id] === false);
    if (sourceMissing.length) return { state: "progression-locked", missing: sourceMissing };
    const inventory = normalizeInventoryAccessArgs(inventoryCountsOrOptions, inventoryRecordedOrSnapshot, hasInventorySnapshotParam);
    const allExplanations: Record<string, string> = {};

    const alternatives = rows.map((row) => {
        const supported = row.prerequisites.filter((gate) => isTrackedFarmingGate(gate, tracked));
        const evaluated = supported.map((gate) => evaluateSingleSupportedGate(gate, completed, inventory));
        const missing: string[] = [];
        const unconfirmed: string[] = [];
        for (const entry of evaluated) {
            if (entry.status === "missing") {
                missing.push(entry.gateId);
                if (entry.explanation) allExplanations[entry.gateId] = entry.explanation;
            } else if (entry.status === "unconfirmed") {
                unconfirmed.push(entry.gateId);
            }
        }
        const fullyDocumented = supported.length === row.prerequisites.length
            && (row.prerequisitesDisposition === "known" || row.prerequisitesDisposition === "none");
        const complete = fullyDocumented && evaluated.every((entry) => entry.status === "satisfied");
        return {
            missing,
            unconfirmed,
            fullyDocumented,
            complete,
        };
    });

    if (alternatives.length && alternatives.every((row) => row.missing.length > 0)) {
        const common = commonMissingGates(alternatives.map((row) => row.missing));
        const explanations: Record<string, string> = {};
        for (const id of common) {
            if (allExplanations[id]) explanations[id] = allExplanations[id]!;
        }
        return {
            state: "progression-locked",
            missing: common,
            ...(Object.keys(explanations).length ? { explanations } : {}),
        };
    }

    const sourceComplete = sourceGates !== undefined && sourceGates.every((id) => completed[id] === true);
    const routeComplete = rows.length ? alternatives.some((row) => row.complete) : sourceGates !== undefined;
    if (sourceComplete && routeComplete) return { state: "available", missing: [] };

    // An absent profile flag or unrecorded balance is unconfirmed. Keep it distinct from
    // missing acquisition evidence, and only describe a fully documented alternative.
    if (sourceGates !== undefined && sourceGates.every((id) => tracked.has(id)) && sourceGates.every((id) => completed[id] !== false)) {
        const unconfirmedSourceGates = sourceGates.filter((id) => completed[id] !== true);
        const candidates = rows.length
            ? alternatives
                .filter((row) => row.fullyDocumented && row.missing.length === 0)
                .map((row) => [...new Set([...unconfirmedSourceGates, ...row.unconfirmed])].sort())
            : [[...new Set(unconfirmedSourceGates)].sort()];
        const unconfirmed = candidates
            .filter((ids) => ids.length > 0)
            .sort((a, b) => a.length - b.length || a.join().localeCompare(b.join()))[0];
        if (unconfirmed) return { state: "unknown", missing: [], unconfirmed };
    }
    return { state: "unknown", missing: [] };
}

/** First-completion rewards cannot be earned again by replaying the quest. */
export function isClaimedOneTimeQuestReward(sourceId: string, completed: Record<string, boolean>, catalogId?: string): boolean {
    const blueprint = catalogId ? QUEST_BLUEPRINT_REWARDS.get(catalogId) : undefined;
    return (sourceId === "data:quest/jade-shadows" && completed.quest_jade_shadows === true)
        || (!!blueprint && blueprint.sourceId === sourceId && completed[blueprint.questId] === true);
}
