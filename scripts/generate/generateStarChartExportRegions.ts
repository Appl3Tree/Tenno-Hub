import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../..");
const RAW_DIR = path.join(ROOT, "external/warframe-public-export-plus/raw");
const OUT_PATH = path.join(ROOT, "src/data/_generated/star-chart-export-regions.auto.json");
const CROSSWALK_PATH = path.join(ROOT, "src/data/_generated/star-chart-node-tag-crosswalk.auto.json");
const check = process.argv.includes("--check");

async function emit(filePath: string, value: unknown): Promise<void> {
    const output = `${JSON.stringify(value, null, 2)}\n`;
    if (check) {
        const current = await readFile(filePath, "utf8");
        if (current.replace(/\r\n/g, "\n") !== output) {
            throw new Error(`Stale ${path.relative(ROOT, filePath)}. Run npm run generate:star-chart-regions.`);
        }
        return;
    }
    await writeFile(filePath, output, "utf8");
}

interface RawRegion {
    name: string;
    systemIndex: number;
    systemName: string;
    nodeType: number;
    masteryReq: number;
    missionType: string;
    missionName: string;
    tileset?: string;
    faction?: string;
    minEnemyLevel: number;
    maxEnemyLevel: number;
    masteryExp: number;
    missionReward?: {
        credits?: number;
        items?: string[];
        countedItems?: Array<{ ItemType: string; ItemCount: number }>;
    };
    challenges?: string[];
    questReqs?: string[];
    nextNodes: string[];
    hidden?: true;
}

const FACTION_LABELS: Record<string, string> = {
    FC_GRINEER: "Grineer",
    FC_CORPUS: "Corpus",
    FC_INFESTATION: "Infested",
    FC_OROKIN: "Orokin",
    FC_SENTIENT: "Sentient",
    FC_MITW: "The Murmur",
    FC_SCALDRA: "Scaldra",
    FC_TECHROT: "Techrot",
    FC_DUVIRI: "Duviri",
    FC_TENNO: "Tenno",
    FC_CROSSFIRE: "Crossfire",
    FC_NARMER: "Narmer",
};

