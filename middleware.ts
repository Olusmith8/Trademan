import { NextResponse, type NextRequest } from "next/server";

/**
 * Content Security Policy with a fresh nonce per request (OWASP Secure Headers / XSS prevention).
 * Next.js reads the nonce from the request's CSP header and adds it to its own scripts, so no inline script
 * without the nonce can run. Pages are rendered per request (the layout reads the session cookie), which nonces need.
 */
/** Form posts that may carry photos (job photos, verification documents); every other request body is held to the old 256 KB limit. */
const PHOTO_FORMS = /^\/(post-job|account\/jobs\/[^/]+|pro\/profile)\/?$/;
const SMALL_BODY = 256 * 1024;

export function middleware(req: NextRequest) {
  if (req.method === "POST" && !PHOTO_FORMS.test(req.nextUrl.pathname) && Number(req.headers.get("content-length") ?? 0) > SMALL_BODY) {
    return new NextResponse("Request too large", { status: 413 });
  }
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== "production";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes (progress bars, next/image sizing) need this; no user content is ever put in styles.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    // Server actions redirect to Stripe Checkout after a form post; browsers apply form-action to that redirect.
    "form-action 'self' https://checkout.stripe.com",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  // Pages and server actions; static assets get the fixed headers from next.config.ts.
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|logo|hero|.*\\.(?:png|jpg|webp|svg|ico)$).*)" }],
};
