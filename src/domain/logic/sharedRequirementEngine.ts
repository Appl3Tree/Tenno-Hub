import type { FarmingAccessibilityMode } from "../../lib/farmingPlannerPreferences";
import type { AcquisitionAvailability } from "../items/routeAvailabilityClassification";

export type RequirementAcquisitionState = "available" | "progression-locked" | "unavailable" | "unknown";
export type BalanceRequirement = { itemId: string; minimum: number };
export type AcquisitionInputOption = {
    outputQuantity: number | null;
    inputs: RequirementComponent[];
    balanceRequirements?: BalanceRequirement[];
};
export type RequirementStatus =
    | "complete"
    | "craftable-now"
    | "missing-inputs"
    | "pending"
    | "acquisition-unknown"
    | "unavailable"
    | "internal"
    | "progression-locked"
    | "cycle"
    | "work-limit";

export type RequirementAcquisitionOption = {
    sourceId: string;
    label: string;
    state: RequirementAcquisitionState;
    availability?: AcquisitionAvailability;
    availabilityConfirmed?: boolean;
    ownedRelic?: boolean;
    missingPrereqs?: string[];
    unconfirmedPrereqs?: string[];
    balanceRequirements?: BalanceRequirement[];
    inputOptions?: AcquisitionInputOption[];
};

export type RequirementItemDefinition = {
    itemId: string;
    name: string;
    isBlueprint?: boolean;
    isInternal?: boolean;
    acquisitions: RequirementAcquisitionOption[];
};

export type RequirementComponent = { itemId: string; count: number };

export type RequirementBlueprint = RequirementComponent & {
    consumption: "consumed" | "reusable" | "unknown";
};

export type RequirementRecipe = {
    id: string;
    outputItemId: string;
    outputQuantity: number | null;
    ingredients: RequirementComponent[];
    blueprints: RequirementBlueprint[];
    buildCredits: number | null;
    buildTimeSeconds: number | null;
};

export type RequirementGoal = {
    id: string;
    itemId: string;
    quantity: number;
    isActive?: boolean;
    /** Higher numeric priority is planned first. Unset goals keep input order. */
    priority?: number;
};

export type PendingCraft = { itemId: string; quantity: number; jobId?: string };

export type SharedRequirementInput = {
    goals: RequirementGoal[];
    items: Record<string, RequirementItemDefinition>;
    recipesByOutput: Record<string, RequirementRecipe[]>;
    inventory?: {
        /** Sparse exact catalog quantities. A missing key is unrecorded, not zero, unless hasInventorySnapshot is true. */
        counts?: Record<string, number>;
        credits?: number | null;
        hasInventorySnapshot?: boolean;
    };
    pendingCrafts?: PendingCraft[];
    planPreferenceByItem?: Record<string, "acquire" | "craft">;
    preferredRecipeIdByItem?: Record<string, string>;
    accessibilityMode?: FarmingAccessibilityMode;
    maxDepth?: number;
    maxWork?: number;
};

export type RequirementPlanNode = {
    itemId: string;
    name: string;
    requested: number;
    owned: number;
    planned: number;
    pending: number;
    remaining: number;
    remainingToPlan: number;
    inventoryRecorded: boolean;
    status: RequirementStatus;
    action: "none" | "acquire" | "craft" | "blocked";
    sources: RequirementAcquisitionOption[];
    recipeId?: string;
    children: RequirementPlanNode[];
    uncertainties: string[];
    missingPrereqs?: string[];
};

export type RequirementItemNeed = {
    itemId: string;
    name: string;
    totalDemand: number;
    ownedAllocated: number;
    planned: number;
    pending: number;
    remaining: number;
    remainingToPlan: number;
    inventoryRecorded: boolean;
    goalIds: string[];
    contributions: Array<{ goalId: string; quantity: number }>;
};

export type RequirementAcquisitionNeed = {
    itemId: string;
    name: string;
    quantity: number;
    sources: RequirementAcquisitionOption[];
    goalIds: string[];
};

export type RequirementCurrencyNeed = {
    currencyId: "currency:credits";
    totalDemand: number;
    ownedAllocated: number;
    remaining: number;
    inventoryRecorded: boolean;
};

export type RequirementAllocationTrace = {
    goalId: string;
    itemId: string;
    requested: number;
    owned: number;
    pending: number;
    planned: number;
    action: RequirementPlanNode["action"];
    recipeId?: string;
    status: RequirementStatus;
};

export type SharedRequirementPlan = {
    goals: Array<{ goalId: string; itemId: string; quantity: number; owned: number; pending: number; remaining: number; status: RequirementStatus; root: RequirementPlanNode }>;
    itemNeeds: RequirementItemNeed[];
    acquisitionNeeds: RequirementAcquisitionNeed[];
    currencyNeeds: RequirementCurrencyNeed[];
    allocationTrace: RequirementAllocationTrace[];
    allocationOrder: string[];
    workUnits: number;
    truncated: boolean;
};

type ItemNeedAccumulator = {
    itemId: string;
    name: string;
    totalDemand: number;
    ownedAllocated: number;
    planned: number;
    pending: number;
    remaining: number;
    remainingToPlan: number;
    inventoryRecorded: boolean;
    goalIds: Set<string>;
    contributions: Map<string, number>;
};

type AcquisitionNeedAccumulator = {
    itemId: string;
    name: string;
    quantity: number;
    sources: RequirementAcquisitionOption[];
    goalIds: Set<string>;
};

type State = {
    ownedRemaining: Map<string, number>;
    ownedInitial: Map<string, number>;
    heldBalance: Map<string, number>;
    inventoryRecorded: Set<string>;
    hasInventorySnapshot: boolean;
    pendingRemaining: Map<string, number>;
    plannedRemaining: Map<string, number>;
    plannedBatchStatus: Map<string, RequirementStatus>;
    reusableBlueprintNeeds: Map<string, number>;
    unknownBlueprintCraftRuns: Map<string, number>;
    itemNeeds: Map<string, ItemNeedAccumulator>;
    acquisitionNeeds: Map<string, AcquisitionNeedAccumulator>;
    creditsRemaining: number;
    creditsRecorded: boolean;
    creditsDemand: number;
    creditsAllocated: number;
    creditsUnknownCost: boolean;
};

type Budget = { work: number; maxWork: number; maxDepth: number };

type PlannedDemand = { state: State; node: RequirementPlanNode };

function safeQuantity(value: unknown, fallback = 0): number {
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.max(0, Math.floor(number));
}

function nameFor(input: SharedRequirementInput, itemId: string): string {
    return input.items[itemId]?.name ?? itemId;
}

function readCountMap(raw: Record<string, number> | undefined): { counts: Map<string, number>; recorded: Set<string> } {
    const counts = new Map<string, number>();
    const recorded = new Set<string>();
    for (const [itemId, rawCount] of Object.entries(raw ?? {})) {
        const count = safeQuantity(rawCount);
        counts.set(itemId, count);
        recorded.add(itemId);
    }
    return { counts, recorded };
}

