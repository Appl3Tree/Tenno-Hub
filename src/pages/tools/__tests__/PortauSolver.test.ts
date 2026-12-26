import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as PortauSolverModule from "../../../domain/logic/portauSolver";

const analyzePortauMovesSpy = vi.hoisted(() => vi.fn());

vi.mock("../../../domain/logic/portauSolver", async (importOriginal) => {
    const actual = await importOriginal<typeof PortauSolverModule>();
    analyzePortauMovesSpy.mockImplementation((input, simulations) => actual.analyzePortauMoves(input, simulations));
    return {
        ...actual,
        analyzePortauMoves: (...args: Parameters<typeof actual.analyzePortauMoves>) => analyzePortauMovesSpy(...args),
    };
});

import PortauSolver from "../PortauSolver";

type EventListenerFn = (event: FakeEvent) => void;

class FakeEvent {
    type: string;
    bubbles: boolean;
    cancelable: boolean;
    defaultPrevented = false;
    propagationStopped = false;
    target: FakeNode | null = null;
    currentTarget: FakeNode | null = null;

    constructor(type: string, init?: { bubbles?: boolean; cancelable?: boolean }) {
        this.type = type;
        this.bubbles = init?.bubbles ?? true;
        this.cancelable = init?.cancelable ?? true;
    }

    preventDefault() {
        this.defaultPrevented = true;
    }

    stopPropagation() {
        this.propagationStopped = true;
    }

    stopImmediatePropagation() {
        this.propagationStopped = true;
    }
}

class FakeNode {
    nodeType: number;
    nodeName: string;
    parentNode: FakeNode | null = null;
    childNodes: FakeNode[] = [];
    ownerDocument: FakeDocument | null = null;
    private listeners = new Map<string, Set<EventListenerFn>>();
    private _nodeValue: string | null = null;

    constructor(nodeType: number, nodeName: string, ownerDocument: FakeDocument | null) {
        this.nodeType = nodeType;
        this.nodeName = nodeName;
        this.ownerDocument = ownerDocument;
    }

    get firstChild(): FakeNode | null {
        return this.childNodes[0] ?? null;
    }

    get lastChild(): FakeNode | null {
        return this.childNodes[this.childNodes.length - 1] ?? null;
    }

    get nextSibling(): FakeNode | null {
        if (!this.parentNode) return null;
        const idx = this.parentNode.childNodes.indexOf(this);
        return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
    }

    get previousSibling(): FakeNode | null {
        if (!this.parentNode) return null;
        const idx = this.parentNode.childNodes.indexOf(this);
        return idx > 0 ? (this.parentNode.childNodes[idx - 1] ?? null) : null;
    }

    get nodeValue(): string | null {
        return this._nodeValue;
    }

    set nodeValue(value: string | null) {
        this._nodeValue = value;
    }

    get textContent(): string {
        if (this.nodeType === 3 || this.nodeType === 8) return this._nodeValue ?? "";
        return this.childNodes.map((child) => child.textContent).join("");
    }

    set textContent(value: string) {
        if (this.nodeType === 3 || this.nodeType === 8) {
            this._nodeValue = value;
            return;
        }
        for (const child of this.childNodes) child.parentNode = null;
        this.childNodes = [];
        if (value !== "" && this.ownerDocument) {
            this.appendChild(this.ownerDocument.createTextNode(value));
        }
    }

    appendChild<T extends FakeNode>(child: T): T {
        if (child.nodeType === 11) {
            for (const nested of [...child.childNodes]) {
                this.appendChild(nested);
            }
            return child;
        }
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
    }

    insertBefore<T extends FakeNode>(child: T, reference: FakeNode | null): T {
        if (!reference) return this.appendChild(child);
        if (child.nodeType === 11) {
            for (const nested of [...child.childNodes]) {
                this.insertBefore(nested, reference);
            }
            return child;
        }
        if (child.parentNode) child.parentNode.removeChild(child);
        const idx = this.childNodes.indexOf(reference);
        if (idx < 0) return this.appendChild(child);
        child.parentNode = this;
        this.childNodes.splice(idx, 0, child);
        return child;
    }

    removeChild<T extends FakeNode>(child: T): T {
        const idx = this.childNodes.indexOf(child);
        if (idx >= 0) {
            this.childNodes.splice(idx, 1);
            child.parentNode = null;
        }
        return child;
    }

    contains(other: FakeNode | null): boolean {
        let cur = other;
        while (cur) {
            if (cur === this) return true;
            cur = cur.parentNode;
        }
        return false;
    }

    addEventListener(type: string, listener: EventListenerFn) {
        let set = this.listeners.get(type);
        if (!set) {
            set = new Set();
            this.listeners.set(type, set);
        }
        set.add(listener);
    }

