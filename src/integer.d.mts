export declare function planInteger(
  input: unknown,
  storage: "zod-optional" | "schemastery-volatile",
):
  | { status: "review"; reason: string }
  | {
      status: "ready";
      storage: "zod-optional" | "schemastery-volatile";
      source: string;
      schema: string;
    };
