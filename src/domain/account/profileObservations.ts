import { isNightwaveSeason, PROFILE_SYNDICATES, resolveProfileSyndicate } from "../syndicates/accountRegistry";
import type { SyndicateState } from "../types";
import { resolveChallengeIdentity } from "./challengeIdentity";
import exportEvidence from "../../data/_generated/syndicate-export-evidence.auto.json";
import {
    readEquippedHeavyObservation,
    readEquippedObservations,
    type EquippedHeavyObservation,
    type EquippedObservation,
} from "./equippedObservations";

export type AffiliationObservation = {
    tag: string;
    syndicateId?: string;
    rank?: number;
    rawStanding?: number;
    kind: "syndicate" | "nightwave" | "unknown";
};
export type MissionObservation = { tag: string; completes?: number; tier?: number };
export type StatisticRow = { type: string; values: Record<string, number> };
export type ChallengeObservation = { name: string; id?: string; progress?: number; completed?: boolean };
export const FOCUS_SCHOOLS = {
    AP_ATTACK: "Madurai", AP_DEFENSE: "Vazarin", AP_POWER: "Zenurik",
    AP_TACTIC: "Naramon", AP_WARD: "Unairu"
} as const;
export type FocusSchool = keyof typeof FOCUS_SCHOOLS;
export type ObservationProvenance = {
    source: "warframe-profile" | "warframestat" | "alecaframe" | "unknown";
    /** Time the file was imported, which may differ from its capture time. */
    importedAt?: string;
};
export type AccountObservations = {
    source: "warframe-profile" | "warframestat" | "alecaframe";
    importedAt: string;
    provenance?: Record<string, ObservationProvenance>;
    accountId?: string;
    focusSchool?: FocusSchool;
    metadata?: { createdAt?: string; allianceId?: string | null; unlockedOperator?: boolean; unlockedAlignment?: boolean; alignmentValue?: number; wisdom?: number;
        guildId?: string; platformNames?: string[]; deathMarks?: string[]; deathSquadable?: boolean;
        harvestable?: boolean; titleType?: string; statisticsGuildName?: string;
        presetName?: string; xpCacheExpiryDate?: string };
    affiliations?: AffiliationObservation[];
    dailyAllowances?: Record<string, number>;
    dailyAllowancesImportedAt?: Record<string, string>;
    missions?: MissionObservation[];
    challenges?: ChallengeObservation[];
    intrinsicPools?: Record<string, number>;
    equipped?: EquippedObservation[];
    heavyEquipped?: EquippedHeavyObservation;
    statisticsPresent?: Array<"totals" | "equipment" | "enemies" | "scans" | "abilities" | "missions" | "pvp" | "races">;
    statistics?: {
        totals: Record<string, number>;
        equipment: StatisticRow[];
        enemies: StatisticRow[];
        scans: StatisticRow[];
        abilities: StatisticRow[];
        missions: StatisticRow[];
        pvp: StatisticRow[];
        races: StatisticRow[];
    };
};

const MAX_OBSERVATION_BYTES = 25 * 1024 * 1024;
const MAX_OBSERVATION_ARRAY_ITEMS = 100_000;
const MAX_OBSERVATION_STRING_LENGTH = 512;
const observationEncoder = new TextEncoder();

const isPrototypeKey = (key: string): boolean =>
    key === "__proto__" || key === "constructor" || key === "prototype" || key === "toString" || key === "valueOf";

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const integer = (v: unknown): number | undefined => typeof v === "number" && Number.isSafeInteger(v) ? v : undefined;
const numeric = (v: unknown): number | undefined => typeof v === "number" && Number.isFinite(v) ? v : undefined;
const string = (v: unknown): string | undefined =>
    typeof v === "string" && v.length <= MAX_OBSERVATION_STRING_LENGTH && v.trim() ? v : undefined;
const presetLabel = (v: unknown): string | undefined => {
    if (typeof v !== "string") return undefined;
    const bounded = v.slice(0, MAX_OBSERVATION_STRING_LENGTH);
    let out = "";
    for (let i = 0; i < bounded.length; i++) {
        const c = bounded.charCodeAt(i);
        if (c >= 0x20 && !(c >= 0x7f && c <= 0x9f) && !(c >= 0xe000 && c <= 0xf8ff)) {
            out += bounded[i];
        }
    }
    const cleaned = out.trim().slice(0, 128);
    return cleaned || undefined;
};

