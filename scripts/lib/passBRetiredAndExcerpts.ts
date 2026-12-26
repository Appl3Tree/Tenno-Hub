import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getResourceRewardInventoryId } from "../../src/domain/catalog/resourceRewardRecords";
import type { NonPlayableCatalogRecordInfo } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { matchesPixChipPayoutSlot, PIX_CHIP_ID, PIX_CHIP_PATH, pixChipPayoutSlot } from "../../src/domain/items/pixChipPayoutScope";
import { readPixChipPayouts, type PixChipWikiQuote } from "./pixChipPayouts";
import type { ProviderEvidenceRecord } from "./acquisitionReauditSchema.ts";
import { dataSourceId } from "./normalizedAcquisitionRoutes.ts";
import type { OfficialRow } from "./officialDropTables.ts";
import type { PassBReleaseMatch } from "./passBReleaseCorroboration.ts";
import {
    parseLuaModuleData,
    type DeOfficialCorpusManifest, type DeOfficialDropRowObservation, type OnlineAcquisitionCorpus,
    type WikiAcquisitionSection, type WikiLuaModuleObservation, type WikiPageObservation, type WikiProviderId,
} from "./onlineAcquisitionCorpus.ts";
import { hasRetirementEvidenceWording, matchesRegionResourceQuantity, quotedCaveBlueprintPathos, readQuotedDropChances, readQuotedEnigmaBlueprint, readRegionResourceSlot } from "./validateReauditReceipts.ts";

export interface PassBEvidenceIdentity {
    canonicalId: string;
    gamePath: string;
    displayName: string;
}

export interface PassBPatchlogSource {
    sha256: string;
    retrievedAtUtc: string;
    entries: readonly { name: string; url: string; text: string }[];
}

export interface PassBHistoricalEvidence {
    distribution: ProviderEvidenceRecord;
    distributionAnchor: string;
    retirement: ProviderEvidenceRecord | null;
    retirementAnchor: string | null;
    retirementDate?: string;
    sourceName: string;
    alias?: string;
}

export interface PassBMaterialEvidence {
    record: ProviderEvidenceRecord;
    sourceName: string;
    alias?: string;
}

type Corpus = Pick<OnlineAcquisitionCorpus, "getPageObservation" | "findDeDropRowsByItem" | "getDeManifest">;
type DropRow = DeOfficialDropRowObservation;
type DropManifest = DeOfficialCorpusManifest["dropTables"];
type Quote = Omit<ProviderEvidenceRecord, "evidenceId" | "evidenceRole" | "exactEntityMatched" | "matchedEntityName" | "queryTerms" | "limitations">;
const normalize = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
const same = (left: string, right: string) => normalize(left) === normalize(right);
const sameChance = (left: number, right: number) => Math.abs(left - right) < 1e-9;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const quoteName = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, "iu");
const sameReward = (identity: PassBEvidenceIdentity, route: AcquisitionRoute) => route.rewardItemId === identity.canonicalId;
const guaranteed = (chance: AcquisitionRoute["chance"]) => chance.kind === "known" && chance.semantics === "guaranteed" && chance.value === 1;

function exactWiki(corpus: Pick<Corpus, "getPageObservation">, title: string, provider: WikiProviderId = "warframe_wiki"): WikiPageObservation | null {
    const page = corpus.getPageObservation(provider, title);
    return page && !page.missing && !page.isExternalOrInterwikiRedirect && page.revid && page.sha256
        && page.permanentUrl && same(page.resolvedTitle, title) ? page : null;
}

function wikiQuote(page: WikiPageObservation, section: Pick<WikiAcquisitionSection, "heading" | "locator">, excerpt: string, provider: WikiProviderId = "warframe_wiki"): Quote {
    return {
        provider, displayLabel: `Warframe Wiki (${provider === "fandom_wiki" ? "Fandom archive: " : ""}${page.resolvedTitle})`,
        url: page.url, finalUrl: page.url, permanentUrl: page.permanentUrl!,
        revision: `revid:${page.revid}`, retrievedAtUtc: page.retrievedAtUtc, contentSha256: page.sha256,
        section: section.heading, locator: section.locator, excerpt,
        upstreamLineage: { originFamily: "wiki_community" },
    };
}

function wikiLine(page: WikiPageObservation | null, heading: string, pattern: RegExp, provider?: WikiProviderId): Quote | null {
    if (!page) return null;
    for (const section of page.fullAcquisitionSections) {
        if (section.heading !== heading) continue;
        for (const line of section.wikitext.split("\n")) {
            if (pattern.test(line)) return wikiQuote(page, section, line.trim(), provider);
        }
    }
    return null;
}

function pinnedWikiReference(url: string) {
    const parsed = URL.parse(url);
    if (parsed?.protocol !== "https:") return null;
    const provider = parsed.host === "wiki.warframe.com" ? "warframe_wiki"
        : parsed.host === "warframe.fandom.com" ? "fandom_wiki" : null;
    const article = parsed.pathname.match(/^\/(?:w|wiki)\/(.+)$/)?.[1];
    const oldid = parsed.searchParams.get("oldid");
    if (!provider || !article || !oldid || !/^[1-9]\d*$/.test(oldid) || /%(?![\da-f]{2})/i.test(article + parsed.hash)) return null;
    let title: string;
    let anchor: string;
    try {
        title = decodeURIComponent(article).replaceAll("_", " ");
        anchor = parsed.hash ? decodeURIComponent(parsed.hash.slice(1)).replaceAll("_", " ") : "Lead";
    } catch (error) {
        if (error instanceof URIError) return null;
        throw error;
    }
    return { provider, title, oldid, anchor } as const;
}

export function resolvePassBPinnedWikiSection(corpus: Pick<Corpus, "getPageObservation">, url: string) {
    const reference = pinnedWikiReference(url);
    if (!reference) return null;
    const { provider, title, oldid, anchor } = reference;
    const page = exactWiki(corpus, title, provider);
    if (!page || String(page.revid) !== oldid) return null;
    const section = page.fullAcquisitionSections.find(s => same((s.anchor || s.heading).replaceAll("_", " "), anchor)
        || same(s.heading, anchor));
    return section?.wikitext.trim() ? { provider, page, section } : null;
}

interface ExportExclusionRow {
    path: string;
    data: Readonly<Record<string, unknown>>;
    quote: Quote;
}

function nonPlayableExportReader(repoRoot: string) {
    const dir = path.join(repoRoot, "external/warframe-public-export-plus/raw");
    const files = new Map<string, { text: string; sha256: string }>();
    let sync: { sourceCommitSha?: string; syncedAt?: string } | undefined;
    return (file: string, key: string, group?: string): ExportExclusionRow | null => {
        const syncPath = path.join(dir, ".last-sync.json");
        if (!sync && fs.existsSync(syncPath)) sync = JSON.parse(fs.readFileSync(syncPath, "utf8"));
        const { sourceCommitSha: commit, syncedAt } = sync ?? {};
        if (!commit || !/^[0-9a-f]{40}$/i.test(commit) || !syncedAt) return null;
        let source = files.get(file);
        if (!source) {
            const filename = path.join(dir, file);
            if (!fs.existsSync(filename)) return null;
            const bytes = fs.readFileSync(filename);
            source = { text: bytes.toString("utf8"), sha256: createHash("sha256").update(bytes).digest("hex") };
            files.set(file, source);
        }
        const indent = group ? "        " : "    ";
        const block = group ? source.text.indexOf(`\n    ${JSON.stringify(group)}: {`) : 0;
        if (block < 0) return null;
        const groupEnd = group ? source.text.indexOf("\n    }", block) : source.text.length;
        const head = JSON.stringify(key);
        const start = source.text.indexOf(`\n${indent}${head}: {`, block);
        if (start < 0 || start >= groupEnd) return null;
        const end = source.text.indexOf(`\n${indent}}`, start);
        if (end < 0 || end >= groupEnd) return null;
        const excerpt = source.text.slice(start + indent.length + 1, end + indent.length + 2);
        const data = JSON.parse(excerpt.slice(head.length + 2)) as ExportExclusionRow["data"];
        const url = `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${commit}/${file}`;
        return { path: key, data, quote: {
            provider: "public_export", url, finalUrl: url, permanentUrl: url,
            revision: `commit:${commit}`, retrievedAtUtc: syncedAt, contentSha256: source.sha256,
            section: file, locator: `${file}#${group ? `${group}/` : ""}${key}`, excerpt,
            upstreamLineage: { originFamily: "de_public_export_primary" },
        } };
    };
}

const enemyRoot = "/Lotus/Types/Enemies/";
const thumperRoot = `${enemyRoot}Grineer/Narmer/`;
const redVeilRoot = `${enemyRoot}TennoReplicants/SyndicateAllies/`;
const redVeilWeapons: Readonly<Record<string, string>> = {
    [`${enemyRoot}Quests/PriestQuest/PossessedRedVeilMeleeAgent`]: "Dagger",
    [`${enemyRoot}Quests/PriestQuest/PossessedRedVeilMeleeAgentB`]: "Sword",
    [`${enemyRoot}Quests/PriestQuest/PossessedRedVeilRangedAgent`]: "Bow",
    [`${redVeilRoot}RedVeilEnemyAgentCorruptedDagger`]: "Dagger",
    [`${redVeilRoot}RedVeilEnemyAgentCorruptedBow`]: "Bow",
};
const exclusionObject = (value: unknown): Readonly<Record<string, unknown>> | null =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const agentHas = (row: ExportExclusionRow | null, key: string) => Array.isArray(row?.data.items)
    && row.data.items.some((item) => exclusionObject(item)?.type === key);

function nonPlayableAllItemsReader(repoRoot: string) {
    const dir = path.join(repoRoot, "external/warframe-items/raw");
    let loaded: { map: Map<string, Record<string, unknown>>; sha256: string; commit: string; syncedAt: string } | null | undefined;
    return (key: string): ExportExclusionRow | null => {
        if (loaded === undefined) {
            const syncPath = path.join(dir, ".last-sync.json");
            const filePath = path.join(dir, "All.json");
            if (!fs.existsSync(syncPath) || !fs.existsSync(filePath)) { loaded = null; return null; }
            const sync = JSON.parse(fs.readFileSync(syncPath, "utf8")) as { sourceCommitSha?: string; syncedAt?: string };
            if (!sync.sourceCommitSha || !/^[0-9a-f]{40}$/i.test(sync.sourceCommitSha) || !sync.syncedAt) { loaded = null; return null; }
            const bytes = fs.readFileSync(filePath);
            const rows = JSON.parse(bytes.toString("utf8")) as Array<Record<string, unknown>>;
            const map = new Map<string, Record<string, unknown>>();
            for (const row of rows) if (typeof row.uniqueName === "string") map.set(row.uniqueName, row);
            loaded = { map, sha256: createHash("sha256").update(bytes).digest("hex"), commit: sync.sourceCommitSha, syncedAt: sync.syncedAt };
        }
        if (!loaded) return null;
        const row = loaded.map.get(key);
        if (!row) return null;
        const summary: Record<string, unknown> = {};
        for (const field of ["uniqueName", "name", "type", "category", "imageName", "codexSecret", "tradable", "description"]) {
            if (row[field] !== undefined) summary[field] = row[field];
        }
        const url = `https://raw.githubusercontent.com/WFCD/warframe-items/${loaded.commit}/data/json/All.json`;
        return { path: key, data: row, quote: {
            provider: "corroborating", displayLabel: "WFCD warframe-items (All.json)", url, finalUrl: url, permanentUrl: url,
            revision: `commit:${loaded.commit}`, retrievedAtUtc: loaded.syncedAt, contentSha256: loaded.sha256,
            section: "All.json", locator: `All.json#${key}`, excerpt: JSON.stringify(summary),
            upstreamLineage: { originFamily: "wfcd_warframe_items" },
        } };
    };
}

const TENNOBAUM_2026_PUBLISHER: PinnedPublisherSource = {
    provider: "de_official", title: "Tennobaum 2026", url: "https://www.warframe.com/en/tennobaum",
    sha256: "d5da625cdf1dfb2bda5f914c5ce7462c251e7dcdfcc30b7a732ed2e34040b44f", retrievedAtUtc: "2026-12-26T01:27:19.170Z",
};

export type PassBNonPlayableEvidenceLookup = (
    identity: PassBEvidenceIdentity, info: NonPlayableCatalogRecordInfo,
) => ProviderEvidenceRecord | null;

/** An exclusion needs an affirmative publication about the exact collectible
 * or a pinned game-data relationship showing it is just part of that entity. */
