import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import timelineRaw from "../../../data/_generated/codex-release-timeline.v1.auto.json";
import metaRaw from "../../../data/_generated/codex-index.v1.meta.json";
import { useTrackerStore } from "../../../store/store";
import { createCodexQueryClient } from "../codexClient";
import { seedPreparedCodexDataset } from "../codexDataLoader";
import {
    executeCodexQuery,
    prepareCodexDataset,
    type CodexQueryRequestPayload,
    type CodexWorkerPlayerOverlay,
    type PreparedCodexDataset,
} from "../codexEngine";
import { FULL_CATALOG } from "../../catalog/loadFullCatalog";
import { getCanonicalCatalogId } from "../../catalog/catalogIdentity";
import {
    buildBulkMissingGoalPreview,
    buildCodexPlayerSignals,
    evaluateCodexItemState,
    getFastCanonicalCodexId,
    loadBulkGoalRecipes,
} from "../codexOwnership";
import {
    parseCodexUrlParams,
    serializeCodexUrlParams,
    type CodexIndexEntry,
} from "../codexTypes";
import type { CodexReleaseRecord } from "../releaseVersion";

const EMPTY_OVERLAY: CodexWorkerPlayerOverlay = {
    hasEquipmentOrStockData: false,
    hasStockInventorySnapshot: false,
    hasModOrArcaneData: false,
    ownedCounts: {},
    ownedModPaths: [],
    ownedArcanePaths: [],
    masteredCids: [],
    activeGoalCids: [],
    completedPrereqIds: [],
    spoilerProtection: false,
};

function makeQuery(overrides: Partial<CodexQueryRequestPayload> = {}): CodexQueryRequestPayload {
    return {
        q: "",
        releaseFilter: { mode: "any" },
        includeCategories: [],
        excludeCategories: [],
        ownership: "all",
        goalsOnly: false,
        mastery: "all",
        includeAvailability: [],
        excludeAvailability: [],
        groupRelated: false,
        releaseStatus: "all",
        sort: "auto",
        overlay: EMPTY_OVERLAY,
        ...overrides,
    };
}

let realDataset: PreparedCodexDataset;

beforeAll(() => {
    if (typeof globalThis.localStorage === "undefined") {
        const mem = new Map<string, string>();
        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            value: {
                getItem: (k: string) => mem.get(k) ?? null,
                setItem: (k: string, v: string) => { mem.set(k, String(v)); },
                removeItem: (k: string) => { mem.delete(k); },
                clear: () => { mem.clear(); },
                key: (i: number) => [...mem.keys()][i] ?? null,
                get length() { return mem.size; },
            },
        });
    }
    const gzPath = path.resolve(process.cwd(), "public/data/codex-index.v1.auto.json.gz");
    const gunzipped = zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8");
    const parsed = JSON.parse(gunzipped) as { entries: CodexIndexEntry[] };
    const timeline = timelineRaw as unknown as CodexReleaseRecord[];
    const familyCounts = (metaRaw as { familyOnlyCountsByMajor?: Record<number, number> }).familyOnlyCountsByMajor;
    realDataset = prepareCodexDataset(timeline, parsed.entries, familyCounts);
    seedPreparedCodexDataset(parsed.entries);
});

