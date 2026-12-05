import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { topicSignature } from "@/lib/live";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const topics = (new URL(req.url).searchParams.get("topics") ?? "").split(",").filter(Boolean).slice(0, 5);
  const user = await currentUser();
  const sigs = await Promise.all(topics.map((t) => topicSignature(t, user)));
  return NextResponse.json({ v: sigs.map((s) => s ?? "-").join("|") }, { headers: { "Cache-Control": "no-store" } });
}