export function loadPassBNonPlayableEvidence(
    repoRoot: string, corpus: Pick<OnlineAcquisitionCorpus, "getPageObservation" | "getLuaModule">,
): PassBNonPlayableEvidenceLookup {
    const exportRow = nonPlayableExportReader(repoRoot);
    const allItemRow = nonPlayableAllItemsReader(repoRoot);
    const enemies = (key: string, group: "avatars" | "agents" | "aiWeapons") => exportRow("ExportEnemies.json", key, group);
    return (identity: PassBEvidenceIdentity, info: NonPlayableCatalogRecordInfo): ProviderEvidenceRecord | null => {
        const key = identity.gamePath;
        if (key !== info.path) return null;
        const reference = pinnedWikiReference(info.evidenceUrl);
        if (!reference) return null;
        const { provider, title, oldid, anchor } = reference;
        const pin = !title.startsWith("Module:") && resolvePassBPinnedWikiSection(corpus, info.evidenceUrl);
        const published = (pattern: RegExp): Quote | null => {
            const line = pin ? pin.section.wikitext.split("\n").find(l => pattern.test(l.trim())) : undefined;
            return pin && line ? wikiQuote(pin.page, pin.section, line.trim(), provider) : null;
        };
        const verify = (quote: Quote | null, ...rows: ExportExclusionRow[]): ProviderEvidenceRecord | null => {
            if (!quote) return null;
            for (const row of rows) quote = withPinnedPassage(quote, "Exact export crosswalk", row.quote);
            return { ...quote, evidenceId: `check:${provider}:non_playable:${identity.canonicalId}`,
                evidenceRole: "supports_identity_only", exactEntityMatched: true, matchedEntityName: identity.displayName,
                queryTerms: [key, title], limitations: ["Documents the exact exclusion, not public acquisition."] };
        };
        const pair = (agentKey: string, avatarKey: string) => {
            if (key !== agentKey && key !== avatarKey) return null;
            const agent = enemies(agentKey, "agents");
            const avatar = enemies(avatarKey, "avatars");
            return agent && avatar && exclusionObject(agent.data.avatarTypes)?.STANDARD === avatarKey ? { agent, avatar } : null;
        };
        const resourceKey = getResourceRewardInventoryId(identity.canonicalId)?.slice("items:".length);
        if (resourceKey && info.status === "internal_engine_record" && anchor === "Lead") {
            const resource = exportRow("ExportResources.json", resourceKey);
            const wrapper = exportRow("ExportResources.json", key);
            const quantity = exclusionObject(wrapper?.data.pickupQuantity);
            if (!wrapper || !resource || resource.path === key || !quantity || typeof quantity.minValue !== "number"
                || quantity.minValue <= 0 || quantity.minValue !== quantity.maxValue
                || wrapper.data.excludeFromCodex !== true || wrapper.data.excludeFromMarket !== true || resource.data.excludeFromCodex === true
                || !["name", "description", "icon", "parentName", "productCategory"].every(k => resource.data[k] !== undefined && resource.data[k] === wrapper.data[k])
                || title !== info.distinctFrom) return null;
            return verify(published(new RegExp(`^\\{\\{Resource\\|${escapeRegExp(title)}\\}\\} is (?:a|an) .* resource`)), wrapper, resource);
        }

        if (title.startsWith("Module:") && anchor === "Lead") {
            const module = corpus.getLuaModule(provider, title);
            if (!module?.permanentUrl || !module.sha256 || module.resolvedTitle !== title || String(module.revid) !== oldid) return null;
            if (title === "Module:Enemies/data/stalker" && key === `${enemyRoot}Acolytes/BaseAcolyteAgent`) {
                const agent = enemies(key, "agents");
                const tormented = /^\s*InternalName = "\/Lotus\/Types\/Enemies\/Acolytes\/ControlAcolyteAgent",\r?\n\s*Introduced = "18\.4\.1",\r?\n\s*Link = "Torment",\r?\n\s*Name = "Torment",$/m.exec(module.content)?.[0];
                if (!agent || exclusionObject(agent.data.avatarTypes)?.STANDARD !== `${enemyRoot}Acolytes/ControlAcolyteAvatar` || agent.data.items || !tormented) return null;
                return verify(wikiModuleQuote(module, `${title}#Torment`, tormented.trim(), provider), agent);
            }
            if (title === "Module:Mods/data" && key === "/Lotus/Weapons/CrewShip/CrewShipInnateDamageRandomMod" && info.status === "internal_engine_record") {
                const entry = exportRow("ExportUpgrades.json", key);
                const entries = Array.isArray(entry?.data.upgradeEntries) ? entry.data.upgradeEntries.map(exclusionObject) : [];
                const childMatch = /\["(\/Lotus\/Weapons\/CrewShip\/[^"]+InnateDamageRandomMod)"\] = \{\r?\n\s*_IgnoreEntry = true,/.exec(module.content);
                if (!entry || entry.data.name !== "/Lotus/Language/Items/EmptyArtifact" || entry.data.excludeFromCodex !== true
                    || !entries.some(u => u?.tag === "InnateDamage") || !childMatch?.[1]) return null;
                return verify(wikiModuleQuote(module, `${title}#${childMatch[1]}`, childMatch[0].trim(), provider), entry);
            }
            if (title === "Module:Baro/data" && key === "/Lotus/Types/Recipes/Weapons/Skins/DesertDirigaSkinBlueprint" && info.status === "unreleased_unverified") {
                const recipe = exportRow("ExportRecipes.json", key);
                const block = /\["Diriga Desert-Camo Skin"\] = \{[\s\S]{0,600}?CreditCost = 150000,[\s\S]{0,200}?DucatCost = 225,/.exec(module.content)?.[0];
                if (!recipe || recipe.data.resultType !== "/Lotus/Upgrades/Skins/Camo/DesertDirigaSkin" || recipe.data.excludeFromMarket !== true || !block) return null;
                return verify(wikiModuleQuote(module, `${title}#Diriga Desert-Camo Skin`, block.trim(), provider), recipe);
            }
            if (title === "Module:Vendors/data" && /^\/Lotus\/Types\/Recipes\/DeimosRecipes\/Sentinel\/ThanotechSentinel(Mask|Skin|Tail|Wings)Blueprint$/.test(key) && info.status === "unreleased_unverified") {
                const part = /^\/Lotus\/Types\/Recipes\/DeimosRecipes\/Sentinel\/ThanotechSentinel(Mask|Skin|Tail|Wings)Blueprint$/.exec(key)![1]!;
                const offerName = `Loid Sentinel ${part === "Wings" ? "Wing" : part}`;
                const offerLine = new RegExp(`\\{ "${escapeRegExp(offerName)}", "Cosmetic", \\d+, 1, Prereq = 3 \\},`).exec(module.content)?.[0];
                const recipe = exportRow("ExportRecipes.json", key);
                const resultType = typeof recipe?.data.resultType === "string" ? recipe.data.resultType : null;
                const finished = resultType ? exportRow("ExportCustoms.json", resultType) : null;
                if (!offerLine || !recipe || !finished || recipe.data.excludeFromMarket !== true) return null;
                return verify(wikiModuleQuote(module, `${title}#${offerName}`, offerLine.trim(), provider), recipe, finished);
            }
            if (title === "Module:Void/data" && key === "/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmni" && info.status === "internal_engine_record") {
                const entry = exportRow("ExportResources.json", key);
                const eterna = /\["Requiem Eterna"\] = \{\r?\n\t\tDrops = \{/.exec(module.content)?.[0];
                if (!entry || exportRow("ExportBoosterPacks.json", key)
                    || entry.data.parentName !== "/Lotus/Types/Game/Projections/T5VoidProjectionImmortal"
                    || entry.data.excludeFromCodex !== true || entry.data.excludeFromMarket !== true || !eterna) return null;
                return verify(wikiModuleQuote(module, `${title}#Requiem Eterna`, eterna.trim(), provider), entry);
            }
            if (title === "Module:Conservation/data" && /^\/Lotus\/Types\/Restoratives\/Conservation\/Deimos\/InfestedNexifera(LureGearItem|RarityBoost)$/.test(key) && info.status === "unreleased_unverified") {
                const entry = exportRow("ExportGear.json", key);
                const intro = /Intro = "Nexifera can't be lured out via the normal Track and Tranq process\.[^"]*"/.exec(module.content)?.[0];
                if (!entry || entry.data.excludeFromMarket !== true || !intro) return null;
                return verify(wikiModuleQuote(module, `${title}#Nexifera`, intro.trim(), provider), entry);
            }
            // Bind any flag to the same Lua record, not the adjacent variant (Mods/data only, never Honorias).
            if (title !== "Module:Mods/data") return null;
            const identityLine = new RegExp(`^([ \\t]+)InternalName = "${escapeRegExp(key)}",?\\r?$`, "gm");
            const matches = [...module.content.matchAll(identityLine)];
            if (matches.length !== 1 || (info.status !== "unreleased_unverified" && info.status !== "internal_engine_record")) return null;
            const [entry] = matches;
            const indent = entry![1]!.slice(0, -1);
            const fields = new RegExp(`^${indent}[ \\t][^\\r\\n]*`, "gm");
            const lines = [...module.content.matchAll(fields)];
            const idx = lines.findIndex(({ index }) => index === entry!.index);
            if (idx < 0) return null;
            const preceding = lines[idx - 1];
            const next = lines[idx + 1];
            const nearby = [preceding, next].find(line => line && /^(?:_IgnoreEntry\s*=\s*true|Introduced\s*=\s*"TBA"|IsDefaultUpgrade\s*=\s*true),?\s*$/.test(line[0].trim())
                && !module.content.slice(Math.min(line.index, entry!.index), Math.max(line.index, entry!.index)).includes(`\n${indent}}`));
            return nearby ? verify(wikiModuleQuote(module, `${title}#${key}`, `${entry![0].trim()}\n${nearby[0].trim()}`, provider)) : null;
        }
        if (!pin) return null;
        if (title === "Incarnon" && anchor === "Acquisition" && info.status === "internal_engine_record"
            && /^\/Lotus\/Types\/Items\/MiscItems\/IncarnonAdapters\/UnlockerBlueprints\/[^/]+Blueprint$/.test(key)) {
            const recipe = exportRow("ExportRecipes.json", key);
            if (!recipe) return null;
            const { resultType, ingredients, hidden, excludeFromCodex, buildTime, buildPrice, skipBuildTimePrice, consumeOnUse, num, tradable } = recipe.data;
            if (typeof resultType !== "string" || resultType === key || !Array.isArray(ingredients)
                || hidden !== true || excludeFromCodex !== true || buildTime !== 0 || buildPrice !== 0
                || skipBuildTimePrice !== 0 || consumeOnUse !== true || num !== 1 || tradable !== false) return null;
            const adapter = exportRow("ExportResources.json", resultType);
            if (!adapter || adapter.data.parentName !== "/Lotus/Types/Items/MiscItems/IncarnonAdapters/BaseIncarnonUnlocker") return null;
            const inputs = ingredients.map(exclusionObject);
            const consumedAdapter = inputs.filter(input => input?.ItemType === resultType);
            if (consumedAdapter.length !== 1 || consumedAdapter[0]?.ItemCount !== 1
                || !inputs.some(input => typeof input?.ItemType === "string" && input.ItemType.startsWith("/Lotus/Types/Gameplay/Duviri/Resource/")
                    && typeof input.ItemCount === "number" && input.ItemCount > 0)) return null;
            return verify(published(/obtain up to two \[\[Incarnon Genesis\|Incarnon Genes\]\]es every week\..*Genesis items can be installed on weapons by talking to \[\[Cavalero\]\] with the \[\[Duviri\]\] \[\[resources\]\] required\.$/), recipe, adapter);
        }
        if (title === "Avionics" && anchor === "Integrated Avionics" && info.status === "internal_engine_record"
            && /^\/Lotus\/Upgrades\/Mods\/Railjack\/(?:Engineering|Gunnery|Piloting)\/Base[A-Z][^/]*$/.test(key)) {
            const entry = exportRow("ExportAvionics.json", key);
            if (!entry || entry.data.name !== "/Lotus/Language/Items/EmptyArtifact"
                || entry.data.excludeFromCodex !== true || entry.data.levelStats !== undefined) return null;
            return verify(published(/^These modules provide a passive bonus to the stats of the Railjack\. Each Sigma Railjack comes with three unique "starter" Integrated Avionics/), entry);
        }
        if (title === "Codex" && anchor === "Patch History"
            && (info.status === "retrieved_unobtainable" || info.status === "unreleased_unverified")) {
            const suffix = /^NarmerThumper(Med)?(?:Agent|Avatar)$/.exec(key.slice(key.lastIndexOf("/") + 1));
            if (!key.startsWith(thumperRoot) || !suffix) return null;
            const base = `NarmerThumper${suffix[1] ?? ""}`;
            const linked = pair(`${thumperRoot}${base}Agent`, `${thumperRoot}Avatars/${base}Avatar`);
            if (!linked || linked.avatar.data.codexSecret !== true
                || !agentHas(linked.agent, "/Lotus/Powersuits/NpcPowersuits/ThumperPowerSuit")) return null;
            return verify(published(/^\*Removed the Narmer Thumper and Narmer Thumper Bull Codex entries, since only the Narmer Thumper Doma can spawn during Narmer Bounties, making it impossible to complete these entries\.$/), linked.agent, linked.avatar);
        }
        if (title === "Break Narmer" && anchor === "Notes" && key.startsWith(thumperRoot)) {
            const suffix = /^NarmerThumper(Kahl(?:Intro)?)(?:Agent|Avatar)$/.exec(key.slice(key.lastIndexOf("/") + 1));
            if (!suffix) return null;
            const base = `NarmerThumper${suffix[1]}`;
            const linked = pair(`${thumperRoot}${base}Agent`, `${thumperRoot}Avatars/${base}Avatar`);
            if (!linked || linked.avatar.data.codexSecret !== true
                || (suffix[1] === "Kahl" && !agentHas(linked.agent, "/Lotus/Powersuits/NpcPowersuits/ThumperPowerSuitKahl"))) return null;
            const cannotScan = published(/^\*The \[\[Somachord Fragments\]\].* As Kahl cannot use \{\{Gear\|Codex Scanner\|Codex Scanners\}\} or \{\{Gear\|Synthesis Scanner\|Synthesis Scanners\}\}/);
            const encounter = wikiLine(pin.page, "Patch History", /^\*The gate will now reopen after defeating the Narmer Thumper in the Junk Run mission arena\.[ \t]*$/, provider);
            return verify(cannotScan && encounter && withPinnedPassage(cannotScan, "Exact Break Narmer encounter", encounter), linked.agent, linked.avatar);
        }
        if (title === "Chains of Harrow" && anchor === "Notes") {
            const weapon = redVeilWeapons[key] ?? (/^RedVeilEnemyAvatarCorrupted(Bow|Dagger|Sword)$/.exec(key.slice(redVeilRoot.length))?.[1]);
            if (!weapon) return null;
            const avatarKey = `${redVeilRoot}RedVeilEnemyAvatarCorrupted${weapon}`;
            const agentKey = redVeilWeapons[key] ? key : Object.keys(redVeilWeapons).find(k => redVeilWeapons[k] === weapon)!;
            const linked = pair(agentKey, avatarKey);
            if (!linked || linked.avatar.data.name !== "/Lotus/Language/Syndicates/RedVeilFanatic" || linked.avatar.data.faction !== "Red Veil") return null;
            return verify(published(/^\*While the Red Veil Fanatics and the Ghastly Red Veil Apparitions cannot be scanned, they can be resurrected by \{\{A\|Shadows of the Dead\}\}\.$/), linked.agent, linked.avatar);
        }
        if (title === "Lockjaw & Sol" && anchor === "Lead") {
            const base = `${enemyRoot}CorpusChampions/TeamA/`;
            const linked = pair(`${base}CCTeamASentinelAgent`, `${base}CCTeamASentinelAvatar`);
            const publishedPair = linked && enemies(`${base}CCTeamAZanukaAvatar`, "avatars");
            if (!linked || !publishedPair || linked.avatar.data.codexSecret !== true || linked.avatar.data.icon
                || publishedPair.data.name !== "/Lotus/Language/Enemies/CCTeamAZanukaName") return null;
            return verify(published(/^Lockjaw & Sol are a pair of Corpus robot proxies that appear as an enemy in \[\[The Index\]\].* Sol is a dark grey Helios\.$/), linked.agent, linked.avatar, publishedPair);
        }
        if (title === "Hyena Pack" && anchor === "Lead" && key === `${enemyRoot}Corpus/Vip/Hyena/HyenaPack`) {
            const linked = pair(key, `${key}Avatar`);
            if (!linked || linked.avatar.data.codexSecret !== true || linked.avatar.data.excludeFromSimulacrum !== true
                || linked.avatar.data.damageController !== "/Lotus/Types/Enemies/Grineer/Vip/Avatars/DoubleFeatureBossDamageController") return null;
            return verify(published(/^The\s+'''Hyena Pack'''\s+are the \{\{Faction\|Corpus\}\} \[\[boss\]\]es of \[\[Neptune\]\], made up of four unique and deadly variants of the \[\[Hyena\]\] proxy\./), linked.agent, linked.avatar);
        }
        if (title === "Exploiter Orb" && anchor === "Lead" || title === "Tusk Bolkor" && anchor === "Patch History") {
            const exploiter = title === "Exploiter Orb";
            const base = exploiter ? `${enemyRoot}Corpus/Vip/Arachnoid/ArachnoidCamperTerraTurret`
                : `${enemyRoot}Grineer/Eidolon/GrineerDropship/DropshipTurret/GrineerDropshipTurret`;
            const weapon = exploiter ? `${base}Weapon` : "/Lotus/Weapons/SpaceWeapons/Grineer/EidolonDropshipTurretGun";
            const linked = pair(`${base}Agent`, `${base}Avatar`);
            if (!linked || linked.avatar.data.codexSecret !== true || linked.avatar.data.icon !== "/Lotus/Interface/Icons/Npcs/GrnBrig.png"
                || !agentHas(linked.agent, weapon)) return null;
            const parent = enemies(exploiter ? `${enemyRoot}Corpus/Vip/Arachnoid/ArachnoidCamperTerraAvatar`
                : `${enemyRoot}Grineer/Eidolon/GrineerDropship/GrineerDropshipAvatar`, "avatars");
            if (!parent || parent.data.codexSecret === true || parent.data.name !== (exploiter
                ? "/Lotus/Language/SolarisVenus/TerraSpiderName" : "/Lotus/Language/Enemies/DropshipGrineerName")) return null;
            return verify(published(exploiter ? /^Unlike the \{\{E\|Profit-Taker Orb\}\}, the Exploiter Orb .* and an underbelly turret\./
                : /^\*Lowered health from 650 to 550 and armor from 100 to 75 of the big Dropship Turret\.$/), linked.agent, linked.avatar, parent);
        }
        if (title === "Grimoire" && anchor === "Acquisition" && key === "/Lotus/Weapons/Tenno/Grimoire/TnDoppelgangerGrimoire") {
            const npc = enemies(key, "aiWeapons");
            const owner = enemies(`${enemyRoot}Entrati/Doppelganger/EntratiDoppelgangerRangedAgent`, "agents");
            const weapon = exportRow("ExportWeapons.json", "/Lotus/Weapons/Tenno/Grimoire/TnGrimoire");
            if (!npc || !owner || !weapon || !agentHas(owner, key)) return null;
            return verify(published(/^This weapon is acquired during the \[\[Whispers in the Walls\]\] quest at max rank with a free weapon slot and a pre-installed \[\[Orokin Catalyst\]\]\.$/), npc, owner, weapon);
        }
        if (title === "Transmutation" && anchor === "Use" && key === "/Lotus/Upgrades/Mods/TransmuteCores/BaseTransmuteCore" && info.status === "internal_engine_record") {
            const base = exportRow("ExportUpgrades.json", key);
            const attack = exportRow("ExportUpgrades.json", "/Lotus/Upgrades/Mods/TransmuteCores/AttackTransmuteCore");
            if (!base || !attack || base.data.baseDrain !== 0 || base.data.fusionLimit !== 0 || base.data.polarity !== "AP_UNIVERSAL") return null;
            return verify(published(/transmuting any three mods with a transmutation core/i), base, attack);
        }
        if (title === "Tennobaum" && anchor === "2026" && info.status === "unreleased_unverified" && info.reopenOnUtc === "2027-01-06") {
            const item = allItemRow(key);
            if (!item || item.quote.retrievedAtUtc >= "2027-01-06") return null;
            const itemName = String(item.data.name ?? "");
            const wikiLine2026 = published(/'''Tennobaum 2026''' started on December 1st, 2026/);
            const milestonePattern = /Sigma Series Solstice/i.test(itemName)
                ? /Sigma Series Solstice Armor Set/i
                : itemName ? new RegExp(escapeRegExp(itemName), "i") : null;
            const milestoneLine = milestonePattern ? published(milestonePattern) : null;
            if (!wikiLine2026 || !milestoneLine) return null;
            const official = publisherQuote(TENNOBAUM_2026_PUBLISHER, "Unlock Rewards",
                "Rewards will be distributed via in-game Inbox once milestones are met. Make sure to log in after the event ends to claim your items!");
            return verify(withPinnedPassage(withPinnedPassage(wikiLine2026, "Exact Tennobaum 2026 milestone", milestoneLine), "Official Tennobaum 2026 schedule", official), item);
        }
        if (title === "Wukong Macak Helmet" && anchor === "Lead" && key === "/Lotus/Types/Recipes/Helmets/WukongAltBHelmetBlueprint") {
            const bad = exportRow("ExportRecipes.json", key);
            const real = exportRow("ExportRecipes.json", "/Lotus/Types/Recipes/Helmets/MonkeyKingAltBHelmetBlueprint");
            if (!bad || !real || bad.data.resultType !== real.data.resultType || bad.data.excludeFromCodex !== true) return null;
            return verify(published(/Nightwave#Cred Offerings\|Cred Offering/), bad, real);
        }
        if (title === "Eidolon Ephemera" && anchor === "Acquisition" && key === "/Lotus/Types/Recipes/WarframeSkins/FootstepsEidolonBlueprint") {
            const recipe = exportRow("ExportRecipes.json", key);
            if (!recipe || recipe.data.resultType !== "/Lotus/Upgrades/Skins/Effects/FootstepsEidolon" || recipe.data.excludeFromMarket !== true) return null;
            return verify(published(/^Awarded after reaching certain ranks in \[\[Nightwave\]\]:/), recipe);
        }
        if (title === "Lato" && anchor === "Acquisition" && key === "/Lotus/Types/Recipes/Weapons/LatoBlueprint") {
            const recipe = exportRow("ExportRecipes.json", key);
            if (!recipe || recipe.data.excludeFromCodex !== true || recipe.data.excludeFromMarket !== true
                || (Array.isArray(recipe.data.ingredients) && recipe.data.ingredients.length !== 0)) return null;
            return verify(published(/^During \[\[Awakening\]\], the Lato is one of two secondary weapons offered/), recipe);
        }
        if (title === "Skiajati" && anchor === "Acquisition" && key === "/Lotus/Types/Recipes/Weapons/UmbraKatanaBlueprint") {
            const recipe = exportRow("ExportRecipes.json", key);
            if (!recipe || recipe.data.resultType !== "/Lotus/Weapons/Tenno/Melee/Swords/UmbraKatana/UmbraKatana" || recipe.data.excludeFromMarket !== true) return null;
            return verify(published(/penultimate mission of \[\[The Sacrifice\]\]/), recipe);
        }
        if (title === "Sagek Prime" && anchor === "Crafting" && key === "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStock") {
            const part = exportRow("ExportResources.json", key);
            const bp = exportRow("ExportRecipes.json", "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint");
            if (!part || !bp || part.data.excludeFromMarket !== true || bp.data.resultType !== "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrel") return null;
            return verify(published(/^Sagek Prime's materials are obtained from \[\[The Perita Rebellion\]\]/), part, bp);
        }
        if (title === "Mastery Rank" && anchor === "Mastery Ranks Allocation" && key === "/Lotus/Types/Items/ShipDecos/MasteryTrophies/Rank00Trophy") {
            const trophy = exportRow("ExportResources.json", key);
            if (!trophy || trophy.data.excludeFromCodex !== true || trophy.data.excludeFromMarket !== true) return null;
            return verify(published(/\|\|\s*Unranked\s*\|\|\s*0\s*\|\|.*''None''/), trophy);
        }
        if (title === "Void Relic" && (anchor === "List of Void Relics and Drop Sites" || anchor === "Requiem Relics")
            && /^\/Lotus\/Types\/Game\/Projections\/T[0-5]VoidProjection(?:Immortal)?$/.test(key) && info.status === "internal_engine_record") {
            const entry = exportRow("ExportResources.json", key);
            const validParent = entry?.data.parentName === "/Lotus/Types/Game/VoidProjectionItem"
                || entry?.data.parentName === "/Lotus/Types/Game/Projections/T0VoidProjection";
            if (!entry || exportRow("ExportBoosterPacks.json", key) || !validParent
                || entry.data.excludeFromCodex !== true || entry.data.excludeFromMarket !== true) return null;
            const pattern = anchor === "Requiem Relics" ? /They consist of a single relic, the \{\{Relic\|Requiem Eterna\}\}/
                : /^Relics are divided into four tiers/;
            return verify(published(pattern), entry);
        }
        if (title === "Arcane Steadfast" && anchor === "Lead" && /^\/Lotus\/Upgrades\/CosmeticEnhancers\/Utility\/NoCostCastChanceAbility[1-4]Listener$/.test(key)) {
            const listener = exportRow("ExportArcanes.json", key);
            const parent = exportRow("ExportArcanes.json", "/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast");
            if (!listener || !parent || listener.data.codexSecret !== true || listener.data.excludeFromCodex !== true) return null;
            return verify(published(/'''Arcane Steadfast''' is an \[\[Arcane Enhancement\]\].*next 3 \[\[Ability\]\] casts/), listener, parent);
        }
        if (title === "Zauba Armor Bundle" && anchor === "Notes" && info.status === "unreleased_unverified"
            && /^\/Lotus\/Types\/Recipes\/OperatorArmour\/OperatorArmourMage(?:Arms|Body|Head|Hip|Legs)Blueprint$/.test(key)) {
            const recipe = exportRow("ExportRecipes.json", key);
            const resultType = typeof recipe?.data.resultType === "string" ? recipe.data.resultType : null;
            const finished = resultType ? exportRow("ExportCustoms.json", resultType) : null;
            if (!recipe || !finished || recipe.data.excludeFromMarket !== true
                || typeof finished.data.platinumCost !== "number" || finished.data.platinumCost <= 0) return null;
            return verify(published(/Zauba set is a premium bundle that can only be purchased from the Market/i), recipe, finished);
        }
        if (title === "Nav Segment" && anchor === "Acquisition" && key === "/Lotus/Types/Items/ShipFeatureItems/EarthNavigationFeatureItem") {
            const entry = exportRow("ExportResources.json", key);
            if (!entry || entry.data.excludeFromCodex !== true || entry.data.excludeFromMarket !== true) return null;
            return verify(published(/^\[\[Earth\]\] was the only planet accessible immediately, and its \[\[Assassination\]\] did not award a segment\./), entry);
        }
        if (title === "Fosfor" && anchor === "Acquisition" && key === "/Lotus/Types/Restoratives/Consumable/Synthetics/FlareDemo") {
            const demo = exportRow("ExportGear.json", key);
            const real = exportRow("ExportGear.json", "/Lotus/Types/Restoratives/Consumable/Synthetics/FlareRed");
            const bp = exportRow("ExportRecipes.json", "/Lotus/Types/Recipes/SynthicatorRecipes/FlareRedBlueprint");
            if (!demo || !real || !bp || demo.data.name !== real.data.name || bp.data.resultType !== "/Lotus/Types/Restoratives/Consumable/Synthetics/FlareRed" || bp.data.num !== 20) return null;
            return verify(published(/^Crafting a Fosfor in the \[\[Foundry\]\] will create '''20''' charges/), demo, real, bp);
        }
        if (title === "Extractor" && anchor === "Mechanics" && key === "/Lotus/Types/Ship/LandscapeTrapLight") {
            const bad = exportRow("ExportDrones.json", key);
            const real = exportRow("ExportDrones.json", "/Lotus/Types/Ship/BasicResourceDrone");
            if (!bad || !real || bad.data.repairRate !== 0 || typeof real.data.repairRate !== "number" || real.data.repairRate <= 0) return null;
            return verify(published(/Titan Extractor \(Prime\) has 100 health/), bad, real);
        }
        if (title === "Hound (Companion)" && anchor === "Lead" && /^\/Lotus\/Types\/Recipes\/ZanukaPet\/ZanukaPetCompleteHead[ABC]Blueprint$/.test(key)) {
            const recipe = exportRow("ExportRecipes.json", key);
            if (!recipe || recipe.data.excludeFromCodex !== true
                || (Array.isArray(recipe.data.ingredients) && recipe.data.ingredients.length !== 0)
                || !/^\/Lotus\/Types\/Friendly\/Pets\/ZanukaPets\/ZanukaPet[ABC]PowerSuit$/.test(String(recipe.data.resultType ?? ""))) return null;
            return verify(published(/player will inherit their Hound upon vanquishing the Sister\. Vanquished Sisters are also guaranteed to drop one random Hound component blueprint/), recipe);
        }
        if (title === "Adaptation" && anchor === "Lead" && key === "/Lotus/Upgrades/Mods/Nemesis/AvatarSentientArmourMod") {
            const dup = exportRow("ExportUpgrades.json", key);
            const real = exportRow("ExportUpgrades.json", "/Lotus/Upgrades/Mods/Warframe/AvatarResistanceOnDamageMod");
            if (!dup || !real || dup.data.isFrivolous !== true || dup.data.name !== real.data.name) return null;
            return verify(published(/^\{\{M\|Adaptation\}\} is a \[\[:Category:Warframe Mods\|Warframe mod\]\]/), dup, real);
        }
        if (title === "Streamline" && anchor === "Notes" && key === "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityEfficiencyModExpert") {
            const mod = exportRow("ExportUpgrades.json", key);
            if (!mod || mod.data.codexSecret !== true || mod.data.tradable !== false) return null;
            return verify(published(/^\*There is an unreleased Primed version that increases Ability Efficiency up to 55%\.$/), mod);
        }
        if (title === "Resilient Focus" && anchor === "Acquisition" && key === "/Lotus/Upgrades/Mods/Warframe/AvatarDamageResistanceStun") {
            const mod = exportRow("ExportUpgrades.json", key);
            if (!mod || mod.data.tradable !== false) return null;
            return verify(published(/unintended-mod|no way to obtain|10\.6/i), mod);
        }
        if (title === "Cannonade" && anchor === "Trivia" && key === "/Lotus/Upgrades/Mods/Pistol/ProjectileExplosionChanceMod") {
            const mod = exportRow("ExportUpgrades.json", key);
            if (!mod || mod.data.excludeFromCodex !== true || mod.data.tradable !== false) return null;
            return verify(published(/^\*Cannonade was briefly available via \[\[Transmutation\]\] between \{\{ver\|18\.5\}\} and \{\{ver\|18\.5\.2\|fix\}\}/), mod);
        }
        if (title === "Dog Days" && anchor === "Mechanics" && key.startsWith(`${enemyRoot}GrineerChampions/Events/WFGrineerChampion`)) {
            const base = key.replace(/(?:Agent|Avatar)$/, "");
            const linked = pair(`${base}Agent`, `${base}Avatar`);
            if (!linked || linked.avatar.data.codexSecret !== true || !agentHas(linked.agent, "/Lotus/Weapons/ClanTech/Chemical/WaterSprayerAI")) return null;
            const soaktron = published(/^\*\[\[Rathuum\]\] game mode with all participants only equipped with a \{\{Weapon\|Soaktron\}\} water gun/);
            const noGear = published(/The \[\[Gear\]\] and \[\[Emotes\]\] wheel also cannot be accessed\./);
            return verify(soaktron && noGear && withPinnedPassage(soaktron, "Dog Days Gear disabled", noGear), linked.agent, linked.avatar);
        }
        if (title === "The Index" && anchor === "Specter Fill-Ins" && key.startsWith(`${enemyRoot}CorpusChampions/`)) {
            const allyLetter = /^\/Lotus\/Types\/Enemies\/CorpusChampions\/CorpusArenaAllyBase(?:Agent|Avatar)([ABC])$/.exec(key)?.[1];
            const specterName = /^\/Lotus\/Types\/Enemies\/CorpusChampions\/Specters\/ArenaSpecter(Ember|Frost|Ivara|Mag|Volt|Wukong)(?:Agent|Avatar)$/.exec(key)?.[1];
            const linked = allyLetter
                ? pair(`${enemyRoot}CorpusChampions/CorpusArenaAllyBaseAgent${allyLetter}`, `${enemyRoot}CorpusChampions/CorpusArenaAllyBaseAvatar${allyLetter}`)
                : specterName
                    ? pair(`${enemyRoot}CorpusChampions/Specters/ArenaSpecter${specterName}Agent`, `${enemyRoot}CorpusChampions/Specters/ArenaSpecter${specterName}Avatar`)
                    : null;
            if (!linked || linked.avatar.data.codexSecret !== true || linked.avatar.data.excludeFromSimulacrum !== true || linked.avatar.data.faction !== "TENNO") return null;
            return verify(published(/randomized Warframe \[\[Specter \(Tenno\)\|Specters\]\] will assist the player/), linked.agent, linked.avatar);
        }
        if (title === "Deimos Tendril Drone" && anchor === "Lead" && key.startsWith(`${enemyRoot}Infested/InfestedMicroplanet/Drones/Tendril/InfestedExplodingTendrilDrone`)) {
            const linked = pair(`${enemyRoot}Infested/InfestedMicroplanet/Drones/Tendril/InfestedExplodingTendrilDroneAgent`,
                `${enemyRoot}Infested/InfestedMicroplanet/Drones/Tendril/InfestedExplodingTendrilDroneAvatar`);
            const standard = enemies(`${enemyRoot}Infested/InfestedMicroplanet/Drones/Tendril/InfestedTendrilDroneAvatar`, "avatars");
            if (!linked || !standard || linked.avatar.data.codexSecret !== true || linked.avatar.data.excludeFromSimulacrum !== true
                || linked.avatar.data.faction !== "TENNO" || linked.agent.data.items !== undefined || standard.data.codexSecret === true) return null;
            return verify(published(/The '''Deimos Tendril Drone''' is a flying bundle of \{\{Faction\|Infested\}\} tissue/), linked.agent, linked.avatar, standard);
        }
        // A name, article title, or related release does not by itself establish
        // exclusion. Fail closed unless the pinned passage identifies this key.
        const exact = pin.section.wikitext.split("\n").find(line => line.includes(key)
            && quoteName(key).test(line) && /\b(?:unreleased|never released|cannot be scanned|removed from the Codex|not a standalone collectible)\b/i.test(line));
        return exact ? verify(wikiQuote(pin.page, pin.section, exact.trim(), provider)) : null;
    };
}

interface PinnedPublisherSource {
    provider: "de_official" | "de_patch_notes" | "corroborating";
    title: string;
    url: string;
    sha256: string;
    retrievedAtUtc: string;
}

function publisherQuote(source: PinnedPublisherSource, section: string, excerpt: string): Quote {
    return {
        provider: source.provider, displayLabel: source.title,
        url: source.url, finalUrl: source.url, permanentUrl: source.url,
        revision: `sha256:${source.sha256}`, retrievedAtUtc: source.retrievedAtUtc, contentSha256: source.sha256,
        section, locator: `${source.title}#${section}`, excerpt,
        upstreamLineage: {
            originFamily: source.provider === "de_patch_notes" ? "de_official_patch_notes"
                : source.provider === "corroborating" ? "charity_campaign_primary" : "de_official_primary",
        },
    };
}

function withPinnedPassage(award: Quote, label: string, passage: Quote): Quote {
    return { ...award, excerpt: `${award.excerpt}\n\n[${label}: ${passage.locator}, ${passage.permanentUrl}, ${passage.revision}]\n${passage.excerpt}` };
}

function patchLine(patchlogs: PassBPatchlogSource | undefined, name: string, pattern: RegExp): Quote | null {
    const note = patchlogs?.entries.find((entry) => entry.name === name && /^https:\/\/forums\.warframe\.com\/topic\//.test(entry.url));
    if (!note || !patchlogs) return null;
    const line = note.text.split("\n").find((text) => pattern.test(text));
    return line ? {
        provider: "de_patch_notes", displayLabel: name, url: note.url, finalUrl: note.url, permanentUrl: note.url,
        revision: `sha256:${patchlogs.sha256}`, retrievedAtUtc: patchlogs.retrievedAtUtc, contentSha256: patchlogs.sha256,
        section: name, locator: `patchlogs.json#${name}`, excerpt: line.trim(),
        upstreamLineage: { originFamily: "de_official_patch_notes" },
    } : null;
}

export function quotePassBOfficialRow(row: DropRow): string {
    return [row.section, row.sourceHeader, row.sourceDropChanceText, row.rotationOrStage,
        `${row.rawItemCell} — ${row.rarityAndChanceCell}`].filter(Boolean).join(" | ");
}

function citesOfficialRow(route: AcquisitionRoute, row: DropRow, manifest: DropManifest | null | undefined): boolean {
    if (manifest?.status !== "ok" || !manifest.sha256) return false;
    const excerpt = quotePassBOfficialRow(row);
    return route.evidence.some((e) => e.source === "official" && e.confidence === "verified" && e.locator === row.locator
        && e.recordKey === manifest.sha256 && e.sourceRevision === `sha256:${manifest.sha256}`
        && e.sourceUrl === manifest.requestedUrl && (e.field === excerpt || e.field === excerpt.slice(row.section.length + 3)));
}

function dropQuote(row: DropRow, manifest: DropManifest | null | undefined): Quote | null {
    if (manifest?.status !== "ok" || !manifest.sha256) return null;
    const url = manifest.finalUrl ?? manifest.requestedUrl;
    return {
        provider: "de_official", displayLabel: "Digital Extremes PC Drop Tables",
        url: manifest.requestedUrl, finalUrl: url, permanentUrl: url,
        revision: `sha256:${manifest.sha256}`, retrievedAtUtc: manifest.retrievedAtUtc, contentSha256: manifest.sha256,
        section: row.section, locator: row.locator, excerpt: quotePassBOfficialRow(row),
        upstreamLineage: { originFamily: "de_official_primary" },
    };
}

function asEvidence(
    quote: Quote, identity: PassBEvidenceIdentity, route: AcquisitionRoute, purpose: string,
    role: ProviderEvidenceRecord["evidenceRole"], sourceName: string, limitations: string[] = [], matchedName = identity.displayName,
): ProviderEvidenceRecord {
    const isExact = role !== "supports_table_trigger";
    return {
        ...quote, evidenceId: `check:${quote.provider}:${purpose}:${identity.canonicalId}:${route.id}`,
        evidenceRole: role, exactEntityMatched: isExact, matchedEntityName: isExact ? matchedName : null,
        queryTerms: [identity.displayName, sourceName], limitations,
    };
}

function material(
    quote: Quote | null, identity: PassBEvidenceIdentity, route: AcquisitionRoute, sourceName: string, alias?: string,
): PassBMaterialEvidence | null {
    if (!quote || !normalize(quote.excerpt).includes(normalize(sourceName))
        || !quoteName(alias ?? identity.displayName).test(quote.excerpt)) return null;
    return { record: asEvidence(quote, identity, route, "material", "supports_acquisition", sourceName, undefined, alias),
        sourceName, ...(alias ? { alias } : {}) };
}

function history(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, title: string, payout: Quote | null,
    closure: Quote | null, sourceName = title, alias?: string,
): PassBHistoricalEvidence | null {
    if (!payout) return null;
    const wikiTitle = payout.provider === "warframe_wiki" || payout.provider === "fandom_wiki" ? payout.locator.split("#", 1)[0] : null;
    const excerpt = wikiTitle ? `${wikiTitle}\n${payout.excerpt}` : payout.excerpt;
    const name = alias ?? identity.displayName;
    if (!quoteName(name).test(excerpt) || !normalize(excerpt).includes(normalize(sourceName))) return null;
    const distribution = asEvidence({ ...payout, excerpt }, identity, route, "prior", "supports_acquisition", sourceName, undefined, alias);
    let retirement: ProviderEvidenceRecord | null = null;
    let retirementAnchor: string | null = null;
    if (closure && hasRetirementEvidenceWording(closure.excerpt)) {
        const sameDocument = payout.permanentUrl === closure.permanentUrl && payout.revision === closure.revision
            && payout.contentSha256 === closure.contentSha256;
        const closureExcerpt = sameDocument && payout.excerpt !== closure.excerpt ? `${excerpt}\n${closure.excerpt}`
            : sameDocument ? excerpt : closure.excerpt;
        // Never add a reward to a separate citation that only closes the
        // activity, or attribute another document's words to the closure URL.
        if (quoteName(name).test(closureExcerpt) && normalize(closureExcerpt).includes(normalize(sourceName))) {
            retirement = asEvidence({ ...closure, excerpt: closureExcerpt }, identity, route, "retirement", "historical_only", sourceName,
                sameDocument && payout.locator !== closure.locator ? [`Original payout: ${payout.locator}. Closure: ${closure.locator}.`] : [], alias);
            retirementAnchor = closure.provider === "de_patch_notes" ? closure.section : closure.locator.split("#", 1)[0]!;
        }
    }
    return { distribution, distributionAnchor: sourceName, retirement, retirementAnchor, sourceName, ...(alias ? { alias } : {}) };
}

/** An explicit source-wide closure can end a prize's route without naming
 * every former prize. Cite the award and the closure separately in the
 * excerpt, with each original pin; do not attribute table text to a patch. */
function closePublishedSource(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, prior: PassBHistoricalEvidence | null,
    closure: Quote | null, sourceLink?: Quote | null,
): PassBHistoricalEvidence | null {
    if (!prior || !closure || !hasRetirementEvidenceWording(closure.excerpt)) return prior;
    const source = normalize(prior.sourceName);
    if (!normalize(closure.excerpt).includes(source) && !normalize(sourceLink?.excerpt ?? "").includes(source)) return prior;
    const award = prior.distribution;
    const linked = sourceLink ? `\n\n[Source crosswalk: ${sourceLink.locator}, ${sourceLink.permanentUrl}, ${sourceLink.revision}]\n${sourceLink.excerpt}` : "";
    const excerpt = `${closure.excerpt}${linked}\n\n[Original award: ${award.locator}, ${award.permanentUrl}, ${award.revision}]\n${award.excerpt}`;
    return {
        ...prior,
        retirement: asEvidence({ ...closure, excerpt }, identity, route, "retirement", "historical_only", prior.sourceName, undefined, prior.alias),
        retirementAnchor: closure.locator.split("#", 1)[0]!,
    };
}

function completedWikiEvent(corpus: Corpus, title: string, window: Quote): Quote | null {
    const marker = wikiLine(exactWiki(corpus, title), "Lead", /^\{\{EventOver\}\}(?:$|\{\{Top\}\})/);
    return marker && marker.permanentUrl === window.permanentUrl && marker.contentSha256 === window.contentSha256
        ? { ...marker, excerpt: `${title}\n${marker.excerpt}\n${window.excerpt}` } : null;
}

function describesWikiPin(route: AcquisitionRoute, page: WikiPageObservation | WikiLuaModuleObservation, locator: string) {
    return route.evidence.find((e) => e.source === "warframe-wiki" && e.confidence === "verified"
        && e.locator === locator && e.sourceUrl === page.permanentUrl
        && e.sourceRevision === `revid:${page.revid}` && e.recordKey === page.sha256);
}

function citedWikiSection(corpus: Corpus, route: AcquisitionRoute, title: string, heading: string) {
    const page = exactWiki(corpus, title);
    const section = page?.fullAcquisitionSections.find((part) => part.heading === heading);
    if (!page || !section) return null;
    const citation = describesWikiPin(route, page, section.locator);
    return citation?.field ? { page, section, field: citation.field } : null;
}

const tauVendorOffers = {
    "data:vendor/tau/helamek": "Helamek",
    "data:vendor/tau/catulast/offerings": "Catulast",
    "data:vendor/tau/catulast/arcanes": "Catulast",
    "data:vendor/tau/catulast/aya": "Catulast",
    "data:vendor/tau/takkatamma": "Takkatamma",
    "data:vendor/tau/vyathan": "Vyathan",
} as const;
const chipsId = "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceChips";
const fornaxStanding = "currency:standing/fornax-alliance";
const cleavingGlaiveStanding = "currency:standing/cleaving-glaive";
const integerCell = (text: string) => Number(text.replaceAll(",", ""));

function citesLiteralLines(section: WikiAcquisitionSection, excerpt: string): boolean {
    const lines = section.wikitext.split(/\r?\n/);
    return excerpt.split("\n").every((quote) => lines.some((line) => line.trim() === quote));
}

function citedLiteralSection(corpus: Corpus, route: AcquisitionRoute, title: string, heading: string) {
    const cited = citedWikiSection(corpus, route, title, heading);
    return cited && citesLiteralLines(cited.section, cited.field) ? cited : null;
}

function wikiModuleQuote(module: WikiLuaModuleObservation, locator: string, excerpt: string, provider: WikiProviderId = "warframe_wiki"): Quote {
    return {
        provider, url: module.url, finalUrl: module.url, permanentUrl: module.permanentUrl!,
        revision: `revid:${module.revid}`, retrievedAtUtc: module.retrievedAtUtc, contentSha256: module.sha256,
        section: module.resolvedTitle, locator, excerpt,
        upstreamLineage: { originFamily: "wiki_community", sharedTemplateId: module.resolvedTitle },
    };
}

function routeCitesModule(route: AcquisitionRoute, module: WikiLuaModuleObservation, locator: string) {
    return route.evidence.find((e) => e.source === "warframe-wiki" && e.confidence === "verified" && e.locator === locator
        && e.sourceUrl === module.permanentUrl && e.sourceRevision === `revid:${module.revid}`
        && (e.recordKey === undefined || e.recordKey === module.sha256));
}

const dogDaysPayouts: Readonly<Record<string, [line: string, pearls: number]>> = {
    "Complete Dog Days mission 1": ["*Mission 1: 10 Pearls", 10],
    "Complete Dog Days mission 2": ["*Mission 2: 20 Pearls", 20],
    "Complete Dog Days mission 3": ["*Mission 3: 30 Pearls", 30],
    "Complete Dog Days mission 4": ["*Mission 4: 30 Pearls + 2 per personal kill + 1 per assisted kill", 30],
    "Personal kill in Dog Days mission 4": ["*Mission 4: 30 Pearls + 2 per personal kill + 1 per assisted kill", 2],
    "Assisted kill in Dog Days mission 4": ["*Mission 4: 30 Pearls + 2 per personal kill + 1 per assisted kill", 1],
};

function dogDaysPearlsQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const path = "/Lotus/Types/Items/MiscItems/WaterFightBucks";
    const expected = route.context.stageLabel ? dogDaysPayouts[route.context.stageLabel] : undefined;
    if (!expected || identity.gamePath !== path || identity.canonicalId !== `items:${path}`
        || !same(identity.displayName, "Nakak Pearls") || !same(route.rewardAlias.value, "Nakak Pearls")
        || route.context.isEvent !== true || route.repeatability !== "event-limited" || !routeQuantity(route, expected[1])) return null;
    const cited = citedLiteralSection(corpus, route, "Dog Days", "Offerings");
    const lead = cited && wikiLine(cited.page, "Lead", /^'''Dog Days''' is an annual \[\[Tactical Alert\]\] event/);
    const header = "Missions award '''{{Resource|Nakak Pearl|Nakak Pearls}}''' which can be traded to [[Nakak]] in [[Cetus]] for rewards:";
    if (!cited || !lead || cited.field !== `${header}\n${expected[0]}`) return null;
    return wikiQuote(cited.page, cited.section, `${cited.page.resolvedTitle}\n${cited.field}\n\n[${lead.locator}]\n${lead.excerpt}`);
}

function prosecutorCapacitorQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const path = "/Lotus/Types/Items/MiscItems/GrnFlameSpearPart";
    if (identity.gamePath !== path || identity.canonicalId !== `items:${path}`
        || !same(identity.displayName, "Javlok Capacitor") || !same(route.rewardAlias.value, "Javlok Capacitor")
        || route.context.enemyId !== "data:enemy-item/prosecutors" || !routeQuantity(route, 1)) return null;
    const cited = citedLiteralSection(corpus, route, "Javlok Capacitor", "Acquisition");
    const expected = "*{{Resource|Javlok Capacitor|Javlok Capacitors}} can only be acquired as a drop from [[Guardsman#Variant|Prosecutors]], commonly found in the [[Grineer Shipyard]] tileset, with a 100% drop chance.";
    return cited?.field === expected ? wikiQuote(cited.page, cited.section, cited.field) : null;
}

function nightwaveRankQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const season = route.context.variant;
    const rank = /^Rank ([1-9]\d*)$/.exec(route.context.stageLabel ?? "")?.[1];
    if (!season || !rank || route.context.availabilityWindow !== season || route.context.isEvent !== true) return null;
    const title = `Nightwave/${season}`;
    const payout = citedLiteralSection(corpus, route, title, "Ranking Rewards");
    const window = citedLiteralSection(corpus, route, title, "Lead");
    if (!payout || !window || !window.field.startsWith(`${season} began on `) || nightwaveEnd.test(window.field)
        || !window.section.wikitext.includes("|CollapsedByDefault=0")) return null;
    const row = /^\*''Rank (\d+) - \{\{sc\|[\d,]+\}\}: (.+?)''$/.exec(payout.field);
    if (row?.[1] !== rank) return null;
    const reward = /^(?:\{\{(?:M|Resource|Arcane|Cosmetic|Gear|Weapon)\|([^|}]+)\}\}|\[\[(?:[^|\]]+\|)?([^\]]+)\]\])(?: x([\d,]+))?$/i.exec(row[2]!);
    const label = reward?.[1] ?? reward?.[2];
    if (!label || !same(label, identity.displayName) || !same(label, route.rewardAlias.value)
        || !routeQuantity(route, reward?.[3] ? integerCell(reward[3]) : 1)) return null;
    return wikiQuote(payout.page, payout.section, `${payout.page.resolvedTitle}\n${payout.field}\n\n[${window.section.locator}]\n${window.field}`);
}