function createState(input: SharedRequirementInput): State {
    const { counts, recorded } = readCountMap(input.inventory?.counts);
    const pendingRemaining = new Map<string, number>();
    for (const row of input.pendingCrafts ?? []) {
        if (!row?.itemId) continue;
        const quantity = safeQuantity(row.quantity);
        if (quantity <= 0) continue;
        pendingRemaining.set(row.itemId, (pendingRemaining.get(row.itemId) ?? 0) + quantity);
    }
    const credits = input.inventory?.credits;
    const parsedCredits = typeof credits === "number" && Number.isFinite(credits) ? Math.max(0, Math.floor(credits)) : 0;
    const hasInventorySnapshot = Boolean(input.inventory?.hasInventorySnapshot);
    if (hasInventorySnapshot) {
        for (const itemId of Object.keys(input.items ?? {})) {
            recorded.add(itemId);
        }
    }
    return {
        ownedRemaining: new Map(counts),
        ownedInitial: new Map(counts),
        heldBalance: new Map(counts),
        inventoryRecorded: recorded,
        hasInventorySnapshot,
        pendingRemaining,
        plannedRemaining: new Map(),
        plannedBatchStatus: new Map(),
        reusableBlueprintNeeds: new Map(),
        unknownBlueprintCraftRuns: new Map(),
        itemNeeds: new Map(),
        acquisitionNeeds: new Map(),
        creditsRemaining: parsedCredits,
        creditsRecorded: typeof credits === "number" && Number.isFinite(credits),
        creditsDemand: 0,
        creditsAllocated: 0,
        creditsUnknownCost: false,
    };
}

function cloneState(state: State): State {
    return {
        ownedRemaining: new Map(state.ownedRemaining),
        ownedInitial: new Map(state.ownedInitial),
        heldBalance: new Map(state.heldBalance),
        inventoryRecorded: new Set(state.inventoryRecorded),
        hasInventorySnapshot: state.hasInventorySnapshot,
        pendingRemaining: new Map(state.pendingRemaining),
        plannedRemaining: new Map(state.plannedRemaining),
        plannedBatchStatus: new Map(state.plannedBatchStatus),
        reusableBlueprintNeeds: new Map(state.reusableBlueprintNeeds),
        unknownBlueprintCraftRuns: new Map(state.unknownBlueprintCraftRuns),
        itemNeeds: new Map([...state.itemNeeds].map(([key, value]) => [key, { ...value, goalIds: new Set(value.goalIds), contributions: new Map(value.contributions) }])),
        acquisitionNeeds: new Map([...state.acquisitionNeeds].map(([key, value]) => [key, { ...value, sources: value.sources.slice(), goalIds: new Set(value.goalIds) }])),
        creditsRemaining: state.creditsRemaining,
        creditsRecorded: state.creditsRecorded,
        creditsDemand: state.creditsDemand,
        creditsAllocated: state.creditsAllocated,
        creditsUnknownCost: state.creditsUnknownCost,
    };
}

function recordDemand(args: {
    state: State;
    input: SharedRequirementInput;
    goalId: string;
    itemId: string;
    requested: number;
    owned: number;
    planned: number;
    pending: number;
    remainingToPlan: number;
}): void {
    const { state, input, goalId, itemId, requested, owned, planned, pending, remainingToPlan } = args;
    const existing = state.itemNeeds.get(itemId) ?? {
        itemId,
        name: nameFor(input, itemId),
        totalDemand: 0,
        ownedAllocated: 0,
        planned: 0,
        pending: 0,
        remaining: 0,
        remainingToPlan: 0,
        inventoryRecorded: true,
        goalIds: new Set<string>(),
        contributions: new Map<string, number>(),
    };
    existing.totalDemand += requested;
    existing.ownedAllocated += owned;
    existing.planned += planned;
    existing.pending += pending;
    existing.remaining += Math.max(0, requested - owned);
    existing.remainingToPlan += remainingToPlan;
    existing.inventoryRecorded = existing.inventoryRecorded && state.inventoryRecorded.has(itemId);
    existing.goalIds.add(goalId);
    existing.contributions.set(goalId, (existing.contributions.get(goalId) ?? 0) + requested);
    state.itemNeeds.set(itemId, existing);
}

function addAcquisitionNeed(args: {
    state: State;
    input: SharedRequirementInput;
    goalId: string;
    itemId: string;
    quantity: number;
    sources: RequirementAcquisitionOption[];
}): void {
    const { state, input, goalId, itemId, quantity, sources } = args;
    if (quantity <= 0) return;
    const existing = state.acquisitionNeeds.get(itemId) ?? {
        itemId,
        name: nameFor(input, itemId),
        quantity: 0,
        sources: sources.slice(),
        goalIds: new Set<string>(),
    };
    existing.quantity += quantity;
    existing.goalIds.add(goalId);
    const sourceIds = new Set(existing.sources.map((source) => source.sourceId));
    for (const source of sources) {
        if (!sourceIds.has(source.sourceId)) existing.sources.push(source);
    }
    state.acquisitionNeeds.set(itemId, existing);
}

/** Progression preferences never override source availability. Owned relics
 * authorize opening that relic, including vaulted relics. */
export function isActionableAcquisitionSource(source: RequirementAcquisitionOption, ignorePrerequisites = false): boolean {
    if (source.state !== "available" && !(ignorePrerequisites && source.state === "progression-locked")) return false;
    if (source.sourceId.startsWith("data:relic/") && source.ownedRelic) return true;
    if (!source.availability) return false;
    if (source.availability === "retired" || source.availability === "currently-inaccessible") return false;
    if (source.availability === "vaulted" || source.availability === "unknown") return false;
    if (source.availability === "event-limited" || source.availability === "rotational") return source.availabilityConfirmed === true;
    return true;
}

function isItemBalanceRecorded(state: State, itemId: string): boolean {
    return state.hasInventorySnapshot || state.inventoryRecorded.has(itemId);
}

function currentHeldBalance(state: State, itemId: string): number {
    return Math.max(
        state.heldBalance.get(itemId) ?? 0,
        (state.ownedRemaining.get(itemId) ?? 0)
            + (state.pendingRemaining.get(itemId) ?? 0)
            + (state.plannedRemaining.get(itemId) ?? 0),
    );
}

function evaluateSourceBalanceGate(
    source: RequirementAcquisitionOption,
    state: State | undefined,
): { status: "satisfied" | "locked" | "unknown"; missingGateIds: string[]; unconfirmedGateIds: string[] } {
    const reqs = source.balanceRequirements;
    if (!state || !reqs?.length) {
        return { status: "satisfied", missingGateIds: [], unconfirmedGateIds: [] };
    }
    const missingGateIds: string[] = [];
    const unconfirmedGateIds: string[] = [];
    for (const req of reqs) {
        if (req.minimum <= 0) continue;
        const gateId = `item-balance:${req.itemId}:${req.minimum}`;
        if (!isItemBalanceRecorded(state, req.itemId)) {
            unconfirmedGateIds.push(gateId);
        } else if (currentHeldBalance(state, req.itemId) < req.minimum) {
            missingGateIds.push(gateId);
        }
    }
    if (missingGateIds.length > 0) return { status: "locked", missingGateIds, unconfirmedGateIds };
    if (unconfirmedGateIds.length > 0) return { status: "unknown", missingGateIds: [], unconfirmedGateIds };
    return { status: "satisfied", missingGateIds: [], unconfirmedGateIds: [] };
}