    removeEventListener(type: string, listener: EventListenerFn) {
        this.listeners.get(type)?.delete(listener);
    }

    private invokeListeners(event: FakeEvent): void {
        event.currentTarget = this;
        const set = this.listeners.get(event.type);
        if (!set) return;
        for (const listener of [...set]) {
            listener(event);
            if (event.propagationStopped) break;
        }
    }

    dispatchEvent(event: FakeEvent): boolean {
        event.target = this;
        this.invokeListeners(event);
        if (!event.bubbles || event.propagationStopped) {
            return !event.defaultPrevented;
        }
        let parent = this.parentNode;
        while (parent) {
            parent.invokeListeners(event);
            if (event.propagationStopped) break;
            parent = parent.parentNode;
        }
        return !event.defaultPrevented;
    }
}

class FakeElement extends FakeNode {
    tagName: string;
    namespaceURI: string;
    attributes = new Map<string, string>();
    style: Record<string, unknown> & {
        setProperty: (name: string, value: string) => void;
        removeProperty: (name: string) => void;
    };
    value = "";
    defaultValue = "";
    checked = false;
    defaultChecked = false;
    disabled = false;
    selected = false;
    multiple = false;
    type = "";

    constructor(tagName: string, ownerDocument: FakeDocument, namespaceURI = "http://www.w3.org/1999/xhtml") {
        super(1, tagName.toUpperCase(), ownerDocument);
        this.tagName = tagName.toUpperCase();
        this.namespaceURI = namespaceURI;
        const styleObj: Record<string, unknown> = {};
        this.style = Object.assign(styleObj, {
            setProperty(name: string, value: string) {
                styleObj[name] = value;
            },
            removeProperty(name: string) {
                delete styleObj[name];
            },
        });
    }

    get id(): string {
        return this.attributes.get("id") ?? "";
    }

    set id(val: string) {
        this.attributes.set("id", val);
    }

    get className(): string {
        return this.attributes.get("class") ?? "";
    }

    set className(val: string) {
        this.attributes.set("class", val);
    }

    get options(): FakeElement[] {
        return this.queryAll((el) => el.tagName === "OPTION");
    }

    setAttribute(name: string, value: string) {
        this.attributes.set(name, String(value));
        if (name === "disabled") this.disabled = true;
    }

    setAttributeNS(_ns: string | null, name: string, value: string) {
        this.setAttribute(name, value);
    }

    getAttribute(name: string): string | null {
        return this.attributes.get(name) ?? null;
    }

    removeAttribute(name: string) {
        this.attributes.delete(name);
        if (name === "disabled") this.disabled = false;
    }

    hasAttribute(name: string): boolean {
        return this.attributes.has(name);
    }

    click() {
        if (this.disabled) return;
        this.dispatchEvent(new FakeEvent("click", { bubbles: true, cancelable: true }));
    }

    queryAll(predicate: (el: FakeElement) => boolean, acc: FakeElement[] = []): FakeElement[] {
        for (const child of this.childNodes) {
            if (child instanceof FakeElement) {
                if (predicate(child)) acc.push(child);
                child.queryAll(predicate, acc);
            }
        }
        return acc;
    }
}

class FakeDocument extends FakeNode {
    documentElement: FakeElement;
    head: FakeElement;
    body: FakeElement;
    activeElement: FakeElement | null = null;
    defaultView: unknown;

    constructor(defaultView: unknown) {
        super(9, "#document", null);
        this.ownerDocument = this;
        this.defaultView = defaultView;
        this.documentElement = new FakeElement("html", this);
        this.head = new FakeElement("head", this);
        this.body = new FakeElement("body", this);
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
        this.appendChild(this.documentElement);
    }

    createElement(tagName: string): FakeElement {
        return new FakeElement(tagName, this);
    }

    createElementNS(ns: string, tagName: string): FakeElement {
        return new FakeElement(tagName, this, ns);
    }

    createTextNode(text: string): FakeNode {
        const node = new FakeNode(3, "#text", this);
        node.nodeValue = String(text);
        return node;
    }

    createComment(text: string): FakeNode {
        const node = new FakeNode(8, "#comment", this);
        node.nodeValue = String(text);
        return node;
    }

    createDocumentFragment(): FakeNode {
        return new FakeNode(11, "#document-fragment", this);
    }
}

interface FakeDomHandle {
    document: FakeDocument;
    flushAnimationFrames: () => void;
    cleanup: () => void;
}

