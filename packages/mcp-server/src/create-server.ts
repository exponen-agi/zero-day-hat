import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import * as z from "zod/v4";
import {
  buildFingerprint,
  cachedAdvisory,
  createOsvClient,
  explainFinding,
  feedVerifierFromEnv,
  findFinding,
  FindingNotFoundError,
  joinedOverlay,
  loadFeed,
  loadLastScan,
  parseOverlays,
  proposeFix,
  relatedFindings,
  saveLastScan,
  scan,
  type FeedStatus,
  type Overlay,
  type Verifier,
} from "@zero-day-hat/engine";

export interface ServerOptions {
  /** Default repository for every tool, and the base a relative `path` is resolved against. */
  cwd: string;
  /** The engine cache (OSV responses, stored feed, saved scans), as cacheDir() returns it. */
  cacheRoot: string;
  /** For tests. Only the OSV client in scan uses it; explain_finding and propose_fix never fetch. */
  fetch?: typeof fetch;
  /** A feed older than this gets a staleness warning. Default 48. zdh-mcp sets it from ZDH_FEED_MAX_AGE_HOURS. */
  maxFeedAgeHours?: number;
  /** For tests. Defaults to the verifier configured by the ZDH_FEED_* environment variables and the pinned Sigstore trust root. */
  verifier?: () => Verifier;
}

/**
 * The maximum feed age in hours: $ZDH_FEED_MAX_AGE_HOURS, else 48 (the default of the CLI's
 * --max-feed-age-hours). A value that is not a non-negative number throws, as the CLI refuses one.
 */
export function maxFeedAgeFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = env.ZDH_FEED_MAX_AGE_HOURS;
  if (raw === undefined || raw === "") return 48;
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours < 0) throw new Error(`ZDH_FEED_MAX_AGE_HOURS must be a number of hours, got "${raw}"`);
  return hours;
}

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const ENGINE_VERSION: string = read("../../engine/package.json").version;
const SERVER_VERSION: string = read("../package.json").version;

const unverified = (failure: string): FeedStatus => ({
  version: null,
  signature_verified: false,
  signer: null,
  generated_at: null,
  age_hours: null,
  tiers: null,
  min_engine_version: null,
  engine_compatible: false,
  failure,
  warnings: [],
});

interface StoredFeed {
  status: FeedStatus;
  /** Overlays of the stored feed. Empty unless its signature checked out again. */
  overlays: Overlay[];
  warnings: string[];
}

/**
 * The stored feed, verified again offline against the pinned trust root on every call. Overlays
 * are passed on only when the status says verified (FR-005).
 */
async function storedFeed(root: string, maxAgeHours: number, verifier: () => Verifier): Promise<StoredFeed> {
  if (!existsSync(join(root, "feed", "verified"))) return { status: unverified("no feed: none is stored in the cache"), overlays: [], warnings: [] };
  let v: Verifier;
  try {
    v = verifier();
  } catch (err) {
    // A bad ZDH_FEED_* setting means no feed is checked, so none is used. Never a silent fallback.
    return { status: unverified(`signature verification is not configured: ${(err as Error).message}`), overlays: [], warnings: [] };
  }
  const loaded = await loadFeed({ cacheDir: root, verifier: v, maxAgeHours, engineVersion: ENGINE_VERSION });
  if (!loaded.status.signature_verified) return { status: loaded.status, overlays: [], warnings: [] };
  const parsed = parseOverlays(loaded.files);
  return { status: loaded.status, overlays: parsed.overlays, warnings: parsed.refused.map((r) => r.reason) };
}

const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => void;
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validFingerprint = ajv.compile(read("../../../schemas/fingerprint.schema.json"));

class ToolError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const ok = (output: object): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
  structuredContent: output as Record<string, unknown>,
});

/** Every failure is an error result with a stable code (contracts/mcp-tools.md). */
async function run(handler: () => Promise<object>): Promise<CallToolResult> {
  try {
    return ok(await handler());
  } catch (err) {
    const code = err instanceof FindingNotFoundError || err instanceof ToolError ? err.code : "ERROR";
    const error = { code, message: (err as Error).message };
    return { ...ok(error), isError: true };
  }
}

const findingInput = z.object({
  id: z.string().describe("Finding ID, as returned by scan"),
  path: z.string().optional().describe("Repository root whose last scan holds the finding (default: server working directory)"),
});

