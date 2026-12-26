const CATALOG_PREFIX_RE = /^(?:items|mods|arcanes|relic|relics|rivens|modsets|moddescriptions):/i;

export function stripDossierCatalogPrefix(id: string): string {
    return id.replace(CATALOG_PREFIX_RE, "");
}

/** Some training-mod exports reuse the standard mod's localized name. */
export function getDossierDisplayName(name: string, id: string | null | undefined, kind?: string): string {
    const clean = name.trim();
    if (!clean || !id || /\bflawed\b/i.test(clean)) return clean;
    const path = stripDossierCatalogPrefix(id);
    if (kind !== "mod" && !/^\/Lotus\/Upgrades\/Mods\//i.test(path)) return clean;
    return /\/beginner\//i.test(path) || /Beginner$/i.test(path) ? `${clean} (Flawed)` : clean;
}
