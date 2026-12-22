import { useEffect, useSyncExternalStore } from "react";
import {
    getInventoryMetaGeneration,
    getLoadedInventoryMeta,
    loadInventoryMeta,
    type InventoryMetaRecord,
} from "./inventoryMetaLoader";

export interface CatalogItemMedia {
    imageName?: string;
    wikiaThumbnail?: string;
}

interface RawMediaSourceRecord {
    uniqueName?: unknown;
    name?: unknown;
    category?: unknown;
    imageName?: unknown;
    wikiaThumbnail?: unknown;
    isPveEligible?: unknown;
    components?: unknown;
}

const RELIC_ERA_FALLBACK_IMAGES: Readonly<Record<string, string>> = {
    lith: "lith-intact.png",
    meso: "meso-intact.png",
    neo: "neo-intact.png",
    axi: "axi-intact.png",
    requiem: "requiem-intact.png",
};

const PROJECTION_TIER_TO_ERA: Readonly<Record<string, string>> = {
    "1": "lith",
    "2": "meso",
    "3": "neo",
    "4": "axi",
    "5": "requiem",
};

const LOW_PRIORITY_META_CATEGORIES: Readonly<Record<string, true>> = {
    Skins: true,
    Glyphs: true,
    Components: true,
    Sigils: true,
};

const COMPONENT_SUFFIX_PATTERN =
    /\s+(?:blueprint|chassis|neuroptics|systems|barrel|receiver|stock|blade|handle|hilt|string|grip|lower limb|upper limb|limb|link|pouch|stars|gauntlet|disc|ornament|head|motor|heatsink|carapace|cerebrum|harness|wings|fuselage|engines|engine|avionics|cortex|weapon pod|pod|buckle|band|collar|boot)(?:\s+blueprint)?$/i;

let staticIndexBuilt = false;
let staticMediaGeneration = 0;
const staticById = new Map<string, CatalogItemMedia>();
const staticByName = new Map<string, CatalogItemMedia>();
const staticLowPriorityNames = new Set<string>();
let inflightStaticMediaRequest: Promise<void> | null = null;

let indexedMetaGeneration = -1;
let metaById = new Map<string, CatalogItemMedia>();
let metaByName = new Map<string, CatalogItemMedia>();
let metaCompositeByName = new Map<string, CatalogItemMedia>();

const mediaListeners = new Set<() => void>();
let inflightMetaRequest: Promise<InventoryMetaRecord[] | null> | null = null;

function notifyMediaListeners(): void {
    for (const listener of mediaListeners) {
        listener();
    }
}

function getCombinedMediaGeneration(): number {
    return getInventoryMetaGeneration() * 1000 + staticMediaGeneration;
}

