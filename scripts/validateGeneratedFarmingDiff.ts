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
for (const name of changed) {
    // gzip headers contain an operating-system byte. Compare the actual payload
    // when compression differs across platforms.
    if (!name.endsWith(".gz")) { failures.push(name); continue; }
    try {
        const expected = gunzipSync(git(["show", `HEAD:${name}`]));
        const actual = gunzipSync(readFileSync(name));
        if (!expected.equals(actual)) failures.push(name);
        else equivalentGzip++;
    } catch { failures.push(name); }
}
if (failures.length) {
    console.error("Generated data differs from the committed production data:", failures);
    process.exitCode = 1;
} else {
    console.log(`Generated data matches; ${equivalentGzip} gzip files differ only in compression.`);
}
