import { PR } from "../../src/domain/ids/prereqIds";
import pools from "../data/region-resource-pools.v1.json";
import { JUDGEMENT_POINTS_ITEM_ID, JUDGEMENT_POINTS_LOTUS_PATH, MERROW_ENTRY_BALANCE, MERROW_NET_CONSUMED_POINTS } from "./judgementPointsAcquisition";
import { dataSourceId } from "./normalizedAcquisitionRoutes";
import type { OfficialRow } from "./officialDropTables";
import type { OnlineAcquisitionCorpus, WikiPageObservation } from "./onlineAcquisitionCorpus";
import { quoteRegionalResourceRow, readPublishedRegionalResourceTables, type RegionalResourceRowEvidence } from "./regionalResourceDropTables";

const REGION_RESOURCE_REVISION = 2774735;
const GRINEER_MODULE = "Module:Enemies/data/grineer";
const GRINEER_MODULE_REVISION = 2825561;
const INFESTED_MODULE = "Module:Enemies/data/infestation";
const INFESTED_MODULE_REVISION = 2834445;
const MISSIONS_MODULE = "Module:Missions/data";
const MISSIONS_MODULE_REVISION = 2834962;
const PLAINS = "Plains of Eidolon";
const PLAINS_REVISION = 2818672;
const DARGYN_DAY_STAGE = "Defeat the enemy during the day";

// Pin the actual wiki Enemies and access sections, not the production enemy list.
// Stable prerequisite IDs can have legacy names (e.g. the Jupiter Junction is now on Deimos).
const REGION_PINS = {
    "planet:earth": [2827656, "Grineer", "the first planet players can access", null],
    "planet:mercury": [2827654, "Grineer", "Mercury Junction]] on [[Venus]]", PR.JUNCTION_MERCURY_VENUS],
    "planet:mars": [2827657, "Grineer", "Mars Junction]] on [[Earth]]", PR.JUNCTION_EARTH_MARS],
    "planet:phobos": [2827667, "Corpus", "Phobos Junction]] on [[Mars]]", PR.JUNCTION_MARS_PHOBOS],
    "planet:ceres": [2827663, "Grineer", "Ceres Junction]] on [[Mars]]", PR.JUNCTION_MARS_CERES],
    "planet:jupiter": [2827658, "Corpus", "Jupiter Junction]] on [[Deimos]]", PR.JUNCTION_CERES_JUPITER],
    "planet:europa": [2827665, "Corpus", "Europa Junction]] on [[Jupiter]]", PR.JUNCTION_JUPITER_EUROPA],
    "planet:saturn": [2827659, "Grineer", "Saturn Junction]] on [[Jupiter]]", PR.JUNCTION_EUROPA_SATURN],
    "planet:uranus": [2827661, "Grineer", "Uranus Junction]] on [[Saturn]]", PR.JUNCTION_SATURN_URANUS],
    "planet:neptune": [2827660, "Corpus", "Neptune Junction]] on [[Uranus]]", PR.JUNCTION_URANUS_NEPTUNE],
    "planet:pluto": [2827662, "Corpus", "Pluto Junction]] on [[Neptune]]", PR.JUNCTION_NEPTUNE_PLUTO],
    "planet:sedna": [2827666, "Grineer", "Sedna Junction]] on [[Eris]]", PR.JUNCTION_SEDNA_ERIS],
    "planet:eris": [2835364, "Infested", "Eris Junction]] on [[Pluto]]", PR.JUNCTION_PLUTO_SEDNA],
    "region:kuva_fortress": [2827671, "Grineer", "Permanent access to Kuva Fortress is gained after completion of [[The War Within]] quest.", PR.WAR_WITHIN],
    // Necessary earlier access only: Void branches have distinct entrances via planets unlocked after Mars.
    "region:void": [2827670, "Corrupted", "accessed via connections from [[Europa]], [[Neptune]], [[Phobos]], and [[Sedna]]", PR.JUNCTION_EARTH_MARS],
} as const;

// These pools can rule out a location-exact binding without adding opportunities.
const COLLISION_ONLY_PINS = [
    ["Venus", "Venus", 2827655],
    ["Deimos", "Deimos", 2827673],
    ["Lua", "Lua", 2827669],
    ["Zariman", "Zariman Ten Zero", 2827674],
] as const;

type RegionId = keyof typeof REGION_PINS;
type PoolSlot = readonly [key: keyof typeof pools.ids, min: number, max: number, percent: number];

type WikiEvidence = { permanentUrl: string; revision: number; sha256: string; retrievedAtUtc: string; locator: string; excerpt: string };

function wikiEvidence(page: Pick<WikiPageObservation, "permanentUrl" | "revid" | "sha256" | "retrievedAtUtc">, locator: string, excerpt: string): WikiEvidence {
    return { permanentUrl: page.permanentUrl!, revision: page.revid!, sha256: page.sha256!, retrievedAtUtc: page.retrievedAtUtc, locator, excerpt };
}

export interface RegionalEnemyResourceEvidence {
    regionId: RegionId;
    locationLabel: string;
    excludedGameMode?: "Survival";
    minimumMissionLevel?: number;
    prerequisiteIds: readonly string[];
    access: WikiEvidence;
    membership: WikiEvidence;
    mission?: WikiEvidence;
    stageLabel?: string;
    encounter?: WikiEvidence;
    containerTable?: WikiEvidence;
    selection: WikiEvidence;
    outerRoll: RegionalResourceRowEvidence & { printedCopies?: number };
}

