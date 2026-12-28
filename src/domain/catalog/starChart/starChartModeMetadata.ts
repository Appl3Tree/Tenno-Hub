import type { PrereqCondition } from "../../../catalog/prereqs/prereqRegistry";
import { PR, type PrereqId } from "../../ids/prereqIds";
import { SY, type SyndicateId } from "../../ids/syndicateIds";
import { canRevealSpoilerRegion, isSpoilerPrereqConcealed } from "../../logic/spoilerRegionAccess";
import { PERITA_GARNET_PRECEDING_NODES } from "./peritaAccess";
import { DROP_TABLE_EVIDENCE, patchEvidence, wikiEvidence, type StarChartEvidence } from "./starChartEvidence";

export type StarChartActivityCategory = "landscape" | "bounty" | "mission" | "weekly" | "rotation" | "event" | "vendor" | "pvp";
export type StarChartActivityRealm = "origin" | "proxima" | "duviri" | "tau";

export interface StarChartActivityAccess {
    readonly label: string;
    readonly kind?: "mission-preview" | "vendor" | "join" | "host" | "steel-path";
    readonly prereqIds?: readonly PrereqId[];
    readonly conditions?: readonly PrereqCondition[];
    /** A loadout, inventory or instance condition not reliably supplied by the account or World State. */
    readonly note?: string;
}

export interface StarChartActivity {
    readonly id: `activity:${string}`;
    readonly title: string;
    readonly category: StarChartActivityCategory;
    readonly realm: StarChartActivityRealm;
    readonly spoilerPrereqId?: PrereqId;
    /** Only the registered dedicated mission node, never a rotating target or a vendor. */
    readonly nodeId?: string;
    /** Chart regions that host this activity; empty for a cross-chart console entry. */
    readonly hostPlanetIds: readonly string[];
    readonly hostNodeIds?: readonly string[];
    /** Exact catalog source IDs, not reward names, odds or a snapshot of stock. */
    readonly sourceIds: readonly string[];
    /** Alternatives between rows; requirements within a row apply together. */
    readonly access: readonly StarChartActivityAccess[];
    readonly gameplay: string;
    readonly rewards: string;
    readonly checkInGame: string;
    readonly evidence: readonly StarChartEvidence[];
    readonly syndicateIds?: readonly SyndicateId[];
}

const RELAY_PLANETS = ["hub:relay_larunda", "hub:relay_strata", "hub:relay_kronia", "hub:relay_orcus"];
const RELAY_NODES = ["node:hub/mercury/larunda-relay", "node:hub/earth/strata-relay", "node:hub/saturn/kronia-relay", "node:hub/pluto/orcus-relay"];
const CETUS = "node:hub/earth/cetus";
const PLAINS = "node:mr/earth/plains-of-eidolon";
const FORTUNA = "node:hub/venus/fortuna";
const VALLIS = "node:mr/venus/orb-vallis";
const NECRALISK = "node:hub/deimos/necralisk";
const DRIFT = "node:mr/deimos/cambion-drift";
const CHRYSALITH = "node:hub/zariman/chrysalith";
const YUVAN_PEAK = "node:hub/earth/yuvan-peak";
const DORMIZONE = "node:hub/zariman/dormizone";
const SANCTUM = "node:hub/deimos/sanctum-anatomica";
const MALL = "node:hub/hollvania/central-mall";
const CATHEDRALE = "node:hub/dark-refractory-deimos/la-cathedrale";
const OASIS = "node:hub/perita/world-seeder-oasis";
const LASTBLOOM = "node:hub/fornax/lastbloom-lounge";
const MANIFOLD = "node:hub/fornax/manifold-90-bf";
const RUSTGARDEN = "node:hub/fornax/elder-rustgarden";
const PONTIS = "node:hub/uranus-proxima/pontis-tower";
const PROXIMA_REGIONS = ["region:earth_proxima", "region:venus_proxima", "region:saturn_proxima", "region:neptune_proxima", "region:pluto_proxima", "region:veil_proxima"];

const NEW_STRANGE_ACCESS: StarChartActivityAccess = { label: "Simaris at a relay, or Navigation → Syndicate tab", prereqIds: [PR.NEW_STRANGE] };
const CETUS_HOSTS = { hostPlanetIds: ["planet:earth", "hub:cetus"], hostNodeIds: [CETUS, PLAINS] };
const VALLIS_HOSTS = { hostPlanetIds: ["planet:venus", "hub:fortuna"], hostNodeIds: [FORTUNA, VALLIS] };
const DRIFT_HOSTS = { hostPlanetIds: ["planet:deimos", "hub:necralisk"], hostNodeIds: [NECRALISK, DRIFT] };
const ZARIMAN_HOSTS = { hostPlanetIds: ["region:zariman", "hub:chrysalith"], hostNodeIds: [CHRYSALITH], spoilerPrereqId: PR.ANGELS_ZARIMAN };
const LAB_HOSTS = { hostPlanetIds: ["planet:deimos", "hub:sanctum_anatomica"], hostNodeIds: [SANCTUM], spoilerPrereqId: PR.WHISPERS_WALL };
const HOLLVANIA_HOSTS = { hostPlanetIds: ["region:hollvania"], hostNodeIds: [MALL], spoilerPrereqId: PR.THE_HEX };
const REFRACTORY_HOSTS = { hostPlanetIds: ["region:dark_refractory_deimos"], hostNodeIds: [CATHEDRALE, SANCTUM], spoilerPrereqId: PR.THE_OLD_PEACE };
const DUVIRI_HOSTS = { realm: "duviri", hostPlanetIds: ["region:duviri"], hostNodeIds: [DORMIZONE] } as const;
const FORNAX_HOSTS = { realm: "tau", hostPlanetIds: ["region:tau_fornax"] } as const;
const PERITA_HOSTS = { realm: "tau", hostPlanetIds: ["region:tau_perita"], hostNodeIds: [OASIS] } as const;

const SO_EVIDENCE = [wikiEvidence("Sanctuary_Onslaught"), patchEvidence("42-0-0"), DROP_TABLE_EVIDENCE];
const ICEBIND = patchEvidence("44-1-0");
const SHADOWGRAPHER = patchEvidence("42-0-0");
const OLD_PEACE = patchEvidence("41-0-0");
const TAU = patchEvidence("45-0-0");
const DUVIRI = wikiEvidence("Duviri");
const EMPYREAN = wikiEvidence("Empyrean");
const ONSLAUGHT_ROTATIONS = "A reward every two completed zones: A at zones 2 and 4, B at 6, C at 8, then repeat.";
const RANK_30_FRAME = "Equip a Rank 30 Warframe, or at Mastery Rank 30 or higher equip a Warframe that has had at least one Forma applied to it. Weapon rank does not substitute for Warframe rank.";
const BOUNTY_TIERS = ["55-60", "65-70", "75-80", "85-90"] as const;
const fornaxBountySources = (site: "casino" | "docks" | "junkyard") =>
    BOUNTY_TIERS.map(tier => `data:bounty/fornax/level-${tier}-tau-fornax-${site}-bounty`);
const peritaAccess = (preceding?: string): StarChartActivityAccess => ({
    label: "Tau Navigation or the World-Seeder Oasis Navigation console",
    prereqIds: [PR.TAU_QUEST],
    ...(preceding ? { conditions: [{ type: "node_complete", nodeId: preceding, label: preceding.slice(preceding.lastIndexOf("/") + 1).replace(/^./, letter => letter.toUpperCase()) }] } : {}),
});
const DARK_REFACTORY_ACCESS: readonly StarChartActivityAccess[] = [
    { label: "Full access from Navigation", prereqIds: [PR.THE_OLD_PEACE] },
    { label: "Mission Preview via Update Highlights (when offered)", kind: "mission-preview", prereqIds: [PR.THE_TEACHER],
        note: "In the documented preview, below MR10 you could play solo or with an invited squad, but not publicly matchmake. Preview does not unlock the quest, La Cathédrale, its vendors or KIM." },
];
const DUVIRI_LAUNCH: readonly StarChartActivityAccess[] = [
    { label: "Duviri Navigation", prereqIds: [PR.DUVIRI_PARADOX] },
    { label: "Dormizone door", prereqIds: [PR.DUVIRI_PARADOX, PR.ANGELS_ZARIMAN] },
    { label: "Steel Path Duviri", kind: "steel-path", prereqIds: [PR.ACTIVITY_DUVIRI_STEEL_PATH] },
];
const SEARCH_PULSES = "Five Search Pulses are shared with Netracells and the other Archimedea; opening this track for the week spends two. Unlocking Elite requires reaching the Normal research threshold, not repeating the unlock purchase.";

