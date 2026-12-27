import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModEntry } from "../../../domain/catalog/modCatalog";
import {
    simulateExpectedWeaponEncounter,
    type ExpectedWeaponEncounterInput,
    type ExpectedWeaponEncounterResult,
} from "../../../domain/logic/targetDamage";
import type { OptimizeResponse, OptimizerTask, WorkerInboundRequest } from "../../../workers/optimizerProtocol";
import { makeWeapon } from "../../../domain/logic/__tests__/buildOptimizerTestHelpers";
import { OptimizerResultCache, OptimizerTimeoutError, OptimizerWorkerPool } from "../../../workers/optimizerWorkerPool";
import { buildCompactEncounterKey, disposeEncounterSimWorker, isEncounterSimCancelledError, simulateExpectedWeaponEncounterAsync } from "../modBuilderMath";
import { disposeSharedOptimizerPool, runBuildOptimization } from "../modBuilderOptimizeAction";

vi.mock(import("../../../domain/logic/targetDamage"), async (importOriginal) => ({
    ...await importOriginal(),
    simulateExpectedWeaponEncounter: vi.fn(),
}));

const workers: FakeWorker[] = [];
class FakeWorker {
    onmessage: ((event: MessageEvent<OptimizeResponse>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    readonly requests: WorkerInboundRequest[] = [];
    readonly terminate = vi.fn();

    constructor() { workers.push(this); }

    postMessage(request: WorkerInboundRequest) { this.requests.push(request); }

    finish(score: number, chosenMods: ModEntry[] = []) {
        const request = this.requests.at(-1)!;
        const slots = Array<ModEntry | null>(8).fill(null);
        const slotRanks = Array<number>(8).fill(0);
        chosenMods.forEach((mod, index) => {
            slots[index] = mod;
            slotRanks[index] = mod.fusionLimit;
        });
        const data: OptimizeResponse = request.kind === "simulateEncounter"
            ? { id: request.id, encounterResult: { timeToKillSeconds: score } as ExpectedWeaponEncounterResult }
            : {
                id: request.id,
                result: {
                    mods: chosenMods,
                    ranks: chosenMods.map((mod) => mod.fusionLimit),
                    slots,
                    slotRanks,
                    slotPolarities: Array<string>(8).fill(""),
                    exilusMod: null,
                    exilusRank: 0,
                    exilusPolarity: "",
                    arcane: null,
                    arcaneRank: 0,
                    needsCatalyst: false,
                    capacityValid: true,
                    windowDpsScore: score,
                },
            };
        this.onmessage?.({ data } as MessageEvent<OptimizeResponse>);
    }
}

const encounterInput = (health: number): ExpectedWeaponEncounterInput => ({
    damageByType: { impact: 100 }, health, armor: 0, shields: 0, overguard: 0, faction: "",
    attackIntervalSeconds: 1, shotsPerMagazine: 10, reloadDurationSeconds: 1,
});

beforeEach(() => {
    workers.length = 0;
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
    disposeEncounterSimWorker();
    disposeSharedOptimizerPool();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("Build Planner worker scheduling", () => {
    it("posts only the first and latest of ten rapid target edits", async () => {
        const settled = Promise.allSettled(Array.from({ length: 10 }, (_, index) =>
            simulateExpectedWeaponEncounterAsync(encounterInput(100 + index))));
        expect(workers).toHaveLength(1);
        expect(workers[0].requests).toMatchObject([{ encounterInput: { health: 100 } }]);
        workers[0].finish(1);
        expect(workers[0].requests).toMatchObject([
            { encounterInput: { health: 100 } }, { encounterInput: { health: 109 } },
        ]);
        workers[0].finish(9);
        const outcomes = await settled;
        expect(outcomes[0]).toMatchObject({ status: "fulfilled", value: { timeToKillSeconds: 1 } });
        expect(outcomes[9]).toMatchObject({ status: "fulfilled", value: { timeToKillSeconds: 9 } });
        for (const outcome of outcomes.slice(1, 9)) {
            expect(outcome.status === "rejected" && isEncounterSimCancelledError(outcome.reason)).toBe(true);
        }
        expect(simulateExpectedWeaponEncounter).not.toHaveBeenCalled();
    });

    it("does not let post-optimization analysis replace a queued preview", async () => {
        const outcomes = Promise.allSettled([
            simulateExpectedWeaponEncounterAsync(encounterInput(100)),
            simulateExpectedWeaponEncounterAsync(encounterInput(180)),
            simulateExpectedWeaponEncounterAsync(encounterInput(500), "analysis"),
        ]);
        workers[0].finish(1);
        expect(workers[0].requests[1]).toMatchObject({ encounterInput: { health: 180 } });
        workers[0].finish(2);
        const [, preview, analysis] = await outcomes;
        expect(preview).toMatchObject({ status: "fulfilled", value: { timeToKillSeconds: 2 } });
        expect(analysis.status === "rejected" && isEncounterSimCancelledError(analysis.reason)).toBe(true);
    });

    it("disposes both active and queued requests without simulating on the UI thread", async () => {
        const outcomes = Promise.allSettled([
            simulateExpectedWeaponEncounterAsync(encounterInput(100)),
            simulateExpectedWeaponEncounterAsync(encounterInput(200)),
        ]);
        disposeEncounterSimWorker();
        for (const outcome of await outcomes) {
            expect(outcome.status === "rejected" && isEncounterSimCancelledError(outcome.reason)).toBe(true);
        }
        expect(workers[0].requests).toHaveLength(1);
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        expect(simulateExpectedWeaponEncounter).not.toHaveBeenCalled();
    });

    it("terminates the timed-out encounter, then starts the latest preview on a fresh worker", async () => {
        const timedOut = simulateExpectedWeaponEncounterAsync(encounterInput(100)).catch((error: unknown) => error);
        const latest = simulateExpectedWeaponEncounterAsync(encounterInput(200));
        await vi.advanceTimersByTimeAsync(15_000);
        const error = await timedOut;
        expect(error).toMatchObject({ message: "Encounter simulation timed out." });
        expect(isEncounterSimCancelledError(error)).toBe(false);
        expect(workers).toHaveLength(2);
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        expect(workers[1].requests).toMatchObject([{ encounterInput: { health: 200 } }]);
        workers[0].finish(99);
        workers[1].finish(2);
        await expect(latest).resolves.toMatchObject({ timeToKillSeconds: 2 });
        expect(simulateExpectedWeaponEncounter).not.toHaveBeenCalled();
    });

    it("counts queue wait and subsequent jobs against one optimizer deadline", async () => {
        const task = { weapon: { uniqueName: "weapon" }, availableMods: [], goal: "windowDps", slotCount: 1, options: {} } as unknown as OptimizerTask;
        const pool = new OptimizerWorkerPool(() => new FakeWorker() as unknown as Worker, 1);
        const budget = { timeoutMs: 60, deadlineAtMs: Date.now() + 60 };
        const first = pool.run(task, budget);
        const second = pool.run(task, budget).catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(55);
        workers[0].finish(1);
        await expect(first).resolves.toMatchObject({ windowDpsScore: 1 });
        const laterPhase = pool.run(task, budget).catch((error: unknown) => error);
        expect(workers[0].requests).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(5);
        expect(await second).toBeInstanceOf(OptimizerTimeoutError);
        expect(await laterPhase).toBeInstanceOf(OptimizerTimeoutError);
        expect(workers).toHaveLength(1);
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        await expect(pool.run(task, budget)).rejects.toBeInstanceOf(OptimizerTimeoutError);
        pool.dispose();
    });

    it("times out pre-apply score yield at deadline when requestAnimationFrame is withheld after worker completes", async () => {
        const rafSpy = vi.fn(() => 42);
        const cancelRafSpy = vi.fn();
        vi.stubGlobal("requestAnimationFrame", rafSpy);
        vi.stubGlobal("cancelAnimationFrame", cancelRafSpy);

        const weapon = makeWeapon();
        const setOptimizerNotice = vi.fn();
        const setOptimizerProgress = vi.fn();
        const setOptimizing = vi.fn();
        const setSlots = vi.fn();

        let settled = false;
        const runPromise = runBuildOptimization({
            weapon,
            selectedAttackIdx: 0,
            goal: "burst",
            battacorAltFireChargeCount: 0,
            vileDischargeGoalAvailable: false,
            selectedAttackOutOfRange: false,
            onlyOwned: false,
            ownedSet: new Set(),
            ownedModMaxRankByUniqueName: {},
            ownedModRankCountsByUniqueName: {},
            ownedArcaneUniqueNames: new Set(),
            ownedArcaneMaxRankByUniqueName: {},
            meleeDpsGoalAvailable: false,
            meleeDpsInputs: null,
            useCustomTargetStats: false,
            customTargetStats: { armor: 0, health: 1000, shields: 0, overguard: 0 },
            optimizerInputSignature: "sig-raf-withheld",
            optimizerResultCacheRef: { current: new OptimizerResultCache() },
            optimizerPoolRef: { current: null },
            optimizerCancelledRef: { current: false },
            optimizerApplyingRef: { current: false },
            optimizerInputSignatureRef: { current: "sig-raf-withheld" },
            optimizeMode: "optimize",
            optArcane: false,
            optExilus: false,
            slots: Array<ModEntry | null>(8).fill(null),
            ranks: Array<number>(8).fill(0),
            slotPols: Array<string>(8).fill(""),
            hasExilus: false,
            exilusMod: null,
            exilusRank: 0,
            exilusPol: "",
            includeArcaneStats: true,
            arcane1: null,
            arcane1Rank: 0,
            warframeArmor: undefined,
            warframeMaxEnergy: undefined,
            warframeEnergyPercent: undefined,
            arcaneEnergyContext: {},
            allowForma: false,
            maxFormaAllowed: 0,
            formaCount: 0,
            stanceMod: null,
            stanceRank: 0,
            stancePol: "",
            stanceMods: [],
            compatMods: [],
            excluded: new Set(),
            allowNonMax: false,
            allowCatalyst: false,
            factionOn: false,
            faction: "",
            targetProfileOverride: undefined,
            conditionalState: { mode: "initial" },
            capacityCfg: { weaponRank: 30, masteryRank: 0, hasCatalyst: true, canOverLevel: false },
            buildCfg: {
                weaponRank: 30,
                masteryRank: 0,
                hasCatalyst: true,
                valenceBonusPct: 0.25,
                valenceElement: "heat",
                optimizeValenceElement: false,
                incarnonUnlockedTier: 0,
                incarnonSelectedOptionsByTier: {},
                optimizeIncarnonSelections: false,
            },
            incarnonRecord: null,
            currentReasoningContextKey: "ctx",
            externalStatusTypeCount: 0,
            externalStatusTypes: [],
            targetStatusImmunities: [],
            setOptimizerNotice,
            setOptimizerProgress,
            setOptimizing,
            setStanceMod: vi.fn(),
            setStanceRank: vi.fn(),
            setStancePol: vi.fn(),
            setBuildCfg: vi.fn(),
            setHasExilus: vi.fn(),
            setExilusMod: vi.fn(),
            setExilusRank: vi.fn(),
            setExilusPol: vi.fn(),
            setSlots,
            setRanks: vi.fn(),
            setSlotPols: vi.fn(),
            setArcane1: vi.fn(),
            setArcane1Rank: vi.fn(),
            setReasoning: vi.fn(),
            setReasoningContextAtOptimization: vi.fn(),
            setReasoningMath: vi.fn(),
            timeoutMs: 100,
        }).then(() => {
            settled = true;
        });

        await vi.advanceTimersByTimeAsync(20);
        expect(workers).toHaveLength(1);
        expect(workers[0].requests).toHaveLength(1);

        // Worker finishes at 20ms (clearing the pool's job timer), entering pre-apply yieldBetweenScores() while rAF is withheld.
        workers[0].finish(500);
        await vi.advanceTimersByTimeAsync(0);
        expect(rafSpy).toHaveBeenCalledOnce();
        expect(settled).toBe(false);

        await vi.advanceTimersByTimeAsync(79);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBe(true);
        await runPromise;

        expect(cancelRafSpy).toHaveBeenCalledWith(42);
        expect(setSlots).not.toHaveBeenCalled();
        expect(setOptimizerNotice).toHaveBeenCalledWith(
            "Optimization timed out after 100ms. Your current build was preserved.",
        );
        expect(setOptimizing).toHaveBeenLastCalledWith(false);
    });

    it("times out post-apply explainBuildAsync at shared deadline when requestAnimationFrame is withheld", async () => {
        let nextFrameId = 100;
        const rafSpy = vi.fn((callback: FrameRequestCallback) => {
            const id = ++nextFrameId;
            // Deliver the single pre-apply score yield frame so the winning build applies,
            // then withhold subsequent frames (simulating a hidden tab during explainBuildAsync).
            if (id === 101) setTimeout(() => callback(0), 0);
            return id;
        });
        const cancelRafSpy = vi.fn();
        vi.stubGlobal("requestAnimationFrame", rafSpy);
        vi.stubGlobal("cancelAnimationFrame", cancelRafSpy);

        const weapon = makeWeapon();
        const setOptimizerNotice = vi.fn();
        const setOptimizerProgress = vi.fn();
        const setOptimizing = vi.fn();
        const setSlots = vi.fn();
        const setReasoning = vi.fn();
        const setReasoningMath = vi.fn();

        let settled = false;
        const runPromise = runBuildOptimization({
            weapon,
            selectedAttackIdx: 0,
            goal: "burst",
            battacorAltFireChargeCount: 0,
            vileDischargeGoalAvailable: false,
            selectedAttackOutOfRange: false,
            onlyOwned: false,
            ownedSet: new Set(),
            ownedModMaxRankByUniqueName: {},
            ownedModRankCountsByUniqueName: {},
            ownedArcaneUniqueNames: new Set(),
            ownedArcaneMaxRankByUniqueName: {},
            meleeDpsGoalAvailable: false,
            meleeDpsInputs: null,
            useCustomTargetStats: false,
            customTargetStats: { armor: 0, health: 1000, shields: 0, overguard: 0 },
            optimizerInputSignature: "sig-post-apply-raf",
            optimizerResultCacheRef: { current: new OptimizerResultCache() },
            optimizerPoolRef: { current: null },
            optimizerCancelledRef: { current: false },
            optimizerApplyingRef: { current: false },
            optimizerInputSignatureRef: { current: "sig-post-apply-raf" },
            optimizeMode: "optimize",
            optArcane: false,
            optExilus: false,
            slots: Array<ModEntry | null>(8).fill(null),
            ranks: Array<number>(8).fill(0),
            slotPols: Array<string>(8).fill(""),
            hasExilus: false,
            exilusMod: null,
            exilusRank: 0,
            exilusPol: "",
            includeArcaneStats: true,
            arcane1: null,
            arcane1Rank: 0,
            warframeArmor: undefined,
            warframeMaxEnergy: undefined,
            warframeEnergyPercent: undefined,
            arcaneEnergyContext: {},
            allowForma: false,
            maxFormaAllowed: 0,
            formaCount: 0,
            stanceMod: null,
            stanceRank: 0,
            stancePol: "",
            stanceMods: [],
            compatMods: [],
            excluded: new Set(),
            allowNonMax: false,
            allowCatalyst: false,
            factionOn: false,
            faction: "",
            targetProfileOverride: undefined,
            conditionalState: { mode: "initial" },
            capacityCfg: { weaponRank: 30, masteryRank: 0, hasCatalyst: true, canOverLevel: false },
            buildCfg: {
                weaponRank: 30,
                masteryRank: 0,
                hasCatalyst: true,
                valenceBonusPct: 0.25,
                valenceElement: "heat",
                optimizeValenceElement: false,
                incarnonUnlockedTier: 0,
                incarnonSelectedOptionsByTier: {},
                optimizeIncarnonSelections: false,
            },
            incarnonRecord: null,
            currentReasoningContextKey: "ctx",
            externalStatusTypeCount: 0,
            externalStatusTypes: [],
            targetStatusImmunities: [],
            setOptimizerNotice,
            setOptimizerProgress,
            setOptimizing,
            setStanceMod: vi.fn(),
            setStanceRank: vi.fn(),
            setStancePol: vi.fn(),
            setBuildCfg: vi.fn(),
            setHasExilus: vi.fn(),
            setExilusMod: vi.fn(),
            setExilusRank: vi.fn(),
            setExilusPol: vi.fn(),
            setSlots,
            setRanks: vi.fn(),
            setSlotPols: vi.fn(),
            setArcane1: vi.fn(),
            setArcane1Rank: vi.fn(),
            setReasoning,
            setReasoningContextAtOptimization: vi.fn(),
            setReasoningMath,
            timeoutMs: 100,
        }).then(() => {
            settled = true;
        });

        await vi.advanceTimersByTimeAsync(20);
        workers[0].finish(500);
        await vi.advanceTimersByTimeAsync(10);

        expect(setSlots).toHaveBeenCalledOnce();
        expect(rafSpy).toHaveBeenCalledTimes(2);
        expect(settled).toBe(false);

        await vi.advanceTimersByTimeAsync(69);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBe(true);
        await runPromise;

        expect(cancelRafSpy).toHaveBeenCalledWith(102);
        expect(setReasoning).not.toHaveBeenCalled();
        expect(setReasoningMath).not.toHaveBeenCalled();
        expect(setOptimizerNotice).toHaveBeenCalledWith(
            "Build applied, but post-apply analysis timed out after 100ms.",
        );
        expect(setOptimizing).toHaveBeenLastCalledWith(false);
    });

    it("caps post-apply Galvanized analysis worker jobs to the shared optimizer deadline instead of 15s", async () => {
        vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0) as unknown as number);
        vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));

        const weapon = makeWeapon();
        const galvEffect = {
            conditionalEffects: [{
                trigger: "onKill" as const,
                durationSeconds: 20,
                maxStacks: 2,
                stats: { directDamagePerStatusBonus: 0.4 },
            }],
        };
        const galvMod = {
            uniqueName: "/Lotus/Upgrades/Mods/Rifle/GalvanizedAptitude",
            name: "Galvanized Aptitude",
            polarity: "vazarin",
            baseDrain: 2,
            fusionLimit: 10,
            isExilus: false,
            isStance: false,
            isBuiltIn: false,
            incompatibilityGroup: "galvanized-aptitude",
            effect: galvEffect,
            effectsByRank: { 10: galvEffect },
        } as unknown as ModEntry;

        const setOptimizerNotice = vi.fn();
        const setOptimizing = vi.fn();
        const setSlots = vi.fn();
        const setReasoning = vi.fn();
        const setReasoningMath = vi.fn();

        let settled = false;
        const runPromise = runBuildOptimization({
            weapon,
            selectedAttackIdx: 0,
            goal: "burst",
            battacorAltFireChargeCount: 0,
            vileDischargeGoalAvailable: false,
            selectedAttackOutOfRange: false,
            onlyOwned: false,
            ownedSet: new Set(),
            ownedModMaxRankByUniqueName: {},
            ownedModRankCountsByUniqueName: {},
            ownedArcaneUniqueNames: new Set(),
            ownedArcaneMaxRankByUniqueName: {},
            meleeDpsGoalAvailable: false,
            meleeDpsInputs: null,
            useCustomTargetStats: false,
            customTargetStats: { armor: 0, health: 1000, shields: 0, overguard: 0 },
            optimizerInputSignature: "sig-galv-deadline",
            optimizerResultCacheRef: { current: new OptimizerResultCache() },
            optimizerPoolRef: { current: null },
            optimizerCancelledRef: { current: false },
            optimizerApplyingRef: { current: false },
            optimizerInputSignatureRef: { current: "sig-galv-deadline" },
            optimizeMode: "optimize",
            optArcane: false,
            optExilus: false,
            slots: Array<ModEntry | null>(8).fill(null),
            ranks: Array<number>(8).fill(0),
            slotPols: Array<string>(8).fill(""),
            hasExilus: false,
            exilusMod: null,
            exilusRank: 0,
            exilusPol: "",
            includeArcaneStats: true,
            arcane1: null,
            arcane1Rank: 0,
            warframeArmor: undefined,
            warframeMaxEnergy: undefined,
            warframeEnergyPercent: undefined,
            arcaneEnergyContext: {},
            allowForma: false,
            maxFormaAllowed: 0,
            formaCount: 0,
            stanceMod: null,
            stanceRank: 0,
            stancePol: "",
            stanceMods: [],
            compatMods: [galvMod],
            excluded: new Set(),
            allowNonMax: false,
            allowCatalyst: false,
            factionOn: false,
            faction: "",
            targetProfileOverride: undefined,
            conditionalState: { mode: "realistic" },
            capacityCfg: { weaponRank: 30, masteryRank: 0, hasCatalyst: true, canOverLevel: false },
            buildCfg: {
                weaponRank: 30,
                masteryRank: 0,
                hasCatalyst: true,
                valenceBonusPct: 0.25,
                valenceElement: "heat",
                optimizeValenceElement: false,
                incarnonUnlockedTier: 0,
                incarnonSelectedOptionsByTier: {},
                optimizeIncarnonSelections: false,
            },
            incarnonRecord: null,
            currentReasoningContextKey: "ctx",
            externalStatusTypeCount: 0,
            externalStatusTypes: [],
            targetStatusImmunities: [],
            setOptimizerNotice,
            setOptimizerProgress: vi.fn(),
            setOptimizing,
            setStanceMod: vi.fn(),
            setStanceRank: vi.fn(),
            setStancePol: vi.fn(),
            setBuildCfg: vi.fn(),
            setHasExilus: vi.fn(),
            setExilusMod: vi.fn(),
            setExilusRank: vi.fn(),
            setExilusPol: vi.fn(),
            setSlots,
            setRanks: vi.fn(),
            setSlotPols: vi.fn(),
            setArcane1: vi.fn(),
            setArcane1Rank: vi.fn(),
            setReasoning,
            setReasoningContextAtOptimization: vi.fn(),
            setReasoningMath,
            timeoutMs: 100,
        }).then(() => {
            settled = true;
        });

        await vi.advanceTimersByTimeAsync(20);
        workers[0].finish(500, [galvMod]);
        // Advance enough for explainBuildAsync frames + Galvanized analysis to post its encounter job.
        await vi.advanceTimersByTimeAsync(20);

        expect(setSlots).toHaveBeenCalledOnce();
        expect(setReasoning).toHaveBeenCalledOnce();
        expect(workers).toHaveLength(2);
        expect(workers[1].requests).toHaveLength(1);
        expect(workers[1].requests[0].kind).toBe("simulateEncounter");
        expect(settled).toBe(false);

        // Encounter worker hangs: must time out at the shared 100ms deadline, NOT at 15,000ms.
        await vi.advanceTimersByTimeAsync(59);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBe(true);
        await runPromise;

        expect(workers[1].terminate).toHaveBeenCalledOnce();
        expect(setReasoningMath).not.toHaveBeenCalled();
        expect(setOptimizerNotice).toHaveBeenCalledWith(
            "Build applied, but post-apply analysis timed out after 100ms.",
        );
        expect(setOptimizing).toHaveBeenLastCalledWith(false);
        expect(simulateExpectedWeaponEncounter).not.toHaveBeenCalled();
    });
});

