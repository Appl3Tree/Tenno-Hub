import type { ItemAcquisitionDisposition } from "../items/itemAcquisitionDispositions";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS, type AdversaryBlueprintWrapperInfo } from "./adversaryBlueprintWrappers";
import { getCanonicalCatalogId } from "./catalogIdentity";
import {
    getNonPlayableRecordInfo,
    isDeclaredQuarantinedHoldPath,
    resolveVerifiedTradability,
    type NonPlayableCatalogRecordInfo,
} from "./unreleasedCatalogRecords";

export type CatalogReleaseStatus =
    | "playable"
    | "redirected_wrapper"
    | "unresolved_release"
    | "unreleased_unverified"
    | "internal_sub_item"
    | "retired_unobtainable"
    | "retired_legacy_owned";

export type CatalogTradabilityDecision = {
    tradable: boolean;
    /** Null when neither the record's metadata nor an authoritative override gives an answer. */
    verifiedTradable: boolean | null;
};

export type CatalogRecordEligibility = {
    canonicalId: string;
    rawPath: string;
    releaseStatus: CatalogReleaseStatus;
    nonPlayableInfo: NonPlayableCatalogRecordInfo | null;
    isPlayable: boolean;
    canOwn: boolean;
    canPinGoal: boolean;
    canOpenInPlanner: boolean;
    canShowAcquisitionRoutes: boolean;
    tradability: CatalogTradabilityDecision;
    authoritativeDisposition: ItemAcquisitionDisposition | null;
};

// These releases stopped distributing new copies but did not retrieve existing stock.
// Do not infer this from a generated disposition's status or a sibling's name.
const RETIRED_LEGACY_PATHS: Readonly<Record<string, true>> = {
    // https://www.warframe.com/en/patch-notes/pc/24-0-0 (Assault Mode)
    "/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth": true,
    "/Lotus/Types/Sentinels/SentinelPrecepts/BoomStick": true,
    "/Lotus/Types/Sentinels/SentinelPrecepts/TnCrossAttack": true,
    "/Lotus/Types/Sentinels/SentinelPrecepts/Warrior": true,
    // https://wiki.warframe.com/w/Helminth_Ferocity
    "/Lotus/Upgrades/Mods/Sentinel/Kubrow/ChargerFinisherMod": true,
    // https://www.warframe.com/en/patch-notes/pc/34-0-0 (Flawed Mods)
    "/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponAmmoMaxModBeginner": true,
    // https://wiki.warframe.com/w/Beacons_(Prosecutor)
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentA": true,
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentB": true,
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentC": true,
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentD": true,
    "/Lotus/Types/Items/MiscItems/HekNavCode": true,
    // https://wiki.warframe.com/w/Meso_V20 (all refinements)
    "/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeABronze": true,
    "/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeASilver": true,
    "/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeAGold": true,
    "/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeAPlatinum": true,
};

type RedirectDisposition = ItemAcquisitionDisposition & { status: "wrapper-redirect"; redirectTargetId: string };

export const DELIVERY_REDIRECT_WRAPPERS: ReadonlyMap<string, RedirectDisposition> = new Map([
    ["items:/Lotus/StoreItems/Types/Items/FusionTreasures/OroFusexF", {
        status: "wrapper-redirect", label: "Reward Delivery Record",
        reason: "The reward delivers an Ayatan Anasa Sculpture. This delivery record is not a separate sculpture.",
        wikiUrl: "https://wiki.warframe.com/w/Ayatan_Treasures?oldid=2836600#Sculptures",
        redirectTargetId: "items:/Lotus/Types/Items/FusionTreasures/OroFusexF",
    }],
    ["items:/Lotus/StoreItems/Types/Recipes/Components/OrokinReactorBlueprint", {
        status: "wrapper-redirect", label: "Reward Delivery Record",
        reason: "The reward delivers the Orokin Reactor Blueprint, not a separate Store blueprint.",
        wikiUrl: "https://wiki.warframe.com/w/Orokin_Reactor?oldid=2825406#Blueprint",
        redirectTargetId: "items:/Lotus/Types/Recipes/Components/OrokinReactorBlueprint",
    }],
    ...[
        "items:/Lotus/StoreItems/Upgrades/Mods/FusionBundles/RareFusionBundle",
        "items:/Lotus/Upgrades/Mods/FusionBundles/RareFusionBundle",
    ].map((id): [string, RedirectDisposition] => [id, {
        status: "wrapper-redirect", label: "Endo Delivery Record",
        reason: "This reward adds Endo to your account balance, not a separate item to your inventory.",
        wikiUrl: "https://wiki.warframe.com/w/Endo?oldid=2810561",
        redirectTargetId: "currency:endo",
    }]),
]);