export const STAR_CHART_ACTIVITIES: readonly StarChartActivity[] = [
    {
        id: "activity:sanctuary-onslaught", title: "Sanctuary Onslaught", category: "mission", realm: "origin",
        nodeId: "node:mr/sanctuary/sanctuary-onslaught", hostPlanetIds: ["region:sanctuary", ...RELAY_PLANETS], hostNodeIds: RELAY_NODES,
        sourceIds: ["data:node/sanctuary/sanctuary-onslaught"], access: [NEW_STRANGE_ACCESS],
        gameplay: "Maintain efficiency by defeating enemies in 2½-minute zones and step through the next conduit to continue. Normal Onslaught has no Rank 30 gear gate.",
        rewards: `${ONSLAUGHT_ROTATIONS} Khora components, relics and Endo; Khora's main blueprint is in the Market, not the current reward pool.`,
        checkInGame: "Talk to Cephalon Simaris in his relay Sanctuary or open the Syndicate tab of Navigation.", evidence: SO_EVIDENCE,
    },
    {
        id: "activity:elite-sanctuary-onslaught", title: "Elite Sanctuary Onslaught", category: "mission", realm: "origin",
        nodeId: "node:mr/sanctuary/elite-sanctuary-onslaught", hostPlanetIds: ["region:sanctuary", ...RELAY_PLANETS], hostNodeIds: RELAY_NODES,
        sourceIds: ["data:node/sanctuary/elite-sanctuary-onslaught"],
        access: [{ ...NEW_STRANGE_ACCESS, prereqIds: [PR.NEW_STRANGE, PR.SYSTEM_RANK30_WARFRAME], note: RANK_30_FRAME }],
        gameplay: "Efficiency and conduits work as in Normal, but zones follow a weekly preset and repeated casts can temporarily disable an ability slot.",
        rewards: `${ONSLAUGHT_ROTATIONS} Radiant relics and Braton Vandal/Lato Vandal parts and blueprints.`,
        checkInGame: "Select Elite on the Simaris or Navigation launcher to check the equipped Warframe's eligibility.", evidence: SO_EVIDENCE,
    },
    {
        id: "activity:plains-of-eidolon", title: "Plains of Eidolon Free Roam", category: "landscape", realm: "origin", ...CETUS_HOSTS, nodeId: PLAINS,
        sourceIds: ["data:node/earth/cetus", "data:openworld/cetus/mining", "data:activity/cetus/conservation", "data:fishing/cetus/processing"],
        access: [{ label: "Earth Navigation or the Cetus gate", prereqIds: [PR.HUB_CETUS] }],
        gameplay: "Explore, mine, fish and conserve wildlife. The current Plains clock also governs the forest's day/night cycle; the gathering pools are separate.",
        rewards: "Landscape materials and wildlife tags; process fish with Hai-Luk, or turn in eligible catches and captures for Standing.",
        checkInGame: "Hover the Plains node or check the Cetus/Plains map clock before targeting time-specific spawns.", evidence: [wikiEvidence("Plains_of_Eidolon")],
    },
    {
        id: "activity:cetus-bounties", title: "Cetus Bounties", category: "bounty", realm: "origin", ...CETUS_HOSTS, syndicateIds: [SY.OSTRON],
        sourceIds: ["data:bounty/cetus/level-5-15-cetus-bounty", "data:bounty/cetus/level-10-30-cetus-bounty", "data:bounty/cetus/level-20-40-cetus-bounty", "data:bounty/cetus/level-30-50-cetus-bounty", "data:bounty/cetus/level-40-60-cetus-bounty", "data:bounty/cetus/level-50-70-cetus-bounty", "data:bounty/cetus/level-100-100-cetus-bounty"],
        access: [{ label: "Konzu in Cetus or a Plains bounty contact", prereqIds: [PR.HUB_CETUS] }],
        gameplay: "Choose a tier and finish its field objectives. Completing the bonus objective on every stage earns an additional final-stage roll.",
        rewards: "Ostron Standing and tier-specific stage rewards, including relics, resources, mods and blueprints.",
        checkInGame: "Open Konzu's bounty board to see this cycle's jobs, bonuses and reward pools.", evidence: [wikiEvidence("Bounty"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:eidolon-hunts", title: "Plains Night / Eidolon Hunts", category: "rotation", realm: "origin", ...CETUS_HOSTS, syndicateIds: [SY.THE_QUILLS],
        sourceIds: ["data:eidolon/hunts", "data:eidolon/tridolon", "data:openworld/cetus/vasca"],
        access: [{ label: "Plains at night", prereqIds: [PR.HUB_CETUS], note: "Use a Void-capable Operator/Amp for Eidolon shields. A hunt bounty is optional if you enter at night." }],
        gameplay: "Lure-assisted captures set up the Teralyst → Gantulyst → Hydrolyst chain. Offer the captured Eidolon's shard at the lake shrine to summon the next. Night also changes fish, wildlife and enemy spawns.",
        rewards: "Eidolon Shards, Sentient Cores and Arcanes. Captures and kills do not use identical reward pools.",
        checkInGame: "Check the Plains clock and speak to Konzu at night for the posted hunts.", evidence: [wikiEvidence("Eidolon_Teralyst"), wikiEvidence("Plains_of_Eidolon")],
    },
    {
        id: "activity:ghoul-purge", title: "Ghoul Purge", category: "event", realm: "origin", ...CETUS_HOSTS,
        sourceIds: ["data:bounty/cetus/level-15-25-ghoul-bounty", "data:bounty/cetus/level-40-50-ghoul-bounty"],
        access: [{ label: "Konzu during the Ghoul Purge event", prereqIds: [PR.HUB_CETUS] }],
        gameplay: "Fight Ghoul packs in event-specific Plains bounty objectives. This is not the Galleon of Ghouls mission.",
        rewards: "Ghoul bounty tables carry Hunter mods and weapon blueprints; enemy drops are a separate source.",
        checkInGame: "Look for Ghoul Purge in Navigation and confirm the Ghoul tiers on Konzu's bounty board.", evidence: [wikiEvidence("Ghoul_Purge"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:ghoul-weapon-drops", title: "Ghoul Weapon Drops", category: "mission", realm: "origin",
        hostPlanetIds: ["planet:earth", "planet:mars", "hub:cetus"], hostNodeIds: [CETUS, PLAINS, "node:mr/mars/olympus"],
        sourceIds: ["data:enemydrop/ghoul-auger", "data:enemydrop/ghoul-devourer", "data:enemydrop/ghoul-expired", "data:enemydrop/ghoul-rictus"],
        access: [{ label: "Olympus Disruption on Mars", prereqIds: [PR.JUNCTION_EARTH_MARS] }, { label: "Plains of Eidolon during Ghoul Purge", prereqIds: [PR.HUB_CETUS] }],
        gameplay: "Hunt the named Ghouls. Olympus is a permanent route; the Plains event and its bounty-stage tables are separate.",
        rewards: "Tak & Lug and Tonkkatt blueprints and parts from enemy-specific rolls, not a revived Galleon of Ghouls table.",
        checkInGame: "Select Olympus on Mars, or verify Ghoul Purge is active before taking a Plains bounty.", evidence: [patchEvidence("38-6-0"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:plague-star", title: "Operation: Plague Star", category: "event", realm: "origin", ...CETUS_HOSTS, syndicateIds: [SY.OPERATIONAL_SUPPLY],
        sourceIds: ["data:events/plague-star", "data:vendor/cetus/nakak/operational-supply"],
        access: [{ label: "Konzu's event bounty", prereqIds: [PR.HUB_CETUS], note: "Available only while DE runs the Operation." }],
        gameplay: "Recover and mix the toxin, escort it to the boil and defeat the resistance. Higher event difficulties change the encounters and payout.",
        rewards: "Earn Operational Supply Standing for Nakak's event wares; confirm current offers in Cetus.",
        checkInGame: "Confirm the Operation in Navigation and inspect both Konzu's listed bounties and Nakak's event inventory.", evidence: [wikiEvidence("Operation:_Plague_Star")],
    },
    {
        id: "activity:shrine-defense", title: "Shrine Defense", category: "mission", realm: "origin", ...CETUS_HOSTS, nodeId: "node:mr/earth/sayas-visions",
        sourceIds: ["data:activity/cetus/shrine-defense", "data:vendor/cetus/koumei-shrine"],
        access: [{ label: "Saya's Visions from the Cetus shrine or Earth Navigation", prereqIds: [PR.SAYA_VIGIL, PR.ONCE_AWAKE] }],
        gameplay: "Defend the shrine, collect and deliver offerings, then confront the Oni.", rewards: "Fate Pearls and Koumei/Amanata/Higasa rewards; the shrine exchanges Fate Pearls for wares.",
        checkInGame: "Select Saya's Visions or inspect the Koumei shrine in Cetus.", evidence: [patchEvidence("37-0-0"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:orb-vallis", title: "Orb Vallis Free Roam", category: "landscape", realm: "origin", ...VALLIS_HOSTS, nodeId: VALLIS, syndicateIds: [SY.SOLARIS_UNITED, SY.VENTKIDS],
        sourceIds: ["data:openworld/fortuna/mining", "data:activity/fortuna/conservation", "data:fishing/fortuna/processing", "data:container/fortuna/resource-containers"],
        access: [{ label: "Venus Navigation or Fortuna elevator", prereqIds: [PR.HUB_FORTUNA] }],
        gameplay: "Explore the Vallis, mine, fish or conserve wildlife. Temperature changes some fish spawns. K-Drive races are a separate activity in the landscape.",
        rewards: "Vallis resources, tags and fish parts; trade catches with The Business and refine mining resources through Smokefinger's blueprints.",
        checkInGame: "Check the Vallis map and its temperature before targeting fish. Equip a K-Drive and open the map for race markers.", evidence: [wikiEvidence("Orb_Vallis"), wikiEvidence("K-Drive_Race")],
    },
    {
        id: "activity:vallis-bounties", title: "Orb Vallis Bounties", category: "bounty", realm: "origin", ...VALLIS_HOSTS, syndicateIds: [SY.SOLARIS_UNITED],
        sourceIds: ["data:bounty/solaris/level-5-15-orb-vallis-bounty", "data:bounty/solaris/level-10-30-orb-vallis-bounty", "data:bounty/solaris/level-20-40-orb-vallis-bounty", "data:bounty/solaris/level-30-50-orb-vallis-bounty", "data:bounty/solaris/level-40-60-orb-vallis-bounty", "data:bounty/solaris/level-50-70-orb-vallis-bounty", "data:bounty/solaris/level-100-100-orb-vallis-bounty"],
        access: [{ label: "Eudico in Fortuna or a captured Vallis base", prereqIds: [PR.HUB_FORTUNA] }],
        gameplay: "Follow multi-stage jobs around the Vallis and complete bonus goals for an extra final-stage roll.",
        rewards: "Solaris United Standing, Debt-Bonds and tier-specific drops. Heist phases have distinct tables and access rules.",
        checkInGame: "Open Eudico's regular bounty board; check the posted reward pool and its expiry.", evidence: [wikiEvidence("Bounty"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:k-drive-races", title: "K-Drive Races", category: "rotation", realm: "origin", ...VALLIS_HOSTS, syndicateIds: [SY.VENTKIDS],
        sourceIds: ["data:vendor/fortuna/ventkids"],
        access: [{ label: "Race contact in the Orb Vallis", prereqIds: [PR.VOX_SOLARIS], note: "Equip the K-Drive Launcher." }],
        gameplay: "Ride through checkpoints to finish the selected race. The available courses rotate; the race marker is not a persistent chart node.",
        rewards: "Ventkids Standing and K-Drive Affinity; race participation is separate from rank-gated Ventkids purchases.",
        checkInGame: "Mount a K-Drive in the Vallis and open the map for today's race markers.", evidence: [wikiEvidence("K-Drive_Race")],
    },
    {
        id: "activity:narmer-bounties", title: "Narmer Bounties", category: "bounty", realm: "origin", spoilerPrereqId: PR.NEW_WAR,
        hostPlanetIds: ["planet:earth", "planet:venus", "hub:cetus", "hub:fortuna"], hostNodeIds: [CETUS, PLAINS, FORTUNA, VALLIS],
        sourceIds: ["data:bounties/narmer"], access: [{ label: "Konzu by Plains day or Eudico by Plains night", prereqIds: [PR.NEW_WAR] }],
        gameplay: "Run post-quest bounty variants against Narmer forces. The active hub follows the Plains cycle, not the temperature in Orb Vallis.",
        rewards: "Narmer Isoplasts, blueprints and mods; use the active hub's reward preview for today's rotation.",
        checkInGame: "Check the Plains clock, then check the Narmer entry on the appropriate bounty board.", evidence: [wikiEvidence("Narmer_Bounty"), patchEvidence("31-0-0")],
    },
    {
        id: "activity:profit-taker", title: "Profit-Taker Heists", category: "bounty", realm: "origin", ...VALLIS_HOSTS, syndicateIds: [SY.SOLARIS_UNITED, SY.VOX_SOLARIS],
        sourceIds: ["data:bounty/solaris/level-40-60-profittaker-phase-1", "data:bounty/solaris/level-40-60-profittaker-phase-2", "data:bounty/solaris/level-40-60-profittaker-phase-3", "data:bounty/solaris/level-50-60-profittaker-phase-4", "data:heist/profit-taker", "data:heist/profit-taker/first-clear"],
        access: [{ label: "Fortuna Backroom Heist board", prereqIds: [PR.HUB_FORTUNA, PR.SYNDICATE_SOLARIS_RANK5], note: "Clear the phases in order to unlock the finale." }],
        gameplay: "Run four heist phases; for the final Orb fight, match its rotating shield damage type and bring a deployable Archgun for the armor phase.",
        rewards: "Phase-specific drops; the early heist progression supplies the Gravimag/Archgun deployment path, and the Orb yields Toroids and Credits.",
        checkInGame: "Check the phase unlocks and reward preview at the Backroom table.", evidence: [wikiEvidence("Heist"), wikiEvidence("Profit-Taker_Orb"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:exploiter-orb", title: "Exploiter Orb", category: "mission", realm: "origin", ...VALLIS_HOSTS,
        sourceIds: ["data:heist/exploiter-orb", "data:orb-vallis/exploiter-deck-12"],
        access: [
            { label: "Fortuna Backroom Heist board", prereqIds: [PR.HUB_FORTUNA, PR.SYNDICATE_SOLARIS_RANK5], note: "One squad member provides Diluted Thermia to trigger the fight." },
            { label: "Walk into Deck 12 in Orb Vallis", prereqIds: [PR.HUB_FORTUNA], note: "No Old Mate rank needed for this route. One squad member provides Diluted Thermia; the Fractures event need not be active." },
        ],
        gameplay: "Trigger the Orb in Deck 12. Break its vents and use heated canisters to overcome it on the surface.",
        rewards: "Hildryn components, a Lazulite Toroid and Vallis materials.",
        checkInGame: "Check the Backroom board or enter Deck 12 and inspect the Thermia console.", evidence: [wikiEvidence("Exploiter_Orb"), wikiEvidence("Heist")],
    },
    {
        id: "activity:thermia-fractures", title: "Thermia Fractures", category: "event", realm: "origin", ...VALLIS_HOSTS,
        sourceIds: ["data:events/thermia-fractures"],
        access: [{ label: "Enter the Vallis while Thermia Fractures is active", prereqIds: [PR.ACTIVITY_THERMIA_FRACTURES] }],
        gameplay: "Take coolant canisters from Coolant Raknoids and defend them at fractures. Reuse a partially filled canister at further fractures to finish it.",
        rewards: "Diluted Thermia for summoning the Exploiter Orb and event-score milestones.",
        checkInGame: "Use the Navigation event notice or check for active fracture markers in the Vallis.", evidence: [patchEvidence("24-6-0"), wikiEvidence("Thermia_Fractures")],
    },
    {
        id: "activity:deepmines", title: "Deepmines Bounties", category: "bounty", realm: "origin", spoilerPrereqId: PR.NEW_WAR, nodeId: "node:mr/venus/deepmines",
        hostPlanetIds: ["planet:venus", "hub:fortuna"], hostNodeIds: [FORTUNA], syndicateIds: [SY.NIGHTCAP],
        sourceIds: ["data:activity/deepmines/bounties", "data:deepmines/gathering", "data:transient/nokko-critter-liberation-rewards", "data:transient/nokko-corporate-restructuring-rewards", "data:transient/nokko-weed-the-gardens-rewards", "data:transient/nokko-critter-liberation-rewards-steel-path", "data:transient/nokko-corporate-restructuring-steel-path", "data:transient/nokko-weed-the-gardens-rewards-steel-path", "data:vendor/fortuna/nightcap"],
        access: [{ label: "Nightcap at Fortuna's Airlock", prereqIds: [PR.NEW_WAR] }, { label: "Deepmines Steel Path board", kind: "steel-path", prereqIds: [PR.NEW_WAR, PR.ACTIVITY_STEEL_PATH], note: "Clear all three bounties on Normal first. Steel Path bounty types rotate." }],
        gameplay: "Unlock Critter Liberation, Corporate Restructuring and Weed the Garden in order. Explore the mines for fungi between objectives.",
        rewards: "Each completed bounty rolls common, uncommon and rare rewards. Earn Fergolyte and Nokko blueprints; Nightcap's separate offerings depend on mushroom progress and rank.",
        checkInGame: "Ask Nightcap at the Airlock for the active difficulty's bounty list or browse his wares separately.", evidence: [patchEvidence("40-0-0"), wikiEvidence("Nightcap"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:cambion-drift", title: "Cambion Drift Free Roam", category: "landscape", realm: "origin", ...DRIFT_HOSTS, nodeId: DRIFT, syndicateIds: [SY.ENTRATI],
        sourceIds: ["data:container/deimos/cambion-drift", "data:openworld/deimos/mining", "data:activity/deimos/conservation", "data:fishing/deimos/processing", "data:openworld/deimos/fass-residue"],
        access: [{ label: "Deimos Navigation or the Necralisk gate", prereqIds: [PR.HUB_NECRALISK] }],
        gameplay: "Mine, fish and conserve wildlife. The Fass/Vome phase changes spawns and which wyrm's residue can be gathered.",
        rewards: "Landscape resources, fish parts and tags; use eligible resources with the Entrati family for Tokens.",
        checkInGame: "Check the Fass/Vome state on the Cambion Drift node or the landscape's map before targeting phase-specific resources.", evidence: [wikiEvidence("Cambion_Drift")],
    },
    {
        id: "activity:cambion-bounties", title: "Cambion Drift Bounties", category: "bounty", realm: "origin", ...DRIFT_HOSTS, syndicateIds: [SY.ENTRATI],
        sourceIds: ["data:bounty/deimos/level-5-15-cambion-drift-bounty", "data:bounty/deimos/level-15-25-cambion-drift-bounty", "data:bounty/deimos/level-25-30-cambion-drift-bounty", "data:bounty/deimos/level-30-40-cambion-drift-bounty", "data:bounty/deimos/level-40-60-cambion-drift-bounty", "data:bounty/deimos/level-100-100-cambion-drift-bounty", "data:tokens/deimos/mother"],
        access: [{ label: "Mother in the Necralisk or Cambion Drift", prereqIds: [PR.HUB_NECRALISK] }],
        gameplay: "Complete successive surface objectives; optional bonus objectives can improve the final payout.",
        rewards: "Mother Tokens to exchange for Entrati Standing and rotating tier rewards.",
        checkInGame: "Check Mother's surface bounty list for this cycle rather than the separate Isolation Vault options.", evidence: [wikiEvidence("Bounty"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:isolation-vaults", title: "Isolation Vaults & Arcana Bounties", category: "bounty", realm: "origin", ...DRIFT_HOSTS, syndicateIds: [SY.ENTRATI, SY.NECRALOID],
        sourceIds: ["data:bounty/deimos/level-30-40-isolation-vault", "data:bounty/deimos/level-40-50-isolation-vault", "data:bounty/deimos/level-50-60-isolation-vault", "data:bounty/deimos/level-30-40-arcana-isolation-vault", "data:bounty/deimos/level-40-50-arcana-isolation-vault", "data:bounty/deimos/level-50-60-arcana-isolation-vault", "data:container/deimos/isolation-vault"],
        access: [{ label: "Mother's Isolation Vault bounty", prereqIds: [PR.HUB_NECRALISK] }, { label: "Arcana from Mother near the vault entrance", prereqIds: [PR.HUB_NECRALISK], note: "Complete the corresponding Isolation Vault tier first." }],
        gameplay: "Defeat the vault's Necramechs. Use Transference to start the optional Loid escort, then solve the door sequence for bonus containers. Arcana has separate underground objectives.",
        rewards: "Necramech pieces and matrices, mods, resources and other tier-specific rewards. The bonus vault containers have their own drops.",
        checkInGame: "Read the Vault tier on Mother's board; for Arcana, visit Mother's matching field location.", evidence: [wikiEvidence("Isolation_Vault"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:zariman-bounties", title: "Chrysalith Bounties", category: "bounty", realm: "origin", ...ZARIMAN_HOSTS, syndicateIds: [SY.THE_HOLDFASTS],
        sourceIds: ["data:bounty/zariman/level-50-55-zariman-bounty", "data:bounty/zariman/level-60-65-zariman-bounty", "data:bounty/zariman/level-70-75-zariman-bounty", "data:bounty/zariman/level-90-95-zariman-bounty", "data:bounty/zariman/level-110-115-zariman-bounty", "data:zariman/quinn-bounties", "data:zariman/melica-cache", "data:zariman/dormant-void-angel"],
        access: [{ label: "Quinn in the Chrysalith", prereqIds: [PR.HUB_ZARIMAN] }],
        gameplay: "Run a Zariman mission with Quinn's extra objective. Finish both to extract; the current occupying faction can vary.",
        rewards: "Bounty-tier rewards and Voidplumes for Holdfasts Standing. Zarium Accolades, Dormant Void Angels and ordinary mission rotations are separate sources.",
        checkInGame: "Check Quinn's board for current objectives and the Zariman chart for the occupying faction.", evidence: [patchEvidence("31-5-0"), wikiEvidence("Zariman_Ten_Zero"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:melica-classroom-supplies", title: "Cephalon Melica: Classroom Supplies", category: "vendor", realm: "origin", ...ZARIMAN_HOSTS,
        hostPlanetIds: [...ZARIMAN_HOSTS.hostPlanetIds, "planet:earth"], hostNodeIds: [CHRYSALITH, YUVAN_PEAK], spoilerPrereqId: PR.WHISPERS_WALL,
        sourceIds: ["data:vendor/zariman/cephalon-melica"],
        access: [{ label: "Cephalon Melica at Yuvan Peak or in the Chrysalith", kind: "vendor", prereqIds: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL] }],
        gameplay: "Defeat Entropic Eximus in Zariman missions for Entropic Kuva, then trade it with Melica. This exchange is not gated by Elite Archimedea or the Icebind.",
        rewards: "Narin, Nunchasa and Aksondol blueprints and other Classroom Supplies. An in-mission Melica cache is not this shop.",
        checkInGame: "Use Fast Travel in the Chrysalith or visit Yuvan Peak on Earth, then select Classroom Supplies.", evidence: [patchEvidence("44-0-0"), wikiEvidence("Cephalon_Melica")],
    },
    {
        id: "activity:the-icebind", title: "The Icebind", category: "weekly", realm: "origin", spoilerPrereqId: PR.WHISPERS_WALL,
        hostPlanetIds: ["planet:earth"], hostNodeIds: [YUVAN_PEAK],
        sourceIds: ["data:activity/the-icebind", "data:transient/the-icebind-crested-frozen-chests", "data:transient/the-icebind-frozen-chests"],
        access: [
            { label: "Yuvan Peak with Elite Deep Archimedea unlocked", prereqIds: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL, PR.SYNDICATE_CAVIA_RANK5], note: "Unlock Elite by reaching its research threshold; an Elite clear is not required. Claim and ring a Cryobell." },
            { label: "Yuvan Peak with Elite Temporal Archimedea unlocked", prereqIds: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL, PR.SYNDICATE_HEX_RANK5], note: "Unlock Elite by reaching its research threshold; an Elite clear is not required. Claim and ring a Cryobell." },
        ],
        gameplay: "Form an invite-only squad of six with no duplicate Warframe families and vote on a Cryobell's mission. Each bell adds a Personal Bind; a failed optional objective fails the run.",
        rewards: "Completion gives a Riven Splicer and a Crested Frozen Key. Successful side objectives grant separate Frozen Keys, up to three. Claim three Cryobells per week and bank up to six.",
        checkInGame: "Open Yuvan Peak from Earth Navigation. Claim Cryobells at the ice pillar and inspect Melica's Ring a Cryobell screen.", evidence: [ICEBIND, patchEvidence("44-0-0"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:void-cascade", title: "Void Cascade", category: "mission", realm: "origin", ...ZARIMAN_HOSTS,
        nodeId: "node:mr/zariman/tuvul-commons",
        sourceIds: ["data:node/zariman/tuvul-commons"], access: [{ label: "Tuvul Commons in Zariman Navigation", prereqIds: [PR.ANGELS_ZARIMAN] }],
        gameplay: "Cleanse Exolizers and keep the infection under control. Thrax can repossess a cleaned Exolizer if left alive.",
        rewards: "Endless Zariman rotation rewards, separate from the bounty's additional payout.",
        checkInGame: "Select Tuvul Commons; choose Quinn's listing instead if seeking the bounty reward.", evidence: [patchEvidence("31-5-0"), wikiEvidence("Void_Cascade"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:void-flood", title: "Void Flood", category: "mission", realm: "origin", ...ZARIMAN_HOSTS,
        nodeId: "node:mr/zariman/everview-arc",
        sourceIds: ["data:node/zariman/everview-arc"], access: [{ label: "Everview Arc in Zariman Navigation", prereqIds: [PR.ANGELS_ZARIMAN] }],
        gameplay: "Collect airborne Vitoplast and seal Ruptures before corruption overwhelms the squad. Clear Thrax encountered at progress checkpoints.",
        rewards: "Zariman rotation rewards. A Void Flood stage in the Circuit uses its own reward track instead.",
        checkInGame: "Select Everview Arc for the Zariman table and difficulty.", evidence: [patchEvidence("31-5-0"), wikiEvidence("Void_Flood"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:void-armageddon", title: "Void Armageddon", category: "mission", realm: "origin", ...ZARIMAN_HOSTS,
        nodeId: "node:mr/zariman/oro-works",
        sourceIds: ["data:node/zariman/oro-works"], access: [{ label: "Oro Works in Zariman Navigation", prereqIds: [PR.ANGELS_ZARIMAN] }],
        gameplay: "Defend the Reliquary Drive and Exodampers. Use Argozene to build defenses, then deal with the attacking Void Angels.",
        rewards: "Mission rotations and separate Angel drops. Any Quinn bounty payout has a separate completion condition.",
        checkInGame: "Select Oro Works for mission rotations, or check Quinn for the current bounty version.", evidence: [patchEvidence("31-5-0"), wikiEvidence("Void_Armageddon"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:sanctum-bounties", title: "Sanctum Anatomica Bounties", category: "bounty", realm: "origin", ...LAB_HOSTS, syndicateIds: [SY.CAVIA],
        sourceIds: ["data:bounty/entratilab/level-55-60-entrati-lab-bounty", "data:bounty/entratilab/level-65-70-entrati-lab-bounty", "data:bounty/entratilab/level-75-80-entrati-lab-bounty", "data:bounty/entratilab/level-95-100-entrati-lab-bounty", "data:bounty/entratilab/level-115-120-entrati-lab-bounty"],
        access: [{ label: "Fibonacci in Sanctum Anatomica", prereqIds: [PR.HUB_SANCTUM] }],
        gameplay: "Play a laboratory mission with an additional bounty objective. Normal and Steel Path bounty selections are separate.",
        rewards: "Cavia Standing and bounty rewards. Voca pickups and the base mission table are separate from the bounty payout.",
        checkInGame: "Check Fibonacci's board for the active mission, challenge and tier rewards.", evidence: [patchEvidence("35-0-0"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:alchemy", title: "Alchemy", category: "mission", realm: "origin", ...LAB_HOSTS, nodeId: "node:mr/deimos/cambire",
        sourceIds: ["data:node/deimos/cambire"], access: [{ label: "Cambire in Albrecht's Laboratories", prereqIds: [PR.HUB_SANCTUM] }],
        gameplay: "Throw matching Amphors into the Crucible, then keep its pressure in range by venting marked pipes.",
        rewards: "Laboratory rotation rewards; Alchemy in the Circuit or other modes uses their own loot rules.",
        checkInGame: "Select Cambire from Deimos, or check Fibonacci's board for its bounty version.", evidence: [patchEvidence("35-0-0"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:lab-disruption", title: "Laboratory Disruption", category: "mission", realm: "origin", ...LAB_HOSTS, nodeId: "node:mr/deimos/armatus",
        sourceIds: ["data:node/deimos/armatus", "data:activity/armatus/demolisher-bonewidow", "data:activity/armatus/demolisher-voidrig"],
        access: [{ label: "Armatus in Albrecht's Laboratories", prereqIds: [PR.HUB_SANCTUM] }],
        gameplay: "Insert keys into matching Conduits and stop Demolishers from reaching them. Rotation depends on round number and successful defenses, not a fixed AABC loop.",
        rewards: "Armatus rotations include Dante and equipment blueprints; the Demolishers have separate drops.",
        checkInGame: "Select Armatus and inspect the mission reward sources separately from its Demolishers.", evidence: [patchEvidence("35-5-0"), wikiEvidence("Disruption"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:netracells", title: "Netracells", category: "weekly", realm: "origin", ...LAB_HOSTS,
        sourceIds: ["data:additionalitembyavatar/entrati-netracell-coffer"],
        access: [{ label: "Tagfer in Sanctum Anatomica", prereqIds: [PR.ACTIVITY_NETRACELLS] }],
        gameplay: "Bring all four Keyglyphs, locate the vault and stand inside the marked zone while killing enemies. Enemy position is not the kill check. Destroy Necramites when they stall progress.",
        rewards: "One Search Pulse per rewarded run, from a shared weekly pool of five; the coffer can yield Archon Shards, Arcanes and weapon upgrades.",
        checkInGame: "Ask Tagfer for remaining Search Pulses and the Netracell launch screen.", evidence: [patchEvidence("35-0-0"), wikiEvidence("Netracells"), wikiEvidence("Search_Pulse"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:deep-archimedea", title: "Deep Archimedea (Normal / Elite)", category: "weekly", realm: "origin", ...LAB_HOSTS, syndicateIds: [SY.CAVIA],
        sourceIds: ["data:transient/deep-archimedea-silver-rewards", "data:transient/deep-archimedea-gold-rewards", "data:transient/deep-archimedea-legendary-rewards"],
        access: [{ label: "Necraloid in Sanctum Anatomica", prereqIds: [PR.HUB_SANCTUM, PR.SYNDICATE_CAVIA_RANK5], note: SEARCH_PULSES }],
        gameplay: "Complete three linked missions with a single loadout. Choose Personal Modifiers and equipment restrictions for Research Points; check risks and deviations before launching.",
        rewards: "Weekly research thresholds unlock reward tiers including Archon Shards and Melee Arcanes; replaying does not reset claimed tiers.",
        checkInGame: "Open Necraloid's Deep Archimedea screen for the week's restrictions, reward progress and Elite eligibility.", evidence: [patchEvidence("35-5-0"), wikiEvidence("Deep_Archimedea"), wikiEvidence("Search_Pulse"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:hex-bounties", title: "Höllvania Central Mall Bounties", category: "bounty", realm: "origin", ...HOLLVANIA_HOSTS, syndicateIds: [SY.THE_HEX],
        sourceIds: ["data:bounty/hex/level-55-60-wf1999-bounty", "data:bounty/hex/level-65-70-wf1999-bounty", "data:bounty/hex/level-75-80-wf1999-bounty", "data:bounty/hex/level-85-90-wf1999-bounty", "data:bounty/hex/level-95-100-wf1999-bounty", "data:bounty/hex/level-105-110-wf1999-bounty", "data:bounty/hex/level-115-120-wf1999-bounty"],
        access: [{ label: "The bounty board in the Central Mall", prereqIds: [PR.HUB_HOLLVANIA] }],
        gameplay: "Pick a mission with a Hex member and finish its extra bounty objective. A bounty roll is separate from the underlying mission's rewards.",
        rewards: "Hex Standing and tier rewards such as equipment blueprints; collect Hex Treasures for trade-ins separately.",
        checkInGame: "Review current jobs and rewards on the Central Mall bounty board.", evidence: [patchEvidence("38-0-0"), wikiEvidence("Bounty"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:temporal-archimedea", title: "Temporal Archimedea (Normal / Elite)", category: "weekly", realm: "origin", ...HOLLVANIA_HOSTS, syndicateIds: [SY.THE_HEX],
        sourceIds: ["data:transient/temporal-archimedea-silver-rewards", "data:transient/temporal-archimedea-gold-rewards", "data:transient/temporal-archimedea-legendary-rewards", "data:vendor/hollvania/peely-pak"],
        access: [{ label: "Kaya Velasco in Höllvania Central Mall", prereqIds: [PR.HUB_HOLLVANIA, PR.SYNDICATE_HEX_RANK5], note: SEARCH_PULSES }],
        gameplay: "Play three 1999 missions in one loadout with research restrictions. Equip Peely Pix to alter the run in ways shown in the pre-mission setup.",
        rewards: "Weekly tier rewards include Archon Shards, Arcanes and Peely Paks. Kaya's exchanges are separate from the mission payout.",
        checkInGame: "Talk to Kaya for the week's Temporal setup, reward thresholds, Peely Pix and Elite unlock status.", evidence: [patchEvidence("38-5-0"), wikiEvidence("Temporal_Archimedea"), wikiEvidence("Search_Pulse"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:hell-scrub", title: "Hell-Scrub", category: "mission", realm: "origin", ...HOLLVANIA_HOSTS,
        hostNodeIds: [MALL, "node:mr/hollvania/hell-scrub-scaldra", "node:mr/hollvania/hell-scrub-techrot"],
        sourceIds: ["data:node/hollvania/hell-scrub-scaldra", "data:node/hollvania/hell-scrub-techrot"], access: [{ label: "1999 Navigation", prereqIds: [PR.THE_HEX] }],
        gameplay: "Maintain life support with Hell-Scrubbers and destroy Techrot that infests them, even in the Scaldra variant.",
        rewards: "Variant-specific Survival rotations and enemy drops.", checkInGame: "Select the Scaldra or Techrot Hell-Scrub mission on the POM-2 map.", evidence: [patchEvidence("38-0-0"), wikiEvidence("Hell-Scrub"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:legacyte-harvest", title: "Legacyte Harvest", category: "mission", realm: "origin", ...HOLLVANIA_HOSTS, nodeId: "node:mr/hollvania/legacyte-harvest",
        sourceIds: ["data:node/hollvania/legacyte-harvest"], access: [{ label: "1999 Navigation", prereqIds: [PR.THE_HEX] }],
        gameplay: "Follow and protect Kalymos while tracking the next Legacyte. Take the Legacyte down before it escapes, then leave or repeat the hunt.",
        rewards: "Endless Legacyte Harvest rotation rewards.", checkInGame: "Select Legacyte Harvest on the POM-2 map.", evidence: [patchEvidence("38-0-0"), wikiEvidence("Legacyte_Harvest"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:stage-defense", title: "Stage Defense", category: "mission", realm: "origin", ...HOLLVANIA_HOSTS, nodeId: "node:mr/hollvania/solstice-square",
        sourceIds: ["data:node/hollvania/solstice-square"], access: [{ label: "Solstice Square in 1999 Navigation", prereqIds: [PR.THE_HEX, PR.SYNDICATE_HEX_RANK4] }],
        gameplay: "Defend Flare onstage against the Scaldra, then follow the collapsed stage into the tunnels when the Techrot joins the fight.",
        rewards: "Solstice Square rotations include Techrot Encore gear. The bounty version has a separate reward.",
        checkInGame: "Select Solstice Square on the POM-2 map, or check the featured variant on the bounty board.", evidence: [patchEvidence("38-5-0"), wikiEvidence("Stage_Defense"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:faceoff", title: "Faceoff", category: "mission", realm: "origin", ...HOLLVANIA_HOSTS,
        nodeId: "node:mr/hollvania/faceoff-squad-vs-squad", hostNodeIds: [MALL, "node:mr/hollvania/faceoff-single-squad"],
        sourceIds: ["data:transient/faceoff-single-squad", "data:transient/faceoff-single-squad-steel-path", "data:transient/faceoff-squad-vs-squad", "data:transient/faceoff-squad-vs-squad-steel-path", "data:transient/faceoff-squad-vs-squad-winner", "data:transient/faceoff-squad-vs-squad-steel-path-winner"],
        access: [{ label: "Höllvania Faceoff selection", prereqIds: [PR.THE_HEX] }],
        gameplay: "Race through objectives against another squad or an AI rival. Squad-versus-squad is competition over objectives rather than direct PvP combat.",
        rewards: "Round and completion rewards vary by launch option and difficulty; the winner and current bonus can qualify for extra rewards.",
        checkInGame: "Check the Faceoff node's options and bonus panel in 1999 Navigation.", evidence: [patchEvidence("38-0-0"), wikiEvidence("Faceoff"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:1999-calendar", title: "1999 Calendar", category: "weekly", realm: "origin", ...HOLLVANIA_HOSTS,
        sourceIds: ["data:activity/1999-calendar"], access: [{ label: "POM-2 Calendar", prereqIds: [PR.THE_HEX] }],
        gameplay: "Follow the season's To Dos and choose prizes or Hex Overrides at milestone dates.", rewards: "Calendar prize choices and seasonal buffs; the static list does not establish what is offered this week.",
        checkInGame: "Open Calendar on the POM-2 terminal and inspect the current week's tasks and milestone choices.", evidence: [patchEvidence("38-0-0"), wikiEvidence("1999_Calendar")],
    },
    {
        id: "activity:fables-and-frontiers", title: "Fables & Frontiers", category: "weekly", realm: "origin", ...HOLLVANIA_HOSTS,
        sourceIds: ["data:activity/fables-frontiers/weekly-exterminate"],
        access: [{ label: "Amir's Höllvandeim campaign", prereqIds: [PR.THE_HEX_FINALE, PR.SYNDICATE_HEX_RANK5], note: "Reach Close (Chemistry Rank 5) with Amir and complete the campaign to open the weekly mission." }],
        gameplay: "Play the tabletop campaign in KIM, then launch its weekly Exterminate. The campaign and repeatable mission are different steps.",
        rewards: "Weekly mission rewards and related wares from Amir; his shop is a separate interaction.",
        checkInGame: "Talk to Amir in the Höllvandeim section of the Mall or open KIM's Digital Grimoire.", evidence: [wikiEvidence("Fables_%26_Frontiers"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:duviri-experience", title: "The Duviri Experience", category: "landscape", ...DUVIRI_HOSTS, nodeId: "node:duviri/experience",
        sourceIds: ["data:openworld/duviri", "data:duviri/enigma", "data:duviri/kullervo", "data:transient/duviri-full-experience", "data:transient/duviri-static-undercroft-portal", "data:transient/duviri-static-undercroft-portal-steel-path"],
        access: DUVIRI_LAUNCH,
        gameplay: "Follow the current Spiral, or explore for puzzles, resources and side objectives. A Decree saves progress made since the prior save. The rest of the map does not necessarily follow you into the Undercroft.",
        rewards: "Pathos Clamps from the boss, Decrees and Drifter Intrinsics, landscape resources and side-objective rewards. Use optional Undercroft portals, not story portals, for the portal reward tables.",
        checkInGame: "Read the Spiral mood on Duviri's launcher, then check the landscape map for the islands and side objectives present.", evidence: [DUVIRI, patchEvidence("33-0-0")],
    },
    {
        id: "activity:duviri-lone-story", title: "The Lone Story", category: "mission", ...DUVIRI_HOSTS, nodeId: "node:duviri/lone_story",
        sourceIds: ["data:activity/steel-path/orowyrm"], access: DUVIRI_LAUNCH,
        gameplay: "Complete the Spiral's main objectives and Orowyrm without the Duviri Experience's optional side objectives.",
        rewards: "Pathos Clamps, Decrees and Drifter Intrinsics. Choose the full Experience when your goal is side objectives or sustained gathering.",
        checkInGame: "Select The Lone Story on Duviri's launcher and inspect the current Spiral.", evidence: [DUVIRI, patchEvidence("33-0-0")],
    },
    {
        id: "activity:the-circuit", title: "The Circuit", category: "weekly", ...DUVIRI_HOSTS, nodeId: "node:mr/duviri/the-circuit",
        sourceIds: ["data:duviri/circuit", "data:duviri/circuit/warframe-rewards", "data:duviri/circuit/steel-path"],
        access: [{ label: "Normal Circuit", prereqIds: [PR.ACTIVITY_CIRCUIT] }, { label: "Steel Path Circuit", kind: "steel-path", prereqIds: [PR.ACTIVITY_CIRCUIT_STEEL_PATH] }],
        gameplay: "Pick from Teshin's Cave loadouts and play successive Warframe-only Undercroft stages. Choose whether to continue after each stage.",
        rewards: "Weekly Normal paths feature Warframe rewards; Steel Path offers Incarnon Genesis adapters. Select the track in game before accruing progress.",
        checkInGame: "Open the Circuit reward-track picker on the correct difficulty to see the current choices and progress.", evidence: [DUVIRI, wikiEvidence("The_Circuit"), patchEvidence("33-0-0")],
    },
    {
        id: "activity:isleweaver", title: "Isleweaver", category: "mission", ...DUVIRI_HOSTS, nodeId: "node:duviri/isleweaver", spoilerPrereqId: PR.THE_HEX,
        sourceIds: ["data:transient/duviri-murmur-invasion-rewards", "data:transient/duviri-murmur-invasion-rewards-steel-path"],
        access: [{ label: "Isleweaver on the Duviri launcher", prereqIds: [PR.DUVIRI_PARADOX, PR.THE_HEX] }],
        gameplay: "Take a Warframe through the Scholar's Landing sequence and its final encounter. This mode has fixed lighting and does not follow the active Spiral mood.",
        rewards: "Pathos Clamps, Scuttler Husks and Oraxia-related rewards. The original Operation: Eight Claw was separate.",
        checkInGame: "Check the Isleweaver tile and its difficulty on Duviri Navigation; the normal Spiral clock does not select this mission.", evidence: [patchEvidence("39-0-0"), wikiEvidence("Isleweaver"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:acrithis", title: "Acrithis' Wares", category: "vendor", ...DUVIRI_HOSTS,
        sourceIds: ["data:vendor/duviri/acrithis", "data:vendor/duviri/teshins-cave"],
        access: [{ label: "Acrithis in Duviri", kind: "vendor", prereqIds: [PR.DUVIRI_PARADOX] },
            { label: "Acrithis at the Dormizone door", kind: "vendor", prereqIds: [PR.DUVIRI_PARADOX, PR.ANGELS_ZARIMAN] }],
        gameplay: "Browse Acrithis' resource and Pathos Clamp exchanges; Teshin's Cave purchases are a separate interaction.",
        rewards: "Resource exchanges, rotating Arcanes and other wares; this is not a live shop inventory.",
        checkInGame: "Talk to Acrithis in the Dormizone or in Duviri and inspect the store rotation.", evidence: [DUVIRI, wikiEvidence("Acrithis")],
    },
    {
        id: "activity:perita-rebellion", title: "The Perita Rebellion", category: "mission", realm: "origin", ...REFRACTORY_HOSTS,
        hostNodeIds: [...REFRACTORY_HOSTS.hostNodeIds, "node:mr/dark-refractory-deimos/recall-dactolyst", "node:mr/dark-refractory-deimos/recall-hunhullus", "node:mr/dark-refractory-deimos/recall-vanguard"],
        sourceIds: ["data:node/dark-refractory-deimos/recall-dactolyst", "data:node/dark-refractory-deimos/recall-hunhullus", "data:node/dark-refractory-deimos/recall-vanguard", "data:activity/steel-path/perita-completion", "data:activity/steel-path/perita-commandeered"],
        access: DARK_REFACTORY_ACCESS,
        gameplay: "Complete as many time-limited encounters as you can, then finish the selected Recall fight. These are Dark Refractory memories, not a normal planetary route.",
        rewards: "Tauron Focus materials, Tektolyst Artifact resources and encounter/Recall drops. Marie's exchanges are quest-locked separately.",
        checkInGame: "Select a Recall mission on the Dark Refractory screen and review its rewards; check Update Highlights for any preview option.", evidence: [OLD_PEACE, wikiEvidence("Perita_Rebellion"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:descendia", title: "The Descendia", category: "weekly", realm: "origin", ...REFRACTORY_HOSTS, nodeId: "node:mr/dark-refractory-deimos/descend",
        hostNodeIds: [...REFRACTORY_HOSTS.hostNodeIds, "node:mr/dark-refractory-deimos/descend-from-maries-sanctuary", "node:mr/dark-refractory-deimos/descend-from-lyons-sanctuary", "node:mr/dark-refractory-deimos/roathes-oblivion"],
        sourceIds: ["data:activity/the-descendia", "data:activity/the-descendia/maphica", "data:activity/the-descendia/oblivion-on-infernium-21", "data:transient/the-descendia-roathe"],
        access: DARK_REFACTORY_ACCESS,
        gameplay: "Descend 21 Infernums in three chapters. Floors 7 and 14 provide checkpoints; floor 21 is the final encounter. Penances change the objective conditions.",
        rewards: "Weekly tier rewards, Ignia and Maphica, with separate Normal and Steel Path tracks and a repeatable final fight.",
        checkInGame: "Preview the week's floors and claimed rewards on the Dark Refractory's Descendia panel; check Update Highlights for Mission Preview.", evidence: [OLD_PEACE, wikiEvidence("The_Descendia"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:the-guilty", title: "The Guilty", category: "mission", realm: "origin", ...REFRACTORY_HOSTS,
        nodeId: "node:mr/dark-refractory-deimos/the-guilty", sourceIds: ["data:node/dark-refractory-deimos/the-guilty"],
        access: [{ label: "The Guilty toggle in The Perita Rebellion", prereqIds: [PR.THE_OLD_PEACE], note: "Solve the hidden unlock after The Old Peace; it is not a Mission Preview launch." }],
        gameplay: "Fight the Rebellion bosses one after another instead of completing a normal Recall's encounters.",
        rewards: "The boss rush has separate completion rewards rather than the standard Recall gathering route.",
        checkInGame: "Read the clue in La Cathédrale, then look for The Guilty in the Rebellion panel after unlocking it.", evidence: [SHADOWGRAPHER, wikiEvidence("The_Guilty"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:la-cathedrale", title: "La Cathédrale Vendors", category: "vendor", realm: "origin", ...REFRACTORY_HOSTS,
        sourceIds: ["data:vendor/roathe/la-cathedrale", "data:vendor/marie-leroux/la-cathedrale", "data:vendor/lyon/la-cathedrale"],
        access: [{ label: "Sanctum portal or fast travel with the Drifter selected", kind: "vendor", prereqIds: [PR.THE_OLD_PEACE] }],
        gameplay: "Trade activity resources with Marie, Lyon and Roathe. Mission Preview alone does not open these shops.",
        rewards: "Marie handles Tektolyst-related exchanges, Lyon decor and Roathe Descendia wares; these are source links, not current stocking claims.",
        checkInGame: "Enter the Sanctum portal to La Cathédrale and open each vendor's offers.", evidence: [OLD_PEACE],
    },
    {
        id: "activity:fornax-lastbloom-bounties", title: "Lastbloom Lounge Bounties", category: "bounty", ...FORNAX_HOSTS, hostNodeIds: [LASTBLOOM], syndicateIds: [SY.FORNAX_ALLIANCE],
        sourceIds: ["data:bounty/tau/lastbloom-lounge", ...fornaxBountySources("casino"), "data:activity/steel-path/fornax-bounties", "data:vendor/tau/takkatamma"],
        access: [{ label: "Larynde at Lastbloom Lounge", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Larynde offers Void Cascade, Mayhem, Survival and Assassination bounties. Both the mission and the extra objective are required.",
        rewards: "Fornax Alliance Standing, tier rewards including Brysko Neuroptics, and separate Takkatamma Standing offers. Garvon handles medallion trades.",
        checkInGame: "Speak to Larynde for posted jobs and difficulty; check Takkatamma and Garvon separately for wares.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-manifold-bounties", title: "Manifold 90-BF Bounties", category: "bounty", ...FORNAX_HOSTS, hostNodeIds: [MANIFOLD], syndicateIds: [SY.FORNAX_ALLIANCE],
        sourceIds: ["data:bounty/tau/manifold-90bf", ...fornaxBountySources("docks"), "data:activity/steel-path/fornax-bounties", "data:vendor/tau/vyathan"],
        access: [{ label: "Ikkilyst at Manifold 90-BF", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Ikkilyst offers Spy, Racket, Mayhem and Survival bounties. Finish both the underlying mission and Ikkilyst's additional requirement.",
        rewards: "Fornax Alliance Standing and tier rewards including Brysko Systems; Vyathan's weapon blueprints are Standing purchases.",
        checkInGame: "Speak to Ikkilyst for active jobs and Vyathan for the vendor inventory.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-rustgarden-bounties", title: "Elder Rustgarden Bounties", category: "bounty", ...FORNAX_HOSTS, hostNodeIds: [RUSTGARDEN], syndicateIds: [SY.FORNAX_ALLIANCE],
        sourceIds: ["data:bounty/tau/elder-rustgarden", ...fornaxBountySources("junkyard"), "data:activity/steel-path/fornax-bounties", "data:vendor/tau/helamek"],
        access: [{ label: "Mantanimax at Elder Rustgarden", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Mantanimax posts Spy, Racket, Assassination and Void Cascade bounties with an added objective.",
        rewards: "Fornax Alliance Standing and tier rewards including Brysko Chassis; Helamek's Chip and Standing wares are different routes.",
        checkInGame: "Check Mantanimax for listed jobs and Helamek for Wares; use Elder Rustgarden's Fast Travel menu to find them.", evidence: [TAU, wikiEvidence("Elder_Rustgarden"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-nightwalk", title: "Fornax Nightwalk & Ringway", category: "mission", ...FORNAX_HOSTS, hostNodeIds: [LASTBLOOM, MANIFOLD, RUSTGARDEN],
        sourceIds: ["data:activity/tau/fornax-resources"], access: [{ label: "Laika's Head Out menu or a local Vehiculyst", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Walk between districts for pickups or use a Vehiculyst to take the Ringway. These travel modes and junctions are distinct from combat missions and bounties.",
        rewards: "Nightwalk resources and Fornax Alliance cards; Ringway Chips. Select a route in game to confirm which pickups are associated with it.",
        checkInGame: "Open Laika's Navigation list to see the Nightwalk preview or speak to a Vehiculyst for available Ringway destinations.", evidence: [TAU],
    },
    {
        id: "activity:portau", title: "Portau", category: "mission", ...FORNAX_HOSTS, hostNodeIds: [LASTBLOOM],
        sourceIds: [],
        access: [{ label: "Portau table at Lastbloom Lounge or the Portau Table Decoration", prereqIds: [PR.TAU_QUEST], note: "A match uses Chips as the stake; decorative/collectible Portau cards are not a deck-building requirement." }],
        gameplay: "Play Fornax's card game against another player or a computer opponent at the Lounge.",
        rewards: "Win Fornax Chips. This is not the same as looting or exchanging Fornax Alliance medallion cards.",
        checkInGame: "Use Play Portau at a table to review opponent and stake options.", evidence: [TAU],
    },
    {
        id: "activity:fornax-informer", title: "The Fornax Informer", category: "mission", ...FORNAX_HOSTS, hostNodeIds: [LASTBLOOM], syndicateIds: [SY.FORNAX_ALLIANCE],
        sourceIds: [],
        access: [{ label: "Fonties at Lastbloom Lounge", prereqIds: [PR.TAU_QUEST], conditions: [{ type: "syndicate_rank", syndicateId: SY.FORNAX_ALLIANCE, rank: 3 }] }],
        gameplay: "Find clues around Fornax and investigate the cases on the Informer board. This is separate from the Ante challenges.",
        rewards: "Case completion rewards shown in the Informer interface.",
        checkInGame: "Visit the Lastbloom Lounge newsstand and choose The Fornax Informer.", evidence: [TAU],
    },
    {
        id: "activity:fornax-ante", title: "The Fornax Ante", category: "mission", ...FORNAX_HOSTS, hostNodeIds: [LASTBLOOM, MANIFOLD, RUSTGARDEN],
        sourceIds: [],
        access: [{ label: "Fonties in any Fornax hub", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Complete the challenges associated with each district. Pick an upgrade from each unlocked pair; selected upgrades from all three districts work together.",
        rewards: "Persistent Fornax mission and bounty upgrades. These are not inventory items and do not apply on Perita or in the Origin System.",
        checkInGame: "Choose The Fornax Ante at a Fontie newsstand, or open the Fornax Challenges panel in a mission.", evidence: [TAU],
    },
    {
        id: "activity:fornax-racket", title: "Racket", category: "mission", ...FORNAX_HOSTS, nodeId: "node:mr/fornax/racket", hostNodeIds: [MANIFOLD, RUSTGARDEN],
        sourceIds: ["data:node/fornax/racket"], access: [{ label: "Fornax Navigation or Laika at Manifold 90-BF / Elder Rustgarden", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Collect Stolen Chips from enemies and transfer them to the Kin. Stop thieves that recover your Chips. Extract after two successful transfers or continue the endless run.",
        rewards: "Rotation rewards include Chips, relics and Fornax weapon components; the objective's Stolen Chips are not automatically a wallet payout.",
        checkInGame: "Check Racket's mission card; review the hub board separately for its bounty form.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-mayhem", title: "Mayhem", category: "mission", ...FORNAX_HOSTS, nodeId: "node:mr/fornax/mayhem", hostNodeIds: [LASTBLOOM, MANIFOLD],
        sourceIds: ["data:node/fornax/mayhem"], access: [{ label: "Fornax Navigation or Laika at Lastbloom Lounge / Manifold 90-BF", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Destroy valuable property and move between zones. Higher Notoriety draws stronger enemies. At 100,000 total damage value, extract or continue.",
        rewards: "Rotation rewards include Chips, relics and Rain & Shine blueprints.", checkInGame: "Check Mayhem's mission card or the appropriate hub's bounty list.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-assassination", title: "Fornax Assassination: Jeldrin & Zoff", category: "mission", ...FORNAX_HOSTS,
        nodeId: "node:mr/fornax/assassination", hostNodeIds: [LASTBLOOM, RUSTGARDEN], sourceIds: ["data:node/fornax/assassination"],
        access: [{ label: "Fornax Navigation or Laika at Lastbloom Lounge / Elder Rustgarden", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Find the twins' hideout and defeat both supervisors. The bounty version can add a separate objective.",
        rewards: "Fornax Assassination rewards include Vondar blueprints, Chips and relics.",
        checkInGame: "Select Assassination on Fornax and check the mission preview; inspect the board separately for a bounty.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-void-cascade", title: "Fornax Void Cascade", category: "mission", ...FORNAX_HOSTS,
        nodeId: "node:mr/fornax/void-cascade", hostNodeIds: [LASTBLOOM, RUSTGARDEN], sourceIds: ["data:node/fornax/void-cascade"],
        access: [{ label: "Fornax Navigation or Laika at Lastbloom Lounge / Elder Rustgarden", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Cleanse Eidolon Energy from Exolizers and keep Vulchies away from them. Cleanse four to extract, or continue for more rotations.",
        rewards: "Fornax weapon components, relics and Chips; the Zariman's Void Cascade has a different reward table.",
        checkInGame: "Choose Void Cascade in Fornax Navigation or check the active Tau Fissure list for an Omnia variant.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-spy", title: "Fornax Spy", category: "mission", ...FORNAX_HOSTS,
        nodeId: "node:mr/fornax/spy", hostNodeIds: [MANIFOLD, RUSTGARDEN], sourceIds: ["data:node/fornax/spy"],
        access: [{ label: "Fornax Navigation or Laika at Manifold 90-BF / Elder Rustgarden", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Search each vault's surroundings for the information needed to crack its code; Fornax vault security is different from Origin System Spy.",
        rewards: "Spy vault rewards include Dabormu blueprint and components, relics and Chips.",
        checkInGame: "Choose Spy on Fornax and inspect its difficulty and mission rewards.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:fornax-survival", title: "Fornax Survival", category: "mission", ...FORNAX_HOSTS,
        nodeId: "node:mr/fornax/survival", hostNodeIds: [LASTBLOOM, MANIFOLD], sourceIds: ["data:node/fornax/survival"],
        access: [{ label: "Fornax Navigation or Laika at Lastbloom Lounge / Manifold 90-BF", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Keep life support running. Find Security Bypasses and deliver them to Neolysts to accelerate mission progress.",
        rewards: "Fornax weapon components, relics and Chips from the mission's rotations.",
        checkInGame: "Choose Survival in Fornax Navigation or inspect the Tau Fissures tab for an Omnia listing.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:perita", title: "Perita Mission Progression", category: "mission", ...PERITA_HOSTS, nodeId: "node:mr/perita/olivine",
        sourceIds: ["data:node/perita/olivine", "data:node/perita/ooid", "data:node/perita/coral", "data:node/perita/silica", "data:node/perita/basalt", "data:node/perita/garnet"],
        access: [peritaAccess()],
        gameplay: "Clear Olivine first and visit the World-Seeder Oasis to open Ooid. Progress through Coral, Silica and Basalt before Garnet. This is the present-day Tau chart, not the Dark Refractory's Rebellion.",
        rewards: "Rare Specimens, Distilled Lashali, Prime Legends relics and mission-specific Arcanes. Check each mission's own sources rather than pooling their tables.",
        checkInGame: "Open Perita in Tau Navigation or use the Oasis console to see node unlocks and previews.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:sandstorm-survival", title: "Sandstorm Survival", category: "mission", ...PERITA_HOSTS, nodeId: "node:mr/perita/ooid",
        sourceIds: ["data:node/perita/ooid"], access: [{ ...peritaAccess("node:mr/perita/olivine"), note: "Also visit the World-Seeder Oasis before launching Ooid." }],
        gameplay: "Use Abrasion Shield pickups and towers to protect against the storm. Deposit Lashali Detritus to accelerate progress and draw elites. Vote to leave or continue after each rotation.",
        rewards: "Prime Legends relics, rare specimens and Perita Arcanes across the rotation tables.",
        checkInGame: "Select Ooid and inspect the Normal or Steel Path node card.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:harvest", title: "Harvest", category: "mission", ...PERITA_HOSTS, nodeId: "node:mr/perita/coral",
        sourceIds: ["data:node/perita/coral"], access: [peritaAccess("node:mr/perita/ooid")],
        gameplay: "Keep enemies away from Blooming Flora while harvesting pollen and deliver it to Veritas Blooms. Extract after three pollinations or continue the endless defense.",
        rewards: "Prime Legends relics, rare specimens and Perita Arcanes from the mission's rotations.",
        checkInGame: "Select Coral and check its mission card; the Tau Fissure version is a separate live listing.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:engineer-defense", title: "Engineer Defense", category: "mission", ...PERITA_HOSTS, nodeId: "node:mr/perita/silica",
        sourceIds: ["data:node/perita/silica"], access: [peritaAccess("node:mr/perita/coral")],
        gameplay: "Escort the Engineer between three relays, repel Captors targeting the Engineer and search the marked relay zones for specimens.",
        rewards: "Prime Legends relics and rare specimens; relay-area pickups are distinct from clear rewards.",
        checkInGame: "Select Silica and check the marked search area around each relay in the mission.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:convoy", title: "Convoy", category: "mission", ...PERITA_HOSTS, nodeId: "node:mr/perita/basalt",
        sourceIds: ["data:node/perita/basalt"], access: [peritaAccess("node:mr/perita/silica")],
        gameplay: "Escort the Glaive Hauler. Bring Energy Cells to repair it and Fuel Cells to refill it, clear mines from its path, and extract or escort another hauler after delivery.",
        rewards: "Prime Legends relics, rare specimens and Perita Arcanes from the mission's rotations.",
        checkInGame: "Select Basalt and inspect the Normal or Steel Path mission card.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:ancient-thumper", title: "Ancient Thumper", category: "mission", ...PERITA_HOSTS, nodeId: "node:mr/perita/garnet",
        sourceIds: ["data:node/perita/garnet"],
        access: [{ ...peritaAccess(), conditions: PERITA_GARNET_PRECEDING_NODES.map(nodeId => ({ type: "node_complete", nodeId })) }],
        gameplay: "Defeat the Ancient Thumper at Garnet. This is a dedicated Perita Assassination, not a daytime Plains Thumper encounter.",
        rewards: "Guaranteed Distilled Lashali and a single rare specimen, plus separate mission rewards.",
        checkInGame: "Check Garnet's node card and difficulty from the Oasis or Tau Navigation.", evidence: [TAU, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:world-seeder-oasis", title: "World-Seeder Oasis", category: "vendor", ...PERITA_HOSTS, syndicateIds: [SY.CLEAVING_GLAIVE],
        sourceIds: ["data:vendor/tau/catulast/offerings", "data:vendor/tau/catulast/arcanes", "data:vendor/tau/catulast/aya"],
        access: [{ label: "Catulast and Chief Neressh at the Oasis", kind: "vendor", prereqIds: [PR.TAU_QUEST] }],
        gameplay: "Trade Rare Specimens to Catulast for Standing and visit Chief Neressh for rank progression. Catulast's Aya exchange spends Distilled Lashali instead of Standing.",
        rewards: "Rank-gated Clan Treasures, Prime Legends relics and Perita Arcanes, plus the weekly Aya exchange. Source links describe offers, not today's stock or your remaining purchases.",
        checkInGame: "Visit Catulast for the current relics, Arcanes and Aya limits; inspect the Chief's own offerings and rank requirements separately.", evidence: [TAU],
    },
    {
        id: "activity:natahgasa", title: "Natahgasa Wares", category: "vendor", realm: "tau", hostPlanetIds: ["region:tau_natahgasa"], hostNodeIds: ["node:hub/tau/natahgasa"], syndicateIds: [SY.FORNAX_ALLIANCE],
        sourceIds: [],
        access: [{ label: "Natahgasa via Tau Navigation", kind: "vendor", prereqIds: [PR.TAU_QUEST], conditions: [{ type: "syndicate_rank", syndicateId: SY.FORNAX_ALLIANCE, rank: 5 }] }],
        gameplay: "Access the shop at Fornax Alliance Rank 5 (Blockbuster). The old Taubound Moonflesh exchange was a different event route.",
        rewards: "Evergreen exchanges use Fornax and Perita resources; specific current offers are not supplied by the public feed.",
        checkInGame: "Open Natahgasa on the Tau map after reaching Blockbuster to review the actual offers.", evidence: [TAU],
    },
    {
        id: "activity:tau-omnia-fissures", title: "Tau Omnia Fissures", category: "rotation", realm: "tau",
        hostPlanetIds: ["region:tau_fornax", "region:tau_perita"],
        hostNodeIds: ["node:mr/fornax/survival", "node:mr/fornax/void-cascade", "node:mr/perita/coral", "node:mr/perita/basalt"],
        sourceIds: ["data:activity/void-fissure", "data:activity/void-fissure/relic-selection"],
        access: [{ label: "Omnia Fissures on Tau Navigation", prereqIds: [PR.TAU_QUEST], note: "The underlying mission must be accessible; choose Normal or Steel Path in game." }],
        gameplay: "Collect Reactant in a Tau Fissure and open a relic. Update 45 lists Fornax Survival and Void Cascade, and Perita Harvest and Convoy as eligible launch nodes.",
        rewards: "Relic rewards and Void Traces. An eligible node is not proof of an active Fissure.",
        checkInGame: "Use the Fissure tab on the top right of Tau Navigation to see active missions.", evidence: [TAU, wikiEvidence("Void_Fissure")],
    },
    {
        id: "activity:break-narmer", title: "Break Narmer", category: "weekly", realm: "origin", spoilerPrereqId: PR.VEILBREAKER, hostPlanetIds: ["planet:earth"], syndicateIds: [SY.KAHLS_GARRISON],
        sourceIds: ["data:activity/kahl-garrison/break-narmer", "data:vendor/kahl-garrison/chipper"],
        access: [{ label: "Kahl at the Drifter's Camp", prereqIds: [PR.VEILBREAKER] }],
        gameplay: "Play the solo Kahl operation. The current mission advances on weekly reset only after clearing it; complete its side tasks for Stock.",
        rewards: "Stock and Garrison rank progression for Chipper's wares. These are distinct from Archon Hunts and Narmer bounties.",
        checkInGame: "Speak to Kahl at camp to see your current mission, objectives and progress; inspect Chipper separately.", evidence: [patchEvidence("32-0-0"), wikiEvidence("Break_Narmer")],
    },
    {
        id: "activity:granum-void", title: "Granum Void", category: "mission", realm: "origin", hostPlanetIds: ["planet:venus", "planet:phobos", "planet:neptune", "planet:pluto"],
        sourceIds: ["data:transient/granum-void", "data:transient/extended-granum-void", "data:transient/nightmare-granum-void"],
        access: [{ label: "Golden Hand tribute in a Corpus Ship mission", prereqIds: [PR.DEADLOCK_PROTOCOL], note: "Use a Granum, Exemplar or Zenith Granum Crown for the corresponding tier. The ship's Treasurer drops crowns appropriate to the mission level." }],
        gameplay: "Enter through a Golden Hand, defeat Errant Specters and extend the timer with pickups or by freeing captives. Score thresholds award cumulative ranks; the chosen Crown controls the tier.",
        rewards: "Different tiers carry different Protea components and weapon rewards. Nightmare Granum Void is not the Nightmare mission overlay.",
        checkInGame: "Find a Golden Hand in an eligible Corpus Ship tile and check the Crown choices. Check the mission tileset, not planet name alone.", evidence: [patchEvidence("28-0-0"), wikiEvidence("Granum_Void"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:follies-hunt", title: "Follie's Hunt", category: "mission", realm: "origin", nodeId: "node:mr/venus/vesper-relay", hostPlanetIds: ["planet:venus"],
        sourceIds: ["data:node/venus/vesper-relay", "data:node/venus/vesper-relay-extra", "data:vendor/relay/aspirant-zorba"],
        access: [{ label: "Vesper Relay mission on Venus", prereqIds: [PR.CHAINS_HARROW] }],
        gameplay: "Search the ruined Vesper Relay for paint in golden vessels, then complete three Shadowgraph canvases while evading Follie's clones.",
        rewards: "Follie blueprints and Atramentum; redeem Atramentum with Aspirant Zorba. Normal and Steel Path completion tables are separate.",
        checkInGame: "Select the Vesper Relay mission on Venus; speak to Aspirant Zorba at a relay to check his exchange.", evidence: [SHADOWGRAPHER, wikiEvidence("Follie%27s_Hunt"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:conclave", title: "Conclave", category: "pvp", realm: "origin",
        hostPlanetIds: RELAY_PLANETS, hostNodeIds: RELAY_NODES, syndicateIds: [SY.CONCLAVE],
        sourceIds: ["data:conclave", "data:vendor/syndicate/conclave"],
        access: [{ label: "Conclave console in the Orbiter", prereqIds: [PR.AWAKENING] }, { label: "Teshin's Conclave offerings at a relay", kind: "vendor", prereqIds: [PR.HUB_RELAY] }],
        gameplay: "Queue for Annihilation, Team Annihilation, Cephalon Capture or Lunaro with eligible PvP equipment. Arenas are not Origin System completion nodes.",
        rewards: "Match rewards, Conclave Standing and Teshin's ranked offerings; a legacy arena or reward alias is not a completion target.",
        checkInGame: "Use the Conclave console or speak with Teshin for current challenges and offerings.", evidence: [wikiEvidence("Conclave"), wikiEvidence("Teshin")],
    },
    {
        id: "activity:empyrean", title: "Empyrean Railjack", category: "mission", realm: "proxima", hostPlanetIds: PROXIMA_REGIONS,
        sourceIds: ["data:railjack/armaments", "data:railjack/intrinsics/command-9"],
        access: [{ label: "Join another player's Railjack", kind: "join", prereqIds: [PR.SYSTEM_PROXIMA_ACCESS] }, { label: "Launch in your own Railjack", kind: "host", prereqIds: [PR.SYSTEM_PROXIMA_ACCESS, PR.SYSTEM_RAILJACK_OWNED] }],
        gameplay: "Use the squad's host ship for space engagements and board enemy ships or structures for objectives. Later Proximas require higher Intrinsics.",
        rewards: "Railjack resources, Intrinsics, wreckage and mission or cache rewards. Optional objective caches do not come from the ambient resource pool.",
        checkInGame: "Switch to Railjack Navigation to see reachable Proximas, Intrinsic requirements and current node objectives.", evidence: [EMPYREAN, patchEvidence("29-10-0")],
    },
    {
        id: "activity:uranus-proxima", title: "Uranus Proxima Pursuits", category: "mission", realm: "proxima", spoilerPrereqId: PR.JADE_SHADOWS_CONSTELLATIONS,
        hostPlanetIds: ["region:uranus_proxima"], hostNodeIds: [PONTIS, "node:mr/uranus-proxima/the-kuva-wytch", "node:mr/uranus-proxima/scorias-angel"],
        sourceIds: ["data:node/uranus/the-kuva-wytch", "data:node/uranus/scorias-angel", "data:vendor/uranus-proxima/hunhow"],
        access: [{ label: "Uranus Proxima Navigation with a provided Railjack", prereqIds: [PR.SYSTEM_URANUS_PROXIMA] },
            { label: "Pontis Tower solo launch in your own Railjack", kind: "host", prereqIds: [PR.SYSTEM_URANUS_PROXIMA, PR.SYSTEM_RAILJACK_OWNED] }],
        gameplay: "Fight a Skirmish, then fight the featured target. The quest-provided ships have their own equipment and crew; ordinary Archwing rules do not apply.",
        rewards: "Mission-specific drops and a separate currency exchange from Hunhow at Pontis Tower.",
        checkInGame: "Choose The Kuva Wytch or Scoria's Angel, or speak to Hunhow in Pontis Tower for the current exchange.", evidence: [patchEvidence("43-0-0"), wikiEvidence("Uranus_Proxima"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:void-storms", title: "Void Storms", category: "rotation", realm: "proxima", hostPlanetIds: PROXIMA_REGIONS,
        sourceIds: ["data:activity/void-fissure", "data:transient/void-storm-earth", "data:transient/void-storm-venus", "data:transient/void-storm-saturn", "data:transient/void-storm-neptune", "data:transient/void-storm-pluto", "data:transient/void-storm-veil-proxima"],
        access: [{ label: "Join through the Void Storm list", kind: "join", prereqIds: [PR.ACTIVITY_VOID_STORMS] }, { label: "Host a Storm in your Railjack", kind: "host", prereqIds: [PR.ACTIVITY_VOID_STORMS, PR.SYSTEM_RAILJACK_OWNED] }],
        gameplay: "Open relics during Railjack missions by collecting Reactant on foot. Node and Intrinsic gates still apply.",
        rewards: "Relic contents, Void Traces and Proxima-specific Storm bonuses such as Corrupted Holokeys.",
        checkInGame: "Show Void Storms in Railjack Navigation and inspect the active nodes, relic eras and expiration.", evidence: [patchEvidence("30-0-0"), EMPYREAN, DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:sentient-anomaly", title: "Sentient Anomaly", category: "rotation", realm: "proxima", hostPlanetIds: ["region:veil_proxima"],
        sourceIds: ["data:node/murex/20-sentients"], access: [{ label: "Marked Veil Proxima Skirmish", prereqIds: [PR.SYSTEM_PROXIMA_VEIL_ACCESS] }],
        gameplay: "Board the rotating Sentient derelict and clear its Sentient objective alongside the regular Railjack mission.",
        rewards: "Anomaly Shards and Sentient drops; an active anomaly is not an ordinary derelict-cache guarantee.",
        checkInGame: "Look for the pulsing anomaly marker in Veil Proxima before launching.", evidence: [wikiEvidence("Murex"), EMPYREAN],
    },
    {
        id: "activity:void-fissures", title: "Void Fissures", category: "rotation", realm: "origin", hostPlanetIds: [],
        sourceIds: ["data:activity/void-fissure", "data:activity/void-fissure/relic-selection", "data:activity/steel-path/void-fissures"],
        access: [{ label: "Fissures tab on an accessible node", prereqIds: [PR.ACTIVITY_VOID_FISSURES], note: "Take a fitting relic to claim a relic reward; the Void Relic Segment is for refinement." }],
        gameplay: "Collect ten Reactant, then choose a cracked relic's reward. Endless fissures repeat the opening process at intervals.",
        rewards: "Relic contents and Void Traces; variants on Steel Path award Steel Essence when you successfully open a relic.",
        checkInGame: "Check the Fissures tab for nodes, allowed eras and time remaining.", evidence: [wikiEvidence("Void_Fissure"), wikiEvidence("The_Steel_Path")],
    },
    {
        id: "activity:alerts", title: "Alerts & Operations", category: "event", realm: "origin", hostPlanetIds: [],
        sourceIds: ["data:event/gift-from-the-lotus", "data:events/anniversary"],
        access: [{ label: "Navigation's Alerts or event tab", prereqIds: [PR.VORS_PRIZE], note: "Each listing can have its own node and progression requirements." }],
        gameplay: "Run a temporary mission or contribute to a limited Operation. The permanent base node is not a promise that its alert is active.",
        rewards: "Payouts and milestones depend on the specific alert or Operation; ended Operations do not supply live stock.",
        checkInGame: "Read the live Navigation alert/event entry or the current in-game event inbox message.", evidence: [wikiEvidence("Alert"), wikiEvidence("Event")],
    },
    {
        id: "activity:invasions", title: "Invasions", category: "rotation", realm: "origin", hostPlanetIds: [],
        sourceIds: ["data:invasion/rewards", "data:transient/phorid-assassination", "data:transient/fomorian-sabotage", "data:transient/razorback"],
        access: [{ label: "Invasions tab on an accessible node", prereqIds: [PR.ACTIVITY_INVASIONS] }],
        gameplay: "Choose a side and complete the required runs before the invasion resolves. Invasion progress can trigger separate Fomorian and Razorback attacks.",
        rewards: "The eligible side's Battle Pay arrives after resolution. Phorid, Fomorian and Razorback rewards are separate tables.",
        checkInGame: "Use the Invasions tab to see sides, progress, remaining requirements and fleet events.", evidence: [wikiEvidence("Invasion"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:sortie", title: "Sortie", category: "rotation", realm: "origin", spoilerPrereqId: PR.WAR_WITHIN, hostPlanetIds: [],
        sourceIds: ["data:sortie"], access: [{ label: "Navigation Sortie entry", prereqIds: [PR.ACTIVITY_SORTIES], note: RANK_30_FRAME }],
        gameplay: "Clear three missions in order with a different modifier on each. The War Within, MR5 and Oro are additional progression gates tracked by Sortie access.",
        rewards: "One daily completion reward, not a unique payout for each of the three stages.",
        checkInGame: "Open the Sortie panel for the current mission chain, restrictions and timer.", evidence: [wikiEvidence("Sortie"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:archon-hunt", title: "Archon Hunts", category: "weekly", realm: "origin", spoilerPrereqId: PR.NEW_WAR, hostPlanetIds: [],
        sourceIds: ["data:key/archon-amar", "data:key/archon-boreal", "data:key/archon-nira"],
        access: [{ label: "Archon Hunt in Navigation", prereqIds: [PR.VEILBREAKER, PR.SYSTEM_RANK30_WARFRAME], note: RANK_30_FRAME }],
        gameplay: "Clear the week's three linked missions, including the final Archon encounter, with limited revives and gear restrictions.",
        rewards: "An Archon Shard and a separate weekly bonus reward.",
        checkInGame: "Check Navigation's Archon Hunt tab for the current Archon, chain and completion status.", evidence: [patchEvidence("32-0-0"), wikiEvidence("Archon_Hunt"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:arbitrations", title: "Arbitrations", category: "rotation", realm: "origin", hostPlanetIds: [],
        sourceIds: ["data:transient/arbitrations", "data:enemymod/arbitration-shield-drone", "data:vendor/arbitrations/galatea"],
        access: [{ label: "Navigation Arbitration entry", prereqIds: [PR.ACTIVITY_ARBITRATIONS], note: RANK_30_FRAME }],
        gameplay: "Defeat protective Arbitration Shield Drones and survive the endless mission. A downed squadmate requires the Arbitration-specific revival process.",
        rewards: "Rotation rewards and Vitus Essence for Arbitration Honors. The Pluto → Eris Junction task (\"Equip a Focus Lens\") is the progression gate; a full Star Chart clear (Steel Path's unlock rule) is not required.",
        checkInGame: "Read the Arbitration listing in Navigation for its mission, equipment boosts and remaining time.", evidence: [patchEvidence("39-0-0"), wikiEvidence("Arbitrations"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:nightmare-missions", title: "Nightmare Missions", category: "rotation", realm: "origin", hostPlanetIds: [],
        sourceIds: ["data:transient/nightmare-mode-rewards"], access: [{ label: "Nightmare overlay on a completed eligible planet", prereqIds: [PR.ACTIVITY_NIGHTMARE] }],
        gameplay: "Complete the selected mission with a Nightmare modifier. The unlock is per planet; clearing one region does not unlock the mode everywhere.",
        rewards: "Nightmare mods from the mission's difficulty tier. Nightmare Granum Void is unrelated.",
        checkInGame: "Look for Nightmare listings on completed planets and inspect the mission's modifier in Navigation.", evidence: [wikiEvidence("Nightmare_Mode"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:steel-path-incursions", title: "Steel Path Incursions", category: "rotation", realm: "origin", hostPlanetIds: [],
        sourceIds: ["data:activity/steel-path/incursions", "data:vendor/steel-path/teshin"],
        access: [{ label: "Steel Path Incursions in Navigation", prereqIds: [PR.ACTIVITY_STEEL_PATH] }],
        gameplay: "Run rotating daily Incursions on the Steel Path. Use the separate chart variant; the Normal mission's completion and eligibility rules are not interchangeable.",
        rewards: "Incursion Steel Essence and any eligible Acolyte rewards. Spend Essence through Teshin's Steel Path Honors.",
        checkInGame: "Switch Navigation to Steel Path and inspect the Incursions list; check Teshin for actual offers.", evidence: [wikiEvidence("The_Steel_Path"), patchEvidence("29-5-0")],
    },
    {
        id: "activity:tau-steel-path", title: "Tau Steel Path & Incursions", category: "rotation", realm: "tau", hostPlanetIds: ["region:tau_fornax", "region:tau_perita"],
        sourceIds: ["data:activity/steel-path/incursions", "data:activity/steel-path/fornax-bounties"],
        access: [{ label: "Tau Navigation Steel Path switch", kind: "steel-path", prereqIds: [PR.TAU_QUEST, PR.ACTIVITY_STEEL_PATH] }],
        gameplay: "Unlock the Origin System Steel Path; an Origin Steel Path full clear is not required. Perita's Steel Path missions keep their sequential unlock order. The Hokra Brothers replace ordinary Acolytes in Tau.",
        rewards: "Steel Essence, Arcanes from Hokra and separate Fornax Steel Path bounty rewards. None of those imply a particular live Incursion.",
        checkInGame: "Enable Steel Path in Tau Navigation and view the Incursions list, or use the difficulty option at a Fornax bounty giver.", evidence: [TAU],
    },
    {
        id: "activity:kuva-siphons", title: "Kuva Siphons & Floods", category: "rotation", realm: "origin", spoilerPrereqId: PR.WAR_WITHIN, hostPlanetIds: [],
        sourceIds: ["data:activity/kuva-siphon", "data:activity/kuva-flood", "data:transient/kuva-siphon", "data:transient/kuva-flood"],
        access: [{ label: "Kuva missions in Navigation", prereqIds: [PR.WAR_WITHIN], conditions: [{ type: "mastery_rank", value: 5 }] }],
        gameplay: "Find the Siphon during the underlying mission and destroy incoming Kuva clouds before it absorbs them. Floods are the higher-level variant.",
        rewards: "Kuva for the Siphon objective and separate mission completion rewards, including chances at Requiem relics.",
        checkInGame: "Check the Navigation Kuva mission list near the moving Fortress for active Siphon and Flood nodes.", evidence: [wikiEvidence("Kuva_Siphon"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:syndicate-missions", title: "Syndicate Missions", category: "rotation", realm: "origin", hostPlanetIds: RELAY_PLANETS, hostNodeIds: RELAY_NODES,
        sourceIds: ["data:syndicate/arbiters-medallions", "data:syndicate/cephalon-suda-medallions", "data:syndicate/new-loka-medallions", "data:syndicate/perrin-sequence-medallions", "data:syndicate/red-veil-medallions", "data:syndicate/steel-meridian-medallions"],
        access: [{ label: "Navigation's Syndicate tab", note: "Available missions depend on rank with the six pledge syndicates. Your local rank and the active mission both matter." }],
        gameplay: "Complete daily missions for a faction and search eligible tiles for its medallions. A medallion is distinct from automatic Standing granted by affinity.",
        rewards: "Mission Standing and medallions to redeem with the corresponding Syndicate.",
        checkInGame: "Open the Syndicate mission tab in Navigation and check which factions have offered you jobs.", evidence: [wikiEvidence("Syndicate_Mission"), wikiEvidence("Syndicate_Medallion")],
    },
    {
        id: "activity:nightwave", title: "Nightwave", category: "rotation", realm: "origin", hostPlanetIds: [],
        sourceIds: ["data:nightwave/rank-reward", "data:nightwave/cred-offerings"], access: [{ label: "Nightwave screen", prereqIds: [PR.ACTIVITY_NIGHTWAVE] }],
        gameplay: "Finish active Acts across game modes for Nightwave progress rather than launching a dedicated completion node.",
        rewards: "Rank rewards and Cred for rotating Cred Offerings. Prior series' rewards are not a live offer list.",
        checkInGame: "Open Nightwave to compare active Acts, the series track and the current Cred shop.", evidence: [wikiEvidence("Nightwave")],
    },
    {
        id: "activity:baro-ki-teer", title: "Baro Ki’Teer", category: "vendor", realm: "origin", hostPlanetIds: RELAY_PLANETS, hostNodeIds: RELAY_NODES,
        sourceIds: ["data:baro/void-trader"], access: [{ label: "Baro's announced relay during the visit", kind: "vendor", prereqIds: [PR.HUB_RELAY], note: "The announced relay may have a separate Mastery Rank requirement." }],
        gameplay: "Trade Prime parts at a Ducat kiosk, then spend Ducats and Credits at Baro's stall.",
        rewards: "Rotating wares such as Primed Mods, cosmetics and weapons. Past catalog routes are not proof of this visit's inventory.",
        checkInGame: "Check the Void Trader marker or Ducat kiosk for arrival; browse Baro at the announced relay for this visit's inventory.", evidence: [wikiEvidence("Baro_Ki%27Teer")],
    },
    {
        id: "activity:prime-resurgence", title: "Prime Resurgence", category: "vendor", realm: "origin", hostPlanetIds: ["planet:mars"], hostNodeIds: ["node:hub/mars/maroos-bazaar"],
        sourceIds: ["data:vendor/relay/varzia"], access: [{ label: "Varzia at Maroo's Bazaar or the Market's Prime Resurgence view", kind: "vendor" }],
        gameplay: "Spend Aya on available Prime Resurgence relics and use Regal Aya for the separate direct purchase route.",
        rewards: "Rotating relics and direct offers; past rotations are not a current availability guarantee.",
        checkInGame: "Check Varzia or the Market for the current lineup and timer.", evidence: [wikiEvidence("Prime_Resurgence")],
    },
    {
        id: "activity:the-index", title: "The Index: Endurance", category: "mission", realm: "origin", nodeId: "node:mr/neptune/the-index-endurance", hostPlanetIds: ["planet:neptune"],
        sourceIds: ["data:node/neptune/the-index-endurance-low-risk", "data:node/neptune/the-index-endurance-medium-risk", "data:node/neptune/the-index-endurance-high-risk"],
        access: [{ label: "The Index on Neptune", prereqIds: [PR.ACTIVITY_INDEX], note: "Select a risk tier and pay its Credit stake." }],
        gameplay: "Collect and bank Index points to beat the Corpus. Holding points gives a turn-in bonus but increases Financial Stress.",
        rewards: "Credits based on stake and outcome, plus enemy drops. The three risk choices share one chart destination.",
        checkInGame: "Select The Index on Neptune and review the chosen stake, goal and payout before confirming.", evidence: [wikiEvidence("The_Index"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:rathuum", title: "Rathuum", category: "mission", realm: "origin", hostPlanetIds: ["planet:sedna"],
        hostNodeIds: ["node:mr/sedna/nakki", "node:mr/sedna/yam", "node:mr/sedna/vodyanoi"],
        sourceIds: ["data:node/sedna/nakki", "data:node/sedna/yam", "data:node/sedna/vodyanoi"],
        access: [{ label: "Sedna Arena nodes", prereqIds: [PR.JUNCTION_SEDNA_ERIS], note: "Higher tiers have Judgement Point entry requirements." }],
        gameplay: "Fight Executioners in a score race. Higher ranks increase enemy difficulty, and points earned here are also used for the Kela De Thaym fight.",
        rewards: "Judgement Points and Executioner drops; Kela's reward table belongs to her separate Assassination.",
        checkInGame: "Inspect Nakki, Yam, Vodyanoi or Merrow on Sedna for their entry requirements and payouts.", evidence: [wikiEvidence("Rathuum"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:dark-sectors", title: "Dark Sectors", category: "mission", realm: "origin",
        hostPlanetIds: ["planet:earth", "planet:venus", "planet:mars", "planet:phobos", "planet:ceres", "planet:jupiter", "planet:europa", "planet:saturn", "planet:uranus", "planet:neptune", "planet:pluto", "planet:sedna", "planet:eris"],
        sourceIds: [],
        access: [{ label: "An unlocked Dark Sector node", prereqIds: [PR.VORS_PRIZE] }],
        gameplay: "Play endless missions against the Infested. The underlying mission mode varies by node; bonuses do not carry over to other missions on the planet.",
        rewards: "Node-specific Credit, resource drop chance and Affinity bonuses. The exact weapon class bonus and reward rotations depend on the selected node.",
        checkInGame: "Hover the Dark Sector node and inspect the listed bonuses before selecting your weapons.", evidence: [wikiEvidence("Dark_Sectors#Locations"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:defection", title: "Defection", category: "mission", realm: "origin", hostPlanetIds: ["planet:phobos", "planet:saturn", "planet:neptune"],
        hostNodeIds: ["node:mr/phobos/memphis", "node:mr/saturn/caracol", "node:mr/neptune/yursa"],
        sourceIds: ["data:node/phobos/memphis", "data:node/saturn/caracol", "data:node/neptune/yursa"],
        access: [{ label: "An accessible Defection node", prereqIds: [PR.ACTIVITY_DEFECTION] }],
        gameplay: "Escort groups of defectors through Infested territory. Power medical stations and keep defectors alive through evacuation.",
        rewards: "Rotation rewards including the Harrow Systems blueprint; check the exact rotation on the chosen node.",
        checkInGame: "Select Memphis, Caracol or Yursa in Navigation.", evidence: [wikiEvidence("Defection"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:infested-salvage", title: "Infested Salvage", category: "mission", realm: "origin", nodeId: "node:mr/eris/oestrus", hostPlanetIds: ["planet:eris"],
        sourceIds: ["data:node/eris-mortem/oestrus"], access: [{ label: "Oestrus, Eris", prereqIds: [PR.JUNCTION_PLUTO_SEDNA] }],
        gameplay: "Gather Antiserum and sustain the vaporizers to keep decryption consoles working and protect your armor.",
        rewards: "Endless rotation rewards include Nidus component blueprints. The main Nidus blueprint is a separate quest route.",
        checkInGame: "Select Oestrus on Eris and check the chosen difficulty's mission card.", evidence: [wikiEvidence("Infested_Salvage"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:mirror-defense", title: "Mirror Defense", category: "mission", realm: "origin", nodeId: "node:mr/mars/tyana-pass", hostPlanetIds: ["planet:mars"],
        sourceIds: ["data:node/mars/tyana-pass"], access: [{ label: "Tyana Pass on Mars", prereqIds: [PR.HEART_OF_DEIMOS], conditions: [{ type: "mastery_rank", value: 3 }] }],
        gameplay: "Alternate between defending two targets and gather their crystals to reinforce them. The laboratories' Mirror Defense variant uses a different set of objectives and drops.",
        rewards: "Citrine and weapon rewards, with Rania's and Belric's crystals used for separate exchanges.",
        checkInGame: "Select Tyana Pass for its reward pool; check Otak in the Necralisk for Crystal Fragment wares.", evidence: [patchEvidence("32-3-0"), wikiEvidence("Mirror_Defense"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:conjunction-survival", title: "Conjunction Survival", category: "mission", realm: "origin", spoilerPrereqId: PR.WAR_WITHIN,
        hostPlanetIds: ["region:lua"], hostNodeIds: ["node:mr/lua/yuvarium", "node:mr/lua/circulus"],
        sourceIds: ["data:node/lua/yuvarium", "data:node/lua/circulus", "data:node/lua/yuvarium-extra", "data:node/lua/circulus-extra"],
        access: [{ label: "Yuvarium or Circulus on Lua", prereqIds: [PR.WAR_WITHIN] }],
        gameplay: "Maintain life support and counter the Thrax that appear between rotations. Follow the Lone Guardian's aura for its temporary buff and use a Necramech where available.",
        rewards: "Lua Thrax Plasm and separate rotations for each node, including Voruna and weapon rewards.",
        checkInGame: "Select Yuvarium or Circulus for its difficulty and rewards; vendor exchanges have separate progression requirements.", evidence: [patchEvidence("32-2-0"), wikiEvidence("Survival#Conjunction_Survival"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:ascension", title: "Ascension", category: "mission", realm: "origin", spoilerPrereqId: PR.JADE_SHADOWS, nodeId: "node:mr/uranus/brutus", hostPlanetIds: ["planet:uranus"],
        sourceIds: ["data:activity/ascension", "data:node/uranus/brutus", "data:vendor/earth/ordis/vestigial-motes"],
        access: [{ label: "Brutus on Uranus", prereqIds: [PR.JADE_SHADOWS] }],
        gameplay: "Collect energy to power an elevator and escort its capsule to extraction. Sisters Beacons can add a bonus confrontation.",
        rewards: "Jade and weapon parts plus Vestigial Motes for Ordis. Event-only Volatile Motes are not permanent Ascension rewards.",
        checkInGame: "Choose Brutus in Navigation or browse the Vestigial Mote exchange at the Drifter's Camp.", evidence: [patchEvidence("36-0-0"), wikiEvidence("Ascension"), DROP_TABLE_EVIDENCE],
    },
    {
        id: "activity:abyssal-zone", title: "Abyssal Zone", category: "mission", realm: "origin", hostPlanetIds: ["planet:ceres"],
        sourceIds: ["data:key/abyssal-beacon", "data:abyssal-zone/dagath", "data:activity/steel-path/abyssal-zone"],
        access: [{ label: "Abyssal Zone on Ceres with an Abyssal Beacon", prereqIds: [PR.ACTIVITY_ABYSSAL_ZONE], note: "Obtain a Beacon from a main Syndicate at Rank 2; only the player starting the mission needs to spend one." }],
        gameplay: "Fight the Infested and carry an Abyssal Defixio to extraction. The object imposes a personal debuff while carried.",
        rewards: "Vainthorn used to craft Dagath and Dorrclave; acquire the blueprints from Dagath's Hollow separately.",
        checkInGame: "Check Syndicate offerings for a Beacon and look for the Abyssal Zone on Ceres once a Beacon is available.", evidence: [patchEvidence("34-0-0"), wikiEvidence("Abyssal_Zone")],
    },
];

/** Apply before filtering by text, building suggestions, or rendering an inspector. */
export function isStarChartActivityVisible(
    activity: StarChartActivity,
    completedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection = true,
): boolean {
    if (!spoilerProtection) return true;
    const { realm, spoilerPrereqId } = activity;
    return ((realm !== "tau" && realm !== "duviri") || canRevealSpoilerRegion(realm, completedPrereqs, true))
        && !isSpoilerPrereqConcealed(spoilerPrereqId, true, completedPrereqs);
}

/** With a node selected, use only precise node/host associations, not every activity in that region. */
export function getStarChartActivitiesForLocation(
    planetId: string,
    nodeId: string | undefined,
    completedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection = true,
): readonly StarChartActivity[] {
    return STAR_CHART_ACTIVITIES.filter(activity => isStarChartActivityVisible(activity, completedPrereqs, spoilerProtection)
        && (nodeId ? activity.nodeId === nodeId || activity.hostNodeIds?.includes(nodeId) : activity.hostPlanetIds.includes(planetId)));
}

/** Rank and Forma belong to the currently equipped Warframe, not a weapon or any frame in inventory. */
export function isEliteSanctuaryLoadoutEligible(warframeRank: number, masteryRank: number, warframeFormaCount: number): boolean {
    return warframeRank >= 30 || masteryRank >= 30 && warframeFormaCount >= 1;
}

/** A zone is not itself a reward checkpoint until every second zone is completed. */
export function getSanctuaryOnslaughtRotation(completedZones: number): "A" | "B" | "C" | undefined {
    if (completedZones <= 0 || completedZones % 2 !== 0) return undefined;
    const cycle = completedZones % 8;
    return cycle === 0 ? "C" : cycle === 6 ? "B" : "A";
}
