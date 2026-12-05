import Link from "next/link";
import { requireUser } from "@/lib/session";
import { AccountForms } from "@/components/AccountForms";
import { date } from "@/components/ui";

export const metadata = { title: "My profile" };

export default async function AccountProfile() {
  const user = await requireUser("homeowner", "/account/profile");
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div>
        <Link href="/account" className="link text-sm">← My jobs</Link>
        <h1 className="h1 mt-2">My profile</h1>
        <p className="muted">Member since {date(user.createdAt)}</p>
      </div>
      {!user.phone && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Add a phone number so the trades who take your jobs can call you.</p>}
      <AccountForms user={user} back="/account/profile" />
    </div>
  );
}
