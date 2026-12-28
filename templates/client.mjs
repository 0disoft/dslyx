import { mount } from "./dslyx/FEATURE.mjs";
const name = "PACKAGE_NAME";

window.__ModuleLoader__.load({
  id: name,
  factory(require) {
    const React = require("react");
    return {
      name,
      inject: ["slots", "locale"],
      apply(ctx) {
        mount(ctx, React, name);
      },
    };
  },
});
