import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CatalogThumb } from "../../../components/media/CatalogThumb";
import { loadHtml } from "../../../test/htmlQuery";
import { SY } from "../../ids/syndicateIds";
import {
    buildSameOriginMediaUrls,
    clearCatalogMediaManifestCache,
    getCatalogMediaManifestStatus,
    getCatalogMediaManifestUrl,
    loadCatalogMediaManifest,
    resolveCatalogMediaEntry,
    seedCatalogMediaManifest,
    subscribeCatalogMediaManifest,
} from "../catalogMedia";

const MANIFEST_PATH = path.resolve(process.cwd(), "public/data/catalog-media.v1.auto.json.gz");

describe("catalogMedia resolution & visual treatment contract", () => {
    beforeAll(() => {
        const raw = zlib.gunzipSync(fs.readFileSync(MANIFEST_PATH)).toString("utf8");
        seedCatalogMediaManifest(JSON.parse(raw));
    });

    it("resolves 100x Cipher Blueprint and all four 100x Squad Restore Blueprints as blueprint_product with 100× badge", () => {
        const batchBlueprints = [
            {
                id: "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint",
                name: "100x Cipher Blueprint",
            },
            {
                id: "items:/Lotus/Types/Recipes/Consumables/TeamAmmoBoxLargeSingle100Blueprint",
                name: "100x Squad Ammo Restore (Large) Blueprint",
            },
            {
                id: "items:/Lotus/Types/Recipes/Consumables/TeamEnergyRestoreLargeSingle100Blueprint",
                name: "100x Squad Energy Restore (Large) Blueprint",
            },
            {
                id: "items:/Lotus/Types/Recipes/Consumables/TeamHealLargeSingle100Blueprint",
                name: "100x Squad Health Restore (Large) Blueprint",
            },
            {
                id: "items:/Lotus/Types/Recipes/Consumables/TeamShieldRestoreLargeSingle100Blueprint",
                name: "100x Squad Shield Restore (Large) Blueprint",
            },
        ];

        const seenAssets = new Set<string>();
        for (const bp of batchBlueprints) {
            const byId = resolveCatalogMediaEntry({ id: bp.id, name: bp.name });
            const byName = resolveCatalogMediaEntry({ name: bp.name });
            expect(byId.status).toBe("resolved");
            expect(byId.treatment).toBe("blueprint_product");
            expect(byId.badge).toBe("100×");
            expect(byId.assetKey).toBeTruthy();
            expect(byId.thumbUrl).toMatch(/\/media\/v1\/[a-f0-9]+\.webp$/);
            expect(byName.assetKey).toBe(byId.assetKey);
            seenAssets.add(byId.assetKey!);
        }
        // Cipher + 4 distinct restore pads = 5 distinct product illustrations
        expect(seenAssets.size).toBe(5);
    });

    it("resolves Brysko Blueprint and Dabormu Blueprint to their distinct crafted product artwork (never blank blueprint.png)", () => {
        const bryskoProduct = resolveCatalogMediaEntry({ name: "Brysko" });
        const bryskoBp = resolveCatalogMediaEntry({ name: "Brysko Blueprint" });
        const dabormuProduct = resolveCatalogMediaEntry({ name: "Dabormu" });
        const dabormuBp = resolveCatalogMediaEntry({ name: "Dabormu Blueprint" });

        expect(bryskoBp.status).toBe("resolved");
        expect(bryskoBp.treatment).toBe("blueprint_product");
        expect(bryskoBp.assetKey).toBe(bryskoProduct.assetKey);

        expect(dabormuBp.status).toBe("resolved");
        expect(dabormuBp.treatment).toBe("blueprint_product");
        expect(dabormuBp.assetKey).toBe(dabormuProduct.assetKey);

        expect(bryskoBp.assetKey).not.toBe(dabormuBp.assetKey);
    });

    it("separates base vs Prime Warframe art and built part vs part blueprint vs main blueprint", () => {
        const ash = resolveCatalogMediaEntry({ id: "items:/Lotus/Powersuits/Ninja/Ninja", name: "Ash" });
        const ashPrime = resolveCatalogMediaEntry({ id: "items:/Lotus/Powersuits/Ninja/AshPrime", name: "Ash Prime" });
        const ashPrimeBp = resolveCatalogMediaEntry({ name: "Ash Prime Blueprint" });
        const ashPrimeChassis = resolveCatalogMediaEntry({ name: "Ash Prime Chassis" });
        const ashPrimeChassisBp = resolveCatalogMediaEntry({ name: "Ash Prime Chassis Blueprint" });

        expect(ash.status).toBe("resolved");
        expect(ashPrime.status).toBe("resolved");
        expect(ash.assetKey).not.toBe(ashPrime.assetKey);

        expect(ashPrimeBp.treatment).toBe("blueprint_product");
        expect(ashPrimeBp.assetKey).toBe(ashPrime.assetKey);

        expect(ashPrimeChassis.treatment).toBe("direct");
        expect(ashPrimeChassisBp.treatment).toBe("blueprint_part");
        expect(ashPrimeChassisBp.assetKey).toBe(ashPrimeChassis.assetKey);
        expect(ashPrimeChassis.assetKey).not.toBe(ashPrime.assetKey);
    });

    it("distinguishes Intact, Exceptional, Flawless, and Radiant Void Relic refinements", () => {
        const tiers = ["Intact", "Exceptional", "Flawless", "Radiant"] as const;
        const resolved = tiers.map((refinement) =>
            resolveCatalogMediaEntry({ id: "data:relic/lith/a1", name: "Lith A1 Relic", refinement }),
        );

        expect(resolved.map((r) => r.treatment)).toEqual([
            "relic_intact",
            "relic_exceptional",
            "relic_flawless",
            "relic_radiant",
        ]);
        const uniqueRelicAssets = new Set(resolved.map((r) => r.assetKey));
        expect(uniqueRelicAssets.size).toBe(4);

        const bracketRadiant = resolveCatalogMediaEntry({ name: "Lith A1 Relic [Radiant]" });
        const parenRadiant = resolveCatalogMediaEntry({ name: "Lith A1 Relic (Radiant)" });
        expect(bracketRadiant.treatment).toBe("relic_radiant");
        expect(parenRadiant.treatment).toBe("relic_radiant");
        expect(bracketRadiant.assetKey).toBe(resolved[3].assetKey);
        expect(parenRadiant.assetKey).toBe(resolved[3].assetKey);
    });

    it("resolves Riven mods, personalized Riven weapon cards, Beast Claws, Quests, Syndicates, Planets, and Currencies", () => {
        const rifleRiven = resolveCatalogMediaEntry({ name: "Rifle Riven Mod", kind: "mod" });
        expect(rifleRiven.status).toBe("resolved");

        const customToridRiven = resolveCatalogMediaEntry({
            name: "Torid Crita-acriata",
            customWeaponName: "Torid",
            kind: "mod",
        });
        expect(customToridRiven.status).toBe("resolved");
        expect(customToridRiven.treatment).toBe("riven_card");
        expect(customToridRiven.badge).toBe("RIVEN");

        const smeetaClaws = resolveCatalogMediaEntry({ name: "Smeeta Claws" });
        expect(smeetaClaws.status).toBe("resolved");
        expect(smeetaClaws.treatment).toBe("beast_claws");

        const questAlias = resolveCatalogMediaEntry({ id: "quest_the_second_dream" });
        expect(questAlias.status).toBe("resolved");

        const syndicate = resolveCatalogMediaEntry({ id: `syndicate:${SY.FORNAX_ALLIANCE}`, kind: "syndicate" });
        expect(syndicate.status).toBe("resolved");

        const planet = resolveCatalogMediaEntry({ id: "starchart:planet:uranus_proxima" });
        expect(planet.status).toBe("resolved");

        const credits = resolveCatalogMediaEntry({ id: "currency:credits" });
        expect(credits.status).toBe("resolved");

        const focusSchool = resolveCatalogMediaEntry({ id: "focus:AP_TACTIC" });
        expect(focusSchool.status).toBe("resolved");
        expect(focusSchool.treatment).toBe("svg_builtin");
        expect(focusSchool.builtinKey).toBe("focus:AP_TACTIC");
    });

    it("enforces spoiler concealment across planets, quests, syndicates, and Descendia equipment before completion", () => {
        for (const target of [
            { id: "starchart:planet:tau", name: "Tau" },
            { id: "quest_the_second_dream", name: "The Second Dream" },
            { id: `syndicate:${SY.CAVIA}`, name: "Cavia", kind: "syndicate" },
            { id: "items:/Lotus/Powersuits/DemonFrame/DemonFrame", name: "Uriel" },
            { id: "items:/Lotus/Weapons/Tenno/Bayonet/TnBayonetRifleWeapon", name: "Vinquibus" },
        ]) {
            const concealed = resolveCatalogMediaEntry({
                ...target,
                spoilerProtection: true,
                completedPrereqs: {},
            });
            expect(concealed.status).toBe("spoiler_concealed");
            expect(concealed.treatment).toBe("spoiler_concealed");
            expect(concealed.thumbUrl).toBeNull();
            expect(concealed.detailUrl).toBeNull();
            expect(concealed.assetKey).toBeNull();

            const revealed = resolveCatalogMediaEntry({
                ...target,
                spoilerProtection: false,
                completedPrereqs: {},
            });
            expect(revealed.status).toBe("resolved");
        }
    });

    it("constructs strictly same-origin WebP URLs for 1x and 2x detail variants", () => {
        const single = buildSameOriginMediaUrls("abcdef0123456789");
        expect(single.thumbUrl).toMatch(/\/media\/v1\/abcdef0123456789\.webp$/);
        expect(single.detailUrl).toBe(single.thumbUrl);

        const dual = buildSameOriginMediaUrls("abcdef0123456789+");
        expect(dual.thumbUrl).toMatch(/\/media\/v1\/abcdef0123456789\.webp$/);
        expect(dual.detailUrl).toMatch(/\/media\/v1\/abcdef0123456789@2x\.webp$/);
    });

    it("returns loading status cleanly before manifest hydration and restores afterward", () => {
        const raw = zlib.gunzipSync(fs.readFileSync(MANIFEST_PATH)).toString("utf8");
        clearCatalogMediaManifestCache();
        const loading = resolveCatalogMediaEntry({ name: "Ash Prime" });
        expect(loading.status).toBe("loading");
        seedCatalogMediaManifest(JSON.parse(raw));
        const restored = resolveCatalogMediaEntry({ name: "Ash Prime" });
        expect(restored.status).toBe("resolved");
    });
});

