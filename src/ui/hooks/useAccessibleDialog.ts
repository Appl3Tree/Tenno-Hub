import { useEffect, useId, useRef } from "react";
import type React from "react";

export interface AccessibleDialogOptions {
    isOpen: boolean;
    onClose: () => void;
    dialogRef: React.RefObject<HTMLElement | null>;
    initialFocusRef?: React.RefObject<HTMLElement | null>;
    returnFocusRef?: React.RefObject<HTMLElement | null>;
    restoreFocus?: boolean;
}

export const FOCUSABLE_SELECTOR = [
    "a[href]",
    "area[href]",
    "button:not([disabled])",
    'input:not([disabled]):not([type="hidden"])',
    "select:not([disabled])",
    "textarea:not([disabled])",
    "summary",
    '[tabindex]:not([tabindex="-1"])',
    '[contenteditable="true"]',
].join(", ");

export interface DialogDocumentLike {
    activeElement: Element | null;
    body: {
        style: { overflow: string };
        contains?: (node: Node | null) => boolean;
    } | null;
    addEventListener: (type: "keydown", listener: (event: KeyboardEvent) => void) => void;
    removeEventListener: (type: "keydown", listener: (event: KeyboardEvent) => void) => void;
}

export interface DialogStackOpenOptions {
    id: string;
    getDialogElement: () => HTMLElement | null;
    getInitialFocusElement?: () => HTMLElement | null;
    getReturnFocusElement?: () => HTMLElement | null;
    onClose: () => void;
    getRestoreFocus: () => boolean;
}

export interface DialogTabTrapResult {
    preventDefault: boolean;
    target: HTMLElement | null;
}

function isFocusableElementNode(node: unknown): node is HTMLElement {
    return Boolean(node && typeof node === "object" && "focus" in node && typeof node.focus === "function");
}

function isRadioInput(element: HTMLElement): element is HTMLInputElement {
    return element.tagName?.toUpperCase() === "INPUT" && "type" in element && element.type === "radio";
}

function isStyleHidden(element: object): boolean {
    if ("style" in element && element.style && typeof element.style === "object") {
        const styleObj = element.style;
        if ("display" in styleObj && styleObj.display === "none") {
            return true;
        }
        if ("visibility" in styleObj && styleObj.visibility === "hidden") {
            return true;
        }
    }
    if (
        typeof window !== "undefined" &&
        typeof window.getComputedStyle === "function" &&
        typeof Element !== "undefined" &&
        element instanceof Element
    ) {
        const computed = window.getComputedStyle(element);
        if (computed.display === "none" || computed.visibility === "hidden") {
            return true;
        }
    }
    return false;
}

function isHiddenOrInertWithin(element: HTMLElement, container: ParentNode): boolean {
    let previous: unknown = null;
    let current: unknown = element;
    while (current && typeof current === "object" && current !== container) {
        if (
            previous !== null &&
            typeof previous === "object" &&
            "tagName" in current &&
            typeof current.tagName === "string" &&
            current.tagName.toUpperCase() === "DETAILS" &&
            !("open" in current && current.open === true)
        ) {
            const isDirectSummary =
                "tagName" in previous &&
                typeof previous.tagName === "string" &&
                previous.tagName.toUpperCase() === "SUMMARY";
            if (!isDirectSummary) {
                return true;
            }
        }
        if (
            "hasAttribute" in current &&
            typeof current.hasAttribute === "function" &&
            (current.hasAttribute("hidden") || current.hasAttribute("inert"))
        ) {
            return true;
        }
        if ("inert" in current && current.inert === true) {
            return true;
        }
        if (
            "getAttribute" in current &&
            typeof current.getAttribute === "function" &&
            current.getAttribute("aria-hidden") === "true"
        ) {
            return true;
        }
        if (isStyleHidden(current)) {
            return true;
        }
        previous = current;
        current = "parentNode" in current ? current.parentNode : null;
    }
    return false;
}

