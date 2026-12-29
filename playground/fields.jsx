import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import "./fields.css";

async function request(draft) {
  const response = await fetch(
    "/fields.json",
    draft
      ? {
          method: "POST",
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
function Editor({ model }) {
  const [groups, update] = useState(model.groups),
    [g, group] = useState(0),
    [i, select] = useState(0);
  const [result, show] = useState({}),
    [busy, wait] = useState(false);
  const { items, repeat } = groups[g],
    entry = items[i],
    field = entry?.field,
    fresh = entry?.index === null;
  const patch = result.groups === groups ? result.patch : "";
  const draft = { groups, hash: model.hash };
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        request({ groups, hash: model.hash })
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
      clearTimeout(timer);
    };
  }, [groups, model]);
  function edit(fn) {
    const next = structuredClone(groups);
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
    select(items.length);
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
  return (
    <main>
      <header>
        <div>
          <strong>dslyx / Playground</strong>
          <h1>
            필드 편집 <small>실험 기능</small>
          </h1>
        </div>
        <button
          disabled={busy || groups === model.groups}
          onClick={() => {
            update(model.groups);
            select(0);
          }}
        >
          변경 취소
        </button>
        <button className="primary" disabled={!patch || busy} onClick={download}>
          패치 다운로드
        </button>
      </header>
      <p>
        원본은 저장하지 않습니다. 기존 ID와 저장 경로는 고정됩니다. 새로고침하면 편집 내용이
        사라집니다.
      </p>
      <fieldset disabled={busy}>
        <nav aria-label="카테고리">
          {groups.map((c, n) => (
            <button
              key={c.id}
              aria-pressed={g === n}
              onClick={() => {
                group(n);
                select(0);
              }}
            >
              {c.id} · {c.items.length}
            </button>
          ))}
        </nav>
        <div className="layout">
          <section aria-label="표시 순서">
            {items.map(({ field: f, reason, index }, n) => (
              <button className="row" key={n} aria-pressed={i === n} onClick={() => select(n)}>
                {n + 1}
                <span>{f.id || "새 필드"}</span>
                <small>
                  {reason || f.type}
                  {index === null ? " +" : ""}
                </small>
              </button>
            ))}
            {repeat ? (
              <p>반복 그룹 · 읽기 전용</p>
            ) : (
              <div className="add">
                <h3>필드 추가</h3>
                {Object.keys(initial).map((type) => (
                  <button key={type} onClick={() => add(type)}>
                    + {type}
                  </button>
                ))}
              </div>
            )}
          </section>
          {entry && (
            <section>
              <div className="tools">
                <h2>{field.id || "새 필드"}</h2>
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
                    <p>
                      {field.type} · {field.binding.key} → {JSON.stringify(field.binding.path)}
                    </p>
                  )}
                  <div className="inputs">
                    {label(field.label, (v) => edit((_, f) => (f.label = v)))}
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
                    {field.type === "number" && (
                      <>
                        {input("min", "최솟값", "number")}
                        {input("max", "최댓값", "number")}
                      </>
                    )}
                    {field.type === "text" && input("maxLength", "최대 길이", "number")}
                  </div>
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
        </div>
      </fieldset>
      <footer>
        <h3>dslyx/definition.mjs</h3>
        {result.groups !== groups ? (
          <p role="status">검사 중…</p>
        ) : result.error ? (
          <p role="alert">{result.error}</p>
        ) : patch ? (
          <pre>
            {patch.split("\n").map((line, n) => (
              <span
                key={n}
                className={line.startsWith("+") ? "plus" : line.startsWith("-") ? "minus" : ""}
              >
                {line + "\n"}
              </span>
            ))}
          </pre>
        ) : (
          <p role="status">변경 없음 · 0 B</p>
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
