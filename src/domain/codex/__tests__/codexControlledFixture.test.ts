import { describe, expect, it } from "vitest";
import { createCodexQueryClient } from "../codexClient";
import { seedPreparedCodexDataset } from "../codexDataLoader";
import {
    executeCodexQuery,
    prepareCodexDataset,
    type CodexQueryRequestPayload,
    type CodexWorkerPlayerOverlay,
} from "../codexEngine";
import type {
    CodexAvailabilityKey,
    CodexCategoryKey,
    CodexIndexEntry,
    CodexMasteryFilter,
    CodexOwnershipMode,
    CodexPrimeStateCode,
} from "../codexTypes";
import type { CodexReleaseRecord } from "../releaseVersion";

const FIXTURE_TIMELINE: readonly CodexReleaseRecord[] = [
    {
        id: "u41.0.9",
        segments: [41, 0, 9],
        majorFamily: 41,
        chronologicalOrder: 0,
        officialName: "Hotfix 41.0.9",
        updateTitle: null,
        aliases: ["41.0.9"],
        date: "2026-03-20",
        platformScope: "PC",
        patchNotesUrl: "https://www.warframe.com/patch-notes",
        wikiUrl: null,
        isMajorLaunch: false,
        isNamedMidCycle: false,
        isHotfix: true,
    },
    {
        id: "u42.0",
        segments: [42, 0],
        majorFamily: 42,
        chronologicalOrder: 1,
        officialName: "Update 42.0",
        updateTitle: "The Shadowgrapher",
        aliases: ["42", "U42", "42.0"],
        date: "2026-04-01",
        platformScope: "PC",
        patchNotesUrl: "https://www.warframe.com/patch-notes",
        wikiUrl: null,
        isMajorLaunch: true,
        isNamedMidCycle: false,
        isHotfix: false,
    },
    {
        id: "u42.0.2",
        segments: [42, 0, 2],
        majorFamily: 42,
        chronologicalOrder: 2,
        officialName: "Hotfix 42.0.2",
        updateTitle: null,
        aliases: ["42.0.2"],
        date: "2026-04-05",
        platformScope: "PC",
        patchNotesUrl: "https://www.warframe.com/patch-notes",
        wikiUrl: null,
        isMajorLaunch: false,
        isNamedMidCycle: false,
        isHotfix: true,
    },
    {
        id: "u42.0.5",
        segments: [42, 0, 5],
        majorFamily: 42,
        chronologicalOrder: 3,
        officialName: "Hotfix 42.0.5",
        updateTitle: null,
        aliases: ["42.0.5"],
        date: "2026-04-12",
        platformScope: "PC",
        patchNotesUrl: "https://www.warframe.com/patch-notes",
        wikiUrl: null,
        isMajorLaunch: false,
        isNamedMidCycle: false,
        isHotfix: true,
    },
    {
        id: "u42.0.6",
        segments: [42, 0, 6],
        majorFamily: 42,
        chronologicalOrder: 4,
        officialName: "Hotfix 42.0.6",
        updateTitle: null,
        aliases: ["42.0.6"],
        date: "2026-04-22",
        platformScope: "PC",
        patchNotesUrl: "https://www.warframe.com/patch-notes",
        wikiUrl: null,
        isMajorLaunch: false,
        isNamedMidCycle: false,
        isHotfix: true,
    },
    {
        id: "u43.0",
        segments: [43, 0],
        majorFamily: 43,
        chronologicalOrder: 5,
        officialName: "Update 43.0",
        updateTitle: "Constellations",
        aliases: ["43", "U43", "43.0"],
        date: "2026-06-17",
        platformScope: "PC",
        patchNotesUrl: "https://www.warframe.com/patch-notes",
        wikiUrl: null,
        isMajorLaunch: true,
        isNamedMidCycle: false,
        isHotfix: false,
    },
];

