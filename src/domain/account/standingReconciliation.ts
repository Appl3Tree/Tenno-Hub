import evidence from "../../data/_generated/syndicate-export-evidence.auto.json";
import { SY } from "../ids/syndicateIds";
import { resolveProfileSyndicate } from "../syndicates/accountRegistry";
import type { SyndicateState } from "../types";

type Boundary = { level: number; minStanding: number; maxStanding: number };

export function validSyndicateRank(id: string, rank: number): boolean {
    const definition = resolveProfileSyndicate(id);
    return Number.isSafeInteger(rank) && (!definition || (rank >= definition.minRank && rank <= definition.maxRank));
}

/** Rank-local balances, using the same published intervals as profile normalization. */
export function spendableStandingRange(id: string, rank: number): { min: number; max: number } | undefined {
    const definition = resolveProfileSyndicate(id);
    if (!definition || !Number.isSafeInteger(rank) || rank < definition.minRank || rank > definition.maxRank) return undefined;
    if (id === SY.NIGHTCAP) return { min: 0, max: 16 };
    if (definition.model === "rankless") return { min: 0, max: 125_000 };
    if (definition.model !== "standing" && definition.model !== "event-standing") return undefined;
    const titles = (evidence.boundaries as Record<string, { titles: Boundary[] }>)[id]?.titles;
    if (!titles) return undefined;
    if (rank === 0) {
        const next = titles.find(t => t.level === 1), previous = titles.find(t => t.level === -1);
        return next ? { min: previous?.maxStanding ?? 0, max: next.minStanding } : undefined;
    }
    const title = titles.find(t => t.level === rank);
    if (!title) return undefined;
    const width = title.maxStanding - title.minStanding;
    return rank < 0 ? { min: -width, max: 0 } : { min: 0, max: width };
}

export function validSpendableStanding(id: string, rank: number, value: unknown): value is number {
    const range = spendableStandingRange(id, rank);
    return Boolean(range && typeof value === "number" && Number.isSafeInteger(value) && value >= range.min && value <= range.max);
}

export function parseStandingInput(raw: string, range: { min: number; max: number } | null): number | undefined {
    const text = raw.trim();
    const value = /^-?\d+$/.test(text) ? Number(text) : NaN;
    return range && Number.isSafeInteger(value) && value >= range.min && value <= range.max ? value : undefined;
}

/** Apply rank and balance together. A rank-only change cannot establish a new balance. */
export function reconcileSyndicatePatch(previous: SyndicateState | undefined, patch: Partial<SyndicateState>): Partial<SyndicateState> {
    const id = patch.id ?? previous?.id;
    const rank = patch.rank ?? previous?.rank ?? 0;
    const changed = previous !== undefined && rank !== previous.rank;
    const hasBalance = Object.prototype.hasOwnProperty.call(patch, "standing");
    const result = { ...patch };
    const valid = id && hasBalance && validSpendableStanding(id, rank, patch.standing) && patch.standingKnown !== false;
    if (changed && patch.rawStanding === undefined) result.rawStanding = undefined;
    if (valid) {
        result.standingKnown = true;
        if (changed && patch.standingSource === undefined) result.standingSource = undefined;
    } else if (changed || hasBalance || patch.standingKnown === false ||
        (patch.standingKnown === true && !validSpendableStanding(id ?? "", rank, previous?.standing))) {
        if (typeof previous?.standing === "number" && previous.standingKnown !== false) {
            result.previousStanding = { rank: previous.rank, amount: previous.standing };
        }
        result.standing = undefined;
        result.standingKnown = false;
        result.standingSource = undefined;
        if (changed && patch.rawStanding === undefined) result.rawStanding = undefined;
    }
    return result;
}

/** Normalize restored rows too, so backups cannot reintroduce an invalid balance. */
export function reconcileSyndicateRows(rows: unknown[], previous: SyndicateState[] = []): SyndicateState[] {
    const byId = new Map(previous.map(row => [row.id, row]));
    return rows.flatMap(value => {
        if (!value || typeof value !== "object") return [];
        const row = value as Partial<SyndicateState>;
        if (typeof row.id !== "string" || row.rank === undefined || !validSyndicateRank(row.id, row.rank)) return [];
        const prior = byId.get(row.id);
        return [{ ...prior, ...reconcileSyndicatePatch(prior, row), id: row.id,
            name: typeof row.name === "string" ? row.name : prior?.name ?? row.id, rank: row.rank! }];
    });
}
