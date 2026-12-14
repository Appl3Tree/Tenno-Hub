import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import {
    ALECA_FRAME_ALL_CATEGORY_DATASETS,
    defaultAlecaFrameArchivePath,
    refreshAlecaFrameCraftingData,
    rollbackAlecaFrameData,
    validateAlecaFrameArchiveEntries,
    type AlecaFrameArchiveReader,
} from "../lib/alecaFrameArchive";

const temporaryDirectories: string[] = [];

async function makeTempDirectory(): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "tenno-hub-aleca-refresh-"));
    temporaryDirectories.push(directory);
    return directory;
}

afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function archiveFiles(name: string) {
    const outputPath = `/Lotus/Weapons/Fixture/${name}`;
    const blueprintPath = `/Lotus/Types/Recipes/Fixture/${name}Blueprint`;
    const basic = {
        items: {
            [outputPath]: { name },
        },
        nodeXP: {},
        maxLevelOverrides: {},
    };
    const crafting = {
        craftsByUUID: {
            [outputPath]: {
                uniqueName: outputPath,
                name,
                num: 1,
                credits: 1000,
                time: 3600,
                components: [{ uniqueName: blueprintPath, name: "Blueprint", neededCount: 1, componentType: 0 }],
            },
        },
    };
    const files: Record<string, Buffer> = {
        "custom/basic.json": Buffer.from(JSON.stringify(basic)),
        "custom/crafting.json": Buffer.from(JSON.stringify(crafting)),
    };
    for (const dataset of ALECA_FRAME_ALL_CATEGORY_DATASETS) {
        files[`json/${dataset}.json`] = Buffer.from("[]");
    }
    return files;
}

function reader(files: Record<string, Buffer>): AlecaFrameArchiveReader {
    return {
        listEntries: () => ["custom/", ...Object.keys(files)],
        readEntry: (_archivePath, memberPath) => {
            const value = files[memberPath];
            if (!value) throw new Error(`Unexpected member ${memberPath}`);
            return value;
        },
    };
}

describe("AlecaFrame local archive refresh", () => {
    it("keeps the local archive optional for installations without the app", () => {
        expect(ALECA_FRAME_ALL_CATEGORY_DATASETS).toHaveLength(25);
        expect(defaultAlecaFrameArchivePath("")).toBeNull();
    });

    it("rejects unsafe and duplicate archive paths before reading members", () => {
        expect(() => validateAlecaFrameArchiveEntries([
            "custom/basic.json",
            "custom/crafting.json",
            "../outside.json",
        ])).toThrow(/Unsafe archive member path/);
        expect(() => validateAlecaFrameArchiveEntries([
            "custom/basic.json",
            "./custom/basic.json",
            "custom/crafting.json",
        ])).toThrow(/Duplicate archive member path/);
    });

    it("is idempotent, preserves output on corrupt input and rolls back atomically", async () => {
        const directory = await makeTempDirectory();
        const archivePath = path.join(directory, "json.7z");
        const outputPath = path.join(directory, ".local-data", "alecaframe", "normalized-crafting.v1.json");
        await writeFile(archivePath, "archive-v1");

        const versionOne = archiveFiles("Fixture One");
        const first = await refreshAlecaFrameCraftingData({ archivePath, outputPath, reader: reader(versionOne) });
        const baselineBytes = await readFile(outputPath);
        expect(first.status).toBe("written");
        expect(JSON.parse(baselineBytes.toString("utf8")).sources[0].licenseDisposition).toBe("local-only");

        const unchanged = await refreshAlecaFrameCraftingData({ archivePath, outputPath, reader: reader(versionOne) });
        expect(unchanged.status).toBe("unchanged");
        expect(await readFile(outputPath)).toEqual(baselineBytes);

        const corruptFiles = { ...versionOne, "custom/crafting.json": Buffer.from("not-json") };
        await expect(refreshAlecaFrameCraftingData({ archivePath, outputPath, reader: reader(corruptFiles) })).rejects.toThrow(/strict JSON/);
        expect(await readFile(outputPath)).toEqual(baselineBytes);

        await writeFile(archivePath, "archive-v2");
        const second = await refreshAlecaFrameCraftingData({ archivePath, outputPath, reader: reader(archiveFiles("Fixture Two")) });
        expect(second.status).toBe("written");
        expect(await readFile(`${outputPath}.previous.json`)).toEqual(baselineBytes);

        const secondVersionBytes = await readFile(outputPath);
        await writeFile(`${outputPath}.previous.json`, "not-json");
        await expect(rollbackAlecaFrameData(outputPath)).rejects.toThrow(/strict JSON/);
        expect(await readFile(outputPath)).toEqual(secondVersionBytes);
        await writeFile(`${outputPath}.previous.json`, baselineBytes);

        const rolledBack = await rollbackAlecaFrameData(outputPath);
        expect(rolledBack.status).toBe("rolled-back");
        expect(await readFile(outputPath)).toEqual(baselineBytes);
    });
});
