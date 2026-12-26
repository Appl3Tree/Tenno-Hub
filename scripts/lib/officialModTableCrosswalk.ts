import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";
import { dataSourceId } from "./normalizedAcquisitionRoutes";
import { modTableFingerprint, type OfficialRow } from "./officialDropTables";

// DE's Cannon Battery heading repeats the complete Mutalist Cannon Battery
// table. The separately named Mutalist table and WFCD parent identify the
// duplicate. Keep the correctly named occurrence and its original roll odds.
export const OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES = [{
    duplicateSourceId: "data:enemymod/cannon-battery",
    fingerprint: "1162c15dc66fbadff888773e712d7ae13a8edba319eaa538cfe036db91b6f8ef",
    canonicalSourceId: "data:enemymod/mutalist-cannon-battery",
    canonicalTableId: "7d629b9d587552a7e228fc449051c9db",
    evidence: [
        "https://www.warframe.com/droptables",
        "https://wiki.warframe.com/w/Module:DropTables/data",
    ],
    rationale: "The five published slots and 3% trigger match the separately named Mutalist Cannon Battery table.",
}] as const;

const CANNON_BATTERY_SHARED_MOD_SLOTS: Readonly<Record<string, true>> = {
    "Shatter Burst": true, "Breach Quanta": true, "Fire Suppression": true,
    "Orgone Tuning Matrix": true, "Flow Burn": true, "Artillery Cheap Shot": true,
};

const CANNON_SOURCE = "data:enemymod/cannon-battery";
const CANNON_SHARED_PARENT = "c1f63667723c1a88594bf98fe2874459";
const CANNON_MIXED_POOL_FINGERPRINTS: readonly string[] = [
    "da7419f15553f1074fd34ffd8dc6d1e63c5e9e5ef10c5d9de684d618bccdd323",
    "0c4aa56e067f3841001eeb2396fc09242ae74d2c2b9c2a1746ec88b043a4ba18",
];

/** The two complete DE blocks have different membership but reuse one WFCD parent. */
export function scopedCannonBatteryModTableId(fingerprint: string): string {
    return `${CANNON_SHARED_PARENT}-${fingerprint}`;
}

export function isSharedCannonBatteryModSlot(sourceId: string, tableId: string | undefined, reward: string): boolean {
    return sourceId === CANNON_SOURCE && tableId === CANNON_SHARED_PARENT
        && Object.hasOwn(CANNON_BATTERY_SHARED_MOD_SLOTS, reward);
}

export function matchesLinkedEnemyModTable(tableId: string | undefined, label: string, parentId: string): boolean {
    return tableId === `enemyModTables/${label}/${parentId}` || tableId === `enemyModTables/Enemy Mod Drop: ${label}/${parentId}`;
}

type RecordRow = Record<string, unknown>;
const isRow = (value: unknown): value is RecordRow => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Link a repeated official enemy name only when its complete roll table
 * matches exactly one WFCD parent, including the outer trigger. */
export function linkOfficialModTables(official: OfficialRow[], raw: unknown): OfficialRow[] {
    const root = isRow(raw) ? raw.enemyModTables : raw;
    const index = new Map<string, string[]>();
    for (const parent of Array.isArray(root) ? root.filter(isRow) : []) {
        if (typeof parent._id !== "string" || typeof parent.enemyName !== "string" || !Array.isArray(parent.mods)) continue;
        const trigger = Number(parent.enemyModDropChance) / 100;
        if (!Number.isFinite(trigger) || trigger < 0 || trigger > 1) continue;
        const mods = parent.mods.filter(isRow);
        if (mods.length !== parent.mods.length || mods.some((m) => typeof m.modName !== "string" || !Number.isFinite(Number(m.chance)))) continue;
        const fingerprint = modTableFingerprint(mods.map((m) => ({ label: m.modName as string, chance: Number(m.chance) / 100, trigger })));
        const key = JSON.stringify([dataSourceId(["enemy-mod", parent.enemyName]), fingerprint]);
        const ids = index.get(key) ?? [];
        ids.push(parent._id); index.set(key, ids);
    }
    const suppressed = new Set<OfficialRow>();
    for (const alias of OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES) {
        const duplicates = official.filter(row => row.section === "Mod Drops by Source"
            && row.sourceId === alias.duplicateSourceId && row.tableFingerprint === alias.fingerprint);
        if (!duplicates.length) continue;
        const canonical = official.filter(row => row.section === "Mod Drops by Source" && row.sourceId === alias.canonicalSourceId);
        const fingerprint = (rows: OfficialRow[]) => modTableFingerprint(rows);
        const matches = index.get(JSON.stringify([alias.canonicalSourceId, alias.fingerprint])) ?? [];
        if (fingerprint(duplicates) !== alias.fingerprint || fingerprint(canonical) !== alias.fingerprint
            || matches.length !== 1 || matches[0] !== alias.canonicalTableId) {
            throw new Error("Official mod table duplicate alias changed: " + alias.duplicateSourceId);
        }
        duplicates.forEach(row => suppressed.add(row));
    }
    // Preserve snapshot indexes for the persistent review ledger.
    return official.map((row) => {
        if (suppressed.has(row)) return { ...row, suppressedDuplicate: true as const };
        if (!row.tableFingerprint) return row;
        const matches = index.get(JSON.stringify([row.sourceId, row.tableFingerprint])) ?? [];
        if (matches.length === 1) {
            const parent = matches[0]!;
            return { ...row, sourceTableId: isSharedCannonBatteryModSlot(row.sourceId, parent, row.label)
                && CANNON_MIXED_POOL_FINGERPRINTS.includes(row.tableFingerprint)
                ? scopedCannonBatteryModTableId(row.tableFingerprint) : parent };
        }
        // A pinned snapshot may contain a stale table ID. Never reuse it when
        // the current full distribution does not identify exactly one parent.
        const unlinked = { ...row };
        delete unlinked.sourceTableId;
        return unlinked;
    });
}