describe("catalog media asset loading", () => {
    const doc = {
        schemaVersion: 1, assets: ["abcdef0123456789+"], spoilerPrereqs: [], relicEraAssets: {}, aliases: {},
        entries: { "items:test": [0, 0] }, uniqueNames: { "test item": "items:test" },
    };

    afterEach(() => {
        clearCatalogMediaManifestCache();
        vi.unstubAllGlobals();
    });

    it("resolves art when the browser has already decoded the HTTP body", async () => {
        clearCatalogMediaManifestCache();
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(doc), { headers: { "content-encoding": "gzip" } }));

        await loadCatalogMediaManifest();
        expect(resolveCatalogMediaEntry({ id: "items:test" })).toMatchObject({
            canonicalId: "items:test", status: "resolved", assetKey: "abcdef0123456789",
        });
    });

    it("notifies subscribers of the static thumbnail fallback and recovers from raw gzip on online", async () => {
        clearCatalogMediaManifestCache();
        const browser = new EventTarget();
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(new Response(null, { status: 503 }))
            .mockResolvedValueOnce(new Response(zlib.gzipSync(JSON.stringify(doc))));
        vi.stubGlobal("window", browser);
        vi.stubGlobal("fetch", fetchMock);
        const statuses: string[] = [];
        const unsubscribe = subscribeCatalogMediaManifest(() => statuses.push(getCatalogMediaManifestStatus()));
        try {
            const loading = loadCatalogMediaManifest();
            expect(getCatalogMediaManifestStatus()).toBe("loading");
            expect(await loading).toBeNull();
            expect(statuses).toContain("unavailable");
            expect(resolveCatalogMediaEntry({ name: "Test Item" }).status).toBe("unavailable");

            const $ = loadHtml(renderToStaticMarkup(createElement(CatalogThumb, { name: "Test Item", alt: "Test Item" })));
            const fallback = $('[data-catalog-thumb][data-media-status="unavailable"][aria-label="Test Item"]');
            expect(fallback.length).toBe(1);
            expect(fallback.find("svg").length).toBe(1);
            expect($("[data-catalog-thumb].animate-pulse, [data-catalog-thumb] .animate-pulse").length).toBe(0);

            browser.dispatchEvent(new Event("online"));
            browser.dispatchEvent(new Event("online"));
            expect(fetchMock).toHaveBeenCalledTimes(2);
            await loadCatalogMediaManifest();
            expect(statuses.at(-1)).toBe("ready");
            expect(resolveCatalogMediaEntry({ name: "Test Item" })).toMatchObject({
                canonicalId: "items:test", status: "resolved", assetKey: "abcdef0123456789",
            });
        } finally {
            unsubscribe();
        }
    });

    it.each(["network error", "null manifest"])("becomes unavailable on %s", async (failure) => {
        const fetchMock = vi.fn();
        if (failure === "network error") fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        else fetchMock.mockResolvedValueOnce(new Response("null", { headers: { "content-encoding": "gzip" } }));
        clearCatalogMediaManifestCache();
        vi.stubGlobal("fetch", fetchMock);

        expect(await loadCatalogMediaManifest()).toBeNull();
        expect(resolveCatalogMediaEntry({ id: "items:test" }).status).toBe("unavailable");
    });

    it("streams worker batches on demand via pull-paced next messages", async () => {
        clearCatalogMediaManifestCache();
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(doc), { headers: { "content-encoding": "gzip" } }));
        const receivedPayloads: Array<{ type: string }> = [];
        let terminated = false;

        class FakeWorker {
            onmessage: ((ev: { data: unknown }) => void) | null = null;
            onerror: ((ev: unknown) => void) | null = null;
            onmessageerror: ((ev: unknown) => void) | null = null;
            private step = 0;

            postMessage(payload: { type: string }) {
                receivedPayloads.push(payload);
                const reply = () => {
                    if (payload.type === "decode") {
                        this.onmessage?.({
                            data: {
                                type: "header",
                                header: {
                                    schemaVersion: doc.schemaVersion,
                                    assets: doc.assets,
                                    spoilerPrereqs: doc.spoilerPrereqs,
                                    relicEraAssets: doc.relicEraAssets,
                                    aliases: doc.aliases,
                                },
                            },
                        });
                        return;
                    }
                    if (this.step === 0) {
                        this.step = 1;
                        this.onmessage?.({ data: { type: "entries", rows: doc.entries } });
                    } else if (this.step === 1) {
                        this.step = 2;
                        this.onmessage?.({ data: { type: "uniqueNames", rows: doc.uniqueNames } });
                    } else {
                        this.onmessage?.({ data: { type: "complete" } });
                    }
                };
                queueMicrotask(reply);
            }

            terminate() {
                terminated = true;
            }
        }

        vi.stubGlobal("Worker", FakeWorker);
        const loaded = await loadCatalogMediaManifest();
        expect(loaded?.entries["items:test"]).toEqual([0, 0]);
        expect(loaded?.uniqueNames["test item"]).toBe("items:test");
        expect(receivedPayloads.map((p) => p.type)).toEqual(["decode", "next", "next", "next"]);
        expect(terminated).toBe(true);
    });

    it("appends build version query string to catalog media manifest URL when __BUILD_ID__ is defined", async () => {
        clearCatalogMediaManifestCache();
        vi.stubGlobal("__BUILD_ID__", undefined);
        expect(getCatalogMediaManifestUrl()).toMatch(/data\/catalog-media\.v1\.auto\.json\.gz$/);
        vi.stubGlobal("__BUILD_ID__", "abc1234");
        expect(getCatalogMediaManifestUrl()).toMatch(/data\/catalog-media\.v1\.auto\.json\.gz\?version=abc1234$/);

        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(doc), { headers: { "content-encoding": "gzip" } }));
        vi.stubGlobal("fetch", fetchMock);
        await loadCatalogMediaManifest();
        expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/data\/catalog-media\.v1\.auto\.json\.gz\?version=abc1234$/));
    });
});
