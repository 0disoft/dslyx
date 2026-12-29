export const languageFont = '"Noto Sans", system-ui, "Noto Sans Devanagari", "Nirmala UI", sans-serif';
const actionPair = ":is(.dslyx-page,.dslyx-starter) .dslyx-controls:has(>label:first-child>select):has(>label:first-child+button:last-child)";
const panelStyles = `
:is(.dslyx-page,.dslyx-starter){--dslyx-accent:light-dark(#204fbd,#9dbdff);--dslyx-active:color-mix(in srgb,var(--dslyx-accent) 12%,transparent);--rule:color-mix(in srgb,currentColor 14%,transparent);--wash:color-mix(in srgb,currentColor 6%,transparent);box-sizing:border-box;max-width:100%;color:inherit;font:inherit;padding:clamp(12px,3%,28px);overflow-wrap:anywhere;min-width:0;line-height:1.5;container-type:inline-size}
:is(.dslyx-page,.dslyx-starter) :focus-visible{outline:2px solid var(--dslyx-accent);outline-offset:2px}
.dslyx-head,.dslyx-starter>.dslyx-title{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:1px solid var(--rule);margin-bottom:18px}
:is(.dslyx-head,.dslyx-title) h2{margin:0;font-size:1.55em;letter-spacing:-.025em}
:is(.dslyx-page,.dslyx-starter) :is(select,input[role=combobox],input[type=number],input[type=text]),.dslyx-list input,.dslyx-starter textarea{border:1px solid var(--rule);border-radius:6px;padding:8px 10px;background:transparent;min-height:38px;color:inherit;font:inherit;box-sizing:border-box;min-width:0;max-width:100%}
:is(.dslyx-page,.dslyx-starter)>:is(select,input:not([type=radio],[type=checkbox]),textarea):not([hidden]){display:block}
/* Direct control stacks in generated panels, including wrapped fields. */
:is(.dslyx-page,.dslyx-starter)>:is(select,input:not([type=hidden]),textarea,.dslyx-field,.dslyx-controls):not([hidden])+:is(select,input,textarea,.dslyx-field,.dslyx-controls){margin-block-start:12px}
/* Compound fields opt in without changing unrelated host layouts. */
:is(.dslyx-page,.dslyx-starter) .dslyx-controls{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px;min-width:0;width:100%;box-sizing:border-box}
:is(.dslyx-page,.dslyx-starter) .dslyx-controls :is(label,select,input,textarea):lang(hi){font-family:${languageFont}}
:is(.dslyx-page,.dslyx-starter) .dslyx-controls>label{display:grid;gap:6px;min-width:0;flex:1 1 10rem}
:is(.dslyx-page,.dslyx-starter) .dslyx-controls :is(select,input:not([type=checkbox],[type=radio]),textarea){width:100%;min-width:0;box-sizing:border-box;margin:0}
:is(.dslyx-page,.dslyx-starter) .dslyx-controls :is(select,input:not([type=checkbox],[type=radio])){min-height:max(40px,calc(1.5em + 18px));line-height:1.5}
:is(.dslyx-page,.dslyx-starter) .dslyx-controls>:is(textarea,label:has(textarea)){flex-basis:100%}
:is(.dslyx-page,.dslyx-starter) .dslyx-controls textarea{font:inherit;color:inherit;background:transparent;border:1px solid var(--rule);border-radius:6px;padding:8px 10px;resize:vertical}
/* Keep the label in its own track so it never shifts the action's center. */
${actionPair}{display:grid;grid-template-columns:minmax(0,1fr) fit-content(40%);row-gap:6px;align-items:center;container-type:inline-size}
${actionPair}>label{grid-row:1/3;grid-column:1;grid-template-rows:subgrid;align-self:stretch;align-items:center}
${actionPair}>label>select{grid-row:2}
${actionPair}>button{grid-row:2;grid-column:2;min-width:0;min-height:40px;margin:0;white-space:normal;overflow-wrap:anywhere}
@container (max-width:16rem){
 ${actionPair}>label{grid-column:1/-1}
 ${actionPair}>button{grid-row:3;grid-column:1/-1;margin-block-start:6px}
}
@container (max-width:410px){:is(.dslyx-head,.dslyx-title) select{width:100%}.dslyx-head,.dslyx-starter>.dslyx-title{gap:8px;margin-bottom:12px}}
`;

export function withPanelStyles(css) {
  return panelStyles + css;
}

// Standalone pickers have no panel stylesheet. System colors follow the
// inherited color-scheme and leave native selection and forced colors intact.
export const optionStyle = { color: "CanvasText", backgroundColor: "Canvas" };
export const disabledOptionStyle = { ...optionStyle, color: "GrayText" };

// Keep the native picker and its keyboard semantics. Hosts that style option
// rows get the same line box even when the script switches fallback fonts.
export const languageOptionStyle = {
  ...optionStyle,
  fontFamily: languageFont,
  lineHeight: 1.5,
  minBlockSize: "2.25em",
  paddingBlock: "0.375em",
  alignItems: "center",
  boxSizing: "border-box",
};