function installFakeDom(): FakeDomHandle {
    const rafQueue = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;

    const fakeWindow: Record<string, unknown> = {
        setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
        clearTimeout: (...args: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...args),
        requestAnimationFrame: (callback: FrameRequestCallback) => {
            const id = nextRafId++;
            rafQueue.set(id, callback);
            return id;
        },
        cancelAnimationFrame: (id: number) => {
            rafQueue.delete(id);
        },
        addEventListener: () => {},
        removeEventListener: () => {},
        Event: FakeEvent,
        Element: FakeElement,
        HTMLElement: FakeElement,
        HTMLIFrameElement: class FakeIFrameElement extends FakeElement {},
        SVGElement: FakeElement,
        Node: FakeNode,
    };

    const fakeDocument = new FakeDocument(fakeWindow);
    fakeWindow.document = fakeDocument;
    fakeWindow.window = fakeWindow;

    const prev = {
        window: (globalThis as Record<string, unknown>).window,
        document: (globalThis as Record<string, unknown>).document,
        HTMLElement: (globalThis as Record<string, unknown>).HTMLElement,
        Node: (globalThis as Record<string, unknown>).Node,
        Event: (globalThis as Record<string, unknown>).Event,
        IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
    };

    Object.assign(globalThis, {
        window: fakeWindow,
        document: fakeDocument,
        HTMLElement: FakeElement,
        Node: FakeNode,
        Event: FakeEvent,
        IS_REACT_ACT_ENVIRONMENT: true,
    });

    return {
        document: fakeDocument,
        flushAnimationFrames: () => {
            const callbacks = [...rafQueue.values()];
            rafQueue.clear();
            for (const cb of callbacks) cb(16);
        },
        cleanup: () => {
            rafQueue.clear();
            for (const [key, value] of Object.entries(prev)) {
                if (value === undefined) {
                    delete (globalThis as Record<string, unknown>)[key];
                } else {
                    (globalThis as Record<string, unknown>)[key] = value;
                }
            }
        },
    };
}

describe("PortauSolver auto-analysis and manual run guards (PERF-001)", () => {
    let dom: FakeDomHandle;
    let root: Root | null = null;
    let container: FakeElement;

    beforeEach(() => {
        vi.useFakeTimers();
        analyzePortauMovesSpy.mockClear();
        dom = installFakeDom();
        container = dom.document.createElement("div");
        dom.document.body.appendChild(container);
    });

    afterEach(async () => {
        if (root) {
            await act(async () => {
                root?.unmount();
            });
            root = null;
        }
        dom.cleanup();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it("runs analyzePortauMoves exactly once with 0 lingering timers on a valid playable player turn", async () => {
        // Deterministic Math.random < 0.5 ensures Random Practice starts on the player's turn ("you").
        vi.spyOn(Math, "random").mockReturnValue(0.1);

        root = createRoot(container as unknown as Element);
        await act(async () => {
            root!.render(createElement(PortauSolver));
        });

        const randomButton = container
            .queryAll((el) => el.tagName === "BUTTON")
            .find((el) => el.textContent.trim() === "Random");
        expect(randomButton).toBeDefined();

        await act(async () => {
            randomButton!.click();
        });

        // Commit the 0ms startTimer (setIsAnalyzing(true)) render while the 100ms solver timer is still pending.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10);
        });
        expect(analyzePortauMovesSpy).toHaveBeenCalledTimes(0);

        await act(async () => {
            await vi.advanceTimersByTimeAsync(140);
        });

        expect(analyzePortauMovesSpy).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);

        const recommendationTitle = container
            .queryAll((el) => el.id === "portau-recommendation-title")[0];
        expect(recommendationTitle).toBeDefined();
        expect(recommendationTitle!.textContent.trim().length).toBeGreaterThan(0);
        expect(container.textContent).toContain("Recommended move");
    });

    it("discards a stale manual handleAnalyze run if the position resets before requestAnimationFrame resolves", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0.1);

        root = createRoot(container as unknown as Element);
        await act(async () => {
            root!.render(createElement(PortauSolver));
        });

        await act(async () => {
            container.queryAll((el) => el.tagName === "BUTTON").find((el) => el.textContent.trim() === "Random")!.click();
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10);
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(140);
        });
        expect(analyzePortauMovesSpy).toHaveBeenCalledTimes(1);

        // Trigger manual re-analysis (suspends on requestAnimationFrame), then Reset before RAF resolves.
        await act(async () => {
            container.queryAll((el) => el.tagName === "BUTTON").find((el) => el.textContent.trim() === "Refresh move")!.click();
        });
        await act(async () => {
            container.queryAll((el) => el.tagName === "BUTTON").find((el) => el.textContent.trim() === "Reset")!.click();
        });
        await act(async () => {
            dom.flushAnimationFrames();
            await vi.advanceTimersByTimeAsync(150);
        });

        expect(analyzePortauMovesSpy).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
        expect(container.queryAll((el) => el.id === "portau-recommendation-title")).toHaveLength(0);
    });
});
