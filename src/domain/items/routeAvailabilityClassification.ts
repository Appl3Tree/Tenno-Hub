import type { AcquisitionRoute } from "./normalizedFarmingData";

export type AcquisitionAvailability = "permanent" | "vaulted" | "retired" | "event-limited" | "rotational" | "currently-inaccessible" | "unknown";
export type FarmingRouteAccess = {
    sourceId: string;
    availability: AcquisitionAvailability;
    prerequisitesDisposition: AcquisitionRoute["prerequisitesDisposition"];
    prerequisites: AcquisitionRoute["prerequisites"];
};

const STABLE_EXPORT_SYNDICATE_SOURCES = new Set([
    "data:vendor/syndicate/steel-meridian",
    "data:vendor/syndicate/arbiters-of-hexis",
    "data:vendor/syndicate/cephalon-suda",
    "data:vendor/syndicate/the-perrin-sequence",
    "data:vendor/syndicate/red-veil",
    "data:vendor/syndicate/new-loka",
    "data:vendor/syndicate/the-holdfasts",
    "data:vendor/syndicate/necraloid",
    "data:vendor/syndicate/the-quills",
    "data:vendor/syndicate/vox-solaris",
    "data:vendor/syndicate/conclave",
    "data:vendor/syndicate/solaris-united",
     "data:vendor/syndicate/entrati",
     "data:vendor/syndicate/cephalon-simaris",
    "data:vendor/syndicate/ostron",
    "data:vendor/syndicate/ventkids",
    "data:vendor/syndicate/cavia",
    "data:vendor/syndicate/the-hex",
    "data:vendor/syndicate/kahls-garrison",
    "data:vendor/syndicate/nightcap",
]);

function hasVerifiedOfficialDropTable(route: AcquisitionRoute): boolean {
    return route.evidence.some((evidence) => evidence.source === "official"
        && evidence.dataset === "Digital Extremes published drop tables"
        && evidence.confidence === "verified");
}

function hasVerifiedPrimary(route: AcquisitionRoute): boolean {
    return route.evidence.some((evidence) => (evidence.source === "official"
        || evidence.source === "public-export" || evidence.source === "warframe-wiki")
        && evidence.confidence === "verified");
}

const WAVE2_PERMANENT_BOUNTY_RE = /^(?:data:bounty\/(?:cetus|solaris)\/level-(?:5-15|10-30|20-40|30-50|40-50|40-60|50-60|50-70|100-100)-(?:cetus-bounty|orb-vallis-bounty)|data:bounty\/deimos\/level-(?:5-15|15-25|25-30|30-40|40-60|100-100)-cambion-drift-bounty|data:bounty\/deimos\/level-(?:30-40|40-50|50-60)-(?:isolation-vault|arcana-isolation-vault)|data:bounty\/entratilab\/level-(?:55-60|65-70|75-80|95-100|115-120)-entrati-lab-bounty|data:bounty\/hex\/level-(?:55-60|65-70|75-80|85-90|95-100|105-110|115-120)-wf1999-bounty|data:bounty\/zariman\/level-(?:50-55|60-65|70-75|90-95|110-115)-zariman-bounty)$/;

const WAVE2_EVENT_ENEMY_RE = /hemocyte|fomorian|razorback|dog[- ]?days|nightwatch|zealoid-prelate|saturn-six-fugitive|wolf-of-saturn-six|hallowed-flame|scarlet-spear|orphix-venom|thermic-raknoid/;
const WAVE2_ACOLYTE_ENEMY_RE = /^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar)\/(?:angst|malice|mania|misery|torment|violence)(?:-level-0-100)?$/;
const WAVE2_EXCLUDED_PERMANENT_ENEMY_RE = /acolyte|thermia|thermic-raknoid|coolant-raknoid|nightwatch|hemocyte|fomorian|razorback|dog[- ]?days|zealoid|saturn-six|wolf-of-saturn-six|hallowed-flame|scarlet-spear|orphix-venom|narmer-|ghoul-|eidolon-|angst|malice|mania|misery|torment|violence|test-moa|tusk-thumper|narmer-thumper/;

/**
 * Wave 2 source-family classifier. Invoked only after all item-level and
 * source-specific certification guards have had a chance to return.
 */
