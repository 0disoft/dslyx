export function isVisible(when, flags) {
  return !when || (Object.hasOwn(flags, when) && Boolean(flags[when]));
}
