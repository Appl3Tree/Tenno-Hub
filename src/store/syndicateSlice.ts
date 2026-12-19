// Syndicate state helpers — patch normalization, pledge logic.

import type { SyndicateState } from "../domain/types";
import { SY } from "../domain/ids/syndicateIds";
import { reconcileSyndicatePatch } from "../domain/account/standingReconciliation";

export function normalizeSyndicatePatch(input: unknown): Partial<SyndicateState> {
    const out: Partial<SyndicateState> = {};

    if (!input || typeof input !== "object" || Array.isArray(input)) return out;
    const candidate = input as Record<string, unknown>;

    if (typeof candidate.id === "string") out.id = candidate.id;
    if (typeof candidate.name === "string") out.name = candidate.name;

    if (typeof candidate.rank === "number" && Number.isFinite(candidate.rank)) out.rank = Math.floor(candidate.rank);
    if (typeof candidate.standing === "number" && Number.isFinite(candidate.standing)) out.standing = Math.floor(candidate.standing);
    if (typeof candidate.standingKnown === "boolean") out.standingKnown = candidate.standingKnown;
    if (["manual", "profile-coordinate", "wiki-coordinate", "rankless-wiki"].includes(String(candidate.standingSource))) out.standingSource = candidate.standingSource as SyndicateState["standingSource"];
    if (typeof candidate.rawStanding === "number" && Number.isSafeInteger(candidate.rawStanding)) out.rawStanding = candidate.rawStanding;

    if (typeof candidate.pledged === "boolean") out.pledged = candidate.pledged;
    if (typeof candidate.initiated === "boolean" || candidate.initiated === null) out.initiated = candidate.initiated;

    if (typeof candidate.standingCap === "number" && Number.isFinite(candidate.standingCap)) out.standingCap = Math.floor(candidate.standingCap);
    if (typeof candidate.dailyCap === "number" && Number.isFinite(candidate.dailyCap)) out.dailyCap = Math.floor(candidate.dailyCap);

    if (candidate.nextRankUp && typeof candidate.nextRankUp === "object") {
        out.nextRankUp = candidate.nextRankUp as SyndicateState["nextRankUp"];
    }

    return out;
}

export function upsertSyndicateIntoList(list: SyndicateState[], patch: Partial<SyndicateState>): SyndicateState[] {
    const id = String(patch.id ?? "").trim();
    if (!id) return list;

    // Positive rank and a current pledge both establish prior initiation.
    if ((patch.rank ?? 0) > 0 || patch.pledged === true) patch = { ...patch, initiated: true };
    const idx = list.findIndex((s) => s.id === id);
    patch = reconcileSyndicatePatch(idx >= 0 ? list[idx] : undefined, patch);
    if (idx >= 0) {
        const prev = list[idx];
        list[idx] = {
            ...prev,
            ...patch,
            id: prev.id,
            name: typeof patch.name === "string" && patch.name.trim() ? patch.name : prev.name
        };
        return list;
    }

    const name = typeof patch.name === "string" && patch.name.trim() ? patch.name : id;
    list.push({
        id,
        name,
        rank: typeof patch.rank === "number" ? patch.rank : 0,
        standing: patch.standing,
        standingKnown: patch.standingKnown ?? (typeof patch.standing === "number" ? true : false),
        standingSource: patch.standingSource,
        rawStanding: patch.rawStanding,
        ...(patch.initiated !== undefined ? { initiated: patch.initiated } : {}),
        pledged: typeof patch.pledged === "boolean" ? patch.pledged : false
    });

    return list;
}

export function isPrimaryFactionId(id: string): boolean {
    return (
        id === SY.STEEL_MERIDIAN ||
        id === SY.ARBITERS_OF_HEXIS ||
        id === SY.CEPHALON_SUDA ||
        id === SY.THE_PERRIN_SEQUENCE ||
        id === SY.RED_VEIL ||
        id === SY.NEW_LOKA
    );
}

export function countPrimaryPledges(list: SyndicateState[]): number {
    let n = 0;
    for (const s of list) {
        if (s && typeof s.id === "string" && isPrimaryFactionId(s.id) && s.pledged) n++;
    }
    return n;
}
