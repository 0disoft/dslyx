import { languages } from "../src/messages.mjs";

export const scenarios = {
  normal: "정상",
  empty: "빈 목록",
  slow: "느린 응답",
  error: "저장 오류",
  readonly: "읽기 전용",
  conflict: "저장 충돌",
};
export const examples = { peak: "Peak Guard", breeder: "Breeder" };
export function parseState(hash, custom = false) {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const width = Number(p.get("width"));
  const example = p.get("example");
  const surface = p.get("surface");
  return {
    example:
      Object.hasOwn(examples, example) || (custom && example === "custom")
        ? example
        : custom
          ? "custom"
          : "peak",
    locale: languages.find((item) => item.id === p.get("locale"))?.id ?? "ko",
    width: Number.isInteger(width) && width >= 320 && width <= 1200 ? width : 760,
    theme: p.get("theme") === "dark" ? "dark" : "light",
    scenario: Object.hasOwn(scenarios, p.get("scenario")) ? p.get("scenario") : "normal",
    ...(custom &&
    !Object.hasOwn(examples, example) &&
    surface &&
    /^[a-z0-9][a-z0-9._:-]*$/.test(surface)
      ? { surface }
      : {}),
    ...(custom && p.get("stress") === "long" ? { stress: "long" } : {}),
  };
}
export function encode({ surface = undefined, ...state }) {
  return new URLSearchParams(
    surface && state.example === "custom" ? { ...state, surface } : state,
  ).toString();
}
