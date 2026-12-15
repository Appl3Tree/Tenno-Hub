import SevenZip from "7z-wasm";
import { ALECA_FRAME_ALL_CATEGORY_DATASETS, ALECA_FRAME_ITEM_CATEGORY_DATASETS } from "../../../scripts/lib/alecaFrameCatalog";
import { normalizeAlecaFrameCrafting } from "../../../scripts/lib/alecaFrameCrafting";

const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024;
const MAX_REQUIRED_EXPANDED_BYTES = 350 * 1024 * 1024;
const MAX_MEMBER_BYTES = 96 * 1024 * 1024;
const ARCHIVE_PATH = "/alecaframe-user-data.7z";

type ArchiveMember = { path: string; size: number; folder: boolean };

function normalizeMemberPath(rawPath: string): string {
    const path = rawPath.trim().replace(/\\/g, "/");
    if (!path || path.startsWith("/") || /^[A-Za-z]:/.test(path) || path.includes("\u0000")) {
        throw new Error("The archive contains an unsafe member path.");
    }
    const normalized = path.replace(/^(?:\.\/)+/, "");
    const segments = normalized.split("/").filter((segment, index, all) => !(index === all.length - 1 && segment === ""));
    if (segments.length === 0 || segments.some((segment) => !segment || segment === "." || segment === "..")) {
        throw new Error("The archive contains an unsafe member path.");
    }
    return segments.join("/");
}
function parseArchiveListing(lines: string[]): ArchiveMember[] {
    const blocks = lines.join("\n").split(/\r?\n\s*\r?\n/).filter((block) => block.trim());
    const members: ArchiveMember[] = [];
    for (const block of blocks) {
        const values = new Map<string, string>();
        for (const line of block.split(/\r?\n/)) {
            const separator = line.indexOf(" = ");
            if (separator < 0) continue;
            values.set(line.slice(0, separator), line.slice(separator + 3));
        }
        const rawPath = values.get("Path");
        if (!rawPath || rawPath === ARCHIVE_PATH) continue;
        const path = normalizeMemberPath(rawPath);
        const size = Number(values.get("Size"));
        if (!Number.isSafeInteger(size) || size < 0) throw new Error("The archive has a member with an invalid uncompressed size.");
        members.push({ path, size, folder: values.get("Folder") === "+" || values.get("Attributes")?.startsWith("D") === true });
    }
    const seen = new Set<string>();
    for (const member of members) {
        if (seen.has(member.path)) throw new Error("The archive contains duplicate member paths.");
        seen.add(member.path);
    }
    return members;
}

