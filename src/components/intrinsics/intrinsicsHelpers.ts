export type IntrinsicSkill = {
    key: string;
    label: string;
    description: string;
    color: string;
    ranks: string[];
};

export type IntrinsicsMode = "proxima" | "duviri";

const RAILJACK_SKILLS: IntrinsicSkill[] = [
    {
        key: "LPS_PILOTING",
        label: "Piloting",
        description: "The Piloting Intrinsics enhances the player's speed and maneuverability while in the Railjack's Pilot seat.",
        color: "blue",
        ranks: [
            "Boost — Hold Shift to boost Engine Speed. Firing pilot guns interrupts boosting.",
            "Vector Maneuver — Tap Shift to burst Directional Thrusters.",
            "Vectored Evasion — Nearby enemy projectiles lose lock-on during Vector Maneuver.",
            "Drift Maneuver — During Vector, press & hold Shift to drift in any direction.",
            "Boosted Scavenger — 3× loot pickup radius while boosting/drifting/dodging. Hidden derelicts marked.",
            "Ram Jammer — 25% chance to jam an incoming Ramsled's targeting, causing it to overshoot and explode.",
            "Necramech Haste — Necramech movement speed +10% (also applies outside Empyrean).",
            "Aeronaut — Archwing speed +20% (also applies outside Empyrean).",
            "Ramming Speed — Incoming damage reduced by 25%. Ramming enemies while Boosting deals 2,000 Impact damage.",
            "Railjack Blink — Double-tap Space to instantly translate the Railjack 1,000m forward, leaving turbulence that slows nearby enemies.",
        ],
    },
    {
        key: "LPS_GUNNERY",
        label: "Gunnery",
        description: "The Gunnery Intrinsics enhances the user's performance of the Railjack's Turrets.",
        color: "orange",
        ranks: [
            "Target Sync — Target lead indicators and ordnance lock-on. Crewship projectiles also lock onto targets.",
            "Phantom Eye — Swivel Turrets gain full 360° combat engagement with no movement restrictions.",
            "Archwing Slingshot — High-velocity Archwing deployment (range 1,850m). Penetrates crewship hulls, depositing Tenno inside.",
            "Archwing Fury — Archwing attraction range +25m, melee range +0.75m, damage +20% (applies outside Empyrean).",
            "Necramech Fury — Necramech gun damage +20% (also applies outside Empyrean).",
            "Cold Trigger — Turret heat accretion reduced by 20%.",
            "Advanced Gunnery — Overheat recovery time reduced by 50%. Slingshot range extended by 50%.",
            "Vengeful Archwing — Archwing damage +25%, ability strength/range/efficiency all +20% (applies outside Empyrean, including Landscapes).",
            "Flush Heat Sinks — Reloading overheated weapons cools them to 0 in 0.5 seconds.",
            "Reflex Aim — Aim snaps turrets to nearest lead indicator for 3s, but turret overheats 20% faster. Many players stop at R9 because the auto-aim behavior is often considered annoying and counterproductive.",
        ],
    },
    {
        key: "LPS_ENGINEERING",
        label: "Engineering",
        description: "The Engineering Intrinsics enhances Omni repair and Resource Forge crafting.",
        color: "green",
        ranks: [
            "Applied Omni — Accelerated hazard suppression and hull repair. Timed repair circle for instant repair.",
            "Rapid Support — Air Support Charges cooldown reduced by 50% (to 5 minutes, also outside Empyrean).",
            "Ordnance Forge — Unlocks ability to craft Ordnance at the Resource Forge mid-mission.",
            "Dome Charge Forge — Unlocks ability to craft Dome Charges at the Resource Forge mid-mission.",
            "Optimized Forge — Forge yields +25%. Unlocks crafting Hull Restores at the Forge.",
            "Forge Accelerator — Forge processing speed +25% (cooldown reduced to 2 min 15 sec).",
            "Full Optimization — Further Forge yields +25% (total +50% with Optimized Forge).",
            "Vigilant Archwing — Archwing health/shields/armor all +30% (also applies outside Empyrean).",
            "Vigilant Necramech — Necramech health/shields both +25% (also applies outside Empyrean).",
            "Anastasis — Remotely repair onboard hazards via the Tactical Menu. Spawns a repair drone (5 sec). Cannot be used during an active Electrical Hazard.",
        ],
    },
    {
        key: "LPS_TACTICAL",
        label: "Tactical",
        description: "The Tactical Intrinsics grants access to the Railjack's Tactical Menu, allowing players to deploy various remote effects as well as teleport from outside and within the vessel.",
        color: "purple",
        ranks: [
            "Tactical System — Deploy Tactical Mods and access crew tracking via Tactical Menu (L). Shows Railjack map, teammate positions, health and shields.",
            "Ability Kinesis & Overseer — Remotely activate crewmates' Warframe abilities from Tactical Menu. View from other players' perspectives.",
            "Command Link — Fast-travel within the Railjack (Bridge, Archwing exits, Turrets, Slingshot, Forge). Issue scripted mission commands to crew.",
            "Recall Warp — Omni gear teleports you back aboard from anywhere after 5 seconds.",
            "Deploy Necramechs — Use Necramech Summon in grounded combat within Railjack missions.",
            "Tactical Efficiency — Battle Mod energy consumption reduced by 25%.",
            "Tactical Response — Tactical Mod cooldown reduced by 20%.",
            "Archwing Tactical Blink & Necramech Cooldown — Archwing Blink cooldown −25%, Necramech summon cooldown −25% (also applies outside Empyrean).",
            "Swift Tactics — Further reduces Tactical Mod cooldown by 20% (combined 36% with Rank 7, stacks multiplicatively).",
            "Join Warp — Warp from ship to a crew member's last location after 5 seconds.",
        ],
    },
    {
        key: "LPS_COMMAND",
        label: "Command",
        description: "The Command Intrinsic affects the Railjack's number of Crew and allows assigning bonus stats to them.",
        color: "amber",
        ranks: [
            "1st Crew Member — Unlocks first crew slot. Hire crew from Ticker in Fortuna.",
            "Competency Gain — Assign 1 competency point to crew members.",
            "2nd Crew Member — Unlocks second crew slot.",
            "Competency Gain — Assign 1 additional competency point to crew members.",
            "3rd Crew Member — Unlocks third crew slot.",
            "Competency Gain — Assign 1 additional competency point to crew members.",
            "Competency Retraining — Redistribute previously assigned competency points.",
            "Unusual Crewmates — Converted Liches become available as crew (Defender role only, no weapons/systems/competency).",
            "On Call — Designate one crew member to be summoned in non-Railjack missions for up to 3 minutes (10 min cooldown, infinite uses).",
            "Elite Crewmates — Stronger crew available from Ticker with 2 extra competency points and a unique random trait.",
        ],
    },
];

