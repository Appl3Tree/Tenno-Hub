import { dataSourceId } from "./normalizedAcquisitionRoutes";
import { modTableFingerprint, type OfficialRow } from "./officialDropTables";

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
    return official.map((row) => {
        if (!row.tableFingerprint) return row;
        const matches = index.get(JSON.stringify([row.sourceId, row.tableFingerprint])) ?? [];
        return matches.length === 1 ? { ...row, sourceTableId: matches[0] } : row;
    });
}
