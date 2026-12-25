import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { PRODUCTION_CRAFTING_RECIPES } from "../../domain/items/productionFarmingRecipes";
import { formatFoundryDuration } from "../../domain/items/foundryRecipePolicy";
import {
  fmtBuildTime,
  fmtPct,
  fmtMult,
  POLARITY_LABELS,
  wikiUrl,
  safeInt,
} from "./inventoryFormatters";
import {
  StatBox,
  Label,
  WikiLink,
} from "./InventoryDetailComponents";
import { ItemAcquisitionMethods } from "../../components/acquisition/ItemAcquisitionMethods";
import { describeAcquisitionPrerequisite } from "../../components/acquisition/acquisitionPresentation";
import { getPrimeAvailabilityStatus } from "../../domain/catalog/vaultedItems";
import { resolveVerifiedTradability } from "../../domain/catalog/unreleasedCatalogRecords";
import { WorkspaceAction, WorkspaceHero, WorkspaceSection, WorkspaceStat } from "../../components/workspace/WorkspaceChrome";
import { SAFE_TO_SELL_PROTECTION_META } from "../../domain/logic/safeToSell";
import { CatalogHeroArt, CatalogThumb } from "../../components/media/CatalogThumb";
import type { createCatalogSourceAccessEvaluator } from "../../domain/logic/sharedRequirementCatalog";
import { type WorldStateData } from "../../lib/worldStateCache";
import { useEffect, useState, type ReactNode } from "react";
import { loadEntityDetail, type EntityDetail } from "../../domain/catalog/entityDetailsLoader";
import { getAllEntry, type AllItemEntry } from "./inventorySourceHelpers";
import { formatReleaseDate, isOverLevelWeaponPath, resolveRecordPath } from "./inventoryClassification";
import { CATALOG_ACCESS_STATE_META, checkMastered, type SellSafetyInfo } from "./inventoryRows";

const _statusImgs = import.meta.glob<string>("../../assets/statuses/*.png", { eager: true, import: "default" });
const STATUS_IMG_INV: Record<string, string> = {};
for (const [p, url] of Object.entries(_statusImgs)) {
  const name = p.split("/").pop()!.replace(".png", "").toLowerCase();
  STATUS_IMG_INV[name] = url;
}

const DT_TO_IMG_INV: Record<string, string> = {
  dt_corrosive_color: "essentialcorrosiveglyph", dt_corrosive: "essentialcorrosiveglyph",
  dt_electricity_color: "electricmodbundleicon", dt_electricity: "electricmodbundleicon",
  dt_explosion_color: "essentialblastglyph",    dt_explosion: "essentialblastglyph",
  dt_fire_color: "heatmodbundleicon",            dt_fire: "heatmodbundleicon",
  dt_freeze_color: "coldmodbundleicon",          dt_freeze: "coldmodbundleicon",
  dt_gas_color: "essentialgasglyph",             dt_gas: "essentialgasglyph",
  dt_impact_color: "essentialimpactglyph",
  dt_magnetic_color: "essentialmagneticglyph",  dt_magnetic: "essentialmagneticglyph",
  dt_poison_color: "toxinmodbundleicon",         dt_poison: "toxinmodbundleicon",
  dt_puncture_color: "essentialpunctureglyph",
  dt_radiant_color: "essentialradiationglyph",
  dt_radiation_color: "essentialradiationglyph", dt_radiation: "essentialradiationglyph",
  dt_sentient_color: "essentialtauglyph",        dt_sentient: "essentialtauglyph",
  dt_slash_color: "essentialslashglyph",         dt_slash: "essentialslashglyph",
  dt_viral_color: "essentialviralglyph",         dt_viral: "essentialviralglyph",
};

