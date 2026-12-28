import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../../src/domain/items/internalFarmingRecord.js";
import { classifyExclusionReason } from "./generateCodexReleaseIndex.js";
import { PR } from "../../src/domain/ids/prereqIds.js";
import { SY } from "../../src/domain/ids/syndicateIds.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENCODED_INDEX_PATH = path.join(ROOT, ".cache/catalog-media-build/wfcd-encoded-index.json");
const ENCODED_INDEX_GZ_PATH = path.join(ROOT, "scripts/data/catalog-media/encoded-asset-index.v1.json.gz");
const MEDIA_DIR = path.join(ROOT, "public/media/v1");
const RUNTIME_MANIFEST_GZ = path.join(ROOT, "public/data/catalog-media.v1.auto.json.gz");
const RUNTIME_META_JSON = path.join(ROOT, "src/data/_generated/catalog-media.v1.meta.json");
const PROVENANCE_LEDGER_GZ = path.join(ROOT, "scripts/data/catalog-media/provenance-ledger.v1.json.gz");

export const TREATMENT_CODE = {
    direct: 0,
    blueprint_product: 1,
    blueprint_part: 2,
    relic_intact: 3,
    relic_exceptional: 4,
    relic_flawless: 5,
    relic_radiant: 6,
    riven_card: 7,
    beast_claws: 8,
    flawed_mod: 9,
    shared_badged: 10,
    svg_builtin: 11,
} as const;

export type ProvenanceClassification =
    | "dedicated_official_art"
    | "verified_blueprint_or_part_composition"
    | "documented_shared_game_art"
    | "local_bundled_official_art";

interface EncodedAssetRecord {
    assetKey: string;
    sourceSha256: string;
    sourceFormat: string;
    sourceWidth: number;
    sourceHeight: number;
    hasAlpha: boolean;
    trimmed: boolean;
    thumbFile: string;
    thumbWidth: number;
    thumbHeight: number;
    thumbBytes: number;
    thumbSha256: string;
    detailFile: string | null;
    detailWidth: number;
    detailHeight: number;
    detailBytes: number;
    detailSha256: string;
    provider?: string;
    sourceUrl?: string;
}

interface RawCatalogEntry {
    uniqueName?: string;
    name?: string;
    category?: string;
    imageName?: string;
    abilities?: RawCatalogEntry[];
    components?: RawCatalogEntry[];
}

const BEAST_CLAW_TO_BREED_IMG: Readonly<Record<string, string>> = {
    "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon": "KavatBreedAdarza.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/ChesaPetWeapon": "KubrowBreedChesa.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/CrescentVulpaphylaPetWeapon": "KavatBreedCrescentVulpaphyla.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/HelminthPetWeapon": "KubrowBreedHelminthCharger.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/HurasPetWeapon": "KubrowBreedHuras.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/MedjayPredasitePetWeapon": "KubrowBreedPredasiteMedjay.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/PanzerVulpaphylaPetWeapon": "KavatBreedPanzerVulpaphyla.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/PharaohPredasitePetWeapon": "KubrowBreedPredasitePharaoh.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/RaksaPetWeapon": "KubrowBreedRaksa.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SahasaPetWeapon": "KubrowBreedSahasa.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SlyVulpaphylaPetWeapon": "KavatBreedSlyVulpaphyla.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SmeetaPetWeapon": "KavatBreedSmeeta.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SunikaPetWeapon": "KubrowBreedSunika.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VascaPetWeapon": "KavatBreedVasca.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPetWeapon": "KavatBreedKhora.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPrimePetWeapon": "VenariPrime.png",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VizierPredasitePetWeapon": "KubrowBreedPredasiteVizier.png",
};

interface CuratedOverride {
    wfcdFile?: string;
    peIcon?: string;
    classification: ProvenanceClassification;
    badge?: string;
    rationale: string;
}

const CURATED_EXACT_OVERRIDES: Readonly<Record<string, CuratedOverride>> = {
    "/Lotus/Powersuits/Temple/ExaltedGuitar": {
        wfcdFile: "TempleExaltedGuitar.png",
        classification: "dedicated_official_art",
        rationale: "Temple's Exalted Guitar Lizzie uses WFCD TempleExaltedGuitar.png.",
    },
    "/Lotus/Powersuits/Wraith/Reaper": {
        wfcdFile: "WraithReaper.png",
        classification: "dedicated_official_art",
        rationale: "Sevagoth's Shadow uses WFCD WraithReaper.png.",
    },
    "/Lotus/Powersuits/Wraith/SevagothShadowPrime": {
        wfcdFile: "SevagothPrime.png",
        classification: "documented_shared_game_art",
        badge: "SHADOW",
        rationale: "Sevagoth Prime's Shadow has no standalone store icon in WFCD; paired with SevagothPrime.png + SHADOW distinction.",
    },
    "/Lotus/Powersuits/Yareli/BoardPrimeSuit": {
        wfcdFile: "MerulinaPrime.png",
        classification: "dedicated_official_art",
        rationale: "Merulina Prime uses WFCD MerulinaPrime.png.",
    },
    "/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit": {
        wfcdFile: "HoverboardCorpusADeck.png",
        classification: "documented_shared_game_art",
        rationale: "Default K-Drive vehicle uses Corpus K-Drive deck icon.",
    },
    "/Lotus/Weapons/Tenno/HackingDevices/TnHackingDevice/TnHackingDeviceWeapon": {
        wfcdFile: "EmoteParazon.png",
        classification: "documented_shared_game_art",
        rationale: "Base Parazon hacking tool uses official Parazon icon.",
    },
    "/Lotus/Types/Keys/AssassinateVayHekKey": {
        wfcdFile: "AssassinateInfestedAladVKey.png",
        classification: "dedicated_official_art",
        rationale: "Mutalist Alad V Assassinate key uses WFCD AssassinateInfestedAladVKey.png.",
    },
    "/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval": {
        wfcdFile: "OrokinCipher.png",
        classification: "documented_shared_game_art",
        badge: "TETHRA",
        rationale: "Retired Event Tethra Shield Cipher uses cipher icon with TETHRA event badge.",
    },
    "/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint": {
        wfcdFile: "OrokinCipher.png",
        classification: "verified_blueprint_or_part_composition",
        badge: "TETHRA",
        rationale: "Tethra Shield Cipher Blueprint composes cipher over blueprint schematic.",
    },
    "/Lotus/Types/Keys/Nightwave/GlassmakerBossFightKey": {
        wfcdFile: "GlassmakerShipDeco.png",
        classification: "documented_shared_game_art",
        badge: "KEY",
        rationale: "Enter Nihil's Oubliette key uses the official Nihil's Oubliette crystal asset + KEY badge.",
    },
    "/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem": {
        peIcon: "/Lotus/Interface/Icons/StoreIcons/Pickups/BeaconOrb.png",
        classification: "documented_shared_game_art",
        badge: "ABYSSAL",
        rationale: "Abyssal Beacon uses DE BeaconOrb pickup icon with ABYSSAL badge.",
    },
    "/Lotus/Types/Recipes/Components/BrandRemovalBlueprint": {
        wfcdFile: "Cipher.png",
        classification: "verified_blueprint_or_part_composition",
        badge: "G3",
        rationale: "Grustrag Bolt Release Blueprint composes release device over blueprint schematic.",
    },
    "/Lotus/Types/Recipes/Components/VorBoltRemoverBlueprint": {
        wfcdFile: "Cipher.png",
        classification: "verified_blueprint_or_part_composition",
        badge: "ASCARIS",
        rationale: "Ascaris Negator Blueprint composes negator cipher over blueprint schematic.",
    },
    "/Lotus/Types/Items/RelayRebuild/PhaseOneClanItemBlueprint": {
        wfcdFile: "GenericLandingCraftFuselage.png",
        classification: "verified_blueprint_or_part_composition",
        badge: "STRUT",
        rationale: "Pyrus Project Relay Strut Component Blueprint composes structural component over blueprint schematic.",
    },
    "/Lotus/Types/Recipes/Weapons/EventSnipetronBlueprint": {
        wfcdFile: "Snipetron.png",
        classification: "verified_blueprint_or_part_composition",
        rationale: "Snipetron Blueprint composes Snipetron rifle over blueprint schematic.",
    },
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon": {
        peIcon: "/Lotus/Interface/Icons/StoreIcons/Operator/Amps/SentTrainingAmpAssembled.png",
        classification: "dedicated_official_art",
        rationale: "Mote Amp uses the assembled training Amp icon from Digital Extremes Public Export.",
    },
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint": {
        wfcdFile: "SentAmpSet1BarrelPartA.png",
        classification: "verified_blueprint_or_part_composition",
        badge: "MOTE",
        rationale: "Mote Amp Blueprint composes Sentient Amp barrel over blueprint schematic.",
    },
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel": {
        wfcdFile: "GenericGunBarrel.png",
        classification: "documented_shared_game_art",
        rationale: "Snipetron Barrel uses standard GenericGunBarrel.png.",
    },
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronReceiver": {
        wfcdFile: "GenericGunReceiver.png",
        classification: "documented_shared_game_art",
        rationale: "Snipetron Receiver uses standard GenericGunReceiver.png.",
    },
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronStock": {
        wfcdFile: "GenericGunStock.png",
        classification: "documented_shared_game_art",
        rationale: "Snipetron Stock uses standard GenericGunStock.png.",
    },
    "/Lotus/Types/Sentinels/SentinelPrecepts/BoomStick": {
        wfcdFile: "Carrier.png",
        classification: "documented_shared_game_art",
        badge: "PRECEPT",
        rationale: "Retired Carrier Striker precept (unified into Assault Mode in U24.4) paired with Carrier + PRECEPT badge.",
    },
    "/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth": {
        wfcdFile: "Dethcube.png",
        classification: "documented_shared_game_art",
        badge: "PRECEPT",
        rationale: "Retired Dethcube Swift Deth precept (unified into Assault Mode in U24.4) paired with Dethcube + PRECEPT badge.",
    },
    "/Lotus/Types/Sentinels/SentinelPrecepts/TnCrossAttack": {
        wfcdFile: "Taxon.png",
        classification: "documented_shared_game_art",
        badge: "PRECEPT",
        rationale: "Retired Taxon Retarget precept (unified into Assault Mode in U24.4) paired with Taxon + PRECEPT badge.",
    },
    "/Lotus/Types/Sentinels/SentinelPrecepts/Warrior": {
        wfcdFile: "Wyrm.png",
        classification: "documented_shared_game_art",
        badge: "PRECEPT",
        rationale: "Retired Wyrm Warrior precept (unified into Assault Mode in U24.4) paired with Wyrm + PRECEPT badge.",
    },
    "/Lotus/Weapons/ClanTech/LotusSpecialRifle": {
        wfcdFile: "Braton.png",
        classification: "documented_shared_game_art",
        badge: "CLASS",
        rationale: "Base ClanTech rifle class record uses standard Rifle icon with CLASS marker.",
    },
    "/Lotus/Weapons/Tenno/LotusLongGun": {
        wfcdFile: "Braton.png",
        classification: "documented_shared_game_art",
        badge: "PRIMARY",
        rationale: "Base LongGun class record uses standard Primary Rifle icon with PRIMARY marker.",
    },
    "/Lotus/Weapons/Tenno/Akimbo/LotusAkimbo": {
        wfcdFile: "Aklato.png",
        classification: "documented_shared_game_art",
        badge: "DUAL",
        rationale: "Base Dual Pistols class record uses Aklato icon with DUAL marker.",
    },
    "/Lotus/Weapons/Tenno/Akimbo/LotusAkimboOther": {
        wfcdFile: "Lato.png",
        classification: "documented_shared_game_art",
        badge: "PISTOL",
        rationale: "Base Secondary Pistol class record uses Lato icon with PISTOL marker.",
    },
    "/Lotus/Weapons/Tenno/Akimbo/LotusThrown": {
        wfcdFile: "Kunai.png",
        classification: "documented_shared_game_art",
        badge: "THROWN",
        rationale: "Base Thrown secondary class record uses Kunai icon with THROWN marker.",
    },
    "/Lotus/Weapons/Tenno/Archwing/Melee/ArchHeavyAxe": {
        wfcdFile: "Veritux.png",
        classification: "documented_shared_game_art",
        badge: "ARCH-MELEE",
        rationale: "Base Arch-Melee Heavy Axe class record uses Arch-Melee icon with ARCH-MELEE marker.",
    },
    "/Lotus/Weapons/Tenno/Archwing/Primary/ArchGun": {
        wfcdFile: "Imperator.png",
        classification: "documented_shared_game_art",
        badge: "ARCHGUN",
        rationale: "Base Archgun class record uses Imperator Archgun icon with ARCHGUN marker.",
    },
    "/Lotus/Weapons/Tenno/Bows/DaxDuviriAsymetricalBow/DaxDuviriAsymmetricalLongBow": {
        wfcdFile: "Cernos.png",
        classification: "documented_shared_game_art",
        badge: "BOW",
        rationale: "Base Duviri LongBow archetype record uses Cernos bow icon with BOW marker.",
    },
};

