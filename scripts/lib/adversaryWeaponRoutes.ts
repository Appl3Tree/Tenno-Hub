import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";

export const KUVA_SOURCE_ID = "data:lich/kuva";
export const SISTER_SOURCE_ID = "data:lich/tenet";
export const ERGO_SOURCE_ID = "data:vendor/relay/ergo-glast";
export const CORRUPTED_HOLOKEY_ID = "items:/Lotus/Types/Items/MiscItems/GranumBucks";

const KUVA_NAMES = [
    "Kuva Ayanga", "Kuva Brakk", "Kuva Bramma", "Kuva Chakkhurr", "Kuva Drakgoon", "Kuva Ghoulsaw",
    "Kuva Grattler", "Kuva Hek", "Kuva Hind", "Kuva Karak", "Kuva Kohm", "Kuva Kraken", "Kuva Nukor",
    "Kuva Ogris", "Kuva Quartakk", "Kuva Seer", "Kuva Shildeg", "Kuva Sobek", "Kuva Tonkor", "Kuva Twin Stubbas", "Kuva Zarr",
] as const;
const SISTER_NAMES = [
    "Tenet Arca Plasmor", "Tenet Cycron", "Tenet Detron", "Tenet Diplos", "Tenet Envoy", "Tenet Flux Rifle",
    "Tenet Glaxion", "Tenet Plinx", "Tenet Quanta", "Tenet Spirex", "Tenet Tetra",
] as const;
const ERGO_NAMES = ["Tenet Agendus", "Tenet Exec", "Tenet Ferrox", "Tenet Grigori", "Tenet Livia"] as const;

export const ADVERSARY_WEAPON_NAMES = [...KUVA_NAMES, ...SISTER_NAMES, ...ERGO_NAMES] as const;

const officialKuva: SourceEvidence = {
    source: "official", dataset: "Warframe Update 26: The Old Blood",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/26-0-0",
    field: "Vanquishing a Lich grants its unique Kuva weapon", confidence: "verified",
};
const wikiKuva: SourceEvidence = {
    source: "warframe-wiki", dataset: "Warframe Wiki: Kuva Weapons",
    sourceUrl: "https://wiki.warframe.com/w/Kuva_Weapons",
    field: "Kuva weapon identity and Kuva Lich acquisition", confidence: "verified",
};
const officialSister: SourceEvidence = {
    source: "official", dataset: "Warframe Update 30.5: Sisters of Parvos",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/30-5-0",
    field: "Vanquishing a Sister grants her Tenet weapon", confidence: "verified",
};
const wikiSister: SourceEvidence = {
    source: "warframe-wiki", dataset: "Warframe Wiki: Tenet Weapons",
    sourceUrl: "https://wiki.warframe.com/w/Tenet_Weapons",
    field: "Ranged Tenet weapon identity and Sister acquisition", confidence: "verified",
};
const officialErgo: SourceEvidence = {
    source: "official", dataset: "Warframe Update 30.5: Sisters of Parvos",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/30-5-0",
    field: "Corrupted Holokeys and Ergo Glast Tenet weapon offerings", confidence: "verified",
};
const wikiErgo: SourceEvidence = {
    source: "warframe-wiki", dataset: "Warframe Wiki: Ergo Glast",
    sourceUrl: "https://wiki.warframe.com/w/Ergo_Glast",
    field: "Tenet melee and speargun offerings cost 40 Corrupted Holokeys and rotate", confidence: "verified",
};

const idForName = (catalog: Readonly<Record<string, { displayName?: string | null }>>, name: string): string => {
    const matches = Object.values(catalog).filter((record) => record.displayName === name && !name.endsWith(" Blueprint"));
    if (matches.length !== 1) throw new Error(`Expected one exact adversary catalog identity for ${name}; found ${matches.length}`);
    return Object.entries(catalog).find(([, record]) => record === matches[0])![0];
};

