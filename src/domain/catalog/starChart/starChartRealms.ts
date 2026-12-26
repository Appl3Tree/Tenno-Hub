export const STAR_CHART_REALMS = [
    { id: "origin", label: "Origin", description: "Origin System missions, relays, and Junctions." },
    { id: "proxima", label: "Proxima", description: "Empyrean Railjack regions." },
    { id: "duviri", label: "Duviri", description: "Spirals, the Circuit, and Isleweaver." },
    { id: "hollvania", label: "1999", description: "Höllvania missions and the Pom-2 Calendar." },
    { id: "dark-refractory", label: "Dark Refractory", description: "The Descendia and Perita Rebellion." },
    { id: "tau", label: "Tau", description: "Fornax, Perita, and Natahgasa." },
] as const;

export type StarChartRealm = typeof STAR_CHART_REALMS[number]["id"];
export type StarChartRealmRoute = StarChartRealm | "activities";

/** Acquisition-only regions can still be inspected from the activities directory. */
export function getStarChartRealm(planetId: string): StarChartRealmRoute {
    if (planetId.endsWith("_proxima")) return "proxima";
    if (planetId.startsWith("region:tau_")) return "tau";
    if (planetId === "region:duviri") return "duviri";
    if (planetId === "region:hollvania") return "hollvania";
    if (planetId === "region:dark_refractory_deimos") return "dark-refractory";
    if (planetId === "region:sanctuary" || planetId.startsWith("auto:")) return "activities";
    return "origin";
}
