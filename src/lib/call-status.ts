type CallResult = { status?: string | null; outcome?: string | null; duration?: number | null };

const ANSWERED = new Set(["answered", "success", "completed"]);
const NOT_ANSWERED = new Set(["no-answer", "noanswer", "missed", "failed", "busy", "voicemail"]);

/** `outcome` is the final word on a call. `status` and `duration` only matter when it is missing. */
export function isAnswered(c: CallResult) {
  if (c.outcome) return c.outcome === "answered";
  return ANSWERED.has((c.status ?? "").toLowerCase()) || (c.duration ?? 0) > 0;
}

export function isNotAnswered(c: CallResult) {
  if (c.outcome) return c.outcome === "no-answer";
  return !isAnswered(c) && NOT_ANSWERED.has((c.status ?? "").toLowerCase());
}