function renderDesc(text: string, values?: Record<string, string | number>): ReactNode {
  const cleaned = text
    .replace(/\n/g, "\n")
    .replace(/<LINE_SEPARATOR>/g, " · ")
    .replace(/<LOWER_IS_BETTER>/g, "")
    .replace(/<[A-Z_]+_SECONDARY_COLOR>/g, "")
    .replace(/<\/[A-Z_]+_SECONDARY_COLOR>/g, "")
    .replace(/<(?!DT_)[A-Z_]+>/g, "");

  const parts = cleaned.split(/(<DT_[A-Z_]+>|\|[A-Z_0-9]+\|)/);
  if (parts.length === 1) return <>{cleaned}</>;

  const nodes: ReactNode[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.startsWith("|") && part.endsWith("|")) {
      const varName = part.slice(1, -1);
      const resolved = values?.[varName] ?? values?.[varName.toLowerCase()];
      if (resolved !== undefined) {
        nodes.push(<span key={i} className="text-[color:var(--wf-text-strong)] font-semibold">{resolved}</span>);
      } else {
        const label = varName.toLowerCase().replace(/_/g, " ");
        nodes.push(
          <span
            key={i}
            className="mx-0.5 inline-flex items-center rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1 font-mono text-[10px] text-[color:var(--wf-text-muted)]"
            title="Exact value scales with Warframe stats and mods"
          >
            {label}
          </span>
        );
      }
    } else if (part.startsWith("<DT_") && part.endsWith(">")) {
      const key = part.slice(1, -1).toLowerCase();
      const imgUrl = DT_TO_IMG_INV[key] ? STATUS_IMG_INV[DT_TO_IMG_INV[key]] : null;
      if (imgUrl) {
        nodes.push(
          <img key={i} src={imgUrl}
            alt={key.replace("dt_", "").replace("_color", "")}
            title={key.replace("dt_", "").replace(/_color$/, "").replace(/_/g, " ")}
            className="inline w-3.5 h-3.5 object-contain mx-0.5 -mt-0.5"
          />
        );
      }
    } else if (part) {
      nodes.push(<span key={i}>{part}</span>);
    }
  }
  return <>{nodes}</>;
}



export interface InventoryDetailPanelProps {
  selectedDetailId: CatalogId | null;
  selectedComponentKey: string | null;
  setSelectedComponentKey: (key: string | null) => void;
  onClose: () => void;
  counts: Record<string, number>;
  setCount: (id: string, count: number) => void;
  mastered: Record<string, boolean>;
  overLevelMastered: Record<string, boolean>;
  setMastered?: (id: string, marked: boolean) => void;
  setOverLevelMastered?: (id: string, marked: boolean) => void;
  worldState: WorldStateData | null;
  sellSafetyById: Map<string, SellSafetyInfo>;
  evaluateSourceAccess: ReturnType<typeof createCatalogSourceAccessEvaluator>;
}