type Slot = { reward: string; min: number; max: number; basisPoints: number; excerpt: string; rowIndex: number };
type Member = {
    enemy: string;
    faction: string;
    excludedGameMode?: "Survival";
    minimumMissionLevel?: number;
    membership: WikiEvidence;
    landscape?: { locationLabel: string; mission: WikiEvidence };
    encounter?: { stageLabel: string; evidence: WikiEvidence };
};
type RegionalEnemyPayout = {
    sourceId: string;
    enemy: string;
    rewardItemId: string;
    reward: string;
    quantityMin: number;
    quantityMax: number;
    chance: number;
    triggerChance: number;
    rowIndex: number;
    evidence: RegionalEnemyResourceEvidence;
};

function readPin(corpus: OnlineAcquisitionCorpus, title: string, revision: number) {
    const page = corpus.getPageObservation("warframe_wiki", title);
    return page?.resolvedTitle === title && page.revid === revision && page.sha256 && page.permanentUrl
        && !page.missing && !page.isExternalOrInterwikiRedirect ? page : null;
}

function sectionText(page: WikiPageObservation, heading: string): string {
    return page.fullAcquisitionSections.find((section) => section.heading === heading)?.wikitext
        .replace(/<!--[\s\S]*?(?:-->|$)/g, "") ?? "";
}

function readSlots(page: WikiPageObservation): Map<string, Slot[]> {
    const byRegion = new Map<string, Slot[]>();
    const row = /^\| ([^|]+) \|\| \{\{Resource\|([^|}]+)\}\} \|\| (\d+)(?:-(\d+))?x \|\| (?:Rare|Uncommon|Common) \|\| (.+)$/;
    for (const [rowIndex, line] of sectionText(page, "Calculated Drop Chances").split("\n").entries()) {
        const excerpt = line.trim();
        const match = row.exec(excerpt);
        if (!match) continue;
        const [, region, reward, minText, maxText, odds] = match;
        const percentText = /^(\d+(?:\.\d{1,2})?)%$/.exec(odds!)?.[1];
        const fraction = /^\{\{Math\|(\d+(?:\.\d+)?)%\s*\/\s*([1-9]\d*)\|p=y\|round=0\.01\}\}$/.exec(odds!);
        // Use the percent displayed by the pinned Math cell, not a new normalization of the pool.
        const basisPoints = percentText !== undefined ? Math.round(Number(percentText) * 100)
            : fraction ? Math.round(Number(fraction[1]) * 100 / Number(fraction[2])) : 0;
        const min = Number(minText);
        const max = Number(maxText ?? minText);
        if (basisPoints <= 0 || basisPoints > 10_000 || !Number.isSafeInteger(max) || min <= 0 || max < min) continue;
        const slot = { reward: reward!, min, max, basisPoints, excerpt, rowIndex };
        const slots = byRegion.get(region!);
        if (slots) slots.push(slot);
        else byRegion.set(region!, [slot]);
    }
    return byRegion;
}

function regionalMembers(page: WikiPageObservation): Member[] {
    const section = sectionText(page, "Enemies");
    const table = section.match(/^\{\|[^\n]*\bbigmodtable\b[^\n]*\n([\s\S]+?)^\|\}/m)?.[1];
    if (!table) return [];
    const divider = table.lastIndexOf("\n|-\n");
    if (divider === -1) return [];
    const header = table.slice(0, divider);
    const columns = table.slice(divider).split(/^\| style=[^\n]*?\|/m).slice(1);
    const survivalNote = section.split("\n").find((line) => /(?:do not apply to \[\[Survival\]\] missions|\[\[Survival\]\] Missions:.*do not apply to Survival missions)/.test(line));
    const members: Member[] = [];
    const addColumn = (column: string, faction: string, scope: string, minimumMissionLevel?: number) => {
        for (const line of column.split("\n")) {
            if (!line.startsWith("*{{E|")) continue;
            // Read the exact linked variant, not the displayed text of a parenthesized alias.
            for (const match of line.matchAll(/\{\{E\|([^|}]+)(?:\|[^}]+)?\}\}/g)) {
                members.push({
                    enemy: match[1]!,
                    faction,
                    ...(survivalNote ? { excludedGameMode: "Survival" as const } : {}),
                    ...(minimumMissionLevel ? { minimumMissionLevel } : {}),
                    membership: wikiEvidence(page, `${page.resolvedTitle}#Enemies`, [survivalNote, scope, line].filter(Boolean).join("\n")),
                });
            }
        }
    };
    if (page.resolvedTitle === "Void") {
        // Unlike the faction columns, Void uses mutually distinct mission-level columns.
        const scopes = [...header.matchAll(/^!.*\| '''(All nodes|Level (30|40)\+ Only)'''\s*$/gm)];
        if (scopes.length !== columns.length || !header.includes("{{Faction|Corrupted}}")) return [];
        for (const [index, scope] of scopes.entries()) addColumn(columns[index]!, "Corrupted", scope[1]!, Number(scope[2]));
    } else {
        const factions = [...header.matchAll(/^!.*?\{\{Faction\|([^|}]+)\}\}[^\n]*$/gm)].map((match) => match[1]!);
        if (factions.length !== columns.length) return [];
        for (const [index, faction] of factions.entries()) addColumn(columns[index]!, faction, `{{Faction|${faction}}}`);
    }
    return members;
}

type EnemyData = Record<string, { General?: {
    Name?: string; Link?: string; InternalName?: string; Planets?: string[]; TileSets?: string[]; Missions?: string[];
} }>;
type MissionData = {
    MissionDetails?: Array<{ Name: string; Link?: string; Planet: string; Type: string; Tileset?: string; Enemy?: string;
        Boss?: string; InternalName: string; IsTracked?: boolean; IsArchwing?: boolean; IsRailjack?: boolean; Requirements?: string }>;
    RegionResources?: Record<string, string[]>;
};

