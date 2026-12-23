import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import timelineRaw from "../src/data/_generated/codex-release-timeline.v1.auto.json";
import metaRaw from "../src/data/_generated/codex-index.v1.meta.json";
import { getFastPrimeAvailabilityStatus } from "../src/domain/catalog/inventoryFastIndex";
import { getPrimeAvailabilityStatus, isItemPrime } from "../src/domain/catalog/primeAvailability";
import {
    cycleTriStateFilterMode,
    setTriStateValueMode,
    type TriStateFilterMode,
} from "../src/domain/filters/triStateFilter";
import { createCodexQueryClient } from "../src/domain/codex/codexClient";
import { seedPreparedCodexDataset } from "../src/domain/codex/codexDataLoader";
import {
    executeCodexQuery,
    prepareCodexDataset,
    type CodexWorkerPlayerOverlay,
} from "../src/domain/codex/codexEngine";
import {
    CODEX_AVAILABILITY_OPTIONS,
    CODEX_AVAILABILITY_ORDER,
    CODEX_CATEGORIES,
    CODEX_CATEGORY_ORDER,
    createDefaultCodexQueryState,
    type CodexAvailabilityKey,
    type CodexCategoryKey,
    type CodexIndexEntry,
    type CodexMasteryFilter,
} from "../src/domain/codex/codexTypes";
import type { CodexReleaseRecord } from "../src/domain/codex/releaseVersion";

function assert(cond: unknown, message: string): asserts cond {
    if (!cond) {
        throw new Error(`Codex filter matrix verification FAILED: ${message}`);
    }
}