export function InventoryDetailPanel({
  selectedDetailId,
  selectedComponentKey,
  setSelectedComponentKey,
  onClose,
  counts,
  setCount,
  mastered,
  overLevelMastered,
  setMastered,
  setOverLevelMastered,
  worldState,
  sellSafetyById,
  evaluateSourceAccess,
}: InventoryDetailPanelProps) {
  const rec = selectedDetailId ? FULL_CATALOG.recordsById[selectedDetailId] : undefined;
  const name = rec?.displayName ?? (selectedDetailId ? String(selectedDetailId) : "");
  const uniqueName = selectedDetailId ? String(selectedDetailId).replace(/^[^:]+:/, "") : "";
  const [lazyDetail, setLazyDetail] = useState<EntityDetail | null>(null);
  useEffect(() => {
    if (!uniqueName) return;
    let cancelled = false;
    void loadEntityDetail(uniqueName).then((detail) => {
      if (!cancelled) setLazyDetail(detail);
    });
    return () => {
      cancelled = true;
    };
  }, [uniqueName]);
  if (!selectedDetailId || !rec) return null;
  const baseAllE = getAllEntry(uniqueName, name);
  const allE: AllItemEntry | null = baseAllE
    ? (lazyDetail && lazyDetail.uniqueName === uniqueName ? { ...baseAllE, ...(lazyDetail as Partial<AllItemEntry>) } : baseAllE)
    : ((lazyDetail && lazyDetail.uniqueName === uniqueName ? lazyDetail : null) as AllItemEntry | null);
  const canonicalRecipes = PRODUCTION_CRAFTING_RECIPES[String(selectedDetailId)] ?? [];
  const primaryCanonicalRecipe = canonicalRecipes.length > 0
    ? [...canonicalRecipes].sort((a, b) => (a.outputQuantity ?? Number.MAX_SAFE_INTEGER) - (b.outputQuantity ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id))[0]!
    : null;
  const sellSafety = sellSafetyById.get(String(selectedDetailId));
  const weaponRecipeUses = sellSafety?.weaponRecipeUses ?? [];
  const matchedSellProtections = sellSafety?.protectionKeys ?? [];
  const activeGoalNeeds = sellSafety?.activeGoalNeeds ?? [];

  const componentModels = primaryCanonicalRecipe
    ? [
        ...primaryCanonicalRecipe.blueprints.map((bp) => ({ itemId: bp.itemId, count: bp.count })),
        ...primaryCanonicalRecipe.ingredients.map((ing) => ({ itemId: ing.itemId, count: ing.count })),
      ].map((part, i) => {
        const catalogId = part.itemId as CatalogId;
        const partRec = FULL_CATALOG.recordsById[catalogId] ?? null;
        const uniquePath = part.itemId.replace(/^items:/, "");
        return {
          key: `${part.itemId}:${i}`,
          catalogId: partRec ? catalogId : null,
          component: {
            uniqueName: uniquePath,
            name: partRec?.displayName ?? uniquePath.split("/").pop() ?? part.itemId,
            itemCount: part.count,
          },
          ownedCount: safeInt(counts[part.itemId] ?? 0, 0),
        };
      })
    : [];
  const activeComponent = componentModels.find((component) => component.key === selectedComponentKey) ?? componentModels[0] ?? null;
  const sourceAccess = evaluateSourceAccess(selectedDetailId);
  const avail = sourceAccess.state;
  const blockingReasons = sourceAccess.missing.map(describeAcquisitionPrerequisite);
  const ownedCount = safeInt(counts[String(selectedDetailId)] ?? 0, 0);
  const isOwned = ownedCount > 0;
  const recordPath = resolveRecordPath(rec);
  const isOverLevel = isOverLevelWeaponPath(recordPath);
  const isMastered = checkMastered(mastered, overLevelMastered, String(selectedDetailId), recordPath);
  const accessMeta = CATALOG_ACCESS_STATE_META[avail];
  const availColor = accessMeta.textTone;
  const availLabel = accessMeta.label;
  const accessExplanation = sourceAccess.reason ?? accessMeta.defaultExplanation;
  const cat = allE?.category ?? "";
  const isWeapon = ["Primary", "Secondary", "Melee", "Arch-Gun", "Arch-Melee"].includes(cat);
  const isFrame = cat === "Warframes" || cat === "Archwing";
  const isCompanion = cat === "Sentinels" || cat === "Pets";
  const dmgTypes = allE?.damage ? Object.entries(allE.damage).filter(([k, v]) => v > 0 && !["total", "shieldDrain", "healthDrain", "energyDrain", "cinematic", "true", "void", "tau"].includes(k)).sort(([, a], [, b]) => b - a) : [];

  return (
    <div className="flex h-full flex-col overflow-y-auto px-4 py-4 space-y-4">
      <WorkspaceHero
        eyebrow={allE?.category ?? allE?.type ?? "Inventory Dossier"}
        title={name}
        titleId="inventory-detail-title"
        description=""
        actions={
          <>
            <WorkspaceAction onClick={() => window.open(wikiUrl(name), "_blank", "noopener,noreferrer")}>Wiki</WorkspaceAction>
            <WorkspaceAction className="hidden lg:inline-flex" onClick={() => onClose()}>Close</WorkspaceAction>
          </>
        }
        stats={
          <>
            {(allE?.masteryReq ?? 0) > 0 ? <WorkspaceStat label="Mastery" value={`MR ${allE!.masteryReq}`} hint="Required rank" /> : null}
            {allE?.type ? <WorkspaceStat label="Type" value={allE.type} hint={allE?.category ?? "Catalog entry"} /> : null}
            <WorkspaceStat label="Owned" value={isOwned ? `×${ownedCount}` : "No"} hint={isMastered ? "Mastered in profile" : "Not mastered yet"} />
            <WorkspaceStat label="Access" value={availLabel} hint="Source requirements" />
          </>
        }
        className="shrink-0"
      />

      {allE?.description ? (
        <div className="px-1 text-sm leading-6 text-[color:var(--wf-text)]">
          {renderDesc(allE.description, allE.required !== undefined ? { COUNT: allE.required } : undefined)}
          {allE?.passiveDescription ? (
            <div className="mt-2 text-xs italic text-[color:var(--wf-text-dim)]">
              Passive: {renderDesc(allE.passiveDescription)}
            </div>
          ) : null}
        </div>
      ) : null}

      <CatalogHeroArt catalogId={String(selectedDetailId)} name={name} />

      <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-4 py-4 space-y-3">
        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Status + Controls</div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]">
            <button
              type="button"
              className="flex h-10 w-10 items-center justify-center text-base text-[color:var(--wf-text-muted)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-35"
              onClick={() => setCount(String(selectedDetailId), Math.max(0, ownedCount - 1))}
              disabled={ownedCount <= 0}
              aria-label={`Decrease owned ${name}`}
            >
              −
            </button>
            <div className="min-w-[3rem] px-3 text-center text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
              {ownedCount}
            </div>
            <button
              type="button"
              className="flex h-10 w-10 items-center justify-center text-base text-[color:var(--wf-text-muted)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
              onClick={() => setCount(String(selectedDetailId), ownedCount + 1)}
              aria-label={`Increase owned ${name}`}
            >
              +
            </button>
          </div>
          {(setMastered || setOverLevelMastered) ? (
            <button
              type="button"
              onClick={() => {
                if (recordPath === "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness") {
                  setOverLevelMastered?.(String(selectedDetailId), !isMastered);
                } else {
                  setMastered?.(String(selectedDetailId), !isMastered);
                }
              }}
              className={[
                "min-h-10 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors",
                isMastered
                  ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                  : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
              ].join(" ")}
            >
              {isMastered ? "✓ Mastered" : "Mark Mastered"}
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isOverLevel && (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded border border-violet-700/50 bg-violet-950/30 text-violet-300 font-semibold"
              title="Max Rank 40 (5 Forma)"
            >
              R40
            </span>
          )}
          {allE?.isPrime && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-amber-600/50 bg-amber-950/30 text-amber-300 font-semibold">
              PRIME
            </span>
          )}
          {allE && getPrimeAvailabilityStatus(`items:${allE.uniqueName}`, worldState) === "prime_resurgence" && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-violet-700/50 bg-violet-950/30 text-violet-300 font-semibold">
              PRIME RESURGENCE
            </span>
          )}
          {allE && getPrimeAvailabilityStatus(`items:${allE.uniqueName}`, worldState) === "vaulted" && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-rose-700/50 bg-rose-950/30 text-rose-300 font-semibold">
              VAULTED
            </span>
          )}
          {allE && resolveVerifiedTradability(allE.uniqueName, allE.tradable === true) && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]">
              Tradable
            </span>
          )}
          {isOwned && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]">
              Owned
            </span>
          )}
          {isMastered && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]">
              Mastered
            </span>
          )}
          {weaponRecipeUses.length > 0 && (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded border border-amber-700 bg-amber-950/30 text-amber-300"
              title={`Used in weapon recipes: ${weaponRecipeUses.map((use) => `${use.outputName} ${use.minCount === use.maxCount ? `×${use.maxCount}` : `×${use.minCount}–${use.maxCount}`}`).join(", ")}`}
            >
              Weapon Ingredient
            </span>
          )}
          {activeGoalNeeds.length > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded border border-cyan-700 bg-cyan-950/30 text-cyan-200">
              Active Goal Need
            </span>
          )}
          <span className={["text-xs font-semibold", availColor].join(" ")}>
            {availLabel}
          </span>
        </div>
      </div>

      <div className="space-y-4">

                <div className="space-y-5">
                  {/* Mastery / release / type */}
	                  <WorkspaceSection
	                    title="Overview"
	                    bodyClassName="grid grid-cols-2 gap-3"
	                  >
                    {(allE?.masteryReq ?? 0) > 0 && (
                      <StatBox
                        label="Mastery Required"
                        value={`MR ${allE!.masteryReq}`}
                      />
                    )}
                    {allE?.type && <StatBox label="Type" value={allE.type} />}
                    {allE?.releaseDate && (
                      <StatBox label="Released" value={formatReleaseDate(allE.releaseDate) ?? allE.releaseDate} />
                    )}
                    {allE?.introduced?.name && (
                      <StatBox
                        label="Introduced"
                        value={allE.introduced.name}
                      />
                    )}
                    {allE?.vaultDate && (
                      <StatBox
                        label="Vaulted"
                        value={allE.vaultDate}
                        color="text-rose-300"
                      />
                    )}
                    {isWeapon && allE?.slot !== undefined && (
                      <StatBox
                        label="Slot"
                        value={
                          allE.slot === 0
                            ? "Primary"
                            : allE.slot === 1
                              ? "Secondary"
                              : allE.slot === 2
                                ? "Melee"
                                : String(allE.slot)
                        }
                      />
                    )}
	                  </WorkspaceSection>

                  {/* Warframe stats */}
                  {(isFrame || isCompanion) && (
                    <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                      <Label>Base Stats</Label>
                      <div className="grid grid-cols-3 gap-2">
                        {allE?.health && (
                          <StatBox label="Health" value={allE.health} />
                        )}
                        {allE?.shield && (
                          <StatBox label="Shield" value={allE.shield} />
                        )}
                        {allE?.armor && (
                          <StatBox label="Armor" value={allE.armor} />
                        )}
                        {allE?.power && (
                          <StatBox label="Energy" value={allE.power} />
                        )}
                        {allE?.sprintSpeed && (
                          <StatBox
                            label="Sprint"
                            value={allE.sprintSpeed.toFixed(2)}
                          />
                        )}
                        {allE?.stamina && (
                          <StatBox label="Stamina" value={allE.stamina} />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Abilities */}
                  {isFrame && allE?.abilities && allE.abilities.length > 0 && (
                    <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                      <Label>Abilities</Label>
                      <div className="space-y-1.5">
                        {allE.abilities.map((ab, i) => {
                          const abilityUniqueName =
                            "uniqueName" in ab && typeof ab.uniqueName === "string"
                              ? ab.uniqueName
                              : null;
                          return (
                            <div
                              key={abilityUniqueName ?? `${ab.name}:${i}`}
                              className="flex items-start gap-2.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2"
                            >
                              <CatalogThumb
                                catalogId={abilityUniqueName}
                                name={ab.name}
                                entityKind="ability"
                                size="sm"
                                className="mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 mb-0.5">
                                  <span className="text-[10px] text-[color:var(--wf-text-dim)] font-mono">
                                    {i + 1}
                                  </span>
                                  <span className="text-xs font-semibold text-[color:var(--wf-text)]">
                                    {ab.name}
                                  </span>
                                  <WikiLink name={ab.name} />
                                </div>
                                <p className="text-[11px] text-[color:var(--wf-text-muted)] leading-relaxed">
                                  {renderDesc(ab.description)}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Polarities */}
                  {(isFrame || isCompanion) &&
                    allE?.polarities &&
                    allE.polarities.length > 0 && (
                      <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                        <Label>Polarities</Label>
                        <div className="flex flex-wrap gap-1.5">
                          {allE.polarities.map((p, i) => (
                            <span
                              key={i}
                              className="text-xs rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text)]"
                            >
                              {POLARITY_LABELS[p] ?? p}
                            </span>
                          ))}
                          {allE.aura && (
                            <span className="text-xs rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text)]">
                              Aura: {POLARITY_LABELS[allE.aura] ?? allE.aura}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                  {/* Weapon stats */}
                  {isWeapon && (
                    <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                      <Label>Stats</Label>
                      <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
                        {allE?.totalDamage && (
                          <StatBox
                            label="Total Damage"
                            value={allE.totalDamage}
                            color="text-orange-300"
                          />
                        )}
                        {allE?.criticalChance !== undefined && (
                          <StatBox
                            label="Crit Chance"
                            value={fmtPct(allE.criticalChance)}
                            color="text-yellow-300"
                          />
                        )}
                        {allE?.criticalMultiplier !== undefined && (
                          <StatBox
                            label="Crit Multiplier"
                            value={fmtMult(allE.criticalMultiplier)}
                            color="text-yellow-300"
                          />
                        )}
                        {allE?.procChance !== undefined && (
                          <StatBox
                            label="Status Chance"
                            value={fmtPct(allE.procChance)}
                          />
                        )}
                        {allE?.fireRate !== undefined && (
                          <StatBox
                            label={
                              cat === "Melee" ? "Attack Speed" : "Fire Rate"
                            }
                            value={allE.fireRate.toFixed(2)}
                          />
                        )}
                        {allE?.magazineSize && (
                          <StatBox label="Magazine" value={allE.magazineSize} />
                        )}
                        {allE?.reloadTime !== undefined && (
                          <StatBox
                            label="Reload"
                            value={`${allE.reloadTime.toFixed(1)}s`}
                          />
                        )}
                        {allE?.accuracy && (
                          <StatBox
                            label="Accuracy"
                            value={allE.accuracy.toFixed(1)}
                          />
                        )}
                        {allE?.multishot && allE.multishot > 1 && (
                          <StatBox label="Multishot" value={allE.multishot} />
                        )}
                        {allE?.noise && (
                          <StatBox label="Noise" value={allE.noise} />
                        )}
                        {allE?.trigger && (
                          <StatBox label="Trigger" value={allE.trigger} />
                        )}
                        {/* Melee specific */}
                        {allE?.range && (
                          <StatBox
                            label="Range"
                            value={`${allE.range.toFixed(1)}m`}
                          />
                        )}
                        {allE?.followThrough !== undefined && (
                          <StatBox
                            label="Follow Through"
                            value={fmtPct(allE.followThrough)}
                          />
                        )}
                        {allE?.comboDuration && (
                          <StatBox
                            label="Combo Duration"
                            value={`${allE.comboDuration}s`}
                          />
                        )}
                        {allE?.heavyAttackDamage && (
                          <StatBox
                            label="Heavy Attack"
                            value={allE.heavyAttackDamage}
                          />
                        )}
                        {allE?.slamAttack && (
                          <StatBox
                            label="Slam Attack"
                            value={allE.slamAttack}
                          />
                        )}
                        {allE?.slideAttack && (
                          <StatBox
                            label="Slide Attack"
                            value={allE.slideAttack}
                          />
                        )}
                        {allE?.stancePolarity && (
                          <StatBox
                            label="Stance Polarity"
                            value={
                              POLARITY_LABELS[allE.stancePolarity] ??
                              allE.stancePolarity
                            }
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Damage breakdown */}
                  {dmgTypes.length > 0 && (
                    <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                      <Label>Damage Breakdown</Label>
                      <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
                        {dmgTypes.map(([type, val]) => (
                          <div
                            key={type}
                            className="flex items-center justify-between rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1"
                          >
                            <span className="text-[11px] text-[color:var(--wf-text-muted)] capitalize">
                              {type}
                            </span>
                            <span className="text-[11px] font-mono text-[color:var(--wf-text)]">
                              {val.toFixed(1)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Access explanation */}
                  {avail !== "available" && (
                    <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                      <Label color={availColor}>
                        {accessMeta.sectionTitle}
                      </Label>
                      <p className="mb-2 text-xs leading-relaxed text-[color:var(--wf-text)]">
                        {accessExplanation}
                      </p>
                      {blockingReasons.length > 0 && (
                      <ul className="space-y-1">
                        {blockingReasons.map((r, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-1 text-xs text-[color:var(--wf-text-muted)]"
                          >
                            <span className="mt-0.5 shrink-0">—</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                      )}
                    </div>
                  )}
                </div>

                {/* ── RIGHT COLUMN ── */}
                <div className="space-y-4">
                  {(matchedSellProtections.length > 0 || weaponRecipeUses.length > 0 || activeGoalNeeds.length > 0) && (
                    <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                      <Label>Crafting, Goals & Sell Safety</Label>
                      <div className="space-y-2">
                        {matchedSellProtections.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {matchedSellProtections.map((key) => (
                              <span
                                key={key}
                                className="rounded-full border border-amber-800/50 bg-amber-950/30 px-2.5 py-1 text-xs text-amber-200"
                                title={SAFE_TO_SELL_PROTECTION_META[key].description}
                              >
                                {SAFE_TO_SELL_PROTECTION_META[key].label}
                              </span>
                            ))}
                          </div>
                        )}
                        {weaponRecipeUses.length > 0 && (
                          <div className="rounded-xl border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-100/90 space-y-1.5">
                            <div className="font-medium">Weapon recipes use this item:</div>
                            <ul className="space-y-1">
                              {weaponRecipeUses.map((use) => {
                                const quantity = use.minCount === use.maxCount
                                  ? `×${use.maxCount}`
                                  : use.minCount === 0
                                    ? `up to ×${use.maxCount}, depending on recipe`
                                    : `×${use.minCount}–${use.maxCount}, depending on recipe`;
                                return (
                                  <li key={use.outputCatalogId} className="flex items-center gap-2">
                                    <CatalogThumb catalogId={use.outputCatalogId} name={use.outputName} size="xs" />
                                    <span>{use.outputName} ({quantity} per build)</span>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                        {activeGoalNeeds.length > 0 && (
                          <div className="rounded-xl border border-cyan-800/40 bg-cyan-950/20 px-3 py-2 text-xs text-cyan-100/90 space-y-1.5">
                            <div className="font-medium">Active goal allocation:</div>
                            <ul className="space-y-1">
                              {activeGoalNeeds.map((need) => {
                                const stock = [
                                  need.owned > 0 ? `${need.owned} owned/reserved` : null,
                                  need.pending > 0 ? `${need.pending} pending` : null,
                                  need.planned > 0 ? `${need.planned} planned` : null,
                                  need.remaining > 0 ? `${need.remaining} still missing` : null,
                                ].filter((value): value is string => Boolean(value)).join(", ") || "no outstanding quantity";
                                return (
                                  <li key={`${need.goalId}:${need.kind}`} className="flex items-center gap-2">
                                    <CatalogThumb name={need.goalName} size="xs" />
                                    <span>{need.goalName} ({need.kind}): {need.quantity} needed; {stock}</span>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-4 py-4">
                    <Label>Acquisition methods</Label>
                    <ItemAcquisitionMethods catalogId={selectedDetailId} defaultExpanded />
                  </div>

                  {/* Build info (canonical Foundry recipe source of truth) */}
                  {primaryCanonicalRecipe && (
                    <div className="rounded-[30px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-5 py-5">
                      <Label>Build Requirements</Label>
                      <div className="grid grid-cols-2 gap-2 tabular-nums">
                        {primaryCanonicalRecipe.buildCredits !== null && (
                          <StatBox
                            label="Credits"
                            value={primaryCanonicalRecipe.buildCredits.toLocaleString()}
                          />
                        )}
                        {primaryCanonicalRecipe.buildTimeSeconds !== null && (
                          <StatBox
                            label="Build Time"
                            value={formatFoundryDuration(primaryCanonicalRecipe.buildTimeSeconds) ?? fmtBuildTime(primaryCanonicalRecipe.buildTimeSeconds)}
                          />
                        )}
                        {primaryCanonicalRecipe.outputQuantity !== null && primaryCanonicalRecipe.outputQuantity > 1 && (
                          <StatBox
                            label="Batch Yield"
                            value={`${primaryCanonicalRecipe.outputQuantity.toLocaleString()}×`}
                          />
                        )}
                        {primaryCanonicalRecipe.blueprints[0] && (
                          <StatBox
                            label="Blueprint"
                            value={
                              primaryCanonicalRecipe.blueprints[0].consumption === "consumed"
                                ? "Consumed"
                                : primaryCanonicalRecipe.blueprints[0].consumption === "reusable"
                                  ? "Reusable"
                                  : "Check recipe"
                            }
                          />
                        )}
                      </div>
                    </div>
                  )}

                </div>
                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-4 py-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Components</div>
                  </div>
                  <div className="mt-4">
                      {componentModels.length > 0 ? (
                        <div className="space-y-4">
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {componentModels.map((model) => {
                              const comp = model.component;
                              const isActive = activeComponent?.key === model.key;
                              return (
                                <button
                                  key={model.key}
                                  type="button"
                                  onClick={() => setSelectedComponentKey(model.key)}
                                  className={[
                                    "text-left rounded-[22px] border px-4 py-4 transition-colors",
                                    isActive
                                      ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] shadow-[0_0_0_1px_var(--wf-selection-border)]"
                                      : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                  ].join(" ")}
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <CatalogThumb
                                        catalogId={model.catalogId ?? comp.uniqueName}
                                        name={comp.name}
                                        size="sm"
                                      />
                                      <div className="flex min-w-0 items-center gap-2">
                                        <span className="truncate text-lg font-semibold text-[color:var(--wf-text-strong)]">{comp.name}</span>
                                        {comp.itemCount && comp.itemCount > 1 ? (
                                          <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)]">
                                            ×{comp.itemCount}
                                          </span>
                                        ) : null}
                                        {comp.uniqueName && /\/Recipes\//.test(comp.uniqueName) ? (
                                          <a
                                            href={wikiUrl(name) + "#Acquisition"}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={`Find ${comp.name} on the ${name} wiki page`}
                                            onClick={(event) => event.stopPropagation()}
                                            className="shrink-0 text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] transition-colors"
                                          >
                                            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                              <polyline points="15 3 21 3 21 9" />
                                              <line x1="10" y1="14" x2="21" y2="3" />
                                            </svg>
                                          </a>
                                        ) : (
                                          <span onClick={(event) => event.stopPropagation()}>
                                            <WikiLink name={comp.name} />
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="mt-4 border-t border-[color:var(--wf-border-subtle)] pt-3">
                                    {model.catalogId ? (
                                      <div
                                        className="mb-3 flex items-center justify-between gap-3"
                                        onClick={(event) => event.stopPropagation()}
                                      >
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                          Owned
                                        </div>
                                        <div className="flex items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]">
                                          <button
                                            type="button"
                                            className="flex h-8 w-8 items-center justify-center text-base text-[color:var(--wf-text-muted)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-35"
                                            onClick={() => setCount(String(model.catalogId), Math.max(0, model.ownedCount - 1))}
                                            disabled={model.ownedCount <= 0}
                                            aria-label={`Decrease owned ${comp.name}`}
                                          >
                                            -
                                          </button>
                                          <div className="min-w-[3rem] px-3 text-center text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                            {model.ownedCount}
                                          </div>
                                          <button
                                            type="button"
                                            className="flex h-8 w-8 items-center justify-center text-base text-[color:var(--wf-text-muted)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                            onClick={() => setCount(String(model.catalogId), model.ownedCount + 1)}
                                            aria-label={`Increase owned ${comp.name}`}
                                          >
                                            +
                                          </button>
                                        </div>
                                      </div>
                                    ) : null}

                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {activeComponent ? (
                            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)]">
                              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <CatalogThumb
                                    catalogId={activeComponent.catalogId ?? activeComponent.component.uniqueName}
                                    name={activeComponent.component.name}
                                    size="sm"
                                  />
                                  <div className="text-base font-semibold text-[color:var(--wf-text-strong)]">{activeComponent.component.name}</div>
                                  {activeComponent.component.itemCount && activeComponent.component.itemCount > 1 ? (
                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)]">
                                      ×{activeComponent.component.itemCount}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                              <div className="px-4 py-4">
                                {activeComponent.catalogId ? (
                                  <ItemAcquisitionMethods catalogId={activeComponent.catalogId} defaultExpanded />
                                ) : (
                                  <a className="text-sm underline" href={wikiUrl(activeComponent.component.name) + "#Acquisition"}
                                    target="_blank" rel="noopener noreferrer">Check the Warframe Wiki</a>
                                )}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-dashed border-[color:var(--wf-border-subtle)] px-4 py-6 text-sm text-[color:var(--wf-text-dim)]">
                          No component data available.
                        </div>
                      )}
                  </div>
                </div>
      </div>
    </div>
  );
}
