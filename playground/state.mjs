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
    ...(custom && p.get("stress") === "long" ? { stress: "long" } : {}),
  };
}
export const encode = (state) => new URLSearchParams(state).toString();
