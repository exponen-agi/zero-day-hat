import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { OsvRecord } from "../types.ts";

export interface OsvClientOptions {
  /** Directory for cached responses. A cache on the user's machine, never part of a repo. */
  cacheDir: string;
  fetch?: typeof fetch;
  /** Never touch the network. Cached data is used whatever its age. */
  offline?: boolean;
  /** Cached entries older than this are refreshed when the network is available. */
  maxAgeMs?: number;
  baseUrl?: string;
}

interface Cached<T> {
  fetched_at: string;
  data: T;
}

export interface VulnResult {
  record: OsvRecord;
  fetched_at: string;
  /** True when the entry is older than maxAgeMs and could not be refreshed. */
  stale: boolean;
}

export interface PackageResult {
  vulns: OsvRecord[];
  fetched_at: string;
  stale: boolean;
}

export interface OsvClient {
  getVuln(id: string): Promise<VulnResult>;
  /** Every advisory OSV holds for a package. Only the ecosystem and name are sent, no version. */
  queryPackage(ecosystem: string, name: string): Promise<PackageResult>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function createOsvClient(options: OsvClientOptions): OsvClient {
  const { cacheDir, offline = false, maxAgeMs = DAY_MS, baseUrl = "https://api.osv.dev" } = options;
  const fetchFn = options.fetch ?? fetch;

  async function request(path: string, body?: unknown): Promise<any> {
    const res = await fetchFn(
      `${baseUrl}${path}`,
      body === undefined
        ? undefined
        : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    );
    if (!res.ok) throw new Error(`OSV ${path} returned HTTP ${res.status}`);
    return res.json();
  }

  async function cached<T>(file: string, what: string, load: () => Promise<T>) {
    let hit: Cached<T> | undefined;
    try {
      hit = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      // no cache entry yet
    }
    const fresh = hit !== undefined && Date.now() - Date.parse(hit.fetched_at) <= maxAgeMs;
    if (hit && (fresh || offline)) return { data: hit.data, fetched_at: hit.fetched_at, stale: !fresh };
    if (offline) throw new Error(`${what}: offline and no cached copy`);
    try {
      const entry: Cached<T> = { fetched_at: new Date().toISOString(), data: await load() };
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(entry));
      return { ...entry, stale: false };
    } catch (err) {
      // A failed lookup must never read as "no advisories". Use the old copy and say it is old,
      // or fail loudly.
      if (hit) return { data: hit.data, fetched_at: hit.fetched_at, stale: true };
      throw new Error(`${what}: ${(err as Error).message}, and no cached copy`);
    }
  }

  return {
    async getVuln(id) {
      const file = join(cacheDir, "vulns", `${encodeURIComponent(id)}.json`);
      const r = await cached<OsvRecord>(file, `OSV advisory ${id}`, () => request(`/v1/vulns/${encodeURIComponent(id)}`));
      return { record: r.data, fetched_at: r.fetched_at, stale: r.stale };
    },
    async queryPackage(ecosystem, name) {
      const file = join(cacheDir, "packages", encodeURIComponent(ecosystem), `${encodeURIComponent(name)}.json`);
      const r = await cached<OsvRecord[]>(file, `OSV advisories for ${ecosystem} package ${name}`, async () => {
        const vulns: OsvRecord[] = [];
        let page_token: string | undefined;
        do {
          const page = await request("/v1/query", { package: { ecosystem, name }, ...(page_token ? { page_token } : {}) });
          vulns.push(...(page.vulns ?? []));
          page_token = page.next_page_token;
        } while (page_token);
        return vulns;
      });
      return { vulns: r.data, fetched_at: r.fetched_at, stale: r.stale };
    },
  };
}
