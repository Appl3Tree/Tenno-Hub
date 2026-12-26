import { readFileSync, writeFileSync } from "node:fs";
import { isRecordUnresolvedReleaseHold } from "../../src/domain/catalog/unreleasedCatalogRecords";

type EnemyExport = {
    agents: Record<string, { avatarTypes?: Record<string, string> }>;
    avatars: Record<string, { codexScansRequired?: number }>;
};
const root = "external/warframe-public-export-plus/raw/";
const enemies = JSON.parse(readFileSync(root + "ExportEnemies.json", "utf8")) as EnemyExport;
const codex = JSON.parse(readFileSync(root + "ExportCodex.json", "utf8")) as Record<string, Record<string, { reqScans?: number }>>;
type ScanIdentity = { scans: number; source: "enemy-avatar" | "codex-object" | "agent-avatar"; target?: string };
const identities: Record<string, ScanIdentity> = {};
const valid = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
for (const [path, avatar] of Object.entries(enemies.avatars)) {
    if (valid(avatar.codexScansRequired) && !isRecordUnresolvedReleaseHold(path)) {
        identities[path] = { scans: avatar.codexScansRequired, source: "enemy-avatar" };
    }
}
for (const group of Object.values(codex)) for (const [path, entry] of Object.entries(group)) {
    if (valid(entry.reqScans) && !identities[path] && !isRecordUnresolvedReleaseHold(path)) {
        identities[path] = { scans: entry.reqScans, source: "codex-object" };
    }
}
for (const [path, agent] of Object.entries(enemies.agents)) {
    const target = agent.avatarTypes?.STANDARD;
    if (!target || identities[path] || isRecordUnresolvedReleaseHold(path)) continue;
    const avatar = identities[target];
    if (avatar?.source === "enemy-avatar") {
        identities[path] = { scans: avatar.scans, source: "agent-avatar", target };
    }
}
const sorted = Object.fromEntries(Object.entries(identities).sort(([a], [b]) => a.localeCompare(b, "en")));
writeFileSync("src/data/_generated/codex-scan-identities.auto.json", JSON.stringify(sorted, null, 2) + "\n");
console.log(`Generated ${Object.keys(sorted).length} exported scan identities.`);
