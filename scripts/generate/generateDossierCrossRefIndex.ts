import { readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getCanonicalCatalogId } from "../../src/domain/catalog/catalogIdentity";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { getNonPlayableRecordInfo } from "../../src/domain/catalog/unreleasedCatalogRecords";
import type { DossierCrossRefIndex, SubsumedAbility } from "../../src/domain/dossier/dossierCrossRefs";
import { PRODUCTION_CRAFTING_RECIPES } from "../../src/domain/items/productionFarmingRecipes";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DE = "external/warframe-public-export-plus/raw";
const WFCD = "external/warframe-items/raw";
const OUTPUT = "src/data/_generated/dossier-crossref.v1.auto.json";

interface Ability {
    uniqueName?: string;
    name?: string;
    description?: string;
}
type CountedItem = { ItemType: string; ItemCount: number };
type Sacrifice = { items?: CountedItem[]; credits?: number };
type DeItem = {
    name?: string;
    description?: string;
    productCategory?: string;
    icon?: string;
    excludeFromCodex?: boolean;
    abilities?: Ability[];
    exalted?: string[];
    additionalItems?: string[];
};
type WfcdItem = DeItem & { uniqueName: string; category: string; type?: string; stats?: string[] };
type ExportMap<T> = Record<string, T>;

function append<T>(index: Record<string, T[]>, key: string, value: T): void {
    (index[key] ??= []).push(value);
}

function sortedRecord<T>(record: Record<string, T>): Record<string, T> {
    return Object.fromEntries(Object.keys(record).sort().map((path) => [path, record[path]!]));
}

function uniqueSorted(paths: Iterable<string>): string[] {
    return [...new Set(paths)].sort();
}

function stripStorePrefix(path: string): string {
    return path.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
}

