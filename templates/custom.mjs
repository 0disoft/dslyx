import { custom } from "./vendor/custom.mjs";

export function mount(ctx, React, id) {
  function Body() {
    const [text, update] = React.useState("");
    return React.createElement(
      "label",
      null,
      "Draft",
      React.createElement("textarea", {
        "aria-label": "Draft",
        style: { marginTop: 8 },
        value: text,
        onChange: (e) => update(e.target.value),
      }),
    );
  }
  custom(ctx, React, id, Body);
}
