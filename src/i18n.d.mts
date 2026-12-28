export type Language = "en" | "zh" | "ko" | "ja" | "es" | "fr" | "de" | "ru" | "pt" | "hi";
export interface LanguageInfo {
  id: Language;
  label: string;
}
export const languages: readonly LanguageInfo[];
export const common: Readonly<Record<Language, Readonly<Record<string, string>>>>;
export interface LanguageState {
  readonly preference: Language | "auto";
  readonly locale: Language;
  readonly source: "plugin" | "host" | "browser" | "default";
}
export interface LanguageStore {
  t(id: string, params?: Record<string, unknown>): string;
  setLanguage(id: string): void;
  getSnapshot(): LanguageState;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}
interface Host {
  getLocale(): { active: string; locales: readonly { id: string }[] };
  subscribe(listener: () => void): () => void;
  addLanguage(language: LanguageInfo & { fallback: "en" }): () => void;
}
export function createI18n(options: {
  pluginId: string;
  host?: Host;
  messages?: Partial<Record<Language, Record<string, string>>>;
  aliases?: Record<string, Language>;
  registerLanguages?: boolean;
  storage?: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  } | null;
  browserLanguages?: readonly string[];
}): LanguageStore;
