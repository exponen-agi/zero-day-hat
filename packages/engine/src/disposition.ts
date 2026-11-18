import type { Finding, Overlay, Stage } from "./types.ts";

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

/** A person has reviewed the overlay: someone is named and a date is recorded. */
export const isReviewed = (overlay: Pick<Overlay, "provenance">): boolean =>
  (overlay.provenance?.reviewed_by?.length ?? 0) > 0 && typeof overlay.provenance?.reviewed_on === "string";

/**
 * An overlay no person has reviewed (an LLM draft, for example) may add information and let a
 * stage pass, but it may not hide a finding. A drop it caused is recorded as unknown, with the
 * original reason kept. This is the only place the rule lives.
 */
export function withoutUnreviewedDrops(stage: Stage, reviewed: boolean, overlayId = "used here"): Stage {
  if (reviewed || stage.status !== "drop") return stage;
  return { status: "unknown", reason: `overlay ${overlayId} is unreviewed, so its drop is not honoured (${stage.reason})` };
}

/**
 * `watch` is not emitted in v0.1. The rule below is the narrowest reading of the `watch` row
 * of data-model.md and is kept so it can be switched back on here, in one place. It is off
 * because exploit_status ages with the feed (an exploit published after the overlay was
 * written would leave a real finding on watch), and the replay runner counts anything but
 * surfaced as a miss.
 */
const WATCH_ENABLED = false;
const isWatch = (stages: Stages, facts: DispositionFacts) =>
  WATCH_ENABLED && facts.overlay_used === true && facts.exploit_status === "none_known" && stages.exposure.status === "unknown";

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
