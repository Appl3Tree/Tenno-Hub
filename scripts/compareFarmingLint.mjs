// Compare lint findings on changed modules with the same files at a Git ref.
// Usage: node scripts/compareFarmingLint.mjs <base-ref>
import { spawnSync } from "node:child_process";

const base = process.argv[2];
if (!base || !/^[a-zA-Z0-9_./-]+$/.test(base)) throw new Error("Supply a Git ref.");
function git(args) {
    return spawnSync("git", args, { encoding: "utf8", maxBuffer: 30 * 1024 * 1024, windowsHide: true });
}
function names(args) {
    const result = git(args);
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.split(/\r?\n/).filter(Boolean);
}
const files = [...new Set([...names(["diff", "--name-only", base]), ...names(["ls-files", "--others", "--exclude-standard"])])]
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file)).sort();
function lint(file, input) {
    const args = ["node_modules/eslint/bin/eslint.js", ...(input === undefined ? [file] : ["--stdin", "--stdin-filename", file]), "--format", "json"];
    const result = spawnSync(process.execPath, args, { input, encoding: "utf8", maxBuffer: 20 * 1024 * 1024, windowsHide: true });
    if (!result.stdout) throw new Error(result.stderr || "ESLint produced no output.");
    const report = JSON.parse(result.stdout)[0];
    return report?.messages ?? [];
}
let regressions = 0;
for (const file of files) {
    const previousFile = file === "src/catalog/sources/sourceCatalogBuilder.ts"
        ? "src/catalog/sources/sourceCatalog.ts" : file;
    const previous = git(["show", `${base}:${previousFile}`]);
    const before = previous.status === 0 ? lint(file, previous.stdout) : [];
    const after = lint(file);
    const counts = new Map();
    const key = (message) => `${message.severity}:${message.ruleId}:${message.message.split("\n")[0]}`;
    for (const message of before) counts.set(key(message), (counts.get(key(message)) ?? 0) + 1);
    const added = after.filter((message) => {
        const k = key(message), count = counts.get(k) ?? 0;
        if (count > 0) { counts.set(k, count - 1); return false; }
        return true;
    });
    if (added.length) {
        regressions += added.length;
        console.log(JSON.stringify({ file, base: before.length, current: after.length, added: added.map(({ line, ruleId, severity }) => ({ line, ruleId, severity })) }));
    }
}
console.log(JSON.stringify({ files: files.length, addedFindings: regressions }));
if (regressions) process.exitCode = 1;
