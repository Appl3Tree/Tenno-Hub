import { describe, expect, it } from "vitest";
import keyRewardsRaw from "../../external/warframe-drop-data/raw/keyRewards.json";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability, type AcquisitionAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { getAcquisitionSourceAvailability } from "../../src/domain/logic/acquisitionAvailability";
import { dataSourceId } from "../lib/normalizedAcquisitionRoutes";
import {
    buildOfficialRouteAdditionReport,
    parseOfficialDropTables,
    reconcileOfficialDropTables,
} from "../lib/officialDropTables";
import { linkOfficialModTables } from "../lib/officialModTableCrosswalk";
import {
    auditIronWakeFlawedRoutes,
    buildVerifiedReauditAcquisitionRoutes,
    IRON_WAKE_FLAWED_MODS,
    REAUDIT_OPTIONAL_NEW_SOURCE_DEFINITIONS,
    REAUDIT_SOURCE_IDS,
    type ReauditCatalogRecordLite,
} from "../lib/verifiedReauditAcquisitionRoutes";

const ALLOWED_EVIDENCE_HOSTS: Readonly<Record<string, true>> = {
    "www.warframe.com": true,
    "wiki.warframe.com": true,
    "warframe.fandom.com": true,
};

const FLAWED_BLUNDERBUSS_ID = "mods:/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner";
const FLAWED_ANTITOXIN_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistancePoisonBeginner";
const BASE_BLUNDERBUSS_ID = "mods:/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod";
const WOLF_HOOD_BP_ID = "items:/Lotus/Types/Recipes/OperatorArmour/Hood/RealOperatorWolfHoodBlueprint";
const REDLINE_BARRAGE_ID = "mods:/Lotus/Powersuits/Runner/RunnerRedlineAugmentCard";

const JACKAL_BLUNDERBUSS_TABLE_ID = "9fd531ec185b75e7b4f91700eef72478";
const JACKAL_ORGAN_SHATTER_TABLE_ID = "557274f8f67ba26958ca2a839c21264c";

const OFFICIAL_EVIDENCE: AcquisitionRoute["evidence"] = [
    {
        source: "official",
        dataset: "Digital Extremes published drop tables",
        sourceUrl: "https://www.warframe.com/droptables",
        confidence: "verified",
    },
];

function makeBaseRoute(overrides: Partial<AcquisitionRoute> = {}): AcquisitionRoute {
    return {
        id: "route:test",
        rewardItemId: BASE_BLUNDERBUSS_ID,
        sourceId: "data:node/saturn/dione",
        sourceKind: "mission",
        rewardAlias: {
            value: "Blunderbuss",
            scope: "exact-source",
            sourceDataset: "Digital Extremes published drop tables",
            rationale: "test",
            evidence: OFFICIAL_EVIDENCE[0]!,
        },
        context: {},
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 0.0843, semantics: "table-slot" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "none",
        prerequisites: [],
        availability: "available",
        evidence: OFFICIAL_EVIDENCE,
        ...overrides,
    };
}

it.each([
    ["BeastWeakenedImmunityMod", REAUDIT_SOURCE_IDS.VENDOR_SON, "Deimos", "AnimalTagInfestedNexiferaCommon", 1, "AnimalTagInfestedNexiferaRare", 1, "3 Amethyst Nexifera Tags + 1 Scarlet Nexifera Tag"],
    ["KubrowHeatConversionMod", REAUDIT_SOURCE_IDS.VENDOR_THE_BUSINESS, "Solaris", "AnimalTagStoverUncommon", 5, "AnimalTagStoverRare", 3, "3 Fuming Dax Stover Tags + 3 Fire-Veined Stover Tags"],
] as const)("uses one named-vendor price for %s and retains the competing quote as evidence", (path, sourceId, region, first, firstCount, second, secondCount, competingValue) => {
    const modPath = `/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/${path}`;
    const rewardItemId = `mods:${modPath}`;
    const firstPath = `/Lotus/Types/Items/${region}/${first}`;
    const secondPath = `/Lotus/Types/Items/${region}/${second}`;
    const routes = buildVerifiedReauditAcquisitionRoutes({
        existingRoutes: [], sourceIndex: { [sourceId]: {} },
        catalog: {
            [rewardItemId]: { path: modPath, displayName: path, categories: ["Mods"] },
            [`items:${firstPath}`]: { path: firstPath, displayName: first, categories: ["Resources"] },
            [`items:${secondPath}`]: { path: secondPath, displayName: second, categories: ["Resources"] },
        },
    });
    expect(routes).toMatchObject([{
        rewardItemId, sourceId,
        inputs: [{ itemId: `items:${firstPath}`, count: firstCount }, { itemId: `items:${secondPath}`, count: secondCount }],
        disagreements: [{ competingValue }],
    }]);
});