function effectiveSourceState(source: RequirementAcquisitionOption, state: State | undefined): RequirementAcquisitionState {
    if (source.state === "unavailable" || source.state === "progression-locked" || source.state === "unknown") {
        return source.state;
    }
    const balanceEval = evaluateSourceBalanceGate(source, state);
    if (balanceEval.status === "locked") return "progression-locked";
    if (balanceEval.status === "unknown") return "unknown";
    return source.state;
}

function selectableAcquisitions(
    item: RequirementItemDefinition | undefined,
    input: SharedRequirementInput,
    state?: State,
    ancestry?: ReadonlySet<string>,
): RequirementAcquisitionOption[] {
    const ignorePrerequisites = input.accessibilityMode === "ignore-prerequisites";
    const candidates = (item?.acquisitions ?? []).filter((source) => {
        if (!isActionableAcquisitionSource(source, ignorePrerequisites)) return false;
        const balanceEval = evaluateSourceBalanceGate(source, state);
        if (balanceEval.status === "unknown") return false;
        if (balanceEval.status === "locked" && !ignorePrerequisites) return false;
        return true;
    });
    if (!ignorePrerequisites || !state || candidates.length <= 1) return candidates;
    // When ignoring prerequisites, never choose a self/ancestry-locked balance route (e.g. Yam/Vodyanoi when starting
    // Judgement Points from 0) if a non-circular entry route (e.g. Nakki at 0 minimum) is available.
    const selfItems = new Set<string>(ancestry ? [...ancestry] : []);
    if (item?.itemId) selfItems.add(item.itemId);
    const nonCircular = candidates.filter((source) =>
        !(source.balanceRequirements ?? []).some(
            (req) => req.minimum > 0 && selfItems.has(req.itemId) && currentHeldBalance(state, req.itemId) < req.minimum,
        ),
    );
    return nonCircular.length > 0 ? nonCircular : candidates;
}

function acquisitionFallbackStatus(
    item: RequirementItemDefinition | undefined,
    input: SharedRequirementInput,
    state?: State,
): RequirementStatus {
    const states = new Set((item?.acquisitions ?? []).map((source) => effectiveSourceState(source, state)));
    if (input.accessibilityMode === "ignore-prerequisites" && states.has("progression-locked")) return "missing-inputs";
    if (states.size === 0 || states.has("unknown")) return "acquisition-unknown";
    if (states.has("progression-locked")) return "progression-locked";
    if (states.size === 1 && states.has("unavailable")) return "unavailable";
    return "acquisition-unknown";
}

function blockedNode(args: {
    input: SharedRequirementInput;
    itemId: string;
    requested: number;
    owned?: number;
    pending?: number;
    planned?: number;
    status: RequirementStatus;
    uncertainties?: string[];
    sources?: RequirementAcquisitionOption[];
    missingPrereqs?: string[];
}): RequirementPlanNode {
    const { input, itemId, requested, owned = 0, pending = 0, planned = 0, status, uncertainties = [], sources = [], missingPrereqs } = args;
    return {
        itemId,
        name: nameFor(input, itemId),
        requested,
        owned,
        planned,
        pending,
        remaining: Math.max(0, requested - owned),
        remainingToPlan: Math.max(0, requested - owned - pending - planned),
        inventoryRecorded: false,
        status,
        action: "blocked",
        sources,
        children: [],
        uncertainties,
        ...(missingPrereqs?.length ? { missingPrereqs } : {}),
    };
}

function classifyLeaf(args: {
    input: SharedRequirementInput;
    state: State;
    budget: Budget;
    goalId: string;
    itemId: string;
    quantity: number;
    owned: number;
    pending: number;
    planned: number;
}): PlannedDemand {
    const { input, state, goalId, itemId, quantity, owned, pending, planned } = args;
    const remaining = Math.max(0, quantity - owned - pending - planned);
    const item = input.items[itemId];
    const knownSources = selectableAcquisitions(item, input, state);

    if (remaining === 0) {
        const status = resolvedCoveredStatus(quantity, owned, pending, planned, state.plannedBatchStatus.get(itemId));
        return {
            state,
            node: {
                itemId,
                name: nameFor(input, itemId),
                requested: quantity,
                owned,
                planned,
                pending,
                remaining: Math.max(0, quantity - owned),
                remainingToPlan: 0,
                inventoryRecorded: isItemBalanceRecorded(state, itemId),
                status,
                action: planned > 0 ? "craft" : "none",
                sources: knownSources,
                children: [],
                uncertainties: [],
            },
        };
    }

    const fallbackStatus = acquisitionFallbackStatus(item, input, state);
    const rawSources = item?.acquisitions ?? [];
    const sources = rawSources.map((source) => {
        const balanceEval = evaluateSourceBalanceGate(source, state);
        if (source.state === "available" && balanceEval.status === "locked") {
            return {
                ...source,
                state: "progression-locked" as const,
                missingPrereqs: [...new Set([...(source.missingPrereqs ?? []), ...balanceEval.missingGateIds])],
            };
        }
        if (source.state === "available" && balanceEval.status === "unknown") {
            return {
                ...source,
                state: "unknown" as const,
                unconfirmedPrereqs: [...new Set([...(source.unconfirmedPrereqs ?? []), ...balanceEval.unconfirmedGateIds])],
            };
        }
        return source;
    });
    const locked = sources.filter((source) => source.state === "progression-locked");
    const missingPrereqs = Array.from(new Set(locked.flatMap((source) => source.missingPrereqs ?? []))).sort();
    if (knownSources.length > 0) {
        addAcquisitionNeed({ state, input, goalId, itemId, quantity: remaining, sources: knownSources });
    }
    recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan: remaining });
    const node = blockedNode({
        input,
        itemId,
        requested: quantity,
        owned,
        pending,
        planned,
        status: knownSources.length > 0 ? "missing-inputs" : fallbackStatus,
        sources,
        missingPrereqs,
    });
    node.inventoryRecorded = isItemBalanceRecorded(state, itemId);
    node.action = knownSources.length > 0 ? "acquire" : "blocked";
    return { state, node };
}

function consumeCredits(state: State, amount: number | null): { remaining: number; uncertainty?: string } {
    if (amount === null) {
        state.creditsUnknownCost = true;
        return { remaining: 0, uncertainty: "Foundry credit cost is unknown." };
    }
    const cost = Math.max(0, amount);
    state.creditsDemand += cost;
    const allocated = state.creditsRecorded ? Math.min(state.creditsRemaining, cost) : 0;
    state.creditsAllocated += allocated;
    state.creditsRemaining = Math.max(0, state.creditsRemaining - allocated);
    return { remaining: Math.max(0, cost - allocated) };
}

