import { access, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export interface GitTreeEntry {
    path: string;
    type: string;
    sha?: string;
}

export interface GitTreeResponse {
    sha?: string;
    truncated?: boolean;
    tree?: GitTreeEntry[];
}

export const DROP_DATA_REQUIRED_FILES = [
    "additionalItemByAvatar.json",
    "blueprintLocations.json",
    "cetusBountyRewards.json",
    "deimosRewards.json",
    "enemyBlueprintTables.json",
    "enemyModTables.json",
    "entratiLabRewards.json",
    "hexRewards.json",
    "keyRewards.json",
    "miscItems.json",
    "missionRewards.json",
    "modLocations.json",
    "relics.json",
    "resourceByAvatar.json",
    "sigilByAvatar.json",
    "solarisBountyRewards.json",
    "sortieRewards.json",
    "syndicates.json",
    "transientRewards.json",
    "zarimanRewards.json",
] as const;

const DROP_DATA_AGGREGATE_REQUIRED_KEYS = ["blueprintLocations", "missionRewards", "relics"] as const;

export interface DiscoveredJsonFile {
    name: string;
    path: string;
    sha?: string;
}

export function discoverJsonFilesFromTree(
    treeResponse: GitTreeResponse,
    dataPath: string,
    options: { requiredFiles: readonly string[]; generatedFiles?: readonly string[]; ignoredFiles?: readonly string[]; allowedFiles?: readonly string[] },
): DiscoveredJsonFile[] {
    if (treeResponse.truncated) {
        throw new Error(`GitHub returned a truncated tree for ${dataPath}; refusing to use an incomplete inventory`);
    }
    if (!Array.isArray(treeResponse.tree)) {
        throw new Error(`GitHub tree response for ${dataPath} has no tree array`);
    }

    const normalizedDataPath = dataPath.replace(/^\/+|\/+$/g, "");
    if (!normalizedDataPath && !options.allowedFiles) {
        throw new Error("Root-level JSON discovery requires an explicit allowlist");
    }
    const prefix = normalizedDataPath ? `${normalizedDataPath}/` : "";
    const sourceLabel = normalizedDataPath || "repository root";
    const allowed = options.allowedFiles ? new Set(options.allowedFiles) : null;
    const generated = new Set(options.generatedFiles ?? []);
    const ignored = new Set(options.ignoredFiles ?? []);
    const upstreamGenerated = treeResponse.tree
        .filter((entry) => entry.type === "blob" && entry.path.startsWith(prefix))
        .map((entry) => entry.path.slice(prefix.length))
        .filter((relativePath) => !relativePath.includes("/") && generated.has(relativePath));
    if (upstreamGenerated.length > 0) {
        throw new Error(`Generated local aggregate(s) unexpectedly exist upstream under ${sourceLabel}: ${upstreamGenerated.join(", ")}; inspect the new upstream contract before updating`);
    }
    const discovered = treeResponse.tree
        .filter((entry) => entry.type === "blob")
        .filter((entry) => entry.path.startsWith(prefix))
        .map((entry) => ({ entry, relativePath: entry.path.slice(prefix.length) }))
        .filter(({ relativePath }) => !relativePath.includes("/"))
        .filter(({ relativePath }) => relativePath.toLowerCase().endsWith(".json"))
        .filter(({ relativePath }) => !allowed || allowed.has(relativePath))
        .filter(({ relativePath }) => !generated.has(relativePath))
        .filter(({ relativePath }) => !ignored.has(relativePath))
        .map(({ entry, relativePath }) => ({ name: relativePath, path: entry.path, sha: entry.sha }))
        .sort((a, b) => a.name.localeCompare(b.name));

    if (discovered.length === 0) {
        throw new Error(`No upstream JSON files discovered under ${sourceLabel}`);
    }

    const names = new Set(discovered.map((entry) => entry.name));
    const missing = options.requiredFiles.filter((name) => !names.has(name));
    if (missing.length > 0) {
        throw new Error(`Upstream inventory under ${sourceLabel} is missing required file(s): ${missing.join(", ")}`);
    }

    return discovered;
}

function rootKind(value: unknown): "array" | "object" | "other" {
    if (Array.isArray(value)) return "array";
    if (value !== null && typeof value === "object") return "object";
    return "other";
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return rootKind(value) === "object";
}

export interface JsonInfo {
    bytes: number;
    kind: "array" | "object" | "other";
    count: number;
    empty: boolean;
    value: unknown;
}

export function inspectJsonText(fileName: string, raw: string): JsonInfo {
    if (Buffer.byteLength(raw) === 0) throw new Error(`${fileName} is empty`);
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch (error) {
        throw new Error(`${fileName} is not valid JSON: ${(error as Error).message}`);
    }
    const kind = rootKind(value);
    if (kind === "other") throw new Error(`${fileName} must have an object or array JSON root`);
    const count = kind === "array"
        ? (value as unknown[]).length
        : Object.keys(value as Record<string, unknown>).length;
    if (count === 0) throw new Error(`${fileName} contains an empty JSON ${kind}`);
    return { bytes: Buffer.byteLength(raw), kind, count, empty: false, value };
}

export interface ExternalDataIntegrityIssue {
    file: string;
    index: number;
    field: string;
    value: unknown;
    recordKey?: string;
}

export function validateDropDataJsonStructure(fileName: string, value: unknown): void {
    if (fileName === "all.json") {
        if (rootKind(value) !== "object") throw new Error("all.json must be an object aggregate");
        const aggregate = value as Record<string, unknown>;
        if (Object.keys(aggregate).length === 0) throw new Error("all.json aggregate is empty");
        const missing = DROP_DATA_AGGREGATE_REQUIRED_KEYS.filter((key) => !(key in aggregate));
        if (missing.length > 0) throw new Error(`all.json is missing required aggregate table(s): ${missing.join(", ")}`);
        for (const [key, table] of Object.entries(aggregate)) {
            const kind = rootKind(table);
            if (kind === "other") throw new Error(`all.json.${key} must be an object or array table`);
            const count = kind === "array" ? (table as unknown[]).length : Object.keys(table as Record<string, unknown>).length;
            if (count === 0) throw new Error(`all.json.${key} is empty`);
        }
        return;
    }
    if (fileName === "all.slim.json") {
        if (!Array.isArray(value) || value.length === 0) throw new Error("all.slim.json must be a non-empty array aggregate");
        for (let index = 0; index < value.length; index++) {
            const row = value[index];
            if (rootKind(row) !== "object") throw new Error(`all.slim.json[${index}] must be an object`);
            const record = row as Record<string, unknown>;
            if (typeof record.item !== "string" || !record.item.trim()) {
                throw new Error(`all.slim.json[${index}] is missing item`);
            }
            if (typeof record.place !== "string" || !record.place.trim()) {
                throw new Error(`all.slim.json[${index}] is missing place`);
            }
        }
        return;
    }
    if (fileName === "info.json") {
        if (rootKind(value) !== "object") throw new Error("info.json must be a metadata object");
        return;
    }
    if (rootKind(value) !== "object") {
        throw new Error(`${fileName} must be an object with the matching WFCD table key`);
    }

    const expectedKey = fileName.slice(0, -".json".length);
    const object = value as Record<string, unknown>;
    if (!(expectedKey in object)) {
        throw new Error(`${fileName} is missing its expected top-level "${expectedKey}" table`);
    }
    const table = object[expectedKey];
    const tableKind = rootKind(table);
    if (tableKind === "other") {
        throw new Error(`${fileName}.${expectedKey} must be an object or array`);
    }
    const count = tableKind === "array"
        ? (table as unknown[]).length
        : Object.keys(table as Record<string, unknown>).length;
    if (count === 0) throw new Error(`${fileName}.${expectedKey} table is empty`);
}

/** Verify that aggregate copies agree with their dedicated current table files. */
export function validateDropDataAggregateMatches(
    aggregateValue: unknown,
    sourceFiles: ReadonlyMap<string, unknown>,
): void {
    validateDropDataJsonStructure("all.json", aggregateValue);
    const aggregate = aggregateValue as Record<string, unknown>;
    for (const [fileName, sourceValue] of sourceFiles) {
        if (fileName === "all.json" || fileName === "all.slim.json" || fileName === "info.json") continue;
        const key = fileName.slice(0, -".json".length);
        if (!(key in aggregate)) continue; // WFCD intentionally omits some dedicated tables (currently miscItems).
        const source = sourceValue as Record<string, unknown>;
        if (!(key in source)) {
            throw new Error(`${fileName} is missing its "${key}" table while all.json contains that aggregate table`);
        }
        if (!isDeepStrictEqual(source[key], aggregate[key])) {
            throw new Error(`all.json.${key} does not match the current ${fileName}.${key} table`);
        }
    }
}

export function collectDropDataIntegrityIssues(fileName: string, value: unknown): ExternalDataIntegrityIssue[] {
    if (fileName === "relics.json") {
        if (!isRecord(value) || !Array.isArray(value.relics)) return [];
        const issues: ExternalDataIntegrityIssue[] = [];
        value.relics.forEach((row: unknown, index: number) => {
            if (!isRecord(row) || row.state !== "Intact") return;
            const recordKey = `${typeof row.tier === "string" ? row.tier : ""}|${typeof row._id === "string" ? row._id : ""}`;
            if (typeof row.tier !== "string" || !row.tier.trim()) {
                issues.push({ file: fileName, index, field: "tier", value: row.tier, recordKey });
            }
            if (typeof row.relicName !== "string" || !row.relicName.trim()) {
                issues.push({ file: fileName, index, field: "relicName", value: row.relicName, recordKey });
            }
        });
        return issues;
    }

    if (fileName !== "all.slim.json" || !Array.isArray(value)) return [];
    const issues: ExternalDataIntegrityIssue[] = [];
    for (let index = 0; index < value.length; index++) {
        const row = value[index];
        if (rootKind(row) !== "object") continue; // Structural validator reports this.
        const record = row as Record<string, unknown>;
        const chance = record.chance;
        const number = typeof chance === "number" ? chance : Number(chance);
        if (!Number.isFinite(number) || number < 0) {
            const recordKey = `${typeof record.place === "string" ? record.place : ""}|${typeof record.item === "string" ? record.item : ""}`;
            issues.push({ file: fileName, index, field: "chance", value: chance, recordKey });
        }
    }
    return issues;
}

/**
 * Exact pinned upstream WFCD warframe-drop-data defects verified at commit
 * `6e95fef8c4aa2f083688d0e3aefa3ea1ffd7b264` (`DOC-004`). Any unrecognized row
 * identity, changed field/value, or duplicate occurrence fails closed.
 */
export const KNOWN_UPSTREAM_SLIM_NAN_ROW_KEYS: readonly string[] = [
    "Comet Shredder Captain|80 Endo",
    "Mawbound Director|80 Endo",
    "Elite Exo Cutter|Seeker Volley",
    "Elite Exo Cutter|Conic Nozzle",
    "Elite Gyre Taktis|Conic Nozzle",
    "Mawbound Director|Ordnance Velocity",
    "Comet Shredder Captain|Critical Focus",
    "Mawbound Director|Ballista Measure",
    "Comet Shredder Captain|Astral Autopsy",
    "Comet Shredder Captain|Searing Steel",
    "Comet Shredder Captain|Turret Velocity",
    "Mawbound Director|Death Blossom",
    "Mawbound Director|Sabot Rounds",
];

export const KNOWN_UPSTREAM_MISSING_RELIC_NAME_KEYS: readonly string[] = [
    "Requiem|1079b963198b4fb65b08b3278e26245b",
];

const KNOWN_UPSTREAM_SLIM_NAN_LOOKUP: Record<string, true> = Object.fromEntries(
    KNOWN_UPSTREAM_SLIM_NAN_ROW_KEYS.map((key) => [key, true as const]),
);
const KNOWN_UPSTREAM_MISSING_RELIC_LOOKUP: Record<string, true> = Object.fromEntries(
    KNOWN_UPSTREAM_MISSING_RELIC_NAME_KEYS.map((key) => [key, true as const]),
);

export function assertOnlyKnownUpstreamDropDataIntegrityIssues(issues: ExternalDataIntegrityIssue[]): void {
    const seen = new Set<string>();
    for (const issue of issues) {
        let pinnedKey: string | undefined;
        if (
            issue.file === "all.slim.json" &&
            issue.field === "chance" &&
            issue.value === "NaN" &&
            issue.recordKey &&
            Object.hasOwn(KNOWN_UPSTREAM_SLIM_NAN_LOOKUP, issue.recordKey)
        ) {
            pinnedKey = `all.slim.json|chance|NaN|${issue.recordKey}`;
        } else if (
            issue.file === "relics.json" &&
            issue.field === "relicName" &&
            issue.value === undefined &&
            issue.recordKey &&
            Object.hasOwn(KNOWN_UPSTREAM_MISSING_RELIC_LOOKUP, issue.recordKey)
        ) {
            pinnedKey = `relics.json|relicName|missing|${issue.recordKey}`;
        }
        if (!pinnedKey) {
            throw new Error(
                `Unrecognized upstream drop-data integrity issue: ${issue.file}[${issue.index}].${issue.field}=${JSON.stringify(issue.value)}` +
                (issue.recordKey ? ` (${issue.recordKey})` : ""),
            );
        }
        if (seen.has(pinnedKey)) {
            throw new Error(`Known upstream defect limit exceeded for ${pinnedKey}: duplicate occurrence found`);
        }
        seen.add(pinnedKey);
    }
}

export function validateDropDataJsonFile(
    fileName: string,
    value: unknown,
    options: { allowKnownUpstreamDefects?: boolean } = {},
): void {
    validateDropDataJsonStructure(fileName, value);
    const issues = collectDropDataIntegrityIssues(fileName, value);
    if (options.allowKnownUpstreamDefects) {
        assertOnlyKnownUpstreamDropDataIntegrityIssues(issues);
        return;
    }
    if (issues.length > 0) {
        const examples = issues.slice(0, 8).map((issue) => `${issue.file}[${issue.index}].${issue.field}=${JSON.stringify(issue.value)}`);
        throw new Error(`${fileName} contains ${issues.length} integrity issue(s): ${examples.join(", ")}${issues.length > examples.length ? ", …" : ""}`);
    }
}

export function assertNoUnexpectedShrink(
    fileName: string,
    current: JsonInfo,
    next: JsonInfo,
    options: { allowRepresentationShrink?: boolean } = {},
): void {
    if (current.kind !== next.kind) {
        throw new Error(`${fileName} changed JSON root kind from ${current.kind} to ${next.kind}`);
    }
    if (!options.allowRepresentationShrink && current.bytes > 1024 && next.bytes < Math.floor(current.bytes * 0.1)) {
        throw new Error(`${fileName} shrank suspiciously from ${current.bytes} bytes to ${next.bytes} bytes`);
    }
    if (current.count > 20 && next.count < Math.floor(current.count * 0.1)) {
        throw new Error(`${fileName} record/key count shrank suspiciously from ${current.count} to ${next.count}`);
    }
}

/** Reject unexpectedly explosive source or generated-data growth (over 10x). */
export function assertNoUnexpectedGrowth(fileName: string, current: JsonInfo, next: JsonInfo): void {
    if (current.kind !== next.kind) {
        throw new Error(`${fileName} changed JSON root kind from ${current.kind} to ${next.kind}`);
    }
    if (current.bytes > 1024 && next.bytes > current.bytes * 10) {
        throw new Error(`${fileName} grew suspiciously from ${current.bytes} bytes to ${next.bytes} bytes`);
    }
    if (current.count > 20 && next.count > current.count * 10) {
        throw new Error(`${fileName} record/key count grew suspiciously from ${current.count} to ${next.count}`);
    }
}

export async function pathExists(targetPath: string): Promise<boolean> {
    try {
        await access(targetPath);
        return true;
    } catch {
        return false;
    }
}

export interface DirectoryReplacement {
    targetPath: string;
    stagedPath: string;
}

/** Replace one or more directories as a unit, rolling every path back on failure. */
export async function replaceDirectoriesAtomically(
    replacements: DirectoryReplacement[],
    deps: {
        renamePath?: (from: string, to: string) => Promise<void>;
        removePath?: (target: string) => Promise<void>;
    } = {},
): Promise<void> {
    const renamePath = deps.renamePath ?? (async (from, to) => rename(from, to));
    const removePath = deps.removePath ?? (async (target) => rm(target, { recursive: true, force: true }));
    const token = randomUUID();
    const states = replacements.map((replacement) => ({
        ...replacement,
        backupPath: `${replacement.targetPath}.backup-${token}`,
        hadOriginal: false,
        installed: false,
    }));

    for (const state of states) {
        if (!(await pathExists(state.stagedPath))) {
            throw new Error(`Staged directory is missing: ${state.stagedPath}`);
        }
    }

    try {
        for (const state of states) {
            if (await pathExists(state.targetPath)) {
                await renamePath(state.targetPath, state.backupPath);
                state.hadOriginal = true;
            }
        }
        for (const state of states) {
            await renamePath(state.stagedPath, state.targetPath);
            state.installed = true;
        }
    } catch (error) {
        const rollbackErrors: string[] = [];
        for (const state of [...states].reverse()) {
            try {
                if (state.installed && await pathExists(state.targetPath)) await removePath(state.targetPath);
                if (state.hadOriginal && await pathExists(state.backupPath)) {
                    await renamePath(state.backupPath, state.targetPath);
                }
            } catch (rollbackError) {
                rollbackErrors.push(`${state.targetPath}: ${(rollbackError as Error).message}`);
            }
        }
        const rollback = rollbackErrors.length > 0 ? `; rollback also failed: ${rollbackErrors.join("; ")}` : "";
        throw new Error(`Directory replacement failed: ${(error as Error).message}${rollback}`);
    }

    const cleanupErrors: string[] = [];
    for (const state of states) {
        if (state.hadOriginal) {
            try {
                await removePath(state.backupPath);
            } catch (error) {
                cleanupErrors.push(`${state.backupPath}: ${(error as Error).message}`);
            }
        }
    }
    if (cleanupErrors.length > 0) {
        throw new Error(`Data update committed, but backup cleanup failed: ${cleanupErrors.join("; ")}`);
    }
}

export async function makeSiblingStageDir(targetDir: string): Promise<string> {
    const parent = path.dirname(targetDir);
    await mkdir(parent, { recursive: true });
    return await mkdtemp(path.join(parent, ".tenno-stage-"));
}

function isValidEnemyDropTableEntries(entry: unknown): boolean {
    if (!Array.isArray(entry)) return false;
    for (const pool of entry) {
        if (!pool || typeof pool !== "object" || Array.isArray(pool)) return false;
        const record = pool as Record<string, unknown>;
        if (typeof record.type !== "string" || typeof record.chance !== "number" || !Array.isArray(record.items)) {
            return false;
        }
    }
    return true;
}

export function validatePublicExportJson(fileName: string, value: unknown): void {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${fileName}: expected a path-keyed JSON object`);
    }
    const records = value as Record<string, unknown>;
    if (Object.keys(records).length === 0) throw new Error(`${fileName}: source map is empty`);
    if (fileName === "dict.en.json") {
        for (const [key, label] of Object.entries(records)) {
            if (!key || typeof label !== "string") {
                throw new Error(`${fileName}: invalid English localization entry`);
            }
        }
        return;
    }
    if (fileName === "ExportEnemies.json" || fileName === "ExportCodex.json") {
        if (fileName === "ExportEnemies.json" && (!records.agents || !records.avatars)) {
            throw new Error(`${fileName}: missing agent or avatar map`);
        }
        for (const [group, entries] of Object.entries(records)) {
            if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
                throw new Error(`${fileName}: invalid group ${group}`);
            }
            for (const [entryPath, entry] of Object.entries(entries)) {
                if (!/^\/(Lotus|EE)\//.test(entryPath)) {
                    throw new Error(`${fileName}: invalid entry in ${group}`);
                }
                if (fileName === "ExportEnemies.json" && group === "droptables") {
                    if (!isValidEnemyDropTableEntries(entry)) {
                        throw new Error(`${fileName}: invalid entry in ${group}`);
                    }
                    continue;
                }
                if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
                    throw new Error(`${fileName}: invalid entry in ${group}`);
                }
            }
        }
        return;
    }
    if (fileName === "ExportSyndicates.json") {
        for (const [tag, entry] of Object.entries(records)) {
            if (!tag || !entry || typeof entry !== "object" || Array.isArray(entry) ||
                !String((entry as Record<string, unknown>).uniqueName ?? "").startsWith("/Lotus/Syndicates/")) {
                throw new Error(`${fileName}: invalid syndicate definition`);
            }
        }
        return;
    }
    if (fileName === "ExportImages.json") {
        for (const [iconPath, entry] of Object.entries(records)) {
            if (!/^\/(Lotus|EE)\//.test(iconPath) || !entry || typeof entry !== "object" || Array.isArray(entry)) {
                throw new Error(`${fileName}: invalid icon entry ${iconPath}`);
            }
            const rec = entry as Record<string, unknown>;
            if (typeof rec.contentHash !== "string" && typeof rec.forumName !== "string") {
                throw new Error(`${fileName}: missing contentHash/forumName for ${iconPath}`);
            }
        }
        return;
    }
    if (fileName === "ExportTextIcons.json") {
        for (const [token, entry] of Object.entries(records)) {
            if (!token || !entry || typeof entry !== "object" || Array.isArray(entry)) {
                throw new Error(`${fileName}: invalid text icon entry ${token}`);
            }
        }
        return;
    }
    if (fileName === "ExportRegions.json") {
        for (const [tag, entry] of Object.entries(records)) {
            if (!tag || !entry || typeof entry !== "object" || Array.isArray(entry)) {
                throw new Error(`${fileName}: invalid region entry ${tag}`);
            }
            const rec = entry as Record<string, unknown>;
            if (
                typeof rec.name !== "string" ||
                typeof rec.systemName !== "string" ||
                typeof rec.nodeType !== "number" ||
                typeof rec.masteryExp !== "number" ||
                !Array.isArray(rec.nextNodes)
            ) {
                throw new Error(`${fileName}: malformed region metadata for ${tag}`);
            }
        }
        return;
    }
    for (const [key, record] of Object.entries(records)) {
        if (!key.startsWith("/Lotus/") || !record || typeof record !== "object" || Array.isArray(record)) {
            throw new Error(`${fileName}: invalid Lotus-path export record`);
        }
    }
}

export function validatePatchlogsJson(fileName: string, value: unknown): void {
    if (!Array.isArray(value) || value.length < 500) {
        throw new Error(`${fileName}: expected a non-empty patchlog array (>= 500 entries)`);
    }
    for (let i = 0; i < value.length; i += 1) {
        const entry = value[i];
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            throw new Error(`${fileName}[${i}]: expected an object`);
        }
        const rec = entry as Record<string, unknown>;
        if (typeof rec.name !== "string" || !rec.name.trim()) {
            throw new Error(`${fileName}[${i}]: missing patchlog name`);
        }
        if (typeof rec.date !== "string" || Number.isNaN(Date.parse(rec.date))) {
            throw new Error(`${fileName}[${i}]: invalid ISO date`);
        }
        if (typeof rec.url !== "string" || !rec.url.startsWith("http")) {
            throw new Error(`${fileName}[${i}]: invalid patchlog URL`);
        }
    }
}
