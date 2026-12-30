import { featureEntry } from "../src/features.mjs";

export function clientSource(name, feature, persistent) {
  const services = ["slots", "locale"];
  if (persistent) services.push("configForms");
  return `import { mount } from ${JSON.stringify("./" + featureEntry(feature))};
const name = ${JSON.stringify(name)};

window.__ModuleLoader__.load({
  id: name,
  factory(require) {
    const React = require("react");
    return {
      name,
      inject: [${services.map((service) => JSON.stringify(service)).join(", ")}],
      apply(ctx) {
        mount(ctx, React, name);
      },
    };
  },
});
`;
}