function makeNode(args: {
    input: SharedRequirementInput;
    itemId: string;
    requested: number;
    owned: number;
    planned: number;
    pending: number;
    inventoryRecorded: boolean;
    status: RequirementStatus;
    action: RequirementPlanNode["action"];
    sources?: RequirementAcquisitionOption[];
    recipeId?: string;
    children?: RequirementPlanNode[];
    uncertainties?: string[];
    missingPrereqs?: string[];
}): RequirementPlanNode {
    const { input, itemId, requested, owned, planned, pending, inventoryRecorded, status, action, sources = [], recipeId, children = [], uncertainties = [], missingPrereqs } = args;
    return {
        itemId,
        name: nameFor(input, itemId),
        requested,
        owned,
        planned,
        pending,
        remaining: Math.max(0, requested - owned),
        remainingToPlan: Math.max(0, requested - owned - planned - pending),
        inventoryRecorded,
        status,
        action,
        sources,
        ...(recipeId ? { recipeId } : {}),
        children,
        uncertainties,
        ...(missingPrereqs?.length ? { missingPrereqs } : {}),
    };
}

function statusWeight(status: RequirementStatus): number {
    if (status === "cycle" || status === "work-limit") return 100;
    if (status === "internal") return 50;
    if (status === "acquisition-unknown") return 40;
    if (status === "unavailable") return 30;
    if (status === "progression-locked") return 20;
    if (status === "missing-inputs") return 5;
    if (status === "pending") return 2;
    return 0;
}

function worseRequirementStatus(a: RequirementStatus, b: RequirementStatus): RequirementStatus {
    return statusWeight(a) >= statusWeight(b) ? a : b;
}

function resolvedCoveredStatus(
    requested: number,
    owned: number,
    pending: number,
    planned: number,
    plannedBatchStatus?: RequirementStatus,
): RequirementStatus {
    if (owned >= requested) return "complete";
    const plannedStatus = plannedBatchStatus ?? "craftable-now";
    if (pending > 0 && planned > 0) return worseRequirementStatus("pending", plannedStatus);
    if (pending > 0) return "pending";
    if (planned > 0) return plannedStatus;
    return "complete";
}

function walkStatusWeight(node: RequirementPlanNode): number {
    return statusWeight(node.status) + node.children.reduce((sum, child) => sum + walkStatusWeight(child), 0);
}

function planReusableBlueprint(args: {
    input: SharedRequirementInput;
    state: State;
    budget: Budget;
    goalId: string;
    itemId: string;
    quantity: number;
    ancestry: Set<string>;
    depth: number;
}): PlannedDemand {
    const { input, state, budget, goalId, itemId, quantity, ancestry, depth } = args;
    const needed = Math.max(1, safeQuantity(quantity, 1));
    const previouslyRequired = state.reusableBlueprintNeeds.get(itemId) ?? 0;
    const additionalNeeded = Math.max(0, needed - previouslyRequired);
    const owned = state.ownedInitial.get(itemId) ?? 0;
    const pending = state.pendingRemaining.get(itemId) ?? 0;
    const planned = state.plannedRemaining.get(itemId) ?? 0;
    const alreadyPlannedAcquisition = state.acquisitionNeeds.get(itemId)?.quantity ?? 0;
    const alreadyAvailable = Math.max(owned, pending, planned, alreadyPlannedAcquisition);
    const remaining = Math.max(0, needed - alreadyAvailable);
    const item = input.items[itemId];
    const sources = item?.acquisitions ?? [];
    const accessible = selectableAcquisitions(item, input, state, ancestry);

    if (additionalNeeded === 0) {
        state.acquisitionNeeds.get(itemId)?.goalIds.add(goalId);
        const status: RequirementStatus = owned >= needed
            ? "complete"
            : owned + pending >= needed
                ? "pending"
                : accessible.length > 0
                    ? "missing-inputs"
                : acquisitionFallbackStatus(item, input, state);
        return {
            state,
            node: makeNode({
                input,
                itemId,
                requested: needed,
                owned: Math.min(needed, owned),
                planned: Math.min(needed, planned),
                pending: Math.min(Math.max(0, needed - Math.min(needed, owned)), pending),
                inventoryRecorded: isItemBalanceRecorded(state, itemId),
                status,
                action: status === "missing-inputs" && accessible.length > 0 ? "acquire" : "none",
                sources,
            }),
        };
    }

    state.reusableBlueprintNeeds.set(itemId, needed);
    let node: RequirementPlanNode;
    if (owned >= needed) {
        node = makeNode({ input, itemId, requested: needed, owned: needed, planned: 0, pending: 0, inventoryRecorded: isItemBalanceRecorded(state, itemId), status: "complete", action: "none", sources });
    } else if (owned + pending >= needed) {
        node = makeNode({ input, itemId, requested: needed, owned, planned: 0, pending: needed - owned, inventoryRecorded: isItemBalanceRecorded(state, itemId), status: "pending", action: "none", sources });
    } else if (accessible.length > 0) {
        const acquisitionQuantity = Math.max(0, remaining);
        const nextAncestry = new Set(ancestry); nextAncestry.add(itemId);
        const acquisition = planAcquisitionInputs({ input, state, budget, goalId, itemId, quantity: acquisitionQuantity,
            sources: accessible, ancestry: nextAncestry, depth });
        const selectedSources = acquisition.selectedSourceId ? accessible.filter((source) => source.sourceId === acquisition.selectedSourceId) : accessible;
        const missingPrereqs = Array.from(new Set(selectedSources.flatMap((source) => source.missingPrereqs ?? []))).sort();
        addAcquisitionNeed({ state, input, goalId, itemId, quantity: acquisitionQuantity, sources: selectedSources });
        node = makeNode({ input, itemId, requested: needed, owned: Math.min(needed, owned), planned: Math.min(needed - owned, planned), pending: Math.min(needed - owned, pending), inventoryRecorded: isItemBalanceRecorded(state, itemId),
            status: acquisition.uncertainties.length ? "acquisition-unknown" : acquisition.children.find((child) =>
                BLOCKED_CHILD_STATUS[child.status])?.status ?? "missing-inputs",
            action: "acquire", sources: accessible, children: acquisition.children, uncertainties: acquisition.uncertainties, missingPrereqs });
    } else {
        node = blockedNode({ input, itemId, requested: needed, owned: Math.min(needed, owned), pending: Math.min(needed - Math.min(needed, owned), pending), status: acquisitionFallbackStatus(item, input, state), sources });
        node.inventoryRecorded = isItemBalanceRecorded(state, itemId);
    }

    recordDemand({
        state,
        input,
        goalId,
        itemId,
        requested: additionalNeeded,
        owned: Math.min(additionalNeeded, Math.max(0, node.owned - previouslyRequired)),
        planned: Math.min(additionalNeeded, node.planned),
        pending: Math.min(additionalNeeded, node.pending),
        remainingToPlan: Math.max(0, node.remainingToPlan - previouslyRequired),
    });
    return { state, node };
}

