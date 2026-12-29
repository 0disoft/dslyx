declare global {
  interface Window {
    __ModuleLoader__: { load(spec: object): unknown };
    __dslyxCompat: {
      loads: number;
      disposals: number;
      errors: string[];
      items: {
        generation: number;
        index: number;
        slot: string;
        id: string;
        count(): number;
        label(): string;
      }[];
    };
  }
}
export {};
