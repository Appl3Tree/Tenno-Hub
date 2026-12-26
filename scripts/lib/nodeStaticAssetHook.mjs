import { register } from "node:module";
import React from "react";

globalThis.React = React;

const HOOK_SOURCE = `
export async function load(url, context, nextLoad) {
    if (/\\.(?:svg|png|webp|jpg|jpeg|gif|css|woff2?)(?:\\?.*)?$/i.test(url)) {
        return {
            format: "module",
            shortCircuit: true,
            source: \`export default \${JSON.stringify(url)};\\n\`,
        };
    }
    return nextLoad(url, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(HOOK_SOURCE, "utf8").toString("base64")}`);
