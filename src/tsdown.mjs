// Use on the browser output only. The shell owns React and its JSX runtimes.
export const clientDeps = {
  alwaysBundle: [/^dslyx(?:\/|$)/],
  neverBundle: [/^react(?:-dom)?(?:\/|$)/],
};
