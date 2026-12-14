import { access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    createSystemAlecaFrameArchiveReader,
    defaultAlecaFrameArchivePath,
    refreshAlecaFrameCraftingData,
    rollbackAlecaFrameData,
} from "./lib/alecaFrameArchive";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");
const OUTPUT = path.join(ROOT, ".local-data", "alecaframe", "normalized-crafting.v2.json");

function parseArgs(args: string[]): { archivePath?: string; rollback: boolean; help: boolean } {
    let archivePath: string | undefined;
    let rollback = false;
    let help = false;
    for (let index = 0; index < args.length; index += 1) {
        const argument = args[index];
        if (argument === "--archive") {
            archivePath = args[index + 1];
            if (!archivePath) throw new Error("--archive requires a file path.");
            index += 1;
        } else if (argument === "--rollback") {
            rollback = true;
        } else if (argument === "--help" || argument === "-h") {
            help = true;
        } else {
            throw new Error(`Unknown option: ${argument}`);
        }
    }
    if (rollback && archivePath) throw new Error("Use --rollback without --archive.");
    return { archivePath, rollback, help };
}

function printResult(result: Awaited<ReturnType<typeof refreshAlecaFrameCraftingData>>): void {
    console.log(`${result.status}: ${result.itemCount} exact-path items, ${result.recipeCount} recipes, ${result.warningCount} warnings`);
    if (result.warningCount > 0) console.log(`Warning codes: ${JSON.stringify(result.warningSummary)}`);
    console.log(`Source SHA-256: ${result.sha256 ?? "not available"}`);
    console.log(`Local-only output: ${result.outputPath}`);
}

async function main(): Promise<void> {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
        console.log("Usage: npm run refresh:alecaframe [-- --archive <path>] | npm run refresh:alecaframe -- --rollback");
        return;
    }
    if (options.rollback) {
        printResult(await rollbackAlecaFrameData(OUTPUT));
        return;
    }

    const archivePath = options.archivePath ?? defaultAlecaFrameArchivePath();
    if (!archivePath) {
        console.log("AlecaFrame archive not found; public data refresh is unchanged.");
        return;
    }
    if (!options.archivePath && !(await access(archivePath).then(() => true).catch(() => false))) {
        console.log("AlecaFrame archive not found; public data refresh is unchanged.");
        return;
    }

    const result = await refreshAlecaFrameCraftingData({
        archivePath,
        outputPath: OUTPUT,
        reader: createSystemAlecaFrameArchiveReader(),
        onProgress: (stage, counts) => console.log(`[local-data] ${stage}: ${JSON.stringify(counts)}`),
    });
    printResult(result);
}

main().catch((error) => {
    console.error((error as Error).message);
    process.exitCode = 1;
});
