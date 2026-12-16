import { getModsForWeapon } from "../src/domain/catalog/modCatalog";
import { getWeaponCatalog, withSelectedAttack } from "../src/domain/catalog/weaponCatalog";
import { getOptimizerWorkerCount, OptimizerResultCache, OptimizerWorkerPool } from "../src/workers/optimizerWorkerPool";
import type { OptimizerTask } from "../src/workers/optimizerProtocol";
import type { OptimizeResult } from "../src/domain/logic/buildOptimizerCore";

const button = document.querySelector<HTMLButtonElement>("#run")!;
const output = document.querySelector<HTMLPreElement>("#output")!;
const slots = document.querySelector<HTMLSelectElement>("#slots")!;
const createWorker = () => new Worker(new URL("../src/workers/buildOptimizer.worker.ts", import.meta.url), { type: "module" });
const names = ["Braton Prime", "Lex Prime", "Gram Prime"];
const catalog = getWeaponCatalog();
const workers = getOptimizerWorkerCount(navigator.hardwareConcurrency);
output.textContent = `Ready. Parallel worker limit: ${workers}.\n`;
button.disabled = false;

function signature(result: OptimizeResult): string {
    return JSON.stringify({
        slots: result.slots.map((mod) => mod?.uniqueName ?? null),
        ranks: result.slotRanks,
        polarities: result.slotPolarities,
        score: result.windowDpsScore,
        capacityValid: result.capacityValid,
    });
}

button.onclick = async () => {
    button.disabled = true;
    slots.disabled = true;
    output.textContent = `Worker limit: ${workers}. Slots: ${slots.value}.\n`;
    const log = (line: string) => { output.textContent += line + "\n"; };
    try {
        const tasks: OptimizerTask[] = names.map((name) => {
            const entry = catalog.find((weapon) => weapon.name === name);
            if (!entry) throw new Error(`Missing ${name}`);
            const index = entry.attacks.findIndex((attack) => attack.name === "Normal Attack");
            if (index < 0) throw new Error(`Missing normal attack for ${name}`);
            const weapon = withSelectedAttack(entry, index);
            const polarities = Array.from({ length: Number(slots.value) }, (_, i) => weapon.polarities[i] ?? "");
            return {
                weapon, availableMods: getModsForWeapon(weapon), goal: "windowDps", slotCount: Number(slots.value),
                options: {
                    targetFaction: "Grineer", targetProfileOverride: { health: 2_000_000_000, armor: 2700 },
                    conditionalState: { mode: "realistic" },
                    capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: weapon.canOverLevel },
                    slotPolarities: polarities, defaultSlotPolarities: polarities, allowForma: true, maxFormaCount: 3,
                },
            };
        });
        const measure = async (label: string, count: number, cache?: OptimizerResultCache) => {
            const pool = new OptimizerWorkerPool(createWorker, count);
            const start = performance.now();
            try {
                const results = await Promise.all(tasks.map((task) => cache
                    ? cache.run(task, () => pool.run(task)) : pool.run(task)));
                log(`${label}: ${(performance.now() - start).toFixed(1)} ms`);
                return results.map(signature);
            } finally { pool.dispose(); }
        };
        const cache = new OptimizerResultCache();
        const sequential = await measure("Sequential", 1);
        const parallel = await measure("Parallel", workers, cache);
        const cached = await measure("Cached repeat", workers, cache);
        if (JSON.stringify(sequential) !== JSON.stringify(parallel) || JSON.stringify(parallel) !== JSON.stringify(cached)) {
            throw new Error("Results differ between runs.");
        }
        log("PASS: identical builds and scores in all three runs.");
    } catch (error) {
        log(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
        button.disabled = false;
        slots.disabled = false;
    }
};
