import { resolveStatisticIdentity } from "./statisticIdentities";
import exportedScans from "../../data/_generated/codex-scan-identities.auto.json";
import { accountExportUrl } from "./publicExportProvenance";

// Wiki Module:Enemies/data partitions, reviewed 2026-12-16.
// Paths are exact InternalName suffixes. Missing paths or Scans values stay unknown.
const prefix = "/Lotus/Types/Enemies/";
const partitions: Array<[string, Array<[number, string]>]> = [
    ["grineer", [
        [3, "Grineer/Eidolon/Vip/EidolonVipPilotAgent|Grineer/Desert/MinigunBombard|Grineer/Vip/CaptainVorBossAgent|Grineer/Vip/VorTwo/VorTwoBossAgent|Grineer/Vip/Hek/HekDroneStage1Agent|Grineer/Disruption/DisruptionMinigunBombard|Grineer/SeaLab/GrineerFemaleHeavy|Grineer/AIWeek/EliteShieldLancer|Grineer/Forest/MinigunBombard|Grineer/Vip/SargasRuk/SargasRukBossAgent|Grineer/AIWeek/ManicGrineer|Grineer/AIWeek/MinigunBombard|Grineer/Fortress/FortressRocketBombard|Grineer/Fortress/FortressMinigunBombard|Grineer/Fortress/FortressIncendiaryBombard|Grineer/AIWeek/ManicRocketBombard|Grineer/Eidolon/EidolonRocketBombard|Grineer/Eidolon/EidolonMinigunBombard|Grineer/Vip/TylRegor/TylRegorAgent|Grineer/Vip/Hek/HekBipedAgent"],
        [5, "Grineer/Desert/EvisceratorLancer|Grineer/AIWeek/BeastMaster|Grineer/AIWeek/EliteRifleLancer|Grineer/AIWeek/CatMaster|Grineer/Fortress/FortressEliteRifleLancer"],
        [20, "Grineer/Desert/BladeSawman|Grineer/Desert/RifleLancer|Grineer/SeaLab/BladeSawman|Grineer/SeaLab/RifleLancer|Grineer/Forest/BladeSawman|Grineer/Forest/RifleLancer|Grineer/Fortress/FortressBladeSawman|Grineer/Fortress/FortressRifleLancer|Grineer/Fortress/FortressShieldLancer|Grineer/AIWeek/ShieldLancer|Grineer/Eidolon/EidolonBladeSawman|Grineer/Eidolon/EidolonRifleLancer"]
    ]],
    ["corpus", [
        [3, "Corpus/Vip/AladV/AladBossAgent|Corpus/Spaceman/AIWeek/DeployableSpacemanAgent|Corpus/Gamemodes/DeployableSpacemanWardenAgent|Corpus/Disruption/DisruptionRiotMoaAgent|Corpus/BipedRobot/AIWeek/RiotBipedPreventionAgent|Corpus/BipedRobot/AIWeek/RiotBipedControlAgent|Corpus/Vip/Arachnoid/ArachnoidCamperTerraAgent|Corpus/Vip/Hyena/HyenaIceAgent|Corpus/Vip/Hyena/HyenaFireAgent|Corpus/Vip/Hyena/HyenaGunAgent|Corpus/Vip/Hyena/HyenaElecAgent|Corpus/BipedRobot/AIWeek/RiotBipedDispersionAgent|Infested/InfestedMicroplanet/DeployableSpacemanResearcher|Corpus/Vip/Arachnoid/ArachnoidCamperAvatar|Corpus/Drones/Vip/RaptorTwoCarrierAgent|Corpus/Drones/Vip/RaptorTwoMortarAgent|Corpus/Drones/Vip/RaptorTwoLaserAgent|Corpus/Spaceman/Vip/SniperAgent|Corpus/AladVPet/ZanukaHunterAgent"],
        [5, "CorpusChampions/TeamD/CCTeamDOspreyAgent|Corpus/BipedRobot/AIWeek/LaserDiscBipedAgent|Corpus/Drones/DroneAttackAgent|Corpus/BipedRobot/AIWeek/SuperMoaBipedAgent|Corpus/Spaceman/AIWeek/NullifySpacemanAgent|Corpus/Drones/AIWeek/SuicideDroneAgent|Corpus/BipedRobot/AIWeek/ShockwaveBipedAgent|Corpus/Spaceman/AIWeek/SniperSpacemanAgent"],
        [10, "Corpus/Drones/AIWeek/MineDroneAgent|Corpus/BipedRobot/AIWeek/RailgunBipedAgent|Corpus/Drones/AIWeek/VacuumDroneAgent"],
        [20, "Corpus/Spaceman/AIWeek/CarrierSpacemanAgent|Corpus/Spaceman/AIWeek/ShotgunSpacemanAgent|Corpus/Spaceman/AIWeek/MeleeSpacemanAgent|Corpus/Drones/AIWeek/ShieldDroneAgent"]
    ]],
    ["infestation", [
        [3, "Infested/AiWeek/GreyStrain/Femur/InfestedFemurAgent|Infested/AiWeek/Quadrupeds/Juggernaut|Infested/AiWeek/Quadrupeds/JuggernautBoss|Infested/AiWeek/Ancients/ToxicAncient"],
        [5, "Infested/AiWeek/Ancients/AncientAvatar|Infested/AiWeek/Ancients/HealingAncient|Infested/AiWeek/Ancients/ProtectorAncient|Infested/AiWeek/Ancients/SpawningAncient|Infested/AiWeek/Ancients/DiseasedAncient|Infested/AiWeek/GreyStrain/BoneBlade/BoneBladeAgent"],
        [10, "Infested/AiWeek/InfestedDrones/PoisonDroneAgent"],
        [20, "Infested/AiWeek/Quadrupeds/Quadruped|Infested/Disruption/DisruptionQuadrupedAgent|Infested/AiWeek/Crawlers/LightningCrawler|Infested/AiWeek/Crawlers/GraspingCrawler|Infested/AiWeek/Crawlers/NoxiousCrawler"],
        [30, "Infested/AiWeek/Crawlers/MeleeCrawler|Infested/InfestedMicroplanet/Ashen/AshenAgent|Infested/AiWeek/Runners/MeleeRunner"]
    ]],
    ["orokin", [
        [3, "Orokin/OrokinRocketBombard|Orokin/OrokinMinigunBombard|Orokin/Gamemodes/CorruptedWardenAgent"],
        [5, "Orokin/OrokinHealingAncient|Orokin/OrokinMoaBipedAgent|Orokin/OrokinNullifySpacemanAgent"],
        [20, "Orokin/OrokinBladeSawman|Orokin/RifleSpacemanAgent|Orokin/RifleLancer"]
    ]]
];