function readLuaPin<T>(corpus: OnlineAcquisitionCorpus, title: string, revision: number) {
    const module = corpus.getLuaModule("warframe_wiki", title);
    if (module?.resolvedTitle !== title || module.revid !== revision || !module.sha256 || !module.permanentUrl) return null;
    const data = corpus.getParsedLuaModule<T>("warframe_wiki", title);
    return data ? { module, data } : null;
}

function plainsMembership(corpus: OnlineAcquisitionCorpus, earthSlots: readonly Slot[]): Member["landscape"] {
    // This mission's infobox explicitly lists Region Resources. Its pinned data
    // identifies the free-roam node and provides that list, not just its planet.
    const page = readPin(corpus, PLAINS, PLAINS_REVISION);
    if (!page || !sectionText(page, "Lead").includes("{{MissionInfobox}}")) return undefined;
    const pinned = readLuaPin<MissionData>(corpus, MISSIONS_MODULE, MISSIONS_MODULE_REVISION);
    const mission = pinned?.data.MissionDetails?.find(({ InternalName }) => InternalName === "SolNode228");
    const rewards = pinned?.data.RegionResources?.Earth;
    if (!pinned || mission?.Name !== PLAINS || mission.Planet !== "Earth" || mission.Type !== "Free Roam"
        || mission.Tileset !== PLAINS || mission.Enemy !== "Grineer" || !rewards || rewards.length !== earthSlots.length
        || !earthSlots.every(({ reward }) => rewards.includes(reward))) return undefined;
    return { locationLabel: PLAINS, mission: wikiEvidence(pinned.module,
        `${MISSIONS_MODULE} :: MissionDetails (SolNode228) / RegionResources.Earth`, JSON.stringify({
            Name: mission.Name, InternalName: mission.InternalName, Planet: mission.Planet, Type: mission.Type, Tileset: mission.Tileset,
            RegionResources: { Earth: rewards },
        })) };
}

function dargynDayEncounter(corpus: OnlineAcquisitionCorpus): Member["encounter"] {
    const page = readPin(corpus, "Dargyn (Enemy)", 2759582);
    if (!page) return undefined;
    const lines = sectionText(page, "Trivia").split("\n");
    const scope = lines.find(line => line === "*On the Plains of Eidolon, unmanned Tusk Dargyns can be found and commandeered.");
    const time = lines.find(line => line === "*Since Grineer take refuge in nearby camps because of the [[Eidolon]]s, Dargyns cannot be found during the night.");
    return scope && time ? { stageLabel: DARGYN_DAY_STAGE,
        evidence: wikiEvidence(page, "Dargyn (Enemy)#Trivia", `${scope}\n${time}`) } : undefined;
}

function earthMembers(corpus: OnlineAcquisitionCorpus, earthSlots: readonly Slot[]): Member[] {
    // The Earth article links several base names. The pinned module supplies the
    // actual forest and open-landscape variants, not an alias family or a shared faction.
    const pinned = readLuaPin<EnemyData>(corpus, GRINEER_MODULE, GRINEER_MODULE_REVISION);
    if (!pinned) return [];
    const plains = plainsMembership(corpus, earthSlots);
    const dargyn = plains && dargynDayEncounter(corpus);
    const members: Member[] = [];
    for (const [enemy, { General: record }] of Object.entries(pinned.data)) {
        if (record?.Name !== enemy || record.Planets?.length !== 1 || record.Planets[0] !== "Earth" || record.TileSets?.length !== 1) continue;
        const frontier = enemy.startsWith("Frontier ") && record.TileSets[0] === "Grineer Forest";
        const tusk = plains && enemy.startsWith("Tusk ") && record.TileSets[0] === PLAINS && !record.Missions?.length
            && record.InternalName?.startsWith("/Lotus/Types/Enemies/Grineer/Eidolon/");
        if (!frontier && !tusk) continue;
        const encounter = enemy === "Tusk Dargyn" ? dargyn : undefined;
        if (enemy === "Tusk Dargyn" && !encounter) continue;
        members.push({ enemy, faction: "Grineer", membership: wikiEvidence(pinned.module, `${GRINEER_MODULE} :: ${enemy} :: General`,
            JSON.stringify({ Name: record.Name, Planets: record.Planets, TileSets: record.TileSets, InternalName: record.InternalName })),
            ...(tusk ? { landscape: plains } : {}), ...(encounter ? { encounter } : {}) });
    }
    return members;
}

type RegionalResourceInputs = {
    corpus: OnlineAcquisitionCorpus | null;
    officialRows: readonly OfficialRow[];
    officialSha256: string;
    resolveRewardCandidateIds: (label: string) => readonly string[];
};

export const REGIONAL_MISSION_PICKUP_STAGE = "Regional enemy and container pickups";

export interface RegionalMissionPickupEvidence {
    nodeTag: string;
    locationLabel: string;
    prerequisiteIds: readonly string[];
    access: WikiEvidence;
    membership: WikiEvidence;
    selection: WikiEvidence;
    itemEntry?: { itemId: string; minimumHeld: number; consumedOnCompletion: number; evidence: WikiEvidence };
}

type ExportRegionIdentity = {
    name?: string; systemName?: string; nodeType?: number; missionName?: string; tileset?: string;
    levelOverride?: string; hidden?: boolean; questReqs?: readonly string[]; questReq?: string;
    masteryReq?: number; missionType?: string; vipAgent?: string; miscItemFee?: { ItemType?: string; ItemCount?: number };
};
type RegionalMissionPickup = { sourceId: string; gameMode: string; rewardItemId: string; reward: string;
    quantityMin: number; quantityMax: number; chance: number; rowIndex: number; evidence: RegionalMissionPickupEvidence };

