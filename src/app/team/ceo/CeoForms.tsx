"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/app/Modal";
import { dismissSignup, saveBilling, saveCeoSharing, setInvoicePaid } from "./actions";

export type PastMonth = { month: string; label: string; paid: boolean; amount: number | null; source: string | null; paidOn: string | null };

/** A client's fee, invoice day and payment history (for months before the portal, too). */
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

export function EditBilling({ clientId, clientName, fee, day, history, label }: {
  clientId: string; clientName: string; fee: number; day: number | null; history: PastMonth[]; label: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveBilling, {});
  const [feeText, setFeeText] = useState(fee ? String(fee) : "");
  const [dayValue, setDayValue] = useState(day ? String(day) : "");
  useEffect(() => { if (state.ok) setOpen(false); }, [state]);
  const amount = Number(feeText.replace(/[$,\s]/g, ""));
  const paidCount = history.filter((h) => h.paid).length;
  return (
    <>
      <button type="button" className="fee-btn" onClick={() => { setFeeText(fee ? String(fee) : ""); setDayValue(day ? String(day) : ""); setOpen(true); }}>{label}</button>
      {open && (
        <Modal title={`${clientName} · fee`} onClose={() => setOpen(false)} wide>
          <form action={action} className="fee-form">
            <input type="hidden" name="client" value={clientId} />
            <div className="fee-fields">
              <div className="field"><label htmlFor="bf-fee">Monthly fee</label>
                <span className="fee-input"><i aria-hidden="true">$</i>
                  <input className="input" id="bf-fee" name="fee" inputMode="decimal" value={feeText} onChange={(e) => setFeeText(e.target.value)} placeholder="2,500" autoFocus /></span>
                <span className="note">For a one-time project, the project fee.</span></div>
              <div className="field"><label htmlFor="bf-day">Invoice due</label>
                <select className="sel" id="bf-day" name="day" value={dayValue} onChange={(e) => setDayValue(e.target.value)}>
                  <option value="">No set day</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>The {ord(d)} of each month</option>)}
                </select>
                <span className="note">After that day, an unpaid invoice shows as late.</span></div>
            </div>
            <p className="fee-summary">
              {Number.isFinite(amount) && amount > 0
                ? <>Bills <b>{amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: amount % 1 ? 2 : 0 })}</b>{dayValue ? <> on the <b>{ord(Number(dayValue))}</b> of each month</> : " each month"}.</>
                : "No fee set yet."}
            </p>
            {history.length > 0 && (
              <details className="history-fold pay-history">
                <summary><h3>Payment history</h3><span className="note">{paidCount} of {history.length} month{history.length === 1 ? "" : "s"} paid · open to tick past months or change an amount</span></summary>
                <p className="note">Tick the months they&apos;ve paid, including before this platform, and add the date if you know it. Payments from Dubsado tick themselves.</p>
                <div className="tablewrap">
                  <table>
                    <thead><tr><th scope="col">Month</th><th scope="col">Paid</th><th scope="col">Paid on</th><th scope="col">Amount</th></tr></thead>
                    <tbody>
                      {history.map((h) => (
                        <tr key={h.month}>
                          <td>{h.label}<input type="hidden" name="month" value={h.month} /></td>
                          <td><label className="row" style={{ alignItems: "center", gap: 6 }}><input type="checkbox" name={`paid:${h.month}`} defaultChecked={h.paid} aria-label={`${h.label} paid`} />{h.source === "dubsado" && h.paid && <span className="note">from Dubsado</span>}</label></td>
                          <td><input className="input pay-amt" type="date" name={`date:${h.month}`} defaultValue={h.paidOn ?? ""} min={`${h.month}-01`} max={`${h.month}-31`} aria-label={`${h.label} paid on`} /></td>
                          <td><input className="input pay-amt" name={`amount:${h.month}`} inputMode="decimal" defaultValue={h.amount ?? (h.paid ? "" : fee || "")} aria-label={`${h.label} amount`} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            {state.error && <p className="error">{state.error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save fee"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** Mark paid (with the date and amount) or mark unpaid. */
export function PaidToggle({ clientId, clientName, month, paid, amount, project = false, monthsLeft }: {
  clientId: string; clientName: string; month: string; paid: boolean; amount: number | null; project?: boolean;
  /** Months left on their contract, to suggest for "paid in full". */
  monthsLeft?: number | null;
}) {
  const [upfront, setUpfront] = useState(false);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  // Viewing a past month: start on that month's first day; this month: today.
  const defaultDate = project || today.slice(0, 7) === month ? today : `${month}-01`;
  if (paid) {
    return (
      <button type="button" className="btn sm line" disabled={pending}
        onClick={() => startTransition(async () => { await setInvoicePaid(clientId, month, false, amount); router.refresh(); })}>
        {pending ? "Saving…" : "Mark unpaid"}
      </button>
    );
  }
  return (
    <>
      <button type="button" className="btn sm line" onClick={() => setOpen(true)}>{project ? "Record payment" : "Mark paid"}</button>
      {open && (
        <Modal title={`${clientName} · ${project ? "project payment" : "payment"}`} onClose={() => setOpen(false)}>
          <form style={{ display: "grid", gap: 12 }} onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const amt = Number(String(f.get("amount") ?? "").replace(/[$,\s]/g, ""));
            const cover = upfront ? Number(f.get("cover")) || 1 : 1;
            startTransition(async () => {
              const r = await setInvoicePaid(clientId, month, true, Number.isFinite(amt) && amt > 0 ? amt : null, String(f.get("date") ?? ""), cover);
              if (r.error) return setError(r.error);
              setOpen(false);
              router.refresh();
            });
          }}>
            <div className="row top">
              <div className="field"><label htmlFor="pd-date">Date paid</label><input className="input" id="pd-date" name="date" type="date" defaultValue={defaultDate} required />
                <span className="note">It counts toward the month of this date{project ? " only, and shows as paid from then on" : ""}.</span></div>
              <div className="field"><label htmlFor="pd-amt">Amount</label><input className="input" id="pd-amt" name="amount" inputMode="decimal" defaultValue={amount ?? ""} placeholder="2500" /></div>
            </div>
            {!project && (
              <div style={{ display: "grid", gap: 8 }}>
                <label className="row" style={{ alignItems: "center", gap: 8 }}>
                  <input type="checkbox" checked={upfront} onChange={(e) => setUpfront(e.target.checked)} /> Paid in full upfront
                </label>
                {upfront && (
                  <div className="field" style={{ maxWidth: 260 }}><label htmlFor="pd-cover">How many months it covers</label>
                    <input className="input" id="pd-cover" name="cover" type="number" min={2} max={36} defaultValue={Math.max(2, monthsLeft ?? 6)} />
                    <span className="note">Put the full amount above. It counts in the month of the payment date; the months after show as Covered and add $0.</span></div>
                )}
              </div>
            )}
            {error && <p className="error">{error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Mark paid"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function ShareCeo({ admins, shared }: { admins: { user_id: string; display_name: string }[]; shared: string[] }) {
  const [state, action, pending] = useActionState(saveCeoSharing, {});
  return (
    <form action={action} style={{ display: "grid", gap: 10 }}>
      <fieldset className="checks">
        <legend>Admins who can see this dashboard</legend>
        {admins.map((a) => <label key={a.user_id}><input type="checkbox" name="share" value={a.user_id} defaultChecked={shared.includes(a.user_id)} /> {a.display_name}</label>)}
        {!admins.length && <p className="note">No other admins yet.</p>}
      </fieldset>
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="flash">{state.ok}</p>}
      <div><button className="btn sm line" disabled={pending}>{pending ? "Saving…" : "Save sharing"}</button></div>
    </form>
  );
}

/** Take a Dubsado sign-up off the list, after a quick confirm. */
export function DismissSignup({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [pending, startTransition] = useTransition();
  if (!armed) return <button type="button" className="linkbtn note" onClick={() => setArmed(true)}>Dismiss</button>;
  return (
    <span className="row" style={{ gap: 10, alignItems: "center", flexWrap: "nowrap" }}>
      <button type="button" className="btn sm warm" disabled={pending}
        onClick={() => startTransition(async () => { await dismissSignup(id); router.refresh(); })}>
        {pending ? "Dismissing…" : `Dismiss ${name}?`}
      </button>
      <button type="button" className="linkbtn note" onClick={() => setArmed(false)}>Keep</button>
    </span>
  );
}