const INFESTED_STRIKES = "/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/";
export const CONCLAVE_STRIKE_VARIANTS: ReadonlyMap<string, RedirectDisposition> = new Map(([
    ["One", "Plague Kripath", "Plague_Kripath", 2801725],
    ["Two", "Plague Keewar", "Plague_Keewar", 2801726],
] as const).map(([key, name, title, revision]): [string, RedirectDisposition] => [`items:${INFESTED_STRIKES}PvPVariantInfestedTip${key}`, {
    status: "wrapper-redirect", label: "Conclave Strike Variant",
    reason: `This is the Conclave variant of ${name}. Acquire the standard Zaw strike; this variant has no separate acquisition entry.`,
    wikiUrl: `https://wiki.warframe.com/w/${title}?oldid=${revision}#Acquisition`,
    redirectTargetId: `items:${INFESTED_STRIKES}InfestedTip${key}`,
}]));

const UNRESOLVED_RELEASE_DISPOSITION: ItemAcquisitionDisposition = {
    status: "unresolved",
    label: "Release Status Unverified",
    reason: "Release status not yet verified in primary sources; held out of playable catalog until confirmed.",
    wikiUrl: "", // No authoritative citation exists for a hold.
};

export function getStandaloneCatalogRedirect(idOrPath: string): RedirectDisposition | undefined {
    const id = idOrPath.startsWith("/Lotus/") ? `items:${idOrPath}` : idOrPath;
    return DELIVERY_REDIRECT_WRAPPERS.get(id) ?? CONCLAVE_STRIKE_VARIANTS.get(id);
}

function pathFromId(id: string): string {
    return id.slice(id.indexOf(":") + 1);
}

const UPGRADE_PATH = /^\/Lotus\/Upgrades\/(?:Mods\/(?!FusionBundles\/)|CosmeticEnhancers\/|EmpoweredHeavyMelee\/|Grimoire\/|Focus\/(?:Attack|Defense|Power|Tactic|Ward)\/)/;
const AUGMENT_PATH = /^\/Lotus\/Powersuits\/.*(?:Augment\w*Card(?:Base)?|DisablePassiveMod|InnateUpdate)$/;
const PRECEPT_PATH = /^\/Lotus\/Types\/(?:Sentinels\/SentinelPrecepts\/|Friendly\/Pets\/(?:BeastWeapons\/Stances\/|CatbrowPetPrecepts\/|CreaturePets\/CreaturePrecepts\/|KubrowPetPrecepts\/|MoaPets\/MoaPetPrecept\/|ZanukaPets\/ZanukaPetPrecepts\/))/;
const ENGINE_UPGRADE_PATH = /^\/Lotus\/(?:Types\/Game\/(?:[A-Za-z]*CosmeticEnhancer|[A-Za-z]*ArtifactUpgrades?(?:\/BaseArtifactUpgrade)?|LotusAuraUpgrade|SentinelPrecept(?:\/MoaPetPrecept)?)$|Types\/LotusMeleeTree\/|Weapons\/(?:Tenno\/Melee\/MeleeTrees\/|CrewShip\/.*Innate\w*RandomMod$))/;
// The upgrade export also includes a handful of individual records outside its regular path families.
const EXACT_UPGRADE_PATHS: Readonly<Record<string, true>> = {
    "/Lotus/Upgrades/Tau/HealthPickupGivesArmourMax": true,
    "/Lotus/Types/Friendly/PlayerControllable/Weapons/DuviriDualSwordDefaultUpgrade": true,
    "/Lotus/Animations/FlightSuit/TestMeleeAttacks/FairyMeleeTree": true,
    "/Lotus/Types/Recipes/SolarisRecipes/Arcanes/BulletToBatteryBlueprint": true,
    "/Lotus/Types/Recipes/SolarisRecipes/Arcanes/EnergyEfficiencyOnHeadshotBlueprint": true,
    "/Lotus/Types/Recipes/SolarisRecipes/Arcanes/EyeInTheSkyBlueprint": true,
    "/Lotus/Weapons/Grineer/KuvaLich/Upgrades/InnateDamageRandomMod": true,
    "/Lotus/Weapons/Tenno/Archwing/Primary/ThanoTechArchLongGun/MausolonPassiveDescUpgrade": true,
    "/Lotus/Weapons/Tenno/LongGuns/Gunbrella/ShrineMaidenGunbrellaAugment": true,
    "/Lotus/Weapons/Tenno/Melee/Polearms/Naginata/ShrineMaidenNaginataAugment": true,
    "/Lotus/Weapons/Tenno/Melee/Swords/DaxDuviriTwoHandedKatana/DaxDuviriTwoHandKatanaInnateModAI": true,
};