/** The Zero-Day Hat MCP server: the four v0.1 tools of contracts/mcp-tools.md over the engine. */
export function createServer(options: ServerOptions): McpServer {
  const { cwd, cacheRoot: root, maxFeedAgeHours = 48, verifier = feedVerifierFromEnv } = options;
  const feed = () => storedFeed(root, maxFeedAgeHours, verifier);
  const server = new McpServer({ name: "zero-day-hat", version: SERVER_VERSION });

  server.registerTool(
    "scan",
    {
      description:
        "Scan a repository's lockfiles against OSV and return every finding, dropped ones included, each with a reason per stage. Writes nothing to the repository; only package ecosystems and names leave the machine.",
      inputSchema: z.object({
        path: z.string().optional().describe("Repository root (default: server working directory)"),
        fingerprint: z.record(z.string(), z.unknown()).optional().describe("A fingerprint.schema.json instance, instead of path"),
        include_dropped: z.boolean().default(true).describe("false lists surfaced and watch findings only; the summary still counts every finding"),
      }),
    },
    ({ path, fingerprint, include_dropped }) =>
      run(async () => {
        if (path !== undefined && fingerprint !== undefined) throw new ToolError("ERROR", "give path or fingerprint, not both");
        if (fingerprint !== undefined && !validFingerprint(fingerprint)) {
          throw new ToolError("ERROR", `fingerprint does not match schemas/fingerprint.schema.json: ${ajv.errorsText(validFingerprint.errors)}`);
        }
        const { status, overlays, warnings } = await feed();
        const osv = createOsvClient({ cacheDir: join(root, "osv"), fetch: options.fetch });
        const repoPath = fingerprint === undefined ? resolve(cwd, path ?? ".") : undefined;
        const result = await scan(
          repoPath === undefined
            ? { fingerprint: fingerprint as unknown as Parameters<typeof scan>[0]["fingerprint"], osv, feed: status, overlays }
            : { path: repoPath, osv, feed: status, overlays },
        );
        result.warnings.push(...warnings);
        if (repoPath !== undefined && result.findings.length === 0) {
          // Contract: LOCKFILE_INVALID only when no lockfile could be read at all. The engine reports
          // an unreadable lockfile as a problem with this wording (fingerprint/index.ts).
          const { fingerprint: built, problems } = buildFingerprint(repoPath);
          const unreadable = problems.filter((p) => p.message.startsWith("Lockfile could not be read"));
          if (built.dependencies.length === 0 && unreadable.length > 0) {
            throw new ToolError("LOCKFILE_INVALID", unreadable.map((p) => `${p.file}: ${p.message}`).join("; "));
          }
        }
        let saved = false;
        if (repoPath !== undefined) {
          // Kept in the cache for explain_finding and propose_fix, dropped findings included (constitution IV).
          try {
            saveLastScan(root, repoPath, result);
            saved = true;
          } catch (err) {
            result.warnings.push(`the scan result could not be saved, so explain_finding and propose_fix cannot use it: ${(err as Error).message}`);
          }
        } else {
          result.warnings.push("this scan was built from a fingerprint, not a repository path, so it was not saved: explain_finding and propose_fix cannot use its findings");
        }
        if (include_dropped) return result;
        const n = result.summary.dropped;
        const them = n === 1 ? "it" : "them";
        const where = saved ? `the saved scan keeps ${them} with the reasons, and explain_finding works on ${them}` : `call scan with include_dropped true to see ${them}`;
        return {
          ...result,
          findings: result.findings.filter((f) => f.disposition !== "dropped"),
          warnings: [...result.warnings, `${n} dropped finding${n === 1 ? " is" : "s are"} not listed (include_dropped is false); ${where}`],
        };
      }),
  );

  /** The finding from the last saved scan of `path`. Throws FindingNotFoundError. */
  const lookup = (id: string, path: string | undefined) => {
    const repoPath = resolve(cwd, path ?? ".");
    const saved = loadLastScan(root, repoPath)?.result ?? null;
    return { repoPath, finding: findFinding(saved, id), findings: saved?.findings ?? [] };
  };
  // Both read offline from the cache that scan filled: neither calls the network.
  const osvCacheDir = join(root, "osv");

  server.registerTool(
    "explain_finding",
    {
      description:
        "Explain one finding from the last scan: advisory fields, each stage's status and reason, overlay evidence, exploit status, and the limits of the analysis. Reads local caches only.",
      inputSchema: findingInput,
    },
    ({ id, path }) =>
      run(async () => {
        const { finding } = lookup(id, path);
        const { status, overlays } = await feed();
        return explainFinding(finding, { osvCacheDir, overlays, feed_version: status.version });
      }),
  );

  server.registerTool(
    "propose_fix",
    {
      description:
        "Propose a fix for one finding from the last scan, as a dry run: a unified diff that is not applied, a test plan and mitigations. Writes nothing, runs nothing, contacts no host. Applying it needs the user's approval.",
      inputSchema: findingInput,
    },
    ({ id, path }) =>
      run(async () => {
        const { repoPath, finding, findings } = lookup(id, path);
        const { status, overlays } = await feed();
        const record = (await cachedAdvisory(osvCacheDir, finding))?.record ?? null;
        const related = await relatedFindings(findings, finding, osvCacheDir);
        return proposeFix(finding, repoPath, record, { overlay: joinedOverlay(finding, overlays, status.version), related });
      }),
  );

  server.registerTool(
    "feed_status",
    {
      description: "Report the feed in use: version, whether its signature was verified, age, the maximum age allowed (max_age_hours), tiers and engine compatibility, or why no feed is used.",
    },
    () => run(async () => ({ ...(await feed()).status, max_age_hours: maxFeedAgeHours })),
  );

  return server;
}
