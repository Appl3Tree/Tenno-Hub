import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { WikiPageObservation } from "./onlineAcquisitionCorpus";

export function getMarketBundleTitle(route: AcquisitionRoute): string | undefined {
    if (route.sourceKind !== "market" || route.sourceId !== "data:market/platinum"
        || route.context.locationLabel !== "In-Game Market (Bundles)") return undefined;
    return route.context.variant?.split(" — ", 1)[0];
}

/** The bundle price and its contents must be independently present on the exact page. */
export function readWikiMarketBundleOffer(page: WikiPageObservation | null, title: string, warframe: string) {
    if (!page?.permanentUrl || page.resolvedTitle !== title || !page.revid || !page.sha256
        || page.missing || page.isExternalOrInterwikiRedirect) return null;
    const lead = page.fullAcquisitionSections.find(section => section.heading === "Lead")?.wikitext ?? "";
    const acquisition = page.fullAcquisitionSections.find(section => section.heading === "Acquisition")?.wikitext ?? "";
    const listing = acquisition.split("\n").find(line => /\bcan be bought from the \[\[Market\]\].+\bBundles\b/.test(line));
    const amount = Number(listing?.match(/\{\{pc\|(\d+)\}\}/i)?.[1]);
    const infoPrice = Number(lead.match(/^\|\s*Price\s*=\s*\{\{pc\|(\d+)\}\}\s*$/im)?.[1]);
    const contents = lead.split("\n").find(line => line.includes(`includes the ${warframe} Warframe,`) && line.includes("In-Game Description"));
    const gallery = lead.split("\n").find(line => line.includes(`|{{WF|${warframe}}}<br>`));
    if (!Number.isSafeInteger(amount) || amount <= 0 || infoPrice !== amount || !listing || !contents || !gallery) return null;
    return { amount, listing, contents };
}