const melicaWeapons = {
    DuelistBow: { title: "Nunchasa", parts: { Grip: ["Grip", 2], LowerLimb: ["Lower Limb", 2], UpperLimb: ["Upper Limb", 2], String: ["String", 2] },
        prices: /^The main blueprint costs \{\{Resource\|Entropic Kuva\|(\d+)\}\}, while the limb, grip, and string blueprints cost \{\{Resource\|Entropic Kuva\|(\d+)\}\} each, requiring \{\{Resource\|Entropic Kuva\|(\d+)\}\} total\.$/ },
    DuelistPistols: { title: "Aksondol", parts: { Barrel: ["Barrel", 2], Receiver: ["Receiver", 2], Link: ["Link", 3] },
        prices: /^The main blueprint costs \{\{Resource\|Entropic Kuva\|(\d+)\}\}, while the barrel and receiver blueprints cost \{\{Resource\|Entropic Kuva\|(\d+)\}\} each and the link blueprint costs \{\{Resource\|Entropic Kuva\|(\d+)\}\}, requiring \{\{Resource\|Entropic Kuva\|(\d+)\}\} total\.$/ },
} as const;

function melicaWeaponQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const match = /^\/Lotus\/Types\/Recipes\/Weapons\/(WeaponParts\/)?(DuelistBow|DuelistPistols)(\w*?)Blueprint$/.exec(identity.gamePath);
    if (!match || identity.canonicalId !== `items:${identity.gamePath}` || Boolean(match[1]) !== Boolean(match[3])) return null;
    const { title, parts, prices } = melicaWeapons[match[2] as keyof typeof melicaWeapons];
    const part = match[3] && (parts as Record<string, readonly [string, number]>)[match[3]];
    if (match[3] && !part) return null;
    const label = `${title}${part ? ` ${part[0]}` : ""} Blueprint`;
    const [cost] = route.costs;
    if (!same(label, identity.displayName) || !same(label, route.rewardAlias.value) || !routeQuantity(route, 1)
        || route.costs.length !== 1 || cost?.currencyId !== "items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem") return null;
    const cited = citedLiteralSection(corpus, route, title, "Acquisition");
    const gate = citedWikiSection(corpus, route, "Narin/Main", "Lead");
    if (!cited || !gate || !gate.section.wikitext.split(/\r?\n/).some((line) => line.trim().replace(/\}\}$/, "") === gate.field)
        || !gate.field.endsWith("Access to [[Cephalon Melica]]'s wares requires the completion of [[Angels of the Zariman]] and [[Whispers in the Walls]].")) return null;
    const [offer, pricing, ...rest] = cited.field.split("\n");
    if (rest.length || !offer?.startsWith(`${title}'s blueprints can be purchased from [[Cephalon Melica]] on [[Yuvan Peak]], [[Earth]], or the [[Chrysalith]], [[Zariman Ten Zero]], for {{Resource|Entropic Kuva}}`)) return null;
    const amount = prices.exec(pricing ?? "")?.[part ? part[1] : 1];
    if (!amount || Number(amount) !== cost.amount) return null;
    return wikiQuote(cited.page, cited.section, `${cited.field}\n\n[Rendered offer: ${label} — ${amount} Entropic Kuva]\n\n[Vendor access: ${gate.section.locator}, ${gate.page.permanentUrl}, sha256:${gate.page.sha256}]\n${gate.field}`);
}

const companionRivenPath = "/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod";
const companionRivenName = "Companion Weapon Riven Mod";
const acrithisRiven = ["Acrithis", "Pathos Clamp", "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", "Wares"] as const;
const simarisRiven = ["Cephalon Simaris", "Standing", "currency:standing/cephalon-simaris", "Offerings"] as const;

type CorpusWithLua = Corpus & Partial<Pick<OnlineAcquisitionCorpus, "getLuaModule" | "getParsedLuaModule">>;

function companionRivenQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua): PassBMaterialEvidence | null {
    const vendor = route.sourceId === "data:vendor/duviri/acrithis" ? acrithisRiven
        : route.sourceId === "data:vendor/simaris" || route.sourceId === "data:vendor/syndicate/cephalon-simaris" ? simarisRiven : null;
    if (!vendor || identity.canonicalId !== `mods:${companionRivenPath}` || identity.gamePath !== companionRivenPath
        || !same(identity.displayName, companionRivenName) || !same(route.rewardAlias.value, companionRivenName)
        || !routeQuantity(route, 1) || route.costs.length !== 1 || route.costs[0]?.currencyId !== vendor[2]) return null;
    const [name, currency, , heading] = vendor;
    const module = corpus.getLuaModule?.("warframe_wiki", "Module:Vendors/data");
    if (!module?.permanentUrl || !module.revid || !module.sha256 || module.resolvedTitle !== "Module:Vendors/data") return null;
    const prefix = `${module.resolvedTitle}#Vendors[${name}].Offerings[`;
    const pins = route.evidence.filter((e) => e.locator?.startsWith(prefix) && routeCitesModule(route, module, e.locator));
    if (pins.length !== 1) return null;
    const locator = pins[0]!.locator!;
    const number = Number(/^([1-9]\d*)\]$/.exec(locator.slice(prefix.length))?.[1]);
    if (!Number.isSafeInteger(number) || (route.context.tableId !== `wiki-vendors/${encodeURIComponent(name)}/${number}`
        && !(name === "Cephalon Simaris" && route.context.tableId === "syndicates/Cephalon Simaris/Cephalon Simaris"))) return null;
    const block = new RegExp(`^\\t\\t\\["${name}"\\] = \\{\\r?\\n([\\s\\S]+?)^\\t\\t\\},`, "m").exec(module.content)?.[1];
    const offers = block && /^\t{3}Offerings = \{\r?\n([\s\S]+?)^\t{3}\},/m.exec(block)?.[1];
    const line = offers?.split(/\r?\n/).filter((l) => /^\t{4}\{/.test(l))[number - 1]?.trim();
    const parsed = line && parseLuaModuleData(`return ${line.replace(/,$/, "")}`);
    const offer = parsed && typeof parsed === "object" ? parsed as Record<number, unknown> : null;
    const currencyLine = block?.split(/\r?\n/).find((l) => l.trim() === `Currency = "${currency}",`)?.trim();
    const nameLine = block?.split(/\r?\n/).find((l) => l.trim() === `Name = "${name}",`)?.trim();
    if (!offer || !currencyLine || !nameLine || offer[Array.isArray(offer) ? 0 : 1] !== companionRivenName) return null;
    const offset = Array.isArray(offer) ? 0 : 1;
    const price = offer[offset + 2];
    if (offer[offset + 1] !== "Mod" || typeof price !== "number" || price !== route.costs[0].amount || (offer[offset + 3] ?? 1) !== 1) return null;
    const article = exactWiki(corpus, name);
    const section = article?.fullAcquisitionSections.find((s) => s.heading === heading);
    const row = section?.wikitext.split("\n").find((l) => name === "Acrithis"
        ? l.endsWith(`|match=${companionRivenName}|currency=${currency}|cost=${price}}}`)
        : l === `{{SynOfferBox|CompanionWeaponRivenMod.png|Riven_Mods|${companionRivenName}|${price.toLocaleString("en-US")}}}`);
    if (!article || !section || !row) return null;
    const renderedCurrency = name === "Acrithis" ? currency : `${name} ${currency}`;
    const excerpt = `${nameLine}\n${currencyLine}\n${line}\n\n[Rendered offer: ${price} ${renderedCurrency}]\n\n[${section.locator}, ${article.permanentUrl}, sha256:${article.sha256}]\n${row}`;
    return material(wikiModuleQuote(module, locator, excerpt), identity, route, name);
}

function tyanaRegionalQuotes(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua): Quote[] | null {
    const { chance, context } = route;
    if (route.sourceId !== "data:node/mars/tyana-pass" || route.sourceKind !== "mission" || route.availability !== "unknown"
        || context.nodeId !== route.sourceId || context.locationLabel !== "Mars" || context.gameMode !== "Mirror Defense"
        || context.stageLabel !== "Regional enemy and container pickups" || route.costs.length || route.inputs.length
        || !same(route.rewardAlias.value, identity.displayName) || chance.kind !== "conditional" || chance.semantics !== "table-slot"
        || chance.trigger.kind !== "unknown") return null;
    const cell = citedLiteralSection(corpus, route, "Region Resource", "Calculated Drop Chances");
    const access = citedLiteralSection(corpus, route, "Mars", "Lead");
    const slot = cell && readRegionResourceSlot(cell.field);
    if (!cell || !access || !slot || slot.region !== "Mars" || !same(slot.reward, identity.displayName)
        || !matchesRegionResourceQuantity(slot, route) || !sameChance(slot.chance, chance.value)) return null;
    const module = corpus.getLuaModule?.("warframe_wiki", "Module:Missions/data");
    const locator = "Module:Missions/data :: MissionDetails (SolNode450) / RegionResources.Mars";
    if (!module?.permanentUrl || !module.revid || !module.sha256 || module.resolvedTitle !== "Module:Missions/data") return null;
    const proof = describesWikiPin(route, module, locator);
    const node = /^\t\t(\{[^\r\n]+\bInternalName = "SolNode450"[^\r\n]+\}),$/m.exec(module.content)?.[1];
    const pool = /^\t\tMars = (\{[^\r\n]+\}),$/m.exec(module.content)?.[1];
    if (!proof?.field || !node || !pool) return null;
    const mission = parseLuaModuleData(`return ${node}`) as Record<string, unknown> | null;
    const rewards = parseLuaModuleData(`return ${pool}`);
    if (mission?.Name !== "Tyana Pass" || mission.Planet !== context.locationLabel || mission.Type !== context.gameMode
        || mission.InternalName !== "SolNode450" || mission.IsTracked !== true || mission.Requirements !== "Must have [[Heart of Deimos]] completed to access"
        || !Array.isArray(rewards) || !rewards.includes(slot.reward)) return null;
    const { Name, Planet, Type, InternalName, Requirements } = mission;
    const projection = JSON.stringify({ Name, Planet, Type, InternalName, Requirements, RegionResources: { Mars: rewards } });
    if (proof.field !== projection) return null;
    const excerpt = `${node}\nMars = ${pool},\n\n[Rendered node and regional pool]\n${proof.field}\n\n[Planet access: ${access.section.locator}, ${access.page.permanentUrl}, sha256:${access.page.sha256}]\n${access.field}`;
    // Keep the standalone cell in its own record so its conditional odds are
    // not confused with numbers in the node entry or treated as an overall rate.
    return [wikiQuote(cell.page, cell.section, cell.field), wikiModuleQuote(module, locator, excerpt)];
}

const grustragTitle = "The Grustrag Three";
const grustragDefeat = { heading: "Defeat", locator: `${grustragTitle}#Defeat` };
const grustragBlueprint = "Grustrag Bolt Release Blueprint";
const grustragPath = "/Lotus/Types/Recipes/Components/BrandRemovalBlueprint";
const grustragRevision = 2797414;
const grustragSha = "5ce6c725283cb7db08ba17c8d32c4283325586e9b268d643afb3107384f0bdd9";
// The harvested section selector omitted Defeat. These lines come from the raw
// oldid above, byte-for-byte verified against the harvested page's content hash.
const grustragInbox = "Upon returning to the Orbiter, the player will receive an inbox message from the Lotus stating the Grustrag Three have attached a Grustrag Bolt to their Warframe, reducing that Warframe's damage against all Grineer by 50%. Attached is a bolt release blueprint, which will automatically apply upon claiming from the Foundry.";
const grustragEligibility = "Players who do not have a death mark against the Grustrag Three will not prompt them to capture. A member that spawns in [[Clem]]'s weekly mission will also not capture, regardless of death marks.";

function grustragInboxQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const { chance } = route;
    // The guarantee applies to the post-capture inbox delivery, not to the
    // chance of an encounter or any DE enemy-drop table.
    const legacy = chance.kind === "conditional" && chance.semantics === "table-slot" && chance.value === 1 && chance.trigger.kind === "unknown"
        && chance.condition === "The Grustrag Three capture you and attach a Grustrag Bolt to your Warframe"
        && route.context.stageLabel === "Lotus inbox on return to the Orbiter";
    const inboxDelivery = chance.kind === "known" && chance.semantics === "guaranteed" && chance.value === 1
        && route.context.stageLabel === "Lotus inbox on return to the Orbiter after the Grustrag Three attach a Grustrag Bolt";
    if ((!legacy && !inboxDelivery) || identity.gamePath !== grustragPath || identity.canonicalId !== `items:${grustragPath}`
        || !same(identity.displayName, grustragBlueprint) || !same(route.rewardAlias.value, grustragBlueprint)
        || route.sourceKind !== "other" || route.availability !== "available" || !routeQuantity(route, 1)
        || route.costs.length || route.inputs.length) return null;
    const page = exactWiki(corpus, grustragTitle);
    if (!page || page.revid !== grustragRevision || page.sha256 !== grustragSha) return null;
    if (!describesWikiPin(route, page, grustragDefeat.locator) && !route.evidence.some(e => e.source === "warframe-wiki"
        && e.confidence === "verified" && e.sourceUrl === `${page.permanentUrl}#Defeat`)) return null;
    return wikiQuote(page, grustragDefeat, `[Inbox attachment: ${grustragBlueprint}]\n${grustragInbox}\n${grustragEligibility}`);
}

function snipetronStarDaysQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const gamePath = "/Lotus/Types/Recipes/Weapons/SnipetronBlueprint";
    if (identity.gamePath !== gamePath || identity.canonicalId !== `items:${gamePath}`
        || !same(identity.displayName, "Snipetron Blueprint") || !same(route.rewardAlias.value, identity.displayName)
        || route.context.vendorId !== route.sourceId || route.context.isEvent !== true || route.context.availabilityWindow !== "Star Days"
        || route.repeatability !== "event-limited" || !routeQuantity(route, 1) || route.costsDisposition !== "known"
        || route.costs.length !== 1 || route.costs[0]?.currencyId !== "items:/Lotus/Types/Items/Solaris/DebtTokenD") return null;
    const offer = citedLiteralSection(corpus, route, "Snipetron", "Acquisition");
    const price = /^The blueprint is available from \[\[Ticker\]\] in \[\[Fortuna\]\] during the \[\[Star Days\]\] event for (\d+) \{\{Resource\|Advances Debt-Bond\}\}s\.$/.exec(offer?.field ?? "")?.[1];
    const event = wikiLine(exactWiki(corpus, "Star Days"), "Lead", /^'''Star Days''' is a yearly .*\[\[Ticker\]\].*\[\[Fortuna\]\]\.$/);
    if (!offer || !price || Number(price) !== route.costs[0].amount || !event) return null;
    // The article's acquisition sentence is the price authority. The event
    // article establishes the recurring store, not the price in prior years.
    return withPinnedPassage(wikiQuote(offer.page, offer.section, `${offer.page.resolvedTitle} Blueprint\n${offer.field}`), "Event scope", event);
}

function airSupportReplicationQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const gamePath = "/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint";
    const label = "100x Air Support Charges Blueprint";
    if (identity.gamePath !== gamePath || identity.canonicalId !== `items:${gamePath}`
        || !same(identity.displayName, "Air Support Charges Blueprint") || !same(route.rewardAlias.value, label)
        || route.context.vendorId !== route.sourceId || route.context.variant !== "Replicate after clan research"
        || !routeQuantity(route, 1) || route.costsDisposition !== "known" || route.costs.length !== 1
        || route.costs[0]?.currencyId !== "currency:credits" || !route.evidence.some(e => e.source === "public-export"
            && e.confidence === "verified" && e.recordPath === gamePath && e.locator === `ExportRecipes.json#${gamePath}.resultType`)) return null;
    const cited = citedLiteralSection(corpus, route, "Air Support Charges", "100x Blueprint");
    const lead = "The reusable blueprints for 100x Air Support Charges can be acquired through research in a [[Dojo]]'s [[Tenno Lab]]";
    const price = /^\|blueprint=\s*([\d,]+)$/m.exec(cited?.section.wikitext ?? "")?.[1];
    if (!cited || !price || cited.field !== `${lead}\n|blueprint= ${price}` || !cited.section.wikitext.startsWith(`${lead}\n\n{{BuildRequire\n`)
        || integerCell(price) !== route.costs[0].amount) return null;
    // The recipe's buildPrice pays for 100 charges. The Wiki's blueprint
    // parameter is the separate replication price for one reusable blueprint.
    return wikiQuote(cited.page, cited.section, `${cited.field}\n[Tenno Lab replication: ${label} — ${price} Credits]`);
}

