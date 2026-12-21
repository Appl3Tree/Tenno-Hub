export type HandbookTip = {
    label: string;
    detail: string;
    note?: string;
};

export type HandbookTipsSection = {
    id: string;
    title: string;
    summary: string;
    tips: readonly HandbookTip[];
};

/**
 * Practical habits that compound over a long Warframe account. Keep these as
 * plain data so the handbook article, search index, and future compact views
 * can share the same advice without duplicating copy in JSX.
 */
export const HANDBOOK_TIPS_SECTIONS: readonly HandbookTipsSection[] = [
    {
        id: "tips-starter-platinum-slots",
        title: "Starter Platinum & Slot Economy",
        summary: "Inventory space is the first bottleneck; treat Platinum as permanent account capacity, not a timer-skip currency.",
        tips: [
            {
                label: "Never rush Foundry builds",
                detail: "A timer skip trades permanent Platinum for a few hours. Queue another blueprint, run missions, or log out while it crafts instead; the exception is a deliberate late-game convenience purchase with Platinum you earned by trading.",
            },
            {
                label: "Use the starter 50p on slots",
                detail: "Buy one Warframe Slot (20p) and two Weapon Slot pairs (24p total), leaving 6p. Slots let you keep Mastered gear, quest rewards, and future builds instead of selling them under pressure.",
            },
            {
                label: "Collect free capacity before trading",
                detail: "Nightwave reward tiers periodically include Warframe and Weapon Slots, and quests or events can add other slot types. Check those rewards before spending Platinum on a slot you can claim for free.",
            },
            {
                label: "Do not sell irreplaceable ingredients",
                detail: "Keep quest-only items, weapon crafting ingredients, and one-of-a-kind components until you have checked the recipe and your Prerequisites. Selling a spare weapon is reversible; deleting a quest item or rare component can create a needless re-farm.",
                note: "When a slot is genuinely full, sell Rank 30 duplicate gear—not an unranked item you have not yet received Mastery from.",
            },
        ],
    },
    {
        id: "tips-modding-capacity",
        title: "Modding & Capacity Fundamentals",
        summary: "A small number of upgraded, correctly polarized mods beats a full screen of unranked filler.",
        tips: [
            {
                label: "Rank fewer mods first",
                detail: "Eight unranked mods usually lose to four or five relevant high-rank mods. Early priorities are survivability or damage, then multishot, critical/status support, and an elemental combination that fits the weapon.",
            },
            {
                label: "Match Aura and Stance polarity",
                detail: "A matching Warframe Aura or melee Stance polarity increases the capacity it contributes, giving you more room for the rest of the build. A mismatched polarity still equips, but wastes that capacity advantage.",
            },
            {
                label: "Spend potatoes and Forma deliberately",
                detail: "An Orokin Reactor or Catalyst doubles a frame or weapon's base mod capacity; Forma changes a slot polarity but resets that item's rank. Potato a keeper first, then Forma the slots that make the final build fit—do not invest heavily in temporary Mastery fodder.",
            },
            {
                label: "Build across separate damage buckets",
                detail: "Base Damage plus Multishot, then Crit Chance/Crit Damage or Status Chance, and finally an elemental combination generally outperforms stacking one additive stat. Pick the crit or status branch from the weapon's actual stats and attack pattern instead of forcing Viral onto everything.",
                note: "Faction damage is a separate multiplier and is strongest when a mission's enemy faction is known; it is a luxury slot while you are still filling core buckets.",
            },
        ],
    },
    {
        id: "tips-movement-mission-speed",
        title: "Movement & Mission Speed",
        summary: "Fast runs come from chaining movement and removing interaction downtime, not from sprinting in a straight line.",
        tips: [
            {
                label: "Chain Bullet Jump → Aim Glide → Roll",
                detail: "Bullet Jump out of a slide or crouch, Aim Glide to steer over gaps, then Roll on landing to preserve momentum and cancel recovery. Add a second Bullet Jump as soon as the landing animation allows it.",
            },
            {
                label: "Cancel heavy landings",
                detail: "Roll shortly before a long fall or heavy melee slam connects to cancel the landing recovery. For melee movement, jump before a slam when you need to keep travelling rather than locking yourself into a stationary impact animation.",
            },
            {
                label: "Use ciphers and restores from the wheel",
                detail: "On PC, Y is the default Cipher hotkey when a hack is eligible. Put Energy and Ammo Squad Restores on easy Gear Wheel slots; deploying them before a defense push is faster and safer than opening menus mid-wave.",
            },
            {
                label: "Install the Sol-Battery Widget",
                detail: "The Synthesis Scanner's Sol-Battery Widget removes charge consumption, giving you effectively infinite scans. Equip the scanner in the Gear Wheel before scanning Codex targets, Simaris targets, or open-world wildlife.",
            },
        ],
    },
    {
        id: "tips-daily-weekly-standing",
        title: "Daily / Weekly Routine & Standing Efficiency",
        summary: "A few repeatable check-ins prevent missed currencies, standing caps, and rotating rewards.",
        tips: [
            {
                label: "Pledge one Relay Syndicate at a time",
                detail: "Only one normal Relay Syndicate can be pledged at once, so choose the one whose offerings you need and let its allied syndicate gains work in the background. Switch pledges only after checking the standing and sacrifice costs.",
            },
            {
                label: "Know the three- and four-syndicate balances",
                detail: "A three-syndicate zero-balancing trio can keep three standings positive with careful allied/opposed choices. The four-syndicate 2:1 balance is more flexible for offerings but requires accepting that two factions usually gain while one or two are sacrificed; plan sacrifices before a rank-up.",
                note: "Use the Syndicates page to model the pledge and negative-standing consequences instead of donating a rare item blindly.",
            },
            {
                label: "Choose Ducats or Platinum on purpose",
                detail: "Prime junk is Ducat fuel when Baro is approaching and the part has little market demand. Check warframe.market first when a set part is scarce: selling it for Platinum can buy slots, while a common duplicate is usually better converted to Ducats.",
            },
            {
                label: "Spend Nightwave Creds on bottlenecks",
                detail: "Nitain Extract and Orokin Catalysts/Reactors (Potatoes) are reliable high-value purchases when your account needs them. Avoid emptying the Cred store on cosmetic duplicates before checking the rotating stock and your next blueprint requirements.",
            },
            {
                label: "Do the small weekly loops",
                detail: "Maroo's Bazaar Ayatan hunt and Clem's weekly mission are quick sources of Endo, Credits, and progress. Crack Relics with a Radshare when the reward is valuable and your squad can coordinate; use Intact shares for common parts or when speed matters more than perfecting a rare reward chance.",
            },
        ],
    },
    {
        id: "tips-foundry-mastery-preparation",
        title: "Foundry, Mastery & Quest Preparation",
        summary: "Keep the Foundry productive and remove progression blockers before an endgame session begins.",
        tips: [
            {
                label: "Keep one Forma crafting every 24 hours",
                detail: "Forma is a daily time gate, so start the next blueprint as soon as the previous one finishes—even when you do not need it today. A healthy stock prevents a new build from stalling on capacity weeks later.",
            },
            {
                label: "Buy credit blueprints early",
                detail: "Market and Dojo research blueprints bought for Credits are cheap long-term infrastructure. Pick up useful clan weapons, Dragon Keys, and component recipes before you need them so the Foundry can run while you farm resources.",
            },
            {
                label: "Level gear where the mission fits",
                detail: "Sanctuary Onslaught is efficient for Warframes and weapons once unlocked; Hydron is a straightforward early option; Railjack provides strong shared Affinity while progressing its own systems. Bring one item that can contribute instead of four unranked liabilities.",
            },
            {
                label: "Check Prerequisites before endgame farming",
                detail: "Before farming Steel Path, Arbitrations, Zariman, Sanctum Anatomica, Duviri, or Railjack rewards, check quest, junction, reputation, and equipment gates. Ten minutes of prerequisite planning beats an hour in a node you cannot yet access.",
            },
        ],
    },
];