function planRecipe(args: {
    input: SharedRequirementInput;
    state: State;
    budget: Budget;
    goalId: string;
    itemId: string;
    quantity: number;
    owned: number;
    pending: number;
    planned: number;
    recipe: RequirementRecipe;
    ancestry: Set<string>;
    depth: number;
    remainingToBuild: number;
}): PlannedDemand {
    const { input, state, budget, goalId, itemId, quantity, owned, pending, planned, recipe, ancestry, depth, remainingToBuild } = args;
    if (recipe.outputQuantity === null || !Number.isSafeInteger(recipe.outputQuantity) || recipe.outputQuantity <= 0) {
        const node = blockedNode({
            input,
            itemId,
            requested: quantity,
            owned,
            pending,
            planned,
            status: "acquisition-unknown",
            uncertainties: ["Recipe output quantity is unknown."],
        });
        recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan: remainingToBuild });
        return { state, node };
    }

    const outputPerRun = recipe.outputQuantity;
    const runs = Math.ceil(remainingToBuild / outputPerRun);
    if (!Number.isSafeInteger(runs) || runs <= 0) {
        const node = blockedNode({ input, itemId, requested: quantity, owned, pending, planned, status: "work-limit" });
        recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan: remainingToBuild });
        return { state, node };
    }

    const children: RequirementPlanNode[] = [];
    const uncertainties: string[] = [];
    let allInputsOwned = true;

    for (const blueprint of recipe.blueprints) {
        const bpQuantity = blueprint.count * (blueprint.consumption === "reusable" ? 1 : runs);
        if (blueprint.consumption === "reusable") {
            const result = planReusableBlueprint({ input, state, budget, goalId, itemId: blueprint.itemId, quantity: bpQuantity, ancestry, depth: depth + 1 });
            children.push(result.node);
            Object.assign(state, result.state);
            if (result.node.status !== "complete") allInputsOwned = false;
        } else {
            const result = planItem({
                input,
                state,
                budget,
                goalId,
                itemId: blueprint.itemId,
                quantity: bpQuantity,
                ancestry,
                depth: depth + 1,
                usage: "consumed-blueprint",
            });
            children.push(result.node);
            Object.assign(state, result.state);
            if (result.node.status !== "complete") allInputsOwned = false;
            if (blueprint.consumption === "unknown") {
                const priorRuns = state.unknownBlueprintCraftRuns.get(blueprint.itemId) ?? 0;
                const totalRuns = priorRuns + runs;
                state.unknownBlueprintCraftRuns.set(blueprint.itemId, totalRuns);
                if (totalRuns > 1) {
                    uncertainties.push(`Blueprint consumption for ${blueprint.itemId} is unknown across ${totalRuns} craft actions; the plan conservatively reserves one copy per action.`);
                    allInputsOwned = false;
                }
            }
        }
    }

    for (const ingredient of recipe.ingredients) {
        const result = planItem({
            input,
            state,
            budget,
            goalId,
            itemId: ingredient.itemId,
            quantity: ingredient.count * runs,
            ancestry,
            depth: depth + 1,
            usage: "ingredient",
        });
        children.push(result.node);
        Object.assign(state, result.state);
        if (result.node.status !== "complete") allInputsOwned = false;
    }

    const creditCost = recipe.buildCredits === null ? null : recipe.buildCredits * runs;
    const creditResult = consumeCredits(state, creditCost);
    if (creditCost === null) {
        uncertainties.push(creditResult.uncertainty!);
        allInputsOwned = false;
    } else if (!state.creditsRecorded) {
        uncertainties.push("Credits inventory is not recorded; Foundry affordability is unknown.");
        allInputsOwned = false;
    } else if (creditResult.remaining > 0) {
        allInputsOwned = false;
    }

    const childBlockedStatuses = children.map((child) => child.status);
    let status: RequirementStatus;
    if (childBlockedStatuses.includes("cycle") || childBlockedStatuses.includes("work-limit")) status = childBlockedStatuses.includes("cycle") ? "cycle" : "work-limit";
    else if (childBlockedStatuses.includes("internal")) status = "internal";
    else if (childBlockedStatuses.includes("acquisition-unknown")) status = "acquisition-unknown";
    else if (childBlockedStatuses.includes("unavailable")) status = "unavailable";
    else if (childBlockedStatuses.includes("progression-locked")) status = "progression-locked";
    else if (uncertainties.length > 0) status = "acquisition-unknown";
    else if (allInputsOwned && uncertainties.length === 0) status = "craftable-now";
    else if (creditResult.remaining > 0 || children.some((child) => child.status === "missing-inputs")) status = "missing-inputs";
    else if (children.some((child) => child.status === "pending")) status = "pending";
    else status = "missing-inputs";

    const produced = runs * outputPerRun;
    const extra = Math.max(0, produced - remainingToBuild);
    if (extra > 0) {
        state.plannedRemaining.set(itemId, (state.plannedRemaining.get(itemId) ?? 0) + extra);
        if (status !== "craftable-now") {
            const previous = state.plannedBatchStatus.get(itemId);
            state.plannedBatchStatus.set(itemId, previous ? worseRequirementStatus(previous, status) : status);
        }
    }

    recordDemand({
        state,
        input,
        goalId,
        itemId,
        requested: quantity,
        owned,
        planned: planned + remainingToBuild,
        pending,
        remainingToPlan: 0,
    });

    return {
        state,
        node: makeNode({
            input,
            itemId,
            requested: quantity,
            owned,
            planned: planned + remainingToBuild,
            pending,
            inventoryRecorded: state.inventoryRecorded.has(itemId),
            status,
            action: "craft",
            recipeId: recipe.id,
            children,
            uncertainties,
        }),
    };
}

const BLOCKED_CHILD_STATUS: Partial<Record<RequirementStatus, true>> = {
    cycle: true,
    "work-limit": true,
    internal: true,
    "acquisition-unknown": true,
    unavailable: true,
    "progression-locked": true,
};

