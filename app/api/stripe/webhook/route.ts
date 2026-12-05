import { NextResponse } from "next/server";
import { confirmUnlock, failCheckout } from "@/lib/domain";
import { verifyWebhook } from "@/lib/payments";

/**
 * Stripe webhook: the source of truth for unlock payments (the success redirect also confirms, idempotently).
 * Configure in Stripe for: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.expired.
 */
export async function POST(req: Request) {
  let event;
  try {
    event = verifyWebhook(await req.text(), req.headers.get("stripe-signature"));
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 }); // no internals in the response
  }
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const s = event.data.object;
        const unlockId = s.metadata?.unlockId ?? s.client_reference_id;
        if (unlockId && s.payment_status === "paid") await confirmUnlock(unlockId, typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id ?? "");
        break;
      }
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed":
        await failCheckout(event.data.object.id);
        break;
    }
  } catch (e) {
    console.error("Stripe webhook handling failed", e);
    return NextResponse.json({ error: "handler failed" }, { status: 500 }); // Stripe retries
  }
  return NextResponse.json({ received: true });
}