function classifyWave2Family(route: AcquisitionRoute): AcquisitionAvailability | undefined {
    const sourceId = route.sourceId.toLowerCase();

    if (route.sourceKind === "enemy") {
        if (WAVE2_EVENT_ENEMY_RE.test(sourceId) || WAVE2_ACOLYTE_ENEMY_RE.test(sourceId)) {
            return hasVerifiedPrimary(route) ? "event-limited" : undefined;
        }
        if (/^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar)\/narmer-/.test(sourceId)
            && !route.evidence.some((e) => e.dataset === "Thumper resource identity crosswalk")) {
            return hasVerifiedPrimary(route) ? "rotational" : undefined;
        }
        if (/^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar)\/ghoul-/.test(sourceId)) {
            const location = route.context.locationLabel?.toLowerCase() ?? "";
            return location.includes("mars olympus") && hasVerifiedOfficialDropTable(route)
                ? "permanent"
                : hasVerifiedPrimary(route) ? "rotational" : undefined;
        }
        if (/^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar)\/eidolon-/.test(sourceId)
            || sourceId === "data:eidolon/tridolon") {
            return hasVerifiedPrimary(route) ? "rotational" : undefined;
        }
        if ([
            "data:orb-vallis/exploiter-deck-12", "data:enemydrop/exploiter-orb", "data:enemy/tau/hive-drowned",
            "data:enemy/domestik-drone", "data:enemy/archwing-eximus",
        ].includes(sourceId) && hasVerifiedPrimary(route)) {
            return "permanent";
        }
        if (/^data:(?:enemydrop|enemymod)\//.test(sourceId)
            && hasVerifiedOfficialDropTable(route)
            && !WAVE2_EXCLUDED_PERMANENT_ENEMY_RE.test(sourceId)) {
            return "permanent";
        }
        // Only classify resourcebyavatar / additionalitembyavatar when
        // route.availability === "unknown" so excluded core-resource reviews
        // with availability === "available" preserve their bounded ledger.
        if (/^data:(?:resourcebyavatar|additionalitembyavatar)\//.test(sourceId)
            && route.availability === "unknown"
            && hasVerifiedOfficialDropTable(route)
            && !WAVE2_EXCLUDED_PERMANENT_ENEMY_RE.test(sourceId)) {
            return "permanent";
        }
        return undefined;
    }

    if (route.sourceKind === "mission") {
        if (/^data:bounty\/.*plague-star/.test(sourceId)) return hasVerifiedPrimary(route) ? "event-limited" : undefined;
        if (/^data:bounty\/.*ghoul/.test(sourceId)) return hasVerifiedPrimary(route) ? "rotational" : undefined;
        if (WAVE2_PERMANENT_BOUNTY_RE.test(sourceId) && hasVerifiedOfficialDropTable(route)) return "permanent";
        if (sourceId === "data:key/orokin-derelict-assassinate" || sourceId === "data:key/vay-hek-frequency-triangulator") {
            return hasVerifiedPrimary(route) ? "retired" : undefined;
        }
        if ((sourceId === "data:key/baro-voidsignal" || sourceId === "data:key/help-clem-retrieve-the-relic"
            || /^data:key\/archon-(?:amar|boreal|nira)$/.test(sourceId)) && hasVerifiedPrimary(route)) {
            return "rotational";
        }
        if (["data:key/the-xoris", "data:key/mutalist-alad-v-assassinate", "data:key/jordas-golem-assassinate", "data:key/enter-nihils-oubliette"].includes(sourceId)
            && hasVerifiedOfficialDropTable(route)) {
            return "permanent";
        }
        if ((/^data:transient\/(?:arbitrations|temporal-archimedea-|deep-archimedea-|void-storm-)/.test(sourceId)
            || sourceId === "data:transient/phorid-assassination") && hasVerifiedOfficialDropTable(route)) {
            return "rotational";
        }
        if (/^data:transient\/nokko-/.test(sourceId) && hasVerifiedOfficialDropTable(route)) {
            return sourceId.includes("steel-path") ? "rotational" : "permanent";
        }
        if ((["data:transient/derelict-vault", "data:transient/granum-void", "data:transient/extended-granum-void", "data:transient/nightmare-granum-void", "data:transient/duviri-full-experience"].includes(sourceId)
            || /^data:transient\/faceoff-/.test(sourceId)) && hasVerifiedOfficialDropTable(route)) {
            return "permanent";
        }
        if ((["data:activity/kuva-flood", "data:activity/kuva-siphon", "data:node/murex/20-sentients"].includes(sourceId))
            && hasVerifiedPrimary(route)) {
            return "rotational";
        }
        if ((/^data:grendel\//.test(sourceId) || [
            "data:railjack/proxima", "data:activity/tau/fornax-resources", "data:activity/cetus/shrine-defense",
            "data:activity/deimos/k-drive-races", "data:activity/the-descendia/oblivion-on-infernium-21",
            "data:lua/challenge-room",
        ].includes(sourceId)) && hasVerifiedPrimary(route)) {
            return "permanent";
        }
        if (route.context.nodeId && route.context.isEvent === false && route.context.gameMode !== "Conclave"
            && hasVerifiedPrimary(route)) {
            return "permanent";
        }
        return undefined;
    }

    if (route.sourceKind === "vendor") {
        if (/^data:conclave\/(?:mistral|typhoon|whirlwind|hurricane)$/.test(sourceId)
            && hasVerifiedPrimary(route)) return "permanent";
        if (sourceId === "data:baro/void-trader" || sourceId === "data:vendor/baro/void-trader") {
            return hasVerifiedPrimary(route) ? "rotational" : undefined;
        }
        if (sourceId === "data:vendor/syndicate/operational-supply" || sourceId === "data:vendor/cetus/nakak/operational-supply") {
            return hasVerifiedPrimary(route) ? "event-limited" : undefined;
        }
        if (sourceId === "data:vendor/fortuna/ticker" && hasVerifiedPrimary(route)) {
            return route.context.isEvent || route.repeatability === "event-limited" ? "event-limited" : "permanent";
        }
        if (sourceId === "data:vendor/relay/varzia" && hasVerifiedPrimary(route)) return "rotational";
        if (sourceId === "data:vendor/steel-path/teshin" && hasVerifiedPrimary(route)) {
            return route.context.rotation || /Cipher|Umbra/i.test(route.rewardAlias.value) ? "rotational" : "permanent";
        }
        if ([
            "data:vendor/deimos/son", "data:vendor/deimos/father", "data:vendor/deimos/daughter", "data:vendor/deimos/otak",
            "data:vendor/deimos/necraloid", "data:vendor/zariman/cephalon-melica", "data:vendor/syndicate/cephalon-simaris",
            "data:vendor/simaris", "data:vendor/roathe/la-cathedrale", "data:vendor/duviri/teshins-cave",
            "data:vendor/duviri/acrithis", "data:vendor/tau/vyathan", "data:vendor/tau/chief-neressh",
            "data:vendor/tau/catulast/arcanes", "data:vendor/tau/catulast/offerings", "data:vendor/tau/takkatamma", "data:vendor/tau/praghasa",
            "data:vendor/hollvania/the-hex", "data:vendor/hollvania/flare", "data:vendor/hollvania/kaya", "data:vendor/hollvania/peely-pak",
            "data:vendor/arbitrations/galatea", "data:vendor/iron-wake/palladino", "data:vendor/iron-wake/steel-meridian-surplus",
            "data:vendor/relay/aspirant-zorba", "data:vendor/cetus/teasonai", "data:vendor/fortuna/business", "data:vendor/fortuna/smokefinger",
            "data:vendor/cetus/nakak/synthicator-blueprints", "data:vendor/cetus/suumbaat", "data:vendor/cetus/quills", "data:vendor/cetus/koumei-shrine",
            "data:vendor/zariman/yonta", "data:vendor/zariman/archimedean-yonta", "data:vendor/sanctum/arcane-dissolution",
            "data:vendor/sanctum/bird-3/researcher", "data:vendor/sanctum/cavia", "data:vendor/uranus-proxima/hunhow",
            "data:vendor/syndicate/the-holdfasts", "data:vendor/syndicate/cephalon-suda", "data:vendor/syndicate/new-loka",
            "data:vendor/syndicate/steel-meridian", "data:vendor/syndicate/arbiters-of-hexis",
            "data:vendor/syndicate/the-perrin-sequence", "data:vendor/syndicate/red-veil", "data:vendor/syndicate/the-quills",
            "data:vendor/syndicate/ostron", "data:vendor/syndicate/solaris-united", "data:vendor/syndicate/entrati",
            "data:vendor/syndicate/cavia", "data:vendor/syndicate/ventkids", "data:vendor/syndicate/vox-solaris",
            "data:vendor/syndicate/conclave", "data:vendor/syndicate/necraloid", "data:vendor/syndicate/the-hex",
        ].includes(sourceId) && hasVerifiedPrimary(route)) {
            return "permanent";
        }
        return undefined;
    }

    if (route.sourceKind === "other") {
        if (sourceId === "data:foundry/mod-transmutation" && hasVerifiedPrimary(route)) {
            return "permanent";
        }
        if ([
            "data:duviri/kullervo", "data:eidolon/hunts", "data:eidolon/tridolon",
            "data:openworld/deimos/fass-residue", "data:fishing/deimos/surface",
            "data:transient/arbitrations", "data:transient/the-descendia-uncommon-rewards-steel-path",
            "data:activity/the-icebind",
        ].includes(sourceId) && hasVerifiedPrimary(route)) {
            return "rotational";
        }
        if (([
            "data:system/helminth", "data:lich/infested-coda", "data:pets/kubrow",
            "data:pets/kavat", "data:pets/helminth-charger", "data:pets/moa", "data:conclave/tempest",
            "data:openworld/deimos/mining", "data:openworld/fortuna/mining", "data:openworld/deimos/orokin-vault",
            "data:openworld/duviri", "data:openworld/cetus/vasca", "data:activity/deimos/conservation",
            "data:activity/deepmines/bounties", "data:activity/souterrains/bounties",
            "data:activity/hollvania/scaldra-paratroopers", "data:activity/the-descendia/oblivion-on-infernium-21",
            "data:duviri/enigma", "data:duviri/tasoma-caves", "data:duviri/sun-silph",
            "data:bounty/cetus/level-40-60-cetus-bounty", "data:bounty/solaris-united",
            "data:necramech/arquebex-archgun", "data:necramech/first-claim", "data:operator/amp-starter", "data:inbox/grustrag-bolt",
            "data:foundry/air-support-blueprint", "data:fishing/deimos/processing", "data:1999/resources",
            "data:deepmines/gathering", "data:zariman/dormant-void-angel", "data:heist/profit-taker",
            "data:enemy-item/prosecutors", "data:companions/precept-tau-pet",
            "data:system/daily-tribute", "data:junction/venus-mercury", "data:fishing/cetus/processing",
        ].includes(sourceId) || /^data:(?:companions\/hound-|landing-craft\/(?!nightwave)|railjack\/intrinsics\/|duviri\/intrinsics\/|warframe\/khora)/.test(sourceId))
            && hasVerifiedPrimary(route)) {
            return "permanent";
        }
        return undefined;
    }

    if (route.sourceKind === "market"
        && ["data:market/credits", "data:market/platinum"].includes(sourceId)
        && hasVerifiedPrimary(route)) {
        return "permanent";
    }
    if (route.sourceKind === "quest" && (sourceId.startsWith("data:quest/") || sourceId === "data:openworld/deimos/entrati-lab")
        && hasVerifiedPrimary(route)) {
        return "permanent";
    }
    if (route.sourceKind === "clan"
        && /^data:(?:clan|dojo)\/(?:tenno-lab|chem-lab|energy-lab|bio-lab|orokin-lab|ventkids-bash-lab|bash-lab|dagaths-hollow|research)$/.test(sourceId)
        && hasVerifiedPrimary(route)) {
        return "permanent";
    }
    if (route.sourceKind === "nightwave" && hasVerifiedPrimary(route)) return "rotational";
    if (route.sourceKind === "circuit" && hasVerifiedPrimary(route)) return "rotational";
    return undefined;
}

