import { canWhatsApp, whatsappLink } from "@/lib/whatsapp";

const first = (name: string) => name.trim().split(/\s+/)[0];

/** Intro a trade sends to a homeowner. */
export const tradeIntro = (homeownerName: string, trade: { name: string; businessName: string }, jobTitle: string) =>
  `Hi ${first(homeownerName)}, it's ${first(trade.name)} from ${trade.businessName}. I'm getting in touch through TrademanConnect about your job "${jobTitle}".`;

/** Intro a homeowner sends to a trade. */
export const homeownerIntro = (tradeName: string, homeownerName: string, jobTitle: string) =>
  `Hi ${first(tradeName)}, it's ${first(homeownerName)}. I'm getting in touch through TrademanConnect about my job "${jobTitle}".`;

/** Opens WhatsApp with the person's number and an editable intro message. Renders nothing if they can't be reached there. */
export default function WhatsAppButton({ to, label, text, size = "md" }: {
  to: { phone: string | null; whatsappOptIn: boolean };
  label: string;
  text: string;
  size?: "sm" | "md";
}) {
  if (!canWhatsApp(to)) return null;
  return (
    <a href={whatsappLink(to.phone!, text)} target="_blank" rel="noopener noreferrer"
      className={`btn ${size === "sm" ? "btn-sm" : ""} whitespace-nowrap bg-[#25D366] text-white shadow-sm hover:bg-[#1ebe5b]`}>
      💬 WhatsApp {label}
    </a>
  );
}
