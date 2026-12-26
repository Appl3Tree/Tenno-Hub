import { describe, expect, it, vi } from "vitest";
import { assertFileSizeWithinImportLimit, assertTextWithinImportLimit, readResponseTextWithLimit } from "../importBounds";

describe("import byte limits", () => {
    it("allows the exact file limit and counts multibyte pasted text by UTF-8 bytes", () => {
        assertFileSizeWithinImportLimit({ name: "synthetic.json", size: 4 }, 4);
        expect(() => assertFileSizeWithinImportLimit({ name: "synthetic.json", size: 5 }, 4)).toThrow("4 byte limit");
        assertTextWithinImportLimit("⚡x", "Profile", 4);
        expect(() => assertTextWithinImportLimit("⚡xx", "Profile", 4)).toThrow("4 byte limit");
    });

    it("decodes multibyte characters split across chunks at the limit", async () => {
        const bytes = new TextEncoder().encode("⚡x");
        const body = new ReadableStream({ start(controller) {
            controller.enqueue(bytes.subarray(0, 1));
            controller.enqueue(bytes.subarray(1));
            controller.close();
        } });
        await expect(readResponseTextWithLimit(new Response(body), "Profile", 4)).resolves.toBe("⚡x");
    });

    it("cancels a stream that exceeds the limit despite a smaller declared length", async () => {
        const cancel = vi.fn();
        const body = new ReadableStream({ start(controller) {
            controller.enqueue(new Uint8Array(4));
            controller.enqueue(new Uint8Array(1));
        }, cancel });
        const response = new Response(body, { headers: { "content-length": "3" } });
        await expect(readResponseTextWithLimit(response, "Profile", 4)).rejects.toThrow("4 byte limit");
        expect(cancel).toHaveBeenCalledOnce();
    });

    it("rejects an oversized Content-Length without reading the body", async () => {
        const body = new ReadableStream({ start(controller) { controller.error(new Error("body was read")); } });
        const response = new Response(body, { headers: { "content-length": "5" } });
        await expect(readResponseTextWithLimit(response, "Profile", 4)).rejects.toThrow("4 byte limit");
    });
});