/** Expand the inputs and non-consumed balance thresholds of the selected acquisition method using shared allocation. */
function planAcquisitionInputs(args: {
    input: SharedRequirementInput; state: State; budget: Budget; goalId: string; itemId: string; quantity: number;
    sources: RequirementAcquisitionOption[]; ancestry: Set<string>; depth: number;
}): { children: RequirementPlanNode[]; uncertainties: string[]; selectedSourceId?: string } {
    const { input, state, budget, goalId, itemId, quantity, sources, ancestry, depth } = args;
    const options = sources.flatMap((source) =>
        (source.inputOptions ?? [{ outputQuantity: 1, inputs: [] }]).map((option) => {
            const consumedByItem = new Map<string, number>();
            for (const part of option.inputs) {
                if (part.count > 0) consumedByItem.set(part.itemId, (consumedByItem.get(part.itemId) ?? 0) + part.count);
            }
            const balanceByItem = new Map<string, number>();
            for (const req of [...(source.balanceRequirements ?? []), ...(option.balanceRequirements ?? [])]) {
                if (req.minimum > 0) {
                    balanceByItem.set(req.itemId, Math.max(balanceByItem.get(req.itemId) ?? 0, req.minimum));
                }
            }
            const allPartIds = [...new Set([...consumedByItem.keys(), ...balanceByItem.keys()])].sort();
            return {
                sourceId: source.sourceId,
                outputQuantity: option.outputQuantity,
                inputs: option.inputs,
                consumedByItem,
                balanceByItem,
                allPartIds,
            };
        }),
    );
    if (!options.length) return { children: [], uncertainties: [] };

    const ranked = options
        .filter((option) => {
            if ((option.outputQuantity ?? 0) > 0) return true;
            if (option.inputs.length > 0) return false;
            return [...option.balanceByItem.entries()].every(([id, min]) => currentHeldBalance(state, id) >= min);
        })
        .map((option) => {
            const runs = Math.ceil(quantity / (option.outputQuantity ?? 1));
            let missing = 0;
            let selfCycle = 0;
            for (const partId of option.allPartIds) {
                const perRunConsumed = option.consumedByItem.get(partId) ?? 0;
                const minBalance = option.balanceByItem.get(partId) ?? 0;
                const consumed = perRunConsumed * runs;
                const peak = minBalance > 0
                    ? perRunConsumed * (runs - 1) + Math.max(perRunConsumed, minBalance)
                    : consumed;
                const stockAvail = (state.ownedRemaining.get(partId) ?? 0)
                    + (state.pendingRemaining.get(partId) ?? 0)
                    + (state.plannedRemaining.get(partId) ?? 0);
                const avail = consumed === 0 ? Math.max(stockAvail, currentHeldBalance(state, partId)) : stockAvail;
                const partMissing = Math.max(0, peak - avail);
                missing += partMissing;
                if (ancestry.has(partId) && (consumed > 0 || partMissing > 0)) {
                    selfCycle = 1;
                }
            }
            return { ...option, runs, missing, selfCycle };
        })
        .sort((a, b) =>
            a.selfCycle - b.selfCycle
            || a.missing - b.missing
            || a.runs - b.runs
            || a.inputs.length - b.inputs.length
            || a.sourceId.localeCompare(b.sourceId),
        );

    const chosen = ranked[0];
    if (!chosen) return { children: [], uncertainties: ["The acquisition output quantity is unknown."] };

    const children: RequirementPlanNode[] = [];
    for (const partId of chosen.allPartIds) {
        const perRunConsumed = chosen.consumedByItem.get(partId) ?? 0;
        const minBalance = chosen.balanceByItem.get(partId) ?? 0;
        if (minBalance <= 0) {
            const result = planItem({
                input,
                state,
                budget,
                goalId,
                itemId: partId,
                quantity: perRunConsumed * chosen.runs,
                ancestry,
                depth: depth + 1,
                usage: "ingredient",
            });
            children.push(result.node);
            Object.assign(state, result.state);
            continue;
        }

        const consumed = perRunConsumed * chosen.runs;
        const peakNeeded = perRunConsumed * (chosen.runs - 1) + Math.max(perRunConsumed, minBalance);
        const ownedAvail = state.ownedRemaining.get(partId) ?? 0;
        const pendingAvail = state.pendingRemaining.get(partId) ?? 0;
        const plannedAvail = state.plannedRemaining.get(partId) ?? 0;
        const stockAvail = ownedAvail + pendingAvail + plannedAvail;
        const effectiveAvail = consumed === 0 ? Math.max(stockAvail, currentHeldBalance(state, partId)) : stockAvail;
        const newNeeded = Math.max(0, peakNeeded - effectiveAvail);

        // Non-consumed balance requirement already satisfied by held balance: neither spend ownedRemaining nor add demand.
        if (consumed === 0 && newNeeded === 0) {
            continue;
        }

        const ownedConsumed = Math.min(consumed, ownedAvail);
        const afterOwned = consumed - ownedConsumed;
        const pendingConsumed = Math.min(afterOwned, pendingAvail);
        const afterPending = afterOwned - pendingConsumed;
        const plannedConsumed = Math.min(afterPending, plannedAvail);
        const consumedFromExisting = ownedConsumed + pendingConsumed + plannedConsumed;
        const consumedFromNew = Math.max(0, consumed - stockAvail);
        const retainedFromNew = Math.max(0, newNeeded - consumedFromNew);

        if (newNeeded === 0) {
            const nextPlanned = Math.max(0, plannedAvail - plannedConsumed);
            const batchStatus = state.plannedBatchStatus.get(partId);
            state.ownedRemaining.set(partId, Math.max(0, ownedAvail - ownedConsumed));
            state.pendingRemaining.set(partId, Math.max(0, pendingAvail - pendingConsumed));
            state.plannedRemaining.set(partId, nextPlanned);
            if (nextPlanned === 0) state.plannedBatchStatus.delete(partId);
            state.heldBalance.set(partId, Math.max(0, (state.heldBalance.get(partId) ?? 0) - ownedConsumed));
            const status = resolvedCoveredStatus(consumed, ownedConsumed, pendingConsumed, plannedConsumed, batchStatus);
            recordDemand({
                state,
                input,
                goalId,
                itemId: partId,
                requested: consumed,
                owned: ownedConsumed,
                planned: plannedConsumed,
                pending: pendingConsumed,
                remainingToPlan: 0,
            });
            children.push(makeNode({
                input,
                itemId: partId,
                requested: consumed,
                owned: ownedConsumed,
                planned: plannedConsumed,
                pending: pendingConsumed,
                inventoryRecorded: isItemBalanceRecorded(state, partId),
                status,
                action: "none",
            }));
            continue;
        }

        // Hold unconsumed buffer stock aside while planning the shortfall so existing buffer units are not double-counted.
        const savedOwned = Math.max(0, ownedAvail - ownedConsumed);
        const savedPending = Math.max(0, pendingAvail - pendingConsumed);
        const savedPlanned = Math.max(0, plannedAvail - plannedConsumed);
        state.ownedRemaining.set(partId, 0);
        state.pendingRemaining.set(partId, 0);
        state.plannedRemaining.set(partId, 0);

        const result = planItem({
            input,
            state,
            budget,
            goalId,
            itemId: partId,
            quantity: newNeeded,
            ancestry,
            depth: depth + 1,
            usage: "ingredient",
        });
        Object.assign(state, result.state);

        state.ownedRemaining.set(partId, (state.ownedRemaining.get(partId) ?? 0) + savedOwned);
        state.pendingRemaining.set(partId, (state.pendingRemaining.get(partId) ?? 0) + savedPending);
        const childBlocked = Boolean(BLOCKED_CHILD_STATUS[result.node.status]);
        state.plannedRemaining.set(
            partId,
            (state.plannedRemaining.get(partId) ?? 0) + savedPlanned + (childBlocked ? 0 : retainedFromNew),
        );
        state.heldBalance.set(
            partId,
            Math.max(0, (state.heldBalance.get(partId) ?? 0) - ownedConsumed) + (childBlocked ? 0 : retainedFromNew),
        );

        if (consumedFromExisting > 0) {
            recordDemand({
                state,
                input,
                goalId,
                itemId: partId,
                requested: consumedFromExisting,
                owned: ownedConsumed,
                planned: plannedConsumed,
                pending: pendingConsumed,
                remainingToPlan: 0,
            });
            const totalRequested = result.node.requested + consumedFromExisting;
            const totalOwned = result.node.owned + ownedConsumed;
            const totalPending = result.node.pending + pendingConsumed;
            const totalPlanned = result.node.planned + plannedConsumed;
            children.push({
                ...result.node,
                requested: totalRequested,
                owned: totalOwned,
                pending: totalPending,
                planned: totalPlanned,
                remaining: Math.max(0, totalRequested - totalOwned),
                remainingToPlan: Math.max(0, totalRequested - totalOwned - totalPending - totalPlanned),
            });
        } else {
            children.push(result.node);
        }
    }

    const extra = Math.max(0, chosen.runs * (chosen.outputQuantity ?? 1) - quantity);
    if (extra > 0 && !children.some((child) => BLOCKED_CHILD_STATUS[child.status])) {
        state.plannedRemaining.set(itemId, (state.plannedRemaining.get(itemId) ?? 0) + extra);
        const previous = state.plannedBatchStatus.get(itemId);
        state.plannedBatchStatus.set(itemId, previous ? worseRequirementStatus(previous, "missing-inputs") : "missing-inputs");
        state.heldBalance.set(itemId, (state.heldBalance.get(itemId) ?? 0) + extra);
    }
    // Relic rewards and zero-consumption balance-gated arenas remain alternatives for the same outstanding need.
    return {
        children,
        uncertainties: [],
        ...((chosen.inputs.length > 0 || children.length > 0) && !chosen.sourceId.startsWith("data:relic/")
            ? { selectedSourceId: chosen.sourceId }
            : {}),
    };
}

