import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/session";
import { photoVariantFor } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** A job photo, original or blurred, as allowed by photoVariantFor. ?v=blurred asks for the trade view. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const want = new URL(req.url).searchParams.get("v") === "blurred" ? "blurred" : undefined;
  const variant = id.length <= 40 ? await photoVariantFor(await currentUser(), id, want) : null;
  if (!variant) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const p = await prisma.jobPhoto.findUniqueOrThrow({ where: { id }, select: { original: variant === "original", blurred: variant === "blurred" } });
  const bytes = variant === "original" ? p.original! : p.blurred!;
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.length),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store", // who may see which copy changes (an unlock, a refund), so never reuse a cached one
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
