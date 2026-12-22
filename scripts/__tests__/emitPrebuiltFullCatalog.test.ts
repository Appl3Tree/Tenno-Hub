import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG, FULL_CATALOG_BASE } from "../../src/domain/catalog/loadFullCatalog";

describe("emitPrebuiltFullCatalog production parity", () => {
    it("preserves exact catalog indexes, false boolean raw flags, and FULL_CATALOG_BASE separation", async () => {
        expect(FULL_CATALOG_BASE).not.toBe(FULL_CATALOG);

        const emittedCode = execFileSync(
            process.execPath,
            ["--import", "tsx/esm", resolve("scripts/build/emitPrebuiltFullCatalog.mjs")],
            {
                cwd: process.cwd(),
                encoding: "utf8",
                maxBuffer: 128 * 1024 * 1024,
            },
        );

        // Runtime-generated ES module text from emitPrebuiltFullCatalog.mjs cannot be statically imported.
        const dataUrl = `data:text/javascript;base64,${Buffer.from(emittedCode, "utf8").toString("base64")}`;
        const prebuiltMod = (await import(/* @vite-ignore */ dataUrl)) as {
            FULL_CATALOG: typeof FULL_CATALOG;
            FULL_CATALOG_BASE: typeof FULL_CATALOG;
        };
        const prebuilt = prebuiltMod.FULL_CATALOG;

        expect(prebuilt.stats).toEqual(FULL_CATALOG.stats);
        expect(prebuilt.displayableInventoryItemIds).toEqual(FULL_CATALOG.displayableInventoryItemIds);
        expect(prebuilt.idsBySource.items.length).toBe(FULL_CATALOG.idsBySource.items.length);
        expect(prebuilt.idsBySource.mods.length).toBe(FULL_CATALOG.idsBySource.mods.length);

        let checkedFalseMasterable = 0;
        let checkedFalseTradable = 0;

        for (const id of FULL_CATALOG.displayableInventoryItemIds) {
            const orig = FULL_CATALOG.recordsById[id];
            const hydrate = prebuilt.recordsById[id];
            expect(hydrate?.displayName).toBe(orig.displayName);
            expect(hydrate?.categories).toEqual(orig.categories);

            const origWfcd = (orig.raw as { rawWfcd?: Record<string, unknown> } | undefined)?.rawWfcd;
            const hydrateWfcd = (hydrate?.raw as { rawWfcd?: Record<string, unknown> } | undefined)?.rawWfcd;

            if (origWfcd?.masterable === false) {
                expect(hydrateWfcd?.masterable).toBe(false);
                checkedFalseMasterable += 1;
            }
            if (origWfcd?.tradable === false) {
                expect(hydrateWfcd?.tradable).toBe(false);
                checkedFalseTradable += 1;
            }
        }

        expect(checkedFalseMasterable).toBeGreaterThan(20);
        expect(checkedFalseTradable).toBeGreaterThan(20);
    }, 60_000);
});
