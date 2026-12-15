import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { getModsForWeapon } from "../src/domain/catalog/modCatalog";
import { getWeaponCatalog } from "../src/domain/catalog/weaponCatalog";
import { optimizeBuildCore, type OptimizeGoal, type OptimizerOptions, type OptimizeResult } from "../src/domain/logic/buildOptimizerCore";

// Run after npm run build. This exercises the emitted worker in an isolated Node thread.
const assetDirectory = resolve("dist/assets");
const assets = (await readdir(assetDirectory)).filter((name) => /^buildOptimizer\.worker-.*\.js$/.test(name));
assert.equal(assets.length, 1, "Build the production bundle before running this check");
const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    globalThis.self = { postMessage: (message) => parentPort.postMessage(message) };
    import(workerData.url).then(() => {
        parentPort.on('message', (data) => self.onmessage({ data }));
        parentPort.postMessage({ ready: true });
    }).catch((error) => { throw error; });
`, { eval: true, workerData: { url: pathToFileURL(resolve(assetDirectory, assets[0]!)).href } });

type Response = { ready?: boolean; id?: number; result?: OptimizeResult; error?: string };
function receive(): Promise<Response> {
    return new Promise((resolveMessage, reject) => {
        const timeout = setTimeout(() => finish(new Error("Worker response timed out")), 120_000);
        const onMessage = (message: Response) => finish(undefined, message);
        const onError = (error: Error) => finish(error);
        function finish(error?: Error, message?: Response) {
            clearTimeout(timeout);
            worker.off("message", onMessage);
            worker.off("error", onError);
            if (error) reject(error);
            else resolveMessage(message!);
        }
        worker.once("message", onMessage);
        worker.once("error", onError);
    });
}

try {
    assert.equal((await receive()).ready, true);
    let id = 0;
    for (const name of ["Braton Prime", "Lex Prime", "Gram Prime"]) {
        const weapon = getWeaponCatalog().find((entry) => entry.name === name);
        assert.ok(weapon, name);
        const mods = getModsForWeapon(weapon).filter((mod) =>
            mod.hasDamageEffect && !mod.isAura && !mod.isExilus && mod.fusionLimit >= 2 &&
            !mod.effect.targetFaction && !mod.isStance,
        ).slice(0, 3);
        assert.equal(mods.length, 3);
        const options: OptimizerOptions = {
            targetFaction: "Corpus",
            targetProfileOverride: { health: 12_000, shields: 5_000, overguard: 2_000, armor: 300 },
            conditionalState: { mode: "realistic" },
            capacityConfig: { weaponRank: 30, hasCatalyst: false, masteryRank: 30, canOverLevel: weapon.canOverLevel },
            slotPolarities: ["madurai", ""], defaultSlotPolarities: ["madurai", ""],
            allowNonMaxRank: true, ownedModUniqueNames: new Set(mods.map((mod) => mod.uniqueName)),
            ownedModRankCountsByUniqueName: Object.fromEntries(mods.map((mod) => [mod.uniqueName, { "0": 1, "2": 1 }])),
            optimizeArcane: false, optimizeExilus: false,
        };
        for (const goal of ["burst", "windowDps"] satisfies OptimizeGoal[]) {
            const request = { id: ++id, weapon, availableMods: mods, goal, slotCount: 2, options };
            const start = performance.now();
            const responsePromise = receive();
            worker.postMessage(request);
            const response = await responsePromise;
            const workerMs = performance.now() - start;
            assert.equal(response.id, id);
            assert.equal(response.error, undefined);
            const expected = optimizeBuildCore(weapon, mods, goal, 2, options);
            assert.deepStrictEqual(response.result, expected, `${name} ${goal} worker parity`);
            console.log(`${name} ${goal} ${workerMs.toFixed(1)}ms`);
        }
    }
    const failure = receive();
    worker.postMessage({ id: ++id, weapon: null, availableMods: [], goal: "burst", slotCount: 2, options: {} });
    const response = await failure;
    assert.equal(response.id, id);
    assert.equal(typeof response.error, "string");
    console.log("Production worker parity and error response passed");
} finally {
    await worker.terminate();
}
