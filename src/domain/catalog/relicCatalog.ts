// src/domain/catalog/relicCatalog.ts
// Indexes all relic data: contents (rewards) and mission farming locations.

import relicsDropRaw from "../../data/_generated/relics-lean.auto.json";
import exactRelicRewardIdentityRows from "../../data/_generated/relic-reward-identities.v2.auto.json";
import approvedRelics from "../../data/_generated/farming-relics.v1.auto.json";
import type { LocalRelicEntry } from "../items/alecaFrameRelicIndex";

export type RelicTier = "Lith" | "Meso" | "Neo" | "Axi";
export type RelicRarity = "Common" | "Uncommon" | "Rare";

export interface RelicReward {
    itemName: string;
    /** Exact catalog identity when the source-scoped acquisition row resolves it. */
    catalogId: string | null;
    rarity: RelicRarity;
    /** Drop chance percent (e.g. 25.33 = 25.33%) */
    chance: number;
    quantity?: number;
}

export interface RelicMission {
    /** Human-readable path, e.g. "missionRewards / Eris / Ixodes / C" */
    pathLabel: string;
    rotation: string;
    /** Chance this relic appears in that rotation (percent) */
    chance: number;
    quantity?: number;
}

export interface RelicEntry {
    /** Normalized key, e.g. "axi a1" */
    key: string;
    tier: string;
    relicName: string;
    displayName: string;
    /** Rewards from Intact state */
    rewards: RelicReward[];
    /** Mission locations where this relic drops (empty = vaulted/unavailable) */
    missions: RelicMission[];
    /** True if this relic is currently farmable from missions */
    isActive: boolean;
    /** A local table alone does not establish current mission availability. */
    availabilityUnknown?: boolean;
}

// ---- Parse relics.json (drop data) ----

interface RawRelicEntry {
    tier?: string;
    relicName?: string;
    state?: string;
    rewards?: Array<{ itemName?: string; rarity?: string; chance?: number }>;
    missions?: Array<{ pathLabel?: string; rotation?: string; chance?: number }>;
}

const _relicByKey = new Map<string, RelicEntry>();

const rawRelicsJson: unknown = relicsDropRaw;
const relicRoot = rawRelicsJson && typeof rawRelicsJson === "object" && !Array.isArray(rawRelicsJson)
    && "relics" in rawRelicsJson ? rawRelicsJson.relics : [];
const relicsArr: RawRelicEntry[] = Array.isArray(rawRelicsJson)
    ? rawRelicsJson as RawRelicEntry[]
    : Array.isArray(relicRoot) ? relicRoot as RawRelicEntry[] : [];

type ExactRelicRewardIdentity = [sourceId: string, normalizedAlias: string, rewardItemId: string];
const exactRelicRewardIdsBySourceAndAlias = new Map<string, Set<string>>();
for (const row of exactRelicRewardIdentityRows as ExactRelicRewardIdentity[]) {
    if (!Array.isArray(row) || row.length !== 3 || row.some((value) => typeof value !== "string")) continue;
    const key = `${row[0]}\0${row[1]}`;
    const ids = exactRelicRewardIdsBySourceAndAlias.get(key) ?? new Set<string>();
    ids.add(row[2]);
    exactRelicRewardIdsBySourceAndAlias.set(key, ids);
}

function exactRelicRewardId(sourceId: string, itemName: string): string | null {
    const normalizedName = itemName.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const ids = exactRelicRewardIdsBySourceAndAlias.get(`${sourceId}\0${normalizedName}`);
    return ids?.size === 1 ? ids.values().next().value ?? null : null;
}

function deriveRelicSlotRarityFromChance(chance: number): RelicRarity {
    // The source JSON is inconsistent for slot rarity, especially on common slots.
    // Intact relics always follow the 2 / 11 / 25.33 pattern, so use the slot odds
    // themselves as the source of truth for rarity buckets.
    if (chance <= 6) return "Rare";
    if (chance <= 17) return "Uncommon";
    return "Common";
}

// Only index "Intact" state entries for standard tiers
for (const r of relicsArr) {
    if (!r.relicName || !r.tier) continue;
    if (r.state && r.state !== "Intact") continue;
    // Skip Requiem and Vanguard relics (no relicName-based key needed? they have no relicName)
    const tier = r.tier;
    const relicName = r.relicName;
    const key = `${tier.toLowerCase()} ${relicName.toLowerCase()}`;
    const displayName = `${tier} ${relicName} Relic`;

    const sourceId = `data:relic/${tier.toLowerCase()}/${relicName.toLowerCase()}`;
    const rewards: RelicReward[] = (r.rewards ?? []).map((rw) => ({
        itemName: rw.itemName ?? "",
        catalogId: rw.itemName ? exactRelicRewardId(sourceId, rw.itemName) : null,
        rarity: deriveRelicSlotRarityFromChance(rw.chance ?? 0),
        chance: rw.chance ?? 0,
    })).filter((rw) => rw.itemName);

    _relicByKey.set(key, {
        key,
        tier,
        relicName,
        displayName,
        rewards,
        missions: (r.missions ?? []).map((m) => ({
            pathLabel: m.pathLabel ?? "",
            rotation: m.rotation ?? "",
            chance: m.chance ?? 0,
        })).filter((m) => m.pathLabel),
        isActive: Array.isArray(r.missions) && r.missions.length > 0,
    });

}