it("does not turn the finished Vitus Illumina vendor offer into a blueprint purchase", () => {
    const path = "/Lotus/Types/Recipes/Components/EliteAlertShipDecoBlueprint";
    const currencyPath = "/Lotus/Types/Items/MiscItems/Elitium";
    const sourceId = REAUDIT_SOURCE_IDS.VENDOR_ARBITRATION_HONORS;
    const blueprintId = `items:${path}`;
    const routes = buildVerifiedReauditAcquisitionRoutes({
        existingRoutes: [], sourceIndex: { [sourceId]: {} },
        catalog: {
            [blueprintId]: { path, displayName: "Vitus Illumina Blueprint", categories: ["Recipes"] },
            [`items:${currencyPath}`]: { path: currencyPath, displayName: "Vitus Essence", categories: ["Resources"] },
        },
    });
    expect(routes.find(route => route.rewardItemId === blueprintId && route.sourceId === sourceId)).toBeUndefined();
});

describe("Iron Wake Flawed Mods & verified reaudit routes", () => {
    const catalog: Record<string, ReauditCatalogRecordLite> = {};
    for (const [rawPath, flawedName] of IRON_WAKE_FLAWED_MODS) {
        catalog[`mods:${rawPath}`] = {
            displayName: flawedName,
            path: rawPath,
            categories: ["Mods"],
        };
    }
    catalog["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower"] = {
        displayName: "Power Drift",
        path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower",
        categories: ["Mods"],
    };
    catalog[WOLF_HOOD_BP_ID] = {
        displayName: "Wolf Hood Blueprint",
        path: "/Lotus/Types/Recipes/OperatorArmour/Hood/RealOperatorWolfHoodBlueprint",
        categories: ["Recipes"],
    };
    catalog[REDLINE_BARRAGE_ID] = {
        displayName: "Redline Barrage",
        path: "/Lotus/Powersuits/Runner/RunnerRedlineAugmentCard",
        categories: ["Mods"],
    };

    const sourceIndex: Record<string, unknown> = Object.fromEntries(
        Object.values(REAUDIT_SOURCE_IDS).map((id) => [id, { id }]),
    );

    const emitted = buildVerifiedReauditAcquisitionRoutes({
        existingRoutes: [],
        catalog,
        sourceIndex,
    });

    it("emits known 10,000 Credit cost for Flawed Blunderbuss and valid Credit costs for all 103 Iron Wake Flawed Mods", () => {
        expect(IRON_WAKE_FLAWED_MODS).toHaveLength(103);

        const ironWakeRoutes = emitted.filter(
            (route) => route.sourceId === REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS,
        );
        expect(ironWakeRoutes).toHaveLength(103);

        const flawedBlunderbuss = ironWakeRoutes.find((route) => route.rewardItemId === FLAWED_BLUNDERBUSS_ID);
        expect(flawedBlunderbuss).toBeDefined();
        expect(flawedBlunderbuss?.costsDisposition).toBe("known");
        expect(flawedBlunderbuss?.costs).toEqual([{ currencyId: "currency:credits", amount: 10000 }]);

        const flawedAntitoxin = ironWakeRoutes.find((route) => route.rewardItemId === FLAWED_ANTITOXIN_ID);
        expect(flawedAntitoxin?.costsDisposition).toBe("known");
        expect(flawedAntitoxin?.costs).toEqual([{ currencyId: "currency:credits", amount: 10000 }]);

        for (const [rawPath, , rarity, expectedCredits] of IRON_WAKE_FLAWED_MODS) {
            const route = ironWakeRoutes.find((r) => r.rewardItemId === `mods:${rawPath}`);
            expect(route, `missing route for ${rawPath}`).toBeDefined();
            expect(route!.costsDisposition).toBe("known");
            expect(route!.costs).toEqual([{ currencyId: "currency:credits", amount: expectedCredits }]);
            expect(expectedCredits).toBeGreaterThan(0);
            if ( `mods:${rawPath}` === FLAWED_ANTITOXIN_ID) {
                expect(expectedCredits).toBe(10000);
            } else if (rarity === "COMMON") {
                expect(expectedCredits).toBe(10000);
            } else if (rarity === "UNCOMMON") {
                expect(expectedCredits).toBe(20000);
            } else {
                expect(expectedCredits).toBe(30000);
            }
        }

        expect(() => auditIronWakeFlawedRoutes(ironWakeRoutes)).not.toThrow();
    });

    it("preserves Cressa Tal spelling, authoritative-only URLs, Wolf Hood Cred cost, and Syndicate Rank 5 prerequisites", () => {
        for (const def of REAUDIT_OPTIONAL_NEW_SOURCE_DEFINITIONS) {
            expect(def.label).not.toMatch(/cressa\s+tel\b/i);
        }
        const ironWakeDef = REAUDIT_OPTIONAL_NEW_SOURCE_DEFINITIONS.find(
            (def) => def.id === REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS,
        );
        expect(ironWakeDef?.label).toContain("Cressa Tal");

        for (const route of emitted) {
            const combinedText = JSON.stringify([route.context, route.evidence]);
            expect(combinedText).not.toMatch(/cressa\s+tel\b/i);
            if (route.sourceId === REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS) {
                expect(route.context.locationLabel).toContain("Cressa Tal");
            }
            for (const ev of route.evidence) {
                if (!ev.sourceUrl) continue;
                const host = new URL(ev.sourceUrl).hostname.toLowerCase();
                expect(ALLOWED_EVIDENCE_HOSTS[host], `disallowed host ${host} in ${ev.sourceUrl}`).toBe(true);
            }
        }

        const wolfHoodRoute = emitted.find((route) => route.rewardItemId === WOLF_HOOD_BP_ID);
        expect(wolfHoodRoute?.costsDisposition).toBe("known");
        expect(wolfHoodRoute?.costs).toEqual([{ currencyId: "currency:nightwave-cred", amount: 35 }]);

        const hexisAugment = emitted.find(
            (route) =>
                route.rewardItemId === REDLINE_BARRAGE_ID
                && route.sourceId === REAUDIT_SOURCE_IDS.VENDOR_ARBITERS_OF_HEXIS,
        );
        expect(hexisAugment?.prerequisites).toContainEqual({
            kind: "syndicate-rank",
            id: "syndicate_arbiters_of_hexis_rank5",
        });

        // Audit helper catches mutated credit costs, Cressa Tel typos, and scraper URLs
        const mutatedAntitoxin: AcquisitionRoute = {
            ...emitted.find((route) => route.rewardItemId === FLAWED_ANTITOXIN_ID)!,
            costs: [{ currencyId: "currency:credits", amount: 20000 }],
        };
        expect(() => auditIronWakeFlawedRoutes([mutatedAntitoxin])).toThrow(/Flawed Antitoxin.*credit cost.*currency:credits=10000/);
    });
});

