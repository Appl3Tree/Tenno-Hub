import { describe, expect, it, vi } from "vitest";
import {
    FOCUSABLE_SELECTOR,
    createAccessibleDialogStack,
    getFocusableElements,
    resolveDialogTabTarget,
    type DialogDocumentLike,
} from "../useAccessibleDialog";

interface MockElementOptions {
    tagName?: string;
    disabled?: boolean;
    tabIndex?: number;
    inert?: boolean;
    isConnected?: boolean;
    type?: string;
    name?: string;
    checked?: boolean;
    attributes?: Record<string, string>;
    style?: { display?: string; visibility?: string };
    parentNode?: unknown;
}

interface MockElement {
    tagName: string;
    disabled: boolean;
    inert: boolean;
    isConnected: boolean;
    type?: string;
    name?: string;
    checked?: boolean;
    style: { display?: string; visibility?: string };
    parentNode: unknown;
    tabIndex: number;
    focus: () => void;
    hasAttribute: (attr: string) => boolean;
    getAttribute: (attr: string) => string | null;
    setAttribute: (attr: string, value: string) => void;
    appendChild: (child: MockElement) => MockElement;
    contains: (target: unknown) => boolean;
    querySelectorAll: (selector: string) => MockElement[];
    children: MockElement[];
}

function createMockElement(options: MockElementOptions = {}): MockElement {
    const attrs = new Map<string, string>(Object.entries(options.attributes ?? {}));
    const children: MockElement[] = [];

    let currentTabIndex =
        options.tabIndex ??
        (attrs.has("tabindex") ? Number(attrs.get("tabindex")) : 0);

    const element: MockElement = {
        tagName: (options.tagName ?? "BUTTON").toUpperCase(),
        disabled: options.disabled ?? false,
        inert: options.inert ?? false,
        isConnected: options.isConnected ?? true,
        type: options.type,
        name: options.name,
        checked: options.checked,
        style: options.style ?? {},
        parentNode: options.parentNode ?? null,
        get tabIndex() {
            return currentTabIndex;
        },
        set tabIndex(next: number) {
            currentTabIndex = next;
        },
        focus: vi.fn(),
        hasAttribute: (attr: string) => attrs.has(attr.toLowerCase()),
        getAttribute: (attr: string) => attrs.get(attr.toLowerCase()) ?? null,
        setAttribute: (attr: string, value: string) => {
            const key = attr.toLowerCase();
            attrs.set(key, value);
            if (key === "tabindex") {
                currentTabIndex = Number(value);
            }
        },
        appendChild: (child: MockElement) => {
            child.parentNode = element;
            children.push(child);
            return child;
        },
        contains: (target: unknown): boolean => {
            if (target === element) return true;
            return children.some((child) => child.contains(target));
        },
        querySelectorAll: (selector: string) => {
            expect(selector).toBe(FOCUSABLE_SELECTOR);
            const results: MockElement[] = [];
            const visit = (nodes: MockElement[]) => {
                for (const node of nodes) {
                    const isHiddenInput = node.tagName === "INPUT" && node.type === "hidden";
                    const matchesControl =
                        (node.tagName === "BUTTON" && !node.disabled) ||
                        (node.tagName === "INPUT" && !node.disabled && !isHiddenInput) ||
                        (node.tagName === "SELECT" && !node.disabled) ||
                        (node.tagName === "TEXTAREA" && !node.disabled) ||
                        (node.tagName === "A" && node.hasAttribute("href")) ||
                        node.tagName === "SUMMARY" ||
                        (node.hasAttribute("tabindex") && node.getAttribute("tabindex") !== "-1");
                    if (matchesControl) {
                        results.push(node);
                    }
                    visit(node.children);
                }
            };
            visit(children);
            return results;
        },
        children,
    };

    return element;
}

