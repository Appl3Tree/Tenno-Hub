// ===== FILE: src/utils/profileImport.ts =====
// src/utils/profileImport.ts
import type { SyndicateState } from "../domain/types";
import { getEquipmentMasteryThreshold } from "../domain/catalog/masteryEquipment";
import { FULL_CATALOG } from "../domain/catalog/loadFullCatalog";
import { STAR_CHART_NODES } from "../domain/catalog/starChart/nodes";
import { getStarChartTagLocation } from "../domain/catalog/starChart/starChartTagCrosswalk";
import solNodesRaw from "../../external/warframestat-api/solNodes.json";
import { readProfileObservations, syndicatesFromObservations, type AccountObservations } from "../domain/account/profileObservations";

export type ProfileImportResult = {
    accountObservations?: AccountObservations;
    displayName: string;
    masteryRank: number | null;

    clan?: {
        name?: string;
        tier?: number;
        clanClass?: number;
        xp?: number;
    };

    syndicates: SyndicateState[];

    mastery: {
        xpByItem: Record<string, number>;
        mastered: Record<string, boolean>;
    };

    missions: {
        completesByTag: Record<string, number>;
    };

    /** Star chart node IDs derived from completed mission tags (normal mode only). */
    completedNodeIds: string[];

    /** Star chart node IDs derived from completed Steel Path mission tags (tier === 1). */
    completedSteelPathNodeIds: string[];

    challenges?: {
        progress: Record<string, number>;
        completed: Record<string, boolean>;
    };

    intrinsics?: {
        railjack: Record<string, number>;
        duviri: Record<string, number>;
    };

    /**
     * Mod/arcane counts keyed by "mods:<LotusPath>".
     * Only present when the source JSON contains a Mods array (profile viewing data).
     */
    modCounts?: Record<string, number>;

    /**
     * WarframeResetTracker task IDs that should be marked done because the
     * player has already spent the full daily cap (remaining === 0).
     * Keyed by the bucket they belong to in the reset tracker's localStorage state.
     */
    completedResetTaskIds: {
        primary_daily: string[];
        conclave_daily: string[];
    };
};

const MAX_PROFILE_IMPORT_BYTES = 25 * 1024 * 1024;
const MAX_PROFILE_ARRAY_ITEMS = 100_000;
const MAX_PROFILE_STRING_LENGTH = 512;
const profileTextEncoder = new TextEncoder();

function isUnsafeRecordKey(key: string): boolean {
    return (
        key === "__proto__" ||
        key === "constructor" ||
        key === "prototype" ||
        key === "toString" ||
        key === "valueOf"
    );
}

function assertProfileInputByteLimit(raw: string): void {
    if (
        raw.length > MAX_PROFILE_IMPORT_BYTES ||
        (raw.length > Math.floor(MAX_PROFILE_IMPORT_BYTES / 3) &&
            profileTextEncoder.encode(raw).byteLength > MAX_PROFILE_IMPORT_BYTES)
    ) {
        throw new Error("Profile import exceeds the 25 MiB size limit.");
    }
}

function challengeStateFromObservations(observations: AccountObservations): ProfileImportResult["challenges"] {
    if (!observations.challenges) return undefined;
    const progress: Record<string, number> = {};
    const completed: Record<string, boolean> = {};
    for (const row of observations.challenges.slice(0, MAX_PROFILE_ARRAY_ITEMS)) {
        if (!row.id || row.id.length > MAX_PROFILE_STRING_LENGTH || isUnsafeRecordKey(row.id)) continue;
        if (row.progress !== undefined) progress[row.id] = row.progress;
        if (row.completed !== undefined) completed[row.id] = row.completed;
    }
    return { progress, completed };
}

function isObject(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === "object" && !Array.isArray(v);
}

function clampInt(n: unknown, fallback: number): number {
    const v = typeof n === "number" ? n : Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.max(0, Math.floor(v));
}

function getResultRoot(payload: unknown): Record<string, unknown> {
    // Most responses are { Results: [ { ... } ] }
    if (isObject(payload) && Array.isArray(payload.Results) && payload.Results.length > 0) {
        return isObject(payload.Results[0]) ? payload.Results[0] : {};
    }
    return isObject(payload) ? payload : {};
}

function addXp(
    xpByItem: Record<string, number>,
    itemType: unknown,
    xp: unknown
): void {
    if (typeof itemType !== "string" || itemType.length > MAX_PROFILE_STRING_LENGTH) return;
    const trimmedKey = itemType.trim();
    if (!trimmedKey || isUnsafeRecordKey(itemType) || isUnsafeRecordKey(trimmedKey)) return;

    if (typeof xp !== "number" || !Number.isSafeInteger(xp) || xp < 0) return;
    const v = xp;

    const key = itemType;
    const next = Math.max(0, Math.floor(v));
    const prev = Object.hasOwn(xpByItem, key) ? xpByItem[key] : undefined;

    xpByItem[key] = typeof prev === "number" ? Math.max(prev, next) : next;
}

