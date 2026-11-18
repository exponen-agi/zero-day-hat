import type { Finding, Overlay } from "./types.ts";

type Stages = Finding["stages"];

export interface DispositionFacts {
  /** True when a verified overlay was joined. Usage and exposure may only drop with one. */
  overlay_used?: boolean;
  exploit_status?: Overlay["exploit_status"];
}

export interface Disposition {
  disposition: Finding["disposition"];
  reason: string;
}

const ORDER = ["match", "usage", "exposure"] as const;

/**
 * The `watch` row of data-model.md, which says "rule to be fixed in the plan". This is the
 * narrowest reading and the only place to change it. It is checked after drops, so it never
 * hides a drop reason, and it needs an overlay because exploit_status comes from one.
 */
const isWatch = (stages: Stages, facts: DispositionFacts) =>
  facts.overlay_used === true && facts.exploit_status === "none_known" && stages.exposure.status === "unknown";

/** The table in data-model.md, "Stage flow and disposition". Unknown never drops. */
export function decideDisposition(stages: Stages, facts: DispositionFacts = {}): Disposition {
  for (const name of ORDER) {
    if (!stages[name].reason) throw new Error(`${name} stage has no reason`);
  }
  const ignored: string[] = [];
  for (const name of ORDER) {
    if (stages[name].status !== "drop") continue;
    if (name === "match" || facts.overlay_used) {
      return { disposition: "dropped", reason: `dropped at ${name}: ${stages[name].reason}` };
    }
    ignored.push(`${name} reported a drop without overlay evidence, which is not honoured (${stages[name].reason})`);
  }
  const say = (status: string) => ORDER.filter((n) => stages[n].status === status).map((n) => `${n}: ${stages[n].reason}`);
  const detail = [...ignored, ...say("unknown"), ...say("pass"), ...say("skipped").map((s) => `not run, ${s}`)].join("; ");
  if (isWatch(stages, facts)) {
    return { disposition: "watch", reason: `watch: the overlay knows of no exploit and exposure is unknown; ${detail}` };
  }
  if (ignored.length || say("unknown").length) {
    return { disposition: "surfaced", reason: `surfaced because unknown never drops; ${detail}` };
  }
  return { disposition: "surfaced", reason: `surfaced; ${detail}` };
}
