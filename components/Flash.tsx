"use client";
import { useSearchParams, useRouter, usePathname } from "next/navigation";

export default function Flash() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const error = sp.get("error");
  const ok = sp.get("ok");
  if (!error && !ok) return null;
  const dismiss = () => {
    const p = new URLSearchParams(sp.toString());
    p.delete("error"); p.delete("ok");
    router.replace(path + (p.size ? `?${p}` : ""), { scroll: false });
  };
  return (
    <div className="mx-auto mt-4 max-w-6xl px-4">
      <div role="status" className={`flex items-start justify-between gap-4 rounded-lg px-4 py-3 text-sm ring-1 ${error ? "bg-red-50 text-red-800 ring-red-200" : "bg-emerald-50 text-emerald-800 ring-emerald-200"}`}>
        <span>{error ?? ok}</span>
        <button onClick={dismiss} className="font-bold opacity-60 hover:opacity-100" aria-label="Dismiss">×</button>
      </div>
    </div>
  );
}
