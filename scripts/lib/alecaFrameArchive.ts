import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
    NormalizedFarmingDataSchema,
    auditNormalizedFarmingData,
} from "../../src/domain/items/normalizedFarmingData";
import {
    ALECA_FRAME_ALL_CATEGORY_DATASETS,
    ALECA_FRAME_ITEM_CATEGORY_DATASETS,
} from "./alecaFrameCatalog";
import { normalizeAlecaFrameCrafting } from "./alecaFrameCrafting";

export {
    ALECA_FRAME_ALL_CATEGORY_DATASETS,
    ALECA_FRAME_ITEM_CATEGORY_DATASETS,
    ALECA_FRAME_SOURCE_CATEGORY_DATASETS,
} from "./alecaFrameCatalog";

export const ALECA_FRAME_REQUIRED_MEMBERS = [
    "custom/basic.json",
    "custom/crafting.json",
    ...ALECA_FRAME_ALL_CATEGORY_DATASETS.map((dataset) => `json/${dataset}.json`),
] as const;

export type AlecaFrameArchiveReader = {
    listEntries(archivePath: string): Promise<string[]> | string[];
    readEntry(archivePath: string, memberPath: string): Promise<Buffer> | Buffer;
};

export type AlecaFrameRefreshResult = {
    status: "written" | "unchanged" | "rolled-back";
    outputPath: string;
    sha256: string | null;
    itemCount: number;
    recipeCount: number;
    warningCount: number;
    warningSummary: Record<string, number>;
};

function summarizeWarnings(warnings: Array<{ code: string; detail?: string }>): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const warning of warnings) {
        const key = warning.detail ? `${warning.code}:${warning.detail}` : warning.code;
        counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
}

function normalizeArchiveMember(member: string): string {
    const value = member.trim().replace(/\\/g, "/");
    if (!value || value.startsWith("/") || /^[A-Za-z]:/.test(value) || value.includes("\u0000")) {
        throw new Error(`Unsafe archive member path: ${member}`);
    }

    const withoutRelativePrefix = value.replace(/^(?:\.\/)+/, "");
    const segments = withoutRelativePrefix.split("/").filter((segment, index, all) => !(index === all.length - 1 && segment === ""));
    if (segments.length === 0 || segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
        throw new Error(`Unsafe archive member path: ${member}`);
    }
    return segments.join("/");
}

export function validateAlecaFrameArchiveEntries(entries: string[]): Set<string> {
    const normalized = new Set<string>();
    for (const entry of entries) {
        const member = normalizeArchiveMember(entry);
        if (normalized.has(member)) throw new Error(`Duplicate archive member path: ${member}`);
        normalized.add(member);
    }
    for (const required of ALECA_FRAME_REQUIRED_MEMBERS) {
        if (!normalized.has(required)) throw new Error(`Archive is missing required member: ${required}`);
    }
    return normalized;
}

function parseSevenZipListing(stdout: string): string[] {
    const paths = stdout.split(/\r?\n/)
        .filter((line) => line.startsWith("Path = "))
        .map((line) => line.slice("Path = ".length));
    return paths.length > 1 ? paths.slice(1) : [];
}

