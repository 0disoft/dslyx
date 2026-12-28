type Values = Record<string, unknown>;
export type FieldDef = {
  restorable?: boolean;
  secret?: boolean;
  masked?: boolean;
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
export type FlatOperation = { path: [string] } & ({ op: "set"; value: unknown } | { op: "unset" });
export interface Snapshot {
  status: string;
  revision: number;
  value: Values;
  user?: Values;
  base?: Values;
  writable: boolean;
}
export interface FlatForm {
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;
  mutate(operations: FlatOperation[], revision: number): Promise<boolean>;
}
export type Ready = Snapshot & { status: "ready" };
type Result = { ok: true; snapshot: Ready } | { ok: false; snapshot?: Ready };
export function flatCallbackForm(
  initial: Ready,
  write: (operations: FlatOperation[], revision: number) => Result | Promise<Result>,
): FlatForm & { accept(next: Ready): boolean };
export interface Ref {
  key: string;
  row?: string;
}
export interface Target extends Ref {
  namespace: string;
}
export interface Binding extends Ref {
  path: readonly [string, ...string[]];
}
export type BoundField = FieldDef & { binding: Binding };
export type Operation = { target: Target; path: [string, ...string[]] } & (
  { op: "set"; value: unknown } | { op: "unset" }
);
export type Outcome = "applied" | "refused" | "unknown";
export type Request = { revision: number; operations: Operation[] };
export type Form = Adapter;
export interface Adapter {
  subscribe(listener: () => void): () => void;
  getSnapshot(): {
    status: string;
    revision?: number;
    value: unknown;
    user?: unknown;
    base?: unknown;
    writable: boolean;
  };
  namespace: string;
  commit(request: Request): Promise<Outcome>;
}
export function hostForm(
  namespace: string,
  form: {
    getSnapshot(): {
      status: string;
      revision?: number;
      value: unknown;
      user?: unknown;
      base?: unknown;
      writable: boolean;
    };
    subscribe(listener: () => void): () => void;
    mutate(
      operations: { path: string[]; op: "set" | "unset"; value?: unknown }[],
      revision: number,
    ): Promise<boolean>;
  },
): Adapter;
export function adaptFlatForm(namespace: string, form: FlatForm): Adapter;
export function callbackForm(
  namespace: string,
  initial: Ready,
  write: (
    request: Request,
  ) => { outcome: Outcome; snapshot?: Ready } | Promise<{ outcome: Outcome; snapshot?: Ready }>,
): Adapter & { accept(next: Ready): boolean };
export type Mode = "immediate" | "staged";
export interface FlatState {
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
export interface FlatEditor {
  fields: ReadonlyMap<string, FieldDef>;
  getSnapshot(): FlatState;
  subscribe(listener: () => void): () => void;
  set(id: string, value: unknown): Promise<boolean> | undefined;
  unset(id: string): Promise<boolean> | undefined;
  save(): Promise<boolean>;
  discard(): void;
  rebase(reviewedRevision: number): boolean;
  dispose(): void;
}
export function createFlatEditor(options: {
  form: FlatForm;
  fields: readonly FieldDef[];
  mode?: Mode;
}): FlatEditor;

export type ReviewValue = Readonly<{ value: unknown; explicit: boolean }> | null;
export interface ReviewItem {
  readonly id: string;
  readonly row?: string;
  readonly kind:
    "independent" | "field" | "inheritance" | "missing" | "order" | "insert" | "remove";
  readonly initial: ReviewValue;
  readonly draft: ReviewValue;
  readonly latest: ReviewValue;
  readonly required: boolean;
  readonly canKeep: boolean;
  readonly parent?: ReviewItem;
}
export interface RestoreEditor extends ReviewEditor {
  stageRestore(review: EditorState, id: string): boolean;
}
export interface ReviewEditor extends Editor {
  resolveReview(
    review: EditorState,
    decisions: readonly { item: ReviewItem; action: "keep" | "discard" }[],
  ): boolean;
}
export interface EditorState extends Omit<FlatState, "changes" | "failure"> {
  readonly restores?: readonly Readonly<{ id: string; changed: boolean }>[];
  readonly review?: readonly ReviewItem[];
  uncertain: boolean;
  changes: (FlatState["changes"][number] & {
    target: Target;
    initial: unknown;
    overridden: boolean;
  })[];
  failure?: { id: string | null; code: "refused" | "unknown" };
}
export interface RepeatGroup {
  restorable?: boolean;
  id: string;
  label: string;
  repeat: { rows: string; order: string };
  items: readonly (BoundField & { default: unknown })[];
}
export interface RowEditor extends Editor {
  rows(group: string): readonly { key: string; removable: boolean }[];
  addRow(group: string, before?: string): string;
  removeRow(group: string, key: string): void;
  moveRow(group: string, key: string, before?: string): void;
  target(id: string, row?: string): Target;
}
export interface Editor {
  fields: ReadonlyMap<string, BoundField>;
  getSnapshot(): EditorState;
  subscribe(listener: () => void): () => void;
  target(id: string): Target;
  locate(target: Target): string;
  read(target: Target): unknown;
  set(target: Target, value: unknown): Promise<Outcome> | undefined;
  unset(target: Target): Promise<Outcome> | undefined;
  save(): Promise<Outcome>;
  discard(): void;
  rebase(
    review: EditorState,
    decisions: readonly { target: Target; action: "keep" | "discard" }[],
  ): boolean;
  dispose(): void;
}
export function createEditor(options: {
  form: Adapter;
  fields: readonly BoundField[];
  groups: readonly RepeatGroup[];
  mode?: "staged";
}): RowEditor & RestoreEditor;
export function createEditor(options: {
  form: Adapter;
  fields: readonly BoundField[];
  mode?: Mode;
}): RestoreEditor;
