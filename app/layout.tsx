import Image from "next/image";
import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import Header from "@/components/Header";
import Flash from "@/components/Flash";
import VerifyEmailBanner from "@/components/VerifyEmailBanner";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://trademanconnect.com"),
  title: { default: "TrademanConnect — Find vetted local tradespeople", template: "%s · TrademanConnect" },
  description: "Post your job once, compare structured quotes from verified local tradespeople, and hire with confidence.",
};

export const viewport: Viewport = { themeColor: "#0a1c55" };

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body className="flex min-h-screen flex-col">
        <Header />
        <VerifyEmailBanner />
        <Suspense><Flash /></Suspense>
        <main className="flex-1">{children}</main>
        <footer className="mt-16 border-t border-slate-200 bg-white">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 text-sm text-slate-500 sm:grid-cols-4">
            <div><Image src="/logo.png" alt="TrademanConnect" width={163} height={32} className="h-8 w-auto" /><p className="mt-2">Post once. Compare real quotes. Hire with a full record.</p></div>
            <div className="space-y-1"><p className="font-semibold text-slate-700">Homeowners</p><Link href="/post-job" className="block hover:underline">Post a job</Link><Link href="/search" className="block hover:underline">Find a trade</Link></div>
            <div className="space-y-1"><p className="font-semibold text-slate-700">Tradespeople</p><Link href="/for-trades" className="block hover:underline">How it works & pricing</Link><Link href="/register?as=trade" className="block hover:underline">Join as a trade</Link></div>
            <div className="space-y-1"><p className="font-semibold text-slate-700">Company</p><Link href="/privacy" className="block hover:underline">Privacy notice</Link><p>support@trademanconnect.com</p><p>© {new Date().getFullYear()} Raize Technologies Ltd</p><p className="text-xs">TrademanConnect is operated by Raize Technologies Ltd, registered in England and Wales, company number 17225613. Registered office: Ground Floor, Radley House, Richardshaw Road, Leeds, LS28 6LE.</p><p className="text-xs">Postcode data: contains OS, Royal Mail and National Statistics data © Crown copyright and database right. <Link href="/privacy" className="hover:underline">Details</Link></p></div>
          </div>
        </footer>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
