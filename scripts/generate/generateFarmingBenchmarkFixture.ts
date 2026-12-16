import { readFile, writeFile } from "node:fs/promises";

// Public catalog identities only. No account snapshot is read or written.
const audit = JSON.parse(await readFile("src/data/_generated/farming-obtainability-audit.v1.auto.json", "utf8")) as {
    rows: Array<{ id: string; name: string; categories: string[]; status: string }>;
};
const rows = audit.rows.filter((row) => ["direct", "craftable", "alternative", "event-or-rotation", "vaulted-relic-required"].includes(row.status))
    .sort((a, b) => a.id.localeCompare(b.id, "en"));
const pick = (categories: string[], count: number) => rows.filter((row) =>
    categories.some((category) => row.categories.includes(category)) &&
    !(categories.length === 1 && categories[0] === "Warframes" && row.name.endsWith(" Prime")))
    .slice(0, count).map((row) => row.id);
const primes = rows.filter((row) => row.categories.includes("Warframes") && row.name.endsWith(" Prime")).slice(0, 12).map((row) => row.id);
const common = ["Rhino Prime", "Ember Prime", "Mag Prime", "Nova Prime", "Saryn Prime"]
    .map((name) => rows.find((row) => row.name === name && row.categories.includes("Warframes"))?.id)
    .filter((id): id is string => Boolean(id));
const goals = [...common, ...primes.filter((id) => !common.includes(id)).slice(0, 12 - common.length), ...pick(["Warframes"], 8),
    ...pick(["Primary"], 12), ...pick(["Secondary"], 8), ...pick(["Melee"], 6), ...pick(["Sentinels", "Pets"], 4)];
const uniqueGoals = [...new Set(goals)];
if (uniqueGoals.length !== 50) throw new Error("Expected 50 distinct public equipment goals.");
// Match the observed local snapshot's identity count without copying its
// ownership or quantities. Spread remaining public IDs across the catalog.
const candidates = audit.rows.filter((row) => !["internal", "inherent", "unavailable"].includes(row.status))
    .sort((a, b) => a.id.localeCompare(b.id, "en"));
const spread = candidates.filter((_, index) => index % 2 === 0).concat(candidates);
const inventoryIds = [...new Set([...pick(["Resources"], 180), ...pick(["Components"], 120), ...pick(["blueprint"], 100),
    ...uniqueGoals.filter((_, index) => index % 5 === 0), ...spread.map((row) => row.id).filter((id) => !uniqueGoals.includes(id))])].slice(0, 3931);
const inventory = inventoryIds.map((id, index) => [id, index < 180 ? 10 + (index % 90) : 1]);
await writeFile("src/benchmarks/farmingProfileFixture.json", JSON.stringify({ goals: uniqueGoals }, null, 2) + "\n");
await writeFile("src/benchmarks/farmingInventoryFixture.json", JSON.stringify(inventory) + "\n");