export function classifyRouteAvailability(route: AcquisitionRoute): AcquisitionAvailability {
    if (route.availability === "retired") return "retired";
    if (route.availability === "available" && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified")) {
        if (route.sourceKind === "quest" && route.sourceId.startsWith("data:quest/")
            && route.evidence.some(e => e.dataset === "Warframe Wiki: Warframe quest blueprint")) return "permanent";
        if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/syndicate/vox-solaris"
            && route.evidence.some(e => e.dataset === "Warframe Wiki: Vox Solaris Warframe blueprints")
            && route.prerequisites.some(p => p.kind === "syndicate-rank")) return "permanent";
        if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/syndicate/cephalon-simaris"
            && route.evidence.some(e => e.dataset === "Warframe Wiki: Simaris Warframe blueprint")
            && route.prerequisites.some(p => p.kind === "quest")) return "permanent";
        if (route.sourceKind === "circuit" && route.sourceId === "data:node/duviri/the-circuit"
            && route.context.difficulty === "Normal"
            && route.evidence.some(e => e.dataset === "Warframe Wiki: Normal Circuit Warframe rotation")) return "rotational";
    }
    if (route.sourceKind === "clan" && route.sourceId === "data:dojo/dagaths-hollow" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 34: Abyss of Dagath" && e.confidence === "verified")
        && route.prerequisites.some(p => p.id === "clan_room_dagaths_hollow")) return "permanent";
    if (route.sourceKind === "clan" && route.sourceId === "data:clan/tenno-lab" && route.availability === "available"
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Tenno Lab Warframe blueprint" && e.confidence === "verified")
        && route.prerequisites.some(p => p.kind === "clan-research")) return "permanent";
    if (route.id?.startsWith("route:prime-syandana/") && route.sourceId === "data:vendor/relay/varzia"
        && route.availability === "available" && route.evidence.some(e => e.dataset === "Warframe Wiki: Prime Syandana acquisition" && e.confidence === "verified")) {
        return route.context.availabilityWindow ? "rotational" : "permanent";
    }
    if (route.sourceKind === "enemy" && route.rewardItemId.startsWith("mods:/Lotus/Upgrades/Mods/Railjack/Abilities/")
        && route.evidence.some(e => e.source === "official" && e.field === "Railjack Battle mod enemy table and independent mod-drop trigger"))
        return route.availability === "available" && route.evidence.some(e => e.source === "warframe-wiki"
            && e.field === "Railjack Battle mod enemy source corroboration" && e.confidence === "verified") ? "permanent" : "unknown";
    if (route.sourceKind === "mission" && route.context.gameMode === "Caches"
        && route.rewardItemId.startsWith("mods:/Lotus/Upgrades/Mods/Railjack/Abilities/")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Empyrean Points of Interest"
            && e.field === "Point of Interest cache access for Railjack Battle mods" && e.confidence === "verified"))
        return route.availability === "available" && !!route.context.nodeId ? "permanent" : "unknown";
    if (route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/VoidTearDrop" && route.availability === "available") {
        if (["data:activity/void-fissure", "data:activity/void-fissure/relic-selection"].includes(route.sourceId)
            && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Void Traces")) return "rotational";
        if ((route.sourceId === "data:container/deimos/isolation-vault"
            || ["data:transient/granum-void", "data:transient/extended-granum-void", "data:transient/nightmare-granum-void"].includes(route.sourceId))
            && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset.startsWith("Warframe Wiki: "))) return "permanent";
        if (route.sourceId === "data:vendor/relay/varzia" && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe: Prime Resurgence" && e.confidence === "verified")) return "permanent";
    }
    if (route.sourceKind === "other"
        && /^data:plant\/(grineer-settlement|grineer-asteroid|corpus-outpost|grineer-shipyard|orokin-moon)\//.test(route.sourceId)
        && route.availability === "available" && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe Update 39: Isleweaver" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "other" && route.sourceId === "data:plant/earth/grineer-forest"
        && route.availability === "available" && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe Update 38.5: Techrot Encore" && e.confidence === "verified"))
        return "rotational";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/syndicate/conclave"
        && route.availability === "available" && route.evidence.some(e => e.source === "warframe-wiki"
            && e.dataset === "Warframe Wiki: Conclave" && e.field === "Tempest offers and one-time promotion choice"
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "circuit" && route.context.difficulty === "Normal" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 33: Circuit")) return "rotational";
    if (route.sourceKind === "mission" && ["data:transient/duviri-murmur-invasion-rewards", "data:transient/duviri-murmur-invasion-rewards-steel-path"].includes(route.sourceId)
        && route.availability === "available" && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe Update 39: Isleweaver" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "mission" && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/MushroomFood"
        && route.availability === "available" && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe Update 40: The Vallis Undermind" && e.confidence === "verified")) {
        if (route.context.difficulty === "Steel Path") return "rotational";
        if (route.context.difficulty === "Normal") return "permanent";
    }
    if (route.availability === "available"
        && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/WolfFrame(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 32.2: Lua's Prey" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && ["data:node/lua/yuvarium", "data:node/lua/circulus"].includes(route.sourceId)
                && route.context.rotation === "C" && route.prerequisites.some(p => p.id === "quest_the_war_within"))
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/zariman/yonta"
                && route.prerequisites.some(p => p.id === "quest_angels_of_the_zariman")
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Voruna acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.availability === "available"
        && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/ConcreteFrame(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 35: Whispers in the Walls" && e.confidence === "verified")
        && ((route.sourceKind === "quest" && route.sourceId === "data:quest/whispers-in-the-walls")
            || (route.sourceKind === "mission" && /^data:bounty\/entratilab\/level-(55-60|65-70|75-80)-entrati-lab-bounty$/.test(route.sourceId)
                && route.context.stageLabel === "Final stage" && route.prerequisites.some(p => p.id === "quest_whispers_in_the_walls"))
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/sanctum/cavia"
                && route.prerequisites.some(p => p.kind === "syndicate-rank")
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Qorvex acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/kahl-garrison/chipper"
        && route.availability === "available" && route.prerequisites.some(p => p.kind === "syndicate-rank")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Veilbreaker Garrison offerings" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Styanax acquisition" && e.confidence === "verified"))
        return "permanent";
    if (route.availability === "available"
        && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Geode(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_heart_of_deimos")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 32.3: Citrine's Last Wish" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && route.sourceId === "data:node/mars/tyana-pass" && route.context.rotation === "C")
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/deimos/otak"
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Citrine acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:node/mars/tyana-pass" && route.availability === "available"
        && route.id?.startsWith("route:tyana-fragment/") && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe Update 32.3: Tyana Pass" && e.field === "Guaranteed rotation and Citrine Remnant fragment rewards"
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:key/abyssal-beacon" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 34: Abyss of Dagath" && e.confidence === "verified")
        && route.prerequisites.some(p => p.id === "activity_abyssal_zone")) return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:sortie" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Sortie published reward table" && e.confidence === "verified")
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Sortie" && e.confidence === "verified")) return "rotational";
    if (route.sourceKind === "mission" && /^data:bounty\/solaris\/level-(40|50)-60-profittaker-phase-[124]$/.test(route.sourceId)
        && route.availability === "available" && route.evidence.some(e => e.source === "official" && e.field === "Profit-Taker phase reward table")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Heist")) return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:bounty/solaris/level-40-60-profittaker-phase-3"
        && route.availability === "available" && route.context.stageLabel === "Subsequent Completions"
        && route.evidence.some(e => e.source === "official" && e.field === "Profit-Taker Phase 3 first and subsequent completion rewards")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Heist")) return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/baro-ki-teer/void-surplus"
        && route.availability === "available" && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe Update 39: Void Surplus" && e.confidence === "verified")) return "rotational";
    if (route.sourceKind === "crafting" && route.sourceId === "data:relic-refinement"
        && route.availability === "available" && route.inputs.length === 1 && route.costs.length === 1
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Void Relics"
            && e.field === "Refinement costs and segment" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "enemy" && route.availability === "available"
        && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell"
        && /^data:resourcebyavatar\/(jackal|hyena-(th|ng|pb|ln2)|ambulas|councilor-vay-hek|jordas-golem)$/.test(route.sourceId)
        && route.context.locationLabel && route.prerequisites.length
        && route.evidence.some(e => e.source === "official" && e.field === "Orokin Cell resource slot and trigger" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && (e.field === "Encounter location and drop eligibility" || e.field === "Encounter and access conditions")))
        return "permanent";

    if (route.sourceKind === "enemy" && route.availability === "available" && route.context.isEvent === false
        && /^data:enemydrop\/ghoul-(auger|devourer|expired|rictus)$/.test(route.sourceId)
        && route.context.nodeId === "data:node/mars/olympus"
        && route.evidence.some(e => e.source === "official" && e.field === "Ghoul weapon blueprint and component drop slots" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 38.6: Yareli Prime" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "enemy" && route.availability === "available" && route.context.isEvent !== true
        && /^items:\/Lotus\/Types\/Recipes\/LandingCraftRecipes\/(?:BlueSky|ZarimanShip|Mantys)\//.test(route.rewardItemId)
        && /^data:enemydrop\/(?:zanuka-hunter|stalker|shadow-stalker|protector-stalker|vem-tabook|reinforced-carrypod|rare-orokin-storage-container|forgotten-grineer-storage-container|rare-grineer-storage-container|rare-corpus-storage-container)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.field === "Landing craft blueprint acquisition and access" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "official" && e.recordKey === "Blueprint/Item Drops by Source")) return "permanent";
    if (route.availability === "temporarily-unavailable") return "currently-inaccessible";
    if (route.sourceKind === "other" && route.sourceId === "data:key/kullervos-hold" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 33.5: The Seven Crimes of Kullervo"))
        return "rotational";
    if (route.sourceKind === "other" && route.availability === "available"
        && ["data:transient/the-icebind-frozen-chests", "data:transient/the-icebind-crested-frozen-chests", "data:activity/the-icebind"].includes(route.sourceId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 44.1: The Icebind" && e.confidence === "verified"))
        return route.context.stageLabel === "First completion" ? "unknown" : "rotational";
    if (route.sourceKind === "other" && route.availability === "available"
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Cambion Drift resources" && e.source === "warframe-wiki" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 29: Heart of Deimos" && e.confidence === "verified")
        && route.prerequisites.some(p => p.id === "quest_heart_of_deimos")
        && ([
            ["data:openworld/deimos/haptic-frond", "InfMapricoFruitItem"],
            ["data:openworld/deimos/vitrific-outcrop", "OrbStoneItem"],
            ["data:openworld/deimos/gravid-blastema", "InfGorgaricusSeedItem"],
        ].some(([source, suffix]) => route.sourceId === source && route.rewardItemId === "items:/Lotus/Types/Gameplay/InfestedMicroplanet/Resources/" + suffix)
            || route.sourceId === "data:container/deimos/cambion-drift" && [
                "InfMapricoFruitItem", "OrbStoneItem", "InfGorgaricusSeedItem",
            ].some(suffix => route.rewardItemId === "items:/Lotus/Types/Gameplay/InfestedMicroplanet/Resources/" + suffix)))
        return "permanent";
    if (route.sourceKind === "other" && route.availability === "available"
        && ["data:openworld/fortuna/mining", "data:container/fortuna/resource-containers"].includes(route.sourceId)
        && /^items:\/Lotus\/Types\/Items\/Gems\/Solaris\/Solaris(?:CommonOre[AB]|UncommonOre|RareOreA|CommonGem[AB]|RareGemA)Item$/.test(route.rewardItemId)
        && route.evidence.some(e => e.source === "wfcd" && e.dataset === "WFCD: Orb Vallis resource gathering"
            && e.confidence === "verified" && e.recordPath === route.rewardItemId.slice("items:".length)))
        return "permanent";
    if (route.sourceKind === "other" && route.sourceId === "data:openworld/cetus/mining" && route.availability === "available"
        && /^items:\/Lotus\/Types\/Items\/Gems\/Eidolon\/(?:CommonOre[AB]|UncommonOreA|RareOreA|CommonGem[AB]|UncommonGemA|RareGemA|EidolonGem[AB])Item$/.test(route.rewardItemId)
        && route.evidence.some(e => e.source === "wfcd" && e.dataset === "WFCD: Plains resource gathering"
            && e.confidence === "verified" && e.recordPath === route.rewardItemId.slice("items:".length)))
        return "permanent";
    if (route.sourceKind === "enemy" && route.availability === "available"
        && /^data:resourcebyavatar\/(?:tusk|narmer)-thumper(?:-bull|-doma)?$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "maintainer" && e.dataset === "Thumper resource identity crosswalk"
            && e.confidence === "verified" && e.recordPath === route.rewardItemId.slice("items:".length))
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Rebalance: Open World Economies")) {
        if (route.sourceId.includes("/narmer-") && route.evidence.some(e => e.dataset === "Warframe Update 31: The New War"))
            return "rotational";
        if (route.sourceId.includes("/tusk-") && route.evidence.some(e => e.dataset === "Warframe Update 24.6: Plains of Eidolon Remaster"))
            return "permanent";
    }
    if (route.id?.startsWith("route:seasonal-vendor-cosmetic/") && route.sourceId === "data:baro/void-trader"
        && route.availability === "available" && route.evidence.some(e => e.dataset === "Warframe Wiki: Seasonal vendor cosmetics"
            && e.confidence === "verified")) return "rotational";
    if (route.context.isEvent === true) return "event-limited";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && route.rewardItemId.startsWith("mods:/Lotus/Powersuits/")
        && /^data:vendor\/syndicate\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Warframe Augment Mods"
            && e.field === "Warframe augment purchase rank and Standing" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && route.rewardItemId.startsWith("mods:/Lotus/Upgrades/Mods/Syndicate/")
        && /^data:vendor\/syndicate\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Weapon Augment Mods"
            && e.field === "Faction weapon augment purchase rank and Standing" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && /^items:\/Lotus\/Types\/StoreItems\/Consumables\/Restoratives\/SyndicateTeam(?:Ammo|Energy|Heal|Shield)TenPackBlueprint$/.test(route.rewardItemId)
        && /^data:vendor\/syndicate\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Syndicate"
            && e.field === "Rank-three restore blueprint offer" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/SchismKey"
        && /^route:syndicate-relic-pack-aya\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.id)
        && route.evidence.some(e => e.source === "official" && e.field === "Aya from Syndicate Relic Packs"
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "enemy" && route.availability === "available"
        && /^data:syndicate\/death-squad\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.field === "Faction death squad Specter blueprint"
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && /^items:\/Lotus\/Types\/Restoratives\/Consumable\/(Roller|CorruptedLancer|ShieldDrone|Moa|Charger|AncientHealer)Ball$/.test(route.rewardItemId)
        && /^data:vendor\/syndicate\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.field === "Faction Specter bundle and rank"
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "other" && route.availability === "available"
        && /^data:syndicate\/first-initiation\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Support: Syndicates"
            && e.field === "First initiation grants a Sigil" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && /^route:initial-faction-sigil\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.id)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Vendors/data"
            && e.field === "Initial faction Sigil purchase and initiation" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && /^(?:items:\/Lotus\/Upgrades\/Skins\/Scarves\/Syndicate[A-Z]+Scarf|items:\/Lotus\/Types\/Items\/Emotes\/Syndicate\/[A-Z]+(?:Combat|Engineering|Gunnery|Piloting|Survivability)Emote)$/.test(route.rewardItemId)
        && /^data:vendor\/syndicate\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && ["Warframe Wiki: Syandana", "Warframe Wiki: Emote"].includes(e.dataset)
            && e.field === "Faction cosmetic purchase rank and Standing" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && route.rewardItemId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigil")
        && /^data:vendor\/syndicate\/(steel-meridian|arbiters-of-hexis|cephalon-suda|the-perrin-sequence|red-veil|new-loka)$/.test(route.sourceId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Syndicate"
            && e.field === "Faction Sigil purchase rank and Standing" && e.confidence === "verified")) return "permanent";
    if (route.sourceId === "data:vendor/sanctum/loid" && route.context.variant === "Research Dante"
        && route.context.availabilityWindow === "One-time access unlock") return "unknown";
    if (route.availability === "available" && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
        && ((route.sourceKind === "enemy" && route.id?.startsWith("route:research-dante/capillaries/")
            && ["data:activity/armatus/demolisher-bonewidow", "data:activity/armatus/demolisher-voidrig"].includes(route.sourceId)
            && e.dataset === "Warframe Wiki: Vessel Capillaries")
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/sanctum/loid"
                && route.context.variant === "Research Dante" && e.dataset === "Warframe Wiki: Research Dante")))) return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:node/deimos/armatus" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.field === "Armatus reward and rotation" && e.confidence === "verified"))
        return "permanent";
    // Opening an owned relic is separate from acquiring the relic itself.
    if (route.sourceKind === "relic" && route.availability === "available" && route.context.baseRelicId
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Void Relics" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "enemy" && route.id?.startsWith("route:regional-enemy-resource/")
        && route.availability === "available" && route.context.enemyId === route.sourceId
        && route.evidence.some(e => e.source === "official" && (e.field === "Enemy Region Resource roll" || (route.sourceId === "data:resourcebyavatar/tusk-hellion"
            && e.field === "Enemy Region Resource roll (identical published rows consolidated)")) && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.field === "Regional enemy list" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "enemy" && route.id?.startsWith("route:regional-boss-resource/")
        && route.availability === "available" && route.context.nodeId
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.field === "Assassination location and resource table" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceId === "data:activity/requiem/eterna-inbox") return "unknown";
    if (["data:transient/kuva-flood", "data:transient/kuva-siphon"].includes(route.sourceId)
        && route.rewardItemId === "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA"
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Requiem Eterna")) return "rotational";
    if (route.rewardItemId === "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA"
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Requiem Eterna")
        && ["data:activity/requiem/thralls", "data:activity/requiem/hounds", "data:market/platinum", "data:relic/requiem/eterna"].includes(route.sourceId)) return "permanent";
    if (route.sourceKind === "relic" && /^data:relic\/requiem\/(i|ii|iii|iv)$/i.test(route.sourceId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 42")) return "permanent";
    if (route.sourceKind === "other" && route.sourceId === "data:additionalitembyavatar/entrati-netracell-coffer"
        && route.id === "route:netracell-lanthorn/coffer" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.field === "Netracell coffer guaranteed Lanthorn"
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/fortuna/nightcap"
        && route.availability === "available"
        && ((route.evidence.some(e => e.source === "warframe-wiki"
            && e.dataset === "Warframe Wiki: Vendor identity crosswalk" && e.field === "Vendor reward identity and offer"
            && e.confidence === "verified"))
            || (route.prerequisites.some(p => p.id === "quest_the_new_war")
                && route.evidence.some(e => e.source === "warframe-wiki"
                    && e.dataset === "Warframe Wiki: Nightcap" && e.confidence === "verified")))) return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/syndicate/kahls-garrison"
        && route.availability === "available"
        && route.prerequisites.some(p => p.id === "quest_veilbreaker")
        && route.prerequisites.some(p => p.kind === "syndicate-rank")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Veilbreaker Garrison offerings" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Chipper" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/hollvania/the-hex"
        && route.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/TC2024AK47Blueprint"
        && route.availability === "available"
        && route.prerequisites.some(p => p.id === "quest_the_hex")
        && route.prerequisites.some(p => p.id === "syndicate_hex_rank4")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: AX-52" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "enemy" && route.availability === "available"
        && ["data:enemymod/scathing-whisper", "data:enemymod/mocking-whisper", "data:additionalitembyavatar/the-fragmented-suzerain"].includes(route.sourceId)
        && /^mods:\/Lotus\/Upgrades\/CosmeticEnhancers\/Offensive\/(?:MeleeDamageForActiveShields|ArmorOnMeleeKill|CorrosiveMeleePerAbilityCast|MeleeProcsSpread|HeavyCritOnRegularMelee|PullEnemiesOnMeleeKill)$/.test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_whispers_in_the_walls")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Digital Extremes published drop tables" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 35: Whispers in the Walls" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/deimos/grandmother"
        && route.availability === "available" && route.evidence.some(e => e.dataset === "Warplan: Grandmother fixed offers"
            && ["Token ornament exchange and cost", "Fixed scene exchange and cost", "Seriglass shard exchange and cost"].includes(e.field ?? ""))) return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/deimos/grandmother"
        && route.availability === "available" && route.context.rotation === "Daily"
        && route.evidence.some(e => e.dataset === "Warplan: Grandmother fixed offers"
            && e.field === "Daily glyph exchange and token cost")) return "rotational";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/deimos/grandmother"
        && route.availability === "available" && route.context.rotation === "Daily"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Grandmother decorations"
            && e.field === "Daily rotation and randomized Entrati Token prices" && e.confidence === "verified")) return "rotational";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/iron-wake/palladino"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Palladino")) return "permanent";
    if (route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/SteelEssence"
        && route.availability === "available" && route.evidence.some(e => e.source === "official" || e.source === "warframe-wiki")
        && (route.sourceId.startsWith("data:activity/steel-path/") || route.sourceId === "data:node/duviri/endless-tier-9"
            || route.sourceId === "data:transient/the-descendia-steel-essence-rewards-steel-path"
            || route.sourceKind === "enemy")) {
        // One-time and weekly rewards need a claim-state check before recommendation.
        if (["data:activity/steel-path/planet-completion", "data:transient/the-descendia-steel-essence-rewards-steel-path"].includes(route.sourceId)) return "unknown";
        if (route.sourceId === "data:activity/steel-path/incursions") return "rotational";
        return "permanent";
    }
    if (route.sourceKind === "enemy" && route.availability === "available"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Mantis")
        && /^items:\/Lotus\/Types\/Recipes\/LandingCraftRecipes\/Mantys\/Mantys(?:StarChart|PowerCore|Exoskeleton)Blueprint$/.test(route.rewardItemId)) return "permanent";
    if (route.sourceKind === "event") return "event-limited";
    if (route.sourceKind === "other" && route.availability === "available"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Fishing" && e.confidence === "verified")) {
        const windows: Record<string, readonly string[]> = {
            "data:fishing/fortuna/processing": [], "data:fishing/deimos/processing": [], "data:fishing/cetus/processing": [],
            "data:fishing/cetus/charc-eel": [], "data:fishing/fortuna/caves": [],
            "data:fishing/deimos/caves": ["Fass", "Vome"], "data:fishing/deimos/surface": ["Fass", "Vome"],
            "data:fishing/fortuna/warm-ponds": ["Warm weather"], "data:fishing/fortuna/warm-lakes": ["Warm weather"],
            "data:fishing/fortuna/cold-ponds": ["Cold weather"], "data:fishing/fortuna/cold-lakes": ["Cold weather"],
        };
        const allowed = windows[route.sourceId];
        if (!allowed) return "unknown";
        const window = route.context.availabilityWindow;
        if (window && allowed.includes(window)) return "rotational";
        if ((!window && (!allowed.length || route.sourceId === "data:fishing/deimos/caves"))
            || (window === "Fass or Vome" && route.sourceId === "data:fishing/deimos/caves")) return "permanent";
        return "unknown";
    }
    if (route.sourceKind === "other" && ["data:zariman/melica-cache", "data:zariman/quinn-bounties"].includes(route.sourceId)
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Voidplume Quill")) return "permanent";
    if (route.evidence.some((e) => e.source === "warframe-wiki")
        && ["data:tokens/deimos/grandmother", "data:tokens/deimos/mother", "data:activity/kuva-survival"].includes(route.sourceId)) return "permanent";
    if (route.sourceKind === "mission" && route.id?.startsWith("route:narmer-bounty/")
        && route.availability === "available"
        && ["data:bounty/cetus/level-50-70-cetus-bounty", "data:bounty/solaris/level-50-70-orb-vallis-bounty"].includes(route.sourceId)
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Bounty" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "enemy" && route.sourceId === "data:resourcebyavatar/sandstorm-commander"
        && route.rewardItemId === "items:/Lotus/Types/Gameplay/TauHighMoon/Pickups/HMSyndicateMedallionA"
        && route.availability === "available" && route.prerequisites.some(p => p.id === "quest_tau")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 45: Tau" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:node/perita/garnet"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 45: Tau")) return "permanent";
    if (route.sourceKind === "mission" && route.sourceId.startsWith("data:bounty/tau/")
        && route.evidence.some((e) => e.source === "official" && e.dataset === "Warframe Update 45")) return "permanent";
    if (route.sourceKind === "nightwave" && route.sourceId === "data:nightwave/cred-offerings"
        && /^items:\/Lotus\/Types\/Recipes\/LandingCraftRecipes\/NightwaveShip\/NoraShip(?:Avionics|Engines|Fuselage)?Blueprint$/.test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 43.5")) return "permanent";
    if (route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Forma" && route.availability === "available"
        && ((route.sourceId === "data:vendor/baro-ki-teer/void-surplus" && route.evidence.some(e => e.dataset === "Warframe Update 39: Void Surplus"))
            || (route.sourceId === "data:sortie" && route.evidence.some(e => e.dataset === "Warframe Wiki: Sortie"))
            || (route.sourceId === "data:transient/the-icebind-frozen-chests" && route.evidence.some(e => e.dataset === "Warframe Wiki: The_Icebind"))
            || (route.sourceId === "data:activity/archon-hunt" && route.evidence.some(e => e.dataset === "Warframe Wiki: Archon_Hunt"))))
        return "rotational";
    if (route.sourceKind === "other" && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Forma"
        && ["data:resourcebyavatar/rare-orokin-storage-container", "data:resourcebyavatar/reinforced-orokin-storage-container",
            "data:resourcebyavatar/molted-cask", "data:resourcebyavatar/ancient-molted-cask",
            "data:resourcebyavatar/rare-orokin-storage-container-lua-music-puzzle"].includes(route.sourceId)
        && route.availability === "available" && route.evidence.some(e => e.dataset === "Warframe Wiki: Forma Containers"
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "enemy" && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Alertium"
        && ["data:resourcebyavatar/zealoid-prelate", "data:resourcebyavatar/wolf-of-saturn-six"].includes(route.sourceId)
        && route.availability === "available" && route.evidence.some(e => e.source === "official" && e.dataset === "Official Nitain resource drops"))
        return "permanent";
    if (route.sourceKind === "nightwave" && route.sourceId === "data:nightwave/cred-offerings"
        && route.rewardItemId === "items:/Lotus/Types/Restoratives/Consumable/AssassinBaitD"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 43.5")) return "permanent";
    if (route.sourceKind === "nightwave" && route.sourceId === "data:nightwave/cred-offerings"
        && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Alertium"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Nitain Extract"
            && e.confidence === "verified")) return "permanent";
    // The generic Nightwave source contains both permanent and rotating offerings.
    // A source-wide rotation label would incorrectly hide the permanent ones.
    if (route.sourceKind === "nightwave") {
        return hasVerifiedPrimary(route) ? "rotational" : "unknown";
    }
    if (route.sourceKind === "other" && route.sourceId.startsWith("data:extractor/")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Extractor")) return "permanent";
    if (["items:/Lotus/Types/Items/MiscItems/FormaAura", "items:/Lotus/Types/Recipes/Components/FormaAuraBlueprint"].includes(route.rewardItemId)
        && route.availability === "available") {
        if (route.evidence.some(e => e.dataset === "Official Omni Forma rewards" && e.confidence === "verified")
            && (route.sourceId === "data:transient/arbitrations" || route.sourceId.startsWith("data:transient/temporal-archimedea-")
                || route.sourceId === "data:transient/the-descendia-rare-rewards-steel-path"
                || route.sourceId === "data:transient/the-icebind-crested-frozen-chests"
                || route.sourceId === "data:vendor/baro-ki-teer/void-surplus")) return "rotational";
        if (route.id?.startsWith("route:omni-forma/") && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified")
            && ["data:activity/1999-calendar", "data:activity/clan-weekly-initiatives"].includes(route.sourceId)) return "rotational";
    }
    // These offers have documented schedules, but their selection weights are unpublished.
    if (route.id?.startsWith("route:forma-progression/") && route.availability === "available" && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified")) {
        if (route.sourceId === "data:vendor/steel-path/teshin" && route.evidence.some(e => e.dataset === "Warframe Wiki: Steel_Essence")
            || route.sourceId === "data:vendor/duviri/acrithis" && route.evidence.some(e => e.dataset === "Warframe Wiki: Acrithis")
            || route.sourceId === "data:activity/1999-calendar" && route.evidence.some(e => e.dataset === "Warframe Wiki: 1999_Calendar")
            || route.sourceId === "data:system/daily-tribute" && route.context.rotation === "Evergreen choices A"
                && route.evidence.some(e => e.dataset === "Warframe Wiki: Daily_Tribute")) return "rotational";
        if (route.sourceId === "data:system/daily-tribute" && route.context.availabilityWindow === "Non-milestone login"
            && route.evidence.some(e => e.dataset === "Warframe Wiki: Daily_Tribute")) return "permanent";
    }
    // A quest completion inbox can already have been claimed.
    if (route.sourceId === "data:quest/the-hex" && route.evidence.some(e => e.dataset === "Warframe Update 38: The Hex")) return "unknown";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum" && route.availability === "available"
        && (route.id?.startsWith("route:syandana-expanded/") || route.id?.startsWith("route:syandana-suparna/")) && route.evidence.some(e => e.source === "warframe-wiki"
            && e.dataset === "Warframe Wiki: Expanded Syandana Market" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum" && route.availability === "available"
        && route.id?.startsWith("route:seasonal-syandana/")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Seasonal Syandanas" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum" && route.availability === "available"
        && route.id?.startsWith("route:syandana-market/") && route.evidence.some(e => e.source === "warframe-wiki"
            && e.dataset === "Warframe Wiki: Syandana Market" && ["Individual Market price and availability",
                "Individual Market availability; listed price superseded"].includes(e.field ?? "")
            && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "market" && ["data:market/platinum", "data:market/credits"].includes(route.sourceId)
        && route.availability === "available" && route.evidence.some(e => e.confidence === "verified"
            && ((e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Market revision")
                || (e.source === "official" && e.dataset === "Warframe official: Market availability")))) return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum"
        && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/FormaAura"
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Omni Forma Market" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum" && route.availability === "available"
        && route.evidence.some(e => e.source === "wfcd" && e.dataset === "WFCD: Market item prices" && e.confidence === "verified")
        && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:platinum") return "permanent";
    if (route.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/MacheteBlueprint" && route.availability === "available"
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Machete" && e.confidence === "verified")
        && ["data:system/daily-tribute", "data:vendor/simaris"].includes(route.sourceId)) return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum"
        && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Forma"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Forma Market" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Salvage Market")) return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Resource Market Purchases" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "other" && route.sourceId.startsWith("data:junction/task/")
        && route.context.availabilityWindow === "One-time Junction task"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Update 39 Junction tasks" && e.confidence === "verified")) return "unknown";
    if (route.sourceKind === "other" && route.sourceId === "data:junction/phobos/refine-relic"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Update 39 Junction tasks" && e.confidence === "verified")) return "unknown";
    if (route.sourceKind === "market" && route.sourceId === "data:market/credits" && route.availability === "available"
        && route.evidence.some(e => e.source === "public-export" && e.dataset === "Warframe Public Export: ExportRecipes" && e.confidence === "verified")
        && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:credits") return "permanent";
    if (route.sourceKind === "market" && route.sourceId === "data:market/credits"
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Market blueprints")) return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/uranus-proxima/hunhow"
        && route.availability === "available"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Hunhow"))
        return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/tau/catulast/aya"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 45: Tau")) return "permanent";
    if (route.sourceKind === "vendor" && route.evidence.some((e) => e.source === "warframe-wiki"
        && ((route.sourceId === "data:vendor/fortuna/smokefinger" && e.dataset === "Warframe Wiki: Smokefinger")
            || (route.sourceId === "data:vendor/deimos/otak" && e.dataset === "Warframe Wiki: Otak")
            || (route.sourceId === "data:vendor/syndicate/the-holdfasts" && e.dataset === "Warframe Wiki: Cavalero")))) return "permanent";
    if (route.sourceKind === "quest" && route.sourceId === "data:quest/jade-shadows" && route.availability === "available"
        && route.evidence.some(e => e.source === "official" && e.field === "Jade Shadows first completion reward and access")) return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/earth/ordis/vestigial-motes"
        && route.availability === "available" && route.evidence.some(e => e.source === "official"
            && e.dataset === "Warframe Update 36: Jade Shadows" && e.confidence === "verified")
        && route.costs.length === 1 && route.costs[0]?.currencyId === "items:/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionResourceItem"
        && [150, 300, 450].includes(route.costs[0]?.amount ?? 0)) return "permanent";
    if (route.sourceKind === "mission" && route.sourceId.startsWith("data:transient/void-storm-")
        && route.availability === "available" && route.context.availabilityWindow
        && route.evidence.some(e => e.source === "official" && e.field === "Void Storm Radiant relic reward and chance")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Empyrean")) return "rotational";
    if (route.sourceKind === "invasion") return "rotational";
    if (route.sourceKind === "circuit" && route.sourceId === "data:duviri/circuit/steel-path"
        && route.context.difficulty === "Steel Path"
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: The Circuit" && e.confidence === "verified")) return "rotational";
    if (route.sourceKind === "circuit" && route.context.rotation && route.context.difficulty === "Steel Path"
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "The Circuit")) return "rotational";
    if (route.sourceKind === "other" && [
        "data:fishing/cetus/processing",
        "data:activity/cetus/conservation",
        "data:activity/fortuna/conservation",
        "data:activity/deimos/conservation",
        "data:openworld/duviri",
        "data:railjack/armaments",
    ].includes(route.sourceId)
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && [
        "data:vendor/syndicate/the-hex",
        "data:vendor/hollvania/flare",
        "data:vendor/cetus/hai-luk",
        "data:vendor/cetus/teasonai",
        "data:vendor/fortuna/business",
    ].includes(route.sourceId)
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "other" && /^data:syndicate\/[a-z-]+-medallions$/.test(route.sourceId)
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Syndicate Medallions" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "vendor" && route.context.rotation
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Incarnon")) return "rotational";
    if (route.sourceId === "data:vendor/relay/ergo-glast" && route.sourceKind === "vendor"
        && route.availability === "available" && route.context.rotation === "Ergo Glast four-day rotation"
        && route.costs.length === 1 && route.costs[0]?.currencyId === "items:/Lotus/Types/Items/MiscItems/GranumBucks"
        && route.costs[0]?.amount === 40
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Ergo Glast" && e.confidence === "verified")) return "rotational";
    if (route.sourceId === "data:lich/kuva" && route.sourceKind === "other" && route.availability === "available"
        && route.prerequisites.some(p => p.id === "activity_kuva_lich")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 26: The Old Blood" && e.confidence === "verified")) return "permanent";
    if (route.sourceId === "data:lich/tenet" && route.sourceKind === "other" && route.availability === "available"
        && route.prerequisites.some(p => p.id === "activity_sister_of_parvos")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 30.5: Sisters of Parvos" && e.confidence === "verified")) return "permanent";

    if (route.sourceKind === "mission" && route.context.gameMode === "Skirmish"
        && ["data:node/uranus/scorias-angel", "data:node/uranus/the-kuva-wytch"].includes(route.sourceId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 43: Jade Shadows: Constellations"))
        return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:activity/kahl-garrison/break-narmer" && route.availability === "available"
        && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/KahlCreds"
        && route.prerequisites.some(p => p.id === "quest_veilbreaker")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 32: Veilbreaker" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "quest" && route.sourceId === "data:quest/jade-shadows-constellations" && route.availability === "available"
        && route.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrionBlueprint"
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 43: Jade Shadows: Constellations" && e.confidence === "verified"))
        return "permanent";
    if (route.availability === "available" && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Koumei(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_once_awake") && route.prerequisites.some(p => p.id === "quest_sayas_vigil")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 37: Koumei & the Five Fates" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && route.sourceId === "data:node/earth/sayas-visions")
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/cetus/koumei-shrine"
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Koumei acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.availability === "available" && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Temple(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_the_hex")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 38.5: Techrot Encore" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && route.sourceId === "data:node/hollvania/solstice-square")
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/hollvania/flare"
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Temple acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.availability === "available" && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Uriel(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 41: The Old Peace" && e.confidence === "verified")
        && ((route.sourceKind === "quest" && route.sourceId === "data:quest/the-old-peace" && route.context.availabilityWindow === "First quest completion")
            || (route.sourceKind === "mission" && route.sourceId === "data:transient/the-descendia-roathe"
                && route.prerequisites.some(p => p.id === "quest_the_old_peace"))
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/roathe/la-cathedrale"
                && route.prerequisites.some(p => p.id === "quest_the_old_peace")
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Uriel acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.sourceKind === "mission" && route.context.gameMode === "Conclave") {
        return route.availability === "available" && (route.sourceId === "data:conclave"
            && route.context.tableId === "conclave/match-rewards" || /^data:node\/(saturn|neptune)\//.test(route.sourceId))
            && route.evidence.some(e => e.source === "official" && e.recordKey === "Missions")
            && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Conclave/Rewards")
            && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Support: PvP and Duelling")
            ? "permanent" : "unknown";
    }
    if (route.availability === "available" && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Oraxia(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_the_hex")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 39: Isleweaver" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && route.sourceId.startsWith("data:transient/duviri-murmur-invasion-rewards")
                && route.context.stageLabel === "Open the final chest")
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/duviri/acrithis" && route.context.variant === "Exchange Scuttler Husks"
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Oraxia acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.availability === "available" && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Nokko(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_the_new_war")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 40: The Vallis Undermind" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && route.sourceId.startsWith("data:transient/nokko-") && !!route.context.stageLabel)
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/fortuna/nightcap"
                && route.prerequisites.some(p => p.id === "syndicate_nightcap" && p.minimum === 4)
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Nokko acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.sourceKind === "mission" && route.availability === "available"
        && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Narin(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && ["halako-perimeter", "the-greenway", "everview-arc", "tuvul-commons", "oro-works"].some(n => route.sourceId === "data:node/zariman/" + n)
        && route.prerequisites.some(p => p.id === "quest_angels_of_the_zariman")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 44: Iceblade of Narin" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/zariman/melica" && route.availability === "available"
        && /^items:.*\/Narin(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_angels_of_the_zariman")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 44: Iceblade of Narin" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Narin acquisition" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/deimos/father" && route.availability === "available"
        && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Lavos(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_heart_of_deimos")
        && route.prerequisites.some(p => p.id === (route.rewardItemId.endsWith("/LavosBlueprint") ? "syndicate_entrati_rank2" : "syndicate_entrati_rank3"))
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Orphix Venom Hotfix 29.6.8" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Lavos acquisition" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/duviri/acrithis" && route.availability === "available"
        && route.context.variant === "Kullervo's Archive" && route.prerequisites.some(p => p.id === "quest_the_duviri_paradox")
        && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/PaxDuviricus(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 33.5: The Seven Crimes of Kullervo" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Kullervo acquisition" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "mission" && route.availability === "available" && route.context.stageLabel === "Final stage"
        && route.sourceId.startsWith("data:bounty/zariman/") && route.prerequisites.some(p => p.id === "quest_angels_of_the_zariman")
        && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Gyre(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 31.5: Angels of the Zariman" && e.confidence === "verified"))
        return "permanent";
    if (route.availability === "available" && route.prerequisites.some(p => p.id === "quest_chains_of_harrow")
        && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Follie(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 42: The Shadowgrapher" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && route.context.nodeId === "data:node/venus/vesper-relay" && route.context.rotation === "A")
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/relay/aspirant-zorba"
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Follie acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.availability === "available"
        && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Cyte09(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Update 38: Warframe: 1999" && e.confidence === "verified")
        && ((route.sourceKind === "quest" && route.sourceId === "data:quest/the-hex" && route.context.availabilityWindow === "First quest completion")
            || (route.sourceKind === "mission" && route.sourceId.startsWith("data:bounty/hex/") && route.context.stageLabel === "Final stage"
                && route.prerequisites.some(p => p.id === "quest_the_hex"))
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/hollvania/the-hex"
                && route.prerequisites.some(p => p.kind === "syndicate-rank")
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Cyte-09 acquisition" && e.confidence === "verified"))))
        return "permanent";
    if (route.availability === "available" && route.prerequisites.some(p => p.id === "quest_the_deadlock_protocol")
        && route.prerequisites.some(p => p.id === "quest_whispers_in_the_walls")
        && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Pagemaster(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 35.5: Dante Unbound" && e.confidence === "verified")
        && ((route.sourceKind === "mission" && route.sourceId === "data:node/deimos/armatus" && route.context.rotation === "C")
            || (route.sourceKind === "vendor" && route.sourceId === "data:vendor/sanctum/loid"
                && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Research Dante" && e.confidence === "verified"))))
        return "permanent";
    if (route.sourceKind === "mission" && route.sourceId === "data:node/jupiter/the-ropalolyst"
        && route.availability === "available" && route.context.isEvent === false
        && new RegExp("^items:/Lotus/Types/Recipes/WarframeRecipes/Wisp(?:Chassis|Helmet|Systems)?Blueprint$").test(route.rewardItemId)
        && route.prerequisites.some(p => p.id === "quest_chimera_prologue")
        && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: The Jovian Concord Hotfix 25.0.1" && e.confidence === "verified")
        && route.evidence.some(e => e.source === "wfcd" && e.dataset === "WFCD mission rewards" && e.confidence === "verified"))
        return "permanent";
    if (route.sourceKind === "mission" && route.availability === "available"
        && route.evidence.some((e) => e.source === "official" && e.dataset === "Digital Extremes published drop tables"
            && e.confidence === "verified")
        && (/^(?:data:bounty\/(?:cetus|solaris)\/level-(?:5-15|10-30|20-40|30-50|40-50|40-60|50-60|50-70|100-100)-(?:cetus-bounty|orb-vallis-bounty)|data:bounty\/deimos\/level-(?:5-15|15-25|25-30|30-40|40-60|100-100)-cambion-drift-bounty|data:bounty\/deimos\/level-(?:30-40|40-50|50-60)-(?:isolation-vault|arcana-isolation-vault)|data:bounty\/entratilab\/level-(?:55-60|65-70|75-80|95-100|115-120)-entrati-lab-bounty|data:bounty\/hex\/level-(?:55-60|65-70|75-80|85-90|95-100|105-110|115-120)-wf1999-bounty|data:bounty\/zariman\/level-(?:50-55|60-65|70-75|90-95|110-115)-zariman-bounty)$/.test(route.sourceId)
            || ["data:transient/nightmare-mode-rewards", "data:transient/duviri-static-undercroft-portal", "data:transient/duviri-static-undercroft-portal-steel-path"].includes(route.sourceId)))
        return "permanent";
    if (route.sourceKind === "mission" && route.context.nodeId && route.context.isEvent === false
        && route.evidence.some((e) => e.source === "official" && e.recordKey === "Missions")) return "permanent";

    if (route.sourceKind === "mission" && route.context.nodeId && route.context.isEvent === false
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Region Resource")) return "permanent";
    if (route.sourceKind === "vendor" && route.availability === "available"
        && STABLE_EXPORT_SYNDICATE_SOURCES.has(route.sourceId)
        && route.evidence.some((e) => e.source === "public-export"
            && e.dataset === "Warframe Public Export: ExportSyndicates.json" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "clan" && route.availability === "available"
        && route.prerequisites.some((p) => p.id === "system_clan_dojo_access")
        && route.evidence.some((e) => e.source === "public-export"
            && e.dataset === "Warframe Public Export: ExportRecipes.json" && e.confidence === "verified")) return "permanent";
    if (route.sourceKind === "other" && route.sourceId === "data:sentinel/inherent"
        && route.availability === "available" && route.inputDisposition === "known" && route.inputs.length === 1
        && route.evidence.some((e) => e.source === "public-export"
            && e.dataset === "Warframe Public Export: ExportSentinels.json" && e.confidence === "verified")) return "permanent";
    return classifyWave2Family(route) ?? "unknown";
}
