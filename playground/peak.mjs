export const rates = [
  ["DeepSeek", 10, 13, 1],
  ["Alibaba Cloud", 11, 14, 1],
  ["Command Code", 8, 11, 2],
  ["Northstar AI", 13, 16, 1],
  ["Orchid Studio", 9, 12, 1.5],
  ["Atlas Cloud", 14, 17, 1],
  ["Summit Compute", 7, 10, 2],
  ["Mosaic Labs", 12, 15, 1],
  ["Lighthouse Research Cloud", 10, 12, 1],
  ["Cedar Inference", 6, 10, 2],
  ["Meridian", 15, 19, 1],
  ["Cloudline", 9, 11, 1.5],
].map(([name, start, end, mult]) => ({
  name,
  mult,
  next: mult > 1 ? end : start,
  periods: [
    [start, end],
    [start + 6, start + 9],
  ],
}));

// Fixed demonstration time, matching the original 39% marker to five minutes.
const now = 9 * 60 + 20;
const pad = (n) => String(n).padStart(2, "0");
const clock = (t) => pad(Math.floor(t / 60)) + ":" + pad(t % 60);
const hour = (h) => clock(h * 60);
const periods = (r) => r.periods.map(([a, b]) => hour(a) + "–" + hour(b));
const covers = ([a, b], t) => t >= a * 60 && t < b * 60;
export function nextBoundary(rate, time) {
  for (const [start, end] of rate.periods) {
    if (time < start * 60) return hour(start);
    if (time < end * 60) return hour(end);
  }
  return hour(rate.periods[0][0]) + " (+1)";
}
const current = {
  ko: "현재로",
  en: "Now",
  zh: "现在",
  ja: "現在",
  es: "Ahora",
  fr: "Maintenant",
  de: "Jetzt",
  ru: "Сейчас",
  pt: "Agora",
  hi: "अभी",
};

export function createPeak(React) {
  const h = React.createElement;
  return function Peak({ words: w, locale }) {
    const [time, change] = React.useState(now);
    const [index, select] = React.useState(2);
    const selected = rates[index];
    const busy = (r) => r.periods.some((p) => covers(p, time));
    const count = rates.filter(busy).length;
    const intervals = (r) =>
      h(
        "div",
        { className: "intervals" },
        periods(r).map((value) => h("span", { key: value }, value)),
      );
    function seek(e) {
      const box = e.currentTarget.getBoundingClientRect();
      change(Math.max(0, Math.min(1435, Math.round(((e.clientX - box.left) * 288) / box.width) * 5)));
    }
    return h(
      "div",
      { className: "rates", style: { "--cursor": time / 14.4 + "%" } },
      h(
        "div",
        { className: "rate-summary" },
        h("strong", null, clock(time)),
        h("span", null, w[7] + " " + count + " · " + w[6] + " " + (rates.length - count)),
        h("button", { type: "button", onClick: () => change(now) }, current[locale] ?? current.en),
      ),
      h(
        "div",
        { className: "rate-detail", "aria-live": "polite" },
        h("strong", null, selected.name),
        h(
          "span",
          null,
          time === now
            ? w[2] + " " + selected.mult + "×"
            : clock(time) + " · " + w[busy(selected) ? 7 : 6],
        ),
        h("span", null, w[3] + " " + nextBoundary(selected, time) + " → " + w[busy(selected) ? 6 : 7]),
        h("span", null, w[4] + " " + periods(selected).join(" · ")),
      ),
      h(
        "table",
        { "aria-label": w[0] },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h("th", { scope: "col" }, w[1]),
            h(
              "th",
              { scope: "col" },
              h(
                "div",
                { className: "scale" },
                h("span", null, w[4]),
                h(
                  "div",
                  { "aria-hidden": true },
                  ...[0, 6, 12, 18, 24].map((n) => h("span", { key: n }, pad(n))),
                ),
                h("input", {
                  type: "range",
                  min: 0,
                  max: 1435,
                  step: 5,
                  value: time,
                  "aria-label": w[4],
                  "aria-valuetext": clock(time),
                  onChange: (e) => change(+e.target.value),
                }),
              ),
            ),
            h("th", { scope: "col" }, time === now ? w[2] : clock(time)),
            h("th", { scope: "col" }, w[3]),
          ),
        ),
        h(
          "tbody",
          null,
          rates.map((r, i) =>
            h(
              "tr",
              { key: r.name, "data-selected": index === i },
              h(
                "td",
                null,
                h(
                  "button",
                  { type: "button", "aria-pressed": index === i, onClick: () => select(i) },
                  r.name,
                ),
              ),
              h(
                "td",
                null,
                h(
                  "button",
                  {
                    className: "timeline",
                    type: "button",
                    "aria-label": r.name + " · " + w[4] + " " + periods(r).join(", "),
                    onPointerDown: (e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      select(i);
                      seek(e);
                    },
                    onPointerMove: (e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e);
                    },
                    onClick: (e) => {
                      select(i);
                      if (e.detail) seek(e);
                    },
                  },
                  ...r.periods.map(([a, b]) =>
                    h("i", {
                      key: a,
                      "data-active": covers([a, b], time),
                      style: { left: (a / 24) * 100 + "%", width: ((b - a) / 24) * 100 + "%" },
                    }),
                  ),
                ),
                intervals(r),
              ),
              h(
                "td",
                { "data-label": time === now ? w[2] : clock(time), className: busy(r) ? "high" : "low" },
                time === now ? r.mult + "×" : w[busy(r) ? 7 : 6],
              ),
              h("td", { "data-label": w[3] }, nextBoundary(r, time)),
            ),
          ),
        ),
      ),
      h("small", { className: "rate-note" }, w[2] + " — " + clock(now) + " UTC+9"),
    );
  };
}
