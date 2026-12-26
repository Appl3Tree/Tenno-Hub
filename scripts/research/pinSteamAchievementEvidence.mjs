import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

// Capture the anonymous English response from this URL before pinning it.
const APP_ID = 230410;
const url = `https://steamcommunity.com/stats/${APP_ID}/achievements?l=english`;
const [file, retrievedAtUtc] = process.argv.slice(2);
assert(file && retrievedAtUtc && new Date(retrievedAtUtc).toISOString() === retrievedAtUtc,
    "Usage: node scripts/research/pinSteamAchievementEvidence.mjs <captured-html> <retrieval-utc-iso>");
const bytes = readFileSync(file);
const html = bytes.toString("utf8");
const payload = /<script\b[^>]*\bid="valve-ssr-data"[^>]*>([\s\S]*?)<\/script>/u.exec(html)?.[1];
assert(payload, "Anonymous Steam achievements page is missing its SSR data.");
const ssr = JSON.parse(payload);
assert.equal(ssr.route, "/achievements/:appid");
const { queries } = JSON.parse(ssr.renderContext.queryData);
const published = (key) => {
    const matches = queries.filter(({ queryKey }) => queryKey?.length === 3
        && queryKey[0] === "achievements" && queryKey[1] === APP_ID && queryKey[2] === key);
    assert(matches.length === 1 && matches[0].state.status === "success", `Cannot pin ${key}: one successful query required.`);
    return matches[0].state.data;
};
const schema = published("schema_v2");
assert.equal(schema.appid, APP_ID);
assert.equal(schema.language, "english");
const { percentages } = published("globalpercentages");
const rows = [];
const identityKeys = new Set();
const apiNames = new Set();
for (const group of schema.groups) {
    if (group.ispublic !== true || group.archived !== false || group.developeronly !== false) continue;
    for (const { internal_key: id, api_name: key, name, description: objective, hidden, archived } of group.achievements) {
        if (hidden !== false || archived !== false) continue;
        const unlocked = percentages[id];
        if (!(typeof unlocked === "number" && unlocked > 0 && unlocked <= 100)) continue;
        assert(Number.isSafeInteger(id) && key && name && objective && !identityKeys.has(id) && !apiNames.has(key),
            `Missing or duplicate exact Steam achievement identity: ${key}.`);
        identityKeys.add(id);
        apiNames.add(key);
        rows.push({ key, name, objective, context: `internal_key: ${id}; archived: false; global unlocks: ${unlocked.toFixed(2)}%` });
    }
}
assert(rows.length > 0, "No published Steam achievements with observed unlocks.");
const contentSha256 = createHash("sha256").update(bytes).digest("hex");
writeFileSync(new URL("../data/acquisition-overhaul/steam-achievements-230410.v1.json", import.meta.url), JSON.stringify({
    schemaVersion: 1,
    source: {
        provider: "corroborating",
        displayLabel: "Steam Community: Warframe Achievements",
        url,
        revision: `steam-achievements:${APP_ID}:${contentSha256.slice(0, 12)}`,
        retrievedAtUtc,
        contentSha256,
        section: "Published achievements",
        evidenceRole: "supports_release",
        rows,
    },
}, null, 2) + "\n");
console.log(`Pinned ${rows.length} public Warframe achievements with observed Steam unlocks (${contentSha256}).`);
