export function fmtBuildTime(seconds: number): string {
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(0)}h`;
  return `${(seconds / 86400).toFixed(0)}d`;
}

export function fmtPct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

export function fmtMult(v: number): string {
  return `${v.toFixed(1)}x`;
}

export const POLARITY_LABELS: Record<string, string> = {
  madurai: "Madurai (V)",
  naramon: "Naramon (−)",
  vazarin: "Vazarin (D)",
  zenurik: "Zenurik (=)",
  unairu: "Unairu (⬡)",
  umbra: "Umbra (⬟)",
};

export type TagFilterState = "include" | "exclude";

export function wikiUrl(name: string): string {
  return `https://wiki.warframe.com/w/${encodeURIComponent(name.trim().replace(/\s+/g, "_"))}`;
}

export function safeInt(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
}
