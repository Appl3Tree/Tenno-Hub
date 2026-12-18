import type { SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

export type NamedModIndex = ReadonlyMap<string, readonly string[]>;

/** Overframe preserves variant names and exact paths that WFCD sometimes
 * displays without their prefixes. Only exact, unique candidate joins qualify. */
export function buildNamedModIndex(raw: unknown): NamedModIndex {
    const index = new Map<string, string[]>();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return index;
    for (const [path, value] of Object.entries(raw)) {
        if (!path.startsWith("/Lotus/Upgrades/Mods/") || !value || typeof value !== "object") continue;
        const record = value as { path?: unknown; name?: unknown };
        if (record.path !== path || typeof record.name !== "string" || !record.name.trim()) continue;
        const name = record.name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
        const entries = index.get(name) ?? [];
        entries.push("mods:" + path); index.set(name, entries);
    }
    return index;
}

export function resolveNamedModIdentity(name: string, candidates: readonly string[], index: NamedModIndex): { id: string; evidence: SourceEvidence } | null {
    const key = name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const matches = [...new Set(index.get(key) ?? [])].filter((id) => candidates.includes(id));
    if (matches.length !== 1) return null;
    const id = matches[0]!;
    return { id, evidence: { source: "overframe", dataset: "external/overframe-gg/mods.json",
        recordPath: id.slice("mods:".length), field: "name and path", sourceUrl: "https://overframe.gg/", confidence: "verified" } };
}

// Exact standard mod identities from Wiki Module:Mods/data. WFCD's display
// names can omit variant prefixes, so the official table's unprefixed name
// must not be assigned to Beginner or other variant paths.
const standardMods: Record<string, string> = {
    "scorch": "mods:/Lotus/Upgrades/Mods/Pistol/DualStat/FireEventPistolMod",
    "seeker": "mods:/Lotus/Upgrades/Mods/Pistol/WeaponPunctureDepthMod",
    "retribution": "mods:/Lotus/Upgrades/Mods/Warframe/AvatarRevengeDamageMelee",
    "magazine warp": "mods:/Lotus/Upgrades/Mods/Rifle/WeaponClipMaxMod",
    "pistol gambit": "mods:/Lotus/Upgrades/Mods/Pistol/WeaponCritChanceMod",
    "deep freeze": "mods:/Lotus/Upgrades/Mods/Pistol/WeaponFreezeDamageMod",

    "infected clip": "mods:/Lotus/Upgrades/Mods/Rifle/WeaponToxinDamageMod",
    "fury": "mods:/Lotus/Upgrades/Mods/Melee/WeaponFireRateMod",
    "melee prowess": "mods:/Lotus/Upgrades/Mods/Melee/WeaponStunChanceMod",
    "no return": "mods:/Lotus/Upgrades/Mods/Pistol/WeaponArmorPiercingDamageMod",
    "hornet strike": "mods:/Lotus/Upgrades/Mods/Pistol/WeaponDamageAmountMod",
    "serration": "mods:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod",
    "stretch": "mods:/Lotus/Upgrades/Mods/Warframe/AvatarAbilityRangeMod",

    "fast deflection": "mods:/Lotus/Upgrades/Mods/Warframe/AvatarShieldRechargeRateMod",
    "hellfire": "mods:/Lotus/Upgrades/Mods/Rifle/WeaponFireDamageMod",
    "heated charge": "mods:/Lotus/Upgrades/Mods/Pistol/WeaponFireDamageMod",
    "molten impact": "mods:/Lotus/Upgrades/Mods/Melee/WeaponFireDamageMod",
    "pressure point": "mods:/Lotus/Upgrades/Mods/Melee/WeaponMeleeDamageMod",
};

// Wiki Module:InternalNames distinguishes Railjack resources from similarly
// named nodes and other catalog records.
const railjackResources: Record<string, string> = {
    "asterite": "AsteriteRailjackItem",
    "aucrux capacitors": "AucruxRailjackItem",
    "bracoid": "BracoidRailjackItem",
    "carbides": "CarbidesRailjackItem",
    "copernics": "CopernicsRailjackItem",
    "cubic diodes": "CubicsRailjackItem",
    "fresnels": "FresnelsRailjackItem",
    "gallos rods": "GallosRailjackItem",
    "isos": "IsosRailjackItem",
    "kesslers": "KesslersRailjackItem",
    "komms": "KommsRailjackItem",
    "nullstones": "NullstonesRailjackItem",
    "pustrels": "PustrelsRailjackItem",
    "ticor plate": "ScrapRailjackItem",
};

// The Wiki identifies the single resource by internal name. The separately named
// bundle shares its display name in the catalog and must never receive drop rows.
const identities: Record<string, { id: string; url: string }> = {
    "entrati lanthorn": {
        id: "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB",
        url: "https://wiki.warframe.com/w/Module:Resources/data",
    },
};

/** Only the explicitly reviewed standard identity can resolve a stripped mod name. */
export function resolveVerifiedStandardModIdentity(name: string, candidates: readonly string[]): { id: string; evidence: SourceEvidence } | null {
    const normalized = name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const id = standardMods[normalized];
    if (!id || !candidates.includes(id)) return null;
    return { id, evidence: { source: "warframe-wiki", dataset: "Warframe Wiki: Module:Mods/data",
        recordPath: id.slice("mods:".length), field: "Name and InternalName",
        sourceUrl: "https://wiki.warframe.com/w/Module:Mods/data", confidence: "verified" } };
}

export function resolveVerifiedOfficialIdentity(name: string, row: OfficialRow, candidates: readonly string[]): { id: string; evidence: SourceEvidence } | null {
    const normalized = name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    // Arcane Steadfast has ability-specific listener records with the same name.
    if (normalized === "arcane steadfast" && row.section === "Missions"
        && row.sourceId === "data:node/mars/tyana-pass") {
        const id = "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast";
        if (candidates.includes(id)) return { id, evidence: { source: "warframe-wiki",
            dataset: "Warframe Wiki: Module:Arcane/data", recordPath: id.slice("mods:".length),
            field: "Arcane Steadfast InternalName", sourceUrl: "https://wiki.warframe.com/w/Module:Arcane/data",
            confidence: "verified" } };
    }
    // Sabotage cache quantities are ordinary Polymer Bundle pickups, not the
    // separately named tutorial and raid reward records.
    if (normalized === "polymer bundle" && row.section === "Missions" && row.gameMode === "Caches"
        && /^(240|300)X\s+Polymer Bundle$/i.test(row.label)) {
        const id = "items:/Lotus/Types/Items/MiscItems/PolymerBundle";
        if (candidates.includes(id)) return { id, evidence: { source: "warframe-wiki",
            dataset: "Warframe Wiki: Reactor Sabotage and Sabotage", recordPath: id.slice("items:".length),
            field: "resource cache reward", sourceUrl: row.label.startsWith("240")
                ? "https://wiki.warframe.com/w/Reactor_Sabotage" : "https://wiki.warframe.com/w/Sabotage", confidence: "verified" } };
    }
    // Wrath is Orion's signature scythe. The public export retains Orion in
    // the blueprint path, while both scythe blade blueprints share a catalog name.
    if (normalized === "wrath blade blueprint" && row.section === "Missions"
        && row.sourceId === "data:node/uranus/scorias-angel" && row.gameMode === "Skirmish") {
        const id = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/OrionScytheBladeBlueprint";
        if (candidates.includes(id)) return { id, evidence: { source: "warframe-wiki",
            dataset: "Warframe Wiki: Wrath", recordPath: id.slice("items:".length),
            field: "Orion's signature scythe and Scoria's Angel blueprint",
            sourceUrl: "https://wiki.warframe.com/w/Wrath", confidence: "verified" } };
    }
    // Wiki internal-name mappings identify the named Riven rewards. WFCD also
    // exposes separate Raw records with the same display names.
    if (["Missions", "Dynamic Location Rewards", "Sorties", "Keys"].includes(row.section)) {
        const rivenNames: Record<string, string> = {
            "rifle riven mod": "LotusRifleRandomModRare",
            "pistol riven mod": "LotusPistolRandomModRare",
            "shotgun riven mod": "LotusShotgunRandomModRare",
            "melee riven mod": "PlayerMeleeWeaponRandomModRare",
            "kitgun riven mod": "LotusModularPistolRandomModRare",
            "zaw riven mod": "LotusModularMeleeRandomModRare",
        };
        const path = rivenNames[normalized];
        const id = path && "mods:/Lotus/Upgrades/Mods/Randomized/" + path;
        if (id && candidates.includes(id)) return { id, evidence: { source: "warframe-wiki",
            dataset: "Warframe Wiki: Module:InternalNames", recordPath: id.slice("mods:".length),
            field: "Riven name and internal path", sourceUrl: "https://wiki.warframe.com/w/Module:InternalNames/doc",
            confidence: "verified" } };
    }
    // Hallowed Flame caches award the ordinary fishing Boot and genetic code.
    // The similarly named Prime component and starter pack are separate items.
    if (row.section === "Dynamic Location Rewards"
        && ["data:transient/hallowed-flame-mission-caches", "data:transient/hallowed-flame-endurance-caches"].includes(row.sourceId)) {
        const cacheItems: Record<string, string> = {
            "boot": "items:/Lotus/Types/Items/Fish/Eidolon/GrineerBootItem",
            "kavat genetic code": "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature",
        };
        const id = cacheItems[normalized];
        if (id && candidates.includes(id)) return { id, evidence: { source: "wfcd",
            dataset: "external/warframe-items/raw/All.json", recordPath: id.slice("items:".length),
            field: "Exact item name, excluding separately named component or starter pack",
            sourceUrl: "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/All.json",
            confidence: "verified" } };
    }
    // Steel Essence's 20-pack is a store bundle, not the pickup or mission reward.
    if (normalized === "steel essence" && ["Missions", "Blueprint/Item Drops by Source",
        "Resource Drops by Source", "Dynamic Location Rewards"].includes(row.section)) {
        const id = "items:/Lotus/Types/Items/MiscItems/SteelEssence";
        if (candidates.includes(id)) return { id, evidence: { source: "warframe-wiki",
            dataset: "Warframe Wiki: Steel Essence", recordPath: id.slice("items:".length),
            field: "resource acquisition, distinct from the 20-pack", sourceUrl: "https://wiki.warframe.com/w/Steel_Essence", confidence: "verified" } };
    }
    // Conclave reward tables use ordinary resources, not the separately named
    // Junction/tutorial reward records. The Wiki lists these resource payouts.
    const conclaveResources: Record<string, string> = {
        "salvage": "Salvage",
        "polymer bundle": "PolymerBundle",
    };
    if (row.section === "Missions" && row.gameMode === "Conclave" && conclaveResources[normalized]) {
        const id = "items:/Lotus/Types/Items/MiscItems/" + conclaveResources[normalized];
        if (candidates.includes(id)) return { id, evidence: { source: "warframe-wiki",
            dataset: "Warframe Wiki: Conclave/Rewards", recordPath: id.slice("items:".length),
            field: "Conclave resource reward", sourceUrl: "https://wiki.warframe.com/w/Conclave/Rewards", confidence: "verified" } };
    }
    const railjack = railjackResources[normalized];
    if (railjack && row.section !== "Relics") {
        const id = "items:/Lotus/Types/Items/RailjackMiscItems/" + railjack;
        if (candidates.includes(id)) return { id, evidence: { source: "warframe-wiki",
            dataset: "Warframe Wiki: Module:InternalNames", recordPath: id.slice("items:".length),
            field: "internal name mapping", sourceUrl: "https://wiki.warframe.com/w/Module:InternalNames/doc", confidence: "verified" } };
    }
    if (normalized === "kuva" && (row.section !== "Relics" || (row.sourceId.startsWith("data:relic/requiem/")
        && /^1200X\s+Kuva$/i.test(row.label)))) {
        const id = "items:/Lotus/Types/Items/MiscItems/Kuva";
        if (candidates.includes(id)) return { id, evidence: { source: "wfcd",
            dataset: "external/warframe-items/raw/All.json", recordPath: id.slice("items:".length),
            field: "name and uniqueName", sourceUrl: "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/All.json", confidence: "verified" } };
    }
    if (row.section === "Mod Drops by Source" || row.section === "Missions" || row.section === "Keys" || row.section.endsWith("Bounty Rewards")) {
        const standard = resolveVerifiedStandardModIdentity(name, candidates);
        if (standard) return standard;
    }
    if (row.section !== "Missions" && !row.section.endsWith("Bounty Rewards")) return null;
    const match = identities[name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()];
    if (!match || !candidates.includes(match.id)) return null;
    return { id: match.id, evidence: { source: "warframe-wiki", dataset: "Warframe Wiki: Module:Resources/data",
        recordPath: match.id.slice("items:".length), field: "InternalName", sourceUrl: match.url, confidence: "verified" } };
}
