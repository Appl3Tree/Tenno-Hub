import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        include: ["src/**/*.test.ts", "scripts/**/*.test.ts", "cloudflare/**/*.test.ts"],
        tags: [
            {
                name: "exhaustive",
                description: "Multi-minute exhaustive Build Planner optimizer and full-pool oracle tests",
            },
        ],
    }
});
