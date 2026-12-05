import "server-only";
import Stripe from "stripe";
import { CHECKOUT_HOLD_MINUTES, unlockPriceLabel } from "./catalog";

/**
 * Payment provider boundary. With STRIPE_SECRET_KEY set, unlocks go through Stripe Checkout and refunds through
 * the Refunds API. Without it the app runs in demo mode: payments are recorded as provider "demo" and no money
 * moves — the UI labels this clearly.
 */
const key = process.env.STRIPE_SECRET_KEY;
let client: Stripe | null = null;
const stripe = () => (client ??= new Stripe(key!));

export const paymentsLive = () => !!key;

export async function createUnlockCheckout(input: { unlockId: string; jobId: string; jobTitle: string; tradeEmail: string; amountPence: number; origin: string }) {
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    customer_email: input.tradeEmail,
    client_reference_id: input.unlockId,
    line_items: [{
      quantity: 1,
      price_data: { currency: "gbp", unit_amount: input.amountPence, product_data: { name: `Lead unlock: ${input.jobTitle}`.slice(0, 120), description: `TrademanConnect flat ${unlockPriceLabel} lead unlock` } },
    }],
    metadata: { unlockId: input.unlockId, jobId: input.jobId },
    payment_intent_data: { metadata: { unlockId: input.unlockId, jobId: input.jobId } },
    expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_HOLD_MINUTES * 60,
    success_url: `${input.origin}/pro/leads/${input.jobId}?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.origin}/pro/leads/${input.jobId}?error=${encodeURIComponent("Payment cancelled — the job is still available if a slot is free.")}`,
  });
  return { checkoutId: session.id, url: session.url! };
}

/** Returns the PaymentIntent id when the session is paid, otherwise null. */
export async function paidCheckout(checkoutId: string) {
  const s = await stripe().checkout.sessions.retrieve(checkoutId);
  if (s.payment_status !== "paid") return null;
  return { unlockId: s.metadata?.unlockId ?? s.client_reference_id ?? "", paymentRef: typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id ?? "" };
}

export async function expireCheckout(checkoutId: string) {
  try { await stripe().checkout.sessions.expire(checkoutId); } catch { /* already completed or expired */ }
}

export async function refundPayment(paymentRef: string, unlockId: string) {
  const r = await stripe().refunds.create({ payment_intent: paymentRef, metadata: { unlockId } }, { idempotencyKey: `refund-${unlockId}` });
  return r.id;
}

export function verifyWebhook(payload: string, signature: string | null) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signature) throw new Error("Webhook secret or signature missing");
  return stripe().webhooks.constructEvent(payload, signature, secret);
}