function runArchiveList(command: string, archivePath: string, kind: "tar" | "7z"): string[] {
    if (kind === "tar") {
        const stdout = execFileSync(command, ["-tf", archivePath], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
        return stdout.split(/\r?\n/).filter(Boolean);
    }
    const stdout = execFileSync(command, ["l", "-slt", archivePath], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    return parseSevenZipListing(stdout);
}

export function createSystemAlecaFrameArchiveReader(): AlecaFrameArchiveReader {
    const programFiles = process.env.ProgramFiles;
    const programFilesX86 = process.env["ProgramFiles(x86)"];
    const candidates: Array<{ command: string; kind: "tar" | "7z" }> = [
        ...(process.platform === "win32" ? [{ command: "tar.exe", kind: "tar" as const }] : []),
        { command: "7zz", kind: "7z" },
        { command: "7z", kind: "7z" },
        { command: "7za", kind: "7z" },
        ...(programFiles ? [{ command: path.join(programFiles, "7-Zip", "7z.exe"), kind: "7z" as const }] : []),
        ...(programFilesX86 ? [{ command: path.join(programFilesX86, "7-Zip", "7z.exe"), kind: "7z" as const }] : []),
        { command: "bsdtar", kind: "tar" },
        { command: "tar", kind: "tar" },
    ];

    let selected: typeof candidates[number] | null = null;
    return {
        listEntries: (archivePath) => {
            const failures: string[] = [];
            for (const candidate of candidates) {
                try {
                    const entries = runArchiveList(candidate.command, archivePath, candidate.kind);
                    if (entries.length === 0) throw new Error("archive listing was empty");
                    selected = candidate;
                    return entries;
                } catch (error) {
                    failures.push(`${candidate.command}: ${String(error)}`);
                }
            }
            throw new Error(`Could not list the AlecaFrame 7z archive. Install 7-Zip or a libarchive tar build. ${failures.join("; ")}`);
        },
        readEntry: (archivePath, memberPath) => {
            if (!selected) throw new Error("List and validate the archive before reading members.");
            return selected.kind === "tar"
                ? execFileSync(selected.command, ["-xOf", archivePath, memberPath], { maxBuffer: 64 * 1024 * 1024 })
                : execFileSync(selected.command, ["x", "-so", archivePath, memberPath], { maxBuffer: 64 * 1024 * 1024 });
        },
    };
}
async function hashFile(filePath: string): Promise<string> {
    const bytes = await readFile(filePath);
    return createHash("sha256").update(bytes).digest("hex");
}

function parseJsonObject(bytes: Buffer, memberPath: string): Record<string, unknown> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(bytes.toString("utf8")) as unknown;
    } catch {
        throw new Error(`${memberPath} is not valid strict JSON.`);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`${memberPath} must contain an object map.`);
    }
    return parsed as Record<string, unknown>;
}

function parseJsonArray(bytes: Buffer, memberPath: string): unknown[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(bytes.toString("utf8")) as unknown;
    } catch {
        throw new Error(`${memberPath} is not valid strict JSON.`);
    }
    if (!Array.isArray(parsed)) throw new Error(`${memberPath} must contain a JSON array.`);
    return parsed;
}

async function atomicWrite(targetPath: string, bytes: Buffer): Promise<void> {
    await mkdir(path.dirname(targetPath), { recursive: true });
    const tempPath = `${targetPath}.${process.pid}.${randomUUID()}.tmp`;
    try {
        await writeFile(tempPath, bytes, { flag: "wx" });
        await rename(tempPath, targetPath);
    } finally {
        await rm(tempPath, { force: true });
    }
}

export async function rollbackAlecaFrameData(outputPath: string): Promise<AlecaFrameRefreshResult> {
    const previousPath = `${outputPath}.previous.json`;
    const previousBytes = await readFile(previousPath).catch(() => null);
    if (!previousBytes) throw new Error(`No last-known-good AlecaFrame dataset exists at ${previousPath}.`);
    const data = NormalizedFarmingDataSchema.parse(parseJsonObject(previousBytes, "last-known-good local normalized dataset"));

    const currentBytes = await readFile(outputPath).catch(() => null);
    if (currentBytes) await atomicWrite(previousPath, currentBytes);
    await atomicWrite(outputPath, previousBytes);
    return {
        status: "rolled-back",
        outputPath,
        sha256: data.sources.find((source) => source.source === "alecaframe")?.sha256 ?? null,
        itemCount: data.items.length,
        recipeCount: data.recipes.length,
        warningCount: 0,
        warningSummary: {},
    };
}

