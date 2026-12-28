export interface Item {
  id: string;
  label: string;
  display?: string;
  description?: string;
  when?: string;
}
export interface Category extends Item {
  items: readonly Item[];
}
export interface Page extends Item {
  categories: readonly Category[];
}
export function definePages<T extends readonly Page[]>(pages: T): T;
export function visibleCategories(page: Page, flags?: Record<string, unknown>): Category[];
export function searchItems(
  categories: readonly Category[],
  query: string,
  translate: (key: string) => string,
): { category: Category; item: Item }[];
export function moveIndex(key: string, index: number, count: number): number;