function planItem(args: {
    input: SharedRequirementInput;
    state: State;
    budget: Budget;
    goalId: string;
    itemId: string;
    quantity: number;
    ancestry: Set<string>;
    depth: number;
    usage: "goal" | "ingredient" | "consumed-blueprint";
}): PlannedDemand {
    const { input, budget, goalId, itemId, ancestry, depth, usage } = args;
    const { state } = args;
    const quantity = safeQuantity(args.quantity);
    budget.work += 1;

    const item = input.items[itemId];
    const inventoryRecorded = isItemBalanceRecorded(state, itemId);

    if (usage === "ingredient" && item?.isBlueprint) {
        // A recipe blueprint is never fabricated from its own recipe graph when
        // it appears as an ingredient; it must be acquired as that exact item.
    }

    const ownedAvailable = state.ownedRemaining.get(itemId) ?? 0;
    const owned = Math.min(quantity, ownedAvailable);
    state.ownedRemaining.set(itemId, Math.max(0, ownedAvailable - owned));
    if (usage !== "goal" && owned > 0) {
        state.heldBalance.set(itemId, Math.max(0, (state.heldBalance.get(itemId) ?? 0) - owned));
    }

    const afterOwned = quantity - owned;
    const pendingAvailable = state.pendingRemaining.get(itemId) ?? 0;
    const pending = Math.min(afterOwned, pendingAvailable);
    state.pendingRemaining.set(itemId, Math.max(0, pendingAvailable - pending));

    const afterPending = afterOwned - pending;
    const plannedAvailable = state.plannedRemaining.get(itemId) ?? 0;
    const planned = Math.min(afterPending, plannedAvailable);
    const nextPlanned = Math.max(0, plannedAvailable - planned);
    const plannedBatchStatus = planned > 0 ? state.plannedBatchStatus.get(itemId) : undefined;
    state.plannedRemaining.set(itemId, nextPlanned);
    if (nextPlanned === 0) state.plannedBatchStatus.delete(itemId);

    const remainingToPlan = quantity - owned - pending - planned;
    if (remainingToPlan <= 0) {
        const status = resolvedCoveredStatus(quantity, owned, pending, planned, plannedBatchStatus);
        recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan: 0 });
        return {
            state,
            node: makeNode({ input, itemId, requested: quantity, owned, planned, pending, inventoryRecorded, status, action: "none" }),
        };
    }

    if (item?.isInternal) {
        recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan });
        return { state, node: blockedNode({ input, itemId, requested: quantity, owned, planned, pending, status: "internal",
            uncertainties: ["This is an internal game record and cannot be farmed."] }) };
    }

    const guardStatus: RequirementStatus | null = ancestry.has(itemId)
        ? "cycle"
        : depth > budget.maxDepth || budget.work > budget.maxWork
            ? "work-limit"
            : null;
    if (guardStatus) {
        const uncertainty = guardStatus === "cycle"
            ? "Recipe dependency cycle detected on this path."
            : depth > budget.maxDepth
                ? "Maximum recipe depth reached."
                : "Maximum requirement work budget reached.";
        recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan });
        return {
            state,
            node: makeNode({
                input,
                itemId,
                requested: quantity,
                owned,
                planned,
                pending,
                inventoryRecorded,
                status: guardStatus,
                action: "blocked",
                uncertainties: [uncertainty],
            }),
        };
    }

    const availableSources = selectableAcquisitions(item, input, state, ancestry);
    const priorUnknownBlueprintCrafts = item?.isBlueprint ? state.unknownBlueprintCraftRuns.get(itemId) ?? 0 : 0;
    const blueprintGoalHasConsumptionUncertainty = usage === "goal" && priorUnknownBlueprintCrafts > 0;
    const pinnedRecipeId = input.preferredRecipeIdByItem?.[itemId];
    const matchingOutputRecipes = (input.recipesByOutput[itemId] ?? [])
        .filter((recipe) => recipe.outputItemId === itemId);
    const isCraftedFrameOrArchwingComponent =
        /^items:\/Lotus\/Types\/Recipes\/(?:WarframeRecipes|ArchwingRecipes)\/.+Component$/.test(itemId) &&
        matchingOutputRecipes.some((recipe) =>
            recipe.blueprints.some((bp) => bp.itemId === `${itemId.slice(0, -"Component".length)}Blueprint`),
        );
    const preference = input.planPreferenceByItem?.[itemId] ?? (isCraftedFrameOrArchwingComponent ? "craft" : "acquire");
    const recipes = (pinnedRecipeId === undefined
        ? matchingOutputRecipes
        : matchingOutputRecipes.filter((recipe) => recipe.id === pinnedRecipeId))
        .sort((a, b) => a.id.localeCompare(b.id));

    if (availableSources.length > 0 && preference !== "craft") {
        const nextAncestry = new Set(ancestry); nextAncestry.add(itemId);
        const acquisition = planAcquisitionInputs({ input, state, budget, goalId, itemId, quantity: remainingToPlan,
            sources: availableSources, ancestry: nextAncestry, depth });
        const missingPrereqs = Array.from(new Set(availableSources.flatMap((source) => source.missingPrereqs ?? []))).sort();
        addAcquisitionNeed({ state, input, goalId, itemId, quantity: remainingToPlan,
            sources: acquisition.selectedSourceId ? availableSources.filter((source) => source.sourceId === acquisition.selectedSourceId) : availableSources });
        recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan });
        return {
            state,
            node: makeNode({
                input,
                itemId,
                requested: quantity,
                owned,
                planned,
                pending,
                inventoryRecorded,
                status: blueprintGoalHasConsumptionUncertainty || acquisition.uncertainties.length ? "acquisition-unknown"
                    : acquisition.children.find((child) => BLOCKED_CHILD_STATUS[child.status])?.status ?? "missing-inputs",
                action: "acquire",
                sources: availableSources,
                children: acquisition.children,
                missingPrereqs,
                uncertainties: [...acquisition.uncertainties, ...(blueprintGoalHasConsumptionUncertainty
                    ? [`Prior planned crafts use ${itemId} with unknown blueprint consumption.`] : [])],
            }),
        };
    }

    if (!item?.isBlueprint && recipes.length > 0) {
        const nextAncestry = new Set(ancestry);
        nextAncestry.add(itemId);
        const candidates: Array<{ state: State; node: RequirementPlanNode; score: [number, number, number, string] }> = [];

        for (const recipe of recipes) {
            const trialState = cloneState(state);
            const beforeAcquisitionQuantity = [...trialState.acquisitionNeeds.values()].reduce((sum, row) => sum + row.quantity, 0);
            const result = planRecipe({
                input,
                state: trialState,
                budget,
                goalId,
                itemId,
                quantity,
                owned,
                pending,
                planned,
                recipe,
                ancestry: nextAncestry,
                depth,
                remainingToBuild: remainingToPlan,
            });
            const afterAcquisitionQuantity = [...result.state.acquisitionNeeds.values()].reduce((sum, row) => sum + row.quantity, 0);
            const addedCreditsMissing = Math.max(0, result.state.creditsDemand - result.state.creditsAllocated);
            const score: [number, number, number, string] = [
                walkStatusWeight(result.node),
                Math.max(0, afterAcquisitionQuantity - beforeAcquisitionQuantity),
                addedCreditsMissing,
                recipe.id,
            ];
            candidates.push({ state: result.state, node: result.node, score });
        }

        candidates.sort((a, b) =>
            a.score[0] - b.score[0] || a.score[1] - b.score[1] || a.score[2] - b.score[2] || a.score[3].localeCompare(b.score[3]),
        );
        if (candidates[0]) return { state: candidates[0].state, node: candidates[0].node };
    }

    if (availableSources.length > 0) {
        const nextAncestry = new Set(ancestry); nextAncestry.add(itemId);
        const acquisition = planAcquisitionInputs({ input, state, budget, goalId, itemId, quantity: remainingToPlan,
            sources: availableSources, ancestry: nextAncestry, depth });
        addAcquisitionNeed({ state, input, goalId, itemId, quantity: remainingToPlan,
            sources: acquisition.selectedSourceId ? availableSources.filter((source) => source.sourceId === acquisition.selectedSourceId) : availableSources });
        recordDemand({ state, input, goalId, itemId, requested: quantity, owned, planned, pending, remainingToPlan });
        return {
            state,
            node: makeNode({ input, itemId, requested: quantity, owned, planned, pending, inventoryRecorded,
                status: acquisition.uncertainties.length ? "acquisition-unknown" : acquisition.children.find((child) =>
                    BLOCKED_CHILD_STATUS[child.status])?.status ?? "missing-inputs",
                action: "acquire", sources: availableSources, children: acquisition.children, uncertainties: acquisition.uncertainties }),
        };
    }

    const leaf = classifyLeaf({ input, state, budget, goalId, itemId, quantity, owned, pending, planned });
    leaf.node.inventoryRecorded = inventoryRecorded;
    return leaf;
}

