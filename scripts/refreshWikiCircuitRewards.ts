import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseWikiCircuitRewards } from "./lib/wikiCircuitRewards";
import { writeFileAtomically } from "./lib/warframeItemsData";

const input = process.argv[2];
const response = input ? null : await fetch("https://wiki.warframe.com/api.php?action=parse&page=The_Circuit&prop=wikitext%7Crevid&format=json", {
    headers: { "User-Agent": "Tenno-Hub data refresh/1.0" },
});
if (response && !response.ok) throw new Error(`Wiki request failed (${response.status}).`);
const data = (input ? JSON.parse(await readFile(input, "utf8")) : await response!.json()) as {
    parse?: { revid?: number; wikitext?: { "*"?: string } };
};
const snapshot = parseWikiCircuitRewards(data.parse?.wikitext?.["*"] ?? "", data.parse?.revid ?? 0);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await writeFileAtomically(path.join(root, "scripts/data/wiki-circuit-rewards.v1.json"), JSON.stringify(snapshot, null, 2) + "\n");
console.log(`Wiki Circuit revision ${snapshot.revision}: ${snapshot.rewards.length} rewards.`);