const RAILJACK_SKILLS_IN_GAME_ORDER = [
    "LPS_TACTICAL",
    "LPS_PILOTING",
    "LPS_GUNNERY",
    "LPS_ENGINEERING",
    "LPS_COMMAND",
].map((key) => {
    const skill = RAILJACK_SKILLS.find((candidate) => candidate.key === key);
    if (!skill) throw new Error(`Missing Railjack intrinsic data for ${key}`);
    return skill;
});

const RAILJACK_COST_PER_RANK = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];

const DUVIRI_SKILLS: IntrinsicSkill[] = [
    {
        key: "LPS_DRIFT_COMBAT",
        label: "Combat",
        description: "The Combat Intrinsics strengthens the Drifter's fighting prowess in Duviri.",
        color: "rose",
        ranks: [
            "Deadly Decrees — Each active Decree grants +10% damage (additive with Serration/Hornet Strike, affects some Warframe abilities).",
            "Adrenaline Surge — In Duviri, Restorative boosts movement speed for 5 seconds.",
            "Transference Sync — Unlock Transference Surge: briefly summon a Warframe in Duviri (press 5 when bar is full, lasts 10 seconds).",
            "Swifter Strike — In Duviri, Drifter Power Strike cooldown reduced by 30%.",
            "Swifter Abilities — In Duviri, Drifter ability cooldown reduced by 20% (Restorative: 12s, Smoke Screen: 48s).",
            "Neural Pulse — Guiding Hand exposes a weakpoint on enemies for 10s. Hitting a weakpoint deals 3× damage.",
            "Weaponmaster — In Duviri, weapon critical hit chance +20% additively (also affects Warframes).",
            "Transference Synergy — Transference Surge duration +50% (increased to 15 seconds).",
            "Muscle Mass — Drifter deals +25% damage. In the Origin System, both Drifter and Operator receive this boost.",
            "Overpowering Abilities — In Duviri, using an Ability increases damage by 150% for 3 seconds.",
        ],
    },
    {
        key: "LPS_DRIFT_RIDING",
        label: "Riding",
        description: "The Riding Intrinsics allows the use of Kaithe riding and provides beneficiary effects while aboard the steed.",
        color: "cyan",
        ranks: [
            "Summon Kaithe — Tap 1 to summon your Kaithe. (Required during The Duviri Paradox quest.)",
            "Cavalier Strength — Increased resistance to being dismounted by enemies.",
            "Hoof Stomp — Press 3 while riding to command your Kaithe to stomp, knocking back enemies and reducing their armor.",
            "Fast Travel — Use the map to fast travel to central Duviri locations and Materliths.",
            "Smooth Path — Plants and rocks are marked on the map when riding your Kaithe.",
            "Steadfast Dismount — Press 4 while riding to dismount and gain 150 Overguard (150 second cooldown).",
            "Endurance Racer — Reduce cooldown between dashes.",
            "Unique Identity — Name your Kaithe.",
            "Equestrian Bond — Receive Kaithe Summon for Origin System Open World missions.",
            "Herd Travel — Use the map to fast travel to other Drifters.",
        ],
    },
    {
        key: "LPS_DRIFT_OPPORTUNITY",
        label: "Opportunity",
        description: "The Opportunity Intrinsics unlocks more available Warframe, weapon, and Decree selections within Duviri.",
        color: "amber",
        ranks: [
            "Expanded Decrees — Decree selections offer one additional option (3 → 4 choices).",
            "Expanded Arsenal — Gain two additional weapon choices in Teshin's Cave (4 → 6 options).",
            "Lucky Opener — Gain a free Decree when you enter Duviri.",
            "Warframe Abundance — One additional Warframe option in Teshin's Cave (3 → 4). Also enables preview of offerings in the Star Chart.",
            "Treasure Finder — +50% chance to receive Rare Decrees.",
            "Fresh Hand — Discard offered Decrees and get a new selection, up to 3 times per Duviri visit.",
            "Maximized Arsenal — Two more weapon choices in Teshin's Cave (further increases to 8 options).",
            "Warframe Diversity — One more Warframe option in Teshin's Cave (further increases to 5 options).",
            "High Value Vendor — Acrithis's stock now includes one Arcane per day. Steel Path Circuit also allows a Riven Mod or Kuva.",
            "Stranger in Black — An unlikely ally occasionally appears in Teshin's Cave. Unlocks Stalker as a playable Warframe option.",
        ],
    },
    {
        key: "LPS_DRIFT_ENDURANCE",
        label: "Endurance",
        description: "The Endurance Intrinsics bolsters the Drifter's survivability in Duviri.",
        color: "green",
        ranks: [
            "Fortifying Decrees — Each active Decree grants +25 Health to Drifter (also affects Warframes).",
            "Restorative Decree — Gaining a Decree fully restores Health and Energy (also affects Warframes).",
            "Determination — One additional Revive available in Duviri (also affects Warframes).",
            "Deft Defender — Parry grants +25 Health. Precise Parry grants +50 Health.",
            "Born Survivor — +50% additional Health.",
            "Precision Power — On Precise Parry, gain extra charge for Transference Surge.",
            "Sharpshooter's Bounty — Landing a headshot restores +10 Health/s for 5s (also affects Warframes).",
            "Tenacity — One additional Revive available in Duviri (also affects Warframes).",
            "Tough As Old Boots — Gain +5 Health/s as Drifter. In the Origin System, both Drifter and Operator receive this boost.",
            "Cheat Death — Fatal damage leaves you at 20% Health and invulnerable for 3 seconds (200s cooldown, also affects Warframes).",
        ],
    },
];

