import { readFile, writeFile } from "node:fs/promises";
import { FULL_CATALOG_BASE, type CatalogId } from "../../src/domain/catalog/loadFullCatalog";
import { farmingOverrideValueSha256 } from "../lib/farmingPlannerOverrides";

const path = "scripts/data/farmingPlannerOverrides.v1.json";
const doc = JSON.parse(await readFile(path, "utf8"));
const prefix = "items:/Lotus/Types/Recipes/";
const names = [
    ["WarframeRecipes/PagemasterChassisBlueprint", "Dante Chassis Blueprint"],
    ["WarframeRecipes/PagemasterHelmetBlueprint", "Dante Neuroptics Blueprint"],
    ["WarframeRecipes/PagemasterSystemsBlueprint", "Dante Systems Blueprint"],
    ["Weapons/WeaponParts/EntFistIncarnonBladeBlueprint", "Ruvox Blade Blueprint"],
    ["Weapons/WeaponParts/EntFistIncarnonGloveBlueprint", "Ruvox Glove Blueprint"],
] as const;
for (const [suffix, displayName] of names) {
    const id = prefix + suffix;
    const record = FULL_CATALOG_BASE.recordsById[id as CatalogId];
    if (!record) throw new Error("Missing exact blueprint " + id);
    const overrideId = "item.research-dante." + displayName.toLowerCase().replace(/ /g, "-");
    const value = { ...record, displayName };
    const override = { id: overrideId, entity: "item", operation: "replace", targetKey: id, scope: { id },
        rationale: "The Research Dante offerings and official Armatus rewards identify this exact blueprint.",
        evidence: [{ source: "official", dataset: "Warframe Update 35.5: Dante Unbound", recordKey: id,
            field: "Armatus blueprint reward identity", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/35-5-0", confidence: "verified" }],
        expectedBeforeSha256: farmingOverrideValueSha256(record), value };
    const existing = doc.overrides.find((o: { id: string }) => o.id === overrideId);
    if (existing && farmingOverrideValueSha256(existing) !== farmingOverrideValueSha256(override))
        throw new Error("Conflicting blueprint name override " + id);
    if (!existing) doc.overrides.push(override);
}
doc.revision = "2026-12-17";
await writeFile(path, JSON.stringify(doc, null, 2) + "\n", "utf8");
