import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import type { OnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";

/** A published excerpt, not a title or an unversioned article link. */
export function readPinnedRouteEvidence(
    corpus: OnlineAcquisitionCorpus,
    title: string,
    heading: string,
    select: (wikitext: string) => string | undefined,
): SourceEvidence | undefined {
    const page = corpus.getPageObservation("warframe_wiki", title);
    if (!page || page.resolvedTitle !== title || page.missing || page.isExternalOrInterwikiRedirect || !page.permanentUrl || !page.revid || !page.sha256) return;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === heading);
    const field = section && select(section.wikitext);
    if (!section || !field || !section.wikitext.includes(field)) return;
    return { source: "warframe-wiki", dataset: `Warframe Wiki: ${title}`, sourceUrl: page.permanentUrl,
        sourceRevision: `revid:${page.revid}`, recordKey: page.sha256, locator: section.locator, field,
        retrievedAt: page.retrievedAtUtc, authorityLabel: "Warframe Wiki", confidence: "verified" };
}

const FORTUNA_CONTAINER = "data:container/fortuna/resource-containers";
const FORTUNA_MINERALS = new Map([
    ["SolarisCommonGemAItem", ["Phasmin", "Acquisition"]], ["SolarisCommonGemBItem", ["Noctrul", "Acquisition"]],
    ["SolarisCommonOreAItem", ["Travoride", "Lead"]], ["SolarisCommonOreBItem", ["Axidite", "Lead"]],
    ["SolarisRareGemAItem", ["Amarast", "Acquisition"]], ["SolarisRareOreAItem", ["Hesperon", "Lead"]],
    ["SolarisUncommonOreItem", ["Venerol", "Lead"]],
].map(([leaf, identity]) => [`items:/Lotus/Types/Items/Gems/Solaris/${leaf}`, identity as [string, string]]));

const PLATINUM = "data:market/platinum";
const GREATER_LENS = "items:/Lotus/Types/Items/MiscItems/FocusLensGreater";
const RIVEN_SPLICER = "items:/Lotus/Types/Items/MiscItems/RivenSplicer";

function attachPinnedPayout(route: AcquisitionRoute, proof: SourceEvidence, corroboration: SourceEvidence[] = []) {
    route.evidence = [proof, ...corroboration];
    route.rewardAlias = { ...route.rewardAlias, sourceDataset: proof.dataset, evidence: proof };
}

/** Reconcile existing exact producers without minting parallel copies of their routes. */
export function reconcileVerifiedPrimaryPayoutRoutes(routes: readonly AcquisitionRoute[], corpus: OnlineAcquisitionCorpus): void {
    for (const route of routes) {
        if (route.sourceId === FORTUNA_CONTAINER && route.sourceKind === "other" && route.context.stageLabel === "Open resource containers") {
            const mineral = FORTUNA_MINERALS.get(route.rewardItemId);
            if (!mineral) continue;
            const [title, heading] = mineral;
            const proof = readPinnedRouteEvidence(corpus, title, heading, text => text.split("\n").find(line =>
                line.startsWith("*Dropped from storage containers found in Orb Vallis,")
                || /(?:can|Can) also drop from any container in \[\[Orb Vallis\]\]\./.test(line)));
            if (!proof) throw new Error(`No pinned Orb Vallis container payout for ${title}.`);
            // Keep the local import's exact identity for the gathering crosswalk,
            // but cite the item article as proof of this container payout.
            attachPinnedPayout(route, proof, route.evidence.filter(ev => ev.dataset === "WFCD: Orb Vallis resource gathering")
                .map((ev) => {
                    const copy = { ...ev };
                    delete copy.sourceUrl;
                    return copy;
                }));
            route.prerequisites = [sourcePrerequisiteGate(PR.HUB_FORTUNA)];
            route.prerequisitesDisposition = "known";
        } else if (route.rewardItemId === GREATER_LENS && route.sourceId === PLATINUM && route.sourceKind === "market"
            && route.id === "route:wiki/greater-focus-lens-market") {
            const offer = /^Blueprints can be bought with credits from the '''Components''' section of the \[\[Market\]\] upon completing \[\[The Second Dream\]\] quest, with complete Greater Lenses purchasable for \{\{pc\|(\d+)\}\}\./m;
            const proof = readPinnedRouteEvidence(corpus, "Greater Lens", "Acquisition", text => offer.exec(text)?.[0]);
            const amount = Number(proof?.field && offer.exec(proof.field)?.[1]);
            if (!proof || !Number.isSafeInteger(amount) || amount <= 0) throw new Error("No pinned Greater Lens Market price.");
            attachPinnedPayout(route, proof);
            route.context = { vendorId: PLATINUM, locationLabel: "In-Game Market" };
            route.costs = [{ currencyId: "currency:platinum", amount }];
            route.costsDisposition = "known";
            route.prerequisites = [sourcePrerequisiteGate(PR.SECOND_DREAM)];
            route.prerequisitesDisposition = "known";
        } else if (route.rewardItemId === RIVEN_SPLICER && route.sourceId === "data:activity/the-icebind" && route.context.tableId === "icebind/completion") {
            const proof = readPinnedRouteEvidence(corpus, "The Icebind", "Rewards > Crested Frozen Chests", text =>
                /^All players will receive a Crested Frozen Key[^\n]*\n\n;Guaranteed rewards:\n\* \{\{Resource\|Riven Splicer\}\}$/m.exec(text)?.[0]);
            if (!proof) throw new Error("No pinned Icebind Crested Frozen Chest grant for Riven Splicer.");
            attachPinnedPayout(route, proof);
            route.context = { ...route.context, tableId: "icebind/crested-frozen-chest/guaranteed", stageLabel: "Open the Crested Frozen Chest" };
        }
    }
}
