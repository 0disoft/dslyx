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
type Item = Named & { binding: Ref & { path: readonly [string, ...string[]] } } & (
    | { type: "toggle"; default: boolean }
    | { type: "number"; default: number; min?: number; max?: number; integer?: boolean }
    | { type: "text"; default: string; maxLength?: number; required?: boolean }
    | { type: "select"; default: string; options: readonly [Option, ...Option[]] }
  );
export type Category = Named & { items: readonly Item[] };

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
    (Extract<Field, { id: I }>["binding"] extends { row: infer R } ? { row: R } : { row?: never });
}[K];
export type Setting = { [K in FieldId]: [target: Target<K>, value: Values[K]] }[FieldId];
type Outcome = "applied" | "refused" | "unknown";
export type SettingsEditor = {
  target<K extends FieldId>(id: K): Target<K>;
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