const GROUND_RESOURCE_MODES = new Set(["Capture", "Exterminate", "Survival", "Defense", "Mobile Defense", "Spy", "Sabotage",
    "Rescue", "Hijack", "Interception", "Excavation", "Disruption", "Assassination", "Defection", "Hive", "Alchemy", "Assault"]);
const MISSION_REGION_ACCESS = {
    Lua: ["Lua", 2827669, "Lua can only be unlocked after a player completes [[The Second Dream]].", PR.SECOND_DREAM],
    Deimos: ["Deimos", 2827673, "Deimos becomes accessible after clearing War, [[Mars]]", PR.JUNCTION_EARTH_MARS],
    Zariman: ["Zariman Ten Zero", 2827674, "Permanent access to the Zariman Ten Zero is gained after completion of the [[Angels of the Zariman]] quest.", PR.ANGELS_ZARIMAN],
} as const;
const REGIONAL_ITEM_IDS = new Set<string>(Object.values(pools.ids).map(path => `items:/Lotus/Types/${path}`));

function readMerrowPickupEntry(corpus: OnlineAcquisitionCorpus, node: ExportRegionIdentity,
    mission: NonNullable<MissionData["MissionDetails"]>[number]): RegionalMissionPickupEvidence["itemEntry"] {
    if (mission.Name !== "Merrow" || mission.Planet !== "Sedna" || mission.Type !== "Assassination"
        || mission.Tileset !== "Grineer Asteroid" || mission.Boss !== "Kela De Thaym"
        || mission.Requirements !== `Must have ${MERROW_ENTRY_BALANCE} [[Judgement Points]] to access`
        || node.missionType !== "MT_ASSASSINATION" || node.tileset !== "GrineerAsteroidTileset"
        || node.vipAgent !== "/Lotus/Types/Enemies/Grineer/Vip/KelaDeThaym/KelaDeThaymAgent"
        || node.miscItemFee?.ItemType !== JUDGEMENT_POINTS_LOTUS_PATH || node.miscItemFee.ItemCount !== MERROW_ENTRY_BALANCE) return;
    const page = readPin(corpus, "Rathuum", 2697818);
    const rule = `Entering [[Merrow]], Sedna to fight Kela requires ${MERROW_ENTRY_BALANCE} points owned, and successfully completing the mission will cost each player ${MERROW_NET_CONSUMED_POINTS} points.`;
    if (!page || !sectionText(page, "Locations").includes(rule)) return;
    return { itemId: JUDGEMENT_POINTS_ITEM_ID, minimumHeld: MERROW_ENTRY_BALANCE, consumedOnCompletion: MERROW_NET_CONSUMED_POINTS,
        evidence: wikiEvidence(page, "Rathuum#Locations", rule) };
}

