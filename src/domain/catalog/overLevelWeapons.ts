// src/domain/catalog/overLevelWeapons.ts
//
// Overlevel weapons are weapons that can exceed the standard rank 30 cap.
// They require the player to reach rank 40 (via 5x Forma) to count as mastered.
// Because the affinity needed varies with each Forma cycle, their mastery cannot be
// determined from XP alone — players must confirm mastery manually.
//
// Affected weapon families: Kuva Lich, Tenet, Technocyte Coda, Paracesis.

import { FULL_CATALOG } from "./loadFullCatalog";

const OVERLEVEL_NAME_PREFIXES = ["Kuva ", "Tenet ", "Coda ", "Dual Coda ", "Dual Tenet ", "Dual Kuva "];
const OVERLEVEL_EXACT_NAMES = new Set(["Paracesis"]);
const OVERLEVEL_WEAPON_CATEGORIES = new Set(["primary", "secondary", "melee"]);

function buildOverLevelWeaponPaths(): Set<string> {
    const paths = new Set<string>();

    for (const id of FULL_CATALOG.displayableInventoryItemIds) {
        const rec = FULL_CATALOG.recordsById[id];
        if (!rec) continue;
        const cats = (rec.categories ?? []).map((cat) => String(cat).toLowerCase());
        if (!cats.some((cat) => OVERLEVEL_WEAPON_CATEGORIES.has(cat))) continue;

        const name = String(rec.displayName ?? "");
        if (!name || name.endsWith(" Blueprint")) continue;

        const path = String(id).replace(/^items:/, "");
        if (!path || path.includes("/Types/Recipes/")) continue;

        if (
            OVERLEVEL_NAME_PREFIXES.some((prefix) => name.startsWith(prefix)) ||
            OVERLEVEL_EXACT_NAMES.has(name)
        ) {
            paths.add(path);
        }
    }

    return paths;
}

/** Set of Lotus paths for all overlevel weapons (Kuva/Tenet/Coda/Paracesis). */
export const OVERLEVEL_WEAPON_PATHS: Set<string> = buildOverLevelWeaponPaths();

/** Returns true if the given Lotus path is an overlevel weapon (rank 40 cap). */
export function isOverLevelWeapon(path: string): boolean {
    return OVERLEVEL_WEAPON_PATHS.has(path);
}