function normalizeLookupName(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function extractMedia(record: RawMediaSourceRecord | null | undefined): CatalogItemMedia | null {
    if (!record || typeof record !== "object") return null;
    const imageName = typeof record.imageName === "string" && record.imageName.trim()
        ? record.imageName.trim()
        : undefined;
    const wikiaThumbnail = typeof record.wikiaThumbnail === "string" && record.wikiaThumbnail.trim()
        ? record.wikiaThumbnail.trim()
        : undefined;
    if (!imageName && !wikiaThumbnail) return null;
    return { imageName, wikiaThumbnail };
}

function mergeMedia(primary: CatalogItemMedia | undefined, secondary: CatalogItemMedia | undefined): CatalogItemMedia | undefined {
    if (!primary) return secondary;
    if (!secondary) return primary;
    const imageName = primary.imageName ?? secondary.imageName;
    const wikiaThumbnail = primary.wikiaThumbnail ?? secondary.wikiaThumbnail;
    if (imageName === primary.imageName && wikiaThumbnail === primary.wikiaThumbnail) {
        return primary;
    }
    return { imageName, wikiaThumbnail };
}

function upsertById(map: Map<string, CatalogItemMedia>, id: string, media: CatalogItemMedia): void {
    const merged = mergeMedia(map.get(id), media);
    if (merged) map.set(id, merged);
}

function upsertByName(
    map: Map<string, CatalogItemMedia>,
    lowPrioritySet: Set<string>,
    normalizedName: string,
    media: CatalogItemMedia,
    isLowPriority: boolean,
): void {
    const existing = map.get(normalizedName);
    if (!existing) {
        map.set(normalizedName, media);
        if (isLowPriority) lowPrioritySet.add(normalizedName);
        return;
    }
    if (lowPrioritySet.has(normalizedName) && !isLowPriority) {
        const promoted = mergeMedia(media, existing);
        if (promoted) map.set(normalizedName, promoted);
        lowPrioritySet.delete(normalizedName);
        return;
    }
    const merged = mergeMedia(existing, media);
    if (merged) map.set(normalizedName, merged);
}

function populateStaticMediaIndex(
    modsCatalog: RawMediaSourceRecord[],
    arcanesCatalog: RawMediaSourceRecord[],
): void {
    if (staticIndexBuilt) return;
    staticIndexBuilt = true;

    for (const rawMod of modsCatalog) {
        const media = extractMedia(rawMod);
        if (!media) continue;
        const uniqueName = typeof rawMod.uniqueName === "string" ? rawMod.uniqueName.trim() : "";
        if (uniqueName) {
            upsertById(staticById, `mods:${uniqueName}`, media);
            upsertById(staticById, uniqueName, media);
            upsertById(staticById, `items:${uniqueName}`, media);
        }
        const name = typeof rawMod.name === "string" ? normalizeLookupName(rawMod.name) : "";
        if (name) {
            const isLowPriority = rawMod.isPveEligible === false || uniqueName.includes("/PvPMods/");
            upsertByName(staticByName, staticLowPriorityNames, name, media, isLowPriority);
        }
    }

    for (const rawArcane of arcanesCatalog) {
        const media = extractMedia(rawArcane);
        if (!media) continue;
        const uniqueName = typeof rawArcane.uniqueName === "string" ? rawArcane.uniqueName.trim() : "";
        if (uniqueName) {
            upsertById(staticById, `items:${uniqueName}`, media);
            upsertById(staticById, `mods:${uniqueName}`, media);
            upsertById(staticById, uniqueName, media);
        }
        const name = typeof rawArcane.name === "string" ? normalizeLookupName(rawArcane.name) : "";
        if (name) {
            upsertByName(staticByName, staticLowPriorityNames, name, media, false);
        }
    }

    staticMediaGeneration += 1;
    notifyMediaListeners();
}

export async function preloadStaticMediaCatalogs(): Promise<void> {
    if (staticIndexBuilt) return;
    if (inflightStaticMediaRequest) return inflightStaticMediaRequest;
    inflightStaticMediaRequest = Promise.all([
        import("../../data/_generated/wfcd-mods-catalog.auto.json"),
        import("../../../external/warframe-items/raw/Arcanes.json"),
    ])
        .then(([modsMod, arcanesMod]) => {
            populateStaticMediaIndex(
                (modsMod.default ?? []) as RawMediaSourceRecord[],
                (arcanesMod.default ?? []) as RawMediaSourceRecord[],
            );
        })
        .catch(() => {})
        .finally(() => {
            inflightStaticMediaRequest = null;
        });
    return inflightStaticMediaRequest;
}

function ensureStaticMediaIndex(): void {
    // Loaded asynchronously via preloadStaticMediaCatalogs() so heavy mod/arcane JSON stays out of main entry chunk.
}

function ensureMetaMediaIndex(): void {
    const generation = getInventoryMetaGeneration();
    if (indexedMetaGeneration === generation) return;
    indexedMetaGeneration = generation;

    const nextById = new Map<string, CatalogItemMedia>();
    const nextByName = new Map<string, CatalogItemMedia>();
    const nextLowPriorityNames = new Set<string>();
    const nextCompositeByName = new Map<string, CatalogItemMedia>();

    const entries = (getLoadedInventoryMeta() ?? []) as RawMediaSourceRecord[];

    for (const entry of entries) {
        const media = extractMedia(entry);
        if (!media) continue;

        const uniqueName = typeof entry.uniqueName === "string" ? entry.uniqueName.trim() : "";
        const category = typeof entry.category === "string" ? entry.category.trim() : "";

        if (uniqueName) {
            upsertById(nextById, uniqueName, media);
            upsertById(nextById, `items:${uniqueName}`, media);
            if (category === "Mods" || category === "Arcanes") {
                upsertById(nextById, `mods:${uniqueName}`, media);
            }
        }

        const normName = typeof entry.name === "string" ? normalizeLookupName(entry.name) : "";
        if (normName) {
            const isLowPriority = Boolean(LOW_PRIORITY_META_CATEGORIES[category]);
            upsertByName(nextByName, nextLowPriorityNames, normName, media, isLowPriority);

            if (category === "Relics" && normName.endsWith(" intact")) {
                const baseRelic = normName.slice(0, -" intact".length).trim();
                if (baseRelic) {
                    upsertById(nextCompositeByName, baseRelic, media);
                    upsertById(nextCompositeByName, `${baseRelic} relic`, media);
                    const parts = baseRelic.split(" ");
                    if (parts.length === 2 && parts[0] && parts[1]) {
                        upsertById(nextById, `data:relic/${parts[0]}/${parts[1]}`, media);
                    }
                }
            }
        }
    }

    for (const entry of entries) {
        const parentName = typeof entry.name === "string" ? normalizeLookupName(entry.name) : "";
        if (!parentName || !Array.isArray(entry.components)) continue;
        const parentMedia = extractMedia(entry) ?? undefined;

        for (const rawComp of entry.components) {
            if (!rawComp || typeof rawComp !== "object" || Array.isArray(rawComp)) continue;
            const comp = rawComp as RawMediaSourceRecord;
            const compUniqueName = typeof comp.uniqueName === "string" ? comp.uniqueName.trim() : "";
            const compName = typeof comp.name === "string" ? normalizeLookupName(comp.name) : "";
            const compOwnMedia = extractMedia(comp) ?? (compUniqueName ? nextById.get(compUniqueName) : undefined);
            const resolvedCompMedia = mergeMedia(compOwnMedia, parentMedia);
            if (!resolvedCompMedia) continue;

            if (compUniqueName && !nextById.has(compUniqueName)) {
                upsertById(nextById, compUniqueName, resolvedCompMedia);
                upsertById(nextById, `items:${compUniqueName}`, resolvedCompMedia);
            }
            if (!compName) continue;

            const composite = `${parentName} ${compName}`;
            upsertById(nextCompositeByName, composite, resolvedCompMedia);
            if (compName !== "blueprint") {
                upsertById(nextCompositeByName, `${composite} blueprint`, resolvedCompMedia);
            }
        }
    }

    metaById = nextById;
    metaByName = nextByName;
    metaCompositeByName = nextCompositeByName;
}

function lookupById(rawKey: string): CatalogItemMedia | undefined {
    const direct = mergeMedia(metaById.get(rawKey), staticById.get(rawKey));
    if (direct) return direct;

    const colonIndex = rawKey.indexOf(":");
    const stripped = colonIndex >= 0 ? rawKey.slice(colonIndex + 1) : rawKey;
    if (stripped !== rawKey) {
        const byStripped = mergeMedia(metaById.get(stripped), staticById.get(stripped));
        if (byStripped) return byStripped;
    }

    if (stripped.endsWith("Blueprint")) {
        const componentVariant = `${stripped.slice(0, -"Blueprint".length)}Component`;
        const byComponent = metaById.get(componentVariant);
        if (byComponent) return byComponent;
    }

    return undefined;
}

function lookupByExactOrCompositeName(normalizedName: string): CatalogItemMedia | undefined {
    if (!normalizedName) return undefined;
    const exact = mergeMedia(metaByName.get(normalizedName), staticByName.get(normalizedName));
    if (exact) return exact;
    return metaCompositeByName.get(normalizedName);
}

function resolveRelicEraFallback(rawKey: string, rawName: string): CatalogItemMedia | undefined {
    if (rawKey) {
        const dataRelicMatch = /^data:relic\/(lith|meso|neo|axi|requiem)(?:\/|$)/i.exec(rawKey);
        if (dataRelicMatch?.[1]) {
            const imageName = RELIC_ERA_FALLBACK_IMAGES[dataRelicMatch[1].toLowerCase()];
            if (imageName) return { imageName };
        }

        const projectionMatch = /\/Lotus\/Types\/Game\/Projections\/T([1-5])VoidProjection/i.exec(rawKey);
        if (projectionMatch?.[1]) {
            const era = PROJECTION_TIER_TO_ERA[projectionMatch[1]];
            const imageName = era ? RELIC_ERA_FALLBACK_IMAGES[era] : undefined;
            if (imageName) return { imageName };
        }
    }

    for (const candidate of [rawName, rawKey]) {
        const normalized = normalizeLookupName(candidate);
        if (!normalized) continue;

        const standardEraMatch =
            /^(lith|meso|neo|axi)\s+(?:relic|[a-z]+\d+(?:\s+(?:relic|intact|exceptional|flawless|radiant))?)$/i.exec(normalized);
        if (standardEraMatch?.[1]) {
            const imageName = RELIC_ERA_FALLBACK_IMAGES[standardEraMatch[1].toLowerCase()];
            if (imageName) return { imageName };
        }

        const requiemMatch =
            /^requiem(?:\s+(?:i|ii|iii|iv|1|2|3|4|eterna)(?:\s+(?:relic|intact|exceptional|flawless|radiant))?|\s+(?:relic|intact|exceptional|flawless|radiant))$/i.exec(normalized);
        if (requiemMatch) {
            return { imageName: RELIC_ERA_FALLBACK_IMAGES.requiem };
        }
    }

    return undefined;
}

export function resolveCatalogMedia(idOrKey?: string | null, fallbackName?: string | null): CatalogItemMedia {
    ensureStaticMediaIndex();
    ensureMetaMediaIndex();

    const rawKey = typeof idOrKey === "string" ? idOrKey.trim() : "";
    const rawName = typeof fallbackName === "string" ? fallbackName.trim() : "";

    if (rawKey) {
        const byId = lookupById(rawKey);
        if (byId) return { ...byId };
    }

    const nameCandidates: string[] = [];
    if (rawName) {
        const normalized = normalizeLookupName(rawName);
        if (normalized) {
            nameCandidates.push(normalized);
            const withoutQty = normalized.replace(/^\d+\s*x\s+/i, "");
            if (withoutQty && withoutQty !== normalized) {
                nameCandidates.push(withoutQty);
            }
        }
    }
    if (rawKey && !rawKey.includes("/") && !rawKey.includes(":")) {
        const normalizedKey = normalizeLookupName(rawKey);
        if (normalizedKey && !nameCandidates.includes(normalizedKey)) {
            nameCandidates.push(normalizedKey);
        }
    }

    for (const candidate of nameCandidates) {
        const directHit = lookupByExactOrCompositeName(candidate);
        if (directHit) return { ...directHit };
    }

    for (const candidate of nameCandidates) {
        if (candidate.endsWith(" blueprint")) {
            const withoutBlueprint = candidate.slice(0, -" blueprint".length).trim();
            const blueprintParentHit = lookupByExactOrCompositeName(withoutBlueprint);
            if (blueprintParentHit) return { ...blueprintParentHit };
        }
        const strippedParent = candidate.replace(COMPONENT_SUFFIX_PATTERN, "").trim();
        if (strippedParent && strippedParent !== candidate) {
            const parentHit = lookupByExactOrCompositeName(strippedParent);
            if (parentHit) return { ...parentHit };
        }
    }

    const relicFallback = resolveRelicEraFallback(rawKey, rawName);
    if (relicFallback) return { ...relicFallback };

    return {};
}

function subscribeCatalogMedia(listener: () => void): () => void {
    mediaListeners.add(listener);
    return () => {
        mediaListeners.delete(listener);
    };
}

function requestCatalogMediaLoad(): void {
    void preloadStaticMediaCatalogs();
    if (getLoadedInventoryMeta() !== null || inflightMetaRequest !== null) return;
    inflightMetaRequest = loadInventoryMeta()
        .then((loaded) => {
            if (loaded !== null) {
                notifyMediaListeners();
            }
            return loaded;
        })
        .finally(() => {
            inflightMetaRequest = null;
        });
}

export function useCatalogMediaReady(enabled = true): number {
    const generation = useSyncExternalStore(
        subscribeCatalogMedia,
        getCombinedMediaGeneration,
        getCombinedMediaGeneration,
    );

    useEffect(() => {
        if (!enabled) return;
        if (staticIndexBuilt && getLoadedInventoryMeta() !== null) return;
        let idleId: number | null = null;
        const timerId = window.setTimeout(() => {
            if (typeof window.requestIdleCallback === "function") {
                idleId = window.requestIdleCallback(() => {
                    idleId = null;
                    requestCatalogMediaLoad();
                }, { timeout: 1500 });
            } else {
                requestCatalogMediaLoad();
            }
        }, 450);
        return () => {
            window.clearTimeout(timerId);
            if (idleId !== null && typeof window.cancelIdleCallback === "function") {
                window.cancelIdleCallback(idleId);
            }
        };
    }, [enabled]);

    return generation;
}
