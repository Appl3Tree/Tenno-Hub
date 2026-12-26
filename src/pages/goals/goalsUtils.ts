// Shared Goals page constants and display helpers.

import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { SyndicateState } from "../../domain/types";
import type React from "react";

export type GoalsTab = "personal" | "requirements" | "total";

export const EMPTY_OBJ: Record<string, boolean> = {};
export const EMPTY_ARR: SyndicateState[] = [];

// Inline style object for CSS content-visibility (skips off-screen rendering — free virtualization)
export const CARD_STYLE = { contentVisibility: "auto", containIntrinsicSize: "auto 110px" } as React.CSSProperties;


export type GoalRow = {
    catalogId: CatalogId;
    name: string;
    personalNeed: number;
    requirementsNeed: number;
    totalNeed: number;
    have: number;
    remaining: number;
};

export function safeInt(v: unknown, fallback: number): number {
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.floor(n));
}

export function fmtI(n: number): string {
    return Math.max(0, Math.floor(Number(n) || 0)).toLocaleString();
}

/* =========================================================================================
 * Tree UI (modal) - connector fixes + LOCAL zoom/pan (no page zoom)
 * ========================================================================================= */

export function clamp(n: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, n));
}

export type ZoomState = {
    scale: number;
    panX: number;
    panY: number;
};