export async function refreshAlecaFrameCraftingData(options: {
    archivePath: string;
    outputPath: string;
    reader: AlecaFrameArchiveReader;
    onProgress?: (stage: string, counts: Record<string, number>) => void;
}): Promise<AlecaFrameRefreshResult> {
    const { archivePath, outputPath, reader, onProgress } = options;
    const entries = validateAlecaFrameArchiveEntries(await reader.listEntries(archivePath));
    const sha256 = await hashFile(archivePath);
    const stagingParent = path.dirname(outputPath);
    await mkdir(stagingParent, { recursive: true });
    const stagingDir = await mkdtemp(path.join(stagingParent, ".alecaframe-staging-"));

    try {
        const basicBuffer = await reader.readEntry(archivePath, "custom/basic.json");
        const craftingBuffer = await reader.readEntry(archivePath, "custom/crafting.json");
        const categoryBuffers = new Map<string, Buffer>();
        for (const dataset of ALECA_FRAME_ALL_CATEGORY_DATASETS) {
            const member = `json/${dataset}.json`;
            categoryBuffers.set(dataset, await reader.readEntry(archivePath, member));
        }
        for (const member of ALECA_FRAME_REQUIRED_MEMBERS) {
            if (!entries.has(member)) throw new Error(`Archive member was not validated before extraction: ${member}`);
        }

        const basicStagePath = path.join(stagingDir, "custom", "basic.json");
        const craftingStagePath = path.join(stagingDir, "custom", "crafting.json");
        await mkdir(path.dirname(basicStagePath), { recursive: true });
        await writeFile(basicStagePath, basicBuffer, { flag: "wx" });
        await writeFile(craftingStagePath, craftingBuffer, { flag: "wx" });
        const categoryItemsByDataset: Record<string, unknown[]> = {};
        const categoryStageDir = path.join(stagingDir, "json");
        await mkdir(categoryStageDir, { recursive: true });
        for (const [dataset, buffer] of categoryBuffers) {
            const member = `json/${dataset}.json`;
            const stagedPath = path.join(categoryStageDir, `${dataset}.json`);
            await writeFile(stagedPath, buffer, { flag: "wx" });
            const rows = parseJsonArray(await readFile(stagedPath), member);
            if (ALECA_FRAME_ITEM_CATEGORY_DATASETS.includes(dataset as typeof ALECA_FRAME_ITEM_CATEGORY_DATASETS[number])) {
                categoryItemsByDataset[dataset] = rows;
            }
        }

        const basicRoot = parseJsonObject(await readFile(basicStagePath), "custom/basic.json");
        const basicItems = basicRoot.items;
        const crafting = parseJsonObject(await readFile(craftingStagePath), "custom/crafting.json");
        if (!basicItems || typeof basicItems !== "object" || Array.isArray(basicItems) || Object.keys(basicItems).length === 0) {
            throw new Error("custom/basic.json is missing a non-empty items map.");
        }
        const normalized = normalizeAlecaFrameCrafting({
            basicByPath: basicRoot,
            categoryItemsByDataset,
            craftsByUUID: crafting.craftsByUUID,
            sourceSha256: sha256,
            hashText: (value) => createHash("sha256").update(value).digest("hex"),
            onProgress,
        });
        if (normalized.data.recipes.length === 0) throw new Error("No crafting recipes were normalized; source schema may have changed.");
        onProgress?.("integrity-audit-start", {
            items: normalized.data.items.length,
            recipes: normalized.data.recipes.length,
            routes: normalized.data.acquisitionRoutes.length,
        });

        const integrityIssues = auditNormalizedFarmingData(normalized.data);
        onProgress?.("integrity-audit-complete", { issues: integrityIssues.length });
        const errors = [
            ...normalized.issues.filter((issue) => issue.severity === "error"),
            ...integrityIssues.filter((issue) => issue.severity === "error"),
        ];
        if (errors.length > 0) {
            throw new Error(`AlecaFrame dataset integrity check found ${errors.length} blocking issues; previous output was preserved.`);
        }

        const warnings = [
            ...normalized.issues.filter((issue) => issue.severity === "warning"),
            ...integrityIssues.filter((issue) => issue.severity === "warning"),
        ];
        const warningSummary = summarizeWarnings(warnings);

        const serialized = Buffer.from(`${JSON.stringify(normalized.data, null, 2)}\n`, "utf8");
        // `normalizeAlecaFrameCrafting` already schema-validates this exact value.
        // Re-parsing a large local route catalog after serialization doubles peak memory.
        const validated = normalized.data;
        const currentBytes = await readFile(outputPath).catch(() => null);
        if (currentBytes?.equals(serialized)) {
            return {
                status: "unchanged",
                outputPath,
                sha256,
                itemCount: validated.items.length,
                recipeCount: validated.recipes.length,
                warningCount: warnings.length,
                warningSummary,
            };
        }

        const previousPath = `${outputPath}.previous.json`;
        if (currentBytes) await atomicWrite(previousPath, currentBytes);
        await atomicWrite(outputPath, serialized);

        return {
            status: "written",
            outputPath,
            sha256,
            itemCount: validated.items.length,
            recipeCount: validated.recipes.length,
            warningCount: warnings.length,
            warningSummary,
        };
    } finally {
        await rm(stagingDir, { recursive: true, force: true });
    }
}

export function defaultAlecaFrameArchivePath(localAppData = process.env.LOCALAPPDATA): string | null {
    return localAppData
        ? path.join(localAppData, "AlecaFrame", "cachedData", "json.7z")
        : null;
}