const requirements = new Map(partitions.flatMap(([partition, groups]) =>
    groups.flatMap(([scans, paths]) => paths.split("|").map(path =>
        [prefix + path, { scans, sourceUrl: "https://wiki.warframe.com/w/Module:Enemies/data/" + partition }] as const))));

// The profile and Wiki sometimes use different internal paths for the same
// named enemy. These exact Wiki names provide a secondary lookup after the
// profile path has resolved to a public enemy name. Ambiguous variants are omitted.
const namesByPartition: Array<[string, Array<[number, string]>]> = [
    ["grineer", [
        [3, "Aerial Commander|Arid Heavy Gunner|Captain Vor|Corrupted Vor|Councilor Vay Hek|Demolisher Heavy Gunner|Drekar Heavy Gunner|Elite Shield Lancer|Frontier Heavy Gunner|General Sargas Ruk|Grineer Manic|Heavy Gunner|Kuva Bombard|Kuva Heavy Gunner|Kuva Napalm|Manic Bombard|Tusk Bombard|Tusk Heavy Gunner|Tyl Regor|Vay Hek Terra Frame"],
        [5, "Arid Eviscerator|Drahk Master|Elite Lancer|Hyekka Master|Kuva Elite Lancer"],
        [20, "Arid Butcher|Arid Lancer|Drekar Butcher|Drekar Lancer|Frontier Butcher|Frontier Lancer|Kuva Butcher|Kuva Lancer|Kuva Shield Lancer|Shield Lancer|Tusk Butcher|Tusk Lancer"]
    ]],
    ["corpus", [
        [3, "Alad V|Corpus Tech|Corpus Warden|Demolisher Bursa|Denial Bursa|Drover Bursa|Exploiter Orb|Hyena LN2|Hyena NG|Hyena PB|Hyena TH|Isolator Bursa|Latrox Une|Profit-Taker Orb|Raptor Mt|Raptor Ns|Raptor Rv|The Sergeant|Zanuka Hunter"],
        [5, "002-ER|Anti MOA|Fusion MOA|Nullifier Crewman|Oxium Osprey|Shockwave MOA|Sniper Crewman"],
        [10, "Mine Osprey|Railgun MOA|Scavenger Drone"],
        [20, "Detron Crewman|Prod Crewman|Shield Osprey"]
    ]],
    ["infestation", [
        [3, "Deimos Saxum|Juggernaut|Juggernaut Behemoth|Toxic Ancient"],
        [5, "Ancient Disruptor|Ancient Healer|Ancient Protector|Boiler|Brood Mother|Deimos Jugulus"],
        [10, "Mutalist Osprey"],
        [20, "Charger|Demolisher Charger|Electric Crawler|Nauseous Crawler|Toxic Crawler"],
        [30, "Crawler|Deimos Carnis|Runner"]
    ]],
    ["orokin", [
        [3, "Corrupted Bombard|Corrupted Heavy Gunner|Corrupted Warden"],
        [5, "Corrupted Ancient|Corrupted MOA|Corrupted Nullifier"],
        [20, "Corrupted Butcher|Corrupted Crewman|Corrupted Lancer"]
    ]]
];
const namedRequirements = new Map<string, Array<{ scans: number; sourceUrl: string }>>();
for (const [partition, groups] of namesByPartition) for (const [scans, names] of groups) {
    for (const name of names.split("|")) {
        const key = name.toLowerCase();
        namedRequirements.set(key, [...namedRequirements.get(key) ?? [], {
            scans, sourceUrl: "https://wiki.warframe.com/w/Module:Enemies/data/" + partition
        }]);
    }
}