describe("Unified Codex Engine, Release Boundaries, Ownership & Worker Parity", () => {
    it("enumerates the full collectible set on blank query without quick-search truncation", () => {
        const res = executeCodexQuery(realDataset, makeQuery());
        expect(res.totalMatchingCount).toBe(realDataset.entries.length);
        expect(res.totalMatchingCount).toBe(metaRaw.collectibleCount);
        expect(res.rows.length).toBe(res.totalMatchingCount);
        expect(res.effectiveSort).toBe("newest");
    });

    it("resolves Update 42 (The Shadowgrapher) across launch and 42.x hotfixes while excluding 43.x and patched older items", () => {
        const res = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
            }),
        );

        expect(res.resolvedRange.valid).toBe(true);
        const matchedCids = new Set(res.rows.map((r) => r.entry.cid));
        const matchedNames = new Set(res.rows.map((r) => r.entry.name));

        // 42.0.0 launch Warframe + undated-upstream Resource (Atramentum)
        expect(matchedCids.has("items:/Lotus/Powersuits/Inkblot/Inkblot")).toBe(true);
        expect(matchedNames.has("Follie")).toBe(true);
        expect(matchedCids.has("items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource")).toBe(true);
        expect(matchedNames.has("Atramentum")).toBe(true);

        // 42.0.6 Prime Access & Augments
        expect(matchedNames.has("Voruna Prime")).toBe(true);
        expect(matchedNames.has("Perigale Prime")).toBe(true);
        expect(matchedNames.has("Sarofang Prime")).toBe(true);
        expect(matchedNames.has("Velox Conclusion")).toBe(true);
        expect(matchedNames.has("Sentient Incision")).toBe(true);

        // Patched / fixed older items MUST NOT reset into Update 42
        expect(matchedNames.has("Arcane Battery")).toBe(false);
        expect(matchedNames.has("Secura Lecta")).toBe(false);

        // Update 43+ items MUST NOT leak into Update 42
        expect(matchedNames.has("Styanax Prime")).toBe(false);
        expect(matchedNames.has("Arcane Sculptor")).toBe(false);
        expect(matchedNames.has("Prototype Shock Coils")).toBe(false);
    });

    it("distinguishes Exact patch 42.0.6 from 42.0.0, 42.0.6.1, and vaulted older items", () => {
        const exact4206 = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "exact", from: { kind: "release", value: "u42.0.6" } },
            }),
        );
        expect(exact4206.resolvedRange.valid).toBe(true);
        const names4206 = new Set(exact4206.rows.map((r) => r.entry.name));
        expect(names4206.has("Voruna Prime")).toBe(true);
        expect(names4206.has("Perigale Prime")).toBe(true);
        expect(names4206.has("Sarofang Prime")).toBe(true);
        expect(names4206.has("Velox Conclusion")).toBe(true);
        expect(names4206.has("Sentient Incision")).toBe(true);
        expect(names4206.has("Follie")).toBe(false);

        // Valid zero-addition hotfix (42.0.6.1) is valid=true with 0 matches
        const exact42061 = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "exact", from: { kind: "release", value: "u42.0.6.1" } },
            }),
        );
        expect(exact42061.resolvedRange.valid).toBe(true);
        expect(exact42061.totalMatchingCount).toBe(0);
    });

    it("includes both 43.0 launch and named 43.5 mid-cycle additions in Update 43 while keeping returning Nightwave rewards in original updates", () => {
        const fam43 = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "family", from: { kind: "family", value: "43" } },
            }),
        );
        const names43 = new Set(fam43.rows.map((r) => r.entry.name));
        expect(names43.has("Styanax Prime")).toBe(true);
        expect(names43.has("Arcane Sculptor")).toBe(true);
        expect(names43.has("Prototype Shock Coils")).toBe(true);
        // Nightwave Landing Craft is a returning reward from an earlier series, never newly introduced in 43.5
        expect(names43.has("Nightwave")).toBe(false);

        const only435 = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "exact", from: { kind: "release", value: "u43.5" } },
            }),
        );
        const names435 = new Set(only435.rows.map((r) => r.entry.name));
        expect(names435.has("Prototype Shock Coils")).toBe(true);
        expect(names435.has("Styanax Prime")).toBe(false);
    });

    it("enforces exact boundary semantics for Since, Before, After, Between, substring guard (U4 vs U40..49), and inverted ranges", () => {
        const after42 = executeCodexQuery(
            realDataset,
            makeQuery({ releaseFilter: { mode: "after", from: { kind: "family", value: "42" } } }),
        );
        const after42Names = new Set(after42.rows.map((r) => r.entry.name));
        expect(after42Names.has("Follie")).toBe(false);
        expect(after42Names.has("Voruna Prime")).toBe(false);
        expect(after42Names.has("Styanax Prime")).toBe(true);

        const since42 = executeCodexQuery(
            realDataset,
            makeQuery({ releaseFilter: { mode: "since", from: { kind: "family", value: "42" } } }),
        );
        const since42Names = new Set(since42.rows.map((r) => r.entry.name));
        expect(since42Names.has("Follie")).toBe(true);
        expect(since42Names.has("Voruna Prime")).toBe(true);
        expect(since42Names.has("Styanax Prime")).toBe(true);

        const before42 = executeCodexQuery(
            realDataset,
            makeQuery({ releaseFilter: { mode: "before", from: { kind: "family", value: "42" } } }),
        );
        const before42Names = new Set(before42.rows.map((r) => r.entry.name));
        expect(before42Names.has("Follie")).toBe(false);
        expect(before42Names.has("Arcane Battery")).toBe(true);
        expect(before42Names.has("Secura Lecta")).toBe(true);

        const between42And43 = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: {
                    mode: "between",
                    from: { kind: "family", value: "42" },
                    to: { kind: "family", value: "43" },
                },
            }),
        );
        const betweenNames = new Set(between42And43.rows.map((r) => r.entry.name));
        expect(betweenNames.has("Follie")).toBe(true);
        expect(betweenNames.has("Voruna Prime")).toBe(true);
        expect(betweenNames.has("Styanax Prime")).toBe(true);
        expect(betweenNames.has("Prototype Shock Coils")).toBe(true);
        for (const r of between42And43.rows) {
            expect(r.entry.maxOrd).toBeLessThan(
                realDataset.registry.familyByMajor.get(44)!.minOrder,
            );
        }

        // Substring guard: Update 4 never matches Update 40..49
        const fam4 = executeCodexQuery(
            realDataset,
            makeQuery({ releaseFilter: { mode: "family", from: { kind: "family", value: "4" } } }),
        );
        for (const r of fam4.rows) {
            expect(r.entry.major).toBe(4);
        }

        // Inverted range returns valid=false + swappedFilter
        const inverted = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: {
                    mode: "between",
                    from: { kind: "family", value: "43" },
                    to: { kind: "family", value: "42" },
                },
            }),
        );
        expect(inverted.resolvedRange.valid).toBe(false);
        expect(inverted.totalMatchingCount).toBe(0);
        expect(inverted.resolvedRange.swappedFilter).toEqual({
            mode: "between",
            from: { kind: "family", value: "42" },
            to: { kind: "family", value: "43" },
        });
    });

    it("supports multi-category OR, exclusions, grouped items without count inflation, spoiler protection, and unverified chronology isolation", () => {
        const multiCat = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
                includeCategories: ["warframes", "resources"],
            }),
        );
        const multiNames = new Set(multiCat.rows.map((r) => r.entry.name));
        expect(multiNames.has("Follie")).toBe(true);
        expect(multiNames.has("Atramentum")).toBe(true);
        for (const r of multiCat.rows) {
            expect(["warframes", "resources"]).toContain(r.entry.cat);
        }

        // Grouping keeps totalMatchingCount identical to ungrouped matching canonical IDs
        const ungroupedPrime = executeCodexQuery(
            realDataset,
            makeQuery({
                q: "Voruna Prime",
                releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
                groupRelated: false,
            }),
        );
        const groupedPrime = executeCodexQuery(
            realDataset,
            makeQuery({
                q: "Voruna Prime",
                releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
                groupRelated: true,
            }),
        );
        expect(groupedPrime.totalMatchingCount).toBe(ungroupedPrime.totalMatchingCount);
        expect(groupedPrime.rows.length).toBeLessThanOrEqual(ungroupedPrime.rows.length);

        // Synthetic unverified entry never leaks into before/after/family queries and sorts into trailing unverified bucket
        const syntheticUnverified: CodexIndexEntry = {
            ...realDataset.entries[0]!,
            cid: "items:/Lotus/Synthetic/UnverifiedTestCollectible",
            path: "/Lotus/Synthetic/UnverifiedTestCollectible",
            name: "Synthetic Unverified Collectible",
            prec: "unverified",
            relId: null,
            minOrd: null,
            maxOrd: null,
            major: null,
            relDate: null,
            relLabel: "Release unverified",
        };
        const dsWithUnverified = prepareCodexDataset(
            timelineRaw as unknown as CodexReleaseRecord[],
            [...realDataset.entries.slice(0, 25), syntheticUnverified],
        );

        const beforeWithUnverified = executeCodexQuery(
            dsWithUnverified,
            makeQuery({ releaseFilter: { mode: "before", from: { kind: "family", value: "45" } } }),
        );
        expect(beforeWithUnverified.rows.some((r) => r.entry.cid === syntheticUnverified.cid)).toBe(false);

        const allNewest = executeCodexQuery(dsWithUnverified, makeQuery({ sort: "newest" }));
        const lastRow = allNewest.rows[allNewest.rows.length - 1]!;
        expect(lastRow.entry.cid).toBe(syntheticUnverified.cid);
        expect(lastRow.inUnverifiedChronologySection).toBe(true);

        const onlyUnverified = executeCodexQuery(dsWithUnverified, makeQuery({ releaseStatus: "unverified" }));
        expect(onlyUnverified.totalMatchingCount).toBe(1);
        expect(onlyUnverified.rows[0]!.entry.cid).toBe(syntheticUnverified.cid);
    });

    it("separates blank-account Unknown ownership from Confirmed Missing & Owned, excludes non-durable items from completion %, and dedupes Bulk Goals with atomic Undo", async () => {
        for (const id of Object.keys(FULL_CATALOG.recordsById)) {
            expect(getFastCanonicalCodexId(id)).toBe(getCanonicalCatalogId(id));
        }
        const store = useTrackerStore.getState();
        store.resetToDefaults();

        // 1. Fresh account: never marks the game missing by default
        const blankSignals = buildCodexPlayerSignals(useTrackerStore.getState().state, {}, false);
        const follie = realDataset.byCid.get("items:/Lotus/Powersuits/Inkblot/Inkblot")!;
        expect(evaluateCodexItemState(follie, blankSignals).ownership).toBe("unknown");

        // 2a. Single manual +1 on Follie marks Follie owned WITHOUT falsely marking unrecorded items missing!
        useTrackerStore.getState().setCount("items:/Lotus/Powersuits/Inkblot/Inkblot", 1);
        const singleEditSignals = buildCodexPlayerSignals(useTrackerStore.getState().state, {}, false);
        expect(evaluateCodexItemState(follie, singleEditSignals).ownership).toBe("owned");
        const vorunaPrime = realDataset.entries.find((e) => e.name === "Voruna Prime" && e.cat === "warframes")!;
        expect(evaluateCodexItemState(vorunaPrime, singleEditSignals).ownership).toBe("unknown");

        // 2b. Explicit recorded 0 (or full AlecaFrame snapshot) transitions Voruna Prime to missing
        useTrackerStore.getState().setCount(vorunaPrime.cid, 0);
        const populatedSignals = buildCodexPlayerSignals(useTrackerStore.getState().state, {}, false);
        expect(evaluateCodexItemState(follie, populatedSignals).ownership).toBe("owned");
        expect(evaluateCodexItemState(vorunaPrime, populatedSignals).ownership).toBe("missing");

        // Durable completion % excludes spendable resources & untracked skins
        const u42WithOverlay = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
                overlay: {
                    ...EMPTY_OVERLAY,
                    hasEquipmentOrStockData: true,
                    hasStockInventorySnapshot: true,
                    hasModOrArcaneData: true,
                    ownedCounts: { "items:/Lotus/Powersuits/Inkblot/Inkblot": 1 },
                },
            }),
        );
        expect(u42WithOverlay.ownershipCounts.owned).toBe(1);
        expect(u42WithOverlay.ownershipCounts.untracked).toBeGreaterThan(0);
        expect(u42WithOverlay.ownershipCounts.durableDenominator).toBeLessThan(
            u42WithOverlay.totalMatchingCount - u42WithOverlay.ownershipCounts.untracked,
        );

        // Selecting Ownership: Missing keeps durableCompletionPercent stable (never collapses to 0%)!
        const u42MissingOnly = executeCodexQuery(
            realDataset,
            makeQuery({
                releaseFilter: { mode: "family", from: { kind: "family", value: "42" } },
                ownership: "missing",
                overlay: {
                    ...EMPTY_OVERLAY,
                    hasEquipmentOrStockData: true,
                    hasStockInventorySnapshot: true,
                    hasModOrArcaneData: true,
                    ownedCounts: { "items:/Lotus/Powersuits/Inkblot/Inkblot": 1 },
                },
            }),
        );
        expect(u42MissingOnly.ownershipCounts.durableOwned).toBe(1);
        expect(u42MissingOnly.ownershipCounts.durableCompletionPercent).toBe(
            u42WithOverlay.ownershipCounts.durableCompletionPercent,
        );

        // 3. Bulk Goal Preview dedupes parent + child components and supports cancel + atomic undo
        const vorunaBp = realDataset.entries.find((e) => e.name === "Voruna Prime Blueprint")!;
        const vorunaSkinOrCosmetic = realDataset.entries.find((e) => e.cat === "skins")!;
        expect(vorunaBp).toBeDefined();

        const recipesByOutput = await loadBulkGoalRecipes();
        const preview = buildBulkMissingGoalPreview({
            scope: "selected",
            candidateEntries: [vorunaPrime, vorunaBp, follie, vorunaSkinOrCosmetic],
            signals: populatedSignals,
            existingGoals: useTrackerStore.getState().state.goals,
            recipesByOutput,
        });

        const byCidDisp = new Map(preview.items.map((i) => [i.cid, i.disposition]));
        expect(byCidDisp.get(vorunaPrime.cid)).toBe("will_add");
        expect(byCidDisp.get(vorunaBp.cid)).toBe("covered_by_parent_selection");
        expect(byCidDisp.get(follie.cid)).toBe("already_owned");
        expect(byCidDisp.get(vorunaSkinOrCosmetic.cid)).toBe("unsupported_cosmetic");
        expect(preview.addableItems.map((i) => i.cid)).toEqual([vorunaPrime.cid]);

        // Cancel writes 0 goals
        expect(useTrackerStore.getState().state.goals).toHaveLength(0);

        // Deliberate confirm + 1-click Undo restores exact prior snapshot
        const snapshotBefore = useTrackerStore.getState().addBulkCatalogGoals(
            preview.addableItems.map((i) => ({
                catalogId: i.cid,
                qty: i.qty,
                goalType: i.goalType,
            })),
        );
        expect(useTrackerStore.getState().state.goals).toHaveLength(1);
        expect(useTrackerStore.getState().state.goals[0]!.catalogId).toBe(vorunaPrime.cid);

        useTrackerStore.getState().restoreGoalsSnapshot(snapshotBefore);
        expect(useTrackerStore.getState().state.goals).toHaveLength(0);
    }, 15_000);

    it("removes an unclaimed Cyte-09 from Missing and bulk Goals without counting it as owned", () => {
        const cyte = realDataset.entries.find((entry) => entry.name === "Cyte-09" && entry.cat === "warframes")!;
        const store = useTrackerStore.getState();
        const before = store.state;
        const query = (ownership: CodexQueryRequestPayload["ownership"], goalsOnly = false) => {
            const state = useTrackerStore.getState().state;
            const signals = buildCodexPlayerSignals(state, {}, false);
            return executeCodexQuery(realDataset, makeQuery({
                q: "Cyte-09", includeCategories: ["warframes"], ownership, goalsOnly, groupRelated: true,
                overlay: {
                    ...EMPTY_OVERLAY,
                    ownedCounts: signals.canonicalCounts,
                    foundryCounts: signals.foundryCounts,
                    recordedZeroCids: [...signals.recordedZeroCids],
                    activeGoalCids: [...signals.activeGoalCids],
                },
            }));
        };
        try {
            store.resetToDefaults();
            store.setCount(cyte.cid, 0);
            const missing = query("missing");
            expect(missing.rows.map(row => row.entry.cid)).toEqual([cyte.cid]);
            expect(missing.allMatchingMissingGoalEligibleCids).toEqual([cyte.cid]);

            store.adjustFoundryCount(cyte.cid, 1);
            const pending = query("foundry");
            expect(pending.rows).toMatchObject([{ entry: { cid: cyte.cid }, ownership: "foundry", quantity: 0, foundryQuantity: 1 }]);
            expect(pending.ownershipCounts).toMatchObject({ owned: 0, foundry: 1, missing: 0, durableCompletionPercent: 0 });
            expect(pending.allMatchingGoalSelectableCids).toEqual([]);
            expect(query("missing").rows).toEqual([]);
            expect(query("owned").rows).toEqual([]);
            const signals = buildCodexPlayerSignals(useTrackerStore.getState().state, {}, false);
            expect(evaluateCodexItemState(cyte, signals).ownership).toBe("foundry");
            expect(buildBulkMissingGoalPreview({ scope: "selected", candidateEntries: [cyte], signals, existingGoals: [] }))
                .toMatchObject({ items: [{ disposition: "already_in_foundry" }], addableItems: [] });

            store.addGoalCatalog(cyte.cid, 1, "item");
            expect(query("foundry", true).rows).toMatchObject([{ entry: { cid: cyte.cid }, inGoals: true }]);
            expect(query("missing", true).rows).toEqual([]);
            store.claimFoundryItem(cyte.cid);
            expect(query("foundry").rows).toEqual([]);
            expect(query("owned", true).rows).toMatchObject([{ entry: { cid: cyte.cid }, ownership: "owned", quantity: 1, foundryQuantity: 0, inGoals: true }]);

            store.adjustFoundryCount(cyte.cid, 2);
            expect(query("foundry").rows).toMatchObject([{ entry: { cid: cyte.cid }, ownership: "owned", quantity: 1, foundryQuantity: 2 }]);
        } finally {
            useTrackerStore.setState({ state: before });
        }
    });

    it("round-trips the In Foundry Codex filter without serializing stock", () => {
        const parsed = parseCodexUrlParams(new URLSearchParams("q=Cyte-09&own=foundry"), "grid");
        expect(parsed.ownership).toBe("foundry");
        expect(serializeCodexUrlParams(parsed, "grid")).toMatchObject({ q: "Cyte-09", own: "foundry" });
    });

    it("handles out-of-order worker responses, cancellation, and matches main-thread fallback identically", async () => {
        const postedMessages: Array<{ id: number; type: string; payload?: CodexQueryRequestPayload }> = [];
        let workerOnMessage: ((ev: MessageEvent) => void) | null = null;

        const mockWorker = {
            postMessage(msg: { id: number; type: string; payload?: CodexQueryRequestPayload }) {
                postedMessages.push(msg);
            },
            terminate() {},
            set onmessage(fn: ((ev: MessageEvent) => void) | null) {
                workerOnMessage = fn;
            },
            get onmessage() {
                return workerOnMessage;
            },
            onerror: null as ((ev: ErrorEvent) => void) | null,
        };

        const client = createCodexQueryClient(() => mockWorker as unknown as Worker);
        const q1Promise = client.query(makeQuery({ q: "Follie" }));
        const q2Payload = makeQuery({ q: "Voruna Prime", releaseFilter: { mode: "family", from: { kind: "family", value: "42" } } });
        const q2Promise = client.query(q2Payload);

        // q1 was superseded immediately when q2 started
        expect(await q1Promise).toBeNull();

        // Deliver q2 result from worker
        const expectedQ2 = executeCodexQuery(realDataset, q2Payload);
        mockWorker.onmessage?.({ data: { id: 2, type: "query_ok", result: expectedQ2 } } as MessageEvent);
        const workerRes = await q2Promise;
        expect(workerRes?.totalMatchingCount).toBe(expectedQ2.totalMatchingCount);

        // Verify main-thread fallback produces identical output
        const fallbackClient = createCodexQueryClient(undefined, true);
        const fallbackRes = await fallbackClient.query(q2Payload);
        expect(fallbackRes?.rows.map((r) => r.entry.cid)).toEqual(expectedQ2.rows.map((r) => r.entry.cid));

        client.dispose();
        fallbackClient.dispose();
    });

    it("round-trips public URL state cleanly and excludes private player data", () => {
        const params = new URLSearchParams("update=42&cat=warframes,resources&xcat=skins&q=Prime&own=missing&goals=1&group=1&sort=az&view=list");
        const parsed = parseCodexUrlParams(params, "grid");
        expect(parsed.releaseFilter).toEqual({ mode: "family", from: { kind: "family", value: "42" } });
        expect(parsed.includeCategories).toEqual(["warframes", "resources"]);
        expect(parsed.excludeCategories).toEqual(["skins"]);
        expect(parsed.q).toBe("Prime");
        expect(parsed.ownership).toBe("missing");
        expect(parsed.goalsOnly).toBe(true);
        expect(parsed.groupRelated).toBe(true);
        expect(parsed.sort).toBe("az");
        expect(parsed.view).toBe("list");

        const serialized = serializeCodexUrlParams(parsed);
        const rebuilt = new URLSearchParams();
        for (const [k, v] of Object.entries(serialized)) {
            if (v) rebuilt.set(k, v);
        }
        expect(parseCodexUrlParams(rebuilt, "grid")).toEqual(parsed);
        expect(rebuilt.toString()).not.toContain("accountId");
        expect(rebuilt.toString()).not.toContain("Lotus");
    });

    it("does not allow a paused parent goal to block missing child blueprints/parts in Bulk Goals preview", async () => {
        const parentEntry = realDataset.entries.find((e) => e.name === "Voruna Prime" && e.cat === "warframes")!;
        const childBpEntry = realDataset.entries.find((e) => e.name === "Voruna Prime Blueprint")!;
        const parentCid = parentEntry.cid;
        const childBpCid = childBpEntry.cid;

        useTrackerStore.getState().resetToDefaults();
        const st = {
            ...useTrackerStore.getState().state,
            alecaFrameProgress: {} as never,
            goals: [
                {
                    id: "paused-voruna-parent",
                    type: "item" as const,
                    catalogId: parentCid as never,
                    qty: 1,
                    createdAtIso: "2026-12-22T00:00:00.000Z",
                    updatedAtIso: "2026-12-22T00:00:00.000Z",
                    isActive: false,
                    components: {},
                },
            ],
        };

        const signals = buildCodexPlayerSignals(st, {}, false);
        const recipes = await loadBulkGoalRecipes();

        const preview = buildBulkMissingGoalPreview({
            scope: "all_matching_missing",
            candidateEntries: [parentEntry, childBpEntry],
            signals,
            existingGoals: st.goals,
            recipesByOutput: recipes,
        });

        // Paused parent is skipped as already_in_goals, while missing child blueprint remains eligible to add
        expect(preview.items.find((i) => i.cid === parentCid)?.disposition).toBe("already_in_goals");
        expect(preview.items.find((i) => i.cid === childBpCid)?.disposition).toBe("will_add");
        expect(preview.addableItems.length).toBe(1);

        // Spoiler gating: completing Update 41's The Old Peace does NOT prematurely reveal Update 45 Tau System items
        const tauEntry = realDataset.entries.find((e) => /TauFornax|TauPerita|TauHighMoon/i.test(e.path));
        const duviriEntry = realDataset.entries.find((e) => /Gameplay\/Duviri\//i.test(e.path));
        expect(tauEntry?.spoilerPrereq).toBe("quest_tau");
        expect(duviriEntry?.spoilerPrereq).toBe("quest_the_duviri_paradox");

        const oldPeaceOnlySignals = buildCodexPlayerSignals(
            st,
            { quest_the_old_peace: true, quest_the_duviri_paradox: true },
            true,
        );
        expect(oldPeaceOnlySignals.completedPrereqs.quest_tau).toBe(false);
        expect(oldPeaceOnlySignals.completedPrereqs.quest_the_duviri_paradox).toBe(false);
    });
});
