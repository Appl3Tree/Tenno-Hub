// Opt-in local preview instrumentation. No item names, input values, or profile data are collected.
(() => {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:2147483647";
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>
        section{font:12px system-ui;background:#182236;color:white;border:1px solid #63718a;border-radius:8px;padding:8px;box-shadow:0 2px 10px #0005}
        button,select{font:inherit;margin:2px;padding:4px;color:#111;background:#fff;border:1px solid #777;border-radius:4px}
        output{display:block;max-width:260px;white-space:pre-wrap}
    </style><section><strong>Local benchmark</strong><br>
        <select aria-label="Scenario"><option value="search">Search</option><option value="details">Details</option>
        <option value="planner">Planner</option><option value="recompute">Recompute</option><option value="source">Source</option></select>
        <button id="arm">Arm</button><button id="finish">Finish</button><button id="load">Save load</button><br>Alt+B arms without changing focus.
        <output aria-live="polite">Ready</output></section>`;
    document.body.append(host);
    const output = shadow.querySelector("output");
    const scenario = shadow.querySelector("select");
    let armed = false, start = null, lastMutation = null, scheduled = false;
    const round = n => Math.round(n * 10) / 10;
    const memory = () => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 : null;
    const resources = since => performance.getEntriesByType("resource").filter(e => e.startTime >= since);
    const resourceSummary = entries => ({
        count: entries.length,
        transferBytes: entries.reduce((n, e) => n + (e.transferSize || 0), 0),
        durationMs: round(entries.reduce((n, e) => n + Math.max(0, e.duration), 0)),
    });
    const save = async sample => {
        const response = await fetch("/__acquisition-benchmark-result", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sample),
        });
        output.textContent = response.ok ? "Saved " + sample.scenario + "\n" + JSON.stringify(sample, null, 2) : "Save failed";
    };
    const visible = element => Boolean(element && element.getClientRects().length);
    const heading = text => [...document.querySelectorAll("h1,h2")].some(e => visible(e) && e.textContent?.trim() === text);
    const ready = () => {
        if (scenario.value === "search") return visible(document.querySelector('[role="listbox"][aria-label="Catalog search results"] [role="option"]'));
        if (scenario.value === "details") return heading("Pyrol") && Boolean(document.querySelector('[role="dialog"]'));
        if (scenario.value === "planner") return heading("Farming Planner");
        if (scenario.value === "recompute") return heading("Farming Planner")
            && [...document.querySelectorAll("main div")].some(e =>
                e.firstElementChild?.textContent?.trim() === "Active goals" && e.lastElementChild?.textContent?.trim() === "1")
            && [...document.querySelectorAll("main div")].some(e =>
                e.firstElementChild?.textContent?.trim() === "Items needed" && Number(e.lastElementChild?.textContent?.trim().replace(/,/g, "")) > 0);
        if (scenario.value === "source") {
            const buttons = [...document.querySelectorAll("button")];
            return buttons.some(e => visible(e) && e.textContent?.trim() === "Hide acquisition methods")
                && !document.body.textContent?.includes("Loading acquisition methods…");
        }
        return false;
    };
    new MutationObserver(() => {
        if (start === null) return;
        lastMutation = performance.now();
        if (!scheduled && ready()) {
            scheduled = true;
            requestAnimationFrame(() => requestAnimationFrame(() => {
                scheduled = false;
                if (start !== null && ready()) void finish("visible-target");
            }));
        }
    }).observe(document.getElementById("root") || document.body, { childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ["aria-expanded", "aria-selected", "aria-pressed", "aria-busy"] });
    document.addEventListener("keydown", event => {
        if (!event.altKey || event.code !== "KeyB") return;
        event.preventDefault(); event.stopImmediatePropagation();
        start = null; lastMutation = null; armed = true; output.textContent = "Waiting for next interaction";
    }, true);
    for (const type of ["click", "input", "keydown"]) document.addEventListener(type, event => {
        if (!armed || event.composedPath().includes(host)) return;
        if (scenario.value === "search" && type !== "input") return;
        if (scenario.value !== "search" && type === "keydown") return;
        start = performance.now(); lastMutation = null; armed = false;
        output.textContent = "Interaction started";
    }, true);
    shadow.querySelector("#arm").onclick = () => {
        start = null; lastMutation = null; armed = true; output.textContent = "Waiting for next interaction";
    };
    const finish = async (measurement = "manual") => {
        if (start === null) { output.textContent = "No interaction captured"; return; }
        const from = start;
        const sample = { scenario: scenario.value, measurement: typeof measurement === "string" ? measurement : "manual", elapsedMs: round(performance.now() - from), domSettleMs: lastMutation === null ? null : round(lastMutation - from),
            resources: resourceSummary(resources(from)), heapMiB: memory() };
        start = null; armed = false; await save(sample);
    };
    const finishButton = shadow.querySelector("#finish");
    finishButton.onpointerdown = () => void finish();
    finishButton.onclick = event => { if (event.detail === 0) void finish(); };
    shadow.querySelector("#load").onclick = async () => {
        const nav = performance.getEntriesByType("navigation")[0];
        const paint = performance.getEntriesByName("first-contentful-paint")[0];
        await save({ scenario: "load", navigationType: nav?.type ?? null, domContentLoadedMs: round(nav?.domContentLoadedEventEnd ?? 0),
            loadMs: round(nav?.loadEventEnd ?? 0), fcpMs: paint ? round(paint.startTime) : null,
            resources: resourceSummary(resources(0)), heapMiB: memory() });
    };
})();
