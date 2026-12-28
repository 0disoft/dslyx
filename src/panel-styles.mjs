const panelStyles = `
:is(.dslyx-page,.dslyx-starter){--rule:color-mix(in srgb,currentColor 14%,transparent);--wash:color-mix(in srgb,currentColor 7%,transparent);box-sizing:border-box;max-width:100%;color:inherit;font:inherit;padding:clamp(12px,3%,28px);overflow-wrap:anywhere;min-width:0;line-height:1.5;container-type:inline-size}
:is(.dslyx-page,.dslyx-starter) :focus-visible{outline:2px solid currentColor;outline-offset:2px}
:is(.dslyx-head,.dslyx-title) h2{margin:0;font-size:1.32em;letter-spacing:-.025em}
:is(.dslyx-page,.dslyx-starter) :is(select,input[role=combobox],input[type=number],input[type=text]),.dslyx-list input,.dslyx-starter textarea{border:0;border-radius:6px;padding:8px 10px;background:var(--wash);min-height:36px;color:inherit;font:inherit;box-sizing:border-box;min-width:0;max-width:100%}
`;

export function withPanelStyles(css) {
  return panelStyles + css;
}
