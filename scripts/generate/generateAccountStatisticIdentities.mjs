import { readFileSync, writeFileSync } from "node:fs";

const read = path => JSON.parse(readFileSync(path, "utf8"));
const enemies = read("external/warframe-items/raw/Enemy.json");
const abilities = read("external/warframe-public-export-plus/raw/ExportAbilities.json");
const dictionary = read("external/warframe-public-export-plus/raw/dict.en.json");
const enemyNames = Object.fromEntries(enemies.filter(row => typeof row.uniqueName === "string" && typeof row.name === "string" && row.name)
    .map(row => [row.uniqueName, row.name]).sort(([a], [b]) => a.localeCompare(b, "en")));
const abilityNames = Object.fromEntries(Object.entries(abilities).flatMap(([path, row]) => {
    const name = typeof row.name === "string" ? dictionary[row.name] : undefined;
    return typeof name === "string" && name ? [[path, name]] : [];
}).sort(([a], [b]) => a.localeCompare(b, "en")));
writeFileSync("src/data/_generated/account-statistic-identities.auto.json", JSON.stringify({ enemies: enemyNames, abilities: abilityNames }, null, 2) + "\n");
console.log(`Generated ${Object.keys(enemyNames).length} enemy and ${Object.keys(abilityNames).length} ability identities.`);
