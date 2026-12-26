import type { SearchDetailRef } from "../search/searchDetailHash";
import { fetchAcquisitionAssetJson, type ReadableAcquisitionManifest } from "./acquisitionAssetManifest";
import { CURRENCY_REWARD_BUCKET_COUNT, CurrencyRewardSchema, currencyRewardBucket, type CurrencyReward } from "./currencyRewardData";
import type { AcquisitionRoute } from "./normalizedFarmingData";
import type { AcquisitionAvailability } from "./routeAvailabilityClassification";

export const ENDO_CURRENCY_ID = "currency:endo";

const NAMES: Readonly<Record<string, string>> = {
    "currency:credits": "Credits",
    [ENDO_CURRENCY_ID]: "Endo",
    "currency:platinum": "Platinum",
    "currency:regal-aya": "Regal Aya",
    "currency:nightwave-cred": "Nightwave Cred",
    "currency:judgement-points": "Judgement Points",
};
const STANDING_ID = /^currency:standing\/[a-z0-9-]+$/;

export function isAcquisitionCurrencyId(id: string): boolean {
    return Object.hasOwn(NAMES, id) || STANDING_ID.test(id);
}

export function getAcquisitionCurrencyDisplayName(id: string): string | undefined {
    if (Object.hasOwn(NAMES, id)) return NAMES[id];
    if (!STANDING_ID.test(id)) return undefined;
    return id.slice("currency:standing/".length).split("-")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ") + " Standing";
}

export function getAcquisitionCurrencyDetailRef(id: string): SearchDetailRef | null {
    return isAcquisitionCurrencyId(id) ? { kind: "item", id } : null;
}

const routeAvailability = new WeakMap<AcquisitionRoute, AcquisitionAvailability>();

export function getCurrencyRewardRouteAvailability(route: AcquisitionRoute): AcquisitionAvailability | undefined {
    return routeAvailability.get(route);
}

function projectEndoReward(reward: CurrencyReward): AcquisitionRoute {
    const costs = reward.costs ?? [];
    const quantity = reward.unitsPerBundle * reward.bundleCount;
    const { matchingSlot, context } = reward;
    const slotLabel = matchingSlot === undefined ? null : `Matching payout slot ${matchingSlot}`;
    const evidence = reward.evidence[0]!;
    const route: AcquisitionRoute = {
        id: reward.id,
        rewardItemId: reward.currencyId,
        rewardAlias: {
            value: reward.sourceLabel, scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The cited source lists this exact currency payout.", evidence,
        },
        sourceId: reward.sourceId,
        sourceKind: reward.sourceKind,
        // Identical odds/quantities in different published slots are separate facts.
        context: slotLabel ? { ...context, stageLabel: context.stageLabel ? `${context.stageLabel} · ${slotLabel}` : slotLabel } : context,
        quantityMin: quantity,
        quantityMax: quantity,
        chance: reward.chance,
        inputDisposition: "unknown",
        inputs: [],
        costsDisposition: costs.length > 0 ? "known" : "unknown",
        costs,
        prerequisitesDisposition: "unknown",
        prerequisites: [],
        availability: "unknown",
        evidence: reward.evidence,
    };
    routeAvailability.set(route, reward.availability);
    return route;
}

export class EndoRewardLoadError extends Error {
    readonly routes: readonly AcquisitionRoute[];

    constructor(routes: readonly AcquisitionRoute[]) {
        super(routes.length > 0
            ? "Some Endo reward data could not be loaded. Showing verified methods; retry to load the rest."
            : "Endo reward data could not be loaded. Retry to load the methods.");
        this.routes = routes;
    }
}

type EndoShardLoads = Map<number, Promise<AcquisitionRoute[]>>;
type EndoManifestLoad = { shards: EndoShardLoads; routes?: Promise<readonly AcquisitionRoute[]> };
const endoRoutesByManifest = new WeakMap<ReadableAcquisitionManifest, EndoManifestLoad>();

/** A retry only reloads failed shards; lookups share one load for each manifest. */
export function loadEndoRewardRoutes(manifest: ReadableAcquisitionManifest): Promise<readonly AcquisitionRoute[]> {
    let load = endoRoutesByManifest.get(manifest);
    if (!load) {
        load = { shards: new Map() };
        endoRoutesByManifest.set(manifest, load);
    }
    if (!load.routes) {
        const state = load;
        load.routes = loadEndoRewardShards(manifest, state.shards).then((routes) => {
            state.shards.clear();
            return routes;
        }, (error: unknown) => {
            delete state.routes;
            throw error;
        });
    }
    return load.routes;
}

async function loadEndoRewardShards(manifest: ReadableAcquisitionManifest, shards: EndoShardLoads): Promise<AcquisitionRoute[]> {
    const rows = CurrencyRewardSchema.array();
    const index = manifest.assets.currencyRewards;
    const buckets = typeof index === "function" ? Array.from({ length: CURRENCY_REWARD_BUCKET_COUNT }, (_, i) => i) : Object.keys(index).map(Number);
    const settled = await Promise.allSettled(buckets.map((bucket) => {
        const cached = shards.get(bucket);
        if (cached) return cached;
        const pending = fetchAcquisitionAssetJson("currencyReward", bucket, manifest).then((data) => {
            if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid currency reward data.");
            const routes: AcquisitionRoute[] = [];
            for (const [sourceId, unparsed] of Object.entries(data)) {
                if (currencyRewardBucket(sourceId) !== bucket) throw new Error("Currency reward is in the wrong bucket.");
                for (const reward of rows.parse(unparsed)) {
                    if (reward.sourceId !== sourceId) throw new Error("Currency reward is filed under a different source.");
                    if (reward.currencyId === ENDO_CURRENCY_ID) routes.push(projectEndoReward(reward));
                }
            }
            return routes;
        }).catch((error: unknown) => {
            shards.delete(bucket);
            throw error;
        });
        shards.set(bucket, pending);
        return pending;
    }));
    const routes: AcquisitionRoute[] = [];
    let failed = false;
    for (const result of settled) {
        if (result.status === "fulfilled") routes.push(...result.value);
        else failed = true;
    }
    if (failed) throw new EndoRewardLoadError(routes);
    return routes;
}
