import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { buildSearchDetailHash, type SearchDetailRef } from "../../domain/search/searchDetailHash";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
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

/** Render the planner's exact recipe inputs and blueprint consumption. */
export function AcquisitionCraftingMethods({ recipes }: { recipes: readonly RequirementRecipe[] }) {
    if (!recipes.length) return null;
    return <section className="space-y-2">
        <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Foundry crafting</h4>
        {recipes.map((recipe, index) => <article key={recipe.id} className="space-y-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]">
            {recipes.length > 1 && <div className="font-semibold">Recipe {index + 1}</div>}
            {recipe.outputQuantity !== null && recipe.outputQuantity !== 1 ? <div>Output {recipe.outputQuantity.toLocaleString()}</div> : null}
            {recipe.blueprints.map(part => <div key={part.itemId} className="flex flex-wrap items-center gap-1.5">
                <span>Blueprint</span>
                <RecipeItem id={part.itemId} count={part.count} />
                <span>· {part.consumption === "consumed" ? "Consumed"
                    : part.consumption === "reusable" ? "Reusable" : "Check recipe"}</span>
            </div>)}
            {recipe.ingredients.map(part => <div key={part.itemId} className="flex flex-wrap items-center gap-1.5">
                <span>Ingredient</span>
                <RecipeItem id={part.itemId} count={part.count} />
            </div>)}
            {recipe.buildCredits !== null ? (
                <div className="flex items-center justify-end gap-1.5">
                    <CatalogThumb catalogId="currency:credits" name="Credits" size="xs" />
                    <span>Credits {recipe.buildCredits.toLocaleString()}</span>
                </div>
            ) : null}
            {recipe.buildTimeSeconds !== null ? <div className="text-right">Build time {(recipe.buildTimeSeconds / 3600).toLocaleString(undefined, { maximumFractionDigits: 2 })} hours</div> : null}
            {(recipe.buildCredits === null || recipe.buildTimeSeconds === null) ? <InfoHint label="Recipe details">Some recipe costs or timing are not listed in the catalog.</InfoHint> : null}
        </article>)}
    </section>;
}
