import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import inventoryMetaJson from "../../src/data/_generated/inventory-item-meta.auto.json";
import { seedInventoryMeta, type InventoryMetaRecord } from "../../src/domain/catalog/inventoryMetaLoader";
import { getCatalogSearchEntries } from "../../src/domain/search/globalSearch";

seedInventoryMeta(inventoryMetaJson as InventoryMetaRecord[]);

const output = "src/data/_generated/catalog-search-index.v1.auto.json.gz";
const metadata = "src/data/_generated/catalog-search-index.v1.meta.json";
const entries = getCatalogSearchEntries();
const bytes = Buffer.from(JSON.stringify(entries), "utf8");
const meta = { schemaVersion: 1, entries: entries.length, sha256: createHash("sha256").update(bytes).digest("hex") };
const metaText = JSON.stringify(meta, null, 2) + "\n";
if (process.argv.includes("--check")) {
    const current = gunzipSync(await readFile(output));
    if (!current.equals(bytes) || await readFile(metadata, "utf8") !== metaText) throw new Error("Catalog search index is stale.");
    console.log("Catalog search index is current:", meta.entries);
} else {
    await writeFile(output, gzipSync(bytes, { level: 9 }));
    await writeFile(metadata, metaText);
    console.log("Generated catalog search index:", meta.entries, "entries,", bytes.length, "bytes.");
}
