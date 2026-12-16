import path from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCE_CATALOG, SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { writeFileAtomically } from "../lib/warframeItemsData";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const byId = Object.fromEntries(Object.entries(SOURCE_INDEX_BASE).sort(([a], [b]) => a.localeCompare(b)));
await writeFileAtomically(path.join(root, "src/data/_generated/farming-source-catalog.v1.auto.json"),
    JSON.stringify({ schemaVersion: 1, catalog: SOURCE_CATALOG, byId }));
console.log(`Production source catalog: ${Object.keys(byId).length} source identities.`);