function addXpFromEntries(
    xpByItem: Record<string, number>,
    entries: unknown,
    pathKey: "type" | "uniqueName" | "ItemType" = "type",
    xpKey: "xp" | "XP" = "xp"
): void {
    if (!Array.isArray(entries)) return;
    for (const entry of entries.slice(0, MAX_PROFILE_ARRAY_ITEMS)) {
        if (!isObject(entry)) continue;
        addXp(xpByItem, entry[pathKey], entry[xpKey]);
    }
}

function computeMastered(xpByItem: Record<string, number>): Record<string, boolean> {
    const mastered: Record<string, boolean> = {};
    for (const [path, xp] of Object.entries(xpByItem)) {
        const threshold = getEquipmentMasteryThreshold(path);
        if (threshold !== undefined) mastered[path] = xp >= threshold;
    }
    return mastered;
}

function tryExtractJsonFromHtml(raw: string): string | null {
    // When saved from the browser, the JSON is typically embedded in an HTML document.
    // In your sample, the JSON begins at {"Results"... and ends right before the next "<".
    const start = raw.indexOf('{"Results"');
    if (start < 0) {
        return null;
    }

    const end = raw.indexOf("<", start);
    if (end < 0) {
        // If we can't find a "<", fall back to the remainder (may still be valid JSON).
        return raw.slice(start).trim();
    }

    const candidate = raw.slice(start, end).trim();
    if (!candidate.startsWith("{")) {
        return null;
    }
    return candidate;
}

/**
 * Maps Warframe profile mission tags (e.g. "SolNode21", "SettlementNode1",
 * "EarthToMarsJunction") to our internal star chart node IDs.
 *
 * The profile API does NOT return full Lotus paths — it returns the short tag
 * strings used in the game's solNodes data.
 */
function normalizeChartLookupToken(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

const VALID_STAR_CHART_NODE_IDS = new Set<string>(STAR_CHART_NODES.map((node) => node.id));

const SYSTEM_NAME_TO_PLANET_ID: Record<string, string> = {
    mercury: "planet:mercury",
    venus: "planet:venus",
    earth: "planet:earth",
    mars: "planet:mars",
    deimos: "planet:deimos",
    phobos: "planet:phobos",
    ceres: "planet:ceres",
    jupiter: "planet:jupiter",
    europa: "planet:europa",
    saturn: "planet:saturn",
    uranus: "planet:uranus",
    neptune: "planet:neptune",
    pluto: "planet:pluto",
    sedna: "planet:sedna",
    eris: "planet:eris",
    erismortem: "planet:eris",
    void: "region:void",
    lua: "region:lua",
    kuvafortress: "region:kuva_fortress",
    zariman: "region:zariman",
    duviri: "region:duviri",
    hollvania: "region:hollvania",
    darkrefractorydeimos: "region:dark_refractory_deimos",
    fornax: "region:tau_fornax",
    perita: "region:tau_perita",
    earthproxima: "region:earth_proxima",
    venusproxima: "region:venus_proxima",
    saturnproxima: "region:saturn_proxima",
    neptuneproxima: "region:neptune_proxima",
    plutoproxima: "region:pluto_proxima",
    veil: "region:veil_proxima",
    veilproxima: "region:veil_proxima",
};

const NODE_ID_BY_SYSTEM_AND_NAME = new Map<string, string>();
for (const node of STAR_CHART_NODES) {
    // Extra and mission-reward rows are never display-name import targets.
    // Cache-only DE missions are valid canonical nodes and must remain
    // resolvable when no non-cache twin exists (Cervantes, Terminus, etc.).
    if (node.id.includes("-(extra)") || /\(mission rewards\)$/i.test(node.name)) continue;
    for (const label of node.sourceName ? [node.name, node.sourceName] : [node.name]) {
        const baseName = normalizeChartLookupToken(label.replace(/\s*\([^)]+\)\s*$/, ""));
        const key = `${node.planetId}::${baseName}`;
        const existing = NODE_ID_BY_SYSTEM_AND_NAME.get(key);
        if (!existing || (existing.includes("-(caches)") && !node.id.includes("-(caches)"))) NODE_ID_BY_SYSTEM_AND_NAME.set(key, node.id);
    }
}

function resolveNodeIdFromDisplayLabel(label: string): string | null {
    if (label.length > MAX_PROFILE_STRING_LENGTH) return null;
    const match = label.trim().match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (!match) return null;
    const nodeToken = normalizeChartLookupToken(match[1]);
    const systemToken = normalizeChartLookupToken(match[2]);
    const planetId = Object.hasOwn(SYSTEM_NAME_TO_PLANET_ID, systemToken)
        ? SYSTEM_NAME_TO_PLANET_ID[systemToken]
        : undefined;
    if (!planetId || !nodeToken) return null;
    return NODE_ID_BY_SYSTEM_AND_NAME.get(`${planetId}::${nodeToken}`) ?? null;
}

