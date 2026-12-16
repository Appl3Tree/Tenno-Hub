// Local inspection only: report field shapes and counts, never account values.
import { readFile } from "node:fs/promises";
import { decryptAlecaFrameDat } from "../src/utils/alecaFrameImport";
import { PREREQ_REGISTRY } from "../src/catalog/prereqs/prereqRegistry";
import quests from "../external/warframe-items/raw/Quests.json";
import { AFFILIATION_TAG_TO_SYNDICATE_ID } from "../src/utils/profileImport";

const filename = process.argv[2] ?? (process.env.LOCALAPPDATA + "/AlecaFrame/lastData.dat");
const bytes = await readFile(filename);
const data = await decryptAlecaFrameDat(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) as Record<string, unknown>;
for (const key of Object.keys(data).filter((name) => /quest|node|junction|syndicate|steel|hardmode|mission|affiliation|progress|challenge/i.test(name)).sort()) {
    const value = data[key];
    const entries = Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value) : [];
    const shapes = [...new Set(entries.filter((entry) => entry && typeof entry === "object")
        .map((entry) => Object.keys(entry as object).sort().join(",")))].slice(0, 4);
    console.log(JSON.stringify({ field: key, count: entries.length, type: Array.isArray(value) ? "array" : typeof value, recordFields: shapes }));
}
const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const questNames = new Map(PREREQ_REGISTRY.filter((entry) => entry.id.startsWith("quest_"))
    .map((entry) => [normalize(entry.label), entry.id]));
const questPaths = new Map(quests.filter((quest) => questNames.has(normalize(quest.name)))
    .map((quest) => [quest.uniqueName, questNames.get(normalize(quest.name))!]));
const keys = Array.isArray(data.QuestKeys) ? data.QuestKeys : [];
const completed = keys.filter((entry) => entry && typeof entry === "object" && entry.Completed === true);
console.log(JSON.stringify({ publicQuestMappings: questPaths.size, explicitCompleted: completed.length,
    mappedCompleted: completed.filter((entry) => questPaths.has(entry.ItemType)).length,
    unmappedCompleted: completed.filter((entry) => !questPaths.has(entry.ItemType)).length }));
const affiliations = Array.isArray(data.Affiliations) ? data.Affiliations.filter((entry) => entry && typeof entry === "object") : [];
const mapped = affiliations.filter((entry) => Object.hasOwn(AFFILIATION_TAG_TO_SYNDICATE_ID, entry.Tag));
console.log(JSON.stringify({ affiliations: affiliations.length, mapped: mapped.length,
    initiated: mapped.filter((entry) => entry.Initiated === true).length,
    explicitTitles: mapped.filter((entry) => Number.isInteger(entry.Title)).length,
    uninitiatedNonzero: mapped.filter((entry) => entry.Initiated !== true && Number.isInteger(entry.Title) && entry.Title !== 0).length,
    uninitiatedZero: mapped.filter((entry) => entry.Initiated !== true && entry.Title === 0).length }));
