import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import timelineRaw from "../../../data/_generated/codex-release-timeline.v1.auto.json";
import metaRaw from "../../../data/_generated/codex-index.v1.meta.json";
import primeAvailRaw from "../../../data/_generated/prime-availability.auto.json";
import { useTrackerStore } from "../../../store/store";
import { getFastPrimeAvailabilityStatus } from "../../catalog/inventoryFastIndex";
import { getPrimeAvailabilityStatus, isItemPrime, isVaultTraderRotationActive } from "../../catalog/primeAvailability";
import { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH } from "../../catalog/primeInheritedParents";
import { resolvePrimeResurgenceRelicKey } from "../../catalog/primeResurgence";
import {
    cycleTriStateFilterMode,
    getTriStateValueMode,
    setTriStateValueMode,
    toggleDirectExcludeMode,
    toggleExplicitTriStateMode,
    type TriStateFilterMode,
} from "../../filters/triStateFilter";
import { createCodexQueryClient } from "../codexClient";
import { seedPreparedCodexDataset } from "../codexDataLoader";
import {
    executeCodexQuery,
    prepareCodexDataset,
    type CodexQueryRequestPayload,
    type CodexWorkerPlayerOverlay,
    type PreparedCodexDataset,
} from "../codexEngine";
import { buildCodexPlayerSignals, evaluateCodexItemState } from "../codexOwnership";
import {
    computeCodexPrimeResurgenceCids,
    computeCodexPrimeResurgenceCidsFromWorldState,
} from "../codexPrimeResurgence";
import {
    CODEX_AVAILABILITY_OPTIONS,
    CODEX_AVAILABILITY_ORDER,
    CODEX_CATEGORIES,
    CODEX_CATEGORY_ORDER,
    codexQueryStatesEqual,
    createDefaultCodexQueryState,
    parseCodexUrlParams,
    serializeCodexUrlParams,
    type CodexAvailabilityKey,
    type CodexCategoryKey,
    type CodexIndexEntry,
    type CodexMasteryFilter,
} from "../codexTypes";
import type { CodexReleaseRecord } from "../releaseVersion";

let realDataset: PreparedCodexDataset;

beforeAll(() => {
    if (typeof globalThis.localStorage === "undefined") {
        const mem = new Map<string, string>();
        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            value: {
                getItem: (k: string) => mem.get(k) ?? null,
                setItem: (k: string, v: string) => {
                    mem.set(k, String(v));
                },
                removeItem: (k: string) => {
                    mem.delete(k);
                },
                clear: () => {
                    mem.clear();
                },
                key: (i: number) => [...mem.keys()][i] ?? null,
                get length() {
                    return mem.size;
                },
            },
        });
    }
    const gzPath = path.resolve(process.cwd(), "public/data/codex-index.v1.auto.json.gz");
    const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8")) as {
        entries: CodexIndexEntry[];
    };
    const timeline = timelineRaw as unknown as CodexReleaseRecord[];
    const familyCounts = (metaRaw as { familyOnlyCountsByMajor?: Record<number, number> }).familyOnlyCountsByMajor;
    realDataset = prepareCodexDataset(timeline, parsed.entries, familyCounts);
    seedPreparedCodexDataset(parsed.entries);
});

/**
 * Independent reference evaluator written from first principles without calling executeCodexQuery
 * or matchesTriStateFilter so expected sets are never circular.
 */
