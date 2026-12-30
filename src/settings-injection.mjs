export const settingsPlugin = "@deepseek-ai/dsh-client-ui-settings";

export function hasSettingsPlugin(pkg) {
  const inject = pkg?.dsh?.client?.inject;
  return Array.isArray(inject) && inject.includes(settingsPlugin);
}

export function requiresSettingsPlugin(surfaces) {
  return surfaces.some((row) => row.kind === "settings");
}
