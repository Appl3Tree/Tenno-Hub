import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../..");
const OUT_FILE = path.join(ROOT, "scripts/data/codex-releases/public-export-first-seen.v1.json");

const EXPORT_REPO = process.argv[2] || "/tmp/warframe-public-export-git";
if (!fs.existsSync(path.join(EXPORT_REPO, ".git"))) {
    throw new Error(`Expected Public Export git repository at ${EXPORT_REPO}`);
}

const patchlogs = JSON.parse(
    fs.readFileSync(path.join(ROOT, "external/warframe-patchlogs/raw/patchlogs.json"), "utf8"),
).filter((p) => !String(p.url ?? "").endsWith("/tags/PC/"));

// Curated mapping for the 2024-01..2025-02 commits before calamity-inc automated version commit subjects
const EARLY_COMMIT_VERSION_BY_DATE = [
    ["2024-01-10", "35.0.7"],
    ["2024-01-11", "35.0.8"],
    ["2024-01-17", "35.0.9"],
    ["2024-01-18", "35.0.10"],
    ["2024-01-19", "35.0.10"],
    ["2024-01-24", "35.0.11"],
    ["2024-01-30", "35.0.11"],
    ["2024-01-31", "35.0.11"],
    ["2024-02-20", "35.1.0"],
    ["2024-02-21", "35.1.1"],
    ["2024-02-28", "35.1.2"],
    ["2024-03-18", "35.1.2"],
    ["2024-03-19", "35.1.2"],
    ["2024-03-27", "35.5.0"],
    ["2024-03-28", "35.5.2"],
    ["2024-04-04", "35.5.3"],
    ["2024-04-05", "35.5.5"],
    ["2024-04-10", "35.5.6"],
    ["2024-04-17", "35.5.7"],
    ["2024-04-24", "35.5.8"],
    ["2024-05-01", "35.5.9"],
    ["2024-05-07", "35.5.9"],
    ["2024-05-15", "35.6.0"],
    ["2024-05-16", "35.6.1"],
    ["2024-05-22", "35.6.1"],
    ["2024-05-23", "35.6.1"],
    ["2024-06-18", "36.0.0"],
    ["2024-06-19", "36.0.1"],
    ["2024-06-20", "36.0.2"],
    ["2024-06-21", "36.0.2"],
    ["2024-06-26", "36.0.3"],
    ["2024-07-20", "36.0.5"],
    ["2024-07-22", "36.0.6"],
    ["2024-07-25", "36.0.8"],
    ["2024-08-21", "36.1.0"],
    ["2024-08-22", "36.1.1"],
    ["2024-08-27", "36.1.2"],
    ["2024-08-28", "36.1.3"],
    ["2024-09-03", "36.1.4"],
    ["2024-09-05", "36.1.5"],
    ["2024-09-30", "36.1.6"],
    ["2024-10-01", "36.1.6"],
    ["2024-10-02", "37.0.0"],
    ["2024-10-03", "37.0.2"],
    ["2024-10-04", "37.0.3"],
    ["2024-10-10", "37.0.4"],
    ["2024-10-11", "37.0.5"],
    ["2024-10-16", "37.0.6"],
    ["2024-11-13", "37.0.9"],
    ["2024-11-14", "37.0.9"],
    ["2024-12-13", "38.0.0"],
    ["2024-12-14", "38.0.2"],
    ["2024-12-17", "38.0.3"],
    ["2024-12-18", "38.0.4"],
    ["2025-01-09", "38.0.6"],
    ["2025-01-14", "38.0.7"],
    ["2025-02-06", "38.0.8"],
    ["2025-02-07", "38.0.9"],
    ["2025-02-12", "38.0.10"],
    ["2025-02-14", "38.0.11"],
];
const earlyByDate = new Map(EARLY_COMMIT_VERSION_BY_DATE);

