import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    assertNoUnexpectedGrowth,
    assertNoUnexpectedShrink,
    inspectJsonText,
} from "./lib/externalDataPipeline";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");
const GENERATED_DIR = path.join(ROOT, "src/data/_generated");

function readHeadFile(relativePath: string): string | null {
    try {
        return execFileSync("git", ["show", `HEAD:${relativePath}`], {
            cwd: ROOT,
            encoding: "utf8",
            maxBuffer: 128 * 1024 * 1024,
            stdio: ["ignore", "pipe", "ignore"],
        });
    } catch (error) {
        if ((error as { status?: number }).status === 128) return null;
        throw error;
    }
}

async function main(): Promise<void> {
    const names = (await readdir(GENERATED_DIR, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b));
    if (names.length === 0) throw new Error("No generated JSON snapshots were found.");

    for (const name of names) {
        const relativePath = `src/data/_generated/${name}`;
        const current = inspectJsonText(name, await readFile(path.join(GENERATED_DIR, name), "utf8"));
        const previousRaw = readHeadFile(relativePath);
        if (previousRaw === null) {
            console.log(`No committed baseline for ${relativePath}; JSON structure is valid.`);
            continue;
        }
        const previous = inspectJsonText(name, previousRaw);
        assertNoUnexpectedShrink(relativePath, previous, current);
        assertNoUnexpectedGrowth(relativePath, previous, current);
        console.log(`${relativePath}: ${previous.count} -> ${current.count} records/keys; ${previous.bytes} -> ${current.bytes} bytes.`);
    }

    console.log(`Generated data snapshot checks passed for ${names.length} JSON files.`);
}

main().catch((error) => {
    console.error((error as Error).message);
    process.exitCode = 1;
});
