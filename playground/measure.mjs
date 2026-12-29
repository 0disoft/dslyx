// Runs inside the sandboxed preview. Only measure the page boundary so
// scrolling within a deliberately wide table remains possible.
export function inspect(root, width) {
  const page = document.documentElement;
  if (innerWidth !== width) return ["width", "html", innerWidth];
  for (const el of [page, root]) {
    if (el.scrollWidth > el.clientWidth + 1)
      return ["overflow", el.localName, { content: el.scrollWidth, available: el.clientWidth }];
  }
  for (const el of root.querySelectorAll("*")) {
    if (!el.getClientRects().length) continue;
    const values = [
      el.getAttribute("aria-label"),
      el.getAttribute("title"),
      ...Array.from(el.childNodes, (n) => (n.nodeType === Node.TEXT_NODE ? n.data : null)),
    ];
    for (const text of values) {
      const key = text?.match(/\b[a-z][\w-]*\.[a-zA-Z][\w.-]*|\{\w+\}/)?.[0];
      if (key) return ["missing-key", el.localName, key];
    }
  }
}

export function checkButton(el) {
  const { x, y, width, height } = el.getBoundingClientRect();
  const box = { x, y, width, height };
  if (
    !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
    !width ||
    !height ||
    x < 0 ||
    y < 0 ||
    x + width > innerWidth + 0.5 ||
    y + height > innerHeight + 0.5 ||
    el.scrollWidth > el.clientWidth + 1 ||
    el.scrollHeight > el.clientHeight + 1
  )
    return ["clipped", box];
  for (const dx of [5, width / 2, width - 5]) {
    for (const dy of [5, height / 2, height - 5]) {
      const hit = document.elementFromPoint(x + dx, y + dy);
      if (!el.contains(hit)) return ["covered", { ...box, hit: hit?.localName }];
    }
  }
  if (document.activeElement !== el) return ["focus", document.activeElement?.outerHTML.slice(0, 120)];
}

// Serialized by Playwright. Never collect option labels, IDs or stored values.
export function measureOptions(root) {
  if (matchMedia("(forced-colors: active)").matches) return [];
  function luminance(color) {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    if (!rgb) return null;
    const [r, g, b] = rgb.slice(1).map((channel) => {
      const c = Number(channel) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  }
  const records = [];
  for (const kind of ["language", "field"]) {
    const selector = 'select[data-dslyx-select="' + kind + '"]';
    for (const select of root.querySelectorAll(selector)) {
      if (!select.getClientRects().length || select.matches(":disabled")) continue;
      const pairs = new Set();
      for (const option of select.options) {
        if (option.disabled) continue;
        const { color, backgroundColor, colorScheme } = getComputedStyle(option);
        const pair = color + "/" + backgroundColor;
        if (pairs.has(pair)) continue;
        pairs.add(pair);
        const a = luminance(color), b = luminance(backgroundColor);
        const ratio = a === null || b === null ? null :
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        records.push({
          selector: selector + " > option",
          colorScheme, color, backgroundColor, ratio,
          reason: ratio === null ? "unmeasurable-pair" : ratio < 4.5 ? "low-contrast" : null,
        });
      }
    }
  }
  return records;
}

export async function checkOptions(panel) {
  const issue = (await panel.evaluate(measureOptions)).find((row) => row.reason);
  if (!issue) return;
  if (process.env.DSLYX_OPTION_DIAGNOSTICS === "warn") {
    console.warn("option-contrast", JSON.stringify(issue));
    return;
  }
  return issue;
}

// Serialized into the preview. Keep labels and values out of layout diagnostics.
export function measureControlLayout(root) {
  for (const label of root.querySelectorAll(".dslyx-controls > label:first-child")) {
    const action = label.nextElementSibling;
    const picker = label.querySelector(":scope > select");
    if (!picker || !action?.matches("button:last-child")) continue;
    const a = picker.getBoundingClientRect();
    const b = action.getBoundingClientRect();
    if (!a.height || !b.height || !a.width || !b.width ||
        [picker, action].some(el => getComputedStyle(el).visibility !== "visible")) continue;
    const y = Math.max(a.top - b.bottom, b.top - a.bottom);
    const x = Math.max(a.left - b.right, b.left - a.right);
    const selector = ".dslyx-controls > label + button";
    if (Math.max(x, y) < 7.5)
      return { code: "control-gap", selector, gap: Math.max(x, y) };
    const offset = Math.abs(a.top + a.bottom - b.top - b.bottom) / 2;
    if (x >= 0 && y < 0 && offset > 1)
      return { code: "control-alignment", selector, offset };
  }
  const boxes = [];
  for (const el of root.querySelectorAll("select, textarea, input:not([type=hidden],[type=radio],[type=checkbox],[type=range])")) {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || getComputedStyle(el).visibility !== "visible") continue;
    const select = el.localName === "select";
    if (select && el.dataset.dslyxSelect === "language") {
      for (const part of [el, ...el.options]) {
        const css = getComputedStyle(part);
        const offset = Math.abs(parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)) / 2;
        if (offset > 1)
          return { code: "language-alignment", selector: part.localName, offset };
      }
    }
    boxes.push({ rect, select, tag: el.localName });
  }
  boxes.sort((a, b) => a.rect.top - b.rect.top);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      const y = b.rect.top - a.rect.bottom;
      if (y >= 7.5) break;
      if (!a.select && !b.select) continue;
      const x = Math.max(a.rect.left - b.rect.right, b.rect.left - a.rect.right);
      if (x < 7.5 && (x < 0 || y < 0))
        return { code: "control-gap", selector: a.tag + " / " + b.tag,
          axis: y >= -0.01 ? "vertical" : x >= -0.01 ? "horizontal" : "overlap", gap: Math.max(x, y) };
    }
  }
}