export function readExtendedDate(value: unknown): string | undefined {
    const date = object(value) && "$date" in value ? value.$date : value;
    const raw = object(date) && typeof date.$numberLong === "string" && /^-?\d+$/.test(date.$numberLong)
        ? Number(date.$numberLong) : date;
    if (typeof raw !== "string" && (typeof raw !== "number" || !Number.isSafeInteger(raw))) return undefined;
    const parsed = new Date(raw);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined;
}

/** Keep the original coordinate even when its conversion cannot be established. */
export function readAffiliations(input: unknown, normalized = false): AffiliationObservation[] | undefined {
    if (!Array.isArray(input)) return undefined;
    const result: AffiliationObservation[] = [];
    for (const entry of input.slice(0, MAX_OBSERVATION_ARRAY_ITEMS)) {
        if (!object(entry)) continue;
        const tag = string(entry[normalized ? "name" : "Tag"]);
        if (!tag || isPrototypeKey(tag)) continue;
        const definition = resolveProfileSyndicate(tag);
        const kind = isNightwaveSeason(tag) ? "nightwave" : definition ? "syndicate" : "unknown";
        result.push({ tag, kind, syndicateId: definition?.id,
            rank: integer(entry[normalized ? "title" : "Title"]),
            rawStanding: integer(entry[normalized ? "standing" : "Standing"]) });
    }
    return result;
}

/** Convert the profile's cumulative coordinate using the published rank interval.
 * Wiki-derived Tau intervals use the same coordinate model. Reject inconsistent
 * values instead of substituting zero. The raw value remains in observations. */
export function normalizeProfileStanding(id: string, rank: number, raw: number | undefined): number | undefined {
    const definition = PROFILE_SYNDICATES.find(d => d.id === id);
    if (!definition || definition.model === "special" || raw === undefined || !Number.isSafeInteger(raw) || !Number.isSafeInteger(rank) ||
        rank < definition.minRank || rank > definition.maxRank) return undefined;
    // Simaris has no rank transitions and uses a fixed 125,000 standing capacity.
    // https://wiki.warframe.com/w/Cephalon_Simaris
    if (definition.model === "rankless") return raw >= 0 && raw <= 125_000 ? raw : undefined;
    const boundaries = exportEvidence.boundaries as Record<string, {
        titles: Array<{ level: number; minStanding: number; maxStanding: number }>
    }>;
    const evidence = Object.hasOwn(boundaries, id) ? boundaries[id] : undefined;
    if (!evidence) return undefined;
    if (rank === 0) {
        const next = evidence.titles.find(t => t.level === 1);
        const previous = evidence.titles.find(t => t.level === -1);
        if (!next) return undefined;
        return raw >= (previous?.maxStanding ?? 0) && raw <= next.minStanding ? raw : undefined;
    }
    const title = evidence.titles.find(t => t.level === rank);
    if (!title || raw < title.minStanding || raw > title.maxStanding) return undefined;
    return raw - (rank < 0 ? title.maxStanding : title.minStanding);
}

export function syndicatesFromObservations(rows: AffiliationObservation[] | undefined): SyndicateState[] {
    const result: SyndicateState[] = [];
    for (const row of rows ?? []) {
        const definition = resolveProfileSyndicate(row.tag);
        if (!definition || row.rank === undefined || row.rank < definition.minRank || row.rank > definition.maxRank) continue;
        const standing = normalizeProfileStanding(definition.id, row.rank, row.rawStanding);
        const boundaries = exportEvidence.boundaries as Record<string, { source?: string }>;
        const evidence = Object.hasOwn(boundaries, definition.id) ? boundaries[definition.id] : undefined;
        result.push({ id: definition.id, name: definition.id, rank: row.rank,
            standing, standingKnown: standing !== undefined, rawStanding: row.rawStanding,
            standingSource: standing === undefined ? undefined : definition.model === "rankless" ? "rankless-wiki" : evidence?.source?.includes("wiki.warframe.com")
                ? "wiki-coordinate" : "profile-coordinate" });
    }
    return result;
}

