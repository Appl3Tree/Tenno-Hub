import { describe, expect, it } from "vitest";
import { getEntityImageUrl } from "../entityImage";

describe("getEntityImageUrl", () => {
    it("accepts valid HTTPS wikiaThumbnail URLs", () => {
        expect(
            getEntityImageUrl({
                wikiaThumbnail: "  https://wiki.warframe.com/images/Acceltra.png?d00f4  ",
                imageName: "acceltra.png",
            }),
        ).toBe("https://wiki.warframe.com/images/Acceltra.png?d00f4");
    });

    it("rejects non-HTTPS, credentialed, or invalid wikiaThumbnail URLs and falls back to imageName", () => {
        expect(
            getEntityImageUrl({
                wikiaThumbnail: "javascript:alert(1)",
                imageName: "acceltra.png",
            }),
        ).toBe("https://cdn.warframestat.us/img/acceltra.png");

        expect(
            getEntityImageUrl({
                wikiaThumbnail: "http://wiki.warframe.com/images/Acceltra.png",
                imageName: "acceltra.png",
            }),
        ).toBe("https://cdn.warframestat.us/img/acceltra.png");

        expect(
            getEntityImageUrl({
                wikiaThumbnail: "https://user:pass@wiki.warframe.com/images/Acceltra.png",
                imageName: "acceltra.png",
            }),
        ).toBe("https://cdn.warframestat.us/img/acceltra.png");
    });

    it("rejects path traversal or origin-escaping imageName values", () => {
        expect(getEntityImageUrl({ imageName: "../secret.png" })).toBeNull();
        expect(getEntityImageUrl({ imageName: "//evil.example/a.png" })).toBeNull();
        expect(getEntityImageUrl({ imageName: "https://evil.example/a.png" })).toBeNull();
        expect(getEntityImageUrl(null)).toBeNull();
    });
});