/** Remove the item-side projections of the misnamed duplicate only after the
 * correctly named Mutalist route is present with the same item and odds. */
export function removeCannonBatteryDuplicateProjections(routes: AcquisitionRoute[], record?: (entry: {
    removedId: string; targetId: string; itemId: string; fingerprint: string; evidence: SourceEvidence[]; reason: string;
}) => void): AcquisitionRoute[] {
    const labels = ["Bleeding Edge", "Energy Inversion", "Modified Munitions"];
    const removed = new Set<string>();
    for (const label of labels) {
        const matches = (sourceId: string) => routes.filter(r => r.sourceId === sourceId
            && r.rewardAlias.value === label && r.context.tableId === "json/Mods.json");
        const wrong = matches("data:enemymod/cannon-battery");
        const right = matches("data:enemymod/mutalist-cannon-battery");
        const a = wrong[0], b = right[0];
        if (wrong.length !== 1 || right.length !== 1 || !a || !b || a.rewardItemId !== b.rewardItemId
            || a.chance.kind !== "conditional" || b.chance.kind !== "conditional"
            || a.chance.value !== b.chance.value || a.chance.trigger.kind !== "known"
            || b.chance.trigger.kind !== "known" || a.chance.trigger.value !== .03 || b.chance.trigger.value !== .03
            || a.chance.value !== (label === "Modified Munitions" ? .1128 : .2581))
            throw new Error("Cannon Battery duplicate projection changed: " + label);
        removed.add(a.id);
        record?.({ removedId: a.id, targetId: b.id, itemId: a.rewardItemId, fingerprint: researchFingerprint(a),
            evidence: [...a.evidence, ...b.evidence], reason: "Misnamed Mutalist Cannon Battery table projection." });
    }
    // Exact official additions now own each printed pool. Remove a legacy parent
    // projection only when every compatible pool contains an exact replacement.
    const cannon = routes.filter(r => r.sourceId === CANNON_SOURCE && r.sourceKind === "enemy");
    for (const route of cannon) {
        const label = route.rewardAlias.value;
        const table = route.context.tableId;
        if (!matchesLinkedEnemyModTable(table, "Cannon Battery", CANNON_SHARED_PARENT)
            || !isSharedCannonBatteryModSlot(CANNON_SOURCE, CANNON_SHARED_PARENT, label)) continue;
        const replacements = CANNON_MIXED_POOL_FINGERPRINTS.map(fingerprint => cannon.filter(candidate => candidate.rewardItemId === route.rewardItemId
            && candidate.rewardAlias.value === label && candidate.context.enemyId === CANNON_SOURCE
            && matchesLinkedEnemyModTable(candidate.context.tableId, "Cannon Battery", scopedCannonBatteryModTableId(fingerprint))
            && candidate.chance.kind === "conditional" && candidate.chance.trigger.kind === "known"
            && candidate.chance.trigger.value === .15 && candidate.evidence.some(e => e.source === "official" && e.confidence === "verified")));
        if (replacements.every(matches => matches.length === 1)) removed.add(route.id);
    }
    return routes.filter(r => !removed.has(r.id));
}