function createMockDocument(initialOverflow = "") {
    let active: unknown = null;
    const listeners = new Set<(event: KeyboardEvent) => void>();

    const doc: DialogDocumentLike & {
        setActive: (next: unknown) => void;
        dispatchKey: (init: { key: string; shiftKey?: boolean; defaultPrevented?: boolean }) => {
            defaultPrevented: boolean;
            propagationStopped: boolean;
        };
        listenerCount: () => number;
    } = {
        get activeElement() {
            return active as Element | null;
        },
        body: {
            style: { overflow: initialOverflow },
        },
        addEventListener: (_type, listener) => {
            listeners.add(listener);
        },
        removeEventListener: (_type, listener) => {
            listeners.delete(listener);
        },
        setActive: (next) => {
            active = next;
        },
        dispatchKey: ({ key, shiftKey = false, defaultPrevented = false }) => {
            let prevented = defaultPrevented;
            let stopped = false;
            const event = {
                key,
                shiftKey,
                get defaultPrevented() {
                    return prevented;
                },
                preventDefault: () => {
                    prevented = true;
                },
                stopPropagation: () => {
                    stopped = true;
                },
            } as unknown as KeyboardEvent;

            for (const listener of [...listeners]) {
                listener(event);
            }
            return { defaultPrevented: prevented, propagationStopped: stopped };
        },
        listenerCount: () => listeners.size,
    };

    return doc;
}

