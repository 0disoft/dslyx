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
function boundaryMinutes(rate, time) {
  for (const [start, end] of rate.periods) {
    if (time < start * 60) return start * 60;
    if (time < end * 60) return end * 60;
  }
  return rate.periods[0][0] * 60 + 1440;
}
export function nextBoundary(rate, time) {
  const n = boundaryMinutes(rate, time);
  return n > 1440 ? clock(n - 1440) + " (+1)" : clock(n);
}

export function createPeak(React) {
  const h = React.createElement;
  return function Peak({ words }) {
    const [time, change] = React.useState(now);
    const [index, select] = React.useState(2);
    const [filter, setFilter] = React.useState("all");
    const [map, showMap] = React.useState(false);
    const [drag, setDrag] = React.useState(null);
    const anchor = drag ?? time;
    const rows = React.useMemo(
      () =>
        rates
          .map((r, i) => ({
            r,
            i,
            at: boundaryMinutes(r, anchor),
            peak: r.periods.some((p) => covers(p, anchor)),
          }))
          .filter((x) => filter === "all" || x.peak === (filter === "endPeak"))
          .sort((a, b) => a.at - b.at),
      [anchor, filter],
    );
    const active = rows.find((row) => row.i === index) ?? rows[0];
    const selected = active?.r;
    const first = rows[0]?.r;
    const busy = (r) => r.periods.some((p) => covers(p, time));
    const count = rates.reduce((total, rate) => total + Number(busy(rate)), 0);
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
      { className: "rates", "data-map": map, style: { "--cursor": time / 14.4 + "%" } },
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
        { className: "schedule-tools" },
        h(
          "div",
          { role: "group", "aria-label": words.nextChange },
          ...["all", "endPeak", "startPeak"].map((k) =>
            h(
              "button",
              { key: k, type: "button", "aria-pressed": filter === k, onClick: () => setFilter(k) },
              words[k],
            ),
          ),
        ),
        h(
          "button",
          {
            type: "button",
            className: "map-toggle",
            "aria-pressed": map,
            onClick: () => showMap(!map),
          },
          words.peakHours,
        ),
        first &&
          h(
            "button",
            {
              type: "button",
              className: "jump",
              onClick: () => change(boundaryMinutes(first, time) % 1440),
            },
            words.nextChange +
              " · " +
              (boundaryMinutes(first, time) - time) +
              " " +
              words.minutes +
              " → " +
              nextBoundary(first, time),
          ),
      ),
      selected &&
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
      !selected
        ? h("p", { className: "empty" }, words.empty)
        : h(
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
                  ),
                ),
                h("th", { scope: "col" }, time === now ? words.currentRate : clock(time)),
                h("th", { scope: "col" }, words.nextChange),
              ),
            ),
            h(
              "tbody",
              null,
              rows.map(({ r, i, at }, j) =>
                h(
                  "tr",
                  {
                    key: r.name,
                    "data-selected": active.i === i,
                    "data-group": !j || rows[j - 1].at !== at || drag !== null,
                  },
                  h(
                    "td",
                    null,
                    h(
                      "button",
                      { type: "button", "aria-pressed": active.i === i, onClick: () => select(i) },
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
                        "aria-label":
                          r.name + " · " + words.peakHours + " " + periods(r).join(", "),
                        onPointerDown: (e) => {
                          setDrag(time);
                          e.currentTarget.setPointerCapture(e.pointerId);
                          select(i);
                          seek(e);
                        },
                        onLostPointerCapture: () => setDrag(null),
                        onPointerMove: (e) => {
                          if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e);
                        },
                        onClick: (e) => {
                          select(i);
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
                      "data-next": busy(r) ? words.standard : words.peak,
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
