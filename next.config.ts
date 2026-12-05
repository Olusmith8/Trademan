import type { NextConfig } from "next";

const prod = process.env.NODE_ENV === "production";

/** Headers sent with every response, including static files (OWASP Secure Headers Project). CSP is set per request in middleware.ts. */
const securityHeaders = [
  ...(prod ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Job photos are the only uploads. The browser shrinks them first (well under 1 MB each), so 12 MB covers 6 photos even
  // without JavaScript. middleware.ts still refuses anything over 256 KB on every other form, so this isn't a general bump.
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
  // OCR runs in a worker thread and loads its model from disk: keep it out of the bundle and ship its files.
  // PDF.js renders insurance PDFs to images; same reasons (worker file, fonts and CMaps read from disk).
  serverExternalPackages: ["tesseract.js", "tesseract.js-core", "pdfjs-dist", "@napi-rs/canvas"],
  outputFileTracingIncludes: {
    "/**": ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/**", "node_modules/tesseract.js/src/worker-script/**", "node_modules/tesseract.js-core/**",
      "node_modules/pdfjs-dist/legacy/build/**", "node_modules/pdfjs-dist/standard_fonts/**", "node_modules/pdfjs-dist/cmaps/**"],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Personal pages and API responses must never be stored by shared caches.
      { source: "/(account|pro|admin|messages|notifications|api|login|verify-email|reset-password)/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
};
export default nextConfig;
