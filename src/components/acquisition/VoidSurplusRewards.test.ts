import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { VoidSurplusRewards } from "./VoidSurplusRewards";

it("shows the full reward table and separates the escalating Signa", () => {
    const html = renderToStaticMarkup(createElement(VoidSurplusRewards));
    expect(html).toContain("24-hour Resource Drop Chance Booster");
    expect(html).toContain("15,000");
    expect(html).toContain("0.5%");
    expect(html).toContain("4 percentage points");
    expect(html).toContain("50,000 Credits");
});
