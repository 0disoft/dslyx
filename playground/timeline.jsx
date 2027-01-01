import { memo, useLayoutEffect, useState, useRef } from "react";
import { appendEvent, limit } from "./diagnostics.mjs";
import "./timeline.css";

const states = {
  ready: "대기",
  readonly: "읽기 전용",
  unavailable: "사용 불가",
  draft: "변경 있음",
  saving: "저장 중",
  conflict: "충돌",
  uncertain: "결과 미확인",
  failed: "저장 실패",
  invalid: "입력 오류",
};
const results = {
  accepted: "수락 (true)",
  refused: "거부 (false)",
  unknown: "반환값 미확인",
  rejected: "비동기 예외",
  exception: "호출 예외",
};
function describe(row) {
  switch (row.kind) {
    case "editor":
      return states[row.state];
    case "snapshot":
      return "스냅샷";
    case "request":
      return (row.op === "set" ? "설정" : "해제") + " · 대상 " + row.target;
    case "result":
      return results[row.result];
  }
}
function download(rows) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "dslyx-settings-trace.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const EventRow = memo(function EventRow({ row }) {
  return (
    <tr data-kind={row.kind} data-state={row.state ?? row.result}>
      <td>{row.seq}</td>
      <td>+{row.ms} ms</td>
      <td>{row.request ?? "—"}</td>
      <td>{row.kind === "editor" ? "편집기" : "폼"}</td>
      <td>{describe(row)}</td>
      <td>
        {row.requested ?? "—"} → {row.observed ?? "—"}
      </td>
    </tr>
  );
});
export const Timeline = memo(function Timeline({ frame, session, close }) {
  const [rows, setRows] = useState([]);
  const [onlyRequests, filter] = useState(false);
  const body = useRef(null);
  const follows = useRef(true);
  useLayoutEffect(() => {
    function receive({ source, data }) {
      if (
        source !== frame.current?.contentWindow ||
        data?.type !== "dslyx-diagnostic" ||
        data.session !== session
      )
        return;
      setRows((previous) => appendEvent(previous, data.event));
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [frame, session]);
  useLayoutEffect(() => {
    if (follows.current) body.current.scrollTop = body.current.scrollHeight;
  }, [rows, onlyRequests]);
  const latest = rows.findLast((row) => row.request !== undefined);
  const visible = onlyRequests ? rows.filter((row) => row.request !== undefined) : rows;
  const editor = rows.findLast((r) => r.kind === "editor");
  return (
    <div className="timeline" role="region" aria-label="저장 진단" id="settings-trace">
      <div className="trace-tools">
        <strong>저장 기록</strong>
        <span role="status" data-editor={editor?.state}>
          편집기 · {editor ? states[editor.state] : "연결 중"}
        </span>
        {!latest && <span className="latest">저장 요청을 기다리는 중입니다.</span>}
        {latest && (
          <span className="latest" data-result={latest.result}>
            요청 {latest.request} · {describe(latest)} · 버전 {latest.requested ?? "—"} →{" "}
            {latest.observed ?? "—"}
          </span>
        )}
        <span className="trace-count">
          {onlyRequests && `표시 ${visible.length}건 · `}보관 {rows.length} / {limit}건
        </span>
        <div className="trace-buttons">
          <button
            aria-pressed={onlyRequests}
            onClick={() => {
              follows.current = true;
              filter(!onlyRequests);
            }}
          >
            요청·결과만
          </button>
          <button disabled={!rows.length} onClick={() => download(rows)}>
            JSON 내보내기
          </button>
          <button onClick={close}>끄고 지우기</button>
        </div>
      </div>
      <div
        className="trace-log"
        ref={body}
        tabIndex={0}
        role="region"
        aria-label="저장 이벤트 시간순 기록"
        onScroll={({ currentTarget: n }) => {
          follows.current = n.scrollHeight - n.scrollTop - n.clientHeight < 6;
        }}
      >
        <table aria-label="설정 저장 기록">
          <thead>
            <tr>
              <th>순번</th>
              <th>경과</th>
              <th>요청</th>
              <th>구분</th>
              <th>동작 · 결과</th>
              <th>
                버전 <span>요청 → 관찰</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {onlyRequests && !visible.length && (
              <tr>
                <td colSpan={6}>아직 저장 요청이 없습니다. 설정을 바꾸고 적용해 보세요.</td>
              </tr>
            )}
            {visible.map((row) => (
              <EventRow key={row.seq} row={row} />
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {onlyRequests && "JSON은 전체 기록을 포함합니다. "}설정값과 경로는 기록하지 않습니다. 미리보기 전환, 화면·시나리오 변경, 재실행 시 기록이 지워집니다.
      </p>
    </div>
  );
});
