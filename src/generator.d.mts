export declare function createGenerator(directory: string): {
  run(options?: { write?: boolean }): {
    dir: string;
    entry: string | null;
    surfaces: Array<
      { file: string; id: string } & (
        | { kind: "main"; slot: "main" }
        | { kind: "sidebar"; slot: "sidebar.panellist"; label: string; order: number }
        | { kind: "composer"; slot: "conversation.input.right"; label: string; order: number }
        | {
            kind: "settings";
            slot: "settings.section";
            label: string;
            order: number;
            namespace: string;
          }
      )
    >;
    changes: {
      file: string;
      status: "create" | "replace" | "unchanged" | "conflict";
      expected?: string;
    }[];
    blocked: boolean;
    written: number;
    next: string[];
  };
  watch(): { watchFiles: string[]; watchDirs: string[] };
};