/** Enumerate exact ground mission memberships independently of the shipped route or navigation lists. */
export function readIndependentRegionalMissionPickups(params: Pick<RegionalResourceInputs, "corpus" | "resolveRewardCandidateIds"> & {
    exportRegions: Readonly<Record<string, ExportRegionIdentity>>;
    dict: Readonly<Record<string, string>>;
}): RegionalMissionPickup[] {
    const { corpus, exportRegions, dict, resolveRewardCandidateIds } = params;
    if (!corpus) return [];
    const selection = readPin(corpus, "Region Resource", REGION_RESOURCE_REVISION);
    const missions = readLuaPin<MissionData>(corpus, MISSIONS_MODULE, MISSIONS_MODULE_REVISION);
    if (!selection || !missions?.data.MissionDetails || !missions.data.RegionResources) return [];
    const localize = (key: string | undefined) => key && (dict[key] ?? key);
    const poolsByRegion = readSlots(selection);
    const scopes = new Map<string, { access: WikiEvidence; prerequisiteIds: readonly string[];
        slots: readonly { slot: Slot; rewardItemId: string }[]; poolName: string; rewards: readonly string[] }>();
    for (const [region, slots] of poolsByRegion) {
        const regionId = (region === "Void" ? "region:void" : region === "Kuva Fortress" ? "region:kuva_fortress"
            : `planet:${region.toLowerCase()}`) as RegionId;
        const pin = REGION_PINS[regionId];
        const special = MISSION_REGION_ACCESS[region as keyof typeof MISSION_REGION_ACCESS];
        const accessPin = special ?? (pin && [region, pin[0], pin[2], pin[3]] as const);
        if (!accessPin) continue;
        const [pageTitle, revision, accessText, prerequisite] = accessPin;
        const page = readPin(corpus, pageTitle, revision);
        const accessLine = page && sectionText(page, "Lead").split("\n").find(line => line.includes(accessText));
        const poolName = region === "Zariman" ? "Zariman Ten Zero" : region;
        const rewards = missions.data.RegionResources[poolName];
        if (!page || !accessLine || !rewards || new Set(rewards).size !== slots.length
            || !slots.every(slot => rewards.includes(slot.reward)) || new Set(slots.map(slot => slot.reward)).size !== slots.length
            // A complete single-selection pool can differ by at most half a printed basis point per row.
            || Math.abs(slots.reduce((sum, slot) => sum + slot.basisPoints, 0) - 10_000) > slots.length / 2) continue;
        const resolved = slots.flatMap(slot => {
            const ids = resolveRewardCandidateIds(slot.reward).filter(id => REGIONAL_ITEM_IDS.has(id));
            return ids.length === 1 ? [{ slot, rewardItemId: ids[0]! }] : [];
        });
        scopes.set(region, { access: wikiEvidence(page, `${pageTitle}#Lead`, accessLine),
            prerequisiteIds: prerequisite ? [prerequisite] : [], slots: resolved, poolName, rewards });
    }
    const bySource = new Map<string, RegionalMissionPickup[] | null>();
    for (const mission of missions.data.MissionDetails) {
        const { Name, Planet, Type, InternalName } = mission;
        const scope = scopes.get(Planet);
        const exportNode = exportRegions[InternalName];
        if (!scope || !mission.IsTracked || mission.IsArchwing || mission.IsRailjack
            || !/^(?:SolNode|ClanNode)\d+$/.test(InternalName)
            || !exportNode || exportNode.hidden || (exportNode.nodeType !== 0 && exportNode.nodeType !== 4)
            // Exclude Archwing, Submersible/Sharkwing (Tellurium replaces the planet's Rare slot), and Railjack.
            || exportNode.tileset?.startsWith("Archwing") || exportNode.tileset === "GrineerOceanTileset"
            || /Space|Archwing|Sharkwing/i.test(exportNode.levelOverride ?? "")
            || mission.Tileset === "Free Space" || mission.Tileset?.endsWith(" (Archwing)")
            || !GROUND_RESOURCE_MODES.has(Type) || localize(exportNode.name) !== Name || localize(exportNode.systemName) !== Planet
            || localize(exportNode.missionName)?.toLowerCase() !== Type.toLowerCase()) continue;
        // Do not infer node-specific locks from the planet. Merrow has exact, independently pinned fee evidence.
        const planetWideQuest = Planet === "Zariman" ? "/Lotus/Types/Keys/ZarimanQuest/ZarimanQuestKeyChain"
            : Planet === "Kuva Fortress" ? "/Lotus/Types/Keys/WarWithinQuest/WarWithinQuestKeyChain" : null;
        const extraQuestReq = [...(exportNode.questReqs ?? []), ...(exportNode.questReq ? [exportNode.questReq] : [])]
            .some(q => q !== planetWideQuest);
        if (InternalName === "SolNode740" || Planet === "Void" || extraQuestReq || (exportNode.masteryReq ?? 0) > 0) continue;
        const merrow = InternalName === "SolNode193";
        const itemEntry = merrow ? readMerrowPickupEntry(corpus, exportNode, mission) : undefined;
        if (merrow ? !itemEntry : exportNode.miscItemFee !== undefined || Boolean(mission.Requirements?.trim())) continue;
        const sourceId = Planet === "Eris" && Name === "Kala-azar"
            ? "data:node/eris-mortem/kala-azar"
            : dataSourceId(["node", Planet === "Eris" ? "Eris Mortem" : Planet, Name]);
        if (bySource.has(sourceId)) {
            bySource.set(sourceId, null);
            continue;
        }
        const membership = wikiEvidence(missions.module, `${MISSIONS_MODULE} :: MissionDetails (${InternalName}) / RegionResources.${scope.poolName}`,
            JSON.stringify({ Name, Planet, Type, InternalName, ...(itemEntry ? { Requirements: mission.Requirements } : {}),
                RegionResources: { [scope.poolName]: scope.rewards } }));
        bySource.set(sourceId, scope.slots.map(({ slot, rewardItemId }) => ({ sourceId, gameMode: Type,
            reward: slot.reward, rewardItemId, quantityMin: slot.min, quantityMax: slot.max, chance: slot.basisPoints / 10_000,
            rowIndex: slot.rowIndex, evidence: { nodeTag: InternalName, locationLabel: Planet,
                prerequisiteIds: scope.prerequisiteIds, access: scope.access, membership,
                selection: wikiEvidence(selection, "Region Resource#Calculated_Drop_Chances", slot.excerpt),
                ...(itemEntry ? { itemEntry } : {}) } })));
    }
    return [...bySource.values()].flatMap(rows => rows ?? []);
}

