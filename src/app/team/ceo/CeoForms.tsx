"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/app/Modal";
import { dismissSignup, saveBilling, saveCeoSharing, setInvoicePaid } from "./actions";

export type PastMonth = { month: string; label: string; paid: boolean; amount: number | null; source: string | null; paidOn: string | null };

/** A client's fee and invoice day, with a read-only list of what they paid each month. */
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
              <section className="pay-list" aria-labelledby="h-pay-list">
                <div className="pay-list-head"><h3 id="h-pay-list">Payments</h3><span className="note">{paidCount} of {history.length} month{history.length === 1 ? "" : "s"} paid</span></div>
                <ul>
                  {history.map((h) => {
                    const amt = h.amount ?? (h.paid ? fee : null);
                    const on = h.paidOn ? new Date(`${h.paidOn}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) : null;
                    // $0 on a paid month means an earlier payment in full covered it.
                    const covered = h.paid && amt === 0;
                    return (
                      <li key={h.month} className={h.paid ? "is-paid" : ""}>
                        <span className="pay-month">{h.label}</span>
                        <span className="pay-on">{covered ? "Paid in full earlier" : h.paid ? (on ? `Paid ${on}` : "Paid") : "—"}</span>
                        <span className="pay-amt-v">{h.paid && amt != null && !covered ? amt.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: amt % 1 ? 2 : 0 }) : ""}</span>
                        <span className="pay-src">{h.paid && !covered ? (h.source === "dubsado" ? "From Dubsado" : "Marked by you") : ""}</span>
                        <span className={`pill ${covered ? "info" : h.paid ? "ok" : "warn"}`}>{covered ? "Covered" : h.paid ? "Paid" : "Not paid"}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="note">To change a month, use Mark paid or Mark unpaid in Money in.</p>
              </section>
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
              const r = await setInvoicePaid(clientId, month, true, Number.isFinite(amt) && amt > 0 ? amt : null, String(f.get("date") ?? ""), cover, project ? undefined : String(f.get("for") ?? "") || month);
              if (r.error) return setError(r.error);
              setOpen(false);
              router.refresh();
            });
          }}>
            <div className="row top">
              <div className="field"><label htmlFor="pd-date">Date paid</label><input className="input" id="pd-date" name="date" type="date" defaultValue={defaultDate} required />
                <span className="note">{project ? "It counts toward the month of this date only, and shows as paid from then on." : "Any date works, even before or after the month it's for."}</span></div>
              <div className="field"><label htmlFor="pd-amt">Amount</label><input className="input" id="pd-amt" name="amount" inputMode="decimal" defaultValue={amount ?? ""} placeholder="2500" /></div>
            </div>
            {!project && (
              <div className="field" style={{ maxWidth: 260 }}><label htmlFor="pd-for">{upfront ? "First month it covers" : "Month it's for"}</label>
                <input className="input" id="pd-for" name="for" type="month" defaultValue={month} required />
                <span className="note">It counts toward this month, whatever the date paid.</span></div>
            )}
            {!project && (
              <div style={{ display: "grid", gap: 8 }}>
                <label className="row" style={{ alignItems: "center", gap: 8 }}>
                  <input type="checkbox" checked={upfront} onChange={(e) => setUpfront(e.target.checked)} /> Paid in full upfront
                </label>
                {upfront && (
                  <div className="field" style={{ maxWidth: 260 }}><label htmlFor="pd-cover">How many months it covers</label>
                    <input className="input" id="pd-cover" name="cover" type="number" min={2} max={36} defaultValue={Math.max(2, monthsLeft ?? 6)} />
                    <span className="note">Put the full amount above. It counts in the first month it covers; the months after show as Covered and add $0.</span></div>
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
