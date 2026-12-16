import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const index = process.argv.indexOf("--wiki-lua");
if (index < 0 || !process.argv[index + 1]) throw new Error("Pass --wiki-lua <public Module:Void/data source>.");
const lua = await readFile(process.argv[index + 1]!, "utf8");
const block = lua.match(/\nRelicData = \{\r?\n([\s\S]*?)\r?\n\}/)?.[1];
if (!block) throw new Error("Wiki RelicData table was not found.");
const vaulted: string[] = [], baro: string[] = [];
let entries = 0;
for (const match of block.matchAll(/^\t\["((?:\\.|[^"])*)"\] = \{\r?\n([\s\S]*?)^\t\},?/gm)) {
    const key = match[1]!.toLowerCase();
    if (!/^(lith|meso|neo|axi) [a-z0-9]+$/.test(key)) continue;
    entries++;
    const fields = match[2]!;
    if (/^\t\tVaulted\s*=\s*"[^"]+"/m.test(fields)) vaulted.push(key);
    if (/^\t\tIsBaro\s*=\s*true/m.test(fields)) baro.push(key);
}
if (entries < 500 || vaulted.length < 100) throw new Error("Unexpected Wiki relic table shape or coverage.");
const snapshot = {
    schemaVersion: 1, source: "https://wiki.warframe.com/w/Module:Void/data",
    sha256: createHash("sha256").update(lua).digest("hex"), observedDate: "2026-12-14",
    entries, vaulted: vaulted.sort(), baro: baro.sort(),
};
await writeFile("src/data/_generated/relic-vault-status.v1.auto.json", JSON.stringify(snapshot, null, 2) + "\n");
console.log(`Wiki relic metadata: ${entries} entries, ${vaulted.length} explicit vault markers, ${baro.length} Baro markers.`);
