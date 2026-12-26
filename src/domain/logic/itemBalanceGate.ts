import { getCanonicalCatalogId } from "../catalog/catalogIdentity";

export const JUDGEMENT_POINTS_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";

export function formatItemBalanceGateId(itemId: string, minimum: number): string {
    const canonicalItemId = itemId === "currency:judgement-points" ? JUDGEMENT_POINTS_ITEM_ID : getCanonicalCatalogId(itemId);
    return `item-balance:${canonicalItemId}:${minimum}`;
}

export function parseItemBalanceGateId(gateId: string): { itemId: string; minimum: number } | null {
    const match = gateId.match(/^item-balance:(.+):(\d+(?:\.\d+)?)$/);
    if (!match) return null;
    const minimum = Number(match[2]);
    if (!Number.isFinite(minimum) || minimum < 0) return null;
    return { itemId: match[1]!, minimum };
}

export function describeItemBalanceGate(minimum: number, balance: number): string {
    return `Requires at least ${minimum} held (you have ${balance}; not consumed)`;
}

export function resolveItemBalanceGate(
    gate: { kind: string; id: string; minimum?: number | null },
): { itemId: string; minimum: number } | null {
    if (gate.kind === "item-balance" && gate.minimum != null && Number.isFinite(gate.minimum) && gate.minimum >= 0) {
        const itemId = gate.id === "currency:judgement-points" ? JUDGEMENT_POINTS_ITEM_ID : getCanonicalCatalogId(gate.id);
        return { itemId, minimum: gate.minimum };
    }
    if (gate.kind === "other" && gate.id === "currency:judgement-points" && gate.minimum != null && Number.isFinite(gate.minimum) && gate.minimum > 0) {
        return { itemId: JUDGEMENT_POINTS_ITEM_ID, minimum: gate.minimum };
    }
    return null;
}