const totalFields = [
    "CiphersFailed", "CiphersSolved", "CipherTime", "DestroyCount", "FishCount", "Deaths", "Rating",
    "HealCount", "Income", "InvasionEventCorpusScore", "InvasionEventGrineerScore", "MeleeKills",
    "MissionsDumped", "MissionsFailed", "MissionsInterrupted", "MissionsQuit", "MissionsCompleted",
    "TimePlayedSec", "PickupCount", "PlayerLevel", "Rank", "ReviveCount", "PvpGamesPendingMask",
    "PvpPveGamesPendingMask", "FomorianEventScore", "OlliesCrashCourseScore"
];

function statisticRows(input: unknown, fields: string[]): StatisticRow[] {
    if (!Array.isArray(input)) return [];
    return input.slice(0, MAX_OBSERVATION_ARRAY_ITEMS).flatMap(entry => {
        if (!object(entry)) return [];
        const rowType = string(entry.type);
        if (!rowType || isPrototypeKey(rowType)) return [];
        const values: Record<string, number> = {};
        for (const field of fields) {
            const value = numeric(Object.hasOwn(entry, field) ? entry[field] : undefined);
            if (value !== undefined) values[field] = value;
        }
        return [{ type: rowType, values }];
    });
}

export function readProfileObservations(root: unknown, stats: unknown, source: AccountObservations["source"], now = new Date()): AccountObservations {
    if (typeof root === "string" && (root.length > MAX_OBSERVATION_BYTES || (root.length > Math.floor(MAX_OBSERVATION_BYTES / 3) && observationEncoder.encode(root).byteLength > MAX_OBSERVATION_BYTES))) {
        throw new Error("Profile observations input exceeds the 25 MiB size limit.");
    }
    const r = object(root) ? root : {};
    const snapshot: AccountObservations = { source, importedAt: now.toISOString() };
    const id = object(r.AccountId) ? string(r.AccountId.$oid) : string(r.AccountId) ?? string(r.accountId);
    if (id) snapshot.accountId = id;
    if (source !== "warframestat" && ["Created", "AllianceId", "UnlockedOperator", "UnlockedAlignment", "Alignment"].some(key => key in r)) {
        const alignment = object(r.Alignment) ? r.Alignment : {};
        snapshot.metadata = {
            createdAt: readExtendedDate(r.Created),
            allianceId: r.AllianceId === null ? null : object(r.AllianceId) ? string(r.AllianceId.$oid) : string(r.AllianceId),
            unlockedOperator: typeof r.UnlockedOperator === "boolean" ? r.UnlockedOperator : undefined,
            unlockedAlignment: typeof r.UnlockedAlignment === "boolean" ? r.UnlockedAlignment : undefined,
            alignmentValue: numeric(alignment.Alignment), wisdom: integer(alignment.Wisdom)
        };
    } else if (source === "warframestat" && ["created", "allianceId", "unlockedOperator", "unlockedAlignment", "alignment"].some(key => key in r)) {
        const alignment = object(r.alignment) ? r.alignment : {};
        snapshot.metadata = {
            createdAt: readExtendedDate(r.created),
            allianceId: r.allianceId === null ? null : string(r.allianceId),
            unlockedOperator: typeof r.unlockedOperator === "boolean" ? r.unlockedOperator : undefined,
            unlockedAlignment: typeof r.unlockedAlignment === "boolean" ? r.unlockedAlignment : undefined,
            alignmentValue: numeric(alignment.alignment), wisdom: integer(alignment.wisdom)
        };
    }
    const raw = source !== "warframestat";
    const strings = (value: unknown): string[] | undefined => Array.isArray(value)
        ? value.slice(0, 1000).flatMap(entry => typeof entry === "string" && entry.length <= MAX_OBSERVATION_STRING_LENGTH ? [entry] : []) : undefined;
    const guild = r[raw ? "GuildId" : "guildId"];
    const rawPreset = raw ? r.LoadOutPreset : r.preset;
    const extraMetadata = {
        guildId: object(guild) ? string(guild.$oid) : string(guild),
        platformNames: strings(r[raw ? "PlatformNames" : "platformNames"]),
        deathMarks: strings(r[raw ? "DeathMarks" : "deathMarks"]),
        deathSquadable: typeof r[raw ? "DeathSquadable" : "deathSquadable"] === "boolean"
            ? r[raw ? "DeathSquadable" : "deathSquadable"] as boolean : undefined,
        harvestable: typeof r[raw ? "Harvestable" : "harvestable"] === "boolean"
            ? r[raw ? "Harvestable" : "harvestable"] as boolean : undefined,
        titleType: string(r[raw ? "TitleType" : "titleType"]),
        statisticsGuildName: object(stats) ? string(stats.GuildName) : undefined,
        presetName: object(rawPreset) ? presetLabel(rawPreset.n ?? rawPreset.name) : undefined,
        xpCacheExpiryDate: readExtendedDate(r[raw ? "XpCacheExpiryDate" : "xpCacheExpiryDate"] ?? r.XpCacheExpiryDate),
    };
    if (Object.values(extraMetadata).some(value => value !== undefined)) snapshot.metadata = { ...snapshot.metadata, ...
        Object.fromEntries(Object.entries(extraMetadata).filter(([, value]) => value !== undefined)) };
    if (source === "warframe-profile") {
        const equipped = readEquippedObservations(r.LoadOutPreset, r.LoadOutInventory);
        if (equipped) snapshot.equipped = equipped;
        const heavyEquipped = readEquippedHeavyObservation(r.LoadOutPreset, r.LoadOutInventory);
        if (heavyEquipped) snapshot.heavyEquipped = heavyEquipped;
        const school = object(r.LoadOutPreset) ? r.LoadOutPreset.FocusSchool : undefined;
        if (typeof school === "string" && Object.prototype.hasOwnProperty.call(FOCUS_SCHOOLS, school))
            snapshot.focusSchool = school as FocusSchool;
    } else if (source === "warframestat") {
        const school = object(r.preset) ? r.preset.focusSchool : undefined;
        if (typeof school === "string") {
            const trimmed = school.trim();
            if (Object.prototype.hasOwnProperty.call(FOCUS_SCHOOLS, trimmed)) {
                snapshot.focusSchool = trimmed as FocusSchool;
            } else {
                const matched = (Object.entries(FOCUS_SCHOOLS) as Array<[FocusSchool, string]>).find(
                    ([, label]) => label.toLowerCase() === trimmed.toLowerCase()
                );
                if (matched) snapshot.focusSchool = matched[0];
            }
        }
        if (object(r.loadout)) {
            const loadout = r.loadout;
            const slotMap = [
                ["suits", "suit"],
                ["primary", "primary"],
                ["secondary", "secondary"],
                ["melee", "melee"],
            ] as const;
            const rows: EquippedObservation[] = [];
            for (const [key, slot] of slotMap) {
                const arr = loadout[key];
                if (!Array.isArray(arr) || arr.length === 0 || !object(arr[0])) continue;
                const entry = arr[0];
                const itemType = typeof entry.uniqueName === "string" && /^\/Lotus\/[^\s]+$/.test(entry.uniqueName)
                    ? entry.uniqueName : undefined;
                if (!itemType) continue;
                const xp = integer(entry.xp);
                const polarized = integer(entry.polarized);
                rows.push({
                    slot,
                    itemType,
                    ...(xp !== undefined && xp >= 0 ? { xp } : {}),
                    ...(polarized !== undefined && polarized >= 0 ? { polarized } : {}),
                });
            }
            if (rows.length > 0) snapshot.equipped = rows;
        }
    }
    const affiliations = readAffiliations(r[raw ? "Affiliations" : "syndicates"], !raw);
    if (affiliations) snapshot.affiliations = affiliations;
    const daily: Record<string, number> = {};
    if (raw) {
        for (const field of [...new Set(PROFILE_SYNDICATES.map(d => d.dailyField).filter((v): v is string => !!v)), "DailyFocus", "DailyAffiliationKahl"]) {
            if (!Object.hasOwn(r, field)) continue;
            const value = integer(r[field]);
            if (value !== undefined && value >= 0) daily[field] = value;
        }
    } else {
        const normalizedDailyFields: Record<string, string> = {
            daily: "DailyAffiliation", conclave: "DailyAffiliationPvp", simaris: "DailyAffiliationLibrary",
            ostron: "DailyAffiliationCetus", quills: "DailyAffiliationQuills", solaris: "DailyAffiliationSolaris",
            ventKids: "DailyAffiliationVentkids", voxSolaris: "DailyAffiliationVox", entrati: "DailyAffiliationEntrati",
            necraloid: "DailyAffiliationNecraloid", holdfasts: "DailyAffiliationZariman", cavia: "DailyAffiliationCavia",
            hex: "DailyAffiliationHex", glaive: "DailyAffiliationGlaive", taufornax: "DailyAffiliationTaufornax",
            kahl: "DailyAffiliationKahl"
        };
        for (const [key, value] of Object.entries(object(r.dailyStanding) ? r.dailyStanding : {}).slice(0, MAX_OBSERVATION_ARRAY_ITEMS)) {
            if (key.length > MAX_OBSERVATION_STRING_LENGTH || isPrototypeKey(key)) continue;
            if (integer(value) !== undefined && (value as number) >= 0) {
                const mappedKey = Object.hasOwn(normalizedDailyFields, key) ? normalizedDailyFields[key]! : key;
                if (!isPrototypeKey(mappedKey)) daily[mappedKey] = value as number;
            }
        }
        const focus = Object.hasOwn(r, "dailyFocus") ? integer(r.dailyFocus) : undefined;
        if (focus !== undefined && focus >= 0) daily.DailyFocus = focus;
    }
    if (Object.keys(daily).length) {
        snapshot.dailyAllowances = daily;
        snapshot.dailyAllowancesImportedAt = Object.fromEntries(Object.keys(daily).map(key => [key, snapshot.importedAt]));
    }
    const missions = r[raw ? "Missions" : "missions"];
    if (Array.isArray(missions)) snapshot.missions = missions.slice(0, MAX_OBSERVATION_ARRAY_ITEMS).flatMap(m => {
        if (!object(m)) return [];
        const tag = string(m[raw ? "Tag" : "nodeKey"]);
        return tag && !isPrototypeKey(tag)
            ? [{ tag, completes: integer(raw ? m.Completes : m.completes), tier: integer(raw ? m.Tier : m.tier) }]
            : [];
    });
    const challenges = r[raw ? "ChallengeProgress" : "challengeProgress"];
    if (Array.isArray(challenges)) snapshot.challenges = challenges.slice(0, MAX_OBSERVATION_ARRAY_ITEMS).flatMap(c => {
        if (!object(c)) return [];
        const name = string(c[raw ? "Name" : "name"]);
        if (!name || isPrototypeKey(name)) return [];
        const value = integer(c[raw ? "Progress" : "progress"]);
        return [{ name, id: resolveChallengeIdentity(name), progress: value !== undefined && value >= 0 ? value : undefined,
            completed: typeof c.Completed === "boolean" ? c.Completed : typeof c.completed === "boolean" ? c.completed : undefined }];
    });
    if (object(r.PlayerSkills)) {
        const pools: Record<string, number> = {};
        for (const key of ["LPP_SPACE", "LPP_DRIFTER"]) {
            const value = integer(r.PlayerSkills[key]);
            if (value !== undefined) pools[key] = value;
        }
        if (Object.keys(pools).length) snapshot.intrinsicPools = pools;
    } else if (source === "warframestat" && object(r.intrinsics)) {
        const pools: Record<string, number> = {};
        const rj = integer(r.intrinsics.railjack);
        const dv = integer(r.intrinsics.drifter);
        if (rj !== undefined && rj >= 0) pools.LPP_SPACE = rj;
        if (dv !== undefined && dv >= 0) pools.LPP_DRIFTER = dv;
        if (Object.keys(pools).length) snapshot.intrinsicPools = pools;
    }
    if (object(stats)) {
        const totals: Record<string, number> = {};
        for (const key of totalFields) {
            const value = numeric(stats[key]);
            if (value !== undefined) totals[key] = value;
        }
        const races = object(stats.Races) ? Object.entries(stats.Races).slice(0, MAX_OBSERVATION_ARRAY_ITEMS).flatMap(([type, value]) =>
            type.length <= MAX_OBSERVATION_STRING_LENGTH && !isPrototypeKey(type) && object(value) && integer(value.highScore) !== undefined
                ? [{ type, values: { highScore: value.highScore as number } }]
                : []) : [];
        snapshot.statistics = {
            totals,
            equipment: statisticRows(stats.Weapons, ["equipTime", "headshots", "hits", "assists", "kills", "xp", "fired"]),
            enemies: statisticRows(stats.Enemies, ["executions", "headshots", "assists", "kills", "deaths", "captures"]),
            scans: statisticRows(stats.Scans, ["scans"]),
            abilities: statisticRows(stats.Abilities, ["used"]),
            missions: statisticRows(stats.Missions, ["highScore"]),
            pvp: statisticRows(stats.PVP, ["suitDeaths", "suitKills", "weaponKills"]),
            races
        };
        const groups = { equipment: "Weapons", enemies: "Enemies", scans: "Scans", abilities: "Abilities",
            missions: "Missions", pvp: "PVP", races: "Races" } as const;
        snapshot.statisticsPresent = [
            ...(totalFields.some(key => numeric(stats[key]) !== undefined) ? ["totals" as const] : []),
            ...Object.entries(groups).flatMap(([key, field]) =>
                (Array.isArray(stats[field]) || (field === "Races" && object(stats[field])))
                    ? [key as keyof typeof groups] : [])
        ];
    }
    return snapshot;
}

