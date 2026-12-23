import { registerHooks } from "node:module";
import React from "react";

globalThis.React = React;

registerHooks({
    load(url, context, nextLoad) {
        if (/\.(?:svg|png|webp|jpg|jpeg|gif|css|woff2?)(?:\?.*)?$/i.test(url)) {
            return {
                format: "module",
                shortCircuit: true,
                source: `export default ${JSON.stringify(url)};\n`,
            };
        }
        return nextLoad(url, context);
    },
});
