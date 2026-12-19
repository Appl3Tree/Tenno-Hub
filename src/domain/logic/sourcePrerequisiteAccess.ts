import { QUEST_BLUEPRINT_REWARDS } from "../items/questWarframeBlueprintRewards";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import type { SourceId } from "../ids/sourceIds";
import type { FarmingRouteAccess } from "../items/routeAvailabilityClassification";

export function isTrackedFarmingGate(gate: FarmingRouteAccess["prerequisites"][number], tracked: ReadonlySet<string>): boolean {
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

/** Route alternatives are OR choices; gates within each route are AND requirements. */
export function evaluateScopedFarmingPrerequisites(
    rows: FarmingRouteAccess[],
    completed: Record<string, boolean>,
    tracked: ReadonlySet<string>,
): { locked: boolean; missing: string[]; completeAccessible: boolean; supportedAccessible: boolean } {
    const alternatives = rows.map((row) => {
        const supported = row.prerequisites.filter((gate) => isTrackedFarmingGate(gate, tracked));
        const missing = supported.map((gate) => gate.id).filter((id) => completed[id] !== true);
        return {
            missing: new Set(missing),
            supported: supported.length === row.prerequisites.length,
            complete: row.prerequisitesDisposition === "known" || row.prerequisitesDisposition === "none",
        };
    });
    const locked = alternatives.length > 0 && alternatives.every((row) => row.missing.size > 0);
    // Only common missing gates are mandatory across all alternatives.
    const missing = locked ? [...alternatives[0]!.missing].filter((id) => alternatives.every((row) => row.missing.has(id))) : [];
    return { locked, missing, completeAccessible: alternatives.some((row) => row.complete && row.supported && row.missing.size === 0),
        supportedAccessible: alternatives.some((row) => row.supported && row.missing.size === 0) };
}

/** Evaluate recorded progression without interpreting an absent checkbox as false. */
export function evaluateFarmingRouteAccess(
    sourceGates: readonly string[] | undefined,
    rows: FarmingRouteAccess[],
    completed: Record<string, boolean>,
    tracked: ReadonlySet<string>,
): { state: "available" | "progression-locked" | "unknown"; missing: string[]; unconfirmed?: string[] } {
    const sourceMissing = (sourceGates ?? []).filter((id) => completed[id] === false);
    if (sourceMissing.length) return { state: "progression-locked", missing: sourceMissing };
    const alternatives = rows.map((row) => {
        const supported = row.prerequisites.filter((gate) => isTrackedFarmingGate(gate, tracked));
        const missing = supported.map((gate) => gate.id).filter((id) => completed[id] === false);
        const complete = supported.length === row.prerequisites.length
            && (row.prerequisitesDisposition === "known" || row.prerequisitesDisposition === "none")
            && supported.every((gate) => completed[gate.id] === true);
        return { missing, complete };
    });
    if (alternatives.length && alternatives.every((row) => row.missing.length > 0)) {
        const common = alternatives[0]!.missing.filter((id) => alternatives.every((row) => row.missing.includes(id)));
        return { state: "progression-locked", missing: common };
    }
    const sourceComplete = sourceGates !== undefined && sourceGates.every((id) => completed[id] === true);
    const routeComplete = rows.length ? alternatives.some((row) => row.complete) : sourceGates !== undefined;
    if (sourceComplete && routeComplete) return { state: "available", missing: [] };

    // An absent profile flag is unrecorded. Keep it distinct from missing
    // acquisition evidence, and only describe a fully documented alternative.
    if (sourceGates !== undefined && sourceGates.every((id) => tracked.has(id))) {
        const candidates = rows.length ? rows.filter((row) =>
            (row.prerequisitesDisposition === "known" || row.prerequisitesDisposition === "none")
            && row.prerequisites.every((gate) => isTrackedFarmingGate(gate, tracked)))
            .map((row) => [...sourceGates, ...row.prerequisites.map((gate) => gate.id)]) : [[...sourceGates]];
        const unconfirmed = candidates
            .filter((ids) => ids.every((id) => completed[id] !== false))
            .map((ids) => [...new Set(ids.filter((id) => completed[id] !== true))].sort())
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
