import { createHash } from "node:crypto";
import { sha256SourceText } from "./sourceTextHash";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getNonPlayableRecordInfo } from "../../src/domain/catalog/unreleasedCatalogRecords";
import type { ProviderEvidenceRecord } from "./acquisitionReauditSchema";
import { parseLuaModuleData, type DeOfficialDropRowObservation, type OnlineAcquisitionCorpus, type WikiLuaModuleObservation, type WikiPageObservation } from "./onlineAcquisitionCorpus";
import { quotePassBOfficialRow } from "./passBRetiredAndExcerpts";

export interface PassBReleaseIdentity {
    canonicalId: string;
    gamePath: string;
    displayName: string;
    variant?: string;
    aliases?: readonly string[];
}

interface TextFile {
    name: string;
    text: string;
}

interface PinnedRevision {
    sourceCommitSha: string;
    syncedAt: string;
}

interface PinnedFile extends PinnedRevision {
    text: string;
}

interface PinnedOfficialRecipes {
    sourceUrl: string;
    retrievedAtUtc: string;
    sha256: string;
    recipeCount: number;
    text: string;
}

export interface PassBReleaseSources {
    /** Use the whole canonical inventory so a title-only crosswalk cannot select among siblings. */
    identities: readonly PassBReleaseIdentity[];
    publicExport?: PinnedRevision & { files: readonly TextFile[] };
    officialRecipes?: PinnedOfficialRecipes;
    warframeItems?: PinnedFile;
    patchlogs?: PinnedFile;
    wikiModules?: readonly WikiLuaModuleObservation[];
    getWikiPage?: (title: string) => WikiPageObservation | null;
    getFandomPage?: (title: string) => WikiPageObservation | null;
    /** Exact game-data identities; never sufficient on their own to prove a public unlock. */
    challengeRows?: Readonly<Record<string, Row>>;
    officialDrops?: Pick<OnlineAcquisitionCorpus, "findDeDropRowsByItem" | "getDeManifest">
        & Partial<Pick<OnlineAcquisitionCorpus, "getDeDropRows">>;
    /** Reviewed vendor-to-item identity crosswalk, not a source of price or release claims. */
    vendorOfferIds?: Readonly<Record<string, string>>;
}

export type PassBReleaseMatch =
    | {
        kind: "released";
        source: string;
        record: ProviderEvidenceRecord;
        alias?: string;
        /** The agent represents this existing scan, not a second independently collectible scan. */
        scanAvatarPath?: string;
        retirement?: { distributionAnchor: string; retiredUpdate: string };
    }
    | {
        kind: "unreleased_unverified" | "internal_engine_record";
        source: string;
        record: ProviderEvidenceRecord;
        reason: string;
        alias?: string;
    }
    | { kind: "unverified"; reason: string };

export interface PassBReleaseCorroboration {
    /** Require an affirmative distribution or unlock, not identity or construction metadata. */
    find(identity: PassBReleaseIdentity, options?: { requireDistribution?: boolean }): PassBReleaseMatch;
}

const EXPORT_FILES = [
    "dict.en.json", "ExportAnimals.json", "ExportArcanes.json", "ExportBoosters.json",
    "ExportBoosterPacks.json", "ExportCodex.json", "ExportCustoms.json", "ExportDrones.json",
    "ExportEnemies.json", "ExportFlavour.json", "ExportGear.json", "ExportKeys.json", "ExportRailjackWeapons.json",
    "ExportRecipes.json", "ExportRegions.json", "ExportResources.json", "ExportSentinels.json",
    "ExportSyndicates.json", "ExportUpgrades.json", "ExportVirtuals.json", "ExportWarframes.json", "ExportWeapons.json",
];
const WIKI_MODULES = [
    "Baro/data", "Blueprints/data", "Codex/data", "Glyphs/data", "Honorias/data", "Mods/data", "Resources/data", "Vendors/data", "Warframes/data",
    ...[
        "anarchs", "corpus", "fornaxdrowners", "grineer", "infestation", "narmer", "orokin", "scaldra",
        "sentient", "stalker", "sumpdazannah", "techrot", "themurmur", "unaffiliated",
    ].map((group) => `Enemies/data/${group}`),
    ...[
        "animationset", "archwingskin", "armor", "atomicyclelivery", "auxiliary", "emblem", "emotionmodule",
        "ephemera", "face", "facialaccessory", "genemaskingkit", "holster", "kahlarmor", "kaithe", "kavatarmor",
        "kdriveskin", "kubrowarmor", "kubrowcollar", "landingcraftlivery", "lotusskin", "moaskin", "necramechskin",
        "parazonskin", "pattern", "railjackskin", "scrawl", "sentinelarmor", "sentinelskin", "signa", "sugatra",
        "sumdali", "syandana", "texture", "transferencesuit", "visageink", "warframehelmet", "warframeskin", "weaponskin",
    ].map((group) => `Cosmetics/data/${group}`),
    ...["archwing", "companion", "melee", "misc", "primary", "railjack", "secondary"].map((group) => `Weapons/data/${group}`),
];
const GENERIC_NAMES = /^(?:mods?|warframes?|weapons?|companions?|arcanes?|relics?|main page|acquisition|drop tables?|blueprint|component|item|pistol|thrown|unique|archgun)$/i;
const NO_PUBLIC_RELEASE = /\b(?:unused|unreleased|unimplemented|unobtainable|(?:not (?:currently |yet )?|no longer |never )(?:available|obtainable|released)|upcoming|future|prematurely|mistakenly|unintended|temporarily unavailable|preview only)\b/i;
const DISALLOWED_CITATION = /#(?:stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)\b|\/(?:w|wiki)\/(?:Mods?|Warframes?|Weapons?|Companions?|Arcanes?|Relics?|Main_Page|Acquisition|Drop_Tables?)(?:[?#].*)?$|^(?:Mod#Acquisition|Mods#|Warframe#|Warframes#|Main_Page|Weapon#|Companion#)/i;
const RELEASE_VERB = /\b(?:acquired|awarded|bought|earned|granted|introduced|obtainable|obtained|purchased|released|rewarded|sold|unlocked|available (?:from|for|in|as))\b/i;
const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/;
const SHA256 = /^[a-f0-9]{64}$/i;
const SHIP_DECORATIONS = "/Lotus/Types/Items/ShipDecos/";
const TATTERS_UPDATE = "Update 44.1.0: Iceblade of Narin: The Icebind";
const HEX_DATE_PATH = /^\/Lotus\/Types\/Items\/MiscItems\/CapturaDates\/Hex\/PhotoboothTileDate(Amir|Aoi|Arthur|Eleanor|Lettie|Quincy)[A-Z]\w*$/;
const HEX_DATE_LOCATOR = "Update 45: Tau#The Hex Captura Scene Dates";
const TENNOBAUM_TOYS: Readonly<Record<string, string>> = {
    TAExArmyManWinterTennoBaumToyDeco: "Centurion Commando Toy",
    TAExPlushAstronautRayTennoBaumToyDeco: "Astro Fella Toy",
};
const TENNOBAUM_WRAP_UP: Citation = {
    provider: "de_official", section: "Tennobaum 2024 Wrap-Up",
    url: "https://www.warframe.com/en/news/tennobaum-2024-wrap-up",
    permanentUrl: "https://www.warframe.com/en/news/tennobaum-2024-wrap-up",
    revision: "sha256:89d60a92ba715837370b598817b926a783048eee9e515c02501efe0e4cb735a5",
    digest: () => "89d60a92ba715837370b598817b926a783048eee9e515c02501efe0e4cb735a5",
    retrievedAtUtc: "2026-12-25T21:46:13.819Z", upstreamLineage: { originFamily: "de_official_primary" },
};
const PRIDE_2026: Citation = {
    provider: "de_official", section: "Pride In-Game",
    url: "https://www.warframe.com/en/news/pride-2026", permanentUrl: "https://www.warframe.com/en/news/pride-2026",
    revision: "sha256:308c722f4188996d56a9eb9c69b9107921776c5a65c123deb9d49f08744a48f4",
    digest: () => "308c722f4188996d56a9eb9c69b9107921776c5a65c123deb9d49f08744a48f4",
    retrievedAtUtc: "2026-12-25T21:53:53.666Z", upstreamLineage: { originFamily: "de_official_primary" },
};
const ZEPHYR_UI_BASES: Readonly<Record<string, string>> = {
    "/Lotus/Interface/Graphics/CustomUI/Backgrounds/ZephyrDeluxeBackground": "/EE/Types/Engine/UIBackground",
    "/Lotus/Interface/Graphics/CustomUI/Sounds/ZephyrDeluxeSounds": "/EE/Types/Engine/UISounds",
    "/Lotus/Interface/Graphics/CustomUI/ZephyrDeluxeStyle": "/Lotus/Types/Game/UIStyle",
};
const PRELOADED_LUNAR_ASSETS: Readonly<Record<string, [type: string, image: string]>> = {
    "/Lotus/Types/Items/Emotes/LNY2027RamEmote": ["Emotes", "YearOfTheRamEmote.png"],
    "/Lotus/Types/StoreItems/AvatarImages/LNY2027RamGlyph": ["Glyph", "LNY2027RamGlyph.png"],
    "/Lotus/Upgrades/Skins/Clan/CNY2027RamEmblem": ["Skin", "Cny2027RamEmblem.png"],
    "/Lotus/Upgrades/Skins/Sigils/WeGameNewYearRamSigil": ["Sigil", "Cny2027RamSigil.png"],
};
const QUEST_UNLOCK_RECIPES: Readonly<Record<string, [quest: string, output: string]>> = {
    "/Lotus/Types/Keys/LimboQuestKeyBlueprint": ["The Limbo Theorem", "/Lotus/Types/Keys/LimboQuest/LimboQuestKeyChain"],
    "/Lotus/Types/Keys/MirageQuestKeyBlueprint": ["Hidden Messages", "/Lotus/Types/Keys/MirageQuest/MirageQuestKeyChain"],
    "/Lotus/Types/Keys/PatientZeroKeyBlueprint": ["Patient Zero", "/Lotus/Types/Keys/InfestedAladVQuest/InfestedAladVQuestKeyChain"],
    "/Lotus/Types/Keys/GolemQuestKeyBlueprint": ["The Jordas Precept", "/Lotus/Types/Keys/GolemQuest/GolemQuestKeyChainItem"],
};
const DISTILLING_PRIME_RECIPE = "/Lotus/Types/Recipes/Drones/AdvancedUcResourceDroneBlueprint";
const HISTORIC_FISHING_RECIPES: Readonly<Record<string, { itemTitle: string; update22: RegExp; trivia: RegExp }>> = {
    "/Lotus/Types/Items/Fish/Eidolon/Boosters/AnglerVisionBlueprint": {
        itemTitle: "Luminous Dye",
        update22: /Bait Blueprints <b>AND Luminous Dye Blueprints<\/b> are now reusable!/,
        trivia: /^\*Prior to \{\{ver\|24\.6\}\}, the Luminous Dye can be crafted using a reusable blueprint bought from Fisher Hai-Luk at the cost of \{\{sc\|500\}\}\. Crafting the Luminous Dye will give 10 charges of the item for use\. Players who obtained the blueprint prior to its removal will still be able to craft with it:$/,
    },
    "/Lotus/Types/Items/Fish/Eidolon/Boosters/SoftTouchBlueprint": {
        itemTitle: "Pharoma",
        update22: /^\*The Pharoma Blueprint is now reusable!$/,
        trivia: /^Prior to \{\{ver\|24\.6\}\}, Pharoma was purchasable as a reusable blueprint for \{\{sc\|7,500\}\} with the following requirements to build:$/,
    },
};
const RETIRED_RAILJACK_RESOURCES: Readonly<Record<string, [label: string, introduced: string]>> = {
    "/Lotus/Types/Items/RailjackMiscItems/BracoidRailjackItem": ["Bracoid", "27"],
    "/Lotus/Types/Items/RailjackMiscItems/CopernicsRailjackItem": ["Copernics", "26.1"],
    "/Lotus/Types/Items/RailjackMiscItems/FresnelsRailjackItem": ["Fresnels", "27"],
    "/Lotus/Types/Items/RailjackMiscItems/KesslersRailjackItem": ["Kesslers", "27"],
    "/Lotus/Types/Items/RailjackMiscItems/PustrelsRailjackItem": ["Pustrels", "26.1"],
    "/Lotus/Types/Items/RailjackMiscItems/TrachonsRailjackItem": ["Trachons", "27"],
};

type Row = Readonly<Record<string, unknown>>;
type Citation = Pick<ProviderEvidenceRecord, "provider" | "url" | "permanentUrl" | "revision" | "retrievedAtUtc" | "section" | "upstreamLineage"> & {
    digest: () => string;
};
interface ExportRow {
    path: string;
    row: Row;
    label: string;
    citation: Citation;
    text: string;
    group?: string;
}
interface WikiRow {
    citation: Citation;
    row: Row;
    key: string;
    excerpt: string;
    limitations?: string[];
}

function object(value: unknown): Row | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}

function string(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function nameKey(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLowerCase();
}

const escapeRegExp = (literal: string) => literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function lookupKey(value: string): string {
    // Only use this looser key to detect ambiguity, never to accept a match.
    return nameKey(value).replace(/[’‘]/g, "'");
}

function addToIndex<K, V>(index: Map<K, V[]>, key: K, value: V) {
    const list = index.get(key);
    if (list) list.push(value);
    else index.set(key, [value]);
}

function positiveInteger(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function validRevision(source: PinnedRevision): boolean {
    return /^[0-9a-f]{40}$/i.test(source.sourceCommitSha) && UTC_TIMESTAMP.test(source.syncedAt);
}

function digestText(text: string): () => string {
    let cached: string | undefined;
    return () => cached ??= sha256SourceText(text);
}

function manifestCitation(source: PinnedRevision, file: TextFile, kind: "public_export" | "corroborating"): Citation {
    const { sourceCommitSha: commit, syncedAt } = source;
    const isExport = kind === "public_export";
    const url = isExport
        ? `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${commit}/${file.name}`
        : `https://raw.githubusercontent.com/WFCD/warframe-items/${commit}/data/json/${file.name}`;
    return {
        provider: kind, url, permanentUrl: url, revision: `commit:${commit}`, retrievedAtUtc: syncedAt,
        section: file.name, digest: digestText(file.text),
        upstreamLineage: { originFamily: isExport ? "de_public_export_primary" : "wfcd_warframe_items" },
    };
}

function wikiCitation(page: Pick<WikiPageObservation, "url" | "permanentUrl" | "revid" | "retrievedAtUtc" | "sha256">, section: string): Citation | null {
    const { url, permanentUrl, revid, retrievedAtUtc, sha256 } = page;
    const fandom = url.startsWith("https://warframe.fandom.com/wiki/");
    const base = fandom ? "https://warframe.fandom.com/wiki/" : "https://wiki.warframe.com/";
    if (!positiveInteger(revid) || !sha256 || !SHA256.test(sha256) || !UTC_TIMESTAMP.test(retrievedAtUtc)
        || !url.startsWith(base) || !permanentUrl?.startsWith(base)
        || new URL(permanentUrl).searchParams.get("oldid") !== String(revid)) return null;
    return { provider: fandom ? "fandom_wiki" : "warframe_wiki", url, permanentUrl, revision: `revid:${revid}`, retrievedAtUtc, section,
        digest: () => sha256, upstreamLineage: fandom
            ? { originFamily: "fandom_pre_2025_shared_wiki_lineage", sharedLineageAcknowledged: true }
            : { originFamily: "wiki_community" } };
}

function recordFor(
    identity: PassBReleaseIdentity, source: string, citation: Citation, locator: string, name: string,
    excerpt: string, limitations: string[] = [], role: "supports_release" | "supports_identity_only" = "supports_release",
): ProviderEvidenceRecord | null {
    if (GENERIC_NAMES.test(name) || [locator, citation.url, citation.permanentUrl].some((value) => DISALLOWED_CITATION.test(value))
        || /^(?:stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)$/i.test(citation.section.trim())) return null;
    const expected = nameKey(identity.displayName);
    const matched = nameKey(name);
    if ((nameKey(identity.variant ?? "") === "primed" || expected.startsWith("primed ")) && matched !== expected) return null;
    if (expected.endsWith(" claws") && (!matched.includes("claws") || !nameKey(excerpt).includes("claws"))) return null;
    if (!nameKey(excerpt).includes(matched) || (matched !== expected && matched.length < 3)) return null;
    const { digest, ...metadata } = citation;
    return {
        ...metadata, finalUrl: citation.url, contentSha256: digest(), locator, matchedEntityName: name, excerpt,
        evidenceId: `check:pass-b-release:${source}:${identity.canonicalId}`, exactEntityMatched: true,
        evidenceRole: role, queryTerms: [identity.gamePath, name], limitations,
    };
}

function exactName(identity: PassBReleaseIdentity, label: string): boolean {
    const key = nameKey(label);
    return Boolean(key) && !GENERIC_NAMES.test(key)
        && (key === nameKey(identity.displayName) || identity.aliases?.some((alias) => nameKey(alias) === key) === true);
}

function release(
    identity: PassBReleaseIdentity, source: string, citation: Citation, locator: string, label: string,
    excerpt: string, options?: { alias?: string; scanAvatarPath?: string; limitations?: string[] },
): PassBReleaseMatch | null {
    if (!exactName(identity, label) && options?.alias !== label) return null;
    const record = recordFor(identity, source, citation, locator, label, excerpt, options?.limitations);
    if (!record) return null;
    return { kind: "released", source, record, ...(options?.alias && { alias: options.alias }),
        ...(options?.scanAvatarPath && { scanAvatarPath: options.scanAvatarPath }) };
}

function fields(key: string, row: Row, names: readonly string[]): string {
    const values: Record<string, unknown> = {};
    for (const name of names) if (Object.hasOwn(row, name)) values[name] = row[name];
    return `${JSON.stringify(key)}: ${JSON.stringify(values, null, 2)}`;
}

const EXPORT_ITEM_FIELDS = ["name", "type", "codexSecret", "excludeFromCodex", "excludeFromMarket", "alwaysAvailable", "platinumCost", "creditsCost", "introducedAt"];
const EXPORT_RECIPE_FIELDS = [...EXPORT_ITEM_FIELDS, "resultType", "num", "buildPrice", "buildTime", "ingredients"];

function quoteExport(entry: ExportRow, names: readonly string[]): string {
    return `${entry.label ? `${entry.label}\n` : ""}${fields(entry.path, entry.row, names)}`;
}

function exportLocator(entry: ExportRow): string {
    return `${entry.citation.section}#${entry.group ? `${entry.group}:` : ""}${entry.path}`;
}

function rawExportRow(entry: ExportRow): string | null {
    const key = JSON.stringify(entry.path);
    const { text } = entry;
    const tokens = /"(?:\\[\s\S]|[^"\\])*"|[{}]/g;
    const value = /\s*:\s*\{/y;
    for (let index = text.indexOf(key); index !== -1; index = text.indexOf(key, index + key.length)) {
        value.lastIndex = index + key.length;
        if (!value.test(text)) continue;
        tokens.lastIndex = value.lastIndex;
        let depth = 1;
        for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
            if (token[0] === "{") depth++;
            else if (token[0] === "}" && --depth === 0) return text.slice(index, tokens.lastIndex);
        }
    }
    return null;
}

function nonsecret(row: Row): boolean {
    return row.secret !== true && row.codexSecret !== true && row.hidden !== true;
}

function isPublished(row: Row, syncedAt: string): boolean {
    return row.introducedAt === undefined || (positiveInteger(row.introducedAt) && row.introducedAt * 1000 <= Date.parse(syncedAt));
}

function marketEntry(entry: ExportRow): boolean {
    const { row, citation } = entry;
    return nonsecret(row) && isPublished(row, citation.retrievedAtUtc) && row.excludeFromMarket !== true
        && (positiveInteger(row.creditsCost) || positiveInteger(row.platinumCost));
}

function publicScan(entry: ExportRow | undefined, countField: string): entry is ExportRow {
    return Boolean(entry && nonsecret(entry.row) && entry.row.excludeFromCodex !== true
        && positiveInteger(entry.row[countField]));
}

function localized(value: unknown, dict: Row): string {
    if (typeof value !== "string") return "";
    // The English dictionary includes inline UI icon tokens before Archwing item labels.
    const label = (string(dict[value]) || value).replace(/^<(?:ARCHWING|ARCHGUN|ARCHMELEE)>\s*/i, "").trim();
    return label.startsWith("/") || GENERIC_NAMES.test(label) ? "" : label;
}

interface ExportIndex {
    dictionary: Row;
    named: Map<string, ExportRow>;
    namePaths: Map<string, Set<string>>;
    recipes: Map<string, ExportRow>;
    virtuals: Map<string, ExportRow>;
    publicWeaponChildren: Map<string, ExportRow>;
    animationUnlocks: Map<string, ExportRow[]>;
    agents: Map<string, ExportRow>;
    avatars: Map<string, ExportRow>;
    codex: Map<string, ExportRow>;
    distributions: Map<string, Array<{ entry: ExportRow; evidence: string }>>;
    dictionaryUrl?: string;
}

function indexExport(source: PassBReleaseSources["publicExport"]): ExportIndex {
    const index: ExportIndex = { dictionary: {}, named: new Map(), namePaths: new Map(), recipes: new Map(), virtuals: new Map(),
        publicWeaponChildren: new Map(), animationUnlocks: new Map(), agents: new Map(), avatars: new Map(), codex: new Map(), distributions: new Map() };
    if (!source || !validRevision(source)) return index;
    const dictionary = source.files.find(({ name }) => name === "dict.en.json");
    const dict = index.dictionary = dictionary ? JSON.parse(dictionary.text) as Row : {};
    if (dictionary) index.dictionaryUrl = manifestCitation(source, dictionary, "public_export").url;
    for (const file of source.files) {
        if (file === dictionary) continue;
        const citation = manifestCitation(source, file, "public_export");
        const doc = JSON.parse(file.text) as Row;
        const entry = (path: string, row: Row, group?: string): ExportRow => ({
            path, row, citation, text: file.text, label: localized(row.name, dict), group,
        });
        if (file.name === "ExportCodex.json" || file.name === "ExportEnemies.json") {
            for (const [group, records] of Object.entries(doc)) {
                const target = file.name === "ExportCodex.json" ? index.codex : group === "agents" ? index.agents
                    : group === "avatars" ? index.avatars : null;
                if (!target) continue;
                for (const [path, raw] of Object.entries(object(records) ?? {})) {
                    const row = object(raw);
                    if (row) target.set(path, entry(path, row, group));
                }
            }
            continue;
        }
        for (const [path, raw] of Object.entries(doc)) {
            const row = object(raw);
            if (!row) continue;
            const item = entry(path, row);
            if (file.name === "ExportSyndicates.json" && item.label && nonsecret(row) && isPublished(row, citation.retrievedAtUtc)) {
                if (Array.isArray(row.favours)) {
                    for (const rawOffer of row.favours) {
                        const offer = object(rawOffer);
                        const reward = string(offer?.storeItem);
                        if (offer && reward.startsWith("/Lotus/") && nonsecret(offer)) {
                            addToIndex(index.distributions, reward, { entry: item, evidence: `favours: ${JSON.stringify(offer)}` });
                        }
                    }
                }
                if (string(row.initiationReward).startsWith("/Lotus/")) {
                    addToIndex(index.distributions, string(row.initiationReward), { entry: item, evidence: fields(path, row, ["initiationReward"]) });
                }
            }
            if (file.name === "ExportRegions.json" && item.label && nonsecret(row) && row.nodeType === 7) {
                const rewards = object(row.missionReward);
                if (Array.isArray(rewards?.items)) for (const path of rewards.items) {
                    if (typeof path === "string") addToIndex(index.distributions, path,
                        { entry: item, evidence: `missionReward.items: ${JSON.stringify(path)}` });
                }
            }
            if (!path.startsWith("/Lotus/")) continue;
            if (file.name === "ExportRecipes.json") index.recipes.set(path, item);
            else if (file.name === "ExportVirtuals.json") index.virtuals.set(path, item);
            else if (item.label) {
                index.named.set(path, item);
                if (file.name === "ExportCustoms.json" && row.alwaysAvailable === true && nonsecret(row) && isPublished(row, citation.retrievedAtUtc)
                    && /^\/Lotus\/Upgrades\/Skins\/[^/]+\/[^/]+(?:Agile|Noble)Anims$/.test(path)
                    && typeof row.requirement === "string" && row.requirement.startsWith(path.slice(0, path.lastIndexOf("/") + 1))) {
                    addToIndex(index.animationUnlocks, row.requirement, item);
                }
                if (file.name === "ExportWeapons.json") {
                    const parentPath = string(row.parentName);
                    if (parentPath.startsWith("/Lotus/") && path !== parentPath && !index.publicWeaponChildren.has(parentPath)
                        && nonsecret(row) && row.excludeFromCodex !== true && isPublished(row, citation.retrievedAtUtc)) {
                        index.publicWeaponChildren.set(parentPath, item);
                    }
                }
                const key = lookupKey(item.label);
                let paths = index.namePaths.get(key);
                if (!paths) index.namePaths.set(key, paths = new Set());
                paths.add(path);
                if (marketEntry(item) && Array.isArray(row.additionalItems)) for (const extra of row.additionalItems) {
                    if (typeof extra === "string") addToIndex(index.distributions, extra,
                        { entry: item, evidence: fields(path, row, ["name", "platinumCost", "creditsCost", "additionalItems"]) });
                }
            }
        }
    }
    return index;
}

type ScanPublicationLookup = (identity: PassBReleaseIdentity, entry: ExportRow, agent: ExportRow | undefined) => PassBReleaseMatch | null;

