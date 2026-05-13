import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type Config = {
  spotify: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    redirectUri: string;
    playlistId: string;
  };
  youtube: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    redirectUri: string;
    playlistId: string;
  };
  sync: {
    intervalMs: number;
  };
  webhook: {
    enabled: boolean;
    url: string;
  };
  server: {
    enabled: boolean;
    port: number;
  };
};

/**
 * Load the JSON config file from the project root.
 * @returns Parsed config values.
 */
export async function loadConfig(): Promise<Config> {
  const filePath = join(process.cwd(), "config.json");
  const raw = await readFile(filePath, "utf-8");
  const parsed = JSON.parse(raw) as Config;

  if (!parsed.spotify?.playlistId || !parsed.youtube?.playlistId) {
    throw new Error("Missing playlist IDs in config.json");
  }

  return parsed;
}

/**
 * Persist config.json to disk.
 * @param config Updated config values.
 */
export async function saveConfig(config: Config): Promise<void> {
  const filePath = join(process.cwd(), "config.json");
  const raw = JSON.stringify(config, null, 2);
  await writeFile(filePath, `${raw}\n`, "utf-8");
}