const CURATED_MISSION_TAG_ALIASES: Record<string, string> = {
    // Junctions — current & historical profile tags mapped to canonical Star Chart IDs
    VenusToMercuryJunction: "node:junction_mercury_venus",
    EarthToVenusJunction: "node:junction_venus_earth",
    EarthToMarsJunction: "node:junction_earth_mars",
    MarsToPhobosJunction: "node:junction_mars_phobos",
    MarsToCeresJunction: "node:junction_mars_ceres",
    CeresToJupiterJunction: "node:junction_ceres_jupiter",
    DeimosToJupiterJunction: "node:junction_ceres_jupiter",
    JupiterToEuropaJunction: "node:junction_jupiter_europa",
    EuropaToSaturnJunction: "node:junction_europa_saturn",
    JupiterToSaturnJunction: "node:junction_europa_saturn",
    SaturnToUranusJunction: "node:junction_saturn_uranus",
    UranusToNeptuneJunction: "node:junction_uranus_neptune",
    NeptuneToPlutoJunction: "node:junction_neptune_pluto",
    PlutoToErisJunction: "node:junction_pluto_sedna",
    PlutoToSednaJunction: "node:junction_sedna_eris",
    ErisToSednaJunction: "node:junction_sedna_eris",
    SednaToErisJunction: "node:junction_pluto_sedna",
    // TauNode tags (Tau System missions)
    TauNode102: "node:mr/fornax/assassination",
    TauNode104: "node:mr/fornax/void-cascade",
    TauNode112: "node:mr/fornax/mayhem",
    TauNode120: "node:mr/fornax/racket",
    TauNode122: "node:mr/fornax/spy",
    TauNode124: "node:mr/fornax/survival",
    TauNode151: "node:mr/perita/olivine",
    TauNode152: "node:mr/perita/ooid",
    TauNode153: "node:mr/perita/garnet",
    TauNode154: "node:mr/perita/silica",
    TauNode155: "node:mr/perita/coral",
    TauNode156: "node:mr/perita/basalt",
    // Railjack Proxima CrewBattleNode5xx tags
    CrewBattleNode501: "node:mr/saturn/mordo-cluster",
    CrewBattleNode502: "node:mr/earth/sover-strait",
    CrewBattleNode503: "node:mr/venus/bifrost-echo",
    CrewBattleNode504: "node:mr/neptune/arva-vector",
    CrewBattleNode505: "node:mr/veil/ruse-war-field",
    CrewBattleNode509: "node:mr/earth/iota-temple",
    CrewBattleNode510: "node:mr/veil/gian-point",
    CrewBattleNode511: "node:mr/venus/beacon-shield-ring",
    CrewBattleNode512: "node:mr/venus/orvin-haarc",
    CrewBattleNode513: "node:mr/venus/vesper-strait",
    CrewBattleNode514: "node:mr/venus/falling-glory",
    CrewBattleNode515: "node:mr/venus/luckless-expanse",
    CrewBattleNode516: "node:mr/neptune/nu-gua-mines",
    CrewBattleNode518: "node:mr/earth/ogal-cluster",
    CrewBattleNode519: "node:mr/earth/korms-belt",
    CrewBattleNode521: "node:mr/neptune/enkidu-ice-drifts",
    CrewBattleNode522: "node:mr/earth/bendar-cluster",
    CrewBattleNode523: "node:mr/neptune/mammons-prospect",
    CrewBattleNode524: "node:mr/neptune/sovereign-grasp",
    CrewBattleNode525: "node:mr/neptune/brom-cluster",
    CrewBattleNode526: "node:mr/pluto/khufu-envoy",
    CrewBattleNode527: "node:mr/pluto/seven-sirens",
    CrewBattleNode528: "node:mr/pluto/obol-crossing",
    CrewBattleNode529: "node:mr/pluto/profit-margin",
    CrewBattleNode530: "node:mr/saturn/kasios-rest",
    CrewBattleNode531: "node:mr/pluto/fentons-field",
    CrewBattleNode533: "node:mr/saturn/nodo-gap",
    CrewBattleNode534: "node:mr/saturn/lupal-pass",
    CrewBattleNode535: "node:mr/saturn/vand-cluster",
    CrewBattleNode536: "node:mr/pluto/peregrine-axis",
    CrewBattleNode538: "node:mr/veil/calabash",
    CrewBattleNode539: "node:mr/veil/numina",
    CrewBattleNode540: "node:mr/veil/arc-silver",
    CrewBattleNode541: "node:mr/veil/erato",
    CrewBattleNode542: "node:mr/veil/lu-yan",
    CrewBattleNode543: "node:mr/veil/sabmir-cloud",
    CrewBattleNode550: "node:mr/veil/nsu-grid",
    CrewBattleNode551: "node:mr/veil/galanens-grave",
    CrewBattleNode552: "node:mr/veil/rya",
    CrewBattleNode553: "node:mr/veil/flexa",
    CrewBattleNode554: "node:mr/veil/h-2-cloud",
    CrewBattleNode555: "node:mr/veil/r-9-cloud",
    // Existing profile hub tags.
    CetusHub4: "node:hub/earth/cetus",
    ZarimanHub: "node:hub/zariman/chrysalith",
    SolarisUnitedHub1: "node:hub/venus/fortuna",
    DeimosHub: "node:hub/deimos/necralisk",
    // Verified DE ExportRegions mission tags and canonical hub identities.
    EventNode763: "node:mr/neptune/the-index-endurance",
    SolNode701: "node:mr/eris/jordas-golem",
    SolNode705: "node:mr/eris/mutalist-alad-v",
    SolNode723: "node:mr/uranus/brutus",
    SolNode234: "node:hub/zariman/dormizone",
    SolNode239: "node:mr/venus/vesper-relay",
    NokkoColony: "node:mr/venus/deepmines",
    EntratiLabHub: "node:hub/deimos/sanctum-anatomica",
    "1999Hub": "node:hub/hollvania/central-mall",
    EarthHUB: "node:hub/earth/strata-relay",
    IronwakeHUB3: "node:hub/earth/iron-wake",
    MercuryHUB: "node:hub/mercury/larunda-relay",
    TradeHUB1: "node:hub/mars/maroos-bazaar",
    SaturnHUB: "node:hub/saturn/kronia-relay",
    PlutoHUB: "node:hub/pluto/orcus-relay",
    JadeShadows2HUB: "node:hub/uranus-proxima/pontis-tower",
    CrewBattleNode556: "node:mr/earth/free-flight",
    CrewBattleNode560: "node:mr/uranus-proxima/the-kuva-wytch",
    CrewBattleNode561: "node:mr/uranus-proxima/scorias-angel",
    SolNode801: "node:mr/sanctuary/sanctuary-onslaught",
    SolNode802: "node:mr/sanctuary/elite-sanctuary-onslaught",
};