const DUVIRI_COST_PER_RANK = [20, 25, 30, 45, 65, 90, 125, 160, 205, 255];

export const COLOR_MAP: Record<string, { bar: string; text: string; border: string; bg: string; hex: string }> = {
    blue:   { bar: "bg-blue-500",   text: "text-blue-300",   border: "border-blue-700/50",   bg: "bg-blue-950/20", hex: "#60a5fa" },
    orange: { bar: "bg-orange-500", text: "text-orange-300", border: "border-orange-700/50", bg: "bg-orange-950/20", hex: "#fb923c" },
    green:  { bar: "bg-green-500",  text: "text-green-300",  border: "border-green-700/50",  bg: "bg-green-950/20", hex: "#4ade80" },
    purple: { bar: "bg-purple-500", text: "text-purple-300", border: "border-purple-700/50", bg: "bg-purple-950/20", hex: "#c084fc" },
    amber:  { bar: "bg-amber-500",  text: "text-amber-300",  border: "border-amber-700/50",  bg: "bg-amber-950/20", hex: "#fbbf24" },
    cyan:   { bar: "bg-cyan-500",   text: "text-cyan-300",   border: "border-cyan-700/50",   bg: "bg-cyan-950/20", hex: "#22d3ee" },
    rose:   { bar: "bg-rose-500",   text: "text-rose-300",   border: "border-rose-700/50",   bg: "bg-rose-950/20", hex: "#fb7185" },
};

export const MAX_RANK = 10;

export function getIntrinsicModeData(mode: IntrinsicsMode) {
    return mode === "proxima"
        ? {
            title: "Railjack Intrinsics",
            warning: "Intrinsic investments cannot be reset — choose carefully.",
            skills: RAILJACK_SKILLS_IN_GAME_ORDER,
            costPerRank: RAILJACK_COST_PER_RANK,
        }
        : {
            title: "Duviri Intrinsics",
            warning: "Intrinsic investments cannot be reset — choose carefully.",
            skills: DUVIRI_SKILLS,
            costPerRank: DUVIRI_COST_PER_RANK,
        };
}

export function getCumulativeCost(costPerRank: number[], rank: number) {
    return costPerRank.slice(0, rank).reduce((sum, cost) => sum + cost, 0);
}

export function getTotalCost(costPerRank: number[]) {
    return costPerRank.reduce((sum, cost) => sum + cost, 0);
}
