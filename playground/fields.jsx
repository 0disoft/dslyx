import { Brand } from "./brand.jsx";
import { createRoot } from "react-dom/client";
import { useEffect, useState, useRef } from "react";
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
  options: "선택지",
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function display(value) {
  if (value === undefined) return "—";
  if (typeof value === "boolean") return value ? "켜짐" : "꺼짐";
  if (Array.isArray(value)) return value.map((o) => o.value + " · " + o.label).join(", ");
  return value === "" ? "빈 문자열" : String(value);
}
function Comparison({ before, field, restore }) {
  return (
    <section className="comparison">
      <div className="tools">
        <h2>값 비교</h2>
        <button disabled={!before || same(before, field)} onClick={restore}>
          이 필드 복원
        </button>
      </div>
      <div className="delta">
        <small>기본값</small>
        <div>
          {display(before?.default)} <span>→</span> <strong>{display(field.default)}</strong>
        </div>
      </div>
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
      <p>
        {!before
          ? "새 필드는 원본에 없습니다."
          : same(before, field)
            ? "원본과 같은 값입니다."
            : "기본값과 제약 변경이 기존 설정에 미칠 영향을 확인하세요."}
      </p>
    </section>
  );
}
function Editor({ model }) {
  const [query, search] = useState("");
  const form = useRef(null);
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
  const term = query.trim().toLowerCase();
  const matches = ({ field: f }) =>
    !term ||
    [f.id, f.type, f.label, model.labels[f.label]].some((v) => v?.toLowerCase().includes(term));
  function choose(a, b) {
    group(a);
    select(b);
    requestAnimationFrame(() => form.current?.focus());
  }
  const patch = result.groups === groups ? result.patch : "";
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
  function edit(fn) {
    const next = groups.slice();
    next[g] = structuredClone(groups[g]);
    fn(next[g].items, next[g].items[i]?.field);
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
    choose(g, items.length);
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
  async function download() {
    wait(true);
    try {
      const data = await request(draft);
      if (data.patch !== patch) throw Error("패치가 달라졌습니다. 새로고침하세요.");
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
  const error = result.groups === groups && result.error;
  let target;
  if (error)
    groups.some((group, a) =>
      group.items.some(({ field: x, index }, b) => {
        if (
          (index === null && (!x.id || !x.label || !x.binding.key || !x.binding.path[0])) ||
          (x.id && error.includes("for " + x.id + ":"))
        ) {
          target = [a, b];
          return true;
        }
        return false;
      }),
    );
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
              update(model.groups);
              select(0);
            }}
          >
            변경 취소
          </button>
          <button onClick={() => (alert.current ?? review.current).focus()}>
            {error ? "오류 확인" : "패치 검토"}
          </button>
          <button className="primary" disabled={!patch || busy} onClick={download}>
            패치 다운로드
          </button>
        </div>
      </div>
      <div className="context">
        <p>
          원본은 바뀌지 않습니다. 기존 ID와 저장 경로는 고정되며 새로고침하면 초안이 사라집니다.
        </p>
        {!error && (
          <span role="status">
            {result.groups !== groups
              ? "검사 중…"
              : patch
                ? "패치 " + new TextEncoder().encode(patch).length + " B"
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
                choose(...target);
              }}
            >
              {groups[target[0]].id} / {groups[target[0]].items[target[1]].field.id || "새 필드"}{" "}
              편집
            </button>
          )}{" "}
          {result.error}
        </div>
      )}
      <fieldset disabled={busy}>
        <div className="layout">
          <nav aria-label="필드 목록">
            <h2>필드 목록</h2>
            <input
              type="search"
              placeholder="이름, ID 또는 유형 검색"
              aria-label="필드 검색"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {groups.map((c, a) => (
              <section key={c.id}>
                <button
                  className="group"
                  aria-pressed={a === g}
                  onClick={() => {
                    search("");
                    group(a);
                    select(0);
                  }}
                >
                  {c.id} · {term ? c.items.filter(matches).length + "/" : ""}
                  {c.items.length}
                </button>
                {c.items.map(
                  (x, b) =>
                    matches(x) && (
                      <button
                        key={b}
                        className="row"
                        aria-pressed={a === g && i === b}
                        onClick={() => choose(a, b)}
                      >
                        <small>{b + 1}</small>
                        <span>
                          {model.labels[x.field.label] || x.field.id || "새 필드"}
                          <code>{x.field.id}</code>
                        </span>
                        <small>
                          {x.reason || x.field.type}
                          {x.index === null
                            ? " +"
                            : x.index !== b || !same(x.field, model.groups[a].items[b].field)
                              ? " •"
                              : ""}
                        </small>
                      </button>
                    ),
                )}
              </section>
            ))}
            {term && !groups.some((c) => c.items.some(matches)) && (
              <p role="status">일치하는 필드가 없습니다.</p>
            )}
            {repeat ? (
              <p>반복 그룹 · 읽기 전용</p>
            ) : (
              <div className="add">
                <h3>
                  필드 추가 <code>{groups[g].id}</code>
                </h3>
                {Object.keys(initial).map((type) => (
                  <button key={type} onClick={() => add(type)}>
                    + {type}
                  </button>
                ))}
              </div>
            )}
          </nav>
          {entry && (
            <section className="form" tabIndex={-1} ref={form} aria-label="필드 속성">
              <div className="tools">
                <h2>
                  {model.labels[field.label] || "새 필드"} <code>{field.id}</code>
                </h2>
                {!entry.reason && (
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
                      {field.type} · 바인딩{" "}
                      <code>
                        {field.binding.key} → {JSON.stringify(field.binding.path)}
                      </code>
                    </p>
                  )}
                  <div className={field.type === "number" ? "inputs numeric" : "inputs"}>
                    {label(field.label, (v) => edit((_, f) => (f.label = v)))}
                    {field.type === "number" && input("min", "최솟값", "number")}
                    {field.type === "toggle" ? (
                      <label>
                        기본값
                        <select
                          value={String(field.default)}
                          onChange={(e) => edit((_, f) => (f.default = e.target.value === "true"))}
                        >
                          <option value="true">켜기</option>
                          <option value="false">끄기</option>
                        </select>
                      </label>
                    ) : (
                      input("default", "기본값", field.type === "number" ? "number" : "text")
                    )}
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
                  {field.options?.map((option, n) => (
                    <div className="inputs" key={n}>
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
                    </div>
                  ))}
                  {fresh && field.options && (
                    <>
                      <button
                        onClick={() => edit((_, f) => f.options.push({ value: "", label: "" }))}
                      >
                        + 선택지
                      </button>
                      <button
                        disabled={field.options.length === 1}
                        onClick={() => edit((_, f) => f.options.pop())}
                      >
                        마지막 선택지 제거
                      </button>
                    </>
                  )}
                </>
              )}
            </section>
          )}
          {field && !entry.reason && (
            <Comparison
              field={field}
              before={before}
              restore={() => edit((list) => (list[i].field = structuredClone(before)))}
            />
          )}
        </div>
      </fieldset>
      <footer ref={review} tabIndex={-1} aria-label="변경 패치">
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
