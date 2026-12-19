

export type {
    TargetDamagePool,
    StatusTickTargetInput,
    TargetPoolShares,
    TargetPoolMultipliers,
} from "./targetDamagePoolMath";
export {
    calculateStatusTickToTargetPools,
    effectiveDamageProgressMultiplier,
} from "./targetDamagePoolMath";
export type {
    ProjectileCountOutcome,
    DirectTargetDamageInput,
    DirectPoolDamageOutcome,
    DirectTargetDamageResult,
    DirectAttackSequenceInput,
    DirectAttackSequenceResult,
} from "./targetDamageDirect";
export {
    getDiscreteProjectileCountOutcomes,
    calculateDirectDamageToInitialPools,
    simulateDirectAttackSequence,
} from "./targetDamageDirect";
export type {
    ExpectedWeaponEncounterInput,
    ExpectedWeaponEncounterResult,
} from "./targetDamageEncounter";
export {
    simulateExpectedWeaponEncounter,
} from "./targetDamageEncounter";