/** Join exact variant headers to independent mission membership and pinned selection cells. */
export function readIndependentRegionalEnemyResourcePayouts(params: RegionalResourceInputs): RegionalEnemyPayout[] {
    const { corpus, officialRows, officialSha256, resolveRewardCandidateIds } = params;
    if (!corpus) return [];
    const selection = readPin(corpus, "Region Resource", REGION_RESOURCE_REVISION);
    const readTables = readPublishedRegionalResourceTables(corpus, officialRows, officialSha256);
    if (!selection || !readTables) return [];
    const regionalSlots = readSlots(selection);
    const regionIds = Object.keys(REGION_PINS) as RegionId[];
    const allPins = regionIds.map((id) => {
        const region = pools.pools[id][0] as string;
        return [region, region, REGION_PINS[id][0]] as const;
    });
    const scopes = new Map<string, { page: WikiPageObservation; members: Member[]; slots: Slot[] }>();
    for (const [region, title, revision] of [...allPins, ...COLLISION_ONLY_PINS]) {
        const page = readPin(corpus, title, revision);
        const slots = regionalSlots.get(region);
        // Missing evidence for a competing scope cannot establish that it is distinct.
        if (!page || !slots) return [];
        const members = regionalMembers(page);
        if (members.length === 0) return [];
        scopes.set(region, { page, members, slots });
    }
    const earth = scopes.get("Earth")!;
    const earthVariants = earthMembers(corpus, earth.slots);
    earth.members.push(...earthVariants);

    const payouts = new Map<string, RegionalEnemyPayout | null>();
    const candidatesByLabel = new Map<string, readonly string[]>();
    const candidateIdsFor = (label: string) => {
        let candidates = candidatesByLabel.get(label);
        if (!candidates) {
            candidates = resolveRewardCandidateIds(label);
            candidatesByLabel.set(label, candidates);
        }
        return candidates;
    };
    for (const regionId of regionIds) {
        const [, faction, accessText, gate] = REGION_PINS[regionId];
        const [region, ...pinned] = pools.pools[regionId] as [string, ...PoolSlot[]];
        const { page, members, slots } = scopes.get(region)!;
        const access = sectionText(page, "Lead").split("\n").find((line) => line.includes(accessText));
        if (!access || slots.length !== pinned.length) continue;
        const pinnedByItem = new Map(pinned.map((slot) => [`items:/Lotus/Types/${pools.ids[slot[0]]}`, slot]));
        const itemSlots = new Map<string, Slot>();
        for (const slot of slots) {
            // The pinned Lotus path disambiguates same-name tutorial or bundle wrappers.
            let itemId: string | undefined;
            for (const id of candidateIdsFor(slot.reward)) {
                if (!pinnedByItem.has(id)) continue;
                if (itemId) { itemId = undefined; break; }
                itemId = id;
            }
            if (!itemId) continue;
            const expected = pinnedByItem.get(itemId)!;
            if (slot.min === expected[1] && slot.max === expected[2] && slot.basisPoints / 100 === expected[3]) {
                itemSlots.set(itemId, slot);
            }
        }
        if (itemSlots.size !== pinned.length) continue;

        const accessEvidence = wikiEvidence(page, `${region}#Lead`, access);
        const prerequisiteIds = gate ? [gate] : [];
        for (const member of region === "Earth" ? earthVariants : members) {
            const { enemy, excludedGameMode, minimumMissionLevel, membership, landscape, encounter } = member;
            if (member.faction !== faction || (minimumMissionLevel !== undefined && minimumMissionLevel !== 30)) continue;
            const sourceId = dataSourceId(["resource-by-avatar", enemy]);
            const tables = readTables(sourceId, enemy);
            const table = tables?.length === 1 ? tables[0]! : null;
            // Ordinary region lists don't identify same-name avatar copies. The
            // exact landscape variant and mission can use identical whole prints.
            if (!table || table.rows.length !== 1 || (table.printedCopies !== 1 && !landscape)
                || (table.triggerChance !== .07 && table.triggerChance !== .15)) continue;
            const row = table.rows[0]!;
            if (row.rawItemCell !== "Region Resource" || row.chanceFraction !== 1) continue;
            const triggerChance = table.triggerChance;
            const outerRoll = { ...quoteRegionalResourceRow(row, officialSha256), printedCopies: table.printedCopies };
            const locationLabel = landscape?.locationLabel ?? region;

            for (const [rewardItemId, slot] of itemSlots) {
                // Distinct payouts can coexist for the same variant in separately
                // documented regions. The full geographic collision check comes below.
                const key = JSON.stringify([locationLabel, sourceId, rewardItemId, excludedGameMode ?? null, minimumMissionLevel ?? null]);
                if (payouts.has(key)) {
                    payouts.set(key, null);
                    continue;
                }
                payouts.set(key, {
                    sourceId, enemy, rewardItemId, reward: slot.reward, quantityMin: slot.min, quantityMax: slot.max,
                    chance: slot.basisPoints / 10_000, triggerChance, rowIndex: slot.rowIndex,
                    evidence: {
                        regionId, locationLabel, excludedGameMode, minimumMissionLevel, prerequisiteIds,
                        access: accessEvidence, membership, outerRoll, ...(landscape ? { mission: landscape.mission } : {}),
                        ...(encounter ? { stageLabel: encounter.stageLabel, encounter: encounter.evidence } : {}),
                        selection: wikiEvidence(selection, "Region Resource#Calculated_Drop_Chances", slot.excerpt),
                    },
                });
            }
        }
    }
    const exact: RegionalEnemyPayout[] = [];
    payout: for (const payout of payouts.values()) {
        if (!payout) continue;
        const { regionId, excludedGameMode, minimumMissionLevel } = payout.evidence;
        const poolRegion = pools.pools[regionId][0];
        const enemy = payout.enemy.toLowerCase();
        // A matching payout in another pinned scope leaves the location ambiguous,
        // even when that scope cannot emit an opportunity.
        for (const [region, { members, slots }] of scopes) {
            if (region === poolRegion) continue;
            const hasSameSlot = slots.some((slot) => slot.min === payout.quantityMin && slot.max === payout.quantityMax
                && slot.basisPoints / 10_000 === payout.chance && candidateIdsFor(slot.reward).includes(payout.rewardItemId));
            if (hasSameSlot && members.some((member) => member.enemy.toLowerCase() === enemy
                && member.excludedGameMode === excludedGameMode && member.minimumMissionLevel === minimumMissionLevel)) continue payout;
        }
        exact.push(payout);
    }
    return exact;
}

// These are the actual gallery captions from the pinned Storage Container revision.
// The retained acquisition sections omit gallery markup; the excerpt is tied to
// the complete retained page hash rather than supplying a generic faction scope.
const CONTAINER_GALLERY_SHA256 = "dacf1026860197ae55982ef86932d8cbcf88c7835ba71d55a4c63290878cb554";
const CONTAINER_GALLERY = [
    ["planet:mars", "Dusty Storage Container", "Common_Storage_Containers", "File:DustyStorageContainer.png|Dusty Container<br />([[Mars]])"],
    ["planet:mars", "Dusty Storage Crate", "Uncommon_Storage_Containers", "File:Blank.png|Dusty Crate<br />([[Mars]])"],
    ["region:kuva_fortress", "Polished Storage Container", "Common_Storage_Containers", "File:PolishedStorageContainer.png|Polished Container<br />([[Kuva Fortress]])"],
    ["region:kuva_fortress", "Polished Storage Crate", "Uncommon_Storage_Containers", "File:PolishedStorageCrate.png|Polished Crate<br />([[Kuva Fortress]])"],
] as const;

