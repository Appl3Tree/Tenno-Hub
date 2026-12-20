/**
 * Builds a per-source drop metadata index from missionRewards.json.
 *
 * Shape: sourceId → normalizedItemName → DropMeta
 *
 * Source IDs follow the same tokenization as sourceCatalog.ts:
 *   data:missionreward/<planet>/<baseNode>/rotationa|rotationb|rotationc
 *
 * The lookup is used at render time to annotate items with rotation letter,
 * drop chance (%), and rarity without changing the ItemRow data model.
 */

import missionRewardsJson from "../../../external/warframe-drop-data/raw/missionRewards.json";

export type DropMeta = {
    chance: number;              // percentage, e.g. 10.79
    rarity: string;              // "Common" | "Uncommon" | "Rare" | "Legendary"
    rotation: "A" | "B" | "C";
    displayName: string;         // original item name from missionRewards.json, e.g. "400 Endo"
    steelPath: boolean;          // true when this entry is from an (Extra) / Steel Path node
};

/** sourceId → normalized item name → best DropMeta for that (source, item) pair */
export type DropMetaLookup = Record<string, Record<string, DropMeta>>;
type JsonRecord = Record<string, unknown>;
function asJsonRecord(value: unknown): JsonRecord | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;
}

// ── Tokenization (mirrors sourceCatalog.ts / nodeDropSourceMap.ts) ──────────

function foldDiacritics(s: string): string {
    return String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeNameNoPunct(s: string): string {
    return foldDiacritics(s)
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[^a-z0-9 ]+/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function toToken(s: string): string {
    return normalizeNameNoPunct(s).replace(/\s+/g, "-");
}

function dataId(parts: string[]): string {
    const cleaned = parts
        .map((p) => toToken(String(p ?? "")))
        .filter((p) => p.length > 0);
    return cleaned.length === 0 ? "data:unknown" : `data:${cleaned.join("/")}`;
}

function normItemName(s: string): string {
    return String(s ?? "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

// ── Builder ──────────────────────────────────────────────────────────────────

let cachedDropMetaLookup: DropMetaLookup | null = null;

export function buildDropMetaLookup(): DropMetaLookup {
    if (cachedDropMetaLookup) return cachedDropMetaLookup;
    const out: DropMetaLookup = Object.create(null);

    function register(sourceId: string, itemName: string, meta: DropMeta) {
        if (!out[sourceId]) out[sourceId] = Object.create(null);

        const fullKey = normItemName(itemName);
        if (fullKey) {
            // Keep the highest-chance entry for duplicate (source, name, steelPath) pairs.
            // Each sourceId is already scoped to either Normal or Steel Path — no cross-tier merging.
            const prev = out[sourceId][fullKey];
            if (!prev || meta.chance > prev.chance) {
                out[sourceId][fullKey] = meta;
            }
        }

        // Also index under no-Blueprint version so catalog items named without
        // "Blueprint" (e.g. "Xiphos Fuselage") still match the drop entry
        // "Xiphos Fuselage Blueprint".
        const noBpName = itemName.replace(/\s*Blueprint\s*$/i, "").trim();
        const noBpKey = normItemName(noBpName);
        if (noBpKey && noBpKey !== fullKey) {
            if (!out[sourceId]) out[sourceId] = Object.create(null);
            const prevNoBp = out[sourceId][noBpKey];
            if (!prevNoBp || meta.chance > prevNoBp.chance) {
                out[sourceId][noBpKey] = { ...meta, displayName: meta.displayName };
            }
        }
    }

    const document = asJsonRecord(missionRewardsJson);
    const root = document?.missionRewards ?? document;
    if (!root || typeof root !== "object" || Array.isArray(root)) return out;

    // Only strip (Caches) — (Extra) is the Steel Path variant and gets its own source ID.
    const stripCachesSuffix = (s: string) =>
        String(s ?? "").replace(/\s*\(Caches\)\s*$/i, "").trim();

    const rootRecord = asJsonRecord(root);
    if (!rootRecord) return out;
    for (const [planetName, planetValue] of Object.entries(rootRecord)) {
        const planetObj = asJsonRecord(planetValue);
        if (!planetObj) continue;

        for (const [nodeNameRaw, nodeValue] of Object.entries(planetObj)) {
            const nodeObj = asJsonRecord(nodeValue);
            if (!nodeObj) continue;

            const rewards = nodeObj.rewards;
            if (!rewards || typeof rewards !== "object" || Array.isArray(rewards)) continue;

            const nodeNameBase = stripCachesSuffix(String(nodeNameRaw));
            // Detect Steel Path: the raw name ends with (Extra) before we stripped anything
            const steelPath = /\s*\(Extra\)\s*$/i.test(String(nodeNameRaw));

            const rewardsRecord = asJsonRecord(rewards);
            if (!rewardsRecord) continue;
            for (const [rotLetter, entries] of Object.entries(rewardsRecord)) {
                if (!Array.isArray(entries)) continue;

                const rot = rotLetter.toUpperCase() as "A" | "B" | "C";
                if (rot !== "A" && rot !== "B" && rot !== "C") continue;

                const rotSuffix = `rotation${rotLetter.toLowerCase()}`;
                const sourceId = dataId(["missionreward", planetName, nodeNameBase, rotSuffix]);

                // Sum per-item chances across duplicate entries in the same rotation
                // (the raw data can list the same itemName multiple times with additive chances)
                const itemChanceAccum = new Map<string, { chance: number; rarity: string }>();

                for (const entry of entries) {
                    const entryRecord = asJsonRecord(entry);
                    if (!entryRecord) continue;
                    const itemName =
                        typeof entryRecord.itemName === "string"
                            ? entryRecord.itemName.trim()
                            : null;
                    if (!itemName) continue;

                    const chance = typeof entryRecord.chance === "number" ? entryRecord.chance : 0;
                    const rarity = typeof entryRecord.rarity === "string" ? entryRecord.rarity : "Unknown";

                    const prev = itemChanceAccum.get(itemName);
                    if (!prev) {
                        itemChanceAccum.set(itemName, { chance, rarity });
                    } else {
                        // Accumulate chance; keep the rarity of the first (or most common) entry
                        itemChanceAccum.set(itemName, {
                            chance: prev.chance + chance,
                            rarity: prev.rarity
                        });
                    }
                }

                for (const [itemName, { chance, rarity }] of itemChanceAccum.entries()) {
                    register(sourceId, itemName, { chance, rarity, rotation: rot, displayName: itemName, steelPath });
                }
            }
        }
    }

    cachedDropMetaLookup = out;
    return out;
}
