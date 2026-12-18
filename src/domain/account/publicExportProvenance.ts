import exportSync from "../../../external/warframe-public-export-plus/raw/.account-export-sync.json";

/** Links to the immutable public snapshot used by the account data generators. */
export function accountExportUrl(file: "ExportSyndicates.json" | "ExportEnemies.json" | "ExportCodex.json"): string {
    return `https://github.com/calamity-inc/warframe-public-export-plus/blob/${exportSync.sourceCommitSha}/${file}`;
}
