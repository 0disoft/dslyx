import { createSample } from "../../playground/sample.mjs";
import css from "../../playground/sample.css";
import { registerSurfaces } from "dslyx/host";

window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const Sample = createSample(React);
    function Panel() {
      const [example, set] = React.useState("peak");
      return h(
        "div",
        null,
        h("style", null, css),
        h(
          "button",
          { onClick: () => set(example === "peak" ? "breeder" : "peak") },
          example === "peak" ? "Breeder" : "Peak Guard",
        ),
        h(Sample, { example, source: "host", theme: "light", locale: "ko", scenario: "normal" }),
      );
    }
    return {
      name: PLUGIN_ID,
      inject: ["slots"],
      apply(ctx) {
        registerSurfaces(ctx, { id: PLUGIN_ID, label: "dslyx comparison", settings: Panel });
      },
    };
  },
});
