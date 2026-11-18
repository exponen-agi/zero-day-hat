import type { ExposureContext, Overlay, Stage } from "../types.ts";

/**
 * Stage 3 in v0.1 (FR-015): user-supplied context and fingerprint fields only. It never drops.
 * An overlay's exploit conditions are free text and the fingerprint has no field they can be
 * checked against mechanically, so no fact here can prove that a system is out of reach.
 */
export function checkExposure(overlay: Overlay | null, context: ExposureContext = {}): Stage {
  if (!overlay) return { status: "skipped", reason: "no overlay for this advisory" };
  if (!overlay.exploit_conditions?.length && !overlay.runtime_indicators?.length) {
    return { status: "skipped", reason: `overlay ${overlay.id} gives no exploit conditions or runtime indicators` };
  }
  const facing = context.exposure?.internet_facing;
  if (facing === true) return { status: "pass", reason: "user context says the system is internet facing" };
  const notes = context.user_context?.length ?? 0;
  const unread = notes ? `; ${notes} user context note${notes === 1 ? " is" : "s are"} free text and not evaluated here` : "";
  if (facing === false) {
    return {
      status: "unknown",
      reason: `user context says the system is not internet facing, but the exploit conditions of ${overlay.id} cannot be checked mechanically, so it is not dropped${unread}`,
    };
  }
  return { status: "unknown", reason: `no exposure data: internet_facing is not set${unread}` };
}
