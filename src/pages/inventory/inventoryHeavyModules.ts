import type {
  buildCatalogSharedRequirementPlan as BuildCatalogSharedRequirementPlanFn,
  createCatalogSourceAccessEvaluator as CreateCatalogSourceAccessEvaluatorFn,
} from "../../domain/logic/sharedRequirementCatalog";
import type { loadItemAcquisitionDispositions as LoadItemAcquisitionDispositionsFn } from "../../domain/items/itemAcquisitionDispositions";

export type InventoryHeavyCatalogModules = {
  buildCatalogSharedRequirementPlan: typeof BuildCatalogSharedRequirementPlanFn;
  createCatalogSourceAccessEvaluator: typeof CreateCatalogSourceAccessEvaluatorFn;
  loadItemAcquisitionDispositions: typeof LoadItemAcquisitionDispositionsFn;
};

export function createRetryableHeavyLoader<T>(
  importer: () => Promise<T>,
): { getLoaded: () => T | null; load: () => Promise<T> } {
  let loaded: T | null = null;
  let inflight: Promise<T> | null = null;

  return {
    getLoaded: () => loaded,
    load: () => {
      if (loaded) return Promise.resolve(loaded);
      if (!inflight) {
        inflight = importer()
          .then((result) => {
            loaded = result;
            return result;
          })
          .catch((error: unknown) => {
            inflight = null;
            throw error;
          });
      }
      return inflight;
    },
  };
}

const heavyModulesLoader = createRetryableHeavyLoader<InventoryHeavyCatalogModules>(() =>
  Promise.all([
    import("../../domain/logic/sharedRequirementCatalog"),
    import("../../domain/items/itemAcquisitionDispositions"),
  ]).then(([reqMod, dispositionsMod]) => ({
    buildCatalogSharedRequirementPlan: reqMod.buildCatalogSharedRequirementPlan,
    createCatalogSourceAccessEvaluator: reqMod.createCatalogSourceAccessEvaluator,
    loadItemAcquisitionDispositions: dispositionsMod.loadItemAcquisitionDispositions,
  })),
);

export function getLoadedInventoryHeavyCatalogModules(): InventoryHeavyCatalogModules | null {
  return heavyModulesLoader.getLoaded();
}

export function loadInventoryHeavyCatalogModules(): Promise<InventoryHeavyCatalogModules> {
  return heavyModulesLoader.load();
}