type RelicModel = { byKey: Map<string, RelicEntry>; byName: Map<string, string[]>; byId: Map<string, string[]> };
let relicModel: { revision: number; model: RelicModel } | null = null;

function normalizeRewardName(name: string): string {
    return name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

function getRelicModel(): RelicModel {
    if (relicModel) return relicModel.model;
    const byKey = new Map(_relicByKey);
    for (const entry of approvedRelics as LocalRelicEntry[]) {
        const existing = byKey.get(entry.key);
        if (!existing) {
            byKey.set(entry.key, {
                key: entry.key, tier: entry.tier, relicName: entry.relicName, displayName: entry.displayName,
                rewards: entry.rewards, missions: [], isActive: false, availabilityUnknown: true,
            });
            continue;
        }
        // Complete reconciled tables carry the same probabilities and exact
        // identities as the production acquisition routes.
        const total = entry.rewards.reduce((sum, reward) => sum + reward.chance, 0);
        if (entry.rewards.length === 6 && Math.abs(total - 100) <= 0.1) {
            byKey.set(entry.key, { ...existing, rewards: entry.rewards });
            continue;
        }
        // Partial tables can resolve a public slot only when its label and
        // probability uniquely agree.
        const rewards = existing.rewards.map((reward) => {
            if (reward.catalogId) return reward;
            const matches = entry.rewards.filter((candidate) =>
                normalizeRewardName(candidate.itemName) === normalizeRewardName(reward.itemName)
                && Math.abs(candidate.chance - reward.chance) <= 0.01);
            return matches.length === 1 ? { ...reward, catalogId: matches[0]!.catalogId } : reward;
        });
        byKey.set(entry.key, { ...existing, rewards });
    }
    const byName = new Map<string, string[]>();
    const byId = new Map<string, string[]>();
    for (const relic of byKey.values()) {
        for (const reward of relic.rewards) {
            const names = byName.get(reward.itemName) ?? [];
            if (!names.includes(relic.key)) names.push(relic.key);
            byName.set(reward.itemName, names);
            if (reward.catalogId) {
                const ids = byId.get(reward.catalogId) ?? [];
                if (!ids.includes(relic.key)) ids.push(relic.key);
                byId.set(reward.catalogId, ids);
            }
        }
    }
    const model = { byKey, byName, byId };
    relicModel = { revision: 0, model };
    return model;
}

/** Get a relic entry by its normalized key (e.g. "axi a1"). */
export function getRelicByKey(key: string): RelicEntry | undefined {
    return getRelicModel().byKey.get(key.toLowerCase());
}

/** Get all relics that contain an item with the given display name. */
export function getRelicsContainingItem(itemName: string): RelicEntry[] {
    const model = getRelicModel();
    const keys = model.byName.get(itemName) ?? [];
    return keys.map((k) => model.byKey.get(k)!).filter(Boolean);
}

/** Get all relic entries (all tiers, all relics). */
export function getAllRelics(): RelicEntry[] {
    return Array.from(getRelicModel().byKey.values());
}

/** Get relic entries for a specific tier. */
export function getRelicsByTier(tier: string): RelicEntry[] {
    return getAllRelics().filter((r) => r.tier.toLowerCase() === tier.toLowerCase());
}

/** Get every unique reward item name that can drop from relics. */
export function getAllRelicRewardItemNames(): string[] {
    return Array.from(getRelicModel().byName.keys()).sort((a, b) => a.localeCompare(b));
}

/** Get every exact catalog identity that resolves to an intact relic reward. */
export function getAllRelicRewardItemIds(): string[] {
    return Array.from(getRelicModel().byId.keys()).sort((a, b) => a.localeCompare(b));
}

/**
 * Given a set of item display names (prime components), returns a scored list of
 * relics ranked by how many of your target items they contain.
 */
export interface ScoredRelic {
    relic: RelicEntry;
    matchedItems: RelicReward[];
    score: number; // higher is better
}

export function scoreRelicsForItems(targetItemIds: ReadonlySet<string>): ScoredRelic[] {
    const results: ScoredRelic[] = [];

    for (const relic of getRelicModel().byKey.values()) {
        const matched = relic.rewards.filter((rw) => rw.catalogId !== null && targetItemIds.has(rw.catalogId));
        if (matched.length === 0) continue;

        // Score = number of matched items weighted by rarity
        // Rare match counts more (it's rare but still desirable to have in 1 relic)
        const score = matched.reduce((sum, rw) => {
            const rarityBonus = rw.rarity === "Rare" ? 1.5 : rw.rarity === "Uncommon" ? 1.1 : 1.0;
            return sum + rarityBonus;
        }, 0);

        results.push({ relic, matchedItems: matched, score });
    }

    return results.sort((a, b) => b.score - a.score || a.relic.key.localeCompare(b.relic.key));
}
