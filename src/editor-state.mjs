export const replayStates = Object.freeze([
  "ready", "readonly", "draft", "failed", "conflict", "invalid", "uncertain",
]);
export const editorStates = Object.freeze([...replayStates, "saving", "unavailable"]);

export function editorState(view) {
  if (view.status !== "ready") return "unavailable";
  if (!view.writable) return "readonly";
  if (view.pending) return "saving";
  if (view.uncertain) return "uncertain";
  if (view.conflict) return "conflict";
  if (view.failure) return "failed";
  if (Object.keys(view.errors ?? {}).length) return "invalid";
  return view.changes.length ? "draft" : "ready";
}
