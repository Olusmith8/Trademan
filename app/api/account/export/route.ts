import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { exportUserData } from "@/lib/domain";
import { RateLimitError, hit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** UK GDPR Art. 15/20: the signed-in user downloads everything we hold about them. */
export async function GET() {
  const user = await currentUser();
  if (!user || user.role === "admin") return NextResponse.json({ error: "Not signed in" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    await hit("export", user.id);
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message }, { status: 429, headers: { "Retry-After": String(e.retryAfterSec), "Cache-Control": "no-store" } });
    throw e;
  }
  const data = await exportUserData(user.id);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="trademanconnect-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
