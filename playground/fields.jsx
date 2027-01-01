import { Brand } from "./brand.jsx";
import { createRoot } from "react-dom/client";
import { memo, useCallback, useEffect, useState, useRef } from "react";
import "./fields.css";

async function request(draft, signal) {
  const response = await fetch(
    "/fields.json",
    draft
      ? {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft),
        }
      : {},
  );
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}
const initial = {
  number: { default: 0 },
  text: { default: "" },
  toggle: { default: false },
  select: { default: "", options: [{ value: "", label: "" }] },
};
function Input({ title, value, set, type = "text" }) {
  return (
    <label>
      {title}
      <input
        type={type}
        step={type === "number" ? "any" : undefined}
        value={value ?? ""}
        onChange={(e) =>
          set(
            type === "number"
              ? e.target.value === ""
                ? undefined
                : e.target.valueAsNumber
              : e.target.value,
          )
        }
      />
    </label>
  );
}
const properties = {
  label: "라벨",

  min: "최솟값",
  max: "최댓값",
  integer: "정수만",
  maxLength: "최대 길이",
  required: "필수 입력",
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function display(value) {
  if (value === undefined) return "—";
  if (typeof value === "boolean") return value ? "켜짐" : "꺼짐";
  return value === "" ? "빈 문자열" : String(value);
}
const risks = {
  high: "저장값 확인",
  inherited: "상속값 변경",
  compatible: "호환 변경",
  display: "표시 변경",
};
const descriptions = {
  "range-narrowed": "숫자 조건이 바뀌어 기존 값이 허용 범위를 벗어날 수 있습니다.",
  "range-widened": "허용하는 숫자 범위가 넓어집니다.",
  "length-narrowed": "기존 문구가 새 길이 제한을 초과할 수 있습니다.",
  "length-widened": "더 긴 문구를 입력할 수 있습니다.",
  "text-required": "기존에 비워 둔 값은 새 필수 입력 조건을 충족하지 못합니다.",
  "text-optional": "값을 비워 둘 수 있습니다.",
  "options-removed": "사라진 선택값을 저장한 경우 대체할 값을 확인하세요.",
  "options-added": "새로 사용할 수 있는 선택값이 있습니다.",
  "option-presentation": "선택지의 이름이나 순서가 바뀝니다.",
  "default-changed": "상속한 값만 새 기본값으로 바뀝니다.",
  "field-added": "새 필드에 기본값이 적용됩니다.",
  "field-presentation": "필드의 표시 정보가 바뀝니다.",
  "layout-changed": "화면의 필드 배치가 바뀝니다.",
};

function Impact({ impact, groups, choose }) {
  const positions = new Map();
  groups.forEach((group, a) =>
    group.items.forEach(({ field }, b) => positions.set(field.id, [a, b])),
  );
  return (
    <section className="impact" aria-label="저장 영향">
      <div className="tools">
        <h2>저장 영향</h2>
        <small>설정 정의만 비교합니다. 실제 사용자 저장값은 조회하지 않습니다.</small>
      </div>
      {Object.entries(risks).map(
        ([risk, title]) =>
          impact.counts[risk] > 0 && (
            <div className="impact-group" key={risk} data-risk={risk}>
              <h3>
                {title} {impact.counts[risk]}건
              </h3>
              <ul>
                {impact.changes
                  .filter((row) => row.risk === risk)
                  .map(({ code, id }, index) => (
                    <li key={index}>
                      {positions.has(id) && (
                        <button
                          onClick={() => choose(...positions.get(id))}
                          aria-label={id + " 필드로 이동 · " + title}
                        >
                          {id}
                        </button>
                      )}
                      <span>
                        {positions.has(id) && groups[positions.get(id)[0]].repeat && (
                          <strong>{groups[positions.get(id)[0]].id}의 모든 행 · </strong>
                        )}
                        {descriptions[code] ?? code}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ),
      )}
      {!impact.changes.length && <p>저장 규칙과 표시 정보의 차이가 없습니다.</p>}
    </section>
  );
}

function Comparison({ before, field, restore, impact }) {
  const effects = impact?.changes.filter((row) => row.id === field.id);
  return (
    <section className="comparison">
      <div className="tools">
        <h2>값 비교</h2>
        <button disabled={!before || same(before, field)} onClick={restore}>
          이 필드 복원
        </button>
      </div>
      <div className="delta" data-changed={!same(before?.default, field.default)}>
        <small>기본값</small>
        <div>
          {!same(before?.default, field.default) && <>{display(before?.default)} <span>→</span></>}
          <strong>{display(field.default)}</strong>
        </div>
      </div>
      {effects?.length ? (
        effects.map(({ risk, code }) => (
          <p key={code} data-risk={risk}>
            <b>{risks[risk]}</b> · {descriptions[code] ?? code}
          </p>
        ))
      ) : (
        <p>
          {!before
            ? "새 필드는 원본에 없습니다."
            : same(before, field)
              ? "원본과 같은 값입니다."
              : "기본값과 제약 변경이 기존 설정에 미칠 영향을 확인하세요."}
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th>속성</th>
            <th>원본</th>
            <th>초안</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(properties)
            .filter(([key]) => key in field || (before && key in before))
            .map(([key, label]) => (
              <tr key={key}>
                <th>{label}</th>
                <td>{display(before?.[key])}</td>
                <td data-change={!same(before?.[key], field[key])}>{display(field[key])}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {field.options && (
        <table className="choice-summary">
          <caption>선택지 순서</caption>
          <thead>
            <tr><th>순번</th><th>원본</th><th>초안</th></tr>
          </thead>
          <tbody>
            {Array.from({ length: Math.max(before?.options?.length ?? 0, field.options.length) }, (_, n) => {
              const original = before?.options?.[n];
              const draft = field.options[n];
              return (
                <tr key={n}>
                  <th scope="row">{n + 1}</th>
                  {[original, draft].map((option, column) => (
                    <td key={column} data-change={column === 1 && !same(original, draft)}>
                      {display(option?.value)}
                      {option && <code>{option.label}</code>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
function DefaultControl({ field, title, set }) {
  if (field.type === "toggle")
    return (
      <select aria-label={title} value={String(field.default)} onChange={e => set(e.target.value === "true")}>
        <option value="true">켜기</option>
        <option value="false">끄기</option>
      </select>
    );
  if (field.type === "select")
    return (
      <select aria-label={title} value={field.options.findIndex(o => o.value === field.default)}
        onChange={e => set(field.options[e.target.value].value)}>
        <option value="-1" disabled>기본값 선택</option>
        {field.options.map((o, n) => <option key={n} value={n}>{o.value || "(빈 문자열)"}</option>)}
      </select>
    );
  return <input aria-label={title} type={field.type} value={field.default ?? ""}
    step={field.type === "number" ? "any" : undefined}
    onChange={e => set(field.type !== "number" ? e.target.value :
      e.target.value === "" ? undefined : e.target.valueAsNumber)} />;
}

const MatrixRow = memo(function MatrixRow({
  a, b, group, item, original, changed, active, labels, warning, choose, setDefault, keepEditing,
}) {
  const f = item.field;
  const name = f.id || "새 필드 " + (b + 1);
  return (
    <tr data-active={active} data-edited={changed}>
      <td>{group}</td>
      <th scope="row">{labels[f.label] || name}<code>{f.id}</code></th>
      <td>{f.type}</td>
      <td>{display(original?.default)}</td>
      <td onFocus={() => keepEditing?.([a, b])} onBlur={() => keepEditing?.(null)}>
        {item.reason ? display(f.default) :
        <DefaultControl field={f} title={group + " " + name + " 초안 기본값"}
          set={v => setDefault(a, b, v)} />}</td>
      <td data-warning={warning === risks.high}>
        {item.reason || warning || (changed ? "변경됨" : "—")}
      </td>
      <td><button className="row" aria-pressed={active} aria-controls="field-properties"
        aria-label={name + " 속성 편집"} onClick={() => choose(a, b)}>편집</button></td>
    </tr>
  );
});

function Editor({ model }) {
  const [query, search] = useState("");
  const form = useRef(null);
  const matrix = useRef(null);
  const review = useRef(null);
  const alert = useRef(null);
  const [groups, update] = useState(model.groups),
    [g, group] = useState(0),
    [i, select] = useState(0);
  const [result, show] = useState({}),
    [busy, wait] = useState(false);
  const { items, repeat } = groups[g],
    entry = items[i],
    field = entry?.field,
    fresh = entry?.index === null;
  const before = entry && !fresh ? model.groups[g].items[entry.index].field : undefined;
  const [onlyChanged, filter] = useState(false);
  const [editing, keepEditing] = useState(null);
  const term = query.trim().toLowerCase();
  const matches = ({ field: f }) =>
    !term ||
    [f.id, f.type, f.label, model.labels[f.label]].some((v) => v?.toLowerCase().includes(term));
  const choose = useCallback((a, b) => {
    group(a);
    select(b);
    requestAnimationFrame(() => form.current?.focus());
  }, []);
  const patch = result.groups === groups ? result.patch : "";
  const impact = patch && result.impact;
  const draft = { groups, hash: model.hash };
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        request({ groups, hash: model.hash }, controller.signal)
          .then((data) => {
            if (active) show({ ...data, groups });
          })
          .catch((e) => {
            if (active) show({ error: e.message, groups });
          }),
      180,
    );
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [groups, model]);
  const setDefault = useCallback((a, b, value) => {
    update(previous => {
      const next = previous.slice();
      const items = previous[a].items.slice();
      const field = { ...items[b].field, default: value };
      if (value === undefined) delete field.default;
      items[b] = { ...items[b], field };
      next[a] = { ...previous[a], items };
      return next;
    });
  }, []);
  function edit(fn) {
    const next = groups.slice();
    const list = items.slice();
    if (entry) list[i] = structuredClone(entry);
    next[g] = { ...groups[g], items: list };
    fn(list, list[i]?.field);
    update(next);
  }
  function add(type) {
    edit((list) =>
      list.push({
        index: null,
        field: {
          id: "",
          binding: { key: "", path: [""] },
          label: "",
          type,
          ...structuredClone(initial[type]),
        },
      }),
    );
    search("");
    filter(false);
    choose(g, items.length);
  }
  function changeOptions(n, by) {
    edit((list, f) => {
      const { origins } = list[i];
      if (n === undefined) {
        f.options.push({ value: "", label: "" });
        origins?.push(null);
      } else if (by) {
        f.options.splice(n + by, 0, ...f.options.splice(n, 1));
        if (origins) origins.splice(n + by, 0, ...origins.splice(n, 1));
      } else {
        const [removed] = f.options.splice(n, 1);
        origins?.splice(n, 1);
        if (removed.value === f.default) delete f.default;
      }
    });
  }
  function move(by) {
    edit((list) => list.splice(i + by, 0, ...list.splice(i, 1)));
    select(i + by);
  }
  function input(key, title, type = "text") {
    return (
      <Input
        title={title}
        type={type}
        value={field[key]}
        set={(v) =>
          edit((_, f) => {
            if (v === undefined) delete f[key];
            else f[key] = v;
          })
        }
      />
    );
  }
  function label(value, set, title = "라벨 번역 키") {
    return (
      <label>
        {title}
        <select aria-label={title} value={value} onChange={(e) => set(e.target.value)}>
          <option value="">키 선택</option>
          {Object.entries(model.labels).map(([key, text]) => (
            <option key={key} value={key}>
              {text} · {key}
            </option>
          ))}
        </select>
      </label>
    );
  }
  async function confirmPatch(download) {
    wait(true);
    try {
      const data = await request(draft);
      if (data.patch !== patch || !same(data.impact, impact))
        throw Error("패치 또는 저장 영향이 달라졌습니다. 새로고침 후 다시 확인하세요.");
      if (!download) {
        review.current.focus();
        review.current.scrollIntoView({ block: "start" });
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([patch], { type: "text/plain" }));
      a.download = "dslyx-fields.patch";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      show({ error: e.message, groups });
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!patch || busy) return;
    let controller;
    function recheck() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      request(draft, signal)
        .then((data) => {
          if (!signal.aborted) show({ ...data, groups });
        })
        .catch((e) => {
          if (!signal.aborted) show({ error: e.message, groups });
        });
    }
    window.addEventListener("focus", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      controller?.abort();
    };
  }, [groups, model, patch, busy]);
  const error = result.groups === groups && result.error;
  let target;
  if (error)
    groups.some((group, a) =>
      group.items.some(({ field: x, index }, b) => {
        if (
          (index === null && (!x.id || !x.label || !x.binding.key || !x.binding.path[0])) ||
          (x.id &&
            (error.includes("for " + x.id + ":") ||
              error.endsWith("for " + x.id) ||
              error.startsWith(x.id + " · ")))
        ) {
          target = [a, b];
          return true;
        }
        return false;
      }),
    );
  const warnings = new Map();
  for (const { id, risk } of impact?.changes ?? []) {
    if (!warnings.has(id) || risk === "high") warnings.set(id, risks[risk]);
  }
  const rows = groups.flatMap((c, a) => c.items.flatMap((item, b) => {
    if (!matches(item)) return [];
    const original = model.groups[a].items[item.index]?.field;
    const changed = item.index !== b || (original !== item.field && !same(original, item.field));
    const focused = editing?.[0] === a && editing[1] === b;
    return onlyChanged && !changed && !focused ? [] : [{ a, b, item, original, changed }];
  }));
  return (
    <main>
      <header>
        <Brand />
        <span className="file">dslyx/definition.mjs</span>
      </header>
      <div className="heading">
        <h1>
          필드 편집 <small>실험 기능</small>
        </h1>
        <div className="actions">
          <button
            disabled={busy || groups === model.groups || (result.groups === groups && patch === "")}
            onClick={() => {
              search("");
              filter(false);
              update(model.groups);
              select(0);
            }}
          >
            변경 취소
          </button>
          <button
            disabled={busy}
            onClick={() =>
              patch ? confirmPatch(false) : (alert.current ?? review.current).focus()
            }
          >
            {error ? "오류 확인" : "패치 검토"}
          </button>
          <button className="primary" disabled={!patch || busy} onClick={() => confirmPatch(true)}>
            패치 다운로드
          </button>
        </div>
      </div>
      <div className="context" data-warning={!!impact?.counts?.high}>
        <p>
          원본은 바뀌지 않습니다. 기존 ID와 저장 경로는 고정되며 새로고침하면 초안이 사라집니다.
        </p>
        {!error && (
          <span role="status">
            {result.groups !== groups
              ? "검사 중…"
              : patch
                ? (impact?.counts.high ? "저장값 확인 " + impact.counts.high + "건 · " : "") +
                  "패치 " +
                  new TextEncoder().encode(patch).length +
                  " B"
                : "변경 없음 · 0 B"}
          </span>
        )}
      </div>
      {error && (
        <div role="alert" tabIndex={-1} ref={alert}>
          {target && (
            <button
              onClick={() => {
                search("");
                filter(false);
                choose(...target);
              }}
            >
              {groups[target[0]].id} / {groups[target[0]].items[target[1]].field.id || "새 필드"}{" "}
              편집
            </button>
          )}{" "}
          {error.replace(/^Expected unique string choices for (.+)$/, "$1 · 선택값은 중복 없이 문자열로 입력하고 각 항목의 라벨을 선택하세요.")}
        </div>
      )}
      <fieldset disabled={busy}>
        <nav aria-label="필드 목록" ref={matrix}>
          <div className="matrix-tools">
            <input type="search" placeholder="이름, ID 또는 유형 검색" aria-label="필드 검색"
              value={query} onChange={e => search(e.target.value)} />
            <button aria-pressed={onlyChanged} onClick={() => filter(!onlyChanged)}>변경만</button>
            <span role="status">{rows.length}개 필드</span>
            <div className="add">
              <span>추가 위치</span>
              {groups.map((c, a) => (
                <button key={c.id} className="group" aria-pressed={a === g}
                  onClick={() => { search(""); filter(false); group(a); select(0); }}>
                  {c.id} · {c.items.length}
                </button>
              ))}
              {repeat ? <small>반복 열 추가·삭제와 순서 변경은 코드에서 처리하세요.</small> :
                <div className="types" role="group" aria-label={groups[g].id + " 필드 추가"}>
                  {Object.keys(initial).map(type => <button key={type} onClick={() => add(type)}>+ {type}</button>)}
                </div>}
            </div>
          </div>
          <div className="matrix">
            <table aria-label="필드 기본값 일괄 편집">
              <thead><tr>
                <th>그룹</th><th>필드</th><th>유형</th><th>기존 기본값</th><th>초안 기본값</th><th>저장 영향</th><th>속성</th>
              </tr></thead>
              <tbody>
                {rows.map(({ a, b, item, original, changed }) => (
                  <MatrixRow key={a + "-" + b} a={a} b={b} group={groups[a].id}
                    item={item} original={original} changed={changed}
                    active={a === g && b === i} labels={model.labels}
                    keepEditing={onlyChanged ? keepEditing : undefined}
                    warning={warnings.get(item.field.id)} choose={choose} setDefault={setDefault} />
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p role="status">일치하는 필드가 없습니다.</p>}
        </nav>
        <div className="layout" id="field-properties">
          {entry && (
            <section className="form" tabIndex={-1} ref={form} aria-label="필드 속성">
              <div className="tools">
                <h2>
                  {model.labels[field.label] || field.id || "새 필드"} <code>{field.id}</code>
                </h2>
                <button onClick={() => {
                  const nav = matrix.current;
                  (nav.querySelector(".row[aria-pressed=true]") ?? nav.querySelector("input")).focus();
                }}>목록으로</button>
                {!repeat && !entry.reason && (
                  <>
                    {fresh && (
                      <button
                        onClick={() => {
                          edit((list) => list.splice(i, 1));
                          select(Math.max(0, i - 1));
                        }}
                      >
                        추가 취소
                      </button>
                    )}
                    {[-1, 1].map((by) => (
                      <button
                        key={by}
                        disabled={!items[i + by] || !!items[i + by].reason}
                        onClick={() => move(by)}
                      >
                        {by < 0 ? "위로" : "아래로"}
                      </button>
                    ))}
                  </>
                )}
              </div>
              {entry.reason ? (
                <p>{entry.reason} · 읽기 전용</p>
              ) : (
                <>
                  {repeat && (
                    <p className="column-scope">
                      <strong>{groups[g].id}의 모든 행에 적용됩니다.</strong>
                      <br />열 정의만 바뀌며 저장된 행 데이터는 수정하지 않습니다.
                    </p>
                  )}
                  {fresh ? (
                    <div className="inputs">
                      {input("id", "필드 ID")}
                      <Input
                        title="바인딩 키"
                        value={field.binding.key}
                        set={(v) => edit((_, f) => (f.binding.key = v))}
                      />
                      <Input
                        title="저장 경로 (단일 키)"
                        value={field.binding.path[0]}
                        set={(v) => edit((_, f) => (f.binding.path = [v]))}
                      />
                    </div>
                  ) : (
                    <p className="binding">
                      {field.type} · {repeat ? "열 바인딩" : "바인딩"}{" "}
                      <code>
                        {field.binding.key} → {repeat && <>{groups[g].storage.rows}[행 키] → </>}
                        {JSON.stringify(field.binding.path)}
                      </code>
                      {repeat && (
                        <>
                          <br />
                          순서 저장 경로 <code>{groups[g].storage.order}</code>
                          {field.when && (
                            <>
                              {" "}
                              · 표시 조건 <code>{field.when.key}</code>
                            </>
                          )}
                        </>
                      )}
                    </p>
                  )}
                  <div className={field.type === "number" ? "inputs numeric" : "inputs"}>
                    {label(field.label, (v) => edit((_, f) => (f.label = v)))}
                    {field.type === "number" && input("min", "최솟값", "number")}
                    <label>
                      기본값
                      <DefaultControl field={field} title="기본값" set={v => setDefault(g, i, v)} />
                    </label>
                    {field.type === "number" && input("max", "최댓값", "number")}
                    {field.type === "text" && input("maxLength", "최대 길이", "number")}
                  </div>
                  {field.type === "number" &&
                    Number.isFinite(field.min) &&
                    Number.isFinite(field.max) &&
                    field.min < field.max &&
                    (!field.integer || Math.ceil(field.min) < Math.floor(field.max)) && (
                      <input
                        type="range"
                        aria-label="기본값 조절"
                        min={field.integer ? Math.ceil(field.min) : field.min}
                        max={field.integer ? Math.floor(field.max) : field.max}
                        step={field.integer ? 1 : "any"}
                        value={field.default ?? field.min}
                        onChange={(e) => edit((_, f) => (f.default = e.target.valueAsNumber))}
                      />
                    )}
                  {["number", "text"].includes(field.type) && (
                    <label className="flag">
                      <input
                        type="checkbox"
                        checked={!!field[field.type === "number" ? "integer" : "required"]}
                        onChange={(e) =>
                          edit(
                            (_, f) =>
                              (f[f.type === "number" ? "integer" : "required"] = e.target.checked),
                          )
                        }
                      />
                      {field.type === "number" ? "정수만 허용" : "필수 입력"}
                    </label>
                  )}
                  {field.options && (
                    <section className="choices" aria-label="선택지">
                      <div className="heading">
                        <h2>선택지</h2>
                        {!entry.fixedOptions && (
                          <button onClick={() => changeOptions()}>+ 선택지</button>
                        )}
                      </div>
                      {entry.fixedOptions && (
                        <p>행 사이에 주석이 있어 개수와 순서는 코드에서 변경하세요.</p>
                      )}
                      {field.options.map((option, n) => (
                        <div className="inputs choice" key={n}>
                          <Input
                            title={"선택값 " + (n + 1)}
                            value={option.value}
                            set={(v) => edit((_, f) => (f.options[n].value = v))}
                          />
                          {label(
                            option.label,
                            (v) => edit((_, f) => (f.options[n].label = v)),
                            "선택지 번역 키 " + (n + 1),
                          )}
                          {!entry.fixedOptions && (
                            <div className="actions">
                              <button
                                aria-label={`선택지 ${n + 1} 위로`}
                                disabled={!n}
                                onClick={() => changeOptions(n, -1)}
                              >
                                위로
                              </button>
                              <button
                                aria-label={`선택지 ${n + 1} 아래로`}
                                disabled={n === field.options.length - 1}
                                onClick={() => changeOptions(n, 1)}
                              >
                                아래로
                              </button>
                              <button
                                aria-label={`선택지 ${n + 1} 삭제`}
                                disabled={field.options.length === 1}
                                onClick={() => changeOptions(n)}
                              >
                                삭제
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </section>
                  )}
                </>
              )}
            </section>
          )}
          {field && !entry.reason && (
            <Comparison
              field={field}
              before={before}
              impact={impact || undefined}
              restore={() =>
                edit((list) => (list[i] = structuredClone(model.groups[g].items[entry.index])))
              }
            />
          )}
        </div>
      </fieldset>
      <footer ref={review} tabIndex={-1} aria-label="변경 패치">
        {impact && (
          <Impact
            impact={impact}
            groups={groups}
            choose={(a, b) => {
              search("");
              filter(false);
              choose(a, b);
            }}
          />
        )}
        {patch && !impact && (
          <p role="alert">
            저장 영향을 판정하지 못했습니다. 패치 적용 전 원본과 변경된 정의를 dslyx schema diff로
            비교하세요.
          </p>
        )}
        <h3>
          변경 패치 <code>dslyx/definition.mjs</code>
        </h3>
        {patch ? (
          <>
            <p role="status">패치에는 주변 코드도 포함됩니다. 공유 전에 확인하세요.</p>
            <pre>
              {patch.split("\n").map((line, n) => (
                <span
                  key={n}
                  className={
                    n < 3
                      ? "metadata"
                      : line.startsWith("+")
                        ? "plus"
                        : line.startsWith("-")
                          ? "minus"
                          : line.startsWith("@@")
                            ? "hunk"
                            : ""
                  }
                >
                  {line + "\n"}
                </span>
              ))}
            </pre>
          </>
        ) : (
          <p>
            {error
              ? "위의 입력 오류를 해결하면 패치를 검토할 수 있습니다."
              : "필드 속성이나 순서를 수정하면 변경된 코드가 여기에 표시됩니다."}
          </p>
        )}
      </footer>
    </main>
  );
}
const root = createRoot(document.getElementById("app"));
request()
  .then((model) => root.render(<Editor model={model} />))
  .catch((e) =>
    root.render(
      <main>
        <h1>필드 편집</h1>
        <p role="alert">{e.message}</p>
      </main>,
    ),
  );
