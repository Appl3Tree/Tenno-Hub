import { SY, getSyndicateDisplayName } from "../ids/syndicateIds";

/** Profile aliases are kept together so both adapters resolve the same identity. */
type ProfileSyndicateDefinition = {
    id: string;
    tags: string[];
    aliases: string[];
    dailyField?: string;
    model: "standing" | "event-standing" | "rankless" | "special";
    minRank: number;
    maxRank: number;
};

const standing = (id: string, tag: string, aliases: string[], dailyField?: string, minRank = 0, maxRank = 5): ProfileSyndicateDefinition =>
    ({ id, tags: [tag], aliases, dailyField, model: "standing", minRank, maxRank });
const special = (id: string, tag: string, aliases: string[], dailyField?: string): ProfileSyndicateDefinition =>
    ({ id, tags: [tag], aliases, dailyField, model: "special", minRank: 0, maxRank: 5 });

export const PROFILE_SYNDICATES: ProfileSyndicateDefinition[] = [
    standing(SY.STEEL_MERIDIAN, "SteelMeridianSyndicate", [], "DailyAffiliation", -2),
    standing(SY.ARBITERS_OF_HEXIS, "ArbitersSyndicate", ["Arbiters of Hexis"], "DailyAffiliation", -2),
    standing(SY.CEPHALON_SUDA, "CephalonSudaSyndicate", ["Cephalon Suda"], "DailyAffiliation", -2),
    standing(SY.THE_PERRIN_SEQUENCE, "PerrinSyndicate", ["The Perrin Sequence", "Perrin Sequence"], "DailyAffiliation", -2),
    standing(SY.RED_VEIL, "RedVeilSyndicate", ["Red Veil"], "DailyAffiliation", -2),
    standing(SY.NEW_LOKA, "NewLokaSyndicate", ["New Loka"], "DailyAffiliation", -2),
    standing(SY.OSTRON, "CetusSyndicate", ["Ostron", "Ostrons"], "DailyAffiliationCetus"),
    standing(SY.THE_QUILLS, "QuillsSyndicate", ["The Quills", "Quills"], "DailyAffiliationQuills"),
    standing(SY.SOLARIS_UNITED, "SolarisSyndicate", ["Solaris United"], "DailyAffiliationSolaris"),
    standing(SY.VOX_SOLARIS, "VoxSyndicate", ["Vox Solaris"], "DailyAffiliationVox"),
    standing(SY.VENTKIDS, "VentKidsSyndicate", ["Ventkids", "Vent Kids"], "DailyAffiliationVentkids"),
    standing(SY.ENTRATI, "EntratiSyndicate", ["Entrati"], "DailyAffiliationEntrati"),
    standing(SY.NECRALOID, "NecraloidSyndicate", ["Necraloid"], "DailyAffiliationNecraloid", 0, 3),
    standing(SY.CAVIA, "EntratiLabSyndicate", ["Cavia"], "DailyAffiliationCavia"),
    standing(SY.THE_HOLDFASTS, "ZarimanSyndicate", ["The Holdfasts", "Holdfasts"], "DailyAffiliationZariman"),
    standing(SY.THE_HEX, "HexSyndicate", ["The Hex"], "DailyAffiliationHex"),
    standing(SY.FORNAX_ALLIANCE, "TauFornaxSyndicate", ["Fornax Alliance"], "DailyAffiliationTaufornax"),
    standing(SY.CLEAVING_GLAIVE, "HighMoonSyndicate", ["The Cleaving Glaive", "Cleaving Glaive"], "DailyAffiliationGlaive"),
    { id: SY.CEPHALON_SIMARIS, tags: ["LibrarySyndicate"], aliases: ["Cephalon Simaris"], dailyField: "DailyAffiliationLibrary", model: "rankless", minRank: 0, maxRank: 0 },
    standing(SY.CONCLAVE, "ConclaveSyndicate", ["Conclave"], "DailyAffiliationPvp"),
    { id: SY.OPERATIONAL_SUPPLY, tags: ["EventSyndicate"], aliases: ["Operational Supply"], model: "event-standing", minRank: 0, maxRank: 3 },
    special(SY.KAHLS_GARRISON, "KahlSyndicate", ["Kahl's Garrison", "Kahls Garrison"]),
    special(SY.NIGHTCAP, "NightcapJournalSyndicate", ["Nightcap"]),
];

export function resolveProfileSyndicate(name: string): ProfileSyndicateDefinition | undefined {
    const key = name.trim().toLowerCase();
    return PROFILE_SYNDICATES.find(d =>
        [d.id, getSyndicateDisplayName(d.id), ...d.tags, ...d.aliases].some(v => v.toLowerCase() === key));
}

const HISTORICAL_NIGHTWAVE_SEASONS: Record<string, true> = {
    "the emissary": true,
    "wolf of saturn six": true,
    "the glassmaker": true,
    "glassmaker": true,
    "intermission": true,
    "intermission ii": true,
    "intermission iii": true,
    "nora's choice": true,
};

export function isNightwaveSeason(name: string): boolean {
    const trimmed = name.trim();
    const lower = trimmed.toLowerCase();
    return (
        /^RadioLegion(?:\d+|Intermission\d+)Syndicate$/i.test(trimmed) ||
        HISTORICAL_NIGHTWAVE_SEASONS[lower] === true ||
        /^nora's mix\b/i.test(trimmed)
    );
}
