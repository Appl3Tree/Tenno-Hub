import type { ModEntry } from "../domain/catalog/modCatalog";
import type { WeaponEntry } from "../domain/catalog/weaponCatalog";
import type { OptimizeGoal, OptimizerOptions, OptimizeResult } from "../domain/logic/buildOptimizerCore";

export interface OptimizerTask {
    weapon: WeaponEntry;
    availableMods: ModEntry[];
    goal: OptimizeGoal;
    slotCount: number;
    options: OptimizerOptions;
}

export interface OptimizeRequest extends OptimizerTask {
    id: number;
}

export interface OptimizeResponse {
    id: number;
    result?: OptimizeResult;
    error?: string;
}