function exactCanonicalId(id: string, path: string): string {
    if (!path.startsWith("/Lotus/") || (id !== path && !/^(?:items|mods|arcanes):/i.test(id))) {
        return getCanonicalCatalogId(id);
    }

    // The item export and upgrade export can record the same path under different prefixes.
    // Only reconcile exact paths here, not variant families, crafted products, or redirected acquisition entries.
    const isUpgrade = UPGRADE_PATH.test(path) || AUGMENT_PATH.test(path) || PRECEPT_PATH.test(path)
        || ENGINE_UPGRADE_PATH.test(path) || Object.hasOwn(EXACT_UPGRADE_PATHS, path);
    const exactId = isUpgrade ? `mods:${path}` : `items:${path}`;
    // Delivery and presentation variants retain their exact record IDs even
    // when the display index aliases them to the underlying collectible.
    return path.startsWith("/Lotus/StoreItems/") || getStandaloneCatalogRedirect(exactId) ? exactId : getCanonicalCatalogId(exactId);
}

// Preserve the requested identity for redirects and display; use its export
// path for release policy so a StoreItems alias cannot bypass a hold.
function releaseLookupPath(path: string): string {
    return path.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
}

/** DE Hotfix 32.2.9: claiming Grustrag Bolt Release applies it immediately. */
export function isImmediatelyAppliedFoundryResult(id: string): boolean {
    return releaseLookupPath(pathFromId(id.trim())) === "/Lotus/Types/Recipes/Components/BrandRemovalFakeItem";
}

function nonPlayableInfoFor(path: string, canonicalId: string): NonPlayableCatalogRecordInfo | null {
    const lookupPath = releaseLookupPath(path);
    const canonicalPath = releaseLookupPath(pathFromId(canonicalId));
    return getNonPlayableRecordInfo(lookupPath)
        ?? (canonicalPath === lookupPath ? null : getNonPlayableRecordInfo(canonicalPath));
}

function unresolvedReleaseHoldFor(path: string, canonicalId: string): boolean {
    const lookupPath = releaseLookupPath(path);
    const canonicalPath = releaseLookupPath(pathFromId(canonicalId));
    return isDeclaredQuarantinedHoldPath(lookupPath)
        || (canonicalPath !== lookupPath && isDeclaredQuarantinedHoldPath(canonicalPath));
}

function releaseStatusFor(
    canonicalId: string,
    nonPlayableInfo: NonPlayableCatalogRecordInfo | null,
): CatalogReleaseStatus {
    switch (nonPlayableInfo?.status) {
        case "unreleased_unverified": return "unreleased_unverified";
        case "internal_engine_record": return "internal_sub_item";
        case "retrieved_unobtainable": return "retired_unobtainable";
        default:
            return canonicalId === "relic:meso/v20" || Object.hasOwn(RETIRED_LEGACY_PATHS, pathFromId(canonicalId))
                ? "retired_legacy_owned"
                : "playable";
    }
}

function authoritativeDispositionFor(info: NonPlayableCatalogRecordInfo): ItemAcquisitionDisposition {
    return {
        status: "unreleased",
        label: info.label,
        reason: info.reason,
        wikiUrl: info.evidenceUrl,
        evidenceLinks: [{ label: info.evidenceLabel, url: info.evidenceUrl }],
    };
}

function deliveryDispositionFor(wrapper: AdversaryBlueprintWrapperInfo): ItemAcquisitionDisposition {
    return {
        status: "wrapper-redirect",
        label: "Adversary Weapon Delivery Blueprint",
        reason: wrapper.rationale,
        wikiUrl: wrapper.wikiUrl,
        redirectTargetId: wrapper.parentWeaponId,
    };
}

