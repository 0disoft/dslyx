import type * as React from "react";

export type SelectProps = {
  className?: string;
  value: string | null | undefined;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  onChange(value: string): void;
} & ({ "aria-label": string; id?: string } | { id: string; "aria-label"?: string });
export function renderSelect(
  react: Pick<typeof React, "createElement">,
  props: SelectProps,
): ReturnType<typeof React.createElement>;
