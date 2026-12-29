import { optionStyle, disabledOptionStyle } from "./panel-styles.mjs";

export function renderSelect(React, { value, options, onChange, ...props }) {
  const h = React.createElement;
  const matches = (candidate) => options.some((option) => option.value === candidate);
  const known = matches(value);
  // Keep absent values distinct even when the empty string is a valid choice.
  let selected = typeof value === "string" ? value : "";
  if (!known) while (matches(selected)) selected += "_";
  return h(
    "select",
    {
      ...props,
      "data-dslyx-select": "field",
      value: selected,
      onChange: (event) => onChange(event.currentTarget.value),
    },
    !known && h("option", { value: selected, disabled: true, style: disabledOptionStyle },
      String(value ?? "—") || "—"),
    options.map((option) =>
      h("option", { key: option.value, value: option.value, style: optionStyle }, option.label),
    ),
  );
}
