// Reads settings from the environment.
export function loadConfig() {
  return {
    port: Number(process.env.PORT ?? 3000),
  };
}
