import { describe, expect, it } from "vitest";
import { calendarEventCompletionKey } from "../calendarCompletionKey";

describe("calendarEventCompletionKey", () => {
    it("scopes 1999 calendar completions by season and yearIteration so rotations never collide", () => {
        const winterY1 = calendarEventCompletionKey({ season: "Winter", yearIteration: 1 }, 12, 0);
        const springY1 = calendarEventCompletionKey({ season: "Spring", yearIteration: 1 }, 12, 0);
        const winterY2 = calendarEventCompletionKey({ season: "Winter", yearIteration: 2 }, 12, 0);

        expect(winterY1).toBe("calendar:Winter:1:12:0");
        expect(springY1).toBe("calendar:Spring:1:12:0");
        expect(winterY2).toBe("calendar:Winter:2:12:0");
        expect(new Set([winterY1, springY1, winterY2]).size).toBe(3);
    });

    it("normalizes missing season/yearIteration deterministically", () => {
        expect(calendarEventCompletionKey({}, 0, 1)).toBe("calendar:unknown:0:0:1");
        expect(calendarEventCompletionKey(null, 5, 2)).toBe("calendar:unknown:0:5:2");
    });
});
