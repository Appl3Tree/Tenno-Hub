import type { HandbookFaq } from "./handbookTypes";

export const HANDBOOK_FAQS: readonly HandbookFaq[] = [
    // ── Getting Started ──────────────────────────────────────────────────────
    {
        id: "faq-starter-plat",
        category: "Getting Started",
        question: "What should I spend my starter 50 Platinum on?",
        answer:
            "Buy 1 Warframe Slot (20 Platinum) and 4 Weapon Slots (2 purchases of 2 slots for 12 Platinum each = 24 Platinum). Starter Platinum is untradeable and can never be given to other players—never spend it on rushing Foundry timers, Credits, or Mod Packs.",
        keywords: ["starter platinum", "50 platinum", "slots", "warframe slot", "weapon slot", "rush"],
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Platinum", url: "https://wiki.warframe.com/w/Platinum" },
            { label: "Slots", url: "https://wiki.warframe.com/w/Slots" },
        ],
    },
    {
        id: "faq-first-warframe",
        category: "Getting Started",
        question: "Which Warframe should I farm first after my starter?",
        answer:
            "Farm Rhino from the Jackal boss on Fossa (Venus) for Iron Skin survivability and Roar damage buffing—he carries the entire Star Chart. Once you join a Clan Dojo, grab Nezha, Volt, Wukong, and Zephyr blueprints straight from the Tenno Lab for Credits.",
        keywords: ["first warframe", "rhino", "fossa", "jackal", "nezha", "wukong", "zephyr", "clan dojo"],
        toolLink: { label: "Open Mastery →", page: "mastery" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Rhino", url: "https://wiki.warframe.com/w/Rhino" },
            { label: "Tenno Lab", url: "https://wiki.warframe.com/w/Research/Tenno_Lab" },
        ],
    },
    {
        id: "faq-sell-non-prime",
        category: "Getting Started",
        question: "Should I sell non-Prime Warframes once I build their Prime?",
        answer:
            "Only sell a non-Prime Warframe if you are completely out of slots and desperate—otherwise keep it! First make sure it reaches Rank 30 for Mastery XP, then feed it to the Helminth system (unlocked at Entrati Rank 3 on Deimos) to permanently unlock its signature ability for other Warframes.",
        keywords: ["sell", "non-prime", "prime", "helminth", "subsume", "slots"],
        toolLink: { label: "Open Inventory →", page: "inventory" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Helminth", url: "https://wiki.warframe.com/w/Helminth" },
        ],
    },
    {
        id: "faq-free-slots",
        category: "Getting Started",
        question: "How do I get more Warframe and Weapon Slots without spending real money?",
        answer:
            "Nightwave reward tiers always include free Warframe and Weapon Slots each season at zero Platinum cost. Beyond Nightwave, crack Void Relics in Fissure missions and sell spare Prime parts or Corrupted mods on warframe.market for 12–20 Platinum per slot pair.",
        keywords: ["slots", "free", "nightwave", "warframe slot", "weapon slot", "f2p"],
        toolLink: { label: "Open World State →", page: "world_state" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Nightwave", url: "https://wiki.warframe.com/w/Nightwave" },
            { label: "Slots", url: "https://wiki.warframe.com/w/Slots" },
        ],
    },
    {
        id: "faq-potatoes",
        category: "Getting Started",
        question: "When should I install an Orokin Reactor or Catalyst ('Potato')?",
        answer:
            "Save Reactors and Catalysts for Prime Warframes, Kuva/Tenet/Coda/Incarnon weapons, or favorite workhorse gear you intend to keep long-term. Avoid installing them on temporary Mastery-fodder weapons you plan to sell at Rank 30.",
        keywords: ["orokin reactor", "orokin catalyst", "potato", "mod capacity", "forma"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Orokin Reactor", url: "https://wiki.warframe.com/w/Orokin_Reactor" },
            { label: "Orokin Catalyst", url: "https://wiki.warframe.com/w/Orokin_Catalyst" },
        ],
    },

    // ── Builds & Damage ──────────────────────────────────────────────────────
    {
        id: "faq-zero-damage-steel-path",
        category: "Builds & Damage",
        question: "Why do I suddenly do zero damage in Steel Path?",
        answer:
            "Steel Path adds +100 enemy levels and +150% health, shields, and armor (2.5× base durability). Fix your damage by spreading mods across separate multiplicative buckets (Base Damage + Multishot + Crit Chance/Damage + Viral/Heat/Slash or Corrosive + Faction/Roar), adding Galvanized mods from Arbitrations, and equipping Weapon Arcanes (Primary/Secondary Merciless or Deadhead) from Steel Path Acolytes.",
        keywords: ["zero damage", "steel path", "galvanized", "arcanes", "multiplicative", "viral", "slash"],
        toolLink: { label: "Open Build Planner →", page: "build_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "The Steel Path", url: "https://wiki.warframe.com/w/The_Steel_Path" },
            { label: "Damage Calculation", url: "https://wiki.warframe.com/w/Damage/Calculation" },
        ],
    },
    {
        id: "faq-galvanized-arcanes",
        category: "Builds & Damage",
        question: "Where do I get Galvanized Mods and Weapon Arcane Adapters?",
        answer:
            "Buy Galvanized Mods with Vitus Essence from the Arbiters of Hexis vendor inside any Relay after unlocking Arbitrations. Buy Primary and Secondary Arcane Adapters with Steel Essence from Teshin in any Relay, and farm Merciless/Deadhead/Dexterity Arcanes from Steel Path Acolytes.",
        keywords: ["galvanized", "arcane adapter", "vitus essence", "steel essence", "teshin", "arbitrations", "acolytes"],
        toolLink: { label: "Open Arcanes →", page: "arcanes" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Arbitrations", url: "https://wiki.warframe.com/w/Arbitrations" },
            { label: "Teshin", url: "https://wiki.warframe.com/w/Teshin" },
        ],
    },
    {
        id: "faq-corrupted-mods",
        category: "Builds & Damage",
        question: "What are Corrupted Mods and where do I farm them?",
        answer:
            "Corrupted Mods give huge stats paired with a tradeoff (Blind Rage, Transient Fortitude, Overextended, Narrow Minded, Fleeting Expertise, Critical Delay) and are mandatory for endgame builds. Craft all 4 Dragon Keys in your Clan Dojo's Orokin Lab, equip them in your Gear Wheel, and open Orokin Vaults on Horend (Deimos Capture).",
        keywords: ["corrupted mods", "dragon keys", "orokin vault", "deimos", "horend", "blind rage", "critical delay"],
        toolLink: { label: "Open Mods →", page: "mods" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Orokin Vault", url: "https://wiki.warframe.com/w/Orokin_Vault" },
        ],
    },
    {
        id: "faq-best-companion",
        category: "Builds & Damage",
        question: "Which companion should I build for general combat vs resource farming?",
        answer:
            "For combat utility, build Panzer Vulpaphyla (auto-revives via Devolution and spreads Viral), Nautilus (Cordon grouping + Manifold Bond priming), or Diriga (Arc Coil priming). For resource and Credit farming, equip Resourceful Retriever or Prosperous Retriever on any Beast companion (Kubrow, Kavat, Vulpaphyla, or Predasite) alongside Chesa Kubrow's Retrieve.",
        keywords: ["companion", "panzer vulpaphyla", "nautilus", "diriga", "retriever", "smeeta", "chesa"],
        toolLink: { label: "Open Mods →", page: "mods" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Companion", url: "https://wiki.warframe.com/w/Companion" },
            { label: "Resourceful Retriever", url: "https://wiki.warframe.com/w/Resourceful_Retriever" },
        ],
    },

    // ── Progression & Unlocks ────────────────────────────────────────────────
    {
        id: "faq-arbitrations-vs-steel-path",
        category: "Progression & Unlocks",
        question: "How do I unlock Arbitrations vs Steel Path?",
        answer:
            "Since Update 39 (Isleweaver), Arbitrations unlock earlier via the Pluto → Eris Junction task ('Equip a Focus Lens'), whereas Steel Path still requires completing every pre-New War Star Chart node across all planets including Lua, the Kuva Fortress, Tyana Pass, and Ropalolyst (excluding Zariman, Albrecht's Laboratories, Höllvania, Duviri, and Railjack). Visit Teshin in any Relay and select 'Steel Path?' to check any missing nodes.",
        keywords: ["arbitrations", "steel path", "unlock", "teshin", "junction", "star chart", "nodes"],
        toolLink: { label: "Open Star Chart →", page: "starchart" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Arbitrations", url: "https://wiki.warframe.com/w/Arbitrations" },
            { label: "The Steel Path", url: "https://wiki.warframe.com/w/The_Steel_Path" },
            { label: "Update 39 Isleweaver", url: "https://www.warframe.com/en/patch-notes/pc/39-0-0" },
        ],
    },
    {
        id: "faq-fast-mastery-xp",
        category: "Progression & Unlocks",
        question: "What is the fastest way to raise my Mastery Rank?",
        answer:
            "Buy every Credit-only weapon blueprint in the Market and Clan Dojo labs (Tenno, Chem, Bio, Energy), craft Sentinels and Companions (6,000 MR for the companion + 3,000 MR for its weapon = 9,000 MR per Sentinel!), and clear Star Chart Junctions and unplayed nodes. Check the Tenno-Hub Mastery page to see craftable unmastered items you already have materials for.",
        keywords: ["mastery rank", "mr", "fast", "blueprint", "sentinels", "companions", "dojo"],
        toolLink: { label: "Open Mastery →", page: "mastery" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Mastery Rank", url: "https://wiki.warframe.com/w/Mastery_Rank" },
        ],
    },
    {
        id: "faq-fast-leveling",
        category: "Progression & Unlocks",
        question: "Where should I level Warframes and weapons quickly?",
        answer:
            "Use Sanctuary Onslaught (SO) for Warframes and Elite Sanctuary Onslaught (ESO) for weapons (compact rooms with fast spawns and 75% ally-kill weapon share). If you want Orokin Cells or Relics while leveling, run Helene (Saturn) or Hydron (Sedna), or Railjack Veil Proxima / Void Storm fissures.",
        keywords: ["leveling", "affinity", "xp", "eso", "sanctuary onslaught", "hydron", "helene"],
        toolLink: { label: "Open Star Chart →", page: "starchart" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Sanctuary Onslaught", url: "https://wiki.warframe.com/w/Sanctuary_Onslaught" },
            { label: "Affinity", url: "https://wiki.warframe.com/w/Affinity" },
        ],
    },
    {
        id: "faq-focus-school",
        category: "Progression & Unlocks",
        question: "Which Focus school should I pick first?",
        answer:
            "Start with Zenurik for Wellspring (free energy regeneration for your Warframe from mission start), then unlock Madurai for Eidolon hunting and Void Cascade Amp damage, or Unairu for Last Gasp self-revive plus Poise knockdown immunity and instant armor/shield strip.",
        keywords: ["focus school", "zenurik", "madurai", "unairu", "wellspring", "operator"],
        spoilerMilestone: "Post-The Second Dream",
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Focus Zenurik", url: "https://wiki.warframe.com/w/Focus/Zenurik" },
            { label: "Focus Unairu", url: "https://wiki.warframe.com/w/Focus/Unairu" },
        ],
    },
    {
        id: "faq-necramech-new-war",
        category: "Progression & Unlocks",
        question: "Do I still need to farm or buy a Necramech before starting The New War?",
        answer:
            "No—since Techrot Encore, you no longer need to own a Necramech to start The New War; if you don't own one, the quest temporarily loans you a Voidrig for its Necramech section. If you want your own Voidrig for Railjack or Open Worlds, Father in the Necralisk sells the blueprints and damaged parts for Entrati Standing (and Necramech Slots were retired in Update 44.0).",
        keywords: ["necramech", "voidrig", "new war", "loaner", "isolation vault", "deimos", "father"],
        toolLink: { label: "Open Prerequisites →", page: "prereqs" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "The New War", url: "https://wiki.warframe.com/w/The_New_War" },
            { label: "Necramech", url: "https://wiki.warframe.com/w/Necramech" },
        ],
    },

    // ── Farming & Economy ────────────────────────────────────────────────────
    {
        id: "faq-farm-platinum-f2p",
        category: "Farming & Economy",
        question: "How do I farm Platinum completely free-to-play?",
        answer:
            "Run Void Fissure captures/exterminates to crack Relics (join 4-player Radshares in Recruitment chat for rare gold drops), farm Deimos Orokin Vault Corrupted mods, buy Syndicate Augments with daily Standing, and sell Arcane packs or unveiled Rivens. List everything at fair market rates on warframe.market.",
        keywords: ["farm platinum", "f2p", "warframe.market", "relics", "radshare", "corrupted mods", "augments"],
        toolLink: { label: "Open Relic Planner →", page: "relic_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Trading", url: "https://wiki.warframe.com/w/Trading" },
            { label: "Void Fissure", url: "https://wiki.warframe.com/w/Void_Fissure" },
        ],
    },
    {
        id: "faq-vaulted-relics",
        category: "Farming & Economy",
        question: "What happens to my Relics when a Prime enters the Vault?",
        answer:
            "Nothing happens to Relics you already own! Vaulting only removes them from active mission drop tables. Your existing Vaulted Relics stay in your inventory forever, still crack for the exact same Prime blueprints, and rotate back into Varzia's Prime Resurgence shop for Aya later.",
        keywords: ["vaulted", "relics", "varzia", "aya", "prime resurgence", "prime vault"],
        toolLink: { label: "Open Relic Planner →", page: "relic_planner" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Prime Resurgence", url: "https://wiki.warframe.com/w/Prime_Resurgence" },
            { label: "Void Relic", url: "https://wiki.warframe.com/w/Void_Relic" },
        ],
    },
    {
        id: "faq-cant-trade",
        category: "Farming & Economy",
        question: "Why can't I trade with other players?",
        answer:
            "Trading requires Mastery Rank 2 or higher AND Two-Factor Authentication (2FA) enabled on your Warframe account at warframe.com. Also remember you only get a number of daily trades equal to your Mastery Rank (plus 1 per Legendary Rank), and both players must meet at a Clan Dojo Trading Post or Maroo's Bazaar.",
        keywords: ["trade", "cant trade", "2fa", "mr2", "dojo", "maroo"],
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Trading", url: "https://wiki.warframe.com/w/Trading" },
        ],
    },
    {
        id: "faq-syndicate-negative",
        category: "Farming & Economy",
        question: "Why is my Syndicate standing going negative with other factions?",
        answer:
            "Each of the 6 Relay Syndicates has an Ally (+50% shared gain), an Opposed faction (-50%), and an Enemy (-100%). Pledging to one automatically hurts its rivals, though you can maintain 4 Syndicates at Rank 5 simultaneously by only pledging to a compatible pair like Steel Meridian + Cephalon Suda.",
        keywords: ["syndicate", "negative", "standing", "ally", "enemy", "pledge"],
        toolLink: { label: "Open Syndicates →", page: "syndicates" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Syndicate", url: "https://wiki.warframe.com/w/Syndicate" },
        ],
    },
    {
        id: "faq-best-endo-credits",
        category: "Farming & Economy",
        question: "What are the fastest ways to farm Endo and Credits?",
        answer:
            "For Credits, run High-Risk Index on Neptune (200k net profit per round: 250k payout minus 50k entry) or Profit-Taker Phase 4 in Orb Vallis (125k base Credits plus Toroids, doubled by Chroma's Effigy and boosters). For Endo, run Arbitrations, Railjack Void Storms (scrap unwanted wreckage for Endo), or Steel Path Vodyanoi (Sedna) with a Nekros/Khora/Nidus squad.",
        keywords: ["endo", "credits", "index", "profit-taker", "arbitrations", "railjack", "vodyanoi"],
        toolLink: { label: "Open Farming →", page: "requirements" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Credits", url: "https://wiki.warframe.com/w/Credits" },
            { label: "The Index", url: "https://wiki.warframe.com/w/The_Index" },
            { label: "Endo", url: "https://wiki.warframe.com/w/Endo" },
        ],
    },

    // ── Endgame ──────────────────────────────────────────────────────────────
    {
        id: "faq-lich-sister-spawn",
        category: "Endgame",
        question: "How do I spawn a Kuva Lich or Sister of Parvos with the exact weapon I want?",
        answer:
            "Run Cassini (Saturn, Capture) for Kuva Liches—down the Kuva Larvling and read the weapon icon floating above their head BEFORE Mercy-killing. If it's not the weapon you want, ignore them and extract to cross that weapon off the rotation pool until you cycle to your target. For Sisters, run Hydra (Pluto) with a Zenith Granum Crown (25+ kills solo in the Granum Void).",
        keywords: ["kuva lich", "sister of parvos", "cassini", "hydra", "granum void", "larvling", "weapon"],
        spoilerMilestone: "Post-The War Within / Call of the Tempestarii",
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Kuva Lich", url: "https://wiki.warframe.com/w/Kuva_Lich" },
            { label: "Sisters of Parvos", url: "https://wiki.warframe.com/w/Sisters_of_Parvos/Main" },
        ],
    },
    {
        id: "faq-eda-eta-pulses",
        category: "Endgame",
        question: "How do Netracells, Deep Archimedea (EDA), and Temporal Archimedea (ETA) work together?",
        answer:
            "You get 5 shared Search Pulses every week (Monday 00:00 UTC). Unlocking Deep Archimedea (Sanctum Anatomica) or Temporal Archimedea (1999 Höllvania) costs 2 pulses each, while each Netracell run costs 1 pulse. Complete an Archimedea once with all personal modifiers active to permanently unlock its Elite tier.",
        keywords: ["netracells", "eda", "eta", "deep archimedea", "temporal archimedea", "search pulses"],
        spoilerMilestone: "Post-Whispers in the Walls / 1999",
        toolLink: { label: "Open World State →", page: "world_state" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Search Pulse", url: "https://wiki.warframe.com/w/Search_Pulse" },
            { label: "Temporal Archimedea", url: "https://wiki.warframe.com/w/Temporal_Archimedea" },
        ],
    },
    {
        id: "faq-tennohub-sync",
        category: "Endgame",
        question: "How do I sync my in-game progress with Tenno-Hub?",
        answer:
            "Open the Profile menu in the top-right bar, enter your Warframe Account ID and platform, and click 'Sync via WarframeStatus' for quick progress updates—or paste your full official profile JSON / import an AlecaFrame export from the Import / Export page for complete inventory, mastery, and syndicate tracking.",
        keywords: ["sync", "import", "account id", "warframestatus", "profile", "alecaframe"],
        toolLink: { label: "Open Import / Export →", page: "imports" },
        reviewedDate: "2026-12-19",
        sources: [
            { label: "Player Profile", url: "https://wiki.warframe.com/w/Player_Profile" },
            { label: "Cross Platform Save", url: "https://wiki.warframe.com/w/Cross_Platform_Save" },
        ],
    },
];
