import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../normalizedFarmingData";
import { classifyRouteAvailability } from "../routeAvailabilityClassification";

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

describe("Wave 2 availability classification", () => {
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
            evidence: DE_EVIDENCE,
        }))).toBe("rotational");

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
