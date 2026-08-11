import Anthropic from "@anthropic-ai/sdk";

/**
 * True when Anthropic refused because the account has no credit left.
 *
 * There is no dedicated error class for this: it comes back as a **400
 * `invalid_request_error`**, not the 403 `permission_error` you would expect, so
 * by type alone it is indistinguishable from a genuinely malformed request.
 * Matching the message is the only way to separate them, and the distinction
 * matters — one is a code bug, the other is a billing action no retry will fix.
 *
 * This is exactly how the assistant stayed broken in production unnoticed: the
 * error fell through to a generic "had trouble responding, please try again",
 * which reads as transient.
 */
export function isOutOfCredit(error: unknown): boolean {
  return (
    error instanceof Anthropic.BadRequestError &&
    /credit balance is too low/i.test(error.message ?? "")
  );
}

/** Status and API error type for logging, when the error came from the API at all. */
export function apiErrorInfo(error: unknown): { status?: number; type?: string | null } {
  if (error instanceof Anthropic.APIError) return { status: error.status, type: error.type };
  return {};
}
