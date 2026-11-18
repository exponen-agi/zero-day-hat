import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";

const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => void;

/** Returns an Ajv validate function for a schema file in the repo's `schemas/` directory. */
export function validator(schemaFileName: string) {
  const ajv = new Ajv2020({ allErrors: true });
  addFormats(ajv);
  const url = new URL(`../../../../schemas/${schemaFileName}`, import.meta.url);
  return ajv.compile(JSON.parse(readFileSync(url, "utf8")));
}
