// Usage: node scripts/generateAccountCoverage.mjs <sanitized-schema-audit.md>
// The input must be a structural audit with paths and types only.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const input = process.argv[2];
if (!input) throw new Error("Provide the sanitized structural audit path.");
const rows = [...readFileSync(input, "utf8").matchAll(/^\| `([^`]+)` \| ([^|]+) \| ([\d,]+) \|/gm)]
    .map(m => ({ path: m[1], type: m[2].trim() }));
if (!rows.length || rows.some(r => !r.path.startsWith("$"))) throw new Error("Invalid structural audit.");
const totals = new Set(["CiphersFailed","CiphersSolved","CipherTime","DestroyCount","FishCount","Deaths","Rating","HealCount","Income",
    "InvasionEventCorpusScore","InvasionEventGrineerScore","MeleeKills","MissionsDumped","MissionsFailed","MissionsInterrupted",
    "MissionsQuit","MissionsCompleted","TimePlayedSec","PickupCount","PlayerLevel","Rank","ReviveCount","PvpGamesPendingMask",
    "PvpPveGamesPendingMask","FomorianEventScore","OlliesCrashCourseScore"]);
const statsFields = {
    Weapons: ["type","equipTime","headshots","hits","assists","kills","xp","fired"],
    Enemies: ["type","executions","headshots","assists","kills","deaths","captures"],
    Scans: ["type","scans"], Abilities: ["type","used"], Missions: ["type","highScore"],
    PVP: ["type","suitDeaths","suitKills","weaponKills"]
};
function group(path) {
    if (path === "$.Results[].LoadOutPreset.FocusSchool") return "FocusSelection";
    if (["$", "$.Results", "$.Results[]"].includes(path)) return "Envelope";
    if (path === "$.Stats") return "Statistics";
    if (path.startsWith("$.Stats.")) {
        const key = path.slice(8).split(/[.\[]/)[0];
        if (totals.has(key)) return "Totals";
        if (key === "Races") return "Races";
        if (statsFields[key]) {
            const field = path.split(".").at(-1);
            return field === key || field === key + "[]" || statsFields[key].includes(field) ? "Statistics" : "Excluded";
        }
        return "Excluded";
    }
    if (path.startsWith("$.Results[].AccountId")) return "Identity";
    if (path.startsWith("$.Results[].AllianceId")) return "Alliance";
    if (path.startsWith("$.Results[].Affiliations")) return "Affiliations";
    if (/^\$\.Results\[\]\.Daily(Affiliation|Focus)/.test(path)) return "Daily";
    if (path.startsWith("$.Results[].Missions")) return "Missions";
    if (path.startsWith("$.Results[].ChallengeProgress")) return "Challenges";
    if (path === "$.Results[].LoadOutPreset" ||
        /^\$\.Results\[\]\.LoadOutPreset\.[slpm](?:\.ItemId(?:\.\$oid)?|\.mod)?$/.test(path) ||
        /^\$\.Results\[\]\.LoadOutInventory\.(Suits|LongGuns|Pistols|Melee)\[\]\.(ItemId(?:\.\$oid)?|FocusLens|Polarized)$/.test(path)) return "Equipped";
    if (path.startsWith("$.Results[].LoadOutInventory.XPInfo")) return "Mastery";
    if (/^\$\.Results\[\]\.LoadOutInventory\.[^.\[]+\[\]\.(ItemType|XP)$/.test(path)) return "Mastery";
    if (/^\$\.Results\[\]\.PlayerSkills\.LPP_/.test(path)) return "Pools";
    if (path.startsWith("$.Results[].PlayerSkills")) return "Intrinsics";
    if (/^\$\.Results\[\]\.(DisplayName|PlayerLevel|GuildName|GuildTier|GuildClass|GuildXp)$/.test(path)) return "Player";
    if (path.startsWith("$.Results[].LoadOutInventory")) return "Loadout";
    if (path.startsWith("$.Results[].Created") || path.startsWith("$.Results[].Alignment") ||
        ["$.Results[].UnlockedOperator", "$.Results[].UnlockedAlignment"].includes(path)) return "Metadata";
    if (path === "$.Results[].TitleType") return "Unresolved";
    if (/Created|XpCacheExpiryDate|XpComponents|TechProjects/.test(path)) return "Internal";
    return "Excluded";
}
const legend = {
    FocusSelection: ["Partial", "Reported Focus school for the preset", "Validate the five AP school identifiers", "Account observations with provenance", "Account Profile", "Does not establish Focus node unlocks or change local choices"],
    Alliance: ["Partial", "Reported alliance membership", "Validate the opaque alliance ID or explicit null", "Account observations with provenance", "Account Profile membership indicator", "Alliance name and permissions are unavailable"],
    Envelope: ["Implemented", "Response envelope", "Select Results[0], also accept an unwrapped object", "Parser; no separate storage", "Profile import", "Validate shape"],
    Identity: ["Implemented", "Account identity", "Unwrap $oid and compare before import", "Account observations and player ID", "Import guard", "Identifier only"],
    Affiliations: ["Partial", "Syndicate or seasonal rank and raw standing", "Resolve exact tags and retain raw coordinates; spendable standing remains unknown", "Observations and syndicate state", "Account Profile and Syndicates", "Live comparisons and special coordinates need verification"],
    Daily: ["Partial", "Reported daily allowance", "Retain integers; estimate supported caps only", "Account observations", "Account Profile and Dashboard", "Capture time and raw remaining semantics unverified"],
    Missions: ["Partial", "Mission completion and tier", "Resolve known tags; retain explicit tiers without applying them", "Observations and mission state", "Star Chart", "Tier semantics and unknown tags need verification"],
    Challenges: ["Partial", "Challenge name and progress", "Expand short names; preserve progress", "Challenge state", "Challenges", "Unknown IDs and seasonal completion need verification"],
    Mastery: ["Partial", "Equipment affinity XP", "Resolve masterable catalog paths; exclude rank-40 inference", "Mastery state", "Mastery and inventory views", "XP is not ownership"],
    Equipped: ["Partial", "Reported preset equipment and instance references", "Join unique preset references to inventory entries; discard instance IDs", "Reported equipment metadata only", "Account Profile", "Mod configurations, cosmetics and other slots remain unverified"],
    Pools: ["Partial", "Reported intrinsic point pools", "Retain integers without interpreting spendability", "Account observations", "Account Profile", "Earned versus unspent semantics require verification"],
    Intrinsics: ["Partial", "Railjack and Duviri intrinsic ranks", "Map known LPS keys", "Intrinsic state", "Intrinsics", "Unknown keys excluded"],
    Player: ["Implemented", "Player and clan display metadata", "Validate numeric fields and sanitize display name", "Player state", "Profile header and settings", "Clan metadata is not clan permissions"],
    Metadata: ["Partial", "Account creation date and reported unlock or alignment metadata", "Decode Extended JSON dates; retain typed values", "Account observations", "Account Profile creation date", "Unlock and alignment values do not establish quest completion"],
    Statistics: ["Partial", "Activity counters by entity", "Keep finite numeric values and type as reported; resolve exact public names where available", "Account statistics", "Account Profile", "Identity resolution remains incomplete; scan counts do not establish Codex completion"],
    Totals: ["Partial", "Account activity counters", "Keep finite numeric values", "Account statistics", "Account Profile", "Some counters are masks or use undocumented units"],
    Races: ["Implemented", "Race high scores", "Retain each named score", "Account statistics", "Account Profile", "Dynamic race keys"],
    Loadout: ["Excluded", "Equipped items, appearance and configuration", "No ownership inference from loadout or instance IDs", "Not stored", "Future loadout viewer", "Requires instance-aware adapter"],
    Internal: ["Excluded", "Creation, cache and server metadata", "No account progression inference", "Not stored", "Diagnostics if needed", "Extended JSON dates require explicit decoding"],
    Unresolved: ["Unresolved", "Alignment or title metadata", "No conversion without verified semantics", "Not stored", "Future profile display", "Meaning and consumer require verification"],
    Excluded: ["Excluded", "Platform, social, cosmetic or internal metadata", "No reliable progression consumer established", "Not stored", "Review when a verified consumer exists", "Semantics or privacy scope unverified"]
};
const counts = {};
for (const r of rows) counts[legend[group(r.path)][0]] = (counts[legend[group(r.path)][0]] ?? 0) + 1;
const implementedScalars = rows.filter(r => legend[group(r.path)][0] === "Implemented" && !["dict", "list"].includes(r.type)).length;
let out = `# Account API field coverage

