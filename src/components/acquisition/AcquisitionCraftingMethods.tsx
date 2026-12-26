import { buildSearchDetailHash, type SearchDetailRef } from "../../domain/search/searchDetailHash";
import { openSearchDetailFromWorkspace } from "../../domain/search/searchDetailNavigation";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { formatFoundryDuration, hasUnconfirmedFoundryCredits, orderFoundryRecipeBatches } from "../../domain/items/foundryRecipePolicy";
import { InfoHint } from "../../ui/components/InfoHint";
import { DossierDeferredThumb } from "../dossier/DossierDeferredThumb";
import { getAcquisitionItemDetailRef, getAcquisitionItemDisplayName } from "../dossier/dossierPrebuiltProjection";

type Navigate = (ref: SearchDetailRef) => void;

function RecipeItem({ id, count, onNavigate }: { id: string; count: number; onNavigate: Navigate }) {
    const name = getAcquisitionItemDisplayName(id) ?? id.split("/").at(-1) ?? id;
    const ref = getAcquisitionItemDetailRef(id);
    return (
        <span className="inline-flex items-center gap-1.5 align-middle">
            <DossierDeferredThumb catalogId={id} entityKind={ref?.kind} name={name} size="xs" />
            {ref ? (
                <a className="underline text-[color:var(--wf-text-strong)]" href={buildSearchDetailHash(ref)} onClick={event => {
                    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigate(ref);
                }}>
                    {count.toLocaleString()} × {name}
                </a>
            ) : (
                <span>{count.toLocaleString()} × {name}</span>
            )}
        </span>
    );
}

/** Render the planner's exact recipe inputs and blueprint consumption. */
export function AcquisitionCraftingMethods({ recipes, onNavigate = openSearchDetailFromWorkspace }: { recipes: readonly RequirementRecipe[]; onNavigate?: Navigate }) {
    if (!recipes.length) return null;
    return <section className="space-y-2">
        <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Foundry crafting</h4>
        {orderFoundryRecipeBatches(recipes).map((recipe, index) => {
            const duration = formatFoundryDuration(recipe.buildTimeSeconds);
            const batch = recipe.outputQuantity == null ? null : `${recipe.outputQuantity.toLocaleString()}×`;
            return <article key={recipe.id} className="space-y-1.5 border-t border-[color:var(--wf-border-subtle)] py-2 text-xs text-[color:var(--wf-text-muted)]">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 tabular-nums">
                    <div className="flex items-baseline gap-2">
                        {recipes.length > 1 && <span className="font-semibold text-[color:var(--wf-text-strong)]">{batch ? `${batch} Batch` : `Recipe ${index + 1}`}</span>}
                        {batch && (recipes.length > 1 || recipe.outputQuantity !== 1) && <span>Yield {batch}</span>}
                    </div>
                    <div className="ml-auto flex items-center gap-2 text-right">
                        {recipe.buildCredits !== null && <span>{recipe.buildCredits.toLocaleString()} Credits</span>}
                        {duration && <span>{duration}</span>}
                    </div>
                </div>
                {recipe.blueprints.map(part => <div key={part.itemId} className="flex flex-wrap items-center gap-1.5">
                    <span>Blueprint</span>
                    <RecipeItem id={part.itemId} count={part.count} onNavigate={onNavigate} />
                    <span>{part.consumption === "consumed" ? "Consumed" : part.consumption === "reusable" ? "Reusable" : "Check recipe"}</span>
                </div>)}
                {recipe.ingredients.map(part => <div key={part.itemId} className="flex flex-wrap items-center gap-1.5">
                    <span>Ingredient</span>
                    <RecipeItem id={part.itemId} count={part.count} onNavigate={onNavigate} />
                </div>)}
                {hasUnconfirmedFoundryCredits(recipe) && <InfoHint label="Unconfirmed build credits">
                    0 Credits is from Public Export Plus; the Warframe Wiki lists 5,000 Credits and DE&apos;s official recipe manifest omits this quest blueprint.
                </InfoHint>}
                {(recipe.buildCredits === null || recipe.buildTimeSeconds === null) && <InfoHint label="Recipe details">Some recipe costs or timing are not listed in the catalog.</InfoHint>}
            </article>;
        })}
    </section>;
}
