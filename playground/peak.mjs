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

export function createPeak(React) {
  const h = React.createElement;
  return function Peak({ words }) {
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
      change(
        Math.max(0, Math.min(1435, Math.round(((e.clientX - box.left) * 288) / box.width) * 5)),
      );
    }
    return h(
      "div",
      { className: "rates", style: { "--cursor": time / 14.4 + "%" } },
      h(
        "div",
        { className: "rate-summary" },
        h(
          "div",
          { className: "subhead" },
          h("h2", null, words.comparison),
          h("small", null, rates.length),
        ),
        h("strong", null, clock(time)),
        h(
          "span",
          null,
          h("b", { className: "high" }, words.peak + " " + count),
          " · ",
          words.standard + " " + (rates.length - count),
        ),
        h("button", { type: "button", onClick: () => change(now) }, words.now),
      ),
      h(
        "div",
        { className: "rate-detail", "aria-live": "polite" },
        h("strong", null, selected.name),
        h(
          "span",
          null,
          time === now
            ? words.currentRate + " " + selected.mult + "×"
            : clock(time) + " · " + (busy(selected) ? words.peak : words.standard),
        ),
        h(
          "span",
          null,
          words.nextChange +
            " " +
            nextBoundary(selected, time) +
            " → " +
            (busy(selected) ? words.standard : words.peak),
        ),
        h("span", null, words.peakHours + " " + periods(selected).join(" · ")),
      ),
      h(
        "table",
        { "aria-label": words.comparison },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h("th", { scope: "col" }, words.provider),
            h(
              "th",
              { scope: "col" },
              h(
                "div",
                { className: "scale" },
                h("span", null, words.peakHours),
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
                  "aria-label": words.peakHours,
                  "aria-valuetext": clock(time),
                  onChange: (e) => change(+e.target.value),
                }),
              ),
            ),
            h("th", { scope: "col" }, time === now ? words.currentRate : clock(time)),
            h("th", { scope: "col" }, words.nextChange),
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
                    "aria-label": r.name + " · " + words.peakHours + " " + periods(r).join(", "),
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
                {
                  "data-label": time === now ? words.currentRate : clock(time),
                  className: busy(r) ? "high" : "low",
                },
                time === now ? r.mult + "×" : busy(r) ? words.peak : words.standard,
              ),
              h("td", { "data-label": words.nextChange }, nextBoundary(r, time)),
            ),
          ),
        ),
      ),
      h("small", { className: "rate-note" }, words.currentRate + " — " + clock(now) + " UTC+9"),
    );
  };
}