function enigmaBlueprintEvidence(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua): {
    records: readonly ProviderEvidenceRecord[]; sourceName: string; conditionalPayout: { locator: string; effectiveChance: number };
} | null {
    const { chance, context, costs, inputs } = route;
    const label = context.variant;
    if (!label || route.sourceKind !== "other" || context.locationLabel !== "Duviri" || context.stageLabel !== "Solve an Enigma puzzle"
        || route.availability !== "available" || costs.length || inputs.length || !routeQuantity(route, 1)
        || chance.kind !== "conditional" || chance.semantics !== "table-slot" || chance.condition !== "The Enigma puzzle rolls a Cinta blueprint"
        || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll") return null;
    const title = "Module:DropTables/data";
    const module = corpus.getLuaModule?.("warframe_wiki", title);
    if (!module?.permanentUrl || !module.revid || !module.sha256 || module.resolvedTitle !== title) return null;
    const locator = `${title}#Containers[${label}].Blueprints`;
    const pin = describesWikiPin(route, module, locator);
    if (!pin?.field || !module.content.includes(`\n\t\t${pin.field}\n`)) return null;
    const quote = wikiModuleQuote(module, locator, pin.field);
    const deck = readQuotedEnigmaBlueprint(quote, identity.canonicalId);
    if (!deck || deck.sourceName !== label || !same(deck.reward, identity.displayName) || !same(deck.reward, route.rewardAlias.value)
        || !sameChance(deck.trigger, chance.trigger.value) || !sameChance(deck.slot, chance.value)) return null;
    return {
        records: [asEvidence(quote, identity, route, "enigma_blueprint", "supports_acquisition", deck.sourceName)],
        sourceName: deck.sourceName, conditionalPayout: { locator, effectiveChance: deck.trigger * deck.slot },
    };
}

const incubator = "Orbiter Incubator";
const incubatorCore = "items:/Lotus/Types/Game/KubrowPet/EggHatcher";
const kubrowEgg = "items:/Lotus/Types/Game/KubrowPet/Eggs/KubrowEgg";
const kavatCodes = "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature";

function incubationQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua): Quote | null {
    const { chance, context } = route;
    const charger = route.sourceId === "data:pets/helminth-charger";
    const kavat = route.sourceId === "data:pets/kavat";
    const animal = kavat ? "Kavat" : "Kubrow";
    const stage = charger ? "Incubate a Kubrow egg with a fully matured Helminth Cyst" : `Random ${animal} incubation`;
    if (route.sourceKind !== "other" || route.availability !== "available" || context.locationLabel !== incubator
        || context.stageLabel !== stage || (charger ? !guaranteed(chance) : chance.kind !== "unknown")
        || route.costs.length || route.inputs.length !== 2 || !routeQuantity(route, 1) || !same(route.rewardAlias.value, identity.displayName)
        || identity.canonicalId !== `items:${identity.gamePath}`) return null;
    const moduleTitle = "Module:Companions/data";
    const module = corpus.getLuaModule?.("warframe_wiki", moduleTitle);
    if (!module?.permanentUrl || !module.revid || !module.sha256 || module.resolvedTitle !== moduleTitle) return null;
    const locator = `${moduleTitle}#Companions[${identity.displayName}].InternalName`;
    if (describesWikiPin(route, module, locator)?.field !== identity.gamePath) return null;
    const companions = corpus.getParsedLuaModule?.<{ Companions?: Record<string, { Name?: string; InternalName?: string }> }>("warframe_wiki", moduleTitle);
    const companion = companions?.Companions?.[identity.displayName];
    if (companion?.Name !== identity.displayName || companion.InternalName !== identity.gamePath) return null;

    const stock = citedLiteralSection(corpus, route, charger ? "Helminth Charger" : animal, charger ? "Acquisition" : "Incubation");
    if (!stock) return null;
    const requirements = charger ? stock.section.wikitext.split("\n").find(line =>
        line.startsWith("The player must have completed the [[Howl of the Kubrow]] quest")
        && line.includes("have acquired a [[Kubrow Egg]]") && line.includes("and a built [[Incubator Power Core]]")) : stock.field;
    if (!requirements || (charger ? !stock.field.startsWith("While using the infected Warframe with a fully matured cyst,")
        : !stock.field.includes(`{{Companion|${identity.displayName}}}`) || !stock.field.includes("are acquired through '''Incubation'''."))) return null;
    const codes = kavat ? /each breeding attempt requires ([1-9]\d*) Kavat Genetic Codes and a built \[\[Incubator Power Core\]\]/.exec(requirements)?.[1] : null;
    if (kavat ? !codes : !charger && !requirements.endsWith("a [[Kubrow Egg]], and an [[Incubator Power Core]].")) return null;
    const materialId = kavat ? kavatCodes : kubrowEgg;
    const materialCount = kavat ? Number(codes) : 1;
    if (!route.inputs.some(({ itemId, count }) => itemId === incubatorCore && count === 1)
        || !route.inputs.some(({ itemId, count }) => itemId === materialId && count === materialCount)) return null;
    // The pinned requirements use "a" / "an" for each single item. Render
    // those articles as counts, separately from the literal passages.
    const excerpt = `${charger ? `${stock.page.resolvedTitle}\n${stock.field}\n` : ""}${requirements}\n[${incubator} inputs: ${kavat ? `${codes} Kavat Genetic Codes` : "1 Kubrow Egg"} and 1 Incubator Power Core]`;
    return wikiQuote(stock.page, stock.section, excerpt);
}

const sentientScenes: Readonly<Record<string, string>> = {
    IntReverence: "Altar", ConTallJunctionOne: "Balcony", IntCaveDescent: "Basin", IntDescent: "Concourse", ConTransitionPlusOne: "Fountain",
};

function sentientSceneQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const part = /^\/Lotus\/Types\/Items\/PhotoBooth\/PhotoboothTileSentient(\w+)$/.exec(identity.gamePath)?.[1];
    const name = part && sentientScenes[part];
    const [cost] = route.costs;
    if (!name || identity.canonicalId !== `items:${identity.gamePath}` || !routeQuantity(route, 1)
        || route.context.vendorId !== route.sourceId || route.context.stageLabel !== "Little Duck's Exotic Goods"
        || route.context.locationLabel !== "Little Duck, Fortuna Backroom" || route.costs.length !== 1
        || cost?.currencyId !== "items:/Lotus/Types/Items/MiscItems/SentientFragmentLootItem" || cost.amount !== 10) return null;
    const scene = `Sentient ${name} Scene`;
    if (!same(scene, identity.displayName) || !same(scene, route.rewardAlias.value)) return null;
    const page = exactWiki(corpus, "Captura");
    // The harvested section projection omits the scene tabs. This literal
    // row is from the raw Wiki revision at the retained content hash.
    if (!page || page.revid !== 2836881 || page.sha256 !== "6ec51a48e5dffbfb664b9eb4f93442a2f435c71b5bc718eb06d5a279a51f18f6") return null;
    const locator = `Captura#Scenes[${scene}]`;
    const row = `{{SceneBox|Sentient${name}Scene.png|Sentient|${scene}| {{Resource|Anomaly Shard|icon=only}}10|Yes|Purchased from [[Little Duck]]'s [[Little Duck#Exotic Goods|Exotic Goods]]<br> must have [[The War Within]] and [[Rising Tide]] quests completed with [[Veil Proxima]] unlocked|}}`;
    return describesWikiPin(route, page, locator)?.field === row
        ? wikiQuote(page, { heading: "Scenes", locator }, `${row}\n[Rendered price: 10 Anomaly Shards]`) : null;
}

const kuvaResource = "items:/Lotus/Types/Items/MiscItems/Kuva";
const scuttlerHusk = "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB";

function acrithisScuttlerKuvaQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const [cost] = route.costs;
    if (!same(identity.displayName, "Kuva") || !same(route.rewardAlias.value, "Kuva") || route.context.vendorId !== route.sourceId
        || (route.context.locationLabel !== "Dormizone" && route.context.locationLabel !== "Acrithis (Scuttler Husk Exchange, Dormizone)")
        || route.repeatability !== "weekly"
        || route.costs.length !== 1 || cost?.currencyId !== scuttlerHusk) return null;
    const offer = citedLiteralSection(corpus, route, "Acrithis", "Exchange Scuttler Husks");
    const limit = citedLiteralSection(corpus, route, "Kuva (Resource)", "Capped");
    const row = /^\{\{OfferingsBox\|Kuva\.png\|Kuva \(Resource\)\|Kuva \(([\d,]+)\)\|Scuttler Husk\|(\d+)\}\}$/m.exec(offer?.field ?? "");
    const published = /^\*\{\{kc\|([\d,]+)\}\} can be purchased for (\d+) \{\{Resource\|Scuttler Husk\}\} from \[\[Acrithis\]\] in the \[\[Dormizone\]\] after completing \[\[The Hex \(Quest\)\|The Hex\]\] quest, with a purchase limit of (\d+) per week,/.exec(limit?.field ?? "");
    if (!offer || !limit || !row || !published || row[1] !== published[1] || row[2] !== published[2]
        || cost.amount !== Number(published[2]) || !routeQuantity(route, integerCell(published[1]!))
        || route.context.availabilityWindow !== `Weekly limit ${published[3]}` || !route.prerequisites.some(({ id }) => id === PR.THE_HEX)) return null;
    return withPinnedPassage(wikiQuote(offer.page, offer.section, offer.field), "Dormizone offer and weekly limit", wikiQuote(limit.page, limit.section, limit.field));
}

const amirLocation = "Amir Beckett, Höllvania Central Mall";

function amirFablesStoreQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): Quote | null {
    const [cost] = route.costs;
    if (route.sourceId !== "data:vendor/hollvania/amir" || route.context.vendorId !== route.sourceId
        || route.context.locationLabel !== amirLocation || !routeQuantity(route, 1)
        || route.costsDisposition !== "known" || route.costs.length !== 1
        || cost?.currencyId !== "currency:standing/the-hex"
        || !route.prerequisites.some(({ id }) => id === PR.THE_HEX)) return null;
    const page = exactWiki(corpus, "Amir");
    const section = page?.fullAcquisitionSections.find((part) => part.heading === "Fables & Frontiers Store");
    if (!page || !section) return null;
    const citation = route.evidence.find((e) => e.source === "warframe-wiki" && e.confidence === "verified"
        && e.locator === section.locator && e.sourceUrl === page.permanentUrl
        && e.sourceRevision === `revid:${page.revid}` && (e.recordKey === undefined || e.recordKey === page.sha256) && !!e.field);
    if (!citation?.field || !citesLiteralLines(section, citation.field)) return null;
    const row = /^[^\r\n|]+\|\[\[(?:[^|\]]+\|)?([^\]]+)\]\]<br\s*\/?\s*>\{\{sc\|([1-9][\d,]*)\}\}$/m.exec(citation.field);
    const label = row?.[1];
    const price = row?.[2];
    if (!label || !price || !same(label, identity.displayName) || !same(label, route.rewardAlias.value)
        || cost.amount !== integerCell(price)) return null;
    const lead = wikiLine(page, "Lead", /^'''Amir Beckett''' is the technician, gamer, and hacker of \{\{Faction\|The Hex\}\}\./);
    const intro = wikiLine(page, "Fables & Frontiers Store", /^After opening Höllvandeim in the \[\[Höllvania Central Mall\]\], Amir sells items /);
    if (!lead || !intro) return null;
    const listing = citation.field.includes(intro.excerpt) ? citation.field : `${intro.excerpt}\n${citation.field}`;
    return wikiQuote(page, section,
        `${lead.excerpt}\n${listing}\n[Rendered offer: ${price} The Hex Standing — ${amirLocation}]`);
}

interface OperationCompletion {
    path: string;
    currency: string;
    title: string;
    awardLead: string;
    windowLead: string;
    retirementDate?: string;
}

const operationCompletions: Readonly<Record<string, OperationCompletion>> = {
    "data:events/eight-claw": {
        path: "/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemEvent", currency: "Dominus Aureus", title: "Operation: Eight Claw",
        awardLead: "* Completing [[Isleweaver]] game mode during the event, which will reward ",
        windowLead: "The event lasted from June 25, 2025 @ 11:30AM ET to July 16, 2025 @ 11:30AM ET", retirementDate: "2025-07-16",
    },
    "data:events/blood-of-perita": {
        path: "/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceCurrencyItem", currency: "Marks of Valiance", title: "Operation: Blood of Perita",
        awardLead: "* Completing any of the three [[Perita Rebellion]] game modes, which will reward ",
        windowLead: "The event lasted from December 16, 2025 @ 11:30AM ET to January 6, 2026 @ 11:30AM ET", retirementDate: "2026-01-06",
    },
    "data:events/belly-of-the-beast": {
        path: "/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionEventResourceItem", currency: "Volatile Motes", title: "Operation: Belly of the Beast",
        awardLead: "* Completing the operation variant of [[Brutus]], [[Uranus]] during the event; where each completion of the mission will reward ",
        windowLead: "'''Operation: Belly of the Beast''' is a recurring event ",
    },
};

function operationCompletionQuotes(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus, operation: OperationCompletion): {
    award: Quote; window: Quote;
} | null {
    const { path, currency, title, awardLead, windowLead } = operation;
    if (identity.gamePath !== path || identity.canonicalId !== `items:${path}` || !same(identity.displayName, currency)
        || !same(route.rewardAlias.value, currency) || route.sourceKind !== "event" || route.context.isEvent !== true
        || route.context.stageLabel !== `Complete a ${title} mission on Normal` || !guaranteed(route.chance)
        || route.costs.length || route.inputs.length) return null;
    const payout = citedLiteralSection(corpus, route, currency, "Acquisition");
    const event = citedLiteralSection(corpus, route, title, "Lead");
    if (!payout?.field.startsWith(awardLead) || !event?.field.startsWith(windowLead)) return null;
    const amount = /^(\d+)-(\d+) \{\{Resource\|([^|}]+)\}\}/.exec(payout.field.slice(awardLead.length));
    if (!amount || amount[3] !== currency || route.quantityMin !== Number(amount[1]) || route.quantityMax !== Number(amount[2])) return null;
    const lead = wikiLine(payout.page, "Lead", new RegExp(`^'''${escapeRegExp(currency)}''' (?:is|are) the event currency of \\[\\[${escapeRegExp(title)}\\]\\]`));
    if (!lead) return null;
    return {
        award: wikiQuote(payout.page, payout.section, `${lead.excerpt}\n${payout.field}`),
        window: wikiQuote(event.page, event.section, event.field),
    };
}

function pixChipWikiQuote(ref: PixChipWikiQuote): Quote {
    return { provider: "warframe_wiki", url: ref.url, finalUrl: ref.url, permanentUrl: ref.url,
        revision: `revid:${ref.revision}`, retrievedAtUtc: ref.retrievedAtUtc, contentSha256: ref.sha256,
        section: ref.locator.split("#", 1)[0]!, locator: ref.locator, excerpt: ref.excerpt,
        upstreamLineage: { originFamily: "wiki_community" } };
}

function pixChipPayoutEvidence(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua, patchlogs?: PassBPatchlogSource) {
    const slot = pixChipPayoutSlot(route.context.tableId);
    if (!patchlogs || identity.gamePath !== PIX_CHIP_PATH || identity.displayName !== "Pix Chip" || !slot || !matchesPixChipPayoutSlot(route, slot)) return null;
    const payout = readPixChipPayouts(corpus, patchlogs).find(p => p.slot === slot);
    if (!payout) return null;
    const patch = payout.patchSource;
    if (!route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === patch.url
        && e.sourceRevision === patch.revision && e.locator === patch.locator && e.recordKey === patch.sha256 && e.field === patch.excerpt)
        || !payout.primarySources.every(ref => route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.sourceUrl === ref.url && e.sourceRevision === `revid:${ref.revision}` && e.locator === ref.locator
            && e.recordKey === ref.sha256 && e.field === ref.excerpt))) return null;
    const de = publisherQuote({ provider: "de_patch_notes", title: patch.locator.split("#", 1)[0]!, url: patch.url,
        sha256: patch.sha256, retrievedAtUtc: patchlogs.retrievedAtUtc }, patch.locator.split("#")[1]!, patch.excerpt);
    const [award, ...support] = payout.primarySources;
    let wiki = pixChipWikiQuote(award);
    for (const ref of support) wiki = withPinnedPassage(wiki, "Payout scope", pixChipWikiQuote(ref));
    // This is the rendered trigger, not additional words attributed to the publisher.
    wiki.excerpt += `\n[Trigger: ${slot.context.stageLabel}]`;
    const limitations = slot.sourceKind === "unknown"
        ? ["The conversion is documented; these passages do not establish access to a qualifying duplicate or its chance per pack."] : [];
    return { sourceName: slot.sourceName, records: [
        asEvidence(de, identity, route, "pix_chip_payout", "supports_acquisition", slot.sourceName, limitations),
        asEvidence(wiki, identity, route, "pix_chip_payout", "supports_acquisition", slot.sourceName, limitations),
    ] };
}

export function resolvePassBPinnedRouteEvidence(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua, patchlogs?: PassBPatchlogSource): {
    records: readonly ProviderEvidenceRecord[]; sourceName: string; hasRegionalCell?: true;
    conditionalPayout?: { locator: string; effectiveChance: number };
} | null {
    if (!sameReward(identity, route)) return null;
    if (identity.canonicalId === PIX_CHIP_ID) return pixChipPayoutEvidence(identity, route, corpus, patchlogs);
    if (route.sourceId === "data:duviri/enigma") return enigmaBlueprintEvidence(identity, route, corpus);
    const asResult = (quote: Quote | null, sourceName: string) => {
        const proof = material(quote, identity, route, sourceName);
        return proof && { records: [proof.record], sourceName };
    };
    if (route.sourceId === "data:pets/kubrow" || route.sourceId === "data:pets/kavat" || route.sourceId === "data:pets/helminth-charger") {
        return asResult(incubationQuote(identity, route, corpus), incubator);
    }
    const operation = operationCompletions[route.sourceId];
    if (operation && !operation.retirementDate && route.availability === "temporarily-unavailable") {
        const payout = operationCompletionQuotes(identity, route, corpus, operation);
        return payout && asResult(withPinnedPassage(payout.award, "Recurring operation", payout.window), operation.title);
    }
    if (route.sourceId === "data:inbox/grustrag-bolt") {
        const quote = grustragInboxQuote(identity, route, corpus);
        return quote && { records: [asEvidence(quote, identity, route, "capture_inbox", "supports_acquisition", grustragTitle)], sourceName: grustragTitle };
    }
    if (route.sourceId === "data:node/mars/tyana-pass") {
        const quotes = tyanaRegionalQuotes(identity, route, corpus);
        if (!quotes) return null;
        const sourceName = "Tyana Pass";
        return { records: quotes.map((quote, i) => asEvidence(quote, identity, route, `regional_pinned_${i}`, "supports_acquisition", sourceName)),
            sourceName, hasRegionalCell: true };
    }
    if (route.availability !== "available" || !guaranteed(route.chance) || route.inputs.length !== 0) return null;
    if (route.sourceId === "data:events/dog-days" && route.sourceKind === "event" && route.costs.length === 0) {
        return asResult(dogDaysPearlsQuote(identity, route, corpus), "Dog Days");
    }
    if (route.sourceId === "data:enemy-item/prosecutors" && route.sourceKind === "enemy" && route.costs.length === 0) {
        return asResult(prosecutorCapacitorQuote(identity, route, corpus), "Prosecutors");
    }
    if (route.sourceId === "data:nightwave/rank-reward" && route.sourceKind === "nightwave" && route.costs.length === 0) {
        return asResult(nightwaveRankQuote(identity, route, corpus), "Nightwave");
    }
    if (route.sourceKind === "clan" && route.sourceId === "data:clan/tenno-lab") {
        return asResult(airSupportReplicationQuote(identity, route, corpus), "Tenno Lab");
    }
    if (route.sourceKind !== "vendor") return null;
    if (route.sourceId === "data:vendor/fortuna/vox-solaris") return asResult(sentientSceneQuote(identity, route, corpus), "Little Duck");
    if (route.sourceId === "data:vendor/duviri/acrithis" && identity.canonicalId === kuvaResource) {
        return asResult(acrithisScuttlerKuvaQuote(identity, route, corpus), "Acrithis");
    }
    if (route.sourceId === "data:vendor/hollvania/amir") {
        const amirOffer = asResult(amirFablesStoreQuote(identity, route, corpus), amirLocation);
        if (amirOffer) return amirOffer;
    }
    if (route.sourceId === "data:vendor/fortuna/ticker") {
        return asResult(snipetronStarDaysQuote(identity, route, corpus), "Ticker");
    }
    if (route.sourceId === "data:vendor/duviri/teshins-cave") {
        const [cost] = route.costs;
        if (route.context.vendorId !== route.sourceId || route.context.locationLabel !== "Teshin's Cave"
            || route.context.availabilityWindow !== "First unlock of the Drifter weapon" || route.repeatability !== "one-time"
            || !routeQuantity(route, 1) || route.costsDisposition !== "known" || route.costs.length !== 1
            || !cost || cost.currencyId !== "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem"
            || !same(route.rewardAlias.value, identity.displayName)
            || route.prerequisites.length !== 1 || route.prerequisites[0]?.kind !== "quest" || route.prerequisites[0].id !== PR.DUVIRI_PARADOX) return null;
        const weapon = identity.displayName.replace(/ Blueprint$/, "");
        const offer = citedLiteralSection(corpus, route, weapon, "Acquisition");
        const access = citedLiteralSection(corpus, route, "Teshin's Cave", "Lead");
        if (!offer || !access?.field.startsWith("It is accessible after completion of [[The Duviri Paradox]] [[quest]].")) return null;
        const quote = wikiQuote(offer.page, offer.section, offer.field);
        if (quotedCaveBlueprintPathos(quote, identity) !== cost.amount) return null;
        return { records: [asEvidence(quote, identity, route, "cave_blueprint_price", "supports_acquisition", "Teshin's Cave")],
            sourceName: "Teshin's Cave" };
    }
    if (route.sourceId === "data:vendor/zariman/cephalon-melica") return asResult(melicaWeaponQuote(identity, route, corpus), "Cephalon Melica");
    const riven = companionRivenQuote(identity, route, corpus);
    return riven && { records: [riven.record], sourceName: riven.sourceName };
}

