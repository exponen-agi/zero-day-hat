import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/*
 * Fetching a feed release onto this machine. Downloading never makes a feed trusted: these
 * functions only put three files in a candidate directory. Only `loadFeed`'s verification
 * (signature over the manifest, then bundle hash, then every file hash, then rollback check)
 * decides whether the feed is used. Nothing fetched here is ever executed.
 */

/** The feed repository whose release workflow publishes the signed feed. */
export const FEED_REPO = "exponen-agi/zero-day-hat-feed";

/**
 * The only hosts a download may touch (constitution II). github.com serves the release URL and
 * redirects to the asset host. release-assets.githubusercontent.com is where GitHub redirected
 * release assets when checked on 2026-11-19; objects.githubusercontent.com is the older asset host.
 */
export const FEED_HOSTS: readonly string[] = ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"];

const MANIFEST = "manifest.json";
const SIGNATURE = "manifest.json.sigstore.json";
const KIB = 1024;
/** A bundle is small text; the caps stop a hostile server from filling the disk or memory. */
const LIMITS = { manifest: 1024 * KIB, signature: 1024 * KIB, bundle: 16 * 1024 * KIB };
const MAX_REDIRECTS = 5;

export interface DownloadFeedOptions {
  /** `owner/name` of the feed repository. Defaults to FEED_REPO. */
  repo?: string;
  /** A release tag such as `v0.1.0`, or `latest` for the newest release. */
  tag: string;
  /** Where the candidate is written. Must not exist yet, or be empty. */
  destDir: string;
  fetch?: typeof fetch;
}

/** A candidate directory for `loadFeed`. Not verified. */
export interface FetchedFeed {
  candidateDir: string;
  /** The unverified manifest's feed_version, used only to name the bundle asset. */
  feedVersion: string;
  files: string[];
}

/**
 * The bundle's asset name. The feed's build_bundle.py writes `zero-day-hat-feed-<feed_version>.tar.gz`
 * and release.yml uploads `dist/*` under those names. The manifest is not verified yet, so its
 * feed_version is checked to be a plain file name before it is used as one.
 */
function bundleName(manifestBytes: Uint8Array): { name: string; feedVersion: string } {
  let feedVersion: unknown;
  try {
    feedVersion = JSON.parse(Buffer.from(manifestBytes).toString("utf8")).feed_version;
  } catch {
    throw new Error(`${MANIFEST} is not valid JSON`);
  }
  if (typeof feedVersion !== "string" || !/^[0-9A-Za-z][0-9A-Za-z.+-]*$/.test(feedVersion) || feedVersion.includes("..")) {
    throw new Error(`${MANIFEST} has no usable feed_version: ${JSON.stringify(feedVersion)}`);
  }
  return { name: `zero-day-hat-feed-${feedVersion}.tar.gz`, feedVersion };
}

function emptyDest(destDir: string) {
  let entries: string[];
  try {
    entries = readdirSync(destDir);
  } catch {
    return; // does not exist yet
  }
  if (entries.length > 0) throw new Error(`destination ${destDir} is not empty`);
}

/** Written only once every file is in hand, so a failure leaves nothing behind. */
function writeCandidate(destDir: string, files: [string, Uint8Array][], feedVersion: string): FetchedFeed {
  mkdirSync(destDir, { recursive: true });
  try {
    for (const [name, data] of files) writeFileSync(join(destDir, name), data, { flag: "wx" });
  } catch (err) {
    for (const [name] of files) rmSync(join(destDir, name), { force: true });
    throw err;
  }
  return { candidateDir: destDir, feedVersion, files: files.map(([name]) => name) };
}

/** Throws unless `url` is https on an allowed host, and, on github.com, inside the repo's releases. */
function checkUrl(url: URL, repo: string) {
  const allowed =
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    FEED_HOSTS.includes(url.hostname) &&
    (url.hostname !== "github.com" || url.pathname.startsWith(`/${repo}/releases/`));
  if (!allowed) throw new Error(`feed download to ${url.href} is not allowed`);
}

