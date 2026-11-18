import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/**
 * Where the engine keeps its cache (OSV responses, the last verified feed bundle). Always on the
 * user's machine and never inside a repository. ZDH_CACHE_DIR wins; otherwise the OS cache
 * directory plus `zero-day-hat`.
 */
export function cacheDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  if (env.ZDH_CACHE_DIR) return env.ZDH_CACHE_DIR;
  let base: string;
  if (platform === "darwin") base = join(home, "Library", "Caches");
  else if (platform === "win32") base = env.LOCALAPPDATA || join(home, "AppData", "Local");
  // The XDG spec says to ignore a relative path.
  else base = env.XDG_CACHE_HOME && isAbsolute(env.XDG_CACHE_HOME) ? env.XDG_CACHE_HOME : join(home, ".cache");
  return join(base, "zero-day-hat");
}