function makeEntry(args: {
    cid: string;
    name: string;
    cat: CodexCategoryKey;
    ownMode: CodexOwnershipMode;
    primeState: CodexPrimeStateCode;
    relId: string;
    major: number;
    ord: number;
    groupKey?: string;
    groupLabel?: string;
    isGroupRoot?: boolean;
}): CodexIndexEntry {
    const detailKind = args.cat === "mods" ? "mod" : args.cat === "arcanes" ? "arcane" : "item";
    return {
        cid: args.cid,
        path: `/Fixture/${args.cid}`,
        detailKind,
        name: args.name,
        subtitle: args.cat,
        cat: args.cat,
        subcat: args.cat,
        ownMode: args.ownMode,
        groupKey: args.groupKey ?? `item:${args.cid}`,
        groupLabel: args.groupLabel ?? args.name,
        isGroupRoot: args.isGroupRoot ?? true,
        prec: "exact",
        relId: args.relId,
        major: args.major,
        minOrd: args.ord,
        maxOrd: args.ord,
        relLabel: args.relId.toUpperCase(),
        relDate: "2026-04-01",
        mr: args.ownMode === "equipment_mastery" ? 8 : null,
        primeState: args.primeState,
        goalEligible: args.ownMode !== "cosmetic_untracked",
        spoilerPrereq: null,
        kw: [args.name, args.cat],
    };
}

/**
 * Deterministic Section 7 Controlled Fixture:
 * - Boundary controls immediately before (Z_BEFORE at u41.0.9) and after (Z_AFTER at u43.0) family 42
 * - Fictional IDs A..L spread across u42.0, u42.0.2, u42.0.5, u42.0.6 inside family 42
 */
const FIXTURE_ENTRIES: readonly CodexIndexEntry[] = [
    makeEntry({
        cid: "Z_BEFORE",
        name: "Boundary Before U42",
        cat: "weapons",
        ownMode: "equipment_mastery",
        primeState: 0,
        relId: "u41.0.9",
        major: 41,
        ord: 0,
    }),
    makeEntry({
        cid: "A",
        name: "Alpha Weapon",
        cat: "weapons",
        ownMode: "equipment_mastery",
        primeState: 0,
        relId: "u42.0",
        major: 42,
        ord: 1,
    }),
    makeEntry({
        cid: "B",
        name: "Bravo Warframe",
        cat: "warframes",
        ownMode: "equipment_mastery",
        primeState: 0,
        relId: "u42.0",
        major: 42,
        ord: 1,
        groupKey: "equip:B",
        groupLabel: "Bravo Warframe",
        isGroupRoot: true,
    }),
    makeEntry({
        cid: "C",
        name: "Charlie Mod",
        cat: "mods",
        ownMode: "rank_collection",
        primeState: 0,
        relId: "u42.0.2",
        major: 42,
        ord: 2,
    }),
    makeEntry({
        cid: "D",
        name: "Delta Arcane",
        cat: "arcanes",
        ownMode: "rank_collection",
        primeState: 0,
        relId: "u42.0.2",
        major: 42,
        ord: 2,
    }),
    makeEntry({
        cid: "E",
        name: "Echo Blueprint for B",
        cat: "blueprints",
        ownMode: "stock_balance",
        primeState: 0,
        relId: "u42.0",
        major: 42,
        ord: 1,
        groupKey: "equip:B",
        groupLabel: "Bravo Warframe",
        isGroupRoot: false,
    }),
    makeEntry({
        cid: "F",
        name: "Foxtrot Vaulted Prime Weapon",
        cat: "weapons",
        ownMode: "equipment_mastery",
        primeState: 2,
        relId: "u42.0.5",
        major: 42,
        ord: 3,
        groupKey: "equip:F",
        groupLabel: "Foxtrot Vaulted Prime Weapon",
        isGroupRoot: true,
    }),
    makeEntry({
        cid: "G",
        name: "Golf Available Prime Warframe",
        cat: "warframes",
        ownMode: "equipment_mastery",
        primeState: 1,
        relId: "u42.0.6",
        major: 42,
        ord: 4,
        groupKey: "equip:G",
        groupLabel: "Golf Available Prime Warframe",
        isGroupRoot: true,
    }),
    makeEntry({
        cid: "H",
        name: "Hotel Resurgence Prime Weapon",
        cat: "weapons",
        ownMode: "equipment_mastery",
        primeState: 2, // statically vaulted, promoted via active Prime Resurgence in overlay!
        relId: "u42.0.6",
        major: 42,
        ord: 4,
    }),
    makeEntry({
        cid: "I",
        name: "India Blueprint for F",
        cat: "blueprints",
        ownMode: "stock_balance",
        primeState: 2,
        relId: "u42.0.5",
        major: 42,
        ord: 3,
        groupKey: "equip:F",
        groupLabel: "Foxtrot Vaulted Prime Weapon",
        isGroupRoot: false,
    }),
    makeEntry({
        cid: "J",
        name: "Juliet Component for G",
        cat: "components",
        ownMode: "stock_balance",
        primeState: 1,
        relId: "u42.0.6",
        major: 42,
        ord: 4,
        groupKey: "equip:G",
        groupLabel: "Golf Available Prime Warframe",
        isGroupRoot: false,
    }),
    makeEntry({
        cid: "K",
        name: "Kilo Companion",
        cat: "companions",
        ownMode: "equipment_mastery",
        primeState: 0,
        relId: "u42.0.2",
        major: 42,
        ord: 2,
    }),
    makeEntry({
        cid: "L",
        name: "Lima Unresolved Component",
        cat: "components",
        ownMode: "stock_balance",
        primeState: 3, // unresolved Prime classification!
        relId: "u42.0.5",
        major: 42,
        ord: 3,
    }),
    makeEntry({
        cid: "Z_AFTER",
        name: "Boundary After U42",
        cat: "warframes",
        ownMode: "equipment_mastery",
        primeState: 1,
        relId: "u43.0",
        major: 43,
        ord: 5,
    }),
];