function parseJsonObject(bytes: Uint8Array, member: string): Record<string, unknown> {
    let value: unknown;
    try {
        value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    } catch {
        throw new Error(`${member} is not valid UTF-8 JSON.`);
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${member} must contain an object.`);
    return value as Record<string, unknown>;
}

function parseJsonArray(bytes: Uint8Array, member: string): unknown[] {
    let value: unknown;
    try {
        value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    } catch {
        throw new Error(`${member} is not valid UTF-8 JSON.`);
    }
    if (!Array.isArray(value)) throw new Error(`${member} must contain a JSON array.`);
    return value;
}

export async function decodeAlecaFrameArchive(
    bytes: ArrayBuffer,
    wasmUrl: string,
    report: (stage: string, counts: Record<string, number>) => void = () => undefined,
) {
    const archiveBytes = new Uint8Array(bytes);
    if (archiveBytes.byteLength === 0 || archiveBytes.byteLength > MAX_ARCHIVE_BYTES) {
        throw new Error("Select a non-empty AlecaFrame .7z file up to 32 MB.");
    }
    const shaBytes = await crypto.subtle.digest("SHA-256", archiveBytes);
    const sourceSha256 = Array.from(new Uint8Array(shaBytes), (value) => value.toString(16).padStart(2, "0")).join("");
    report("decoder-start", { archiveBytes: archiveBytes.byteLength });

    const stdout: string[] = [];
    const stderr: string[] = [];
    const moduleOptions = {
        noInitialRun: true,
        locateFile: (path: string) => path.endsWith(".wasm") ? wasmUrl : path,
        print: (line: string) => stdout.push(line),
        printErr: (line: string) => stderr.push(line),
    };
    const sevenZip = await SevenZip(moduleOptions);
    sevenZip.FS.writeFile(ARCHIVE_PATH, archiveBytes);
    try {
        sevenZip.callMain(["l", "-slt", ARCHIVE_PATH]);
        const members = parseArchiveListing(stdout);
        const membersByPath = new Map(members.map((member) => [member.path, member]));
        const required = ["custom/basic.json", "custom/crafting.json", ...ALECA_FRAME_ALL_CATEGORY_DATASETS.map((dataset) => `json/${dataset}.json`)];
        for (const member of required) {
            if (!membersByPath.has(member) || membersByPath.get(member)?.folder) throw new Error(`The archive is missing required data member ${member}.`);
        }
        const requiredMembers = required.map((path) => membersByPath.get(path)!);
        const expandedBytes = requiredMembers.reduce((sum, member) => sum + member.size, 0);
        if (requiredMembers.some((member) => member.size > MAX_MEMBER_BYTES) || expandedBytes > MAX_REQUIRED_EXPANDED_BYTES) {
            throw new Error("The archive's required data members exceed the safe local processing limit.");
        }
        report("archive-validated", { requiredMembers: required.length, expandedBytes });

        stdout.length = 0;
        stderr.length = 0;
        sevenZip.callMain(["x", "-y", ARCHIVE_PATH, ...required]);
        const basicRoot = parseJsonObject(sevenZip.FS.readFile("custom/basic.json"), "custom/basic.json");
        const basicItems = basicRoot.items;
        if (!basicItems || typeof basicItems !== "object" || Array.isArray(basicItems) || Object.keys(basicItems).length === 0) {
            throw new Error("custom/basic.json is missing its item identity map.");
        }
        const craftingRoot = parseJsonObject(sevenZip.FS.readFile("custom/crafting.json"), "custom/crafting.json");
        if (!craftingRoot.craftsByUUID || typeof craftingRoot.craftsByUUID !== "object" || Array.isArray(craftingRoot.craftsByUUID)) {
            throw new Error("custom/crafting.json has an unsupported recipe structure.");
        }
        const categoryItemsByDataset: Record<string, unknown[]> = {};
        for (const dataset of ALECA_FRAME_ALL_CATEGORY_DATASETS) {
            const rows = parseJsonArray(sevenZip.FS.readFile(`json/${dataset}.json`), `json/${dataset}.json`);
            if ((ALECA_FRAME_ITEM_CATEGORY_DATASETS as readonly string[]).includes(dataset)) categoryItemsByDataset[dataset] = rows;
        }
        report("archive-parsed", { categories: Object.keys(categoryItemsByDataset).length });

        const normalized = normalizeAlecaFrameCrafting({
            basicByPath: basicRoot,
            categoryItemsByDataset,
            craftsByUUID: craftingRoot.craftsByUUID,
            sourceSha256,
            onProgress: report,
        });
        const blockingIssues = normalized.issues.filter((issue) => issue.severity === "error");
        if (blockingIssues.length > 0) throw new Error(`Local data validation found ${blockingIssues.length} blocking records.`);
        report("normalization-complete", {
            items: normalized.data.items.length,
            recipes: normalized.data.recipes.length,
            routes: normalized.data.acquisitionRoutes.length,
            warnings: normalized.issues.filter((issue) => issue.severity === "warning").length,
        });
        return { data: normalized.data, issues: normalized.issues, sourceSha256 };
    } finally {
        try { sevenZip.FS.unlink(ARCHIVE_PATH); } catch { /* the decoder instance is discarded after import */ }
    }
}
