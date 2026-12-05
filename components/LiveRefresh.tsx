"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the current page when any of its live topics change (see lib/live.ts). Polls only while the tab is visible. */
export default function LiveRefresh({ topics, intervalMs = 8000 }: { topics: string[]; intervalMs?: number }) {
  const router = useRouter();
  const last = useRef<string | null>(null);
  const key = topics.join(",");

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch(`/api/live?topics=${encodeURIComponent(key)}`, { cache: "no-store" });
          if (res.ok) {
            const { v } = (await res.json()) as { v: string };
            if (last.current !== null && v !== last.current) router.refresh();
            last.current = v;
          }
        } catch { /* offline: try again next tick */ }
      }
      if (!stopped) timer = setTimeout(check, intervalMs);
    };
    const onFocus = () => { clearTimeout(timer); void check(); };
    void check();
    document.addEventListener("visibilitychange", onFocus);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onFocus); };
  }, [key, intervalMs, router]);

  return null;
}