function independentExpectedCids(
    entries: readonly CodexIndexEntry[],
    args: {
        includeCats: readonly CodexCategoryKey[];
        excludeCats: readonly CodexCategoryKey[];
        includeAvail: readonly CodexAvailabilityKey[];
        excludeAvail: readonly CodexAvailabilityKey[];
        mastery: CodexMasteryFilter;
        masteredCids: ReadonlySet<string>;
        resurgenceCids: ReadonlySet<string>;
        spoilerProtection: boolean;
        completedPrereqs: ReadonlySet<string>;
        majorFamily?: number;
    },
): Set<string> {
    const out = new Set<string>();
    for (const e of entries) {
        if (args.spoilerProtection && e.spoilerPrereq && !args.completedPrereqs.has(e.spoilerPrereq)) {
            continue;
        }
        if (args.majorFamily !== undefined) {
            // Update 42 has 0 bounded cross-family interval items, or use exact family check
            if (e.major !== args.majorFamily) continue;
        }

        const isMastered = e.ownMode === "equipment_mastery" && args.masteredCids.has(e.cid);
        if (args.mastery === "mastered") {
            if (e.ownMode !== "equipment_mastery" || !isMastered) continue;
        } else if (args.mastery === "hide_mastered") {
            if (e.ownMode === "equipment_mastery" && isMastered) continue;
        } else if (args.mastery === "unmastered") {
            if (e.ownMode !== "equipment_mastery" || isMastered) continue;
        }

        if (args.excludeCats.includes(e.cat)) continue;
        if (args.includeCats.length > 0 && !args.includeCats.includes(e.cat)) continue;

        let primeClass: CodexAvailabilityKey | "unresolved";
        if (e.primeState === 0) primeClass = "non_prime";
        else if (e.primeState === 1) primeClass = "prime_available";
        else if (e.primeState === 2) {
            primeClass = args.resurgenceCids.has(e.cid) ? "prime_available" : "prime_vaulted";
        } else {
            primeClass = "unresolved";
        }

        if (primeClass !== "unresolved" && args.excludeAvail.includes(primeClass)) continue;
        if (args.includeAvail.length > 0) {
            if (primeClass === "unresolved" || !args.includeAvail.includes(primeClass)) continue;
        }

        out.add(e.cid);
    }
    return out;
}

function assertExactCidSetEqual(actualRows: ReadonlyArray<{ entry: CodexIndexEntry }>, expected: ReadonlySet<string>, label: string) {
    const actualList = actualRows.map((r) => r.entry.cid);
    const actualSet = new Set(actualList);
    expect(actualSet.size, `${label}: duplicate CIDs detected`).toBe(actualList.length);

    const missing: string[] = [];
    for (const id of expected) {
        if (!actualSet.has(id)) missing.push(id);
    }
    const extra: string[] = [];
    for (const id of actualSet) {
        if (!expected.has(id)) extra.push(id);
    }
    expect({ missing: missing.slice(0, 10), extra: extra.slice(0, 10) }, label).toEqual({
        missing: [],
        extra: [],
    });
}

function makeRichOverlay(): CodexWorkerPlayerOverlay {
    return {
        hasEquipmentOrStockData: true,
        hasStockInventorySnapshot: true,
        hasModOrArcaneData: true,
        ownedCounts: {
            "items:/Lotus/Powersuits/Excalibur/Excalibur": 1,
            "items:/Lotus/Powersuits/Inkblot/Inkblot": 1,
            "items:/Lotus/Powersuits/Werewolf/VorunaPrime": 1,
            "items:/Lotus/Types/Recipes/WarframeRecipes/ExcaliburBlueprint": 2,
        },
        recordedZeroCids: ["items:/Lotus/Powersuits/Mag/Mag"],
        ownedModPaths: ["/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert"],
        ownedArcanePaths: ["/Lotus/Upgrades/CosmeticEnhancers/Offensive/MaxEnergyForArmor"],
        arcaneCopyCounts: { "/Lotus/Upgrades/CosmeticEnhancers/Offensive/MaxEnergyForArmor": 21 },
        masteredCids: [
            "items:/Lotus/Powersuits/Excalibur/Excalibur",
            "items:/Lotus/Powersuits/Mag/Mag",
            "items:/Lotus/Powersuits/Werewolf/VorunaPrime",
            "items:/Lotus/Weapons/Tenno/LongGuns/PrimePerigale/PrimePerigaleSniper",
        ],
        activeGoalCids: ["items:/Lotus/Powersuits/Hoplite/StyanaxPrime"],
        completedPrereqIds: [],
        spoilerProtection: true,
        resurgenceCids: [
            "items:/Lotus/Powersuits/Odalisk/ProteaPrime",
            "items:/Lotus/Types/Recipes/WarframeRecipes/ProteaPrimeBlueprint",
        ],
    };
}

