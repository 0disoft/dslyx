type Values = Record<string, unknown>;
export type FieldDef = {
  id: string;
  label?: string;
  when?: string;
  validate?: (value: unknown) => string | undefined;
} & (
  | { type: "text"; required?: boolean; maxLength?: number }
  | { type: "number"; min?: number; max?: number; integer?: boolean }
  | { type: "toggle" | "custom" }
  | { type: "select"; options: readonly { value: string; label: string }[] }
);
export type Operation = { path: [string] } & ({ op: "set"; value: unknown } | { op: "unset" });
export interface Snapshot {
  status: string;
  revision: number;
  value: Values;
  user?: Values;
  base?: Values;
  writable: boolean;
}
export interface Form {
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;
  mutate(operations: Operation[], revision: number): Promise<boolean>;
}
export type Ready = Snapshot & { status: "ready" };
type Result = { ok: true; snapshot: Ready } | { ok: false; snapshot?: Ready };
export function callbackForm(
  initial: Ready,
  write: (operations: Operation[], revision: number) => Result | Promise<Result>,
): Form & { accept(next: Ready): boolean };
export type Mode = "immediate" | "staged";
export interface EditorState {
  mode: Mode;
  values: Values;
  errors: Record<string, string>;
  changes: { id: string; before: unknown; after: unknown; inherit: boolean }[];
  revision: number | undefined;
  currentRevision: number;
  overrides: string[];
  writable: boolean;
  conflict: boolean;
  pending: boolean;
  status: string;
  failure?: { id: string | null; code: "refused" | "failed" };
  canSave: boolean;
}
export interface Editor {
  fields: ReadonlyMap<string, FieldDef>;
  getSnapshot(): EditorState;
  subscribe(listener: () => void): () => void;
  set(id: string, value: unknown): Promise<boolean> | undefined;
  unset(id: string): Promise<boolean> | undefined;
  save(): Promise<boolean>;
  discard(): void;
  rebase(reviewedRevision: number): boolean;
  dispose(): void;
}
export function createEditor(options: { form: Form; fields: readonly FieldDef[]; mode?: Mode }): Editor;
