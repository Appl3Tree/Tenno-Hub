import type { ModEntry } from "../domain/catalog/modCatalog";
import type { WeaponEntry } from "../domain/catalog/weaponCatalog";
import type { OptimizeGoal, OptimizerOptions, OptimizeResult } from "../domain/logic/buildOptimizerCore";
import type { ExpectedWeaponEncounterInput, ExpectedWeaponEncounterResult } from "../domain/logic/targetDamage";

export interface OptimizerTask {
    weapon: WeaponEntry;
    availableMods: ModEntry[];
    goal: OptimizeGoal;
    slotCount: number;
    options: OptimizerOptions;
}

export const DEFAULT_OPTIMIZER_TIMEOUT_MS = 45_000;

export interface OptimizerRunOptions {
    timeoutMs?: number;
}

export interface OptimizeRequest extends OptimizerTask {
    id: number;
    kind?: never;
}

export interface SimulateEncounterRequest {
    id: number;
    kind: "simulateEncounter";
    encounterInput: ExpectedWeaponEncounterInput;
}

export type WorkerInboundRequest = OptimizeRequest | SimulateEncounterRequest;

export interface OptimizeResponse {
    id: number;
    result?: OptimizeResult;
    encounterResult?: ExpectedWeaponEncounterResult;
    error?: string;
    durationMs?: number;
}