describe("compact encounter keys", () => {
    it("uses selected IDs, ranks and scenario values without serializing catalog records", () => {
        const heat = {
            uniqueName: "mod:heat", fusionLimit: 5,
            toJSON() { throw new Error("The catalog entry is not part of the encounter key"); },
        } as unknown as ModEntry;
        const cold = { ...heat, uniqueName: "mod:cold" };
        const preview: Parameters<typeof buildCompactEncounterKey>[0] = {
            weaponId: "weapon", attackIndex: 1, slots: [heat, cold], ranks: [3, 4],
            arcane: { uniqueName: "arcane" }, arcaneRank: 2,
            targetFaction: "Corpus", target: { health: 5_000, shields: 372 }, statusImmuneTypes: ["tau"],
            conditional: { mode: "custom", externalStacks: 2 },
            configuration: ["impact", 0.45, "incarnon-option"],
        };
        const key = buildCompactEncounterKey(preview);
        expect(key).toContain("mod:heat");
        expect(key.length).toBeLessThan(256);
        expect(buildCompactEncounterKey({ ...preview, slots: [{ ...heat }, cold], target: { shields: 372, health: 5_000 } })).toBe(key);
        for (const change of [
            { slots: [cold, heat] }, { ranks: [4, 4] }, { arcaneRank: 3 }, { attackIndex: 0 },
            { target: { health: 5_001, shields: 372 } }, { conditional: { mode: "initial" as const } },
        ]) {
            expect(buildCompactEncounterKey({ ...preview, ...change })).not.toBe(key);
        }
    });
});
