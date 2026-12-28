import { custom } from "./vendor/custom.mjs";

export function mount(ctx, React, id) {
  function Body() {
    const [text, update] = React.useState("");
    return React.createElement("textarea", {
      "aria-label": "Draft",
      value: text,
      onChange: (e) => update(e.target.value),
    });
  }
  custom(ctx, React, id, Body);
}