async function main() {
    const gzPath = path.resolve(process.cwd(), "public/data/codex-index.v1.auto.json.gz");
    const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8")) as {
        entries: CodexIndexEntry[];
    };
    const timeline = timelineRaw as unknown as CodexReleaseRecord[];
    const familyCounts = (metaRaw as { familyOnlyCountsByMajor?: Record<number, number> }).familyOnlyCountsByMajor;
    const dataset = prepareCodexDataset(timeline, parsed.entries, familyCounts);
    seedPreparedCodexDataset(parsed.entries);

    const overlay: CodexWorkerPlayerOverlay = {
        hasEquipmentOrStockData: true,
        hasStockInventorySnapshot: true,
        hasModOrArcaneData: true,
        ownedCounts: {
            "items:/Lotus/Powersuits/Excalibur/Excalibur": 1,
            "items:/Lotus/Powersuits/Werewolf/VorunaPrime": 1,
        },
        recordedZeroCids: ["items:/Lotus/Powersuits/Mag/Mag"],
        ownedModPaths: ["/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert"],
        ownedArcanePaths: ["/Lotus/Upgrades/CosmeticEnhancers/Offensive/MaxEnergyForArmor"],
        masteredCids: [
            "items:/Lotus/Powersuits/Excalibur/Excalibur",
            "items:/Lotus/Powersuits/Mag/Mag",
            "items:/Lotus/Powersuits/Werewolf/VorunaPrime",
        ],
        activeGoalCids: ["items:/Lotus/Powersuits/Inkblot/Inkblot"],
        completedPrereqIds: [],
        spoilerProtection: true,
        resurgenceCids: ["items:/Lotus/Powersuits/Odalisk/ProteaPrime"],
    };

    const masteredSet = new Set(overlay.masteredCids);
    const resurgenceSet = new Set(overlay.resurgenceCids ?? []);

    // 1. Verify all 108 Prime x Mastery combinations against independent reference logic
    const modes: readonly TriStateFilterMode[] = ["neutral", "include", "exclude"];
    const masteryScopes: readonly CodexMasteryFilter[] = ["all", "mastered", "hide_mastered", "unmastered"];
    let primeMasteryCombosChecked = 0;

    for (const mAvail of modes) {
        for (const mVault of modes) {
            for (const mNon of modes) {
                const includeAvail: CodexAvailabilityKey[] = [];
                const excludeAvail: CodexAvailabilityKey[] = [];
                if (mAvail === "include") includeAvail.push("prime_available");
                else if (mAvail === "exclude") excludeAvail.push("prime_available");
                if (mVault === "include") includeAvail.push("prime_vaulted");
                else if (mVault === "exclude") excludeAvail.push("prime_vaulted");
                if (mNon === "include") includeAvail.push("non_prime");
                else if (mNon === "exclude") excludeAvail.push("non_prime");

                for (const mastery of masteryScopes) {
                    primeMasteryCombosChecked += 1;
                    const res = executeCodexQuery(dataset, {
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

                    const expected = new Set<string>();
                    for (const e of dataset.entries) {
                        if (overlay.spoilerProtection && e.spoilerPrereq) continue;
                        const isM = e.ownMode === "equipment_mastery" && masteredSet.has(e.cid);
                        if (mastery === "mastered" && (e.ownMode !== "equipment_mastery" || !isM)) continue;
                        if (mastery === "hide_mastered" && e.ownMode === "equipment_mastery" && isM) continue;
                        if (mastery === "unmastered" && (e.ownMode !== "equipment_mastery" || isM)) continue;

                        const pc =
                            e.primeState === 0
                                ? "non_prime"
                                : e.primeState === 1
                                    ? "prime_available"
                                    : e.primeState === 2
                                        ? resurgenceSet.has(e.cid)
                                            ? "prime_available"
                                            : "prime_vaulted"
                                        : "unresolved";
                        if (pc !== "unresolved" && excludeAvail.includes(pc)) continue;
                        if (includeAvail.length > 0 && (pc === "unresolved" || !includeAvail.includes(pc))) continue;
                        expected.add(e.cid);
                    }

                    const actualIds = res.rows.map((r) => r.entry.cid);
                    const actualSet = new Set(actualIds);
                    assert(actualIds.length === actualSet.size, `Duplicate CIDs in combo ${primeMasteryCombosChecked}`);
                    assert(
                        actualSet.size === expected.size,
                        `Count mismatch in combo [${mAvail},${mVault},${mNon}]x${mastery}: expected ${expected.size}, got ${actualSet.size}`,
                    );
                    for (const id of expected) {
                        assert(actualSet.has(id), `Missing CID ${id} in combo [${mAvail},${mVault},${mNon}]x${mastery}`);
                    }
                }
            }
        }
    }

    // 2. Verify all 16 Categories & 3 Prime options disjoint + covering + 3-step cycle restoration
    const baseQuery = executeCodexQuery(dataset, {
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
    const baseSet = new Set(baseQuery.rows.map((r) => r.entry.cid));

    for (const cat of CODEX_CATEGORIES) {
        let mode: TriStateFilterMode = "neutral";
        for (let i = 0; i < 3; i += 1) mode = cycleTriStateFilterMode(mode);
        assert(mode === "neutral", `Category ${cat.key} 3-step cycle did not return to neutral`);

        const inc = executeCodexQuery(dataset, {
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
        const exc = executeCodexQuery(dataset, {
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
        const incIds = new Set(inc.rows.map((r) => r.entry.cid));
        const excIds = new Set(exc.rows.map((r) => r.entry.cid));
        for (const id of incIds) assert(!excIds.has(id), `Category ${cat.key} include/exclude overlap on ${id}`);
        assert(incIds.size + excIds.size === baseSet.size, `Category ${cat.key} covering mismatch`);
    }

    for (const opt of CODEX_AVAILABILITY_OPTIONS) {
        const inc = executeCodexQuery(dataset, {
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
        const exc = executeCodexQuery(dataset, {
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
        const incIds = new Set(inc.rows.map((r) => r.entry.cid));
        const excIds = new Set(exc.rows.map((r) => r.entry.cid));
        for (const id of incIds) assert(!excIds.has(id), `Prime ${opt.key} include/exclude overlap on ${id}`);
        assert(
            incIds.size + excIds.size === baseSet.size + baseQuery.availabilityCounts.unresolvedMatchedCount,
            `Prime ${opt.key} covering mismatch`,
        );
    }

    // 3. Verify Inventory <-> Codex Prime classification parity across all finished equipment
    let equipmentParityChecked = 0;
    for (const e of dataset.entries) {
        if (e.cat !== "warframes" && e.cat !== "weapons" && e.cat !== "companions" && e.cat !== "vehicles") continue;
        if (isItemPrime(e.cid)) {
            equipmentParityChecked += 1;
            const pa = getPrimeAvailabilityStatus(e.cid, null);
            const fast = getFastPrimeAvailabilityStatus(e.cid, null);
            assert(fast === pa, `Fast vs full Prime status mismatch on ${e.cid}`);
            assert(e.primeState === (pa === "vaulted" ? 2 : 1), `Codex primeState mismatch on ${e.cid}`);
        }
    }

    // 4. Verify forced main-thread fallback parity on Update 42 combined journey
    const st0 = createDefaultCodexQueryState("grid");
    const c1 = setTriStateValueMode({ include: st0.includeCategories, exclude: st0.excludeCategories }, "blueprints", "exclude", CODEX_CATEGORY_ORDER);
    const a1 = setTriStateValueMode({ include: st0.includeAvailability, exclude: st0.excludeAvailability }, "prime_vaulted", "exclude", CODEX_AVAILABILITY_ORDER);
    const u42Payload = {
        q: "",
        releaseFilter: { mode: "family" as const, from: { kind: "family" as const, value: "42" } },
        includeCategories: c1.include as CodexCategoryKey[],
        excludeCategories: c1.exclude as CodexCategoryKey[],
        includeAvailability: a1.include as CodexAvailabilityKey[],
        excludeAvailability: a1.exclude as CodexAvailabilityKey[],
        ownership: "all" as const,
        goalsOnly: false,
        mastery: "hide_mastered" as const,
        groupRelated: false,
        releaseStatus: "all" as const,
        sort: "auto" as const,
        overlay,
    };
    const fallbackClient = createCodexQueryClient(() => {
        throw new Error("no worker");
    }, true);
    const fbRes = await fallbackClient.query(u42Payload);
    const directRes = executeCodexQuery(dataset, u42Payload);
    assert(
        JSON.stringify(fbRes?.rows.map((r) => r.entry.cid)) === JSON.stringify(directRes.rows.map((r) => r.entry.cid)),
        "Fallback vs direct result mismatch on Update 42 combined query",
    );
    fallbackClient.dispose();

    console.log(
        JSON.stringify(
            {
                ok: true,
                totalCollectibles: dataset.entries.length,
                primeMasteryCombinationsVerified: primeMasteryCombosChecked,
                categoriesDisjointCovered: CODEX_CATEGORIES.length,
                primeOptionsDisjointCovered: CODEX_AVAILABILITY_OPTIONS.length,
                equipmentPrimeParityVerified: equipmentParityChecked,
                u42CombinedMatches: directRes.totalMatchingCount,
            },
            null,
            2,
        ),
    );
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