const commitsRaw = execFileSync(
    "git",
    ["-C", EXPORT_REPO, "log", "--reverse", "--format=%H|%aI|%s"],
    { encoding: "utf8" },
)
    .trim()
    .split("\n")
    .map((line) => {
        const [sha, isoDate, subject] = line.split("|");
        const day = isoDate.slice(0, 10);
        const exactMatch = subject.trim().match(/^(\d+(?:\.\d+)+)$/);
        const version = exactMatch ? exactMatch[1] : earlyByDate.get(day) ?? null;
        return { sha, isoDate, day, subject: subject.trim(), version };
    })
    .filter((c) => c.version !== null);

const EN_FILES = [
    "ExportCustoms_en.json",
    "ExportDrones_en.json",
    "ExportFlavour_en.json",
    "ExportFusionBundles_en.json",
    "ExportGear_en.json",
    "ExportKeys_en.json",
    "ExportRelicArcane_en.json",
    "ExportResources_en.json",
    "ExportSentinels_en.json",
    "ExportUpgrades_en.json",
    "ExportWarframes_en.json",
    "ExportWeapons_en.json",
    "ExportRecipes.json",
];

const seenFiles = new Set();
const seenPaths = new Set();
/** @type {Record<string, { firstSeenVersion: string; firstSeenDate: string; commitSha: string; isBaselineSnapshot?: boolean; baselineMaxVersion?: string }>} */
const ledger = {};
/** @type {Record<string, string>} */
const recipeOutputs = {};

for (let i = 0; i < commitsRaw.length; i += 1) {
    const c = commitsRaw[i];
    for (const file of EN_FILES) {
        let raw;
        try {
            raw = execFileSync("git", ["-C", EXPORT_REPO, "show", `${c.sha}:${file}`], {
                encoding: "utf8",
                maxBuffer: 64 * 1024 * 1024,
                stdio: ["ignore", "pipe", "ignore"],
            });
        } catch {
            continue;
        }
        const isFirstAppearanceOfFile = !seenFiles.has(file);
        seenFiles.add(file);

        const parsed = JSON.parse(raw);
        for (const arr of Object.values(parsed)) {
            if (!Array.isArray(arr)) continue;
            for (const row of arr) {
                if (!row || typeof row !== "object") continue;
                const u = typeof row.uniqueName === "string" ? row.uniqueName : "";
                if (file === "ExportRecipes.json" && u.startsWith("/Lotus/") && typeof row.resultType === "string" && row.resultType.startsWith("/Lotus/")) {
                    recipeOutputs[u] = row.resultType;
                }
                if (u.startsWith("/Lotus/") && !seenPaths.has(u)) {
                    seenPaths.add(u);
                    if (isFirstAppearanceOfFile) {
                        ledger[u] = {
                            firstSeenVersion: c.version,
                            firstSeenDate: c.day,
                            commitSha: c.sha.slice(0, 12),
                            isBaselineSnapshot: true,
                            baselineMaxVersion: c.version,
                        };
                    } else {
                        ledger[u] = {
                            firstSeenVersion: c.version,
                            firstSeenDate: c.day,
                            commitSha: c.sha.slice(0, 12),
                        };
                    }
                }
            }
        }
    }
}

const baselineCommit = commitsRaw[0];

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
const sortedEntries = Object.fromEntries(
    Object.entries(ledger).sort(([a], [b]) => a.localeCompare(b)),
);
const doc = {
    schemaVersion: 1,
    sourceRepository: "https://github.com/calamity-inc/warframe-public-export",
    headCommitSha: commitsRaw[commitsRaw.length - 1].sha,
    baselineCommitSha: baselineCommit.sha,
    baselineVersion: baselineCommit.version,
    patchlogCrosswalkCount: patchlogs.length,
    totalUniqueNames: Object.keys(sortedEntries).length,
    postBaselineAdditionsCount: Object.values(sortedEntries).filter((v) => !v.isBaselineSnapshot).length,
    recipeOutputs: Object.fromEntries(Object.entries(recipeOutputs).sort(([a], [b]) => a.localeCompare(b))),
    entries: sortedEntries,
};
fs.writeFileSync(OUT_FILE, `${JSON.stringify(doc, null, 2)}\n`);
console.log(
    `Wrote ${OUT_FILE}: ${doc.totalUniqueNames} total paths (${doc.postBaselineAdditionsCount} post-35.0.7 exact-patch additions).`,
);