export function formatPlayerAuthoritativeDisposition(eligibility: CatalogRecordEligibility): ItemAcquisitionDisposition | null {
    const base = eligibility.authoritativeDisposition;
    if (!base || base.status === "unresolved") return base;
    const cleanReason = base.reason.replace(/\s*\(\/Lotus\/[^)]+\)/g, "").replace(/\s+\/Lotus\/[^\s.;,)]+/g, "");
    const cleanDistinct = eligibility.nonPlayableInfo?.distinctFrom?.replace(/\s*\(\/Lotus\/[^)]+\)/g, "").trim();
    const distinctSuffix = cleanDistinct && !cleanReason.includes(cleanDistinct) ? ` Distinct from ${cleanDistinct}.` : "";
    return {
        ...base,
        reason: `${cleanReason}${distinctSuffix}`,
        tradableNote: base.tradableNote ?? (
            eligibility.releaseStatus === "retired_unobtainable"
                ? "Untradeable after retrieval."
                : "Not a publicly obtainable or tradable item."
        ),
    };
}

export function evaluateCatalogRecordEligibility(
    catalogIdOrPath: string,
    opts?: { rawTradable?: boolean | null; rawName?: string | null },
): CatalogRecordEligibility {
    const id = catalogIdOrPath.trim();
    const rawPath = pathFromId(id);
    const canonicalId = exactCanonicalId(id, rawPath);
    const hold = unresolvedReleaseHoldFor(rawPath, canonicalId);
    const nonPlayableInfo = hold ? null : nonPlayableInfoFor(rawPath, canonicalId);
    const redirect = getStandaloneCatalogRedirect(canonicalId);
    const adversaryWrapper = ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.get(canonicalId);
    const canShowAcquisitionRoutes = nonPlayableInfo === null && !hold && !redirect;
    const isPlayable = canShowAcquisitionRoutes && !adversaryWrapper;
    const canOwn = isPlayable && !isImmediatelyAppliedFoundryResult(canonicalId);
    const tradable = canOwn && resolveVerifiedTradability(canonicalId, opts?.rawTradable === true);
    const verifiedTradable = tradable || !canOwn || opts?.rawTradable != null
        || !resolveVerifiedTradability(canonicalId, true)
        ? tradable
        : null;

    return {
        canonicalId,
        rawPath,
        releaseStatus: hold ? "unresolved_release"
            : redirect || adversaryWrapper ? "redirected_wrapper" : releaseStatusFor(canonicalId, nonPlayableInfo),
        nonPlayableInfo,
        isPlayable,
        canOwn,
        canPinGoal: canOwn,
        canOpenInPlanner: canOwn,
        // Adversary delivery lookups may follow the exact redirect, but the
        // other wrapper rows and holds must not surface standalone routes.
        canShowAcquisitionRoutes,
        tradability: { tradable, verifiedTradable },
        authoritativeDisposition: nonPlayableInfo ? authoritativeDispositionFor(nonPlayableInfo)
            : hold ? UNRESOLVED_RELEASE_DISPOSITION : redirect ?? (adversaryWrapper ? deliveryDispositionFor(adversaryWrapper) : null),
    };
}

/** Recipe outputs may be applied without becoming separately countable items. */
export function isRecordRecipeOutputEligible(id: string): boolean {
    const requested = id.trim();
    const path = pathFromId(requested);
    const canonicalId = exactCanonicalId(requested, path);
    return !getStandaloneCatalogRedirect(canonicalId) && !ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.has(canonicalId)
        && !unresolvedReleaseHoldFor(path, canonicalId) && nonPlayableInfoFor(path, canonicalId) === null;
}

export function isRecordOwnable(id: string): boolean {
    return !isImmediatelyAppliedFoundryResult(id) && isRecordRecipeOutputEligible(id);
}

export function isRecordGoalEligible(id: string): boolean {
    return isRecordOwnable(id);
}

export function isRecordPlannerEligible(id: string): boolean {
    return isRecordOwnable(id);
}

export function enforceAcquisitionDispositionPolicy(
    id: string,
    candidateDisposition: ItemAcquisitionDisposition | null | undefined,
): ItemAcquisitionDisposition | null {
    const requested = id.trim();
    const path = pathFromId(requested);
    const canonicalId = exactCanonicalId(requested, path);
    if (unresolvedReleaseHoldFor(path, canonicalId)) return UNRESOLVED_RELEASE_DISPOSITION;
    const nonPlayableInfo = nonPlayableInfoFor(path, canonicalId);
    if (nonPlayableInfo) return authoritativeDispositionFor(nonPlayableInfo);
    const redirect = getStandaloneCatalogRedirect(canonicalId);
    if (redirect) return redirect;
    const wrapper = ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.get(canonicalId);
    return wrapper ? deliveryDispositionFor(wrapper) : candidateDisposition ?? null;
}