describe("useAccessibleDialog helpers & stack invariants", () => {
    it("filters disabled, hidden, inert, aria-hidden, and unchecked sibling radio elements", () => {
        const dialog = createMockElement({ tagName: "DIV", attributes: { tabindex: "-1" } });

        const closeBtn = dialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        dialog.appendChild(createMockElement({ tagName: "BUTTON", disabled: true }));
        dialog.appendChild(createMockElement({ tagName: "INPUT", type: "hidden" }));

        const inertGroup = dialog.appendChild(createMockElement({ tagName: "SECTION", inert: true }));
        inertGroup.appendChild(createMockElement({ tagName: "BUTTON" }));

        const ariaHiddenGroup = dialog.appendChild(
            createMockElement({ tagName: "DIV", attributes: { "aria-hidden": "true" } }),
        );
        ariaHiddenGroup.appendChild(createMockElement({ tagName: "BUTTON" }));

        const displayNoneBtn = dialog.appendChild(
            createMockElement({ tagName: "BUTTON", style: { display: "none" } }),
        );
        expect(displayNoneBtn.style.display).toBe("none");

        dialog.appendChild(createMockElement({ tagName: "INPUT", type: "radio", name: "tier", checked: false }));
        const checkedRadio = dialog.appendChild(
            createMockElement({ tagName: "INPUT", type: "radio", name: "tier", checked: true }),
        );
        const saveLink = dialog.appendChild(
            createMockElement({ tagName: "A", attributes: { href: "#save" } }),
        );

        const focusable = getFocusableElements(dialog as unknown as ParentNode);
        expect(focusable).toEqual([closeBtn, checkedRadio, saveLink]);
    });

    it("cycles Tab and Shift+Tab at dialog boundaries and falls back to dialog container when empty", () => {
        const dialog = createMockElement({ tagName: "DIV" });
        const first = dialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        const middle = dialog.appendChild(createMockElement({ tagName: "INPUT" }));
        const last = dialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        const focusable = [first, middle, last] as unknown as HTMLElement[];
        const container = dialog as unknown as HTMLElement;

        expect(
            resolveDialogTabTarget({
                container,
                focusable,
                activeElement: last as unknown as Element,
                shiftKey: false,
            }),
        ).toEqual({ preventDefault: true, target: first });

        expect(
            resolveDialogTabTarget({
                container,
                focusable,
                activeElement: first as unknown as Element,
                shiftKey: true,
            }),
        ).toEqual({ preventDefault: true, target: last });

        expect(
            resolveDialogTabTarget({
                container,
                focusable,
                activeElement: middle as unknown as Element,
                shiftKey: false,
            }),
        ).toEqual({ preventDefault: false, target: null });

        expect(
            resolveDialogTabTarget({
                container,
                focusable: [],
                activeElement: null,
                shiftKey: false,
            }),
        ).toEqual({ preventDefault: true, target: container });
    });

    it("closes only the topmost stacked dialog on Escape and preserves body scroll lock until empty", () => {
        const doc = createMockDocument("clip");
        const stack = createAccessibleDialogStack(() => doc);

        const triggerA = createMockElement({ tagName: "BUTTON" });
        const dialogA = createMockElement({ tagName: "DIV" });
        const btnA = dialogA.appendChild(createMockElement({ tagName: "BUTTON" }));
        const onCloseA = vi.fn();

        doc.setActive(triggerA);
        const closeA = stack.open({
            id: "dialog-a",
            getDialogElement: () => dialogA as unknown as HTMLElement,
            onClose: onCloseA,
            getRestoreFocus: () => true,
        });

        expect(doc.body?.style.overflow).toBe("hidden");
        expect(btnA.focus).toHaveBeenCalledTimes(1);
        expect(stack.getStackIds()).toEqual(["dialog-a"]);

        const triggerB = createMockElement({ tagName: "BUTTON" });
        const dialogB = createMockElement({ tagName: "DIV" });
        const preferredInputB = dialogB.appendChild(createMockElement({ tagName: "INPUT" }));
        const onCloseB = vi.fn();

        doc.setActive(triggerB);
        const closeB = stack.open({
            id: "dialog-b",
            getDialogElement: () => dialogB as unknown as HTMLElement,
            getInitialFocusElement: () => preferredInputB as unknown as HTMLElement,
            onClose: onCloseB,
            getRestoreFocus: () => true,
        });

        expect(stack.getStackIds()).toEqual(["dialog-a", "dialog-b"]);
        expect(preferredInputB.focus).toHaveBeenCalledTimes(1);

        doc.dispatchKey({ key: "Escape", defaultPrevented: true });
        expect(onCloseA).not.toHaveBeenCalled();
        expect(onCloseB).not.toHaveBeenCalled();

        const escResultB = doc.dispatchKey({ key: "Escape" });
        expect(escResultB.defaultPrevented).toBe(true);
        expect(onCloseB).toHaveBeenCalledTimes(1);
        expect(onCloseA).not.toHaveBeenCalled();

        closeB();
        expect(doc.body?.style.overflow).toBe("hidden");
        expect(triggerB.focus).toHaveBeenCalledTimes(1);
        expect(stack.getStackIds()).toEqual(["dialog-a"]);

        doc.dispatchKey({ key: "Escape" });
        expect(onCloseA).toHaveBeenCalledTimes(1);

        closeA();
        expect(doc.body?.style.overflow).toBe("clip");
        expect(triggerA.focus).toHaveBeenCalledTimes(1);
        expect(doc.listenerCount()).toBe(0);
    });

    it("skips restoring focus when previous element detached or restoreFocus is false", () => {
        const doc = createMockDocument("");
        const stack = createAccessibleDialogStack(() => doc);

        const detachedTrigger = createMockElement({ tagName: "BUTTON", isConnected: false });
        const emptyDialog = createMockElement({ tagName: "DIV" });

        doc.setActive(detachedTrigger);
        const cleanupDetached = stack.open({
            id: "empty-dialog",
            getDialogElement: () => emptyDialog as unknown as HTMLElement,
            onClose: () => {},
            getRestoreFocus: () => true,
        });

        expect(emptyDialog.getAttribute("tabindex")).toBe("-1");
        expect(emptyDialog.focus).toHaveBeenCalledTimes(1);

        cleanupDetached();
        expect(detachedTrigger.focus).not.toHaveBeenCalled();

        const connectedTrigger = createMockElement({ tagName: "BUTTON", isConnected: true });
        doc.setActive(connectedTrigger);
        const cleanupNoRestore = stack.open({
            id: "no-restore-dialog",
            getDialogElement: () => emptyDialog as unknown as HTMLElement,
            onClose: () => {},
            getRestoreFocus: () => false,
        });

        cleanupNoRestore();
        expect(connectedTrigger.focus).not.toHaveBeenCalled();
    });

    it("traps Tab/Shift+Tab strictly inside the topmost stacked dialog and stops Escape propagation", () => {
        const doc = createMockDocument("");
        const stack = createAccessibleDialogStack(() => doc);

        // Lower dialog (e.g., SyndicateDetailsModal or StarChartModal)
        const pageTrigger = createMockElement({ tagName: "BUTTON" });
        const lowerDialog = createMockElement({ tagName: "DIV" });
        const lowerSearch = lowerDialog.appendChild(createMockElement({ tagName: "INPUT" }));
        const lowerItemLink = lowerDialog.appendChild(
            createMockElement({ tagName: "A", attributes: { href: "#search-detail" } }),
        );
        const onCloseLower = vi.fn();

        doc.setActive(pageTrigger);
        const closeLower = stack.open({
            id: "syndicate-modal",
            getDialogElement: () => lowerDialog as unknown as HTMLElement,
            getInitialFocusElement: () => lowerSearch as unknown as HTMLElement,
            onClose: onCloseLower,
            getRestoreFocus: () => true,
        });
        expect(lowerSearch.focus).toHaveBeenCalledTimes(1);

        // User activates link inside lower dialog -> upper dialog (#search-detail or IntrinsicsPanel) opens
        doc.setActive(lowerItemLink);
        const upperDialog = createMockElement({ tagName: "SECTION" });
        const upperExpandBtn = upperDialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        const upperCloseBtn = upperDialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        const onCloseUpper = vi.fn();

        const closeUpper = stack.open({
            id: "search-detail-panel",
            getDialogElement: () => upperDialog as unknown as HTMLElement,
            getInitialFocusElement: () => upperCloseBtn as unknown as HTMLElement,
            onClose: onCloseUpper,
            getRestoreFocus: () => true,
        });
        expect(upperCloseBtn.focus).toHaveBeenCalledTimes(1);

        // Tab from last element in upper dialog wraps to first element in upper dialog (never lower dialog)
        doc.setActive(upperCloseBtn);
        const tabForward = doc.dispatchKey({ key: "Tab", shiftKey: false });
        expect(tabForward).toEqual({ defaultPrevented: true, propagationStopped: true });
        expect(upperExpandBtn.focus).toHaveBeenCalledTimes(1);

        // Shift+Tab from first element in upper dialog wraps to last element in upper dialog
        doc.setActive(upperExpandBtn);
        const tabBackward = doc.dispatchKey({ key: "Tab", shiftKey: true });
        expect(tabBackward).toEqual({ defaultPrevented: true, propagationStopped: true });
        expect(upperCloseBtn.focus).toHaveBeenCalledTimes(2);

        // Even if focus wandered into lower dialog, Tab pulls it back into upper dialog
        doc.setActive(lowerSearch);
        doc.dispatchKey({ key: "Tab", shiftKey: false });
        expect(upperExpandBtn.focus).toHaveBeenCalledTimes(2);

        // Escape closes ONLY upper dialog and stops propagation; focus returns to lowerItemLink
        const escUpper = doc.dispatchKey({ key: "Escape" });
        expect(escUpper).toEqual({ defaultPrevented: true, propagationStopped: true });
        expect(onCloseUpper).toHaveBeenCalledTimes(1);
        expect(onCloseLower).not.toHaveBeenCalled();

        closeUpper();
        expect(lowerItemLink.focus).toHaveBeenCalledTimes(1);
        expect(doc.body?.style.overflow).toBe("hidden");

        closeLower();
        expect(pageTrigger.focus).toHaveBeenCalledTimes(1);
        expect(doc.body?.style.overflow).toBe("");
    });

    it("supports explicit getReturnFocusElement and falls back into remaining stacked dialog if trigger detaches", () => {
        const doc = createMockDocument("");
        const stack = createAccessibleDialogStack(() => doc);

        const resetAllBtn = createMockElement({ tagName: "BUTTON" });
        const confirmDialog = createMockElement({ tagName: "DIV" });
        const cancelBtn = confirmDialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        confirmDialog.appendChild(createMockElement({ tagName: "BUTTON" }));

        // Simulate synthetic click where activeElement was not yet on resetAllBtn
        doc.setActive(null);
        const closeConfirm = stack.open({
            id: "reset-confirm-modal",
            getDialogElement: () => confirmDialog as unknown as HTMLElement,
            getInitialFocusElement: () => cancelBtn as unknown as HTMLElement,
            getReturnFocusElement: () => resetAllBtn as unknown as HTMLElement,
            onClose: () => {},
            getRestoreFocus: () => true,
        });
        expect(cancelBtn.focus).toHaveBeenCalledTimes(1);
        closeConfirm();
        expect(resetAllBtn.focus).toHaveBeenCalledTimes(1);

        // Detached trigger inside lower stacked dialog falls back into lower dialog instead of escaping
        const lowerDialog = createMockElement({ tagName: "DIV" });
        const lowerPrimaryBtn = lowerDialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        const closeLower = stack.open({
            id: "lower",
            getDialogElement: () => lowerDialog as unknown as HTMLElement,
            onClose: () => {},
            getRestoreFocus: () => true,
        });

        const detachedInnerBtn = createMockElement({ tagName: "BUTTON", isConnected: false });
        doc.setActive(detachedInnerBtn);
        const upperDialog = createMockElement({ tagName: "DIV" });
        const closeUpper = stack.open({
            id: "upper",
            getDialogElement: () => upperDialog as unknown as HTMLElement,
            onClose: () => {},
            getRestoreFocus: () => true,
        });

        doc.setActive(null);
        closeUpper();
        expect(detachedInnerBtn.focus).not.toHaveBeenCalled();
        expect(lowerPrimaryBtn.focus).toHaveBeenCalledTimes(2);
        closeLower();
    });

    it("excludes non-summary controls inside closed details so Tab wraps at the last visible summary", () => {
        const dialog = createMockElement({ tagName: "DIV" });
        const closeBtn = dialog.appendChild(createMockElement({ tagName: "BUTTON" }));
        const closedDetails = dialog.appendChild(createMockElement({ tagName: "DETAILS" }));
        (closedDetails as unknown as { open: boolean }).open = false;
        const summary = closedDetails.appendChild(createMockElement({ tagName: "SUMMARY" }));
        const hiddenBody = closedDetails.appendChild(createMockElement({ tagName: "DIV" }));
        const hiddenLink = hiddenBody.appendChild(createMockElement({ tagName: "A", attributes: { href: "https://wiki.warframe.com/w/Harrow" } }));

        const closedFocusable = getFocusableElements(dialog as unknown as HTMLElement);
        expect(closedFocusable).toEqual([closeBtn, summary]);
        expect(closedFocusable).not.toContain(hiddenLink);

        const wrap = resolveDialogTabTarget({
            container: dialog as unknown as HTMLElement,
            focusable: closedFocusable,
            activeElement: summary as unknown as Element,
            shiftKey: false,
        });
        expect(wrap).toEqual({ preventDefault: true, target: closeBtn });

        (closedDetails as unknown as { open: boolean }).open = true;
        const openFocusable = getFocusableElements(dialog as unknown as HTMLElement);
        expect(openFocusable).toEqual([closeBtn, summary, hiddenLink]);

        // Programmatically focus trailing anchor targets so WebKit does not skip <a> and escape the dialog.
        expect(resolveDialogTabTarget({
            container: dialog as unknown as HTMLElement,
            focusable: openFocusable,
            activeElement: summary as unknown as Element,
            shiftKey: false,
        })).toEqual({ preventDefault: true, target: hiddenLink });
    });
});
