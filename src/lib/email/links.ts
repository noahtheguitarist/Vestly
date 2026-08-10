import "server-only";

/**
 * Absolute URLs for links that travel inside an email.
 *
 * Derived from the incoming request rather than hardcoded, so a confirmation link
 * sent from a preview deployment or a LAN address points back at the host the user
 * actually signed up on. APP_URL overrides it when the public address differs from
 * what the server sees (behind a proxy, or when mail is sent from a worker).
 */
export function appOrigin(request?: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  if (request) {
    try {
      const url = new URL(request.url);
      // Respect the proxy's view of the world when there is one.
      const host = request.headers.get("x-forwarded-host") ?? url.host;
      const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
      if (host) return `${proto}://${host}`;
    } catch {
      // fall through to the local default
    }
  }
  return "http://localhost:3000";
}

export function verifyUrlFor(request: Request | undefined, token: string): string {
  return `${appOrigin(request)}/api/auth/verify?token=${encodeURIComponent(token)}`;
}

export function resetUrlFor(request: Request | undefined, token: string): string {
  return `${appOrigin(request)}/reset?token=${encodeURIComponent(token)}`;
}
