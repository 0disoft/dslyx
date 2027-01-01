import { Brand } from "./brand.jsx";
import { Timeline } from "./timeline.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { languageFont, languageOptionStyle } from "../src/panel-styles.mjs";
import { languages } from "../src/messages.mjs";
import { parseState, encode, examples, scenarios } from "./state.mjs";
import catalog from "dslyx-preview-catalog";
import "./shell.css";

const icons = {
  resize: "M2 12h20M7 7l-5 5 5 5m10-10 5 5-5 5",
  reset: "M4 5v6h6M4 11a8 8 0 1 1 2 7",
  link: "M10 14l4-4M8 11l-2 2a4 4 0 1 0 6 6l2-2M16 13l2-2a4 4 0 1 0-6-6l-2 2",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12",
  save: "M6 3h12v18l-6-4-6 4z",
  remove: "M6 6l12 12M6 18L18 6",
};
function Icon({ id }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d={icons[id]} />
    </svg>
  );
}
const presets = CUSTOM ? { custom: CUSTOM, ...examples } : examples;
const scenarioEffects = {
  normal: "즉시 저장",
  empty: "항목 0개",
  slow: "1.5초 지연",
  error: "첫 요청 거부",
  readonly: "편집 불가",
  conflict: "버전 변경",
};
const prompts = {
  slow: "스위치를 바꾸고 적용하면 1.5초 후 저장됩니다.",
  error: "스위치를 바꾸고 적용하면 첫 저장이 실패합니다. 다시 시도해 보세요.",
  conflict: "스위치를 바꾸고 적용하면 저장 충돌이 발생합니다. 초안을 유지하거나 취소해 보세요.",
};
const read = () => parseState(location.hash, Boolean(CUSTOM));
const key = "dslyx.playground.v1:" + CUSTOM;
const previous = "dslyx.playground.v2:" + JSON.stringify(CUSTOM) + ":";
const prefix = DSLYX_SCOPE ? "dslyx.playground.v3:" + DSLYX_SCOPE + ":" : previous;
function ownsLegacy() {
  if (!DSLYX_SCOPE) return true;
  const owner = "dslyx.playground.legacy-owner:" + JSON.stringify(CUSTOM);
  if (localStorage.getItem(owner) === null) localStorage.setItem(owner, DSLYX_SCOPE);
  return localStorage.getItem(owner) === DSLYX_SCOPE;
}
function legacyItems() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(key));
  } catch (error) {
    if (error instanceof SyntaxError) return [];
    throw error;
  }
  if (!Array.isArray(data)) return [];
  return data
    .filter((x) => typeof x === "string")
    .map((x) => encode(parseState(x, Boolean(CUSTOM))));
}
function readSaved() {
  const legacy = ownsLegacy();
  const items = new Map((legacy ? legacyItems() : []).map((item, i) => [item, -i]));
  for (const scope of DSLYX_SCOPE && legacy ? [previous, prefix] : [prefix]) {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(scope)) continue;
      const item = name.slice(scope.length);
      if (encode(parseState(item, Boolean(CUSTOM))) !== item) continue;
      const stamp = localStorage.getItem(name);
      if (stamp === "deleted") items.delete(item);
      else if (Number(stamp) > 0) items.set(item, Number(stamp));
    }
  }
  return [...items.keys()].sort((a, b) => items.get(b) - items.get(a) || a.localeCompare(b));
}
function load() {
  try {
    return readSaved();
  } catch {
    // A blocked store should leave the rest of the preview usable.
    return [];
  }
}
function WidthRuler({ actual, requested, change }) {
  const drag = useRef(null);
  function setWidth(value) {
    const width = Math.max(320, Math.min(1200, Math.round(value)));
    if (width !== requested) change({ width });
  }
  return (
    <div className="measure" style={{ width: actual }}>
      <span />
      <strong>{actual} px</strong>
      {actual < requested && <small>요청 {requested} px · 화면에 맞춤</small>}
      <span />
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="미리보기 너비"
        aria-controls="preview-panel"
        aria-valuemin={320}
        aria-valuemax={1200}
        aria-valuenow={requested}
        aria-valuetext={requested + " px"}
        tabIndex={0}
        title="드래그 또는 좌우 방향키로 너비 조절 · Shift로 10px씩 이동"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          drag.current = { x: e.clientX, width: actual };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
            setWidth(drag.current.width + 2 * (e.clientX - drag.current.x));
          }
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 1;
          const targets = {
            ArrowLeft: requested - step,
            ArrowRight: requested + step,
            Home: 320,
            End: 1200,
          };
          if (!Object.hasOwn(targets, e.key)) return;
          e.preventDefault();
          setWidth(targets[e.key]);
        }}
      >
        <Icon id="resize" />
      </div>
    </div>
  );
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
  const id = encode(
    s.example === "custom" && catalog.length > 1 && !s.surface
      ? { ...s, surface: catalog[0].key }
      : s,
  );
  const widths = useMemo(
    () => [...new Set([320, 360, 480, 640, 760, 960, 1200, s.width])].sort((a, b) => a - b),
    [s.width],
  );
  const bookmarks = useMemo(
    () => saved.map((item) => ({ item, v: parseState(item, !!CUSTOM) })),
    [saved],
  );
  const surface = s.surface ?? catalog[0]?.key;
  const active = catalog.find((row) => row.key === surface);
  const [recording, record] = useState(false);
  const toggle = useRef(null);
  const closeTrace = useCallback(() => {
    record(false);
    toggle.current?.focus();
  }, []);
  const supported = s.example !== "custom" || !DSLYX_PROJECT || active?.source === "persistent";
  const diagnostic = useMemo(
    () => (recording && supported ? crypto.randomUUID() : null),
    [recording, supported, run, s.example, s.surface, s.scenario, s.stress],
  );
  useEffect(() => {
    if (!supported) record(false);
  }, [supported]);
  const reset = () => restart((n) => n + 1);
  const update = (changes) => set((old) => ({ ...old, ...changes }));
  const sync = () =>
    frame.current?.contentWindow.postMessage(
      { type: "dslyx-preview", state: { ...s, diagnostic } },
      "*",
    );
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
    const hash = () => set(read());
    const syncSaved = (event) => {
      if (event.key === null || event.key === key || event.key.startsWith(prefix)) save(load());
    };
    window.addEventListener("storage", syncSaved);
    save(load());
    window.addEventListener("hashchange", hash);
    return () => {
      events.close();
      ro.disconnect();
      window.removeEventListener("storage", syncSaved);
      window.removeEventListener("hashchange", hash);
    };
  }, []);
  useEffect(() => {
    history.replaceState(null, "", "/#" + id);
    sync();
  }, [id, diagnostic]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => tell(""), 2400);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  function persist(item, remove = false) {
    try {
      // Different tabs can see stale copies of the same localStorage array.
      const name = prefix + item;
      if (!remove) localStorage.setItem(name, String(Date.now()));
      else if (DSLYX_SCOPE || legacyItems().includes(item)) localStorage.setItem(name, "deleted");
      else localStorage.removeItem(name);
      save(readSaved());
      tell(remove ? "저장한 설정을 삭제했어요" : "현재 설정을 저장했어요");
    } catch {
      tell("브라우저 저장소를 사용할 수 없어요");
    }
  }
  const actual = Math.min(width || s.width, s.width);
  return (
    <div className="layout">
      <header>
        <div className="identity"><Brand /></div>
        <span className="tag">로컬 모의 환경 · 외부 연결 차단</span>
        {supported && (
          <div
            role="tablist"
            aria-label="작업 모드"
            className="trace-toggle"
            onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
              e.preventDefault();
              const toTrace =
                e.key === "End" || (e.key !== "Home" && e.target.id === "preview-mode");
              e.currentTarget.children[toTrace ? 1 : 0].focus();
            }}
          >
            <button
              role="tab"
              ref={toggle}
              id="preview-mode"
              aria-selected={!diagnostic}
              aria-controls="workspace"
              tabIndex={diagnostic ? -1 : 0}
              onClick={() => record(false)}
            >
              미리보기
            </button>
            <button
              role="tab"
              id="trace-mode"
              aria-selected={!!diagnostic}
              aria-controls="workspace"
              tabIndex={diagnostic ? 0 : -1}
              onClick={() => record(true)}
            >
              저장 진단
            </button>
          </div>
        )}
        <button className="restart" onClick={reset}>
          <Icon id="reset" />
          재실행
        </button>
        <button
          className="copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.origin + "/#" + id);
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
      <aside aria-label="미리보기 설정">
        <section className="example" aria-label="미리보기">
          <h2>화면 선택</h2>
          {Object.entries(presets).map(([value, label]) => (
            <button
              key={value}
              aria-pressed={s.example === value}
              onClick={() => {
                update({ example: value, surface: undefined });
                reset();
              }}
            >
              {label}
            </button>
          ))}
          {DSLYX_PROJECT && s.example === "custom" && (catalog.length > 1 || !active) && (
            <label className="surface">
              프로젝트 화면
              <select
                value={surface ?? ""}
                disabled={!catalog.length}
                onChange={(e) => update({ surface: e.target.value })}
              >
                {!active && (
                  <option disabled value={surface ?? ""}>
                    {surface ? "알 수 없는 화면" : "화면 없음"}
                  </option>
                )}
                {catalog.map((row) => (
                  <option key={row.key} value={row.key}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>
        <section className="scenario" aria-label="시나리오">
          <h2>테스트 시나리오</h2>
          {Object.entries(scenarios).map(([value, label]) => (
            <button
              key={value}
              aria-label={label}
              aria-describedby={supported ? "effect-" + value + " scenario-note" : "scenario-note"}
              aria-pressed={s.scenario === value}
              onClick={() => {
                update({ scenario: value });
                reset();
              }}
            >
              {label}
              {supported && (
                <span className="effect" id={"effect-" + value}>
                  {value === "empty" && s.example === "custom" ? "기본값" : scenarioEffects[value]}
                </span>
              )}
            </button>
          ))}
          <small id="scenario-note">시나리오 전환 시 초안이 지워집니다.</small>
        </section>
        <section className="bookmarks">
          <h2>저장한 설정 {saved.length > 0 && <small>{saved.length}</small>}</h2>
          <button className="bookmark" disabled={saved.includes(id)} onClick={() => persist(id)}>
            <Icon id="save" />
            {saved.includes(id) ? "저장됨" : "현재 설정 저장"}
          </button>
          {bookmarks.map(({ item, v }, i) => {
            return (
              <div className="saved" key={item}>
                <button
                  id={"saved-" + i}
                  aria-current={item === id ? "true" : undefined}
                  onClick={() => {
                    set(v);
                    reset();
                  }}
                >
                  <strong>
                    {presets[v.example]}
                    {v.surface &&
                      " · " + (catalog.find((r) => r.key === v.surface)?.label ?? v.surface)}{" "}
                    · {scenarios[v.scenario]}
                  </strong>
                  <small>
                    {languages.find((l) => l.id === v.locale)?.label} · {v.width}px ·{" "}
                    {v.theme === "dark" ? "다크" : "라이트"}
                  </small>
                </button>
                <button
                  aria-label="삭제"
                  aria-describedby={"saved-" + i}
                  title={presets[v.example] + " · " + scenarios[v.scenario] + " 설정 삭제"}
                  onClick={() => persist(item, true)}
                >
                  <Icon id="remove" />
                </button>
              </div>
            );
          })}
        </section>
      </aside>
      <section className="conditions" aria-label="화면 조건">
        <label>
          <span>언어</span>
          <select
            aria-label="언어"
            lang={s.locale}
            style={{ fontFamily: languageFont }}
            value={s.locale}
            onChange={(e) => update({ locale: e.target.value })}
          >
            {languages.map((l) => (
              <option key={l.id} value={l.id} lang={l.id} style={languageOptionStyle}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>너비</span>
          <select
            aria-label="너비"
            value={s.width}
            onChange={(e) => update({ width: +e.target.value })}
          >
            {widths.map((n) => (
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
          aria-valuetext={s.width + " px"}
          value={s.width}
          onChange={(e) => update({ width: +e.target.value })}
        />
        <div className="theme" role="group" aria-label="테마">
          {["light", "dark"].map((t, i) => (
            <button
              key={t}
              title={i ? "다크 테마" : "라이트 테마"}
              aria-label={i ? "다크 테마" : "라이트 테마"}
              aria-pressed={s.theme === t}
              onClick={() => update({ theme: t })}
            >
              <Icon id={i ? "moon" : "sun"} />
              <span>{i ? "다크" : "라이트"}</span>
            </button>
          ))}
        </div>
      </section>
      <main>
        <div
          className="workspace"
          id="workspace"
          role={supported ? "tabpanel" : undefined}
          aria-labelledby={supported ? (diagnostic ? "trace-mode" : "preview-mode") : undefined}
        >
          <div ref={canvas} className="canvas" data-theme={s.theme}>
            {issue && <pre role="alert">{issue}</pre>}
            <WidthRuler actual={actual} requested={s.width} change={update} />
            {DSLYX_PROJECT && s.example === "custom" && (
              <div className="tip" role="note" style={{ width: actual }}>
                {active?.source === "kit" ? (
                  <><strong>dsh-kit / main</strong> 신뢰하는 dsh-kit 코드만 실행하세요. 메인 화면과 등록 사전만 모의 실행합니다.</>
                ) : active?.source !== "persistent" ? (
                  "신뢰하는 코드만 실행하세요. 화면 전환 시 초안이 초기화됩니다. 서비스와 권한은 실제 DSH에서 확인하세요."
                ) : (
                  <>
                    신뢰하는 코드만 실행하세요. 설정은 메모리에만 저장됩니다.
                    {catalog.length > 1 && " 화면 전환 시 초안이 초기화됩니다."} DSH
                    등록·권한·저장은 별도로 확인하세요.
                    {s.stress === "long" &&
                      " 긴 번역 검사 중입니다. 항목 이름과 적용 문구를 세 번 반복합니다."}
                    {s.scenario === "empty" && " 저장된 사용자 값이 없어 기본값을 표시합니다."}
                    {prompts[s.scenario] && " " + prompts[s.scenario].replace("스위치를", "값을")}
                  </>
                )}
              </div>
            )}
            {s.example !== "custom" && prompts[s.scenario] && (
              <div className="tip" role="note" style={{ width: actual }}>
                {prompts[s.scenario]}
              </div>
            )}
            <iframe
              id="preview-panel"
              sandbox="allow-scripts"
              ref={frame}
              key={run}
              onLoad={sync}
              title="플러그인 미리보기"
              style={{ width: actual }}
              src="/preview"
            />
          </div>
          {diagnostic && (
            <Timeline
              key={diagnostic}
              session={diagnostic}
              frame={frame}
              close={closeTrace}
            />
          )}
        </div>
      </main>
      {notice && <div role="status">{notice}</div>}
    </div>
  );
}
createRoot(document.getElementById("app")).render(<App />);
