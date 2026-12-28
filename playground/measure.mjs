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
