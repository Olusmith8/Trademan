/** WhatsApp click-to-chat (https://wa.me): no API key or business account needed. Only UK mobiles can be on WhatsApp. */
const digits = (phone: string) => phone.replace(/\D/g, "");

export function isUkMobile(phone: string | null | undefined): phone is string {
  return !!phone && /^07\d{9}$/.test(digits(phone));
}

/** Link that opens a WhatsApp chat with the number, with `text` pre-filled for the sender to edit. */
export function whatsappLink(phone: string, text: string) {
  return `https://wa.me/44${digits(phone).slice(1)}?text=${encodeURIComponent(text)}`;
}

/** Whether a trade should be offered WhatsApp for this person. */
export const canWhatsApp = (u: { phone: string | null; whatsappOptIn: boolean }) => u.whatsappOptIn && isUkMobile(u.phone);
