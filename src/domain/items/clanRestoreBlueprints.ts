/** Distinct reusable Clan Dojo blueprints. The number describes the Foundry output. */
const families = [
    { stem: "Ammo", lab: "Chemical", source: "chem-lab", label: "Ammo", output: "Ammo" },
    { stem: "Energy", lab: "Energy", source: "energy-lab", label: "Energy", output: "Energy" },
    { stem: "Heal", lab: "Bio", source: "bio-lab", label: "Health", output: "Heal" },
    { stem: "Shield", lab: "Energy", source: "energy-lab", label: "Shield", output: "Shield" },
] as const;

export const CLAN_RESTORE_BLUEPRINTS = families.flatMap(family => ([1, 10, 100] as const).map(quantity => {
    const leaf = quantity === 1 ? `ClanTeam${family.stem}Blueprint`
        : quantity === 10 ? `ClanTenTeam${family.stem}Blueprint` : `LargeHundredTeam${family.stem}Blueprint`;
    const path = `/Lotus/Weapons/ClanTech/${family.lab}/${leaf}`;
    const baseName = `Squad ${family.label} Restore (${quantity === 100 ? "Large" : "Medium"}) Blueprint`;
    return { path, id: "items:" + path, quantity, sourceId: "data:dojo/" + family.source,
        labLabel: family.source.replace("-", " "), baseName, displayName: `${quantity}x ${baseName}`,
        outputPath: `/Lotus/Types/Restoratives/${quantity === 100 ? "Syndicate" : "Clan"}Team${family.output}Totem`,
        wiki: `Squad_${family.label}_Restore`, slug: family.label.toLowerCase() };
}));

/** Market blueprints whose ten-unit variants share their single-unit names. */
export const MARKET_RESTORATIVE_BATCHES = [
    { path: "/Lotus/Types/StoreItems/Consumables/TenCipherBlueprint", outputPath: "/Lotus/Types/Restoratives/Cipher",
        baseName: "Cipher Blueprint" },
    ...families.map(family => ({
        path: `/Lotus/Types/StoreItems/Consumables/Restoratives/TenTeam${family.stem}TotemBlueprint`,
        outputPath: `/Lotus/Types/Restoratives/Team${family.stem}Totem`,
        baseName: `Squad ${family.label} Restore (Small) Blueprint`,
    })),
].map(b => ({ ...b, id: "items:" + b.path, displayName: "10x " + b.baseName }));
