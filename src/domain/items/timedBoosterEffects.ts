/** Applied booster effects use the exact Public Export effect paths. They are
 * not inventory items. Duration belongs to each acquisition route. */
export const TIMED_BOOSTER_EFFECTS = [
    { label: "Credit Booster", path: "/Lotus/Types/Boosters/CreditBooster" },
    { label: "Resource Booster", path: "/Lotus/Types/Boosters/ResourceAmountBooster" },
    { label: "Resource Drop Chance Booster", path: "/Lotus/Types/Boosters/ResourceDropChanceBooster" },
    { label: "Affinity Booster", path: "/Lotus/Types/Boosters/AffinityBooster" },
    { label: "Mod Drop Chance Booster", path: "/Lotus/Types/Boosters/ModDropChanceBooster" },
] as const;

export const TIMED_BOOSTER_EFFECT_IDS = TIMED_BOOSTER_EFFECTS.map(effect => ("items:" + effect.path) as `items:${string}`);
const effectIds = new Set<string>(TIMED_BOOSTER_EFFECT_IDS);
export function isTimedBoosterEffectId(id: string | null | undefined): boolean {
    return id != null && effectIds.has(id);
}