describe("officialDropTables exact enemy table _id disambiguation", () => {
    const jackalHtml = `<h2>Mod Drops by Source:</h2><table>
<tr><th>Jackal</th><th>Mod Drop Chance: 20.00%</th></tr>
<tr><td></td><td>Organ Shatter</td><td>Common (37.94%)</td></tr>
<tr><td></td><td>Reach</td><td>Common (37.94%)</td></tr>
<tr><td></td><td>Shocking Touch</td><td>Rare (3.69%)</td></tr>
<tr><td></td><td>Molten Impact</td><td>Rare (3.69%)</td></tr>
<tr><td></td><td>North Wind</td><td>Rare (3.69%)</td></tr>
<tr><td></td><td>Reflex Coil</td><td>Rare (3.69%)</td></tr>
<tr><td></td><td>Fever Strike</td><td>Rare (3.69%)</td></tr>
<tr><td></td><td>Stretch</td><td>Rare (3.69%)</td></tr>
<tr><td></td><td>Life Strike</td><td>Rare (1.01%)</td></tr>
<tr><td></td><td>Split Chamber</td><td>Rare (1.01%)</td></tr>
<tr><th>Jackal</th><th>Mod Drop Chance: 100.00%</th></tr>
<tr><td></td><td>Blunderbuss</td><td>Common (75.88%)</td></tr>
<tr><td></td><td>Ruinous Extension</td><td>Rare (7.37%)</td></tr>
<tr><td></td><td>Shell Compression</td><td>Rare (7.37%)</td></tr>
<tr><td></td><td>Tactical Pump</td><td>Rare (7.37%)</td></tr>
<tr><td></td><td>Shock Absorbers</td><td>Rare (1.01%)</td></tr>
<tr><td></td><td>Handspring</td><td>Rare (1.01%)</td></tr>
</table>`;

    const jackalEnemyModTablesRaw = {
        enemyModTables: [
            {
                _id: JACKAL_ORGAN_SHATTER_TABLE_ID,
                enemyName: "Jackal",
                enemyModDropChance: 20,
                mods: [
                    { modName: "Organ Shatter", chance: 37.94 },
                    { modName: "Reach", chance: 37.94 },
                    { modName: "Shocking Touch", chance: 3.69 },
                    { modName: "Molten Impact", chance: 3.69 },
                    { modName: "North Wind", chance: 3.69 },
                    { modName: "Reflex Coil", chance: 3.69 },
                    { modName: "Fever Strike", chance: 3.69 },
                    { modName: "Stretch", chance: 3.69 },
                    { modName: "Life Strike", chance: 1.01 },
                    { modName: "Split Chamber", chance: 1.01 },
                ],
            },
            {
                _id: JACKAL_BLUNDERBUSS_TABLE_ID,
                enemyName: "Jackal",
                enemyModDropChance: 100,
                mods: [
                    { modName: "Blunderbuss", chance: 75.88 },
                    { modName: "Ruinous Extension", chance: 7.37 },
                    { modName: "Shell Compression", chance: 7.37 },
                    { modName: "Tactical Pump", chance: 7.37 },
                    { modName: "Shock Absorbers", chance: 1.01 },
                    { modName: "Handspring", chance: 1.01 },
                ],
            },
        ],
    };

    const linkedRows = linkOfficialModTables(parseOfficialDropTables(jackalHtml).rows, jackalEnemyModTablesRaw);

    const makeJackalAnchor = (tableId: string, modName: string, itemId: string): AcquisitionRoute =>
        makeBaseRoute({
            id: `route:jackal/${tableId}/${modName}`,
            rewardItemId: itemId,
            sourceId: "data:enemymod/jackal",
            sourceKind: "enemy",
            rewardAlias: {
                value: modName,
                scope: "exact-source",
                sourceDataset: "external/warframe-drop-data/raw/enemyModTables.json",
                rationale: "test",
                evidence: { source: "wfcd", dataset: "enemyModTables.json", confidence: "verified" },
            },
            context: {
                enemyId: "data:enemymod/jackal",
                locationLabel: "Jackal",
                tableId: `enemyModTables/Jackal/${tableId}`,
            },
            chance: { kind: "unknown", reason: "test" },
        });

    it("binds Jackal Blunderbuss exclusively to 9fd531ec185b75e7b4f91700eef72478 even when 557274f8... sorts first or is the sole existing anchor", () => {
        const blunderbussRow = linkedRows.find((r) => r.label === "Blunderbuss");
        expect(blunderbussRow?.sourceTableId).toBe(JACKAL_BLUNDERBUSS_TABLE_ID);

        const resolveBlunderbussOnly = (name: string) =>
            name === "Blunderbuss"
                ? {
                    id: BASE_BLUNDERBUSS_ID,
                    evidence: { source: "wfcd" as const, dataset: "Mods.json", confidence: "verified" as const },
                }
                : null;
        const sources = { "data:enemymod/jackal": { label: "Jackal" } };

        // Case 1: Both Jackal table anchors exist; 557274f8... sorts alphabetically before 9fd531ec...
        const bothAnchors = [
            makeJackalAnchor(JACKAL_ORGAN_SHATTER_TABLE_ID, "Organ Shatter", "mods:/Lotus/Upgrades/Mods/Melee/WeaponCritDamageMod"),
            makeJackalAnchor(JACKAL_BLUNDERBUSS_TABLE_ID, "Handspring", "mods:/Lotus/Upgrades/Mods/Warframe/AvatarHandspringMod"),
        ];
        const reportWithBoth = buildOfficialRouteAdditionReport(bothAnchors, linkedRows, resolveBlunderbussOnly, sources);
        expect(reportWithBoth.routes).toHaveLength(1);
        expect(reportWithBoth.routes[0]?.context.tableId).toBe(`enemyModTables/Jackal/${JACKAL_BLUNDERBUSS_TABLE_ID}`);
        expect(reportWithBoth.routes[0]?.context.tableId).not.toContain(JACKAL_ORGAN_SHATTER_TABLE_ID);
        expect(reportWithBoth.routes[0]?.chance).toEqual({
            kind: "conditional",
            value: expect.closeTo(0.7588, 8),
            semantics: "table-slot",
            condition: "Source drop roll",
            trigger: { kind: "known", value: 1, semantics: "independent-roll" },
        });

        // Case 2: Only the 20% Organ Shatter table anchor exists in routes; Blunderbuss must STILL synthesize exact 9fd531ec... tableId
        const onlyWrongTableAnchor = [
            makeJackalAnchor(JACKAL_ORGAN_SHATTER_TABLE_ID, "Organ Shatter", "mods:/Lotus/Upgrades/Mods/Melee/WeaponCritDamageMod"),
        ];
        const reportWithoutExactAnchor = buildOfficialRouteAdditionReport(
            onlyWrongTableAnchor,
            linkedRows,
            resolveBlunderbussOnly,
            sources,
        );
        expect(reportWithoutExactAnchor.routes).toHaveLength(1);
        expect(reportWithoutExactAnchor.routes[0]?.context).toEqual({
            locationLabel: "Jackal",
            enemyId: "data:enemymod/jackal",
            tableId: `enemyModTables/Jackal/${JACKAL_BLUNDERBUSS_TABLE_ID}`,
        });
        expect(reportWithoutExactAnchor.routes[0]?.context.tableId).not.toContain(JACKAL_ORGAN_SHATTER_TABLE_ID);

        // Case 3: reconcileOfficialDropTables never patches a mis-anchored 557274f8... Blunderbuss route, only exact 9fd531ec...
        const wrongBlunderbussRoute = makeJackalAnchor(JACKAL_ORGAN_SHATTER_TABLE_ID, "Blunderbuss", BASE_BLUNDERBUSS_ID);
        const rightBlunderbussRoute = makeJackalAnchor(JACKAL_BLUNDERBUSS_TABLE_ID, "Blunderbuss", BASE_BLUNDERBUSS_ID);
        const reconciled = reconcileOfficialDropTables(
            [wrongBlunderbussRoute, rightBlunderbussRoute],
            linkedRows,
            (name) => (name === "Blunderbuss" ? { status: "resolved", id: BASE_BLUNDERBUSS_ID } : { status: "missing" }),
        );
        expect(reconciled.patches.map((p) => p.id)).toEqual([rightBlunderbussRoute.id]);
    });
});