function scanEvidence(identity: PassBReleaseIdentity, pe: ExportIndex, wikiScans: ReadonlyMap<string, WikiRow[]>,
    getPage: PassBReleaseSources["getWikiPage"], publishedScan: ScanPublicationLookup): PassBReleaseMatch {
    const path = identity.gamePath;
    const agent = pe.agents.get(path);
    const avatarPath = string(object(agent?.row.avatarTypes)?.STANDARD);
    const avatar = pe.avatars.get(agent ? avatarPath : path);
    const directCodex = pe.codex.get(path);
    const codex = agent ? undefined : directCodex;
    const entry = publicScan(avatar, "codexScansRequired") ? avatar : publicScan(codex, "reqScans") ? codex : null;
    if (entry) {
        const source = agent ? "ExportEnemies.json:agent-to-avatar" : entry.citation.section;
        const excerpts = quoteExport(entry, ["name", "codexSecret", "codexScansRequired", "secret", "reqScans"]);
        const excerpt = agent ? `${fields(path, agent.row, ["avatarTypes"])}\n${excerpts}` : excerpts;
        const label = identity.displayName === path ? path : entry.label;
        const match = release(identity, source, entry.citation, exportLocator(agent ?? entry), label, excerpt, {
            ...(agent && { scanAvatarPath: entry.path }),
            limitations: agent
                ? ["This exact agent's STANDARD avatar has a public Codex scan; it is not a separate scan award from that avatar."]
                : [],
        });
        if (match) return match;
    }
    if (getPage && directCodex?.group === "objects" && directCodex.row.secret === true && identity.displayName === path) {
        if (path === "/Lotus/Objects/Gameplay/InfestedHiveMode/InfestedTumorObjectiveSpawnedDeco") {
            const regular = pe.codex.get("/Lotus/Objects/Gameplay/InfestedHiveMode/InfestedTumorObjectiveDeco");
            const archive = publishedWikiLine(getPage, "Codex", /^Notes$/,
                /^\*There are two entries of Infested Tumor in the "OBJECTS" section of the Codex, one of them can't be scanned anymore because it was in a hidden location in the \[\[The Jordas Verdict\]\] \[\[Trial\]\], which has been removed from the game\.$/);
            if (archive && regular?.row.secret === false && directCodex.label === "Infested Tumor" && regular.label === directCodex.label
                && regular.row.icon === directCodex.row.icon && regular.row.reqScans === directCodex.row.reqScans) {
                const row = rawExportRow(directCodex);
                const proof = row && historicalRelease(release(identity, "Codex", archive.citation, archive.locator, path,
                    `${archive.excerpt}\n\n[Exact Trial scan: ${directCodex.citation.permanentUrl}, SHA-256 ${directCodex.citation.digest()}]\n${row}`,
                    { limitations: ["The unhidden sibling is the active Hive scan; only the second entry originated in the removed Trial."] }),
                    { distributionAnchor: "The Jordas Verdict", retiredUpdate: "Removal of The Jordas Verdict" });
                if (proof) return proof;
            }
        }
        const sac = /^\/Lotus\/Types\/Gameplay\/Venus\/Resources\/SVFoliageFungus(Large|Small)Container$/.exec(path)?.[1];
        if (sac && directCodex.label === "Mytocardia Sac" && positiveInteger(directCodex.row.reqScans)
            && string(directCodex.row.icon).endsWith(`/FungusHeartContainer${sac}.png`)) {
            const sibling = pe.codex.get(path.replace(`${sac}Container`, `${sac === "Large" ? "Small" : "Large"}Container`));
            const archive = publishedWikiLine(getPage, "Mytocardia Spore", /^Trivia$/,
                /^\*Mysteriously the '''Mytocardia Sac''' has two Codex entries with only varying by the depicted sac in two slightly different views\.$/);
            if (archive && sibling?.label === directCodex.label && sibling.row.name === directCodex.row.name
                && sibling.row.icon !== directCodex.row.icon && positiveInteger(sibling.row.reqScans)) {
                const proof = exportReleaseWithPublication(identity, directCodex, archive,
                    "The exact distinct object row is one of the two published Codex entries; the exported count is not a verified current requirement.");
                if (proof) return proof;
            }
        }
    }
    // Keep a hidden export unresolved unless an exact Wiki path and the named
    // enemy's own published scan count and encounter jointly establish release.
    const secret = avatar?.row.codexSecret === true ? avatar : directCodex?.row.secret === true ? directCodex : null;
    for (const wiki of wikiScans.get(path) ?? []) {
        const name = string(wiki.row.Name);
        const label = identity.displayName === path ? path : name;
        let limitations: string[] = [];
        if (agent && avatar && wiki.row.CodexSecret === true && name.startsWith("Nightwatch ")
            && path.startsWith("/Lotus/Types/Enemies/Grineer/AIWeek/") && avatar.path.startsWith("/Lotus/Types/Enemies/Grineer/AIWeek/Avatars/")
            && avatar.label === name && positiveInteger(avatar.row.codexScansRequired)
            && (string(avatar.row.icon).endsWith(`/${string(wiki.row.Image)}`)
                || name === "Nightwatch Reaver" && avatar.path === "/Lotus/Types/Enemies/Grineer/AIWeek/Avatars/JetpackHeavyMarineAvatar"
                    && string(avatar.row.icon).endsWith("/GrineerReaver.png") && wiki.row.Image === "NightwatchReaver.png"
                || name === "Nightwatch Bailiff" && string(avatar.row.icon).endsWith("/NightwatchBailiff.png") && wiki.row.Image === "NightwatchCharger.png") && getPage) {
            const fieldReport = publishedWikiLine(getPage, "Nightwatch Corps", /^Trivia$/,
                /^\*The Nightwatch Corps can appear in \[\[The Descendia\]\], allowing players to scan them\.$/);
            if (fieldReport) {
                const match = release(identity, wiki.citation.section, wiki.citation, `${wiki.citation.section}#${path}`, label, wiki.excerpt, {
                    scanAvatarPath: avatar.path,
                    limitations: [`The exact Nightwatch unit has a matching STANDARD avatar. The Wiki's quoted count is not a verified current requirement. ${fieldReport.citation.permanentUrl} (${fieldReport.locator}, SHA-256 ${fieldReport.citation.digest()}): ${fieldReport.excerpt}`],
                });
                if (match) return match;
            }
        }
        if (secret || agent || wiki.row.CodexSecret === true) {
            if (!getPage || !name) continue;
            const page = resolvedPage(name, getPage);
            const lead = page?.fullAcquisitionSections.find(({ headingPath }) => headingPath === "Lead");
            const count = lead?.wikitext.match(/^\s*\|\s*codex_scans\s*=\s*([1-9]\d*)\s*$/im)?.[1];
            const context = lead?.wikitext.split("\n").find(line => /^'{3}.+?'{3}/.test(line.trim())
                && /\b(?:introduced|encountered|appears?|found|spawn(?:s|ed)?)\b/i.test(line) && !NO_PUBLIC_RELEASE.test(line));
            if (!page || !page.sha256 || Number(count) !== wiki.row.Scans || !context) continue;
            limitations = [`The exact enemy's scan count and encounter are corroborated by ${page.permanentUrl}#Lead (SHA-256 ${page.sha256}). No alternate avatar inherits this proof.`];
        }
        const match = release(identity, wiki.citation.section, wiki.citation, `${wiki.citation.section}#${path}`, label, wiki.excerpt, { limitations });
        if (match) return match;
    }
    if (secret) {
        const previous = getPage && zealotScanRelease(identity, secret, getPage);
        if (previous) return previous;
        const publication = publishedScan(identity, secret, agent);
        if (publication) return publication;
        return { kind: "unverified", reason: `Secret Codex row at ${exportLocator(secret)}; no public scan established.` };
    }
    if (agent) return { kind: "unverified", reason: `No public Codex avatar explicitly linked as STANDARD at ${exportLocator(agent)}.` };
    return { kind: "unverified", reason: "No public Codex row for the exact scan identity." };
}

const ZEALOT_SCAN_PATHS: Readonly<Record<string, string>> = {
    ArloZealotGunAvatar: "Zealot Herald",
    ArloZealotSwordAvatar: "Zealot Baptizer",
    "ArloZealotDual/ArloZealotDualSwordGunAvatar": "Zealot Proselytizer",
};

function zealotScanRelease(identity: PassBReleaseIdentity, entry: ExportRow, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const prefix = "/Lotus/Types/Enemies/Infested/SpecialEvents/";
    if (!entry.path.startsWith(prefix) || identity.gamePath !== entry.path || entry.row.codexScansRequired !== 5 || !exactName(identity, entry.path)) return null;
    const label = ZEALOT_SCAN_PATHS[entry.path.slice(prefix.length)];
    if (!label || entry.label !== label) return null;
    const page = resolvedPage("Codex", getPage);
    const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Complications");
    const citation = page && wikiCitation(page, "Complications");
    const previous = section?.wikitext.split(/^\|-\s*$/m).find((row) => row.trimStart().startsWith(`|[[${label}]]\n|Infested\n|Not anymore`)
        && row.includes("|[[Nightwave/Series 2]] exclusive."));
    const season = publishedWikiLine(getPage, "Nightwave/Series 2", /^Lead$/, /began on [^\n]+ and ended on [^\n]+/);
    if (!citation || !section || !previous || !season) return null;
    const proof = release(identity, "Codex", citation, section.locator, entry.path,
        `${previous.trim()}\n\n[Exact scan identity: ${entry.path}, ${entry.citation.permanentUrl}]\n\n[${season.locator}, ${season.citation.permanentUrl}, sha256:${season.citation.digest()}]\n${season.excerpt}`);
    if (proof?.kind !== "released") return null;
    return { ...proof, record: { ...proof.record, evidenceRole: "historical_only" },
        retirement: { distributionAnchor: "Nightwave/Series 2", retiredUpdate: "Nightwave Series 2" } };
}

interface LuaTable {
    key: string;
    excerpt: string;
    body: string;
}

/** Keep original bytes and ignore braces inside Lua strings and comments. */
function* luaTables(text: string, accepts: (depth: number, key: string) => boolean): Generator<LuaTable> {
    const tokens = /--\[(=*)\[[\s\S]*?\]\1\]|--[^\r\n]*|\[(=*)\[[\s\S]*?\]\2\]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[{}]/g;
    const stack: Array<{ start: number; open: number; key: string } | null> = [];
    for (const token of text.matchAll(tokens)) {
        const open = token.index;
        if (token[0] === "{") {
            const start = text.lastIndexOf("\n", open - 1) + 1;
            const key = text.slice(start, open).match(/^\s*(\[.+\]|\w+)\s*=\s*$/)?.[1];
            stack.push(key && accepts(stack.length, key) ? { start, open, key } : null);
        } else if (token[0] === "}") {
            const row = stack.pop();
            if (row) yield { key: row.key, excerpt: text.slice(row.start, open + 1).trim(), body: text.slice(row.open, open + 1) };
        }
    }
}

function introduced(value: unknown): boolean {
    const introduction = string(value);
    return Boolean(introduction && /[a-z0-9]/i.test(introduction) && !NO_PUBLIC_RELEASE.test(introduction)
        && !/^(?:TBA|TBD|N\/A|none|unknown)$/i.test(introduction));
}

function wikiEntryPublished(title: string, row: Row): boolean {
    // This exact Honoria is deliberately omitted from the public Codex list.
    // Its named creator entitlement and introduction are both explicit in the row.
    if (title === "Module:Honorias/data" && row.InternalName === "/Lotus/Types/Items/Titles/TennoGenTitle"
        && row.Name === "By Tenno, For Tenno" && row.CodexSecret === false && row.Introduced === "45"
        && Array.isArray(row.Tags) && row.Tags.includes("TennoGen")
        && row.Description === "Rewarded for having an item accepted into the [[TennoGen]] Program.") return true;
    if (row._IgnoreEntry === true || NO_PUBLIC_RELEASE.test(string(row.Description))) return false;
    if (title === "Module:Honorias/data") {
        // Hidden Honoria are routinely awarded; the requirement or price, not the export flags, is the release evidence.
        return introduced(row.Introduced) && (RELEASE_VERB.test(string(row.Description))
            || /(?:^|\|hover=)(?:Acquire|Complete|Craft|Defeat|Destroy|Earn|Get|Kill|Obtain|Own|Participate in|Perform|Reach|Redeem|Solve|Successfully perform|Survive)\b/i.test(string(row.Description))
            || Object.values(object(row.Price) ?? {}).some((value) => positiveInteger(Number(String(value).replaceAll(",", "")))));
    }
    if (title === "Module:Glyphs/data") return /^[\w-]+$/.test(string(row.PromoCode)) && !/^TBA$/i.test(string(row.PromoCode));
    if (title.startsWith("Module:Cosmetics/data/")) {
        return row.CodexSecret === false && (row.ExcludeFromCodex === false || introduced(row.Introduced));
    }
    return row.CodexSecret !== true && introduced(row.Introduced);
}

function indexWiki(modules: readonly WikiLuaModuleObservation[], foundersInbox: GalleryListing | undefined) {
    const exact = new Map<string, WikiRow[]>();
    const historicalCosmetics = new Map<string, WikiRow>();
    const scans = new Map<string, WikiRow[]>();
    const blueprints = new Map<string, WikiRow[]>();
    const offers = new Map<string, WikiRow[]>();
    for (const module of modules) {
        const name = module.resolvedTitle;
        const citation = wikiCitation(module, name);
        if (!citation || name === "Module:Codex/data") continue;
        const enemy = name.startsWith("Module:Enemies/data/") && !name.endsWith("/pre-U36");
        if (!enemy && !WIKI_MODULES.includes(name.slice("Module:".length))) continue;
        const deep = /^Module:(?:Mods|Warframes|Blueprints|Baro|Vendors)\/data$/.test(name);
        for (const table of luaTables(module.content, (depth, key) => enemy ? key === "General" && depth === 2 : depth === (deep ? 2 : 1))) {
            const row = object(parseLuaModuleData(`return ${table.body}`));
            if (!row) continue;
            const path = string(row.InternalName);
            const label = string(row.Name);
            const hit = { citation, row, key: table.key, excerpt: table.excerpt };
            if (enemy) {
                if (path.startsWith("/Lotus/") && positiveInteger(row.Scans)
                    && row._IgnoreEntry !== true && (introduced(row.Introduced) || (Array.isArray(row.Missions) && row.Missions.length)
                        || (path.startsWith("/Lotus/Types/Enemies/Grineer/AIWeek/") && label.startsWith("Nightwatch ")))) {
                    addToIndex(scans, path, hit);
                }
            } else if (name === "Module:Blueprints/data") {
                if (/\bBlueprint$/i.test(label) && positiveInteger(row.Time) && Array.isArray(row.Parts) && row.Parts.length > 0
                    && row._IgnoreEntry !== true && !NO_PUBLIC_RELEASE.test(string(row.Description))) addToIndex(blueprints, nameKey(label), hit);
            } else if (name === "Module:Baro/data") {
                if (label && row._IgnoreEntry !== true && (positiveInteger(row.DucatCost) || positiveInteger(row.CreditCost))
                    && (Array.isArray(row.OfferingDates) && row.OfferingDates.length > 0 || row.IsAlways === true)) {
                    addToIndex(offers, nameKey(label), hit);
                }
            } else if (name === "Module:Vendors/data") {
                if (!row.Offerings || !label) continue;
                for (const line of table.body.split("\n")) {
                    const raw = line.trim().match(/^\{\s*["'][\s\S]*\}\s*,?$/)?.[0];
                    if (!raw) continue;
                    const parts = parseLuaModuleData(`return ${raw.replace(/,$/, "")}`);
                    const offer = object(parts);
                    const item = Array.isArray(parts) ? parts[0] : offer?.["1"];
                    const type = Array.isArray(parts) ? parts[1] : offer?.["2"];
                    const price = Array.isArray(parts) ? parts[2] : offer?.["3"];
                    if (typeof item !== "string" || typeof type !== "string" || (typeof price !== "number" && !object(price))) continue;
                    const rendered = nameKey(type) === "blueprint" && !/\bBlueprint$/i.test(item) ? `${item} Blueprint` : item;
                    addToIndex(offers, nameKey(rendered), { citation, row: { Name: rendered },
                        key: `${table.key}.Offerings[${JSON.stringify(item)}]`, excerpt: `${table.key}.Offerings\n${rendered === item ? "" : `${rendered}\n`}${raw}` });
                }
            } else if (path.startsWith("/Lotus/") && label) {
                if (wikiEntryPublished(name, row)) addToIndex(exact, path, hit);
                else if (row.ExcludeFromCodex === true && row._IgnoreEntry !== true
                    && (name === "Module:Cosmetics/data/sugatra" || (name === "Module:Cosmetics/data/transferencesuit"
                        && row.CodexSecret === false && /^Templar Prime .+ \(Drifter\)$/.test(label)))) {
                    historicalCosmetics.set(path, hit);
                } else if (foundersInbox && name === "Module:Honorias/data" && row._IgnoreEntry === true
                    && /^\/Lotus\/Types\/Items\/Titles\/FounderLvl[1-4]Title$/.test(path)
                    && Array.isArray(row.Tags) && row.Tags.includes("Founder") && row.Introduced === "41"
                    && row.Description === "Awarded for [[Founders|being with us from the beginning]].") {
                    // Founder titles are no longer earnable by new players,
                    // but the publisher explicitly confirmed inbox delivery.
                    addToIndex(exact, path, { ...hit, limitations: [
                        `${foundersInbox.citation.permanentUrl} (${foundersInbox.locator}, SHA-256 ${foundersInbox.citation.digest()}): ${foundersInbox.excerpt}`,
                    ] });
                }
            }
        }
    }
    return { exact, scans, blueprints, offers, historicalCosmetics };
}

function indexCodexRoster(modules: readonly WikiLuaModuleObservation[]) {
    const roster = { Enemy: new Map<string, WikiRow[]>(), Object: new Map<string, WikiRow[]>() };
    const module = modules.find(({ resolvedTitle }) => resolvedTitle === "Module:Codex/data");
    const citation = module && wikiCitation(module, module.resolvedTitle);
    if (!module || !citation) return roster;
    for (const { key, body } of luaTables(module.content, (depth, key) => depth === 1 && (key === "Enemy" || key === "Object"))) {
        const members = key === "Enemy" ? roster.Enemy : roster.Object;
        for (const table of luaTables(body, (depth) => depth === 1)) {
            const row = object(parseLuaModuleData(`return ${table.body}`));
            const name = string(row?.Name);
            if (row && name && string(row.Image) && string(row.Section)) {
                addToIndex(members, nameKey(name), { citation, row, key: `${key}.${table.key}`, excerpt: table.excerpt });
            }
        }
    }
    return roster;
}

function shadowDebtCarabus(identity: PassBReleaseIdentity, avatar: ExportRow, agent: ExportRow | undefined,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const prefix = "/Lotus/Types/Enemies/Grineer/SpecialEvents/";
    if (agent?.path !== `${prefix}ArtificerSuicideDroneAgent` || avatar.path !== `${prefix}ArtificerSuicideDroneAvatar`
        || avatar.label !== "Carabus" || avatar.row.codexScansRequired !== 5
        || !Array.isArray(agent.row.items) || !agent.row.items.some((item) => object(item)?.type === `${prefix}GrineerArtificerPetHeatGun`)) return null;
    const codex = resolvedPage("Codex", getPage);
    const section = codex?.fullAcquisitionSections.find(({ heading }) => heading === "Complications");
    const citation = codex && wikiCitation(codex, "Complications");
    const row = section?.wikitext.match(/^\|\[\[Carabus\]\]\r?\n\|Grineer\r?\n\|Not anymore\r?\n\|Yes\r?\n\|\r?\n\|\[\[Operation: Shadow Debt\]\] exclusive\. Codex entry is hidden, but can be seen in the Simulacrum\.$/m)?.[0];
    const weapon = publishedWikiLine(getPage, "Carabus", /^Lead$/,
        /^When deployed by \{\{E\|Artificer\}\}s they are armed with an \{\{Weapon\|Atomos\}\} particle beam\b/);
    const event = "Operation: Shadow Debt";
    const archive = publishedWikiLine(getPage, event, /^Lead$/, /^\{\{archived\}\}$/i);
    const exact = section && citation && row && weapon && archive && rawExportRow(agent);
    if (!exact || !section || !citation || !weapon || !archive) return null;
    return historicalRelease(release(identity, "Codex", citation, section.locator, agent.path,
        `${row}\n\n[Archived event: ${publicationReference(archive)}]\n\n[Exact agent: ${agent.citation.permanentUrl}, ${agent.citation.revision}, SHA-256 ${agent.citation.digest()}]\n${exact}`,
        { alias: agent.path, scanAvatarPath: avatar.path, limitations: [
            `The exported Artificer agent uses a heat gun, not the same-named Railjack drone's missile launcher. ${publicationReference(weapon)}`,
        ] }), { distributionAnchor: event, retiredUpdate: event });
}

function indexScanPublications(pe: ExportIndex, wikiScans: ReadonlyMap<string, WikiRow[]>, sources: PassBReleaseSources): ScanPublicationLookup {
    const roster = indexCodexRoster(sources.wikiModules ?? []);
    const objectKey = (name: string) => {
        const key = nameKey(name);
        return key === "thermal sludge cannister" ? "thermal sludge canister" : key;
    };
    const objectNameCounts = new Map<string, number>();
    if (roster.Object.size) for (const entry of pe.codex.values()) {
        if (entry.group !== "objects" || !entry.label) continue;
        const key = objectKey(entry.label);
        objectNameCounts.set(key, (objectNameCounts.get(key) ?? 0) + 1);
    }
    const enemiesByAvatar = new Map<string, Array<{ agent: ExportRow; wiki: WikiRow; member: WikiRow }>>();
    if (roster.Enemy.size && sources.officialDrops?.getDeDropRows) for (const [path, hits] of wikiScans) {
        const agent = pe.agents.get(path);
        const avatarPath = string(object(agent?.row.avatarTypes)?.STANDARD);
        const avatar = pe.avatars.get(avatarPath);
        if (!agent || avatar?.row.codexSecret !== true || !positiveInteger(avatar.row.codexScansRequired)) continue;
        const members = roster.Enemy.get(nameKey(avatar.label));
        if (members?.length !== 1) continue;
        const member = members[0]!;
        const image = string(member.row.Image);
        if (!string(avatar.row.icon).endsWith(`/${image}`)) continue;
        for (const wiki of hits) {
            // The general enemy module can retain the export's hidden flag.
            // Require a separate Object/Enemy Codex roster entry and a published encounter.
            if (wiki.row.Name !== member.row.Name || wiki.row.Image !== image
                || wiki.row.Faction !== avatar.row.faction || wiki.row.Scans !== avatar.row.codexScansRequired
                || !Array.isArray(wiki.row.Missions) || wiki.row.Missions.length === 0) continue;
            addToIndex(enemiesByAvatar, avatar.path, { agent, wiki, member });
        }
    }
    let dropsBySource: Map<string, DeOfficialDropRowObservation> | undefined;
    return (identity, entry, agent) => {
        if (identity.displayName !== identity.gamePath && !exactName(identity, entry.label)) return null;
        if (!agent && entry.group === "objects" && positiveInteger(entry.row.reqScans)
            && /^\/Lotus\/Interface\/Icons\/Objects\/(?:Eidolon|Venus)\//.test(string(entry.row.icon))) {
            // These are scannable resource objects, not fish species, trophies, or gear with the same label.
            const key = objectKey(entry.label);
            const members = roster.Object.get(key);
            if (members?.length === 1 && objectNameCounts.get(key) === 1) {
                const member = members[0]!;
                return exportReleaseWithPublication(identity, entry, { citation: member.citation,
                    locator: `${member.citation.section}#${member.key}`, excerpt: member.excerpt },
                "The Wiki's published Object Codex roster independently identifies the exact object; the export's scan count is not verified as current.");
            }
        }
        const candidates = enemiesByAvatar.get(entry.path);
        if (candidates?.length === 1) {
            const bind = candidates[0]!;
            if (!agent || agent.path === bind.agent.path) {
                if (!dropsBySource) {
                    dropsBySource = new Map();
                    for (const row of sources.officialDrops?.getDeDropRows?.() ?? []) {
                        if (!/^(?:Mod|Blueprint\/Item|Resource) Drops by Source$/.test(row.section) || (row.chanceFraction ?? 0) <= 0) continue;
                        const roll = /: (\d+(?:\.\d+)?)%$/.exec(row.sourceDropChanceText ?? "")?.[1];
                        if (!roll || Number(roll) <= 0) continue;
                        const key = nameKey(row.sourceHeader);
                        if (!dropsBySource.has(key)) dropsBySource.set(key, row);
                    }
                }
                const drop = dropsBySource.get(nameKey(entry.label));
                const encounter = drop && officialDropQuote(sources.officialDrops, drop);
                if (encounter) {
                    const { wiki, member } = bind;
                    const proof = exportReleaseWithPublication(identity, agent ?? entry, { citation: wiki.citation,
                        locator: `${wiki.citation.section}#${bind.agent.path}`, excerpt: wiki.excerpt },
                        `Only the exact Wiki-listed agent and its STANDARD avatar are corroborated. ${publicationReference({ citation: member.citation,
                            locator: `${member.citation.section}#${member.key}`, excerpt: member.excerpt })} ${publicationReference(encounter)}`);
                    if (proof?.kind === "released") return agent ? { ...proof, scanAvatarPath: entry.path } : proof;
                }
            }
        }
        return sources.getWikiPage ? shadowDebtCarabus(identity, entry, agent, sources.getWikiPage) : null;
    };
}

function matchingWikiRecipe(
    row: Row, recipe: ExportRow, resultLabel: string, lookupLabel: (path: string) => string,
): boolean {
    if (string(row.InternalName)) return row.InternalName === recipe.path;
    const parts = row.Parts as readonly Row[];
    const ingredients = recipe.row.ingredients;
    const result = string(row.Result) || string(row.Name).replace(/ Blueprint$/i, "");
    if (nameKey(result) !== nameKey(resultLabel) || !resultLabel || recipe.row.num !== (row.ResultCount ?? 1)
        || recipe.row.buildTime !== row.Time || recipe.row.buildPrice !== row.Credits
        || !Array.isArray(ingredients) || parts.length !== ingredients.length) return false;
    const unused = new Set(parts.keys());
    for (const ingredient of ingredients) {
        const ingredientName = nameKey(lookupLabel(string(ingredient?.ItemType)));
        if (!ingredientName) return false;
        const partIndex = parts.findIndex((part, index) => unused.has(index) && part?.Count === ingredient.ItemCount && (nameKey(string(part.Name)) === ingredientName
            || ((part.Type === "Item" || part.Type === "PrimePart") && nameKey(`${resultLabel} ${string(part.Name)}`) === ingredientName)));
        if (partIndex === -1) return false;
        unused.delete(partIndex);
    }
    return true;
}

function readWikiLabels(text: string): string {
    return text.replace(/'{2,3}/g, "")
        .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1")
        .replace(/\{\{(?:Weapon|WF|Resource|Cosmetic)\|([^|{}]+)\}\}/gi, "$1");
}

function* releaseStatements(text: string): Generator<{ label: string; excerpt: string }> {
    for (const line of text.split("\n")) {
        if (NO_PUBLIC_RELEASE.test(line)) continue;
        const excerpt = line.trim();
        const prose = readWikiLabels(excerpt.replace(/^[*•# -]+\s*/, ""));
        const label = prose.match(/^(?:Added|Introduced|Awarded|Unlocked|Earn)\s+(?:the\s+)?(.+?)\s+(?:as|by|for|from|in|to|upon)\s+\S/i)?.[1]
            ?? prose.match(/^(.+?)\s+(?:is\s+(?:now\s+)?(?:available|obtainable)|can\s+(?:now\s+)?be\s+(?:acquired|bought|earned|obtained|purchased|unlocked)|was\s+(?:first\s+)?(?:released|added|awarded|granted))\s+(?:as|by|for|from|in|to|upon)\s+\S/i)?.[1];
        if (label && !GENERIC_NAMES.test(label) && nameKey(excerpt).includes(nameKey(label))) yield { label, excerpt };
    }
}

type PatchListing = { citation: Citation; label: string; excerpt: string; pathScope?: string };

function indexPatchlogs(source: PinnedFile | undefined) {
    const notes = new Map<string, PatchListing[]>();
    const recipeAwards = new Map<string, PublicationQuote>();
    let tatters: PatchListing | undefined;
    let classroomScene: PublicationQuote | undefined;
    let hexDates: PublicationQuote | undefined;
    let arcaneBlueprints: PublicationQuote | undefined;
    if (!source || !validRevision(source)) return { notes, tatters, classroomScene, hexDates, recipeAwards, arcaneBlueprints };
    const digest = digestText(source.text);
    for (const row of JSON.parse(source.text) as Row[]) {
        const url = string(row.url);
        const title = string(row.name);
        if (!title || !/^https:\/\/(?:www\.|forums\.)?warframe\.com\//.test(url) || string(row.date) > source.syncedAt) continue;
        const citation: Citation = { url, permanentUrl: url, provider: "de_patch_notes", digest, section: title,
            revision: `wfcd-patchlogs:commit:${source.sourceCommitSha}`, retrievedAtUtc: source.syncedAt,
            upstreamLineage: { originFamily: "de_official_patch_notes" } };
        if (title === TATTERS_UPDATE && url === "https://forums.warframe.com/topic/1527298-update-4410-iceblade-of-narin-the-icebind/") {
            const additions = string(row.additions);
            const excerpt = additions.match(/^Added the following items to Cephalon Melica[’']s Classroom Supplies:\r?\n(?:[^\r\n]+\r?\n){0,3}?Tethyan Parchment Tatters decorations\r?\nEach individual Tatter is available separately[^\r\n]*/m)?.[0];
            if (excerpt) tatters = { citation, label: "Tethyan Parchment Tatter", excerpt };
            const scene = additions.match(/^Added the following items to Cephalon Melica[’']s Classroom Supplies:\r?\nGlacial Laboratory Captura Scene\r?$/m)?.[0];
            if (scene) classroomScene = { citation, locator: `DEPatchNotes#${title} (Classroom Supplies)`, excerpt: scene };
        }
        const locator = `DEPatchNotes#${title}`;
        for (const text of [row.additions, row.changes, row.fixes]) {
            if (typeof text !== "string") continue;
            if (title === "Update: Specters of the Rail") {
                const crafted = /^Fixed crafting an original Arcane helmet when you already have one in your inventory, consuming the BluePrint but not giving you the completed Helmet\.$/m.exec(text)?.[0];
                if (crafted) arcaneBlueprints = { citation, locator, excerpt: crafted };
                for (const [path, pattern] of [
                    ["/Lotus/Types/Keys/MirageQuestKeyBlueprint", /^Sedna Junction: Hidden Messages Blueprint$/m],
                    ["/Lotus/Types/Keys/PatientZeroKeyBlueprint", /^Eris Junction: Patient Zero Blueprint, The Jordas Precept Blueprint$/m],
                    ["/Lotus/Types/Keys/GolemQuestKeyBlueprint", /^Eris Junction: Patient Zero Blueprint, The Jordas Precept Blueprint$/m],
                ] as const) {
                    const excerpt = pattern.exec(text)?.[0];
                    if (excerpt) recipeAwards.set(path, { citation, locator, excerpt });
                }
            }
            if (title === "Nightwave: Prime Vault: Hotfix 30.6.1") {
                const excerpt = /^Distilling Extractor Prime \+ Blueprint$/m.exec(text)?.[0];
                if (excerpt) recipeAwards.set(DISTILLING_PRIME_RECIPE, { citation, locator, excerpt });
            }
            if (title === "Update 45: Tau") {
                const excerpt = /^Once you have reached Loved \(Rank 7 in the KIM\) with your Protoframe from The Hex, they will send you a Captura Date Scene to your inbox every week\.[^\r\n]*\r?\nEach member of The Hex has five Dates that will be sent to you in the weekly inbox\.[^\r\n]*/m.exec(text)?.[0];
                if (excerpt) hexDates = { citation, locator: HEX_DATE_LOCATOR, excerpt };
            }
            for (const statement of releaseStatements(text)) addToIndex(notes, lookupKey(statement.label), { citation, ...statement });
            if (title === "Update 44: Iceblade of Narin") {
                const offers = text.match(/^(You may chat with Cephalon Melica at either Yuvan Peak or in the Chrysalith \(can be accessed through Fast Travel\) to browse her Classroom Supplies and see what she offers:)\r?\n(?:[^\r\n]+\r?\n){0,8}?(New Somachord Tracks:)\r?\n([^\r\n]+)\r?\n([^\r\n]+)\r?\n(New Captura Scenes:)\r?\n([^\r\n]+)\r?\n([^\r\n]+)$/m);
                if (offers) for (const [heading, labels, pathScope] of [
                    [offers[2]!, [offers[3]!, offers[4]!], "/Types/Items/SongItems/"],
                    [offers[5]!, [offers[6]!, offers[7]!], "/Types/Items/PhotoBooth/"],
                ] as const) for (const label of labels) {
                    addToIndex(notes, lookupKey(label), { citation, label, pathScope, excerpt: `${offers[1]}\n${heading}\n${label}` });
                }
            }
            // Plain-text patch archives sometimes retain a typed vendor list rather than sentences.
            // Require the vendor's publication statement as well as the exact label and item form.
            const lines = text.split("\n");
            let heading: string | undefined;
            let headingAt = -1;
            for (const [i, raw] of lines.entries()) {
                const line = raw.trim();
                if (!NO_PUBLIC_RELEASE.test(line) && /(?:\b(?:He|She|They) offers?:|\bThe following .+ can be purchased using Standing from [^:]+:)$/i.test(line)) {
                    heading = line;
                    headingAt = i;
                }
                if (!heading || i - headingAt > 45) continue;
                const item = line.match(/^(.+?)(?: \((Somachord|Landing Craft)\))$/);
                if (!item || NO_PUBLIC_RELEASE.test(line)) continue;
                const [, label, kind] = item;
                const pathScope = kind === "Somachord" ? "/Types/Items/SongItems/" : "/Types/Recipes/LandingCraftRecipes/";
                if (!label) continue;
                addToIndex(notes, lookupKey(label), { citation, label, pathScope, excerpt: `${heading}\n${line}` });
            }
        }
    }
    return { notes, tatters, classroomScene, hexDates, recipeAwards, arcaneBlueprints };
}

function resolvedPage(title: string, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): WikiPageObservation | null {
    const page = getPage(title);
    return page && !page.missing && !page.isExternalOrInterwikiRedirect && nameKey(page.resolvedTitle) === nameKey(title) ? page : null;
}

function pageRelease(
    identity: PassBReleaseIdentity, label: string, title: string,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, blueprint: boolean,
): PassBReleaseMatch | null {
    for (const query of [title, `${title}/Main`]) {
        const page = resolvedPage(query, getPage);
        if (!page) continue;
        for (const section of page.fullAcquisitionSections) {
            if (!/^(?:Lead|Acquisition|Sources?|Obtaining|Patch History|Rewards)$/i.test(section.heading) || DISALLOWED_CITATION.test(section.locator)) continue;
            const citation = wikiCitation(page, section.heading);
            if (!citation) break;
            for (const statement of releaseStatements(section.wikitext)) {
                const match = release(identity, "Wiki article", citation, section.locator, statement.label, statement.excerpt);
                if (match) return match;
            }
            if (section.heading !== "Acquisition") continue;
            // A dedicated acquisition section can use its own title as the subject. It cannot
            // certify a blueprint from an offer for the built item, or a sibling's component.
            for (const line of section.wikitext.split("\n")) {
                if (NO_PUBLIC_RELEASE.test(line)) continue;
                const prose = readWikiLabels(line).trim();
                const proof = blueprint
                    ? nameKey(prose).replaceAll("’", "'").startsWith(`the ${nameKey(title)}'s `)
                        && /\b(?:main and component blueprints|(?:main )?blueprint) can (?:only )?be (?:acquired|bought|obtained|purchased|researched)\b/i.test(prose)
                    : /^(?:(?:it|this (?:item|skin|cosmetic|decoration)) (?:can be |is )|is )?(?:acquired|available|bought|earned|granted|obtainable|obtained|purchased|sold|unlocked)\s+(?:as|by|for|from|in|through|upon)\b/i.test(prose);
                if (!proof) continue;
                const match = release(identity, "Wiki article", citation, section.locator, label, `${label}\n${line.trim()}`);
                if (match) return match;
            }
        }
    }
    return null;
}

interface GalleryListing {
    citation: Citation;
    locator: string;
    label: string;
    excerpt: string;
}

const TYPED_OFFER_PAGES: readonly [title: string, heading: string, currency?: string][] = [
    ["Lyon", "Offerings"], ["Roathe", "Browse Surplus"], ["Dog Days", "Offerings", "Nakak Pearl"],
    ["Amir", "Wares"], ["Aspirant Zorba", "Wares"], ["Takkatamma", "Offerings"], ["Chief Neressh", "Offerings"],
    ["Crimson Talent", "Item Checklist for Crimson Talent", "Crimson Talent"],
    ["Emerald Talent", "Item Checklist for Emerald Talent", "Emerald Talent"],
    ["Operation: Atramentum", "Rewards", "Nightmare Tatters"],
];

type ListingKind = "Captura" | "Ship Decoration" | "Color Palette" | "Ship Segment" | "Emotes" | "Skin" | "Simulacrum" | "Blueprint";
interface ItemListing extends GalleryListing {
    kind: ListingKind;
}

function indexPublishedItemListings(getPage: PassBReleaseSources["getWikiPage"]) {
    const listings = new Map<string, ItemListing[]>();
    if (!getPage) return listings;
    const index = (citation: Citation, locator: string, excerpt: string, label: string, kind: ListingKind) => {
        if (!label || !nameKey(excerpt).includes(nameKey(label))) return;
        const key = kind === "Color Palette" ? nameKey(label).replace(/ color palette$/, "")
            : locator === "The New War#Conclusion" && label === "Ballas' Narmer Staff Decoration" ? nameKey("Ballas' Narmer Staff") : nameKey(label);
        addToIndex(listings, key, { kind, citation, locator, label, excerpt });
    };
    const collect = (title: string, heading: string, visit: (line: string, add: (label: string, kind: ListingKind) => void) => void) => {
        const page = resolvedPage(title, getPage);
        const section = page?.fullAcquisitionSections.find((part) => part.heading === heading);
        const citation = page && wikiCitation(page, heading);
        if (!section || !citation) return;
        for (const raw of section.wikitext.replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
            const line = raw.trim();
            if (NO_PUBLIC_RELEASE.test(line)) continue;
            visit(line, (label, kind) => index(citation, section.locator, line, label, kind));
        }
    };
    for (const [title, heading, currency] of TYPED_OFFER_PAGES) collect(title, heading, (line, add) => {
        const template = /^\{\{SynOfferBoxM\|[^|]+\|(Captura|Simulacrum)\|([^|]+)\|[^|]+\|[1-9][\d,]*(?:\||\}\})/.exec(line);
        if (template?.[1] && template[2]) add(template[2], template[1] === "Captura" ? "Captura" : "Simulacrum");
        const blueprint = /^\{\{SynOfferBox(M)?\|[^|]+\|[^|]+\|([^|}]+ Blueprint)\|([^|}]+)\|([^|}]+)(?:\||\}\})/.exec(line);
        if (blueprint?.[2] && /^[1-9][\d,]*$/.test(blueprint[blueprint[1] ? 4 : 3]!)) add(blueprint[2], "Blueprint");
        const row = /^\|\s*(.+?)\s*\|\|\s*(\[\[Captura\]\]|Captura|Decoration|Color Palette|\[\[Color Palettes\]\]|\[\[Emote\]\]|Cosmetic \(\[\[Sugatra\]\]\))\s*\|\|\s*\{\{StoreTableCell\|[1-9][\d,]*\|([^|}]+)\}\}$/.exec(line);
        if (row?.[1] && row[3] === currency) {
            const kind = row[2] === "Decoration" ? "Ship Decoration" : row[2]!.includes("Color Palett") ? "Color Palette"
                : row[2] === "[[Emote]]" ? "Emotes" : row[2]!.includes("Sugatra") ? "Skin" : "Captura";
            add(readWikiLabels(row[1]), kind);
        }
    });
    collect("Star Days", "Previous Dates", (line, add) => {
        const palette = /^[^|]+\.png\|link=Color Palettes#[^|]+\|([^|]+ Color Palette)<br>\([1-9]\d*x \{\{Resource\|[^|]+ Debt-Bond\}\}\)$/.exec(line)?.[1];
        if (palette) add(palette, "Color Palette");
    });
    collect("Promo Codes", "Inactive Codes", (line, add) => {
        if (/^\|WF-GCX-2021 \|\|Items\|\|Gaming Community Expo 2021\|\|2021-06-16 - 2021-08-21\|\|Thorac Syandana, Matisse Color Palette,/.test(line)) add("Matisse Color Palette", "Color Palette");
    });
    collect("Lunar Renewal", "2025: Year of the Snake", (line, add) => {
        const emote = /\.png\s*\|link=Emotes#Lunar Renewal\s*\|\[\[Emotes#Lunar Renewal\|([^\]]+)\]\] emote<br\s*\/>\{\{pc\|[1-9]\d*\}\}$/.exec(line)?.[1];
        if (emote) add(emote, "Emotes");
    });
    collect("Nightwalk", "Rewards", (line, add) => {
        if (!/^The first time a Nightwalk .* is completed, the player will receive an inbox message from the \[\[Fonties\]\] with the /.test(line)) return;
        for (const [, label] of line.slice(line.indexOf(" with the ")).matchAll(/\[\[([^|\]]+ Scene)\]\]/g)) add(label!, "Captura");
    });
    collect("Isleweaver", "Rewards", (line, add) => {
        const reward = /^.*Finding all 15 fragments awards an inbox message containing (.+) \[\[Decorations\]\]/.exec(line)?.[1];
        for (const label of reward?.split(" and ") ?? []) if (/ Memento$/.test(label)) add(label, "Ship Decoration");
    });
    collect("Portau", "Lead", (line, add) => {
        const label = /^Portau can be played .*which will reward the \[\[Color Palettes#[^|]+\|([^|\]]+ Color Palette)\]\] upon winning a game\.$/.exec(line)?.[1];
        if (label) add(label, "Color Palette");
    });
    collect("Update 19", "Lead", (line, add) => {
        const label = /^;You have 24 hours .* and be rewarded with the new (Eros Oro Ornament)- Happy Valentine’s Day!$/.exec(line)?.[1];
        if (label) add(label, "Ship Decoration");
    });
    collect("Call of the Tempestarii", "Lead", (line, add) => {
        const label = /^\|\s*requirement\s*=.*Own a \[\[Railjack\]\] and retrieved (Reliquary Key)<br>/.exec(line)?.[1];
        if (label) add(label, "Ship Segment");
    });
    collect("Operation: Gargoyle's Cry", "Grotesque Splinters Rewards", (line, add) => {
        const label = /^CaviaPalette\.png\|link=Color Palettes#Cavia\|\[\[Color Palettes#Cavia\|(Cavia Color Palette)\]\]<br>\(\{\{Resource\|Grotesque Splinter\|icon=only\}\} 9\)$/.exec(line)?.[1];
        if (label) add(label, "Color Palette");
    });
    collect("Nights of Naberus", "Previous Dates", (line, add) => {
        const palette = /\.png\|link=Color Palettes\|([^|]+ Color Palette)<br>\([1-9]\d* \{\{Resource\|Mother Token\}\}\)$/.exec(line)?.[1];
        const poster = /\.png\s*\|link=Decorations\/Orbiter Decorations\s*\|([^|]+ Poster)<br>\([1-9]\d* \{\{Resource\|Mother Token\}\}\)$/.exec(line)?.[1];
        if (palette) add(palette, "Color Palette");
        if (poster) add(poster, "Ship Decoration");
    });
    collect("Varzia", "Other Items", (line, add) => {
        const palette = /\.png\|link=Color Palettes#[^|]+\|([^|]+)<br\s*\/>[1-9]\d* \{\{Resource\|Aya\}\}$/.exec(line)?.[1];
        const stencil = /\.png\|link=Orbiter#Stencils\|([^|]+ Stencil)<br\s*\/>[1-9]\d* \{\{Resource\|Aya\}\}$/.exec(line)?.[1];
        if (palette) add(palette, "Color Palette");
        if (stencil) add(stencil, "Ship Decoration");
    });
    const collection = resolvedPage("Kuva Lich Hunter Collection", getPage);
    const collectionLead = collection?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
    const collectionCitation = collection && wikiCitation(collection, "Lead");
    const collectionSale = collectionLead?.wikitext.split("\n").find((line) =>
        /^The '''Kuva Lich Hunter Collection''' can be purchased for \{\{pc\|835\}\} from the \[\[Market\]\]\. This bundle includes the following items,/.test(line));
    if (collectionLead && collectionCitation && collectionSale) for (const row of wikiGalleryRows(collectionLead.wikitext)) {
        if (row.excerpt.includes(`[[Color Palettes#Lich|${row.label}]]`) && row.caption.trim() === "(N/A)") {
            index(collectionCitation, collectionLead.locator, `${collectionSale}\n${row.excerpt}`, row.label, "Color Palette");
        }
    }
    collect("Rell's Donda", "Lead", (line, add) => {
        if (/^'''Rell's Donda''' is a decoration item for the\s+\[\[Orbiter\]\] that can be purchased for \{\{dc\|25\}\} from\s+\[\[Palladino\]\]/.test(line)) {
            add("Rell's Donda", "Ship Decoration");
        }
    });
    const newWar = resolvedPage("The New War", getPage);
    const conclusion = newWar?.fullAcquisitionSections.find(({ heading }) => heading === "Conclusion");
    const questAward = newWar && wikiCitation(newWar, "Conclusion");
    const completion = conclusion?.wikitext.match(/^The player will receive an inbox message from Natah\/Lotus\/Margulis thanking them and providing the following:\r?\n(?:\*[^\r\n]+\r?\n){0,12}?\*(Ballas' Narmer Staff Decoration)$/m);
    if (questAward && conclusion && completion) index(questAward, conclusion.locator, completion[0], completion[1]!, "Ship Decoration");
    collect("Redtext", "Update 41.1: Vauban Heirloom", (line, add) => {
        const label = /^\|You can now replay The Old Peace Quest! We also added a new inbox message after quest completion that rewards you with the (Somatic Bearer Memorial) decoration\b/.exec(line)?.[1];
        if (label) add(label, "Ship Decoration");
    });
    for (const title of ["Mesa Heirloom Collection", "Valkyr Heirloom Collection", "Risen Heirloom Collection", "Pink Topaz Bundle"]) {
        const page = resolvedPage(title, getPage);
        const lead = page?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
        const acquisition = page?.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition");
        const citation = page && wikiCitation(page, "Acquisition");
        const includes = lead?.wikitext.match(/^\|\s*Includes\s*=\s*.+$/m)?.[0];
        const price = lead?.wikitext.match(/^\|\s*Price\s*=\s*.+$/m)?.[0];
        const sale = acquisition?.wikitext.split("\n").find((line) => /^The '''\{\{PAGENAME\}\}''' (?:can be bought from the \[\[Market\]\] for \{\{pc\|[1-9][\d,]*\}\}|could only be purchased using real-world currency dependent on region\.)/.test(line));
        if (!citation || !includes || !price || !sale || !acquisition) continue;
        const excerpt = `${includes}\n${price}\n${sale}`;
        for (const [, target, label] of includes.matchAll(/\[\[(Orbiter Decorations#(?:Prex|Floofs)|Color Palette|Emotes)\|([^|\]]+)\]\]/g)) {
            const kind = target === "Color Palette" ? "Color Palette" : target === "Emotes" ? "Emotes" : "Ship Decoration";
            index(citation, `${acquisition.locator} + Lead`, excerpt, label!, kind);
        }
    }
    return listings;
}

function founderInboxQuote(getPage: PassBReleaseSources["getWikiPage"]): GalleryListing | undefined {
    const page = getPage && resolvedPage("Honoria", getPage);
    const history = page?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
    const citation = page && wikiCitation(page, "Patch History");
    const excerpt = history?.wikitext.split("\n").find((line) => line === "*Fixed Founders Honoria inbox messages being sent from Ordis instead of Roathe.");
    return citation && history && excerpt ? { citation, locator: history.locator, label: "Founders Honoria", excerpt } : undefined;
}

function readWikiBuildRecipe(wikitext: string, result: string) {
    const block = /(?:^|\n\|?)\s*(\{\{BuildRequire\s*\r?\n([^}]+)\}\})/.exec(wikitext);
    if (!block) return null;
    const values = Object.fromEntries(Array.from(block[2]!.matchAll(/^\|(\w+)\s*=([^\r\n]*)$/gm),
        ([, key, value]) => [key!, value!.trim()] as const));
    const unit = values.buildtimeunit || "hour";
    const seconds = unit === "hour" ? 3600 : /^(?:m|min)$/.test(unit) ? 60 : /^(?:s|sec)$/.test(unit) ? 1 : 0;
    const Time = Number(values.buildtime) * seconds;
    const Credits = Number(values.buildcredits?.replaceAll(",", ""));
    if (!positiveInteger(Time) || !positiveInteger(Credits)) return null;
    const Parts: Row[] = [];
    for (const [key, Name] of Object.entries(values)) {
        if (!/^build[1-9]\d*$/.test(key) || !Name) continue;
        const Count = Number(values[`${key}amount`]?.replaceAll(",", ""));
        if (!positiveInteger(Count)) return null;
        Parts.push({ Name, Count });
    }
    return Parts.length > 0 ? { row: { Result: result, Time, Credits, Parts }, excerpt: block[1]! } : null;
}

const HOUND_PART_PAGES: Readonly<Record<string, [title: string, itemSuffix: string]>> = {
    Head: ["Model", "Hound"], Body: ["Core (Component)", "Core"], Legs: ["Bracket", "Bracket"], Tail: ["Stabilizer (Component)", "Stabilizer"],
};

function houndPartRelease(
    identity: PassBReleaseIdentity, recipe: ExportRow, resultLabel: string, lookupLabel: (path: string) => string,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, nameOwners: ReadonlyMap<string, string | null>,
): PassBReleaseMatch | null {
    const part = /^\/Lotus\/Types\/Recipes\/ZanukaPetParts\/(ZanukaPetPart(Head|Body|Legs|Tail)[ABC])Blueprint$/.exec(recipe.path);
    if (!part || recipe.row.resultType !== `/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/${part[1]}`
        || recipe.row.consumeOnUse !== true || !nonsecret(recipe.row)) return null;
    const [title, suffix] = HOUND_PART_PAGES[part[2]!]!;
    const name = resultLabel.endsWith(` ${suffix}`) ? resultLabel.slice(0, -suffix.length - 1) : "";
    if (!name || !exactName(identity, `${resultLabel} Blueprint`)) return null;
    const page = resolvedPage(title, getPage);
    const section = page?.fullAcquisitionSections.find(({ heading }) => heading === name);
    const citation = page && wikiCitation(page, name);
    if (!section || !citation) return null;
    const prefix = `The '''${name}''' blueprint can be earned by `;
    const payout = section.wikitext.split("\n").find((line) => line.startsWith(prefix)
        && /^(?:vanquishing a \[\[Sisters of Parvos(?:\|Sister of Parvos)?\]\]|killing or converting \[\[Sisters of Parvos\]\])\.$/.test(line.slice(prefix.length)));
    const build = readWikiBuildRecipe(section.wikitext, resultLabel);
    if (!payout || !build || !matchingWikiRecipe(build.row, recipe, resultLabel, lookupLabel)) return null;
    const alias = `${name} blueprint`;
    const owner = nameOwners.get(lookupKey(alias));
    if (owner !== undefined && owner !== identity.canonicalId) return null;
    // The Wiki's wording is a rendered component blueprint, not a built Hound.
    return release(identity, title, citation, section.locator, alias, `${payout}\n${build.excerpt}\n${readWikiLabels(payout)}`,
        { alias, limitations: [`Exact recipe ingredients and output match ${exportLocator(recipe)} (${recipe.citation.permanentUrl}).`] });
}

function indexWikiGalleries(getPage: PassBReleaseSources["getWikiPage"]) {
    const nightwave = new Map<string, GalleryListing[]>();
    const cosmetics = new Map<string, GalleryListing[]>();
    if (!getPage) return { nightwave, cosmetics };
    for (const title of ["Nightwave/Offerings", "Decorations/Orbiter Decorations", "Emotes"]) {
        const page = resolvedPage(title, getPage);
        if (!page) continue;
        for (const section of page.fullAcquisitionSections) {
            const isBlueprintGallery = title === "Nightwave/Offerings" && /^(?:Alternate Helmets |Weapon |Weapon Skin )Blueprints\b/.test(section.heading);
            const isCosmeticGallery = title !== "Nightwave/Offerings" && /^(?:Market|Displays|Default Gestures)$/.test(section.heading);
            if (!isBlueprintGallery && !isCosmeticGallery) continue;
            const citation = wikiCitation(page, section.heading);
            if (!citation) continue;
            let gallery = false;
            for (const line of section.wikitext.split("\n")) {
                if (line.startsWith("<gallery")) gallery = true;
                else if (line.startsWith("</gallery")) gallery = false;
                else if (gallery && !NO_PUBLIC_RELEASE.test(line)) {
                    const cell = line.match(/^\s*(?:File:)?[^|]+\.(?:png|jpg|gif|webp)\s*\|(?:\s*link=[^|]*\|)?([^\n]+)/i)?.[1];
                    if (!cell) continue;
                    const caption = readWikiLabels(cell).trim();
                    const label = caption.split(/<br\s*\/?>| - /i, 1)[0]?.trim();
                    if (!label || !nameKey(line).includes(nameKey(label))) continue;
                    if (isBlueprintGallery ? !/\bBlueprint$/i.test(label) : title !== "Emotes"
                        && !/\{\{pc\|[1-9]\d*\}\}|\bpart of the\b.*\b(?:bundle|collection|pack)\b|\b(?:award|acquired|obtained)\b/i.test(caption)) continue;
                    addToIndex(isBlueprintGallery ? nightwave : cosmetics, nameKey(label), {
                        citation, locator: section.locator, label, excerpt: `${section.heading}\n${line.trim()}`,
                    });
                }
            }
        }
    }
    return { nightwave, cosmetics };
}

function* wikiGalleryRows(text: string) {
    for (const block of text.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<gallery\b[^>]*>([\s\S]*?)<\/gallery>/gi)) {
        for (const raw of block[1]!.split("\n")) {
            const line = raw.trim();
            const cell = line.match(/^([^|]+\.(?:png|jpe?g|gif|webp))\s*\|(?:\s*link=[^|]*\|)?(.+)$/i);
            if (!cell || NO_PUBLIC_RELEASE.test(line)) continue;
            const file = cell[1]!.trim();
            const wikitext = cell[2]!;
            const boundary = wikitext.match(/<br\s*\/?>/i);
            const label = readWikiLabels(boundary ? wikitext.slice(0, boundary.index) : wikitext).trim();
            if (!label) continue;
            // Some titles have a link inside the label (e.g. a named Dog Days Executioner).
            const excerpt = nameKey(line).includes(nameKey(label)) ? line : `${line}\n${readWikiLabels(line)}`;
            yield { file, label, caption: boundary ? wikitext.slice(boundary.index! + boundary[0].length) : "", excerpt };
        }
    }
}

function readMarketBundle(page: WikiPageObservation | null) {
    const lead = page?.fullAcquisitionSections.find(({ heading }) => heading === "Lead")?.wikitext ?? "";
    const acquisition = page?.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition");
    if (!page || !acquisition) return null;
    const citation = wikiCitation(page, acquisition.heading);
    const infobox = lead.replace(/<!--[\s\S]*?-->/g, "").match(/^\{\{Skinbox\s*\r?\n([\s\S]*?)^\}\}/m)?.[1];
    if (!citation || !infobox || !/^\|\s*Acquisition\s*=\s*\[\[Market\]\]\s*$/im.test(infobox)) return null;
    const boxPrice = infobox.match(/^\|\s*Price\s*=\s*\{\{pc\|([\d,]+)\}\}\s*$/im)?.[1];
    const listing = acquisition.wikitext.split("\n").find((line) => !NO_PUBLIC_RELEASE.test(line)
        && /\bcan be (?:bought|purchased) from (?:the )?(?:\[\[Market\]\]|market) for \{\{pc\|[\d,]+\}\}/i.test(line));
    const price = listing?.match(/\{\{pc\|([\d,]+)\}\}/i)?.[1]?.replaceAll(",", "");
    if (!listing || !positiveInteger(Number(price)) || price !== boxPrice?.replaceAll(",", "")) return null;
    return { lead, infobox, listing, citation, locator: `${acquisition.locator} + Lead` };
}

interface PublicationQuote {
    citation: Citation;
    locator: string;
    excerpt: string;
}

// The corpus retains the revision fingerprint even when it omits these
// sections. The excerpts below were recovered from those exact raw oldids
// and checked against the corpus SHA-256, not against a live revision.
const ORBITER_DECORATION_PIN = ["Decorations/Orbiter Decorations", 2837042,
    "8e127de8033a2259af56a3d784635b5d5cf8d493d47ecb2264875842b7a81a45"] as const;
const KIM_GIFT_PIN = ["Kinemantik Instant Messenger", 2827213,
    "bcf4f7ab9b6d2fc6aa8308b76ae0866c396a59b0d9e8211963b24a617ce693f3"] as const;
const COLOR_PALETTES_PIN = ["Color Palettes", 2827106,
    "24b4232ea74707d20dfbb67ea15046551ba0882ca7775285c5ed7e69f493e7c3"] as const;
const NIGHTWAVE_OFFERINGS_PIN = ["Nightwave/Offerings", 2827162,
    "e839623e39eff4895d2d2548a0ccc079c6a9d2636695d50a67ea0d0923320c8a"] as const;
const ANIMATION_SET_PIN = ["Animation Set", 2818127,
    "8df022aa270f16a414720ec4d5c6c9420fdfa4066fb97daca4de8fcefcb8edc6"] as const;
const BRYSKO_MAIN_PIN = ["Brysko/Main", 2836930,
    "55178fef666755a4b921ee9daaee566d6e37221075458c0b8aca05e3c51373db"] as const;
const PRIME_LEGENDS_PIN = ["Prime Legends", 2835000,
    "5fe5eb9cb62431bbe5d9966ad85fb9fd3212aa8dc292f9dd3b268ffe8bbbc3e1"] as const;
const WARFRAME_ANIMATIONS = "Each Warframe has two of their own animation sets unlocked by default, '''Agile''' and '''Noble'''. As of {{ver|15}}, Animations sets of Warframes can be purchased for {{pc|50}} (with the exception of {{WF|Equinox}}'s sets, which are {{pc|35}}) to be used on other Warframes.";

function pinnedOmittedSection(getPage: PassBReleaseSources["getWikiPage"],
    [title, revid, sha256]: readonly [string, number, string], heading: string): Omit<PublicationQuote, "excerpt"> | null {
    const page = getPage && resolvedPage(title, getPage);
    const citation = page?.revid === revid && page.sha256 === sha256 ? wikiCitation(page, heading) : null;
    return citation ? { citation, locator: `${title}#${heading.replaceAll(" ", "_")}` } : null;
}

const DIRECTGIFTZ_INTRO = "The '''DIRECTGIFTZ''' store can be used to send gifts to each member of the Hex for a cost of {{Resource|Höllars}}. The Chemistry gain is reflected in the “Gift Sent” screen via a red heart symbol.";
const DIRECTGIFTZ_LIST = `File:Bicycle.png|'''KineBasik™ Bicycle'''<br/>For all your KineBasik™ bicycling needs!<br>'''Stock''': 1<br/>{{Resource|Höllars|80,000}}
File:Calculator.png|'''File-a-Style™ Deluxe Calculator'''<br/>File-a-Style™ Deluxe Calulator can now hold up to TWO previous functions in its memory, saving you precious time!<br>'''Stock''': 2<br/>{{Resource|Höllars|12,000}}
File:DigitalPhone.png|'''Kinemantik™ Digital Phone'''<br/>Kinemantik™ Digital Phones are guaranteed to have service absolutely everywhere!<br>'''Stock''': 4<br/>{{Resource|Höllars|12,000}}
File:FireExtinguisher.png|'''KineBasik™ Fire Extinguisher'''<br/>For all your KineBasik™ fire extinguishing needs!<br>'''Stock''': 2<br/>{{Resource|Höllars|15,000}}
File:FloodLight.png|'''KineMagik™ Party Light'''<br/>This KineMagik!™ kicking party light also doubles as a search light in instances of duress!<br>'''Stock''': 1<br/>{{Resource|Höllars|80,000}}
File:Highlighters.png|'''File-a-Style™ Highlighters'''<br/>File-a-Style™ brand highlighters come in an assorted colors. Pack of 50.<br>'''Stock''': 4<br/>{{Resource|Höllars|8,000}}
File:JerryCanSmall.png|'''KineBasik™ Gas Can (Small)'''<br/>For all your KineBasik™ smaller gas-carrying needs!<br>'''Stock''': 4<br/>{{Resource|Höllars|2,500}}
File:LunchBox.png|'''KineBasik™ Metal Lunchbox'''<br/>For all your KineBasik™ lunch carrying needs!<br>'''Stock''': 2<br/>{{Resource|Höllars|7,000}}
File:Mousepad.png|'''File-a-Style™ Mouse Pad'''<br/>With this set of 50 black mouse pads, your coworkers will thank you for not having to worry about any bright colors!<br>'''Stock''': 4<br/>{{Resource|Höllars|8,000}}
File:OfficePhone.png|'''File-a-Style™ Office Phone'''<br/>The File-a-Style™ Office Phone comes with nine hold lines for busy days, dial-out settings, and new digital voicemail features with TWO optional voice settings!<br>'''Stock''': 1<br/>{{Resource|Höllars|12,000}}
File:PackagedBoomBox.png|'''KineMagik!™ Boom Box'''<br/>The KineMagik!™ Boom Box is for when you want to make sure that the entire neighborhood shares in your tunes!<br>'''Stock''': 2<br/>{{Resource|Höllars|22,000}}
File:PackagedPortableTV.png|'''KineMagik!™ Portable TV'''<br/>Take your shows on the road with this KineMagik!™ portable TV with included tuner! <br>'''Stock''': 2<br/>{{Resource|Höllars|8,500}}
File:PartyHat.png|'''KineBasik™ Paper Party Hats'''<br/>For all your KineBasik™ Party needs!<br>'''Stock''': 4<br/>{{Resource|Höllars|22,000}}
File:PizzaBox.png|'''KineBasik™ Pizza Boxes'''<br/>For all your KineBasik™ pizza boxing needs! (Note: Pizza not included.)<br>'''Stock''': 2<br/>{{Resource|Höllars|22,000}}
File:StickyNotes.png|'''File-a-Style™ Sticky Notes'''<br/>File-a-Style™ Sticky Notes come in packages of 100 in assorted colors.<br>'''Stock''': 4<br/>{{Resource|Höllars|5,000}}`;

function indexDirectGiftz(getPage: PassBReleaseSources["getWikiPage"]) {
    const offers = new Map<string, GalleryListing>();
    const section = pinnedOmittedSection(getPage, KIM_GIFT_PIN, "Gifting");
    if (!section) return offers;
    for (const line of DIRECTGIFTZ_LIST.split("\n")) {
        const [, image, label] = /^File:(\w+\.png)\|'''([^']+)'''<br\/>.*<br>'''Stock''': [1-9]\d*<br\/>\{\{Resource\|Höllars\|[1-9][\d,]*\}\}$/.exec(line) ?? [];
        if (image && label) offers.set(nameKey(image), { ...section, label, excerpt: `${DIRECTGIFTZ_INTRO}\n${line}` });
    }
    return offers;
}

function giftRelease(identity: PassBReleaseIdentity, entry: ExportRow, offers: ReadonlyMap<string, GalleryListing>): PassBReleaseMatch | null {
    const leaf = /^\/Lotus\/Types\/Gameplay\/1999Wf\/Gifts\/(\w+)$/.exec(entry.path)?.[1];
    const label = entry.label.replaceAll("<RETRO_TM>", "");
    if (!leaf || entry.citation.section !== "ExportResources.json" || !nonsecret(entry.row) || !isPublished(entry.row, entry.citation.retrievedAtUtc)
        || entry.row.productCategory !== "MiscItems" || entry.row.parentName !== "/Lotus/Types/Items/MiscItems/ResourceItem"
        || nameKey(string(entry.row.name)) !== nameKey(`/Lotus/Language/Gifts/${leaf}`) || !exactName(identity, label)) return null;
    const image = nameKey(`/Lotus/Interface/Icons/StoreIcons/MiscItems/Gifts/${leaf}.png`);
    if (nameKey(string(entry.row.icon)) !== image) return null;
    const listing = offers.get(nameKey(`${leaf}.png`));
    if (!listing) return null;
    const spelling = listing.label.replaceAll("™", "");
    const listedName = leaf === "FloodLight" && spelling === "KineMagik Party Light" ? "KineMagik! Party Light"
        : leaf === "LunchBox" && spelling === "KineBasik Metal Lunchbox" ? "KineBasik Metal Lunch Box" : spelling;
    return nameKey(listedName) === nameKey(label) ? exportReleaseWithPublication(identity, entry, listing,
        "The exact gift matches the image and name in the dated DIRECTGIFTZ roster; this is a Höllars gift offer, not a general Market purchase.") : null;
}

const INCARNON_ADAPTERS = "/Lotus/Types/Items/MiscItems/IncarnonAdapters/";

function indexIncarnonRotation(getPage: PassBReleaseSources["getWikiPage"]) {
    const roster = new Map<string, PublicationQuote>();
    const page = getPage && resolvedPage("The Circuit", getPage);
    const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "The Steel Path Circuit");
    const citation = page && wikiCitation(page, "The Steel Path Circuit");
    const lines = section?.wikitext.split("\n");
    const selection = lines?.find((line) => line.startsWith("Players can select two of five [[Incarnon Genesis]] Adapters for the week as the Tier 5 and 10 rewards."));
    if (!section || !citation || !lines || !selection) return roster;
    for (const line of lines) {
        const label = /^\*\{\{Resource\|([^|{}]+ Incarnon Genesis)\}\} \(\{\{Weapon\|/.exec(line)?.[1];
        if (label && !NO_PUBLIC_RELEASE.test(line)) roster.set(label, { citation, locator: section.locator, excerpt: `${selection}\n${line}` });
    }
    return roster;
}

function adapterPublication(entry: ExportRow, roster: ReadonlyMap<string, PublicationQuote>): PublicationQuote | undefined {
    const type = /^(?:Primary|Secondary|Melee)\/(\w+IncarnonUnlocker)$/.exec(entry.path.slice(INCARNON_ADAPTERS.length))?.[1];
    if (!entry.path.startsWith(INCARNON_ADAPTERS) || !type || entry.citation.section !== "ExportResources.json"
        || entry.row.parentName !== `${INCARNON_ADAPTERS}BaseIncarnonUnlocker` || entry.row.name !== `/Lotus/Language/Weapons/${type}Name`
        || !nonsecret(entry.row) || !isPublished(entry.row, entry.citation.retrievedAtUtc)) return undefined;
    return roster.get(entry.label);
}

function isIncarnonInstallationRecipe(recipe: ExportRow, adapter: ExportRow): boolean {
    const { row } = recipe;
    const leaf = adapter.path.slice(adapter.path.lastIndexOf("/") + 1).replace(/Unlocker$/, "Blueprint");
    return recipe.path === `${INCARNON_ADAPTERS}UnlockerBlueprints/${leaf}` && row.resultType === adapter.path
        && row.hidden === true && row.excludeFromCodex === true && row.consumeOnUse === true && row.num === 1 && row.buildTime === 0
        && Array.isArray(row.ingredients) && row.ingredients.some((part) => part?.ItemType === adapter.path && part.ItemCount === 1);
}

const TENNO_CON_COSPLAY = `TennoCon2021CosplayTrophy.png|'''Tennocon 2021 - Clem's Choice Award'''
TennoCon2021CosplayBestTrophy.png|'''Tennocon 2021 - Best In Show Award'''
TennoCon2021CosplayFunniestTrophy.png|'''Tennocon 2021 - Ordis Punny Award'''
TennoCon2021CosplayWorkmanshipTrophy.png|'''Tennocon 2021 - Solaris Worksmanship Award'''
TennoCon2021CosplayPetTrophy.png|'''Tennocon 2021 - Master Teasonai Award'''
TennoCon2022CosplayTrophy.png|'''Tennocon 2022 - Clem's Choice Award'''
TennoCon2022CosplayBestTrophy.png|'''Tennocon 2022 - Best In Show Award'''
TennoCon2022CosplayFunniestTrophy.png|'''Tennocon 2022 - Ordis Punny Award'''
TennoCon2022CosplayWorkmanshipTrophy.png|'''Tennocon 2022 - Solaris Worksmanship Award'''
TennoCon2022CosplayPetTrophy.png|'''Tennocon 2022 - Master Teasonai Award'''
TennoCon2024CosplayTrophy.png|'''Tennocon 2024 - Floofy Cuteness Award'''
TennoCon2024CosplayBestTrophy.png|'''Tennocon 2024 - Orokin Gold Award'''
TennoCon2024CosplayFunniestTrophy.png|'''Tennocon 2024 - Ordis Punny Award'''
TennoCon2024CosplayWorkmanshipTrophy.png|'''Tennocon 2024 - Solaris Worksmanship Award'''
TennoCon2024CosplayPetTrophy.png|'''Tennocon 2024 - Master Teasonai Award'''
TennoCon2025CosplayFirstPlaceTrophy.png|'''TennoCon 2025 - 1st Place'''
TennoCon2025CosplaySecondPlaceTrophy.png|'''TennoCon 2025 - 2nd Place'''
TennoCon2025CosplayThirdPlaceTrophy.png|'''TennoCon 2025 - 3rd Place'''
TennoCon2025CosplayLotusChoiceTrophy.png|'''TennoCon 2025 - Lotus' Choice Award'''
TennoCon2025CosplayOrokinGoldTrophy.png|'''TennoCon 2025 - Orokin Gold Award'''
TennoCon2025CosplayOstronIngenuityTrophy.png|'''TennoCon 2025 - Ostron Ingenuity Award'''
TennoCon2025CosplayBestWorkmanshipTrophy.png|'''TennoCon 2025 - Solaris Workmanship Award'''
TennoCon2025CosplayBombasticTrophy.png|'''TennoCon 2025 - Bombastic Performance Award'''
TennoCon2026CosplayFirstPlaceTrophy.png|'''Tennocon 2026 - 1st Place'''
TennoCon2026CosplaySecondPlaceTrophy.png|'''Tennocon 2026 - 2nd Place'''
TennoCon2026CosplayThirdPlaceTrophy.png|'''Tennocon 2026 - 3rd Place'''
TennoCon2026CosplayLotusChoiceTrophy.png|'''TennoCon 2026 - Lotus' Choice Award'''
TennoCon2026CosplayOrokinGoldTrophy.png|'''TennoCon 2026 - Orokin Gold Award'''
TennoCon2026CosplayOstronIngenuityTrophy.png|'''TennoCon 2026 - Ostron Ingenuity Award'''
TennoCon2026CosplayBestWorkmanshipTrophy.png|'''TennoCon 2026 - Solaris Workmanship Award'''
TennoCon2026CosplayBombasticTrophy.png|'''TennoCon 2026 - Bombastic Performance Award'''`;
const TENNO_CON_ART = `TennoCon2021ArtTrophy.png|'''Tennocon 2021 - Art Award'''
TennoCon2022ArtTrophy.png|'''Tennocon 2022 - Art Award'''`;
const TENNO_VIP_DECORATIONS = `TennoVIP2025Deco.png|'''TennoVIP 2025 Decoration'''
TennoVIP2026Decoration.png|'''TennoVIP 2026 Decoration'''`;
const TENNO_CON_MERCH: Readonly<Record<string, [exportLabel: string, image: string, row: string]>> = {
    TennoCon2022MerchDisplay: ["Display - Tennocon 2022 Merch", "TennoCon2022MerchDisplay.png",
        "TennoCon2022MerchDisplay.png|'''[[TennoCon/2022|Display - Tennocon 2022 Merch]]''' <br>''Part of the TennoCon 2022 Merch Pack''"],
    Tennocon2025DigitalItemDisplay: ["Tennocon 2025 Pin Display", "Tennocon2025DigitalItemDisplay.png",
        "TennoCon2025DigitalItemDisplay.png|'''[[TennoCon/2025|Display - TennoCon 2025 Merch]]'''<br>''Part of the TennoCon 2025 Merch Pack''"],
    Tennocon2026DigitalItemDisplay: ["Tennocon 2026 Pin Display", "Tennocon2026DigitalItemDisplay.png",
        "TennoCon2026PinDisplay.png|'''[[TennoCon/2026|Display - TennoCon 2026 Merch]]'''<br>''Part of the TennoCon 2026 Merch Pack''"],
};
const TENNOTOBER_PREX = `Tennotober2023Prex.png|'''Tennotober 2023'''<br>Awarded for participating in [https://forums.warframe.com/topic/1366392-official-tennotober-2023-megathread/ Tennotober 2023]
Tennotober2024Prex.png|'''Tennotober 2024'''<br>Awarded for participating in [https://forums.warframe.com/topic/1412660-official-tennotober-2024-megathread/ Tennotober 2024]
Tennotober2025Prex.png|'''Tennotober 2025'''<br>Awarded for participating in [https://forums.warframe.com/topic/1469030-official-tennotober-2025-megathread/ Tennotober 2025]
Tennotober2026Prex.png|'''Tennotober 2026'''<br>Awarded for participating in [https://forums.warframe.com/topic/1523561-official-tennotober-2026-megathread/ Tennotober 2026]`;
const PRIME_NOGGLES: Readonly<Record<string, [icon: string, row: string]>> = {
    Baruuk: ["BobbleBaruukPrime.png", "NoggleBaruukPrime.png          |{{WF|Baruuk Prime}} Noggle"],
    Grendel: ["BobbleheadGrendelPrime.png", "NoggleGrendelPrime.png         |{{WF|Grendel Prime}} Noggle"],
};
const HEX_NOGGLE_ROSTER = `NoggleStatue-AmirBeckett.png             |[[Amir|Amir Beckett]] Noggle<br>''[[The_Hex_(Quest)#Finale|The Hex (Quest) Finale]]''
NoggleStatue-AoiMorohoshi.png            |[[Aoi|Aoi Morohoshi]] Noggle<br>''[[The_Hex_(Quest)#Finale|The Hex (Quest) Finale]]''
NoggleStatue-ArthurNightingale.png       |[[Arthur|Arthur Nightingale]] Noggle<br>''[[The_Hex_(Quest)#Finale|The Hex (Quest) Finale]]''
NoggleStatue-EleanorNightingale.png      |[[Eleanor|Eleanor Nightingale]] Noggle<br>''[[The_Hex_(Quest)#Finale|The Hex (Quest) Finale]]''
NoggleStatue-LeticiaGarcia.png           |[[Lettie|Leticia Garcia]] Noggle<br>''[[The_Hex_(Quest)#Finale|The Hex (Quest) Finale]]''
NoggleStatue-QuincyIsaacs.png            |[[Quincy|Quincy Isaacs]] Noggle<br>''[[The_Hex_(Quest)#Finale|The Hex (Quest) Finale]]''`;

interface TennoConAward extends GalleryListing {
    image: string;
}

function indexTennoConAwards(getPage: PassBReleaseSources["getWikiPage"]) {
    const awards = new Map<string, TennoConAward>();
    const pin = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "TennoCon");
    if (!pin) return awards;
    for (const [list, issued] of [
        [TENNO_CON_COSPLAY, "''Since 2021, TennoCon's Cosplay Contest has awarded unique decorations to the winners of each cosplay category:''"],
        [TENNO_CON_ART, "''Awarded to the featured finalists of TennoCon's Art Show.''"],
        [TENNO_VIP_DECORATIONS, "''Given to attendees of [[TennoCon#TennoVIP|TennoVIP]] events.''"],
    ] as const) for (const line of list.split("\n")) {
        const [file, caption] = line.split("|", 2);
        if (!file || !caption) continue;
        const label = readWikiLabels(caption);
        const image = file.replace(/^(TennoCon202[12])ArtTrophy\.png$/, "$1CosplayBaseTrophy.png")
            .replace(/^(TennoCon202[56]Cosplay)OstronIngenuityTrophy\.png$/, "$1OrokinIngenuityTrophy.png")
            .replace(/^TennoVIP2026Decoration\.png$/, "TennoVIP2026Deco.png");
        awards.set(nameKey(label), { ...pin, image, label, excerpt: `${issued}\n${line}` });
    }
    return awards;
}

function recoveredOrbiterDecoration(identity: PassBReleaseIdentity, entry: ExportRow | undefined, wfcd: Row | undefined,
    awards: ReadonlyMap<string, TennoConAward>, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const path = identity.gamePath;
    if (!identity.canonicalId.startsWith(`items:${SHIP_DECORATIONS}`) || wfcd?.type !== "Ship Decoration"
        || !exactName(identity, string(wfcd.name))) return null;
    const leaf = path.slice(SHIP_DECORATIONS.length);
    const icon = string(wfcd.imageName);
    if (!entry) {
        if (leaf === "TarotCardBrysko" && wfcd.name === "Brysko Prex" && wfcd.description === "The Last Frame of Fornax" && icon === "TarotCardBrysko.png") {
            const source = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "Prex");
            return source && release(identity, ORBITER_DECORATION_PIN[0], source.citation, source.locator, "Brysko Prex",
                "{{Table row/Prex|Brysko|image=Prex67Brysko.png|type=Warframe|ver=45.0|date=2026-12-09|source=Hidden pickup ([[Lastbloom Lounge]])|requirement=Not visible until you've mastered {{WF|Brysko}}}}\n\n[Exact inventory form: Brysko Prex]",
                { limitations: [`${path} is the matching decoration, not a differently named Prex, quest award, or vendor item.`] });
        }
        if (leaf === "LisetPropMafiaBloomDrone" && wfcd.name === "Kastellan Domestik Drone" && icon === "LisetPropMafiaBloomDrone.png") {
            const roster = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "Domestik Drone");
            const drone = publishedWikiLine(getPage, "Domestik Drone", /^Patch History$/, /^\* Reduced the SFX of the Kastellan Domestik Drone\.$/);
            return roster && drone && release(identity, "Domestik Drone", drone.citation, drone.locator, "Kastellan Domestik Drone", drone.excerpt,
                { limitations: [`${path} is the typed decoration. ${roster.citation.permanentUrl} (${roster.locator}, SHA-256 ${roster.citation.digest()}): KastellanDometikDrone.png|Kastellan<br>{{pc|100}}`] });
        }
        return null;
    }
    if (entry.citation.section !== "ExportResources.json" || entry.row.productCategory !== "ShipDecorations"
        || !isPublished(entry.row, entry.citation.retrievedAtUtc) || !exactName(identity, entry.label)
        || !string(entry.row.icon).endsWith(`/${icon}`)) return null;
    const asset = string(entry.row.deco).split("/").at(-1);
    const exactPath = `Exact inventory decoration: ${exportLocator(entry)} (${entry.citation.permanentUrl}).`;
    const label = nameKey(entry.label);
    const workmanship = /^TennoCon202[56]CosplayBestWorkmanshipTrophy$/.test(leaf)
        ? label.replace(/ - solaris worksmanship award$/, " - solaris workmanship award") : label;
    const award = awards.get(workmanship);
    if (award && award.image === icon && (asset === leaf && /^TennoCon202[12456]Cosplay\w*Trophy$/.test(leaf)
        || asset === `${leaf}Base` && /^TennoVIP202[56]Deco$/.test(leaf))) {
        return historicalRelease(workmanship !== label ? exportReleaseWithPublication(identity, entry, award,
            "The exact trophy image and year resolve the Worksmanship/Workmanship spelling difference.")
            : release(identity, ORBITER_DECORATION_PIN[0], award.citation, award.locator, award.label, award.excerpt,
                { limitations: [exactPath, "Awarded for this past event; not a standing Market offer."] }));
    }
    const merch = TENNO_CON_MERCH[leaf];
    if (merch && label === nameKey(merch[0]) && icon === merch[1] && (asset === leaf || asset === `${leaf}Deco`)) {
        const roster = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "TennoCon");
        if (roster) return historicalRelease(exportReleaseWithPublication(identity, entry, { ...roster,
            excerpt: `''Some TennoCon Merch packs came with redeemable [[codes]] for in-game items.''\n${merch[2]}` },
        "This is the matching physical-merch redemption display, not the distinct Digital Pack display."));
    }
    const year = /^TarotCard(202[3-6])Tennotober$/.exec(leaf)?.[1];
    if (year && icon === `${leaf}.png` && asset === `TarotCardTennotober${year}Deco` && entry.label === `Tennotober ${year} Prex`) {
        const roster = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "Prex");
        const line = TENNOTOBER_PREX.split("\n").find((candidate) => candidate.startsWith(`Tennotober${year}Prex.png|`));
        if (roster && line) return historicalRelease(exportReleaseWithPublication(identity, entry, { ...roster, excerpt: line },
            "The named year and Prex form match the participation award; an adjacent year's card is distinct."));
    }
    const frame = /^(Baruuk|Grendel)PrimeBobbleHead$/.exec(leaf)?.[1];
    const prime = frame && PRIME_NOGGLES[frame];
    if (prime && icon === prime[0] && asset === `Bobblehead${frame}Prime` && entry.label === `Noggle Statue - ${frame} Prime`) {
        const roster = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "Noggles");
        if (roster) return exportReleaseWithPublication(identity, entry, { ...roster,
            excerpt: `[[Prime]] Warframe noggles can only be obtained by purchasing their respective [[Prime Access]] or [[Prime Vault]] pack or by purchasing them individually from [[Varzia]] during the [[Prime Resurgence]] event.\n${prime[1]}` },
        "The published Prime Noggle roster names this exact version. It does not establish a current rotation or release of another Prime frame's Noggle.");
    }
    const member = /^Hex(Amir|Aoi|Arthur|Eleanor|Lettie|Quincy)BobbleHead$/.exec(leaf)?.[1];
    if (member && asset === `BobbleheadHex${member}` && icon === `${asset}.png` && entry.label.startsWith(`Noggle Statue - ${member} `)) {
        const roster = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "Noggles");
        const line = HEX_NOGGLE_ROSTER.split("\n").find((row) => row.includes(`[[${member}|`));
        const finale = publishedWikiLine(getPage, "The Hex (Quest)", /^Finale$/,
            /^The player will receive an inbox message from Arthur .* awarding The Hex Noggle Collection\.$/);
        if (roster && line && finale) return exportReleaseWithPublication(identity, entry, { ...roster, excerpt: line },
            `Part of the explicitly awarded collection: ${finale.citation.permanentUrl} (${finale.locator}, SHA-256 ${finale.citation.digest()}): ${finale.excerpt}`);
    }
    if (leaf === "LisetPropCleaningDroneDaybreak" && entry.label === "Domestik Daybreak Drone" && asset === `${leaf}Deco`) {
        const gift = publishedWikiLine(getPage, "Tactical Alert/Archive", /^Lead$/, /^:''Attached: Domestik Daybreak Drone''$/);
        const table = resolvedPage("Domestik Drone", getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "Drones");
        const row = table?.wikitext.match(/^\| \[\[File:DomestikDaybreakDrone\.png\|90px\]\]<br>Domestik Daybreak Drone\r?\n\| ''The drone polishes the Orbiter's floors to luminous brilliance\.''\r?\n\| \[\[Dog Days\]\] 2026 Reward$/m)?.[0];
        if (gift && row && wfcd.description === "This drone polishes the Orbiter's floors to luminous brilliance.") {
            return historicalRelease(release(identity, "Tactical Alert/Archive", gift.citation, gift.locator, entry.label, gift.excerpt,
                { limitations: [exactPath, "The archived Dog Days 2026 message attaches this drone, not one of the other event variants."] }));
        }
    }
    if (leaf === "Plushies/PlushySnake" && entry.label === "Charming Snake Floof" && icon === "PlushySnake.png" && asset === "PlushySnakeDeco") {
        const roster = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "Floofs");
        if (roster) return exportReleaseWithPublication(identity, entry, { ...roster,
            excerpt: "''Available in the [[Market]] during [[Lunar New Year]] celebrations:''\nCharmingSnakeFloof.png|[[Lunar New Year|Charming Snake]]<br>{{pc|35}}" },
        "The priced recurring Lunar New Year Market floof is the snake, not another zodiac floof or a preloaded future cosmetic.");
    }
    return null;
}

function publisherAnnouncement(section: string, locator: string, url: string, sha256: string, retrievedAtUtc: string, excerpt: string): PublicationQuote {
    return { locator, excerpt, citation: { provider: "de_official", section, url, permanentUrl: url, revision: `sha256:${sha256}`,
        retrievedAtUtc, digest: () => sha256, upstreamLineage: { originFamily: "de_official_primary" } } };
}

const FALSE_PROFIT_OFFERINGS = publisherAnnouncement("HERE'S WHAT YOU'LL NEED TO DO", "Operation False Profit#Before entering a Mission",
    "https://www.warframe.com/en/news/operation-false-profit-0", "2901bbacc21324f1e64aba21c4741cdaf30c57669d624a700f8da64771f27a02", "2026-12-25T23:47:41.177Z",
    "Blueprints for three Void Offerings are available in the Market: Humble Void Offering (1,000 Credits), Faithful Void Offering (10,000 Credits) and Passionate Void Offering (100,000 Credits).");
const STALKER_FLOOF_SALES = publisherAnnouncement("Quest to Conquer Cancer 2025 Wrap Up", "Quest to Conquer Cancer 2025 Wrap Up#In-game floof sales",
    "https://www.warframe.com/en/news/quest-to-conquer-cancer-2025-wrap-up", "098e2c9a2273773a90eb02fb17607dcfcca432be053a8c1ae7f05049f028015c", "2026-12-25T23:47:24.550Z",
    "After you'd purchased 40,000 Protector Stalker Floofs in-game, Digital Extremes donated an additional $10,000 CAD.");
const TENNOGEN_INBOX = publisherAnnouncement("TennoGen 10 Year Anniversary Celebration and Sale", "TennoGen 10 Year Anniversary Celebration and Sale#TennoGen Anniversary Sigil Inbox",
    "https://www.warframe.com/en/news/tennogen-10-year-anniversary-celebration-and-sale", "f0ca08c47ccb90ccc18ccafcdf37dc34be8a50c42fe3ea03f6540a3eec5e4616", "2026-12-26T01:28:10.906Z",
    "In your Inbox you'll find the TennoGen Decennial Sigil, Glyph, and Emblem as free Rewards.");
const ACHIEVEMENT_CONTEST_WINNERS = publisherAnnouncement("Achievement Contest Winners", "Achievement Contest Winners#Dedication to the Cause",
    "https://www.warframe.com/en/news/achievement-contest-winners", "8fd2798b07162d0a59960e0b99fe1db4120a0a4b975bf48736ce98486ab42b3f", "2026-12-25T04:03:43.462Z",
    "Bioreaper911 - Dedication to the Cause: Reach the highest rank of any Syndicate.\nThese Achievements are now in game -- and won't be retroactively unlocked -- so log in and get them now!");
const TENNOBAUM_2026_DELIVERY = publisherAnnouncement("Tennobaum 2026", "Tennobaum 2026#Unlock Rewards",
    "https://www.warframe.com/en/tennobaum", "d5da625cdf1dfb2bda5f914c5ce7462c251e7dcdfcc30b7a732ed2e34040b44f", "2026-12-26T01:27:19.170Z",
    "Rewards will be distributed via in-game Inbox once milestones are met. Make sure to log in after the event ends to claim your items!");
const TENNOBAUM_SCHEDULE: Readonly<Record<string, [name: string, notice: string]>> = {
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumBryskoGlyph": ["Community Tennobaum Brysko Glyph", "The wintry Thornbak Solstice Skin and Community Tennobaum Brysko Glyph"],
    "/Lotus/Upgrades/Skins/Promo/Seasonal/Tennobaum2026ThornbakSkin": ["Thornbak Solstice Skin", "The wintry Thornbak Solstice Skin and Community Tennobaum Brysko Glyph"],
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumFormaGlyph": ["Community Tennobaum Forma Cookie Glyph", "The frosty Kompressa Solstice Skin and Community Tennobaum Forma Cookie Glyph"],
    "/Lotus/Upgrades/Skins/Promo/Seasonal/Tennobaum2026KompressaSkin": ["Kompressa Solstice Skin", "The frosty Kompressa Solstice Skin and Community Tennobaum Forma Cookie Glyph"],
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumAlbrechtGlyph": ["Community Tennobaum Albrecht Glyph", "The Furax Solstice Skin and Community Tennobaum Albrecht Glyph"],
    "/Lotus/Upgrades/Skins/WinterSolstice/Tennobaum2026Furax": ["Furax Solstice Skin", "The Furax Solstice Skin and Community Tennobaum Albrecht Glyph"],
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumGiftGlyph": ["Community Tennobaum Gift Glyph", "The Sigma Solstice Armor Set and Community Tennobaum Gift Glyph"],
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumLaryndeGlyph": ["Community Tennobaum Larynde Glyph", "The festive Mistelsprigg Signa and Community Tennobaum Larynde Glyph"],
};

function scheduledTennobaumReward(identity: PassBReleaseIdentity, item: Row | undefined, itemCitation: Citation | null): PassBReleaseMatch | null {
    const schedule = TENNOBAUM_SCHEDULE[identity.gamePath];
    let label = schedule?.[0];
    let notice = schedule?.[1];
    let member = "";
    const armor = /^\/Lotus\/Upgrades\/Skins\/Armor\/RailjackArmor\/Tennobaum2026Railjack([ACL])Armor$/.exec(identity.gamePath)?.[1];
    const slot = armor === "A" ? "Shoulder" : armor === "C" ? "Chest" : armor === "L" ? "Leg" : null;
    if (slot && item && itemCitation && item.type === "Skin" && item.imageName === `Tennobaum2026Railjack${armor}Armor.png`
        && item.name === `Sigma Series Solstice ${slot} Plate`) {
        label = string(item.name);
        notice = "The Sigma Solstice Armor Set and Community Tennobaum Gift Glyph";
        member = `\n\n[Exact set member: ${itemCitation.permanentUrl}, SHA-256 ${itemCitation.digest()}]\n${fields(identity.gamePath, item, ["uniqueName", "name", "imageName"])}`;
    }
    if (!label || !notice || !exactName(identity, label)) return null;
    const { citation, locator, excerpt } = TENNOBAUM_2026_DELIVERY;
    const source = "Tennobaum 2026";
    const record = recordFor(identity, source, citation, locator, label,
        `${notice} will be unlocked for the entire Warframe community and sent to your in-game Inbox on January 6.\n\n${excerpt}${member}`,
        ["January 6, 2027 is the publisher's scheduled inbox delivery, not confirmation of receipt or permanent exclusion."], "supports_identity_only");
    return record ? { kind: "unreleased_unverified", source, record, reason: "Digital Extremes scheduled this Tennobaum inbox reward for January 6, 2027; the pinned announcement does not establish prior distribution." } : null;
}

function lunarPreload(identity: PassBReleaseIdentity, item: Row | undefined, citation: Citation | null): PassBReleaseMatch | null {
    const spec = PRELOADED_LUNAR_ASSETS[identity.gamePath];
    if (!spec || !item || !citation || citation.retrievedAtUtc >= "2027-01-01") return null;
    const [type, image] = spec;
    const label = string(item.name);
    if (item.type !== type || item.imageName !== image || item.codexSecret !== true || !exactName(identity, label)
        || !/(?:Lunar Renewal|Year of the Ram)/i.test(string(item.description))) return null;
    const source = "All.json:preloaded";
    const record = recordFor(identity, source, citation, `All.json#${identity.gamePath}`, label,
        fields(identity.gamePath, item, ["uniqueName", "name", "codexSecret", "type", "imageName", "description"]),
        ["Hidden, dated metadata is not a published release or evidence of permanent exclusion."], "supports_identity_only");
    return record ? { kind: "unreleased_unverified", source, record,
        reason: "The pinned snapshot contains a hidden Year of the Ram record, not evidence of public distribution." } : null;
}

function historicalRelease(proof: PassBReleaseMatch | null, retirement?: Extract<PassBReleaseMatch, { kind: "released" }>["retirement"]): PassBReleaseMatch | null {
    return proof?.kind === "released" ? { ...proof, record: { ...proof.record, evidenceRole: "historical_only" }, retirement } : null;
}

function publishedWikiLine(
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, title: string, headings: RegExp, statement: RegExp,
): PublicationQuote | null {
    const page = resolvedPage(title, getPage);
    if (!page) return null;
    for (const section of page.fullAcquisitionSections) {
        if (!headings.test(section.heading)) continue;
        const line = section.wikitext.split("\n").find((line) => statement.test(line));
        if (!line) continue;
        const citation = wikiCitation(page, section.heading);
        if (citation) return { citation, locator: section.locator, excerpt: line.trim() };
    }
    return null;
}

function publicationReference({ citation, locator, excerpt }: PublicationQuote): string {
    return `${citation.permanentUrl} (${locator}, SHA-256 ${citation.digest()}): ${excerpt}`;
}

function exportReleaseWithPublication(identity: PassBReleaseIdentity, entry: ExportRow, publication: PublicationQuote, reason: string) {
    const excerpt = rawExportRow(entry);
    if (!excerpt) return null;
    // The path is the exact verbatim entity in this document. Cite the
    // separate distribution passage as corroboration, not as export bytes.
    const label = identity.gamePath;
    return release(identity, entry.citation.section, entry.citation, exportLocator(entry), label, excerpt,
        { alias: label, limitations: [`${reason} ${publicationReference(publication)}`] });
}

function retiredExportRelease(identity: PassBReleaseIdentity, entry: ExportRow, publication: PublicationQuote,
    retirement: NonNullable<Extract<PassBReleaseMatch, { kind: "released" }>["retirement"]>, limitation: string): PassBReleaseMatch | null {
    const row = rawExportRow(entry);
    if (!row) return null;
    return historicalRelease(release(identity, publication.locator.split("#", 1)[0]!, publication.citation, publication.locator, entry.path,
        `${publication.excerpt}\n\n[Exact retired recipe: ${entry.citation.permanentUrl}, SHA-256 ${entry.citation.digest()}]\n${row}`,
        { alias: entry.path, limitations: [limitation] }), retirement);
}

function koumeiAuxiliaryRelease(identity: PassBReleaseIdentity, item: Row, skin: Row, itemPin: Citation,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const label = "Koumei Enshoujo Fringes";
    if (item.name !== label || item.type !== "Skin" || item.description !== "Koumei Enshoujo's signature embellishments."
        || item.imageName !== "KoumeiDeluxeSkin.png" || !nonsecret(item) || skin.name !== "Koumei Enshoujo Skin"
        || skin.type !== "Skin" || skin.imageName !== item.imageName || !nonsecret(skin)) return null;
    const title = "Koumei Enshoujo Skin";
    const sale = publishedWikiLine(getPage, title, /^Acquisition$/,
        /^The '''\{\{Cosmetic\|\{\{PAGENAME\}\}\}\}''' is available in the \[\[Market\]\] for \{\{pc\|165\}\}, or as part of the \[\[Koumei Enshoujo Collection\]\] for \{\{pc\|335\}\},/);
    const history = resolvedPage(title, getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
    const launch = /^\{\{ver\|45\}\}\r?\n\*Introduced$/m.exec(history?.wikitext ?? "")?.[0];
    return sale && launch ? release(identity, title, sale.citation, sale.locator, label,
        `${sale.excerpt}\n${launch}\n\n[Exact auxiliary in the pinned item export, SHA-256 ${itemPin.digest()}]\n${fields(identity.gamePath, item, ["name", "description", "imageName"])}`, {
            limitations: ["The release is of the Enshoujo appearance, which includes its signature embellishments. The quoted Market prices are for the skin and collection, not a separate Fringes offer."],
        }) : null;
}

const SPECTER_REGIMENTS: Readonly<Record<string, string>> = {
    "/Lotus/Types/Game/SpectreArmies/BronzeSpectreArmy": "Vapor Specter Regiment",
    "/Lotus/Types/Game/SpectreArmies/SilverSpectreArmy": "Phase Specter Regiment",
    "/Lotus/Types/Game/SpectreArmies/GoldSpectreArmy": "Force Specter Regiment",
    "/Lotus/Types/Game/SpectreArmies/PlatinumSpectreArmy": "Cosmic Specter Regiment",
};

function retiredSpecterRegiment(identity: PassBReleaseIdentity, entry: ExportRow,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const label = SPECTER_REGIMENTS[entry.path];
    if (!label || entry.label !== label || entry.citation.section !== "ExportResources.json"
        || entry.row.parentName !== "/Lotus/Types/Game/SpectreArmyItem") return null;
    const title = "Specter Regiment";
    const formation = publishedWikiLine(getPage, title, /^Lead$/,
        /^Completed Specters can be donated to a clan in order to create '''Specter Regiments'''\. This is done by using one of the stations in \[\[Orokin Lab\]\]\./);
    const exactRegiment = publishedWikiLine(getPage, title, /^Lead$/,
        new RegExp(`^The '''${escapeRegExp(label)}''' is an army composed of `));
    const patchHistory = resolvedPage(title, getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
    const introduction = /^\{\{ver\|14\}\}\r?\n\*Introduced\.$/m.exec(patchHistory?.wikitext ?? "")?.[0];
    const retirement = publishedWikiLine(getPage, "Research/Orokin Lab", /^Solar Rail Research$/,
        /^Prior to the removal of \[\[Solar Rail Conflict\]\]s, Solar Rails and Specter Regiments were available for research\. \{\{ver\|16\}\} set all Dark Sectors under armistice, preventing clans from researching these items\. \{\{ver\|29\.10\}\} formally removed these items from the research menu\.$/);
    if (!formation || !exactRegiment || !patchHistory || !introduction || !retirement) return null;
    const distributionAnchor = "Update 14";
    return historicalRelease(release(identity, title, formation.citation, formation.locator, label,
        `${formation.excerpt}\n${exactRegiment.excerpt}\n\n[${patchHistory.locator}: ${distributionAnchor}]\n${introduction}\n\n[End of research: ${publicationReference(retirement)}]`, {
            limitations: ["The clan created the regiment from completed Specters. This does not establish an award of the regiment into a player's personal inventory."],
        }), { distributionAnchor, retiredUpdate: "Update 16 (Dark Sectors armistice)" });
}

function retiredJordasUnlock(getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PublicationQuote | null {
    const title = "Junction";
    const page = resolvedPage(title, getPage);
    const patchHistory = page?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
    const citation = page && patchHistory && wikiCitation(page, patchHistory.heading);
    const removed = /^\{\{ver\|Specters of the Rail 1\}\}\r?\n\*Removed the Natah and The Jordas Precept quests from Junctions as these are given out through server rewards\./m.exec(patchHistory?.wikitext ?? "")?.[0];
    const granted = publishedWikiLine(getPage, "The Jordas Precept", /^Walkthrough$/,
        /^\{\{Spoiler\|Please finish the quest before proceeding\.\}\}The quest is automatically acquired after the player completes the \[\[Pluto\]\]-\[\[Eris\]\] \[\[Junction\]\], which will prompt the following message to be sent to their inbox:$/);
    return citation && patchHistory && removed && granted ? { citation, locator: patchHistory.locator,
        excerpt: `${removed}\n\n[Direct quest grant: ${publicationReference(granted)}]` } : null;
}

function legacyMercenaryRelease(identity: PassBReleaseIdentity, rows: PassBReleaseSources["challengeRows"], dictionary: Row,
    getPage: PassBReleaseSources["getWikiPage"]): PassBReleaseMatch | null {
    const path = "/Lotus/Types/Challenges/Mercenary";
    const label = "Mercenary";
    const old = rows?.Mercenary;
    const current = rows?.Mercenary2;
    if (!getPage || identity.gamePath !== path || !exactName(identity, label) || old?.uniqueName !== path || old.hidden === true
        || current?.uniqueName !== `${path}2` || current.hidden === true
        || ![old, current].every((row) => localized(row.name, dictionary) === label
            && localized(row.description, dictionary) === "Earn Battle Pay from 5 unique Invasions.")
        || old.requiredCount !== 100_000 || old.progressIndicatorFreq !== 0 || current.requiredCount !== 5 || current.progressIndicatorFreq === 0) return null;
    const patch = publishedWikiLine(getPage, "Update 15", /^Lead$/,
        /^\*Fixed several broken Achievements: Dark Sectors, Mercenary, Shield Saver, and Martial Prowess challenges and any other challenge configured to not show incremental progress never could be unlocked\.$/);
    return patch && historicalRelease(release(identity, "Update 15", patch.citation, patch.locator, label, patch.excerpt, {
        limitations: [`The exact ${path} tracker has requiredCount=100000 and progressIndicatorFreq=0. The five-invasion tracker has a different counter and is not the achievement identified by this fix.`],
    }));
}

function dedicationToTheCauseRelease(identity: PassBReleaseIdentity, rows: PassBReleaseSources["challengeRows"], dictionary: Row): PassBReleaseMatch | null {
    const path = "/Lotus/Types/Challenges/DedicationToTheCause";
    const label = "Dedication to the Cause";
    const row = rows?.DedicationToTheCause;
    if (identity.gamePath !== path || !exactName(identity, label) || row?.uniqueName !== path || row.hidden === true
        || localized(row.name, dictionary) !== label
        || localized(row.description, dictionary) !== "Reach the highest rank of any Syndicate") return null;
    const { citation, locator, excerpt } = ACHIEVEMENT_CONTEST_WINNERS;
    return historicalRelease(release(identity, "DE Achievement Contest Winners", citation, locator, label, excerpt, {
        limitations: ["This 2015 Digital Extremes announcement establishes prior in-game release with the exact objective; it does not establish current platform availability."],
    }));
}

function archivedNightwaveDecoration(identity: PassBReleaseIdentity, entry: ExportRow, getPage: PassBReleaseSources["getFandomPage"]): PassBReleaseMatch | null {
    const label = "Kinetic Siphon Trap Decoration";
    if (!getPage || entry.path !== `${SHIP_DECORATIONS}KineticSiphonTrapLiset` || entry.label !== label || !exactName(identity, label)
        || entry.citation.section !== "ExportResources.json" || entry.row.productCategory !== "ShipDecorations"
        || !string(entry.row.deco).endsWith("/KineticSiphonTrapLisetDeco") || !string(entry.row.icon).endsWith("/KineticSiphonTrapLiset.png")) return null;
    const offer = publishedWikiLine(getPage, "Nightwave/Offerings", /^Lead$/,
        /^KineticSiphonTrapDeco\.png\s*\|link=\s*\|\[\[Kinetic Siphon Trap\]\] \[\[Orbiter#Decorations\|Decoration\]\]<br>\{\{Nc\|40\}\}$/);
    return offer && release(identity, "Nightwave/Offerings", offer.citation, `${offer.locator} (Decorations)`, label,
        `${offer.excerpt}\n${readWikiLabels(offer.excerpt)}`, { limitations: [
            `This archive records the 40-Cred offer for ${exportLocator(entry)} (${entry.citation.permanentUrl}), not the consumable Gear or a claim about the current rotation.`,
        ] });
}

function officialDropQuote(corpus: PassBReleaseSources["officialDrops"], row: DeOfficialDropRowObservation): PublicationQuote | null {
    const pin = corpus?.getDeManifest()?.dropTables;
    if (pin?.status !== "ok" || !pin.sha256 || !SHA256.test(pin.sha256) || !UTC_TIMESTAMP.test(pin.retrievedAtUtc)) return null;
    const url = pin.finalUrl ?? pin.requestedUrl;
    if (pin.requestedUrl !== "https://www.warframe.com/droptables") return null;
    const citation: Citation = { provider: "de_official", section: row.section, url: pin.requestedUrl, permanentUrl: url,
        revision: `sha256:${pin.sha256}`, retrievedAtUtc: pin.retrievedAtUtc, digest: () => pin.sha256!,
        upstreamLineage: { originFamily: "de_official_primary" } };
    return { citation, locator: row.locator, excerpt: quotePassBOfficialRow(row) };
}

function officialReleaseQuote(corpus: PassBReleaseSources["officialDrops"], label: string): PublicationQuote | null {
    const row = corpus?.findDeDropRowsByItem(label).find((row) => nameKey(row.itemName) === nameKey(label)
        && (row.chanceFraction ?? 0) > 0 && !NO_PUBLIC_RELEASE.test(row.sourceHeader));
    return row ? officialDropQuote(corpus, row) : null;
}

function officialComponentRelease(identity: PassBReleaseIdentity, entry: ExportRow, pe: ExportIndex,
    recipesByResult: ReadonlyMap<string, ExportRow[]>, official: PassBReleaseSources["officialDrops"]): PassBReleaseMatch | null {
    if (!/^\/Lotus\/Types\/Recipes\/(?:WarframeRecipes\/(?:[^/]+\/)?[^/]+Component|Weapons\/WeaponParts\/[^/]+)$/.test(entry.path)
        || entry.citation.section !== "ExportResources.json" || !nonsecret(entry.row) || !isPublished(entry.row, entry.citation.retrievedAtUtc)
        || !exactName(identity, entry.label) || pe.namePaths.get(lookupKey(entry.label))?.size !== 1) return null;
    const recipes = recipesByResult.get(nameKey(entry.label));
    const recipe = recipes?.length === 1 ? recipes[0] : undefined;
    if (!recipe || recipe.row.resultType !== entry.path || !nonsecret(recipe.row) || !isPublished(recipe.row, recipe.citation.retrievedAtUtc)
        || recipe.row.consumeOnUse !== true || recipe.row.num !== 1 || !positiveInteger(recipe.row.buildTime)) return null;
    const award = officialReleaseQuote(official, `${entry.label} Blueprint`);
    return award && exportReleaseWithPublication(identity, entry, award,
        `Exact output of ${exportLocator(recipe)} (${recipe.citation.permanentUrl}); the payout is the blueprint, not this finished component.`);
}

const NESTED_WARFRAME_COMPONENT = /^(\/Lotus\/Types\/Recipes\/WarframeRecipes\/([^/]+)\/\2)(Chassis|Helmet|Systems)Component$/;
const OFFICIAL_RECIPES_FILE = "ExportRecipes_en.json";

type OfficialRecipeIndex = { byPath: ReadonlyMap<string, Row>; citation: Citation };

function indexOfficialRecipes(source: PinnedOfficialRecipes | undefined): OfficialRecipeIndex | null {
    if (!source || !/^https:\/\/content\.warframe\.com\/PublicExport\/Manifest\/ExportRecipes_en\.json![\w+-]+$/.test(source.sourceUrl)
        || !UTC_TIMESTAMP.test(source.retrievedAtUtc) || createHash("sha256").update(source.text).digest("hex") !== source.sha256) return null;
    const rows = object(JSON.parse(source.text))?.ExportRecipes;
    if (!Array.isArray(rows) || rows.length !== source.recipeCount) return null;
    const byPath = new Map<string, Row>();
    for (const raw of rows) {
        const row = object(raw);
        const path = string(row?.uniqueName);
        if (!row || !path.startsWith("/Lotus/") || byPath.has(path)) return null;
        byPath.set(path, row);
    }
    const citation: Citation = {
        provider: "public_export", section: OFFICIAL_RECIPES_FILE, url: source.sourceUrl, permanentUrl: source.sourceUrl,
        revision: `sha256:${source.sha256}`, retrievedAtUtc: source.retrievedAtUtc, digest: () => source.sha256,
        upstreamLineage: { originFamily: "de_public_export_primary" },
    };
    return { byPath, citation };
}

/** Newer nested frame recipes can be published by DE before the client-derived mirror contains them. */
function nestedWarframeComponentRelease(identity: PassBReleaseIdentity, recipes: OfficialRecipeIndex,
    items: ReadonlyMap<string, Row[]>, officialDrops: PassBReleaseSources["officialDrops"]): PassBReleaseMatch | null {
    const component = NESTED_WARFRAME_COMPONENT.exec(identity.gamePath);
    if (!component) return null;
    const [, stem, , slot] = component;
    const blueprintPath = `${stem}${slot}Blueprint`;
    const recipe = recipes.byPath.get(blueprintPath);
    if (!recipe || !nonsecret(recipe) || recipe.resultType !== identity.gamePath
        || recipe.consumeOnUse !== true || recipe.num !== 1 || !positiveInteger(recipe.buildTime)) return null;
    const frameRecipe = recipes.byPath.get(`${stem}Blueprint`);
    if (!Array.isArray(frameRecipe?.ingredients) || !frameRecipe.ingredients.some((row) => object(row)?.ItemType === identity.gamePath)) return null;
    const frames = items.get(string(frameRecipe.resultType));
    const frame = frames?.length === 1 ? frames[0] : undefined;
    const part = slot === "Helmet" ? "Neuroptics" : slot;
    if (frame?.type !== "Warframe" || !nonsecret(frame) || !Array.isArray(frame.components)
        || !frame.components.some((raw) => {
            const component = object(raw);
            return component?.uniqueName === identity.gamePath && component.name === part && nonsecret(component);
        })) return null;
    const label = `${string(frame.name)} ${part}`;
    if (!string(frame.name) || !exactName(identity, label)) return null;
    const award = officialReleaseQuote(officialDrops, `${label} Blueprint`);
    return award && release(identity, OFFICIAL_RECIPES_FILE, recipes.citation, `${OFFICIAL_RECIPES_FILE}#${blueprintPath}`,
        identity.gamePath, JSON.stringify(recipe), { alias: identity.gamePath, limitations: [
            `This exact recipe produces the finished ${label}; the published payout is its blueprint. ${publicationReference(award)}`,
        ] });
}

function fornaxComponentPublication(identity: PassBReleaseIdentity, exactItems: readonly Row[], owners: ReadonlyMap<string, string | null>,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const part = /^\/Lotus\/Types\/Recipes\/Weapons\/WeaponParts\/(SentBryskoShotgun|SentEntTonfa)(Barrel|Receiver|Stock|Blade|Handle)$/.exec(identity.gamePath);
    if (!part || exactItems.length !== 1) return null;
    const [, parent, slot] = part;
    const weapon = parent === "SentBryskoShotgun" ? "Vondar" : "Dabormu";
    if (!(weapon === "Vondar" ? /^(?:Barrel|Receiver|Stock)$/ : /^(?:Blade|Handle)$/).test(slot!)) return null;
    const label = `${weapon} ${slot}`;
    const blueprint = `${label} Blueprint`;
    const item = exactItems[0]!;
    if (!exactName(identity, label) || owners.get(lookupKey(label)) !== identity.canonicalId
        || item.name !== slot || item.description !== "A weapon-crafting component." || item.codexSecret !== false
        || !Array.isArray(item.drops) || !item.drops.some((drop) => object(drop)?.type === blueprint)) return null;
    const offer = publishedWikiLine(getPage, "Vyathan", /^Offerings$/,
        new RegExp(`^\\{\\{SynOfferBox\\|${slot}\\.png\\|${weapon}\\|${blueprint}\\|[1-9][\\d,]*\\|[^|}]*\\}\\}$`));
    const award = publishedWikiLine(getPage, weapon, /^Characteristics$/,
        new RegExp(`^Alternatively,? ${weapon}'s blueprints can be purchased from \\[\\[Vyathan\\]\\].*(?:each component blueprint|barrel, receiver and stock blueprints)\\.$`));
    if (!offer || !award) return null;
    return release(identity, "Vyathan", offer.citation, offer.locator, label, offer.excerpt,
        { limitations: [`The exact crafted part is ${identity.gamePath}; the vendor sells only its blueprint. ${award.citation.permanentUrl} (${award.locator}, SHA-256 ${award.citation.digest()}): ${award.excerpt}`] });
}

function archivedRelicRefinement(identity: PassBReleaseIdentity, items: ReadonlyMap<string, Row[]>, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const base = "/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeA";
    const grades = { Silver: "Exceptional", Gold: "Flawless", Platinum: "Radiant" } as const;
    if (!identity.gamePath.startsWith(base)) return null;
    const key = identity.gamePath.slice(base.length);
    if (!Object.hasOwn(grades, key)) return null;
    const grade = grades[key as keyof typeof grades];
    const label = `Meso V20 ${grade}`;
    if (!exactName(identity, label)) return null;
    const current = items.get(identity.gamePath);
    const intact = items.get(`${base}Bronze`);
    if (current?.length !== 1 || intact?.length !== 1 || current[0]?.name !== label || intact[0]?.name !== "Meso V20 Intact"
        || ![current[0], intact[0]].every((row) => row.type === "Relic" && row.vaulted === true && row.codexSecret === true && Array.isArray(row.rewards) && row.rewards.length === 6)) return null;
    const publication = publishedWikiLine(getPage, "Meso V20", /^Patch History$/,
        /^\*\* Meso V20 included a rare component .+ If you acquired any Meso V20 Relics, you can keep them!$/);
    const mechanic = publishedWikiLine(getPage, "Void Relic", /^Refinement$/,
        /^With Void Traces, players can use the Orbiter's refinement function to upgrade a single relic from "Intact" to "Exceptional" \(25 traces\), "Flawless" \(50 traces\), or "Radiant" \(100 traces\)\./);
    if (!publication || !mechanic) return null;
    return release(identity, "Meso V20 refinement", publication.citation, publication.locator, label,
        `${publication.excerpt}\n\n[${mechanic.locator}, ${mechanic.citation.permanentUrl}, sha256:${mechanic.citation.digest()}]\n${mechanic.excerpt}\n\n[Exact refinement: ${label} at ${identity.gamePath}]`,
        { limitations: ["The publisher confirms the relic was retained by owners after its removal from the drop tables. This is a refinement of an existing copy, not a current drop."] });
}

function archivedNavRelease(identity: PassBReleaseIdentity, entry: ExportRow, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const planet = /^\/Lotus\/Types\/Items\/ShipFeatureItems\/(Ceres|Eris|Europa|Jupiter|Mars|Neptune|Phobos|Pluto|Saturn|Sedna|Venus)NavigationFeatureItem$/.exec(entry.path)?.[1];
    if (!planet || entry.citation.section !== "ExportResources.json" || entry.row.parentName !== "/Lotus/Types/Items/NavigationFeatureItem"
        || entry.row.name !== `/Lotus/Language/ShipFeatureItems/ShipNav${planet}` || !exactName(identity, entry.label) || !nonsecret(entry.row)) return null;
    const page = resolvedPage("Nav Segment", getPage);
    const acquisition = page?.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition");
    const lead = page?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
    const citation = page && wikiCitation(page, "Acquisition");
    const scope = lead?.wikitext.split("\n").find((line) => line.startsWith("'''Nav Segments''' were components ") && line.includes("They were obtained from completing [[Assassination]] missions"));
    const archive = lead?.wikitext.split("\n").find((line) => line.startsWith("Nav Segments were deprecated in {{Ver|Specters of the Rail}};"));
    const awarded = planet === "Mars" || planet === "Venus"
        ? /From the \[\[Captain Vor\]\] Assassination in \[\[Tolstoj\]\], the player was awarded with segments for \[\[Mars\]\] and \[\[Venus\]\]/
        : new RegExp(`^\\* Defeating.+ gave the \\[\\[${planet === "Pluto" ? "Ceres\\]\\] and \\[\\[Pluto" : planet}\\]\\](?: and \\[\\[Pluto\\]\\])? segments?\\.$`);
    const line = acquisition?.wikitext.split("\n").find((text) => awarded.test(text));
    if (!citation || !acquisition || !scope || !archive || !line || !lead?.wikitext.startsWith("{{Archived}}")) return null;
    const proof = release(identity, "Nav Segment", citation, `${acquisition.locator} + Lead`, entry.label,
        `${scope}\n${line}\n{{Archived}}\n${archive}\n\n[Exact exported segment: ${entry.label} at ${exportLocator(entry)}, ${entry.citation.permanentUrl}]`);
    return proof?.kind === "released" ? { ...proof, record: { ...proof.record, evidenceRole: "historical_only" },
        retirement: { distributionAnchor: "Nav Segments", retiredUpdate: "Specters of the Rail" } } : null;
}

// The Exotic Goods section was omitted from the corpus's section selection. These verbatim rows
// were checked against the raw oldid text, whose SHA-256 is the pinned page's fingerprint.
const SENTIENT_SCENE_OFFERS: Readonly<Record<string, string>> = {
    SentientConTallJunctionOne: "{{OfferingsBox|SentientBalconyScene.png|Captura|Sentient Balcony Scene|Anomaly Shard|10}}",
    SentientConTransitionPlusOne: "{{OfferingsBox|SentientFountainScene.png|Captura|Sentient Fountain Scene|Anomaly Shard|10}}",
    SentientIntCaveDescent: "{{OfferingsBox|SentientBasinScene.png|Captura|Sentient Basin Scene|Anomaly Shard|10}}",
    SentientIntDescent: "{{OfferingsBox|SentientConcourseScene.png|Captura|Sentient Concourse Scene|Anomaly Shard|10}}",
    SentientIntReverence: "{{OfferingsBox|SentientAltarScene.png|Captura|Sentient Altar Scene|Anomaly Shard|10}}",
};

function sentientSceneRelease(identity: PassBReleaseIdentity, entry: ExportRow, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const tile = /^\/Lotus\/Types\/Items\/PhotoBooth\/PhotoboothTile(Sentient\w+)$/.exec(entry.path)?.[1];
    const offer = tile && SENTIENT_SCENE_OFFERS[tile];
    if (!offer || !offer.includes(`|Captura|${entry.label}|`) || entry.row.parentName !== "/Lotus/Types/Items/MiscItems/PhotoboothTileBaseSentient"
        || entry.row.name !== `/Lotus/Language/CapturaScenes/Photobooth${tile}`
        || entry.row.icon !== `/Lotus/Interface/Icons/StoreIcons/Captura/${tile}.png`) return null;
    const duck = resolvedPage("Little Duck", getPage);
    const citation = duck?.revid === 2808045 && duck.sha256 === "0ee709c7febfc238f9586908636adddc784d4a1eec8498974e0bf2611201b9e6"
        ? wikiCitation(duck, "Exotic Goods") : null;
    return citation && release(identity, "Little Duck", citation, "Little Duck#Exotic_Goods", entry.label, offer,
        { limitations: [`Exact Captura identity: ${exportLocator(entry)} (${entry.citation.permanentUrl}). DE Hotfix 27.0.12 moved the scenes from drops to Little Duck: https://www.warframe.com/en/patch-notes/pc/27-0-12 (Little Duck + Exotic Goods).`] });
}

function kroniaPrexRelease(identity: PassBReleaseIdentity, entry: ExportRow, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const frame = /^\/Lotus\/Types\/PickUps\/LoreCards\/LoreCardItem\/LoreCard(Garuda|Protea|Titania|Vauban)Item$/.exec(entry.path)?.[1];
    if (!frame || entry.label !== `${frame} Prex` || entry.row.parentName !== "/Lotus/Types/PickUps/LoreCards/LoreCardItem/LoreCardItemBase"
        || entry.row.excludeFromMarket !== true) return null;
    const page = resolvedPage("Decorations", getPage);
    const history = page?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
    const citation = page && wikiCitation(page, "Patch History");
    const block = history?.wikitext.match(/^\{\{ver\|36\}\}\r?\n;New Prex Cards\r?\n\r?\n(There’s word that several Prex Cards have been strewn about the '''Kronia Relay on Saturn''' - help locate them and add these Warframe’s Prex Cards to your collection![^\r\n]*)\r?\n((?:\*[^\r\n]+\r?\n)+)/m);
    const award = block?.[2]?.split(/\r?\n/).find((line) => line === `*${frame} Prex Card`);
    return citation && history && block && award ? release(identity, "Decorations", citation, `${history.locator} (Update 36 New Prex Cards)`,
        entry.label, `${block[1]!.trimEnd()}\n${award}`, { limitations: [
            `Named in-world pickup at ${exportLocator(entry)} (${entry.citation.permanentUrl}); not a Simaris purchase or a separate purchase of the matching Orbiter decoration.`,
        ] }) : null;
}

function namedExportPublication(identity: PassBReleaseIdentity, entry: ExportRow, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>,
    pe: ExportIndex, classroomScene: PublicationQuote | undefined): PassBReleaseMatch | null {
    if (!exactName(identity, entry.label) || !isPublished(entry.row, entry.citation.retrievedAtUtc)) return null;
    const { row, path, label } = entry;
    if (path === "/Lotus/Upgrades/Skins/Weapons/Swords/SphereSwordSkin" && label === "Envoy's Sphere Longsword Skin"
        && entry.citation.section === "ExportCustoms.json" && string(row.icon).endsWith("/SphereSwordSkin.png")) {
        const name = publishedWikiLine(getPage, label, /^Lead$/, /^\| name\s*= Envoy's Sphere Longsword Skin$/);
        const image = publishedWikiLine(getPage, label, /^Lead$/, /^\| image\s*= SphereSwordSkin\.png$/);
        const redeem = publishedWikiLine(getPage, label, /^Acquisition$/,
            /^\*This skin can be redeemed using a code obtained from any \[https:\/\/www\.soulframe\.com\/en Soulframe\] \[https:\/\/wiki\.avakot\.org\/Founders Founders\] pack\.$/);
        if (name && image && redeem) return release(identity, label, redeem.citation, `${redeem.locator} + Lead`, label,
            `${name.excerpt}\n${image.excerpt}\n${redeem.excerpt}`,
            { limitations: [`Exact sword skin: ${exportLocator(entry)} (${entry.citation.permanentUrl}); the code does not establish an in-game Market sale.`] });
    }
    if (entry.citation.section === "ExportCustoms.json" && path.startsWith("/Lotus/Upgrades/Skins/") && path.endsWith("Helmet")) {
        const skin = pe.named.get(`${path.slice(0, -"Helmet".length)}Skin`);
        const price = skin?.row.platinumCost;
        const helmetImage = /^\/Lotus\/Interface\/Icons\/StoreIcons\/Cosmetics\/Helmets\/([^/]+\.png)$/.exec(string(row.icon))?.[1];
        if (skin?.citation.section === "ExportCustoms.json" && positiveInteger(price) && skin.row.excludeFromMarket !== true
            && isPublished(skin.row, skin.citation.retrievedAtUtc) && Array.isArray(skin.row.additionalItems)
            && skin.row.additionalItems.includes(path) && helmetImage && label === `${skin.label.replace(/ Skin$/, "")} Helmet`) {
            const sale = publishedWikiLine(getPage, skin.label, /^Acquisition$/,
                new RegExp(`^The '''\\{\\{PAGENAME\\}\\}''' is available in the \\[\\[Market\\]\\] for \\{\\{pc\\|${price}\\}\\}\\.`));
            const helmet = publishedWikiLine(getPage, skin.label, /^Lead$/, new RegExp(`^\\| imghelmet\\s*= ${escapeRegExp(helmetImage)}$`));
            if (sale && helmet) return exportReleaseWithPublication(identity, entry, { ...sale, excerpt: `${helmet.excerpt}\n${sale.excerpt}` },
                `The helmet image matches the purchased skin. ${exportLocator(skin)} (${skin.citation.permanentUrl}) lists this exact helmet in additionalItems; it is not a separate Market listing.`);
        }
    }
    if (path === `${SHIP_DECORATIONS}TeshinBust` && label === "Teshin Statue" && entry.citation.section === "ExportResources.json"
        && row.productCategory === "ShipDecorations" && string(row.icon).endsWith("/TeshinBust.png")
        && row.deco === "/Lotus/Objects/Tenno/Props/Ships/TeshinBustDeco") {
        const title = "Operation: Blood of Perita";
        const vendor = publishedWikiLine(getPage, title, /^Rewards$/,
            /^During the event, \[\[Roathe\]\] in \[\[La Cathédrale\]\], \[\[Sanctum Anatomica\]\] will trade rewards for \{\{Resource\|Marks of Valiance\}\}\.\s*$/);
        const offer = publishedWikiLine(getPage, title, /^Rewards$/,
            /^\{\{SynOfferBoxM\|TeshinBust\.png\|Orbiter_Decorations#Miscellaneous\|Teshin Bust\|Marks of Valiance\|20\}\}$/);
        if (vendor && offer) return historicalRelease(exportReleaseWithPublication(identity, entry,
            { ...offer, excerpt: `${vendor.excerpt}\n${offer.excerpt}` },
            "The event's priced Teshin Bust uses this exact decoration's artwork. This does not establish a separate Platinum offer."));
    }
    if (path === "/Lotus/Types/StoreItems/SuitCustomizations/ColourPickerOrion" && label === "Orion"
        && entry.citation.section === "ExportFlavour.json" && row.base === "/Lotus/Types/Items/ColorPickerItem"
        && string(row.icon).endsWith("/Palettes/ColorPickerOrion.png")) {
        const palette = pinnedOmittedSection(getPage, COLOR_PALETTES_PIN, "Orion");
        if (palette) return exportReleaseWithPublication(identity, entry, { ...palette,
            excerpt: "{{Quote|Unlocks a ruthless set of colors representing Orion.|In-game description.}}\nCan be obtained by visiting [https://warframe.com/en/jade-shadows-constellations the Jade Shadows: Constellation section] of the official website, choosing Orion, and scrolling down through the page. Both the Sirius and Orion palette may be obtained; picking one does not lock you out of the other." },
        "This offer is for the Orion palette, not the Warframe, the companion Sirius palette, or a Market purchase.");
    }
    if (path === "/Lotus/Upgrades/Skins/Sigils/TennoVIP2026ChinaSigil" && nameKey(label) === "tennovip xi'an 2026 sigil"
        && entry.citation.section === "ExportCustoms.json" && string(row.icon).endsWith("/TennoVIP2026ChinaSigil.png")) {
        const page = resolvedPage("Sigils", getPage);
        const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Live Event Sigils");
        const citation = page && wikiCitation(page, "Live Event Sigils");
        const intro = section?.wikitext.split("\n").find((line) => line === "These exclusive Sigils were given to attendees of TennoLive, TennoVIP and TennoCon.");
        const item = section?.wikitext.match(/^\{\{SigilBox\r?\n\| image = TennoVIPXian2026Sigil\(SxWhite\)\.png\r?\n\| name {2}= TennoVIP Xi'An 2026 Sigil\r?\n\}\}$/m)?.[0];
        if (citation && section && intro && item) return historicalRelease(release(identity, "Sigils", citation, section.locator, label, `${intro}\n${item}`,
            { limitations: [`Exact Xi'An event sigil: ${exportLocator(entry)} (${entry.citation.permanentUrl}); not the other TennoVIP sigil.`] }));
    }
    if (entry.citation.section === "ExportResources.json" && nonsecret(row)) {
        if (path.startsWith("/Lotus/Types/Items/PhotoBooth/")) {
            const sentient = sentientSceneRelease(identity, entry, getPage);
            if (sentient) return sentient;
            if (classroomScene && path === "/Lotus/Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLabTreasureRoom"
                && row.parentName === "/Lotus/Types/Items/MiscItems/PhotoboothTileBaseZariman"
                && label === "Glacial Laboratory Scene" && string(row.icon).endsWith("/Captura/Zariman/ZarMelicaLabTreasureRoom.png")) {
                return release(identity, "DE Classroom Supplies", classroomScene.citation, classroomScene.locator,
                    "Glacial Laboratory Captura Scene", classroomScene.excerpt, { alias: "Glacial Laboratory Captura Scene",
                        limitations: [`Exact Captura identity: ${label} at ${exportLocator(entry)} (${entry.citation.permanentUrl}). The announced offer is in Classroom Supplies; this does not establish a cache payout.`] });
            }
        }
        if (path.startsWith("/Lotus/Types/PickUps/LoreCards/LoreCardItem/")) {
            const prex = kroniaPrexRelease(identity, entry, getPage);
            if (prex) return prex;
        }
        if (path === "/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureItem"
            && label === "HELMINTH COALESCENT SEGMENT" && row.parentName === "/Lotus/Types/Items/ShipFeatureItems/ShipFeatureItem") {
            const recipe = pe.recipes.get("/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureBlueprint");
            const built = recipe?.row.resultType === path && recipe.row.num === 1 && recipe.row.consumeOnUse === true && positiveInteger(recipe.row.buildTime)
                && nonsecret(recipe.row) && isPublished(recipe.row, recipe.citation.retrievedAtUtc);
            const publication = built && publishedWikiLine(getPage, "Helminth", /^Patch History$/,
                /^The Helminth Coalescent Segment Blueprint can be acquired from Bird3 in the Sanctum Anatomica after reaching Rank 2 \(Researcher\) in the Cavia Syndicate\. Once you have built and claimed it from your Foundry, return to the Helminth Room in your Orbiter to install it\.$/);
            if (publication) return release(identity, "Helminth", publication.citation, publication.locator, "Helminth Coalescent Segment", publication.excerpt,
                { limitations: [`The vendor sells the blueprint, not the built Segment. The exact Foundry output is specified by ${exportLocator(recipe)} (${recipe.citation.permanentUrl}).`] });
        }
        if (path.startsWith("/Lotus/Types/Items/ShipFeatureItems/Railjack/Damaged")) {
            const recovery = risingTideRecovery(identity, entry, getPage);
            if (recovery) return recovery;
        }
        if (row.parentName === "/Lotus/Types/Items/NavigationFeatureItem") {
            if (path === "/Lotus/Types/Items/ShipFeatureItems/MercuryNavigationFeatureItem" && label === "GALLEON NAV COORDINATES"
                && row.name === "/Lotus/Language/ShipFeatureItems/ShipNavMercury" && string(row.icon).endsWith("/NavigationFeatureItemMercury.png")) {
                const quest = publishedWikiLine(getPage, "Vor's Prize", /^Navigation Recovery: Pacific, Earth$/,
                    /^Boarding the \[\[Grineer Galleon\]\], the Tenno immediately sets out to \[\[Raid\|retrieve a navigation segment held within a storage cell\]\] aboard the ship\. Once retrieved, the segment can be made compatible with the Liset's systems, allowing the Tenno to discover the location of Captain Vor in order to confront Captain Vor\.$/);
                if (quest) return exportReleaseWithPublication(identity, entry, quest,
                    "The named Galleon navigation segment is retrieved in the quest objective, not an ordinary boss-dropped Nav Segment or a farmable Nav Coordinate.");
            }
            return archivedNavRelease(identity, entry, getPage);
        }
        if (path === "/Lotus/Types/Items/DangerRoom/DangerRoomTileDefault" && label === "The Citadel Simulacrum"
            && row.parentName === "/Lotus/Types/Items/DangerRoom/DangerRoomTile" && string(row.icon).endsWith("/Simulacrum/SimulacrumDefault.png")) {
            const award = publishedWikiLine(getPage, "Simulacrum", /^Patch History$/,
                /The Citadel room remains untradeable as it is the default, as well as the Ballroom as it is an event-specific reward\.$/);
            if (award) return exportReleaseWithPublication(identity, entry, award, "The published default room is not the Simulacrum Access Key or another room.");
        }
        if (path === `${SHIP_DECORATIONS}CorpusShip/LisetPropHandShrine` && row.productCategory === "ShipDecorations"
            && label === "Golden Hand Decoration" && string(row.icon).endsWith("/CrpHandShrine.png")) {
            const page = resolvedPage("Promo Codes", getPage);
            const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Active Codes");
            const citation = page && wikiCitation(page, "Active Codes");
            const excerpt = section?.wikitext.match(/^\|\[https:\/\/warframe\.com\/promocode\?code=Parvos Parvos\]\r?\n\|Decoration\r?\n\|\r?\n\|\r?\n\|Adds Golden Hand decoration$/mi)?.[0];
            if (citation && section && excerpt) return release(identity, "Promo Codes", citation, section.locator, label, excerpt);
        }
        if (path.startsWith("/Lotus/Types/Keys/LimboQuest/") && row.parentName === "/Lotus/Types/Items/MiscItems/WarframeComponentItem") {
            const step = /\/Limbo(Chassis|Helmet|Systems)Theorem$/.exec(path)?.[1];
            if (!step || row.name !== `/Lotus/Language/Items/Limbo${step}Key` || label !== `Limbo ${step === "Helmet" ? "Neuroptics" : step} Theorem`) return null;
            const publication = step === "Helmet" ? publishedWikiLine(getPage, "Limbo Theorem", /^Lead$/, /^Limbo Neuroptics Theorem:$/)
                : publishedWikiLine(getPage, "The Limbo Theorem", /^(?:Rift Plane: Cambria, Earth|Magician of Math: Martialis, Mars)$/,
                    new RegExp(`(?:receive a |discovers a )\\[\\[Limbo Theorem\\|${escapeRegExp(label)}\\]\\].*(?:Proof Fragment|craft it)`));
            const creation = step === "Helmet" ? publishedWikiLine(getPage, "Limbo Theorem", /^Lead$/,
                /^'''Limbo Theorem''' is a \[\[quest\]\] item .+ crafted from the \[\[Proof Fragment\]\]s/) : null;
            if (publication && (step !== "Helmet" || creation)) return exportReleaseWithPublication(identity, entry,
                creation ? { ...publication, excerpt: `${creation.excerpt}\n${publication.excerpt}` } : publication,
                "This is the quest's theorem key, not one of the Warframe component blueprint rewards.");
        }
    }
    if (path === `${SHIP_DECORATIONS}Plushies/PlushyProtectorStalker` && label === "Protector Stalker Floof"
        && entry.citation.section === "ExportResources.json" && row.productCategory === "ShipDecorations"
        && string(row.icon).endsWith("/PlushyProtectorStalker.png")) {
        const market = pinnedOmittedSection(getPage, ORBITER_DECORATION_PIN, "Floofs");
        if (market && row.excludeFromMarket !== true && row.platinumCost === 35) {
            const proof = exportReleaseWithPublication(identity, entry, { ...market,
                excerpt: "''Floofs available at any time in the [[Market]] for Platinum:''\nProtectorStalkerFloof.png|[[Protector Stalker]]<br>{{pc|35}}" },
            "This is the current in-game decoration offer, distinct from the physical plush and the initial QTCC donation offer.");
            if (proof) return proof;
        }
        const { citation, locator, excerpt } = STALKER_FLOOF_SALES;
        return historicalRelease(release(identity, "QTCC 2025", citation, locator, label, excerpt, { limitations: [
            "This confirms in-game distribution during QTCC 2025, not the plush or a current unrestricted Market offer.",
            "https://www.warframe.com/en/news/quest-to-conquer-cancer-2025 (In-game Protector Stalker Floof, SHA-256 4f8beb24a01b6d34877098605ea6144255cc09bee6cf63ae4a9d37d3fd00dce7): The Floof will also become available to purchase with Personal Platinum at the time of reaching our donation goal.",
        ] }));
    }
    if (path === "/Lotus/Types/Items/Ships/DefaultShip" && label === "Liset" && row.productCategory === "Ships" && entry.citation.section === "ExportResources.json") {
        const award = publishedWikiLine(getPage, "Liset", /^Lead$/,
            /^The '''Liset''' is the first \[\[Landing Craft\]\] that new players acquire during the \[\[Awakening\]\] introduction \[\[Quest\]\]/);
        if (award) return release(identity, "Liset", award.citation, award.locator, label, award.excerpt);
    }
    if (path === "/Lotus/Types/Game/NotePacks/BardHipHopPackA" && label === "Bombast Instruments"
        && row.base === "/Lotus/Types/Game/NotePack" && entry.citation.section === "ExportFlavour.json") {
        const award = publishedWikiLine(getPage, "Mandachord", /^Patch History$/,
            /Octavia Prime also comes with the brand new hip-hop inspired Bombast Instruments Pack!$/);
        if (award) return release(identity, "Mandachord", award.citation, award.locator, label, award.excerpt,
            { limitations: ["The pack came with Octavia Prime; this passage does not establish a standalone sale."] });
    }
    if (path === "/Lotus/Types/StoreItems/AvatarImages/AvatarImageCarryTheFire" && label === "Carry The Fire with Sprite!"
        && entry.citation.section === "ExportFlavour.json" && string(row.icon).endsWith("/CarryTheFire.png")) {
        const page = resolvedPage("Promo Codes", getPage);
        const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Active Codes");
        const citation = page && wikiCitation(page, "Active Codes");
        const excerpt = section?.wikitext.match(/^\|\[https:\/\/warframe\.com\/promocode\?code=CARRYTHEFIRE CARRYTHEFIRE\]\r?\n\|Glyph\r?\n\|\[\[Conquera\]\] 2026\r?\n\|2026-10-01 to Indefinite\r?\n\|Carry The Fire with Sprite! Glyph$/m)?.[0];
        if (section && citation && excerpt) return release(identity, "Promo Codes", citation, section.locator, label, excerpt);
    }
    if (path === "/Lotus/Types/Items/Emotes/Hardmode1999Emote" && label === "The Steel Path: 1999"
        && entry.citation.section === "ExportFlavour.json" && string(row.icon).endsWith("/EmoteLasria.png")
        || path === `${SHIP_DECORATIONS}PlanetTrophies/PlanetTrophy1999Bronze` && label === "The Steel Path - 1999"
        && entry.citation.section === "ExportResources.json" && row.productCategory === "ShipDecorations") {
        const award = publishedWikiLine(getPage, "The Steel Path", /^Patch History$/,
            /^\*\*As a refresher, earning the 1999 Steel Path Trophy and Emote requires you to /);
        if (award) return exportReleaseWithPublication(identity, entry, award, "The reward form and region identify this exact completion cosmetic, not the other reward.");
    }
    if (path === "/Lotus/Upgrades/Skins/Operator/Accessories/Tennocon2025Bandana" && label === "TennoCon Origins Bandana"
        && entry.citation.section === "ExportCustoms.json" && string(row.icon).endsWith("/Tennocon2025Bandana.png")) {
        const title = "TennoCon/2025/Digital Pack";
        const listing = publishedWikiLine(getPage, title, /^Lead$/, /(?:was|became) available for purchase (?:from|on)/i);
        const item = publishedWikiLine(getPage, title, /^Contents$/,
            /^TennoConOriginsBandana\.png\|link=Origins Bandana\|\[\[Origins Bandana\|Origins Bandana\]\].*replica bandana facial accessory.*2025\./);
        if (listing && item) return exportReleaseWithPublication(identity, entry,
            { ...item, excerpt: `${listing.excerpt}\n${item.excerpt}` }, "This facial accessory is listed in the sold pack, not the pack's distinct display or pin.");
    }
    const year = /^\/Lotus\/Types\/Items\/Events\/TennoConRelay(202[2-5])EarlyAccess$/.exec(path)?.[1];
    if (year && label === "Baro's Relay Ticket" && entry.citation.section === "ExportFlavour.json"
        && row.description === `/Lotus/Language/Events/TennoConRelay${year}EarlyAccessDesc` && nonsecret(row)) {
        if (year === "2022" || year === "2023") {
            const access = publishedWikiLine(getPage, "TennoCon", /^Lead$/,
                /^From TennoCon 2017 onwards, those who purchased a \[\[TennoCon Digital Pack\]\] will gain one-week access to an exclusive TennoCon relay on \[\[Earth\]\] during TennoCon where \[\[Baro Ki'Teer\]\] will be present with all of his previous offerings available to be bought\.$/);
            const lead = resolvedPage("TennoCon", getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
            const date = year === "2022" ? ["July 16th", "July 23rd"] : ["August 26", "September 2"];
            const dates = lead?.wikitext.replace(/<!--[\s\S]*?-->/g, "").match(new RegExp(
                `^\\|${date[0]}, ${year} @ 11 a\\.m\\. ET <ref>[^\\r\\n]*\\|title=TennoCon ${year} Digital Pack\\|[^\\r\\n]+</ref>\\r?\\n\\|${date[1]}, ${year} @ 11 a\\.m\\. ET\\r?\\n\\|7 days$`, "m"))?.[0];
            return access && dates ? historicalRelease(exportReleaseWithPublication(identity, entry,
                { ...access, excerpt: `${access.excerpt}\n${dates}` },
                "The exact year of the printed access window identifies this historical ticket and not an identically named ticket from another year.")) : null;
        }
        const title = `TennoCon/${year}/Digital Pack`;
        const page = resolvedPage(title, getPage);
        const contents = page?.fullAcquisitionSections.find(({ heading }) => heading === "Contents");
        const citation = page && wikiCitation(page, "Contents");
        const listing = publishedWikiLine(getPage, title, /^Lead$/, /(?:was|became) available for purchase (?:from|on)/i);
        const dates = contents?.wikitext.split("\n").find((line) => line.startsWith("BaroRelayTicket.png|link=Baro Relay Ticket|[[Baro Relay Ticket]]")
            && line.includes(`, ${year} at 11 a.m. ET to July `) && line.includes(`, ${year} at 11 a.m. ET.''`));
        if (contents && citation && listing && dates) return exportReleaseWithPublication(identity, entry,
            { citation, locator: `${contents.locator} + Lead`, excerpt: `${listing.excerpt}\n${dates}` },
            "The dated access period and year-specific Export description identify the ticket from this sold pack, not tickets for other years.");
    }
    return null;
}

const RISING_TIDE_COMPONENTS = {
    HoodBrace: ["Propulsion Systems", "RailjackHoodTube", /^Recover the Railjack Propulsion System: Cervantes, Earth$/,
        /^Once the scan is complete, players can head to extraction to finish the mission and acquire the Propulsion component\./],
    Hood: ["Engine Cowling", "RailjackHood", /^Recover the Engine Cowling: Orias, Europa$/,
        /^The final Railjack section is located on Europa, where a large detachment of Corpus guards the Engine Cowling\./],
    Hull: ["Fuselage", "RailjackHull", /^Recover the Railjack's Fuselage: Ares, Mars$/,
        /^Once the scan is complete, players can head to extraction to finish the mission, which will reward a '''Fuselage''' component\./],
    NacelleLeft: ["Port Nacelle", "RailjackNacelleLeft", /^Repair the Port Nacelle in the Dry Dock$/,
        /^On acquiring the Port Nacelle, players must collect the following resources to repair it:$/],
    NacelleRight: ["Starboard Nacelle", "RailjackNacelleRight", /^Repair the Starboard Nacelle in the Dry Dock$/,
        /^The following resources are required to repair the Starboard Nacelle:$/],
    Tail: ["Tail Section", "RailjackTail", /^Recover the Tail Section: Berehynia, Sedna$/,
        /^The Tail section is the next segment to be located, found on Sedna\./],
} as const;

function risingTideRecovery(identity: PassBReleaseIdentity, entry: ExportRow, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const part = /^\/Lotus\/Types\/Items\/ShipFeatureItems\/Railjack\/DamagedRailjack(HoodBrace|Hood|Hull|NacelleLeft|NacelleRight|Tail)FeatureItem$/.exec(entry.path)?.[1] as
        keyof typeof RISING_TIDE_COMPONENTS | undefined;
    if (!part) return null;
    const [label, icon, section, statement] = RISING_TIDE_COMPONENTS[part];
    const parent = part === "Hull" ? "ShipFeatureItem" : "Railjack/RailjackHullFeatureItem";
    if (nameKey(entry.label) !== nameKey(`${label} Repairs`) || entry.row.name !== `/Lotus/Language/Railjack/DamagedRailjack${part}Name`
        || entry.row.parentName !== `/Lotus/Types/Items/ShipFeatureItems/${parent}` || !string(entry.row.icon).endsWith(`/${icon}.png`)) return null;
    const recovery = publishedWikiLine(getPage, "Rising Tide", section, statement);
    return recovery && exportReleaseWithPublication(identity, entry, recovery,
        `Playable quest recovery/repair stage for the damaged ${label}, not a standard Foundry blueprint or a separately farmable Railjack upgrade.`);
}

const COMPONENT_BLUEPRINT_PUBLISHERS = [
    [/^DaxDuviriAsymmetricalLongBow(?:Grip|LowerLimb|UpperLimb|String)Blueprint$/, "Cinta", "Duviri Enigma", /^Rewards$/,
        /^Completion of Enigma puzzles award various Duviri resources, 1-3 \{\{Resource\|Enigma Gyrum\}\} .* and a chance of a \{\{Weapon\|Cinta\}\} main or part blueprint\.$/],
    [/^DuelistBow(?:Grip|LowerLimb|String|UpperLimb)Blueprint$/, "Nunchasa", "Nunchasa", /^Acquisition$/,
        /^Nunchasa's blueprints can be purchased from \[\[Cephalon Melica\]\]/],
    [/^DuelistPistols(?:Barrel|Link|Receiver)Blueprint$/, "Aksondol", "Aksondol", /^Acquisition$/,
        /^Aksondol's blueprints can be purchased from \[\[Cephalon Melica\]\]/],
    [/^TnDagathBladeWhip(?:Blade|Hilt|Hook|String)Blueprint$/, "Dorrclave", "Dorrclave", /^Acquisition$/,
        /^Dorrclave's main and component blueprints are acquired from \[\[Research\/Dagath's Hollow\|Dagath's Hollow\]\]/],
    [/^NoraShip(?:Avionics|Engines|Fuselage)Blueprint$/, "Nightwave", "Nightwave (Landing Craft)", /^Acquisition$/,
        /^The main blueprint and all component blueprints can be purchased from \[\[Nightwave#Cred_Offerings\|Nightwave Cred Offerings\]\]/],
] as const;

const SINGLE_RECIPE_PUBLICATIONS = [
    ["/Lotus/Types/Keys/DojoKeyBlueprint", "Clan Key", /^Upon starting or joining a \[\[Clan\]\], the blueprint for the Clan Key will be automatically added to the player's inventory/],
    ["/Lotus/Types/StoreItems/Consumables/Restoratives/MapMarkerBlueprint", "Loc-Pin",
        /^Loc-Pin can be researched in a \[\[Clan Dojo\]\]'s \[\[Research\/Tenno Lab\|Tenno Research Lab\]\]\. The reusable blueprint can then be purchased for \{\{cc\|5,000\}\}\.$/],
    ["/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint", "Snipetron Vandal",
        /^This weapon's blueprint and parts can currently be found as \[\[Invasion\]\] rewards\.$/],
    ["/Lotus/Types/Recipes/Weapons/TwinVipersWraithBlueprint", "Twin Vipers Wraith",
        /^Blueprints and components are a potential \[\[Invasion\]\] reward\./],
    ["/Lotus/Types/StoreItems/Consumables/Restoratives/RazorbackCipherBlueprint", "Razorback Cipher",
        /^The respective blueprint is sent to the player with a message from the \[\[Lotus\]\] regarding the event and where to find its key component, the \[\[Cryptographic ALU\]\]\.$/],
] as const;
const INFESTED_HOVERBOARD_PARTS: Readonly<Record<string, [name: string, race: string]>> = {
    Deck: ["Feverspine", "Dead Drop"], Engine: ["Gristlebuck", "Muck and Mire"],
    Front: ["Nodulite", "Exocrine Flow"], Jet: ["Steeba", "Pride Before a Fall"],
};
const BISHAMO_SLOTS: Readonly<Record<string, string>> = { Head: "Helmet", Arms: "Pauldrons", Body: "Cuirass", Legs: "Greaves" };
const DRAGON_KEY_SLOTS: Readonly<Record<string, string>> = { Damage: "Extinguished", Health: "Bleeding", Shield: "Decaying", Speed: "Hobbled" };
const SPECTER_PAYOUTS: Readonly<Record<string, [result: string, wikiEnemy: string, syndicate: string]>> = {
    CorruptedLancerBall: ["Corrupted Lancer Specter", "Corrupted Lancer", "Arbiters of Hexis"],
    MoaBall: ["Moa Specter", "MOA", "The Perrin Sequence"],
    RollerBall: ["Roller Specter", "Roller", "Steel Meridian"],
    ShieldDroneBall: ["Shield Osprey Specter", "Shield Osprey", "Cephalon Suda"],
};

function templarDrifterPublication(getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, item: WikiRow): PublicationQuote | null {
    const name = /^Templar Prime (Hood|Suit|Sleeves|Leggings|Apparel) \(Drifter\)$/.exec(string(item.row.Name))?.[1];
    if (!name) return null;
    const page = resolvedPage("Drifter/Customization", getPage);
    const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Prime Access");
    const citation = page && wikiCitation(page, "Prime Access");
    const set = section?.wikitext.match(/^\| rowspan=2 \|\[\[File:TemplarPrimeCollection\.png\|x90px\]\]<br>Templar Prime<br>\(\[\[Prime Access#Harrow Prime\|Harrow Prime Accessories\]\]\)\r?\n((?:\|\[\[File:TemplarPrime[^\r\n]+\r?\n)+)/m);
    const slot = set?.[1]?.split("\n").find((line) => line.startsWith(`|[[File:TemplarPrime${name}(Drifter).png|`));
    return citation && section && set && slot ? { citation, locator: section.locator, excerpt: `${set[0].split("\n", 1)[0]!.trimEnd()}\n${slot.trimEnd()}` } : null;
}

function helmetConversionPublications(getPage: PassBReleaseSources["getWikiPage"]) {
    if (!getPage) return null;
    const sale = publishedWikiLine(getPage, "Arcane Helmet", /^Patch History$/,
        /^\*Helmets with stat modifications have now been removed from the Market\/Alert Cycle\..*Additional Stat-to-Stateless Helmet recipes have been added to the Market for individuals wishing to change their current stat modifying helmets to purely cosmetic versions\./);
    const variants = resolvedPage("Arcane Helmet", getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "List of Arcane Helmets");
    if (!sale || !variants) return null;
    const helmets = new Map<string, { nonArcane: string; line: string }>();
    for (const line of variants.wikitext.split("\n")) {
        const cell = /^\|data-sort-value="Arcane [^"]+ Helmet"\|.*<br \/>\[\[([^|\]]+)#Arcane Variant\|(Arcane [^\]]+ Helmet)\]\]/.exec(line);
        if (cell) helmets.set(nameKey(cell[2]!), { nonArcane: cell[1]!, line });
    }
    return { sale, helmets };
}

function typedRestoreBlueprint(
    identity: PassBReleaseIdentity, recipe: ExportRow, resultLabel: string,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, lookupLabel: (path: string) => string,
): PassBReleaseMatch | null {
    const slot = /^\/Lotus\/Weapons\/ClanTech\/(Chemical|Energy)\/Clan(Ten)?Team(Ammo|Energy|Shield)Blueprint$/.exec(recipe.path);
    if (!slot || recipe.row.consumeOnUse !== false || recipe.row.num !== (slot[2] ? 10 : 1)
        || recipe.row.resultType !== `/Lotus/Types/Restoratives/ClanTeam${slot[3]}Totem`) return null;
    const variant = `Squad ${slot[3]} Restore (Medium)`;
    if (nameKey(resultLabel) !== nameKey(variant) || !exactName(identity, `${slot[2] ? "10x " : ""}${variant} Blueprint`)
        || (slot[1] === "Chemical") !== (slot[3] === "Ammo")) return null;
    const title = `Squad ${slot[3]} Restore`;
    const page = resolvedPage(title, getPage);
    const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Medium");
    const citation = page && wikiCitation(page, "Medium");
    const publication = section?.wikitext.split("\n").find((line) => line.startsWith(`The reusable [[blueprints]] for 1x and 10x ${variant} can be acquired through research in a [[Dojo]]'s [[Research/${slot[1] === "Chemical" ? "Chem" : "Energy"} Lab|`));
    const batch = section?.wikitext.split(/^;/m).find((text) => text.startsWith(`${recipe.row.num}x ${variant}\n`)
        || (slot[3] === "Shield" && recipe.row.num === 10 && text.startsWith("10x Medium Shield Restore\n")));
    const build = batch && readWikiBuildRecipe(batch, resultLabel);
    if (!section || !citation || !publication || !batch || !build || !matchingWikiRecipe({ ...build.row, ResultCount: recipe.row.num }, recipe, resultLabel, lookupLabel)) return null;
    return exportReleaseWithPublication(identity, recipe, { citation, locator: section.locator, excerpt: `${publication}\n;${batch.split("\n", 1)[0]}\n${build.excerpt}` },
        "The named, researchable medium variant matches the full export recipe and exact batch size; the other batch is a separate record.");
}

const VOID_OFFERINGS: Readonly<Record<string, [title: string, buildCredits: number]>> = {
    Small: ["Humble Void Offering", 1000], Medium: ["Faithful Void Offering", 10000], Large: ["Passionate Void Offering", 100000],
};

function eventRecipeRelease(identity: PassBReleaseIdentity, recipe: ExportRow, resultLabel: string,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    if (recipe.row.num !== 1 || recipe.row.consumeOnUse !== false) return null;
    const tier = /^\/Lotus\/Types\/StoreItems\/Consumables\/Restoratives\/CreditChip(Small|Medium|Large)Blueprint$/.exec(recipe.path)?.[1];
    if (tier && recipe.row.resultType === `/Lotus/Types/Restoratives/Consumable/CreditChip${tier}`) {
        const [title, credits] = VOID_OFFERINGS[tier]!;
        if (resultLabel !== title || recipe.row.buildPrice !== credits) return null;
        const sale = publishedWikiLine(getPage, title, /^Acquisition$/,
            new RegExp(`^The ${title} could be purchased .+ However, it was discontinued after the event officially ended\\.$`));
        const archival = publishedWikiLine(getPage, title, /^Acquisition$/,
            /^\*Void Offerings were mistakenly released prior to the event as reusable \[\[blueprints\]\], rather than individual charges\. Though these are noticeably more costly, players who purchased these blueprints can continue to craft charges despite the event's conclusion\.$/);
        if (!sale || !archival) return null;
        const { citation, locator, excerpt } = FALSE_PROFIT_OFFERINGS;
        const label = `${title} Blueprint`;
        const proof = release(identity, "Operation: False Profit", citation, locator, label,
            `${excerpt}\n\n[${archival.locator}, ${archival.citation.permanentUrl}, SHA-256 ${archival.citation.digest()}]\n${archival.excerpt}\n\n[Discontinuation of the event's charge offer, not blueprint pricing]\n${sale.excerpt}\n\n[Exact Operation: False Profit recipe: ${label} at ${exportLocator(recipe)}, ${recipe.citation.permanentUrl}]`,
            { limitations: ["A past reusable blueprint, not a new charge purchase. Market charges and the Foundry crafting cost do not establish the historical blueprint price."] });
        return historicalRelease(proof, { distributionAnchor: "Operation: False Profit", retiredUpdate: "Operation: False Profit" });
    }
    if (recipe.path === "/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint" && resultLabel === "Relay Strut Component"
        && recipe.row.resultType === "/Lotus/Types/Items/RelayRebuild/PhaseOneClanItem") {
        const award = publishedWikiLine(getPage, "Relay Strut Component", /^Acquisition$/,
            /^The Blueprint for the \{\{PAGENAME\}\} is attached in a message from Cressa Tal to the player in their inbox and is reusable\.$/);
        const event = publishedWikiLine(getPage, "The Pyrus Project", /^Lead$/,
            /^'''The Pyrus Project''' is a limited time event introduced with \{\{ver\|23\.6\}\}, active until September 13th, 2018 on PC\. On consoles, the event lasted from October 4 to October 18, 2018 on Xbox One and PS4, and from August 7 to August 21, 2019 on Nintendo Switch\./);
        const concluded = publishedWikiLine(getPage, "The Pyrus Project", /^Lead$/, /^\{\{EventOver\}\}\{\{Top\}\}/);
        if (award && event && concluded) return retiredExportRelease(identity, recipe,
            { ...award, excerpt: `${award.excerpt}\n\n[Event window: ${event.citation.permanentUrl} (${event.locator}), SHA-256 ${event.citation.digest()}]\n${concluded.excerpt}\n${event.excerpt}` },
            { distributionAnchor: "The Pyrus Project", retiredUpdate: "The Pyrus Project concluded" },
            "Cressa Tal gave this exact reusable recipe during the concluded event. This is not the finished Relay Strut Component.");
    }
    return null;
}

const PEELY_PIX: Readonly<Record<string, [name: string, slot: number, effect: string]>> = {
    AllowNecramechSummonSticker: ["Vintage Tech", 1, "Summon a [[Necramech]]."],
    StickerEnemyShotgun: ["Doktor’s Orders", 2, "Equip an {{Weapon|EFV-8 Mars}}"],
    RemoveStatusesOnHeavyAttackSticker: ["Reverse-O", 3, "On Heavy Attack Hit: Transfer negative Status Effects"],
    CreateChasingAntiMatterDropSticker: ["It Sees You", 4, "An {{A|Antimatter Drop|Anti-Matter drop}} appears"],
    NPCReviveSticker: ["Panic Call", 5, "[[Minerva]] or [[Velimir]] will attempt to revive you"],
    FreezePlayerOverTimeSticker: ["Optimism", 6, "Slowly build stacks of {{D|Cold}}"],
    EjectButtonSticker: ["Slippery Customer", 7, "On the first time being downed, get teleported to safety and revived."],
    StickerSporePrimer: ["Catscratch Fever", 8, "Every '''40s / 30s / 20s''', an enemy within '''30m''' is affected by Saryn's {{A|Spores}}."],
    ElementalAmmoChanceOnEximusKillSticker: ["Super Scavenger", 9, "On Eximus Kill: '''25% / 35% / 45%''' chance to drop an Elemental Ammo Pack."],
    StickerEnemyMelee: ["Only Knives", 10, "Equip a set of Scaldra {{Weapon|Dual Viciss}}"],
    DropSpecialItemChanceOnWeakpointKillSticker: ["Argon Combo #2", 11, "On Weakpoint kill: Chance to drop Health Orbs, Energy Orbs, Ammo, Pheroglands, or SporeX Charges"],
    WeaponColdDamageSticker: ["XL Frosty", 12, "Adds '''+10% / +20% / +30%''' {{D|Cold}} Damage"],
    ToxinProcOnDamageSticker: ["Old Pizza", 13, "On Damaged: '''10% / 8% / 6%''' chance to receive {{D|Toxin}}"],
    AllowThermianRpgSummonSticker: ["Wakeup Call", 14, "A loaded {{Gear|Thermian RPG}} can be deployed"],
    DropHealingBurgerChanceSticker: ["Burgerfest", 15, "Enemies have a '''5% / 10% / 15%''' chance of dropping Argon Burger Boxes"],
    NullStarOnWeakpointKillSticker: ["Spinnin’ Around", 16, "Weakpoint kills generate '''1''' {{A|Null Star}}"],
    DeathPreventionOnKillsSticker: ["Hi-Score", 17, "A score tracker appears."],
    StickerEnemyRifle: ["Resolutions", 18, "Equip a {{Weapon|Purgator 1}}"],
    CreateShieldOnHeavySlamSticker: ["Crushing Chills", 19, "Using a Heavy Slam with '''10x / 8x / 6x''' combo multiplier"],
    DropEfervonGrenadeChanceSticker: ["Fly, Fly!", 20, "Enemies have a '''5% / 10% / 15%''' chance to drop grenades"],
    ToxinGasResistanceOnHealthOrbSticker: ["Breathless", 21, "Gain '''100%''' resistance to {{D|Gas}} and {{D|Toxin}}"],
    StickerEnemySmg: ["Through My Heart", 22, "Equip an {{Weapon|EFV-5 Jupiter}}"],
    AvatarKnockdownResistanceSticker: ["Going Steady", 23, "'''+50% / +75% / +100%''' Chance to Resist Knockdown."],
    DecoyOnDamagedSticker: ["Too Hot", 24, "Taking damage while your Warframe's Health is below '''70%''' will create a {{A|Molt}}"],
    SuperGlideParkourSticker: ["Walking on Air", 25, "Increase Aim Glide and Wall Latch duration"],
};

function peelyPixRelease(identity: PassBReleaseIdentity, getPage: NonNullable<PassBReleaseSources["getWikiPage"]>,
    owners: ReadonlyMap<string, string | null>): PassBReleaseMatch | null {
    const path = /^\/Lotus\/Upgrades\/Stickers\/(\w+)$/.exec(identity.gamePath)?.[1];
    const spec = path && PEELY_PIX[path];
    if (!spec) return null;
    const [name, slot, effect] = spec;
    const image = `Sticker${String(slot).padStart(2, "0")}.png`;
    if (lookupKey(identity.displayName) !== lookupKey(name) || owners.get(lookupKey(name)) !== identity.canonicalId) return null;
    const title = "Temporal Archimedea";
    const award = publishedWikiLine(getPage, title, /^Peely Pix$/,
        /^'''Peely Pix''' are collectible stickers .* They are earned from '''Peely Pak''' and are obtained when talking to \[\[Kaya\]\] for the first time and from Temporal Archimedea awards,/);
    const row = publishedWikiLine(getPage, title, /^Peely Pix$/,
        new RegExp(`^\\| \\[\\[File:${escapeRegExp(image)}\\|64px\\]\\] \\|\\| '''${escapeRegExp(name)}''' \\|\\| ${escapeRegExp(effect)}`));
    return award && row ? release(identity, title, row.citation, row.locator, name, `${award.excerpt}\n${row.excerpt}`,
        { alias: exactName(identity, name) ? undefined : name }) : null;
}

function risingTideRepairBlueprint(identity: PassBReleaseIdentity, recipe: ExportRow,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const part = /^\/Lotus\/Types\/Items\/ShipFeatureItems\/Railjack\/Railjack(HoodBrace|Hood|Hull|Tail)FeatureItemBlueprint$/.exec(recipe.path)?.[1];
    if (!part || recipe.row.num !== 1 || recipe.row.buildTime !== 60 || !nonsecret(recipe.row)
        || recipe.row.resultType !== recipe.path.slice(0, -"Blueprint".length)) return null;
    const [name] = RISING_TIDE_COMPONENTS[part as keyof typeof RISING_TIDE_COMPONENTS];
    if (!exactName(identity, `${name} Blueprint`)) return null;
    const announced = publishedWikiLine(getPage, "Rising Tide", /^Patch History$/,
        /^The Rising Tide Quest gives you your very own Railjack, .* We are releasing a revised series of Blueprints \(BP\) in the Quest /);
    const repairName = part === "HoodBrace" ? "Railjack Propulsion System" : part === "Hull" ? "Railjack Fuselage" : name;
    const repair = publishedWikiLine(getPage, "Rising Tide", new RegExp(`^Repair the ${escapeRegExp(repairName)} in the Dry Dock$`),
        /(?:repair|resource|deposit)|^\|buildcredits\s*=/i);
    return announced && repair ? exportReleaseWithPublication(identity, recipe, announced,
        `The 60-second recipe installs the quest-recovered Railjack part at the Dry Dock, not a generic Railjack resource blueprint. ${publicationReference(repair)}`) : null;
}

function matchingIngredients(a: unknown, b: unknown): boolean {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return false;
    return a.every((part, index) => part.ItemType === b[index]?.ItemType && part.ItemCount === b[index]?.ItemCount);
}

function sagekDuplicateBlueprint(identity: PassBReleaseIdentity, recipe: ExportRow, pe: ExportIndex,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    if (recipe.path !== "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint"
        || !exactName(identity, "Sagek Prime Barrel Blueprint") || recipe.row.num !== 1 || recipe.row.consumeOnUse !== true) return null;
    const actual = pe.recipes.get(recipe.path.replace(/StockBlueprint$/, "BarrelBlueprint"));
    if (!actual || recipe.row.resultType !== "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrel"
        || recipe.row.resultType !== actual.row.resultType || recipe.row.buildTime !== actual.row.buildTime
        || recipe.row.buildPrice !== actual.row.buildPrice || !matchingIngredients(recipe.row.ingredients, actual.row.ingredients)) return null;
    const duplicate = publishedWikiLine(getPage, "Sagek Prime", /^Patch History$/,
        /^\*Fixed a duplicate Sagek Prime Barrel blueprint being available in Roathe’s wares and Descendia droptables\.$/);
    return duplicate && historicalRelease(exportReleaseWithPublication(identity, recipe, duplicate,
        "Hotfix 41.0.2 fixed the duplicate vendor/drop blueprint; this exact mismatched key creates a Barrel, not a Stock. The distinct canonical Barrel recipe retains its own acquisition."));
}

function releasedExactFornaxAsset(identity: PassBReleaseIdentity, item: Row, citation: Citation,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const { gamePath: path, displayName } = identity;
    if (item.uniqueName !== path || !exactName(identity, string(item.name))) return null;
    const animation = /^\/Lotus\/Upgrades\/Skins\/Brysko\/(?:Brysko(Agile|Noble)Anims|UnlockBrysko(Agile|Noble))$/.exec(path);
    if (animation) {
        const style = animation[1] ?? animation[2];
        const unlock = Boolean(animation[2]);
        const description = unlock ? `This item lets you use Brysko's ${style!.toLowerCase()} animation set with any Warframe of your choosing.`
            : `The ${style} Animation Set for Brysko.`;
        if (item.type !== "Skin" || item.imageName !== `Brysko${style}.png` || item.codexSecret !== unlock || item.description !== description
            || displayName !== `Brysko ${style} Animation Set`) return null;
        const animations = pinnedOmittedSection(getPage, ANIMATION_SET_PIN, "Warframe Animation Sets");
        const frame = pinnedOmittedSection(getPage, BRYSKO_MAIN_PIN, "Acquisition");
        if (!animations || !frame) return null;
        return release(identity, "Brysko animation sets", citation, `All.json#${path}`, displayName,
            fields(path, item, ["uniqueName", "name", "imageName", "description", "codexSecret"]), { limitations: [
                unlock ? "The separate unlock is for other frames, not the default Brysko animation." : "Included with Brysko by default, not a separate drop.",
                publicationReference({ ...animations, excerpt: WARFRAME_ANIMATIONS }),
                publicationReference({ ...frame, excerpt: "{{Acquisition|name=Brysko|Brysko's main [[blueprint]] is awarded upon completion of the [[Tau (Quest)|Tau]] quest." }),
            ] });
    }
    if (path === "/Lotus/Types/TauFornax/Quest/OneMillionChipsItem" && item.name === "One Million Chips Stake"
        && item.type === "Misc" && item.excludeFromCodex === true) {
        const wager = publishedWikiLine(getPage, "Tau (Quest)", /^Raising the Stakes$/,
            /the Hunra sets the game's opening stack to one million \{\{Resource\|Chips\}\}/);
        if (wager) return release(identity, "Tau quest stake", citation, `All.json#${path}`, displayName,
            fields(path, item, ["uniqueName", "name", "type", "excludeFromCodex"]),
            { limitations: [`Quest progression only, distinct from the spendable Chips currency. ${publicationReference(wager)}`] });
    }
    return null;
}

const FOCUS_SCHOOLS: Readonly<Record<string, string>> = {
    Attack: "Madurai", Defense: "Vazarin", Power: "Zenurik", Tactic: "Naramon", Ward: "Unairu",
};

function retiredEidolonConversion(identity: PassBReleaseIdentity, recipe: ExportRow, school: string,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const ingredients = recipe.row.ingredients;
    if (!Array.isArray(ingredients) || ingredients.length !== 2 || recipe.row.resultType !== `/Lotus/Upgrades/Focus/${school}LensOstron`
        || !ingredients.some((part) => part.ItemCount === 1 && part.ItemType === "/Lotus/Types/Items/MiscItems/FocusLensOstron")
        || !ingredients.some((part) => part.ItemCount === 2 && part.ItemType === "/Lotus/Types/Items/MiscItems/Eidolonium")) return null;
    const title = "Incursion";
    const label = `Eidolon ${FOCUS_SCHOOLS[school]} Lens Blueprint`;
    const payout = publishedWikiLine(getPage, title, /^Rewards$/,
        new RegExp(`^\\| align="right" \\| \\[\\[File:Blueprint2\\.svg\\|x26px\\|link=Blueprints\\]\\] \\[\\[Focus Lens#Eidolon Lenses\\|${escapeRegExp(label)}\\]\\] \\|\\| \\d+(?:\\.\\d+)?%$`));
    const archived = publishedWikiLine(getPage, title, /^Lead$/,
        /^\{\{Archived\|They have been removed as of \{\{ver\|24\.4\}\} as \[\[Bounty\|Cetus Bounties\]\] were made accessible directly from the Plains of Eidolon\.\}\}$/);
    const source = publishedWikiLine(getPage, title, /^Lead$/, /^'''Incursions''' are optional mission objectives/);
    if (!payout || !archived || !source) return null;
    return historicalRelease(release(identity, title, payout.citation, `${payout.locator} + Lead`, label,
        `${source.excerpt}\n${payout.excerpt}\n${archived.excerpt}`, { limitations: [
            `The archive awards a school-specific blueprint. ${exportLocator(recipe)} at ${recipe.citation.permanentUrl} consumes an existing Eidolon Lens and two Breath of the Eidolon; it is not the current generic blueprint or the Greater-Lens upgrade recipe.`,
        ] }), { distributionAnchor: "Incursions", retiredUpdate: "Update 24.4" });
}

function focusLensRecipeRelease(identity: PassBReleaseIdentity, recipe: ExportRow,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, official: PassBReleaseSources["officialDrops"]): PassBReleaseMatch | null {
    const lens = /^\/Lotus\/Types\/Recipes\/Lens\/(Attack|Defense|Power|Tactic|Ward)Lens(Lua|Ostron)(Convert)?Blueprint$/.exec(recipe.path);
    if (!lens || recipe.row.num !== 1 || recipe.row.buildTime !== 86400 || recipe.row.buildPrice !== 25000
        || recipe.row.consumeOnUse !== true || !nonsecret(recipe.row) || !isPublished(recipe.row, recipe.citation.retrievedAtUtc)) return null;
    const school = lens[1]!;
    const [, , tier, conversion] = lens;
    const schoolName = FOCUS_SCHOOLS[school];
    const lua = tier === "Lua";
    if (conversion) return lua ? null : retiredEidolonConversion(identity, recipe, school, getPage);
    const title = lua ? "Lua Lens" : "Eidolon Lens";
    if (!exactName(identity, `${lua ? "Lua" : "Eidolon"} ${schoolName} Lens Blueprint`)
        || recipe.row.resultType !== `/Lotus/Upgrades/Focus/${school}Lens${tier}`) return null;
    const ingredients = recipe.row.ingredients;
    if (!Array.isArray(ingredients) || ingredients.length !== 2
        || !ingredients.some((part) => part.ItemCount === 1 && part.ItemType === `/Lotus/Upgrades/Focus/${school}Lens${lua ? "Ostron" : "Greater"}`)
        || !ingredients.some((part) => part.ItemCount === 5 && part.ItemType === `/Lotus/Types/Items/MiscItems/${lua ? "MemoryCryptoFragment" : "Eidolonium"}`)) return null;
    const award = officialReleaseQuote(official, `${title} Blueprint`);
    const method = publishedWikiLine(getPage, title, /^Acquisition$/, lua
        ? /^Their blueprint can be acquired as a Rotation C \[\[Lua\]\] \[\[Disruption\]\] reward .* Lua Lenses require an .* from any of the 5 Focus Schools to craft\.$/
        : /^Blueprints for Eidolon Lenses can be obtained .* Crafting an Eidolon Lens requires a \[\[Greater Lens\]\] to be selected, converting it to an Eidolon Lens of the same Focus School\./);
    return award && method ? exportReleaseWithPublication(identity, recipe, method,
        `This is the material-matched ${schoolName} Foundry recipe. The drop table awards the school-neutral blueprint, not this specific variant. ${publicationReference(award)}`) : null;
}

function catalystQuestDelivery(identity: PassBReleaseIdentity, pe: ExportIndex,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const mission = pe.named.get("/Lotus/Types/Keys/SpyQuestKeyChain/SpyQuestFinalKey");
    if (mission?.citation.section !== "ExportKeys.json" || mission.label !== "Find the Arcane Machine"
        || !Array.isArray(mission.row.rewards) || !mission.row.rewards.some((reward) => reward.rewardType === "RT_STORE_ITEM"
            && reward.itemType === identity.gamePath)) return null;
    const delivery = publishedWikiLine(getPage, "Stolen Dreams", /^Arcane Machine: Alator \(Mars\)$/,
        /Upon extraction, players will be awarded blueprints for an \{\{Resource\|Orokin Catalyst\}\} and the \{\{Weapon\|Ether Daggers\}\}\.$/);
    return delivery && exportReleaseWithPublication(identity, mission, delivery,
        "Stolen Dreams uses this exact delivery handle to award the Orokin Catalyst Blueprint. The wrapper is not a second collectible blueprint.");
}

const OSTRON_RUG_COLORS: Readonly<Record<string, string>> = {
    Blue: "Blau", Green: "Verru", Orange: "Oraggu", Red: "Rahd", Yellow: "Yollau",
};

function reviewedDecorationRelease(identity: PassBReleaseIdentity, entry: ExportRow,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const { label, path, row } = entry;
    const color = /^\/Lotus\/Types\/Items\/ShipDecos\/LisetPropOstRug(Blue|Green|Orange|Red|Yellow)$/.exec(path)?.[1];
    if (color && label === `Ostron ${OSTRON_RUG_COLORS[color]} Rug`
        && string(row.icon).endsWith(`/OstMat${color}.png`) && string(row.deco).endsWith(`/LisetPropOstRug${color}`)) {
        const bundle = publishedWikiLine(getPage, "Market/Bundles", /^.+$/,
            /^\{\{MarketBox\|OstronRugCollection\.png\|Ostron Rug Collection\|plat\|135\|link=Decorations\/Orbiter Decorations\}\}$/);
        if (bundle) return exportReleaseWithPublication(identity, entry, bundle,
            `The bundle artwork exposes the same five striped rug colors; this is its ${color.toLowerCase()} rug, not a separately priced Market listing. "Ostron Rug Collection" artwork: https://wiki.warframe.com/images/OstronRugCollection.png?7569c (SHA-256 6b54372b78479818a2836a0b589ee5b9b13efe3d56c072d37c3521d07826a184).`);
    }
    const frame = /^\/Lotus\/Types\/Items\/ShipDecos\/StickerPictureFrame(Sparkly|Chromatic)$/.exec(path)?.[1];
    if (frame && label === `Display - ${frame} Peely Pix`
        && string(row.deco).endsWith(`/StickerFrame${frame}Deco`)
        && string(row.icon).endsWith(`/StickerPictureFrame${frame === "Sparkly" ? "B" : "C"}.png`)) {
        const display = publishedWikiLine(getPage, "The Hex (Syndicate)", /^Patch History$/,
            /^\*'''Display - Peely Pix:''' Display a Peely Pix of your choice at your Base of Operations\.$/);
        const upgrade = publishedWikiLine(getPage, "Temporal Archimedea", /^Peely Pix$/,
            /^Duplicates of a Peely Pix can be consumed to upgrade them\. 4 duplicates are needed to upgrade to Sparkly, while 5 are needed for Chromatic,/);
        if (display && upgrade) return exportReleaseWithPublication(identity, entry, display,
            `The display can show the selected ${frame} sticker appearance; there is no separate offer for this display form in the published store. ${publicationReference(upgrade)}`);
    }
    if (path === `${SHIP_DECORATIONS}TennoCon2026CommunityArtShowcaseTrophy`
        && label === "TennoCon 2026 Community Art Showcase Award"
        && string(row.icon).endsWith("/TennoCon2026CommunityArtShowcaseTrophy.png")
        && string(row.deco).endsWith("/TennoCon2026CommunityArtShowcaseTrophy")) {
        const archiveUrl = "https://wiki.warframe.com/w/User:Sparrows413/Unique_Inbox_Archive";
        const section = "TennoCon 2026 Community Art Showcase";
        const citation = wikiCitation({ url: archiveUrl, permanentUrl: `${archiveUrl}?oldid=2834278`, revid: 2834278,
            retrievedAtUtc: "2026-12-26T01:38:53.486Z", sha256: "530d2d2b10fd35a9ca3019454d0035c080e505ca27baceaccf87a225c3985e76" }, section);
        if (citation) return release(identity, "TennoCon 2026 inbox", citation, `Unique Inbox Archive#${section.replaceAll(" ", "_")}`, label,
            "We appreciate you, Tenno! Mesa Heirloom and a Community Art Showcase Award has been added to your account. Enjoy your well-deserved reward!\n* [[Decorations/Orbiter Decorations#TennoCon|TennoCon 2026 Community Art Showcase Award]], [[Glyph#TennoCon Glyphs|TennoCon 2026 Community Art Showcase Glyph]]",
            { limitations: [`The documented inbox grant identifies the exact decoration at ${exportLocator(entry)} (${entry.citation.permanentUrl}). The Glyph and Cosplay awards are separate items.`] });
    }
    return null;
}

function retiredRailjackResource(identity: PassBReleaseIdentity, entry: ExportRow,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    const spec = RETIRED_RAILJACK_RESOURCES[entry.path];
    if (!spec) return null;
    const [label, introducedVer] = spec;
    if (entry.label !== label || entry.citation.section !== "ExportResources.json"
        || entry.row.parentName !== "/Lotus/Types/Items/RailjackMiscItems/BaseRailjackItem"
        || !exactName(identity, label)) return null;
    const page = resolvedPage(label, getPage);
    const lead = page?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
    const patchHistory = page?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
    const citation = page && patchHistory && wikiCitation(page, patchHistory.heading);
    const leadSentence = lead?.wikitext.split("\n").find((line) =>
        new RegExp(`^\\{\\{Resource\\|${escapeRegExp(label)}\\}\\} (?:was|were) an? `).test(line));
    const introduction = new RegExp(`^\\{\\{ver\\|${escapeRegExp(introducedVer)}\\}\\}\\r?\\n\\*Introduced\\.$`, "m")
        .exec(patchHistory?.wikitext ?? "")?.[0];
    const removal = /^\{\{ver\|29\.10\}\}\r?\n\*Removed from (?:Railjack )?drop tables\.$/m
        .exec(patchHistory?.wikitext ?? "")?.[0];
    if (!lead || !lead.wikitext.includes("{{Archived}}") || !lead.wikitext.includes("{{Unavailable}}")
        || !leadSentence || !patchHistory || !citation || !introduction || !removal) return null;
    const distributionAnchor = `Update ${introducedVer}`;
    const retiredUpdate = "Update 29.10";
    return historicalRelease(release(identity, label, citation, `${patchHistory.locator} + Lead`, label,
        `{{Archived}}\n${leadSentence.trim()}\n\n[${patchHistory.locator}: ${distributionAnchor}]\n${introduction}\n\n[${patchHistory.locator}: ${retiredUpdate}]\n${removal}\n\n[Exact resource: ${exportLocator(entry)}, ${entry.citation.permanentUrl}]`, {
            limitations: ["Update 29.10 removed this resource from drop tables; existing inventory stock was retained."],
        }), { distributionAnchor, retiredUpdate });
}

function reviewedResourceRelease(identity: PassBReleaseIdentity, entry: ExportRow, pe: ExportIndex,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, official: PassBReleaseSources["officialDrops"]): PassBReleaseMatch | null {
    const { path, label, row, citation } = entry;
    if (!isPublished(row, citation.retrievedAtUtc) || !exactName(identity, label)) return null;
    const railjack = retiredRailjackResource(identity, entry, getPage);
    if (railjack) return railjack;
    if (path === "/Lotus/Types/Items/MiscItems/FormaAura" && label === "Omni Forma" && citation.section === "ExportResources.json"
        && row.parentName === "/Lotus/Types/Items/MiscItems/Forma") {
        const award = officialReleaseQuote(official, label);
        const rename = publishedWikiLine(getPage, label, /^Patch History$/,
            /^\*Aura Forma are now compatible for all Mod slots, instead of just Aura\. We’ve renamed this Forma to be called '''Omni Forma''' to reflect this change\.$/);
        if (award && rename) return release(identity, "DE Omni Forma reward", award.citation, award.locator, label, award.excerpt, {
            limitations: [`The built reward is ${exportLocator(entry)} (${citation.permanentUrl}), not Omni Forma Blueprint or Test Forma. ${publicationReference(rename)}`],
        });
    }
    if (path === "/Lotus/Weapons/Tenno/Melee/Swords/PrimeWar/PrimeWarWeapon" && citation.section === "ExportWeapons.json"
        && label === "War Prime" && row.parentName === "/Lotus/Weapons/Tenno/Melee/Swords/StalkerTwo/StalkerTwoGreatSword") {
        const award = publishedWikiLine(getPage, "War Prime", /^Acquisition$/,
            /^War Prime is acquired upon crafting \[\[Hunhow's Trinket\]\], which can be purchased from \[\[Hunhow\]\]/);
        if (award) return release(identity, "War Prime", award.citation, award.locator, label, award.excerpt,
            { limitations: [`Exact equipment: ${exportLocator(entry)} (${citation.permanentUrl}). The finished weapon is the crafting result, not a separate vendor offer.`] });
    }
    if (path === "/Lotus/Types/Items/InfestedFoundry/HelminthAppetiteCooldownReducer" && citation.section === "ExportResources.json"
        && row.parentName === "/Lotus/Types/Items/InfestedFoundry/HelminthOxides" && nameKey(label) === "sentient appetite") {
        const rank = publishedWikiLine(getPage, "Helminth", /^Metamorphosis$/,
            /^\| 8 \|\| 10125 \|\| 49500 \|\| '''Sentient Appetite'''<br \/>Feed Sentient resources to the Helminth,/);
        if (rank) return release(identity, "Helminth", rank.citation, rank.locator, label, rank.excerpt,
            { limitations: [`Exact progression feature: ${exportLocator(entry)} (${citation.permanentUrl}); not a separately dropped item.`] });
    }
    if (citation.section === "ExportResources.json" && row.productCategory === "ShipDecorations") {
        const decoration = reviewedDecorationRelease(identity, entry, getPage);
        if (decoration) return decoration;
        let listing: string | undefined;
        if (path === `${SHIP_DECORATIONS}NoraWolfOrnament` && label === "Saturn Six Ornament" && string(row.icon).endsWith("/NoraWolfDeco.png")) {
            listing = "SaturnSixOrnament.png              |link=Orbiter_Decorations#Nightwave          |[[Orbiter_Decorations#Nightwave|Saturn Six Ornament]]<br>{{Nc|40}}";
        } else if (path === `${SHIP_DECORATIONS}NoraSeasonThreeOrnament` && label === "Glassmaker Ornament" && string(row.icon).endsWith("/NoraSeasonThreeDeco.png")) {
            listing = "GlassmakerOrnament.png             |link=Orbiter_Decorations#Nightwave          |[[Orbiter_Decorations#Nightwave|Glassmaker Ornament]]<br>{{Nc|40}}";
        }
        const roster = listing && pinnedOmittedSection(getPage, NIGHTWAVE_OFFERINGS_PIN, "Ornaments");
        if (listing && roster) return release(identity, "Nightwave/Offerings", roster.citation, roster.locator, label, listing,
            { limitations: [`Exact decoration: ${exportLocator(entry)} (${citation.permanentUrl}). A rotating Cred listing is not an unrestricted Platinum offer.`] });
    }
    if (path === "/Lotus/Upgrades/Skins/Clan/Tennogen10YearBadgeItem" && citation.section === "ExportCustoms.json"
        && label === "TennoGen Decennial Emblem" && string(row.icon).endsWith("/Tennogen10YearSigil.png")) {
        return exportReleaseWithPublication(identity, entry, TENNOGEN_INBOX,
            "The inbox contained separate Sigil, Glyph and Emblem rewards; the localized name and Emblem path identify this exact one.");
    }
    if (path === "/Lotus/Types/Items/Emotes/CryForYouEmote" && citation.section === "ExportFlavour.json"
        && label === "Lament" && row.name === "/Lotus/Language/Emotes/CryForYouEmoteName" && string(row.icon).endsWith("/CryForYouEmote.png")) {
        const offer = publishedWikiLine(getPage, "Operation: Atramentum", /^Rewards$/,
            /^\{\{SynOfferBoxM\|LamentEmote\.png\|Emote\|Lament Emote\|Nightmare Tatters\|90\}\}$/);
        if (offer) return release(identity, "Operation: Atramentum", offer.citation, offer.locator, label, offer.excerpt,
            { limitations: ["The priced event offer is for the emote, not the similarly named Banshee description or Adis's soundtrack."] });
    }
    if (path === "/Lotus/Types/Items/SongItems/TheTeacherSongItem" && citation.section === "ExportResources.json"
        && row.parentName === "/Lotus/Types/Game/SongItem" && label === "The Teacher" && string(row.icon).endsWith("/TheTeacherStoreIcon.png")) {
        const offer = publishedWikiLine(getPage, "Somachord/Tones", /^Purchased from Vendors$/,
            /^\| \[\[Teshin\]\] \|\| \[\[The Teacher \(Soundtrack\)\|The Teacher\]\] \|\| 25 \{\{Resource\|Steel Essence\}\} \|\| \[\[The Steel Path\]\] unlocked$/);
        if (offer) return release(identity, "Somachord/Tones", offer.citation, offer.locator, label, offer.excerpt);
    }
    if (path === "/Lotus/Types/Items/SongItems/ProteaPrimeSongItem" && citation.section === "ExportResources.json"
        && row.parentName === "/Lotus/Types/Game/SongItem" && label === "Protea Prime Theme") {
        const row = publishedWikiLine(getPage, "Somachord/Tones", /^Purchased from Vendors$/,
            /^\| \[\[Varzia\]\] \|\| \[\[Protea Prime Theme "Double Time"\]\] \|\| 5 \{\{Resource\|Aya\}\} \|\|$/);
        if (row) return release(identity, "Somachord/Tones", row.citation, row.locator, label, row.excerpt);
    }
    if (path === "/Lotus/Weapons/CrewShip/ShrapnelShotgun/ShrapnelShotgun" && citation.section === "ExportRailjackWeapons.json"
        && label === "Laith" && row.parentName === "/Lotus/Weapons/CrewShip/RailjackTurretWeapon") {
        const member = pe.named.get(`${path}TierC`);
        const award = member?.label === "Laith MK III" && publishedWikiLine(getPage, "Laith", /^Acquisition$/,
            /^The '''Laith Mk III''' is researched in the \[\[Clan Dojo\]\]'s Dry Dock\.$/);
        if (award) return exportReleaseWithPublication(identity, entry, award,
            "The player-facing turret line exists; this is the base family, not a separate Mk III research payout.");
    }
    return null;
}

function publishedRecipeRelease(
    identity: PassBReleaseIdentity, recipe: ExportRow, result: ExportRow | undefined, resultLabel: string,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>, recipesByResult: ReadonlyMap<string, ExportRow[]>,
    caveArt: ReadonlyMap<string, GalleryListing & { recipe: Row }>, lookupLabel: (path: string) => string,
): PassBReleaseMatch | null {
    if (!nonsecret(recipe.row) || !isPublished(recipe.row, recipe.citation.retrievedAtUtc) || !positiveInteger(recipe.row.buildTime)) return null;
    const restore = typedRestoreBlueprint(identity, recipe, resultLabel, getPage, lookupLabel);
    if (restore) return restore;
    if (!exactName(identity, `${resultLabel} Blueprint`)) return null;
    const event = eventRecipeRelease(identity, recipe, resultLabel, getPage);
    if (event) return event;
    if (recipe.path.startsWith("/Lotus/Types/StoreItems/Consumables/Restoratives/NpcBuffs/") && recipe.row.consumeOnUse === false
        && recipe.row.num === 1 && /^\/Lotus\/Types\/Restoratives\/Consumable\/NpcBuffs\//.test(string(recipe.row.resultType))
        && Array.isArray(recipe.row.ingredients) && recipe.row.ingredients.some((part) =>
            part?.ItemType === "/Lotus/Types/Items/MiscItems/Eventium" && part.ItemCount === 2)) {
        const label = /^(Calcifin|Clotra|Adrenal|Refract) Stim$/.exec(resultLabel)?.[1];
        const award = label && publishedWikiLine(getPage, "Stims", /^Lead$/,
            /^'''Stims''' are special \[\[Equipment\]\] created from \[\[Synthula\]\] .+ Stims can be researched in the \[\[Tenno Lab\]\]\.$/);
        const row = label && publishedWikiLine(getPage, "Stims", /^Lead$/, new RegExp(`^${label} = ${label}Stim\\.png$`));
        if (award && row && recipesByResult.get(nameKey(resultLabel))?.length === 1) return exportReleaseWithPublication(identity, recipe,
            { ...award, excerpt: `${row.excerpt}\n${award.excerpt}` }, "The named research variant corresponds to a single reusable Synthula recipe, not a direct issue of the completed gear.");
    }
    if (recipe.path === "/Lotus/Types/Recipes/Drones/AdvancedResourceDroneBlueprint" && resultLabel === "Titan Extractor Prime"
        && recipe.row.resultType === "/Lotus/Types/Ship/AdvancedResourceDrone" && recipe.row.consumeOnUse === false && recipe.row.num === 1) {
        const award = publishedWikiLine(getPage, "Prime Access", /^Ember Prime$/,
            /^! align="right" \|\[\[Titan Extractor#Titan Extractor Prime\|Titan Extractor Prime\]\]<br \/>\(reusable blueprint\)$/);
        const sale = publishedWikiLine(getPage, "Prime Access", /^Notes$/,
            /^\* \[\[Titan Extractor\|Titan Extractor Prime\]\] was an exclusive item and could only be obtained by purchasing the Blaze pack or \(upgrading to\) the Inferno pack\.$/);
        if (award && sale) return exportReleaseWithPublication(identity, recipe, { ...award, excerpt: `${award.excerpt}\n${sale.excerpt}` },
            "The reusable blueprint was present in published Prime Access, not proven to be in current stock.");
    }
    if (recipe.path === "/Lotus/Types/Recipes/Components/SurgeEximusBallBlueprint" && resultLabel === "Surge Eximus Specter"
        && recipe.row.resultType === "/Lotus/Types/Restoratives/Consumable/SurgeEximusBall" && recipe.row.num === 1 && recipe.row.consumeOnUse === true) {
        const award = publishedWikiLine(getPage, "Fables & Frontiers", /^Rewards$/,
            /^\*Completion of the "Oops! All Eximus!" mission awards a blueprint for the \[\[Eximus#Surge\|Surge Eximus\]\] \[\[Specter\]\]\.$/);
        if (award) return exportReleaseWithPublication(identity, recipe, award, "This mission awards the exact craftable Specter blueprint, not the ready-built Specter.");
    }
    if (recipe.path === "/Lotus/Types/Recipes/Weapons/LowKatanaBlueprint" && resultLabel === "Dragon Nikana"
        && recipe.row.resultType === "/Lotus/Weapons/Tenno/Melee/Swords/KatanaAndWakizashi/LowKatana"
        && recipe.row.num === 1 && recipe.row.consumeOnUse === true && recipe.row.excludeFromMarket === true) {
        const title = "Dragon Nikana";
        const removal = publishedWikiLine(getPage, title, /^Patch History$/,
            /^\*Removed the Dragon Nikana from Clan Research and added in a new conversion blueprint to the Market\. This will allow users to upgrade their Nikana to the Dragon Nikana without having to first research said weapon\.$/);
        const prior = publishedWikiLine(getPage, title, /^Notes$/,
            /^\*The Dragon Nikana was previously unlockable via Clan research, requiring the \{\{Weapon\|Nikana\}\} to the researched\. \{\{ver\|13\.0\.3\|fix\}\} removed the Dragon Nikana from the Tenno Lab,/);
        const replication = publishedWikiLine(getPage, "Research", /^Lead$/,
            /Once research is complete, Tenno will be able to purchase the \[\[Blueprints\]\]/);
        const recipes = recipesByResult.get(nameKey(resultLabel));
        const nikana = "/Lotus/Weapons/Tenno/Melee/Swords/KatanaAndWakizashi/Katana";
        const needsNikana = ({ row }: ExportRow) => Array.isArray(row.ingredients) && row.ingredients.some((part) => object(part)?.ItemType === nikana);
        const conversion = recipes?.find(({ path }) => path === "/Lotus/Types/Recipes/Weapons/ConvertKatanaBlueprint");
        const exactRow = removal && prior && replication && recipes?.length === 2 && conversion?.row.resultType === recipe.row.resultType
            && marketEntry(conversion) && needsNikana(conversion) && Array.isArray(recipe.row.ingredients) && recipe.row.ingredients.length > 0
            && !needsNikana(recipe) && rawExportRow(recipe);
        if (exactRow && removal && prior && replication) {
            const proof = release(identity, title, removal.citation, `${removal.locator} + Notes`, recipe.path,
                `${prior.excerpt}\n${removal.excerpt}\n\n[Exact non-conversion recipe: ${recipe.citation.permanentUrl}, ${recipe.citation.revision}, SHA-256 ${recipe.citation.digest()}]\n${exactRow}`,
                { alias: recipe.path, limitations: [`The original research recipe does not consume a Nikana; the separately sold conversion does. ${publicationReference(replication)}`] });
            if (proof) return historicalRelease(proof, { distributionAnchor: "Clan Research", retiredUpdate: "Hotfix 13.0.3" });
        }
    }
    if (recipe.path === "/Lotus/Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint" && resultLabel === "Arcane Scorpion Helmet"
        && recipe.row.resultType === "/Lotus/Upgrades/Skins/Ninja/NinjaHelmetAlt" && recipe.row.num === 1 && recipe.row.consumeOnUse === true) {
        const offer = publishedWikiLine(getPage, "Ash Scorpion Helmet", /^Patch History$/,
            /^Nora Night’s latest Cred Offerings include the Arcane Scorpion Helmet Blueprint, a long retired item since Hotfix 13\.2\.3\. This item was actually meant to be a brand new Operator cosmetic, Operator Wolf Hood, but the backend data got a little switched around\. The Arcane Scorpion Helmet Blueprint will run it’s store life span, at which time the new Operator Wolf Hood will take its intended place in future rotations\.$/);
        if (offer) return historicalRelease(release(identity, "Ash Scorpion Helmet", offer.citation, offer.locator, `${resultLabel} Blueprint`, offer.excerpt,
            { limitations: [`This exact Wolf Hood recipe instead produces the Arcane Scorpion Helmet: ${exportLocator(recipe)} (${recipe.citation.permanentUrl}). This is the historical mis-offer, neither the original Arcane recipe nor the corrected Wolf Hood.`] }));
    }
    if (recipe.path === "/Lotus/Types/StoreItems/Consumables/Restoratives/InfestedSyringeBlueprint"
        && recipe.row.resultType === "/Lotus/Types/Restoratives/Consumable/InfestedSyringe" && resultLabel === "Antiserum Injector") {
        const title = "Antiserum Injector";
        const research = publishedWikiLine(getPage, title, /^Lead$/,
            /^The \{\{Resource\|Antiserum Injector\}\}.*Can be researched in a \[\[Clan Dojo\]\]'s \[\[Research\/Energy Lab\|Energy Lab\]\]\.$/);
        const section = resolvedPage(title, getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition");
        const build = section && readWikiBuildRecipe(section.wikitext, resultLabel);
        if (research && build && /^\|blueprint\s*=\s*15,000$/m.test(build.excerpt)
            && matchingWikiRecipe(build.row, recipe, resultLabel, lookupLabel)) {
            return exportReleaseWithPublication(identity, recipe, { ...research, excerpt: `${research.excerpt}\n${build.excerpt}` },
                "The named Energy Lab blueprint has the exact Foundry recipe; the functional gear is a separate record.");
        }
    }
    if (recipe.path === "/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint"
        && recipe.row.resultType === "/Lotus/Types/Restoratives/LisetAirSupport" && recipe.row.num === 100 && recipe.row.consumeOnUse === false) {
        const publication = publishedWikiLine(getPage, "Air Support Charges", /^100x Blueprint$/,
            /^The reusable blueprints for 100x Air Support Charges can be acquired through research in a \[\[Dojo\]\]'s \[\[Tenno Lab\]\]$/);
        if (publication) return exportReleaseWithPublication(identity, recipe, publication, "The exact reusable 100-charge blueprint has its own source; the 10-charge default does not prove it.");
    }
    if (recipe.path.startsWith("/Lotus/Types/Recipes/Fishing/FishBaits/") && resultLabel.endsWith(" Bait") && recipe.row.consumeOnUse === false
        && positiveInteger(recipe.row.num) && typeof recipe.row.resultType === "string" && recipe.row.resultType.startsWith("/Lotus/Types/Game/FishBait/")) {
        const title = "Fishing";
        const publication = publishedWikiLine(getPage, title, /^Bait$/,
            /^Prior to \{\{ver\|24\.6\}\}, Fisher Hai-Luk sold reusable bait blueprints, which have since been changed to pre-crafted baits\./);
        const section = resolvedPage(title, getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "Bait");
        const row = section?.wikitext.split(/^\|-\s*$/m).find((part) => part.trimStart().startsWith(`| ${resultLabel}\n`));
        const payout = row?.trim().split("\n", 2).join("\n");
        const price = payout?.match(/\|\|\s*\{\{cc\|(\d[\d,]*)\}\}<br\s*\/>/)?.[1];
        const ingredients = recipe.row.ingredients;
        if (publication && payout && price && Number(price.replaceAll(",", "")) === recipe.row.buildPrice
            && Array.isArray(ingredients) && ingredients.length > 0 && ingredients.every(({ ItemType, ItemCount }) => {
                const label = lookupLabel(string(ItemType));
                return label && payout.includes(`{{Resource|${label}}} (${ItemCount})`);
            }) && recipesByResult.get(nameKey(resultLabel))?.length === 1) {
            return exportReleaseWithPublication(identity, recipe, { ...publication, excerpt: `${publication.excerpt}\n${payout}` },
                "The named bait and the exact recipe materials were offered as a reusable blueprint before the vendor switched to built bait.");
        }
    }
    if (recipe.row.num !== 1) return null;
    const resultRecipes = recipesByResult.get(nameKey(resultLabel));
    if (resultRecipes?.filter(({ row }) => row.num === 1 && positiveInteger(row.buildTime)).length !== 1) return null;
    const leaf = recipe.path.slice(recipe.path.lastIndexOf("/") + 1);
    if (/^\/Lotus\/Types\/StoreItems\/Consumables\/Restoratives\/TitaniaQuest\/SpecterSummon\w+Blueprint$/.test(recipe.path)
        && /^\/Lotus\/Types\/Restoratives\/TitaniaQuest\/SpecterSummon\w+$/.test(string(recipe.row.resultType))
        && recipe.row.consumeOnUse === false && /^(?:Nightfall|Twilight|Sunrise) Apothic$/.test(resultLabel)) {
        const award = publishedWikiLine(getPage, "Apothic", /^Lead$/,
            /^Apothic blueprints are obtained by progressing through \[\[The Silver Grove\]\] quest\.$/);
        const page = resolvedPage("The Silver Grove", getPage);
        const section = page?.fullAcquisitionSections.find(({ heading }) => heading === resultLabel);
        const build = section && readWikiBuildRecipe(section.wikitext, resultLabel);
        if (award && page?.permanentUrl && build && matchingWikiRecipe(build.row, recipe, resultLabel, lookupLabel)) {
            return exportReleaseWithPublication(identity, recipe, award,
                `The ${resultLabel} quest stage (${page.permanentUrl}, ${section!.locator}) has this exact recipe:\n${build.excerpt}`);
        }
    }
    const scrawl = /^\/Lotus\/Types\/Recipes\/WeaponSkins\/HoverboardStickerPromo([BCD])Blueprint$/.exec(recipe.path)?.[1];
    if (scrawl && recipe.row.resultType === `/Lotus/Upgrades/Skins/Hoverboard/HoverboardStickerPromo${scrawl}` && recipe.row.consumeOnUse === true) {
        const publication = publishedWikiLine(getPage, "Clan Dojo", /^Patch History$/,
            /^\*The Greedy Milk, Hang Tenno, and Puppeteer K-Drive Scrawls are available in the Dojo Bash Lab Research\.$/);
        const research = publishedWikiLine(getPage, "Research/Ventkids' Bash Lab", /^Lead$/,
            new RegExp(`^! rowspan="5" \\| \\[\\[File:[^|]+\\|100px\\]\\]<br />\\[\\[K-Drive#Scrawl\\|${escapeRegExp(resultLabel)}\\]\\]$`, "i"));
        if (publication && research) return exportReleaseWithPublication(identity, recipe, publication,
            `The exact craftable Scrawl is listed in ${research.citation.permanentUrl} (${research.locator}): ${research.excerpt}`);
    }
    const armorSlot = /^\/Lotus\/Types\/Recipes\/OperatorArmour\/HardMode\/OperatorTeshin(Head|Arms|Body|Legs)Blueprint$/.exec(recipe.path)?.[1];
    const dragonSlot = /^\/Lotus\/Types\/StoreItems\/Consumables\/Restoratives\/(Damage|Health|Shield|Speed)DebuffKeyBlueprint$/.exec(recipe.path)?.[1];
    if (armorSlot && recipe.row.resultType === `/Lotus/Upgrades/Skins/Operator/Armour/Teshin/TeshinArmour${armorSlot}`
        && resultLabel === `Hawk Bishamo ${BISHAMO_SLOTS[armorSlot]}` && recipe.row.consumeOnUse === true) {
        const title = "Bishamo Armor Set";
        const acquisition = publishedWikiLine(getPage, title, /^Acquisition$/,
            /^The blueprints for the Bishamo Armor Set can be bought from \[\[Teshin\]\] for a total of 85 \{\{Resource\|Steel Essence\}\}\. Both Hawk and Lark armor variants will be awarded upon building the respective piece\.$/);
        const section = resolvedPage(title, getPage)?.fullAcquisitionSections.find(({ heading }) => heading === BISHAMO_SLOTS[armorSlot]);
        const build = section && readWikiBuildRecipe(section.wikitext, resultLabel);
        if (acquisition && build && matchingWikiRecipe(build.row, recipe, resultLabel, lookupLabel)) {
            return exportReleaseWithPublication(identity, recipe, { ...acquisition, excerpt: `${acquisition.excerpt}\n${build.excerpt}` },
                "The named set blueprint produces both Hawk and Lark cosmetics; the exact slot and matching recipe identify the blueprint.");
        }
    }
    if (dragonSlot && recipe.row.resultType === `/Lotus/Types/Restoratives/Upgraded/${dragonSlot}DebuffKey`
        && resultLabel === `${DRAGON_KEY_SLOTS[dragonSlot]} Dragon Key` && recipe.row.consumeOnUse === false) {
        const publication = publishedWikiLine(getPage, "Dragon Key", /^Acquisition$/,
            /^Blueprints may be obtained through the \[\[Clan Dojo\]\]'s Orokin Lab research/);
        const page = resolvedPage("Dragon Key", getPage);
        const variant = page?.fullAcquisitionSections.find(({ heading }) => heading === "Variants")?.wikitext.split("\n")
            .find((line) => line.startsWith(`|${DRAGON_KEY_SLOTS[dragonSlot]} Key:`));
        const build = readWikiBuildRecipe(page?.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition")?.wikitext ?? "", resultLabel);
        if (publication && variant && build && matchingWikiRecipe(build.row, recipe, resultLabel, lookupLabel)) {
            return exportReleaseWithPublication(identity, recipe, { ...publication, excerpt: `${publication.excerpt}\n${variant}\n${build.excerpt}` },
                "The matching key variant, reusable recipe, and Orokin Lab blueprint release are all documented.");
        }
    }
    const specter = /^\/Lotus\/Types\/Recipes\/Components\/(\w+Ball)Blueprint$/.exec(recipe.path)?.[1];
    if (specter && recipe.row.resultType === `/Lotus/Types/Restoratives/Consumable/${specter}` && recipe.row.consumeOnUse === true) {
        const spec = SPECTER_PAYOUTS[specter];
        if (spec?.[0] === resultLabel) {
            const [, enemy, syndicate] = spec;
            const publication = publishedWikiLine(getPage, "Specter", /^Syndicate Specters$/,
                /^Their blueprints can also be acquired from Syndicate death squads, with the type of blueprint awarded depending on their respective Syndicates\.$/);
            const section = resolvedPage("Specter", getPage)?.fullAcquisitionSections.find(({ heading }) => heading === "Syndicate Specters");
            const payout = section?.wikitext.split("\n").find((line) => line.startsWith(`|{{E|${enemy}}}<br />`) && line.includes(`{{Faction|${syndicate}}}`));
            if (publication && payout) return exportReleaseWithPublication(identity, recipe,
                { ...publication, excerpt: `${publication.excerpt}\n${payout.trimEnd()}` }, "The variant's own death squad awards its blueprint, not a prebuilt specter.");
        }
    }
    if (result?.row.productCategory === "ShipDecorations" && recipe.path.startsWith("/Lotus/Types/Recipes/SolarisRecipes/Nokko/")
        && recipe.row.consumeOnUse === false) {
        const art = caveArt.get(nameKey(resultLabel));
        if (art && matchingWikiRecipe(art.recipe, recipe, resultLabel, lookupLabel)) {
            return exportReleaseWithPublication(identity, recipe, art, "The retained award names the decoration blueprint, and its full crafting requirements match this recipe.");
        }
    }
    if (result?.row.productCategory === "Ships" && recipe.path.startsWith("/Lotus/Types/Recipes/LandingCraftRecipes/")
        && marketEntry(recipe) && positiveInteger(recipe.row.creditsCost)) {
        const article = resolvedPage(resultLabel, getPage);
        const lead = article?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
        const citation = article && wikiCitation(article, "Lead");
        const listing = lead?.wikitext.split("\n").find((line) => line.startsWith("{{Acquisition|")
            && /\bmain blueprint can be purchased from (?:the )?(?:\[\[Market\]\]|Market\b)/i.test(line));
        const price = lead?.wikitext.match(/^\|blueprint\s*=\s*([\d,]+)\s*$/m);
        if (lead && citation && listing && price && Number(price[1]!.replaceAll(",", "")) === recipe.row.creditsCost) {
            return exportReleaseWithPublication(identity, recipe, { citation, locator: lead.locator, excerpt: `${listing}\n${price[0].trimEnd()}` },
                "The article identifies the main blueprint Market offer at the exported Credit price, not the price of the built Landing Craft.");
        }
    }
    if (recipe.row.consumeOnUse === true && /^\/Lotus\/Types\/Recipes\/(?:Weapons\/WeaponParts|LandingCraftRecipes\/NightwaveShip)\//.test(recipe.path)) {
        const spec = COMPONENT_BLUEPRINT_PUBLISHERS.find(([pattern]) => pattern.test(leaf));
        if (spec) {
            const [, name, title, heading, statement] = spec;
            const parent = recipesByResult.get(nameKey(name))?.filter(({ row }) => Array.isArray(row.ingredients)
                && row.ingredients.some((part) => part?.ItemType === recipe.row.resultType && positiveInteger(part.ItemCount)));
            const publication = parent?.length === 1 && resultLabel.startsWith(`${name} `)
                && publishedWikiLine(getPage, title, heading, statement);
            if (publication) return exportReleaseWithPublication(identity, recipe, publication,
                `The exact crafted component is an ingredient of ${exportLocator(parent![0]!)} (${parent![0]!.citation.permanentUrl}).`);
        }
    }
    if (recipe.path.startsWith("/Lotus/Types/Items/ShipFeatureItems/Railjack/")
        && /^(?:RailjackNacelleLeft|RailjackNacelleRight)FeatureItemBlueprint$/.test(leaf)
        && /^(?:port|starboard) nacelle$/i.test(resultLabel)) {
        const publication = publishedWikiLine(getPage, "Rising Tide", /^Patch History$/,
            /^\*Changed resource requirements for Port Nacelle and Starboard Nacelle blueprints from 5 Control Modules to 500 Polymer Bundles in the Rising Tide Quest\./);
        if (publication) return exportReleaseWithPublication(identity, recipe, publication, "The publisher names both Nacelle recipes used during Rising Tide.");
    }
    const board = /^\/Lotus\/Types\/Vehicles\/Hoverboard\/HoverboardParts\/PartComponents\/HoverboardInfestedB\/HoverboardInfestedB(Deck|Engine|Front|Jet)Blueprint$/.exec(recipe.path)?.[1];
    if (board && recipe.row.resultType === recipe.path.slice(0, -"Blueprint".length) && recipe.row.consumeOnUse === true) {
        const [name, race] = INFESTED_HOVERBOARD_PARTS[board]!;
        const publication = name === resultLabel && publishedWikiLine(getPage, name, /^Acquisition$/,
            new RegExp(`^The blueprint can be acquired by completing the \\[\\[K-Drive Race\\]\\] '''"${race}"''' on the \\[\\[Cambion Drift\\]\\]\\.`));
        if (publication) return exportReleaseWithPublication(identity, recipe, publication, "The item-specific article names its race and distinguishes the blueprint award from the assembled board.");
    }
    for (const [path, name, statement] of SINGLE_RECIPE_PUBLICATIONS) {
        if (recipe.path !== path || nameKey(resultLabel) !== nameKey(name)) continue;
        const publication = publishedWikiLine(getPage, name, /^Acquisition$/, statement);
        if (publication) return exportReleaseWithPublication(identity, recipe, publication, "The article describes award of this exact blueprint rather than its output.");
    }
    return null;
}

type DecorationScope = "helamek" | "bird3" | "dog-days" | "displays" | "informer";
interface DecorationListing extends GalleryListing {
    scope: DecorationScope;
    objective?: string;
}

// Group potential matches by punctuation, but only an independently matching Fornax
// case objective and exact export reward form can authorize the variant spelling.
function mysteryKey(label: string) {
    return nameKey(label).replace(/['’]/g, "");
}

function indexDecorationRelease(getPage: PassBReleaseSources["getWikiPage"]) {
    const decorations = new Map<string, DecorationListing[]>();
    const zephyrUi = new Map<string, GalleryListing>();
    const caveArt = new Map<string, GalleryListing & { recipe: Row }>();
    const packDisplays = new Map<string, GalleryListing & { description: string }>();
    if (!getPage) return { decorations, zephyrUi, caveArt, packDisplays };

    const addGalleryRows = (scope: DecorationScope, citation: Citation, locator: string, text: string,
        accept: (caption: string) => boolean, context?: string) => {
        for (const { file, label, caption, excerpt } of wikiGalleryRows(text)) {
            if (accept(caption)) addToIndex(decorations, mysteryKey(label), { scope, citation, label,
                locator: `${locator} (${file})`, excerpt: context ? `${context}\n${excerpt}` : excerpt });
        }
    };
    const section = (title: string, heading: string) => {
        const page = resolvedPage(title, getPage);
        const citation = page && wikiCitation(page, heading);
        const content = page?.fullAcquisitionSections.find((part) => part.heading === heading);
        return citation && content ? { citation, ...content } : null;
    };
    const helamek = section("Helamek", "Offerings");
    if (helamek) {
        const gallery = helamek.wikitext.match(/<section begin=helamekdecorations\s*\/>[\s\S]*?<section end=helamekdecorations\s*\/>/i);
        if (gallery) addGalleryRows("helamek", helamek.citation, helamek.locator, gallery[0],
            (caption) => /\{\{Resource\|Chips\|[1-9]\d*(?:,\d{3})*\}\}/i.test(caption));
    }
    const bird = section("Bird 3", "Shiny Treasures");
    if (bird) {
        const offer = bird.wikitext.split("\n").find((line) => /^Bird 3 offers Entrati Laboratory decor in exchange for resources\b/.test(line));
        const gallery = bird.wikitext.match(/<section begin=bird3decorations\s*\/>[\s\S]*?<section end=bird3decorations\s*\/>/i);
        if (offer && gallery) addGalleryRows("bird3", bird.citation, bird.locator, gallery[0], () => true, offer);
    }
    const dogDays = readMarketBundle(resolvedPage("Dog Days Noggle Pack", getPage));
    if (dogDays && /Noggle Statue\]\] bundle which contains the following items/.test(dogDays.lead)) {
        addGalleryRows("dog-days", dogDays.citation, dogDays.locator, dogDays.lead,
            (caption) => /\{\{pc\|[1-9]\d*\}\}/i.test(caption), dogDays.listing);
    }
    const displays = section("Decorations/Orbiter Decorations", "Displays");
    if (displays) {
        // These panels explicitly describe distribution. Mere image catalogs (e.g. Cave Art) do not.
        for (const panel of displays.wikitext.split(/^\|-\|\s*/m).slice(1)) {
            const heading = panel.match(/^([^=\r\n]+)=/)?.[1]?.trim();
            if (heading === "Market" || heading === "Conquera") {
                addGalleryRows("displays", displays.citation, displays.locator, panel,
                    (caption) => /\{\{(?:cc|pc)\|[1-9]\d*(?:,\d{3})*\}\}/i.test(caption), `|-|${heading}=`);
            } else if (heading === "Pride (Event)") {
                const offer = panel.split("\n").find((line) => line === "Purchasable for {{cc|1}} from the [[Market]] during [[Pride_(Event)|Pride]].");
                if (offer) addGalleryRows("displays", displays.citation, displays.locator, panel, () => true, offer);
            } else if (heading === "Other") {
                addGalleryRows("displays", displays.citation, displays.locator, panel, (caption) =>
                    /^(?:\[\[The Glast Gambit\]\] Reward|(?:Awarded by|Achieving \d+ points in|Completing)\s+|\[https:\/\/(?:www\.|forums\.)?warframe\.com\/[^\s\]]+ [^\]]+ Supporter Pack\])/i.test(caption.trim()));
            }
        }
    }
    const informer = section("The Fornax Informer", "Rewards");
    if (informer) {
        const rewards = informer.wikitext.match(/^\*\[\[Decorations\]\]:\r?\n((?:\*\*[^\n]+\n?)+)/m)?.[1];
        for (const line of rewards?.trimEnd().split("\n") ?? []) {
            const match = line.match(/^\*\*(.+?) - Solve (?:the case of (.+?)\.|(all three cases)\.)\s*$/);
            if (match?.[1]) addToIndex(decorations, mysteryKey(match[1]), { scope: "informer", label: match[1],
                objective: match[2] ?? match[3], citation: informer.citation, locator: informer.locator, excerpt: line.trim() });
        }
    }
    const deepmines = section("Deepmines", "Cave Art and Somachords");
    if (deepmines) {
        const award = deepmines.wikitext.split("\n").find((line) => line.includes("interacting with them awards a Cave Art [[decoration]] blueprint"));
        if (award) for (const row of deepmines.wikitext.split(/^\|-/m).slice(1)) {
            const label = row.match(/\[\[Orbiter Decorations#Posters\|([^\]|]+ Cave Art)\]\]/)?.[1];
            const recipe = label && readWikiBuildRecipe(row, label);
            if (!label || !recipe) continue;
            caveArt.set(nameKey(label), { citation: deepmines.citation, locator: `${deepmines.locator} (${label})`, label,
                excerpt: `${award}\n${row.trim()}`, recipe: recipe.row });
        }
    }
    for (const year of [2024, 2025, 2026]) {
        const title = `TennoCon/${year}/Digital Pack`;
        const pack = section(title, "Contents");
        const lead = section(title, "Lead");
        const sale = lead?.wikitext.split("\n").find((line) => /\b(?:was|became) available for purchase (?:from|on)\b/i.test(line));
        if (!pack || !sale) continue;
        for (const row of wikiGalleryRows(pack.wikitext)) {
            if (row.label !== `TennoCon ${year} Display` || !row.caption.trim()) continue;
            packDisplays.set(`${SHIP_DECORATIONS}Tennocon${year}Display`, { citation: pack.citation,
                locator: `${pack.locator} (${row.file}) + Lead`, label: row.label,
                excerpt: `${sale}\n${row.excerpt}`, description: readWikiLabels(row.caption).trim() });
        }
    }
    const zephyr = readMarketBundle(resolvedPage("Zephyr Harrier Collection", getPage));
    const includes = zephyr?.infobox.match(/^\|\s*Includes\s*=\s*(.+)$/im)?.[0];
    if (zephyr && includes) {
        for (const [, label] of includes.matchAll(/\[\[Settings\/Interface\|([^\]|]+)\]\]/g)) {
            if (label) zephyrUi.set(nameKey(label), { citation: zephyr.citation, locator: zephyr.locator,
                label, excerpt: `${includes}\n${zephyr.listing}` });
        }
    }
    return { decorations, zephyrUi, caveArt, packDisplays };
}

function decorationRelease(identity: PassBReleaseIdentity, entry: ExportRow | undefined, exactItems: readonly Row[],
    allCitation: Citation | null, listings: ReadonlyMap<string, DecorationListing[]>,
    ownerByName: ReadonlyMap<string, string | null>, vendorOfferIds: PassBReleaseSources["vendorOfferIds"]) {
    const { canonicalId, gamePath: path, displayName } = identity;
    if (!canonicalId.startsWith(`items:${SHIP_DECORATIONS}`)) return null;
    const exportItem = entry?.citation.section === "ExportResources.json" && entry.row.productCategory === "ShipDecorations" ? entry : null;
    const wfcdItem = exactItems.length === 1 && exactItems[0]?.type === "Ship Decoration" ? exactItems[0] : null;
    const key = nameKey(displayName);
    const rawLabel = exportItem?.label ?? string(wfcdItem?.name);
    if (key !== nameKey(rawLabel) || ownerByName.get(lookupKey(rawLabel)) !== canonicalId) return null;
    if (exportItem && !isPublished(exportItem.row, exportItem.citation.retrievedAtUtc)) return null;
    const citation = exportItem?.citation ?? allCitation;
    if (!citation) return null;
    const locator = exportItem ? exportLocator(exportItem) : `All.json#${path}`;
    const familyPath = path.slice(SHIP_DECORATIONS.length);
    const wikiKey = path === `${SHIP_DECORATIONS}1999ComicCoverPoster` && key === "warframe: 1999 graphica cover display"
        ? "warframe 1999 graphica cover display" : mysteryKey(displayName);
    for (const hit of listings.get(wikiKey) ?? []) {
        switch (hit.scope) {
            case "helamek":
                // The priced roster alone cannot distinguish a decoration from a medallion or a prop sibling.
                if (!wfcdItem || !familyPath.startsWith("TauFornax/")
                    || vendorOfferIds?.[`syndicate_fornax_alliance::helamek::${hit.label}`] !== canonicalId) continue;
                break;
            case "bird3":
                if (!exportItem || !familyPath.startsWith("EntratiLabs/")
                    || !string(exportItem.row.deco).startsWith("/Lotus/Objects/Tenno/Props/OrokinPlaceables/OrokinEntrati/")) continue;
                break;
            case "dog-days":
                if (!exportItem || !familyPath.startsWith("Events/")
                    || !string(exportItem.row.icon).startsWith("/Lotus/Interface/Icons/StoreIcons/Event/WaterFight/")) continue;
                break;
            case "displays":
                if (!exportItem || !/^\/Lotus\/Interface\/Icons\/StoreIcons\/ShipDecos\/(?:Displays|Posters)\//.test(string(exportItem.row.icon))) continue;
                break;
            case "informer": {
                if (!wfcdItem || !/^TauFornax\/Newspaper(?:Clue\d+Poster|SingleA)$/.test(familyPath)) continue;
                const description = mysteryKey(string(wfcdItem.description));
                const objective = mysteryKey(hit.objective ?? "").replace(/^the /, "");
                const sameReward = objective === "all three cases" ? description.includes("rewarded for completing all three original mysteries on fornax")
                    : objective && description.includes(`rewarded for completing the ${objective} mystery on fornax`);
                if (!sameReward || mysteryKey(hit.label) !== mysteryKey(rawLabel)) continue;
                break;
            }
        }
        const corroboratedSpelling = hit.scope === "informer" || (path === `${SHIP_DECORATIONS}1999ComicCoverPoster`
            && hit.scope === "displays" && hit.label === "Warframe 1999 Graphica Cover Display");
        const alias = corroboratedSpelling && !exactName(identity, hit.label) && !ownerByName.has(lookupKey(hit.label)) ? hit.label : undefined;
        const match = release(identity, hit.locator.split("#", 1)[0]!, hit.citation, hit.locator, hit.label, hit.excerpt,
            { alias, limitations: [`Exact display form resolved from ${locator} (${citation.permanentUrl}).`] });
        if (match) return match;
    }
    return null;
}

const LUCKY_KAVAT_BUNDLES: Readonly<Record<string, [title: string, color: string]>> = {
    LuckyKavat: ["Start Anew Bundle", "Turquoise"],
    LuckyKavatWhite: ["Blessing & Fortune Bundle", "White"],
    LuckyKavatGold: ["Luminous Brilliance Bundle", "Gold"],
};

function packagedDecorationRelease(identity: PassBReleaseIdentity, entry: ExportRow | undefined,
    getPage: NonNullable<PassBReleaseSources["getWikiPage"]>): PassBReleaseMatch | null {
    if (entry?.citation.section !== "ExportResources.json" || entry.row.productCategory !== "ShipDecorations"
        || !exactName(identity, entry.label) || !isPublished(entry.row, entry.citation.retrievedAtUtc)) return null;
    const leaf = identity.gamePath.slice(identity.gamePath.lastIndexOf("/") + 1);
    const cat = LUCKY_KAVAT_BUNDLES[leaf];
    if (cat && identity.gamePath === `${SHIP_DECORATIONS}WeGame/${leaf}`
        && entry.row.deco === `/Lotus/Objects/Tenno/Props/LuckyKavat/${leaf}Deco`) {
        const [title, color] = cat;
        if (entry.label !== `${color} Lucky Kavat`) return null;
        const bundle = readMarketBundle(resolvedPage(title, getPage));
        const included = bundle?.lead.split("\n").find((line) => line === `${color}LuckyKavat.png|${color} Lucky Kavat decoration<br>(bundle only)`);
        if (bundle && included) return release(identity, title, bundle.citation, bundle.locator, entry.label,
            `${bundle.listing}\n${included}`, { limitations: [`Exact bundle decoration: ${exportLocator(entry)} (${entry.citation.permanentUrl}).`] });
    }
    if (identity.gamePath === `${SHIP_DECORATIONS}Venus/${leaf}` && /^TNWGlint[A-Z]\w*Display$/.test(leaf)
        && entry.row.deco === `/Lotus/Objects/Tenno/Props/Ships/LandCraftPlayerProps/${leaf}`
        && entry.row.icon === `/Lotus/Interface/Icons/StoreIcons/ShipDecos/Displays/${leaf}.png`) {
        const title = "Decorations/Orbiter Decorations";
        const page = resolvedPage(title, getPage);
        const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Displays");
        const citation = page && wikiCitation(page, "Displays");
        const series = section?.wikitext.match(/^(\|\[\[File:WeAreSeasons'PosterSeries\.png\|130px\]\]<br>We Are Seasons' Poster Series<br>\{\{pc\|300\}\})\r?\n((?:\|\[\[File:[^\r\n]+>[^\r\n]+\r?\n)+)\|\}/m);
        const poster = series?.[2]?.split(/\r?\n/).find((line) => line.endsWith(`<br>${entry.label}`));
        if (section && citation && poster) return release(identity, "We Are Seasons' Poster Series", citation, section.locator, entry.label,
            `${series![1]}\n${poster}`, { limitations: [`Exact poster: ${exportLocator(entry)} (${entry.citation.permanentUrl}); the price is for the bundle.`] });
    }
    return null;
}

function indexHexDateScenes(items: ReadonlyMap<string, Row[]>) {
    const groups = new Map<string, Array<{ path: string; label: string; description: string }>>();
    for (const [path, rows] of items) {
        const member = HEX_DATE_PATH.exec(path)?.[1];
        if (!member || rows.length !== 1) continue;
        const row = rows[0]!;
        const label = string(row.name);
        const description = string(row.description);
        if (row.codexSecret !== false || row.type !== "Misc" || !label.startsWith(`${member}'s `)
            || !label.endsWith(" Date") || description !== `Relive the memory of a date with ${member}.`) continue;
        addToIndex(groups, member, { path, label, description });
    }
    const exact = new Map<string, { label: string; description: string }>();
    for (const scenes of groups.values()) {
        if (scenes.length !== 5 || new Set(scenes.map(({ label }) => nameKey(label))).size !== 5) continue;
        for (const scene of scenes) exact.set(scene.path, scene);
    }
    return exact;
}

/** Build deterministic indexes from pinned observations; page lookups must also return pinned observations. */
export function buildPassBReleaseCorroboration(sources: PassBReleaseSources): PassBReleaseCorroboration {
    const pe = indexExport(sources.publicExport);
    const officialRecipes = indexOfficialRecipes(sources.officialRecipes);
    const wiki = indexWiki(sources.wikiModules ?? [], founderInboxQuote(sources.getWikiPage));
    const publishedScan = indexScanPublications(pe, wiki.scans, sources);
    const galleries = indexWikiGalleries(sources.getWikiPage);
    const itemListings = indexPublishedItemListings(sources.getWikiPage);
    const conversions = helmetConversionPublications(sources.getWikiPage);
    const animationSale = sources.getWikiPage && publishedWikiLine(sources.getWikiPage, "Animation Set", /^Patch History$/,
        /^\*You can now equip the 40\+ Agile and Noble stances across all Warframes! Each Stance is unlocked with Platinum and will work across all Warframes once purchased\.$/);
    const { decorations, zephyrUi, caveArt, packDisplays } = indexDecorationRelease(sources.getWikiPage);
    const conAwards = indexTennoConAwards(sources.getWikiPage);
    const giftOffers = indexDirectGiftz(sources.getWikiPage);
    const incarnonRotation = indexIncarnonRotation(sources.getWikiPage);
    const { notes: patches, tatters, classroomScene, hexDates, recipeAwards, arcaneBlueprints } = indexPatchlogs(sources.patchlogs);
    const items = new Map<string, Row[]>();
    const all = sources.warframeItems;
    const allCitation = all && validRevision(all) ? manifestCitation(all, { name: "All.json", text: all.text }, "corroborating") : null;
    if (all && allCitation) for (const row of JSON.parse(all.text) as Row[]) {
        const path = string(row.uniqueName);
        if (path.startsWith("/Lotus/")) addToIndex(items, path, row);
    }
    const hexScenes = hexDates ? indexHexDateScenes(items) : null;
    const capturaDates = hexDates && sources.getWikiPage && publishedWikiLine(sources.getWikiPage, "Captura", /^Patch History$/,
        /^;THE HEX CAPTURA SCENE DATES$/);
    const ownerByName = new Map<string, string | null>();
    for (const { displayName, aliases, canonicalId } of sources.identities) {
        for (const label of [displayName, ...(aliases ?? [])]) {
            if (typeof label !== "string") continue;
            const key = lookupKey(label);
            if (!key || GENERIC_NAMES.test(key)) continue;
            const existing = ownerByName.get(key);
            if (existing === undefined) ownerByName.set(key, canonicalId);
            else if (existing !== canonicalId) ownerByName.set(key, null);
        }
    }
    const exportLimitations = pe.dictionaryUrl ? [`English names are resolved against ${pe.dictionaryUrl}.`] : [];
    const lookupLabel = (path: string): string => pe.named.get(path)?.label ?? string(items.get(path)?.[0]?.name);
    const recipesByResult = new Map<string, ExportRow[]>();
    for (const recipe of pe.recipes.values()) {
        const result = nameKey(lookupLabel(string(recipe.row.resultType)));
        if (result) addToIndex(recipesByResult, result, recipe);
    }
    const unverified: PassBReleaseMatch = { kind: "unverified", reason: "No exact affirmative publication in the pinned release sources." };

    return {
        find(identity, { requireDistribution = false } = {}) {
            const { canonicalId, gamePath: path } = identity;
            if (!path.startsWith("/Lotus/") || canonicalId.replace(/^[^:]+:/, "") !== path) return unverified;
            const exclusion = getNonPlayableRecordInfo(canonicalId);
            // A read-only catalog classification cannot hide a contradictory
            // exact payout when the review is challenging that classification.
            if (exclusion && !requireDistribution) {
                if (exclusion.status === "unreleased_unverified" && canonicalId.startsWith("items:")) {
                    const rows = items.get(path);
                    const item = rows?.length === 1 ? rows[0] : undefined;
                    const dated = scheduledTennobaumReward(identity, item, allCitation)
                        ?? (!pe.named.has(path) && !pe.recipes.has(path) ? lunarPreload(identity, item, allCitation) : null);
                    if (dated) return dated;
                }
                if (exclusion.status !== "internal_engine_record" || !canonicalId.startsWith("items:/Lotus/Weapons/")) return unverified;
                const virtual = pe.virtuals.get(path);
                const child = pe.publicWeaponChildren.get(path);
                if (!virtual || !child || virtual.label || pe.named.has(path) || pe.recipes.has(path) || items.has(path)
                    || !string(virtual.row.parentName).startsWith("/Lotus/")
                    || Object.keys(virtual.row).some((key) => key !== "name" && key !== "parentName")) return unverified;
                const source = virtual.citation.section;
                const record = recordFor(identity, source, virtual.citation, exportLocator(virtual), path,
                    `${fields(path, virtual.row, ["parentName", "name"])}\n${quoteExport(child, ["name", "parentName", "codexSecret"])}`,
                    [`Positive weapon inheritance link: ${exportLocator(child)} (${child.citation.permanentUrl}, SHA-256 ${child.citation.digest()}).`], "supports_identity_only");
                return record ? { kind: "internal_engine_record", source, record, reason: exclusion.reason, alias: path } : unverified;
            }
            if (canonicalId.startsWith("scan:")) return scanEvidence(identity, pe, wiki.scans, sources.getWikiPage, publishedScan);
            if (canonicalId.startsWith("challenge:")) {
                return legacyMercenaryRelease(identity, sources.challengeRows, pe.dictionary, sources.getWikiPage)
                    ?? dedicationToTheCauseRelease(identity, sources.challengeRows, pe.dictionary)
                    ?? unverified;
            }
            if (!/^(?:items|mods|modsets):/.test(canonicalId)) return unverified;
            if (canonicalId === "items:/Lotus/StoreItems/Types/Recipes/Components/OrokinCatalystBlueprint" && sources.getWikiPage
                && exactName(identity, "Orokin Catalyst Blueprint (Store Delivery Wrapper)")) {
                const delivery = catalystQuestDelivery(identity, pe, sources.getWikiPage);
                if (delivery) return delivery;
            }
            if (sources.getWikiPage && canonicalId.startsWith("items:/Lotus/Upgrades/Stickers/")) {
                const sticker = peelyPixRelease(identity, sources.getWikiPage, ownerByName);
                if (sticker) return sticker;
            }
            const hexScene = hexScenes?.get(path);
            if (hexDates && capturaDates && hexScene && canonicalId.startsWith("items:") && exactName(identity, hexScene.label)) {
                // DE publishes every scene in each five-item set. Keep the
                // exact game identity separate from the publisher's wording.
                const match = release(identity, "DE Hex date scenes", hexDates.citation, hexDates.locator, hexScene.label,
                    `${hexDates.excerpt}\n\n[Exact game item identity, not part of the patch note]\n${path}\n${hexScene.label}\n${hexScene.description}`, {
                        limitations: [`Update 45 describes the whole set; neither publisher nor Wiki lists the individual names. The exact catalog has five distinct public scene records for this member. ${capturaDates.citation.permanentUrl} (${capturaDates.locator}, SHA-256 ${capturaDates.citation.digest()}): ${capturaDates.excerpt}`],
                    });
                if (match) return match;
            }
            const entry = pe.named.get(path);
            const recipe = pe.recipes.get(path);
            const resultPath = string(recipe?.row.resultType);
            const result = pe.named.get(resultPath);
            const resultLabel = lookupLabel(resultPath);
            const blueprintLabel = resultLabel && `${resultLabel} Blueprint`;
            const offerLabel = entry?.label || blueprintLabel;
            const exactItems = items.get(path) ?? [];
            if (canonicalId === "items:/Lotus/Upgrades/Skins/Koumei/KoumeiDeluxeAux" && sources.getWikiPage && allCitation && exactItems.length === 1) {
                const skin = items.get("/Lotus/Upgrades/Skins/Koumei/KoumeiDeluxeSkin");
                const proof = skin?.length === 1 && koumeiAuxiliaryRelease(identity, exactItems[0]!, skin[0]!, allCitation, sources.getWikiPage);
                if (proof) return proof;
            }
            if (entry && sources.getWikiPage && Object.hasOwn(SPECTER_REGIMENTS, path)) {
                const proof = retiredSpecterRegiment(identity, entry, sources.getWikiPage);
                if (proof) return proof;
            }
            if (canonicalId.startsWith("items:") && allCitation && exactItems.length === 1 && sources.getWikiPage
                && (path.startsWith("/Lotus/Upgrades/Skins/Brysko/") || path === "/Lotus/Types/TauFornax/Quest/OneMillionChipsItem")) {
                const published = releasedExactFornaxAsset(identity, exactItems[0]!, allCitation, sources.getWikiPage);
                if (published) return published;
            }
            if (canonicalId.startsWith("items:") && path.startsWith(INCARNON_ADAPTERS)) {
                const adapter = recipe ? result : entry;
                const award = adapter && adapterPublication(adapter, incarnonRotation);
                if (award && adapter) {
                    if (!recipe && exactName(identity, adapter.label)) {
                        const proof = release(identity, "The Circuit", award.citation, award.locator, adapter.label, award.excerpt,
                            { limitations: [`Exact adapter: ${exportLocator(adapter)} (${adapter.citation.permanentUrl}); the installation recipe is not the adapter award.`] });
                        if (proof) return proof;
                    } else if (recipe && exactName(identity, blueprintLabel) && isIncarnonInstallationRecipe(recipe, adapter)) {
                        return { kind: "unverified", reason: `The published reward is ${adapter.label}, not the hidden installation recipe that consumes it.` };
                    }
                }
            }
            if (entry && !recipe && canonicalId.startsWith("items:") && path.startsWith("/Lotus/Types/Gameplay/1999Wf/Gifts/")) {
                const gift = giftRelease(identity, entry, giftOffers);
                if (gift) return gift;
            }
            if (!recipe && sources.getWikiPage && exactItems.length === 1 && path.startsWith(SHIP_DECORATIONS)
                && ownerByName.get(lookupKey(identity.displayName)) === canonicalId) {
                const decoration = recoveredOrbiterDecoration(identity, entry, exactItems[0], conAwards, sources.getWikiPage);
                if (decoration) return decoration;
            }
            if (!recipe && sources.getWikiPage && exactItems.length && path.startsWith("/Lotus/Types/Recipes/Weapons/WeaponParts/Sent")) {
                const part = fornaxComponentPublication(identity, exactItems, ownerByName, sources.getWikiPage);
                if (part) return part;
            }
            if (sources.getWikiPage && canonicalId.startsWith("items:/Lotus/Types/Game/Projections/")) {
                const retainedRelic = archivedRelicRefinement(identity, items, sources.getWikiPage);
                if (retainedRelic) return retainedRelic;
            }
            if (entry && !recipe) {
                const publication = archivedNightwaveDecoration(identity, entry, sources.getFandomPage)
                    ?? (sources.getWikiPage && (reviewedResourceRelease(identity, entry, pe, sources.getWikiPage, sources.officialDrops)
                        ?? namedExportPublication(identity, entry, sources.getWikiPage, pe, classroomScene)));
                if (publication) return publication;
                const component = officialComponentRelease(identity, entry, pe, recipesByResult, sources.officialDrops);
                if (component) return component;
            }
            if (!recipe && officialRecipes && canonicalId.startsWith("items:")) {
                const component = nestedWarframeComponentRelease(identity, officialRecipes, items, sources.officialDrops);
                if (component) return component;
            }
            if (recipe?.row.num === 1 && positiveInteger(recipe.row.buildTime) && nonsecret(recipe.row)
                && isPublished(recipe.row, recipe.citation.retrievedAtUtc) && exactName(identity, blueprintLabel)) {
                const quest = QUEST_UNLOCK_RECIPES[path];
                const questRecipe = quest && resultLabel === quest[0] && resultPath === quest[1] && recipe.row.consumeOnUse === true;
                const distillingRecipe = path === DISTILLING_PRIME_RECIPE && resultLabel === "Distilling Extractor Prime"
                    && resultPath === "/Lotus/Types/Ship/AdvancedUcResourceDrone" && recipe.row.consumeOnUse === false;
                if (questRecipe || distillingRecipe) {
                    const publication = recipeAwards.get(path);
                    if (questRecipe && sources.getWikiPage) {
                        const jordas = path === "/Lotus/Types/Keys/GolemQuestKeyBlueprint";
                        const removed = jordas ? retiredJordasUnlock(sources.getWikiPage)
                            : publishedWikiLine(sources.getWikiPage, "Update 22", /^Lead$/,
                                /^\*Players who have the blueprints for The Limbo Theorem, Hidden Messages, or Patient Zero will now automatically receive the quest itself upon logging in\. The blueprints will be removed and if they were under construction, the resources and credits will be refunded \(except for the argon crystals for The Limbo Theorem, sorry!\)\.$/);
                        if (removed && (publication || path === "/Lotus/Types/Keys/LimboQuestKeyBlueprint")) {
                            // Use the exact quest name and recipe form. The patch's list uses
                            // "blueprints for ..." rather than the localized blueprint label.
                            const source = jordas ? "Junction" : "Update 22";
                            const proof = historicalRelease(release(identity, source, removed.citation, removed.locator, blueprintLabel,
                                `${removed.excerpt}${publication ? `\n\n[Prior award: ${publicationReference(publication)}]` : ""}\n\n[Exact unlock recipe: ${blueprintLabel}; ExportRecipes SHA-256 ${recipe.citation.digest()}]\n${fields(path, recipe.row, ["resultType", "consumeOnUse"])}`, {
                                    limitations: ["This records the historical quest unlock recipe, not a blueprint awarded during the quest."],
                                }), { distributionAnchor: publication?.citation.section ?? "The Limbo Theorem",
                                retiredUpdate: jordas ? "Specters of the Rail 1" : "Update 22" });
                            if (proof) return proof;
                        }
                    }
                    if (distillingRecipe) {
                        const packs = pinnedOmittedSection(sources.getWikiPage, PRIME_LEGENDS_PIN, "Varzia");
                        const roster = pinnedOmittedSection(sources.getWikiPage, PRIME_LEGENDS_PIN, "Prime Legends");
                        if (packs && roster) {
                            const distillingPacks = exportReleaseWithPublication(identity, recipe, {
                                ...packs,
                                excerpt: "** Frost, Mag, Ember and Rhino's Accessories Packs also include the Titan or Distilling Extractors and their blueprints.",
                            }, `The released reusable blueprint belongs to the Distilling Extractor Prime in the current pack roster. ${publicationReference({
                                ...roster,
                                excerpt: "* {{WF|Mag Prime}}\n** [[Distilling Extractor]] Prime\n* {{WF|Rhino Prime}}\n** [[Distilling Extractor]] Prime",
                            })}`);
                            if (distillingPacks) return distillingPacks;
                        }
                    }
                    const proof = publication && historicalRelease(exportReleaseWithPublication(identity, recipe, publication,
                        questRecipe ? "Historical quest unlock recipe, separate from any blueprint awarded by the quest."
                            : "Historical Prime Vault package containing both the built Prime extractor and its reusable blueprint."));
                    if (proof) return proof;
                }
            }
            if (animationSale && entry?.citation.section === "ExportFlavour.json" && entry.row.base === "/EE/Types/Engine/UIFlavourItem"
                && /^\/Lotus\/Upgrades\/Skins\/[^/]+\/Unlock\w+(?:Agile|Noble)$/.test(path) && exactName(identity, entry.label)
                && entry.row.codexSecret === true && entry.row.excludeFromMarket !== true && entry.row.hidden !== true
                && isPublished(entry.row, entry.citation.retrievedAtUtc) && positiveInteger(entry.row.platinumCost)) {
                const linked = pe.animationUnlocks.get(path);
                const animation = linked?.length === 1 ? linked[0] : undefined;
                if (animation && entry.row.name === animation.row.name && entry.row.icon === animation.row.icon) {
                    const proof = exportReleaseWithPublication(identity, entry, animationSale,
                        `The published animation at ${exportLocator(animation)} (${animation.citation.permanentUrl}) names this exact Market unlock in its requirement; the default animation itself is a different record.`);
                    if (proof) return proof;
                }
            }
            if (arcaneBlueprints && conversions && recipe && result?.citation.section === "ExportCustoms.json"
                && /^\/Lotus\/Types\/Recipes\/Helmets\/(?!Statless|Conversion)\w+Alt(?:[A-Z])?HelmetBlueprint$/.test(path)
                && /^Arcane .+ Helmet$/.test(resultLabel) && exactName(identity, blueprintLabel)
                && recipe.row.num === 1 && recipe.row.consumeOnUse === true && positiveInteger(recipe.row.buildTime)
                && nonsecret(recipe.row) && !resultPath.endsWith("Statless")
                && recipesByResult.get(nameKey(resultLabel))?.length === 1) {
                const helmet = conversions.helmets.get(nameKey(resultLabel));
                if (helmet) {
                    // DE confirms original Arcane blueprints were consumed by
                    // crafting, not the later stat-to-statless conversions.
                    // The archived roster names the exact output of this recipe.
                    const archive = conversions.sale;
                    const proof = release(identity, "Original Arcane Helmet blueprints", arcaneBlueprints.citation, arcaneBlueprints.locator,
                        blueprintLabel, `${arcaneBlueprints.excerpt}\n\n[Original Arcane helmet: ${archive.citation.permanentUrl}, ${archive.locator}, sha256:${archive.citation.digest()}]\n${helmet.line}\n${archive.excerpt}\n\n[Exact recipe: ${blueprintLabel} at ${exportLocator(recipe)}, ${recipe.citation.permanentUrl}]`);
                    if (proof?.kind === "released") return { ...proof, record: { ...proof.record, evidenceRole: "historical_only" },
                        retirement: { distributionAnchor: "original Arcane helmet", retiredUpdate: "Hotfix 13.2.3" } };
                }
            }
            if (conversions && recipe && result && result.citation.section === "ExportCustoms.json"
                && /^\/Lotus\/Types\/Recipes\/Helmets\/Conversion\w+Blueprint$/.test(path) && exactName(identity, blueprintLabel)
                && recipe.row.buildTime === 0 && recipe.row.consumeOnUse === true && recipe.row.num === 1 && nonsecret(recipe.row)
                && recipe.row.creditsCost === 1000 && Array.isArray(recipe.row.ingredients) && recipe.row.ingredients.length === 1) {
                const input = object(recipe.row.ingredients[0]);
                const from = pe.named.get(string(input?.ItemType));
                const helmet = from && conversions.helmets.get(nameKey(from.label));
                if (input?.ItemCount === 1 && from?.citation.section === "ExportCustoms.json" && helmet
                    && result.path === `${from.path}Statless` && nameKey(helmet.nonArcane) === nameKey(resultLabel)) {
                    const proof = exportReleaseWithPublication(identity, recipe,
                        { ...conversions.sale, excerpt: `${conversions.sale.excerpt}\n${helmet.line}` },
                        "Historical Market introduction of this stat-to-statless recipe, not a statless crafting blueprint or a current price.");
                    if (proof) return proof;
                }
            }
            if (recipe && sources.getWikiPage && isPublished(recipe.row, recipe.citation.retrievedAtUtc)) {
                const reviewed = focusLensRecipeRelease(identity, recipe, sources.getWikiPage, sources.officialDrops)
                    ?? risingTideRepairBlueprint(identity, recipe, sources.getWikiPage)
                    ?? sagekDuplicateBlueprint(identity, recipe, pe, sources.getWikiPage);
                if (reviewed) return reviewed;
                if (recipe.path === "/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipBlueprint"
                    && resultPath === "/Lotus/Types/Items/Ships/NoraShip" && nonsecret(recipe.row)
                    && recipe.row.num === 1 && recipe.row.consumeOnUse === true) {
                    const publication = publishedWikiLine(sources.getWikiPage, "Nightwave (Landing Craft)", /^Patch History$/,
                        /^\*\*New to Cred Offerings: Nightwave Landing Craft Blueprint & Components \(Engines, Avionics & Fuselage\)\s*$/);
                    if (publication) {
                        const proof = release(identity, "Nightwave (Landing Craft)", publication.citation, publication.locator,
                            "Nightwave Landing Craft Blueprint", publication.excerpt,
                            { limitations: [`The main blueprint's exact result is ${resultPath}; the component blueprints are separate.`] });
                        if (proof) return proof;
                    }
                }
                if (recipe.path === "/Lotus/Types/Recipes/Helmets/AshAltHelmetBlueprint"
                    && resultPath === "/Lotus/Upgrades/Skins/Ninja/NinjaHelmetAlt" && nonsecret(recipe.row)) {
                    const publication = publishedWikiLine(sources.getWikiPage, "Ash Scorpion Helmet", /^Patch History$/,
                        /^Nora Night’s latest Cred Offerings include the Arcane Scorpion Helmet Blueprint, a long retired item since Hotfix 13\.2\.3\./);
                    if (publication) {
                        const proof = release(identity, "Ash Scorpion Helmet", publication.citation, publication.locator,
                            "Arcane Scorpion Helmet Blueprint", publication.excerpt, { limitations: ["This publication documents past distribution only."] });
                        if (proof) return proof;
                    }
                }
                if (recipe.row.num === 1 && nonsecret(recipe.row) && recipe.row.consumeOnUse === true && result?.citation.section === "ExportCustoms.json") {
                    const name = resultLabel.replace(/ Helm$/, " Helmet");
                    const candidates = recipesByResult.get(nameKey(resultLabel));
                    if (exactName(identity, `${name} Blueprint`) && (!galleries.nightwave.has(nameKey(blueprintLabel))
                        || candidates?.filter(({ row }) => positiveInteger(row.buildTime) && row.consumeOnUse === true).length !== 1)) {
                        const page = resolvedPage(name, sources.getWikiPage);
                        const section = page?.fullAcquisitionSections.find(({ heading, wikitext }) =>
                            /^(?:Lead|Acquisition)$/.test(heading) && /\{\{BuildRequire\b/.test(wikitext));
                        const acquisition = publishedWikiLine(sources.getWikiPage, name, /^(?:Lead|Acquisition)$/,
                            /^(?:\*\s*)?(?:Its \[\[[Bb]lueprint\]\] can be acquired as a \[\[Nightwave(?:\/Offerings|#Cred[ _]Offerings)\|(?:Nightwave )?Cred Offering\]\](?: for \{\{Nc\|35\}\}|\.$)|.*It's blueprint can be bought from \[\[Daughter\]\] for '''45''' \{\{Resource\|Mother Token\}\} during \[\[Nights of Naberus\]\])/);
                        const build = section && readWikiBuildRecipe(section.wikitext, resultLabel);
                        if (acquisition && build && matchingWikiRecipe(build.row, recipe, resultLabel, lookupLabel)
                            && candidates?.filter((row) => matchingWikiRecipe(build.row, row, resultLabel, lookupLabel)).length === 1) {
                            const proof = exportReleaseWithPublication(identity, recipe, { ...acquisition, excerpt: `${acquisition.excerpt}\n${build.excerpt}` },
                                "The named item's acquisition text describes a blueprint and the full Wiki recipe matches this exact variant.");
                            if (proof) return proof;
                        }
                    }
                }
                const hound = houndPartRelease(identity, recipe, resultLabel, lookupLabel, sources.getWikiPage, ownerByName);
                if (hound) return hound;
                const proof = publishedRecipeRelease(identity, recipe, result, resultLabel, sources.getWikiPage, recipesByResult, caveArt, lookupLabel);
                if (proof) return proof;
            }
            if (entry?.citation.section === "ExportFlavour.json" && entry.row.base === "/Lotus/Types/Items/ColorPickerItem"
                && path.startsWith("/Lotus/Types/StoreItems/SuitCustomizations/") && exactName(identity, entry.label)
                && nonsecret(entry.row) && isPublished(entry.row, entry.citation.retrievedAtUtc)
                && [...(pe.namePaths.get(lookupKey(entry.label)) ?? [])].filter((candidate) =>
                    pe.named.get(candidate)?.row.base === entry.row.base).length === 1) {
                for (const hit of itemListings.get(nameKey(entry.label)) ?? []) {
                    if (hit.kind !== "Color Palette") continue;
                    const alias = nameKey(hit.label) === `${nameKey(entry.label)} color palette` && !ownerByName.has(lookupKey(hit.label))
                        ? hit.label : undefined;
                    const proof = release(identity, hit.locator.split("#", 1)[0]!, hit.citation, hit.locator, hit.label, hit.excerpt, {
                        alias, limitations: [`Typed palette identity: ${exportLocator(entry)} (${entry.citation.permanentUrl}).`],
                    });
                    if (proof) return proof;
                }
            }
            if (recipe && exactName(identity, blueprintLabel) && recipe.row.num === 1 && recipe.row.consumeOnUse === true
                && positiveInteger(recipe.row.buildTime) && nonsecret(recipe.row) && isPublished(recipe.row, recipe.citation.retrievedAtUtc)
                && recipesByResult.get(nameKey(resultLabel))?.filter(({ row }) => positiveInteger(row.buildTime)).length === 1) {
                for (const hit of itemListings.get(nameKey(blueprintLabel)) ?? []) {
                    if (hit.kind !== "Blueprint") continue;
                    const proof = release(identity, hit.locator.split("#", 1)[0]!, hit.citation, hit.locator, hit.label, hit.excerpt,
                        { limitations: [`Exact recipe: ${exportLocator(recipe)} (${recipe.citation.permanentUrl}).`] });
                    if (proof) return proof;
                }
            }
            if (entry?.citation.section === "ExportResources.json" && path.startsWith("/Lotus/Types/Recipes/Weapons/WeaponParts/")
                && !recipe && exactName(identity, entry.label) && nonsecret(entry.row)
                && pe.namePaths.get(lookupKey(entry.label))?.size === 1) {
                const parts = recipesByResult.get(nameKey(entry.label));
                const part = parts?.length === 1 ? parts[0] : undefined;
                const hit = part && part.row.resultType === path && nonsecret(part.row) && part.row.num === 1 && part.row.consumeOnUse === true
                    && positiveInteger(part.row.buildTime) && itemListings.get(nameKey(`${entry.label} Blueprint`))?.find(({ kind }) => kind === "Blueprint");
                if (hit) {
                    const proof = exportReleaseWithPublication(identity, entry, hit,
                        `This exact component is the crafted output of ${exportLocator(part!)} (${part!.citation.permanentUrl}), not the vendor's blueprint.`);
                    if (proof) return proof;
                }
            }
            if (path === `${SHIP_DECORATIONS}Venus/ClemTennobaumDisplay` && entry?.citation.section === "ExportResources.json"
                && entry.row.productCategory === "ShipDecorations" && entry.label === "Dashing Through the Vallis Display" && sources.getWikiPage) {
                const gallery = publishedWikiLine(sources.getWikiPage, "Decorations/Orbiter Decorations", /^Displays$/,
                    /^ClemTennobaumDisplay2022\.png\|'''Dashing Through the Vallis Display'''<br>''Tennobaum 2022 Gift Goal''$/);
                const tier = publishedWikiLine(sources.getWikiPage, "Tennobaum", /^2022$/,
                    /^ClemTennobaumDisplay2022\.png\|''Dashing Through the Vallis'' Display<br>65,000 Gift Goal$/);
                if (gallery && tier) {
                    const proof = release(identity, "Tennobaum 2022", gallery.citation, gallery.locator, entry.label, gallery.excerpt, { limitations: [
                        `${tier.citation.permanentUrl} (${tier.locator}): ${tier.excerpt}`,
                        "https://www.warframe.com/en/news/tennobaum-2022-ozeti (retrieved 2026-12-25T21:49:55.816Z, SHA-256 e5ea51b19bd63c05926c69d0c7333862aa4c5591ce4d604d3c515fc806535a51): Over the course of Tennobaum 2022, you gave over 80,000 gifts, smashing our expectations yet again! As a result, you earned all three tiers of Rewards including two limited-time Boosters, Glyphs and more.",
                    ] });
                    if (proof) return proof;
                }
            }
            if (entry?.citation.section === "ExportResources.json" && entry.row.productCategory === "ShipDecorations"
                && isPublished(entry.row, entry.citation.retrievedAtUtc)) {
                const prideLine = path === `${SHIP_DECORATIONS}Venus/PrideCommunityDisplay` && entry.label === "Pride Display I"
                    ? "Pride Display I, II, III and IV" : path === `${SHIP_DECORATIONS}Events/NeonPrideWings` && entry.label === "Neon Pride Wings"
                    ? "Neon Pride Wings (Deco)" : null;
                if (prideLine) {
                    const proof = release(identity, "Pride 2026", PRIDE_2026, "Pride 2026#Pride In-Game", entry.label,
                        `Several Pride items from previous years are also available, including:\n${prideLine}\nBoth the new and returning Pride items will be available via the in-game Market until June 30 at 11:59 p.m. ET.`,
                        { limitations: ["This identifies the published previous offer, not a current sale or the other display variants."] });
                    if (proof) return proof;
                }
            }
            const toy = path.startsWith(`${SHIP_DECORATIONS}AmazingEternals/`) && TENNOBAUM_TOYS[path.slice(path.lastIndexOf("/") + 1)];
            if (toy && entry?.citation.section === "ExportResources.json" && entry.row.productCategory === "ShipDecorations"
                && entry.label === toy && isPublished(entry.row, entry.citation.retrievedAtUtc)) {
                const proof = release(identity, TENNOBAUM_WRAP_UP.section, TENNOBAUM_WRAP_UP, "Tennobaum 2024 Wrap-Up#Unlocked rewards", toy,
                    `Rewards unlocked this Tennobaum will be available to claim from your Inbox from now until January 31 at 11:59 p.m. ET. You can see the full list of unlocked rewards below.\n${toy}`,
                    { limitations: ["This is the publisher's confirmed 2024 inbox reward, not evidence of a current sale."] });
                if (proof) return proof;
            }
            if (entry?.citation.section === "ExportWeapons.json" && nonsecret(entry.row) && exactName(identity, entry.label)
                && /^\/Lotus\/Weapons\/Sentients\/OperatorAmplifiers\/SentTrainingAmplifier\/SentAmpTraining(?:Barrel|Chassis|Grip)$/.test(path)
                && string(entry.row.parentName).startsWith("/Lotus/Weapons/Sentients/OperatorAmplifiers/LotusWeaponAmp") && sources.getWikiPage) {
                const given = publishedWikiLine(sources.getWikiPage, "Mote Amp", /^Lead$/,
                    /^The Mote Amp is automatically given by the \[\[Quills\]\] upon a player first visiting their chamber in /);
                const component = publishedWikiLine(sources.getWikiPage, "Mote Amp", /^Trivia$/,
                    /^\*When viewed in the Operator's arsenal, the Mote Amp's unique Brace, Scaffold, and Prism can be seen, similar to other constructed Amps, despite being pre-made\.$/);
                const label = escapeRegExp(entry.label);
                const item = publishedWikiLine(sources.getWikiPage, "Mote Amp", /^Trivia$/,
                    new RegExp(`^${label.replaceAll(" ", "")}\\.png\\|${label}$`));
                if (given && component && item) {
                    const proof = release(identity, "Mote Amp", item.citation, `${item.locator} + Lead`, entry.label,
                        `${given.excerpt}\n${component.excerpt}\n${item.excerpt}`, { limitations: ["This is a visible constituent of the pre-made Mote Amp, not a separately obtained Amp part."] });
                    if (proof) return proof;
                }
            }
            const decoration = decorationRelease(identity, entry, exactItems, allCitation, decorations, ownerByName, sources.vendorOfferIds);
            if (decoration) return decoration;
            if (sources.getWikiPage && path.startsWith(SHIP_DECORATIONS)) {
                const bundle = packagedDecorationRelease(identity, entry, sources.getWikiPage);
                if (bundle) return bundle;
            }
            if (sources.getWikiPage && path === "/Lotus/Upgrades/Skins/Clan/TauEmblemItem" && exactName(identity, "Tau Emblem")
                && exactItems.length === 1 && exactItems[0]?.name === "Tau Emblem" && exactItems[0]?.imageName === "TauEmblem.png") {
                const payout = publishedWikiLine(sources.getWikiPage, "Tau (Quest)", /^Lead$/,
                    /^\|reward\s*=.*\[\[File:TauEmblem\.png\|class=icon\]\] \[\[Emblem\|Tau Emblem\]\]$/);
                if (payout) {
                    const proof = release(identity, "Tau (Quest)", payout.citation, payout.locator, "Tau Emblem", payout.excerpt);
                    if (proof) return proof;
                }
            }
            if (canonicalId.startsWith(`items:${SHIP_DECORATIONS}`) && entry?.citation.section === "ExportResources.json"
                && entry.row.productCategory === "ShipDecorations" && isPublished(entry.row, entry.citation.retrievedAtUtc)
                && exactName(identity, entry.label)) {
                const art = caveArt.get(nameKey(entry.label));
                const foundry = art && recipesByResult.get(nameKey(entry.label))?.find((candidate) => candidate.row.resultType === path
                    && nonsecret(candidate.row) && isPublished(candidate.row, candidate.citation.retrievedAtUtc)
                    && matchingWikiRecipe(art.recipe, candidate, entry.label, lookupLabel));
                if (art && foundry) {
                    const match = release(identity, "Deepmines", art.citation, art.locator, art.label, art.excerpt,
                        { limitations: [`Crafted output ${path} of ${exportLocator(foundry)} (${foundry.citation.permanentUrl}); the Sprodling awards the blueprint, not the finished decoration.`] });
                    if (match) return match;
                }
                const pack = packDisplays.get(path);
                if (pack && exactItems.length === 1 && exactItems[0]?.type === "Ship Decoration"
                    && nameKey(string(exactItems[0].description)) === nameKey(pack.description)) {
                    const owner = ownerByName.get(lookupKey(pack.label));
                    const alias = owner === undefined ? pack.label : undefined;
                    const match = release(identity, "Wiki Digital Pack", pack.citation, pack.locator, pack.label, pack.excerpt,
                        { alias, limitations: [`Exact display: ${exportLocator(entry)} (${entry.citation.permanentUrl}). This records past distribution, not an active offer.`] });
                    if (match) return match;
                }
            }
            if (tatters && canonicalId.startsWith("items:") && entry?.citation.section === "ExportResources.json"
                && entry.row.productCategory === "ShipDecorations" && nonsecret(entry.row)
                && isPublished(entry.row, entry.citation.retrievedAtUtc) && entry.label === tatters.label) {
                // DE explicitly announced every separate tatter, not a selection or one representative variant.
                const slot = path.match(/^\/Lotus\/Types\/Items\/ShipDecos\/NarinPoem\/NarinPoem([A-H])$/)?.[1];
                if (slot && entry.row.deco === `/Lotus/Objects/Tenno/Props/NarinPoems/Poem${slot}`) {
                    const match = release(identity, "DE Classroom Supplies", tatters.citation, `DEPatchNotes#${TATTERS_UPDATE} (Classroom Supplies)`,
                        tatters.label, tatters.excerpt, { limitations: [`Individual decoration: ${exportLocator(entry)} (${entry.citation.permanentUrl}).`] });
                    if (match) return match;
                }
            }
            const themeBundle = entry?.citation.section === "ExportFlavour.json" && entry.row.excludeFromMarket === true
                && typeof entry.row.base === "string" && ZEPHYR_UI_BASES[path] === entry.row.base
                && nonsecret(entry.row) && isPublished(entry.row, entry.citation.retrievedAtUtc)
                && ownerByName.get(lookupKey(entry.label)) === canonicalId ? zephyrUi.get(nameKey(entry.label)) : undefined;
            if (themeBundle && entry) {
                const match = release(identity, "Wiki Market bundle", themeBundle.citation, themeBundle.locator, themeBundle.label, themeBundle.excerpt,
                    { limitations: [`Exact UI asset: ${exportLocator(entry)} (${entry.citation.permanentUrl}).`, ...exportLimitations] });
                if (match) return match;
            }

            // An explicitly available default or listed Market item is distinct from a datamined price on an excluded row.
            const direct = recipe ?? entry;
            const directLabel = recipe ? blueprintLabel : entry?.label;
            if (direct && directLabel && nonsecret(direct.row) && isPublished(direct.row, direct.citation.retrievedAtUtc)) {
                const defaultUnlock = direct.row.alwaysAvailable === true;
                const market = marketEntry(direct) && (recipe
                    ? result && nonsecret(result.row) && pe.namePaths.get(lookupKey(resultLabel))?.size === 1
                        && recipesByResult.get(nameKey(resultLabel))?.filter(marketEntry).length === 1
                    : pe.namePaths.get(lookupKey(directLabel))?.size === 1);
                if ((defaultUnlock && (!recipe || positiveInteger(recipe.row.num))) || market) {
                    const source = `${direct.citation.section}:${defaultUnlock ? "default" : "market"}`;
                    const excerpt = recipe
                        ? `${directLabel}\n${quoteExport(direct, EXPORT_RECIPE_FIELDS)}${result ? `\n${quoteExport(result, ["name"])}` : ""}`
                        : quoteExport(direct, EXPORT_ITEM_FIELDS);
                    const match = release(identity, source, direct.citation, exportLocator(direct), directLabel, excerpt,
                        { limitations: exportLimitations });
                    if (match) return match;
                }
            }
            if (offerLabel) for (const offer of pe.distributions.get(path) ?? []) {
                const { entry: parent, evidence } = offer;
                const match = release(identity, parent.citation.section, parent.citation, `${exportLocator(parent)} → ${path}`,
                    offerLabel, `${offerLabel}\n${parent.label}\n${evidence}`, { limitations: exportLimitations });
                if (match) return match;
            }
            const historicalCosmetic = wiki.historicalCosmetics.get(path);
            if (!requireDistribution && historicalCosmetic && entry?.citation.section === "ExportCustoms.json" && entry.row.excludeFromMarket === true
                && exactName(identity, entry.label) && sources.getWikiPage) {
                const source = historicalCosmetic.citation.section;
                const published = string(historicalCosmetic.row.Name);
                const owner = ownerByName.get(lookupKey(published));
                const drifter = source === "Module:Cosmetics/data/transferencesuit" && (owner === undefined || owner === canonicalId)
                    && path.startsWith("/Lotus/Upgrades/Skins/Operator/") && /AdultPrimeC$/.test(path)
                    && nameKey(`${entry.label} (Drifter)`) === nameKey(published);
                const past = drifter ? templarDrifterPublication(sources.getWikiPage, historicalCosmetic)
                    : source === "Module:Cosmetics/data/sugatra" && nameKey(published) === nameKey(entry.label)
                        ? publishedWikiLine(sources.getWikiPage, entry.label, /^Acquisition$/,
                            /^No longer available\. Originally (?:obtainable (?:free )?for (?:Playstation|Xbox) players from |purchasable from \[\[Third Party Deals and Rewards\|PlayStation's Renown Pack)/i)
                        : null;
                if (past) {
                    const proof = release(identity, source, historicalCosmetic.citation, `${source}#${historicalCosmetic.key}`, published,
                        historicalCosmetic.excerpt, { ...(drifter && { alias: published }), limitations: [
                            `Prior distribution only: ${past.citation.permanentUrl} (${past.locator}, SHA-256 ${past.citation.digest()}): ${past.excerpt}`,
                        ] });
                    if (proof) return proof;
                }
            }
            // A keyed Lua row with Introduced metadata is an identity, not a
            // payout. These two publication indexes require a specific unlock
            // or a promo code when built; the other catalog rows do not.
            const exactRows = wiki.exact.get(path);
            const luaExact = requireDistribution ? exactRows?.filter(({ citation }) =>
                citation.section === "Module:Honorias/data" || citation.section === "Module:Glyphs/data") : exactRows;
            if (luaExact?.length === 1) {
                const hit = luaExact[0]!;
                const source = hit.citation.section;
                const label = string(hit.row.Name);
                const owner = ownerByName.get(lookupKey(label));
                const isHonoria = source === "Module:Honorias/data" && nameKey(`${label} Honoria`) === nameKey(identity.displayName);
                const isDrifter = source === "Module:Cosmetics/data/transferencesuit"
                    && exactName(identity, entry?.label ?? "") && / \(Drifter\)$/i.test(label)
                    && nameKey(label.slice(0, -" (Drifter)".length)) === nameKey(identity.displayName);
                // The exact title can be shared with a challenge; use only the
                // Lua's exact internal ID in that case, not the challenge name.
                const published = isHonoria && owner !== undefined && owner !== canonicalId ? path : label;
                const alias = isHonoria ? published : isDrifter && (owner === undefined || owner === canonicalId) ? label : undefined;
                const match = release(identity, source, hit.citation, `${source}#${hit.key}`, published, hit.excerpt, { alias, limitations: hit.limitations });
                if (match) return match;
            }
            // The corroborating feed copies drops by display label across
            // distinct keys. Continue to pinned vendor, patch and Wiki text.
            if (!requireDistribution && allCitation) for (const row of exactItems) {
                if (!Array.isArray(row.drops)) continue;
                for (const raw of row.drops) {
                    const drop = object(raw);
                    const label = string(drop?.type);
                    const location = string(drop?.location);
                    if (!drop || !label || typeof drop.chance !== "number" || drop.chance <= 0 || !location || NO_PUBLIC_RELEASE.test(location)) continue;
                    // The exported drop label for a craft output is sometimes
                    // the corresponding blueprint, a different inventory record.
                    if (!recipe && path.startsWith("/Lotus/Types/Recipes/Weapons/WeaponParts/") && /\bBlueprint$/i.test(label)) continue;
                    const match = release(identity, "All.json:drops", allCitation, `All.json#${path}/drops`, label,
                        `${fields(path, row, ["uniqueName", "name"])}\n${JSON.stringify(drop)}`);
                    if (match) return match;
                }
            }
            for (const label of [identity.displayName, ...(identity.aliases ?? [])]) {
                const key = nameKey(label);
                if (!key || GENERIC_NAMES.test(key)) continue;
                if (recipe && nameKey(blueprintLabel) === key && !getNonPlayableRecordInfo(resultPath)
                    && recipe.row.num === 1 && recipe.row.consumeOnUse === true && positiveInteger(recipe.row.buildTime)
                    && recipesByResult.get(nameKey(resultLabel))?.filter(({ row }) => row.num === 1
                        && row.consumeOnUse === true && positiveInteger(row.buildTime)).length === 1) {
                    // The Nightwave roster lists a Foundry blueprint. The instantaneous Arcane
                    // conversion with the same output and display name is not that blueprint.
                    for (const hit of galleries.nightwave.get(key) ?? []) {
                        const match = release(identity, "Nightwave/Offerings", hit.citation, hit.locator, hit.label, hit.excerpt,
                            { limitations: [`Exact non-conversion recipe: ${recipe.citation.permanentUrl} (${path}).`] });
                        if (match) return match;
                    }
                }
                if (!requireDistribution && recipe) for (const hit of wiki.blueprints.get(key) ?? []) {
                    if (!matchingWikiRecipe(hit.row, recipe, resultLabel, lookupLabel)) continue;
                    if (!hit.row.InternalName && recipesByResult.get(nameKey(resultLabel))?.filter((other) => matchingWikiRecipe(hit.row, other, resultLabel, lookupLabel)).length !== 1) continue;
                    const match = release(identity, hit.citation.section, hit.citation, `${hit.citation.section}#${hit.key}`,
                        string(hit.row.Name), hit.excerpt, { limitations: [`Exact recipe binding: ${recipe.citation.permanentUrl} (${path}).`] });
                    if (match) return match;
                }
                // A player-facing name may bind a textual source only when the exact manifest item has that name
                // and the complete canonical inventory has no competitor. A recipe's result is not its blueprint.
                if (ownerByName.get(lookupKey(label)) !== canonicalId || (pe.namePaths.get(lookupKey(label))?.size ?? 0) > 1
                    || ![offerLabel, ...exactItems.map((row) => string(row.name))].some((value) => value && nameKey(value) === key)
                    || (recipe && recipesByResult.get(nameKey(resultLabel))?.length !== 1)) continue;
                if (!recipe && exactItems.length === 1) {
                    const rawItem = exactItems[0]!;
                    const listings = itemListings.get(rawItem.type === "Color Palette" ? key.replace(/ color palette$/, "") : key);
                    for (const hit of listings ?? []) {
                        // These tables name a reward form, not all assets that share its label.
                        if (hit.kind === "Blueprint" || rawItem.type !== hit.kind || nameKey(string(rawItem.name)) !== key) continue;
                        if (entry && (!exactName(identity, entry.label) || !isPublished(entry.row, entry.citation.retrievedAtUtc))) continue;
                        const owner = ownerByName.get(lookupKey(hit.label));
                        const alias = !exactName(identity, hit.label) && owner === undefined
                            && ((hit.kind === "Color Palette" && nameKey(hit.label) === `${key} color palette`)
                                || (hit.locator === "The New War#Conclusion" && path === `${SHIP_DECORATIONS}NewWar/LisetPropBallasStaff`)) ? hit.label : undefined;
                        const match = release(identity, hit.locator.split("#", 1)[0]!, hit.citation, hit.locator, hit.label, hit.excerpt, { alias });
                        if (match) return match;
                    }
                }
                for (const hit of wiki.offers.get(key) ?? []) {
                    const match = release(identity, hit.citation.section, hit.citation, `${hit.citation.section}#${hit.key}`, string(hit.row.Name), hit.excerpt);
                    if (match) return match;
                }
                for (const hit of patches.get(lookupKey(label)) ?? []) {
                    if (hit.pathScope && !path.startsWith(`/Lotus${hit.pathScope}`)) continue;
                    const alias = nameKey(hit.label) !== key && lookupKey(hit.label) === lookupKey(label) ? hit.label : undefined;
                    const match = release(identity, "DE patch notes", hit.citation, `DEPatchNotes#${hit.citation.section}`, hit.label, hit.excerpt, { alias });
                    if (match) return match;
                }
                if (entry?.citation.section === "ExportResources.json" && path.startsWith("/Lotus/Types/Items/SongItems/")
                    && !recipe && nameKey(entry.label) === key && sources.getWikiPage) {
                    const table = resolvedPage("Somachord/Tones", sources.getWikiPage);
                    const vendor = table?.fullAcquisitionSections.find(({ heading }) => heading === "Purchased from Vendors");
                    const citation = vendor && table && wikiCitation(table, vendor.heading);
                    if (vendor && citation) for (const line of vendor.wikitext.split("\n")) {
                        const cells = line.trim().split(/\s+\|\|(?:\s+|$)/);
                        if (cells.length !== 4 || !cells[0]?.startsWith("| [[") || nameKey(readWikiLabels(cells[1]!)) !== key
                            || !/^[1-9][\d,]* \{\{Resource\|[^|}]+\}\}$/.test(cells[2]!)) continue;
                        const proof = release(identity, "Somachord/Tones", citation, vendor.locator, label, line.trim());
                        if (proof) return proof;
                    }
                }
                if (!recipe) for (const hit of galleries.cosmetics.get(key) ?? []) {
                    if (hit.locator.startsWith("Emotes#") ? !path.includes("/Emotes/") : !path.includes("/ShipDecos/")) continue;
                    const match = release(identity, "Wiki gallery", hit.citation, hit.locator, hit.label, hit.excerpt);
                    if (match) return match;
                }
                const title = recipe && nameKey(blueprintLabel) === key ? resultLabel : label;
                const article = sources.getWikiPage && pageRelease(identity, label, title, sources.getWikiPage, Boolean(recipe));
                if (article) return article;
            }
            const fishingSource = HISTORIC_FISHING_RECIPES[path];
            if (fishingSource && recipe && sources.getWikiPage && recipe.row.consumeOnUse === false && recipe.row.num === 10
                && nonsecret(recipe.row) && nameKey(blueprintLabel) === nameKey(identity.displayName)
                && recipesByResult.get(nameKey(resultLabel))?.length === 1) {
                const page = resolvedPage("Update 22", sources.getWikiPage);
                const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
                const citation = page && wikiCitation(page, "Lead");
                const line = section?.wikitext.split("\n").find((text) => fishingSource.update22.test(text));
                const trivia = publishedWikiLine(sources.getWikiPage, fishingSource.itemTitle, /^Trivia$/, fishingSource.trivia);
                const retired = publishedWikiLine(sources.getWikiPage, "Fishing", /^Patch History$/,
                    /^\*Replaced Bait Blueprints with Baits in Fisher Hai-Luk[’']s Offerings\. This means Baits are no longer craft-ception with other fish parts and can now just be bought outright for Standing\.$/);
                const itemPage = resolvedPage(fishingSource.itemTitle, sources.getWikiPage);
                const triviaSection = itemPage?.fullAcquisitionSections.find(({ heading }) => heading === "Trivia");
                const build = triviaSection && readWikiBuildRecipe(triviaSection.wikitext, fishingSource.itemTitle);
                if (citation && section && line && trivia && retired && build
                    && matchingWikiRecipe({ ...build.row, ResultCount: 10 }, recipe, resultLabel, lookupLabel)) {
                    const distributionAnchor = "Update 22";
                    const retiredUpdate = "Update 24.6";
                    const match = historicalRelease(release(identity, distributionAnchor, citation, section.locator, blueprintLabel,
                        `[${section.locator}]\n${line.trim()}\n\n[Prior distribution & retirement: ${publicationReference(trivia)}]\n\n[${retiredUpdate}: ${publicationReference(retired)}]\n\n[Exact recipe: ${blueprintLabel}; ExportRecipes SHA-256 ${recipe.citation.digest()}]\n${fields(path, recipe.row, ["resultType", "consumeOnUse", "num"])}`, {
                            limitations: [`Update 22 documents the reusable blueprint and Update 24.6 replaced Fisher Hai-Luk's reusable blueprints with pre-crafted items (${exportLocator(recipe)}).`],
                        }), { distributionAnchor, retiredUpdate });
                    if (match) return match;
                }
            }
            return unverified;
        },
    };
}

/** Adapter for the three audit scripts. All matching stays in the pure index above. */
export function loadPassBReleaseCorroboration(
    repoRoot: string, corpus: Pick<OnlineAcquisitionCorpus, "getLuaModule" | "getPageObservation">
        & Partial<Pick<OnlineAcquisitionCorpus, "findDeDropRowsByItem" | "getDeManifest" | "getDeDropRows">>,
    identities: readonly PassBReleaseIdentity[],
): PassBReleaseCorroboration {
    const read = (path: string) => existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : undefined;
    const pinned = (folder: string, name: string): PinnedFile | undefined => {
        const root = join(repoRoot, "external", folder, "raw");
        const sync = read(join(root, ".last-sync.json"));
        const text = sync && read(join(root, name));
        return sync && text ? { ...(JSON.parse(sync) as PinnedRevision), text } : undefined;
    };
    const exportRoot = join(repoRoot, "external", "warframe-public-export-plus", "raw");
    const exportSync = read(join(exportRoot, ".last-sync.json"));
    const officialRoot = join(repoRoot, "external", "warframe-public-export", "raw");
    const officialPin = identities.some(({ gamePath }) => NESTED_WARFRAME_COMPONENT.test(gamePath))
        ? read(join(officialRoot, ".last-sync.json")) : undefined;
    const officialText = officialPin && read(join(officialRoot, OFFICIAL_RECIPES_FILE));
    const wikiModules: WikiLuaModuleObservation[] = [];
    for (const title of WIKI_MODULES) {
        const module = corpus.getLuaModule("warframe_wiki", `Module:${title}`);
        if (module) wikiModules.push(module);
    }
    const vendorOfferIds = read(join(repoRoot, "src/data/_generated/syndicate-offering-identities.auto.json"));
    const challenges = identities.some(({ canonicalId }) => canonicalId.startsWith("challenge:"))
        ? read(join(repoRoot, "external/browse-wf/challenges.json")) : undefined;
    return buildPassBReleaseCorroboration({
        identities,
        challengeRows: challenges ? JSON.parse(challenges) as Readonly<Record<string, Row>> : undefined,
        vendorOfferIds: vendorOfferIds ? JSON.parse(vendorOfferIds) as Record<string, string> : undefined,
        publicExport: exportSync ? { ...(JSON.parse(exportSync) as PinnedRevision), files: EXPORT_FILES.flatMap((name) => {
            const text = read(join(exportRoot, name));
            return text ? [{ name, text }] : [];
        }) } : undefined,
        officialRecipes: officialPin && officialText
            ? { ...JSON.parse(officialPin) as Omit<PinnedOfficialRecipes, "text">, text: officialText } : undefined,
        warframeItems: pinned("warframe-items", "All.json"),
        patchlogs: pinned("warframe-patchlogs", "patchlogs.json"),
        wikiModules,
        getWikiPage: (title) => corpus.getPageObservation("warframe_wiki", title),
        getFandomPage: (title) => corpus.getPageObservation("fandom_wiki", title),
        ...(corpus.findDeDropRowsByItem && corpus.getDeManifest && { officialDrops: {
            findDeDropRowsByItem: (label) => corpus.findDeDropRowsByItem!(label), getDeManifest: () => corpus.getDeManifest!(),
            ...(corpus.getDeDropRows && { getDeDropRows: () => corpus.getDeDropRows!() }),
        } }),
    });
}
