import type { EntityDetail } from "../../domain/catalog/entityDetailsLoader";
import type { SearchDetailRef } from "../../domain/search/searchDetailHash";
import {
    ArcaneCrossRefSection,
    CompanionCrossRefSection,
    ModCrossRefSection,
    WarframeCrossRefSection,
    WeaponCrossRefSection,
} from "./ContextualCrossRefSections";

export default function DossierRelationships({ catalogId, kind, categories, detail, isWeapon, onNavigate }: {
    catalogId: string;
    kind: SearchDetailRef["kind"];
    categories: readonly string[];
    detail: EntityDetail | null;
    isWeapon: boolean;
    onNavigate: (ref: SearchDetailRef) => void;
}) {
    const props = { catalogId, onNavigate };
    if (kind === "mod") return <ModCrossRefSection {...props} />;
    if (kind === "arcane") return <ArcaneCrossRefSection {...props} />;
    if (isWeapon) return <WeaponCrossRefSection {...props} />;
    if (categories.includes("Warframes")) return <WarframeCrossRefSection {...props} detail={detail ?? undefined} />;
    return <CompanionCrossRefSection {...props} />;
}
