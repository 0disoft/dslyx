declare global {
  interface Window {
    __dslyxReplay?: () => {
      state: string;
      revision: number;
      changes: number;
      requests: number;
      operations: number;
      values: Record<string, unknown>;
      overrides: string[];
    };
  }
}
export {};
