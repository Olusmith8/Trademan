const PHONE = /(?:\+?44\s?|0)\d(?:[\s-]?\d){8,9}/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// WhatsApp is an endorsed contact channel once a trade has unlocked the job, so only payment red flags are matched.
const OFF_PLATFORM = /\b(cash only|pay (?:me )?direct|bank transfer upfront)\b/gi;

export interface ScanResult {
  body: string;
  flagged: boolean;
  reason?: string;
}

/**
 * Contact protection: until a trade has unlocked the job, contact details are redacted so that
 * conversations (and leads) stay on-platform. Risky payment phrases are always flagged for admin review.
 */
export function scanMessage(raw: string, contactUnlocked: boolean): ScanResult {
  const reasons: string[] = [];
  let body = raw;
  if (!contactUnlocked) {
    if (PHONE.test(body)) { reasons.push("phone number before unlock"); body = body.replace(PHONE, "[phone hidden until unlocked]"); }
    PHONE.lastIndex = 0;
    if (EMAIL.test(body)) { reasons.push("email before unlock"); body = body.replace(EMAIL, "[email hidden until unlocked]"); }
    EMAIL.lastIndex = 0;
  }
  if (OFF_PLATFORM.test(raw)) reasons.push("off-platform payment language");
  OFF_PLATFORM.lastIndex = 0;
  return { body, flagged: reasons.length > 0, reason: reasons.join(", ") || undefined };
}
