import { readFileSync, writeFileSync } from "node:fs";
import {
    collectExportedCodexScanIdentities,
    type CodexExport,
    type EnemyExport,
} from "../lib/codexScanDiscovery";

const root = "external/warframe-public-export-plus/raw/";
const enemies = JSON.parse(readFileSync(root + "ExportEnemies.json", "utf8")) as EnemyExport;
const codex = JSON.parse(readFileSync(root + "ExportCodex.json", "utf8")) as CodexExport;
const sorted = collectExportedCodexScanIdentities(enemies, codex, {
    excludeUnresolvedReleaseHolds: true,
});
writeFileSync("src/data/_generated/codex-scan-identities.auto.json", JSON.stringify(sorted, null, 2) + "\n");
console.log(`Generated ${Object.keys(sorted).length} exported scan identities.`);