const SOL_NODE_TO_NODE_ID: Record<string, string> = (() => {
    const map: Record<string, string> = {};

    // 1. Authoritative solNodes.json display names ("Node (Planet)") matched strictly to valid STAR_CHART_NODES
    for (const [tag, info] of Object.entries(solNodesRaw as Record<string, { value?: string }>)) {
        if (!info || typeof info.value !== "string") continue;
        const resolved = resolveNodeIdFromDisplayLabel(info.value);
        if (resolved && VALID_STAR_CHART_NODE_IDS.has(resolved)) {
            map[tag] = resolved;
        }
    }

    // 2. Curated Junction, Tau, Railjack Proxima, and Hub aliases (strictly validated against STAR_CHART_NODES)
    for (const [tag, nodeId] of Object.entries(CURATED_MISSION_TAG_ALIASES)) {
        if (VALID_STAR_CHART_NODE_IDS.has(nodeId)) {
            map[tag] = nodeId;
        }
    }

    return map;
})();

export function missionTagToNodeId(tag: string, nodeDisplayName?: string): string | null {
    if (tag.length > MAX_PROFILE_STRING_LENGTH || isUnsafeRecordKey(tag)) return null;
    const canonical = getStarChartTagLocation(tag);
    if (canonical) return canonical.nodeId;
    const baseTag = tag.endsWith("_HM") ? tag.slice(0, -3) : tag;
    const direct = Object.hasOwn(SOL_NODE_TO_NODE_ID, baseTag) ? SOL_NODE_TO_NODE_ID[baseTag] : undefined;
    if (direct) return direct;

    // Legacy fallback: full Lotus path format (older API responses)
    const solarMatch = tag.match(/\/Lotus\/Missions\/SolarMap\/([^/]+)\/([^/]+)/);
    if (solarMatch) {
        const planet = normalizePlanetSegment(solarMatch[1]);
        const node = normalizeNodeSegment(solarMatch[2]);
        const candidate = `node:mr/${planet}/${node}`;
        return VALID_STAR_CHART_NODE_IDS.has(candidate) ? candidate : null;
    }
    const proxMatch = tag.match(/\/Lotus\/Missions\/Railjack\/([^/]+)\/([^/]+)/);
    if (proxMatch) {
        const regionRaw = proxMatch[1].replace(/Proxima$/, "");
        const planet = normalizePlanetSegment(regionRaw);
        const node = normalizeNodeSegment(proxMatch[2]);
        const candidate = `node:mr/${planet}/${node}`;
        return VALID_STAR_CHART_NODE_IDS.has(candidate) ? candidate : null;
    }

    if (nodeDisplayName) {
        return resolveNodeIdFromDisplayLabel(nodeDisplayName);
    }

    return null;
}

/** Map special planet name segments to their canonical node-path form. */
const PLANET_SEGMENT_MAP: Record<string, string> = {
    kuvafortress: "kuva-fortress",
    deimossector: "deimos",
    cambionrift: "deimos",
    holdfastnavy: "zariman",
    // Zariman: /Lotus/Missions/SolarMap/HoldfastNavy/<node>
};

