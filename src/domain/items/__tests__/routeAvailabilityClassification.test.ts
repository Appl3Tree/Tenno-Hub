import { describe, expect, it } from "vitest";
import { PR } from "../../ids/prereqIds";
import type { AcquisitionRoute } from "../normalizedFarmingData";
import { classifyRouteAvailability } from "../routeAvailabilityClassification";
import { CETUS_DAYLIGHT_WINDOW } from "../thumperResourceAccess";

function route(sourceId: string, availability: AcquisitionRoute["availability"] = "available"): AcquisitionRoute {
    return {
        id: "route:test",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/ArgonCrystal",
        sourceId,
        sourceKind: "mission",
        rewardAlias: {
            value: "Argon Crystal", scope: "exact-source", sourceDataset: "test", rationale: "test",
            evidence: { source: "wfcd", dataset: "test", confidence: "verified" },
        },
        context: { bountyTier: "Level 5 - 15 Cetus Bounty", stageLabel: "Stage 1", rotation: "A" },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 0.25, semantics: "table-slot" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "unknown",
        prerequisites: [],
        availability,
        evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified" }],
    };
}

describe("classifyRouteAvailability permanent bounty allowlist", () => {
    it("classifies regular DE bounty, Nightmare Mode, and Duviri Static Undercroft tables as permanent", () => {
        expect(classifyRouteAvailability(route("data:bounty/cetus/level-5-15-cetus-bounty"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/entratilab/level-55-60-entrati-lab-bounty"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/zariman/level-50-55-zariman-bounty"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/nightmare-mode-rewards"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/duviri-static-undercroft-portal"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/duviri-static-undercroft-portal-steel-path"))).toBe("permanent");
    });

    it("rejects event bounties, Arbitrations, Void Surges, heists, unknown availability, and non-DE evidence", () => {
        expect(classifyRouteAvailability(route("data:bounty/cetus/level-15-25-plague-star"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/cetus/level-15-25-ghoul-bounty"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/solaris/level-40-60-profittaker-phase-1"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/arbitrations"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/temporal-archimedea-gold-rewards"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/nightmare-mode-rewards", "unknown"))).not.toBe("permanent");
        expect(classifyRouteAvailability({
            ...route("data:bounty/cetus/level-5-15-cetus-bounty"),
            evidence: [{ source: "wfcd", dataset: "external/warframe-drop-data/raw/cetusBountyRewards.json", confidence: "verified" }],
        })).not.toBe("permanent");
    });
});

it("keeps inferred regional mission pickups out of permanent farming when payout availability is unverified", () => {
    const id = "data:node/saturn/cassini";
    const pickup = route(id, "unknown");
    pickup.context = { nodeId: id, isEvent: false, stageLabel: "Regional enemy and container pickups" };
    pickup.chance = { kind: "conditional", value: 0.0201, semantics: "table-slot", condition: "Regional resource selection",
        trigger: { kind: "unknown", reason: "Varies by enemy or container" } };
    pickup.evidence = [{ source: "warframe-wiki", dataset: "Warframe Wiki: Region Resource", confidence: "inferred" }];
    expect(classifyRouteAvailability(pickup)).toBe("unknown");
});

function wave2Route(overrides: Partial<AcquisitionRoute>): AcquisitionRoute {
    return {
        ...route("data:test", "unknown"),
        context: {},
        ...overrides,
    };
}

const DE_EVIDENCE: AcquisitionRoute["evidence"] = [
    { source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified" },
];
const WIKI_EVIDENCE: AcquisitionRoute["evidence"] = [
    { source: "warframe-wiki", dataset: "Warframe Wiki: Test", sourceUrl: "https://wiki.warframe.com/w/Test", confidence: "verified" },
];
const WFCD_ONLY_EVIDENCE: AcquisitionRoute["evidence"] = [
    { source: "wfcd", dataset: "external/warframe-drop-data/raw/enemyModTables.json", confidence: "verified" },
];

it("classifies pinned Prime Legends Varzia packs as permanent while keeping Prime Resurgence rotational", () => {
    const legends = wave2Route({
        sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", availability: "available",
        context: { vendorId: "data:vendor/relay/varzia", variant: "Prime Legends", stageLabel: "Ember Prime Accessories Pack" },
        evidence: [
            { source: "warframe-wiki", dataset: "Warframe Wiki: Prime Legends", locator: "Prime Legends#Varzia", sourceRevision: "revid:2835000", confidence: "verified" },
            { source: "official", dataset: "Warframe Update 45: Tau", locator: "Update 45: Tau#Prime Legends", confidence: "verified" },
        ],
    });
    expect(classifyRouteAvailability(legends)).toBe("permanent");
    expect(classifyRouteAvailability({ ...legends, context: { vendorId: "data:vendor/relay/varzia" } })).toBe("rotational");
    expect(classifyRouteAvailability({ ...legends, evidence: legends.evidence.slice(0, 1) })).toBe("rotational");
});

it("requires the printed Thumper payout and its distinct encounter window", () => {
    const make = (faction: "tusk" | "narmer", prefix: "resourcebyavatar" | "enemydrop"): AcquisitionRoute => {
        const narmer = faction === "narmer";
        const sourceId = `data:${prefix}/${faction}-thumper-doma`;
        const name = `${narmer ? "Narmer" : "Tusk"} Thumper Doma`;
        const tableId = `${prefix === "enemydrop" ? "Sigil" : "Resource"} Drops by Source :: ${name} :: row[0]`;
        return { ...route(sourceId), sourceKind: "enemy", context: { enemyId: sourceId, tableId, locationLabel: "Plains of Eidolon",
            stageLabel: narmer ? `Defeat ${name} in a Narmer Bounty` : `Defeat ${name} during daytime`,
            ...(narmer ? {} : { availabilityWindow: CETUS_DAYLIGHT_WINDOW }) },
            prerequisites: [{ kind: "other", id: PR.HUB_CETUS }, ...(narmer ? [{ kind: "quest" as const, id: PR.NEW_WAR }] : [])],
            evidence: [
                { ...DE_EVIDENCE[0]!, locator: tableId },
                { ...WIKI_EVIDENCE[0]!, dataset: "Warframe Wiki: Module:DropTables/data" },
                ...(narmer ? [
                    { ...WIKI_EVIDENCE[0]!, dataset: "Warframe Wiki: Tusk Thumper", locator: "Tusk Thumper#Patch_History", field: "*New Thumper variants have been added to the Post-New War Plains of Eidolon! By selecting the Narmer Bounty you’ll find these Thumpers ambiently patrolling the Plains." },
                    { ...WIKI_EVIDENCE[0]!, dataset: "Warframe Wiki: Bounty", locator: "Bounty#Patch_History", field: "*Narmer Bounties are now always available on both Venus and Earth, regardless of what time of day it is on the Plains of Eidolon!" },
                ] : [
                    { ...WIKI_EVIDENCE[0]!, dataset: `Warframe Wiki: ${name}`, locator: `${name}#Lead`, field: `The '''${name}''' is an enemy found in the [[Plains of Eidolon]] during daytime.` },
                ]),
            ] };
    };
    for (const prefix of ["resourcebyavatar", "enemydrop"] as const) {
        const tusk = make("tusk", prefix), narmer = make("narmer", prefix);
        expect(classifyRouteAvailability(tusk)).toBe("rotational");
        expect(classifyRouteAvailability(narmer)).toBe("permanent");
        expect(classifyRouteAvailability({ ...tusk, context: { ...tusk.context, availabilityWindow: undefined } })).toBe("unknown");
        expect(classifyRouteAvailability({ ...narmer, evidence: narmer.evidence.slice(0, -1) })).toBe("unknown");
    }
});

it("separates repeatable Fornax bounties from one-time Tau quest tutorial Chips payouts", () => {
    const bounty = route("data:bounty/fornax/level-55-60-tau-fornax-docks-bounty");
    bounty.context = { bountyTier: "Level 55 - 60 Tau Fornax Docks Bounty", stageLabel: "Final stage" };
    bounty.prerequisites = [{ kind: "quest", id: PR.TAU_QUEST }];
    bounty.evidence = [{ ...DE_EVIDENCE[0]!, locator: "Tau Fornax Bounty Rewards :: Level 55 - 60 Tau Fornax Docks Bounty :: Final stage :: row[0]" }];
    expect(classifyRouteAvailability(bounty)).toBe("permanent");
    expect(classifyRouteAvailability({ ...bounty, context: { ...bounty.context, bountyTier: "Level 55 - 60 Tau Fornax Casino Bounty" } })).toBe("unknown");
    expect(classifyRouteAvailability({ ...bounty, context: { ...bounty.context, availabilityWindow: "Tau quest — Earn 1,000,000 Chips, then Visit Albrecht" } })).toBe("unknown");

    const tutorial: AcquisitionRoute = {
        ...bounty,
        sourceId: "data:quest/tau",
        sourceKind: "quest",
        repeatability: "one-time",
        context: { ...bounty.context, availabilityWindow: "Tau quest — Earn 1,000,000 Chips, then Visit Albrecht" },
        prerequisites: [{ kind: "quest", id: PR.TAU_PROLOGUE_ERIS_MORTEM }],
        evidence: [
            ...bounty.evidence,
            { ...WIKI_EVIDENCE[0]!, dataset: "Warframe Wiki: Tau (Quest)", locator: "Tau (Quest)#Walkthrough > Earn 1,000,000 Chips, then Visit Albrecht" },
        ],
    };
    expect(classifyRouteAvailability(tutorial)).toBe("permanent");
    expect(classifyRouteAvailability({ ...tutorial, sourceId: bounty.sourceId })).toBe("unknown");
    expect(classifyRouteAvailability({ ...tutorial, prerequisites: [{ kind: "quest", id: PR.TAU_QUEST }] })).toBe("unknown");
    expect(classifyRouteAvailability({ ...tutorial, repeatability: "repeatable" })).toBe("unknown");
    expect(classifyRouteAvailability({ ...tutorial, sourceKind: "mission" })).toBe("unknown");
});

it("keeps Sigma purchases tied to a Clan Dojo with a Dry Dock", () => {
    const sigma = wave2Route({ sourceId: "data:dojo/dry-dock", sourceKind: "clan", availability: "available",
        context: { variant: "Sigma", locationLabel: "Dry Dock" }, prerequisites: [{ kind: "other", id: PR.CLAN_DRY_DOCK }],
        evidence: [{ ...WIKI_EVIDENCE[0]!, dataset: "Warframe Wiki: Railjack/Armaments", locator: "Railjack/Armaments#Lead" }],
    });
    expect(classifyRouteAvailability(sigma)).toBe("permanent");
    expect(classifyRouteAvailability({ ...sigma, prerequisites: [{ kind: "other", id: PR.CLAN_DOJO }] })).toBe("unknown");
});

it("classifies the KIM inbox scene, not a weekly repeatable payout for the same scene", () => {
    const scene = wave2Route({ sourceId: "data:kim/date-scene/amir", sourceKind: "other", availability: "available",
        context: { stageLabel: "Loved", locationLabel: "Höllvania" }, repeatability: "one-time",
        prerequisites: [{ kind: "quest", id: PR.THE_HEX }],
        evidence: [{ ...DE_EVIDENCE[0]!, dataset: "Update 45: Tau", locator: "Update 45: Tau#The Hex Captura Scene Dates" }],
    });
    expect(classifyRouteAvailability(scene)).toBe("permanent");
    expect(classifyRouteAvailability({ ...scene, repeatability: "weekly" })).toBe("unknown");
});

it("requires the exact Sentinel parent as a held item, never as a consumed ingredient", () => {
    const parent = "/Lotus/Types/Sentinels/SentinelPowersuits/PrimeHeliosPowerSuit";
    const weapon = "/Lotus/Types/Sentinels/SentinelWeapons/DeconstructorPrime/PrimeHeliosGlaiveWeapon";
    const itemId = `items:${parent}`;
    const defaultWeapon = wave2Route({ sourceId: "data:sentinel/inherent", sourceKind: "other", availability: "available",
        rewardItemId: `items:${weapon}`, prerequisites: [{ kind: "item-balance", id: itemId, minimum: 1 }],
        evidence: [{ source: "public-export", dataset: "Warframe Public Export: ExportSentinels.json", confidence: "verified",
            locator: `ExportSentinels.json#${parent}.defaultWeapon`, field: `defaultWeapon: ${weapon}` }],
    });
    expect(classifyRouteAvailability(defaultWeapon)).toBe("permanent");
    expect(classifyRouteAvailability({ ...defaultWeapon, prerequisites: [],
        inputDisposition: "known", inputs: [{ itemId, count: 1 }] })).toBe("unknown");
    expect(classifyRouteAvailability({ ...defaultWeapon, prerequisites: [{ kind: "item-balance",
        id: "items:/Lotus/Types/Sentinels/SentinelPowersuits/ShadePowerSuit", minimum: 1 }] })).toBe("unknown");
});

it("classifies Oxylus Multron, pinned Netracell coffer, weekly Break Narmer Stock, and Dog Days mission Pearls strictly", () => {
    const oxylus = "/Lotus/Types/Sentinels/SentinelPowersuits/RadarPowerSuit";
    const multron = "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetComponents/HextraWeapon";
    expect(classifyRouteAvailability(wave2Route({
        sourceId: "data:sentinel/inherent",
        sourceKind: "other",
        availability: "available",
        rewardItemId: `items:${multron}`,
        prerequisites: [{ kind: "item-balance", id: `items:${oxylus}`, minimum: 1 }],
        evidence: [{
            source: "public-export",
            dataset: "Warframe Public Export: ExportSentinels.json",
            confidence: "verified",
            locator: `ExportSentinels.json#${oxylus}.defaultWeapon`,
            field: `defaultWeapon: ${multron}`,
        }],
    }))).toBe("permanent");

    expect(classifyRouteAvailability(wave2Route({
        id: "route:kahl-garrison/break-narmer-stock",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/KahlCreds",
        sourceId: "data:activity/kahl-garrison/break-narmer",
        sourceKind: "mission",
        availability: "available",
        quantityMin: null,
        quantityMax: null,
        repeatability: "weekly",
        context: { gameMode: "Break Narmer", stageLabel: "Complete weekly Break Narmer mission challenges" },
        prerequisites: [{ kind: "quest", id: "quest_veilbreaker" }],
        evidence: [
            { source: "warframe-wiki", dataset: "Warframe Wiki: Stock", locator: "Stock#Acquisition", field: "105 Stock", confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Break Narmer", locator: "Break Narmer#Lead", field: "Veilbreaker", confidence: "verified" },
        ],
    }))).toBe("rotational");

    expect(classifyRouteAvailability(wave2Route({
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/WaterFightBucks",
        sourceId: "data:events/dog-days",
        sourceKind: "event",
        availability: "available",
        context: { isEvent: true, stageLabel: "Complete Dog Days mission 1" },
        evidence: [
            { source: "warframe-wiki", dataset: "Warframe Wiki: Dog Days", locator: "Dog Days#Offerings", field: "Mission 1: 10 Pearls", confidence: "verified" },
        ],
    }))).toBe("event-limited");
});

it("distinguishes a verified stock rotation, a weekly purchase limit, and an ended operation", () => {
    const moduleProof = (locator: string): AcquisitionRoute["evidence"][number] => ({ source: "warframe-wiki",
        dataset: "Warframe Wiki: Module:Vendors/data", confidence: "verified", locator,
        sourceUrl: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", sourceRevision: "revid:2834596" });
    const guaranteed = { kind: "known", value: 1, semantics: "guaranteed" } as const;
    const weeklyWares = wave2Route({
        sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", availability: "available", repeatability: "weekly", chance: guaranteed,
        context: { tableId: "wiki-vendors/Acrithis/1", availabilityWindow: "Acrithis weekly stock rotation" },
        evidence: [moduleProof("Module:Vendors/data#Vendors[Acrithis].Offerings[1]"), {
            source: "warframe-wiki", dataset: "Warframe Wiki: Acrithis", confidence: "verified",
            sourceUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", sourceRevision: "revid:2823699",
            locator: "Acrithis#Wares", field: "Acrithis weekly stock rotation",
        }],
    });
    const steelPathCipher = wave2Route({
        sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", availability: "available", repeatability: "weekly", chance: guaranteed,
        rewardAlias: { ...weeklyWares.rewardAlias, value: "Veiled Riven Cipher" },
        context: { tableId: "wiki-vendors/The%20Steel%20Path%20Honors/1", availabilityWindow: "Steel Path Honors weekly Cipher purchase limit" },
        evidence: [moduleProof("Module:Vendors/data#Vendors[The Steel Path Honors].Offerings[1]"), {
            source: "warframe-wiki", dataset: "Warframe Wiki: The Steel Path", confidence: "verified",
            sourceUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", sourceRevision: "revid:2832660",
            locator: "The Steel Path#Steel_Essence", field: "Steel Path Honors weekly Cipher purchase limit",
        }],
    });
    const operation = wave2Route({
        sourceId: "data:vendor/relay/aspirant-zorba", sourceKind: "vendor", availability: "temporarily-unavailable", repeatability: "event-limited", chance: guaranteed,
        context: { tableId: "wiki-vendors/Atramentum/2", isEvent: true, availabilityWindow: "Operation: Atramentum (ended)" },
        evidence: [moduleProof("Module:Vendors/data#Vendors[Atramentum].Offerings[2]"), {
            source: "warframe-wiki", dataset: "Warframe Wiki: Operation: Atramentum", confidence: "verified",
            sourceUrl: "https://wiki.warframe.com/w/Operation:_Atramentum?oldid=2827201", sourceRevision: "revid:2827201",
            locator: "Operation: Atramentum#Lead", field: "Operation: Atramentum (ended)",
        }],
    });
    expect(classifyRouteAvailability(weeklyWares)).toBe("rotational");
    expect(classifyRouteAvailability({ ...weeklyWares, evidence: weeklyWares.evidence.slice(0, 1) })).toBe("permanent");
    expect(classifyRouteAvailability(steelPathCipher)).toBe("permanent");
    expect(classifyRouteAvailability(operation)).toBe("currently-inaccessible");
    expect(classifyRouteAvailability({ ...operation, availability: "retired" })).toBe("retired");
});

it("distinguishes weekly Descendia pools from Roathe's repeatable parts and rotating Invasion alerts", () => {
    for (const source of [
        "the-descendia-infernum-20-triple-arcane-rewards",
        "the-descendia-infernum-20-triple-arcane-rewards-steel-path",
        "the-descendia-infernum-6-and-13-arcane-rewards-steel-path",
        "the-descendia-uncommon-rewards-steel-path",
        "the-descendia-rare-rewards-steel-path",
        "the-descendia-common-rewards-steel-path",
        "the-descendia-steel-essence-rewards-steel-path",
        "razorback",
        "fomorian-sabotage",
    ]) {
        const published = wave2Route({ sourceId: `data:transient/${source}`, evidence: DE_EVIDENCE });
        expect(classifyRouteAvailability(published)).toBe("rotational");
        expect(classifyRouteAvailability({ ...published, sourceKind: source.startsWith("the-descendia-") ? "event" : "invasion" })).toBe("rotational");
    }
    const roathe = wave2Route({ sourceKind: "event", sourceId: "data:transient/the-descendia-roathe", evidence: DE_EVIDENCE });
    expect(classifyRouteAvailability(roathe)).toBe("permanent");
    expect(classifyRouteAvailability({ ...roathe, availability: "temporarily-unavailable" })).toBe("currently-inaccessible");
    expect(classifyRouteAvailability({ ...roathe, evidence: WFCD_ONLY_EVIDENCE })).not.toBe("permanent");
    expect(classifyRouteAvailability({ ...roathe, chance: { kind: "known", value: 0, semantics: "table-slot" } })).toBe("unknown");
});

it("keeps a verified Steel Path Nokko blueprint on the rotating bounty", () => {
    const nokko = wave2Route({
        sourceId: "data:transient/nokko-weed-the-gardens-rewards-steel-path",
        rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/NokkoBlueprint",
        availability: "available",
        context: { difficulty: "Steel Path", stageLabel: "Rare completion reward" },
        prerequisites: [{ kind: "quest", id: "quest_the_new_war" }],
        evidence: [...DE_EVIDENCE, { source: "official", dataset: "Warframe Update 40: The Vallis Undermind", confidence: "verified" }],
    });
    expect(classifyRouteAvailability(nokko)).toBe("rotational");
    expect(classifyRouteAvailability({ ...nokko,
        sourceId: "data:transient/nokko-weed-the-gardens-rewards", context: { ...nokko.context, difficulty: "Normal" },
    })).toBe("permanent");
});

describe("Wave 2 availability classification", () => {
    it("does not treat a published zero slot or a zero trigger as a current drop", () => {
        const enemy = wave2Route({ sourceId: "data:enemymod/elite-exo-cutter", sourceKind: "enemy", availability: "available",
            context: { enemyId: "data:enemymod/elite-exo-cutter" }, evidence: DE_EVIDENCE });
        expect(classifyRouteAvailability(enemy)).toBe("permanent");
        expect(classifyRouteAvailability({ ...enemy, chance: { kind: "known", value: 0, semantics: "table-slot" } })).toBe("unknown");
        expect(classifyRouteAvailability({ ...enemy, chance: { kind: "conditional", value: 0.2, semantics: "table-slot",
            condition: "Source drop roll", trigger: { kind: "known", value: 0, semantics: "independent-roll" } } })).toBe("unknown");
        expect(classifyRouteAvailability({ ...enemy, chance: { kind: "known", value: 0, semantics: "table-slot" },
            availability: "retired" })).toBe("retired");
    });

    it("classifies official DE regular enemies as permanent while keeping event/rotational/non-official enemies accurate", () => {
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "enemy",
            sourceId: "data:enemymod/vapos-tech",
            rewardItemId: "mods:/Lotus/Upgrades/Mods/Rifle/WeaponCritChanceMod",
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "enemy",
            sourceId: "data:resourcebyavatar/lancer",
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");

        for (const eventEnemy of [
            "data:enemymod/hemocyte",
            "data:enemymod/thermic-raknoid",
            "data:enemymod/fomorian",
            "data:enemymod/razorback",
            "data:enemymod/dog-days",
            "data:enemymod/nightwatch-reaver",
            "data:enemymod/zealoid-prelate",
            "data:enemymod/wolf-of-saturn-six",
            "data:enemymod/saturn-six-fugitive",
            "data:enemymod/angst-level-0-100",
        ]) {
            const result = classifyRouteAvailability(wave2Route({
                sourceKind: "enemy",
                sourceId: eventEnemy,
                evidence: DE_EVIDENCE,
            }));
            expect(result).toBe("event-limited");
            expect(result).not.toBe("permanent");
        }

        for (const rotationalEnemy of [
            "data:enemymod/ghoul-auger",
            "data:enemymod/narmer-lancer",
            "data:enemymod/eidolon-hydrolyst",
        ]) {
            const result = classifyRouteAvailability(wave2Route({
                sourceKind: "enemy",
                sourceId: rotationalEnemy,
                evidence: DE_EVIDENCE,
            }));
            expect(result).toBe("rotational");
            expect(result).not.toBe("permanent");
        }

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "enemy",
            sourceId: "data:enemydrop/ghoul-auger",
            availability: "available",
            context: { nodeId: "data:node/mars/olympus", isEvent: false },
            evidence: [
                { source: "official", dataset: "Digital Extremes published drop tables", field: "Ghoul weapon blueprint and component drop slots", confidence: "verified" },
                { source: "official", dataset: "Warframe Update 38.6: Yareli Prime", confidence: "verified" },
            ],
        }))).toBe("permanent");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "enemy",
            sourceId: "data:enemymod/vapos-tech",
            evidence: WFCD_ONLY_EVIDENCE,
        }))).toBe("unknown");
    });

    it("classifies regular, rotational, event, retired, and ambiguous mission routes accurately", () => {
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:bounty/cetus/level-40-60-cetus-bounty",
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:bounty/solaris/level-100-100-orb-vallis-bounty",
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:bounty/deimos/level-25-30-cambion-drift-bounty",
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:bounty/cetus/level-15-25-ghoul-bounty",
            evidence: DE_EVIDENCE,
        }))).toBe("rotational");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:bounty/cetus/level-15-25-plague-star",
            evidence: DE_EVIDENCE,
        }))).toBe("event-limited");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:node/saturn/kasios-rest-extra",
            context: { nodeId: "data:node/saturn/kasios-rest-extra", gameMode: "Skirmish", isEvent: false },
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:key/mutalist-alad-v-assassinate",
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:key/orokin-derelict-assassinate",
            evidence: DE_EVIDENCE,
        }))).toBe("retired");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:key/baro-voidsignal",
            evidence: DE_EVIDENCE,
        }))).toBe("rotational");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:key/times-up",
            evidence: DE_EVIDENCE,
        }))).toBe("unknown");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:transient/arbitrations",
            evidence: DE_EVIDENCE,
        }))).toBe("rotational");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:transient/derelict-vault",
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "mission",
            sourceId: "data:transient/nokko-weed-the-gardens-rewards-steel-path",
            evidence: DE_EVIDENCE,
        }))).toBe("rotational");
    });

    it("classifies vendors, other, market, quest, clan, nightwave, and circuit routes and preserves unverified unknown", () => {
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "vendor",
            sourceId: "data:conclave/mistral",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "vendor",
            sourceId: "data:vendor/deimos/son",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "vendor",
            sourceId: "data:baro/void-trader",
            evidence: WIKI_EVIDENCE,
        }))).toBe("rotational");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "vendor",
            sourceId: "data:vendor/syndicate/operational-supply",
            evidence: WIKI_EVIDENCE,
        }))).toBe("event-limited");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "other",
            sourceId: "data:system/daily-tribute",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "other",
            sourceId: "data:duviri/kullervo",
            evidence: WIKI_EVIDENCE,
        }))).toBe("rotational");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "market",
            sourceId: "data:market/tennogen-steam",
            evidence: WIKI_EVIDENCE,
        }))).toBe("unknown");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "quest",
            sourceId: "data:quest/rising-tide",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "clan",
            sourceId: "data:dojo/chem-lab",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "nightwave",
            sourceId: "data:nightwave/cred-offerings",
            evidence: WIKI_EVIDENCE,
        }))).toBe("rotational");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "circuit",
            sourceId: "data:transient/duviri-circuit",
            context: { tableId: "transientRewards/Duviri Circuit/flat" },
            evidence: DE_EVIDENCE,
        }))).toBe("permanent");

        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "vendor",
            sourceId: "data:vendor/deimos/son",
            evidence: WFCD_ONLY_EVIDENCE,
        }))).toBe("unknown");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "nightwave",
            sourceId: "data:nightwave/cred-offerings",
            evidence: WFCD_ONLY_EVIDENCE,
        }))).toBe("unknown");
    });

    it("classifies Wave 3/4 verified Cetus processing, conservation, Railjack armaments, medallions, and Hex vendor routes as permanent", () => {
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "other",
            sourceId: "data:fishing/cetus/processing",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "other",
            sourceId: "data:activity/cetus/conservation",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "other",
            sourceId: "data:railjack/armaments",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "other",
            sourceId: "data:syndicate/arbiters-medallions",
            evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Syndicate Medallions", sourceUrl: "https://wiki.warframe.com/w/Syndicate_Medallions", confidence: "verified" }],
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "vendor",
            sourceId: "data:vendor/syndicate/the-hex",
            evidence: WIKI_EVIDENCE,
        }))).toBe("permanent");
        expect(classifyRouteAvailability(wave2Route({
            sourceKind: "circuit",
            sourceId: "data:duviri/circuit/steel-path",
            context: { difficulty: "Steel Path", availabilityWindow: "Weekly Circuit rotation" },
            evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: The Circuit", sourceUrl: "https://wiki.warframe.com/w/The_Circuit", confidence: "verified" }],
        }))).toBe("rotational");
    });
});