export function readIndependentSalvageContainerPayouts(params: RegionalResourceInputs): RegionalEnemyPayout[] {
    const { corpus, officialRows, officialSha256, resolveRewardCandidateIds } = params;
    const reward = "Salvage";
    const rewardItemId = `items:/Lotus/Types/${pools.ids.Salvage}`;
    if (!corpus || !resolveRewardCandidateIds(reward).includes(rewardItemId)) return [];
    const gallery = readPin(corpus, "Storage Container", 2827721);
    const tables = readPin(corpus, "Storage Container/Drops", 2740954);
    const selection = readPin(corpus, "Region Resource", REGION_RESOURCE_REVISION);
    if (gallery?.sha256 !== CONTAINER_GALLERY_SHA256 || !tables || !selection
        || !sectionText(gallery, "Drop Table").includes("{{transclude|Storage Container/Drops}}")) return [];
    const readTables = readPublishedRegionalResourceTables(corpus, officialRows, officialSha256);
    if (!readTables) return [];
    const lines = sectionText(tables, "Lead").split("\n");
    const byRegion = readSlots(selection);
    const payouts: RegionalEnemyPayout[] = [];
    for (const [regionId, name, gallerySection, caption] of CONTAINER_GALLERY) {
        const [region] = pools.pools[regionId];
        if (typeof region !== "string") continue;
        const [revision, , accessText, gate] = REGION_PINS[regionId];
        const page = readPin(corpus, region, revision);
        const access = page && sectionText(page, "Lead").split("\n").find(line => line.includes(accessText));
        const regionSlots = byRegion.get(region)?.filter(slot => slot.reward === reward);
        if (!page || !access || regionSlots?.length !== 1) continue;
        const slot = regionSlots[0]!;
        const sourceId = dataSourceId(["resource-by-avatar", name]);
        const windows = readTables(sourceId, name);
        const window = windows?.length === 1 ? windows[0]! : null;
        const row = window?.rows[0];
        if (!window || window.printedCopies !== 1 || window.triggerChance !== .25
            || row?.rawItemCell !== "Region Resource" || row.chanceFraction == null) continue;
        const nameLine = `{{!}} ${name}`;
        const index = lines.indexOf(nameLine);
        if (index < 0 || lines.lastIndexOf(nameLine) !== index) continue;
        const drops = lines[index + 1]?.replace(/^\{\{!\}\} /, "").split("<br/>");
        if (drops?.length !== window.rows.length || !drops.every((text, i) => {
            const drop = /^(?:\[\[(Region Resource)\]\]|\{\{Resource\|([^}]+)\}\}) \(\{\{#expr: (0\.\d+) \* (0\.\d+) \* 100\}\}%\)$/.exec(text);
            const published = window.rows[i]!;
            return drop && (drop[1] ?? drop[2]) === published.rawItemCell && Number(drop[3]) === window.triggerChance
                && published.chanceFraction != null && Math.abs(Number(drop[4]) - published.chanceFraction) < 1e-12;
        })) continue;
        payouts.push({ sourceId, enemy: name, rewardItemId, reward, quantityMin: slot.min, quantityMax: slot.max,
            chance: row.chanceFraction * (slot.basisPoints / 10_000), triggerChance: window.triggerChance, rowIndex: slot.rowIndex,
            evidence: {
                regionId, locationLabel: region, stageLabel: "Break the storage container", prerequisiteIds: [gate],
                access: wikiEvidence(page, `${region}#Lead`, access),
                membership: wikiEvidence(gallery, `Storage Container#${gallerySection}`, caption),
                containerTable: wikiEvidence(tables, "Storage Container/Drops#Lead", `${nameLine}\n${lines[index + 1]}`),
                outerRoll: quoteRegionalResourceRow(row, officialSha256),
                selection: wikiEvidence(selection, "Region Resource#Calculated_Drop_Chances", slot.excerpt),
            },
        });
    }
    return payouts;
}

const CELL_ENCOUNTERS = [
    ["Lieutenant Lech Kril", "Exta", "SolNode144", "planet:ceres", "grineer"],
    ["Lieutenant Lech Kril", "War", "SolNode99", "planet:mars", "grineer"],
    ["Captain Vor", "Exta", "SolNode144", "planet:ceres", "grineer"],
    ["Captain Vor", "Tolstoj", "SolNode108", "planet:mercury", "grineer"],
    ["General Sargas Ruk", "Tethys", "SolNode32", "planet:saturn", "grineer"],
    ["Lephantis", "Magnacidium", "SolNode712", "planet:deimos", "infestation"],
] as const;
const CELL_ITEM_ID = `items:/Lotus/Types/${pools.ids.Cell}`;
const CELL_REWARD = "Orokin Cell";

export type RegionalBossCellEvidence = {
    regionId: (typeof CELL_ENCOUNTERS)[number][3];
    locationLabel: string;
    nodeId: string;
    hasRegionalCell: boolean;
    prerequisiteIds: readonly string[];
    access: WikiEvidence;
    membership: WikiEvidence;
    mission: WikiEvidence;
    table: readonly [RegionalResourceRowEvidence, RegionalResourceRowEvidence];
    selection?: WikiEvidence;
};

export interface RegionalBossCellPayout {
    sourceId: string;
    sourceHeader: string;
    rewardItemId: string;
    reward: string;
    quantityMin: number;
    quantityMax: number;
    chance: number;
    triggerChance: number;
    slotIndex: 0 | 1;
    evidence: RegionalBossCellEvidence;
}

/** Two mutually exclusive receiving slots, not two independent rolls or a summed slot. */
export function readIndependentRegionalBossCellPayouts(params: RegionalResourceInputs): RegionalBossCellPayout[] {
    const { corpus, officialRows, officialSha256, resolveRewardCandidateIds } = params;
    if (!corpus || !resolveRewardCandidateIds(CELL_REWARD).includes(CELL_ITEM_ID)) return [];
    const selection = readPin(corpus, "Region Resource", REGION_RESOURCE_REVISION);
    const missions = readLuaPin<MissionData>(corpus, MISSIONS_MODULE, MISSIONS_MODULE_REVISION);
    const readTables = readPublishedRegionalResourceTables(corpus, officialRows, officialSha256);
    if (!selection || !missions?.data.MissionDetails || !readTables) return [];
    const byRegion = readSlots(selection);
    const modules = {
        grineer: readLuaPin<EnemyData>(corpus, GRINEER_MODULE, GRINEER_MODULE_REVISION),
        infestation: readLuaPin<EnemyData>(corpus, INFESTED_MODULE, INFESTED_MODULE_REVISION),
    };
    const payouts: RegionalBossCellPayout[] = [];
    const scopes = new Map<string, { expected: number; observed: number }>();
    for (const [boss, node, nodeTag, regionId, faction] of CELL_ENCOUNTERS) {
        const [region] = pools.pools[regionId];
        if (typeof region !== "string") continue;
        const [revision, , accessText, gate] = regionId === "planet:deimos"
            ? [2827673, "Infested", "Deimos becomes accessible after clearing War, [[Mars]]", PR.JUNCTION_EARTH_MARS] as const
            : REGION_PINS[regionId];
        const page = readPin(corpus, region, revision);
        const accessLine = page && sectionText(page, "Lead").split("\n").find(line => line.includes(accessText));
        const enemyData = modules[faction];
        const member = enemyData?.data[boss]?.General;
        const mission = missions.data.MissionDetails.find(({ InternalName }) => InternalName === nodeTag);
        if (!page || !accessLine || !enemyData || member?.Link !== boss || !member.Name || !member.InternalName
            || !member.Planets?.includes(region) || !mission?.Link || !member.Missions?.includes(mission.Link)
            || !member.Missions.includes("Assassination") || mission.Name !== node || mission.Planet !== region
            || mission.Type !== "Assassination" || !mission.Boss?.split(" & ").includes(boss)) continue;

        const sourceId = dataSourceId(["resource-by-avatar", member.Name]);
        const tables = readTables(sourceId, member.Name);
        const window = tables?.length === 1 ? tables[0]! : null;
        if (!window || window.printedCopies !== 1 || window.triggerChance !== 1 || window.rows.length !== 2) continue;
        const regional = window.rows[0]!;
        const direct = window.rows[1]!;
        if (regional.rawItemCell !== "Region Resource" || regional.chanceFraction !== 97.42 / 100
            || direct.rawItemCell !== CELL_REWARD || direct.quantity !== 1 || direct.chanceFraction !== 2.58 / 100) continue;
        const regionalSlots = byRegion.get(region);
        const pool = pools.pools[regionId];
        const pinnedCell = pool.find(slot => Array.isArray(slot) && slot[0] === "Cell");
        const cells = regionalSlots?.filter(slot => slot.reward === CELL_REWARD);
        if (regionalSlots?.length !== pool.length - 1 || cells?.length !== (pinnedCell ? 1 : 0)) continue;
        const cell = cells[0];
        if (pinnedCell && (!Array.isArray(pinnedCell) || !cell || cell.min !== pinnedCell[1] || cell.max !== pinnedCell[2]
            || cell.basisPoints / 100 !== pinnedCell[3])) continue;

        const evidence: RegionalBossCellEvidence = {
            regionId, locationLabel: region, nodeId: dataSourceId(["node", region, node]), hasRegionalCell: !!cell, prerequisiteIds: [gate],
            access: wikiEvidence(page, `${region}#Lead`, accessLine),
            membership: wikiEvidence(enemyData.module, `${enemyData.module.resolvedTitle} :: ${boss} :: General`, JSON.stringify({
                Name: member.Name, Link: member.Link, InternalName: member.InternalName, Planets: member.Planets, Missions: member.Missions,
            })),
            mission: wikiEvidence(missions.module, `${MISSIONS_MODULE} :: MissionDetails (${nodeTag})`, JSON.stringify({
                InternalName: mission.InternalName, Name: mission.Name, Planet: mission.Planet, Type: mission.Type, Boss: mission.Boss,
            })),
            table: [quoteRegionalResourceRow(regional, officialSha256), quoteRegionalResourceRow(direct, officialSha256)],
        };
        const common = { sourceId, sourceHeader: member.Name, rewardItemId: CELL_ITEM_ID, reward: CELL_REWARD,
            quantityMin: 1, quantityMax: 1, triggerChance: window.triggerChance };
        const scope = scopes.get(sourceId);
        if (scope) scope.observed++;
        else scopes.set(sourceId, { expected: CELL_ENCOUNTERS.filter(([title]) => title === boss).length, observed: 1 });
        payouts.push({ ...common, slotIndex: 1, chance: direct.chanceFraction, evidence });
        if (cell) payouts.push({ ...common, slotIndex: 0, chance: regional.chanceFraction * (cell.basisPoints / 10_000),
            evidence: { ...evidence, selection: wikiEvidence(selection, "Region Resource#Calculated_Drop_Chances", cell.excerpt) } });
    }
    // Replace a source-wide DE direct view only when every documented encounter
    // in that avatar's scope is present. Do not bind the first encounter of a pair.
    return payouts.filter(({ sourceId }) => {
        const { expected, observed } = scopes.get(sourceId)!;
        return expected === observed;
    });
}