function makeBaseOverlay(overrides: Partial<CodexWorkerPlayerOverlay> = {}): CodexWorkerPlayerOverlay {
    return {
        hasEquipmentOrStockData: false,
        hasStockInventorySnapshot: false,
        hasModOrArcaneData: true,
        // A is owned (incomplete mastery); B was mastered then sold (qty=0); K has no reliable history
        ownedCounts: { A: 1 },
        recordedZeroCids: ["B", "D"],
        ownedModPaths: ["/Fixture/C"], // C is max-rank Mod
        ownedArcanePaths: [], // D is missing Arcane
        masteredCids: ["B", "G"], // B and G confirmed mastered
        activeGoalCids: [],
        completedPrereqIds: [],
        spoilerProtection: true,
        resurgenceCids: ["H"], // H is currently obtainable through active Prime Resurgence
        ...overrides,
    };
}

function makeU42Query(args: {
    includeCategories?: CodexCategoryKey[];
    excludeCategories?: CodexCategoryKey[];
    includeAvailability?: CodexAvailabilityKey[];
    excludeAvailability?: CodexAvailabilityKey[];
    mastery?: CodexMasteryFilter;
    groupRelated?: boolean;
    sort?: CodexQueryRequestPayload["sort"];
    overlay?: CodexWorkerPlayerOverlay;
} = {}): CodexQueryRequestPayload {
    return {
        q: "",
        releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
        includeCategories: args.includeCategories ?? [],
        excludeCategories: args.excludeCategories ?? [],
        includeAvailability: args.includeAvailability ?? [],
        excludeAvailability: args.excludeAvailability ?? [],
        ownership: "all",
        goalsOnly: false,
        mastery: args.mastery ?? "all",
        groupRelated: args.groupRelated ?? false,
        releaseStatus: "all",
        sort: args.sort ?? "az",
        overlay: args.overlay ?? makeBaseOverlay(),
    };
}

const dataset = prepareCodexDataset(FIXTURE_TIMELINE, FIXTURE_ENTRIES);

