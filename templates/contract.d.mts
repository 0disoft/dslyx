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
type Named = { id: string; label: MessageKey; description?: MessageKey; when?: string };
type Item = Named &
  (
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

// A union of argument pairs keeps IDs and values correlated even for union IDs.
export type Setting = { [K in FieldId]: [id: K, value: Values[K]] }[FieldId];
export type SettingsEditor = {
  set(...args: Setting): Promise<boolean> | undefined;
  unset(id: FieldId): Promise<boolean> | undefined;
};
export type Translator = {
  t(key: MessageKey, params?: Record<string, unknown>): string;
};
export type ValidDefaults = readonly {
  items: readonly { [K in FieldId]: { id: K; default: Values[K] } }[FieldId][];
}[];
