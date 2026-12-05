"use client";
import { useFormStatus } from "react-dom";

/** A submit button that shows it's working (photo checks can take a few seconds). */
export function SubmitButton({ children, pending, className }: { children: React.ReactNode; pending: string; className?: string }) {
  const { pending: busy } = useFormStatus();
  return <button className={className} disabled={busy} aria-busy={busy}>{busy ? pending : children}</button>;
}