function tauVendorOffer(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus, patchlogs?: PassBPatchlogSource,
): PassBMaterialEvidence | null {
    const vendor = tauVendorOffers[route.sourceId as keyof typeof tauVendorOffers];
    const [cost] = route.costs;
    if (!vendor || route.sourceKind !== "vendor" || route.costs.length !== 1 || !cost) return null;
    const label = route.rewardAlias.value;
    const exactLabel = same(label, identity.displayName);
    const alias = exactLabel ? undefined : label;
    const relic = /^(Lith|Meso|Neo|Axi) [A-Z][0-9]+ Relic$/i.test(label);
    if (!exactLabel) {
        if (route.sourceId.endsWith("/catulast/offerings")) {
            if (!relic || !identity.gamePath.startsWith("/Lotus/Types/Game/Projections/")
                || !(same(identity.displayName, `${label} (Intact)`) || same(identity.displayName, `${label.slice(0, -" Relic".length)} Intact`))) return null;
        } else if (vendor === "Takkatamma") {
            if (identity.gamePath !== "/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoHelmetBlueprint"
                || !same(identity.displayName, "Brysko Helmet Blueprint") || !same(label, "Brysko Neuroptics Blueprint")) return null;
        } else if (vendor === "Vyathan") {
            // Exact component paths distinguish otherwise generic labels such
            // as Left Gauntlet Blueprint from a gauntlet of another weapon.
            const part = /^\/Lotus\/Types\/Recipes\/Weapons\/WeaponParts\/(SentBryskoShotgun|SentEntBryskoFist|SentEntTonfa)(Barrel|Receiver|Stock|LeftGauntlet|RightGauntlet|Blade|Handle)Blueprint$/.exec(identity.gamePath);
            if (!part) return null;
            const components = {
                SentBryskoShotgun: ["Vondar", "Sent Brysko Shotgun ", /^(?:Barrel|Receiver|Stock)$/],
                SentEntBryskoFist: ["Rain & Shine", "", /^(?:LeftGauntlet|RightGauntlet)$/],
                SentEntTonfa: ["Dabormu", "Sent Ent Tonfa ", /^(?:Blade|Handle)$/],
            } as const;
            const [weapon, catalogPrefix, component] = components[part[1] as keyof typeof components];
            const name = `${part[2]!.replace(/Gauntlet$/, " Gauntlet")} Blueprint`;
            if (!component.test(part[2]!) || !same(label, `${weapon} ${name}`) || !same(identity.displayName, `${catalogPrefix}${name}`)) return null;
        } else return null;
    }

    const aya = route.sourceId.endsWith("/catulast/aya");
    const title = vendor === "Helamek" && cost.currencyId === fornaxStanding ? label : vendor;
    const heading = aya ? "Trade for Aya" : title === vendor ? "Offerings" : "Acquisition";
    const cited = citedWikiSection(corpus, route, title, heading);
    if (!cited || !citesLiteralLines(cited.section, cited.field)) return null;
    const { field } = cited;
    let excerpt = `${cited.page.resolvedTitle}\n${field}`;
    let currency: Quote | null = null;
    if (aya) {
        const row = /^\{\{OfferingsBox\|Aya\.png\|Aya\|(5|10|15) Aya\|Distilled Lashali\|(\d+)\}\}$/m.exec(field);
        if (!row || !same(label, "Aya") || cost.currencyId !== "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon"
            || !routeQuantity(route, Number(row[1])) || cost.amount !== Number(row[2])) return null;
    } else {
        if (!routeQuantity(route, 1)) return null;
        if (vendor === "Helamek" && cost.currencyId === chipsId) {
            const row = /^.+?\.png\|(.+?)<br>(?:'{3})?\{\{Resource\|Chips\|([\d,]+)\}\}\s*(?:'{3})?$/i.exec(field);
            const listing = row?.[1]?.replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1").replaceAll("'''", "");
            if (!listing || !same(listing, label) || integerCell(row![2]!) !== cost.amount) return null;
        } else if (vendor === "Helamek" && cost.currencyId === fornaxStanding) {
            const price = /^\*Can also be purchased from \[\[Helamek\]\] of the \{\{Faction\|Fornax Alliance\}\} in the \[\[Elder Rustgarden\]\] for \{\{Sc\|([\d,]+)\}\}\./i.exec(field)?.[1];
            if (!price || integerCell(price) !== cost.amount) return null;
            currency = patchLine(patchlogs, "Update 45: Tau", /^These Arcanes can be obtained as Bounty rewards on Fornax, and purchased for Fornax Alliance Standing at the \?{4} Vendor in Elder Rustgarden\.$/);
        } else {
            const row = /^\{\{SynOfferBox\|[^|]+\|[^|]+\|([^|]+)\|([\d,]+)\|[^|}]*\}\}$/.exec(field);
            if (!row || !same(row[1]!, label) || integerCell(row[2]!) !== cost.amount) return null;
            if (vendor === "Catulast" && cost.currencyId === cleavingGlaiveStanding) {
                currency = patchLine(patchlogs, "Update 45: Tau", relic
                    ? /^By trading Cleaving Glaive Standing for Relics at Catulast in the World-Seeder Oasis, Perita\.$/
                    : /^These Arcanes can be obtained from mission rewards on Perita, and purchased for Cleaving Glaive Standing at Catulast in the World-Seeder Oasis\.$/);
            } else if ((vendor === "Takkatamma" || vendor === "Vyathan") && cost.currencyId === fornaxStanding) {
                currency = patchLine(patchlogs, "Update 45: Tau", new RegExp(`^${vendor} offers the following in exchange for Fornax Alliance Standing:$`));
            } else return null;
        }
        if (cost.currencyId === fornaxStanding || cost.currencyId === cleavingGlaiveStanding) {
            if (!currency) return null;
            // The Wiki table gives the amount, while DE names its currency.
            // Keep these passages and their pins distinct in the same evidence record.
            excerpt += `\n\n[Currency: ${currency.locator}, ${currency.permanentUrl}, ${currency.revision}]\n${currency.excerpt}`;
        }
    }
    return material(wikiQuote(cited.page, cited.section, excerpt), identity, route, vendor, alias);
}

const songItems = "/Lotus/Types/Items/SongItems/";
const amirTones: Readonly<Record<string, string>> = {
    NightwaveFablesSongByteSizeItem: "A Byte-Sized Adventure",
    NightwaveFablesSongItem: "What Fables Are Made Of",
    NightwaveRunningLateSongItem: "Running Late",
};

/** Reopen the exact article behind a compact route reference, not a same-name
 * clan research table, or a price copied from the route itself. */
export function resolvePassBPinnedPayout(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus,
    currencyName: (currencyId: string | null) => string, patchlogs?: PassBPatchlogSource,
): PassBMaterialEvidence | null {
    if (!sameReward(identity, route) || route.availability !== "available" || route.chance.kind !== "known"
        || route.chance.semantics !== "guaranteed" || route.chance.value !== 1 || route.inputs.length !== 0) return null;
    if (route.sourceId.startsWith("data:vendor/tau/")) return tauVendorOffer(identity, route, corpus, patchlogs);
    if (!routeQuantity(route, 1)) return null;
    const label = route.rewardAlias.value;
    if (route.sourceId === "data:dojo/dry-dock" && route.sourceKind === "clan" && route.context.variant === "Sigma"
        && identity.gamePath.startsWith("/Lotus/Weapons/CrewShip/") && same(label, identity.displayName)) {
        const base = label.replace(/ Mk I{1,3}$/i, "");
        const cited = citedWikiSection(corpus, route, base, "Acquisition");
        if (!cited) return null;
        for (const [excerpt, line, build] of cited.section.wikitext.matchAll(/^([^\r\n]+)\r?\n\{\{BuildRequire\s*\r?\n([\s\S]+?)^\}\}/gm)) {
            const subject = (base === label ? /^The base '''([^']+)''' blueprint is unlocked by default in the \[\[Clan Dojo\]\]'s Dry Dock\.$/
                : /^The '''([^']+)''' is researched in the \[\[Clan Dojo\]\]'s Dry Dock\.$/).exec(line!)?.[1];
            if (!subject || !same(subject, label)) continue;
            // Route evidence compacts long excerpts; the receipt quotes the pinned original.
            if (cited.field !== excerpt && !(cited.field.endsWith("…") && excerpt.startsWith(cited.field.slice(0, -1).trimEnd()))) continue;
            const fields = new Map(Array.from(build!.matchAll(/^\|(\w+)[ \t]*=([^\r\n]*)$/gm),
                ([, key, value]) => [key!, value!.trim()]));
            const credits = Number(fields.get("buildcredits")?.replaceAll(",", ""));
            if (!Number.isSafeInteger(credits) || credits < 0 || (fields.get("buildtime") || "0") !== "0") return null;
            const price = new Map<string, number>();
            if (credits > 0) price.set("credits", credits);
            for (const [key, value] of fields) {
                if (!/^build[1-9]\d*$/.test(key) || !value) continue;
                const qty = Number(fields.get(`${key}amount`)?.replaceAll(",", ""));
                const name = normalize(value);
                if (!Number.isSafeInteger(qty) || qty <= 0 || price.has(name)) return null;
                price.set(name, qty);
            }
            if (price.size !== route.costs.length) return null;
            for (const { currencyId, amount } of route.costs) {
                const currency = normalize(currencyName(currencyId));
                if (price.get(currency) !== amount) return null;
                price.delete(currency);
            }
            return material(wikiQuote(cited.page, cited.section, excerpt), identity, route, "Dry Dock");
        }
        return null;
    }

    if (!identity.gamePath.startsWith(songItems) || route.costs.length !== 1
        || !same(label.replace(/\?$/, ""), identity.displayName.replace(/\?$/, ""))) return null;
    const cost = route.costs[0]!;
    const song = new RegExp(`^\\[\\[(?:[^|\\]]+\\|)?${escapeRegExp(label)}\\]\\]$`, "i");
    const alias = same(label, identity.displayName) ? undefined : label;
    if (route.sourceKind === "vendor") {
        const vendor = route.sourceId === "data:vendor/zariman/cephalon-melica" ? "Cephalon Melica"
            : route.sourceId === "data:vendor/cetus/koumei-shrine" ? "Koumei's Shrine"
              : route.sourceId === "data:vendor/hollvania/amir" ? "Amir" : null;
        if (!vendor) return null;
        const cited = citedLiteralSection(corpus, route, "Somachord/Tones", "Purchased from Vendors");
        if (!cited) return null;
        const cells = cited.field.split(/\s+\|\|\s+/);
        const [seller, tone, payment, unlock] = cells;
        if (vendor === "Amir") {
            const title = amirTones[identity.gamePath.slice(songItems.length)];
            const price = /^\{\{sc\|([1-9][\d,]*)\}\} \(\{\{Faction\|The Hex\}\}\)$/.exec(payment ?? "")?.[1];
            if (!title || identity.canonicalId !== `items:${identity.gamePath}` || !same(title, label) || tone !== `[[${title}]]`
                || seller !== "| [[Amir]], [[Höllvania_Central_Mall#Höllvandeim|Höllvandeim]]"
                || unlock !== "[[Fables & Frontiers]] unlocked" || cells.length !== 4
                || route.context.vendorId !== route.sourceId || route.context.locationLabel !== "Höllvandeim"
                || route.context.stageLabel !== "Fables & Frontiers unlocked"
                || !price || cost.currencyId !== "currency:standing/the-hex" || cost.amount !== integerCell(price)) return null;
            const excerpt = `${cited.field}\n[Rendered offer: ${price} The Hex Standing — ${unlock.replace(/\[\[|\]\]/g, "")}]`;
            return material(wikiQuote(cited.page, cited.section, excerpt), identity, route, vendor);
        }
        const price = /^(\d[\d,]*) \{\{Resource\|([^|}]+)\}\}$/.exec(payment ?? "");
        if (!seller?.startsWith(`| [[${vendor}]]`) || !song.test(tone ?? "") || !price
            || Number(price[1]!.replaceAll(",", "")) !== cost.amount || !same(price[2]!, currencyName(cost.currencyId))) return null;
        return material(wikiQuote(cited.page, cited.section, cited.field), identity, route, vendor, alias);
    }
    if (route.sourceKind === "market" && route.sourceId === "data:market/platinum" && cost.currencyId === "currency:platinum") {
        const title = /^Bundle: (.+)$/.exec(route.context.variant ?? "")?.[1];
        if (!title) return null;
        const cited = citedWikiSection(corpus, route, "Somachord/Tones", "Other");
        if (!cited || !cited.section.wikitext.split("\n").some((line) => line.trim() === cited.field)) return null;
        const [, tone, offer] = cited.field.split(/\s+\|\|\s+/);
        const price = offer?.match(new RegExp(`\\[\\[${escapeRegExp(title)}\\]\\] \\{\\{pc\\|(\\d[\\d,]*)\\}\\}`))?.[1];
        if (!song.test(tone ?? "") || !offer?.startsWith("Purchased from the [[Market]]:")
            || !price || Number(price.replaceAll(",", "")) !== cost.amount) return null;
        // {{pc}} renders a Platinum price. Keep the source row intact and label the rendered cell separately.
        return material(wikiQuote(cited.page, cited.section, `${cited.field}\n[Rendered bundle price: ${price} Platinum]`), identity, route, "Market", alias);
    }
    return null;
}

function uniqueRow(rows: readonly DropRow[], matches: (row: DropRow) => boolean): DropRow | null {
    let found: DropRow | null = null;
    for (const row of rows) {
        if (!matches(row)) continue;
        if (found && (found.locator !== row.locator || quotePassBOfficialRow(found) !== quotePassBOfficialRow(row))) return null;
        found ??= row;
    }
    return found;
}

function routeQuantity(route: AcquisitionRoute, amount: number): boolean {
    const min = route.quantityMin ?? 1;
    return amount === min && (route.quantityMax ?? min) === min;
}

function knownRow(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus, section: string, sourceKind: string,
): DropRow | null {
    const chance = route.chance;
    if (chance.kind !== "known" || chance.semantics !== "table-slot" || !same(route.rewardAlias.value, identity.displayName)) return null;
    return uniqueRow(corpus.findDeDropRowsByItem(identity.displayName), (row) => row.section === section
        && same(row.itemName, identity.displayName) && dataSourceId([sourceKind, row.sourceHeader]) === route.sourceId
        && same(row.rotationOrStage ?? "", route.context.rotation ? `Rotation ${route.context.rotation}` : "")
        && routeQuantity(route, row.quantity) && row.chanceFraction != null && sameChance(row.chanceFraction, chance.value));
}

// Selected cells of the DE article's numbered Alert schedule. The node text is
// the official label; the route's comma-separated location is only a match key.
const dagathNews: PinnedPublisherSource = {
    provider: "de_official", title: "Dagath Alerts 2026", url: "https://www.warframe.com/en/news/dagath-alerts-2026",
    sha256: "c3e4a5ce0554702e5480feb3014f9e11e491e87c0907a9ba7b95fccd316878a1",
    retrievedAtUtc: "2026-12-25T15:58:52.877Z",
};
const dagathSteamNews: PinnedPublisherSource = {
    provider: "de_official", title: "Warframe - Dagath Alerts 2026 (Steam News)",
    url: "https://store.steampowered.com/news/app/230410/view/517483445985739833",
    sha256: "a15c08bf29e87327a208b4dbbdef37fccabfcd83249d6159831f4b638bc9ac94",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
};
const poeRemasterPatch: PinnedPublisherSource = {
    provider: "de_patch_notes", title: "Plains of Eidolon Remaster: Update 24.6.0",
    url: "https://www.warframe.com/en/patch-notes/pc/24-6-0",
    sha256: "0b81d6a83c7fc8c8be703c26872c3d9e588749f1096ec87334e51e804d6d31f9",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
};
const warWithinPatch: PinnedPublisherSource = {
    provider: "de_patch_notes", title: "Update 19: The War Within",
    url: "https://www.warframe.com/en/patch-notes/pc/19-0-0",
    sha256: "8755c4a8f9d82e915816888a7a6ac5e6abb4849a4fb395a488e48a441a138dd7",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
};
export const ST_JUDE_2026_TILTIFY_CLOSURE = {
    title: "Level Up for St. Jude 2026 Marathon",
    section: "Rewards",
    url: "https://tiltify.com/@st-jude/level-up-for-st-jude-2026-marathon",
    revision: "sha256:f130f4e0e68e60f62c00710023d923934df270ecae3df8b418178d676965df53",
    sha256: "f130f4e0e68e60f62c00710023d923934df270ecae3df8b418178d676965df53",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
    locator: "Level Up for St. Jude 2026 Marathon#Rewards",
    excerpt: "Level Up for St. Jude 2026 Marathon\nLevel Up for St. Jude Display, 3x Forma, and Bombyx Syandana. One code per account. Expires 12/31/26. This reward is no longer available.",
} as const;
const dagathAlerts: Readonly<Record<string, [number: number, start: string, dateRange: string, mission: string, node: string, reward: string]>> = {
    DagathBlueprint: [1, "2026-01-14", "January 14 at 2 p.m. ET – February 18 at 2 p.m. ET", "Extermination", "M Prime (Mercury)", "Dagath Blueprint"],
    DagathChassisComponent: [2, "2026-01-21", "January 21 at 2 p.m. ET– February 18 at 2 p.m. ET", "Interception", "Cinxia (Ceres)", "Dagath Chassis"],
    DagathHelmetComponent: [3, "2026-01-28", "January 28 at 2 p.m. ET – February 18 at 2 p.m. ET", "Sabotage", "Stribog (Void)", "Dagath Neuroptics"],
    DagathSystemsComponent: [4, "2026-02-04", "February 4 at 2 p.m. ET – February 18 at 2 p.m. ET", "Survival", "Elara (Jupiter)", "Dagath Systems"],
};
const gargoyleNews: PinnedPublisherSource = {
    provider: "de_official", title: "Operation: Gargoyle’s Cry", url: "https://www.warframe.com/en/news/operation-gargoyles-cry",
    sha256: "cadd9975f4cdba18684a78f712f1f28a872e0c5d14470a9c83a4176f6d732b2e",
    retrievedAtUtc: "2026-12-25T16:01:30.030Z",
};
const gargoylePayouts: Readonly<Record<string, [name: string, section: string, line: string, alias?: string]>> = {
    EntratiEventCurseItemA: ["Curse of Knowing", "How It Works", "The Fragmented Suzerain will drop the Curse of Knowing."],
    EntratiEventCurseItemB: ["Curse of Hearing", "How It Works", "The Fragmented Zelator will drop the Curse of Hearing."],
    EntratiEventCurseItemC: ["Curse of Seeing", "How It Works", "The Fragmented Anchorite will drop the Curse of Seeing"],
    EntratiEventOctopedeItem: ["Grotesque Splinter", "Your Rewards", "With each successful foray against The Fragmented Trio, you’ll also acquire Grotesque Splinters.", "Grotesque Splinters"],
};
const removedTrialsPatch: PinnedPublisherSource = {
    provider: "de_patch_notes", title: "Shrine of the Eidolon: Update 22.14.0",
    url: "https://www.warframe.com/en/patch-notes/pc/22-14-0",
    sha256: "82eacde4b94ed0ec1e2289b4f34e120144b2e90721548e3e33aadcbad3b83ff9",
    retrievedAtUtc: "2026-12-25T22:09:15.541Z",
};
const machetePatch: PinnedPublisherSource = {
    provider: "de_patch_notes", title: "Octavia’s Anthem: Update 20.6.0 + 20.6.0.1",
    url: "https://www.warframe.com/en/patch-notes/pc/20-6-0",
    sha256: "2959c24a9b683e5eb41c262e880f760965938c8810c7c54a51294d8c8117003b",
    retrievedAtUtc: "2026-12-25T16:11:35.002Z",
};
const rathuumNews: PinnedPublisherSource = {
    provider: "de_official", title: "Operation: Rathuum", url: "https://www.warframe.com/en/news/operation-rathuum-0",
    sha256: "fc0ec913e88852fd33fb176730ce97fb78d306589694c59b94ade518a153fa50",
    retrievedAtUtc: "2026-12-25T22:12:03.386Z",
};
const falseProfitNews: PinnedPublisherSource = {
    provider: "de_official", title: "OPERATION FALSE PROFIT",
    url: "https://www.warframe.com/en/news/operation-false-profit-0",
    sha256: "2901bbacc21324f1e64aba21c4741cdaf30c57669d624a700f8da64771f27a02",
    retrievedAtUtc: "2026-12-25T18:14:28.212Z",
};
const falseProfitBlueprintCredits = { Large: 100_000, Medium: 10_000, Small: 1_000 } as const;
const founderNames: Readonly<Record<string, string>> = {
    "/Lotus/Powersuits/Excalibur/ExcaliburPrime": "Excalibur Prime",
    "/Lotus/Weapons/Tenno/Pistol/LatoPrime": "Lato Prime",
    "/Lotus/Weapons/Tenno/Melee/LongSword/SkanaPrime": "Skana Prime",
};
const orphixTitle = "Operation: Orphix Venom";
const orphixTables: Readonly<Record<string, [rotation: string, tier: string, deck: string]>> = {
    "orphix-venom/published-1/C": ["C", "Normal", "A"],
    "orphix-venom/published-2/A": ["A", "Endurance", "C"],
    "orphix-venom/published-3/C": ["C", "Advanced", "B"],
};

function orphixPrize(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua): Quote | null {
    const table = route.context.tableId ? orphixTables[route.context.tableId] : undefined;
    if (!table || route.sourceKind !== "event" || route.context.isEvent !== true
        || route.context.locationLabel !== orphixTitle || route.context.availabilityWindow !== "Historical operation; ended"
        || route.costs.length || route.inputs.length) return null;
    const [rotation, tier, deck] = table;
    if (route.context.rotation !== rotation || (route.context.difficulty && route.context.difficulty !== tier)) return null;
    const row = knownRow(identity, route, corpus, "Keys", "key");
    const official = row && row.sourceHeader === orphixTitle ? dropQuote(row, corpus.getDeManifest()?.dropTables) : null;
    if (!row || !official) return null;
    // DE repeats the same header across the event decks. Its exact cell is
    // the odds authority; the named Lua deck is the independent tier crosswalk.
    const module = corpus.getLuaModule?.("warframe_wiki", "Module:DropTables/data");
    if (!module?.revid || !module.sha256 || !module.permanentUrl || module.resolvedTitle !== "Module:DropTables/data") return null;
    const tableKey = `Orphix Venom ${tier}`;
    const block = new RegExp(`^\\t{2}\\["${tableKey}"\\] = \\{\\r?\\n([\\s\\S]+?)^\\t{2}\\},`, "m").exec(module.content)?.[1];
    const deckLine = `InternalName = "/Lotus/Types/Game/MissionDecks/EventMissionRewards/MechSurvivalRewardsTier${deck}",`;
    if (!block?.includes(deckLine) || !block.includes(`Link = "${orphixTitle}",`) || !block.includes(`Tier = "${tier}",`)) return null;
    const rewards = new RegExp(`^\\t{4}${rotation} = \\{\\r?\\n([\\s\\S]+?)^\\t{4}\\}`, "m").exec(block)?.[1];
    const slot = new RegExp(`^\\t{5}\\{ "${escapeRegExp(row.itemName)}", "Blueprint", (\\d+(?:\\.\\d+)?)(?:, (\\d+))? \\},?`, "m").exec(rewards ?? "");
    if (!slot || row.chancePercent !== Number(slot[1]) || row.quantity !== Number(slot[2] ?? 1)) return null;
    const crosswalk = wikiModuleQuote(module, `${module.resolvedTitle}#["${tableKey}"].Rewards.${rotation}`,
        `["${tableKey}"] = {\n${deckLine}\n${rotation} = {\n${slot[0].trim()}`);
    return withPinnedPassage(official, "Named event deck", crosswalk);
}
const falseProfitNames = { Large: "Passionate", Medium: "Faithful", Small: "Humble" } as const;
const nightwaveCreds: Readonly<Record<string, [page: string, label: string]>> = {
    NoraInfestedCreds: ["Series 2", "Emissary Cred"],
    NoraIntermissionFiveCreds: ["Nora's Mix Volume 1", "Nora's Mix Vol. 1 Cred"],
    NoraIntermissionFourCreds: ["Nora's Choice", "Nora's Choice Cred"],
    NoraIntermissionSixCreds: ["Nora's Mix Volume 2", "Nora's Mix Vol. 2 Cred"],
    NoraSeasonThreeCreds: ["Series 3", "Crystal Cred"],
    NoraWolfCreds: ["Series 1", "Wolf Cred"],
    NoraWolfTwoCreds: ["Intermission I", "Intermission I Cred"],
};
const regiments: Readonly<Record<string, string>> = {
    BronzeSpectreArmy: "Vapor Specter Regiment",
    SilverSpectreArmy: "Phase Specter Regiment",
    GoldSpectreArmy: "Force Specter Regiment",
    PlatinumSpectreArmy: "Cosmic Specter Regiment",
};
const nightwaveEnd = /\bbegan on\b.*\bended on\b/i;
const tennobaum2025: PinnedPublisherSource = {
    provider: "de_official", title: "Tennobaum 2025 Wrap-Up", url: "https://www.warframe.com/en/news/tennobaum-2025-wrap-up",
    sha256: "ac1d2529eb70db9939394e6ed1d04eb6aca4dd256a96f9f177b84150af47b29a",
    retrievedAtUtc: "2026-12-25T23:54:24.499Z",
};
const tennobaum2016: PinnedPublisherSource = {
    provider: "de_official", title: "YOU DID IT! (Tennobaum 2016)", url: "https://www.warframe.com/en/news/tennobaum",
    sha256: "1ffbf270b76b90fde242060d369bdee20278075a121ce7d883cb9e7bdc20ce59",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
};
const tennobaum2017: PinnedPublisherSource = {
    provider: "de_official", title: "Tennobaum is back! (2017)", url: "https://www.warframe.com/en/news/tennobaum-is-back",
    sha256: "eb855490ee31f8bbc6209db9feac4ae325c166edf87ec74e5612207fc4a71c20",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
};
const tennobaum2019: PinnedPublisherSource = {
    provider: "de_official", title: "TENNOBAUM 2019", url: "https://www.warframe.com/en/news/tennobaum-2019-1",
    sha256: "c11a8eb2868f775803d74e480a7f728ecb341d92e4360a1617aa03c674e53582",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
};
const tennobaum2020: PinnedPublisherSource = {
    provider: "de_official", title: "Tennobaum 2020: A Voice In The Night Wrap Up",
    url: "https://www.warframe.com/en/news/tennobaum-2020-a-voice-in-the-night",
    sha256: "eae8bd0db2997897faa574f5a9cc96e2ae927273d8ba383b79f20e649bec8d34",
    retrievedAtUtc: "2026-12-25T00:00:00.000Z",
};
const solsticeHistory: Readonly<Record<string, { title: string; year: number; award: RegExp }>> = {
    SolsticeCenturionCape: { title: "Solstice Centuria Syandana", year: 2019, award: /^Obtained from a \[\[Gift from the Lotus\]\] alert, last seen in December 20, 2019/ },
    SolsticeGrnBannerScarf: { title: "Solstice Vanquished Banner", year: 2016, award: /^Obtained as \[\[Tennobaum#2016\|Tennobaum 2016\]\] Ultimate Goal Reward\./ },
    SolsticeGrnHoodedCape: { title: "Kuva Solstice Cloak", year: 2020, award: /^Obtained as \[\[Tennobaum#2020\|Tennobaum 2020\]\] Ultimate Goal Reward\./ },
    SolsticeU17TnoCapeScarf: { title: "Izvara Solstice Syandana", year: 2017, award: /^Obtained as \[\[Tennobaum#2017\|Tennobaum 2017\]\] Ultimate Goal Reward\./ },
    TnLargeCapeWSolstice: { title: "Broca Solstice Syandana", year: 2025, award: /^BrocaSolsticeSyandana\.png\|\[\[Broca Solstice Syandana\]\]/ },
};

const cetusBaitVendor = "data:vendor/cetus/hai-luk";
const cetusBaitBlueprints: Readonly<Record<string, string>> = {
    GenericFishBait: "Peppered Bait", BothUncommonFishBait: "Twilight Bait", BothRareFishBaitA: "Murkray Bait",
    NightRareFishBaitA: "Norg Bait", NightRareFishBaitB: "Cuthol Bait", NightLegendaryFishBait: "Glappid Bait",
};

function cetusBaitBlueprintHistory(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): PassBHistoricalEvidence | null {
    const key = /^\/Lotus\/Types\/Recipes\/Fishing\/FishBaits\/(\w+)Blueprint$/.exec(identity.gamePath)?.[1];
    const bait = key && cetusBaitBlueprints[key];
    if (!bait || identity.canonicalId !== `items:${identity.gamePath}` || route.sourceKind !== "vendor"
        || route.context.vendorId !== cetusBaitVendor || route.context.availabilityWindow !== "Before Update 24.6"
        || route.inputs.length !== 0 || !routeQuantity(route, 1)) return null;
    const blueprint = `${bait} Blueprint`;
    if (!same(identity.displayName, blueprint) || !same(route.rewardAlias.value, blueprint)) return null;

    const title = "Fishing";
    const vendor = "Fisher Hai-Luk";
    const page = exactWiki(corpus, title);
    const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Bait");
    if (!page || !section) return null;
    const sale = /^Prior to \{\{ver\|24\.6\}\}, Fisher Hai-Luk sold reusable bait blueprints, which have since been changed to pre-crafted baits\./m.exec(section.wikitext)?.[0];
    const row = new RegExp(`^(\\| ${escapeRegExp(bait)})\\r?\\n(\\| [^\\r\\n]+)$`, "m").exec(section.wikitext);
    const ingredients = /^\{\{cc\|[\d,]+\}\}<br \/>(\{\{Resource\|.+)$/.exec(row?.[2]?.split(" || ")[2] ?? "")?.[1];
    if (!sale || !row || !ingredients) return null;
    // The crafting column identifies the reusable blueprint. Neither the
    // current bait's Standing nor the legacy recipe's Credits was its sale price.
    const award = wikiQuote(page, section, `[Blueprint identified by the crafting row: ${blueprint}]\n${sale}\n${row[1]}\n${ingredients}`);
    const replaced = wikiLine(page, "Patch History", /^\*Replaced Bait Blueprints with Baits in Fisher Hai-Luk’s Offerings\./);
    const proof = history(identity, route, title, award, replaced, vendor);
    if (proof?.retirement) proof.retirementAnchor = "Update 24.6";
    return proof;
}

const eidolonBoosterBlueprints: Readonly<Record<string, [title: string, offer: RegExp]>> = {
    AnglerVisionBlueprint: ["Luminous Dye", /^\*Prior to \{\{ver\|24\.6\}\}, the Luminous Dye can be crafted using a reusable blueprint bought from Fisher Hai-Luk /],
    SoftTouchBlueprint: ["Pharoma", /^Prior to \{\{ver\|24\.6\}\}, Pharoma was purchasable as a reusable blueprint /],
};

const tethraCipherPath = "/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval";
const tethraCipher = "Tethra Shield Cipher";
const tethraOperation = "Tethra's Doom";

function tethraCipherQuotes(corpus: Pick<Corpus, "getPageObservation">) {
    const key = wikiLine(exactWiki(corpus, tethraCipher), "Lead", /^'''Tetra Shield Cipher''' is a key introduced during \[\[Tethra's Doom\]\] that grants players access to harder \[\[Hijack\]\] missions on \[\[Grineer Shipyard\]\]s\.$/);
    const ingredients = wikiLine(exactWiki(corpus, "Tethra Data Fragments"), "Lead", /^'''Tethra Data Fragment''' was a special resource introduced in the event \[\[Tethra's Doom\]\]\. It is used for crafting the \[\[Tethra Cipher\]\] and \[\[Tethra Shield Cipher\]\]\.$/);
    const equipment = exactWiki(corpus, "Equipment");
    const section = equipment?.fullAcquisitionSections.find(({ heading }) => heading === "Event Gear");
    const retired = section?.wikitext.match(/^\|\[\[File:Ciperkey\.png\|100px\]\]<br \/>\[\[Tethra Cipher\]\]\/\[\[Tethra Shield Cipher\]\]\r?\n\|Used to \[\[Hijack\]\] the Fomorian Core in the \[\[Tethra's Doom\|Tethra's Doom event\]\]\.\r?\n\|Retired$/m)?.[0];
    const window = wikiLine(exactWiki(corpus, tethraOperation), "Lead", /^'''Tethra's Doom''' is an event released with \{\{ver\|12\.4\}\}\..* The event began on Wednesday, March 5, 2014, and ended at 12 PM EDT on Wednesday, March 12, 2014\.$/);
    return key && ingredients && equipment && section && retired && window ? {
        award: withPinnedPassage(key, "Craftable event key", ingredients),
        retirement: wikiQuote(equipment, section, retired), window,
    } : null;
}

const cephalitePath = "/Lotus/Types/PickUps/Nightwave/CephalonFissureTimePointItem";
const glassmakerSeason = "Nightwave/Series 3";

function cephaliteResonanceQuotes(identity: PassBEvidenceIdentity, corpus: Pick<Corpus, "getPageObservation">) {
    if (identity.gamePath !== cephalitePath || identity.canonicalId !== `items:${cephalitePath}`
        || !same(identity.displayName, "Cephalite Resonance")) return null;
    const page = exactWiki(corpus, glassmakerSeason);
    const award = wikiLine(page, "Mechanics", /Each glassed enemy killed gave .* and had a chance to drop 1 \[\[Cephalite Resonance\]\]/);
    const closure = wikiLine(page, "Lead", /Nightwave Series 3: Glassmaker began on May 12, 2020 at 2 p\.m ET and ended on January 24, 2021 at 8 p\.m ET\.$/);
    return award && closure ? { award, closure } : null;
}

/** Establish a retired release without relying on a modern route or sibling award. */
export function resolvePassBRetiredReleaseEvidence(identity: PassBEvidenceIdentity, corpus: Pick<Corpus, "getPageObservation">):
    (Extract<PassBReleaseMatch, { kind: "released" }> & { retirement: {
        distributionAnchor: string; retiredUpdate: string; retiredDate?: string; methodSummary?: string;
    } }) | null {
    if (identity.gamePath === cephalitePath) {
        const quotes = cephaliteResonanceQuotes(identity, corpus);
        if (!quotes) return null;
        const { award, closure } = quotes;
        const quote = withPinnedPassage(award, "Nightwave Series 3 dates", closure);
        return {
            kind: "released", source: glassmakerSeason,
            record: { ...quote, evidenceId: `check:warframe_wiki:cephalite_resonance:${identity.canonicalId}`, evidenceRole: "historical_only",
                exactEntityMatched: true, matchedEntityName: identity.displayName, queryTerms: [identity.displayName, glassmakerSeason], limitations: [] },
            retirement: { distributionAnchor: "Nightwave Series 3: Glassmaker", retiredUpdate: "Nightwave Series 3: Glassmaker",
                retiredDate: "2021-01-24", methodSummary: "Chance to drop from glassed enemies during Nightwave Series 3: Glassmaker." },
        };
    }
    if (identity.gamePath === tethraCipherPath && identity.canonicalId === `items:${tethraCipherPath}` && same(identity.displayName, tethraCipher)) {
        const quotes = tethraCipherQuotes(corpus);
        if (!quotes) return null;
        const quote = withPinnedPassage(withPinnedPassage(quotes.award, "Operation dates", quotes.window), "Retired event gear", quotes.retirement);
        return {
            kind: "released", source: tethraOperation,
            record: { ...quote, evidenceId: `check:warframe_wiki:tethra_shield_cipher:${identity.canonicalId}`, evidenceRole: "historical_only",
                exactEntityMatched: true, matchedEntityName: identity.displayName, queryTerms: [identity.displayName, tethraOperation], limitations: [] },
            retirement: { distributionAnchor: tethraOperation, retiredUpdate: tethraOperation, retiredDate: "2014-03-12",
                methodSummary: "Crafted from Tethra Data Fragments to access the harder Hijack stage of Tethra's Doom." },
        };
    }
    const stalkerBallPath = "/Lotus/Types/Recipes/Components/StalkerBallBlueprint";
    if (identity.gamePath === stalkerBallPath && identity.canonicalId === `items:${stalkerBallPath}` && same(identity.displayName, "Stalker Specter Blueprint")) {
        const nwTitle = "Nightwave/Nora's Mix Volume 7";
        const opTitle = "Operation: Belly of the Beast";
        const nwPage = exactWiki(corpus, nwTitle);
        const opPage = exactWiki(corpus, opTitle);
        const nwAward = wikiLine(nwPage, "Ranking Rewards", /^\*''Rank 6 - \{\{sc\|60,000\}\}: Stalker \[\[Specter\]\] Blueprint''$/);
        const nwClosure = wikiLine(nwPage, "Lead", /Nora's Mix Volume 7 began on September 3rd, 2024 and ended on February 6th, 2025\.$/);
        const opOffer = wikiLine(opPage, "Commit Volatile Motes", /^\{\{OfferingsBox\|Stalker_Thumb\.png\|Specter\|Stalker Specter Blueprint\|Volatile Motes\|40\}\}$/);
        const opClosure = wikiLine(opPage, "Event Appearances", /^\|March 3, 2025 02:00PM ET \(all platforms\)$/);
        if (!nwAward || !nwClosure || !opOffer || !opClosure) return null;
        const quote = withPinnedPassage(
            withPinnedPassage(withPinnedPassage(nwAward, "Nightwave season dates", nwClosure), "Operation rerun offering", opOffer),
            "Operation rerun end date",
            opClosure,
        );
        return {
            kind: "released", source: `${nwTitle} / ${opTitle}`,
            record: { ...quote, evidenceId: `check:warframe_wiki:stalker_specter_bp:${identity.canonicalId}`, evidenceRole: "historical_only",
                exactEntityMatched: true, matchedEntityName: identity.displayName, queryTerms: [identity.displayName, nwTitle, opTitle], limitations: [] },
            retirement: {
                distributionAnchor: "Nora's Mix Volume 7",
                retiredUpdate: opTitle,
                retiredDate: "2025-03-03",
                methodSummary: "Awarded at Rank 6 in Nightwave: Nora's Mix Volume 7 and sold for 40 Volatile Motes during Operation: Belly of the Beast; those distributions ended.",
            },
        };
    }
    const gamePath = "/Lotus/Types/Recipes/Weapons/GrineerHandcannonBlueprint";
    if (identity.gamePath !== gamePath || identity.canonicalId !== `items:${gamePath}` || !same(identity.displayName, "Brakk Blueprint")) return null;
    const title = "The Gradivus Dilemma";
    // Read only Wiki pages for this release; no current drop row can identify
    // the event blueprint, whose ingredients differ from the modern recipe.
    const page = exactWiki(corpus, title);
    const requirements = wikiLine(page, "Tier 3", /^\*Complete at least 100 missions total\.$/);
    const payout = page?.fullAcquisitionSections.find(s => s.heading === "Tier 3");
    const reward = /^\*IF Grineer win\n\*\*\{\{Weapon\|Brakk\}\} - supercharged and weapon slot \(If you did most missions for Grineer\)\n\*\*\{\{Weapon\|Brakk\}\} Blueprint \(If you did most missions for Corpus\)$/m.exec(payout?.wikitext ?? "")?.[0];
    const closed = wikiLine(page, "Lead", /^\{\{archived\}\}\{\{EventConclude\}\}$/);
    const window = wikiLine(page, "Lead", /^'''The Gradivus Dilemma''' was an \[\[Event\]\] that was held from .* through Wednesday, October 30 2013 @ 4:00 P\.M\. GMT\./);
    const grant = wikiLine(exactWiki(corpus, "Brakk"), "Trivia", /^\*If the player chose to support \[\[Alad V\]\] in The Gradivus Dilemma, the Lotus gifted them a Brakk blueprint instead\. The blueprint uses entirely different resources to build the weapon, which is the following:$/);
    if (!page || !payout || !requirements || !reward || !closed || !window || !grant) return null;
    const quote = withPinnedPassage(wikiQuote(page, payout, `${requirements.excerpt}\n${reward}\n\n[${closed.locator}]\n${closed.excerpt}\n${window.excerpt}`),
        "Distributed event blueprint", grant);
    return {
        kind: "released", source: title,
        record: { ...quote, evidenceId: `check:warframe_wiki:gradivus_release:${identity.canonicalId}`, evidenceRole: "historical_only",
            exactEntityMatched: true, matchedEntityName: identity.displayName, queryTerms: [identity.displayName, title], limitations: [] },
        retirement: { distributionAnchor: title, retiredUpdate: title },
    };
}

function datedOperationHistory(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus, title: string, award: Quote, window: Quote,
    retirementDate: string, sourceName = title,
): PassBHistoricalEvidence | null {
    const prior = history(identity, route, title, withPinnedPassage(award, "Original operation window", { ...window, excerpt: `${title}\n${window.excerpt}` }), null, sourceName);
    const proof = closePublishedSource(identity, route, prior, completedWikiEvent(corpus, title, window));
    return proof && { ...proof, distributionAnchor: title, ...(proof.retirement ? { retirementAnchor: title, retirementDate } : {}) };
}

const taubound = "Epoch Operation: Taubound";
const moonfleshPath = "/Lotus/Types/Gameplay/Events/RoadToTauEvent/RoadToTauEventResource";
const haalvuPath = "/Lotus/Weapons/Sentients/SentOctaMiniGun/SentOctaMiniGun";

function tauboundHistory(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): PassBHistoricalEvidence | null {
    if (route.context.isEvent !== true || route.inputs.length || identity.canonicalId !== `items:${identity.gamePath}`
        || !same(identity.displayName, route.rewardAlias.value)) return null;
    const event = citedLiteralSection(corpus, route, taubound, "Lead");
    if (!event?.field.startsWith("The event lasted from October 15, 2026 @ 11:00AM ET to November 17, 2026 @ 11:00AM ET on all platforms, and, as with most Operations, '''will not return'''.")) return null;
    const window = wikiQuote(event.page, event.section, event.field);
    if (route.sourceId === "data:vendor/tau/praghasa") {
        const [cost] = route.costs;
        if (identity.gamePath !== haalvuPath || !same(identity.displayName, "Haalvu") || route.sourceKind !== "vendor"
            || route.context.vendorId !== route.sourceId || route.context.stageLabel !== "Purchase during Taubound"
            || route.context.locationLabel !== `Praghasa, ${taubound}` || !routeQuantity(route, 1) || !guaranteed(route.chance)
            || route.costs.length !== 1 || cost?.currencyId !== `items:${moonfleshPath}`) return null;
        const offer = citedLiteralSection(corpus, route, "Haalvu", "History");
        const price = /^\*Haalvu could previously be purchased during \[\[Epoch Operation: Taubound\]\] from \[\[Praghasa\]\] for (\d+) \{\{Resource\|Moonflesh\}\}\.$/.exec(offer?.field ?? "")?.[1];
        const link = wikiLine(event.page, "Lead", /^'''Epoch Operation: Taubound''', .* Mothership, \[\[Praghasa\]\]\.$/);
        if (!offer || !price || Number(price) !== cost.amount || !link) return null;
        return datedOperationHistory(identity, route, corpus, taubound, wikiQuote(offer.page, offer.section, offer.field),
            { ...window, excerpt: `${link.excerpt}\n${window.excerpt}` }, "2026-11-17", "Praghasa");
    }
    const difficulty = route.context.difficulty;
    if (identity.gamePath !== moonfleshPath || !same(identity.displayName, "Moonflesh") || route.sourceKind !== "event"
        || route.context.locationLabel !== `Eris (${taubound})` || route.context.variant !== difficulty
        || (difficulty !== "Normal" && difficulty !== "Steel Path") || route.costs.length) return null;
    const payout = citedWikiSection(corpus, route, "Moonflesh", "Acquisition");
    const activity = payout && wikiLine(payout.page, "Acquisition", /^While Epoch Operation: Taubound is live, players can collect \{\{Resource\|Moonflesh\}\} to provide fuel for \[\[Praghasa\]\] by doing any of the following:$/);
    if (!payout || !activity) return null;
    const amountIndex = difficulty === "Normal" ? 1 : 2;
    if (route.context.stageLabel === "Complete an Operation Alert on Eris") {
        const row = /^\*\*Each Alert offers '''(\d+)''' \{\{Resource\|Moonflesh\}\} \('''(\d+)''' on \[\[Steel Path\]\]\) as a completion reward\./m.exec(payout.section.wikitext);
        if (row?.[0] !== payout.field || !routeQuantity(route, Number(row[amountIndex])) || !guaranteed(route.chance)) return null;
    } else if (route.context.stageLabel === "Defeat an eligible Infested enemy on Eris") {
        const row = /^\*\*Defeat \[\[Infested\]\] in missions on Eris \(\{\{E\|Maggot\|Maggots\}\} not included\) for a '''([\d.]+)%''' chance for them to drop '''(\d+)''' \{\{Resource\|Moonflesh\}\} \('''(\d+)''' on \[\[Steel Path\]\]\)\.$/m.exec(payout.section.wikitext);
        if (row?.[0] !== payout.field || !routeQuantity(route, Number(row[amountIndex + 1])) || route.chance.kind !== "known"
            || route.chance.semantics !== "independent-roll" || !sameChance(route.chance.value, Number(row[1]) / 100)) return null;
    } else return null;
    const award = wikiQuote(payout.page, payout.section, `${activity.excerpt}\n${payout.field}`);
    return datedOperationHistory(identity, route, corpus, taubound, award, window, "2026-11-17");
}

const wolfHunt2019 = "Wolf Hunt (2019)";
const wolfHuntSection = "tacalert_alert_WolfHunt2019";

function wolfHunt2019History(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): PassBHistoricalEvidence | null {
    const path = "/Lotus/Types/Items/MiscItems/Alertium";
    const { context } = route;
    if (identity.gamePath !== path || identity.canonicalId !== `items:${path}` || !same(identity.displayName, "Nitain Extract")
        || !same(route.rewardAlias.value, "Nitain Extract") || route.sourceKind !== "alert" || context.isEvent !== true
        || context.stageLabel !== "First mission completion inbox" || context.variant !== "Nightwave Rank 5"
        || context.availabilityWindow !== "2019-05-10 – 2019-05-13" || route.repeatability !== "one-time"
        || !route.prerequisites.some(({ id }) => id === "nightwave_rank_5") || !routeQuantity(route, 10)
        || !guaranteed(route.chance) || route.costs.length || route.inputs.length) return null;

    const page = exactWiki(corpus, "Tactical Alert/Archive");
    const lead = page?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
    if (!page || !lead) return null;
    const locator = `${lead.locator}[${wolfHuntSection}]`;
    const pin = describesWikiPin(route, page, locator);
    const block = lead.wikitext.split(`<section begin="${wolfHuntSection}" />`, 2)[1]?.split(`<section end="${wolfHuntSection}" />`, 1)[0];
    if (!pin?.field || !block || !citesLiteralLines({ ...lead, wikitext: block }, pin.field)) return null;
    const title = /^\|alert = Wolf Hunt \(2019\)$/m.exec(block)?.[0];
    const gate = /^\|mechanics = Requires \[\[Nightwave\]\] Rank 5 to participate in this tactical alert\.$/m.exec(block)?.[0];
    const award = /^\|success = '''Completing the first mission:'''\r?\n\{\{quote\|Title=New Day's Sun\r?\n[\s\S]+?\|Nora Night\}\}\r?\n:''Attached: \{\{Resource\|Nitain Extract\}\} \(10x\)''$/m.exec(block)?.[0];
    const start = /^! style="text-align:center;"\|2019-05-10$/m.exec(block)?.[0];
    const end = /^! style="text-align:center;"\|2019-05-13$/m.exec(block)?.[0];
    const heading = lead.wikitext.indexOf(">Start Date</span>");
    if (!title || !gate || !award || !start || !end || heading < 0 || lead.wikitext.indexOf(">End Date</span>", heading) < 0
        || block.indexOf(start) >= block.indexOf(end)) return null;
    const quote = wikiQuote(page, { ...lead, locator }, `${title}\n${gate}\n${award}\n${start}\n${end}`);
    // Render the dated archive cells; these brackets are not a verbatim quotation.
    const closure = { ...quote, excerpt: `${quote.excerpt}\n[Archive start/end cells: the ${wolfHunt2019} alert ended on 2019-05-13.]` };
    const proof = history(identity, route, wolfHunt2019, quote, closure);
    return proof?.retirement ? { ...proof, retirementAnchor: wolfHunt2019, retirementDate: "2019-05-13" } : proof;
}

const pyrusProject = "The Pyrus Project";

function pyrusProjectHistory(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): PassBHistoricalEvidence | null {
    const path = identity.gamePath;
    const modern = route.sourceId === "data:events/pyrus-project";
    const blueprint = path === (modern ? "/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint" : "/Lotus/Types/Items/RelayRebuild/PhaseOneClanItemBlueprint");
    const resource = modern ? "Trembera Essence" : "Pyrus Essence";
    if (!blueprint && path !== `/Lotus/Types/Items/RelayRebuild/${modern ? "PhaseThreeEarthEssence" : "PhaseOneFireElement"}`) return null;
    const title = blueprint ? "Relay Strut Component" : resource;
    const name = blueprint ? `${title} Blueprint` : title;
    if (identity.canonicalId !== `items:${path}` || !same(identity.displayName, name) || !same(route.rewardAlias.value, name)) return null;
    if (modern && (route.sourceKind !== "event" || route.context.isEvent !== true || route.costs.length || route.inputs.length
        || (blueprint ? !guaranteed(route.chance) || !routeQuantity(route, 1) || route.context.stageLabel !== "Receive Cressa Tal's inbox message"
            : route.chance.kind !== "unknown" || route.quantityMin !== null || route.quantityMax !== null
                || route.context.stageLabel !== `Defeat enemies or break containers during ${pyrusProject}`))) return null;

    const page = exactWiki(corpus, title);
    const lead = wikiLine(page, "Lead", /^\{\{Resource\|(?:Relay Strut Component|Pyrus Essence|Trembera Essence)\}\} (?:was|is) a material used for the \[\[The Pyrus Project\|Relay Construction event\]\]/);
    const payout = wikiLine(page, "Acquisition", blueprint ? /^The Blueprint for the \{\{PAGENAME\}\} is attached in a message from Cressa Tal to the player in their inbox and is reusable\.$/
        : modern ? /^Trembera can be gained on either \[\[Earth\]\], \[\[Mercury\]\], \[\[Ceres\]\], or \[\[Saturn\]\] by breaking open containers and killing enemies\.$/
            : /^\{\{Resource\|Pyrus Essence\}\} can be gained on either \[\[Earth\]\]/);
    const event = exactWiki(corpus, pyrusProject);
    const window = wikiLine(event, "Lead", /^'''The Pyrus Project''' is a limited time event introduced with \{\{ver\|23\.6\}\}, active until September 13th, 2018 on PC\./);
    if (!page || !lead || !payout || !event || !window) return null;
    if (modern && (describesWikiPin(route, page, payout.locator)?.field !== payout.excerpt
        || describesWikiPin(route, event, window.locator)?.field !== window.excerpt)) return null;
    const award = blueprint ? `${payout.excerpt}\n[Rendered title: ${name} — The Blueprint for the Relay Strut Component is attached in a message from Cressa Tal.]` : payout.excerpt;
    const prior = history(identity, route, title, { ...payout, excerpt: `${lead.excerpt}\n${award}` }, null, pyrusProject);
    return closePublishedSource(identity, route, prior, completedWikiEvent(corpus, pyrusProject, window));
}

function omniFormaHistory(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): PassBHistoricalEvidence | null {
    const title = "Omni Forma";
    if (identity.canonicalId !== `items:${identity.gamePath}` || !same(identity.displayName, title) || !same(route.rewardAlias.value, title)) return null;
    if (route.sourceId === "data:nightwave/noras-mix-5/rank-26") {
        const season = "Nora's Mix Volume 5";
        const page = exactWiki(corpus, `Nightwave/${season}`);
        if (route.context.rotation !== "Rank 26") return null;
        return history(identity, route, season,
            wikiLine(page, "Ranking Rewards", /^\*''Rank 26 - \{\{sc\|260,000\}\}: \{\{Resource\|Aura Forma\}\}''$/),
            wikiLine(page, "Lead", nightwaveEnd), season, "Aura Forma");
    }
    if (!guaranteed(route.chance) || !routeQuantity(route, 1) || route.costs.length || route.inputs.length) return null;
    const page = exactWiki(corpus, title);
    if (route.sourceId === "data:activity/1999-calendar" && route.id === "route:omni-forma/calendar-built-retired"
        && route.sourceKind === "other" && route.context.variant === "Superseded built prize"
        && route.context.availabilityWindow === "Before Hotfix 38.5.2") {
        const source = "1999 Calendar";
        const award = wikiLine(page, "Expired", /^\*Built \[\[Omni Forma\]\] as potential reward from \[\[1999 Calendar\]\]\. \(See Patch History Update 38\.5\)$/);
        const patch = page?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
        const change = /^(\{\{ver\|38\.5\}\}\r?\n)(?:(?!\{\{ver\|)[^\r\n]*\r?\n)*(\*\*With Aura Forma being reworked to become Omni Forma, a significantly more useful item than its predecessor, we have rebalanced the 1999 Calendar reward pool as follows:\r?\n\*\*\*Changed reward to Omni Forma Blueprint\.)$/m.exec(patch?.wikitext ?? "");
        const prior = history(identity, route, title, award, null, source);
        // The old built prize closed at 38.5, not at 38.5.2 (which separately
        // restored the built form to named tiers). Render the change, not a new quote.
        const closure = page && patch && change ? wikiQuote(page, patch, `${change[1]}${change[2]}\n[Original built 1999 Calendar prize replaced by the blueprint in Update 38.5.]`) : null;
        const proof = closePublishedSource(identity, route, prior, closure);
        return proof?.retirement ? { ...proof, retirementAnchor: "Update 38.5" } : proof;
    }
    if (route.sourceId === "data:nightwave/intermission-i/rank-14" && route.id === "route:omni-forma/intermission-retired"
        && route.sourceKind === "nightwave" && route.context.rotation === "Rank 14") {
        const source = "Intermission I";
        const season = exactWiki(corpus, `Nightwave/${source}`);
        const award = wikiLine(page, "Expired", /^\*\*\[\[Nightwave\/Intermission\|Intermission I\]\] as the Rank 14 reward$/);
        const rank = wikiLine(season, "Ranking Rewards", /^\*''Rank 14 - \{\{sc\|140,000\}\}: \{\{Resource\|Aura Forma\}\}''$/);
        const window = wikiLine(season, "Lead", /^Intermission began on June 12th, 2019 and lasted\s+until July 5th, 2019\.$/);
        const prior = history(identity, route, title, award && rank && withPinnedPassage(award, "Original Nightwave rank reward", rank), null, source);
        const closure = window && { ...window, excerpt: `${window.excerpt}\n[${source} ended on 2019-07-05.]` };
        const proof = closePublishedSource(identity, route, prior, closure);
        return proof?.retirement ? { ...proof, retirementAnchor: source, retirementDate: "2019-07-05" } : proof;
    }
    if (route.sourceId === "data:operation/hostile-mergers/mission-3" && route.id === "route:omni-forma/hostile-mergers-retired"
        && route.sourceKind === "event" && route.context.isEvent === true && route.context.variant === "Mission 3") {
        const source = "Operation: Hostile Mergers";
        const event = exactWiki(corpus, source);
        const award = wikiLine(page, "Expired", /^\*Obtained from \[\[Operation: Hostile Mergers\]\] Mission 3$/);
        const rewards = event?.fullAcquisitionSections.find(({ heading }) => heading === "Event Rewards");
        const slot = /^\|Mission 3\r?\n\|25-35\r?\n\|\[\[Aura Forma\]\]$/m.exec(rewards?.wikitext ?? "")?.[0];
        const window = wikiLine(event, "Lead", /^'''Operation: Hostile Mergers'''.* ran until June 3, 2019\..* ran until June 24, 2019\.$/);
        const prior = history(identity, route, title, award && event && rewards && slot
            ? withPinnedPassage(award, "Original Mission 3 reward", wikiQuote(event, rewards, slot)) : null, null, source);
        return closePublishedSource(identity, route, prior, window && completedWikiEvent(corpus, source, window));
    }
    return null;
}

/** Resolve only the historical window named by the route; current access to
 * the item, same-named recipes, and the existence of a drop row are not proof
 * of an ended window. A prior-only result remains an open retirement check. */
export function resolvePassBHistoricalEvidence(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: CorpusWithLua, patchlogs?: PassBPatchlogSource,
): PassBHistoricalEvidence | null {
    if (!sameReward(identity, route) || route.availability !== "retired") return null;
    const { gamePath, displayName } = identity;
    const sourceId = route.sourceId;
    const leaf = gamePath.slice(gamePath.lastIndexOf("/") + 1);
    const read = (title: string, heading: string, pattern: RegExp, provider?: WikiProviderId) =>
        wikiLine(exactWiki(corpus, title, provider), heading, pattern, provider);
    const operation = operationCompletions[sourceId];
    if (operation?.retirementDate) {
        const quotes = operationCompletionQuotes(identity, route, corpus, operation);
        return quotes && datedOperationHistory(identity, route, corpus, operation.title, quotes.award, quotes.window, operation.retirementDate);
    }
    if (sourceId === "data:events/taubound" || sourceId === "data:vendor/tau/praghasa") return tauboundHistory(identity, route, corpus);
    if (sourceId === cetusBaitVendor) return cetusBaitBlueprintHistory(identity, route, corpus);
    if (sourceId === "data:alert/wolf-hunt-2019-1") return wolfHunt2019History(identity, route, corpus);
    if (sourceId === "data:events/pyrus-project") return pyrusProjectHistory(identity, route, corpus);

    if (sourceId === "data:transient/dagath-alerts-2026" && gamePath === `/Lotus/Types/Recipes/WarframeRecipes/${leaf}`
        && identity.canonicalId === `items:${gamePath}`) {
        const alert = dagathAlerts[leaf];
        if (!alert) return null;
        const [number, start, dates, mission, node, reward] = alert;
        if (!same(displayName, reward) || !same(route.rewardAlias.value, reward)
            || route.sourceKind !== "mission" || !route.id.startsWith("route:dagath-alert-2026/")
            || route.context.variant !== dagathNews.title || route.context.isEvent !== true
            || route.context.locationLabel !== node.replace(/ \(([^)]+)\)$/, ", $1")
            || route.context.availabilityWindow !== `${start} to 2026-02-18`
            || route.chance.kind !== "known" || route.chance.semantics !== "guaranteed" || route.chance.value !== 1
            || !routeQuantity(route, 1) || route.costs.length !== 0 || route.inputs.length !== 0) return null;
        const award = publisherQuote(dagathNews, `Alert #${number}`, `${dates}\nMission: ${mission}\nNode: ${node}\nRewards: ${reward} + 10,000 Credits`);
        const prior = history(identity, route, dagathNews.title, award, null, node);
        const closure = publisherQuote(dagathSteamNews, "Past Event",
            "Past Event: Dagath Alerts 2026 — Started Wed, January 14, 2026 11:00 AM PST. Ended Wed, February 18, 2026 11:00 AM PST.");
        const schedule = publisherQuote(dagathNews, `Alert #${number} Window`,
            `To that end, we're running a series of Alerts until February 18 that you can complete to earn the faceless Dagath for your Arsenal.\nNode: ${node}`);
        const proof = closePublishedSource(identity, route, prior, closure, schedule);
        if (proof?.retirement) {
            proof.retirementAnchor = dagathNews.title;
            proof.retirementDate = "2026-02-18";
        }
        return proof;
    }

    if (sourceId === "data:unobtainable/founders" && founderNames[gamePath] === displayName) {
        const title = "Founders";
        return history(identity, route, title,
            read(title, "Founders Program", new RegExp(`^! scope="row".*\\{\\{(?:WF|Weapon)\\|${escapeRegExp(displayName)}\\}\\}`)),
            read(title, "Lead", /^\| type\s*= The Founders program has ended on November 1st 2013\./));
    }

    if (sourceId === "data:market/prime-access" && route.id.startsWith("route:prime-syandana/")) {
        const offer = route.context.variant?.match(/^(.+ Prime Access) · Accessories$/)?.[1];
        if (!offer) return null;
        const payout = read(displayName, "Acquisition", new RegExp(`^Acquired by purchasing the \\[\\[Prime Access#[^|\\]]+\\|${escapeRegExp(offer)}\\]\\]`));
        return history(identity, route, displayName, payout, null, offer);
    }

    const solstice = gamePath === `/Lotus/Upgrades/Skins/Scarves/${leaf}` && identity.canonicalId === `items:${gamePath}`
        ? solsticeHistory[leaf] : undefined;
    if (solstice && route.id.startsWith("route:solstice-reward/") && same(solstice.title, displayName)) {
        const gift = solstice.year === 2019;
        const broca = solstice.year === 2025;
        const window = gift ? "Holiday Gift from the Lotus alert, December 20, 2019"
            : broca ? "Tennobaum 2025 inbox, claim deadline February 6, 2026" : `Tennobaum ${solstice.year} community goal`;
        if (sourceId !== (gift ? "data:event/gift-from-the-lotus" : "data:event/tennobaum") || route.sourceKind !== "event"
            || route.context.isEvent !== true || route.context.availabilityWindow !== window || !same(route.rewardAlias.value, solstice.title)) return null;
        const title = broca ? "Tennobaum" : solstice.title;
        const sourceName = gift ? "Gift from the Lotus" : `Tennobaum ${solstice.year}`;
        const award = read(title, broca ? "2025" : "Acquisition", solstice.award);
        if (!award) return null;
        const prior = broca
            ? history(identity, route, title, withPinnedPassage(
                publisherQuote(tennobaum2025, "Tennobaum 2025 Rewards",
                    "Tennobaum 2025 Rewards\nTennobaum Rewards will be available to claim from your Inbox from now until February 6. Check out the full list of unlocked rewards below!\nBroca Solstice Syandana"),
                "2025 award list", award), null, sourceName)
            : history(identity, route, title, award, null, sourceName);
        const solsticeClosures: Readonly<Record<number, { quote: Quote; link?: Quote | null; anchor: string; date: string }>> = {
            2016: {
                quote: publisherQuote(tennobaum2016, "Tennobaum Gifting Extravaganza Complete",
                    "You reached the Ultimate Goal of the Tennobaum Gifting Extravaganza! You’ve rightfully earned the coveted final tier Reward -- the all new Solstice Vanquished Banner, Scindo Solstice Skin and Burston Solstice Skin! Log in before January 31 at 2 p.m. ET to claim them.\n[Tennobaum 2016 claim window ended 2017-01-31]"),
                anchor: "Tennobaum 2016", date: "2017-01-31",
            },
            2017: {
                quote: publisherQuote(tennobaum2017, "Tennobaum 2017 Schedule",
                    "As you give and receive more and more gifts, you’ll also unlock community-wide rewards and enjoy a new, exciting deal every day from Monday, December 11 to Friday, December 22!\n[Tennobaum 2017 window ended 2017-12-22]"),
                anchor: "Tennobaum 2017", date: "2017-12-22",
            },
            2019: {
                quote: publisherQuote(tennobaum2019, "HOW IT WORKS",
                    "For every gift given from now until December 31, Darvo will make sure that local food banks will get $0.25 donation (up to a maximum of $50,000!)\n[Tennobaum 2019 Gift from the Lotus alert window ended 2019-12-31]"),
                link: read("Tennobaum", "2019", /^All previous event-locked solstice items were made available through \[\[Gift from the Lotus\]\] Alerts/),
                anchor: "Tennobaum 2019", date: "2019-12-31",
            },
            2020: {
                quote: publisherQuote(tennobaum2020, "Wrap Up",
                    "Tennobaum 2020: A Voice In The Night Wrap Up\nThis year, the Warframe community donated a total of 136,813 gifts in the spirit of Tennobaum, earning Boosters, Winter Solstice Skins, and holiday-themed Entrati Glyphs!\n[Tennobaum 2020 event ended 2020-12-22]"),
                anchor: "Tennobaum 2020", date: "2020-12-22",
            },
            2025: {
                quote: publisherQuote(tennobaum2025, "Tennobaum 2025 Rewards",
                    "Tennobaum may be over for now, but you can still keep the holiday spirit alive by continuing to send Gifts to other Tenno!\nTennobaum Rewards will be available to claim from your Inbox from now until February 6.\n[Tennobaum 2025 inbox claim window ended 2026-02-06]"),
                anchor: "Tennobaum 2025", date: "2026-02-06",
            },
        };
        const end = solsticeClosures[solstice.year];
        const proof = end ? closePublishedSource(identity, route, prior, end.quote, end.link) : prior;
        if (proof?.retirement && end) {
            proof.retirementAnchor = end.anchor;
            proof.retirementDate = end.date;
        }
        return proof;
    }

    if (sourceId === "data:event/level-up-for-st-jude-2026" && gamePath === "/Lotus/Upgrades/Skins/Scarves/TennoAngleCapeScarf") {
        const title = "Bombyx Syandana";
        const prior = history(identity, route, title, read(title, "Acquisition", /^Available for a limited time as part of the \[https:\/\/level-up\.experience\.stjude\.org\/ Level Up for St\. Jude 2026\]/),
            null, "Level Up for St. Jude 2026");
        const closure = publisherQuote({ provider: "corroborating", ...ST_JUDE_2026_TILTIFY_CLOSURE },
            ST_JUDE_2026_TILTIFY_CLOSURE.section, ST_JUDE_2026_TILTIFY_CLOSURE.excerpt);
        const proof = closePublishedSource(identity, route, prior, closure);
        if (proof?.retirement) {
            proof.retirementAnchor = "Level Up for St. Jude 2026";
            proof.retirementDate = "2026-09-30";
        }
        return proof;
    }

    if (sourceId === "data:key/operation-orphix-venom" && /^\/Lotus\/Types\/Recipes\/WarframeRecipes\/Lavos(?:Chassis|Helmet|Systems)?Blueprint$/.test(gamePath)) {
        const part = leaf.match(/^Lavos(Chassis|Helmet|Systems)?Blueprint$/)?.[1];
        const name = part ? `Lavos ${part === "Helmet" ? "Neuroptics" : part} Blueprint` : "Lavos Blueprint";
        if (identity.canonicalId !== `items:${gamePath}` || !same(displayName, name)) return null;
        const award = orphixPrize(identity, route, corpus);
        if (!award) return null;
        // The PC dates agree with DE. The Wiki and DE differ on the console end;
        // do not use this passage to certify a universal retirement date.
        const pcDates = "The event lasted from December 18, 2020 2:50 PM ET to January 18, 2021 2:00 PM ET on PC";
        const window = read(orphixTitle, "Lead", new RegExp(`^${escapeRegExp(pcDates)}\\b`));
        const prior = history(identity, route, orphixTitle,
            window ? withPinnedPassage(award, "PC event dates", { ...window, excerpt: pcDates }) : award, null);
        // The archived note calls the whole operation discontinued. Cite that
        // clause, not the different item that Father sold during the event.
        const discontinued = "the discontinued [[Operation: Orphix Venom]]";
        const closure = read("Necramech Deflection", "Trivia",
            new RegExp(`^\\*Necramech Deflection was available from \\[\\[Father\\]\\] during ${escapeRegExp(discontinued)} `), "fandom_wiki");
        const proof = closePublishedSource(identity, route, prior, closure && { ...closure, excerpt: discontinued });
        if (proof?.retirement) proof.retirementAnchor = orphixTitle;
        return proof;
    }

    if (sourceId === "data:key/vay-hek-frequency-triangulator" || sourceId === "data:key/orokin-derelict-assassinate") {
        const vayHek = sourceId.endsWith("/vay-hek-frequency-triangulator");
        if (!(vayHek ? /^Hydroid(?:Chassis|Helmet|Systems)Blueprint$/ : /^Necro(?:Chassis|Helmet|Systems)Blueprint$/).test(leaf)
            || !gamePath.startsWith("/Lotus/Types/Recipes/WarframeRecipes/")) return null;
        const row = knownRow(identity, route, corpus, "Keys", "key");
        if (!row) return null;
        const prior = history(identity, route, row.sourceHeader, dropQuote(row, corpus.getDeManifest()?.dropTables), null);
        if (vayHek) {
            if (row.sourceHeader !== "Vay Hek Frequency Triangulator") return prior;
            const archived = read(row.sourceHeader, "Lead", /^\{\{Archived\|'''\[\[Councilor Vay Hek\]\]'s node was changed to use a \[\[Mastery Rank\]\] lock in \{\{ver\|15\.13\}\}/);
            return closePublishedSource(identity, route, prior, archived && { ...archived, excerpt: `${row.sourceHeader}\n${archived.excerpt}` });
        }
        if (row.sourceHeader !== "Orokin Derelict Assassinate") return prior;
        const title = "Orokin Derelict (Planet)";
        const removal = read(title, "Lead", /\{\{ver\|28\.3\}\} retired the Derelict Keys, refunded the cost and resources for the key blueprints and crafted keys/);
        const node = read(title, "Missions", /\|Orokin Derelict Assassinate$/);
        return closePublishedSource(identity, route, prior, removal, node);
    }

    if (sourceId === "data:resourcebyavatar/j3-jordas-golem" && gamePath === "/Lotus/Types/Items/MiscItems/OrokinCell") {
        const row = findPassBConditionalDropRow(identity, route, corpus.findDeDropRowsByItem(displayName));
        if (!row || row.sourceHeader !== "J3 Jordas Golem") return null;
        const prior = history(identity, route, row.sourceHeader, dropQuote(row, corpus.getDeManifest()?.dropTables), null);
        const trial = read("The Jordas Verdict", "Stage 3: Golem Assassination Redux", /The Golem itself, now named the '''J3 Jordas Golem'''/);
        const closure = publisherQuote(removedTrialsPatch, "Changes", "Removed The Law of Retribution/Nightmare, and The Jordas Verdict Trials.");
        return trial ? closePublishedSource(identity, route, prior, closure, trial) : prior;
    }

    if (sourceId === "data:nightwave/rank-reward") {
        if (gamePath === "/Lotus/Upgrades/Skins/Scarves/DOTD2025MonarchSyandana" && route.context.stageLabel === "Rank 30") {
            const title = "Nightwave/Nora's Mix: Dreams of the Dead";
            const payout = read(title, "Ranking Rewards", /^\*''Rank 30 - \{\{sc\|300,000\}\}: Monarcierro Day of the Dead \[\[Syandana\]\]''$/);
            return history(identity, route, title, payout && { ...payout, excerpt: payout.excerpt.replace("[[Syandana]]", "Syandana") },
                read(title, "Lead", nightwaveEnd), "Nightwave");
        }
        const season = gamePath.startsWith("/Lotus/Types/Items/MiscItems/") ? nightwaveCreds[leaf] : undefined;
        if (!season) return null;
        const [seasonName, label] = season;
        const title = `Nightwave/${seasonName}`;
        const labelInRank = new RegExp(`^\\*''Rank \\d+.*: (?:\\{\\{Nc\\|)?${escapeRegExp(label)}(?:s)?(?:[ |}']|$)`);
        const payout = read(title, "Ranking Rewards", labelInRank)
            ?? read(title, "Lead", new RegExp(`using \\{\\{Nc\\|${escapeRegExp(label)}\\|[^}]+\\}\\} as currency`));
        if (!same(label, displayName) || !payout) return null;
        const publishedLabel = quoteName(label).test(payout.excerpt) ? undefined : `${label}s`;
        return history(identity, route, title, payout, read(title, "Lead", nightwaveEnd), "Nightwave", publishedLabel);
    }

    if (sourceId === "data:nightwave/glassmaker") {
        if (gamePath === cephalitePath) {
            const quotes = cephaliteResonanceQuotes(identity, corpus);
            return quotes && history(identity, route, glassmakerSeason, quotes.award, quotes.closure, "Nightwave");
        }
        if (gamePath === "/Lotus/Types/Items/SyndicateDogTags/NoraGlassmakerDogTag") {
            const payout = patchLine(patchlogs, "Update 28: The Deadlock Protocol",
                /^Fixed the ‘Friendly Fire’ Weekly Nightwave Act only awarding 1,000 instead of 4,500 Glassmaker Standing\./);
            const closure = read(glassmakerSeason, "Lead", nightwaveEnd);
            const prior = history(identity, route, glassmakerSeason, payout, null, "Nightwave");
            return closePublishedSource(identity, route, prior,
                closure?.excerpt.includes("Nightwave Series 3: Glassmaker began on ") ? closure : null);
        }
    }

    if (gamePath === "/Lotus/Types/Items/MiscItems/FormaAura" && route.id.startsWith("route:omni-forma/")) {
        return omniFormaHistory(identity, route, corpus);
    }

    if (sourceId === "data:market/credits" && gamePath === "/Lotus/Types/Recipes/WarframeRecipes/NezhaBlueprint") {
        if (!same(displayName, "Nezha Blueprint") || !same(route.rewardAlias.value, displayName)
            || route.sourceKind !== "market" || route.context.availabilityWindow !== "Before Update 19.0"
            || !routeQuantity(route, 1) || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:credits") return null;
        const title = "Nezha/Main";
        const offer = read(title, "Acquisition", /^Prior to \{\{ver\|19\}\}, Nezha's main blueprint could be purchased from the \[\[Market\]\] for \{\{cc\|[\d,]+\}\}/);
        const price = /\{\{cc\|([\d,]+)\}\}/.exec(offer?.excerpt ?? "")?.[1];
        if (!price || integerCell(price) !== route.costs[0].amount) return null;
        const prior = history(identity, route, title, offer, null, "Market", "Nezha's main blueprint");
        const tennoLab = read(title, "Acquisition", /^Nezha's blueprints can be \[\[research\]\]ed from the \[\[Research\/Tenno Lab\|Tenno Lab\]\] in the \[\[dojo\]\]\.$/);
        const closure = publisherQuote(warWithinPatch, "Sortie Changes & Additions",
            "Sortie Seasons are no more. We now have a set reward list of rewards that are always repeatable.\nNezha Parts have moved to the Tenno Lab in player Dojos.\n[Legacy Market blueprint window ended in Update 19: The War Within (2016-11-12) — replaced by Tenno Lab research]");
        const proof = closePublishedSource(identity, route, prior, closure, tennoLab);
        if (proof?.retirement) {
            proof.retirementAnchor = warWithinPatch.title;
            proof.retirementDate = "2016-11-12";
        }
        return proof;
    }

    const falseProfitBp = sourceId === "data:market/credits"
        ? (gamePath.match(/^\/Lotus\/Types\/StoreItems\/Consumables\/Restoratives\/CreditChip(Large|Medium|Small)Blueprint$/)?.[1] as keyof typeof falseProfitNames | undefined)
        : undefined;
    if (falseProfitBp) {
        const baseName = `${falseProfitNames[falseProfitBp]} Void Offering`;
        const credits = falseProfitBlueprintCredits[falseProfitBp];
        if (!same(displayName, `${baseName} Blueprint`) || !same(route.rewardAlias.value, `${baseName} Blueprint`)
            || route.sourceKind !== "market" || route.context.availabilityWindow !== "Operation: False Profit (retired)"
            || !routeQuantity(route, 1) || route.costs.length !== 1
            || route.costs[0]?.currencyId !== "currency:credits" || route.costs[0].amount !== credits) return null;
        const sale = publisherQuote(
            falseProfitNews,
            "HERE'S WHAT YOU'LL NEED TO DO",
            "Blueprints for three Void Offerings are available in the Market: Humble Void Offering (1,000 Credits), Faithful Void Offering (10,000 Credits) and Passionate Void Offering (100,000 Credits).",
        );
        const wikiSale = read(baseName, "Acquisition", new RegExp(`^The ${baseName} could be purchased.*it was discontinued after the event officially ended\\.$`));
        const wikiBp = read(baseName, "Acquisition", /^\*Void Offerings were mistakenly released prior to the event as reusable \[\[blueprints\]\]/);
        const distribution = asEvidence(sale, identity, route, "prior", "supports_acquisition", "Market");
        const retirement = wikiSale && wikiBp
            ? asEvidence(
                { ...wikiSale, excerpt: `${wikiSale.excerpt}\n${wikiBp.excerpt}` },
                identity,
                route,
                "retirement",
                "historical_only",
                "Market",
            )
            : null;
        return {
            distribution,
            distributionAnchor: "Market",
            retirement,
            retirementAnchor: retirement ? baseName : null,
            sourceName: "Market",
        };
    }

    const macheteBlueprint = gamePath === "/Lotus/Types/Recipes/Weapons/MacheteBlueprint";
    if ((macheteBlueprint && sourceId === "data:market/credits")
        || (gamePath === "/Lotus/Weapons/Grineer/Melee/GrineerMachetteAndCleaver/Machete" && sourceId === "data:market/platinum")) {
        const reward = macheteBlueprint ? "Machete Blueprint" : "Machete";
        const [cost] = route.costs;
        const currency = macheteBlueprint ? "Credits" : "Platinum";
        if (!same(displayName, reward) || !same(route.rewardAlias.value, reward) || route.sourceKind !== "market"
            || route.context.availabilityWindow !== "May 25–June 1, 2017 only" || !routeQuantity(route, 1)
            || route.inputs.length || route.costs.length !== 1 || cost?.currencyId !== `currency:${currency.toLowerCase()}`) return null;
        const notes = read("Machete", "Notes", /^\*\*The blueprint and weapon were available for purchase between May 25th and June 1st, 2017 &mdash; \{\{cc\|[\d,]+\}\} and \{\{pc\|[\d,]+\}\} respectively\.$/);
        const prices = /\{\{cc\|([\d,]+)\}\} and \{\{pc\|([\d,]+)\}\}/.exec(notes?.excerpt ?? "");
        const price = prices?.[macheteBlueprint ? 1 : 2];
        if (!notes || !price || integerCell(price) !== cost.amount) return null;
        const offer = publisherQuote(machetePatch, "LIMITED TIME MACHETE",
            "Machete is back for a limited time! Don't miss your chance to grab the Machete or the Machete Blueprint in the Market before it's gone on June 1st at 2 p.m. EST.");
        const prior = history(identity, route, machetePatch.title, withPinnedPassage(offer, "Offer prices",
            { ...notes, excerpt: `${notes.excerpt}\n[Rendered price for ${reward}: ${price} ${currency}]` }), null, "Market");
        const removed = read("Machete", "Notes", /^\*The weapon was removed from the Market in \{\{ver\|10\.4\}\}\.$/);
        const closure = removed ? { ...removed, excerpt: `${removed.excerpt}\n${notes.excerpt}` } : null;
        const proof = closePublishedSource(identity, route, prior, closure);
        if (proof?.retirement) {
            proof.retirementAnchor = machetePatch.title;
            proof.retirementDate = "2017-06-01";
        }
        return proof;
    }

    if (sourceId === "data:unobtainable/legacy") {
        const booster = gamePath === `/Lotus/Types/Items/Fish/Eidolon/Boosters/${leaf}` ? eidolonBoosterBlueprints[leaf] : undefined;
        if (booster) {
            const [title, offer] = booster;
            const blueprint = `${title} Blueprint`;
            if (identity.canonicalId !== `items:${gamePath}` || !same(displayName, blueprint) || !same(route.rewardAlias.value, blueprint)
                || route.sourceKind !== "other" || route.costs.length || route.inputs.length) return null;
            const cited = citedLiteralSection(corpus, route, title, "Trivia");
            if (!cited || !offer.test(cited.field)) return null;
            const proof = wikiQuote(cited.page, cited.section, `[Reusable blueprint: ${blueprint}]\n${cited.field}`);
            const prior = history(identity, route, title, proof, proof);
            if (!prior || prior.retirement || leaf !== "SoftTouchBlueprint") return prior;
            const vendor = read(title, "Acquisition", /^The Pharoma can be bought from \[\[Ostron#Fisher Hai-Luk\|Fisher Hai-Luk\]\]/);
            const sell = read(title, "Trivia", /^\*The blueprint can now be sold for \{\{cc\|100,000\}\}\.$/);
            const crosswalk = vendor && sell ? { ...vendor, excerpt: `${vendor.excerpt}\n${sell.excerpt}` } : vendor;
            const closure = publisherQuote(poeRemasterPatch, "POE / CETUS ECONOMY REMASTER LITE",
                "Replaced Bait Blueprints with Baits in Fisher Hai-Luk's Offerings. This means Baits are no longer craft-ception with other fish parts and can now just be bought outright for Standing.\nReusable Fish Bait Blueprints can now be sold for 100,000 Credits. Relics of a different time for some, easy Credits for others.");
            const closed = closePublishedSource(identity, route, prior, closure, crosswalk);
            if (closed?.retirement) {
                closed.retirementAnchor = "Update 24.6";
                closed.retirementDate = "2019-04-04";
            }
            return closed;
        }
        if (gamePath === "/Lotus/Types/Items/SyndicateDogTags/KelaEventDogTag" && same(displayName, "Rathuum Prisoner Coordinates")
            && same(route.rewardAlias.value, displayName)) {
            const payout = publisherQuote(rathuumNews, "Rewards",
                "The Rathuum Prisoner Coordinates detailing the location where the Grineer defectors are imprisoned will be awarded to Tenno who complete the Rathuum.");
            const prior = history(identity, route, rathuumNews.title, payout, null, "Rathuum");
            const closure = read(rathuumNews.title, "Lead", /^This event began on Friday, April 29th, 2016 and ended Monday, May 9th, 2016 on PC\. For consoles, this event began on Friday, June 10th and ended Monday, June 20th, 2016\./);
            const event = read(rathuumNews.title, "Lead", /^'''Operation: Rathuum''' is an event released with \{\{ver\|18\.10\}\}/);
            return event ? closePublishedSource(identity, route, prior, closure, event) : prior;
        }
        const regiment = gamePath.startsWith("/Lotus/Types/Game/SpectreArmies/") ? regiments[leaf] : undefined;
        if (regiment && same(regiment, displayName)) {
            const title = "Specter Regiment";
            const creation = read(title, "Lead", /^Completed Specters can be donated to a clan in order to create '''Specter Regiments'''/);
            const named = read(title, "Lead", new RegExp(`^The '''${escapeRegExp(regiment)}''' is an army `));
            return history(identity, route, title, creation && named ? { ...creation, excerpt: `${creation.excerpt}\n${named.excerpt}` } : null,
                read(title, "Lead", /^\{\{Archived\}\}$/), "Orokin Lab");
        }
        if (gamePath === "/Lotus/Types/Items/RelayRebuild/PhaseOneFireElement" || gamePath === "/Lotus/Types/Items/RelayRebuild/PhaseOneClanItemBlueprint") {
            return pyrusProjectHistory(identity, route, corpus);
        }
        const gargoyle = gamePath.startsWith("/Lotus/Types/Gameplay/EntratiLab/Resources/") ? gargoylePayouts[leaf] : undefined;
        if (gargoyle) {
            const [name, section, line, alias] = gargoyle;
            if (!same(displayName, name) || !same(route.rewardAlias.value, name)) return null;
            const title = gargoyleNews.title;
            const schedule = "Operation: Gargoyle’s Cry commences on December 18 and will end January 15 at 2 p.m. ET.";
            const award = publisherQuote(gargoyleNews, section, `${schedule}\n${line}`);
            const window = read("Operation: Gargoyle's Cry", "Lead", /^The event lasted from December 18, 2023 2PM ET to January 15, 2024 2PM ET<ref>/);
            const prior = history(identity, route, title, award, null, title, alias);
            const closure = patchLine(patchlogs, "Whispers in the Walls: Gauss Prime: Hotfix 35.0.9",
                /^As explained in the PSA, this temporary measure was taken during Operation: Gargoyle’s Cry .* Since the Operation concluded on Monday,/);
            const proof = closePublishedSource(identity, route, prior, closure && window ? withPinnedPassage(closure, "Operation window", window) : closure);
            if (proof?.retirement && window) proof.retirementDate = "2024-01-15";
            return proof;
        }
        if (gamePath === "/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionEventResourceItem") {
            const title = "Volatile Motes";
            return history(identity, route, title, read(title, "Acquisition", /^\* Completing the operation variant of \[\[Brutus\]\]/),
                null, "Brutus");
        }
        if (gamePath === "/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceCurrencyItem") {
            const title = "Marks of Valiance";
            const operation = "Operation: Blood of Perita";
            if (!same(displayName, title) || !same(route.rewardAlias.value, title)
                || route.context.stageLabel !== `${operation} (concluded)`) return null;
            const eventCurrency = read(title, "Lead", /^'''Marks of Valiance''' are the event currency of \[\[Operation: Blood of Perita\]\]/);
            const payout = read(title, "Acquisition", /^\* Completing any of the three \[\[Perita Rebellion\]\] game modes/);
            const window = read(operation, "Lead", /^The event lasted from December 16, 2025 @ 11:30AM ET to January 6, 2026 @ 11:30AM ET<ref>/);
            if (!eventCurrency || !payout || !window) return null;
            const award = { ...payout, excerpt: `${eventCurrency.excerpt}\n${payout.excerpt}` };
            const prior = history(identity, route, title, award, null, operation);
            const proof = closePublishedSource(identity, route, prior, completedWikiEvent(corpus, operation, window));
            if (proof?.retirement) proof.retirementDate = "2026-01-06";
            return proof;
        }
        const offering = gamePath.match(/^\/Lotus\/Types\/Restoratives\/Consumable\/CreditChip(Large|Medium|Small)$/)?.[1] as keyof typeof falseProfitNames | undefined;
        if (offering) {
            const title = `${falseProfitNames[offering]} Void Offering`;
            if (!same(displayName, title)) return null;
            const sale = read(title, "Acquisition", new RegExp(`^The ${title} could be purchased.*it was discontinued after the event officially ended\\.$`));
            return history(identity, route, title, sale, sale, "Market");
        }
        if (gamePath === "/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint") {
            const title = "Tethra's Doom";
            return history(identity, route, title, read(title, "Lead", /using the Tethra Cipher Blueprint I have sent you\./),
                read(title, "Lead", /The event began .* and ended at .*March 12, 2014\./), title, "Tethra Cipher Blueprint");
        }
        if (gamePath === tethraCipherPath && identity.canonicalId === `items:${tethraCipherPath}` && same(displayName, tethraCipher)) {
            const quotes = tethraCipherQuotes(corpus);
            return quotes && history(identity, route, tethraCipher, quotes.award, quotes.retirement, tethraOperation);
        }
        if (gamePath === "/Lotus/Types/Game/KubrowPet/KubrowPetFood") {
            const title = "DNA Stabilizer";
            return history(identity, route, title, read(title, "History", /^Previously, DNA Stabilizers could be bought from the Market/),
                read(title, "Lead", /this item has been removed from the \[\[Market\]\] as DNA Degradation was removed/), "Market");
        }
        if (gamePath === "/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemEvent") {
            const title = "Dominus Aureus";
            const operation = "Operation: Eight Claw";
            const currency = read(title, "Lead", /^'''Dominus Aureus''' is the event currency of \[\[Operation: Eight Claw\]\]/);
            const award = read(title, "Acquisition", /^\* Completing \[\[Isleweaver\]\] game mode during the event, which will reward \d+-\d+ \{\{Resource\|Dominus Aureus\}\}/);
            const payout = award && currency ? { ...award, excerpt: `${currency.excerpt.split(",", 1)[0]}\n${award.excerpt}` } : null;
            const update = "Update 39: Isleweaver";
            const end = patchLine(patchlogs, update, /^After Operation: Eight Claw has ended on July 16th @ 11:30 AM ET,/);
            const spend = patchLine(patchlogs, update, /^Spend your Dominus Aureus on:$/);
            // Combine only two verbatim excerpts of the same publisher note.
            // The resource's Wiki award cannot make a separate closure exact.
            const closure = end && spend ? { ...end, excerpt: `${spend.excerpt}\n${end.excerpt}` } : null;
            const evidence = history(identity, route, title, payout, closure, operation);
            if (evidence?.retirement) evidence.retirementDate = "2025-07-16";
            return evidence;
        }
        if (gamePath === "/Lotus/Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint") {
            const title = "Ash Scorpion Helmet";
            return history(identity, route, title, read(title, "Patch History", /^Nora Night’s latest Cred Offerings include the Arcane Scorpion Helmet Blueprint, a long retired item.*Operator Wolf Hood/),
                null, "Cred Offerings");
        }
    }

    if (sourceId.startsWith("data:legacy/railjack-resource/") && /^\/Lotus\/Types\/Items\/RailjackMiscItems\/(?:Copernics|Kesslers|Trachons)RailjackItem$/.test(gamePath)) {
        return history(identity, route, displayName, read(displayName, "Lead", /were an? (?:common|uncommon).*\[\[Empyrean\]\]|^\{\{Resource\|Copernics\}\} were a common \[\[Resource\]\] dropped/),
            read(displayName, "Patch History", /^\*Removed from (?:Railjack )?drop tables\.$/));
    }
    return null;
}

const directSections: Readonly<Record<string, [section: string, sourceKind: string]>> = {
    "data:additionalitembyavatar": ["Additional Item Drops by Source", "additional-item-by-avatar"],
    "data:enemydrop": ["Blueprint/Item Drops by Source", "enemy-drop"],
    "data:resourcebyavatar": ["Resource Drops by Source", "resource-by-avatar"],
};

/** Exact DE conditional award without widening source headers or treating
 * the effective chance as the published slot. */
export function findPassBConditionalDropRow(identity: PassBEvidenceIdentity, route: AcquisitionRoute, rows: readonly DropRow[]): DropRow | null {
    const chance = route.chance;
    const section = directSections[route.sourceId.split("/", 1)[0]!];
    if (!sameReward(identity, route) || !section || chance.kind !== "conditional" || chance.semantics !== "table-slot"
        || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll"
        || !same(route.rewardAlias.value, identity.displayName)) return null;
    const trigger = chance.trigger.value;
    return uniqueRow(rows, (row) => {
        if (row.section !== section[0] || !same(row.itemName, identity.displayName)
            || dataSourceId([section[1], row.sourceHeader]) !== route.sourceId || !routeQuantity(route, row.quantity)
            || !same(row.rotationOrStage ?? "", route.context.rotation ? `Rotation ${route.context.rotation}` : "")) return false;
        const odds = readQuotedDropChances(quotePassBOfficialRow(row));
        return odds.slot != null && odds.trigger != null && sameChance(odds.slot, chance.value) && sameChance(odds.trigger, trigger);
    });
}

/** The Sigil table serves non-sigil rewards too. Its outer roll and payout cell
 * belong to the exact source and row, not a similarly named enemy item table. */
export function resolvePassBSigilQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus): PassBMaterialEvidence | null {
    const chance = route.chance;
    if (!sameReward(identity, route) || route.sourceKind !== "enemy" || !same(route.rewardAlias.value, identity.displayName)
        || chance.kind === "unknown" || chance.semantics !== "table-slot") return null;
    const source = /^data:(?:sigilbyavatar|enemymod|enemydrop|resourcebyavatar|enemy|additionalitembyavatar|heist)\/(.+)$/.exec(route.sourceId)?.[1];
    if (!source) return null;
    const manifest = corpus.getDeManifest()?.dropTables;
    const citation = route.evidence.find((e) => e.source === "official" && e.confidence === "verified"
        && e.dataset === "Digital Extremes published drop tables (SigilByAvatar)" && e.recordKey);
    if (route.context.rotation || (!citation && !route.context.tableId?.startsWith("Sigil Drops by Source :: "))) return null;
    const triggerChance = chance.kind === "known" ? 1 : chance.trigger.kind === "known" && chance.trigger.semantics === "independent-roll"
        ? chance.trigger.value : null;
    if (triggerChance === null) return null;
    // The heist's canonical ID preserves the hyphen that the drop-table slug drops.
    const sigilSourceId = `data:sigilbyavatar/${route.sourceId === "data:heist/profit-taker" ? "profittaker" : source}`;
    const row = uniqueRow(corpus.findDeDropRowsByItem(identity.displayName), (row) => {
        if (row.section !== "Sigil Drops by Source" || !same(row.itemName, identity.displayName)
            || dataSourceId(["sigil-by-avatar", row.sourceHeader]) !== sigilSourceId
            || !routeQuantity(route, row.quantity) || row.rotationOrStage !== null) return false;
        if (!(row.locator === citation?.recordKey && !route.context.stageLabel)
            && !(row.locator === route.context.tableId && citesOfficialRow(route, row, manifest))) return false;
        const { trigger, slot } = readQuotedDropChances(quotePassBOfficialRow(row));
        return trigger != null && slot != null && sameChance(trigger, triggerChance) && sameChance(slot, chance.value);
    });
    return row ? material(dropQuote(row, manifest), identity, route, row.sourceHeader) : null;
}

/** A parent ID shared by two distinct distributions can establish a payout
 * literal common to both, but it cannot establish a unique table fingerprint.
 * Pass the complete linked rows for the source, not only its item matches. */
export function resolvePassBSharedModPayout(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, rows: readonly DropRow[],
    linkedRow: (row: DropRow) => OfficialRow | undefined, manifest: DropManifest | null | undefined,
): PassBMaterialEvidence | null {
    const chance = route.chance;
    const table = route.context.tableId?.match(/^enemyModTables\/[^/]+\/([^/]+)$/)?.[1];
    if (!sameReward(identity, route) || !table || !route.sourceId.startsWith("data:enemymod/") || !same(route.rewardAlias.value, identity.displayName)
        || chance.kind !== "conditional" || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll"
        || chance.semantics !== "table-slot") return null;
    const trigger = chance.trigger.value;
    const byFingerprint = new Map<string, DropRow | null>();
    let common: DropRow | null = null;
    for (const row of rows) {
        const official = linkedRow(row);
        if (official?.sourceId !== route.sourceId || official.sourceTableId !== table || official.suppressedDuplicate
            || !official.tableFingerprint || row.section !== "Mod Drops by Source"
            || dataSourceId(["enemy-mod", row.sourceHeader]) !== route.sourceId) continue;
        const fingerprint = official.tableFingerprint;
        if (!byFingerprint.has(fingerprint)) byFingerprint.set(fingerprint, null);
        if (!same(row.itemName, identity.displayName) || row.rotationOrStage !== null || !routeQuantity(route, row.quantity)) continue;
        const odds = readQuotedDropChances(quotePassBOfficialRow(row));
        if (odds.trigger == null || odds.slot == null || !sameChance(odds.trigger, trigger) || !sameChance(odds.slot, chance.value)
            || (common && (common.locator !== row.locator || quotePassBOfficialRow(common) !== quotePassBOfficialRow(row)))) return null;
        common ??= row;
        byFingerprint.set(fingerprint, row);
    }
    return common && byFingerprint.size > 1 && [...byFingerprint.values()].every(Boolean)
        ? material(dropQuote(common, manifest), identity, route, common.sourceHeader) : null;
}

export interface PassBRegionalPayoutEvidence {
    pool: ProviderEvidenceRecord;
    roll: ProviderEvidenceRecord;
    sourceName: string;
    triggerChance: number;
    slotChance: number;
    effectiveChance: number;
    presentation: "published-components" | "folded-trigger" | "combined-payout";
    direct?: { record: ProviderEvidenceRecord; slotChance: number };
}

/** Return corroborated component odds without rewriting the shipped chance.
 * Only published-components can be used as a single conditional claim by the
 * existing validator. A direct+regional sum is not a published slot. */
export function resolvePassBRegionalPayout(
    identity: PassBEvidenceIdentity, route: AcquisitionRoute, page: WikiPageObservation | null | undefined,
    rows: readonly DropRow[], manifest: DropManifest | null | undefined,
): PassBRegionalPayoutEvidence | null {
    const chance = route.chance;
    const location = route.context.locationLabel;
    if (!sameReward(identity, route) || chance.kind !== "conditional" || chance.semantics !== "table-slot" || chance.trigger.kind !== "known"
        || chance.trigger.semantics !== "independent-roll" || !location || !page?.revid || !page.sha256 || !page.permanentUrl
        || page.missing || page.isExternalOrInterwikiRedirect || page.resolvedTitle !== "Region Resource"
        || !same(route.rewardAlias.value, identity.displayName)) return null;
    const region = location === "Plains of Eidolon" ? "Earth" : location;
    const section = page.fullAcquisitionSections.find(({ locator }) => locator === "Region Resource#Calculated_Drop_Chances");
    if (!section) return null;
    let cell: { excerpt: string; chance: number } | undefined;
    for (const line of section.wikitext.split("\n")) {
        const slot = readRegionResourceSlot(line);
        if (!slot || !same(slot.region, region) || !same(slot.reward, identity.displayName)) continue;
        if (cell || !matchesRegionResourceQuantity(slot, route)) return null;
        cell = { excerpt: line.trim(), chance: slot.chance };
    }
    if (!cell) return null;
    const sourceMatches = (row: DropRow) => row.section === "Resource Drops by Source" && !row.rotationOrStage
        && dataSourceId(["resource-by-avatar", row.sourceHeader]) === route.sourceId;
    const outer = uniqueRow(rows, (row) => sourceMatches(row) && row.rawItemCell === "Region Resource");
    const outerQuote = outer && dropQuote(outer, manifest);
    if (!outerQuote) return null;
    const { trigger, slot } = readQuotedDropChances(outerQuote.excerpt);
    if (trigger == null || slot == null) return null;
    const slotChance = slot * cell.chance;
    let presentation: PassBRegionalPayoutEvidence["presentation"];
    let direct: PassBRegionalPayoutEvidence["direct"];
    const sourceName = outer!.sourceHeader;
    if (sameChance(chance.trigger.value, trigger) && sameChance(chance.value, slotChance)) {
        presentation = "published-components";
    } else if (sameChance(chance.trigger.value, trigger * slot) && sameChance(chance.value, cell.chance)) {
        presentation = "folded-trigger";
    } else if (route.id.startsWith("route:regional-boss-resource/") && sameChance(chance.trigger.value, trigger)) {
        const row = uniqueRow(rows, (row) => sourceMatches(row) && row.rowIndex === outer!.rowIndex + 1
            && row.sourceDropChanceText === outer!.sourceDropChanceText && same(row.itemName, identity.displayName)
            && routeQuantity(route, row.quantity));
        const quote = row && dropQuote(row, manifest);
        const directSlot = quote && readQuotedDropChances(quote.excerpt).slot;
        if (!quote || directSlot == null || !sameChance(chance.value, directSlot + slotChance)) return null;
        presentation = "combined-payout";
        direct = { record: asEvidence(quote, identity, route, "regional_direct", "supports_acquisition", sourceName), slotChance: directSlot };
    } else return null;
    return {
        pool: asEvidence(wikiQuote(page, section, cell.excerpt), identity, route, "region_resource", "supports_acquisition", sourceName),
        roll: asEvidence(outerQuote, identity, route, "regional_roll", "supports_table_trigger", sourceName),
        sourceName, triggerChance: trigger, slotChance, effectiveChance: trigger * slotChance, presentation, ...(direct ? { direct } : {}),
    };
}

/** Non-table values are quoted as published, without passing them off as
 * DE drop-table percentages. The route's chance model is untouched. */
export function resolvePassBMechanicQuote(identity: PassBEvidenceIdentity, route: AcquisitionRoute, corpus: Corpus & Partial<Pick<OnlineAcquisitionCorpus, "getLuaModule">>): PassBMaterialEvidence | null {
    if (!sameReward(identity, route)) return null;
    if (route.sourceId === "data:quest/tau" && route.sourceKind === "quest" && identity.canonicalId === chipsId
        && same(identity.displayName, "Chips") && same(route.rewardAlias.value, "Chips")
        && route.chance.kind === "known" && route.chance.semantics === "table-slot" && route.chance.value === 1
        && route.costs.length === 0 && route.inputs.length === 0 && route.context.stageLabel === "Final stage") {
        const quest = citedWikiSection(corpus, route, "Tau (Quest)", "Earn 1,000,000 Chips, then Visit Albrecht");
        const chips = quest && /each of which is worth ([\d,]+) Chips:$/.exec(quest.field)?.[1];
        if (!quest || !chips || !routeQuantity(route, integerCell(chips)) || !citesLiteralLines(quest.section, quest.field)) return null;
        const manifest = corpus.getDeManifest()?.dropTables;
        const row = uniqueRow(corpus.findDeDropRowsByItem("Chips"), (row) => row.section === "Tau Fornax Bounty Rewards"
            && row.locator === route.context.tableId && row.sourceHeader === route.context.bountyTier
            && row.rotationOrStage === route.context.stageLabel && row.chanceFraction === 1 && routeQuantity(route, row.quantity)
            && citesOfficialRow(route, row, manifest));
        return row ? material(dropQuote(row, manifest), identity, route, row.sourceHeader) : null;
    }
    if (route.sourceId === "data:resourcebyavatar/mutalist-alad-v" && route.sourceKind === "enemy"
        && route.context.nodeId === "data:node/eris/mutalist-alad-v-assassinate" && route.context.locationLabel === "Eris"
        && same(route.rewardAlias.value, identity.displayName) && route.costs.length === 0 && route.inputs.length === 1
        && route.inputs[0]?.itemId === "items:/Lotus/Types/Keys/InfestedAladVQuest/AssassinateInfestedAladVKey" && route.inputs[0].count === 1) {
        const gate = citedWikiSection(corpus, route, "Mutalist Alad V Assassinate", "Notes");
        const reward = citedWikiSection(corpus, route, "Region Resource", "Calculated Drop Chances");
        const cell = reward && readRegionResourceSlot(reward.field);
        if (!gate || gate.field !== "*Host must have [[Mutalist Alad V Assassinate Key]] in inventory to access mission. Only host's key will be consumed."
            || !citesLiteralLines(gate.section, gate.field) || !reward || !cell || cell.region !== "Eris"
            || !same(cell.reward, identity.displayName) || !matchesRegionResourceQuantity(cell, route) || !citesLiteralLines(reward.section, reward.field)) return null;
        // The actual mechanic is one host key, not a per-player cost. Keep the
        // source passages verbatim; the number below renders that singular key.
        const excerpt = `${gate.field}\n[Host-only input: 1 Mutalist Alad V Assassinate Key]\n\n[Regional payout: ${reward.section.locator}, ${reward.page.permanentUrl}, sha256:${reward.page.sha256}]\n${reward.field}`;
        return material(wikiQuote(gate.page, gate.section, excerpt), identity, route, "Mutalist Alad V");
    }
    if (route.sourceId === "data:dojo/bash-lab" && route.sourceKind === "clan" && route.context.variant === "Replicate after clan research"
        && route.chance.kind === "known" && route.chance.semantics === "guaranteed" && route.chance.value === 1
        && routeQuantity(route, 1) && route.inputs.length === 0 && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:credits") {
        const gamePart = /^\/Lotus\/Types\/Recipes\/Weapons\/WeaponParts\/GrnGhoulSaw(Blade|Chassis|Engine|Handle)Blueprint$/.exec(identity.gamePath)?.[1];
        if (!gamePart) return null;
        const part = gamePart === "Handle" ? "Grip" : gamePart;
        const label = `Ghoulsaw ${part} Blueprint`;
        if (!same(identity.displayName, label) || !same(route.rewardAlias.value, label)) return null;
        const blueprint = corpus.getLuaModule?.("warframe_wiki", "Module:Blueprints/data");
        const research = corpus.getLuaModule?.("warframe_wiki", "Module:Research/data");
        const locator = `Module:Blueprints/data#Blueprints[Ghoulsaw].Parts[${part}].Cost.BPCost`;
        const researchLocator = `Module:Research/data#Ghoulsaw ${part}`;
        if (!blueprint?.permanentUrl || !blueprint.sha256 || !blueprint.revid || blueprint.resolvedTitle !== "Module:Blueprints/data"
            || !research?.permanentUrl || !research.sha256 || !research.revid || research.resolvedTitle !== "Module:Research/data"
            || !describesWikiPin(route, blueprint, locator) || !describesWikiPin(route, research, researchLocator)) return null;
        const block = /^\t\tGhoulsaw = \{\r?\n([\s\S]+?)^\t\t\},?\r?$/m.exec(blueprint.content)?.[1];
        const row = block && Array.from(block.matchAll(/^\t{4}\{\r?\n[\s\S]*?^\t{4}\},?[ \t]*\r?$/gm), ([cell]) => cell)
            .find((cell) => new RegExp(`^\\t{5}Name = "${part}",\\r?$`, "m").test(cell));
        const price = row && /^\t{6}BPCost = (\d+),\r?$/m.exec(row)?.[1];
        const lab = new RegExp(`^[ \\t]*\\['Ghoulsaw ${part}'\\] = \\{[^\\r\\n]*\\r?\\n[ \\t]*Lab = 'Bash',\\r?$`, "m").exec(research.content);
        if (!row || !price || !lab || Number(price) !== route.costs[0].amount) return null;
        const excerpt = `[${label} — ${price} Credits to replicate in Ventkids' Bash Lab]\n${row.trim()}\n\n[Research: ${researchLocator}, ${research.permanentUrl}, sha256:${research.sha256}]\n${lab[0].trim()}`;
        return material({ provider: "warframe_wiki", url: blueprint.url, finalUrl: blueprint.url, permanentUrl: blueprint.permanentUrl,
            revision: `revid:${blueprint.revid}`, retrievedAtUtc: blueprint.retrievedAtUtc, contentSha256: blueprint.sha256,
            section: blueprint.resolvedTitle, locator, excerpt, upstreamLineage: { originFamily: "wiki_community" },
        }, identity, route, "Ventkids' Bash Lab");
    }
    // The English export describes this exact component as "Systems". Do not
    // find a replication price by looking up that ambiguous label as a title.
    const voltSystems = "/Lotus/Types/Recipes/WarframeRecipes/VOLTSystemsBlueprint";
    const voltLabel = "Volt Systems Blueprint";
    if (identity.gamePath === voltSystems && identity.canonicalId === `items:${voltSystems}`
        && (route.sourceId === "data:dojo/research" || route.sourceId === "data:clan/tenno-lab")
        && route.sourceKind === "clan" && route.context.vendorId === "data:clan/tenno-lab"
        && (route.rewardAlias.value === voltSystems || same(route.rewardAlias.value, voltLabel))
        && routeQuantity(route, 1) && route.inputs.length === 0
        && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:credits") {
        if (!same(identity.displayName, "Systems Blueprint") && !same(identity.displayName, voltLabel)) return null;
        const subject = /^\s*\["Volt Systems"\] = \{\r?\n[\s\S]*?^\t\t\}/m;
        const module = corpus.getLuaModule?.("warframe_wiki", "Module:Blueprints/data");
        const excerpt = module?.content.match(subject)?.[0].trim();
        const price = excerpt?.match(/^\s*BPCost = ([1-9]\d*),$/m)?.[1];
        const page = exactWiki(corpus, "Volt/Main");
        const acquisition = wikiLine(page, "Acquisition", /^Volt's blueprints can be \[\[research\]\]ed from the \[\[Research\/Tenno Lab\|Tenno Lab\]\] in the \[\[dojo\]\]\.$/);
        if (!module?.permanentUrl || !module.revid || !module.sha256 || module.resolvedTitle !== "Module:Blueprints/data"
            || !excerpt || !price || Number(price) !== route.costs[0].amount || !excerpt.includes(`Name = "${voltLabel}"`)
            || !excerpt.includes('Result = "Volt Systems"') || !acquisition) return null;
        const quote: Quote = { provider: "warframe_wiki", url: module.url, finalUrl: module.url, permanentUrl: module.permanentUrl,
            revision: `revid:${module.revid}`, retrievedAtUtc: module.retrievedAtUtc, contentSha256: module.sha256,
            section: module.resolvedTitle, locator: `${module.resolvedTitle}#["Volt Systems"]`, excerpt,
            upstreamLineage: { originFamily: "wiki_community" } };
        return { record: asEvidence(quote, identity, route, "material", "supports_acquisition", "Tenno Lab",
            [`Blueprint replication source: ${acquisition.permanentUrl} (${acquisition.locator}): ${acquisition.excerpt}`], voltLabel),
            sourceName: "Tenno Lab", alias: voltLabel };
    }
    if (route.sourceId === "data:node/pluto/hades" && identity.gamePath === "/Lotus/Types/Items/Events/AmbulasDataFragment"
        && route.sourceKind === "mission" && route.context.gameMode === "Assassination"
        && same(identity.displayName, "Animo Nav Beacon") && same(route.rewardAlias.value, identity.displayName)) {
        const { chance, inputs } = route;
        if (chance.kind !== "known" || chance.semantics !== "guaranteed" || chance.value !== 1 || !routeQuantity(route, 3)
            || route.costs.length !== 0 || inputs.length !== 1 || inputs[0]?.itemId !== identity.canonicalId || inputs[0].count !== 5) return null;
        const page = exactWiki(corpus, "Ambulas");
        const node = wikiLine(page, "Lead", /^Ambulas units .*\{\{Resource\|Animo Nav Beacon\|Animo Nav Beacons\}\} which are required to initiate the Ambulas boss on the mission Hades, Pluto\./);
        const fee = wikiLine(page, "Patch History", /^\*Reduced the Ambulas Assassination Amino Nav Beacon Requirement from 20 to 5 and changed the End of Mission Amino Nav Beacon reward from 10 to 3 to match the initial reduction\.$/);
        // The patch history misspells Animo. Keep both passages verbatim;
        // the lead identifies the exact currency and the patch gives the counts.
        return node && fee ? material({ ...fee, excerpt: `${node.excerpt}\n${fee.excerpt}` }, identity, route, "Hades, Pluto") : null;
    }
    if (route.sourceId === "data:node/mars/tyana-pass" && /^route:tyana-fragment\/[01]\/remnants-(?:normal|steel-path)$/.test(route.id)) {
        const { chance } = route;
        const difficulty = route.context.difficulty;
        if ((difficulty !== "Normal" && difficulty !== "Steel Path") || !route.id.endsWith(difficulty === "Normal" ? "-normal" : "-steel-path")
            || chance.kind !== "conditional" || chance.value !== 1 || chance.semantics !== "independent-roll"
            || chance.trigger.kind !== "unknown" || !routeQuantity(route, difficulty === "Steel Path" ? 7 : 5)) return null;
        const title = "Mirror Defense";
        const page = exactWiki(corpus, title);
        const source = wikiLine(page, "Tyana Pass", /^Tyana Pass is the primary source /);
        const payout = wikiLine(page, "Tyana Pass", /^\*Collecting 50 Citrine's Remnants awards 5 fragments \(7 on \[\[The Steel Path\]\]\), cycling between the two types\.$/);
        if (!source || !payout || source.locator !== payout.locator) return null;
        const belric = route.id.startsWith("route:tyana-fragment/0/");
        const expected = belric ? "Belric Crystal Fragment" : "Rania Crystal Fragment";
        return identity.gamePath === `/Lotus/Types/Items/MiscItems/LastWishItems/${belric ? "Blue" : "Red"}Crystal`
            && same(expected, identity.displayName) && same(expected, route.rewardAlias.value)
            ? material({ ...source, excerpt: `${source.excerpt}\n${payout.excerpt}` }, identity, route, "Tyana Pass") : null;
    }
    if (route.sourceId === "data:vendor/baro-ki-teer/void-surplus" && route.id === "route:void-surplus/nobilis-signa"
        && identity.gamePath === "/Lotus/Upgrades/Skins/Crowns/KiTeerSignaCrown") {
        const { chance } = route;
        if (chance.kind !== "conditional" || !sameChance(chance.value, .05) || chance.semantics !== "independent-roll"
            || chance.trigger.kind !== "known" || chance.trigger.value !== 1 || chance.trigger.semantics !== "guaranteed"
            || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:credits" || route.costs[0].amount !== 50_000
            || !routeQuantity(route, 1) || !same(route.rewardAlias.value.replace("’", "'"), "Ki'Teer Nobilis Signa")) return null;
        const page = exactWiki(corpus, "Void Surplus");
        const source = wikiLine(page, "Lead", /^The '''Void Surplus''' is a lootbox sold by \[\[Baro Ki'Teer\]\] for \{\{cc\|50,000\}\} once per visit\.$/);
        const payout = wikiLine(page, "Legendary", /^\*\{\{Cosmetic\|Ki'Teer Nobilis Signa\}\} \(5% drop rate \+ 4% per opened Void Surplus /);
        return source && payout ? material({ ...payout, excerpt: `${source.excerpt}\n${payout.excerpt}` }, identity, route, "Void Surplus", "Ki'Teer Nobilis Signa") : null;
    }
    return null;
}
