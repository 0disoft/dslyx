declare global {
  interface Window {
    __dslyxPeer?: (input: { field: string; row?: string; value: string | boolean | number }) => Promise<boolean>;
    __dslyxReplay?: () => {
      state: string;
      revision: number;
      changes: number;
      requests: number;
      operations: number;
      values: Record<string, unknown>;
      overrides: string[];
      orders: Record<string, string[]>;
      restores: (string | null)[];
      staged: string[];
      review: string[];
    };
  }
}
export {};