interface ExportEntryShape {
    uniqueName?: string;
    icon?: string;
    typeName?: string;
    resultType?: string;
    num?: number;
    abilities?: Array<{ uniqueName?: string; icon?: string }>;
    path?: string;
    texture?: string;
    texture_new?: string;
    data?: { Icon?: string };
    blueprintItemId?: string;
    outputItemId?: string;
    outputCount?: number;
}

function normalizeLookupName(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function inferComponentPartWfcdIcon(pathOrName: string): string | null {
    const s = pathOrName.toLowerCase();
    const isPrime = s.includes("prime");
    if (s.includes("chassis")) return isPrime ? "GenericWarframePrimeChassis.png" : "GenericWarframeChassis.png";
    if (s.includes("neuroptics") || (s.includes("warframerecipes/") && s.includes("helmet"))) {
        return isPrime ? "GenericWarframePrimeHelmet.png" : "GenericWarframeHelmet.png";
    }
    if (s.includes("archwing") && s.includes("harness")) return isPrime ? "GenericArchwingHarnessPrime.png" : "GenericArchwingHarness.png";
    if (s.includes("archwing") && s.includes("wings")) return isPrime ? "GenericArchwingWingsPrime.png" : "GenericArchwingWings.png";
    if (s.includes("archwing") && s.includes("systems")) return isPrime ? "GenericArchwingSystemsPrime.png" : "GenericArchwingSystems.png";
    if (s.includes("fuselage")) return "GenericLandingCraftFuselage.png";
    if (s.includes("engines")) return "GenericLandingCraftEngines.png";
    if (s.includes("systems") || s.includes("system")) return isPrime ? "GenericWarframePrimeSystem.png" : "GenericWarframeSystem.png";
    if (s.includes("barrel")) return isPrime ? "GenericGunPrimeBarrel.png" : "GenericGunBarrel.png";
    if (s.includes("receiver")) return isPrime ? "GenericGunPrimeReceiver.png" : "GenericGunReceiver.png";
    if (s.includes("stock")) return isPrime ? "GenericGunPrimeStock.png" : "GenericGunStock.png";
    if (s.includes("blade")) return isPrime ? "GenericWeaponPrimeBlade.png" : "GenericWeaponBlade.png";
    if (s.includes("handle") || s.includes("hilt")) return isPrime ? "GenericWeaponPrimeHilt.png" : "GenericWeaponHilt.png";
    if (s.includes("guard") || s.includes("gauntlet")) return isPrime ? "GenericWeaponPrimeGuard.png" : "GenericWeaponGuard.png";
    if (s.includes("link") || s.includes("plug") || s.includes("subcortex")) return isPrime ? "GenericComponentPrimePlug.png" : "GenericComponentPlug.png";
    if (
        s.includes("pouch") ||
        s.includes("stars") ||
        s.includes("ornament") ||
        s.includes("disc") ||
        s.includes("latch") ||
        s.includes("limb") ||
        s.includes("grip") ||
        s.includes("string")
    ) {
        return isPrime ? "GenericComponentPrimeLatch.png" : "GenericComponentLatch.png";
    }
    return null;
}

function extractBatchBadge(name: string, recipeNum?: number): string | undefined {
    const m = /^(\d+)\s*x\s+/i.exec(name.trim());
    if (m?.[1] && Number(m[1]) > 1) return `${m[1]}×`;
    if (typeof recipeNum === "number" && recipeNum > 1) return `${recipeNum}×`;
    return undefined;
}

function extractRelicInfo(pathStr: string, displayName: string): { era: string; code: string; refinement: 0 | 1 | 2 | 3 } | null {
    const dataMatch = /^data:relic\/(lith|meso|neo|axi|requiem|vanguard|omnia)\/([a-z0-9-]+)$/i.exec(pathStr);
    if (dataMatch) {
        return { era: dataMatch[1].toLowerCase(), code: dataMatch[2].toUpperCase(), refinement: 0 };
    }
    const norm = displayName.trim();
    const std = /^(Lith|Meso|Neo|Axi|Vanguard)\s+([A-Z]+\d+)(?:\s+Relic)?(?:\s+\[?(Intact|Exceptional|Flawless|Radiant)\]?)?$/i.exec(norm);
    if (std) {
        const refStr = (std[3] ?? "Intact").toLowerCase();
        const refinement: 0 | 1 | 2 | 3 = refStr === "radiant" ? 3 : refStr === "flawless" ? 2 : refStr === "exceptional" ? 1 : 0;
        return { era: std[1].toLowerCase(), code: std[2].toUpperCase(), refinement };
    }
    const req = /^Requiem\s+(I|II|III|IV|1|2|3|4)(?:\s+Relic)?(?:\s+\[?(Intact|Exceptional|Flawless|Radiant)\]?)?$/i.exec(norm);
    if (req) {
        const refStr = (req[2] ?? "Intact").toLowerCase();
        const refinement: 0 | 1 | 2 | 3 = refStr === "radiant" ? 3 : refStr === "flawless" ? 2 : refStr === "exceptional" ? 1 : 0;
        return { era: "requiem", code: req[1].toUpperCase(), refinement };
    }
    return null;
}

async function main() {
    const encodedRaw = fs.existsSync(ENCODED_INDEX_PATH)
        ? fs.readFileSync(ENCODED_INDEX_PATH, "utf8")
        : zlib.gunzipSync(fs.readFileSync(ENCODED_INDEX_GZ_PATH)).toString("utf8");
    const encodedState = JSON.parse(encodedRaw) as {
        byGitBlobSha: Record<string, EncodedAssetRecord>;
        wfcdFileToGitSha: Record<string, string>;
        genesisAssets: Record<string, EncodedAssetRecord>;
        localAssets: Record<string, EncodedAssetRecord>;
        publicExportIcons: Record<string, EncodedAssetRecord>;
    };
    const prevProvenanceRecords: Record<string, { classification?: ProvenanceClassification; assetKey?: string; origin?: string }> =
        fs.existsSync(PROVENANCE_LEDGER_GZ)
            ? (JSON.parse(zlib.gunzipSync(fs.readFileSync(PROVENANCE_LEDGER_GZ)).toString("utf8")).records ?? {})
            : {};

    const wfcdLowerToExact = new Map<string, string>();
    const wfcdStemToExact = new Map<string, string>();
    for (const fn of Object.keys(encodedState.wfcdFileToGitSha)) {
        wfcdLowerToExact.set(fn.toLowerCase(), fn);
        const st = fn.replace(/\.[^.]+$/, "").toLowerCase();
        if (!wfcdStemToExact.has(st)) wfcdStemToExact.set(st, fn);
    }

    const getWfcdAsset = (fileName: string | undefined | null): EncodedAssetRecord | null => {
        if (!fileName || fileName === "missing.png") return null;
        const exact = encodedState.wfcdFileToGitSha[fileName]
            ? fileName
            : wfcdLowerToExact.get(fileName.toLowerCase());
        if (!exact) return null;
        const sha = encodedState.wfcdFileToGitSha[exact];
        return sha ? encodedState.byGitBlobSha[sha] ?? null : null;
    };

    const getPeAsset = (iconPath: string | undefined | null): EncodedAssetRecord | null => {
        if (!iconPath) return null;
        if (encodedState.publicExportIcons?.[iconPath]) {
            return encodedState.publicExportIcons[iconPath];
        }
        const base = iconPath.split("/").pop() || "";
        const stem = base.replace(/\.[^.]+$/, "").toLowerCase();
        return getWfcdAsset(base) ?? getWfcdAsset(wfcdStemToExact.get(stem));
    };

    const resolveCuratedAsset = (ov: CuratedOverride): { asset: EncodedAssetRecord | null; origin: string } => {
        if (ov.wfcdFile) return { asset: getWfcdAsset(ov.wfcdFile), origin: `curated:${ov.wfcdFile}` };
        if (ov.peIcon) return { asset: getPeAsset(ov.peIcon), origin: `curated_pe:${ov.peIcon}` };
        return { asset: null, origin: "" };
    };

    const allRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/All.json"), "utf8")) as RawCatalogEntry[];
    const allByPath = new Map<string, RawCatalogEntry>();
    const parentByComp = new Map<string, RawCatalogEntry>();
    for (const r of allRaw) {
        if (r.uniqueName) allByPath.set(r.uniqueName, r);
        for (const ab of r.abilities ?? []) {
            if (ab?.uniqueName) allByPath.set(ab.uniqueName, ab);
        }
        for (const c of r.components ?? []) {
            if (c?.uniqueName) {
                if (!allByPath.has(c.uniqueName)) allByPath.set(c.uniqueName, c);
                if (!parentByComp.has(c.uniqueName)) parentByComp.set(c.uniqueName, r);
            }
        }
    }

    const peIcons = new Map<string, string>();
    const peRecipes = new Map<string, { resultType: string; num?: number }>();
    const peDir = path.join(ROOT, "external/warframe-public-export-plus/raw");
    for (const fn of fs.readdirSync(peDir)) {
        if (!fn.startsWith("Export") || !fn.endsWith(".json") || fn === "ExportImages.json" || fn === "ExportRegions.json" || fn === "ExportTextIcons.json") {
            continue;
        }
        const data = JSON.parse(fs.readFileSync(path.join(peDir, fn), "utf8")) as Record<string, ExportEntryShape | Record<string, ExportEntryShape>>;
        if (fn === "ExportEnemies.json" || fn === "ExportCodex.json") {
            for (const grp of Object.values(data)) {
                if (grp && typeof grp === "object" && !Array.isArray(grp)) {
                    for (const [k, v] of Object.entries(grp as Record<string, ExportEntryShape>)) {
                        if (v && typeof v === "object" && typeof v.icon === "string") peIcons.set(k, v.icon);
                    }
                }
            }
            continue;
        }
        for (const [k, rawVal] of Object.entries(data)) {
            const v = rawVal as ExportEntryShape;
            if (v && typeof v === "object" && !Array.isArray(v)) {
                const u = typeof v.uniqueName === "string" ? v.uniqueName : k;
                if (typeof v.icon === "string") {
                    peIcons.set(k, v.icon);
                    if (u !== k) peIcons.set(u, v.icon);
                    if (typeof v.typeName === "string") peIcons.set(v.typeName, v.icon);
                }
                if (Array.isArray(v.abilities)) {
                    for (const ab of v.abilities) {
                        if (ab && typeof ab.uniqueName === "string" && typeof ab.icon === "string") {
                            peIcons.set(ab.uniqueName, ab.icon);
                        }
                    }
                }
                if (fn === "ExportRecipes.json" && typeof v.resultType === "string") {
                    peRecipes.set(k, {
                        resultType: v.resultType,
                        num: typeof v.num === "number" ? v.num : undefined,
                    });
                }
            }
        }
    }

    for (const rel of [
        "external/cephalon-kronos-peely-pix/raw/peely-pix-map.json",
        "external/cephalon-kronos-peely-pix/raw/mod-icon-map.json",
    ]) {
        const map = JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")) as Record<string, string>;
        for (const [k, ic] of Object.entries(map)) {
            if (!peIcons.has(k)) peIcons.set(k, ic);
        }
    }
    for (const rel of ["external/overframe-gg/items.json", "external/overframe-gg/mods.json"]) {
        const raw = JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")) as ExportEntryShape[] | Record<string, ExportEntryShape>;
        const list = Array.isArray(raw) ? raw : Object.values(raw);
        for (const item of list) {
            if (!item || typeof item !== "object") continue;
            const p = typeof item.path === "string" ? item.path : typeof item.uniqueName === "string" ? item.uniqueName : "";
            const icon =
                (typeof item.data?.Icon === "string" ? item.data.Icon : undefined) ??
                (typeof item.texture_new === "string" ? item.texture_new : undefined) ??
                (typeof item.texture === "string" ? item.texture : undefined);
            if (p && icon && icon.startsWith("/") && !peIcons.has(p)) {
                peIcons.set(p, icon);
            }
        }
    }

    const farmRecipesRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/_generated/farming-crafting-recipes.v1.auto.json"), "utf8")) as
        | ExportEntryShape[]
        | { recipesById?: Record<string, ExportEntryShape>; recipes?: Record<string, ExportEntryShape> };
    const farmRecipeList: ExportEntryShape[] = Array.isArray(farmRecipesRaw)
        ? farmRecipesRaw
        : Object.values(farmRecipesRaw.recipesById ?? farmRecipesRaw.recipes ?? (farmRecipesRaw as Record<string, ExportEntryShape>));
    for (const rec of farmRecipeList) {
        if (!rec || typeof rec !== "object") continue;
        if (typeof rec.blueprintItemId === "string" && typeof rec.outputItemId === "string") {
            const bpPath = rec.blueprintItemId.replace(/^[^:]+:/, "");
            const outPath = rec.outputItemId.replace(/^[^:]+:/, "");
            if (!peRecipes.has(bpPath)) {
                peRecipes.set(bpPath, {
                    resultType: outPath,
                    num: typeof rec.outputCount === "number" ? rec.outputCount : undefined,
                });
            }
        }
    }

    const scanIdentities = JSON.parse(
        fs.readFileSync(path.join(ROOT, "src/data/_generated/codex-scan-identities.auto.json"), "utf8"),
    ) as Record<string, { displayName?: string; target?: string; source?: string }>;

    const codexDoc = JSON.parse(
        zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "public/data/codex-index.v1.auto.json.gz"))).toString("utf8"),
    ) as { entries: Array<{ cid: string; path: string; spoilerPrereq?: string }> };
    const questProfileMap = JSON.parse(
        fs.readFileSync(path.join(ROOT, "src/data/_generated/quest-profile-map.auto.json"), "utf8"),
    ) as Record<string, string>;
    const SPOILER_QUEST_PREREQS = new Set<string>([
        PR.SECOND_DREAM,
        PR.WAR_WITHIN,
        PR.CHAINS_HARROW,
        PR.APOSTASY,
        PR.SACRIFICE,
        PR.OCTAVIA_ANTHEM,
        PR.GLAST_GAMBIT,
        PR.SILVER_GROVE,
        PR.MASK_REVENANT,
        PR.CHIMERA_PROLOGUE,
        PR.ERRA,
        PR.PRELUDE_TO_WAR,
        PR.NEW_WAR,
        PR.VEILBREAKER,
        PR.JADE_SHADOWS,
        PR.JADE_SHADOWS_CONSTELLATIONS,
        PR.ANGELS_ZARIMAN,
        PR.WHISPERS_WALL,
        PR.DUVIRI_PARADOX,
        PR.THE_LOTUS_EATERS,
        PR.THE_HEX,
        PR.THE_HEX_FINALE,
        PR.THE_OLD_PEACE,
        PR.TAU_PROLOGUE,
        PR.TAU_PROLOGUE_LUA,
        PR.TAU_PROLOGUE_VESSEL,
        PR.TAU_PROLOGUE_ERIS_MORTEM,
        PR.TAU_QUEST,
    ]);

    const spoilerByCid = new Map<string, string>();
    const spoilerByPath = new Map<string, string>();
    for (const ce of codexDoc.entries) {
        if (ce.spoilerPrereq) {
            spoilerByCid.set(ce.cid, ce.spoilerPrereq);
            spoilerByPath.set(ce.path, ce.spoilerPrereq);
        }
    }
    for (const [questKeyPath, prereqId] of Object.entries(questProfileMap)) {
        if (SPOILER_QUEST_PREREQS.has(prereqId)) {
            spoilerByCid.set(`quest:${questKeyPath}`, prereqId);
            spoilerByPath.set(questKeyPath, prereqId);
        }
    }

    const baselineInv = JSON.parse(
        zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "scripts/data/catalog-media/baseline-entry-inventory.v1.json.gz"))).toString("utf8"),
    ) as {
        entries: Array<{
            canonicalId: string;
            rawPathOrKey: string;
            displayName: string;
            entityKind: string;
            category: string;
            inCodex: boolean;
            inSearch: boolean;
            aliases: string[];
        }>;
        reverseAliasToCanonical: Record<string, string>;
    };

    const chalsObj = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/_generated/challenges-lean.auto.json"), "utf8")) as Record<
        string,
        { uniqueName: string; icon?: string }
    >;

    const assetList: string[] = [];
    const assetIndexByKey = new Map<string, number>();
    const registerAsset = (rec: EncodedAssetRecord): number => {
        const token = rec.detailFile ? `${rec.assetKey}+` : rec.assetKey;
        const existing = assetIndexByKey.get(token);
        if (existing !== undefined) return existing;
        const idx = assetList.length;
        assetList.push(token);
        assetIndexByKey.set(token, idx);
        return idx;
    };

    const spoilerPrereqs: string[] = [];
    const registerSpoiler = (prereq: string | undefined): number | undefined => {
        if (!prereq) return undefined;
        let idx = spoilerPrereqs.indexOf(prereq);
        if (idx < 0) {
            idx = spoilerPrereqs.length;
            spoilerPrereqs.push(prereq);
        }
        return idx;
    };

    const resolvePathNonBlueprintAsset = (rawPath: string): { asset: EncodedAssetRecord; origin: string; isGenericPart: boolean } | null => {
        const candidates = [
            rawPath,
            rawPath.replace(/^\/Lotus\/StoreItems\//, "/Lotus/"),
            rawPath.replace(/^\/Lotus\/Types\/StoreItems\//, "/Lotus/Types/"),
            rawPath.replace(/Base$/, ""),
            rawPath.replace(/AvatarLeader$/, "Avatar"),
            rawPath.replace(/EximusAvatar$/, "Avatar"),
        ];
        for (const cand of candidates) {
            const curated = CURATED_EXACT_OVERRIDES[cand];
            if (curated) {
                const { asset, origin } = resolveCuratedAsset(curated);
                if (asset) {
                    return { asset, origin, isGenericPart: Boolean(curated.wfcdFile?.startsWith("Generic")) };
                }
            }
            const r = allByPath.get(cand);
            if (r?.imageName && r.imageName !== "blueprint.png" && r.imageName !== "missing.png") {
                const hit = getWfcdAsset(r.imageName);
                if (hit) {
                    return {
                        asset: hit,
                        origin: `wfcd:${r.imageName}`,
                        isGenericPart: /^Generic(?:Warframe|Gun|Weapon|Component|LandingCraft|Archwing)/i.test(r.imageName),
                    };
                }
            }
            const ic = peIcons.get(cand);
            if (ic) {
                const hit = getPeAsset(ic);
                if (hit) return { asset: hit, origin: `public_export:${ic}`, isGenericPart: false };
            }
            const scanTarget = scanIdentities[cand]?.target;
            if (scanTarget && peIcons.has(scanTarget)) {
                const hit = getPeAsset(peIcons.get(scanTarget));
                if (hit) return { asset: hit, origin: `scan_target:${scanTarget}`, isGenericPart: false };
            }
        }
        return null;
    };

    const somachordAsset = getWfcdAsset("10YearAnniversaryLoginSongItemStoreIcon.png")!;
    const fragmentAsset =
        getPeAsset("/Lotus/Interface/FragmentArtwork/JavisExperimentsA.png") ??
        getWfcdAsset("10YearAnniversaryLoginSongItemStoreIcon.png")!;
    const voidKeyAsset =
        getPeAsset("/Lotus/Interface/Icons/StoreIcons/Keys/OrokinVoidKey.png") ??
        getWfcdAsset("VoidKeyHoodOrnament.png")!;
    const corpusKeyAsset =
        getPeAsset("/Lotus/Interface/Icons/StoreIcons/Keys/CorpusVoidKey.png") ??
        getWfcdAsset("CorpusSuperCipher.png")!;
    const vayHekKeyAsset =
        getPeAsset("/Lotus/Interface/Icons/StoreIcons/Keys/VayHekKey.png") ??
        getWfcdAsset("AssassinateInfestedAladVKey.png")!;
    const modSetDefaultAsset = getWfcdAsset("AugurMessage.jpg") ?? getWfcdAsset("AbilityDurationMod.jpg")!;

    const resolveEnemyFallbackAsset = (pathStr: string, name: string): { asset: EncodedAssetRecord; origin: string } => {
        const lower = `${pathStr} ${name}`.toLowerCase();
        if (lower.includes("mesa")) return { asset: getWfcdAsset("Mesa.png")!, origin: "specter:Mesa.png" };
        if (lower.includes("volt")) return { asset: getWfcdAsset("Volt.png")!, origin: "specter:Volt.png" };
        if (lower.includes("brawler") || lower.includes("tomb guardian")) return { asset: getWfcdAsset("Atlas.png")!, origin: "summon:Atlas.png" };
        if (lower.includes("clem")) return { asset: getWfcdAsset("TwinGrakatas.png") ?? getWfcdAsset("FactionGrineer.png")!, origin: "ally:Clem" };
        if (lower.includes("condroc") || lower.includes("birdofprey")) {
            return { asset: getWfcdAsset("AnimalTagCondrocCommon.png") ?? getWfcdAsset("FactionDeimos.png")!, origin: "conservation:Condroc" };
        }
        if (lower.includes("kuaka") || lower.includes("forestrodent")) {
            return { asset: getWfcdAsset("FactionGrineer.png")!, origin: "conservation:Kuaka" };
        }
        if (lower.includes("catbrow") || lower.includes("kavat")) return { asset: getWfcdAsset("KavatBreedAdarza.png")!, origin: "creature:Kavat" };
        if (lower.includes("kubrow")) return { asset: getWfcdAsset("KubrowBreedRaksa.png")!, origin: "creature:Kubrow" };
        if (lower.includes("corpus") || lower.includes("spaceman") || lower.includes("bipedrobot")) {
            return { asset: getWfcdAsset("FactionCorpus.png")!, origin: "faction:FactionCorpus.png" };
        }
        if (lower.includes("infested") || lower.includes("hive")) {
            return { asset: getWfcdAsset("FactionInfested.png")!, origin: "faction:FactionInfested.png" };
        }
        if (lower.includes("murmur") || lower.includes("maninthewall")) {
            return { asset: getWfcdAsset("FactionMurmur.png")!, origin: "faction:FactionMurmur.png" };
        }
        if (lower.includes("lasrian") || lower.includes("scaldra")) {
            return { asset: getWfcdAsset("FactionScaldra.png")!, origin: "faction:FactionScaldra.png" };
        }
        if (lower.includes("orokin") || lower.includes("duviri") || lower.includes("tau") || lower.includes("sentient")) {
            return { asset: getWfcdAsset("FactionOrokin.png")!, origin: "faction:FactionOrokin.png" };
        }
        return { asset: getWfcdAsset("FactionGrineer.png")!, origin: "faction:FactionGrineer.png" };
    };

    const runtimeEntries: Record<string, [number, number, string?, number?]> = {};
    // Store ONLY non-trivial cross-path aliases (runtime automatically checks items:, mods:, enemy:, scan:, ability:, quest:, challenge:, syndicate:)
    const aliases: Record<string, string> = {};
    for (const [aliasKey, targetCid] of Object.entries(baselineInv.reverseAliasToCanonical)) {
        const aliasPath = aliasKey.replace(/^[^:]+:/, "");
        const targetPath = targetCid.replace(/^[^:]+:/, "");
        if (aliasPath !== targetPath) {
            aliases[aliasKey] = targetCid;
            aliases[aliasPath] = targetCid;
        }
    }

    const provenanceRecords: Record<string, {
        cid: string;
        name: string;
        kind: string;
        category: string;
        classification: ProvenanceClassification;
        treatment: keyof typeof TREATMENT_CODE;
        assetKey: string;
        origin: string;
        badge?: string;
        spoilerPrereq?: string;
        rationale?: string;
    }> = {};
    const excludedInternalIds: Array<{ cid: string; reason: string }> = [];
    const unresolvedPlayerIds: Array<{ cid: string; name: string; kind: string }> = [];

    const makeTuple = (
        assetIdx: number,
        tCode: number,
        badge?: string,
        spoilerIdx?: number,
    ): [number, number, string?, number?] => {
        if (spoilerIdx !== undefined) return [assetIdx, tCode, badge ?? "", spoilerIdx];
        if (badge) return [assetIdx, tCode, badge];
        return [assetIdx, tCode];
    };

    for (const e of baselineInv.entries) {
        const cid = e.canonicalId;
        const p = e.rawPathOrKey;
        const inferredDescendiaSpoiler =
            /\/Powersuits\/DemonFrame\/|\/Weapons\/Tenno\/Bayonet\/|\/WarframeRecipes\/DemonFrame|\/WeaponParts\/TnBayonet/i.test(p)
                ? PR.THE_OLD_PEACE
                : undefined;
        const spoilerPrereq = spoilerByCid.get(cid) ?? spoilerByPath.get(p) ?? inferredDescendiaSpoiler;
        const spoilerIdx = registerSpoiler(spoilerPrereq);

        if (
            e.entityKind === "item" &&
            !e.inCodex &&
            !e.inSearch &&
            (isInternalFarmingRecord(cid, e.displayName) ||
                isMissionLaunchDescriptor(cid, [e.category]) ||
                Boolean(classifyExclusionReason(cid, p, e.displayName, e.category, [e.category])))
        ) {
            excludedInternalIds.push({
                cid,
                reason: classifyExclusionReason(cid, p, e.displayName, e.category, [e.category]) ?? "internal_non_player_record",
            });
            continue;
        }

        if (e.entityKind === "challenge") {
            const shortKey = p.split("/").pop() || p;
            const cRec = chalsObj[shortKey] ?? Object.values(chalsObj).find((x) => x.uniqueName === p);
            const iconBase = String(cRec?.icon ?? "").split("/").pop() ?? "";
            const localMatchKey = Object.keys(encodedState.localAssets).find(
                (k) => k.startsWith("src/assets/challenges/") && k.split("/").pop()?.toLowerCase() === iconBase.toLowerCase(),
            );
            const asset = localMatchKey ? encodedState.localAssets[localMatchKey] : getWfcdAsset("SolveCipher.png")!;
            runtimeEntries[cid] = makeTuple(registerAsset(asset), TREATMENT_CODE.direct);
            if (shortKey !== p) aliases[`challenge:${shortKey}`] = cid;
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "local_bundled_official_art",
                treatment: "direct",
                assetKey: asset.assetKey,
                origin: localMatchKey ?? "wfcd:SolveCipher.png",
            };
            continue;
        }

        if (e.entityKind === "syndicate") {
            const syndMap: Record<string, string> = {
                [SY.STEEL_MERIDIAN]: "src/assets/syndicates/120px-SteelIconPink.png",
                [SY.ARBITERS_OF_HEXIS]: "src/assets/syndicates/120px-ArbitarIconGrey.png",
                [SY.CEPHALON_SUDA]: "src/assets/syndicates/120px-CephalonIconLightGold.png",
                [SY.THE_PERRIN_SEQUENCE]: "src/assets/syndicates/120px-PerrinSequenceIconBlue.png",
                [SY.RED_VEIL]: "src/assets/syndicates/120px-RedVeilIconLightRed.png",
                [SY.NEW_LOKA]: "src/assets/syndicates/120px-LokaIconGreen.png",
                [SY.OSTRON]: "src/assets/syndicates/120px-OstronSigil.png",
                [SY.THE_QUILLS]: "src/assets/syndicates/120px-TheQuillsSigil.png",
                [SY.SOLARIS_UNITED]: "src/assets/syndicates/120px-SolarisUnited1.png",
                [SY.VOX_SOLARIS]: "src/assets/syndicates/120px-VoxSolarisIcon.png",
                [SY.VENTKIDS]: "src/assets/syndicates/120px-VentkidsIcon.png",
                [SY.ENTRATI]: "src/assets/syndicates/120px-EntratiIcon.png",
                [SY.CAVIA]: "src/assets/syndicates/120px-Cavia_Syndicate_Logo_1.png",
                [SY.NECRALOID]: "src/assets/syndicates/120px-NecraloidIcon.png",
                [SY.THE_HOLDFASTS]: "src/assets/syndicates/120px-TheHoldfastsIcon.png",
                [SY.THE_HEX]: "src/assets/syndicates/120px-HexIcon.png",
                [SY.CONCLAVE]: "src/assets/syndicates/120px-ConclaveSigil.png",
                [SY.CEPHALON_SIMARIS]: "src/assets/syndicates/120px-Simaris_Sigil_gold.png",
                [SY.KAHLS_GARRISON]: "src/assets/syndicates/120px-GarrisonIcon.png",
                [SY.OPERATIONAL_SUPPLY]: "src/assets/syndicates/120px-OperationSyndicateSigil.png",
                [SY.NIGHTWAVE]: "src/assets/syndicates/120px-NightwaveSyndicate.png",
            };
            let asset: EncodedAssetRecord | null = syndMap[p] ? encodedState.localAssets[syndMap[p]] ?? null : null;
            let origin = syndMap[p] ?? "";
            let classification: ProvenanceClassification = "local_bundled_official_art";
            if (!asset && p === SY.FORNAX_ALLIANCE) {
                asset = getWfcdAsset("FactionFornaxLevel5.png");
                origin = "wfcd:FactionFornaxLevel5.png";
                classification = "dedicated_official_art";
            } else if (!asset && p === SY.NIGHTCAP) {
                asset =
                    getPeAsset("/Lotus/Interface/Icons/Syndicates/FactionNightcap.png") ??
                    getPeAsset("/Lotus/Interface/Icons/Syndicates/FactionNightcapLevel5.png");
                origin = "public_export:/Lotus/Interface/Icons/Syndicates/FactionNightcap.png";
                classification = "dedicated_official_art";
            } else if (!asset && p === SY.CLEAVING_GLAIVE) {
                asset = getWfcdAsset("EpochOperation.png");
                origin = "wfcd:EpochOperation.png";
                classification = "documented_shared_game_art";
            }
            if (asset) {
                const syndSpoilerMap: Record<string, string> = {
                    [SY.THE_QUILLS]: PR.WAR_WITHIN,
                    [SY.VOX_SOLARIS]: PR.VOX_SOLARIS,
                    [SY.CAVIA]: PR.WHISPERS_WALL,
                    [SY.THE_HOLDFASTS]: PR.ANGELS_ZARIMAN,
                    [SY.THE_HEX]: PR.THE_HEX,
                    [SY.KAHLS_GARRISON]: PR.VEILBREAKER,
                    [SY.FORNAX_ALLIANCE]: PR.TAU_QUEST,
                    [SY.CLEAVING_GLAIVE]: PR.TAU_QUEST,
                };
                const syndSpoilerPrereq = syndSpoilerMap[p];
                const syndSpoiler = registerSpoiler(syndSpoilerPrereq);
                runtimeEntries[cid] = makeTuple(registerAsset(asset), TREATMENT_CODE.direct, undefined, syndSpoiler);
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification,
                    treatment: "direct",
                    assetKey: asset.assetKey,
                    origin,
                    spoilerPrereq: syndSpoilerPrereq,
                };
                continue;
            }
        }

        if (e.entityKind === "currency") {
            let asset: EncodedAssetRecord | null = null;
            let origin = "";
            if (p === "currency:credits") {
                asset = getWfcdAsset("GenericCreditIcon.png") ?? encodedState.genesisAssets["credits.png"];
                origin = "wfcd:GenericCreditIcon.png";
            } else if (p === "currency:platinum") {
                asset = encodedState.genesisAssets["platinum.png"] ?? getWfcdAsset("SpecterPlatinum.png");
                origin = "genesis:platinum.png";
            } else if (p === "currency:endo") {
                asset = getWfcdAsset("EndoIconRenderLarge.png") ?? encodedState.genesisAssets["endo.png"];
                origin = "wfcd:EndoIconRenderLarge.png";
            } else if (p === "currency:regal-aya") {
                asset = getPeAsset("/Lotus/Interface/Icons/StoreIcons/Currency/RegalAya.png") ?? getWfcdAsset("Aya.png");
                origin = "public_export:RegalAya.png";
            } else if (p === "currency:nightwave-cred") {
                asset = encodedState.localAssets["src/assets/syndicates/120px-NightwaveSyndicate.png"];
                origin = "local:120px-NightwaveSyndicate.png";
            } else if (p === "currency:judgement-points") {
                asset = getWfcdAsset("FactionSigilJudgeLevel10.png");
                origin = "wfcd:FactionSigilJudgeLevel10.png";
            } else {
                asset = getWfcdAsset("FindSyndicateMedallions.png");
                origin = "wfcd:FindSyndicateMedallions.png";
            }
            if (asset) {
                runtimeEntries[cid] = makeTuple(registerAsset(asset), TREATMENT_CODE.direct);
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification: "dedicated_official_art",
                    treatment: "direct",
                    assetKey: asset.assetKey,
                    origin,
                };
                continue;
            }
        }

        if (e.entityKind === "focus_school" || e.entityKind === "star_chart_body") {
            const starChartSpoilerMap: Record<string, string> = {
                "region:lua": "quest_the_second_dream",
                "region:kuva_fortress": "quest_the_war_within",
                "region:zariman": "quest_angels_of_the_zariman",
                "hub:chrysalith": "quest_angels_of_the_zariman",
                "hub:sanctum_anatomica": "quest_whispers_in_the_walls",
                "region:dark_refractory_deimos": "quest_the_old_peace",
                "region:duviri": "quest_the_duviri_paradox",
                "region:hollvania": "quest_the_hex",
                "auto:eris-mortem": "quest_tau_prologue_eris_mortem",
                "region:tau_fornax": "quest_tau",
                "region:tau_natahgasa": "quest_tau",
                "region:tau_perita": "quest_tau",
            };
            const bodySpoilerPrereq = spoilerPrereq ?? starChartSpoilerMap[p];
            const bodySpoilerIdx = registerSpoiler(bodySpoilerPrereq);
            runtimeEntries[cid] = makeTuple(-1, TREATMENT_CODE.svg_builtin, p, bodySpoilerIdx);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "local_bundled_official_art",
                treatment: "svg_builtin",
                assetKey: `builtin:${p}`,
                origin: e.entityKind === "focus_school" ? "src/assets/polarities/*_Pol.svg" : "public/planets/*",
                spoilerPrereq: bodySpoilerPrereq,
            };
            continue;
        }

        const relicInfo = extractRelicInfo(p, e.displayName);
        if (e.entityKind === "relic_base" || (relicInfo && (e.category === "Relics" || p.includes("/Projections/")))) {
            const era = relicInfo?.era ?? "lith";
            const ref = relicInfo?.refinement ?? 0;
            const suffix = (["A", "B", "C", "D"] as const)[ref];
            const wfcdRelicFile =
                era === "requiem"
                    ? `RelicImmortal${suffix}.png`
                    : era === "omnia"
                        ? "OmegaIsotope.png"
                        : era === "vanguard"
                            ? `RelicAxi${suffix}.png`
                            : `Relic${era.charAt(0).toUpperCase()}${era.slice(1)}${suffix}.png`;
            const directRaw = allByPath.get(p);
            const asset = (directRaw?.imageName ? getWfcdAsset(directRaw.imageName) : null) ?? getWfcdAsset(wfcdRelicFile)!;
            const tCode = ([
                TREATMENT_CODE.relic_intact,
                TREATMENT_CODE.relic_exceptional,
                TREATMENT_CODE.relic_flawless,
                TREATMENT_CODE.relic_radiant,
            ] as const)[ref];
            runtimeEntries[cid] = makeTuple(registerAsset(asset), tCode, relicInfo?.code, spoilerIdx);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: (["relic_intact", "relic_exceptional", "relic_flawless", "relic_radiant"] as const)[ref],
                assetKey: asset.assetKey,
                origin: `wfcd:${wfcdRelicFile}`,
                badge: relicInfo?.code,
                spoilerPrereq,
                rationale: "Void Relics share official Era x Refinement geometry in Warframe; badge displays exact relic designation.",
            };
            continue;
        }

        if (BEAST_CLAW_TO_BREED_IMG[p]) {
            const breedFile = BEAST_CLAW_TO_BREED_IMG[p];
            const asset = getWfcdAsset(breedFile)!;
            runtimeEntries[cid] = makeTuple(registerAsset(asset), TREATMENT_CODE.beast_claws, "CLAWS");
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "beast_claws",
                assetKey: asset.assetKey,
                origin: `wfcd:${breedFile}`,
                badge: "CLAWS",
                rationale: "Update 37 Beast Claws belong to their specific companion breed; composed with breed portrait + claw badge.",
            };
            continue;
        }

        if (e.entityKind !== "quest" && /^\/Lotus\/Types\/Keys\/(?:Orokin(?!MoonQuest)|DevilTower)/i.test(p)) {
            const towerMatch = /\bTower\s+(I|II|III|IV)\b/i.exec(e.displayName);
            const tierMatch = /Tier([1-4])/i.exec(p);
            let badge = "VOID";
            if (towerMatch?.[1]) badge = `T-${towerMatch[1].toUpperCase()}`;
            else if (tierMatch?.[1]) badge = `T-${["I", "II", "III", "IV"][Number(tierMatch[1]) - 1]}`;
            runtimeEntries[cid] = makeTuple(registerAsset(voidKeyAsset), TREATMENT_CODE.shared_badged, badge, spoilerIdx);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "shared_badged",
                assetKey: voidKeyAsset.assetKey,
                origin: "void_key",
                badge,
                rationale: "Retired Orokin Void Tower keys share the Orokin Void Key model with Tower tier badge.",
            };
            continue;
        }
        if (/^\/Lotus\/Types\/Keys\/GrendelKey([ABC])$/i.test(p)) {
            const slot = p.endsWith("A")
                ? "GenericWarframeChassis.png"
                : p.endsWith("B")
                    ? "GenericWarframeHelmet.png"
                    : "GenericWarframeSystem.png";
            const badge = p.endsWith("A") ? "LOC·CH" : p.endsWith("B") ? "LOC·NR" : "LOC·SY";
            const asset = getWfcdAsset(slot)!;
            runtimeEntries[cid] = makeTuple(registerAsset(asset), TREATMENT_CODE.shared_badged, badge);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "shared_badged",
                assetKey: asset.assetKey,
                origin: `wfcd:${slot}`,
                badge,
                rationale: "Grendel Locator keys unlock guaranteed Chassis/Neuroptics/Systems missions.",
            };
            continue;
        }
        if (p === "/Lotus/Types/Keys/CorpusCaptureKey") {
            runtimeEntries[cid] = makeTuple(registerAsset(corpusKeyAsset), TREATMENT_CODE.direct);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "direct",
                assetKey: corpusKeyAsset.assetKey,
                origin: "corpus_void_key",
            };
            continue;
        }
        if (p === "/Lotus/Types/Items/Research/CaptureKeyBlueprint") {
            runtimeEntries[cid] = makeTuple(registerAsset(corpusKeyAsset), TREATMENT_CODE.blueprint_product);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "verified_blueprint_or_part_composition",
                treatment: "blueprint_product",
                assetKey: corpusKeyAsset.assetKey,
                origin: "corpus_void_key_bp",
            };
            continue;
        }
        if (p === "/Lotus/Types/Keys/VeyHekKey") {
            runtimeEntries[cid] = makeTuple(registerAsset(vayHekKeyAsset), TREATMENT_CODE.shared_badged, "VAY HEK");
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "shared_badged",
                assetKey: vayHekKeyAsset.assetKey,
                origin: "vay_hek_triangulator",
                badge: "VAY HEK",
            };
            continue;
        }

        const recipe = peRecipes.get(p) ?? peRecipes.get(p.replace(/^\/Lotus\/StoreItems\//, "/Lotus/"));
        const isBp =
            Boolean(recipe) ||
            (/Blueprint$/i.test(p) && !/FakeItem$/i.test(p)) ||
            /\bBlueprint$/i.test(e.displayName.trim());

        if (isBp) {
            const batchBadge = extractBatchBadge(e.displayName, recipe?.num);
            const curatedBp = CURATED_EXACT_OVERRIDES[p];
            if (curatedBp) {
                const { asset: hit, origin } = resolveCuratedAsset(curatedBp);
                if (hit) {
                    runtimeEntries[cid] = makeTuple(
                        registerAsset(hit),
                        TREATMENT_CODE.blueprint_product,
                        curatedBp.badge ?? batchBadge,
                        spoilerIdx,
                    );
                    provenanceRecords[cid] = {
                        cid,
                        name: e.displayName,
                        kind: e.entityKind,
                        category: e.category,
                        classification: "verified_blueprint_or_part_composition",
                        treatment: "blueprint_product",
                        assetKey: hit.assetKey,
                        origin,
                        badge: curatedBp.badge ?? batchBadge,
                        spoilerPrereq,
                        rationale: curatedBp.rationale,
                    };
                    continue;
                }
            }

            const outPath = recipe?.resultType ?? p.replace(/Blueprint$/i, "Component");
            const outHit =
                resolvePathNonBlueprintAsset(outPath) ??
                (recipe?.resultType ? null : resolvePathNonBlueprintAsset(p.replace(/Blueprint$/i, ""))) ??
                (/Fish.*Blueprint$/i.test(p)
                    ? resolvePathNonBlueprintAsset(
                          p.replace(/LargeBlueprint$/i, "").replace(/LargeItemBlueprint$/i, "Item").replace(/Blueprint$/i, ""),
                      )
                    : null);

            if (outHit && !outHit.isGenericPart) {
                runtimeEntries[cid] = makeTuple(registerAsset(outHit.asset), TREATMENT_CODE.blueprint_product, batchBadge, spoilerIdx);
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification: "verified_blueprint_or_part_composition",
                    treatment: "blueprint_product",
                    assetKey: outHit.asset.assetKey,
                    origin: outHit.origin,
                    badge: batchBadge,
                    spoilerPrereq,
                };
                continue;
            }

            const inferredPartImg = inferComponentPartWfcdIcon(`${p} ${e.displayName}`);
            const partAsset = outHit?.asset ?? (inferredPartImg ? getWfcdAsset(inferredPartImg) : null);
            if (partAsset) {
                runtimeEntries[cid] = makeTuple(registerAsset(partAsset), TREATMENT_CODE.blueprint_part, batchBadge, spoilerIdx);
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification: "verified_blueprint_or_part_composition",
                    treatment: "blueprint_part",
                    assetKey: partAsset.assetKey,
                    origin: outHit?.origin ?? `wfcd:${inferredPartImg}`,
                    badge: batchBadge,
                    spoilerPrereq,
                };
                continue;
            }

            const parent = parentByComp.get(p);
            const parentHit = parent?.uniqueName ? resolvePathNonBlueprintAsset(parent.uniqueName) : null;
            if (parentHit) {
                runtimeEntries[cid] = makeTuple(registerAsset(parentHit.asset), TREATMENT_CODE.blueprint_product, batchBadge, spoilerIdx);
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification: "verified_blueprint_or_part_composition",
                    treatment: "blueprint_product",
                    assetKey: parentHit.asset.assetKey,
                    origin: `parent:${parent.uniqueName}->${parentHit.origin}`,
                    badge: batchBadge,
                    spoilerPrereq,
                };
                continue;
            }
        }

        const directHit = resolvePathNonBlueprintAsset(p);
        if (directHit) {
            const curated = CURATED_EXACT_OVERRIDES[p];
            const isFlawed = p.toLowerCase().includes("/beginner/") || /\(flawed\)/i.test(e.displayName);
            const isRiven = e.entityKind === "riven_template" || p.includes("/Randomized/");
            const mkMatch = /\bMK\s+(I|II|III)\b/.exec(e.displayName);
            const fishSizeMatch = /\((Small|Medium|Large)\)$/i.exec(e.displayName);
            const badge =
                curated?.badge ??
                (isFlawed ? "FLAWED" : undefined) ??
                (mkMatch ? `MK ${mkMatch[1]}` : undefined) ??
                (fishSizeMatch ? fishSizeMatch[1].charAt(0).toUpperCase() : undefined);
            const tCode = isRiven
                ? TREATMENT_CODE.riven_card
                : isFlawed
                    ? TREATMENT_CODE.flawed_mod
                    : badge
                        ? TREATMENT_CODE.shared_badged
                        : TREATMENT_CODE.direct;
            const tName: keyof typeof TREATMENT_CODE = isRiven
                ? "riven_card"
                : isFlawed
                    ? "flawed_mod"
                    : badge
                        ? "shared_badged"
                        : "direct";
            runtimeEntries[cid] = makeTuple(registerAsset(directHit.asset), tCode, badge, spoilerIdx);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification:
                    curated?.classification ??
                    (directHit.isGenericPart || Boolean(badge) ? "documented_shared_game_art" : "dedicated_official_art"),
                treatment: tName,
                assetKey: directHit.asset.assetKey,
                origin: directHit.origin,
                badge,
                spoilerPrereq,
                rationale: curated?.rationale,
            };
            continue;
        }

        if (e.entityKind === "modset") {
            const setToken = p.split("/").slice(-2, -1)[0] ?? "";
            const memberMod = allRaw.find(
                (r) => r.category === "Mods" && typeof r.uniqueName === "string" && r.uniqueName.includes(`/Sets/${setToken}/`) && r.imageName,
            );
            const asset = (memberMod?.imageName ? getWfcdAsset(memberMod.imageName) : null) ?? modSetDefaultAsset;
            runtimeEntries[cid] = makeTuple(registerAsset(asset), TREATMENT_CODE.shared_badged, "SET");
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "shared_badged",
                assetKey: asset.assetKey,
                origin: `modset:${memberMod?.imageName ?? "default"}`,
                badge: "SET",
                rationale: "Mod Set header uses lead set mod artwork with SET badge.",
            };
            continue;
        }

        if (e.entityKind === "codex_scan" || e.entityKind === "enemy") {
            if (p.includes("/MusicFragments/") || p.endsWith("SongFragment")) {
                runtimeEntries[cid] = makeTuple(registerAsset(somachordAsset), TREATMENT_CODE.shared_badged, "TONE");
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification: "documented_shared_game_art",
                    treatment: "shared_badged",
                    assetKey: somachordAsset.assetKey,
                    origin: "wfcd:10YearAnniversaryLoginSongItemStoreIcon.png",
                    badge: "TONE",
                    rationale: "Somachord Song Fragments share the in-game Somachord Tone icon.",
                };
                continue;
            }
            if (p.includes("/Lore/Fragments/")) {
                runtimeEntries[cid] = makeTuple(registerAsset(fragmentAsset), TREATMENT_CODE.shared_badged, "LORE");
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification: "documented_shared_game_art",
                    treatment: "shared_badged",
                    assetKey: fragmentAsset.assetKey,
                    origin: "codex_lore_fragment",
                    badge: "LORE",
                    rationale: "Cephalon & Lore Fragments share the official Codex Fragment icon.",
                };
                continue;
            }
            const prevProv = prevProvenanceRecords[cid];
            if (
                prevProv?.classification === "dedicated_official_art" &&
                prevProv.assetKey &&
                fs.existsSync(path.join(MEDIA_DIR, `${prevProv.assetKey}.webp`))
            ) {
                const hasDetail = fs.existsSync(path.join(MEDIA_DIR, `${prevProv.assetKey}@2x.webp`));
                const preservedRec: EncodedAssetRecord = {
                    assetKey: prevProv.assetKey,
                    thumbFile: `${prevProv.assetKey}.webp`,
                    detailFile: hasDetail ? `${prevProv.assetKey}@2x.webp` : null,
                };
                runtimeEntries[cid] = makeTuple(registerAsset(preservedRec), TREATMENT_CODE.direct, undefined, spoilerIdx);
                provenanceRecords[cid] = {
                    cid,
                    name: e.displayName,
                    kind: e.entityKind,
                    category: e.category,
                    classification: "dedicated_official_art",
                    treatment: "direct",
                    assetKey: prevProv.assetKey,
                    origin: prevProv.origin ?? "preserved_verified_pack",
                    spoilerPrereq,
                };
                continue;
            }
            const fb = resolveEnemyFallbackAsset(p, e.displayName);
            runtimeEntries[cid] = makeTuple(registerAsset(fb.asset), TREATMENT_CODE.shared_badged, "CODEX", spoilerIdx);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "shared_badged",
                assetKey: fb.asset.assetKey,
                origin: fb.origin,
                badge: "CODEX",
                rationale: "Enemy/scan variant lacking individual Public Export avatar icon uses verified faction/archetype Codex emblem.",
            };
            continue;
        }

        const inferredPart = inferComponentPartWfcdIcon(`${p} ${e.displayName}`);
        if (inferredPart) {
            const hit = getWfcdAsset(inferredPart)!;
            runtimeEntries[cid] = makeTuple(registerAsset(hit), TREATMENT_CODE.direct, undefined, spoilerIdx);
            provenanceRecords[cid] = {
                cid,
                name: e.displayName,
                kind: e.entityKind,
                category: e.category,
                classification: "documented_shared_game_art",
                treatment: "direct",
                assetKey: hit.assetKey,
                origin: `wfcd:${inferredPart}`,
            };
            continue;
        }

        unresolvedPlayerIds.push({ cid, name: e.displayName, kind: e.entityKind });
    }

    for (const [questKeyPath, prereqId] of Object.entries(questProfileMap)) {
        const qCid = `quest:${questKeyPath}`;
        if (runtimeEntries[qCid]) aliases[prereqId] = qCid;
    }

    const syndTagAliases: Record<string, string> = {
        SteelMeridianSyndicate: `syndicate:${SY.STEEL_MERIDIAN}`,
        ArbitersSyndicate: `syndicate:${SY.ARBITERS_OF_HEXIS}`,
        CephalonSudaSyndicate: `syndicate:${SY.CEPHALON_SUDA}`,
        PerrinSyndicate: `syndicate:${SY.THE_PERRIN_SEQUENCE}`,
        RedVeilSyndicate: `syndicate:${SY.RED_VEIL}`,
        NewLokaSyndicate: `syndicate:${SY.NEW_LOKA}`,
        CetusSyndicate: `syndicate:${SY.OSTRON}`,
        QuillsSyndicate: `syndicate:${SY.THE_QUILLS}`,
        SolarisSyndicate: `syndicate:${SY.SOLARIS_UNITED}`,
        VoxSyndicate: `syndicate:${SY.VOX_SOLARIS}`,
        VentKidsSyndicate: `syndicate:${SY.VENTKIDS}`,
        EntratiSyndicate: `syndicate:${SY.ENTRATI}`,
        EntratiLabSyndicate: `syndicate:${SY.CAVIA}`,
        NecraloidSyndicate: `syndicate:${SY.NECRALOID}`,
        ZarimanSyndicate: `syndicate:${SY.THE_HOLDFASTS}`,
        HexSyndicate: `syndicate:${SY.THE_HEX}`,
        ConclaveSyndicate: `syndicate:${SY.CONCLAVE}`,
        LibrarySyndicate: `syndicate:${SY.CEPHALON_SIMARIS}`,
        KahlSyndicate: `syndicate:${SY.KAHLS_GARRISON}`,
        EventSyndicate: `syndicate:${SY.OPERATIONAL_SUPPLY}`,
        NightcapJournalSyndicate: `syndicate:${SY.NIGHTCAP}`,
        TauFornaxSyndicate: `syndicate:${SY.FORNAX_ALLIANCE}`,
        HighMoonSyndicate: `syndicate:${SY.CLEAVING_GLAIVE}`,
    };
    for (const [tag, targetCid] of Object.entries(syndTagAliases)) {
        if (runtimeEntries[targetCid]) aliases[tag] = targetCid;
    }

    const starChartAliases: Record<string, string> = {
        "starchart:planet:uranus_proxima": "starchart:region:uranus_proxima",
        "starchart:planet:earth_proxima": "starchart:region:earth_proxima",
        "starchart:planet:venus_proxima": "starchart:region:venus_proxima",
        "starchart:planet:saturn_proxima": "starchart:region:saturn_proxima",
        "starchart:planet:neptune_proxima": "starchart:region:neptune_proxima",
        "starchart:planet:pluto_proxima": "starchart:region:pluto_proxima",
        "starchart:planet:veil_proxima": "starchart:region:veil_proxima",
        "starchart:planet:tau": "starchart:region:tau_fornax",
        "starchart:planet:tau_fornax": "starchart:region:tau_fornax",
        "starchart:planet:tau_natahgasa": "starchart:region:tau_natahgasa",
        "starchart:planet:tau_perita": "starchart:region:tau_perita",
        "starchart:planet:zariman": "starchart:region:zariman",
        "starchart:planet:lua": "starchart:region:lua",
        "starchart:planet:void": "starchart:region:void",
        "starchart:planet:kuva_fortress": "starchart:region:kuva_fortress",
        "starchart:planet:duviri": "starchart:region:duviri",
        "starchart:planet:hollvania": "starchart:region:hollvania",
    };
    for (const [aliasKey, targetCid] of Object.entries(starChartAliases)) {
        if (runtimeEntries[targetCid]) aliases[aliasKey] = targetCid;
    }

    // Build compact unambiguous name lookup: store global `normName` when unambiguous,
    // and `kind::normName` only when global `normName` is ambiguous across kinds!
    const byScopedName = new Map<string, Set<string>>();
    const byGlobalName = new Map<string, Set<string>>();
    for (const e of baselineInv.entries) {
        if (!runtimeEntries[e.canonicalId]) continue;
        const norm = normalizeLookupName(e.displayName);
        if (!norm) continue;
        const scopedKey = `${e.entityKind}::${norm}`;
        if (!byScopedName.has(scopedKey)) byScopedName.set(scopedKey, new Set());
        byScopedName.get(scopedKey)!.add(e.canonicalId);
        if (["item", "mod", "arcane", "quest", "currency", "relic_base"].includes(e.entityKind)) {
            if (!byGlobalName.has(norm)) byGlobalName.set(norm, new Set());
            byGlobalName.get(norm)!.add(e.canonicalId);
        }
    }

    const uniqueNames: Record<string, string> = {};
    const canonicalVeiledRivens: Record<string, string> = {
        "rifle riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare",
        "pistol riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/LotusPistolRandomModRare",
        "shotgun riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/LotusShotgunRandomModRare",
        "melee riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/PlayerMeleeWeaponRandomModRare",
        "zaw riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/LotusModularMeleeRandomModRare",
        "kitgun riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/LotusModularPistolRandomModRare",
        "archgun riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/LotusArchgunRandomModRare",
        "companion weapon riven mod": "mods:/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod",
    };
    for (const [rivenName, rivenCid] of Object.entries(canonicalVeiledRivens)) {
        if (runtimeEntries[rivenCid]) {
            uniqueNames[rivenName] = rivenCid;
        }
    }
    let ambiguousScopedNameCount = 0;
    for (const [norm, set] of byGlobalName.entries()) {
        if (set.size === 1) {
            uniqueNames[norm] = [...set][0];
        } else {
            const tuples = new Set([...set].map((cid) => JSON.stringify(runtimeEntries[cid]?.slice(0, 3))));
            if (tuples.size === 1) {
                uniqueNames[norm] = [...set][0];
            }
        }
    }
    for (const [k, set] of byScopedName.entries()) {
        const norm = k.slice(k.indexOf("::") + 2);
        const candidates = [...set];
        if (set.size === 1) {
            if (uniqueNames[norm] !== candidates[0]) {
                uniqueNames[k] = candidates[0];
            }
        } else {
            const tuples = new Set(candidates.map((cid) => JSON.stringify(runtimeEntries[cid]?.slice(0, 3))));
            if (tuples.size === 1) {
                if (uniqueNames[norm] !== candidates[0]) {
                    uniqueNames[k] = candidates[0];
                }
            } else {
                ambiguousScopedNameCount += 1;
            }
        }
    }

    const registerEraRow = (prefix: string): [number, number, number, number] => [
        registerAsset(getWfcdAsset(`${prefix}A.png`)!),
        registerAsset(getWfcdAsset(`${prefix}B.png`)!),
        registerAsset(getWfcdAsset(`${prefix}C.png`)!),
        registerAsset(getWfcdAsset(`${prefix}D.png`)!),
    ];
    const omniaIdx = registerAsset(getWfcdAsset("OmegaIsotope.png")!);
    const relicEraAssets = {
        lith: registerEraRow("RelicLith"),
        meso: registerEraRow("RelicMeso"),
        neo: registerEraRow("RelicNeo"),
        axi: registerEraRow("RelicAxi"),
        vanguard: registerEraRow("RelicAxi"),
        requiem: registerEraRow("RelicImmortal"),
        omnia: [omniaIdx, omniaIdx, omniaIdx, omniaIdx] as [number, number, number, number],
    };

    const referencedFiles = new Set<string>();
    for (const token of assetList) {
        const hasDetail = token.endsWith("+");
        const key = hasDetail ? token.slice(0, -1) : token;
        referencedFiles.add(`${key}.webp`);
        if (hasDetail) referencedFiles.add(`${key}@2x.webp`);
    }
    let prunedOrphans = 0;
    let totalReferencedBytes = 0;
    for (const fn of fs.readdirSync(MEDIA_DIR)) {
        if (!referencedFiles.has(fn)) {
            fs.unlinkSync(path.join(MEDIA_DIR, fn));
            prunedOrphans += 1;
        } else {
            totalReferencedBytes += fs.statSync(path.join(MEDIA_DIR, fn)).size;
        }
    }
    for (const fn of referencedFiles) {
        if (!fs.existsSync(path.join(MEDIA_DIR, fn))) {
            throw new Error(`Missing referenced media file in public/media/v1: ${fn}`);
        }
    }

    const runtimeManifest = {
        schemaVersion: 1,
        assets: assetList,
        spoilerPrereqs,
        relicEraAssets,
        entries: runtimeEntries,
        aliases,
        uniqueNames,
    };

    const manifestJson = JSON.stringify(runtimeManifest);
    const manifestGz = zlib.gzipSync(manifestJson, { level: 9 });
    fs.writeFileSync(RUNTIME_MANIFEST_GZ, manifestGz);

    const byClassification: Record<string, number> = {};
    const byTreatment: Record<string, number> = {};
    for (const rec of Object.values(provenanceRecords)) {
        byClassification[rec.classification] = (byClassification[rec.classification] ?? 0) + 1;
        byTreatment[rec.treatment] = (byTreatment[rec.treatment] ?? 0) + 1;
    }

    const metaSummary = {
        schemaVersion: 1,
        manifestSha256: crypto.createHash("sha256").update(manifestGz).digest("hex"),
        manifestGzipBytes: manifestGz.length,
        totalBaselineEntries: baselineInv.entries.length,
        totalResolvedPlayerEntries: Object.keys(runtimeEntries).length,
        totalAuditedInternalExclusions: excludedInternalIds.length,
        totalUnresolvedPlayerEntries: unresolvedPlayerIds.length,
        reconciliationCheck:
            Object.keys(runtimeEntries).length + excludedInternalIds.length + unresolvedPlayerIds.length ===
            baselineInv.entries.length,
        uniqueAssetKeys: assetList.length,
        referencedMediaFiles: referencedFiles.size,
        referencedMediaBytes: totalReferencedBytes,
        referencedMediaMB: Number((totalReferencedBytes / 1024 / 1024).toFixed(2)),
        prunedOrphanedFiles: prunedOrphans,
        totalAliases: Object.keys(aliases).length,
        totalUnambiguousNameKeys: Object.keys(uniqueNames).length,
        ambiguousScopedNamesSkipped: ambiguousScopedNameCount,
        byClassification,
        byTreatment,
    };

    fs.writeFileSync(RUNTIME_META_JSON, `${JSON.stringify(metaSummary, null, 2)}\n`);
    fs.writeFileSync(
        PROVENANCE_LEDGER_GZ,
        zlib.gzipSync(
            JSON.stringify(
                {
                    meta: metaSummary,
                    provenanceRecords,
                    excludedInternalIds,
                    unresolvedPlayerIds,
                },
                null,
                2,
            ),
            { level: 9 },
        ),
    );

    if (unresolvedPlayerIds.length > 0) {
        console.error("Unresolved player IDs:", unresolvedPlayerIds.slice(0, 30));
        process.exitCode = 1;
    }
    console.log(JSON.stringify(metaSummary, null, 2));
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