describe("classifyRouteAvailability Key Rewards, Index: Endurance, and Star Chart rotation letters", () => {
    const BLUNDERBUSS_QUEST_KEY_SOURCES = [
        "data:key/recover-the-orokin-archive",
        "data:key/the-aftermath",
        "data:key/times-up",
        "data:key/table-for-two",
        "data:key/sunkiller",
        "data:key/hot-mess",
        "data:key/another-betrayer",
        "data:key/family-reunion",
    ] as const;

    it("keeps all 8 Blunderbuss quest Key Rewards tables as unknown rather than promoting unverified quest decks to permanent", () => {
        for (const sourceId of BLUNDERBUSS_QUEST_KEY_SOURCES) {
            const classification = classifyRouteAvailability(
                makeBaseRoute({
                    sourceKind: "mission",
                    sourceId,
                    availability: "unknown",
                    context: { tableId: `keyRewards/${sourceId}`, rotation: "B", variant: sourceId },
                }),
            );
            expect(classification, sourceId).toBe("unknown");
            expect(classification, sourceId).not.toBe("permanent");
        }
    });

    it("classifies every keyRewards.json sourceId accurately (verified repeatable/rotational/event/retired vs unverified story-quest decks)", () => {
        const expectedBySourceId: Readonly<Record<string, AcquisitionAvailability>> = {
            "data:key/recover-the-orokin-archive": "unknown",
            "data:key/acquire-the-incubator-segment": "unknown",
            "data:key/the-aftermath": "unknown",
            "data:key/times-up": "unknown",
            "data:key/table-for-two": "unknown",
            "data:key/sunkiller": "unknown",
            "data:key/hot-mess": "unknown",
            "data:key/another-betrayer": "unknown",
            "data:key/family-reunion": "unknown",
            "data:key/the-xoris": "unknown",
            "data:key/mutalist-alad-v-assassinate": "permanent",
            "data:key/jordas-golem-assassinate": "permanent",
            "data:key/abyssal-beacon": "permanent",
            "data:key/enter-nihils-oubliette": "permanent",
            "data:key/help-clem-retrieve-the-relic": "rotational",
            "data:key/archon-amar": "rotational",
            "data:key/archon-boreal": "rotational",
            "data:key/archon-nira": "rotational",
            "data:key/baro-voidsignal": "rotational",
            "data:key/kullervos-hold": "rotational",
            "data:key/galleon-of-ghouls": "event-limited",
            "data:key/operation-orphix-venom": "retired",
            "data:key/orokin-derelict-assassinate": "retired",
            "data:key/vay-hek-frequency-triangulator": "retired",
        };

        const uniqueKeySourceIds = Array.from(
            new Set(keyRewardsRaw.keyRewards.map((entry) => dataSourceId(["key", entry.keyName]))),
        );
        expect(uniqueKeySourceIds.length).toBeGreaterThanOrEqual(24);

        for (const sourceId of uniqueKeySourceIds) {
            const actual = classifyRouteAvailability(
                makeBaseRoute({
                    sourceKind: "mission",
                    sourceId,
                    availability: "unknown",
                    context: { tableId: `keyRewards/${sourceId}`, rotation: "C" },
                }),
            );
            expect(actual, `mismatch for ${sourceId}`).toBe(expectedBySourceId[sourceId]);
        }
    });

    it("keeps The Index available but treats unsupported Aegaeon and Opik event tables as unverified", () => {
        for (const indexSourceId of [
            "data:node/neptune/the-index-endurance",
            "data:node/neptune/the-index-endurance-low-risk",
            "data:node/neptune/the-index-endurance-medium-risk",
            "data:node/neptune/the-index-endurance-high-risk",
        ]) {
            expect(
                classifyRouteAvailability(
                    makeBaseRoute({
                        sourceKind: "mission",
                        sourceId: indexSourceId,
                        availability: "unknown",
                        context: {
                            nodeId: indexSourceId,
                            gameMode: "Arena",
                            isEvent: true,
                            rotation: "C",
                        },
                    }),
                ),
                indexSourceId,
            ).toBe("permanent");
        }

        for (const [nonActiveEventNodeId, gameMode] of [
            ["data:node/saturn/aegaeon", "Spy"],
            ["data:node/phobos/opik", "Rush"],
        ] as const) {
            const result = classifyRouteAvailability(
                makeBaseRoute({
                    sourceKind: "mission",
                    sourceId: nonActiveEventNodeId,
                    availability: "unknown",
                    context: {
                        nodeId: nonActiveEventNodeId,
                        gameMode,
                        isEvent: true,
                        rotation: "B",
                    },
                }),
            );
            expect(result, nonActiveEventNodeId).toBe("unknown");
            expect(getAcquisitionSourceAvailability(nonActiveEventNodeId), nonActiveEventNodeId).toBe("unknown");
        }
    });

    it("never treats rotation letters A/B/C on permanent Spy or Defense nodes as rotational/time-limited", () => {
        for (const [nodeId, gameMode] of [
            ["data:node/saturn/dione", "Spy"],
            ["data:node/saturn/helene", "Defense"],
        ] as const) {
            for (const rotation of ["A", "B", "C"] as const) {
                expect(
                    classifyRouteAvailability(
                        makeBaseRoute({
                            sourceKind: "mission",
                            sourceId: nodeId,
                            availability: "unknown",
                            context: {
                                nodeId,
                                gameMode,
                                isEvent: false,
                                rotation,
                            },
                        }),
                    ),
                    `${nodeId} rotation ${rotation}`,
                ).toBe("permanent");
            }
        }
    });
});