function routeFor(catalog: Readonly<Record<string, { displayName?: string | null }>>, name: string, sourceId: string,
    sourceKind: AcquisitionRoute["sourceKind"], prerequisites: AcquisitionRoute["prerequisites"], evidence: SourceEvidence[], costs: AcquisitionRoute["costs"], availability: AcquisitionRoute["availability"], rotation?: string): AcquisitionRoute {
    const rewardItemId = idForName(catalog, name);
    const key = `${rewardItemId}|${sourceId}`;
    const digest = createHash("sha256").update(key).digest("hex").slice(0, 24);
    const aliasEvidence = evidence[1] ?? evidence[0]!;
    return AcquisitionRouteSchema.parse({
        id: `route:adversary-weapon/${digest}`, rewardItemId,
        rewardAlias: { value: name, scope: "exact-source", sourceDataset: aliasEvidence.dataset,
            rationale: "The authoritative adversary weapon source identifies this exact built weapon.", evidence: aliasEvidence },
        sourceId, sourceKind, context: { ...(rotation ? { rotation } : {}), locationLabel: sourceId === ERGO_SOURCE_ID ? "Relay" : undefined },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: costs.length ? "known" : "none", costs,
        prerequisitesDisposition: "known", prerequisites, availability, evidence,
    });
}

/** Build the direct, built-weapon acquisition alternatives for the current adversary gap set. */
export function buildAdversaryWeaponRoutes(catalog: Readonly<Record<string, { displayName?: string | null }>>): AcquisitionRoute[] {
    const routes = [
        ...KUVA_NAMES.map((name) => routeFor(catalog, name, KUVA_SOURCE_ID, "other", [{ kind: "other", id: PR.ACTIVITY_KUVA_LICH }], [officialKuva, wikiKuva], [], "available")),
        ...SISTER_NAMES.map((name) => routeFor(catalog, name, SISTER_SOURCE_ID, "other", [{ kind: "other", id: PR.ACTIVITY_SISTER_PARVOS }], [officialSister, wikiSister], [], "available")),
        ...ERGO_NAMES.map((name) => routeFor(catalog, name, ERGO_SOURCE_ID, "vendor", [{ kind: "other", id: PR.ACTIVITY_VOID_STORMS }], [officialErgo, wikiErgo], [{ currencyId: CORRUPTED_HOLOKEY_ID, amount: 40 }], "available", "Ergo Glast four-day rotation")),
    ];
    return routes.sort((a, b) => a.id.localeCompare(b.id));
}

export function auditAdversaryWeaponRoutes(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, { displayName?: string | null }>>): void {
    const expected = buildAdversaryWeaponRoutes(catalog);
    const actual = routes.filter((route) => route.id.startsWith("route:adversary-weapon/"));
    if (actual.length !== expected.length || new Set(actual.map((route) => route.rewardItemId + "|" + route.sourceId)).size !== expected.length)
        throw new Error(`Adversary weapon route count changed: expected ${expected.length}, found ${actual.length}`);
    const exactFacts = (route: AcquisitionRoute) => JSON.stringify({ ...route, id: undefined });
    const ergoCoreFacts = (route: AcquisitionRoute) => JSON.stringify({
        rewardItemId: route.rewardItemId,
        rewardAliasValue: route.rewardAlias.value,
        sourceId: route.sourceId,
        sourceKind: route.sourceKind,
        rotation: route.context.rotation,
        quantityMin: route.quantityMin,
        quantityMax: route.quantityMax,
        chance: route.chance,
        inputDisposition: route.inputDisposition,
        inputs: route.inputs,
        costsDisposition: route.costsDisposition,
        costs: route.costs,
        prerequisitesDisposition: route.prerequisitesDisposition,
        availability: route.availability,
    });
    for (const route of expected) {
        const actualRoute = actual.find((candidate) => candidate.rewardItemId === route.rewardItemId && candidate.sourceId === route.sourceId);
        if (!actualRoute) throw new Error(`Adversary weapon route changed: ${route.rewardItemId}`);
        if (route.sourceId !== ERGO_SOURCE_ID) {
            if (exactFacts(actualRoute) !== exactFacts(route)) throw new Error(`Adversary weapon route changed: ${route.rewardItemId}`);
            continue;
        }
        const validGate = actualRoute.prerequisites.length === 1
            && (actualRoute.prerequisites[0]?.id === PR.ACTIVITY_VOID_STORMS || actualRoute.prerequisites[0]?.id === PR.HUB_RELAY);
        const hasExpectedEvidence = route.evidence.every((ev) =>
            actualRoute.evidence.some((cand) => JSON.stringify(cand) === JSON.stringify(ev)),
        );
        if (ergoCoreFacts(actualRoute) !== ergoCoreFacts(route) || !validGate || !hasExpectedEvidence) {
            throw new Error(`Adversary weapon route changed: ${route.rewardItemId}`);
        }
    }
}
