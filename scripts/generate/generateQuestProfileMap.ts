import { writeFile } from "node:fs/promises";
import quests from "../../external/warframe-items/raw/Quests.json";
import { PREREQ_REGISTRY } from "../../src/catalog/prereqs/prereqRegistry";

// Exact normalized titles only. A collision is left unmapped for review.
const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const names = new Map<string, string[]>();
for (const entry of PREREQ_REGISTRY.filter((entry) => entry.id.startsWith("quest_"))) {
    const key = normalize(entry.label);
    names.set(key, [...(names.get(key) ?? []), entry.id]);
}
const mappings = Object.fromEntries(quests.flatMap((quest) => {
    const matches = names.get(normalize(quest.name));
    return matches?.length === 1 ? [[quest.uniqueName, matches[0]!]] : [];
}).sort(([a], [b]) => a!.localeCompare(b!, "en")));
await writeFile("src/data/_generated/quest-profile-map.auto.json", JSON.stringify(mappings, null, 2) + "\n");
console.log("Quest profile identities: " + Object.keys(mappings).length);
