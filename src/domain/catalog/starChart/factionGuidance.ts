import { FACTION_DAMAGE_TYPE_MODIFIERS, type DamageType } from "../../logic/damageRuleset";
import type { StarChartNode } from "../../models/starChart";
import { wikiEvidence, type StarChartEvidence } from "./starChartEvidence";

export type StarChartFactionGuidance = {
    readonly faction: string;
    /** Additive faction damage-type modifiers, not status effects or boss mechanics. */
    readonly modifiers: Readonly<Partial<Record<DamageType, number>>>;
    readonly evidence: StarChartEvidence;
    readonly note?: string;
};

const STANDARD_FACTION_EVIDENCE = wikiEvidence("Damage_Type_Modifier#Damage_Type_Modifier_by_Faction");
const FACTION_ALIASES: Readonly<Record<string, string>> = {
    corrupted: "orokin",
    "the corrupted": "orokin",
    "deimos infested": "infested deimos",
    "kuva fortress": "kuva grineer",
    amalgam: "corpus amalgam",
    murmur: "the murmur",
    sentients: "sentient",
    "techrot (1999)": "techrot",
    "scaldra (1999)": "scaldra",
};
const STANDARD_GUIDANCE: Readonly<Partial<Record<string, StarChartFactionGuidance>>> = {
    grineer: { faction: "Grineer", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.grineer!, evidence: STANDARD_FACTION_EVIDENCE },
    "kuva grineer": { faction: "Kuva Grineer", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS["kuva grineer"]!, evidence: STANDARD_FACTION_EVIDENCE },
    corpus: { faction: "Corpus", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.corpus!, evidence: STANDARD_FACTION_EVIDENCE },
    "corpus amalgam": { faction: "Corpus Amalgam", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS["corpus amalgam"]!, evidence: STANDARD_FACTION_EVIDENCE },
    infested: { faction: "Infested", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.infested!, evidence: STANDARD_FACTION_EVIDENCE },
    "infested deimos": { faction: "Deimos Infested", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS["infested deimos"]!, evidence: STANDARD_FACTION_EVIDENCE },
    orokin: { faction: "Orokin / Corrupted", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.orokin!, evidence: STANDARD_FACTION_EVIDENCE },
    "the murmur": { faction: "The Murmur", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS["the murmur"]!, evidence: STANDARD_FACTION_EVIDENCE },
    zariman: { faction: "Zariman Void enemies", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.zariman!, evidence: STANDARD_FACTION_EVIDENCE,
        note: "This is the Void-aligned enemy group, not every enemy aboard the Zariman." },
    sentient: { faction: "Sentient", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.sentient!, evidence: STANDARD_FACTION_EVIDENCE,
        note: "Check unit mechanics separately for adaptation and Void damage interactions." },
    narmer: { faction: "Narmer", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.narmer!, evidence: STANDARD_FACTION_EVIDENCE },
    techrot: { faction: "Techrot", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.techrot!, evidence: STANDARD_FACTION_EVIDENCE },
    scaldra: { faction: "Scaldra", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.scaldra!, evidence: STANDARD_FACTION_EVIDENCE },
    anarchs: { faction: "Anarchs", modifiers: FACTION_DAMAGE_TYPE_MODIFIERS.anarchs!, evidence: STANDARD_FACTION_EVIDENCE },
    // Update 45 chart guidance; never apply these rows to other Sentient or Anarch enemies.
    "fornax drowners": { faction: "Fornax Drowners", modifiers: { cold: 0.5, electricity: 0.5, toxin: -0.5 },
        evidence: wikiEvidence("Damage/Fornax_Drowners"), note: "Black Rain changes some enemies' attacks and can spawn Fornax Vulchies." },
    "sump dazannah": { faction: "Sump Dazannah", modifiers: { impact: 0.5, tau: 0.5, radiation: -0.5 },
        evidence: wikiEvidence("Damage/Sump_Dazannah"), note: "Present-day Perita's Sump is not the Dark Refractory's Anarch faction." },
};

export function getFactionGuidance(faction: string | undefined): StarChartFactionGuidance | undefined {
    if (!faction) return undefined;
    const key = faction.trim().toLowerCase();
    const canonical = Object.hasOwn(FACTION_ALIASES, key) ? FACTION_ALIASES[key]! : key;
    return Object.hasOwn(STANDARD_GUIDANCE, canonical) ? STANDARD_GUIDANCE[canonical] : undefined;
}

/** Static chart faction is not a prediction of a rotating or mixed mission's enemies. */
export function getStarChartNodeFactionGuidance(
    node: Pick<StarChartNode, "id" | "planetId" | "nodeType" | "faction">,
    observedFaction?: string,
): StarChartFactionGuidance | undefined {
    if (node.nodeType === "hub" || node.nodeType === "junction") return undefined;
    if (observedFaction) return getFactionGuidance(observedFaction);
    if (node.planetId === "region:zariman") return undefined;
    if (node.id === "node:mr/deimos/cambion-drift") return getFactionGuidance("deimos infested");
    if (node.faction === "Grineer" && node.planetId === "region:kuva_fortress") return getFactionGuidance("kuva grineer");
    return getFactionGuidance(node.faction);
}