async function readCapped(res: Response, name: string, limit: number): Promise<Uint8Array> {
  const tooBig = () => new Error(`${name} is larger than ${limit} bytes`);
  const declared = Number(res.headers.get("content-length"));
  if (declared > limit) throw tooBig();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body) {
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > limit) throw tooBig();
      chunks.push(chunk);
    }
  }
  return Buffer.concat(chunks);
}

/**
 * Downloads `manifest.json`, `manifest.json.sigstore.json` and the bundle of one GitHub release
 * of the feed into `destDir`. Redirects are followed by hand so every hop is checked against
 * FEED_HOSTS. The result is a candidate for `loadFeed`, which alone decides whether to trust it.
 */
export async function downloadFeed(options: DownloadFeedOptions): Promise<FetchedFeed> {
  const { repo = FEED_REPO, tag, destDir } = options;
  const fetchFn = options.fetch ?? fetch;
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo) || repo.includes("..")) throw new Error(`repo ${JSON.stringify(repo)} is not owner/name`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(tag) || tag.includes("..")) throw new Error(`tag ${JSON.stringify(tag)} is not a release tag`);
  emptyDest(destDir);
  const base = tag === "latest" ? `https://github.com/${repo}/releases/latest/download/` : `https://github.com/${repo}/releases/download/${tag}/`;

  async function get(name: string, limit: number): Promise<Uint8Array> {
    let url = new URL(base + name);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      checkUrl(url, repo);
      const res = await fetchFn(url.href, { redirect: "manual" });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        url = new URL(location, url);
        continue;
      }
      if (!res.ok) throw new Error(`${name} from ${url.href} returned HTTP ${res.status}`);
      return readCapped(res, name, limit);
    }
    throw new Error(`${name}: more than ${MAX_REDIRECTS} redirects`);
  }

  const manifest = await get(MANIFEST, LIMITS.manifest);
  const { name, feedVersion } = bundleName(manifest);
  // release.yml builds with --feed-version "${GITHUB_REF_NAME#v}".
  if (tag !== "latest" && tag !== `v${feedVersion}`) {
    throw new Error(`${MANIFEST} has feed_version ${feedVersion}, which is not the release tag ${tag}`);
  }
  const signature = await get(SIGNATURE, LIMITS.signature);
  // With `latest`, a release published between requests makes this name miss (404) or the
  // signature fail in loadFeed. Either way the mix is refused, never used.
  const bundle = await get(name, LIMITS.bundle);
  return writeCandidate(destDir, [[MANIFEST, manifest], [SIGNATURE, signature], [name, bundle]], feedVersion);
}

/**
 * The air-gapped path: copies the same three files from a directory the user supplies (for
 * example a release downloaded elsewhere and carried over) into `destDir`. Other files there
 * are ignored. Like downloadFeed, this makes nothing trusted; loadFeed verifies.
 */
export function importFeed(fromDir: string, destDir: string): FetchedFeed {
  emptyDest(destDir);
  const read = (name: string, limit: number) => {
    const path = join(fromDir, name);
    let size: number;
    try {
      const stat = statSync(path);
      if (!stat.isFile()) throw new Error();
      size = stat.size;
    } catch {
      throw new Error(`${path} is missing or not a file`);
    }
    if (size > limit) throw new Error(`${name} is larger than ${limit} bytes`);
    return readFileSync(path);
  };
  const manifest = read(MANIFEST, LIMITS.manifest);
  const signature = read(SIGNATURE, LIMITS.signature);
  const { name, feedVersion } = bundleName(manifest);
  const bundle = read(name, LIMITS.bundle);
  return writeCandidate(destDir, [[MANIFEST, manifest], [SIGNATURE, signature], [name, bundle]], feedVersion);
}
