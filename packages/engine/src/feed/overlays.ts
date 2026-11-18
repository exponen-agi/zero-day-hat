import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { parseDocument } from "yaml";
import type { Overlay } from "../types.ts";

const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => void;

export interface RefusedOverlayFile {
  file: string;
  reason: string;
}

export interface ParsedOverlays {
  overlays: Overlay[];
  /** Files that were not loaded, each with the reason. Never dropped silently. */
  refused: RefusedOverlayFile[];
}

let validate: ReturnType<Ajv2020["compile"]> | undefined;
function validator() {
  if (!validate) {
    const ajv = new Ajv2020({ allErrors: true });
    addFormats(ajv);
    const schema = new URL("../../../../schemas/overlay.schema.json", import.meta.url);
    validate = ajv.compile(JSON.parse(readFileSync(schema, "utf8")));
  }
  return validate;
}

const OVERLAY_FILE = /^overlays\/[^/]+\.ya?ml$/;
// YAML 1.2 core schema: `2026-11-14` stays the string the schema expects. resolveKnownTags is
// off so an explicit `!!timestamp` is not turned into a Date either.
const YAML_OPTIONS = { version: "1.2", schema: "core", resolveKnownTags: false } as const;

/**
 * Parses and validates the overlay files of a verified feed bundle (`overlays/*.yml`). Each
 * file must be one YAML document that validates against schemas/overlay.schema.json. A file that
 * does not is refused with the reason; it never stops the others or the scan.
 */
export function parseOverlays(files: Map<string, Uint8Array>): ParsedOverlays {
  const result: ParsedOverlays = { overlays: [], refused: [] };
  for (const [file, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!OVERLAY_FILE.test(file)) continue;
    const refuse = (reason: string) => result.refused.push({ file, reason: `overlay ${file} refused: ${reason}` });
    let data: unknown;
    try {
      const doc = parseDocument(new TextDecoder("utf-8", { fatal: true }).decode(bytes), YAML_OPTIONS);
      // Warnings count too: an unresolved tag means the file says something this parser ignored.
      const problems = [...doc.errors, ...doc.warnings];
      if (problems.length) {
        refuse(`not valid YAML (${problems.map((p) => `${p.code}: ${p.message.split("\n")[0]}`).join("; ")})`);
        continue;
      }
      data = doc.toJS();
    } catch (err) {
      refuse(`not valid YAML (${(err as Error).message})`);
      continue;
    }
    const check = validator();
    if (!check(data)) {
      const errors = (check.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ");
      refuse(`does not match schemas/overlay.schema.json (${errors})`);
      continue;
    }
    result.overlays.push(data as Overlay);
  }
  return result;
}
