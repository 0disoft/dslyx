const panelStyles = `
:is(.dslyx-page,.dslyx-starter){--dslyx-accent:light-dark(#204fbd,#9dbdff);--dslyx-active:color-mix(in srgb,var(--dslyx-accent) 12%,transparent);--rule:color-mix(in srgb,currentColor 14%,transparent);--wash:color-mix(in srgb,currentColor 6%,transparent);box-sizing:border-box;max-width:100%;color:inherit;font:inherit;padding:clamp(12px,3%,28px);overflow-wrap:anywhere;min-width:0;line-height:1.5;container-type:inline-size}
:is(.dslyx-page,.dslyx-starter) :focus-visible{outline:2px solid var(--dslyx-accent);outline-offset:2px}
.dslyx-head,.dslyx-starter>.dslyx-title{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:1px solid var(--rule);margin-bottom:18px}
:is(.dslyx-head,.dslyx-title) h2{margin:0;font-size:1.55em;letter-spacing:-.025em}
:is(.dslyx-page,.dslyx-starter) :is(select,input[role=combobox],input[type=number],input[type=text]),.dslyx-list input,.dslyx-starter textarea{border:1px solid var(--rule);border-radius:6px;padding:8px 10px;background:transparent;min-height:38px;color:inherit;font:inherit;box-sizing:border-box;min-width:0;max-width:100%}
@container (max-width:410px){:is(.dslyx-head,.dslyx-title) select{width:100%}.dslyx-head,.dslyx-starter>.dslyx-title{gap:8px;margin-bottom:12px}}
`;

export function withPanelStyles(css) {
  return panelStyles + css;
}

// Standalone pickers have no panel stylesheet. System colors follow the
// inherited color-scheme and leave native selection and forced colors intact.
export const optionStyle = { color: "CanvasText", backgroundColor: "Canvas" };
export const disabledOptionStyle = { ...optionStyle, color: "GrayText" };
