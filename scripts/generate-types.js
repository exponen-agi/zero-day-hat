// Generates packages/engine/src/types/<name>.ts from schemas/<name>.schema.json.
//   node scripts/generate-types.js          write the files
//   node scripts/generate-types.js --check  exit 1 if a committed file differs
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const schemaDir = path.join(root, "schemas");
const outDir = path.join(root, "packages/engine/src/types");
const check = process.argv.includes("--check");

async function main() {
  const { compile } = await import("json-schema-to-typescript");
  const names = fs
    .readdirSync(schemaDir)
    .filter((f) => f.endsWith(".schema.json"))
    .sort();
  fs.mkdirSync(outDir, { recursive: true });
  const stale = [];
  for (const file of names) {
    const base = file.replace(".schema.json", "");
    const schema = JSON.parse(fs.readFileSync(path.join(schemaDir, file), "utf8"));
    const banner =
      `// GENERATED from schemas/${file} by scripts/generate-types.js.\n` +
      `// Do not edit by hand. Run \`npm run types:generate\` after changing the schema.`;
    const ts = await compile(schema, schema.title ?? base, {
      bannerComment: banner,
      cwd: schemaDir,
      additionalProperties: false,
      format: true,
    });
    const target = path.join(outDir, `${base}.ts`);
    const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
    if (current === ts) continue;
    if (check) stale.push(path.relative(root, target));
    else fs.writeFileSync(target, ts);
  }
  if (check) {
    if (stale.length) {
      console.error(`types:check failed. Out of date with schemas/: ${stale.join(", ")}\nRun: npm run types:generate`);
      process.exit(1);
    }
    console.log(`types:check ok (${names.length} schemas)`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
