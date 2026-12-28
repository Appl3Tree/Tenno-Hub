/**
 * Pure Lotus-path predicates for modular assembly parts and their mastery-bearing primary components.
 * Kept free of heavy catalog JSON imports so both browser Inventory/Dossier code and Node generators can share it.
 */

const BLUEPRINT_SUFFIX_RE = /Blueprint$/i;

export function isModularAssemblyPartPath(path: string): boolean {
    if (!path) return false;
    return (
        path.includes("/Weapons/Ostron/Melee/ModularMelee") ||
        path.includes("/OperatorAmplifiers/") ||
        path.includes("/Weapons/SolarisUnited/Primary/SUModularPrimary") ||
        path.includes("/Weapons/SolarisUnited/Secondary/SUModularSecondary") ||
        path.includes("/Weapons/Infested/Pistols/InfKitGun/") ||
        path.includes("/Types/Vehicles/Hoverboard/HoverboardParts/") ||
        path.includes("/Types/Friendly/Pets/MoaPets/MoaPetParts/") ||
        path.includes("/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/") ||
        path.includes("/Types/Friendly/Pets/CreaturePets/CreaturePetParts/")
    );
}

export function isKDriveDeckPath(path: string): boolean {
    return Boolean(path) && !BLUEPRINT_SUFFIX_RE.test(path) && /\/HoverboardParts\/PartComponents\/.*Deck$/i.test(path);
}

export function isAmpPrismPath(path: string): boolean {
    return (
        Boolean(path) &&
        !BLUEPRINT_SUFFIX_RE.test(path) &&
        /\/OperatorAmplifiers\/(?:.*\/Barrel\/.*BarrelPart[A-Z0-9]*|SentTrainingAmplifier\/SentAmpTrainingBarrel)$/i.test(path)
    );
}

export function isZawStrikePath(path: string): boolean {
    return Boolean(path) && !BLUEPRINT_SUFFIX_RE.test(path) && /\/ModularMelee.*\/Tips?\/(?!PvPVariant)/i.test(path);
}

export function isZawNonStrikeComponentPath(path: string): boolean {
    return (
        Boolean(path) &&
        !BLUEPRINT_SUFFIX_RE.test(path) &&
        /\/Weapons\/Ostron\/Melee\/ModularMelee[^/]+\/(?:Balance|Handles?)\//i.test(path)
    );
}

export function isKitgunChamberPath(path: string): boolean {
    return (
        Boolean(path) &&
        !BLUEPRINT_SUFFIX_RE.test(path) &&
        /\/(?:SUModularSecondarySet1|InfKitGun)\/Barrels?\/.*Barrel.*Part$/i.test(path)
    );
}

export function isModularCompanionHeadPath(path: string): boolean {
    return (
        Boolean(path) &&
        !BLUEPRINT_SUFFIX_RE.test(path) &&
        (
            /\/Types\/Friendly\/Pets\/MoaPets\/MoaPetParts\/MoaPetHead/i.test(path) ||
            /\/Types\/Friendly\/Pets\/ZanukaPets\/ZanukaPetParts\/ZanukaPetPartHead/i.test(path)
        )
    );
}

export function isModularNonMasteryCompanionPartPath(path: string): boolean {
    if (!path || BLUEPRINT_SUFFIX_RE.test(path)) return false;
    return (
        path.includes("/Types/Friendly/Pets/CreaturePets/CreaturePetParts/") ||
        (path.includes("/Types/Friendly/Pets/MoaPets/MoaPetParts/") && !/MoaPetHead/i.test(path)) ||
        (path.includes("/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/") && !/ZanukaPetPartHead/i.test(path))
    );
}

/**
 * Mastery-bearing modular primary part paths (matching masteryEquipment.ts).
 * Excludes blueprints, non-mastery assembly parts, generic HoverboardSuit, and exalted boards (e.g. Merulina / Merulina Prime).
 */
export function isModularMasteryDriverPath(path: string): boolean {
    if (!path || BLUEPRINT_SUFFIX_RE.test(path)) return false;
    return (
        isModularCompanionHeadPath(path) ||
        isZawStrikePath(path) ||
        isKitgunChamberPath(path) ||
        isKDriveDeckPath(path) ||
        isAmpPrismPath(path)
    );
}