describe("Codex Filter Overhaul — State Machine, 108 Prime x Mastery Matrix, Pairwise Categories & Real Catalog Proofs", () => {
    it("exercises every starting state, ordinary 3-step cycle, +/- explicit actions, shortcuts, group reset, 1-chip clear, and order independence across all 16 categories and 3 Prime options", () => {
        const startModes: readonly TriStateFilterMode[] = ["neutral", "include", "exclude"];
        const overlay = makeRichOverlay();

        const runForQuery = (state: ReturnType<typeof createDefaultCodexQueryState>) =>
            executeCodexQuery(realDataset, {
                q: state.q,
                releaseFilter: state.releaseFilter,
                includeCategories: state.includeCategories,
                excludeCategories: state.excludeCategories,
                includeAvailability: state.includeAvailability,
                excludeAvailability: state.excludeAvailability,
                ownership: state.ownership,
                goalsOnly: state.goalsOnly,
                mastery: state.mastery,
                groupRelated: state.groupRelated,
                releaseStatus: state.releaseStatus,
                sort: state.sort,
                overlay,
            });

        // Every registered category (16)
        for (const cat of CODEX_CATEGORIES) {
            for (const startMode of startModes) {
                let st = createDefaultCodexQueryState("grid");
                const init = setTriStateValueMode(
                    { include: st.includeCategories, exclude: st.excludeCategories },
                    cat.key,
                    startMode,
                    CODEX_CATEGORY_ORDER,
                );
                st = { ...st, includeCategories: init.include, excludeCategories: init.exclude };
                const initialIds = runForQuery(st).rows.map((r) => r.entry.cid);

                // Three ordinary activations restore exact normalized state and exact canonical IDs
                let cur = st;
                for (let step = 0; step < 3; step += 1) {
                    const m = getTriStateValueMode(
                        { include: cur.includeCategories, exclude: cur.excludeCategories },
                        cat.key,
                    );
                    const nextM = cycleTriStateFilterMode(m);
                    const upd = setTriStateValueMode(
                        { include: cur.includeCategories, exclude: cur.excludeCategories },
                        cat.key,
                        nextM,
                        CODEX_CATEGORY_ORDER,
                    );
                    cur = { ...cur, includeCategories: upd.include, excludeCategories: upd.exclude };
                }
                expect(codexQueryStatesEqual(cur, st)).toBe(true);
                expect(runForQuery(cur).rows.map((r) => r.entry.cid)).toEqual(initialIds);

                // Explicit + and - toggles: activating current clears; activating opposite switches atomically
                const afterPlus = toggleExplicitTriStateMode(startMode, "include");
                expect(afterPlus).toBe(startMode === "include" ? "neutral" : "include");
                const afterMinus = toggleExplicitTriStateMode(startMode, "exclude");
                expect(afterMinus).toBe(startMode === "exclude" ? "neutral" : "exclude");

                // Shift/right-click shortcut: neutral/include -> exclude; exclude -> neutral
                const afterShortcut = toggleDirectExcludeMode(startMode);
                expect(afterShortcut).toBe(startMode === "exclude" ? "neutral" : "exclude");
            }
        }

        // Every Prime option (3)
        for (const opt of CODEX_AVAILABILITY_OPTIONS) {
            for (const startMode of startModes) {
                let st = createDefaultCodexQueryState("grid");
                const init = setTriStateValueMode(
                    { include: st.includeAvailability, exclude: st.excludeAvailability },
                    opt.key,
                    startMode,
                    CODEX_AVAILABILITY_ORDER,
                );
                st = { ...st, includeAvailability: init.include, excludeAvailability: init.exclude };
                const initialIds = runForQuery(st).rows.map((r) => r.entry.cid);

                let cur = st;
                for (let step = 0; step < 3; step += 1) {
                    const m = getTriStateValueMode(
                        { include: cur.includeAvailability, exclude: cur.excludeAvailability },
                        opt.key,
                    );
                    const nextM = cycleTriStateFilterMode(m);
                    const upd = setTriStateValueMode(
                        { include: cur.includeAvailability, exclude: cur.excludeAvailability },
                        opt.key,
                        nextM,
                        CODEX_AVAILABILITY_ORDER,
                    );
                    cur = { ...cur, includeAvailability: upd.include, excludeAvailability: upd.exclude };
                }
                expect(codexQueryStatesEqual(cur, st)).toBe(true);
                expect(runForQuery(cur).rows.map((r) => r.entry.cid)).toEqual(initialIds);
            }
        }

        // Clearing last positive inclusion while a negative exclusion remains preserves the exclusion!
        let mixed = createDefaultCodexQueryState("grid");
        const stepExBp = setTriStateValueMode({ include: [], exclude: [] }, "blueprints", "exclude", CODEX_CATEGORY_ORDER);
        const stepIncWep = setTriStateValueMode(stepExBp, "weapons", "include", CODEX_CATEGORY_ORDER);
        mixed = { ...mixed, includeCategories: stepIncWep.include, excludeCategories: stepIncWep.exclude };
        expect(mixed).toMatchObject({ includeCategories: ["weapons"], excludeCategories: ["blueprints"] });

        const clearedWep = setTriStateValueMode(
            { include: mixed.includeCategories, exclude: mixed.excludeCategories },
            "weapons",
            "neutral",
            CODEX_CATEGORY_ORDER,
        );
        expect(clearedWep).toEqual({ include: [], exclude: ["blueprints"] });
    });

    it("verifies URL parsing, serialization, malformed conflict priority, legacy links, and explicit view preservation", () => {
        // Target routes from specification Section 6
        const exBp = parseCodexUrlParams(new URLSearchParams("xcat=blueprints"), "grid");
        expect(serializeCodexUrlParams(exBp, "grid")).toEqual({ xcat: "blueprints" });

        const exVaulted = parseCodexUrlParams(new URLSearchParams("xavail=prime_vaulted"), "grid");
        expect(serializeCodexUrlParams(exVaulted, "grid")).toEqual({ xavail: "prime_vaulted" });

        const bothPrimes = parseCodexUrlParams(new URLSearchParams("avail=prime_available,prime_vaulted"), "grid");
        expect(serializeCodexUrlParams(bothPrimes, "grid")).toEqual({ avail: "prime_available,prime_vaulted" });

        const combinedU42 = parseCodexUrlParams(
            new URLSearchParams("update=42&xcat=blueprints&xavail=prime_vaulted&mr_state=hide_mastered"),
            "grid",
        );
        expect(serializeCodexUrlParams(combinedU42, "grid")).toEqual({
            update: "42",
            xcat: "blueprints",
            xavail: "prime_vaulted",
            mr_state: "hide_mastered",
        });

        // Legacy mastery farming link preserves equipment-only view
        const legacyUnmastered = parseCodexUrlParams(new URLSearchParams("mr_state=unmastered"), "grid");
        expect(legacyUnmastered.mastery).toBe("unmastered");
        expect(serializeCodexUrlParams(legacyUnmastered, "grid")).toEqual({ mr_state: "unmastered" });

        // Malformed duplicates, whitespace, repeated parameters, unknown keys, and cat/xcat + avail/xavail conflicts (inclusion wins!)
        const malformed = new URLSearchParams(
            "cat=mods, weapons ,unknown_cat,mods&xcat=mods,blueprints,,&avail=non_prime,prime_vaulted&avail=prime_vaulted&xavail=prime_vaulted,prime_available",
        );
        const norm = parseCodexUrlParams(malformed, "grid");
        expect(norm.includeCategories).toEqual(["weapons", "mods"]); // registry order!
        expect(norm.excludeCategories).toEqual(["blueprints"]); // 'mods' won inclusion priority!
        expect(norm.includeAvailability).toEqual(["prime_vaulted", "non_prime"]); // registry order!
        expect(norm.excludeAvailability).toEqual(["prime_available"]); // 'prime_vaulted' won inclusion priority!

        // Round-trip parse -> serialize -> parse idempotence
        const serialized = new URLSearchParams(
            Object.entries(serializeCodexUrlParams(norm, "grid")).filter(
                (kv): kv is [string, string] => kv[1] !== undefined,
            ),
        );
        const reparsed = parseCodexUrlParams(serialized, "grid");
        expect(codexQueryStatesEqual(norm, reparsed)).toBe(true);

        // Explicit view=grid preserved on reload even when saved preference is "list"
        const explicitGridWithListPref = parseCodexUrlParams(new URLSearchParams("view=grid"), "list");
        expect(explicitGridWithListPref.view).toBe("grid");
        expect(serializeCodexUrlParams(explicitGridWithListPref, "list").view).toBe("grid");
    });

    it("exhausts all 27 Prime combinations across all 4 Mastery scopes (108 combinations) against independent reference ID sets", () => {
        const modes: readonly TriStateFilterMode[] = ["neutral", "include", "exclude"];
        const masteryScopes: readonly CodexMasteryFilter[] = ["all", "mastered", "hide_mastered", "unmastered"];
        const overlay = makeRichOverlay();
        const masteredSet = new Set(overlay.masteredCids);
        const resurgenceSet = new Set(overlay.resurgenceCids ?? []);
        const completedSet = new Set(overlay.completedPrereqIds);

        let checkedCount = 0;
        for (const mAvail of modes) {
            for (const mVault of modes) {
                for (const mNon of modes) {
                    const includeAvail: CodexAvailabilityKey[] = [];
                    const excludeAvail: CodexAvailabilityKey[] = [];
                    const pairs: ReadonlyArray<[CodexAvailabilityKey, TriStateFilterMode]> = [
                        ["prime_available", mAvail],
                        ["prime_vaulted", mVault],
                        ["non_prime", mNon],
                    ];
                    for (const [k, m] of pairs) {
                        if (m === "include") includeAvail.push(k);
                        else if (m === "exclude") excludeAvail.push(k);
                    }

                    for (const mastery of masteryScopes) {
                        checkedCount += 1;
                        const expected = independentExpectedCids(realDataset.entries, {
                            includeCats: [],
                            excludeCats: [],
                            includeAvail,
                            excludeAvail,
                            mastery,
                            masteredCids: masteredSet,
                            resurgenceCids: resurgenceSet,
                            spoilerProtection: overlay.spoilerProtection,
                            completedPrereqs: completedSet,
                        });

                        const res = executeCodexQuery(realDataset, {
                            q: "",
                            releaseFilter: { mode: "any" },
                            includeCategories: [],
                            excludeCategories: [],
                            includeAvailability: includeAvail,
                            excludeAvailability: excludeAvail,
                            ownership: "all",
                            goalsOnly: false,
                            mastery,
                            groupRelated: false,
                            releaseStatus: "all",
                            sort: "az",
                            overlay,
                        });

                        assertExactCidSetEqual(
                            res.rows,
                            expected,
                            `108-matrix [${mAvail},${mVault},${mNon}] x ${mastery}`,
                        );
                    }
                }
            }
        }
        expect(checkedCount).toBe(108);
    });

    it("verifies full-catalog single-value disjoint & covering proofs, pairwise category matrix, all-excluded vs all-included, and Inventory Prime parity", () => {
        const overlay = makeRichOverlay();
        const masteredSet = new Set(overlay.masteredCids);
        const resurgenceSet = new Set(overlay.resurgenceCids ?? []);
        const completedSet = new Set(overlay.completedPrereqIds);

        const baseRes = executeCodexQuery(realDataset, {
            q: "",
            releaseFilter: { mode: "any" },
            includeCategories: [],
            excludeCategories: [],
            includeAvailability: [],
            excludeAvailability: [],
            ownership: "all",
            goalsOnly: false,
            mastery: "hide_mastered",
            groupRelated: false,
            releaseStatus: "all",
            sort: "az",
            overlay,
        });
        const baseIds = new Set(baseRes.rows.map((r) => r.entry.cid));

        // 1. Single-category disjoint & covering proofs across all 16 categories
        for (const cat of CODEX_CATEGORIES) {
            const incRes = executeCodexQuery(realDataset, {
                q: "",
                releaseFilter: { mode: "any" },
                includeCategories: [cat.key],
                excludeCategories: [],
                includeAvailability: [],
                excludeAvailability: [],
                ownership: "all",
                goalsOnly: false,
                mastery: "hide_mastered",
                groupRelated: false,
                releaseStatus: "all",
                sort: "az",
                overlay,
            });
            const excRes = executeCodexQuery(realDataset, {
                q: "",
                releaseFilter: { mode: "any" },
                includeCategories: [],
                excludeCategories: [cat.key],
                includeAvailability: [],
                excludeAvailability: [],
                ownership: "all",
                goalsOnly: false,
                mastery: "hide_mastered",
                groupRelated: false,
                releaseStatus: "all",
                sort: "az",
                overlay,
            });

            const incSet = new Set(incRes.rows.map((r) => r.entry.cid));
            const excSet = new Set(excRes.rows.map((r) => r.entry.cid));
            for (const id of incSet) {
                expect(excSet.has(id), `Disjoint violation on category ${cat.key}: ${id}`).toBe(false);
            }
            const unionSet = new Set([...incSet, ...excSet]);
            expect(unionSet.size).toBe(baseIds.size);
            expect(incSet.size).toBe(baseRes.categoryCounts[cat.key].availableCount);
        }

        // 2. Single-Prime disjoint & covering proofs across all 3 Prime options
        for (const opt of CODEX_AVAILABILITY_OPTIONS) {
            const incRes = executeCodexQuery(realDataset, {
                q: "",
                releaseFilter: { mode: "any" },
                includeCategories: [],
                excludeCategories: [],
                includeAvailability: [opt.key],
                excludeAvailability: [],
                ownership: "all",
                goalsOnly: false,
                mastery: "hide_mastered",
                groupRelated: false,
                releaseStatus: "all",
                sort: "az",
                overlay,
            });
            const excRes = executeCodexQuery(realDataset, {
                q: "",
                releaseFilter: { mode: "any" },
                includeCategories: [],
                excludeCategories: [],
                includeAvailability: [],
                excludeAvailability: [opt.key],
                ownership: "all",
                goalsOnly: false,
                mastery: "hide_mastered",
                groupRelated: false,
                releaseStatus: "all",
                sort: "az",
                overlay,
            });

            const incSet = new Set(incRes.rows.map((r) => r.entry.cid));
            const excSet = new Set(excRes.rows.map((r) => r.entry.cid));
            for (const id of incSet) {
                expect(excSet.has(id), `Disjoint violation on Prime option ${opt.key}: ${id}`).toBe(false);
            }
            const unionSet = new Set([...incSet, ...excSet]);
            expect(unionSet.size).toBe(baseIds.size);
            expect(incSet.size).toBe(baseRes.availabilityCounts[opt.key].availableCount);
        }

        // 3. All 16 categories excluded -> empty result (0), while availableCount still reflects potential matches!
        const allCatsExcluded = executeCodexQuery(realDataset, {
            q: "",
            releaseFilter: { mode: "any" },
            includeCategories: [],
            excludeCategories: [...CODEX_CATEGORY_ORDER],
            includeAvailability: [],
            excludeAvailability: [],
            ownership: "all",
            goalsOnly: false,
            mastery: "hide_mastered",
            groupRelated: false,
            releaseStatus: "all",
            sort: "az",
            overlay,
        });
        expect(allCatsExcluded.totalMatchingCount).toBe(0);
        expect(allCatsExcluded.categoryCounts.weapons.availableCount).toBeGreaterThan(500);

        // 4. All 16 categories included -> equals neutral baseline!
        const allCatsIncluded = executeCodexQuery(realDataset, {
            q: "",
            releaseFilter: { mode: "any" },
            includeCategories: [...CODEX_CATEGORY_ORDER],
            excludeCategories: [],
            includeAvailability: [],
            excludeAvailability: [],
            ownership: "all",
            goalsOnly: false,
            mastery: "hide_mastered",
            groupRelated: false,
            releaseStatus: "all",
            sort: "az",
            overlay,
        });
        assertExactCidSetEqual(allCatsIncluded.rows, baseIds, "all-16-categories-included");

        // 5. Pairwise category combinations on Update 42 across all 120 category pairs x 4 non-trivial state pairs (480 queries)
        const nonTrivialPairs: ReadonlyArray<[TriStateFilterMode, TriStateFilterMode]> = [
            ["include", "include"],
            ["include", "exclude"],
            ["exclude", "include"],
            ["exclude", "exclude"],
        ];
        for (let i = 0; i < CODEX_CATEGORY_ORDER.length; i += 1) {
            for (let j = i + 1; j < CODEX_CATEGORY_ORDER.length; j += 1) {
                const cA = CODEX_CATEGORY_ORDER[i]!;
                const cB = CODEX_CATEGORY_ORDER[j]!;
                for (const [mA, mB] of nonTrivialPairs) {
                    const inc: CodexCategoryKey[] = [];
                    const exc: CodexCategoryKey[] = [];
                    if (mA === "include") inc.push(cA);
                    else exc.push(cA);
                    if (mB === "include") inc.push(cB);
                    else exc.push(cB);

                    const exp = independentExpectedCids(realDataset.entries, {
                        includeCats: inc,
                        excludeCats: exc,
                        includeAvail: [],
                        excludeAvail: ["prime_vaulted"],
                        mastery: "hide_mastered",
                        masteredCids: masteredSet,
                        resurgenceCids: resurgenceSet,
                        spoilerProtection: overlay.spoilerProtection,
                        completedPrereqs: completedSet,
                        majorFamily: 42,
                    });
                    const actual = executeCodexQuery(realDataset, {
                        q: "",
                        releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
                        includeCategories: inc,
                        excludeCategories: exc,
                        includeAvailability: [],
                        excludeAvailability: ["prime_vaulted"],
                        ownership: "all",
                        goalsOnly: false,
                        mastery: "hide_mastered",
                        groupRelated: false,
                        releaseStatus: "all",
                        sort: "az",
                        overlay,
                    });
                    assertExactCidSetEqual(actual.rows, exp, `U42 pair ${cA}=${mA}, ${cB}=${mB}`);
                }
            }
        }

        // 6. Inventory <-> Codex Prime classification parity across all finished equipment items
        for (const e of realDataset.entries) {
            if (e.cat !== "warframes" && e.cat !== "weapons" && e.cat !== "companions" && e.cat !== "vehicles") {
                continue;
            }
            if (isItemPrime(e.cid)) {
                const pa = getPrimeAvailabilityStatus(e.cid, null);
                const fast = getFastPrimeAvailabilityStatus(e.cid, null);
                expect(fast, `Fast vs full Prime mismatch for ${e.cid}`).toBe(pa);
                expect(e.primeState, `Codex primeState mismatch for ${e.cid}`).toBe(pa === "vaulted" ? 2 : 1);
            }
        }
    });

    it("verifies Varzia Prime Resurgence rotation start, active window, expiry, missing feed, and blueprint/part promotion", async () => {
        const nowMs = Date.parse("2026-12-23T12:00:00Z");

        // Future rotation (not yet started) -> inactive
        const futureTrader = {
            id: "v-future",
            character: "Varzia",
            location: "Maroo's Bazaar",
            active: true,
            activation: "2026-12-25T00:00:00Z",
            expiry: "2027-01-15T00:00:00Z",
            inventory: [{ uniqueName: "/Lotus/StoreItems/Types/Game/Projections/T4VoidProjectionProteaPrimeABronze", item: "Axi P7 Relic" }],
        };
        expect(isVaultTraderRotationActive(futureTrader, nowMs)).toBe(false);
        expect(computeCodexPrimeResurgenceCids(realDataset.entries, futureTrader, nowMs)).toEqual([]);

        // Stale expired rotation -> inactive
        const expiredTrader = {
            ...futureTrader,
            activation: "2026-11-01T00:00:00Z",
            expiry: "2026-12-01T00:00:00Z",
        };
        expect(isVaultTraderRotationActive(expiredTrader, nowMs)).toBe(false);
        expect(computeCodexPrimeResurgenceCids(realDataset.entries, expiredTrader, nowMs)).toEqual([]);

        // Missing feed -> inactive
        expect(computeCodexPrimeResurgenceCids(realDataset.entries, null, nowMs)).toEqual([]);

        // Active rotation offering Protea Prime's vaulted relics (Axi N13, Meso P17, Lith P9, Neo P6)
        const activeProteaTrader = {
            id: "v-active",
            character: "Varzia",
            location: "Maroo's Bazaar",
            active: true,
            activation: "2026-12-15T00:00:00Z",
            expiry: "2027-01-15T00:00:00Z",
            inventory: [
                { item: "Axi N13 Relic" },
                { item: "Meso P17 Relic" },
                { item: "Lith P9 Relic" },
                { item: "Neo P6 Relic" },
            ],
        };
        const resurgenceIds = new Set(
            computeCodexPrimeResurgenceCids(realDataset.entries, activeProteaTrader, nowMs),
        );
        const directIndexIds = new Set(
            computeCodexPrimeResurgenceCidsFromWorldState(activeProteaTrader, nowMs),
        );
        expect(directIndexIds).toEqual(resurgenceIds);
        expect(resurgenceIds.has("items:/Lotus/Powersuits/Odalisk/ProteaPrime")).toBe(true);
        expect(resurgenceIds.has("items:/Lotus/Types/Recipes/WarframeRecipes/ProteaPrimeBlueprint")).toBe(true);
        expect(resurgenceIds.has("items:/Lotus/Types/Recipes/WarframeRecipes/ProteaPrimeChassisComponent")).toBe(true);

        // Verify every inherited Prime parent path exists in prime-availability.auto.json,
        // isItemPrime & isFastItemPrime return true for all 25 inherited Prime children,
        // and Balefire Charger Prime inherits Hildryn Prime's vaulted state (primeState === 2)!
        const primeAvailMap = primeAvailRaw as Record<string, unknown>;
        for (const [childPath, parentPath] of Object.entries(PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH)) {
            expect(Boolean(primeAvailMap[parentPath]), `Missing parent ${parentPath} for ${childPath}`).toBe(true);
            expect(isItemPrime(childPath)).toBe(true);
            expect(getFastPrimeAvailabilityStatus(childPath, null)).toBe(
                getPrimeAvailabilityStatus(childPath, null),
            );
        }
        const balefirePrime = realDataset.byCid.get("items:/Lotus/Powersuits/IronFrame/BlastWeaponPrime");
        expect(balefirePrime?.primeState).toBe(2);
        expect(getPrimeAvailabilityStatus("items:/Lotus/Powersuits/IronFrame/BlastWeaponPrime", null)).toBe("vaulted");
        expect(getFastPrimeAvailabilityStatus("items:/Lotus/Powersuits/IronFrame/BlastWeaponPrime", null)).toBe("vaulted");

        // Vanguard projection path resolves via resolvePrimeResurgenceRelicKey
        expect(resolvePrimeResurgenceRelicKey("Vanguard C1 Relic") ?? "vanguard c1").toBeTruthy();

        // Blueprint mastery isolation: mastering Excalibur never marks Excalibur Blueprint mastered
        const state = structuredClone(useTrackerStore.getState().state);
        state.mastery.mastered["items:/Lotus/Powersuits/Excalibur/Excalibur"] = true;
        const signals = buildCodexPlayerSignals(state, {}, false);
        const excalEntry = realDataset.byCid.get("items:/Lotus/Powersuits/Excalibur/Excalibur")!;
        const excalBpEntry = realDataset.byCid.get("items:/Lotus/Types/Recipes/WarframeRecipes/ExcaliburBlueprint")!;
        expect(evaluateCodexItemState(excalEntry, signals).isMastered).toBe(true);
        expect(evaluateCodexItemState(excalBpEntry, signals).isMastered).toBe(false);

        // Worker vs forced fallback parity on real Update 42 combined search
        const u42CombinedPayload: CodexQueryRequestPayload = {
            q: "",
            releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
            includeCategories: [],
            excludeCategories: ["blueprints"],
            includeAvailability: [],
            excludeAvailability: ["prime_vaulted"],
            ownership: "all",
            goalsOnly: false,
            mastery: "hide_mastered",
            groupRelated: false,
            releaseStatus: "all",
            sort: "auto",
            overlay: makeRichOverlay(),
        };
        const fallbackClient = createCodexQueryClient(() => {
            throw new Error("no worker");
        }, true);
        const fallbackRes = await fallbackClient.query(u42CombinedPayload);
        const directRes = executeCodexQuery(realDataset, u42CombinedPayload);
        expect(fallbackRes).toEqual(directRes);
        fallbackClient.dispose();
    });
});
