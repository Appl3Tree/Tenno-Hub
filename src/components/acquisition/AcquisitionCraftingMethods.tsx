import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { buildSearchDetailHash, type SearchDetailRef } from "../../domain/search/searchDetailHash";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { formatFoundryDuration } from "../../domain/items/foundryRecipePolicy";
import { InfoHint } from "../../ui/components/InfoHint";
import { CatalogThumb } from "../media/CatalogThumb";

function itemRef(id: string): SearchDetailRef | null {
    const record = FULL_CATALOG.recordsById[id as CatalogId];
    if (!record) return null;
    const kind = record.categories.includes("Arcanes") ? "arcane" : record.source === "mods" ? "mod" : "item";
    return { kind, id: record.path };
}

function RecipeItem({ id, count }: { id: string; count: number }) {
    const name = FULL_CATALOG.recordsById[id as CatalogId]?.displayName ?? id.split("/").at(-1) ?? id;
    const ref = itemRef(id);
    return (
        <span className="inline-flex items-center gap-1.5 align-middle">
            <CatalogThumb catalogId={id} entityKind={ref?.kind} name={name} size="xs" />
            {ref ? (
                <a className="underline text-[color:var(--wf-text-strong)]" href={buildSearchDetailHash(ref)}>
                    {count.toLocaleString()} × {name}
                </a>
            ) : (
                <span>{count.toLocaleString()} × {name}</span>
            )}
        </span>
    );
}

/** Render the planner's exact recipe inputs, batch yield, and blueprint consumption. */
export function AcquisitionCraftingMethods({ recipes }: { recipes: readonly RequirementRecipe[] }) {
    if (!recipes.length) return null;
    const sortedRecipes = [...recipes].sort((a, b) => {
        const qa = a.outputQuantity ?? Number.MAX_SAFE_INTEGER;
        const qb = b.outputQuantity ?? Number.MAX_SAFE_INTEGER;
        if (qa !== qb) return qa - qb;
        return a.id.localeCompare(b.id);
    });
    return <section className="space-y-2">
        <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Foundry crafting</h4>
        {sortedRecipes.map((recipe, index) => {
            const durationLabel = formatFoundryDuration(recipe.buildTimeSeconds);
            const batchLabel = recipe.outputQuantity != null ? `${recipe.outputQuantity.toLocaleString()}×` : null;
            return (
                <article
                    key={recipe.id}
                    className="space-y-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] pb-1.5">
                        <div className="flex items-center gap-2">
                            {sortedRecipes.length > 1 ? (
                                <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                    {batchLabel ? `${batchLabel} Batch` : `Recipe ${index + 1}`}
                                </span>
                            ) : batchLabel && recipe.outputQuantity !== 1 ? (
                                <span className="font-semibold text-[color:var(--wf-text-strong)]">Output {batchLabel}</span>
                            ) : (
                                <span className="font-semibold text-[color:var(--wf-text-strong)]">Blueprint &amp; Materials</span>
                            )}
                            {batchLabel && (sortedRecipes.length > 1 || recipe.outputQuantity !== 1) ? (
                                <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--wf-text-strong)]">
                                    Yield {batchLabel}
                                </span>
                            ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 tabular-nums">
                            {recipe.buildCredits !== null ? (
                                <span className="inline-flex items-center gap-1 font-medium text-[color:var(--wf-text-strong)]">
                                    <CatalogThumb catalogId="currency:credits" name="Credits" size="xs" />
                                    {recipe.buildCredits === 0 ? "0 Credits" : `${recipe.buildCredits.toLocaleString()} Credits`}
                                </span>
                            ) : null}
                            {durationLabel ? (
                                <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-strong)]">
                                    {durationLabel}
                                </span>
                            ) : null}
                        </div>
                    </div>
                    <div className="space-y-1 tabular-nums">
                        {recipe.blueprints.map(part => <div key={part.itemId} className="flex flex-wrap items-center gap-1.5">
                            <span className="w-16 shrink-0 text-[11px] text-[color:var(--wf-text-dim)]">Blueprint</span>
                            <RecipeItem id={part.itemId} count={part.count} />
                            <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-strong)]">
                                {part.consumption === "consumed" ? "Consumed"
                                    : part.consumption === "reusable" ? "Reusable" : "Check recipe"}
                            </span>
                        </div>)}
                        {recipe.ingredients.map(part => <div key={part.itemId} className="flex flex-wrap items-center gap-1.5">
                            <span className="w-16 shrink-0 text-[11px] text-[color:var(--wf-text-dim)]">Ingredient</span>
                            <RecipeItem id={part.itemId} count={part.count} />
                        </div>)}
                    </div>
                    {recipe.blueprints.some((bp) => bp.itemId === "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint") ? (
                        <InfoHint label="Unconfirmed build credits">
                            0 Credits is from Public Export Plus; the Warframe Wiki lists 5,000 Credits and DE&apos;s official recipe manifest omits this quest blueprint.
                        </InfoHint>
                    ) : null}
                    {(recipe.buildCredits === null || recipe.buildTimeSeconds === null) ? <InfoHint label="Recipe details">Some recipe costs or timing are not listed in the catalog.</InfoHint> : null}
                </article>
            );
        })}
    </section>;
}
