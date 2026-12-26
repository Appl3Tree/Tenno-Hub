import { SY } from "../ids/syndicateIds";

/** The same source IDs used by the acquisition catalog and source registry. */
export const SYNDICATE_SOURCE_IDS: Record<string, string> = {
    [SY.FORNAX_ALLIANCE]: "data:vendor/syndicate/fornax-alliance",
    [SY.CLEAVING_GLAIVE]: "data:vendor/syndicate/cleaving-glaive",
    [SY.STEEL_MERIDIAN]: "data:vendor/syndicate/steel-meridian",
    [SY.ARBITERS_OF_HEXIS]: "data:vendor/syndicate/arbiters-of-hexis",
    [SY.CEPHALON_SUDA]: "data:vendor/syndicate/cephalon-suda",
    [SY.THE_PERRIN_SEQUENCE]: "data:vendor/syndicate/the-perrin-sequence",
    [SY.RED_VEIL]: "data:vendor/syndicate/red-veil",
    [SY.NEW_LOKA]: "data:vendor/syndicate/new-loka",
    [SY.OSTRON]: "data:vendor/cetus/ostron",
    [SY.THE_QUILLS]: "data:vendor/cetus/quills",
    [SY.SOLARIS_UNITED]: "data:vendor/fortuna/solaris-united",
    [SY.VENTKIDS]: "data:vendor/fortuna/ventkids",
    [SY.VOX_SOLARIS]: "data:vendor/fortuna/vox-solaris",
    [SY.ENTRATI]: "data:vendor/deimos/entrati",
    [SY.CAVIA]: "data:vendor/sanctum/cavia",
    [SY.NECRALOID]: "data:vendor/deimos/necraloid",
    [SY.THE_HOLDFASTS]: "data:vendor/zariman/holdfasts",
    [SY.THE_HEX]: "data:vendor/hollvania/the-hex",
    [SY.CONCLAVE]: "data:vendor/syndicate/conclave",
    [SY.CEPHALON_SIMARIS]: "data:vendor/simaris",
    [SY.KAHLS_GARRISON]: "data:vendor/kahl-garrison/chipper",
    [SY.OPERATIONAL_SUPPLY]: "data:vendor/syndicate/operational-supply",
    [SY.NIGHTWAVE]: "data:nightwave/cred-offerings",
    [SY.NIGHTCAP]: "data:vendor/fortuna/nightcap",
};

// Older acquisition records use these equivalent vendor registry entries.
const legacyVendorSources: Record<string, string> = {
    "data:vendor/syndicate/ostron": "data:vendor/cetus/ostron",
    "data:vendor/syndicate/the-quills": "data:vendor/cetus/quills",
    "data:vendor/syndicate/solaris-united": "data:vendor/fortuna/solaris-united",
    "data:vendor/syndicate/ventkids": "data:vendor/fortuna/ventkids",
    "data:vendor/syndicate/vox-solaris": "data:vendor/fortuna/vox-solaris",
    "data:vendor/syndicate/entrati": "data:vendor/deimos/entrati",
    "data:vendor/syndicate/necraloid": "data:vendor/deimos/necraloid",
    "data:vendor/syndicate/the-holdfasts": "data:vendor/zariman/holdfasts",
    "data:vendor/syndicate/cephalon-simaris": "data:vendor/simaris",
    "data:vendor/syndicate/kahls-garrison": "data:vendor/kahl-garrison/chipper",
    "data:vendor/sanctum/cavia": "data:vendor/syndicate/cavia",
    "data:vendor/hollvania/the-hex": "data:vendor/syndicate/the-hex",
    "data:vendor/1999/the-hex": "data:vendor/syndicate/the-hex",
};

/** Return the stable source-registry ID for a vendor, including legacy aliases. */
export function canonicalizeVendorSourceId(sourceId: string): string {
    const normalized = String(sourceId ?? "").trim();
    return legacyVendorSources[normalized] ?? normalized;
}
