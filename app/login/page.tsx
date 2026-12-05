import Link from "next/link";
import { login } from "@/app/actions";

export const metadata = { title: "Log in" };

/** Demo logins are for local development and throwaway demos only, never a live site. */
const showDemo = process.env.NODE_ENV !== "production" || process.env.SHOW_DEMO_ACCOUNTS === "true";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="card p-6">
        <h1 className="h1">Log in</h1>
        <form action={login} className="mt-5 space-y-4">
          <input type="hidden" name="next" value={next ?? ""} />
          <div><label className="label">Email</label><input name="email" type="email" required maxLength={254} className="input" autoComplete="username" /></div>
          <div><div className="flex items-baseline justify-between"><label className="label">Password</label><Link href="/forgot-password" className="link text-sm">Forgot password?</Link></div><input name="password" type="password" required maxLength={128} className="input" autoComplete="current-password" /></div>
          <button className="btn-brand w-full py-2.5">Log in</button>
        </form>
        <p className="muted mt-4 text-center">New here? <Link href="/register" className="link">Create a homeowner account</Link> or <Link href="/register?as=trade" className="link">join as a trade</Link></p>
      </div>
      {showDemo && <div className="card mt-4 p-4 text-sm">
        <p className="font-semibold">Demo accounts</p>
        <ul className="muted mt-1 space-y-0.5">
          <li>Homeowner — sarah@example.com / password123</li>
          <li>Tradesperson — dave@collinselectrical.co.uk / password123</li>
          <li>Admin — admin@trademanconnect.com / admin123</li>
        </ul>
      </div>}
    </div>
  );
}
