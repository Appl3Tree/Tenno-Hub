import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const paths = ["src/data/_generated", "public/data", "scripts/data"];
const git = (args: string[]) => execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024 });
const names = (args: string[]) => git(args).toString("utf8").split("\0").filter(Boolean);
const changed = names(["diff", "--name-only", "-z", "--", ...paths]);
const untracked = names(["ls-files", "--others", "--exclude-standard", "-z", "--", ...paths]);
const failures = [...untracked];
let equivalentGzip = 0;
function firstDifference(expected: unknown, actual: unknown, path = "$"): string {
    if (Object.is(expected, actual)) return "";
    if (expected === null || actual === null || typeof expected !== "object" || typeof actual !== "object")
        return `${path}: ${JSON.stringify(expected)?.slice(0, 120)} != ${JSON.stringify(actual)?.slice(0, 120)}`;
    const left = expected as Record<string, unknown>, right = actual as Record<string, unknown>;
    const leftKeys = Object.keys(left), rightKeys = Object.keys(right);
    if (leftKeys.join("\0") !== rightKeys.join("\0")) return `${path}: keys or ordering differ`;
    for (const key of leftKeys) {
        const difference = firstDifference(left[key], right[key], `${path}.${key}`);
        if (difference) return difference;
    }
    return "";
}
function describeDifference(name: string, expected: Buffer, actual: Buffer) {
    try {
        console.error(name, firstDifference(JSON.parse(expected.toString("utf8")), JSON.parse(actual.toString("utf8"))));
    } catch { console.error(name, "Content differs and is not comparable as JSON."); }
}
for (const name of changed) {
    // gzip headers contain an operating-system byte. Compare the actual payload
    // when compression differs across platforms.
    if (!name.endsWith(".gz")) {
        failures.push(name);
        try { describeDifference(name, git(["show", `HEAD:${name}`]), readFileSync(name)); } catch { /* deleted file */ }
        continue;
    }
    try {
        const expected = gunzipSync(git(["show", `HEAD:${name}`]));
        const actual = gunzipSync(readFileSync(name));
        if (!expected.equals(actual)) { failures.push(name); describeDifference(name, expected, actual); }
        else equivalentGzip++;
    } catch { failures.push(name); }
}
if (failures.length) {
    console.error("Generated data differs from the committed production data:", failures);
    process.exitCode = 1;
} else {
    console.log(`Generated data matches; ${equivalentGzip} gzip files differ only in compression.`);
}
