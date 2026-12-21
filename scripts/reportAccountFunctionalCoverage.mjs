import { readFileSync, writeFileSync } from "node:fs";

// This review is separate from the structural disposition in account-api-coverage.md.
// A displayed raw value is metadata until it has a verified feature interpretation.
const flows = {
    Identity: ["Integrated", "profileImport.ts → store identity guard → player/account ID", "accountIntegration.test.ts"],
    Alliance: ["Integrated", "profileObservations → mergeAccountObservations → AccountProfile membership indicator", "accountIntegration.test.ts"],
    Affiliations: ["Integrated", "profileObservations → store syndicates → Syndicates, requirements and active Nightwave", "accountIntegration.test.ts"],
    Daily: ["Integrated", "profileObservations → merged dailyAllowances → dailyAllowances selector → Dashboard and Daily Reset", "accountIntegration.test.ts"],
    Missions: ["Integrated", "profileImport → store missions → Star Chart and prerequisite selectors", "profileImport.test.ts; crossFeatureAccount.test.ts"],
    Challenges: ["Integrated", "profileImport → store challenges → Challenges and Achievements", "accountIntegration.test.ts"],
    Mastery: ["Integrated", "profileImport → store mastery → mastery selectors and views", "profileImport.test.ts; masteryEngine.test.ts"],
    Intrinsics: ["Integrated", "profileImport → store intrinsics → Intrinsics", "profileImport.test.ts"],
    Player: ["Integrated", "profileImport → player state → profile header and AccountProfile", "accountIntegration.test.ts"],
    Statistics: ["Integrated", "profileObservations → merged statistics → AccountProfile statistics and verified Codex scan progress", "accountIntegration.test.ts; wikiResearch.test.ts"],
    Totals: ["Integrated", "profileObservations → merged totals → AccountProfile statistics", "accountIntegration.test.ts"],
    Races: ["Integrated", "profileObservations → merged races → AccountProfile statistics", "accountIntegration.test.ts"],
    Metadata: ["Integrated", "profileObservations → syndicatePrereqs quest derivation, Prerequisites provenance and AccountProfile", "accountFieldUpgrades.test.ts; accountIntegration.test.ts"],
    Pools: ["Integrated", "profileObservations → Intrinsics unspent LPP_SPACE/LPP_DRIFTER pool reconciliation and AccountProfile", "accountFieldUpgrades.test.ts; accountIntegration.test.ts"],
    Equipped: ["Integrated", "equippedObservations → AccountProfile Preset Equipment and Build Planner capacity/polarity handoff", "accountFieldUpgrades.test.ts; accountIntegration.test.ts"],
    FocusSelection: ["Integrated", "profileObservations → merged focusSchool → AccountProfile reported school", "accountIntegration.test.ts"],
    Loadout: ["Intentionally excluded", "Cosmetic and configuration fields have no verified progression or build mapping", "None"],
    Internal: ["Intentionally excluded", "Server and cache fields have no progression consumer", "None"],
    Excluded: ["Intentionally excluded", "No verified progression consumer or appropriate privacy scope", "None"],
    Unresolved: ["Metadata only", "Reported title type retained without inferred semantics", "accountIntegration.test.ts"],
    Envelope: ["Structural", "Profile parser selects the response root", "profileImport.test.ts"]
};

function classify(path, type, group) {
    if (type === "dict" || type === "list") return "Structural";
    if (/\.ItemId\.\$oid$/.test(path)) return "Structural";
    if (/\.(GuildId\.\$oid|PlatformNames\[\]|DeathMarks\[\]|DeathSquadable|Harvestable|TitleType|Stats\.GuildName)$/.test(path)) return "Integrated";
    if (/\.Polarity\[\]\.(Slot|Value)$/.test(path)) return "Integrated";
    if (/\.(Features|FocusLens|Polarized)$/.test(path) || path.endsWith(".InfestationDate.$date.$numberLong")) return "Integrated";
    if (/\.LoadOutPreset\.(n|h\.mod|[lmps]\.mod)$/.test(path)) return "Integrated";
    if (path.endsWith(".WeaponSkins[].ItemType")) return "Intentionally excluded";
    if (path.endsWith(".Missions[].Tier")) return "Integrated";
    if (path.endsWith(".Affiliations[].Standing")) return "Integrated";
    if (/\.DailyAffiliation(Kahl|Pvp|Library|Necraloid)$/.test(path)) return "Integrated";
    if (/\.Stats\.(PvpGamesPendingMask|PvpPveGamesPendingMask)$/.test(path)) return "Intentionally excluded";
    if (/\.Stats\.(PlayerLevel|Rank)$/.test(path)) return "Metadata only";
    if (group === "Metadata" && path.endsWith(".$numberLong")) return "Integrated";
    if (group === "Metadata" && path.endsWith(".Created")) return "Integrated";
    if (group === "Metadata" && path.includes(".Created.")) return "Integrated";
    return flows[group][0];
}

