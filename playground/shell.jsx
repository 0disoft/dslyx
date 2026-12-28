import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { languages } from "../src/messages.mjs";
import { parseState, encode, examples, scenarios } from "./state.mjs";
import "./shell.css";

const icons = {
  peak: "M2 12h5l3-9 4 18 3-9h5",
  breeder: "M12 21V10M12 16Q3 16 3 7Q12 7 12 16M12 12Q12 3 21 3Q21 12 12 12",
  normal: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6",
  empty: "M3 13l4-9h10l4 9v6H3zM3 13h5l2 3h4l2-3h5",
  slow: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  error: "M12 3L2 20h20zM12 9v4m0 3v.2",
  readonly: "M6 10h12v10H6zM8 10V7a4 4 0 0 1 8 0v3",
  conflict: "M5 4v16M2 7l3-3 3 3m11 13V4m-3 13 3 3 3-3M9 12h6",
  reset: "M4 5v6h6M4 11a8 8 0 1 1 2 7",
  link: "M10 14l4-4M8 11l-2 2a4 4 0 1 0 6 6l2-2M16 13l2-2a4 4 0 1 0-6-6l-2 2",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12",
  save: "M6 3h12v18l-6-4-6 4z",
  remove: "M6 6l12 12M6 18L18 6",
  custom: "M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18",
};
function Icon({ id }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d={icons[id]} />
    </svg>
  );
}
const presets = CUSTOM ? { custom: CUSTOM, ...examples } : examples;
const prompts = {
  slow: "스위치를 바꾸고 적용하면 1.5초 후 저장됩니다.",
  error: "스위치를 바꾸고 적용하면 첫 저장이 실패합니다. 다시 시도해 보세요.",
  conflict: "스위치를 바꾸고 적용하면 저장 충돌이 발생합니다. 초안을 유지하거나 취소해 보세요.",
};
const read = () => parseState(location.hash, Boolean(CUSTOM));
const key = "dslyx.playground.v1:" + CUSTOM;
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(data))
      return data
        .filter((x) => typeof x === "string")
        .map((x) => encode(parseState(x, Boolean(CUSTOM))));
  } catch {}
  return [];
}
function App() {
  const [s, set] = useState(read),
    [saved, save] = useState(load),
    [run, restart] = useState(0);
  const [issue, error] = useState(""),
    [notice, tell] = useState(""),
    [width, resize] = useState(0);
  const canvas = useRef(null),
    frame = useRef(null);
  const id = encode(s);
  const reset = () => restart((n) => n + 1);
  const update = (changes) => set((old) => ({ ...old, ...changes }));
  const sync = () => frame.current?.contentWindow.postMessage({ type: "dslyx-preview", state: s }, "*");
  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => resize(Math.floor(entry.contentRect.width)));
    ro.observe(canvas.current);
    let revision;
    const events = new EventSource("/events");
    events.onmessage = (e) => {
      const next = JSON.parse(e.data);
      if (revision !== undefined && revision !== next.revision) location.reload();
      revision = next.revision;
      error(next.issue);
    };
    const hash = () => {
      set(read());
      reset();
    };
    window.addEventListener("hashchange", hash);
    return () => {
      events.close();
      ro.disconnect();
      window.removeEventListener("hashchange", hash);
    };
  }, []);
  useEffect(() => {
    history.replaceState(null, "", "#" + id);
    sync();
  }, [id]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => tell(""), 2400);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  function persist(items) {
    try {
      localStorage.setItem(key, JSON.stringify(items));
      save(items);
      tell("목록을 업데이트했어요");
    } catch {
      tell("브라우저 저장소를 사용할 수 없어요");
    }
  }
  const actual = Math.min(width || s.width, s.width);
  return (
    <div className="layout">
      <header>
        <div className="brand">
          <svg viewBox="0 0 32 32">
            <path
              fill="currentColor"
              stroke="none"
              d="M0 16 10 4h9L9 16l10 12h-9zm13 0L23 4h9L22 16l10 12h-9z"
            />
          </svg>
          dslyx
        </div>
        <span className="slash">/</span>
        <b>Playground</b>
        <span className="tag">
          <i />
          로컬 모의 환경
        </span>
        <button
          className="copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.href);
              tell("재현 링크를 복사했어요");
            } catch {
              tell("주소 표시줄에서 링크를 복사하세요");
            }
          }}
        >
          <Icon id="link" />
          링크 복사
        </button>
      </header>
      <aside>
        {Object.entries({ example: presets, scenario: scenarios }).map(([field, choices]) => (
          <section key={field}>
            <h2>{field === "example" ? "미리보기" : "시나리오"}</h2>
            {Object.entries(choices).map(([value, label]) => (
              <button
                key={value}
                aria-pressed={s[field] === value}
                onClick={() => {
                  update({ [field]: value });
                  reset();
                }}
              >
                <Icon id={value} />
                {label}
              </button>
            ))}
          </section>
        ))}
        <section className="bookmarks">
          <h2>저장한 설정</h2>
          <button disabled={saved.includes(id)} onClick={() => persist([id, ...saved])}>
            <Icon id="save" />
            {saved.includes(id) ? "저장됨" : "현재 설정 저장"}
          </button>
          {saved.map((item) => {
            const v = parseState(item, !!CUSTOM);
            return (
              <div className="saved" key={item}>
                <button
                  onClick={() => {
                    set(v);
                    reset();
                  }}
                >
                  <strong>
                    {presets[v.example]} · {scenarios[v.scenario]}
                  </strong>
                  <small>
                    {v.locale} / {v.width}px / {v.theme}
                  </small>
                </button>
                <button aria-label="삭제" onClick={() => persist(saved.filter((x) => x !== item))}>
                  <Icon id="remove" />
                </button>
              </div>
            );
          })}
        </section>
      </aside>
      <main>
        <nav>
          <label>
            언어
            <select
              aria-label="언어"
              value={s.locale}
              onChange={(e) => update({ locale: e.target.value })}
            >
              {languages.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            너비
            <select
              aria-label="너비"
              value={s.width}
              onChange={(e) => update({ width: +e.target.value })}
            >
              {[...new Set([320, 360, 480, 640, 760, 960, 1200, s.width])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option value={n} key={n}>
                    {n} px
                  </option>
                ))}
            </select>
          </label>
          <input
            type="range"
            min="320"
            max="1200"
            step="1"
            aria-label="패널 너비"
            value={s.width}
            onChange={(e) => update({ width: +e.target.value })}
          />
          <div className="theme">
            {["light", "dark"].map((t, i) => (
              <button
                key={t}
                aria-label={i ? "다크 테마" : "라이트 테마"}
                aria-pressed={s.theme === t}
                onClick={() => update({ theme: t })}
              >
                <Icon id={i ? "moon" : "sun"} />
              </button>
            ))}
          </div>
          <button className="restart" onClick={reset}>
            <Icon id="reset" />
            재실행
          </button>
        </nav>
        <div ref={canvas} className="canvas">
          {issue && <pre role="alert">{issue}</pre>}
          <div className="measure" style={{ width: actual }}>
            <span />
            {actual} px{actual < s.width ? " · 화면에 맞춤" : ""}
            <span />
          </div>
          {s.example !== "custom" && prompts[s.scenario] && (
            <div className="tip" style={{ width: actual }}>
              {prompts[s.scenario]}
            </div>
          )}
          <iframe
            sandbox="allow-scripts"
            ref={frame}
            key={run}
            onLoad={sync}
            title="플러그인 미리보기"
            style={{ width: actual }}
            src="/preview"
          />
        </div>
        <footer>
          <span>
            <i />
            모의 데이터
          </span>
          <span>
            {presets[s.example]} / {scenarios[s.scenario]}
          </span>
          <span>외부 연결 차단</span>
        </footer>
      </main>
      {notice && <div role="status">{notice}</div>}
    </div>
  );
}
createRoot(document.getElementById("app")).render(<App />);
