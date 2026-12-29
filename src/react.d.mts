export { renderSelect, type SelectProps } from "./select.mjs";
import type * as React from "react";
import type { LanguageStore, LanguageState } from "./i18n.mjs";
import type { Editor, EditorState, Target } from "./settings.mjs";
import type { Page, Category, Item } from "./pages.mjs";
import type { SlotContext } from "./host.mjs";
type Component<P> = React.FunctionComponent<P>;
type WithStore = { store: LanguageStore };
type Locate = (id: string) => (() => void) | undefined;
interface Options {
  flags?: Record<string, unknown>;
  renderItem?: (
    input: WithStore & { item: Item; category: Category; controlId: string },
  ) => React.ReactNode;
  actions?: (input: WithStore & { page: Page; locate: Locate }) => React.ReactNode;
}
export function createLanguageUI(react: typeof React): {
  useLanguage(store: LanguageStore): LanguageState;
  LanguagePicker: Component<WithStore & { label?: string; className?: string }>;
};
export function createSettingsUI(react: typeof React): {
  SettingsPage: Component<WithStore & Options & { page: Page; version?: string }>;
  registerPages(
    ctx: SlotContext,
    config: WithStore & {
      pages: readonly Page[];
      version?: string;
      expand?: (category: Category) => Category;
      options?: (page: Page) => Options;
    },
  ): void;
};
export function createFormUI(react: typeof React): {
  useEditor(editor: Editor): EditorState;
  Field: Component<
    WithStore & {
      target: Target;
      controlId: string;
      editor: Editor;
      render?: (
        input: WithStore & {
          value: unknown;
          props: React.InputHTMLAttributes<HTMLInputElement>;
          set: (value: unknown) => void;
        },
      ) => React.ReactNode;
    }
  >;
  Review: Component<WithStore & { editor: Editor; locate?: Locate; conflictReview?: boolean }>;
};