function observedFields(snapshot: AccountObservations): string[] {
    const fields: string[] = [];
    if (snapshot.accountId !== undefined) fields.push("accountId");
    if (snapshot.focusSchool !== undefined) fields.push("focusSchool");
    for (const key of ["affiliations", "missions", "challenges", "equipped", "heavyEquipped"] as const)
        if (snapshot[key] !== undefined) fields.push(key);
    for (const group of ["metadata", "dailyAllowances", "intrinsicPools"] as const)
        for (const [key, value] of Object.entries(snapshot[group] ?? {}))
            if (value !== undefined) fields.push(`${group}.${key}`);
    for (const group of snapshot.statisticsPresent ?? []) {
        if (group === "totals") {
            for (const key of Object.keys(snapshot.statistics?.totals ?? {})) fields.push(`statistics.totals.${key}`);
        } else fields.push(`statistics.${group}`);
    }
    return fields;
}

/** Missing sections retain both their values and their field-level provenance. */
export function mergeAccountObservations(previous: AccountObservations | undefined, incoming: AccountObservations): AccountObservations {
    if (previous?.accountId && incoming.accountId && previous.accountId.toLowerCase() !== incoming.accountId.toLowerCase()) {
        throw new Error("This profile belongs to a different account. Use a separate profile or reset the current account first.");
    }
    const merged = { ...previous, ...incoming };
    const provenance: Record<string, ObservationProvenance> = { ...previous?.provenance };
    if (previous) {
        for (const key of observedFields(previous)) provenance[key] ??= { source: "unknown" };
    }
    for (const key of observedFields(incoming)) provenance[key] = incoming.provenance?.[key] ?? {
        source: incoming.source, importedAt: incoming.importedAt
    };
    merged.provenance = provenance;
    if (previous?.metadata && incoming.metadata) {
        merged.metadata = { ...previous.metadata };
        for (const [key, value] of Object.entries(incoming.metadata))
            if (value !== undefined) Object.assign(merged.metadata, { [key]: value });
    }
    if (previous?.dailyAllowances && incoming.dailyAllowances)
        merged.dailyAllowances = { ...previous.dailyAllowances, ...incoming.dailyAllowances };
    if (previous?.dailyAllowancesImportedAt && incoming.dailyAllowancesImportedAt)
        merged.dailyAllowancesImportedAt = { ...previous.dailyAllowancesImportedAt, ...incoming.dailyAllowancesImportedAt };
    if (previous?.intrinsicPools && incoming.intrinsicPools)
        merged.intrinsicPools = { ...previous.intrinsicPools, ...incoming.intrinsicPools };
    if (previous?.statistics && incoming.statistics && incoming.statisticsPresent) {
        const stats = { ...previous.statistics };
        for (const key of incoming.statisticsPresent) {
            if (key === "totals") stats.totals = { ...stats.totals, ...incoming.statistics.totals };
            else stats[key] = incoming.statistics[key];
        }
        merged.statistics = stats;
    }
    return merged;
}