export function getFocusableElements(container: ParentNode | null): HTMLElement[] {
    if (!container || typeof container.querySelectorAll !== "function") {
        return [];
    }
    const rawCandidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    const visibleCandidates = rawCandidates.filter((candidate) => {
        if ("disabled" in candidate && candidate.disabled === true) {
            return false;
        }
        if (typeof candidate.getAttribute === "function" && candidate.getAttribute("tabindex") === "-1") {
            return false;
        }
        if (typeof candidate.tabIndex === "number" && candidate.tabIndex < 0) {
            return false;
        }
        if (isHiddenOrInertWithin(candidate, container)) {
            return false;
        }
        return true;
    });

    const checkedRadioGroups = new Set<string>();
    for (const candidate of visibleCandidates) {
        if (isRadioInput(candidate) && candidate.name && candidate.checked) {
            checkedRadioGroups.add(candidate.name);
        }
    }

    if (checkedRadioGroups.size === 0) {
        return visibleCandidates;
    }

    return visibleCandidates.filter((candidate) => {
        if (isRadioInput(candidate) && candidate.name && checkedRadioGroups.has(candidate.name)) {
            return Boolean(candidate.checked);
        }
        return true;
    });
}

export function resolveDialogTabTarget(params: {
    container: HTMLElement;
    focusable: readonly HTMLElement[];
    activeElement: Element | null;
    shiftKey: boolean;
}): DialogTabTrapResult {
    const { container, focusable, activeElement, shiftKey } = params;
    if (focusable.length === 0) {
        return { preventDefault: true, target: container };
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const isInside = Boolean(
        activeElement &&
            (activeElement === container ||
                (typeof container.contains === "function" && container.contains(activeElement))),
    );

    if (!isInside || activeElement === container) {
        return { preventDefault: true, target: shiftKey ? last : first };
    }

    const index = focusable.findIndex((item) => item === activeElement);
    if (index === -1) {
        return { preventDefault: true, target: shiftKey ? last : first };
    }
    if (shiftKey && index === 0) {
        return { preventDefault: true, target: last };
    }
    if (!shiftKey && index === focusable.length - 1) {
        return { preventDefault: true, target: first };
    }
    const next = focusable[shiftKey ? index - 1 : index + 1];
    const nextTag = next?.tagName?.toUpperCase();
    if (next && (nextTag === "A" || nextTag === "AREA")) {
        return { preventDefault: true, target: next };
    }
    return { preventDefault: false, target: null };
}

function isConnectedElement(element: HTMLElement, doc: DialogDocumentLike | null): boolean {
    if ("isConnected" in element && typeof element.isConnected === "boolean") {
        return element.isConnected;
    }
    if (doc?.body && typeof doc.body.contains === "function") {
        return doc.body.contains(element);
    }
    return true;
}

function ensureDialogFocusableFallback(dialogEl: HTMLElement): void {
    if (typeof dialogEl.hasAttribute === "function" && typeof dialogEl.setAttribute === "function") {
        if (!dialogEl.hasAttribute("tabindex")) {
            dialogEl.setAttribute("tabindex", "-1");
        }
    }
}

export function createAccessibleDialogStack(getDocument: () => DialogDocumentLike | null) {
    const entries: DialogStackOpenOptions[] = [];
    let savedBodyOverflow: string | null = null;
    let listeningDoc: DialogDocumentLike | null = null;

    function handleKeyDown(event: KeyboardEvent) {
        const top = entries[entries.length - 1];
        if (!top || event.defaultPrevented) {
            return;
        }

        if (event.key === "Escape") {
            event.preventDefault();
            if (typeof event.stopPropagation === "function") {
                event.stopPropagation();
            }
            top.onClose();
            return;
        }

        if (event.key === "Tab") {
            const dialogEl = top.getDialogElement();
            if (!dialogEl) {
                return;
            }
            const doc = listeningDoc ?? getDocument();
            const focusable = getFocusableElements(dialogEl);
            const result = resolveDialogTabTarget({
                container: dialogEl,
                focusable,
                activeElement: doc?.activeElement ?? null,
                shiftKey: Boolean(event.shiftKey),
            });
            if (result.preventDefault) {
                event.preventDefault();
                if (typeof event.stopPropagation === "function") {
                    event.stopPropagation();
                }
                if (result.target === dialogEl) {
                    ensureDialogFocusableFallback(dialogEl);
                }
                result.target?.focus();
            }
        }
    }

    function open(entry: DialogStackOpenOptions): () => void {
        const doc = getDocument();
        if (!doc) {
            return () => {};
        }

        const previouslyFocused = isFocusableElementNode(doc.activeElement) ? doc.activeElement : null;

        const existingIndex = entries.findIndex((item) => item.id === entry.id);
        if (existingIndex !== -1) {
            entries.splice(existingIndex, 1);
        }

        const wasEmpty = entries.length === 0;
        entries.push(entry);

        if (wasEmpty) {
            if (doc.body?.style) {
                savedBodyOverflow = doc.body.style.overflow;
                doc.body.style.overflow = "hidden";
            }
            listeningDoc = doc;
            doc.addEventListener("keydown", handleKeyDown);
        }

        const dialogEl = entry.getDialogElement();
        if (dialogEl) {
            ensureDialogFocusableFallback(dialogEl);
        }
        const preferredInitial = entry.getInitialFocusElement?.() ?? null;
        if (preferredInitial && isFocusableElementNode(preferredInitial)) {
            preferredInitial.focus();
        } else if (dialogEl) {
            const activeInside =
                doc.activeElement &&
                doc.activeElement !== dialogEl &&
                typeof dialogEl.contains === "function" &&
                dialogEl.contains(doc.activeElement);
            if (!activeInside) {
                const focusable = getFocusableElements(dialogEl);
                const firstTarget = focusable[0] ?? dialogEl;
                firstTarget.focus();
            }
        }

        let closed = false;
        return () => {
            if (closed) {
                return;
            }
            closed = true;

            const idx = entries.indexOf(entry);
            if (idx !== -1) {
                entries.splice(idx, 1);
            }

            if (entries.length === 0) {
                const targetDoc = listeningDoc ?? doc;
                targetDoc.removeEventListener("keydown", handleKeyDown);
                listeningDoc = null;
                if (targetDoc.body?.style && savedBodyOverflow !== null) {
                    targetDoc.body.style.overflow = savedBodyOverflow;
                }
                savedBodyOverflow = null;
            }

            if (entry.getRestoreFocus()) {
                const returnTarget = entry.getReturnFocusElement?.() ?? previouslyFocused;
                if (returnTarget && isFocusableElementNode(returnTarget) && isConnectedElement(returnTarget, doc)) {
                    returnTarget.focus();
                } else if (entries.length > 0) {
                    const nextTop = entries[entries.length - 1];
                    const nextDialogEl = nextTop?.getDialogElement() ?? null;
                    if (nextDialogEl) {
                        const activeInside =
                            doc.activeElement &&
                            (doc.activeElement === nextDialogEl ||
                                (typeof nextDialogEl.contains === "function" &&
                                    nextDialogEl.contains(doc.activeElement)));
                        if (!activeInside) {
                            const fallback =
                                nextTop.getInitialFocusElement?.() ??
                                getFocusableElements(nextDialogEl)[0] ??
                                nextDialogEl;
                            if (fallback === nextDialogEl) {
                                ensureDialogFocusableFallback(nextDialogEl);
                            }
                            if (isFocusableElementNode(fallback)) {
                                fallback.focus();
                            }
                        }
                    }
                }
            }
        };
    }

    return {
        open,
        size: () => entries.length,
        getStackIds: (): readonly string[] => entries.map((entry) => entry.id),
    };
}

function getGlobalDialogDocument(): DialogDocumentLike | null {
    if (typeof document === "undefined") {
        return null;
    }
    const browserDoc: DialogDocumentLike = document;
    return browserDoc;
}

const defaultDialogStack = createAccessibleDialogStack(getGlobalDialogDocument);

export function hasOpenAccessibleDialogs(): boolean {
    return defaultDialogStack.size() > 0;
}

export function getOpenAccessibleDialogIds(): readonly string[] {
    return defaultDialogStack.getStackIds();
}

export function useAccessibleDialog(options: AccessibleDialogOptions): void {
    const { isOpen, onClose, dialogRef, initialFocusRef, returnFocusRef, restoreFocus = true } = options;
    const dialogId = useId();
    const onCloseRef = useRef(onClose);
    const restoreFocusRef = useRef(restoreFocus);

    useEffect(() => {
        onCloseRef.current = onClose;
        restoreFocusRef.current = restoreFocus;
    }, [onClose, restoreFocus]);

    useEffect(() => {
        if (!isOpen) {
            return;
        }
        return defaultDialogStack.open({
            id: dialogId,
            getDialogElement: () => dialogRef.current,
            getInitialFocusElement: initialFocusRef ? () => initialFocusRef.current : undefined,
            getReturnFocusElement: returnFocusRef ? () => returnFocusRef.current : undefined,
            onClose: () => onCloseRef.current(),
            getRestoreFocus: () => restoreFocusRef.current,
        });
    }, [isOpen, dialogId, dialogRef, initialFocusRef, returnFocusRef]);
}