function cleanUiTokens(raw: string): string {
    return raw
        .replace(/\|COLOR\|/g, "")
        .replace(/\|NO_COLOR\|/g, "")
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function titleCaseMission(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    // Preserve mixed-case names from DE dict ("Mirror Defense", "Follie's Hunt", "Legacyte Harvest")
    if (trimmed !== trimmed.toUpperCase()) return trimmed;
    return trimmed
        .toLowerCase()
        .replace(/\b([a-z])/g, (m) => m.toUpperCase())
        .replace(/\bVs\b/g, "VS")
        .replace(/\bOf\b/g, "of")
        .replace(/\bThe\b/g, "The");
}

function resolveJunctionChallengeLabel(
    challengePath: string,
    dict: Record<string, string>,
): string {
    const shortName = challengePath.split("/").pop() ?? challengePath;
    const dictKey = `/Lotus/Language/JunctionReworkChallenges/Challenge_${shortName}_Name`;
    if (dict[dictKey]) return cleanUiTokens(dict[dictKey]);

    const fallback: Record<string, string> = {
        EVCompleteQuest: "Complete Quest: The Teacher",
        VMCompleteQuestVox: "Complete Quest: Vox Solaris",
        VMKillBossJackal: "Defeat the Jackal at Fossa (Venus)",
        EMCompleteQuest: "Complete Quest: Once Awake",
        MCVoidProjectionUpgrade: "Refine a Void Relic once at the Void Relic console",
        MPVoidTears: "Open 3 Void Relics in Void Fissure missions",
        MPHeadshotKills: "Get 10 Headshot Kills in a single mission",
        MPVisitMaroo: "Visit Maroo at Maroo's Bazaar (Mars)",
        DJCompleteQuest: "Complete Quest: Heart of Deimos",
        SUKillBossSargasRuk: "Defeat General Sargas Ruk at Tethys (Saturn)",
        UNCompleteQuest: "Complete Quest: Natah",
        UNKillBossTylRegor: "Defeat Tyl Regor at Titania (Uranus)",
        UNMeleeOnly: "Complete 5 missions on Uranus with only a Melee weapon equipped",
        PEDefenseWaves: "Complete 6 Defense waves at Stöfler (Lua) in a single mission",
        NPCompleteFactionInvasionMissionCorpus: "Support Corpus in an Invasion mission",
        NPCompleteFactionInvasionMissionGrineer: "Support Grineer in an Invasion mission",
        NPCompleteFactionInvasionMissionInfested: "Support a faction in an Infested Outbreak Invasion",
    };
    return fallback[shortName] ?? shortName;
}

function resolveRewardItem(
    storePath: string,
    dict: Record<string, string>,
    weapons: Record<string, { name?: string }>,
    recipes: Record<string, { resultType?: string }>,
    keys: Record<string, { name?: string }>,
    warframes: Record<string, { name?: string }>,
): string | null {
    const clean = storePath.replace("/Lotus/StoreItems/", "/Lotus/");
    if (clean.includes("EmailItems/") || clean.includes("ErsatzHorsePowerSuit")) {
        return null;
    }
    if (weapons[clean]?.name) {
        const nm = dict[weapons[clean].name!] ?? weapons[clean].name!;
        return `${nm} (Built Weapon)`;
    }
    const recipe = recipes[clean];
    if (recipe?.resultType) {
        const res = weapons[recipe.resultType] ?? warframes[recipe.resultType];
        if (res?.name) {
            const nm = dict[res.name] ?? res.name;
            return `${nm} Blueprint`;
        }
    }
    if (keys[clean]?.name) {
        const nm = dict[keys[clean].name!] ?? keys[clean].name!;
        return `Quest: ${nm}`;
    }
    return null;
}

async function main() {
    const [regions, dict, weapons, recipes, keys, warframes] = await Promise.all([
        readFile(path.join(RAW_DIR, "ExportRegions.json"), "utf8").then((s) => JSON.parse(s) as Record<string, RawRegion>),
        readFile(path.join(RAW_DIR, "dict.en.json"), "utf8").then((s) => JSON.parse(s) as Record<string, string>),
        readFile(path.join(RAW_DIR, "ExportWeapons.json"), "utf8").then((s) => JSON.parse(s) as Record<string, { name?: string }>),
        readFile(path.join(RAW_DIR, "ExportRecipes.json"), "utf8").then((s) => JSON.parse(s) as Record<string, { resultType?: string }>),
        readFile(path.join(RAW_DIR, "ExportKeys.json"), "utf8").then((s) => JSON.parse(s) as Record<string, { name?: string }>),
        readFile(path.join(RAW_DIR, "ExportWarframes.json"), "utf8").then((s) => JSON.parse(s) as Record<string, { name?: string }>),
    ]);

    const out: Record<string, unknown> = {};
    for (const tag of Object.keys(regions).sort()) {
        const rec = regions[tag];
        const name = dict[rec.name] ?? rec.name;
        const systemName = dict[rec.systemName] ?? rec.systemName;
        const mode = titleCaseMission(dict[rec.missionName] ?? rec.missionType);
        const missionType = rec.nodeType === 3 || rec.nodeType === 6 || rec.nodeType === 7
            ? undefined
            : rec.tileset?.startsWith("Archwing") && !/\bArchwing\b/i.test(mode) ? `${mode} (Archwing)` : mode;
        const faction = rec.faction ? (FACTION_LABELS[rec.faction] ?? rec.faction) : undefined;

        const projected: Record<string, unknown> = {
            name,
            systemName,
            nodeType: rec.nodeType,
            minEnemyLevel: rec.minEnemyLevel,
            maxEnemyLevel: rec.maxEnemyLevel,
            masteryExp: rec.nodeType === 7 ? 1000 : rec.masteryExp,
            nextNodes: rec.nextNodes,
        };
        if (missionType) projected.missionType = missionType;
        if (rec.tileset) projected.tileset = rec.tileset;
        if (rec.missionReward?.credits) projected.credits = rec.missionReward.credits;
        if (faction) projected.faction = faction;
        if (rec.hidden) projected.hidden = true;
        if (rec.questReqs?.length) projected.questReqs = rec.questReqs;

        if (rec.nodeType === 7) {
            const credits = rec.missionReward?.credits ?? 0;
            const rewardItems = (rec.missionReward?.items ?? [])
                .map((p) => resolveRewardItem(p, dict, weapons, recipes, keys, warframes))
                .filter((x): x is string => Boolean(x));
            // Filter sub-variants of NPCompleteFactionInvasionMission* so the player sees the clean 4 tasks
            const tasks = (rec.challenges ?? [])
                .filter((c) => !/NPCompleteFactionInvasionMission(?:Corpus|Grineer|Infested)$/.test(c))
                .map((c) => ({
                    challengeId: c.split("/").pop() ?? c,
                    label: resolveJunctionChallengeLabel(c, dict),
                }));
            projected.junction = {
                credits,
                rewardItems,
                tasks,
            };
        }

        out[tag] = projected;
    }

    await emit(OUT_PATH, out);

    // The catalog reads the generated ExportRegions projection. Import it only
    // after writing/checking that projection, so both artifacts use one snapshot.
    const { STAR_CHART_NODES, STAR_CHART_SOURCE_ID_TO_NODE_ID } = await import("../../src/domain/catalog/starChart/nodes");
    const planetByNode = new Map(STAR_CHART_NODES.map((node) => [node.id, node.planetId] as const));
    const crosswalk = Object.fromEntries(Object.entries(STAR_CHART_SOURCE_ID_TO_NODE_ID)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([tag, nodeId]) => {
            const planetId = planetByNode.get(nodeId);
            if (!planetId) throw new Error(`Star Chart tag ${tag} maps to missing node ${nodeId}`);
            return [tag, { nodeId, planetId }];
        }));
    await emit(CROSSWALK_PATH, crosswalk);
    console.log(`${check ? "Verified" : "Generated"} ${Object.keys(out).length} export records and ${Object.keys(crosswalk).length} Star Chart tag mappings`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
