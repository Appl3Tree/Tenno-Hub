import identities from "../../data/_generated/account-statistic-identities.auto.json";

/** Exact source paths only. A name match does not establish Codex scan requirements. */
export function resolveStatisticIdentity(type: string, section: "enemies" | "scans" | "abilities"): string | undefined {
    const names: Record<string, string> = section === "abilities" ? identities.abilities : identities.enemies;
    return Object.prototype.hasOwnProperty.call(names, type) ? names[type] : undefined;
}