function flattenNodes(root: RequirementPlanNode): RequirementPlanNode[] {
    return [root, ...root.children.flatMap(flattenNodes)];
}

export function buildSharedRequirementPlan(input: SharedRequirementInput): SharedRequirementPlan {
    const state = createState(input);
    const budget: Budget = {
        work: 0,
        maxWork: Math.max(1, safeQuantity(input.maxWork, 5000)),
        maxDepth: Math.max(1, safeQuantity(input.maxDepth, 32)),
    };

    const orderedGoals = (input.goals ?? [])
        .map((goal, index) => ({ goal, index }))
        .filter(({ goal }) => goal && goal.isActive !== false)
        .sort((a, b) => (safeQuantity(b.goal.priority, 0) - safeQuantity(a.goal.priority, 0)) || a.index - b.index);

    const goalPlans: SharedRequirementPlan["goals"] = [];
    const allocationTrace: RequirementAllocationTrace[] = [];

    for (const { goal } of orderedGoals) {
        const quantity = Math.max(1, safeQuantity(goal.quantity, 1));
        const planned = planItem({
            input,
            state,
            budget,
            goalId: goal.id,
            itemId: goal.itemId,
            quantity,
            ancestry: new Set(),
            depth: 0,
            usage: "goal",
        });
        Object.assign(state, planned.state);
        const root = planned.node;
        const owned = root.owned;
        const pending = root.pending;
        const remaining = Math.max(0, quantity - owned);
        goalPlans.push({ goalId: goal.id, itemId: goal.itemId, quantity, owned, pending, remaining, status: root.status, root });
        for (const node of flattenNodes(root)) {
            allocationTrace.push({
                goalId: goal.id,
                itemId: node.itemId,
                requested: node.requested,
                owned: node.owned,
                pending: node.pending,
                planned: node.planned,
                action: node.action,
                ...(node.recipeId ? { recipeId: node.recipeId } : {}),
                status: node.status,
            });
        }
    }

    const itemNeeds = Array.from(state.itemNeeds.values())
        .map((need) => ({
            ...need,
            goalIds: Array.from(need.goalIds).sort(),
            contributions: Array.from(need.contributions, ([goalId, quantity]) => ({ goalId, quantity }))
                .sort((a, b) => a.goalId.localeCompare(b.goalId)),
        }))
        .sort((a, b) => a.itemId.localeCompare(b.itemId));
    const acquisitionNeeds = Array.from(state.acquisitionNeeds.values())
        .map((need) => ({ ...need, goalIds: Array.from(need.goalIds).sort() }))
        .sort((a, b) => a.itemId.localeCompare(b.itemId));
    const currencyNeeds: RequirementCurrencyNeed[] = [];
    if (state.creditsDemand > 0 || state.creditsUnknownCost) {
        currencyNeeds.push({
            currencyId: "currency:credits",
            totalDemand: state.creditsDemand,
            ownedAllocated: state.creditsAllocated,
            remaining: Math.max(0, state.creditsDemand - state.creditsAllocated),
            inventoryRecorded: state.creditsRecorded,
        });
    }

    return {
        goals: goalPlans,
        itemNeeds,
        acquisitionNeeds,
        currencyNeeds,
        allocationTrace,
        allocationOrder: goalPlans.map((goal) => goal.goalId),
        workUnits: budget.work,
        truncated: budget.work > budget.maxWork,
    };
}
