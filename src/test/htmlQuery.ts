import { Window, type Element as HappyElement, type Node as HappyNode } from "happy-dom";

export type HtmlNode = HappyNode;

function isElement(node: HappyNode | null | undefined): node is HappyElement {
    return Boolean(node && node.nodeType === 1);
}

/**
 * Minimal read-only DOM query wrapper over happy-dom for static SSR test markup.
 * Scripts, external resources, and timers are disabled on the isolated Window.
 */
export class HtmlSelection {
    readonly nodes: HappyNode[];

    constructor(nodes: Iterable<HappyNode>) {
        const seen = new Set<HappyNode>();
        const unique: HappyNode[] = [];
        for (const node of nodes) {
            if (!seen.has(node)) {
                seen.add(node);
                unique.push(node);
            }
        }
        this.nodes = unique;
    }

    get length(): number {
        return this.nodes.length;
    }

    [Symbol.iterator](): Iterator<HappyNode> {
        return this.nodes[Symbol.iterator]();
    }

    toArray(): HappyNode[] {
        return [...this.nodes];
    }

    get(): HappyNode[];
    get(index: number): HappyNode | undefined;
    get(index?: number): HappyNode[] | HappyNode | undefined {
        if (index === undefined) return [...this.nodes];
        return index < 0 ? this.nodes[this.nodes.length + index] : this.nodes[index];
    }

    first(): HtmlSelection {
        return new HtmlSelection(this.nodes.length ? [this.nodes[0]!] : []);
    }

    last(): HtmlSelection {
        return new HtmlSelection(this.nodes.length ? [this.nodes[this.nodes.length - 1]!] : []);
    }

    eq(index: number): HtmlSelection {
        const item = this.get(index);
        return new HtmlSelection(item ? [item] : []);
    }

    find(selector: string): HtmlSelection {
        const found: HappyElement[] = [];
        for (const node of this.nodes) {
            if (isElement(node)) {
                for (const match of node.querySelectorAll(selector)) {
                    found.push(match);
                }
            }
        }
        return new HtmlSelection(found);
    }

    children(selector?: string): HtmlSelection {
        const kids: HappyElement[] = [];
        for (const node of this.nodes) {
            if (!isElement(node)) continue;
            for (const child of Array.from(node.children)) {
                if (!selector || child.matches(selector)) kids.push(child);
            }
        }
        return new HtmlSelection(kids);
    }

    contents(): HtmlSelection {
        const list: HappyNode[] = [];
        for (const node of this.nodes) {
            for (const child of Array.from(node.childNodes)) list.push(child);
        }
        return new HtmlSelection(list);
    }

    parent(selector?: string): HtmlSelection {
        const parents: HappyElement[] = [];
        for (const node of this.nodes) {
            const p = node.parentElement;
            if (p && (!selector || p.matches(selector))) parents.push(p);
        }
        return new HtmlSelection(parents);
    }

    closest(selector: string): HtmlSelection {
        const matched: HappyElement[] = [];
        for (const node of this.nodes) {
            const start = isElement(node) ? node : node.parentElement;
            const hit = start?.closest(selector);
            if (hit) matched.push(hit);
        }
        return new HtmlSelection(matched);
    }

    next(selector?: string): HtmlSelection {
        const siblings: HappyElement[] = [];
        for (const node of this.nodes) {
            const sibling = isElement(node) ? node.nextElementSibling : null;
            if (sibling && (!selector || sibling.matches(selector))) siblings.push(sibling);
        }
        return new HtmlSelection(siblings);
    }

    filter(predicate: string | ((index: number, node: HappyNode) => boolean)): HtmlSelection {
        if (typeof predicate === "string") {
            return new HtmlSelection(this.nodes.filter((n) => isElement(n) && n.matches(predicate)));
        }
        return new HtmlSelection(this.nodes.filter((n, i) => predicate(i, n)));
    }

    map<T>(fn: (index: number, node: HappyNode) => T): { get: () => T[] } {
        const values = this.nodes.map((n, i) => fn(i, n));
        return { get: () => values };
    }

    each(fn: (index: number, node: HappyNode) => void): this {
        this.nodes.forEach((n, i) => fn(i, n));
        return this;
    }

    text(): string {
        return this.nodes.map((n) => n.textContent ?? "").join("");
    }

    attr(name: string): string | undefined {
        const first = this.nodes[0];
        if (!isElement(first)) return undefined;
        const val = first.getAttribute(name);
        return val === null ? undefined : val;
    }
}

export interface HtmlQuery {
    (selector: string | HappyNode | HtmlSelection): HtmlSelection;
    root: () => HtmlSelection;
}

export function loadHtml(html: string, _options?: unknown, _isDocument?: boolean): HtmlQuery {
    const win = new Window({
        settings: {
            disableJavaScriptEvaluation: true,
            disableJavaScriptFileLoading: true,
            disableCSSFileLoading: true,
            disableIframePageLoading: true,
            disableComputedStyleRendering: true,
        },
    });
    const doc = win.document;
    const container = doc.createElement("div");
    container.innerHTML = html;

    const query = ((input: string | HappyNode | HtmlSelection): HtmlSelection => {
        if (input instanceof HtmlSelection) return input;
        if (typeof input !== "string") return new HtmlSelection(input ? [input] : []);
        return new HtmlSelection(container.querySelectorAll(input));
    }) as HtmlQuery;

    query.root = () => new HtmlSelection([container]);
    return query;
}
