import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import weaponsLeanJson from "../../../data/_generated/weapons-lean.auto.json";
import modsCatalogJson from "../../../data/_generated/wfcd-mods-catalog.auto.json";
import itemComponentsJson from "../../../data/_generated/item-components-lean.auto.json";
import wfItemsNamesJson from "../../../data/_generated/wfitems-names.auto.json";
import inventoryMetaJson from "../../../data/_generated/inventory-item-meta.auto.json";
import fullCatalogWfcdJson from "../../../data/_generated/full-catalog-wfcd-lean.auto.json";
import { clearEntityDetailCache, getEntityDetail, loadEntityDetail } from "../entityDetailsLoader";
import { clearInventoryMetaCache, getInventoryMetaUrl, getLoadedInventoryMeta, loadInventoryMeta } from "../inventoryMetaLoader";

const ROOT = path.resolve(__dirname, "../../../..");
const DETAILS_DIR = path.join(ROOT, "public/data/entity-details/v1");

function detailBucketForId(id: string): number {
    let hash = 2166136261;
    for (let index = 0; index < id.length; index += 1) {
        hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
    }
    return (hash >>> 0) % 128;
}

describe("runtime catalog projections", () => {
    afterEach(() => {
        clearEntityDetailCache();
        clearInventoryMetaCache();
        vi.unstubAllGlobals();
    });

    it("covers the deterministic runtime projection populations and aliases", () => {
        const weapons = weaponsLeanJson as Array<Record<string, unknown>>;
        const mods = modsCatalogJson as Array<Record<string, unknown>>;
        const components = itemComponentsJson as Array<Record<string, unknown>>;
        const names = wfItemsNamesJson as Record<string, string>;
        const meta = inventoryMetaJson as Array<Record<string, unknown>>;
        const fullWfcd = fullCatalogWfcdJson as Array<Record<string, unknown>>;

        expect(weapons).toHaveLength(863);
        expect(mods).toHaveLength(1839);
        expect(components).toHaveLength(1357);
        expect(meta).toHaveLength(20743);
        expect(fullWfcd).toHaveLength(4815);
        expect(names["/Lotus/Types/Items/MiscItems/Tellurium"]).toBe("Tellurium");
    });

    it("generates all 128 valid gzipped entity-detail shards with drops and abilities", () => {
        for (let bucket = 0; bucket < 128; bucket += 1) {
            const filePath = path.join(DETAILS_DIR, `${String(bucket).padStart(3, "0")}.json.gz`);
            expect(existsSync(filePath)).toBe(true);
        }

        const excaliburId = "/Lotus/Powersuits/Excalibur/Excalibur";
        const bucketPath = path.join(DETAILS_DIR, `${String(detailBucketForId(excaliburId)).padStart(3, "0")}.json.gz`);
        const parsed = JSON.parse(gunzipSync(readFileSync(bucketPath)).toString("utf8")) as {
            schemaVersion: number;
            bucket: number;
            entities: Record<string, Record<string, unknown>>;
        };
        expect(parsed.schemaVersion).toBe(1);
        expect(Array.isArray(parsed.entities[excaliburId]?.abilities)).toBe(true);
    });

    it("loads and caches gzipped entity details lazily with graceful no-fetch fallback", async () => {
        const serrationId = "/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod";
        expect(getEntityDetail(serrationId)).toBeNull();

        vi.stubGlobal("fetch", undefined);
        expect(await loadEntityDetail(serrationId)).toBeNull();
        clearEntityDetailCache();

        const bucket = detailBucketForId(serrationId);
        const compressed = gzipSync(JSON.stringify({
            schemaVersion: 1,
            bucket,
            entities: {
                [serrationId]: { uniqueName: serrationId, description: "Test damage mod" },
            },
        }));
        const mockStream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(compressed));
                controller.close();
            },
        });
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(mockStream, { status: 200 })));

        const loaded = await loadEntityDetail(serrationId);
        expect(loaded?.description).toBe("Test damage mod");
        expect(getEntityDetail(serrationId)?.description).toBe("Test damage mod");
    });

    it("emits public/data/inventory-item-meta.v1.auto.json.gz matching inventory-item-meta.auto.json and loads lazily", async () => {
        const gzPath = path.join(ROOT, "public/data/inventory-item-meta.v1.auto.json.gz");
        expect(existsSync(gzPath)).toBe(true);
        const parsed = JSON.parse(gunzipSync(readFileSync(gzPath)).toString("utf8")) as Array<Record<string, unknown>>;
        expect(parsed).toEqual(inventoryMetaJson);

        expect(getLoadedInventoryMeta()).toBeNull();
        const compressed = gzipSync(JSON.stringify([{ uniqueName: "/Lotus/TestItem", name: "Test Item" }]));
        const mockStream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(compressed));
                controller.close();
            },
        });
        const fetchMock = vi.fn().mockResolvedValue(new Response(mockStream, { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);
        vi.stubGlobal("__BUILD_ID__", "abc1234");

        expect(getInventoryMetaUrl()).toMatch(/data\/inventory-item-meta\.v1\.auto\.json\.gz\?version=abc1234$/);
        const loaded = await loadInventoryMeta();
        expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/data\/inventory-item-meta\.v1\.auto\.json\.gz\?version=abc1234$/));
        expect(loaded).toEqual([{ uniqueName: "/Lotus/TestItem", name: "Test Item" }]);
        expect(getLoadedInventoryMeta()).toEqual([{ uniqueName: "/Lotus/TestItem", name: "Test Item" }]);
    });
});
