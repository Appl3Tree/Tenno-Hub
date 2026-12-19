export type Polarity = "madurai" | "vazarin" | "naramon" | "zenurik" | "umbra" | "penjaga" | "any";

const _polImgs = import.meta.glob<string>("../../assets/polarities/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

const POL_IMG: Record<string, string> = {};
for (const [p, url] of Object.entries(_polImgs)) {
  const name = p.split("/").pop()!.replace(".svg", "").toLowerCase();
  POL_IMG[name] = url as string;
}

export function polImg(ap: string | undefined): string | null {
  if (!ap) return null;
  const key = ap.replace("AP_", "").toLowerCase();
  const fileMap: Record<string, string> = {
    attack: "madurai_pol",
    defense: "vazarin_pol",
    tactic: "naramon_pol",
    power: "zenurik_pol",
    umbra: "umbra_pol",
    ward: "unairu_pol",
    penjaga: "penjaga_pol",
    any: "any_pol",
  };
  const fname = fileMap[key];
  if (!fname) return null;
  return POL_IMG[fname] ?? null;
}

export const POLARITIES: { key: Polarity; label: string; ap: string }[] = [
  { key: "madurai", label: "Madurai", ap: "AP_ATTACK" },
  { key: "vazarin", label: "Vazarin", ap: "AP_DEFENSE" },
  { key: "naramon", label: "Naramon", ap: "AP_TACTIC" },
  { key: "zenurik", label: "Zenurik", ap: "AP_POWER" },
  { key: "umbra", label: "Umbra", ap: "AP_UMBRA" },
  { key: "penjaga", label: "Penjaga", ap: "AP_PENJAGA" },
  { key: "any", label: "Any", ap: "AP_ANY" },
];

export function makeRivenId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `riven_${Math.random().toString(36).slice(2, 10)}`;
}
