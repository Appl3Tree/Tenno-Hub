import { getInventoryMetaGeneration, getLoadedInventoryMeta, loadInventoryMeta } from "../../domain/catalog/inventoryMetaLoader";
import { withManualReleaseDateFallback } from "../../catalog/items/manualReleaseDates";

export function isStarChartCollectionSource(sourceId: string): boolean {
  return (
    sourceId.startsWith("data:drop:node:") ||
    sourceId.startsWith("data:missionreward/") ||
    sourceId.startsWith("data:cache:")
  );
}

export interface AllDrop {
  chance: number;
  location: string;
  rarity: string;
  type: string;
}

export interface AllComponent {
  name: string;
  uniqueName?: string;
  description?: string;
  itemCount?: number;
  drops?: AllDrop[];
}

export interface AllAbility {
  name: string;
  description: string;
}

export interface AllItemEntry {
  uniqueName: string;
  name: string;
  category: string;
  description?: string;
  passiveDescription?: string;
  type?: string;
  imageName?: string;
  buildPrice?: number;
  buildQuantity?: number;
  buildTime?: number;
  bpCost?: number;
  consumeOnBuild?: boolean;
  components?: AllComponent[];
  masteryReq?: number;
  releaseDate?: string;
  introduced?: { name: string };
  vaulted?: boolean;
  vaultDate?: string;
  tradable?: boolean;
  isPrime?: boolean;
  health?: number;
  shield?: number;
  armor?: number;
  power?: number;
  sprintSpeed?: number;
  polarities?: string[];
  aura?: string;
  abilities?: AllAbility[];
  exalted?: string[];
  damage?: Record<string, number>;
  totalDamage?: number;
  criticalChance?: number;
  criticalMultiplier?: number;
  procChance?: number;
  fireRate?: number;
  magazineSize?: number;
  reloadTime?: number;
  accuracy?: number;
  multishot?: number;
  noise?: string;
  trigger?: string;
  slot?: number;
  disposition?: number;
  omegaAttenuation?: number;
  range?: number;
  followThrough?: number;
  comboDuration?: number;
  heavyAttackDamage?: number;
  slamAttack?: number;
  slideAttack?: number;
  stancePolarity?: string;
  stamina?: number;
  drops?: AllDrop[];
  wikiaUrl?: string;
  wikiaThumbnail?: string;
  required?: number;
  standing?: number;
}

export const ALL_BY_UNIQUE: Record<string, AllItemEntry> = {};
export const ALL_BY_NAME: Record<string, AllItemEntry> = {};

let hydratedMetaGeneration = -1;

function ensureSourceHelpersHydrated(): void {
  const generation = getInventoryMetaGeneration();
  if (hydratedMetaGeneration === generation) return;
  hydratedMetaGeneration = generation;
  for (const key of Object.keys(ALL_BY_UNIQUE)) delete ALL_BY_UNIQUE[key];
  for (const key of Object.keys(ALL_BY_NAME)) delete ALL_BY_NAME[key];

  const entries = (getLoadedInventoryMeta() ?? []) as AllItemEntry[];
  for (const raw of entries) {
    const entry = withManualReleaseDateFallback(raw);
    if (entry.uniqueName && !ALL_BY_UNIQUE[entry.uniqueName]) ALL_BY_UNIQUE[entry.uniqueName] = entry;
    if (entry.name && !ALL_BY_NAME[entry.name]) ALL_BY_NAME[entry.name] = entry;
  }
}

export async function ensureInventorySourceMeta(): Promise<boolean> {
  const loaded = await loadInventoryMeta();
  ensureSourceHelpersHydrated();
  return Boolean(loaded);
}

export function getAllEntry(
  uniqueName?: string,
  displayName?: string,
): AllItemEntry | null {
  ensureSourceHelpersHydrated();
  if (uniqueName) {
    const e = ALL_BY_UNIQUE[uniqueName];
    if (e) return e;
  }
  if (displayName) {
    const e = ALL_BY_NAME[displayName];
    if (e) return e;
  }
  return null;
}
