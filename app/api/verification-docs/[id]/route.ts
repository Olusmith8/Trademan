import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { readDocument } from "@/lib/verification-docs";

export const dynamic = "force-dynamic";

/** A verification document image, for the trade who uploaded it and for admins (who are audited). Everyone else: 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bytes = await readDocument(await currentUser(), id);
  if (!bytes) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.length),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
