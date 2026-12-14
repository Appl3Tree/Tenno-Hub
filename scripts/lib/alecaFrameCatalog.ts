export const ALECA_FRAME_ITEM_CATEGORY_DATASETS = [
    "Arcanes", "Arch-Gun", "Arch-Melee", "Archwing", "Components", "Fish", "Gear", "Glyphs",
    "Honoria", "Melee", "Misc", "Mods", "Pets", "Primary", "Railjack", "Relics", "Resources",
    "Secondary", "SentinelWeapons", "Sentinels", "Sigils", "Skins", "Warframes",
] as const;

// These describe sources or progression entities, not collectible item identities.
export const ALECA_FRAME_SOURCE_CATEGORY_DATASETS = ["Node", "Quests"] as const;

export const ALECA_FRAME_ALL_CATEGORY_DATASETS = [
    ...ALECA_FRAME_ITEM_CATEGORY_DATASETS,
    ...ALECA_FRAME_SOURCE_CATEGORY_DATASETS,
] as const;
