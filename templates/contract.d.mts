// Type-only entry point. The project's JS definition is the source of truth.
import type { categories, messages } from "../definition.mjs";

type CommonKey = __COMMON_KEYS__;
type Dictionaries = typeof messages;
export type MessageKey =
  | CommonKey
  | ({
      [L in keyof Dictionaries]: keyof Dictionaries[L];
    }[keyof Dictionaries] &
      string);

type Option = { value: string; label: MessageKey };
type Ref = { key: string; row?: string };
type Named = { id: string; label: MessageKey; description?: MessageKey; when?: Ref };
type Item = Named & { restorable?: boolean; secret?: boolean; masked?: boolean; binding: Ref & { path: readonly [string, ...string[]] } } & (
    | { type: "toggle"; default: boolean }
    | { type: "number"; default: number; min?: number; max?: number; integer?: boolean }
    | { type: "text"; default: string; maxLength?: number; required?: boolean }
    | { type: "select"; default: string; options: readonly [Option, ...Option[]] }
  );
export type Category = Named & { restorable?: boolean; repeat?: { rows: string; order: string }; items: readonly Item[] };

type Group = Extract<(typeof categories)[number], { repeat: unknown }>;
type DynamicId = Group["items"][number]["id"];
type Field = (typeof categories)[number]["items"][number];
export type FieldId = Field["id"];
export type Choice<Id extends FieldId> =
  Extract<Field, { id: Id }> extends {
    options: readonly { value: infer V }[];
  }
    ? V
    : never;
export type Values = {
  [F in Field as F["id"]]: F["type"] extends "toggle"
    ? boolean
    : F["type"] extends "number"
      ? number
      : F["type"] extends "select"
        ? Choice<F["id"]>
        : string;
};

export type Target<K extends FieldId = FieldId> = {
  [I in K]: { namespace: string } & Pick<Extract<Field, { id: I }>["binding"], "key"> &
    (I extends DynamicId
      ? { row: string }
      : Extract<Field, { id: I }>["binding"] extends { row: infer R }
        ? { row: R }
        : { row?: never });
}[K];
export type Setting = { [K in FieldId]: [target: Target<K>, value: Values[K]] }[FieldId];
type Outcome = "applied" | "refused" | "unknown";
type RowEditor = [Group] extends [never]
  ? {}
  : {
      target<K extends DynamicId>(id: K, row: string): Target<K>;
      rows(group: Group["id"]): readonly { key: string; removable: boolean }[];
      addRow(group: Group["id"], before?: string): string;
      moveRow(group: Group["id"], key: string, before?: string): void;
      removeRow(group: Group["id"], key: string): void;
    };
export type SettingsEditor = RowEditor & {
  target<K extends Exclude<FieldId, DynamicId>>(id: K): Target<K>;
  read<T extends Target>(
    target: T,
  ): { [K in FieldId]: T extends Target<K> ? Values[K] : never }[FieldId] | undefined;
  set(...args: Setting): Promise<Outcome> | undefined;
  unset(target: Target): Promise<Outcome> | undefined;
};
export type Translator = {
  t(key: MessageKey, params?: Record<string, unknown>): string;
};
export type ValidDefaults = readonly {
  items: readonly { [K in FieldId]: { id: K; default: Values[K] } }[FieldId][];
}[];
