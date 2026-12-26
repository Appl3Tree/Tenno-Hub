import { lazy, Suspense } from "react";
import type { CatalogThumbProps } from "../media/CatalogThumb";

const CatalogThumb = lazy(() => import("../media/CatalogThumb").then(mod => ({ default: mod.CatalogThumb })));

export function DossierDeferredThumb(props: Pick<CatalogThumbProps, "catalogId" | "entityKind" | "name" | "eager"> & { size: "md" | "xs" }) {
    const placeholder = <span aria-hidden="true" className={`${props.size === "md" ? "size-9 rounded-lg" : "size-6 rounded-md"} inline-block shrink-0 border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]`} />;
    // Static verification needs the exact text and links, not a manifest or image request.
    if (typeof window === "undefined") return placeholder;
    return <Suspense fallback={placeholder}><CatalogThumb {...props} /></Suspense>;
}