describe("Section 7 Deterministic Controlled Fixture (A..L + Boundary Controls)", () => {
    const TABLE_CASES: ReadonlyArray<{
        label: string;
        query: CodexQueryRequestPayload;
        expectedIds: readonly string[];
    }> = [
        {
            label: "All",
            query: makeU42Query(),
            expectedIds: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"],
        },
        {
            label: "Include Blueprints",
            query: makeU42Query({ includeCategories: ["blueprints"] }),
            expectedIds: ["E", "I"],
        },
        {
            label: "Exclude Blueprints",
            query: makeU42Query({ excludeCategories: ["blueprints"] }),
            expectedIds: ["A", "B", "C", "D", "F", "G", "H", "J", "K", "L"],
        },
        {
            label: "Exclude Blueprints and Components",
            query: makeU42Query({ excludeCategories: ["blueprints", "components"] }),
            expectedIds: ["A", "B", "C", "D", "F", "G", "H", "K"],
        },
        {
            label: "Include Vaulted Primes",
            query: makeU42Query({ includeAvailability: ["prime_vaulted"] }),
            expectedIds: ["F", "I"],
        },
        {
            label: "Exclude Vaulted Primes",
            query: makeU42Query({ excludeAvailability: ["prime_vaulted"] }),
            expectedIds: ["A", "B", "C", "D", "E", "G", "H", "J", "K", "L"],
        },
        {
            label: "Include both Prime groups",
            query: makeU42Query({ includeAvailability: ["prime_available", "prime_vaulted"] }),
            expectedIds: ["F", "G", "H", "I", "J"],
        },
        {
            label: "Include Available Primes and Non-Prime (omits unresolved L)",
            query: makeU42Query({ includeAvailability: ["prime_available", "non_prime"] }),
            expectedIds: ["A", "B", "C", "D", "E", "G", "H", "J", "K"],
        },
        {
            label: "Mastered",
            query: makeU42Query({ mastery: "mastered" }),
            expectedIds: ["B", "G"],
        },
        {
            label: "Not mastered (broad hide_mastered)",
            query: makeU42Query({ mastery: "hide_mastered" }),
            expectedIds: ["A", "C", "D", "E", "F", "H", "I", "J", "K", "L"],
        },
        {
            label: "Not mastered with equipment only",
            query: makeU42Query({ mastery: "unmastered" }),
            expectedIds: ["A", "F", "H", "K"],
        },
        {
            label: "Exclude Blueprints, exclude Vaulted Primes, Not mastered",
            query: makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
            }),
            expectedIds: ["A", "C", "D", "H", "J", "K", "L"],
        },
        {
            label: "Same combination, also exclude Mods",
            query: makeU42Query({
                excludeCategories: ["blueprints", "mods"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
            }),
            expectedIds: ["A", "D", "H", "J", "K", "L"],
        },
        {
            label: "Include Weapons and Mods, exclude Vaulted Primes",
            query: makeU42Query({
                includeCategories: ["weapons", "mods"],
                excludeAvailability: ["prime_vaulted"],
            }),
            expectedIds: ["A", "C", "H"],
        },
        {
            label: "Include Mods, Not mastered with equipment only",
            query: makeU42Query({
                includeCategories: ["mods"],
                mastery: "unmastered",
            }),
            expectedIds: [],
        },
        {
            label: "Exclude Blueprints, exclude Vaulted Primes, Not mastered with equipment only",
            query: makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "unmastered",
            }),
            expectedIds: ["A", "H", "K"],
        },
    ];

    for (const tc of TABLE_CASES) {
        it(`matches exact expected IDs for '${tc.label}' and excludes boundary controls`, () => {
            const res = executeCodexQuery(dataset, tc.query);
            const actualIds = res.rows.map((r) => r.entry.cid);
            expect(actualIds).not.toContain("Z_BEFORE");
            expect(actualIds).not.toContain("Z_AFTER");
            expect(actualIds).toEqual(tc.expectedIds);
            expect(res.totalMatchingCount).toBe(tc.expectedIds.length);
        });
    }

    it("proves the step-by-step combined journey and independent Resurgence / Mastery snapshot deltas", () => {
        // 1. Combined search: Exclude Blueprints + Exclude Vaulted Primes + Not mastered
        const step1 = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
            }),
        );
        expect(step1.rows.map((r) => r.entry.cid)).toEqual(["A", "C", "D", "H", "J", "K", "L"]);
        const rowH = step1.rows.find((r) => r.entry.cid === "H")!;
        expect(rowH.isPrimeResurgence).toBe(true);
        expect(rowH.entry.primeState).toBe(2); // underlying vault history preserved

        // 2. Also exclude Mods -> removes C alone
        const step2 = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints", "mods"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
            }),
        );
        expect(step2.rows.map((r) => r.entry.cid)).toEqual(["A", "D", "H", "J", "K", "L"]);

        // 3. Clear Mods exclusion -> C returns
        const step3 = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
            }),
        );
        expect(step3.rows.map((r) => r.entry.cid)).toEqual(["A", "C", "D", "H", "J", "K", "L"]);

        // 4. Remove Hide mastered -> B and G return while E, F, and I stay hidden
        const step4 = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "all",
            }),
        );
        expect(step4.rows.map((r) => r.entry.cid)).toEqual(["A", "B", "C", "D", "G", "H", "J", "K", "L"]);

        // 5. Change H from active Prime Resurgence to confirmed vaulted -> ONLY H leaves original combined result
        const step5NoResurgence = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
                overlay: makeBaseOverlay({ resurgenceCids: [] }),
            }),
        );
        expect(step5NoResurgence.rows.map((r) => r.entry.cid)).toEqual(["A", "C", "D", "J", "K", "L"]);

        // 6. Change player's status on A to confirmed mastered -> ONLY A leaves original combined result
        const step6AMastered = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
                overlay: makeBaseOverlay({ masteredCids: ["A", "B", "G"] }),
            }),
        );
        expect(step6AMastered.rows.map((r) => r.entry.cid)).toEqual(["C", "D", "H", "J", "K", "L"]);
    });

    it("verifies documented sort modes, grouped context-only parent isolation, and worker/fallback parity", async () => {
        // Chronological newest vs oldest across u42.0 (200), u42.0.2 (201), u42.0.5 (202), u42.0.6 (203)
        const newest = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
                sort: "newest",
            }),
        );
        expect(newest.rows.map((r) => r.entry.cid)).toEqual(["H", "J", "L", "C", "D", "K", "A"]);

        const oldest = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
                sort: "oldest",
            }),
        );
        expect(oldest.rows.map((r) => r.entry.cid)).toEqual(["A", "C", "D", "K", "L", "H", "J"]);

        // Grouping enabled on combined search: G is hidden by Hide mastered, while J (Component for G) matches.
        // G appears ONLY as isContextOnlyParent=true, excluded from totalMatchingCount and allMatchingGoalSelectableCids!
        const grouped = executeCodexQuery(
            dataset,
            makeU42Query({
                excludeCategories: ["blueprints"],
                excludeAvailability: ["prime_vaulted"],
                mastery: "hide_mastered",
                groupRelated: true,
            }),
        );
        expect(grouped.totalMatchingCount).toBe(7);
        const contextRowG = grouped.rows.find((r) => r.entry.cid === "G")!;
        expect(contextRowG.isContextOnlyParent).toBe(true);
        expect(contextRowG.isMastered).toBe(false);
        expect(contextRowG.groupChildren?.map((c) => c.entry.cid)).toEqual(["J"]);
        expect(grouped.allMatchingGoalSelectableCids).not.toContain("G");
        expect(grouped.allMatchingGoalSelectableCids).toContain("J");

        // Worker vs forced main-thread fallback parity
        seedPreparedCodexDataset(FIXTURE_ENTRIES, FIXTURE_TIMELINE);
        const payload = makeU42Query({
            excludeCategories: ["blueprints"],
            excludeAvailability: ["prime_vaulted"],
            mastery: "hide_mastered",
        });

        const simWorkerClient = createCodexQueryClient(() => {
            const stub = {
                onmessage: null as ((ev: MessageEvent) => void) | null,
                onerror: null as (() => void) | null,
                postMessage(msg: { id: number; type: string; payload?: CodexQueryRequestPayload }) {
                    queueMicrotask(() => {
                        if (msg.type === "query" && msg.payload) {
                            const res = executeCodexQuery(dataset, msg.payload);
                            stub.onmessage?.({ data: { id: msg.id, type: "query_ok", result: res } } as MessageEvent);
                        }
                    });
                },
                terminate() {},
            };
            return stub;
        }, false);

        const fallbackClient = createCodexQueryClient(() => {
            throw new Error("worker disabled");
        }, true);

        const [workerRes, fallbackRes] = await Promise.all([
            simWorkerClient.query(payload),
            fallbackClient.query(payload),
        ]);
        expect(workerRes?.rows.map((r) => r.entry.cid)).toEqual(["A", "C", "D", "H", "J", "K", "L"]);
        expect(fallbackRes?.rows.map((r) => r.entry.cid)).toEqual(["A", "C", "D", "H", "J", "K", "L"]);
        expect(fallbackRes).toEqual(workerRes);

        simWorkerClient.dispose();
        fallbackClient.dispose();
    });
});