Observed structural paths, generated from the supplied sanitized audit. This is a sample, not an API contract. No account values are included. Regenerate with \`node scripts/generateAccountCoverage.mjs <sanitized-audit.md>\` after reviewing the classifications.

Paths: **${rows.length}**. Implemented **${counts.Implemented ?? 0}**, partial **${counts.Partial ?? 0}**, excluded **${counts.Excluded ?? 0}**, unresolved **${counts.Unresolved ?? 0}**. Containers are counted as paths.

Implemented dispositions include **${implementedScalars}** scalar paths mapped to consumers and **${(counts.Implemented ?? 0) - implementedScalars}** structural paths. Partial paths can also have functional consumers. These counts do not establish individual browser validation.

## Interpretation and consumers

All groups use the supplied structural audit as evidence of shape. Raw profile values are authoritative only for what the response reports. Interpretation is based on the adapter and the references below. Partial groups have unverified semantics or incomplete downstream consumers.

| Group | Disposition | Meaning | Normalization | Persistence | Current UI | Limits / proposed consumer |
|---|---|---|---|---|---|---|
`;
for (const [key, fields] of Object.entries(legend)) out += `| ${key} | ${fields.join(" | ")} |\n`;
out += `
Evidence includes [Warframe Update 45](https://www.warframe.com/en/patch-notes/pc/45-0-0), [Standing](https://wiki.warframe.com/w/Standing), [Focus](https://wiki.warframe.com/w/Focus), and the [independent profile adapter](https://github.com/calamity-inc/browse.wf/blob/senpai/profile.ts). These sources do not establish every raw field's semantics. The supplied audit establishes field presence and types only.

## Observed paths

Each row inherits the meaning, parser, persistence, UI, normalization, authority and evidence of its group above. The final path segment identifies the specific field.

| Source path | Type | Group | Disposition |
|---|---|---|---|
`;
for (const r of rows) {
    const g = group(r.path);
    out += `| \`${r.path}\` | ${r.type.replaceAll("|", "/")} | ${g} | ${legend[g][0]} |\n`;
}
mkdirSync("docs", { recursive: true });
writeFileSync("docs/account-api-coverage.md", out);