function normalizePlanetSegment(raw: string): string {
    const lower = raw.toLowerCase();
    return (Object.hasOwn(PLANET_SEGMENT_MAP, lower) ? PLANET_SEGMENT_MAP[lower] : undefined) ?? lower.replace(/\s+/g, "-");
}

function normalizeNodeSegment(raw: string): string {
    // CamelCase → kebab-case, lowercase, strip apostrophes
    return raw
        .replace(/([a-z])([A-Z])/g, "$1-$2")
        .toLowerCase()
        .replace(/['\u2019]/g, "")
        .replace(/\s+/g, "-");
}

export function parseProfileViewingData(inputText: string): ProfileImportResult {
    const rawInput = String(inputText ?? "");
    assertProfileInputByteLimit(rawInput);
    const trimmed = rawInput.trim();

    let jsonText = trimmed;

    // If this looks like HTML, attempt extraction.
    if (trimmed.startsWith("<") || trimmed.toLowerCase().includes("<!doctype")) {
        const extracted = tryExtractJsonFromHtml(trimmed);
        if (!extracted) {
            throw new Error("HTML profile file detected but JSON could not be extracted.");
        }
        jsonText = extracted;
    }

    let payload: unknown;
    try {
        payload = JSON.parse(jsonText);
    } catch {
        // Second attempt: if user pasted a mixed blob, try extraction anyway.
        const extracted = tryExtractJsonFromHtml(trimmed);
        if (!extracted) {
            throw new Error("Invalid JSON (and no extractable JSON block found).");
        }
        payload = JSON.parse(extracted);
    }

    const root = getResultRoot(payload);

    const displayNameRaw = root?.DisplayName;
    const playerLevelRaw = root?.PlayerLevel;

    // Strip all non-printable / invisible characters from the display name.
    // The Warframe API sometimes appends trailing garbage bytes that survive JSON
    // parsing as Unicode escapes. We strip C0/C1 controls, zero-width chars,
    // BOM, replacement chars, and private-use area characters, then keep only
    // characters with a visible rendering (letters, numbers, marks, punctuation,
    // symbols, and separators per Unicode categories).
    const displayName = typeof displayNameRaw === "string"
        ? displayNameRaw
            .slice(0, MAX_PROFILE_STRING_LENGTH)
            // First pass: explicit known problem chars
            // eslint-disable-next-line no-control-regex -- Remove control characters from imported names.
            .replace(/[\x00-\x1F\x7F\x80-\x9F\u200B-\u200F\u2028-\u202F\uFEFF\uFFFD\uFFFE]/g, "")
            // Second pass: private-use area (E000-F8FF, F0000-FFFFF, 100000-10FFFF)
            .replace(/[\uE000-\uF8FF]/g, "")
            // Third pass: keep only printable Unicode (letters, numbers, marks, punctuation, symbols, spaces)
            .replace(/[^\p{L}\p{N}\p{M}\p{P}\p{S}\p{Zs}]/gu, "")
            .trim()
        : "";
    const masteryRank = typeof playerLevelRaw === "number" && Number.isFinite(playerLevelRaw) ? clampInt(playerLevelRaw, 0) : null;

    const clan = {
        name: typeof root?.GuildName === "string" && root.GuildName.length <= MAX_PROFILE_STRING_LENGTH ? root.GuildName : undefined,
        tier: typeof root?.GuildTier === "number" && Number.isFinite(root.GuildTier) ? clampInt(root.GuildTier, 0) : undefined,
        clanClass: typeof root?.GuildClass === "number" && Number.isFinite(root.GuildClass) ? clampInt(root.GuildClass, 0) : undefined,
        xp: typeof root?.GuildXp === "number" && Number.isFinite(root.GuildXp) ? clampInt(root.GuildXp, 0) : undefined
    };

    const accountObservations = readProfileObservations(root, isObject(payload) ? payload.Stats : undefined, "warframe-profile");
    const syndicates = syndicatesFromObservations(accountObservations.affiliations);

    // Missions: root.Missions: [{ Tag, Completes, Tier? }]
    // Warframe stores ONE record per Tag; Tier === 1 upgrades the record when
    // Steel Path is also cleared (implying Normal Star Chart completion too).
    const completesByTag: Record<string, number> = {};
    const completedNodeIdSet = new Set<string>();
    const completedSteelPathNodeIdSet = new Set<string>();
    if (Array.isArray(root?.Missions)) {
        for (const m of root.Missions.slice(0, MAX_PROFILE_ARRAY_ITEMS)) {
            if (!isObject(m)) continue;
            const tag = typeof m.Tag === "string" && m.Tag.length <= MAX_PROFILE_STRING_LENGTH ? m.Tag : "";
            if (!tag || isUnsafeRecordKey(tag)) continue;
            if (typeof m.Completes !== "number" || !Number.isSafeInteger(m.Completes) || m.Completes < 0) continue;
            const completes = m.Completes;
            completesByTag[tag] = completes;

            if (completes > 0) {
                const nodeId = missionTagToNodeId(tag);
                if (nodeId) {
                    if (tag.endsWith("_HM") || (typeof m.Tier === "number" && m.Tier >= 1)) {
                        completedNodeIdSet.add(nodeId);
                        completedSteelPathNodeIdSet.add(nodeId);
                    } else if (m.Tier === undefined || m.Tier === 0) {
                        completedNodeIdSet.add(nodeId);
                    }
                }
            }
        }
    }
    const completedNodeIds = Array.from(completedNodeIdSet);
    const completedSteelPathNodeIds = Array.from(completedSteelPathNodeIdSet);

    // Mastery XP: LoadOutInventory.* arrays contain { ItemType, XP }.
    // In the Warframe API the inventory is nested inside Results[0] (= root),
    // but some older/alternate response shapes put it at the top-level payload.
    // Try root first, then fall back to the payload root.
    const xpByItem: Record<string, number> = {};
    const inv = isObject(root?.LoadOutInventory) ? root.LoadOutInventory
        : isObject(payload) && isObject(payload.LoadOutInventory) ? payload.LoadOutInventory
        : null;

    if (inv) {
        let totalXpEntries = 0;
        for (const v of Object.values(inv).slice(0, 256)) {
            if (!Array.isArray(v)) continue;
            for (const e of v) {
                if (totalXpEntries >= MAX_PROFILE_ARRAY_ITEMS) break;
                totalXpEntries += 1;
                if (!isObject(e)) continue;
                addXp(xpByItem, e.ItemType, e.XP);
            }
            if (totalXpEntries >= MAX_PROFILE_ARRAY_ITEMS) break;
        }
    }

    const mastery = {
        xpByItem,
        mastered: computeMastered(xpByItem)
    };

    // Challenges: root.ChallengeProgress: [{ Name: "Apply4Mods", Progress: 1 }, ...]
    // NOTE: The API returns SHORT names (e.g. "Apply4Mods"), NOT full Lotus paths.
    // The uniqueName in challenges.json is always "/Lotus/Types/Challenges/<ShortName>".
    // There is no "Completed" field — completion is inferred from progress >= requiredCount,
    // or progress > 0 for challenges without a required count.
    // Keep reported progress and explicit completion. The challenge catalog supplies thresholds in the UI.
    const challengesResult = challengeStateFromObservations(accountObservations);

    // Intrinsics: root.PlayerSkills: { LPS_PILOTING: 5, LPS_COMMAND: 7, ... }
    // NOTE: The API uses "LPS_" prefix (Level Per Skill), NOT "STYPE_".
    // "LPP_SPACE" and "LPP_DRIFTER" are the total point pools (not individual skill levels).
    let intrinsicsResult: ProfileImportResult["intrinsics"];
    if (isObject(root?.PlayerSkills)) {
        const railjackKeys = new Set([
            "LPS_PILOTING", "LPS_GUNNERY", "LPS_ENGINEERING", "LPS_TACTICAL", "LPS_COMMAND"
        ]);
        // Preserve the legacy Agility field in imported snapshots, but only the
        // four released disciplines are counted/displayed as active Intrinsics.
        const duviriKeys: Record<string, true> = {
            LPS_DRIFT_RIDING: true, LPS_DRIFT_OPPORTUNITY: true, LPS_DRIFT_COMBAT: true,
            LPS_DRIFT_ENDURANCE: true, LPS_DRIFT_AGILITY: true,
        };
        const railjack: Record<string, number> = {};
        const duviri: Record<string, number> = {};
        for (const [key, val] of Object.entries(root.PlayerSkills)) {
            if (typeof val !== "number" || !Number.isSafeInteger(val) || val < 0 || val > 10) continue;
            const rank = val;
            if (railjackKeys.has(key)) railjack[key] = rank;
            else if (Object.hasOwn(duviriKeys, key)) duviri[key] = rank;
        }
        if (Object.keys(railjack).length > 0 || Object.keys(duviri).length > 0) {
            intrinsicsResult = { railjack, duviri };
        }
    }

    // Preserve explicit counts. Missing or invalid quantities do not establish ownership.
    let modCountsResult: Record<string, number> | undefined;
    if (Array.isArray(root?.Mods)) {
        const counts: Record<string, number> = {};
        for (const m of root.Mods.slice(0, MAX_PROFILE_ARRAY_ITEMS)) {
            if (!isObject(m)) continue;
            const itemType = typeof m.ItemType === "string" && m.ItemType.length <= MAX_PROFILE_STRING_LENGTH ? m.ItemType : "";
            if (!itemType || isUnsafeRecordKey(itemType)) continue;
            if (typeof m.ItemCount !== "number" || !Number.isSafeInteger(m.ItemCount) || m.ItemCount < 0) continue;
            // A stacked veiled Riven is a template, distinct from an individually rolled Riven.
            const rivenId = `rivens:${itemType}`;
            const id = itemType === "/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod"
                && Object.hasOwn(FULL_CATALOG.recordsById, rivenId) ? rivenId : `mods:${itemType}`;
            counts[id] = m.ItemCount;
        }
        if (Object.keys(counts).length > 0) modCountsResult = counts;
    }

    return {
        accountObservations,
        displayName,
        masteryRank,
        clan,
        syndicates,
        mastery,
        missions: {
            completesByTag
        },
        completedNodeIds,
        completedSteelPathNodeIds,
        challenges: challengesResult,
        intrinsics: intrinsicsResult,
        modCounts: modCountsResult,
        completedResetTaskIds: { primary_daily: [], conclave_daily: [] },
    };
}

export function parseProfileImportText(inputText: string): ProfileImportResult {
    const rawInput = String(inputText ?? "");
    assertProfileInputByteLimit(rawInput);
    const trimmed = rawInput.trim();
    if (!trimmed) {
        throw new Error("No profile data provided.");
    }

    if (trimmed.startsWith("<") || trimmed.toLowerCase().includes("<!doctype")) {
        return parseProfileViewingData(trimmed);
    }

    let payload: unknown;
    try {
        payload = JSON.parse(trimmed);
    } catch {
        return parseProfileViewingData(trimmed);
    }

    const looksLikeViewingData = isObject(payload) && (
        Array.isArray(payload.Results) ||
        isObject(payload.LoadOutInventory) ||
        typeof payload.DisplayName === "string" ||
        typeof payload.PlayerLevel !== "undefined"
    );

    const looksLikeWsApi = isObject(payload) && (
        typeof payload.displayName === "string" ||
        isObject(payload.loadout) ||
        Array.isArray(payload.xpInfo) ||
        Array.isArray(payload.syndicates) ||
        Array.isArray(payload.missions)
    );

    if (looksLikeViewingData) return parseProfileViewingData(trimmed);
    if (looksLikeWsApi) return parseWarframeStatApiProfile(payload);

    return parseProfileViewingData(trimmed);
}

// ---------------------------------------------------------------------------
// warframestat.us profile API parser
// Handles the flat JSON returned by https://api.warframestat.us/profile/{id}
// which is a completely different shape from the Warframe content server format.
// ---------------------------------------------------------------------------

/**
 * Maps warframestat.us syndicate name strings (both friendly names and internal
 * tag names) to canonical syndicate IDs used by this app.
 * All lookups are done lowercase.
 */
export function parseWarframeStatApiProfile(json: unknown): ProfileImportResult {
    if (!isObject(json)) {
        throw new Error("warframestat.us profile API returned unexpected data (not an object).");
    }

    // ── Basic player info ───────────────────────────────────────────────────
    const rawName = typeof json.displayName === "string" ? json.displayName.slice(0, MAX_PROFILE_STRING_LENGTH) : "";
    const displayName = rawName
        // eslint-disable-next-line no-control-regex -- Remove control characters from imported names.
        .replace(/[\x00-\x1F\x7F\x80-\x9F\u200B-\u200F\u2028-\u202F\uFEFF\uFFFD\uFFFE]/g, "")
        .replace(/[\uE000-\uF8FF]/g, "")
        .replace(/[^\p{L}\p{N}\p{M}\p{P}\p{S}\p{Zs}]/gu, "")
        .trim();

    const masteryRank = typeof json.masteryRank === "number" && Number.isFinite(json.masteryRank)
        ? clampInt(json.masteryRank, 0)
        : null;

    // ── Clan ────────────────────────────────────────────────────────────────
    const clan: ProfileImportResult["clan"] = {};
    if (typeof json.guildName === "string" && json.guildName && json.guildName.length <= MAX_PROFILE_STRING_LENGTH) {
        clan.name = json.guildName;
    }
    if (typeof json.guildTier === "number" && Number.isFinite(json.guildTier)) {
        clan.tier = clampInt(json.guildTier, 0);
    }
    if (typeof json.guildClass === "number" && Number.isFinite(json.guildClass)) {
        clan.clanClass = clampInt(json.guildClass, 0);
    }
    if (typeof json.guildXp === "number" && Number.isFinite(json.guildXp)) {
        clan.xp = clampInt(json.guildXp, 0);
    }

    // ── XP / Mastery ────────────────────────────────────────────────────────
    const xpByItem: Record<string, number> = {};
    if (Array.isArray(json.xpInfo)) {
        addXpFromEntries(xpByItem, json.xpInfo, "type", "xp");
    }

    const loadout = isObject(json.loadout) ? json.loadout : null;
    if (loadout) {
        // Newer warframestat.us profile responses expose mastery XP here.
        addXpFromEntries(xpByItem, loadout.xpInfo, "uniqueName", "xp");

        // Fallback: some payloads only expose XP on the loadout item arrays.
        for (const value of Object.values(loadout).slice(0, 256)) {
            if (!Array.isArray(value)) continue;
            addXpFromEntries(xpByItem, value, "uniqueName", "xp");
        }
    }
    const mastery = {
        xpByItem,
        mastered: computeMastered(xpByItem)
    };

    // ── Missions / Star Chart ───────────────────────────────────────────────
    // Warframe stores one entry per nodeKey; tier === 1 means Steel Path is
    // cleared in addition to Normal mode (there is no duplicate tier === 0 row).
    const completesByTag: Record<string, number> = {};
    const completedNodeIdSet = new Set<string>();
    const completedSteelPathNodeIdSet = new Set<string>();
    if (Array.isArray(json.missions)) {
        for (const m of json.missions.slice(0, MAX_PROFILE_ARRAY_ITEMS)) {
            if (!isObject(m)) continue;
            const rawNodeKey = typeof m.nodeKey === "string"
                ? m.nodeKey
                : typeof m.tag === "string"
                    ? m.tag
                    : typeof m.type === "string"
                        ? m.type
                        : "";
            const nodeKey = rawNodeKey.length <= MAX_PROFILE_STRING_LENGTH && !isUnsafeRecordKey(rawNodeKey) ? rawNodeKey : "";
            const nodeName = typeof m.node === "string" && m.node.length <= MAX_PROFILE_STRING_LENGTH ? m.node : undefined;
            if (!nodeKey && !nodeName) continue;
            const completes = typeof m.completes === "number" && Number.isSafeInteger(m.completes) && m.completes >= 0
                ? m.completes
                : 1;
            if (nodeKey) completesByTag[nodeKey] = completes;
            const isCompleted = typeof m.completes === "number" ? m.completes > 0 : true;
            if (!isCompleted) continue;
            const nodeId = missionTagToNodeId(nodeKey, nodeName);
            if (!nodeId) continue;
            if (nodeKey.endsWith("_HM") || (typeof m.tier === "number" && m.tier >= 1)) {
                completedNodeIdSet.add(nodeId);
                completedSteelPathNodeIdSet.add(nodeId);
            } else if (m.tier === undefined || m.tier === 0) {
                completedNodeIdSet.add(nodeId);
            }
        }
    }
    const completedNodeIds = Array.from(completedNodeIdSet);
    const completedSteelPathNodeIds = Array.from(completedSteelPathNodeIdSet);

    const accountObservations = readProfileObservations(json, undefined, "warframestat");
    const syndicates = syndicatesFromObservations(accountObservations.affiliations);

    // ── Challenges ──────────────────────────────────────────────────────────
    const challengesResult = challengeStateFromObservations(accountObservations);

    // ── Intrinsics ──────────────────────────────────────────────────────────
    // warframestat.us uses flat lowercase keys (piloting, gunnery, ...) rather
    // than the LPS_PILOTING keys from the Warframe content server.
    let intrinsicsResult: ProfileImportResult["intrinsics"];
    if (isObject(json.intrinsics)) {
        const intr = json.intrinsics;
        const railjack: Record<string, number> = {};
        const duviri: Record<string, number> = {};

        const rjMap: Record<string, string> = {
            piloting:    "LPS_PILOTING",
            gunnery:     "LPS_GUNNERY",
            engineering: "LPS_ENGINEERING",
            tactical:    "LPS_TACTICAL",
            command:     "LPS_COMMAND",
        };
        const dvMap: Record<string, string> = {
            riding:      "LPS_DRIFT_RIDING",
            opportunity: "LPS_DRIFT_OPPORTUNITY",
            combat:      "LPS_DRIFT_COMBAT",
            endurance:   "LPS_DRIFT_ENDURANCE",
            agility:     "LPS_DRIFT_AGILITY",
        };

        for (const [key, lpsKey] of Object.entries(rjMap)) {
            if (typeof intr[key] === "number" && Number.isSafeInteger(intr[key]) && intr[key] >= 0 && intr[key] <= 10) railjack[lpsKey] = intr[key];
        }
        for (const [key, lpsKey] of Object.entries(dvMap)) {
            if (typeof intr[key] === "number" && Number.isSafeInteger(intr[key]) && intr[key] >= 0 && intr[key] <= 10) duviri[lpsKey] = intr[key];
        }

        if (Object.keys(railjack).length > 0 || Object.keys(duviri).length > 0) {
            intrinsicsResult = { railjack, duviri };
        }
    }

    // Daily values are retained as observations. Their semantics and capture time remain unverified.
    const completedResetTaskIds: ProfileImportResult["completedResetTaskIds"] = { primary_daily: [], conclave_daily: [] };

    return {
        accountObservations,
        displayName,
        masteryRank,
        clan,
        syndicates,
        mastery,
        missions: { completesByTag },
        completedNodeIds,
        completedSteelPathNodeIds,
        challenges: challengesResult,
        intrinsics: intrinsicsResult,
        completedResetTaskIds,
    };
}