const input = readFileSync("docs/account-api-coverage.md", "utf8");
const rows = [...input.matchAll(/^\| `([^`]+)` \| ([^|\r\n]+) \| (\w+) \| (\w+) \|/gm)]
    .map(([, path, rawType, group]) => {
        const type = rawType.trim();
        if (!flows[group]) throw new Error(`Unknown group ${group}`);
        const status = classify(path, type, group);
        const flow = flows[group];
        return { path, type, group, status, flow };
    });
if (rows.length !== 368 || new Set(rows.map(row => row.path)).size !== rows.length)
    throw new Error("Expected 368 unique observed paths.");
const counts = Object.fromEntries([...new Set(rows.map(row => row.status))].sort()
    .map(status => [status, rows.filter(row => row.status === status).length]));
const lines = [
    "# Functional account API coverage", "",
    "Generated by `node scripts/reportAccountFunctionalCoverage.mjs` from the structural path inventory. Counts describe the reviewed code path, not independent live-game or browser verification. A container is counted as structural even when its children have consumers.", "",
    ...Object.entries(counts).map(([status, count]) => `- ${status} · ${count}`), "",
    "Integrated includes conditional mappings and reported displays. Standing, identity resolution, mission tiers, season semantics and daily caps retain the limitations in the acceptance matrix. Metadata only means retained values lack a verified progression interpretation. Excluded containers and their children remain excluded from progression.", "",
    "| Path | Functional disposition | Flow and consumer | Automated evidence |",
    "| --- | --- | --- | --- |",
    ...rows.map(({ path, group, status, flow }) => {
        const detail = path.endsWith(".WeaponSkins[].ItemType") ? "Cosmetic identity has no mastery or ownership consumer" :
            /\.ItemId\.\$oid$/.test(path) ? "Transient join key pairing LoadOutPreset slots to LoadOutInventory instances during parse; never retained in persisted state" :
            path.endsWith(".Missions[].Tier") ? "Tier >= 1 marks Steel Path node completion (implying Normal) in Star Chart, Mastery and AccountProfile" :
            path.endsWith(".DailyAffiliationKahl") ? "Weekly Break Narmer Stock allowance surfaced on AccountProfile without an erroneous MR daily standing cap" :
            /\.DailyAffiliation(Pvp|Library|Necraloid)$/.test(path) ? "Verified 16,000 + 500 × MR daily standing cap in dailyAllowances → Dashboard, Daily Reset and AccountProfile" :
            /\.(Features)$/.test(path) ? "Decoded upgrade bitmask (Catalyst/Reactor bit 1, Exilus bit 2, Arcane Adapter bit 32) → AccountProfile and Build Planner capacity" :
            path.endsWith(".InfestationDate.$date.$numberLong") ? "7-day Helminth Cyst maturity calculation → AccountProfile Preset Warframe card" :
            /\.(FocusLens)$/.test(path) ? "Resolved Focus School, lens tier and affinity conversion % → AccountProfile Preset Equipment" :
            /\.(Polarized)$/.test(path) ? "Installed Forma count → AccountProfile Preset Equipment and Build Planner Rank-40/Forma baseline" :
            path.endsWith(".LoadOutPreset.n") ? "Sanitized active Loadout Preset name → AccountProfile Preset Equipment subtitle" :
            /\.LoadOutPreset\.(h|[lmps])\.mod$/.test(path) ? "Active mod configuration index (Config A/B/C) → AccountProfile Preset Equipment" :
            /\.Stats\.(PvpGamesPendingMask|PvpPveGamesPendingMask)$/.test(path) ? "Internal matchmaking queue bitmask suppressed from player-facing AccountProfile Totals" :
            path.endsWith(".Affiliations[].Standing") ? "Raw standing retained with provenance; validated rank coordinates feed standing selectors, inconsistent values remain unknown" :
            /\.(GuildId\.\$oid|PlatformNames\[\]|DeathMarks\[\]|DeathSquadable|Harvestable|TitleType|Stats\.GuildName)$/.test(path) ? "Reported account metadata → AccountProfile header/summary and Progress Pack, without inferred mechanics" :
            /\.Polarity\[\]\.(Slot|Value)$/.test(path) ? "Unique equipped instance → validated slot polarities → AccountProfile badges and Build Planner handoff" :
            status === "Intentionally excluded" && /(?:attcol|pricol|syancol|eyecol|facial|cloth|sigcol|Skins|PresetIcon|Favorite|\.cus|\.hide)/.test(path) ? "Cosmetic appearance or preset presentation has no progression consumer" :
            status === "Intentionally excluded" && /(?:UpgradeVer|XpCacheExpiryDate|MigratedToConsole)/.test(path) ? "Internal flags, cache or lifecycle metadata lack a verified progression interpretation" :
            status === "Metadata only" && group === "Totals" ? "Auxiliary Stats echo retained without superseding Results[].PlayerLevel mastery rank" :
            status === "Structural" ? "Container or wrapper for the paths below" : flow[1];
        const pipeline = status === "Integrated" || status === "Metadata only"
            ? `Profile validation → normalization → reconciliation → persisted store → ${detail}` : detail;
        const test = /\.Polarity\[\]\.(Slot|Value)$/.test(path) ? "standingBoundaries.test.ts; accountFieldUpgrades.test.ts" :
            /\.(Features|FocusLens|Polarized)$/.test(path) || path.endsWith(".InfestationDate.$date.$numberLong") || /\.LoadOutPreset\.(n|h\.mod|[lmps]\.mod)$/.test(path) || /\.DailyAffiliation(Kahl|Pvp|Library|Necraloid)$/.test(path) ? "accountFieldUpgrades.test.ts" :
            /\.ItemId\.\$oid$/.test(path) ? "accountFieldUpgrades.test.ts" :
            status === "Integrated" && flow[0] === "Intentionally excluded" ? "standingBoundaries.test.ts" :
                status === "Structural" ? "See child paths" : status === "Intentionally excluded" ? "None" : flow[2];
        return `| \`${path}\` | ${status} | ${pipeline} | ${test} |`;
    }), ""
];
writeFileSync("docs/account-api-functional-coverage.md", lines.join("\n"));
console.log(JSON.stringify({ paths: rows.length, counts }, null, 2));