function nameCandidates(type: string) {
    const name = resolveStatisticIdentity(type, "scans");
    return name ? namedRequirements.get(name.toLowerCase()) ?? [] : [];
}

export function getCodexScanDisposition(type: string): "exact-path" | "verified-alias" | "provisional-name" | "ambiguous" | "unresolved" {
    const requirement = getCodexScanRequirement(type);
    if (requirement?.match === "path") return "exact-path";
    if (requirement?.match === "verified-alias") return "verified-alias";
    if (requirement?.match === "provisional-name") return "provisional-name";
    return nameCandidates(type).length > 1 ? "ambiguous" : "unresolved";
}

/** Only exported paths or explicit agent-to-avatar links can establish completion. */
export function getCodexScanProgress(type: string, scans: number | undefined): "complete" | "incomplete" | "unknown" {
    const requirement = getCodexScanRequirement(type);
    if (!requirement || requirement.match === "provisional-name" || scans === undefined ||
        !Number.isSafeInteger(scans) || scans < 0) return "unknown";
    return scans >= requirement.scans ? "complete" : "incomplete";
}

export function getCodexScanRequirement(type: string) {
    const exported = (exportedScans as Record<string, { scans: number; source: string; target?: string }>)[type];
    if (exported) return {
        scans: exported.scans,
        sourceUrl: exported.source === "codex-object"
            ? accountExportUrl("ExportCodex.json")
            : accountExportUrl("ExportEnemies.json"),
        match: exported.source === "agent-avatar" ? "verified-alias" as const : "path" as const,
        target: exported.target
    };
    const exact = requirements.get(type);
    if (exact) return { ...exact, match: "path" as const, target: undefined };
    const candidates = nameCandidates(type);
    const named = candidates.length === 1 ? candidates[0] : undefined;
    return named ? { ...named, match: "provisional-name" as const, target: undefined } : undefined;
}
