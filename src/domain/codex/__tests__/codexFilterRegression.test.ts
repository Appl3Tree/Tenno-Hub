import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import timelineRaw from "../../../data/_generated/codex-release-timeline.v1.auto.json";
import metaRaw from "../../../data/_generated/codex-index.v1.meta.json";
import { useTrackerStore } from "../../../store/store";
import { getPrimeAvailabilityStatus, isItemPrime } from "../../catalog/primeAvailability";
import { getEquipmentMasteryScale } from "../../catalog/masteryEquipment";
import {
    executeCodexQuery,
    prepareCodexDataset,
    type CodexWorkerPlayerOverlay,
    type PreparedCodexDataset,
} from "../codexEngine";
import { buildCodexPlayerSignals } from "../codexOwnership";
import {
    parseCodexUrlParams,
    serializeCodexUrlParams,
    type CodexIndexEntry,
} from "../codexTypes";
import type { CodexReleaseRecord } from "../releaseVersion";

const CLEAN_OVERLAY: CodexWorkerPlayerOverlay = {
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
});

describe("Baseline regression checks for Codex inclusion/exclusion, Not Mastered N/A retention & Prime parity", () => {
    it("retains Mods, Arcanes, Blueprints, and all unmastered items on a clean profile under broad Not mastered (hide_mastered)", () => {
        const parsed = parseCodexUrlParams(new URLSearchParams("mr_state=hide_mastered"));
        expect(parsed.mastery).toBe("hide_mastered");

        const baselineAll = executeCodexQuery(realDataset, {
            q: "",
            releaseFilter: { mode: "any" },
            includeCategories: [],
            excludeCategories: [],
            includeAvailability: [],
            excludeAvailability: [],
            ownership: "all",
            goalsOnly: false,
            mastery: "all",
            groupRelated: false,
            releaseStatus: "all",
            sort: "auto",
            overlay: CLEAN_OVERLAY,
        });

        const hideMastered = executeCodexQuery(realDataset, {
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
            sort: "auto",
            overlay: CLEAN_OVERLAY,
        });

        expect(hideMastered.totalMatchingCount).toBe(baselineAll.totalMatchingCount);
        expect(hideMastered.rows.map((r) => r.entry.cid)).toEqual(baselineAll.rows.map((r) => r.entry.cid));
        expect(hideMastered.categoryCounts.mods.matchedCount).toBe(baselineAll.categoryCounts.mods.matchedCount);
        expect(hideMastered.categoryCounts.arcanes.matchedCount).toBe(baselineAll.categoryCounts.arcanes.matchedCount);
    });

    it("supports xavail=prime_vaulted and multi-value avail=prime_available,prime_vaulted URL round-trips", () => {
        const exVaulted = parseCodexUrlParams(new URLSearchParams("xavail=prime_vaulted"));
        expect(exVaulted.excludeAvailability).toEqual(["prime_vaulted"]);
        expect(serializeCodexUrlParams(exVaulted).xavail).toBe("prime_vaulted");

        const bothPrimes = parseCodexUrlParams(new URLSearchParams("avail=prime_available,prime_vaulted"));
        expect(bothPrimes.includeAvailability).toEqual(["prime_available", "prime_vaulted"]);
        expect(serializeCodexUrlParams(bothPrimes).avail).toBe("prime_available,prime_vaulted");
    });

    it("classifies Primed Mods, Ascaris Prime, and Noggles as Non-Prime, and Protea Prime + Protea Prime Blueprint as Vaulted Prime", () => {
        const primedContinuity = realDataset.byCid.get(
            "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert",
        )!;
        const primedRegen = realDataset.byCid.get("mods:/Lotus/Types/Sentinels/SentinelPrecepts/PrimedRegen")!;
        const ascarisPrime = realDataset.byCid.get(
            "items:/Lotus/Types/Gameplay/Tau/Resources/TwelveBossResourcePrimesItem",
        )!;
        const ashPrimeNoggle = realDataset.byCid.get("items:/Lotus/Types/Items/ShipDecos/AshPrimeBobbleHead")!;
        const proteaPrimeBp = realDataset.byCid.get(
            "items:/Lotus/Types/Recipes/WarframeRecipes/ProteaPrimeBlueprint",
        )!;

        expect(primedContinuity.primeState).toBe(0);
        expect(isItemPrime(primedContinuity.cid)).toBe(false);
        expect(primedRegen.primeState).toBe(0);
        expect(isItemPrime(primedRegen.cid)).toBe(false);
        expect(ascarisPrime.primeState).toBe(0);
        expect(ashPrimeNoggle.primeState).toBe(0);
        expect(proteaPrimeBp.primeState).toBe(2);
        expect(getPrimeAvailabilityStatus("/Lotus/Powersuits/Odalisk/ProteaPrime", null)).toBe("vaulted");
    });

    it("recognizes standalone overLevelMastered Rank-40 weapons and K-Drive Boards / Kitgun Chambers / Zaw Strikes as mastery-eligible", () => {
        const state = structuredClone(useTrackerStore.getState().state);
        const kuvaBrammaCid = "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/KuvaBow/KuvaBowPlayerWep";
        state.mastery.overLevelMastered[kuvaBrammaCid] = true;
        const signals = buildCodexPlayerSignals(state, {}, false);
        expect(signals.masteredCids.has(kuvaBrammaCid)).toBe(true);

        expect(
            getEquipmentMasteryScale(
                "/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeck",
            ),
        ).toBeDefined();
        expect(
            getEquipmentMasteryScale(
                "/Lotus/Weapons/SolarisUnited/Secondary/SUModularSecondarySet1/Barrel/SUModularSecondaryBarrelAPart",
            ),
        ).toBeDefined();
        expect(getEquipmentMasteryScale("/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOne")).toBeDefined();
    });
});
