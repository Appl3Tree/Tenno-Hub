import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { parseOfficialDropTables } from "./lib/officialDropTables";
import { OFFICIAL_DROP_TABLE_URL } from "./lib/normalizedAcquisitionRoutes";
import { writeFileAtomically } from "./lib/warframeItemsData";

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--html")) {
    throw new Error("Usage: npm run refresh:official -- [--html <downloaded official HTML>]");
}
const html = args[1] ? await readFile(args[1], "utf8") : await (async () => {
    const response = await fetch(OFFICIAL_DROP_TABLE_URL);
    if (!response.ok) throw new Error(`Official drop table download failed (${response.status}).`);
    return response.text();
})();
const parsed = parseOfficialDropTables(html);
if (!parsed.sections.Missions || !parsed.sections.Relics || parsed.rows.length < 1000) {
    throw new Error("Official drop table structure is incomplete. The previous snapshot was preserved.");
}
const sha256 = createHash("sha256").update(html).digest("hex");
const snapshot = gzipSync(JSON.stringify({ schemaVersion: 1, source: OFFICIAL_DROP_TABLE_URL, sha256, ...parsed }), { level: 9 });
await writeFileAtomically("scripts/data/official-drop-rows.current.v1.json.gz", snapshot);
console.log(JSON.stringify({ sha256, rows: parsed.rows.length, sections: parsed.sections }, null, 2));
