"use client";
import { useActionState, useState } from "react";
import { confirmTwoFactorSetup, finishTwoFactorSetup, regenerateRecoveryCodes, type SetupState } from "@/app/actions";

const codeInput = (id: string) => (
  <input id={id} name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} placeholder="123 456" className="input max-w-[10rem] text-center font-mono text-lg tracking-widest" />
);

/** Recovery codes, shown once, with copy and download. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = `TrademanConnect recovery codes\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`;
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        <strong>Save these recovery codes now.</strong> Each one signs you in once if you lose your phone. They won&apos;t be shown again.
      </div>
      <ul className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-4 font-mono text-sm">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost btn-sm" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : "Copy codes"}</button>
        <a className="btn-ghost btn-sm" download="trademanconnect-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>Download .txt</a>
      </div>
    </div>
  );
}

/** Step 3 of setup: confirm the first code, then show the recovery codes and continue. */
export function SetupConfirm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<SetupState, FormData>(confirmTwoFactorSetup, {});
  if (state.codes) {
    return (
      <div className="space-y-4">
        <RecoveryCodes codes={state.codes} />
        <form action={finishTwoFactorSetup}>
          <input type="hidden" name="next" value={next} />
          <button className="btn-brand w-full py-2.5">I&apos;ve saved my codes — continue</button>
        </form>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <label className="label" htmlFor="setup-code">Enter the 6-digit code the app shows</label>
      {codeInput("setup-code")}
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button className="btn-brand w-full py-2.5" disabled={pending}>{pending ? "Checking…" : "Turn on two-factor"}</button>
    </form>
  );
}

/** Security page: replace the recovery codes (needs a current app code). */
export function RegenerateCodes() {
  const [state, action, pending] = useActionState<SetupState, FormData>(regenerateRecoveryCodes, {});
  if (state.codes) return <RecoveryCodes codes={state.codes} />;
  return (
    <form action={action} className="space-y-3">
      <p className="text-sm text-slate-600">Your old codes stop working. Enter a code from your authenticator app to confirm.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="regen-code">Authenticator code</label>{codeInput("regen-code")}</div>
        <button className="btn-ghost" disabled={pending}>{pending ? "Checking…" : "Make new recovery codes"}</button>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}