function normalizeName(name: string): string {
    return name.normalize("NFKC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}

const WEAPON_CATEGORY_RE = /^(?:Primary|Secondary|Melee|Arch-Gun|Arch-Melee|SentinelWeapons)$/i;
// Explicit pairings for signatures whose descriptions are silent or ambiguous.
// https://wiki.warframe.com/w/Signature_Weapon
const SIGNATURE_WEAPON_NAMES: Readonly<Record<string, readonly string[]>> = {
    atlas: ["Tekko", "Tekko Prime"],
    "banshee prime": ["Euphona Prime"],
    caliban: ["Venato", "Venato Prime"],
    "caliban prime": ["Vadarya Prime"],
    djinn: ["Gazal Machete"],
    "excalibur umbra": ["Skiajati"],
    gara: ["Astilla", "Astilla Prime", "Volnus", "Volnus Prime"],
    grendel: ["Masseter", "Masseter Prime"],
    jade: ["Evensong", "Cantare", "Harmony"],
    lavos: ["Cedo", "Cedo Prime"],
    mirage: ["Akzani"],
    sevagoth: ["Epitaph", "Epitaph Prime"],
    wisp: ["Fulmin", "Fulmin Prime"],
};

// ExportCustoms uses WeaponSkins even for body skins and helmets. Its icon
// namespace distinguishes weapon cosmetics, including named and Exalted skins.
const NON_FRAME_CUSTOM_ICON_RE = /\/StoreIcons\/(?:Weapons|Companions|Archwing)\//i;
const NON_FRAME_SKIN_NAME_RE = /\b(?:warfans?|talons|claws?|(?:long)?swords?|(?:sword (?:and|&) )?shield|fists?|hammer|heavy blade|nikana|polearms?|tonfa|whip|daggers?|machete|rapiers?|gunblade|sparring|sniper|speargun|ax[ee]s?|staff|glaives?|bows?|rifles?|pistols?|shotguns?|scythe|armou?r) skin$/i;

async function main() {
    const readJson = async <T>(file: string): Promise<T> =>
        JSON.parse((await readFile(resolve(ROOT, file), "utf8")).replace(/\0+$/g, "")) as T;

    const [
        arcanes,
        resources,
        syndicates,
        sentinels,
        warframes,
        customs,
        abilities,
        dict,
        all,
        skins,
        mods,
        wfcdWarframes,
        recipes,
        leanItems,
    ] = await Promise.all([
        readJson<ExportMap<{ distillPointValue?: number }>>(`${DE}/ExportArcanes.json`),
        readJson<ExportMap<DeItem & { primeSellingPrice?: number; helminthSnack?: { type: string; count: number; gain: number } }>>(`${DE}/ExportResources.json`),
        readJson<ExportMap<{ name?: string; initiationSacrifice?: Sacrifice; titles?: Array<{ level: number; name?: string; sacrifice?: Sacrifice }> }>>(`${DE}/ExportSyndicates.json`),
        readJson<ExportMap<DeItem & { defaultWeapon?: string; defaultUpgrades?: CountedItem[] }>>(`${DE}/ExportSentinels.json`),
        readJson<ExportMap<DeItem>>(`${DE}/ExportWarframes.json`),
        readJson<ExportMap<DeItem>>(`${DE}/ExportCustoms.json`),
        readJson<ExportMap<Ability>>(`${DE}/ExportAbilities.json`),
        readJson<ExportMap<string>>(`${DE}/dict.en.json`),
        readJson<WfcdItem[]>(`${WFCD}/All.json`),
        readJson<WfcdItem[]>(`${WFCD}/Skins.json`),
        readJson<WfcdItem[]>(`${WFCD}/Mods.json`),
        readJson<WfcdItem[]>(`${WFCD}/Warframes.json`),
        readJson<ExportMap<{ resultType: string; primeSellingPrice?: number; secretIngredientAction?: string; secretIngredients?: CountedItem[] }>>(`${DE}/ExportRecipes.json`),
        readJson<Array<{ uniqueName: string; ducats?: number }>>("src/data/_generated/warframe-items-all-lean.auto.json"),
    ]);

    const localize = (tag?: string): string | undefined => {
        if (!tag) return undefined;
        const resolved = dict[tag] ?? (!tag.startsWith("/Lotus/") ? tag : undefined);
        return resolved?.trim();
    };

    const allByPath = new Map(all.map((row) => [row.uniqueName, row]));
    const modPaths = new Set(mods.map((row) => row.uniqueName));
    const wfcdWarframesByPath = new Map(wfcdWarframes.map((row) => [row.uniqueName, row]));

    const isWeaponPath = (path: string): boolean => {
        if (getNonPlayableRecordInfo(path)) return false;
        const catalogRec = FULL_CATALOG.recordsById[`items:${path}`];
        if (catalogRec?.categories.some((c) => /^weapon$/i.test(c) || WEAPON_CATEGORY_RE.test(c))) {
            return true;
        }
        const row = allByPath.get(path);
        return Boolean(row && (WEAPON_CATEGORY_RE.test(row.category) || row.type === "Exalted Weapon"));
    };

    const ducatsByItemId: DossierCrossRefIndex["ducatsByItemId"] = {};
    const explicitZeroDucatIds = new Set<string>();
    const ducatId = (path: string) => getCanonicalCatalogId(`items:${stripStorePrefix(path)}`);
    for (const table of [recipes, resources]) {
        for (const [path, { primeSellingPrice }] of Object.entries(table)) {
            if (typeof primeSellingPrice !== "number") continue;
            const id = ducatId(path);
            if (primeSellingPrice > 0) {
                ducatsByItemId[id] = primeSellingPrice;
                explicitZeroDucatIds.delete(id);
            } else if (primeSellingPrice === 0 && ducatsByItemId[id] === undefined) {
                explicitZeroDucatIds.add(id);
            }
        }
    }
    for (const { uniqueName, ducats } of leanItems) {
        if (typeof ducats === "number" && ducats > 0) {
            const id = ducatId(uniqueName);
            if (!explicitZeroDucatIds.has(id)) ducatsByItemId[id] ??= ducats;
        }
    }
    // WFCD sometimes records a Prime component blueprint's Ducats on its
    // crafted component row. Bridge only the exact recipe relationship.
    for (const [outputId, rows] of Object.entries(PRODUCTION_CRAFTING_RECIPES)) {
        const value = ducatsByItemId[outputId];
        if (!value || !outputId.endsWith("Component")) continue;
        for (const recipe of rows) {
            for (const { itemId } of recipe.blueprints) {
                const bpId = getCanonicalCatalogId(itemId);
                if (!explicitZeroDucatIds.has(bpId)) ducatsByItemId[bpId] ??= value;
            }
        }
    }

    const signaturePathsByName: Record<string, string[]> = {};
    const explicitlyMappedWeapons = new Set<string>();
    for (const [owner, weaponNames] of Object.entries(SIGNATURE_WEAPON_NAMES)) {
        for (const name of weaponNames) {
            const paths = (FULL_CATALOG.nameIndex[normalizeName(name)] ?? []).flatMap((id) => {
                const row = FULL_CATALOG.recordsById[id];
                return row.source === "items" && row.isDisplayable && !row.displayAliasOf && isWeaponPath(row.path)
                    ? [row.path] : [];
            });
            if (paths.length !== 1) throw new Error(`Cannot resolve signature weapon ${name} for ${owner}`);
            append(signaturePathsByName, owner, paths[0]!);
            explicitlyMappedWeapons.add(paths[0]!);
        }
    }

    const arcaneVosforByPath: DossierCrossRefIndex["arcaneVosforByPath"] = {};
    for (const [path, { distillPointValue }] of Object.entries(arcanes)) {
        if (typeof distillPointValue === "number" && distillPointValue > 0) {
            arcaneVosforByPath[path] = distillPointValue;
        }
    }

    const helminthSnacksByPath: DossierCrossRefIndex["helminthSnacksByPath"] = {};
    for (const [path, { helminthSnack }] of Object.entries(resources)) {
        if (!helminthSnack) continue;
        const { type, count, gain } = helminthSnack;
        const rawSecretion = localize(resources[type]?.name);
        if (!rawSecretion) throw new Error(`Missing Helminth snack translation: ${type}`);
        const secretion = rawSecretion === rawSecretion.toUpperCase()
            ? rawSecretion.toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase())
            : rawSecretion;
        helminthSnacksByPath[path] = { secretion, count, gain };
    }

    const syndicateSacrificesByItemPath: DossierCrossRefIndex["syndicateSacrificesByItemPath"] = {};
    for (const definition of Object.values(syndicates)) {
        const syndicate = localize(definition.name);
        if (!syndicate) continue;
        const addSacrifice = (sacrifice: Sacrifice | undefined, rank: number, rankTitle: string) => {
            for (const { ItemType, ItemCount } of sacrifice?.items ?? []) {
                append(syndicateSacrificesByItemPath, stripStorePrefix(ItemType), {
                    syndicate,
                    rank,
                    rankTitle,
                    count: ItemCount,
                    credits: sacrifice?.credits ?? 0,
                });
            }
        };
        addSacrifice(definition.initiationSacrifice, 0, "Initiation");
        for (const title of definition.titles ?? []) {
            if (!title.sacrifice?.items?.length) continue;
            const rankTitle = localize(title.name);
            if (!rankTitle) throw new Error(`Missing rank title: ${syndicate} ${title.level}`);
            addSacrifice(title.sacrifice, title.level, rankTitle);
        }
    }
    for (const rows of Object.values(syndicateSacrificesByItemPath)) {
        rows.sort((a, b) => a.syndicate.localeCompare(b.syndicate) || a.rank - b.rank);
    }

    const companionLinksByPath: DossierCrossRefIndex["companionLinksByPath"] = {};
    for (const [path, companion] of Object.entries(sentinels)) {
        const defaultWeaponPath = companion.defaultWeapon ? stripStorePrefix(companion.defaultWeapon) : undefined;
        const exaltedWeaponPaths = uniqueSorted((companion.exalted ?? []).map(stripStorePrefix));
        const preceptModPaths = uniqueSorted(
            (companion.defaultUpgrades ?? [])
                .map((upgrade) => stripStorePrefix(upgrade.ItemType))
                .filter((modPath) => !getNonPlayableRecordInfo(modPath) && (modPaths.has(modPath) || Boolean(FULL_CATALOG.recordsById[`mods:${modPath}`]))),
        );
        const name = localize(companion.name);
        const signatureWeaponPaths = name ? signaturePathsByName[normalizeName(name)] : undefined;
        const links = {
            ...(defaultWeaponPath ? { defaultWeaponPath } : {}),
            ...(exaltedWeaponPaths.length ? { exaltedWeaponPaths } : {}),
            ...(preceptModPaths.length ? { preceptModPaths } : {}),
            ...(signatureWeaponPaths?.length ? { signatureWeaponPaths } : {}),
        };
        if (Object.keys(links).length > 0) {
            companionLinksByPath[path] = links;
            // The suit definitions carry the default weapon; the catalog exposes
            // the corresponding model (head) as the playable Hound record.
            const hound = path.match(/^(.*\/ZanukaPets)\/ZanukaPet([ABC])PowerSuit$/);
            if (hound) companionLinksByPath[`${hound[1]}/ZanukaPetParts/ZanukaPetPartHead${hound[2]}`] = links;
        }
    }

    const exportedAbilitiesByPath = new Map(
        Object.entries(abilities).map(([path, ability]) => [normalizeName(stripStorePrefix(path)), ability]),
    );
    const exportedAbilitiesByName: Record<string, Ability[]> = {};
    for (const ability of Object.values(abilities)) {
        const name = localize(ability.name);
        if (name) append(exportedAbilitiesByName, normalizeName(name), ability);
    }

    function resolveSubsumedAbility(framePath: string, abilityPath: string): SubsumedAbility | undefined {
        const normalizedTarget = normalizeName(stripStorePrefix(abilityPath));
        const candidates = [
            ...(warframes[framePath]?.abilities ?? []),
            ...(wfcdWarframesByPath.get(framePath)?.abilities ?? []),
        ];
        const standalone = exportedAbilitiesByPath.get(normalizedTarget);
        const standaloneName = localize(standalone?.name);
        const ability =
            candidates.find((c) => c.uniqueName && normalizeName(stripStorePrefix(c.uniqueName)) === normalizedTarget) ??
            (standaloneName
                ? candidates.find((c) => normalizeName(localize(c.name) ?? "") === normalizeName(standaloneName))
                : undefined);
        const name = localize(ability?.name);
        if (!name) return undefined;
        const sameName = exportedAbilitiesByName[normalizeName(name)];
        const description =
            localize(standalone?.description) ??
            localize(ability?.description) ??
            (sameName?.length === 1 ? localize(sameName[0]!.description) : undefined);
        return description ? { name, description } : { name };
    }

    const suitEntries = Object.entries(warframes).filter(([, row]) => row.productCategory === "Suits");
    const baseByFamily = new Map<string, string>();
    for (const [path, row] of suitEntries) {
        const name = localize(row.name);
        if (name && !/\s+(?:Prime|Umbra)$/i.test(name) && !row.excludeFromCodex) {
            const folder = path.split("/")[3];
            if (folder) baseByFamily.set(folder, path);
        }
    }

    const subsumesByBase: Record<string, SubsumedAbility[]> = {};
    for (const [path, recipe] of Object.entries(recipes)) {
        if (!path.startsWith("/Lotus/Types/Recipes/AbilityOverrides/") || recipe.secretIngredientAction !== "SIA_WARFRAME_ABILITY") {
            continue;
        }
        const sourceFrame = recipe.secretIngredients?.find((part) => warframes[part.ItemType]?.productCategory === "Suits")?.ItemType;
        if (!sourceFrame) continue;
        const source = warframes[sourceFrame]!;
        const ability =
            resolveSubsumedAbility(sourceFrame, recipe.resultType) ??
            source.exalted?.map((form) => resolveSubsumedAbility(form, recipe.resultType)).find(Boolean);
        if (!ability) throw new Error(`Cannot resolve subsumed ability: ${path} -> ${recipe.resultType}`);
        if (source.abilities?.some((candidate) => candidate.uniqueName === recipe.resultType)) {
            (subsumesByBase[sourceFrame] ??= []).unshift(ability);
        } else {
            append(subsumesByBase, sourceFrame, ability);
        }
    }

    const skinByPath = new Map(skins.map((row) => [row.uniqueName, row]));
    const skinsByFolder: Record<string, Array<{ path: string; name: string }>> = {};
    for (const path of new Set([...Object.keys(customs), ...skinByPath.keys()])) {
        const folder = path.match(/^\/Lotus\/Upgrades\/Skins\/([^/]+)\//)?.[1];
        if (!folder || getNonPlayableRecordInfo(path)) continue;
        const official = customs[path];
        const wfcd = skinByPath.get(path);
        const catalogRec = FULL_CATALOG.recordsById[`items:${path}`];
        if ((official?.excludeFromCodex ?? wfcd?.excludeFromCodex) || (!wfcd && !catalogRec?.isDisplayable)) continue;
        const name = localize(official?.name) ?? wfcd?.name ?? catalogRec?.displayName;
        if (
            !name ||
            !/\b(?:helmet|skin)$/i.test(name) ||
            NON_FRAME_CUSTOM_ICON_RE.test(official?.icon ?? "") ||
            NON_FRAME_SKIN_NAME_RE.test(name)
        ) {
            continue;
        }
        append(skinsByFolder, folder, { path, name });
    }

    const frameNames = new Set<string>();
    for (const [, row] of suitEntries) {
        const name = localize(row.name);
        if (name) frameNames.add(normalizeName(name));
    }
    const signatureTerms =
        "weapons?|rifles?|shotguns?|snipers?|sidearms?|pistols?|crossbows?|bows?|archguns?|tridents?|swords?|blades?|spears?|axes?|hammers?|knives|daggers?|throwing knives|scythes?|staff|greataxes?|greatswords?|warfans?|glaives?|armaments?";
    const namePattern = [...frameNames]
        .sort((a, b) => b.length - a.length)
        .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("|");
    const signatureRegex = new RegExp(
        `(?<![\\w-])(${namePattern})(?:'s|(?<=s)') signature (?:[\\w-]+ ){0,2}(?:${signatureTerms})\\b|\\bsignature (?:${signatureTerms}) of (?:the warframe )?(${namePattern})(?![\\w-])|\\bwielded by (?:the warframe )?(${namePattern})(?![\\w-])`,
        "g",
    );
    for (const item of all) {
        if (!item.description || !WEAPON_CATEGORY_RE.test(item.category) || !isWeaponPath(item.uniqueName) || explicitlyMappedWeapons.has(item.uniqueName)) continue;
        const found = new Set<string>();
        for (const match of normalizeName(item.description).matchAll(signatureRegex)) {
            const name = match[1] ?? match[2] ?? match[3];
            if (name) found.add(name);
        }
        for (const name of found) append(signaturePathsByName, name, item.uniqueName);
    }

    const warframeLinksByPath: DossierCrossRefIndex["warframeLinksByPath"] = {};
    const framePaths = new Set([...suitEntries.map(([path]) => path), ...wfcdWarframes.map((row) => row.uniqueName)]);
    for (const path of framePaths) {
        const row = warframes[path];
        const wfcd = wfcdWarframesByPath.get(path);
        if (row?.excludeFromCodex || wfcd?.excludeFromCodex || getNonPlayableRecordInfo(path)) continue;
        const family = path.split("/")[3] ?? "";
        const basePath = baseByFamily.get(family) ?? path;
        const name = localize(row?.name) ?? wfcd?.name;
        if (!name) continue;
        const strippedBase = name.replace(/\s+(?:Prime|Umbra)$/i, "");
        const familyName = normalizeName(strippedBase);

        const skinFolders = new Set<string>([family]);
        for (const extraPath of [...(row?.additionalItems ?? []), ...(warframes[basePath]?.additionalItems ?? [])]) {
            const candidateFolder = extraPath.match(/^\/Lotus\/Upgrades\/Skins\/([^/]+)\//)?.[1];
            if (!candidateFolder || candidateFolder === family) continue;
            const folderSkins = skinsByFolder[candidateFolder] ?? [];
            if (folderSkins.some((entry) => normalizeName(entry.name).includes(familyName))) {
                skinFolders.add(candidateFolder);
            }
        }
        const isPrime = /\sPrime$/i.test(name);
        const helmetAndSkinPaths = uniqueSorted(
            [...skinFolders].flatMap((folder) => (skinsByFolder[folder] ?? [])
                .filter((entry) => isPrime || (!/PrimeHelmet/i.test(entry.path) && !/\bPrime\b.*\bHelmet$/i.test(entry.name)))
                .map((entry) => entry.path)),
        );
        const exaltedWeaponPaths = uniqueSorted([...(row?.exalted ?? []), ...(wfcd?.exalted ?? [])].filter(isWeaponPath));
        const signatureWeaponPaths = uniqueSorted([
            ...(signaturePathsByName[familyName] ?? []),
            ...(signaturePathsByName[normalizeName(name)] ?? []),
        ]);
        const [subsumedAbility, ...alternateSubsumedAbilities] = subsumesByBase[basePath] ?? [];
        warframeLinksByPath[path] = {
            ...(exaltedWeaponPaths.length ? { exaltedWeaponPaths } : {}),
            ...(helmetAndSkinPaths.length ? { helmetAndSkinPaths } : {}),
            ...(subsumedAbility ? { subsumedAbility } : {}),
            ...(alternateSubsumedAbilities.length ? { alternateSubsumedAbilities } : {}),
            ...(signatureWeaponPaths.length ? { signatureWeaponPaths } : {}),
        };
    }

    const modSetBonusesByPath: NonNullable<DossierCrossRefIndex["modSetBonusesByPath"]> = {};
    for (const mod of mods) {
        if (mod.type === "Mod Set Mod" && Array.isArray(mod.stats) && mod.stats.length > 0) {
            modSetBonusesByPath[mod.uniqueName] = mod.stats;
        }
    }

    const payload: DossierCrossRefIndex = {
        ducatsByItemId: sortedRecord(ducatsByItemId),
        arcaneVosforByPath: sortedRecord(arcaneVosforByPath),
        helminthSnacksByPath: sortedRecord(helminthSnacksByPath),
        syndicateSacrificesByItemPath: sortedRecord(syndicateSacrificesByItemPath),
        companionLinksByPath: sortedRecord(companionLinksByPath),
        warframeLinksByPath: sortedRecord(warframeLinksByPath),
        modSetBonusesByPath: sortedRecord(modSetBonusesByPath),
    };
    const json = JSON.stringify(payload) + "\n";
    const bytes = Buffer.byteLength(json);
    if (bytes >= 300_000) throw new Error(`Dossier cross-reference index exceeds 300 KB (${bytes} bytes)`);
    await writeFile(resolve(ROOT, OUTPUT), json);
    console.log(
        `Wrote ${OUTPUT} (${bytes} bytes; ${Object.entries(payload)
            .map(([key, rows]) => `${Object.keys(rows ?? {}).length} ${key}`)
            .join(", ")}).`,
    );
}

void main();
