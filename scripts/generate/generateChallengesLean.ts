import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isRecordUnresolvedReleaseHold } from "../../src/domain/catalog/unreleasedCatalogRecords";

type Challenge = {
    uniqueName?: unknown;
    name?: unknown;
    description?: unknown;
    icon?: unknown;
    requiredCount?: unknown;
    hidden?: unknown;
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const INPUT = path.join(ROOT, "external/browse-wf/challenges.json");
const DICT_INPUT = path.join(ROOT, "external/overframe-gg/dict.json");
const OUTPUT = path.join(ROOT, "src/data/_generated/challenges-lean.auto.json");

function localize(value: unknown, dict: Record<string, unknown>): string {
    if (typeof value !== "string") return "";
    if (!value.startsWith("/")) return value;
    const translated = dict[value];
    return typeof translated === "string" ? translated : "";
}

function compactChallenge(entry: Challenge, dict: Record<string, unknown>): Record<string, unknown> | null {
    const uniqueName = typeof entry.uniqueName === "string" ? entry.uniqueName : "";
    if (!uniqueName) return null;
    const result: Record<string, unknown> = {
        uniqueName,
        name: localize(entry.name, dict),
        description: localize(entry.description, dict),
        icon: typeof entry.icon === "string" ? entry.icon : undefined,
    };
    if (typeof entry.requiredCount === "number") result.requiredCount = entry.requiredCount;
    if (entry.hidden === true || isRecordUnresolvedReleaseHold(uniqueName)) result.hidden = true;
    return result;
}

async function main(): Promise<void> {
    const challenges = JSON.parse(await readFile(INPUT, "utf8")) as Record<string, Challenge>;
    const dict = JSON.parse(await readFile(DICT_INPUT, "utf8")) as Record<string, unknown>;
    const output = Object.fromEntries(
        Object.entries(challenges)
            .map(([key, entry]) => [key, compactChallenge(entry, dict)] as const)
            .filter((pair): pair is readonly [string, Record<string, unknown>] => pair[1] !== null),
    );
    await writeFile(OUTPUT, `${JSON.stringify(output)}\n`);
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
