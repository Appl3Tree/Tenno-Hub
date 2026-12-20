import type { HandbookMyth } from "./handbookTypes";

export const HANDBOOK_MYTHS: readonly HandbookMyth[] = [
    // ── Damage & Modding ─────────────────────────────────────────────────────
    {
        id: "myth-gunco-additive-vs-multiplicative",
        domain: "Damage & Modding",
        myth: "Condition Overload, Galvanized Aptitude, and Galvanized Shot always stack additively with Serration or Hornet Strike.",
        reality:
            "On hitscan and continuous-beam weapons they are additive to base damage (+dmg%), so stacking Serration gives diminishing returns. However, on many non-hitscan projectile weapons, the direct-hit projectile applies GunCO multiplicatively to base damage, while radial AoE explosions ignore GunCO completely.",
        edgeCases:
            "Radial explosions from launchers (Kuva Bramma, Zarr) get zero GunCO bonus, whereas direct projectile hits on weapons like Phenmor, Laetum, or Boltor Incarnon multiply against base damage mods. Verify your weapon's projectile vs radial split in the Build Planner.",
        keywords: ["condition overload", "galvanized aptitude", "galvanized shot", "galvanized savvy", "gunco", "serration", "additive", "multiplicative", "projectile"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Condition Overload (Mechanic)", url: "https://wiki.warframe.com/w/Condition_Overload_(Mechanic)" },
            { label: "Galvanized Aptitude", url: "https://wiki.warframe.com/w/Galvanized_Aptitude" },
        ],
    },
    {
        id: "myth-faction-bane-double-dip",
        domain: "Damage & Modding",
        myth: "Faction Bane mods (like Primed Bane of Grineer) are just a flat +55% damage boost comparable to adding another elemental mod.",
        reality:
            "Faction damage is its own separate multiplicative bucket, and damaging status procs (Heat, Slash, Toxin, Electricity, Gas) apply the Faction multiplier twice: once on the hit that creates the proc, and again on every status tick (1.55 × 1.55 = 2.4025× total DoT).",
        edgeCases:
            "Rhino's Roar uses the exact same Faction-damage bucket, so Roar stacks additively with Bane mods rather than multiplying them. Against Corrupted/Orokin or Murmur, matching the specific Bane mod still double-dips.",
        keywords: ["bane", "faction", "roar", "double dip", "status", "dot", "multiplicative", "primed bane"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Faction Damage Mods", url: "https://wiki.warframe.com/w/Faction_Damage_Mods" },
            { label: "Roar", url: "https://wiki.warframe.com/w/Roar" },
        ],
    },
    {
        id: "myth-heat-inherit",
        domain: "Damage & Modding",
        myth: "Refreshing an enemy's Heat proc with a weaker primer weapon dilutes or overwrites your main weapon's stronger Heat ticks.",
        reality:
            "Heat stacks indefinitely, refreshes duration on every new proc, and every subsequent Heat proc inherits the Heat elemental mod% and Faction mod% of the very first active Heat proc on that target while keeping each hit's own base damage, crit, and multishot.",
        edgeCases:
            "This 'Heat Inherit' mechanic means priming an enemy first with a high-Heat + Faction-modded secondary (such as Epitaph or Nukor) boosts every Heat proc your primary or exalted weapon adds until the Heat stack expires.",
        keywords: ["heat inherit", "heat", "primer", "status", "duration", "refresh", "faction"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Heat Damage", url: "https://wiki.warframe.com/w/Damage/Heat_Damage" },
            { label: "Priming", url: "https://wiki.warframe.com/w/Priming" },
        ],
    },
    {
        id: "myth-slash-vs-toxin",
        domain: "Damage & Modding",
        myth: "Slash and Toxin procs both ignore Armor and Shields completely.",
        reality:
            "Slash Bleed deals True damage that bypasses Armor, but it is still absorbed by Shields. Conversely, Toxin damage and Toxin status procs bypass Shields directly into Health, but are still reduced by Armor.",
        edgeCases:
            "Use Slash (often paired with Viral) against heavily armored Grineer; use pure Toxin against Corpus with massive Shield pools to bypass Shield Gating entirely. Note that enemy Overguard blocks both Health-bypass shortcuts until broken.",
        keywords: ["slash", "bleed", "toxin", "armor", "shields", "true damage", "bypass"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Slash Damage", url: "https://wiki.warframe.com/w/Damage/Slash_Damage" },
            { label: "Toxin Damage", url: "https://wiki.warframe.com/w/Damage/Toxin_Damage" },
        ],
    },
    {
        id: "myth-viral-halves-health",
        domain: "Damage & Modding",
        myth: "Viral status still halves enemy max Health and amplifies damage against Shields and Overguard.",
        reality:
            "Viral no longer halves max Health. Instead, it amplifies Health damage only by +100% at 1 stack and +25% per additional stack up to +325% (4.25×) at 10 stacks. It gives zero bonus against Shields or Overguard.",
        edgeCases:
            "Viral pairs best with Slash (which ignores armor and hits Health) or full armor strip, and shines once Shields/Overguard are stripped by Magnetic or brute force.",
        keywords: ["viral", "health", "shields", "overguard", "325%", "10 stacks", "status"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Viral Damage", url: "https://wiki.warframe.com/w/Damage/Viral_Damage" },
            { label: "Status Effect", url: "https://wiki.warframe.com/w/Status_Effect" },
        ],
    },
    {
        id: "myth-armor-cap-corrosive",
        domain: "Damage & Modding",
        myth: "Enemy armor scales to 99.9% damage reduction in endgame, and 10 Corrosive stacks strip 100% of enemy armor.",
        reality:
            "Since Jade Shadows, enemy Armor is capped at 2,700, which equals a hard cap of 90% damage reduction (10× EHP, never 99%+). Meanwhile, 10 Corrosive stacks strip 80% armor—not 100%. Reaching a full 100% Corrosive strip requires 14 stacks via two Emerald Archon Shards, or Hydroid's passive (which boosts the first stack to 50% and reaches 100% at 10 stacks).",
        edgeCases:
            "Even partial armor strip matters far more after the 2700 cap rework: stripping 80% of 2,700 drops armor to 540, cutting enemy DR from 90% down to ~40.2% under the square-root armor curve.",
        keywords: ["2700", "2,700", "armor", "cap", "90%", "corrosive", "80%", "14 stacks", "emerald", "jade shadows"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Armor", url: "https://wiki.warframe.com/w/Armor" },
            { label: "Corrosive Damage", url: "https://wiki.warframe.com/w/Damage/Corrosive_Damage" },
            { label: "Hydroid Abilities", url: "https://wiki.warframe.com/w/Hydroid/Abilities" },
        ],
    },
    {
        id: "myth-blast-accuracy",
        domain: "Damage & Modding",
        myth: "Blast status only reduces enemy accuracy and is useless for DPS.",
        reality:
            "Blast was reworked into an AoE Detonate status. Each stack detonates after 1.5s for 30% base damage (or immediately on kill). Reaching 10 stacks triggers an instant 5m AoE detonation dealing 300% total base damage across all stacks and resets the stack.",
        edgeCases:
            "High-fire-rate, high-status weapons and beam weapons can rapidly cycle 10-stack Blast detonations for room-clearing AoE damage even on single-target guns.",
        keywords: ["blast", "rework", "10 stacks", "aoe", "detonation", "accuracy"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Blast Damage", url: "https://wiki.warframe.com/w/Damage/Blast_Damage" },
            { label: "Status Effect", url: "https://wiki.warframe.com/w/Status_Effect" },
        ],
    },
    {
        id: "myth-magnetic-corpus-only",
        domain: "Damage & Modding",
        myth: "Magnetic status only works on Corpus Shields and does nothing against Eximus units in other factions.",
        reality:
            "Magnetic amplifies damage against both Shields AND Overguard (+100% at 1 stack up to +325% at 10 stacks), halts enemy Shield regeneration, and triggers an Electric proc (dealing a percentage of max Shield/Overguard as Electric damage) on shield or Overguard break.",
        edgeCases:
            "Magnetic is one of the strongest secondary/primer elements in Steel Path Void Cascade, Disruption, and 1999 missions because Thrax and Eximus Overguard counts as a Magnetic target.",
        keywords: ["magnetic", "overguard", "shields", "eximus", "thrax", "325%", "corpus"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Magnetic Damage", url: "https://wiki.warframe.com/w/Damage/Magnetic_Damage" },
            { label: "Overguard", url: "https://wiki.warframe.com/w/Overguard" },
        ],
    },
    {
        id: "myth-crit-over-100",
        domain: "Damage & Modding",
        myth: "Going above 100% Critical Chance wastes the excess percentage.",
        reality:
            "Every 100% Critical Chance advances to a higher Crit Tier: 1–100% is Yellow (Tier 1), 101–200% is Orange (Tier 2), 201–300% is Red (Tier 3), followed by !, !!, and !!! tiers. Total multiplier scales as 1 + Tier × (Crit Multiplier − 1).",
        edgeCases:
            "Because each tier adds (CD − 1) rather than multiplying the previous tier, boosting Critical Damage (or using Tenacious Bond / Cold stacks) scales multiplicatively across every higher tier.",
        keywords: ["crit", "critical chance", "red crit", "orange crit", "crit tier", "100%"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Critical Hit", url: "https://wiki.warframe.com/w/Critical_Hit" },
        ],
    },
    {
        id: "myth-riven-dispo-shared",
        domain: "Damage & Modding",
        myth: "Riven mods still use varying 1–5 dot weapon Dispositions, so a Prime or Adversary variant rolls weaker stats than its base weapon.",
        reality:
            "Hotfix 44.1.3 retired Riven Disposition entirely. Every weapon and variant (Base, Prime, Kuva, Tenet, Coda, Wraith, Vandal) now shares a normalized 1.20× (●●●●○) multiplier, meaning Riven stats no longer shrink when equipped on a stronger variant.",
        edgeCases:
            "Previously, new Prime or Adversary weapons launched at minimum 0.50× disposition and were rebalanced every Prime Access; after Hotfix 44.1.3, upgrading from a base weapon to its Prime or Adversary version keeps the exact same Riven values.",
        keywords: ["riven", "disposition", "retired", "1.20", "44.1.3", "variant", "prime", "kuva", "tenet"],
        toolLink: { label: "Open Mods →", page: "mods" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Hotfix 44.1.3 Patch Notes", url: "https://www.warframe.com/en/patch-notes/pc/44-1-3" },
            { label: "Riven Mods", url: "https://wiki.warframe.com/w/Riven_Mods" },
        ],
    },
    {
        id: "myth-aura-capacity-rounding",
        domain: "Damage & Modding",
        myth: "An unpolarized Aura slot halves your Aura capacity bonus just like a mismatched polarity.",
        reality:
            "A matching Aura polarity doubles its capacity gain (+7 becomes +14; +9 Steel Charge becomes +18). An unpolarized (blank) Aura slot grants the exact base capacity (+7 stays +7). Only a mismatched polarity penalizes the bonus (~80% rounded down, e.g., +7 becomes +5).",
        edgeCases:
            "Install an Omni Forma (which replaced Aura Forma in Update 38.5) on flexible frames so every Aura polarity counts as matched and doubles capacity.",
        keywords: ["aura", "polarity", "capacity", "steel charge", "omni forma", "forma", "rounding"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Aura", url: "https://wiki.warframe.com/w/Aura" },
            { label: "Omni Forma", url: "https://wiki.warframe.com/w/Omni_Forma" },
        ],
    },

    // ── Defense & Survival ───────────────────────────────────────────────────
    {
        id: "myth-shield-gate-formula",
        domain: "Defense & Survival",
        myth: "Every Warframe gets a flat 1.33s Shield Gate regardless of max shields or whether shields fully recharged.",
        reality:
            "Standard Shield Gating duration scales with the highest shield value reached since your last gate, from 0.33s (≤37 shields) up to 2.5s (≥1,150 shields). Breaking before reaching 100% shields gives a proportionally shorter gate (minimum 0.33s). Only Catalyzing Shields locks your full gate to a fixed 1.33s.",
        edgeCases:
            "Pairing Brief Respite + Augur mods with Catalyzing Shields lowers max shields by 80% (×0.20) so a single cheap ability cast instantly refills 100% shields and restores the full 1.33s gate.",
        keywords: ["shield gate", "shield gating", "catalyzing shields", "brief respite", "augur", "0.33", "2.5", "1.33"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Shield", url: "https://wiki.warframe.com/w/Shield" },
            { label: "Catalyzing Shields", url: "https://wiki.warframe.com/w/Catalyzing_Shields" },
        ],
    },
    {
        id: "myth-overguard-adaptation",
        domain: "Defense & Survival",
        myth: "Player Overguard acts like extra Armor-protected Health and still builds Adaptation stacks.",
        reality:
            "Overguard does not benefit from Armor or Adaptation DR, and hits to Overguard do NOT build Adaptation stacks. However, losing your Overguard grants its own separate 0.5s invulnerability gate, makes you immune to knockdowns and status effects while active, and still lets Arcane Energize trigger.",
        edgeCases:
            "Frames like Rhino, Dante, Frost (Icy Avalanche), and Styanax (Intrepid Stand) rely on refreshing Overguard's 0.5s gate rather than Armor/Adaptation. Note: Combat Discipline self-damage hits Overguard first, blocking on-health-damage triggers like Arcane Avenger.",
        keywords: ["overguard", "adaptation", "arcane energize", "combat discipline", "0.5s", "gate", "dante", "rhino"],
        toolLink: { label: "Open Arcanes →", page: "arcanes" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Overguard", url: "https://wiki.warframe.com/w/Overguard" },
        ],
    },
    {
        id: "myth-rolling-dr",
        domain: "Defense & Survival",
        myth: "Rolling only helps you move out of the way of projectiles.",
        reality:
            "Performing a standard dodge roll natively grants 75% Damage Reduction during the roll animation plus knockdown/stagger resistance. Adding the Rolling Guard mod grants 3s of total invulnerability and cleanses all active status procs on a 7s cooldown.",
        edgeCases:
            "Rolling through a Toxin Eximus cloud or Heat proc with Rolling Guard clears the DoT before it can bypass your shields.",
        keywords: ["rolling guard", "roll", "dodge", "75% dr", "cleanse", "status", "invulnerability"],
        toolLink: { label: "Open Mods →", page: "mods" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Maneuvers", url: "https://wiki.warframe.com/w/Maneuvers" },
            { label: "Rolling Guard", url: "https://wiki.warframe.com/w/Rolling_Guard" },
        ],
    },
    {
        id: "myth-companion-permadeath",
        domain: "Defense & Survival",
        myth: "If your Sentinel or Beast dies in a tough Steel Path mission, it stays dead for the rest of the mission.",
        reality:
            "Permanent companion death was removed in the Companion Rework. Downed Sentinels, Kubrows, Kavats, MOAs, and Hounds become Incapacitated with a 60-second recovery timer and automatically self-revive—accelerated by Momentous Bond, Aerial Bond, or Restorative Bond.",
        edgeCases:
            "Regen / Primed Regen now reduces the recovery timer (e.g., -35s on Primed Regen) and grants temporary invulnerability on revival rather than providing limited revive charges.",
        keywords: ["companion", "sentinel", "kavat", "kubrow", "revive", "permadeath", "bond", "regen"],
        toolLink: { label: "Open Mods →", page: "mods" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Companion", url: "https://wiki.warframe.com/w/Companion" },
            { label: "Revives", url: "https://wiki.warframe.com/w/Revives" },
        ],
    },

    // ── Mastery & Affinity ───────────────────────────────────────────────────
    {
        id: "myth-mastery-xp-values",
        domain: "Mastery & Affinity",
        myth: "Every piece of gear grants 3,000 Mastery XP when leveled to Rank 30.",
        reality:
            "Weapons, Amps, and Sentinel weapons grant 100 Mastery XP per rank (3,000 total at Rank 30). Warframes, Companions (Beasts, Sentinels, MOAs, Hounds), Archwings, K-Drives, Necramechs, and the Railjack Plexus grant 200 Mastery XP per rank (6,000 total at Rank 30).",
        edgeCases:
            "Modular gear (Zaws, Kitguns, Amps, Deimos Companions, Hounds, MOAs) yields 0 Mastery XP until you rank it to 30, Gild it at its vendor, and level it again.",
        keywords: ["mastery xp", "mr", "100", "200", "3000", "6000", "gild", "modular", "companion", "plexus"],
        toolLink: { label: "Open Mastery →", page: "mastery" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Mastery Rank", url: "https://wiki.warframe.com/w/Mastery_Rank" },
            { label: "Plexus", url: "https://wiki.warframe.com/w/Plexus" },
        ],
    },
    {
        id: "myth-forma-mastery",
        domain: "Mastery & Affinity",
        myth: "Using Forma on any weapon or Warframe and re-leveling it gives extra Mastery Rank XP.",
        reality:
            "Re-leveling standard gear after applying Forma grants 0 extra Mastery XP. Only Kuva, Tenet, and Coda weapons, Paracesis, and Necramechs increase their max rank cap by +2 per Forma (up to Rank 40 after 5 Forma), awarding Mastery XP for ranks 31–40.",
        edgeCases:
            "Ranks 31–40 add +1,000 MR for eligible weapons (4,000 total) and +2,000 MR for Necramechs (8,000 total).",
        keywords: ["forma", "rank 40", "mastery", "kuva", "tenet", "coda", "paracesis", "necramech"],
        toolLink: { label: "Open Mastery →", page: "mastery" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Mastery Rank", url: "https://wiki.warframe.com/w/Mastery_Rank" },
            { label: "Forma", url: "https://wiki.warframe.com/w/Forma" },
        ],
    },
    {
        id: "myth-affinity-split-abilities",
        domain: "Mastery & Affinity",
        myth: "Getting fast kills with your Warframe's nuke abilities levels up your equipped weapons.",
        reality:
            "Warframe ability kills send 100% of Affinity to your Warframe and 0% to your weapons. Your own weapon kills split 50% to that weapon and 50% to your Warframe. Only ally kills within Affinity Range send 75% to your equipped weapons (and 25% to your Warframe).",
        edgeCases:
            "To level a weapon fast in Elite Sanctuary Onslaught or Hydron, unequip other weapon slots so the one weapon absorbs the full 75% ally-kill share instead of splitting it 3 ways (25% each).",
        keywords: ["affinity", "split", "ability kills", "25%", "75%", "50%", "leveling", "eso", "hydron"],
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Affinity", url: "https://wiki.warframe.com/w/Affinity" },
        ],
    },
    {
        id: "myth-affinity-range",
        domain: "Mastery & Affinity",
        myth: "You receive shared Affinity from squadmates anywhere on the map as long as you're in the same mission.",
        reality:
            "Standard Affinity Range is 50 meters (shown by the 3-curved-lines Affinity icon next to squadmate names). Archwing expands this to 200m (800m with a Fosfor), Open-World Landscapes use 250m, Fosfor flares expand standard range to 200m for 2 minutes, and Railjack shares Affinity mission-wide.",
        edgeCases:
            "Sanctuary Onslaught / ESO still uses the standard 50m Affinity Range—its arenas are simply compact single tiles—whereas hallway camping far from teammates in Survival cuts your shared Affinity and Focus gain to zero.",
        keywords: ["affinity range", "50m", "200m", "250m", "fosfor", "railjack", "sanctuary onslaught", "shared affinity"],
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Affinity", url: "https://wiki.warframe.com/w/Affinity" },
            { label: "Fosfor", url: "https://wiki.warframe.com/w/Fosfor" },
        ],
    },
    {
        id: "myth-rank30-affinity-redirect",
        domain: "Mastery & Affinity",
        myth: "Once an equipped weapon hits Rank 30, its Affinity share automatically redirects to your unmaxed gear.",
        reality:
            "Max-rank gear still absorbs its full Affinity share—either converting it into Focus (if a Lens is installed) or wasting it completely. It never overflows to your other slots.",
        edgeCases:
            "Always unequip Rank-30 weapons when power-leveling a single weapon, unless you intentionally put Focus Lenses on those Rank-30 slots.",
        keywords: ["rank 30", "affinity", "focus lens", "redirect", "leech", "leveling"],
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Affinity", url: "https://wiki.warframe.com/w/Affinity" },
        ],
    },

    // ── Relics & Trading ─────────────────────────────────────────────────────
    {
        id: "myth-vaulted-relics-deleted",
        domain: "Relics & Trading",
        myth: "When a Prime Warframe or weapon enters the Prime Vault, any Relics for it in your inventory stop working or disappear.",
        reality:
            "Prime Vaulting only removes those Relics from mission drop tables. Every Vaulted Relic already in your inventory stays yours permanently, can still be refined and cracked in Void Fissures, and can still be traded to other players.",
        edgeCases:
            "Cracking vaulted Relics in organized 4-player Radshares (via Recruitment chat) is one of the highest-Platinum activities in the game.",
        keywords: ["vaulted", "relics", "prime vault", "inventory", "resurgence", "aya"],
        toolLink: { label: "Open Relic Planner →", page: "relic_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Prime Vault", url: "https://wiki.warframe.com/w/Prime_Vault" },
            { label: "Void Relic", url: "https://wiki.warframe.com/w/Void_Relic" },
        ],
    },
    {
        id: "myth-radshare-odds",
        domain: "Relics & Trading",
        myth: "A 4-player Radiant Relic share ('Radshare') gives a 40% additive chance or guarantees the rare gold reward.",
        reality:
            "Each Radiant Relic rolls a 10% Rare chance independently. Across 4 players, the probability of seeing at least one Rare reward is 1 − 0.90⁴ = 34.39% (~1 in 3 runs), compared to 10% solo or 7.76% for 4 Intact Relics.",
        edgeCases:
            "For Uncommon (Silver) drops, a 4-player Radiant share jumps to 1 − 0.80⁴ = 59.04% per run; for Common (Bronze) drops, keep Relics Intact (76% total bronze chance per relic, 25⅓% per common slot).",
        keywords: ["radshare", "radiant", "34.4%", "34.39%", "10%", "relic", "probability", "void traces"],
        toolLink: { label: "Open Relic Planner →", page: "relic_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Void Relic Math", url: "https://wiki.warframe.com/w/Void_Relic/Math" },
            { label: "Void Relic", url: "https://wiki.warframe.com/w/Void_Relic" },
        ],
    },
    {
        id: "myth-starter-plat-tradeable",
        domain: "Relics & Trading",
        myth: "You can spend your starting 50 Platinum (or promotional giveaway Platinum) in player-to-player trades.",
        reality:
            "Your starter 50 Platinum and any free promotional/stream giveaway Platinum are permanently untradeable. You can only spend them inside the in-game Market—best used on 1 Warframe Slot (20p) + 4 Weapon Slots (2×12p = 24p).",
        edgeCases:
            "In the trade window, Warframe automatically subtracts untradeable Platinum from your available trading balance.",
        keywords: ["starter platinum", "50 platinum", "untradeable", "slots", "market", "trade"],
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Platinum", url: "https://wiki.warframe.com/w/Platinum" },
            { label: "Slots", url: "https://wiki.warframe.com/w/Slots" },
        ],
    },
    {
        id: "myth-trading-requirements",
        domain: "Relics & Trading",
        myth: "Any player can start trading immediately after finishing Vor's Prize.",
        reality:
            "Trading requires Mastery Rank 2 AND Two-Factor Authentication (2FA) enabled on your Warframe account. Your daily trade limit equals your Mastery Rank (plus 1 per Legendary Rank) and resets daily at 00:00 UTC.",
        edgeCases:
            "Enable Cross-Save / PC 2FA on warframe.com before listing items on warframe.market, and always keep Credits on hand for trade taxes (up to 1,000,000 Credits for Legendary/Primed Mods).",
        keywords: ["trade", "trading", "mr2", "2fa", "daily trade limit", "credit tax", "warframe.market"],
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Trading", url: "https://wiki.warframe.com/w/Trading" },
            { label: "Cross Platform Save", url: "https://wiki.warframe.com/w/Cross_Platform_Save" },
        ],
    },

    // ── Syndicates & Standing ────────────────────────────────────────────────
    {
        id: "myth-syndicate-four-factions",
        domain: "Syndicates & Standing",
        myth: "You can only ever keep 2 or 3 of the 6 primary Relay Syndicates at positive Rank 5.",
        reality:
            "By pledging only to non-conflicting pairs—such as Steel Meridian + Cephalon Suda (which also passively levels Arbiters of Hexis and Red Veil) OR Red Veil + New Loka (plus Perrin Sequence and Steel Meridian)—you can hold 4 Syndicates at Rank 5 simultaneously with zero decay.",
        edgeCases:
            "Use the Tenno-Hub Syndicates planner to check ally (+50%) and opposed/enemy (-50% / -100%) relationships before switching pledges.",
        keywords: ["syndicate", "4 syndicate", "four syndicates", "rank 5", "pledge", "steel meridian", "red veil"],
        toolLink: { label: "Open Syndicates →", page: "syndicates" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Syndicate", url: "https://wiki.warframe.com/w/Syndicate" },
        ],
    },
    {
        id: "myth-medallions-daily-cap",
        domain: "Syndicates & Standing",
        myth: "Every Syndicate token turn-in works the same way—either all of them bypass the daily Standing cap or none of them do.",
        reality:
            "Only 6-Faction Relay Syndicate Medallions redeemed at Relay enclaves bypass your daily Standing cap. By contrast, Entrati Family Tokens (Grandmother), Zariman Voidplumes (Yonta), Cavia Voca (Loid), Quills Sentient Cores, and Vox Solaris Toroids ALL consume your daily Standing cap when redeemed.",
        edgeCases:
            "Stockpile 6-Faction Medallions to buy newly released Prime Relic Packs immediately on Prime Access launch days even after capping out. For Entrati, Holdfasts, and Cavia, hoarding Tokens/Voidplumes/Voca still lets you farm unlimited stock in one session and cash them in after each 00:00 UTC reset.",
        keywords: ["medallions", "standing cap", "daily cap", "voidplumes", "voca", "entrati tokens", "syndicate"],
        toolLink: { label: "Open Syndicates →", page: "syndicates" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Syndicate Medallions", url: "https://wiki.warframe.com/w/Syndicate_Medallions" },
            { label: "Standing", url: "https://wiki.warframe.com/w/Standing" },
        ],
    },

    // ── Endgame & Adversaries ────────────────────────────────────────────────
    {
        id: "myth-valence-fusion-math",
        domain: "Endgame & Adversaries",
        myth: "Valence Fusion averages your two Kuva/Tenet/Coda weapons' elemental percentages or wipes your installed Forma and Catalyst.",
        reality:
            "Valence Fusion ALWAYS takes the HIGHER progenitor bonus of the two weapons and multiplies it by 1.1× (capped at 60%, with ≥58% rounding up to 60%). Fusing onto your invested weapon preserves all Forma, Orokin Catalyst, Exilus Adapter, and Focus Lens while letting you pick which element to keep.",
        edgeCases:
            "Because ≥58% rounds up to 60%, any roll of 52.8% or higher hits the 60% cap in a single Valence Fusion. Never put Forma onto the donor copy—always equip the invested weapon first and fuse the duplicate into it.",
        keywords: ["valence", "valence fusion", "60%", "1.1", "kuva", "tenet", "coda", "forma", "progenitor"],
        spoilerMilestone: "Post-War Within / Tempestarii / 1999",
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Valence Fusion", url: "https://wiki.warframe.com/w/Valence_Fusion" },
        ],
    },
    {
        id: "myth-elemental-vice",
        domain: "Endgame & Adversaries",
        myth: "To change the progenitor element on a maxed-out Kuva, Tenet, or Coda weapon, you have to farm a whole new Adversary.",
        reality:
            "Added with Techrot Encore, installing an Elemental Vice (available from Eleanor in Höllvania Mall) onto any 5-Forma (Rank 40) Kuva, Tenet, or Coda weapon lets you freely swap its progenitor element anytime in the Arsenal.",
        edgeCases:
            "Your weapon must already have 5 Forma invested (Rank 40 unlocked) before Elemental Vice can be installed.",
        keywords: ["elemental vice", "progenitor", "element", "5 forma", "eleanor", "coda", "kuva", "tenet"],
        spoilerMilestone: "Post-The Hex (1999)",
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Elemental Vice", url: "https://wiki.warframe.com/w/Elemental_Vice" },
            { label: "Coda Weapons", url: "https://wiki.warframe.com/w/Coda_Weapons" },
        ],
    },
    {
        id: "myth-adversary-foundry-mr",
        domain: "Endgame & Adversaries",
        myth: "You need to meet a Kuva or Tenet weapon's Mastery Rank requirement before you can spawn a Lich/Sister or claim the weapon.",
        reality:
            "Vanquishing a Kuva Lich or Sister of Parvos delivers the finished weapon straight to your Foundry, completely bypassing its listed Mastery Rank requirement when claimed. (Note: Technocyte Coda weapons bought directly from Eleanor DO require Mastery Rank 17.)",
        edgeCases:
            "This makes Kuva Nukor, Kuva Bramma, and Tenet Arca Plasmor accessible to lower-MR players right after completing The War Within / Call of the Tempestarii.",
        keywords: ["kuva", "tenet", "coda", "foundry", "mastery rank", "bypass", "mr 17", "eleanor"],
        spoilerMilestone: "Post-War Within / 1999",
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Kuva Lich", url: "https://wiki.warframe.com/w/Kuva_Lich" },
            { label: "Technocyte Coda Rewards", url: "https://wiki.warframe.com/w/Technocyte_Coda/Rewards" },
        ],
    },
    {
        id: "myth-helminth-primes",
        domain: "Endgame & Adversaries",
        myth: "Subsuming a Warframe lets you keep using it, or you can subsume Prime Warframes once you've mastered them.",
        reality:
            "Subsuming permanently destroys the Warframe to unlock its designated ability in the Helminth chair, and Prime Warframes CANNOT be subsumed. Always level your non-Prime Warframe to Rank 30 for Mastery XP first, then subsume it once you build its Prime.",
        edgeCases:
            "Any Forma, Reactors, or Archon Shards inside a subsumed Warframe are lost (remove Archon Shards first via Helminth before subsuming!).",
        keywords: ["helminth", "subsume", "prime", "destroy", "archon shard", "entrati"],
        spoilerMilestone: "Post-Heart of Deimos (Entrati Rank 3)",
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Helminth", url: "https://wiki.warframe.com/w/Helminth" },
        ],
    },
    {
        id: "myth-tauforged-coalescent",
        domain: "Endgame & Adversaries",
        myth: "Tauforged Archon Shards are 2× as strong as regular shards, and anyone with Helminth can fuse combined Topaz/Emerald/Violet shards.",
        reality:
            "Tauforged Archon Shards provide 1.5× the bonus of standard shards (e.g., +15% Ability Strength vs +10%). Fusing Crimson, Azure, and Amber shards into Topaz, Emerald, or Violet shards requires the Helminth Coalescent Segment sold by Bird 3 at Cavia Rank 2.",
        edgeCases:
            "Fusing 3 regular Crimson, Azure, or Amber shards into 1 Tauforged shard (Ascent Fusion) also unlocks via Cavia, and requires Stela from Sanctum Anatomica missions.",
        keywords: ["tauforged", "archon shard", "1.5x", "coalescent", "emerald", "topaz", "violet", "helminth", "cavia"],
        spoilerMilestone: "Post-Whispers in the Walls (Cavia)",
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Archon Shard", url: "https://wiki.warframe.com/w/Archon_Shard" },
            { label: "Orbiter Segments", url: "https://wiki.warframe.com/w/Orbiter_Segments" },
        ],
    },
    {
        id: "myth-search-pulses-eda-eta",
        domain: "Endgame & Adversaries",
        myth: "Netracells, Deep Archimedea (EDA), and Temporal Archimedea (ETA) each have separate weekly entry allowances.",
        reality:
            "All three activities draw from the same shared pool of 5 weekly Search Pulses (resetting Monday 00:00 UTC). Unlocking Deep Archimedea or Temporal Archimedea costs 2 Search Pulses each—leaving 3 pulses for Netracells if you run one Archimedea, or 1 pulse if you run both.",
        edgeCases:
            "Unlocking Elite Deep Archimedea (EDA) or Elite Temporal Archimedea (ETA) once by finishing a full-modifier run permanently unlocks Elite mode for future weeks without costing extra pulses.",
        keywords: ["netracell", "netracells", "eda", "eta", "deep archimedea", "temporal archimedea", "search pulses", "5 weekly"],
        spoilerMilestone: "Post-Whispers in the Walls / 1999",
        toolLink: { label: "Open World State →", page: "world_state" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Search Pulse", url: "https://wiki.warframe.com/w/Search_Pulse" },
            { label: "Deep Archimedea", url: "https://wiki.warframe.com/w/Deep_Archimedea" },
            { label: "Temporal Archimedea", url: "https://wiki.warframe.com/w/Temporal_Archimedea" },
        ],
    },
    {
        id: "myth-incarnon-removable",
        domain: "Endgame & Adversaries",
        myth: "Installing an Incarnon Genesis Adapter permanently locks it to that weapon—so installing it on a base weapon wastes it when you get the Prime.",
        reality:
            "You can uninstall an Incarnon Genesis Adapter at any time by talking to Cavalero in the Chrysalith (Zariman). The adapter returns to your inventory ready for the Prime, Wraith, or Vandal variant (though installation resources and Pathos Clamps are not refunded).",
        edgeCases:
            "You earn Incarnon Genesis Adapters from the Steel Path Duviri Circuit (2 choices per week on an 8-week rotation).",
        keywords: ["incarnon", "incarnon genesis", "cavalero", "uninstall", "remove", "steel path circuit", "duviri"],
        spoilerMilestone: "Post-Angels of the Zariman & Duviri",
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Incarnon", url: "https://wiki.warframe.com/w/Incarnon" },
            { label: "The Circuit", url: "https://wiki.warframe.com/w/The_Circuit" },
        ],
    },
];
